"""Joint transfer errors for the frozen PhysioNet models. Aggregate release only."""
import argparse
from hashlib import sha256
import json
import os
from pathlib import Path
import sys

import numpy as np

import eeg_transfer as study
import imagery_overlap as imagery
from physionet_fetch import ensure, private
import verify_transfer as independent

ROOT = Path(__file__).resolve().parents[1]
COMPARISONS = {"spatial-post": ("post", "spatial"),
               "spatial-earlySpatial": ("earlySpatial", "spatial"),
               "spatial-sequence": ("sequence", "spatial"),
               "post-pre": ("pre", "post")}
OUTCOMES = ("bothCorrect", "corrected", "lost", "bothWrong")
DRAWS, SEED = 10000, 742


def read_module(name, symbol):
    text = (ROOT/"web/lib"/name).read_text(encoding="utf-8")
    return json.loads(text.split("export const "+symbol+" = ", 1)[1].strip().removesuffix(";"))


def reference():
    ref = read_module("eeg-transfer-evidence.mjs", "evidence")
    ensure(ref["protocol"] == study.PROTOCOL and ref["sourceStudy"] == study.source.PIN,
           "Transfer protocol mismatch")
    files = [study.graz_fetch.LOCK, Path(study.__file__), Path(study.mi.__file__),
             Path(study.baseline.__file__), Path(study.source.__file__), Path(study.graz_fetch.__file__)]
    ensure({p.name: sha256(p.read_bytes()).hexdigest() for p in files} == ref["sha256"],
           "Frozen input or code changed")
    return ref


def compare(a, b):
    ensure(type(a) is type(b), "Value type mismatch")
    if isinstance(a, dict):
        ensure(a.keys() == b.keys(), "Unexpected summary fields")
        for k in b:
            compare(a[k], b[k])
    elif isinstance(a, list):
        ensure(len(a) == len(b), "Length mismatch")
        for x, y in zip(a, b, strict=True):
            compare(x, y)
    elif isinstance(a, float):
        ensure(abs(a-b) <= 1e-12, "Numerical mismatch")
    else:
        ensure(a == b, "Unexpected summary")


def cells(labels, first, second, people, n):
    ensure(labels.shape == first.shape == second.shape == people.shape and labels.ndim == 1
           and all(np.isin(v, (-1, 1)).all() for v in (labels, first, second))
           and np.array_equal(np.unique(people), np.arange(n)), "Unaligned predictions")
    a, b = (first == labels), (second == labels)
    index = people*8 + 4*(labels == 1) + (~a).astype(int) + 2*(~b)
    table = np.bincount(index, minlength=n*8).reshape(n, 2, 4)
    ensure((table.sum(axis=-1) > 0).all(), "Absent hand")
    # Second tally uses explicit masks by side and person, avoiding encoded indices.
    for side, y in enumerate((-1, 1)):
        for col, mask in enumerate((a & b, b & ~a, a & ~b, ~(a | b))):
            direct = np.bincount(people[(labels == y) & mask], minlength=n)
            ensure(np.array_equal(table[:, side, col], direct), "Cell disagreement")
    return table


def summarize(table, sample, weights):
    n = len(table)
    ensure(table.shape == (n, 2, 4) and table.dtype.kind == "i" and
           np.all((table >= 0) & (table <= 5000)) and np.all(table.sum(axis=2) > 0),
           "Invalid hand pairs")
    totals = table.sum(axis=2)
    correction, loss = table[:, :, 1], table[:, :, 2]
    changed = (correction+loss).sum(axis=1)
    net = (correction-loss).sum(axis=1)
    balanced = ((correction-loss)/totals).mean(axis=1)
    size = totals.sum(axis=1)
    resampled = weights @ size
    direct_size = size[sample].sum(axis=1)
    summary = dict(rows=[dict(zip(OUTCOMES, row, strict=True)) for row in table.sum(axis=0).tolist()])
    for name, numerator in (("changed", changed), ("pooled", net), ("balanced", balanced)):
        if name == "balanced":
            point = numerator.mean()
            values = (weights @ numerator)/n
            direct = numerator[sample].mean(axis=1)
        else:
            point = numerator.sum()/size.sum()
            values = (weights @ numerator)/resampled
            direct = numerator[sample].sum(axis=1)/direct_size
        np.testing.assert_allclose(values, direct, rtol=0, atol=1e-12)
        summary[name] = dict(value=float(point), bootstrap95=np.quantile(direct, [.025, .975]).tolist())
    return summary


def cohort(training, held, ref):
    n = len(held)
    lengths = list(map(len, held))
    people = np.repeat(np.arange(n), lengths)
    y = study.column(training, "label")
    truth = study.column(held, "label")
    predictions, matrices = {}, {}
    for key in study.FEATURES:
        x, z = study.column(training, key), study.column(held, key)
        pred = study.decode(x, y, z)
        ensure(np.array_equal(pred, independent.independent_decode(x, y, z)), "Decoder disagreement")
        predictions[key] = pred
        parts = np.split(pred, np.cumsum(lengths)[:-1])
        matrices[key] = np.stack([study.mi.matrix(p, q) for p, q in zip(held, parts, strict=True)])
    compare(study.summarize(matrices), ref)
    sample = np.random.default_rng(SEED).integers(n, size=(DRAWS, n))
    weights = np.zeros_like(sample)
    np.add.at(weights, (np.arange(DRAWS)[:, None], sample), 1)
    out = {}
    for key, (a, b) in COMPARISONS.items():
        table = cells(truth, predictions[a], predictions[b], people, n)
        for method, extra in ((a, 2), (b, 1)):
            check = np.diagonal(matrices[method], axis1=1, axis2=2)
            ensure(np.array_equal(check, table[:, :, 0]+table[:, :, extra]), "Hand margin drift")
        out[key] = summarize(table, sample, weights)
        if key in ref["differences"]:
            item = out[key]["balanced"]
            compare(dict(change=item["value"], bootstrap95=item["bootstrap95"]), ref["differences"][key])
    return dict(participants=n, trials=len(truth), comparisons=out)


def spatial_features(raw, local, events, accepted):
    """Enrich the original accepted rows without expanding the private release on disk."""
    eeg = study.electrodes(raw)
    ensure(np.array_equal(study.local(eeg), local), "Channel order mismatch")
    onsets = [at for at, _, code in events if code != "T0"]
    for row in accepted:
        index = row["sequence"][1]-1
        ensure(0 <= index < len(onsets), "Unknown cue position")
        for scalar, name, offset in (("post","spatial",120), ("pre","earlySpatial",-360)):
            first = onsets[index]+offset
            value, covariance = study.features(eeg[:,first:first+320])
            ensure(np.allclose(value,row[scalar],rtol=0,atol=1e-9), "Spectrum mismatch")
            row[name] = covariance


def source_groups(root):
    root = private(root)
    if any(root.glob("*.edf.z")):
        return imagery.groups(root, imagery.reference(), enrich=spatial_features)
    return study.physionet(root)


def replay(phys, graz=None):
    ref = reference()
    training, held = source_groups(phys)
    compare(dict(people=len(training), trials=sum(map(len, training))), ref["sourceTraining"])
    groups = dict(source=cohort(training, held, ref["sourceTest"]))
    anchor = read_module("imagery-pairs-evidence.mjs", "measured")
    compare(groups["source"]["comparisons"]["post-pre"]["rows"], anchor["pairs"]["timing"])
    if graz is not None:
        days, audit = study.graz(private(graz))
        compare(audit, ref["audit"])
        both = [a+b for a, b in zip(days["T"], days["E"], strict=True)]
        groups["external"] = cohort(training, both, ref["external"])
    return dict(schema="cerbro-transfer-pairs-v1", protocol=ref["protocol"], indexSha256=ref["sourceStudy"],
                attribution=ref["attribution"], sides=["left", "right"], cohorts=groups,
                bootstrap=dict(seed=SEED, draws=DRAWS, unit="participant"))


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("phys", type=Path)
    parser.add_argument("--graz", type=Path, help="Include both days of the original external cohort")
    args = parser.parse_args()
    try:
        print(json.dumps(replay(args.phys, args.graz), allow_nan=False, indent=2))
    except (ValueError, AssertionError, KeyError, IndexError, RuntimeError, TypeError, OSError, ImportError):
        sys.exit("No aggregate released. Check the study versions, original inputs and numerical agreement.")
