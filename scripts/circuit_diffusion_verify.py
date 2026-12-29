"""Independent NumPy verification of a full circuit diffusion JSON from the Node calculation."""
from dataclasses import dataclass
from hashlib import sha256
import json
import math
import os
from pathlib import Path
import platform
import sys

if __name__ == "__main__":
    for key in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS",
                "BLIS_NUM_THREADS", "VECLIB_MAXIMUM_THREADS"):
        os.environ[key] = "1"

import numpy as np

HERE = Path(__file__).resolve()
ROOT = HERE.parents[1]
PLAN = "11e57790d7db917c3b0b80608a7c07319777afd9"
EVIDENCE = "web/lib/connectome-evidence.mjs"
PINS = {
    "docs/CIRCUIT-DIFFUSION-PLAN.md": "0d5c20b6b01011ecd685d1d41e002a2db7630ab9b49ea491d5e493272085ac91",
    "docs/ATLAS-ALIGNMENT-PROTOCOL.md": "ed3e03979830e78deb056a2b930654356f128606b364094ae171f874c25f90c2",
    EVIDENCE: "2d22157ebd99ebcbb1da90e31b112f97929d7e2b56fddb5778b28b631be6466c",
}
TIMES = (0, .25, 1, 4, 16)
DRAWS = 999
TOL = 1e-10
MODALITIES = ("alpha", "fmri")
QUANTILES = (.025, .5, .975)
LIMIT = 16 * 1024**2


@dataclass(frozen=True)
class Atlas:
    n: int
    seed: int
    pin: str
    left: str
    right: str


ATLASES = {
    "desikan": Atlas(68, 76091, "ed282f3c45ea8ccf43de8b9a5ad1ea9dcc6b7990788e45938dc95726755eee03",
                     "left_", "right_"),
    "destrieux": Atlas(148, 76093, "9a06383b333e70f1328a38a96fa71d3c9d6b229b649e48cc8a08bd5f1a2f578c",
                       "l", "r"),
}


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def exact(obj, names):
    require(type(obj) is dict and obj.keys() == set(names), "Unexpected report fields")


def finite(x):
    return type(x) in (int, float) and -sys.float_info.max <= x <= sys.float_info.max


def vector(values, size, probability=False):
    require(type(values) is list and len(values) == size and all(map(finite, values)), "Invalid numeric vector")
    a = np.asarray(values, dtype=np.float64)
    if probability:
        require(np.all((a >= 0) & (a <= 1+TOL)), "Invalid probability or distance")
    return a


def parse(raw):
    def unique(pairs):
        result = dict(pairs)
        require(len(result) == len(pairs), "Duplicate field")
        return result

    def reject(_):
        raise ValueError("Invalid JSON constant")

    return json.loads(raw.decode("utf-8"), object_pairs_hook=unique, parse_constant=reject)


def digest(raw):
    return sha256(raw).hexdigest()


def pinned():
    for name, expected in PINS.items():
        path = ROOT / name
        require(path.is_file() and not path.is_symlink() and path.stat().st_size < 400000, "Missing frozen source")
        raw = path.read_bytes()
        require(digest(raw) == expected, "Frozen source changed")
        if name == EVIDENCE:
            prefix = b"export const evidence = "
            require(raw.count(prefix) == 1 and raw.rstrip().endswith(b";"), "Unexpected aggregate module")
            source = parse(raw.split(prefix)[1].rstrip()[:-1])
    require(source["schema"] == "cerbro-connectome-v1" and source["participants"] == 72 and
            len(source["sites"]) == 4 and sum(source["sites"].values()) == 72 and
            source["doi"] == "10.5281/zenodo.3905103" and source["license"] == "CC BY 4.0", "Source changed")
    return source


def atlas_pin(atlas):
    """Reproduce JSON.stringify for these seven-decimal group maps without executing JavaScript."""
    def decimal(x):
        require(finite(x) and abs(x) <= 1, "Invalid map weight")
        if x == 0:
            return "0"
        text = f"{x:.7f}".rstrip("0").rstrip(".")
        require(float(text) == x, "Expected rounded atlas weights")
        return repr(x).replace("e-0", "e-") if abs(x) < 1e-6 else text

    exact(atlas, ("labels", *MODALITIES))
    require(list(atlas) == ["labels", "fmri", "alpha"], "Atlas field order changed")
    formatted = [json.dumps("labels")+":"+json.dumps(atlas["labels"], ensure_ascii=False, separators=(",", ":"))]
    for key in ("fmri", "alpha"):
        formatted.append(json.dumps(key)+":["+",".join(map(decimal, atlas[key]))+"]")
    raw = ("{"+",".join(formatted)+"}").encode("utf-8")
    require(parse(raw) == atlas, "Map serialization changed")
    return digest(raw)


def graph(values, n, name="graph"):
    require(type(n) is int and 2 <= n <= 256, "Invalid graph order")
    data = vector(values, n*(n-1)//2)
    weights = np.zeros((n, n), dtype=np.float64)
    weights[np.triu_indices(n, 1)] = np.maximum(0.0, data)
    weights += weights.T.copy()
    degree = weights.sum(axis=0)
    bad = int(np.count_nonzero(~np.isfinite(degree) | (degree <= 0)))
    require(not bad, f"{name} has {bad} nonpositive or nonfinite degrees")
    return weights


def check_atlas(source, name, config):
    cohort = source["studies"][name+"-full"]
    n, m = config.n, config.n//2
    require(n == 2*m and cohort["edges"] == n*(n-1)//2 and cohort["sessions"] == 121, "Wrong atlas coverage")
    data = cohort["atlas"]
    labels = data["labels"]
    require(type(labels) is list and len(labels) == n and all(type(x) is str for x in labels) and
            len(set(labels)) == n, "Invalid atlas labels")
    for a, b in zip(labels[:m], labels[m:], strict=True):
        suffix = a.removeprefix(config.left)
        require(a.startswith(config.left) and suffix and b == config.right+suffix, "Misordered homologous pair")
    require(atlas_pin(data) == config.pin, "Atlas fingerprint mismatch")
    return {k: graph(data[k], n, name+" "+k) for k in MODALITIES}


def difference(actual, expected, label):
    error = float(np.max(np.abs(actual-expected)))
    require(math.isfinite(error) and error <= TOL, label+" disagrees beyond absolute tolerance")
    return error


def eigen_kernels(weights):
    """Return target-by-source operators, independently of the Node series expansion."""
    require(weights.ndim == 2 and 2 <= len(weights) <= 256 and weights.shape[1] == len(weights) and
            np.isfinite(weights).all() and (weights >= 0).all() and not weights.diagonal().any() and
            np.array_equal(weights, weights.T), "Invalid undirected adjacency")
    d = weights.sum(axis=0)
    require(np.isfinite(d).all() and (d > 0).all(), "Nonpositive degree")
    scale = np.sqrt(d)
    symmetric = weights/np.outer(scale, scale)
    eigenvalues, basis = np.linalg.eigh(symmetric)
    require(np.isfinite(eigenvalues).all() and np.max(np.abs(eigenvalues)) <= 1+TOL, "Invalid eigenvalues")
    difference((basis*eigenvalues) @ basis.T, symmetric, "Spectral decomposition")
    kernels = {}
    for t in TIMES:
        exp_s = (basis*np.exp(t*(eigenvalues-1))) @ basis.T
        kernel = exp_s * scale[:, None]/scale[None, :]
        # Only the independent floating-point eigensolver can have roundoff below zero.
        # Submitted probabilities must be nonnegative without clipping or renormalization.
        require(np.isfinite(kernel).all() and kernel.min() >= -TOL, "Invalid spectral result")
        difference(kernel.sum(axis=0), 1, "Spectral mass")
        if t == 0:
            difference(kernel, np.eye(len(d)), "Spectral initial state")
        kernels[t] = kernel
    return kernels


def conditional(kernel):
    off = kernel.copy()
    np.fill_diagonal(off, 0.0)
    mass = off.sum(axis=0)
    require(np.isfinite(mass).all() and (mass > 0).all(), "No positive off-source mass")
    return off/mass


def distance(alpha, fmri):
    return float(.5*np.abs(alpha-fmri).sum(axis=0).mean())


def permutations(m, seed, draws):
    """Independent integer xorshift32 stream and rejection sampling of paired permutations."""
    mask = (1 << 32)-1
    require(type(m) is int and 3 <= m <= 128 and type(seed) is int and 1 <= seed <= mask and
            type(draws) is int and 1 <= draws <= DRAWS, "Invalid shuffle specification")
    x = seed
    for _ in range(draws):
        left = list(range(m))
        for b in range(m, 1, -1):
            ceiling = (mask//b)*b
            while True:
                x = (x ^ (x << 13)) & mask
                x = (x ^ (x >> 17)) & mask
                x = (x ^ (x << 5)) & mask
                if x-1 < ceiling:
                    break
            j = (x-1) % b
            left[b-1], left[j] = left[j], left[b-1]
        order = np.array(left, dtype=np.intp)
        yield np.concatenate((order, order+m))


def shuffled(alpha, fmri, seed):
    n = len(alpha)
    require(alpha.shape == fmri.shape == (n, n) and n % 2 == 0, "Invalid paired maps")
    result = np.empty(DRAWS, dtype=np.float64)
    for k, order in enumerate(permutations(n//2, seed, DRAWS)):
        result[k] = distance(alpha[np.ix_(order, order)], fmri)
    return result


def verify_study(record, config, graphs):
    n = config.n
    exact(record, ("pin", "seed", "n", "positive", "times", "reference"))
    require(record["pin"] == config.pin and type(record["seed"]) is int and record["seed"] == config.seed and
            type(record["n"]) is int and record["n"] == n, "Wrong study identity")
    exact(record["positive"], MODALITIES)
    for k in MODALITIES:
        value = record["positive"][k]
        require(type(value) is int and value == int(np.count_nonzero(np.triu(graphs[k], k=1))),
                "Incorrect positive edge count")
    require(type(record["times"]) is list and len(record["times"]) == len(TIMES), "Wrong time grid")
    errors = {}

    def compare(label, actual, expected):
        errors[label] = max(errors.get(label, 0.0), difference(actual, expected, label))

    expected = {k: eigen_kernels(graphs[k]) for k in MODALITIES}
    previous = {}
    shuffled_pairs = []
    for time, row in zip(TIMES, record["times"], strict=True):
        exact(row, ("t", "alphaSelf", "fmriSelf", "meanTV", *MODALITIES))
        require(finite(row["t"]) and row["t"] == time, "Unexpected time order")
        observed_off, expected_off = {}, {}
        for k in MODALITIES:
            # The serialized matrix lists targets contiguously for each source.
            submitted = vector(row[k], n*n, probability=True).reshape((n, n), order="F")
            compare("mass", submitted.sum(axis=0), 1)
            compare("probability", submitted, expected[k][time])
            if time == 0:
                require(np.array_equal(submitted, np.eye(n)), "Non-identity initial state")
            else:
                observed_off[k] = conditional(submitted)
                expected_off[k] = conditional(expected[k][time])
                if time >= 1:
                    # Consecutive positive times have ratio four.
                    compare("semigroup", np.linalg.matrix_power(previous[k], 4), submitted)
                previous[k] = submitted
            value = row[k+"Self"]
            # Repeated sums of 1/n at t=0 can be just above one.
            require(finite(value) and 0 <= value <= 1+TOL, "Invalid self mass")
            compare("self", value, expected[k][time].diagonal().mean())
            compare("self", value, submitted.diagonal().mean())
        tv = row["meanTV"]
        if time == 0:
            require(tv is None, "Total variation is undefined at zero")
        else:
            require(finite(tv) and 0 <= tv <= 1+TOL, "Invalid total variation")
            for pair in (observed_off, expected_off):
                compare("meanTV", tv, distance(**pair))
                if time == 1:
                    shuffled_pairs.append(pair)

    ref = record["reference"]
    exact(ref, ("draws", "lower", "median", "upper", "distances"))
    require(type(ref["draws"]) is int and ref["draws"] == DRAWS, "Wrong reference count")
    values = vector(ref["distances"], DRAWS, probability=True)
    summary = vector([ref[k] for k in ("lower", "median", "upper")], 3, probability=True)
    require(np.all(np.diff(summary) >= 0), "Unordered reference quantiles")
    compare("quantile", summary, np.quantile(values, QUANTILES, method="linear"))
    # Verify every draw in generation order from both the serialized probabilities and
    # the independent eigensolution. At most one permutation of each map is live.
    for pair in shuffled_pairs:
        calculated = shuffled(**pair, seed=config.seed)
        compare("shuffle", values, calculated)
        compare("quantile", summary, np.quantile(calculated, QUANTILES, method="linear"))
    return dict(n=n, pin=config.pin, seed=config.seed, positive=record["positive"].copy(),
                probabilitiesChecked=len(TIMES)*2*n*n, distancesChecked=DRAWS, maxAbsoluteErrors=errors)


def verify_report(data, source, atlases=ATLASES):
    exact(data, ("schema", "protocol", "doi", "attribution", "license", "studies"))
    require(data["schema"] == "cerbro-circuit-diffusion-v1" and data["protocol"] == PLAN and
            all(data[k] == source[k] for k in ("doi", "attribution", "license")), "Wrong protocol or source")
    exact(data["studies"], atlases)
    return {key: verify_study(data["studies"][key], spec, check_atlas(source, key, spec))
            for key, spec in atlases.items()}


def read_output(path):
    require(path.is_file() and not path.is_symlink() and 0 < path.stat().st_size <= LIMIT,
            "Expected a regular JSON file of at most 16 MiB")
    with path.open("rb") as stream:
        raw = stream.read(LIMIT+1)
    require(0 < len(raw) <= LIMIT, "Input size changed")
    return raw


def verify(path):
    source = pinned()
    code = digest(HERE.read_bytes())
    raw = read_output(path)
    file_hash = digest(raw)
    data = parse(raw)
    del raw
    studies = verify_report(data, source)
    del data
    require(digest(read_output(path)) == file_hash and digest(HERE.read_bytes()) == code and pinned() == source,
            "Verification inputs changed")
    maximum = max(max(row["maxAbsoluteErrors"].values()) for row in studies.values())
    tails = [math.exp(-t)*t**97/math.factorial(97)/(1-t/98) for t in TIMES]
    require(max(tails) < TOL, "Poisson truncation bound exceeds tolerance")
    return dict(schema="cerbro-circuit-diffusion-verification-v1", protocol=PLAN, doi=source["doi"],
                attribution=source["attribution"], license=source["license"], inputsSha256=PINS,
                nodeOutputSha256=file_hash, verifierSha256=code,
                runtime=dict(python=platform.python_version(), numpy=np.__version__),
                method="Symmetric normalized adjacency eigensolution and paired xorshift32 shuffles",
                times=list(TIMES), maxPoissonTailBound=max(tails), tolerance=TOL, maxAbsoluteError=maximum,
                studies=studies)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Usage: python -I -B scripts/circuit_diffusion_verify.py /path/to/full-node-output.json")
    try:
        result = verify(Path(sys.argv[1]))
        output = json.dumps(result, allow_nan=False, indent=2, sort_keys=True)
    except (json.JSONDecodeError, UnicodeError, TypeError, KeyError, OSError, ArithmeticError, RecursionError,
            np.linalg.LinAlgError):
        sys.exit("No verification receipt. Check the complete Node output and frozen sources.")
    except ValueError as error:
        sys.exit("No verification receipt. "+str(error))
    print(output)
