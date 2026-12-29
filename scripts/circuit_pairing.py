"""Return-inclusive pairing contrasts on private session-averaged graphs.

Only summary distances and group jackknife moments leave this process. See
docs/CIRCUIT-PAIRING-PLAN.md for the fixed design, endpoints and limits.
"""
from hashlib import sha256
import json
import math
import os
from pathlib import Path
import re
import resource
import sys

HERE = Path(__file__).resolve()
ROOT = HERE.parents[1]
PLAN = ROOT / "docs/CIRCUIT-PAIRING-PLAN.md"
PLAN_SHA = "bdcf250a115034c0a1b586d5133b8fceb843165da0e224fc6729461d962cfffc"
PROTOCOL = "71c2fa82178a7a2873b876f4a23be8463b3af06d"
READER = "a8bfeb095a26a55796cd503dbe5e41ccb2087c76d697f7a8ef2dbfc20bbfe782"
MODEL = "a2d9038899f6ff799a600ef8a2847eb737e8a0b6dbb04ec07eb4c83bde0e807b"
METHODS = ("scripts/circuit_pairing.py", "scripts/circuit_pairing_model.py",
           "tests/test_circuit_pairing.py", "tests/test_circuit_pairing_model.py")
KEYS = ("primary", "secondary")
if __name__ == "__main__":
    os.umask(0o077)
    for key in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS",
                "BLIS_NUM_THREADS", "VECLIB_MAXIMUM_THREADS"):
        os.environ[key] = "1"
sys.path.insert(0, str(HERE.parent))

import numpy as np
from scipy.spatial.distance import cdist
import connectome_calibration as cc
import circuit_pairing_model as model

require = cc.require


def locks():
    require(cc.digest(PLAN) == PLAN_SHA and cc.digest(HERE.with_name("connectome_calibration.py")) == READER
            and Path(cc.__file__).resolve() == HERE.with_name("connectome_calibration.py")
            and Path(model.__file__).resolve() == HERE.with_name("circuit_pairing_model.py"), "Changed plan or reader")
    deps = {**cc.pins(), "scripts/connectome_calibration.py": READER,
            "docs/CONNECTOME-CALIBRATION-PLAN.md": cc.PLAN_SHA}
    hashes = {name: cc.digest(ROOT/name) for name in METHODS}
    require(hashes[METHODS[1]] == MODEL, "Changed model")
    lock = sha256(json.dumps(hashes, sort_keys=True, separators=(",", ":")).encode("ascii")).hexdigest()
    return deps, hashes, lock


def means(a):
    paired, mismatch, template = map(float, a)
    require(all(0 <= v <= 1+1e-12 for v in (paired, mismatch, template)), "Invalid mean distance")
    return dict(paired=paired, mismatched=mismatch, template=template,
                primary=mismatch-paired, secondary=template-paired)


def compare(eeg, fmri, checks):
    """For target i, row i gives TV to every EEG donor j, averaged over sources."""
    n, d, width = eeg.shape
    require(n >= 2 and d == width and d > 0 and eeg.shape == fmri.shape)
    for a in eeg, fmri:
        require(a.dtype == np.float64 and np.isfinite(a).all() and a.min() >= 0
                and np.max(np.abs(a.sum(axis=1)-1)) <= model.TOL, "Invalid kernel")
    distances = cdist(fmri.reshape(n, -1), eeg.reshape(n, -1), metric="cityblock")/(2*d)
    references = (fmri.sum(axis=0)-fmri)/(n-1)
    template = np.abs(fmri-references).sum(axis=(1, 2))/(2*d)
    # Sum over destinations before averaging starting columns. Compare every
    # row to an independent calculation, including the explicitly pooled template.
    for i, target in enumerate(fmri):
        other = np.delete(fmri, i, axis=0).mean(axis=0)
        all_eeg = .5*np.abs(eeg-target).sum(axis=1).mean(axis=1)
        template_check = .5*np.abs(other-target).sum(axis=0).mean()
        checks["distanceMax"] = max(checks["distanceMax"], float(np.max(np.abs(all_eeg-distances[i]))))
        checks["templateMax"] = max(checks["templateMax"], float(np.max(np.abs(other-references[i]))),
                                    float(abs(template_check-template[i])))
    require(checks["distanceMax"] <= 1e-12 and checks["templateMax"] <= 1e-12,
            "Distance checks disagree")
    pairs = distances.diagonal()
    mismatches = distances[~np.eye(n, dtype=bool)].reshape(n, n-1)
    require(np.isfinite(distances).all() and np.isfinite(template).all() and
            distances.max() <= 1+model.TOL and template.max() <= 1+model.TOL)
    return means([pairs.mean(), mismatches.mean(axis=1).mean(), template.mean()])


def summarize(by_site, time):
    sizes = [g["people"] for g in by_site]
    array = [[g["means"][k] for k in ("paired", "mismatched", "template")] for g in by_site]
    return dict(time=time, groups=by_site, equalGroup=means(np.mean(array, axis=0)),
                equalPerson=means(np.average(array, weights=sizes, axis=0)))


def jackknife(summary, removed):
    """Each deletion changes one center, with its weight kept at one fourth."""
    groups, total = summary["groups"], summary["equalGroup"]
    require(summary["time"] == 1 and len(removed) == len(groups) == 4)
    result = dict(time=1, deletions=sum(map(len, removed)), critical=cc.CRITICAL)
    for key in KEYS:
        centers, squares, terms = [], [], []
        for site, estimates in zip(groups, removed, strict=True):
            n = site["people"]
            require(n >= 3 and len(estimates) == n, "Missing deletion")
            values = [total[key]+(row[key]-site["means"][key])/4 for row in estimates]
            center = math.fsum(values)/n
            diff = center-total[key]
            require(-1e-12 <= diff <= (0 if key == "primary" else 1/(4*(n-1)))+1e-12,
                    "Inconsistent deletion mean")
            ss = math.fsum((v-center)**2 for v in values)
            centers.append(center)
            squares.append(ss)
            terms.append(ss*(n-1)/n)
        se = math.sqrt(math.fsum(terms))
        result[key] = dict(deletionMeans=centers, centeredSquares=squares, contributions=terms,
                           standardError=se, interval=[total[key]+sign*cc.CRITICAL*se for sign in (-1, 1)])
    return result


def controls():
    require(model.controls())
    # Three deterministic kernels. Persons 1 and 2 send all mass to the
    # same parcel, the third sends it to the other parcel. Matched distance
    # is zero and four of six mismatches have distance one.
    p = np.array([[[1., 1.], [0., 0.]], [[1., 1.], [0., 0.]], [[0., 0.], [1., 1.]]])
    result = compare(p, p, dict(distanceMax=0., templateMax=0.))
    require(result == means([0., 2/3, 2/3]), "Generated pairing")
    return True


def analyze(data):
    require(data.eeg.shape == (72, 5*cc.EDGES) and data.fmri.shape == (72, cc.EDGES)
            and np.array_equal(data.groups, np.repeat(np.arange(4), (16, 26, 9, 21)))
            and list(cc.SITES.values()) == [16, 26, 9, 21] and cc.BANDS[2] == "alpha",
            "Unexpected cohort")
    checks = dict(generated=controls(), order=model.ORDER, tolerance=model.TOL,
                  solverMax=0., massMax=0., distanceMax=0., templateMax=0.)
    isolates = dict(eeg=0, fmri=0)
    by_time = [[] for _ in model.TIMES]
    removed = []
    for site, (name, size) in enumerate(cc.SITES.items()):
        indices = np.flatnonzero(data.groups == site)
        kernels = np.empty((2, size, len(model.TIMES), 68, 68))
        for index, target in enumerate(indices):
            alpha = data.eeg[target, 2*cc.EDGES:3*cc.EDGES]
            for mode, (key, edges) in enumerate([("eeg", alpha), ("fmri", data.fmri[target])]):
                k, count, error, mass = model.kernels(edges)
                kernels[mode, index] = k
                isolates[key] += count
                checks["solverMax"] = max(error, checks["solverMax"])
                checks["massMax"] = max(mass, checks["massMax"])
        for j, time in enumerate(model.TIMES):
            point = compare(kernels[0, :, j], kernels[1, :, j], checks)
            by_time[j].append(dict(site=name, people=size, orderedMismatches=size*(size-1), means=point))
            if time == 0:
                require(point == means([0., 0., 0.]), "Time-zero identity")
            if time == 1:
                # No reuse of a full-sample template when a donor is removed.
                removed.append([compare(*np.delete(kernels[:, :, j], drop, axis=1), checks)
                                for drop in range(size)])
        del kernels
        cc.budget()
    reports = [summarize(group, time) for group, time in zip(by_time, model.TIMES, strict=True)]
    require(sum(g["orderedMismatches"] for g in reports[2]["groups"]) == 1382)
    return dict(isolated=isolates, checks=checks, times=reports, jackknife=jackknife(reports[2], removed))


def run(root, expected):
    engine = cc.runtime()
    dependencies, methods, lock = locks()
    require(lock == expected, "Method mismatch")
    reader, _ = cc.readers()
    cohort = cc.read(root, reader)
    analysis = analyze(cohort)
    with reader.archive(cc.location(root, reader), cc.FILE) as archive:
        cc.roster(archive.namelist())
    require(locks() == (dependencies, methods, lock) and cc.runtime() == engine, "Changed operator")
    cc.budget()
    return dict(schema="cerbro-circuit-pairing-v1", protocol=PROTOCOL, planSha256=PLAN_SHA,
                methodSha256=lock, methods=methods, dependencies=dependencies, runtime=engine,
                input={k: cc.FILE[k] for k in ("bytes", "sha256")}, people=72, sessions=121, regions=68,
                edges=cc.EDGES, orderedMismatches=1382, **analysis)


def main():
    if sys.argv[1:] == ["lock"]:
        print(locks()[2])
        return
    require(len(sys.argv) == 5 and sys.argv[1] == "audit" and sys.argv[3] == "--code-sha256" and
            re.fullmatch("[a-f0-9]{64}", sys.argv[4]), "Use audit PRIVATE_DIRECTORY --code-sha256 EXPECTED")
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    limit = min([180]+[v for v in resource.getrlimit(resource.RLIMIT_CPU) if v != resource.RLIM_INFINITY])
    resource.setrlimit(resource.RLIMIT_CPU, (limit, limit))
    blocked = []

    def offline(event, args):
        if event in ("os.system", "os.exec", "os.fork", "os.posix_spawn", "subprocess.Popen") or event.startswith("socket."):
            blocked.append(True)
            raise cc.Stop("Unexpected external operation")

    sys.addaudithook(offline)
    with np.errstate(over="raise", invalid="raise", divide="raise"):
        payload = cc.encode(run(Path(sys.argv[2]), sys.argv[4]))
    require(not blocked, "Unexpected external operation")
    cc.budget()
    sys.stdout.buffer.write(payload)


if __name__ == "__main__":
    try:
        main()
    except cc.Stop as error:
        sys.exit("No release. "+str(error))
    except Exception:
        sys.exit("No release. Check source, environment and analytical gates.")
