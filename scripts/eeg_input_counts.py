"""Recount published channel values without opening private caches or executing JavaScript."""
from hashlib import sha256
import argparse
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
SOURCES = {
    "docs/SLEEP-TELEMETRY-VIEWER.json": "e63e3738ed4d612fa7b1e5258c9fe2ed833e9b77d7dee9a811c719abdbfb65a5",
    "web/lib/eeg-reliability-evidence.mjs": "89dfb4a8bf64ee291c64ec5f689ceefb8ab7f86b7dbddd68f253b4f477070d21",
    "web/lib/cork-continuity-evidence.mjs": "ddab8130afe89cbfeb93e888630399814c8b9c4133fe44aeb9f4aa2177ff07a1",
    "docs/CHB-SIGNAL-RESULTS.json": "f35bc44c74a97342012e424d76b512989073bfc636d9fa87503b68c7d54ca976",
    "docs/CHB-EXTENSION-COVERAGE.json": "7d0ffef9f4e5db3bd43d990cc8662321b34f311a4ab550aa02c415ae211e1863",
    "docs/CHB-EXTENSION-STATUS.md": "4fbc7bb6d7ce3c327b56f81612be8cd776fd12aed67ae63c24e1fa77dd5ef176",
}
ORDER = ("physionet", "cork", "benchmark", "extension", "telemetry")


def check(condition):
    if not condition:
        raise ValueError("Inconsistent recording scope or evidence")


def public(name):
    data = (ROOT / name).read_bytes()
    check(sha256(data).hexdigest() == SOURCES[name])
    text = data.decode("utf-8")
    if name.endswith(".md"):
        return text
    if name.endswith(".mjs"):
        left, sep, body = text.partition(" = ")
        check(sep and left in ("export const evidence", "export const corkContinuity") and body.endswith(";\n"))
        text = body[:-2]
    return json.loads(text)


def counts(selection):
    check(type(selection) is list and 0 < len(selection) <= len(ORDER) and
          all(k in ORDER for k in selection) and len(set(selection)) == len(selection))
    ids = [k for k in ORDER if k in selection]
    m = public("web/lib/eeg-reliability-evidence.mjs")
    c = public("web/lib/cork-continuity-evidence.mjs")["coverage"]
    study = public("docs/CHB-SIGNAL-RESULTS.json")
    coverage = public("docs/CHB-EXTENSION-COVERAGE.json")
    status = public("docs/CHB-EXTENSION-STATUS.md")
    # Sum the disjoint recording groups and both sample rates. Do not use nested imagery tables.
    groups = list(m["groups"].values())
    motor = sum((r["hz128Seconds"]*128 + r["hz160Seconds"]*160)*64 for r in groups)
    check(motor == m["crossCheck"]["samples"] == m["totals"]["samples"])
    check(sum(r["files"] for r in groups) == m["totals"]["files"] == 1526)
    cork = sum(int(rate)*row["hours"]*3600*c["selectedInputs"] for rate, row in c["rates"].items())
    check(cork == c["inputMeasurements"] and c["selectedInputs"] == 8)
    check(sum(row["hours"] for row in c["rates"].values()) == c["all"]["hours"] == 169)
    d, e = (study[k]["exposure"] for k in ("development", "evaluation"))
    for key in ("samples", "files", "seconds", "bytes"):
        check(d[key]+e[key] == study["coverage"][key])
    for row in (d, e):
        check(row["minimumChannels"] == row["maximumChannels"] == 8 and row["seconds"]*8*256 == row["samples"])
    check(d["files"] == 14 and e["files"] == 30)
    check("includes the 30 prior evaluation recordings once" in status and "excludes all 14 development recordings" in status)
    check(not coverage["complete"] and SOURCES["docs/CHB-EXTENSION-COVERAGE.json"] in status)
    for k in ("events", "files", "negativeFiles", "positiveFiles", "summarySeconds"):
        check(coverage["verified"][k]+coverage["missing"][k] == coverage["frame"][k])
    # These are the published sums of receipt fields, independent of summary clock eligibility.
    extended_bytes, extended = 13704372992, 2121078784
    check(f"{extended_bytes:,} bytes of verified EDF input and {extended:,} channel samples" in status)
    check(extended % (256*8) == 0 and extended > e["samples"])
    night = public("docs/SLEEP-TELEMETRY-VIEWER.json")
    epochs = sum(night["audit"].values())
    check(epochs == night["totalEpochs"] == 45446 and sum(night["support"]) == night["audit"]["retained"])
    check(night["nights"] == night["matchedEpochMetadataDigests"] == night["matchedSampleDigests"] == 2*night["people"])
    eeg = night["calibratedValues"] - night["eogValues"]
    check(eeg == night["eegValues"] == 2*night["eogValues"] == 2*epochs*30*100)
    check(0 <= night["trailingSeconds"] <= 20*night["nights"] and night["trailingSeconds"] % 10 == 0)
    both = "benchmark" in ids and "extension" in ids
    rows = []
    for key, doi, records, people, values in [
        ("physionet", m["source"]["doi"].split("doi.org/")[-1], m["totals"]["files"], m["totals"]["participants"], motor),
        ("cork", "10.5281/zenodo.7477575", c["all"]["hours"], c["all"]["people"], cork),
        ("benchmark", "10.13026/C2K01R", d["files"]+e["files"], study["development"]["people"]+study["evaluation"]["people"],
         d["samples"]+e["samples"]),
        ("extension", "10.13026/C2K01R", coverage["verified"]["files"], coverage["verified"]["people"], extended),
        ("telemetry", night["doi"], night["nights"], night["people"], eeg),
    ]:
        if key not in ids:
            continue
        dup = both and key == "extension"
        repeated, samples = (e["files"], e["samples"]) if dup else (0, 0)
        rows.append(dict(id=key, doi=doi, records=records, people=people, values=values,
                         repeatedRecords=repeated, repeatedValues=samples, includedRecords=records-repeated,
                         includedValues=values-samples))
    # Form the union from original partitions, without using the display rows to compute its size.
    chb, chb_files, chb_bytes = 0, 0, 0
    if "benchmark" in ids:
        chb, chb_files, chb_bytes = d["samples"], d["files"], d["bytes"]
        if not both:
            chb += e["samples"]
            chb_files += e["files"]
            chb_bytes += e["bytes"]
    if "extension" in ids:
        chb += extended
        chb_files += coverage["verified"]["files"]
        chb_bytes += extended_bytes
    total = chb + (motor if "physionet" in ids else 0) + (cork if "cork" in ids else 0)
    use_sleep = "telemetry" in ids
    if use_sleep:
        total += eeg
    check(total == sum(r["includedValues"] for r in rows))
    schema = "cerebro-eeg-input-counts-v2" if use_sleep else "cerebro-eeg-input-counts-v1"
    report = dict(schema=schema, asOf="2026-12-29", unit="channel values before quality exclusions",
                selected=ids, rows=rows, totalPeople=None, valuesBeforeDeduplication=sum(r["values"] for r in rows),
                repeatedValues=e["samples"] if both else 0, includedValues=total,
                chb=dict(includedFiles=chb_files, includedValues=chb, sourceBytes=chb_bytes,
                         remainingExtensionFiles=coverage["missing"]["files"] if "extension" in ids else None,
                         extensionComplete=False, extensionEndpoint=None,
                         priorReportSha256=SOURCES["docs/CHB-SIGNAL-RESULTS.json"],
                         coverageSha256=SOURCES["docs/CHB-EXTENSION-COVERAGE.json"]) if chb else None)
    if use_sleep:
        report["sleep"] = dict(completeEpochs=epochs, secondsPerEpoch=30, samplingHz=100, eegChannels=2,
                               excludedEogValues=night["eogValues"], excludedTrailingSeconds=night["trailingSeconds"],
                               reportSha256=SOURCES["docs/SLEEP-TELEMETRY-VIEWER.json"])
    return report


def encode(report):
    return (json.dumps(report, indent=2, allow_nan=False)+"\n").encode("utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--verify", action="store_true", help="Verify exact browser export bytes from standard input")
    mode.add_argument("--include", choices=ORDER, nargs="+", help="Default includes all five scopes")
    args = parser.parse_args()
    if args.verify:
        raw = sys.stdin.buffer.read(8193)
        check(0 < len(raw) <= 8192)
        record = json.loads(raw)
        check(type(record) is dict and raw == encode(counts(record.get("selected"))))
        print("Matched the selected published channel counts and overlap deduction.")
    else:
        sys.stdout.buffer.write(encode(counts(args.include or list(ORDER))))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, TypeError, RecursionError, OverflowError):
        sys.exit("Input check failed. Verify the installed source version and unedited export.")
