"""CEEG-FU1. Offline CPU diagnostics and sealed OpenBMI evaluation of existing fits."""

import argparse
import json
import os
import re
import sys
import time
from collections import Counter
from datetime import UTC, datetime
from hashlib import sha256
from pathlib import Path
from unittest.mock import patch

import eeg_interventions as core
import numpy as np
import openbmi_offline as fresh
import scipy
from eeg_interventions import require
from openbmi_offline import digest
from physionet_fetch import private

ROOT = Path(__file__).resolve().parents[1]
PLAN = (
    "docs/EEG-FOLLOWUP.md",
    "scripts/eeg_interventions.py",
    "scripts/openbmi_offline.py",
    "scripts/eeg_followup.py",
)
SCHEMA = "cerbro-eeg-followup-v2"
COHORTS = ("source", "graz", "cho")
REFERENCE = "web/lib/encoder-evaluation.mjs"
# Immutable December 24 aggregate. The separate Workbench run is not interchangeable.
PUBLISHED = "db7415bd0d601ddc28c0efde318efb3761ef04bf74134d7b0fff394e3a44da27"
READERS = {
    "cho_fetch.py": "477c0ae1071a25e642667f75da127b49769aed6048364a59c765f95db82feb55",
    "graz_fetch.py": "48507d2382438a5ac26fae417aedf8b744382667a72f32035e05827d3913371d",
    "physionet_controls.py": "533d7f9107e6595657de32569fd882a6488abc0704f4f69e7e73ac61a84da83b",
    "requirements-transfer.txt": "a572a98cdf5c62a8f4ec00748b187e3acb4acac621fb0c4136855dad127e1743",
}


def verify_reference(repo=ROOT):
    p = repo / REFERENCE
    require(
        p.is_file() and not p.is_symlink() and digest(p) == PUBLISHED, "historical evaluation changed"
    )
    report = json.loads(p.read_text().split("export const evaluation = ")[1].strip().rstrip(";"))
    pins = {**READERS, **report["training"]["hashes"], **report["sha256"]}
    for name, expected in pins.items():
        f = repo / "scripts" / name
        require(
            f.is_file() and not f.is_symlink() and digest(f) == expected,
            "frozen dependency changed: " + name,
        )
    return report


def identity():
    return {name: digest(ROOT / name) for name in PLAN} | {REFERENCE: PUBLISHED}


def private_input(path, cap):
    private(path.parent)
    require(
        path.is_file() and not path.is_symlink() and 0 < path.stat().st_size <= cap,
        "invalid private input",
    )
    return path


def check_destination(path):
    private(path.parent)
    require(not path.exists() and not path.is_symlink(), "output must be new")


def write_new(path, data):
    check_destination(path)
    payload = json.dumps(data, allow_nan=False, indent=2, sort_keys=True) + "\n"
    with open(path, "x", opener=lambda name, flags: os.open(name, flags, 0o600)) as stream:
        stream.write(payload)


def provenance(args):
    path = private(args.checkpoints)
    hashes = {}
    for window in ("pre", "post"):
        for seed in range(6100, 6150):
            name = f"{window}-{seed}.npz"
            hashes[name] = digest(private_input(path / name, 1_000_000))
    return dict(
        plan=identity(),
        checkpointSha256=hashes,
        trainingCacheFileSha256=digest(private_input(args.training_cache, 70_000_000)),
    )


def original_windows(enc, eeg, scorer, packed, cohort, root, training=False):
    """Unmodified readers, capturing native windows only inside extraction.

    Never suspend a generator with enc.preprocess patched: inference outside
    extraction must still compare against the actual frozen normalizer.
    """

    def raw(window):
        return core.native(window).copy()

    require(cohort in COHORTS and (not training or cohort == "source"), "invalid cohort for extraction")
    root = private(root)
    if cohort == "cho":
        groups = scorer.cho_groups(root)
        while True:
            with patch.object(enc, "preprocess", raw):
                group = next(groups, None)
            if group is None:
                return
            yield group
    else:
        with patch.object(enc, "preprocess", raw):
            if cohort == "source":
                with patch.object(eeg.source, "verified", packed.recording):
                    people = enc.phys(root, training)
            else:
                people = scorer.graz(root)
        yield from people


def train_source(enc, eeg, scorer, cache, packed, phys):
    groups = list(original_windows(enc, eeg, scorer, packed, "source", phys, True))
    x = {
        k: np.ascontiguousarray(np.stack([enc.preprocess(r[f]) for g in groups for r in g])[:, None])
        for k, f in (("pre", "before"), ("post", "after"))
    }
    y = np.asarray([r["label"] for g in groups for r in g])
    ids = np.repeat(np.arange(len(groups)), list(map(len, groups))).astype("<i8")
    arrays = dict(**x, y=(y == 1).astype("<f4"), ids=ids)
    require(cache.digest(arrays) == cache.PIN, "source training arrays no longer match frozen cache")
    return groups, y


def spatial_cov(eeg, cho, w):
    return (
        cho.spectral(w)[1]
        if w.shape[-1] == 1024
        else (core.covariances(w) if w.shape[-1] == 2000 else eeg.features(w)[1])
    )


def score(enc, eeg, cho, models, training, train_y, groups, cohort):
    require(cohort in (*COHORTS, "openbmi"), "unknown cohort")
    samples = {"source": 320, "graz": 500, "cho": 1024, "openbmi": 2000}[cohort]
    require(np.array_equal(train_y, [r["label"] for g in training for r in g]), "source labels disagree")
    variants = core.VARIANTS + core.MONTAGE + (core.SOURCE_ONLY if cohort == "source" else ())
    # Fresh endpoint is deliberately limited to the fixed original + band ablation.
    if cohort == "openbmi":
        variants = ("band8_30",)
    spatial_arms = {
        "spatial": ("after", "original"),
        "spatial_pre": ("before", "original"),
        "spatial_band8_30": ("after", "band8_30"),
    }
    if "overlap" in variants:
        spatial_arms["spatial_overlap"] = ("after", "overlap")
    if "mask_fc_cp" in variants:
        spatial_arms["spatial_mask_fc_cp"] = ("after", "mask_fc_cp")

    def feature(w, variant, study):
        return (
            spatial_cov(eeg, cho, w)
            if variant == "original"
            else core.covariances(core.common_signal(w, variant, study))
        )

    t_cov = {
        name: np.stack([feature(row[field], v, "source") for g in training for row in g])
        for name, (field, v) in spatial_arms.items()
    }
    labels = []
    ids = []
    h_cov = {k: [] for k in spatial_arms}
    pred = {"encoder_pre": [], "encoder_post": []}
    pred.update({"encoder_" + v: [] for v in variants})
    pending = []
    profiles = {"pre": [], "post": []}

    def batch(rows):
        for name, window, variant in [
            ("encoder_pre", "pre", "original"),
            ("encoder_post", "post", "original"),
        ] + [("encoder_" + v, "post", v) for v in variants]:
            field = "before" if window == "pre" else "after"
            arr = np.stack([core.transform(r[field], variant, cohort) for r in rows])
            if variant == "original" and cohort != "openbmi":
                reference = np.stack([enc.preprocess(r[field]) for r in rows])
                require(
                    np.array_equal(arr, reference),
                    "standalone preprocessing differs from frozen reference",
                )
            x = enc.torch.from_numpy(arr[:, None])
            p = np.stack([enc.probabilities(net, x).numpy() for net, _ in models[window]])
            require(
                p.shape == (50, len(rows)) and np.isfinite(p).all() and np.all((p >= 0) & (p <= 1)),
                "invalid ensemble inference",
            )
            pred[name].append(np.where(p.mean(axis=0) >= 0.5, 1, -1))
        for name, (field, v) in spatial_arms.items():
            h_cov[name].extend(feature(r[field], v, cohort) for r in rows)

    for i, g in enumerate(groups):
        require({row["label"] for row in g} == {-1, 1}, "participant missing one class")
        require(
            all(row[k].shape == (10, samples) for row in g for k in ("before", "after")),
            "cohort sampling changed",
        )
        for w, field in (("pre", "before"), ("post", "after")):
            profiles[w].append(np.stack([core.profile(r[field]) for r in g]).mean(axis=0))
        for row in g:
            labels.append(row["label"])
            ids.append(i)
            pending.append(row)
            if len(pending) == 128:
                batch(pending)
                pending = []
    if pending:
        batch(pending)
    require(len(labels) > 0, "no eligible trials")
    pred = {name: np.concatenate(p) for name, p in pred.items()}
    for name in spatial_arms:
        pred[name] = eeg.decode(t_cov[name], train_y, np.stack(h_cov[name]))
    result = core.summarize(labels, pred, ids)
    result["sampleRateHz"] = samples // 2
    result["acquisition_profile"] = {
        w: dict(zip(core.PROFILE_KEYS, np.stack(v).mean(axis=0).tolist())) for w, v in profiles.items()
    }
    return result


def audit_group(data):
    n = len(data["marker"])
    counts = {key: Counter() for key in ("gain32", "gain1", "flags_only")}
    for side in ("left", "right"):
        x = data[side]
        core.require(x.shape == (14, n * 3584), "unsupported cache shape")
        bad = set(data[side + "_voltage"]) | set(data[side + "_mi"])
        for i in range(n):
            if i in bad:
                continue
            a = 3584 * i
            pre = x[:10, a : a + 1024].astype(float)
            post = x[:10, a + 1408 : a + 2432].astype(float)
            core.require(np.isfinite(pre).all() and np.isfinite(post).all(), "nonfinite trial")
            counts["flags_only"][side] += 1
            for gain in (1, 32):
                if core.qc(pre / gain, post / gain):
                    counts["gain" + str(gain)][side] += 1
    return counts


def cho_qc(args):
    import cho_fetch

    summary = {k: Counter() for k in ("gain32", "gain1", "flags_only")}
    for name, meta in cho_fetch.manifest().items():
        data = cho_fetch.read_cache(private(args.target), name, meta)
        for k, c in audit_group(data).items():
            if min(c["left"], c["right"]) >= 20:
                summary[k]["people"] += 1
                summary[k]["trials"] += sum(c.values())
            else:
                summary[k]["excluded_people"] += 1
        del data
    require(
        (summary["gain32"]["people"], summary["gain32"]["trials"]) == (50, 9676)
        and (summary["flags_only"]["people"], summary["flags_only"]["trials"]) == (50, 9708)
        and summary["gain1"]["people"] == 0,
        "Cho QC totals changed",
    )
    write_new(
        args.output,
        dict(
            schema=SCHEMA,
            stage="cho-qc",
            counts=summary,
            plan=identity(),
            original_counts_reproduced=True,
            scope="QC only, no model scores",
        ),
    )


def diagnostic_hashes(args, ref, prov):
    hashes = {}
    for cohort, path in zip(COHORTS, args.diagnostics, strict=True):
        path = private_input(path, 512_000)
        raw = path.read_bytes()
        r = json.loads(raw)
        require(
            r["schema"] == SCHEMA
            and r["stage"] == "diagnostic"
            and r["cohort"] == cohort
            and r["original_reproduced"] is True
            and r["provenance"] == prov,
            "missing or incompatible diagnostic",
        )
        verify_replay(r["validation_replay"])
        core.verify_original(r["results"], ref["studies"][cohort])
        variants = core.VARIANTS + core.MONTAGE + (core.SOURCE_ONLY if cohort == "source" else ())
        expected = {
            "spatial",
            "spatial_pre",
            "spatial_band8_30",
            "spatial_overlap",
            "spatial_mask_fc_cp",
            "encoder_pre",
            "encoder_post",
        } | {"encoder_" + v for v in variants}
        require(set(r["results"]["models"]) == expected, "incomplete diagnostic arms")
        hashes[cohort] = sha256(raw).hexdigest()
    return hashes


def verify_replay(audit):
    require(
        audit["complete"] is True
        and audit["verified"] == {"pre": 50, "post": 50}
        and audit["pairedByFold"] == [10] * 5
        and 0 <= audit["maxAbsoluteError"] <= 1e-12,
        "all 100 original fits must replay",
    )


def seal_or_check(args, ref, prov):
    hashes = diagnostic_hashes(args, ref, prov)
    header = dict(
        schema=SCHEMA,
        stage="fresh-seal",
        cohort="openbmi",
        no_previous_scoring=True,
        terms_reviewed=True,
        provenance=prov,
        diagnostic_report_sha256=hashes,
    )
    if args.command == "seal-fresh":
        require(
            args.attest_unseen is True and args.attest_terms_reviewed is True,
            "explicit custodian review required before sealing",
        )
        manifest = fresh.lock(private(args.target))
        require(len({m["sha256"] for m in manifest.values()}) == 108, "duplicate fresh file content")
        write_new(args.output, dict(header, file_manifest=manifest))
        print("Record this seal digest privately:", digest(args.output))
        return
    lock = private_input(args.lock, 512_000)
    require(
        re.fullmatch("[0-9a-f]{64}", args.seal_sha256) and digest(lock) == args.seal_sha256,
        "expected approved seal digest",
    )
    sealed = json.loads(lock.read_bytes())
    manifest = sealed.pop("file_manifest")
    require(sealed == header and digest(lock) == args.seal_sha256, "fresh seal mismatch")
    return manifest


def consume(lock, seal_sha256):
    # Receipt is tied to the approved digest, so renaming a seal does not reset it.
    destination = lock.parent / ("consumed-" + seal_sha256 + ".json")
    write_new(
        destination,
        dict(
            schema=SCHEMA,
            sealSha256=seal_sha256,
            utc=datetime.now(UTC).isoformat(),
            status="evaluation_started_do_not_reuse",
        ),
    )


def run(args):
    start = time.monotonic()
    ref = verify_reference()
    if args.command == "verify":
        print("Verified 17 dependency hashes and December 24 reference", PUBLISHED)
        return
    check_destination(args.output)
    if args.command == "cho-qc":
        return cho_qc(args)
    prov = provenance(args)
    if args.command in ("fresh", "seal-fresh"):
        manifest = seal_or_check(args, ref, prov)
        if args.command == "seal-fresh":
            return
    import cho_study as cho
    import eeg_encoder as enc
    import eeg_encoder_score as scorer
    import eeg_training_cache as cache
    import eeg_transfer as eeg
    import eeg_validation_replay as replay
    import packed_imagery as packed

    enc.setup()
    require(
        str(enc.torch.__version__) == ref["training"]["torch"]
        and np.__version__ == "2.3.5"
        and scipy.__version__ == "1.17.0"
        and eeg.mne.__version__ == "1.10.2",
        "restore the reference CPU software stack",
    )
    require(
        tuple(eeg.mi.CHANNELS) == core.CHANNELS and tuple(eeg.mi.BANDS) == core.BANDS, "montage changed"
    )
    models, audit = replay.replay(args.checkpoints, args.training_cache)
    verify_replay(audit)
    training, train_y = train_source(enc, eeg, scorer, cache, packed, args.phys)
    if args.command == "diagnose":
        cohort = args.cohort
        root = args.phys if cohort == "source" else args.target
        require(root is not None, "target folder required")
        groups = original_windows(enc, eeg, scorer, packed, cohort, root)
        result = score(enc, eeg, cho, models, training, train_y, groups, cohort)
        core.verify_original(result, ref["studies"][cohort])
        report = dict(stage="diagnostic", cohort=cohort, original_reproduced=True, results=result)
    else:
        root = private(args.target)
        require(fresh.lock(root) == manifest, "fresh manifest changed")
        consume(args.lock, args.seal_sha256)
        counts = Counter()
        groups = fresh.groups(root, manifest, counts)
        result = score(enc, eeg, cho, models, training, train_y, groups, "openbmi")
        require(
            result["participants"] >= 30 and counts["hand"] == 10800,
            "fresh eligibility/inventory failed",
        )
        require(
            result["trials"]
            + sum(counts[k] for k in ("timing", "nonfinite", "amplitude", "trials_excluded_eligibility"))
            == 10800,
            "fresh trial accounting mismatch",
        )
        report = dict(
            stage="fresh",
            cohort="openbmi",
            results=result,
            audit=dict(counts),
            sealSha256=args.seal_sha256,
        )
    require(provenance(args) == prov and verify_reference() == ref, "input/model fingerprint changed")
    report.update(
        schema=SCHEMA,
        provenance=prov,
        validation_replay=audit,
        software=dict(
            python=sys.version.split()[0],
            numpy=np.__version__,
            scipy=scipy.__version__,
            torch=str(enc.torch.__version__),
            mne=eeg.mne.__version__,
        ),
        elapsed_seconds=round(time.monotonic() - start, 2),
        attribution=ref["attribution"]
        + (" Lee et al., GigaDB 10.5524/100542." if args.command == "fresh" else ""),
        scope="conditional participant intervals, research cue classification only",
    )
    write_new(args.output, report)


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("verify")
    for cmd in ("cho-qc", "diagnose", "seal-fresh", "fresh"):
        p = commands.add_parser(cmd)
        p.add_argument("--output", type=Path, required=True)
        p.add_argument("--target", type=Path, required=cmd != "diagnose")
        if cmd == "cho-qc":
            continue
        p.add_argument("--checkpoints", type=Path, required=True)
        p.add_argument("--training-cache", type=Path, required=True)
        if cmd != "seal-fresh":
            p.add_argument("--phys", type=Path, required=True)
        if cmd == "diagnose":
            p.add_argument("--cohort", choices=COHORTS, required=True)
        else:
            p.add_argument(
                "--diagnostics", nargs=3, type=Path, required=True, metavar=("SOURCE", "GRAZ", "CHO")
            )
            if cmd == "seal-fresh":
                p.add_argument(
                    "--attest-unseen",
                    action="store_true",
                    required=True,
                    help="custodian confirms unused cohort and no tuning",
                )
                p.add_argument("--attest-terms-reviewed", action="store_true", required=True)
            else:
                p.add_argument("--lock", type=Path, required=True)
                p.add_argument("--seal-sha256", required=True)
    run(parser.parse_args())


if __name__ == "__main__":
    main()
