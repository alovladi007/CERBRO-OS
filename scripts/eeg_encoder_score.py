"""Offline replay of all fixed EEG encoder starts on grouped evaluation sets."""
import argparse
import sys
from collections import Counter
import hashlib
import json
from pathlib import Path
from unittest.mock import patch

import numpy as np
from scipy.io import loadmat

import cho_study as cho
import eeg_encoder as enc
import eeg_transfer as eeg
import eeg_validation_replay as validation_replay
import eeg_fit_audit
import eeg_training_cache
import packed_imagery
from physionet_fetch import private, ensure


def graz(root):
    people = []
    for i in range(1, 10):
        person = []
        for day in "TE":
            file = eeg.graz_fetch.verified(root, f"A0{i}{day}.mat")
            blocks = loadmat(file, simplify_cells=True)["data"]
            for block in blocks[-6:]:
                for row in eeg.graz_run(block, Counter()):
                    j = row["sequence"][1]-1
                    start = int(block["trial"][j])-1
                    ensure(block["y"][j] == (1 if row["label"] == -1 else 2), "Misaligned cue")
                    x = block["X"][start:start+1250, eeg.PICKS].T
                    row["before"] = enc.preprocess(x[:, :500])
                    row["after"] = enc.preprocess(x[:, 750:])
                    person.append(row)
        people.append(person)
    return people


def summarize(people, predictions, spatial):
    boundaries = np.cumsum(list(map(len, people)))[:-1]

    def matrices(scores):
        y = np.where(scores >= .5, 1, -1)
        return np.stack([eeg.mi.matrix(p, q) for p, q in zip(people, np.split(y, boundaries))])

    estimates = {key: matrices(values.mean(axis=0)) for key, values in predictions.items()}
    estimates["spatial"] = spatial
    result = eeg.summarize(estimates)
    delta = eeg.accuracy(estimates["post"]) - eeg.accuracy(spatial)
    draws = np.random.default_rng(742).integers(len(delta), size=(10000, len(delta)))
    result["differences"] = {k: v for k, v in result["differences"].items() if k == "post-pre"}
    result["differences"]["post-spatial"] = dict(change=float(delta.mean()), bootstrap95=eeg.mi.interval(delta, draws))
    result["starts"] = {k: [float(eeg.accuracy(matrices(v[j::10].mean(axis=0))).mean()) for j in range(10)]
                        for k, v in predictions.items()}
    return result


def analyze(phys, bnci, gigadb, checkpoints, training_cache, graz_json, cho_json):
    models, replay = validation_replay.replay(checkpoints, training_cache)
    original_report = json.loads(graz_json.read_bytes())
    references = dict(source=original_report["sourceTest"], graz=original_report["external"],
                      cho=json.loads(cho_json.read_bytes())["external"])
    validation = {k: dict(epochs=[meta["epoch"] for _, meta in v],
                          meanLoss=float(np.mean([meta["validation"] for _, meta in v])))
                  for k, v in models.items()}
    # Both frozen extractors share the same source module. Scope the lossless
    # reader to source extraction only. It still verifies every original digest.
    with patch.object(eeg.source, "verified", packed_imagery.recording):
        training, held = eeg.physionet(private(phys))
        original = enc.phys(phys, False)
    days, _ = eeg.graz(private(bnci))
    targets = {"graz": [a+b for a, b in zip(days["T"], days["E"])]}
    targets["cho"], _ = cho.cohort(private(gigadb))
    # Encoder input is ordered by split hash, original rows by the source listing.
    def signature(rows):
        return hashlib.sha256(np.array([r["post"] for r in rows]).tobytes()).digest()
    by_hash = {signature(rows): rows for rows in held}
    ensure(len(by_hash) == len(held), "Duplicate held-out source features")
    targets["source"] = [by_hash[signature(rows)] for rows in original]
    studies = {}
    for key, reference in targets.items():
        if key == "graz":
            people = graz(private(bnci))
        elif key == "cho":
            people, _ = cho.cohort(private(gigadb), enc.preprocess)
        else:
            people = original
        ensure(list(map(len, people)) == list(map(len, reference)), "Participant boundaries changed")
        for k in ("label", "spatial", "post"):
            np.testing.assert_array_equal(eeg.column(people, k), eeg.column(reference, k))
        scores = {}
        for window, fitted in models.items():
            # Stack one window at a time without an intermediate float64 copy.
            feature = {"pre": "before", "post": "after"}[window]
            x = enc.torch.from_numpy(np.stack([row.pop(feature) for group in people for row in group])[:, None])
            ensure(x.dtype == enc.torch.float32 and x.shape[1:] == (1, 10, 320), "Unexpected encoder tensor")
            samples = []
            for j, (net, _) in enumerate(fitted, 1):
                samples.append(enc.probabilities(net, x).numpy())
                if j % 10 == 0:
                    print(key, window, j, "of", len(fitted), file=sys.stderr, flush=True)
            scores[window] = np.stack(samples)
            del x
            ensure(np.isfinite(scores[window]).all(), "Invalid held-out probability")
        spatial = eeg.assess(training, people, ("spatial",))["spatial"]
        result = summarize(people, scores, spatial)
        expected = references[key]
        ensure(result["trials"] == expected["trials"] and result["participants"] == expected["participants"]
               and result["models"]["spatial"]["confusion"] == expected["models"]["spatial"]["confusion"],
               "Original held-out trials changed")
        studies[key] = result
        del people, scores
        print(key, "verified", file=sys.stderr, flush=True)
    return dict(schema="cerbro-encoder-transfer-v1", training=enc.identity(), validation=validation,
                innerReplay=replay, studies=studies, protocol=enc.PROTOCOL, fits=100, files=397,
                sha256={p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in
                        (Path(__file__), Path(cho.__file__), Path(validation_replay.__file__),
                         Path(eeg_training_cache.__file__), Path(eeg_fit_audit.__file__),
                         Path(packed_imagery.__file__), cho.cho_fetch.LOCK, eeg.graz_fetch.LOCK)},
                attribution="PhysioNet EEGMMIDB 1.0.0, Schalk G (2009), ODC-By 1.0, doi:10.13026/C28G6P. "
                "BNCI 001-2014, Brunner et al., Graz University of Technology, CC BY-ND 4.0. "
                "Cho et al. (2017), GigaDB, doi:10.5524/100295.",
                limitations="Exploratory after seeing Graz results. Training starts are not independent studies. "
                "Directional cue prediction only. No clinical use.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("phys", "graz", "cho", "checkpoints", "graz_json", "cho_json"):
        parser.add_argument(key, type=Path)
    parser.add_argument("--training-cache", required=True, type=Path)
    args = parser.parse_args()
    enc.setup()
    print(json.dumps(analyze(args.phys, args.graz, args.cho, args.checkpoints,
                             args.training_cache, args.graz_json, args.cho_json),
                     allow_nan=False, sort_keys=True, indent=2))
