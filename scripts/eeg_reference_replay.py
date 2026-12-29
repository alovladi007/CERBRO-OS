"""Recover and compare the public aggregate inputs of both historical EEG evaluations."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[1]
MODULES = {
    "encoder-results": ("encoder", "834d01e1da66031b681e8474647133ce6754f50fe1e7fc0be05e607c84776098"),
    "encoder-evaluation": ("evaluation", "db7415bd0d601ddc28c0efde318efb3761ef04bf74134d7b0fff394e3a44da27"),
    "eeg-transfer-evidence": ("evidence", "643d4bd5f3625af1656f94b46ccb0702458e496a4c73c17063d0885835c92e2d"),
    "cho-evidence": ("evidence", "b62aec83a87399502ae6f230f4e91383ff9b87fa3d6989af5f6b3e2f91b96ac8"),
}
EXTRAS = dict(files=345, license="ODC-By 1.0 and CC BY-ND 4.0", doi="10.13026/C28G6P",
              licenseUrl="https://bnci-horizon-2020.eu/database/data-sets")
SCORER = "d3e08be4b45c1c88e3eed9c591832dcb49654726a50b4689ecc519ef78b02cb8"


def require(value, reason):
    if not value:
        raise ValueError(reason)


def module(name):
    symbol, digest = MODULES[name]
    path = ROOT/"web/lib"/(name+".mjs")
    raw = path.read_bytes()
    require(not path.is_symlink() and sha256(raw).hexdigest() == digest, "Changed aggregate publication")
    prefix = "export const " + symbol + " = "
    return json.loads(raw.decode().split(prefix, 1)[1].strip().removesuffix(";"))


def published():
    return dict(main=module("encoder-evaluation")["referenceSha256"],
                workbench=module("encoder-results")["referenceSha256"])


def normalized(data, key):
    result = dict(data)
    if key == "transfer":
        for name, value in EXTRAS.items():
            require(result.pop(name) == value, "Presentation fields changed")
    else:
        require(key == "cho", "Unexpected reference")
    return result


def canonical(data):
    return (json.dumps(data, allow_nan=False, sort_keys=True, indent=2)+"\n").encode()


def main_files():
    """Use the Python computation reports, including original number formatting."""
    expected = published()["main"]
    reports = {"transfer":module("eeg-transfer-evidence"), "cho":module("cho-evidence")}
    output = {k:canonical(normalized(v, k)) for k, v in reports.items()}
    require({k:sha256(v).hexdigest() for k, v in output.items()} == expected, "Reference mismatch")
    return output


def equivalent(first, second):
    if isinstance(first, dict):
        return type(second) is dict and first.keys() == second.keys() and all(
            equivalent(value, second[name]) for name, value in first.items())
    if isinstance(first, list):
        return type(second) is list and len(first) == len(second) and all(
            equivalent(a, b) for a, b in zip(first, second))
    if type(first) in (int, float):
        return type(second) in (int, float) and first == second
    return type(first) is type(second) and first == second


def reconcile(a, b, key):
    left, right = json.loads(a), normalized(json.loads(b), key)
    require(equivalent(left, right), "Reference content changed")
    return dict(comparedFields=len(left), presentationOnly=list(EXTRAS) if key == "transfer" else [],
                numericallyEquivalent=True)


def replay():
    require(sha256((ROOT/"scripts/eeg_encoder_score.py").read_bytes()).hexdigest() == SCORER,
            "Historical scorer changed")
    main = main_files()
    expected = published()
    reports = {}
    for key, name in (("transfer","eeg-transfer-evidence"), ("cho","cho-evidence")):
        encoded = json.dumps(module(name), allow_nan=False).encode()
        # Only JSON goes through stdin. The two historical evidence modules are never evaluated.
        raw = subprocess.run(["node", "-e", 'console.log(JSON.stringify(JSON.parse('
                              'require("node:fs").readFileSync(0,"utf8")),null,2))'],
                             input=encoded, capture_output=True, check=True, timeout=30).stdout
        require(sha256(raw).hexdigest() == expected["workbench"][key], "Workbench file differs")
        reports[key] = dict(**reconcile(main[key], raw, key), mainBytes=len(main[key]), workbenchBytes=len(raw),
                            mainSha256=expected["main"][key], workbenchSha256=expected["workbench"][key])
    return dict(schema="cerebro-eeg-reference-replay-v1", sources={k:v[1] for k,v in MODULES.items()},
                referenceFiles=reports, historicalScorerSha256=SCORER,
                reproducedFiles=4, predictionDifferenceExplained=False)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    result = canonical(replay())
    if args.check:
        require((ROOT/"docs/EEG-REFERENCE-REPLAY.json").read_bytes() == result, "Receipt differs")
        print("Four published reference fingerprints match. Both normalized comparisons agree.")
    else:
        print(result.decode(), end="")
