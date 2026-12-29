"""Check the public replay with a second implementation, without retaining individual windows."""
import argparse
from base64 import b64encode
from collections import Counter
import json
import os
from pathlib import Path
import subprocess

import numpy as np

import eeg_reliability as study
from physionet_fetch import ensure, private, verified


def compare(process, ref, candidate):
    payload = np.vstack((ref, candidate)).astype("<f8").tobytes()
    process.stdin.write(b64encode(payload) + b"\n")
    process.stdin.flush()
    line = process.stdout.readline(4096)
    ensure(line.endswith(b"\n"), "Missing comparison")
    response = json.loads(line)
    expected = study.match(ref, candidate)
    ensure(response["mapping"] == [dict(channel=x[0], delay=x[1]) if x else None for x in expected],
           "Assignment or abstention mismatch")
    if None in expected:
        ensure(response["rawRmse"] is None and response["correctedRmse"] is None,
               "Error reported for an unresolved map")
        return 0
    margin = study.MAX_LAG
    target = ref[:, margin:-margin]
    raw = np.sqrt(np.mean((candidate[:, margin:-margin] - target)**2))
    corrected = np.sqrt(np.mean((study.aligned(candidate, expected) - target)**2))
    ensure(abs(response["rawRmse"] - raw) <= 1e-8 and abs(response["correctedRmse"] - corrected) <= 1e-8,
           "Signal alignment error mismatch")
    return 1


def verify(root):
    root = private(root)
    checks = study.selected(root, "imagery")
    total = Counter()
    command = ["node", str(Path(__file__).with_suffix(".mjs"))]
    with subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE) as process:
        try:
            for name, digest in checks.items():
                if name[5:7] not in ("04", "12"):
                    continue
                rec = study.parse(verified(root / name, digest))
                if not rec.clock_ok or len(rec.digital) < 36:
                    total["skipped"] += 1
                    continue
                samples = np.stack([rec.digital[:, rec.names.index(c), :].ravel() for c in study.PICKS])
                start, end = 20 * rec.rate, 36 * rec.rate
                ref = samples[:, start:end].astype(float)
                routed = ref[[5, 1, 2, 3, 4, 0, 6, 7, 8, 9]]
                routed[1] = samples[1, start-5:end-5]
                rng = np.random.default_rng(int(digest, 16))
                for input_data in (routed, ref):
                    candidate = input_data * np.linspace(.98, 1.02, 10)[:, None]
                    candidate += np.linspace(-3, 3, 10)[:, None]
                    candidate += rng.normal(size=ref.shape)
                    total["pairedErrors"] += compare(process, ref, candidate)
                    total["assignments"] += len(ref)
                    total["windows"] += 1
                total["recordings"] += 1
            ensure(total["recordings"] + total["skipped"] == 218 and total["windows"] > 0,
                   "Incomplete replay")
        finally:
            process.stdin.close()
            process.wait(timeout=60)
        ensure(process.returncode == 0, "Independent replay failed")
    return dict(recordings=total["recordings"], skipped=total["skipped"],
                windows=total["windows"], channelDecisions=total["assignments"],
                pairedErrorComparisons=total["pairedErrors"], absoluteToleranceUv=1e-8)


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    print(json.dumps(verify(parser.parse_args().root), sort_keys=True))
