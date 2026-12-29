"""Could two counting rules explain the IvyGAP consistency stop?

One isolated, aggregate-only pass. A release requires two independent identical
passes. Preserve every earlier withholding. Never expose optimizer witnesses.
"""
import csv
from fractions import Fraction
from hashlib import sha256
import io
from itertools import product
import json
from math import gcd
import os
from pathlib import Path
import platform
import resource
import stat
import sys

HERE = Path(__file__).resolve()
ROOT = HERE.parents[1]
SCHEMA = "cerebro-ivygap-consistency-v1"
PLAN = "285522de994de0ca3725af55cbd8ecb98d87fd98"
PINS = {
    "docs/IVYGAP-CONSISTENCY-PLAN.md": "ebcac14c668881133bd13e13cc57202d13e43a297aed31f20fbce6904f479f79",
    "scripts/ivygap_agreement.py": "5a5b17c367e6b692c8144399ef0683883c29b7b884e43d2661b549d23ec66824",
    "web/lib/ivygap-agreement-evidence.mjs": "c24702c87b345935cd4576af38c3d38402d2d1b8aa44ab2e38ca85b93fb86dc6",
    "docs/IVYGAP-AGREEMENT-PLAN.md": "3ca56fb5750b922bda8e65abe5e71dcf90f64e90aa2eea1e82d7e3d6d47d9f6b",
    "docs/IVYGAP-AGREEMENT-STOP.md": "f5ae39408a15f6c56b3436c3288b1f67fa0d684e76de7b3ab497992bfb2a028b",
    "docs/IVYGAP-AGREEMENT-AMENDMENT.md": "ac3ebe973edc33709d3427ee263844384333ea653dbe006eea3cee0cabd92216",
    "docs/IVYGAP-AGREEMENT-RESULTS.md": "f26b92075ece1279f7985ad6a71471a80e3a56bc042a8678229df64a17bbc886",
}
THREADS = ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS",
           "NUMEXPR_NUM_THREADS", "BLIS_NUM_THREADS", "VECLIB_MAXIMUM_THREADS")
REGIONS = ("ET", "NET", "ED", "TC", "WT")
MERGES = (("ET", "NET", "TC"), ("TC", "ED", "WT"))
FIELDS = ("DICE", "Jaccard", "Precision", "Sensitivity", "Accuracy", "Specificity")
CATEGORIES = ("localFailure", "hierarchyFailure", "neither", "binaryOnly", "pooledOnly", "both")
RADIUS = Fraction(1, 1_000_000)
PIVOT_LIMIT = 5000
RUNTIME = dict(python="3.12.16", implementation="CPython", numpy="2.3.5", numericalThreads=1)
CHECKED = dict(integerMergeChecks=2624, maximumDomain=5, countingRuleChecks=8, impossibleRegionalChecks=2)


class Stop(ValueError):
    """Fixed messages only, with no observations or paths."""


def require(condition, message="Consistency verification failed"):
    if not condition:
        raise Stop(message)


def verify_sources():
    for name, expected in PINS.items():
        path = ROOT/name
        require(path.is_file() and path.resolve() == path and path.stat().st_size < 100_000 and
                sha256(path.read_bytes()).hexdigest() == expected, "Published source changed")
    return sha256(HERE.read_bytes()).hexdigest()


if __name__ == "__main__":
    os.umask(0o077)
    for key in THREADS:
        os.environ[key] = "1"


def load_original():
    verify_sources()
    sys.path.insert(0, str(HERE.parent))
    import ivygap_agreement
    require(Path(ivygap_agreement.__file__).resolve() == HERE.with_name("ivygap_agreement.py"))
    return ivygap_agreement


# Matrix rows are integer coefficients followed by their upper bound.
# All original variables and slack variables are nonnegative. The first
# variable is t, the common positive margin. The all-zero start is feasible.
def simplex(rows):
    """Return a positive witness or a zero-bound dual, without a floating solver.

    The dictionary stores each basic equation as d*x_B + sum(a_j*x_j) = b
    in the form [a_0,...,a_n-1,b,d]. Only nonbasic columns need storage.
    Integer row cancellation avoids a large matrix of Fraction objects.
    """
    width = len(rows[0])-1
    require(width > 0 and all(len(row) == width+1 and row[-1] >= 0 and
                              all(type(x) is int for x in row) for row in rows))
    basic = list(range(width, width+len(rows)))
    free = list(range(width))
    table = [[*row, 1] for row in rows]
    table.append([-1] + [0]*width + [1])  # z - t = 0
    for step in range(PIVOT_LIMIT+1):
        costs = table[-1]
        entering = [j for j in range(width) if costs[j] < 0]
        if not entering:
            if costs[-2] > 0:
                primal = [Fraction(0)]*width
                for i, var in enumerate(basic):
                    if var < width:
                        primal[var] = Fraction(table[i][-2], table[i][-1])
                return True, primal
            dual = [Fraction(0)]*len(rows)
            for j, var in enumerate(free):
                if var >= width:
                    dual[var-width] = Fraction(costs[j], costs[-1])
            return False, dual
        require(step < PIVOT_LIMIT, "Pivot limit")
        col = min(entering, key=free.__getitem__)  # Bland entering rule
        leave = None
        for i in range(len(rows)):
            r = table[i]
            if r[col] <= 0:
                continue
            if leave is None:
                leave = i
                continue
            best = table[leave]
            diff = r[-2]*best[col] - best[-2]*r[col]
            if diff < 0 or (diff == 0 and basic[i] < basic[leave]):
                leave = i
        require(leave is not None, "Unbounded objective")
        pivot = table[leave]
        p, d = pivot[col], pivot[-1]
        for i, row in enumerate(table):
            q = row[col]
            if i == leave or q == 0:
                continue
            common = gcd(q, p)
            left, right = p//common, q//common
            new = [left*a-right*b for a, b in zip(row, pivot)]
            new[col] = -right*d
            new[-1] = left*row[-1]
            divisor = gcd(*new)
            table[i] = [x//divisor for x in new] if divisor > 1 else new
            require(table[i][-2] >= 0, "Lost feasible basis")
        pivot[col], pivot[-1] = d, p
        free[col], basic[leave] = basic[leave], free[col]
    raise Stop("Unresolved optimization")


def verify_dual(rows, weights):
    """Check y >= 0, y'M >= e_t and y'b = 0 on the original inequalities."""
    require(len(weights) == len(rows) and all(isinstance(y, Fraction) and y >= 0 for y in weights))
    support = [(y, r) for y, r in zip(weights, rows) if y]
    require(sum(y*r[-1] for y, r in support) == 0)
    for j in range(len(rows[0])-1):
        require(sum(y*r[j] for y, r in support) >= int(j == 0), "Invalid dual certificate")


class Form(tuple):
    """A short integer linear form on the original variables."""
    def __add__(self, other):
        return Form(a+b for a, b in zip(self, other, strict=True))

    def __sub__(self, other):
        return Form(a-b for a, b in zip(self, other, strict=True))

    def __rmul__(self, scalar):
        return Form(scalar*a for a in self)


def capacities(left, right, union):
    """All four upper bounds on the increase in shared mass at one merge."""
    a, b, x = left
    c, d, y = right
    gain = union[2]-x-y
    return [x+y-union[2]] + [gain-u-v for u in (a-x, d-y) for v in (c-y, b-x)]


def constraints(measurements, specificity, local, rule):
    require(rule in (None, "binary", "pooled") and (local is None or local in REGIONS and rule is None))
    # t, T, paired leaf margins, then one shared term per region.
    n = 5 if local else 13
    t, total, *v = (Form(int(j == i) for j in range(n)) for i in range(n))
    bounds = [(*total, 1)]

    def leq(expression):
        bounds.append((*expression, 0))

    def ratio(value, numerator, denominator):
        lo, hi = max(Fraction(0), value-RADIUS), min(Fraction(1), value+RADIUS)
        leq(lo.numerator*denominator - lo.denominator*numerator)
        leq(hi.denominator*numerator - hi.numerator*denominator)

    if local:
        masses = {local: v}
    else:
        masses = {name: (v[2*i], v[2*i+1], v[6+i]) for i, name in enumerate(REGIONS[:3])}
        for i, (left, right, parent) in enumerate(MERGES):
            a, b, _ = masses[left]
            c, d, _ = masses[right]
            masses[parent] = a+c, b+d, v[9+i]
            for cap in capacities(masses[left], masses[right], masses[parent]):
                leq(cap)

    for name, (a, b, x) in masses.items():
        fields = measurements[name]
        for expression in (t-x, x-a, x-b, a+b-x-total):
            leq(expression)
        ratio(fields["Precision"], x, a)
        ratio(fields["Sensitivity"], x, b)
        ratio(fields["Accuracy"], total-a-b+2*x, total)
        if specificity:
            leq(t+b-total)
            ratio(fields["Specificity"], total-a-b+x, total-b)
        if name == "WT" and not rule:
            continue
        y = v[6]+v[7]+v[8] if name == "WT" and rule == "pooled" else x
        ratio(fields["DICE"], 2*y, a+b)
        ratio(fields["Jaccard"], y, a+b-y)
    return bounds


def verify_primal(measurements, specificity, local, rule, values):
    """Check each original ratio directly, independently of its matrix row."""
    require(len(values) == (5 if local else 13) and
            all(isinstance(u, Fraction) and u >= 0 for u in values))
    margin, total, *v = values
    require(0 < margin <= total <= 1)
    if local:
        masses = {local: v}
    else:
        ae, be, an, bn, ad, bd, xe, xn, xd, xc, xw = v
        masses = dict(ET=(ae, be, xe), NET=(an, bn, xn), ED=(ad, bd, xd),
                      TC=(ae+an, be+bn, xc), WT=(ae+an+ad, be+bn+bd, xw))
        for left, right, parent in MERGES:
            a, b, x = masses[left]
            c, d, y = masses[right]
            extra = masses[parent][2]-x-y
            require(0 <= extra <= min(a-x, d-y) + min(c-y, b-x), "Invalid merge witness")
    for name, (a, b, shared) in masses.items():
        require(margin <= shared <= min(a, b) and a+b-shared <= total)
        ratios = dict(Precision=shared/a, Sensitivity=shared/b,
                      Accuracy=1-((a-shared)+(b-shared))/total)
        if specificity:
            require(total-b >= margin)
            ratios["Specificity"] = 1-(a-shared)/(total-b)
        if name != "WT" or rule:
            matched = xe+xn+xd if name == "WT" and rule == "pooled" else shared
            require(0 < matched <= shared)
            ratios.update(DICE=2*matched/(a+b), Jaccard=matched/(a+b-matched))
        for key, ratio in ratios.items():
            require(0 <= ratio <= 1 and abs(ratio-measurements[name][key]) <= RADIUS,
                    "Invalid ratio witness")


def feasible(measurements, specificity=False, local=None, rule=None):
    rows = constraints(measurements, specificity, local, rule)
    positive, proof = simplex(rows)
    if positive:
        verify_primal(measurements, specificity, local, rule, proof)
    else:
        verify_dual(rows, proof)
    return positive


def decisions(measurements, specificity):
    """Booleans are transient. No row or witness is retained in the report."""
    single = tuple(feasible(measurements, specificity, local=name) for name in REGIONS)
    joint = feasible(measurements, specificity)
    require(not joint or all(single), "Inconsistent joint check")
    binary = joint and feasible(measurements, specificity, rule="binary")
    pooled = joint and feasible(measurements, specificity, rule="pooled")
    return *single, joint, binary, pooled


def category(results):
    *local, common, binary, pooled = results
    if not all(local):
        return "localFailure"
    if not common:
        return "hierarchyFailure"
    return CATEGORIES[2+int(binary)+2*int(pooled)]


def example(extra=True):
    """Two matched units per foreground label, two background, optional ET to NET."""
    plus = int(extra)
    total = 8+plus
    masses = dict(ET=(2+plus, 2, 2), NET=(2, 2+plus, 2), ED=(2, 2, 2),
                  TC=(4+plus, 4+plus, 4+plus), WT=(6+plus, 6+plus, 6+plus))
    return {name: dict(Precision=Fraction(x, a), Sensitivity=Fraction(x, b),
                       Accuracy=Fraction(total-a-b+2*x, total),
                       Specificity=Fraction(total-a-b+x, total-b),
                       DICE=Fraction(2*x, a+b), Jaccard=Fraction(x, a+b-x))
            for name, (a, b, x) in masses.items()}


def controls():
    # Enumerate actual 3x3 label-count tables (left, right, background)
    # and compare with ALL admissible marginal configurations at each size.
    checks = 0
    states = {(0, 0, 0, 0, 0, 0, 0)}
    for total in range(1, 6):
        states = {(a+(u == 0), b+(v == 0), x+(u == v == 0),
                   c+(u == 1), d+(v == 1), y+(u == v == 1), z+(u < 2 and v < 2))
                  for a, b, x, c, d, y, z in states for u, v in product(range(3), repeat=2)}
        for a, b, c, d in product(range(total+1), repeat=4):
            if a+c > total or b+d > total:
                continue
            for x in range(max(0, a+b-total), min(a, b)+1):
                for y in range(max(0, c+d-total), min(c, d)+1):
                    for z in range(max(0, a+b+c+d-total), min(a+c, b+d)+1):
                        bounds = capacities((a, b, x), (c, d, y), (a+c, b+d, z))
                        require((max(bounds) <= 0) == ((a, b, x, c, d, y, z) in states),
                                "Generated merge check failed")
                        checks += 1
    tests = ((True, 1, 1, "binaryOnly"), (True, Fraction(6, 7), Fraction(3, 4), "pooledOnly"),
             (True, Fraction(1, 2), Fraction(1, 3), "neither"), (False, 1, 1, "both"))
    for extra, dice, jaccard, expected in tests:
        fields = example(extra)
        fields["WT"].update(DICE=Fraction(dice), Jaccard=Fraction(jaccard))
        for flag in (False, True):
            require(category(decisions(fields, flag)) == expected, "Generated classification failed")
    fields = example()
    fields["ED"]["Accuracy"] = Fraction(1, 2)
    require(category(decisions(fields, False)) == "localFailure")
    fields = example()
    # ET has nonzero false positives and a fixed error fraction. With
    # a perfect label the isolated negative denominator could vanish.
    fields["ET"]["Specificity"] = Fraction(1, 2)
    require(category(decisions(fields, True)) == "localFailure")
    return dict(integerMergeChecks=checks, maximumDomain=5, countingRuleChecks=8,
                impossibleRegionalChecks=2)


def parse(data, prior):
    """Use the verified original header and keys, discard keys before calculation."""
    prior.parse(data)  # Checks original row keys, widths, identities and region support.
    rows = csv.reader(io.StringIO(data.decode("utf-8-sig"), newline=""), strict=True)
    require(next(rows, None) == prior.HEADER)
    output = []
    for values in rows:
        require(len(output) < 29 and len(values) == len(prior.HEADER))
        cells = dict(zip(prior.HEADER[1:], values[1:], strict=True))
        measures = {}
        for name in REGIONS:
            measures[name] = {}
            for field in FIELDS:
                value = prior.number(cells[field+"_"+name])
                measures[name][field] = None if value is None else Fraction(value)
        output.append(measures)
    require(len(output) == 29)
    return output


def exclusion(row):
    if any(row[name]["DICE"] == 0 for name in REGIONS):
        return "zeroDice"
    if any(row[name][field] is None for name in REGIONS for field in FIELDS[:-1]):
        return "missing"
    if any(row[name][field] <= 0 for name in REGIONS for field in ("Precision", "Sensitivity")):
        return "nonpositive"
    return None


def partition(counts):
    require(set(counts) == set(CATEGORIES) and all(type(n) is int and n >= 0 for n in counts.values()))
    require(counts["binaryOnly"] == counts["both"] == 0, "Earlier binary contradiction changed")
    n = sum(counts.values())
    if n < 2:
        return dict(support=n, status="suppressed")
    reached = n-counts["localFailure"]-counts["hierarchyFailure"]
    require(reached == counts["neither"]+counts["pooledOnly"])
    return dict(support=n, status="reported", counts=counts, reachingAdditions=reached)


def summarize(rows):
    primary, subset, extra = (dict.fromkeys(CATEGORIES, 0) for _ in range(3))
    excluded = dict(zeroDice=0, missing=0, nonpositive=0)
    missing_specificity = 0
    for fields in rows:
        reason = exclusion(fields)
        if reason:
            excluded[reason] += 1
            continue
        flags = decisions(fields, False)
        label = category(flags)
        primary[label] += 1
        if any(fields[name]["Specificity"] is None for name in REGIONS):
            missing_specificity += 1
            continue
        subset[label] += 1
        strict = decisions(fields, True)
        require(all(a or not b for a, b in zip(flags, strict, strict=True)),
                "Added constraint restored feasibility")
        extra[category(strict)] += 1
    require(sum(primary.values())+sum(excluded.values()) == len(rows) == 29 and
            sum(subset.values()) == sum(extra.values()) == sum(primary.values())-missing_specificity and
            all(subset[key] <= primary[key] for key in CATEGORIES), "Unreconciled support")
    return dict(excluded=excluded, primary=partition(primary),
                specificity=dict(missing=missing_specificity, matchedPrimary=partition(subset),
                                 constrained=partition(extra)))


def published(prior):
    text = (ROOT/"web/lib/ivygap-agreement-evidence.mjs").read_text(encoding="utf-8").strip()
    prefix = "export const ivygapAgreement = "
    require(text.startswith(prefix) and text.endswith(";"))
    reference = json.loads(text[len(prefix):-1])
    require(reference["digests"] == dict(archive=prior.ARCHIVE, table=prior.TABLE) and
            reference["protocol"] == prior.PLAN and reference["stop"] == prior.STOP and
            reference["amendment"] == prior.AMENDMENT and reference["method"]["tolerance"] == 0.0001 and
            reference["coverage"] == dict(people=37, paired=31, unpaired=6, absent=2, table=29) and
            reference["contrast"]["status"] == "withheld")
    for name in REGIONS:
        region = reference["regions"][name]
        zero = int(name in ("ET", "NET", "TC"))
        failed = 29 if name == "WT" else 0
        require(region["counts"] == dict(validated=29-zero-failed, zeroDice=zero, failed=failed,
                                         missing=0, undefined=0) and
                region["status"] == ("withheld" if failed else "reported"))
    return reference


def check_path(path):
    require(path.is_absolute() and path.resolve(strict=True) == path and
            not path.is_relative_to(ROOT) and not any(os.path.lexists(p/".git") for p in path.parents),
            "Private canonical location required")
    folder, item = path.parent.stat(), path.stat()
    require(stat.S_ISREG(item.st_mode) and item.st_nlink == 1 and
            stat.S_IMODE(folder.st_mode) == 0o700 and stat.S_IMODE(item.st_mode) == 0o600 and
            item.st_uid == folder.st_uid == os.getuid() and item.st_size == 17_190_100,
            "Private owner-only archive required")


def budget():
    usage = resource.getrusage(resource.RUSAGE_SELF)
    require(usage.ru_maxrss < 200*1024 and usage.ru_utime+usage.ru_stime <= 300, "Budget exceeded")


def environment(prior):
    require(sys.platform == "linux" and platform.python_implementation() == "CPython" and
            sys.version_info[:3] == (3, 12, 16) and sys.flags.isolated and sys.dont_write_bytecode and
            prior.np.__version__ == "2.3.5" and all(os.environ.get(k) == "1" for k in THREADS),
            "Unexpected environment")
    return RUNTIME.copy()


def report(reference, code, runtime, checked, results):
    # No row objects, paths, optimizer vectors or source diagnostics are arguments.
    return dict(schema=SCHEMA, protocol=PLAN, codeSha256=code,
                supportingSha256={Path(name).name: digest for name, digest in PINS.items()},
                runtime=runtime, checks=checked,
                **{key: reference[key] for key in ("source", "collection", "doi", "license", "version",
                                                  "released", "policy", "descriptor", "digests", "coverage")},
                prior=dict(protocol=reference["protocol"], amendment=reference["amendment"],
                           stop=reference["stop"], aggregateReproduced=True,
                           wholeTumor="withheld", failedIdentities=29, pairedContrast="withheld"),
                method=dict(primary="Count compatible with pooled same-label counting only.",
                            precision="Exact rational arithmetic with closed intervals of radius 0.000001.",
                            assumptions="Common domain including background. ET and NET form TC. TC and ED form WT.",
                            comparison="WT Dice and Jaccard with binary union versus same-label intersections.",
                            secondary="Add Specificity to every region on complete support.",
                            certificates="Direct primal substitution or exact dual zero bound for every system."),
                results=results,
                limits="New arithmetic audit of the same released measurements. Compatibility cannot identify the "
                       "counting rule, confirm geometry, adjudicate segmentations or establish a clinical effect.")


def evaluate(path):
    prior = load_original()
    code = verify_sources()
    runtime = environment(prior)
    reference = published(prior)
    checked = controls()
    require(checked == CHECKED)
    budget()
    check_path(path)
    require(prior.run(path) == reference, "Prior analysis changed")
    data = prior.source(path)
    require(sha256(data).hexdigest() == reference["digests"]["table"])
    results = summarize(parse(data, prior))
    check_path(path)
    require(prior.source(path) == data and verify_sources() == code and environment(prior) == runtime,
            "Verification inputs changed")
    budget()
    return report(reference, code, runtime, checked, results)


def encode(result):
    """Permit only the frozen public metadata and the planned aggregate count fields."""
    def count(value):
        require(type(value) is int and 0 <= value <= 29)
        return value

    def checked_partition(item):
        n = count(item["support"])
        if n < 2:
            return dict(support=n, status="suppressed")
        checked = partition(item["counts"])
        require(checked["support"] == n)
        return checked

    data = result["results"]
    excluded = {key: count(data["excluded"][key]) for key in ("zeroDice", "missing", "nonpositive")}
    primary = checked_partition(data["primary"])
    extra = data["specificity"]
    subset = checked_partition(extra["matchedPrimary"])
    strict = checked_partition(extra["constrained"])
    absent = count(extra["missing"])
    require(sum(excluded.values()) + primary["support"] == 29 and
            subset["support"] == strict["support"] == primary["support"]-absent)
    if subset["support"] >= 2:
        require(all(subset["counts"][k] <= primary["counts"][k] for k in CATEGORIES))
        require(strict["reachingAdditions"] <= subset["reachingAdditions"] and
                strict["counts"]["localFailure"] >= subset["counts"]["localFailure"] and
                strict["counts"]["pooledOnly"] <= subset["counts"]["pooledOnly"])
    canonical = dict(excluded=excluded, primary=primary, specificity=dict(
        missing=absent, matchedPrimary=subset, constrained=strict))
    expected = report(published(load_original()), verify_sources(), RUNTIME, CHECKED, canonical)
    def utf8(obj):
        return (json.dumps(obj, allow_nan=False, ensure_ascii=False, sort_keys=True, indent=2)+"\n").encode("utf-8")

    raw = utf8(expected)
    require(utf8(result) == raw, "Unexpected aggregate content")
    return raw


def main():
    require(len(sys.argv) == 2, "Supply one absolute archive path")
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    old = resource.getrlimit(resource.RLIMIT_CPU)
    limit = min([300] + [value for value in old if value != resource.RLIM_INFINITY])
    resource.setrlimit(resource.RLIMIT_CPU, (limit, limit))
    blocked = []

    def offline(event, args):
        if event in ("socket.connect", "socket.bind", "socket.getaddrinfo", "socket.sendto",
                     "os.system", "os.exec", "os.fork", "subprocess.Popen", "os.posix_spawn"):
            blocked.append(True)
            raise Stop("Unexpected external operation")

    sys.addaudithook(offline)
    output = encode(evaluate(Path(sys.argv[1])))
    require(not blocked and len(output) <= 16_384)
    budget()
    sys.stdout.buffer.write(output)


if __name__ == "__main__":
    try:
        main()
    except Stop as error:
        sys.exit("No release. "+str(error))
    except Exception:
        sys.exit("No release. Check the frozen private input, runtime and prior analysis.")
