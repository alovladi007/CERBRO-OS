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


def cho_groups(root):
    """Transform one eligible recording at a time, in frozen manifest order."""
    audit = Counter()
    for name, meta in cho.cho_fetch.manifest().items():
        data = cho.cho_fetch.read_cache(root, name, meta)
        group = cho.trials(data, audit, enc.preprocess)
        del data
        if all(sum(r["label"] == label for r in group) >= 20 for label in (-1, 1)):
            yield group


def aligned_batches(people, reference):
    """Keep the original 128-trial batch boundaries even across participants."""
    pending = []
    for group, original in zip(people, reference, strict=True):
        ensure(len(group) == len(original) > 0, "Participant boundaries changed")
        for key in ("label", "pre", "post", "spatial"):
            ensure(all(np.array_equal(row[key], ref[key]) for row, ref in zip(group, original)),
                   "Trial features or labels changed")
        for row in group:
            pending.append(row)
            if len(pending) == 128:
                yield pending
                pending = []
    if pending:
        yield pending


def predict(people, reference, models):
    """Hold one batch of signals and the study probability matrix in memory."""
    trials = sum(map(len, reference))
    ensure(trials > 0 and set(models) == set(enc.WINDOWS), "Invalid study design")
    scores = {key: np.empty((len(fitted), trials), dtype=np.float64)
              for key, fitted in models.items()}
    offset = 0
    for rows in aligned_batches(people, reference):
        end = offset + len(rows)
        for window, feature in (("pre", "before"), ("post", "after")):
            x = enc.torch.from_numpy(np.stack([row[feature] for row in rows])[:, None])
            ensure(x.dtype == enc.torch.float32 and x.shape[1:] == (1, 10, 320) and
                   enc.torch.isfinite(x).all().item(), "Unexpected encoder tensor")
            for i, (net, _) in enumerate(models[window]):
                scores[window][i, offset:end] = enc.probabilities(net, x).numpy()
        offset = end
    ensure(offset == trials and all(np.isfinite(a).all() and np.all((0 <= a) & (a <= 1))
                                    for a in scores.values()), "Invalid held-out probability")
    return scores


def summarize(people, predictions, spatial):
    ensure(set(predictions) == set(enc.WINDOWS) and
           all(a.shape == (50, sum(map(len, people))) for a in predictions.values()),
           "Expected 50 fits per window")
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


def analyze(phys, bnci, gigadb, checkpoints, training_cache, graz_json, cho_json, *, mapped=False):
    models, replay = validation_replay.replay(checkpoints, training_cache, mapped=mapped)
    raw_graz, raw_cho = graz_json.read_bytes(), cho_json.read_bytes()
    original_report, cho_report = json.loads(raw_graz), json.loads(raw_cho)
    ensure(original_report["schema"] == "cerbro-eeg-transfer-v1" and
           original_report["protocol"] == eeg.PROTOCOL and
           cho_report["schema"] == "cerbro-cho-transfer-v1" and
           cho_report["protocol"] == cho.PROTOCOL, "Reference protocol mismatch")
    references = dict(source=original_report["sourceTest"], graz=original_report["external"],
                      cho=cho_report["external"])
    validation = {k: dict(epochs=[meta["epoch"] for _, meta in v],
                          meanLoss=float(np.mean([meta["validation"] for _, meta in v])))
                  for k, v in models.items()}
    # Both frozen extractors share the same source module. Scope the lossless
    # reader to source extraction only. It still verifies every original digest.
    with patch.object(eeg.source, "verified", packed_imagery.recording):
        training, held = eeg.physionet(private(phys))
        original = enc.phys(phys, False)
    # Encoder input is ordered by split hash, original rows by the source listing.
    def signature(rows):
        return hashlib.sha256(np.array([r["post"] for r in rows]).tobytes()).digest()
    by_hash = {signature(rows): rows for rows in held}
    ensure(len(by_hash) == len(held), "Duplicate held-out source features")
    source_reference = [by_hash[signature(rows)] for rows in original]
    ensure(len(source_reference) == len(held) == len({id(p) for p in source_reference}),
           "Non-bijective source alignment")
    studies = {}
    for key, expected in references.items():
        if key == "source":
            reference, people = source_reference, original
            del source_reference, original, by_hash, held
        elif key == "graz":
            days, _ = eeg.graz(private(bnci))
            reference = [a+b for a, b in zip(days["T"], days["E"], strict=True)]
            del days
            people = graz(private(bnci))
        else:
            reference, _ = cho.cohort(private(gigadb))
            people = cho_groups(private(gigadb))
        ensure(len(reference) == expected["participants"] and
               sum(map(len, reference)) == expected["trials"], "Original cohort changed")
        spatial = eeg.assess(training, reference, ("spatial",))["spatial"]
        ensure(spatial.sum(axis=0).tolist() == expected["models"]["spatial"]["confusion"],
               "Original spatial baseline changed")
        scores = predict(people, reference, models)
        studies[key] = summarize(reference, scores, spatial)
        del people, scores, reference
        print(key, "verified", file=sys.stderr, flush=True)
    return dict(schema="cerbro-encoder-transfer-v1", training=enc.identity(), validation=validation,
                referenceSha256=dict(transfer=hashlib.sha256(raw_graz).hexdigest(),
                                     cho=hashlib.sha256(raw_cho).hexdigest()),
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
    parser.add_argument("--mapped", action="store_true",
                        help="Use private memory maps for the uncompressed training cache")
    args = parser.parse_args()
    enc.setup()
    print(json.dumps(analyze(args.phys, args.graz, args.cho, args.checkpoints,
                             args.training_cache, args.graz_json, args.cho_json, mapped=args.mapped),
                     allow_nan=False, sort_keys=True, indent=2))
