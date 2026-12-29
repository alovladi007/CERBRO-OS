"""Verify coverage independently from outcome scoring. This module never runs a detector."""
import argparse
from collections import Counter
from hashlib import sha256
from io import BytesIO
import json
import os
from pathlib import Path
from tempfile import TemporaryFile

import chb_extension as extension
import chb_extension_export as frozen
import chb_signal as original
from chb_signal_detector import CHANNELS, parse_header
from chb_signal_source import require

PROTOCOL = "df9d210392ac40bdec030f4c543be0ce43db4d20"
PINS = {
    "docs/CHB-COVERAGE-PLAN.md": "5bbb554c0ab6eef7f36ef5161f7d173ea798c58485eafc2fd3b38730ccd755c8",
    "scripts/chb_extension_export.py": "d7a701eb47202f4a707cd5357f05cf7b011885ff06a1479758fce30f68538c55",
    "scripts/chb_signal_detector.py": "179836f7f464153b234545d79a07d5d82d09dcb75fb6a8c79f3fa8e28cb52867",
}


def audit_identity():
    for name, digest in PINS.items():
        require(sha256((extension.S.ROOT/name).read_bytes()).hexdigest() == digest, "Coverage code drift")
    return dict(protocol=PROTOCOL, dependencies=PINS, version=sha256(Path(__file__).read_bytes()).hexdigest(),
                analysis=frozen.implementation(), method=extension.provenance())


def dimensions(file, length, rec):
    """Read the EDF fixed dimensions and signal labels only. No patient fields or samples in the result."""
    file.seek(0, os.SEEK_END)
    require(file.tell() == length and 0 < length <= original.MAX_EDF, "Incomplete EDF")
    file.seek(0)
    require(file.read(8).strip() == b"0", "Invalid EDF version")
    file.seek(184)
    size = int(file.read(8))
    require(not file.read(44).strip().startswith(b"EDF+D"), "Expected a continuous recording")
    seconds = int(file.read(8))
    interval = float(file.read(8))
    channels = int(file.read(4))
    require(6 <= channels <= 64 and size == 256*(channels+1) and interval == 1 and
            60 <= seconds <= 14460 and abs(seconds-rec.seconds) <= 60 and
            all(0 <= a < b <= seconds for a,b in rec.events) and size+512*channels*seconds == length,
            "Duration or dimensions conflict")
    labels = Counter(file.read(16).decode("ascii").strip().upper() for _ in range(channels))
    file.seek(256+216*channels)
    require(all(int(file.read(8)) == 256 for _ in range(channels)), "Clock mismatch")
    distinct = sum(labels[name] == 1 for name in CHANNELS)
    require(distinct < 6, "This file requires regular analysis or further adjudication")
    try:
        parse_header(file, length)
    except ValueError as exc:
        require(str(exc) == "Fewer than six distinct selected derivations", "Unexpected detector exclusion")
    else:
        raise ValueError("Header checks disagree")
    return dict(seconds=seconds, bytes=length, channels=channels, distinct=distinct)


def check_header(row, rec, binding):
    require(isinstance(row, dict) and set(row) == {"key","seconds","bytes","channels","distinct","timing"} and
            row["key"] == dict(binding=binding, edf=rec.digest, annotation=rec.annotation),
            "Wrong header identity or fields")
    seconds, length, channels, distinct = [row[k] for k in ("seconds","bytes","channels","distinct")]
    require(all(type(k)==int for k in (seconds, length, channels, distinct)) and
            60 <= seconds <= 14460 and abs(seconds-rec.seconds) <= 60 and
            6 <= channels <= 64 and 0 <= distinct < 6 and 0 < length <= original.MAX_EDF and
            length == 256*(channels+1)+512*channels*seconds and
            all(0 <= a < b <= seconds for a,b in rec.events) and bool(rec.events) == bool(rec.annotation),
            "Invalid header coverage")
    timing = row["timing"]
    require(isinstance(timing,dict) and set(timing)=={"markerDifferences","maximumMarkerShiftSamples"} and
            all(type(k)==int for k in timing.values()) and
            0 <= timing["markerDifferences"] <= 2*len(rec.events) and
            0 <= timing["maximumMarkerShiftSamples"] <= 256 and
            bool(timing["markerDifferences"]) == bool(timing["maximumMarkerShiftSamples"]),
            "Invalid marker evidence")


def retrieve(rec, binding):
    with TemporaryFile() as file:
        length = original.download(rec.path,rec.digest,file)
        meta = dimensions(file, length, rec)
    timing = dict(markerDifferences=0,maximumMarkerShiftSamples=0)
    if rec.annotation:
        with BytesIO() as markers:
            original.download(rec.path+".seizures",rec.annotation,markers)
            timing = original.annotation_discrepancies(markers.getvalue(),rec.events,meta["seconds"])
    row = dict(key=dict(binding=binding,edf=rec.digest,annotation=rec.annotation),timing=timing,**meta)
    check_header(row, rec, binding)
    return row


def headers(folder, remaining, binding):
    expected = {r.digest+".json":r for r in remaining}
    require(len(expected)==len(remaining), "Repeated header")
    out = {}
    for path in folder.iterdir():
        require(path.name in expected and not path.is_symlink() and path.is_file() and
                path.stat().st_uid == os.getuid() and not path.stat().st_mode & 0o077, "Unexpected private entry")
        r = expected[path.name]
        row = original.load(path)
        check_header(row, r, binding)
        out[r.digest] = row
    return out


def capacity(seconds):
    require(type(seconds)==int and 60 <= seconds <= 14460, "Invalid clock")
    cap = extension.sampling.alarm_cap(seconds)
    require(cap == len(range(63,seconds,6)), "Alarm spacing calculation differs")
    return cap


def coverage(records, rows, extra, inventory):
    """No partial rate. A missing clock suppresses its stratum's arithmetic interval."""
    ids = {r.digest for r in records}
    require(len(records)==len(ids) and set(rows).isdisjoint(extra) and
            set(rows) | set(extra) <= ids, "Coverage overlap or missing membership")
    scored = [(r,rows[r.digest]) for r in records if r.digest in rows]
    excluded = [(r,extra[r.digest]) for r in records if r.digest in extra]
    summary = inventory["counts"]["all"]
    require(len(scored)==summary["files"] and sum(len(r.events) for r,_ in scored)==summary["events"] and
            sum(row["summary"]["seconds"] for _,row in scored)==summary["seconds"] and
            summary["events"] <= inventory["frame"]["events"], "Verified coverage mismatch")
    seconds = summary["seconds"]
    ready = sum(row["summary"]["readySeconds"] for _,row in scored)
    require(0 <= ready <= seconds and ready==inventory["exposure"]["readySeconds"] and
            seconds>0 and inventory["frame"]["events"]>0, "Invalid exposure")
    missing = len(records)-len(scored)-len(excluded)
    total = None if missing else seconds+sum(row["seconds"] for _,row in excluded)

    def limits(background):
        use = lambda r: not background or not r.events
        observations = [row for r,row in scored if use(r)]
        supplement = [row for r,row in excluded if use(r)]
        count = sum(1 for r in records if use(r))
        expected = inventory["endpoints"]["negativeFalseAlarmsPerHour" if background else "falseAlarmsPerHour"]
        if len(observations)+len(supplement)<count:
            require(expected is None, "Unexpected rate for an incomplete stratum")
            return None
        elapsed = sum(row["summary"]["seconds"] for row in observations)+sum(row["seconds"] for row in supplement)
        cap = sum(capacity(row["seconds"]) for row in supplement)
        false = sum(row["metrics"]["falseAlarms"] for row in observations)
        require(elapsed>0 and all(0<=row["metrics"]["falseAlarms"]<=row["metrics"]["alarms"]<=
                capacity(row["summary"]["seconds"]) for row in observations), "Score exceeds timing capacity")
        bounds = [3600*n/elapsed for n in (false,false+cap)]
        if supplement:
            require(expected is None,"A header cannot complete a signal evaluation")
        else:
            require(expected is not None and max(abs(k-expected["pooled"]) for k in bounds)<1e-12,
                    "Bounds do not recover the complete estimate")
        return dict(observedSeconds=elapsed, additionalAlarmCap=cap, arithmeticLimits=bounds)

    return dict(scoredFiles=len(scored), confirmedMontageExclusions=len(excluded), unresolvedFiles=missing,
                scoredEventFraction=summary["events"]/inventory["frame"]["events"],
                readyFractionWithinScored=ready/seconds, totalObservedSeconds=total,
                scoredTimeFraction=seconds/total if total else None, readyTimeFraction=ready/total if total else None,
                overall=limits(False), background=limits(True))


def run(metadata, prior, signals, audit, fetch=False):
    extension.distinct(metadata,prior,signals,audit)
    identity = audit_identity()
    # Reproduce the entire published selection and extension with the original offline exporter.
    result = frozen.aggregate(metadata,prior,signals)
    with original.workspace(signals) as folder, original.workspace(audit) as directory:
        records, previous, lock, info, rows = extension.snapshot(metadata,prior,folder)
        require(original.fingerprint(rows)==result["receiptSetSha256"] and
                original.fingerprint(lock)==result["thresholdCommitment"] and info==identity["method"],
                "Extension changed after replay")
        binding = original.fingerprint(dict(identity=identity,calibration=original.fingerprint(lock)))
        remaining = tuple(r for r in records if r.digest not in rows)
        evidence = headers(directory,remaining,binding)
        if fetch:
            for rec in remaining:
                if rec.digest in evidence:
                    continue
                try:
                    receipt = retrieve(rec,binding)
                except (OSError,ValueError):
                    # Leave transport, unexpected headers and marker refusals unresolved.
                    continue
                original.save(directory/(rec.digest+".json"),receipt)
                descriptor = os.open(directory,os.O_DIRECTORY|os.O_RDONLY)
                try:
                    os.fsync(descriptor)
                finally:
                    os.close(descriptor)
                evidence[rec.digest] = receipt
        require(evidence == headers(directory,remaining,binding) and identity == audit_identity(),
                "Header evidence or implementation changed")
        new_rows = extension.reread(folder,records,previous,lock,original.fingerprint(info))
        require(new_rows==rows and records==extension.frame(metadata.resolve()), "Extension changed during review")
        result["technicalCoverage"] = coverage(records,rows,evidence,result["results"])
        result["coverageProtocol"] = PROTOCOL
        result["coverageStudySha256"] = original.fingerprint(identity)
        result["schema"] = "cerebro-chb-technical-coverage-v1"
        return result


def main():
    os.umask(0o077)
    p = argparse.ArgumentParser(description=__doc__)
    for key in ("metadata","prior","signals","audit"):
        p.add_argument(key,type=Path)
    p.add_argument("--fetch", action="store_true", help="Retrieve only still-unscored objects for the header audit")
    p.add_argument("--private-report", action="store_true",help="Include outcome counts in private review output")
    args = p.parse_args()
    result = run(args.metadata,args.prior,args.signals,args.audit,args.fetch)
    if not args.private_report:
        cov = result["technicalCoverage"]
        result = {k:cov[k] for k in ["scoredFiles","confirmedMontageExclusions","unresolvedFiles"]}
    print(json.dumps(result,sort_keys=True,indent=2,allow_nan=False))
    return 0 if result.get("complete") or result.get("scoredFiles")==473 else 2


if __name__ == "__main__":
    raise SystemExit(main())
