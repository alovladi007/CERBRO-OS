"""Replay the frozen PhysioNet and Graz transfer study from original local files."""
from hashlib import sha256
from importlib.metadata import version
import json
import os
from pathlib import Path
import resource
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import eeg_reference_replay as reference

TRANSFER = "8ecb1ac40bb4ebd2a17dacf2350af485dd2d1b9edd40187d58c1d4e03f5f5db6"
READER = "6e54ddd484ca7d78b3bad07459da36a6ac031667dc9f81156792a1b4e82b44da"
VERSIONS = {"numpy": "2.3.5", "scipy": "1.17.0", "scikit-learn": "1.8.0", "mne": "1.10.2"}


def require(ok):
    if not ok:
        raise ValueError("Transfer replay could not be verified")


def approved():
    raw = reference.main_files()["transfer"]
    require(sha256(raw).hexdigest() == TRANSFER)
    published = json.loads(raw)
    for name, digest in {**published["sha256"], "verify_transfer.py": READER}.items():
        path = HERE/name
        require(not path.is_symlink() and sha256(path.read_bytes()).hexdigest() == digest)
    return raw


def check_cache(inventory):
    require(inventory["completeInputs"] == ["source", "graz"] and inventory["omitted"] == ["cho"])
    for key, expected in (("source", 327), ("graz", 18)):
        group = inventory["groups"][key]
        require(group["verified"] == group["expected"] == expected and
                group["packed"] == group["missing"] == group["rejected"] == 0)


def crosscheck(eeg, independent, source, target):
    # Reload inputs after the original analysis, with a separate classifier solve.
    train, held = eeg.physionet(source)
    days, _ = eeg.graz(target)
    require(len(held) == 43 and len(train) == 60 and len(days["T"]) == len(days["E"]) == 9)
    checks = {}
    for key, group in (("source", held), ("grazTrainingDay", days["T"]), ("grazEvaluationDay", days["E"])):
        checks[key] = independent.check_decisions(train, group, eeg.FEATURES)
    checks["personalCalibration"] = sum(
        independent.check_decisions([a], [b], (*eeg.FEATURES, "eye"))
        for a, b in zip(days["T"], days["E"], strict=True))
    require(checks == dict(source=1918*5, grazTrainingDay=1163*5, grazEvaluationDay=1183*5,
                           personalCalibration=1183*6))
    return checks


def replay(source, target):
    require(sys.platform == "linux" and sys.version_info[:2] == (3, 12))
    require(all(version(key) == expected for key, expected in VERSIONS.items()))
    raw = approved()
    import eeg_cache_recovery as inventory
    import eeg_transfer as eeg
    import verify_transfer as independent

    before = inventory.audit(source, graz=target)
    check_cache(before)
    result = eeg.analyze(source, target)
    require(reference.canonical(result) == raw)
    checks = crosscheck(eeg, independent, source, target)
    require(inventory.audit(source, graz=target) == before and approved() == raw)
    return dict(schema="cerebro-transfer-recheck-v1", transferSha256=TRANSFER,
                verificationCodeSha256=READER, verifiedOriginalFiles={"source": 327, "graz": 18},
                matchedDecisions=checks, totalDecisions=sum(checks.values()),
                refitDraws=result["refit"]["draws"], aggregateBytes=len(raw),
                scope="Historical classifier replay on overlapping observations. No encoder fits or new participants.")


def main():
    try:
        require(sys.flags.isolated and sys.dont_write_bytecode and len(sys.argv) == 3)
        os.umask(0o077)
        resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
        for key in ("OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS", "OMP_NUM_THREADS"):
            os.environ[key] = "1"

        def offline(event, _args):
            if event in {"socket.connect", "socket.bind", "socket.sendto", "socket.getaddrinfo"}:
                raise PermissionError("Offline analysis only")

        sys.addaudithook(offline)
        receipt = replay(*map(Path, sys.argv[1:]))
        sys.stdout.buffer.write(reference.canonical(receipt))
        return 0
    except (Exception, KeyboardInterrupt):
        print("Transfer replay withheld. Check runtime, original files, provenance and agreement.", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
