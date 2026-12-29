"""Read-only comparison of public OpenNeuro evidence and an optional detached CAMRI aggregate."""
import argparse
from hashlib import sha256
from itertools import combinations
import json
import math
import os
from pathlib import Path
import re
import stat
import sys


# Fixed historical evidence set. A restored copy supplies data only, never executable imports.
MANIFEST = "c39848e52fba15330fff732de8714569df3bcc50f07e8279d6b8620f81692c08"
CAMRI = "docs/CAMRI-VALIDATION.json"
TOOLCHAIN = "docs/BIDS-TOOLCHAIN.json"
PLAN = "docs/CAMRI-VALIDATION-PLAN.md"
PANEL = "web/lib/camri-validation-evidence.mjs"
LAUNCHER = ("camri_validation.py", "camri_inventory.py", "bids_release_gate.py",
            "bids_pipelines.py", "bids_subject_split.py")
MODULES = dict(inventory="inventory", audit="audit", order="orderAudit",
               selection="selection", validator="diagnostic")
FILES = (CAMRI, TOOLCHAIN, PLAN, PANEL,
         *(f"web/lib/brainvision-{key}.mjs" for key in MODULES),
         *("scripts/"+name for name in (*LAUNCHER, "bids_toolchain.py", "camri_source.py",
           "bids_brainvision.py", "bids_brainvision_inventory.py", "brainvision_audit.py",
           "brainvision_order.py", "brainvision_selection.py", "brainvision_snapshot.py",
           "brainvision_validator.py")))


class Hold(Exception):
    """Only fixed gate names may be disclosed."""


def require(condition, gate):
    if not condition:
        raise Hold(gate)


def digest(raw):
    return sha256(raw).hexdigest()


def canonical(obj):
    # Keep JSON booleans, integers and floats distinct, including in comparison fields.
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), allow_nan=False).encode("ascii")


def load(raw):
    def unique(pairs):
        row = {}
        for key, value in pairs:
            require(key not in row, "duplicate-key")
            row[key] = value
        return row

    def finite(text):
        value = float(text)
        require(math.isfinite(value), "nonfinite-number")
        return value

    try:
        value = json.loads(raw.decode("utf-8"), object_pairs_hook=unique, parse_float=finite,
                           parse_constant=finite)
    except (ValueError, RecursionError, OverflowError):
        raise Hold("invalid-json") from None
    require(type(value) is dict, "report-shape")
    return value


def stamp(info):
    return info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns


def read(path, limit, stamps):
    require(path.is_absolute() and path.resolve(strict=True) == path, "canonical-path")
    info = path.lstat()
    require(stat.S_ISREG(info.st_mode) and 0 < info.st_size <= limit, "file-scope")
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as f:
        before = stamp(info)
        require(before == stamp(os.fstat(f.fileno())), "file-drift")
        raw = f.read(limit + 1)
        require(len(raw) == info.st_size and stamp(os.fstat(f.fileno())) == before, "file-drift")
        require(stamps.setdefault(path, before) == before, "file-drift")
    return raw


def public_files(root, expected, stamps):
    require(expected == MANIFEST, "unsupported-manifest")
    data = {name: read(root/name, 64*1024, stamps) for name in FILES}
    pins = {name: digest(raw) for name, raw in data.items()}
    require(digest(canonical(pins)) == expected, "public-set-mismatch")
    return data


def brainvision(data):
    reports = {}
    for name, export in MODULES.items():
        # All five public modules contain a comment followed by one JSON object literal.
        body = data[f"web/lib/brainvision-{name}.mjs"].partition(b"\n")[2].rstrip()
        prefix = f"export const {export} = ".encode("ascii")
        require(body.startswith(prefix) and body.endswith(b";"), "metadata-wrapper")
        reports[name] = load(body[len(prefix):-1])
    inventory, audit = reports["inventory"], reports["audit"]
    order, selection, diagnostic = reports["order"], reports["selection"], reports["validator"]
    require(all(doc["commit"] == "0c740d838a2c33feeec0b6e514aea323d0e65ca4" for doc in reports.values())
            and all(doc["accession"] == "ds004148" and doc["version"] == "1.0.0"
                    and doc["scope"] == "metadata-only" for doc in (inventory, audit, order))
            and diagnostic["tag"] == "1.0.0" and diagnostic["accession"] == "ds004148"
            and diagnostic["scope"] == "git-metadata-only" and diagnostic["payloadValidated"] is False
            and all(doc["decision"] == "hold" for doc in (diagnostic, audit, order)), "human-scope")
    totals = audit["totals"]
    require(inventory["people"] == order["people"] == diagnostic["participants"] == 60
            and len(inventory["sessions"]) == order["sessions"] == diagnostic["visits"] == 3
            and inventory["recordings"] == totals["records"] == 900
            and inventory["irregularBytes"] == totals["sizeMismatch"] == 4
            and inventory["countMismatch"] == totals["typeOnlyDisagreement"] + totals["totalDisagreement"] == 201,
            "metadata-totals")
    sets = [doc["contrasts"] for doc in (inventory, audit, selection, order)]
    require(all(len(rows) == 10 for rows in sets), "contrast-count")
    for pair, i, a, s, o in zip(combinations(inventory["tasks"], 2), *sets, strict=True):
        require(list(pair) == i["tasks"] == a["tasks"] == s["tasks"] == o["tasks"]
                and i["candidatePeople"] == a["people"]["noFlags"] == s["visits"][-1]["retained"] == o["people"]
                and i["countMismatch"] == a["typeOnlyDisagreement"] + a["totalDisagreement"]
                and i["irregularBytes"] == a["sizeMismatch"], "contrast-screen")
    eyes = order["contrasts"][0]
    require(eyes["tasks"] == ["eyesclosed", "eyesopen"] and eyes["people"] == 33 and
            all(eyes["controls"][s] == dict(correct=66, ties=0, trials=66)
                for s in ("session1", "session3")), "task-order")
    issues, runner = diagnostic["findings"], diagnostic["validator"]
    require(runner["exitCode"] == 16 and runner["schemaVersion"] == "2.1.0-dev"
            and all(issues[k]["total"] == sum(issues[k]["byCode"].values()) == n
                    for k, n in (("error", 541), ("warning", 45492))), "metadata-validation")
    return dict(accession="ds004148", version="1.0.0", decision="hold", payloadValidated=False,
                scope=diagnostic["scope"], validator=runner["version"], errors=issues["error"]["total"],
                warnings=issues["warning"]["total"], contrastsChecked=len(sets[0]),
                eyeContrastScreenedPeople=eyes["people"], taskOrderPredictsEyeCondition=True)


def process_costs(report):
    """Remove only the six variable measurements from a fresh local parse."""
    validator = report.get("validator")
    require(type(validator) is dict and type(validator.get("runs")) is list and len(validator["runs"]) == 2,
            "process-count")
    result = []
    for process in [report.get("negativeControl"), *validator["runs"]]:
        require(type(process) is dict, "process-shape")
        wall, peak = process.pop("wallMillis", None), process.pop("peakKiB", None)
        require(type(wall) is float and math.isfinite(wall) and wall > 0
                and type(peak) is int and peak > 0, "resource-measurement")
        result.append((wall, peak))
    return result


def camri(data):
    raw, tools = data[CAMRI], data[TOOLCHAIN]
    panel = data[PANEL].partition(b"\n")[2]
    require(panel == b"export const camriValidationText = `"+raw+b"`;\nexport const bidsToolchainText = `"+tools+b"`;\n",
            "panel-receipts")
    ref, audit = load(raw), load(tools)
    source, coverage, check = ref["source"], ref["coverage"], ref["independentStructure"]
    validator, control = ref["validator"], ref["negativeControl"]
    distro, schema, runtime = audit["distribution"], audit["embeddedSchema"], audit["nativeRuntime"]
    files = {name: digest(data["scripts/"+name]) for name in LAUNCHER}
    require(audit["validationReceiptSha256"] == digest(raw) and ref["planSha256"] == digest(data[PLAN])
            and audit["localCodeFiles"] == len(files) and audit["localCodeMapSha256"] == digest(canonical(files))
            and audit["validationLauncherSha256"] == files["camri_validation.py"], "launcher-binding")
    require(ref["scope"] == "nonhuman-release-validation-only" and audit["scope"] == "static-after-validation"
            and all(flag is False for flag in (audit["invokedValidation"], audit["independentlyRebuilt"],
                    ref["processingCleared"], audit["processingCleared"], source["publisherSha256"]))
            and source["accession"] == "ds002868" and source["tag"] == "1.0.1" and source["sourceKeys"] == "MD5E",
            "nonhuman-scope")
    require(validator["denoSha256"] == runtime["executableSha256"] and validator["deno"] == runtime["version"]
            and validator["version"] == distro["validator"] == "3.1.1"
            and all(validator[k] == distro[k] for k in ("scriptSha256", "wheelSha256"))
            and validator["schemaVersion"] == schema["version"] == "2.0.1"
            and validator["schemaBidsVersion"] == schema["bidsVersion"] == "1.11.2"
            and schema["dataDeclaredVersion"] == source["declaredBidsVersion"] == "1.0.1"
            and schema["declaredVersionMatches"] is validator["matchesDeclaredBidsVersion"] is False,
            "validator-binding")
    require(coverage["files"] == 66 and coverage["bytes"] == 23343133 and coverage["inputFilesStable"] is True
            and coverage["images"] == coverage["matchedLegacyKeys"] == check["gzipValid"] == check["nifti1"] == 32
            and ref["decision"] == "complete-no-errors" and validator["errors"] == {}
            and validator["matchingFindings"] is True and validator["exitCode"] == 0
            and all(row["exitCode"] == 0 for row in validator["runs"])
            and control["exitCode"] == 16 and control["unreadableHeaderErrors"] == 1
            and sum(validator["warnings"].values()) == 644, "full-check")
    process_costs(ref)
    return dict(accession=source["accession"], version=source["tag"], scope=ref["scope"],
                files=coverage["files"], images=coverage["images"], warningsPerPass=sum(validator["warnings"].values()),
                errorsPerPass=0, negativeControlRejected=True, validator=validator["version"],
                declaredBids=source["declaredBidsVersion"], schemaBids=validator["schemaBidsVersion"],
                publisherSha256=False, toolchainScope=audit["scope"])


def compare(reference, supplied):
    want, got = load(reference), load(supplied)
    original, current = process_costs(want), process_costs(got)
    require(canonical(want) == canonical(got), "findings-mismatch")
    if reference == supplied:
        return "identical-reference-bytes"
    return "matching-findings-resource-variation" if original != current else "same-report-reformatted"


def review(root, expected, report=None, report_pin=None):
    require((report is None) == (report_pin is None), "report-and-pin-required")
    if report is not None:
        require(re.fullmatch("[a-f0-9]{64}", report_pin or ""), "report-pin")
    stamps = {}
    data = public_files(root, expected, stamps)
    human, nonhuman = brainvision(data), camri(data)
    comparison = "not-supplied"
    if report is not None:
        supplied = read(report, 16*1024, stamps)
        require(digest(supplied) == report_pin, "report-pin")
        comparison = compare(data[CAMRI], supplied)
    require(all(path.resolve(strict=True) == path and stamp(path.lstat()) == sig
                for path, sig in stamps.items()), "file-drift")
    return dict(publicFiles=len(data), manifestSha256=expected, brainvision=human, camri=nonhuman,
                detachedReport=comparison)


class Arguments(argparse.ArgumentParser):
    def error(self, message):
        raise Hold("arguments")


class Once(argparse.Action):
    def __call__(self, parser, namespace, values, option_string=None):
        require(getattr(namespace, self.dest) is None, "duplicate-option")
        setattr(namespace, self.dest, values)


def main(argv=None):
    parser = Arguments(description=__doc__, allow_abbrev=False)
    parser.add_argument("--public-root", type=Path, required=True, action=Once)
    parser.add_argument("--expect-manifest", required=True, action=Once)
    parser.add_argument("--camri-report", type=Path, action=Once)
    parser.add_argument("--expect-report", action=Once)
    out = dict(schema="cerebro-bids-receipt-review-v1", evidenceMatched=False, processingCleared=False,
               independentExecutionVerified=False, validatorInvoked=False)
    try:
        args = parser.parse_args(argv)
        out.update(review(args.public_root, args.expect_manifest, args.camri_report, args.expect_report))
        out["evidenceMatched"] = True
    except Hold as error:
        out["stoppedAt"] = str(error)
    except (OSError, ValueError, KeyError, TypeError, OverflowError, RuntimeError):
        out["stoppedAt"] = "unavailable-or-malformed"
    print(json.dumps(out, indent=2, sort_keys=True, allow_nan=False))
    return 0 if out["evidenceMatched"] else 1


if __name__ == "__main__":
    sys.exit(main())
