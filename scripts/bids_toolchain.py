"""Offline provenance check for the pinned CAMRI validation tools. Does not execute a validator or open images."""
import argparse
import base64
import csv
from hashlib import sha256
from io import BytesIO, StringIO
import json
import os
from pathlib import Path
import platform
import re
import stat
import subprocess
import sys
from zipfile import ZipFile

HERE = Path(__file__).resolve().parent
RELEASE = "cee84e101e6d1433530d329756a80ae933a58c2e"
WHEEL = "45e37e791f4fec10fd421055b7252171284a36dbdd368848b211f9b4f22fc415"
DENO = "af311da844fc9898be927f0ebc271057bebce4b4ea53287b45fd44b795bc37e5"
BUNDLE = "2f372d9e4ef9d99537323ed5315c71e8eea2ed99d3a492f6a6c8f5f6f31bdedb"
MAP = "f18395e5bea454a6e83cf7baabdaf7308b9bee8a946a70674339a565906cae28"
UPSTREAM = "aba2026dcdbe6e62ff5dc9dc3f9f278d249ae2c28d488c6ba73caccda16515fc"
LOCK = "70eedc6a5450393a3bc34a8b72a9e4ee13067ac81ddf207eeff5ddf768637b1a"
BUILD = "6351ffaef0ed2cfbe5ecea2d64b33bee4fe47a57cef50cbf746aa3ecc82bb681"
SCHEMA_JSON = "cd5e4a65f4a41cfa700a56c3f316fbd70261ce6b4c980d3b169fbbeee7177605"
LITERAL = "6eea139a41543d0451a09a74020117fc6c5ba0dcb2946e50ff4f07911af72fcc"
CANONICAL = "a0f17d0a585eecc5a2e1d66ce7d2e81d63dbb205a769db55215077f24c22f5f9"
RECEIPT = "8f6f9e77e9f4264e43d8df854c41b8f0460f4e7848ef15b12642ddfd1fba613e"
LAUNCHER = {
    "camri_validation.py": "2d57891d7b86271995f7df2f8301aca13ec596cf32805792a2bce21d79e10d08",
    "camri_inventory.py": "eb0e97431741ba7f7766b9d491552243aae66bcad88cf7ba216e3da367ae783d",
    "bids_release_gate.py": "a1f25b7fcceabd1ffe7ba3ac828e528822065ce493eb85258c1058149ff58104",
    "bids_pipelines.py": "29c93e5990f7a7da924dbc1a00e7a43139bdbbfffa62c85981ba1f11222aeb36",
    "bids_subject_split.py": "0c4e3ece1b2e75decabcbc01f4b2f944ab84b211882e7ad955cbc1a9b5f14c80",
}
BUNDLE_NAME = "bids_validator_deno/bids-validator.js"
SCHEMA_NAME = "deno:https://jsr.io/@bids/schema/2.0.1/schema.json"
RECORD = "bids_validator_deno-3.1.1.dist-info/RECORD"
MIB = 1024**2


def require(condition):
    if not condition:
        raise ValueError("Provenance not established")


def pin(data, expected):
    require(sha256(data).hexdigest() == expected)
    return data


def identity(info):
    return info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns


def binary(path, limit, *, content=False):
    require(path.is_absolute() and path.resolve(strict=True) == path)
    digest = sha256()
    blocks = []
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as stream:
        before = os.fstat(stream.fileno())
        require(stat.S_ISREG(before.st_mode) and 0 < before.st_size <= limit)
        while block := stream.read(MIB):
            require(stream.tell() <= limit)
            digest.update(block)
            if content:
                blocks.append(block)
        require(stream.tell() == before.st_size and
                identity(before) == identity(os.fstat(stream.fileno())) == identity(path.lstat()))
    return b"".join(blocks) if content else digest.hexdigest()


def record_check(members):
    """Verify every wheel entry against RECORD, in addition to the publisher's outer hash."""
    rows = list(csv.reader(StringIO(members[RECORD].decode("utf8"))))
    require(len(rows) == len(members) == len({row[0] for row in rows}))
    for name, checksum, size in rows:
        require(name in members)
        if name == RECORD:
            require(checksum == size == "")
        else:
            data = members[name]
            encoded = base64.urlsafe_b64encode(sha256(data).digest()).decode().rstrip("=")
            require(checksum == "sha256="+encoded and size == str(len(data)))


def wheel_members(path):
    data = pin(binary(path, 5*MIB, content=True), WHEEL)
    with ZipFile(BytesIO(data)) as archive:
        names = archive.namelist()
        require(len(names) == len(set(names)) == 8)
        require(sum(i.file_size for i in archive.infolist()) < 30*MIB)
        members = {name:archive.read(name) for name in names}
    record_check(members)
    bundle = pin(members[BUNDLE_NAME], BUNDLE)
    source_map = json.loads(pin(members[BUNDLE_NAME+".map"], MAP))
    names, contents = source_map["sources"], source_map["sourcesContent"]
    require(source_map["version"] == 3 and len(names) == len(contents) == 743)
    local = {}
    for name, text in zip(names, contents):
        if name == "../../deno.json" or name.startswith("../../src/"):
            path = name[6:]
            require(path not in local and re.fullmatch(r"[a-zA-Z0-9_./-]+", path) and ".." not in path)
            local[path] = text.encode()
    require(len(local) == 53 and names.count(SCHEMA_NAME) == 1)
    mapped = pin(contents[names.index(SCHEMA_NAME)].encode(), SCHEMA_JSON)
    return bundle, mapped, local


def unique(pairs):
    result = dict(pairs)
    require(len(pairs) == len(result))
    return result


def canonical(data):
    return json.dumps(data, allow_nan=False, ensure_ascii=True, sort_keys=True, separators=(",", ":")).encode()


def decode_schema(literal):
    """Convert just the pinned bundle's data literal into JSON. No evaluation of JavaScript."""
    require(len(literal) < MIB and "${" not in literal)

    def token(match):
        text = match[0]
        if text[0] not in ('"', "'", "`"):
            return json.dumps(text)  # Bare identifier key.
        body = text[1:-1]
        if text[0] == "'":
            body = body.replace("\\'", "'")
        if text[0] != '"':
            body = body.replace('"', '\\"').replace('\n', '\\n')
        body = re.sub(r'\\x([a-fA-F0-9]{2})', r'\\u00\1', body)
        return '"'+body+'"'

    pattern = r'''"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`|[a-zA-Z_$][a-zA-Z0-9_$]*(?=\s*:)'''
    return json.loads(re.sub(pattern, token, literal), object_pairs_hook=unique)


def compare_schema(bundle, mapped):
    start = ("// "+SCHEMA_NAME+"\nvar schema_default = ").encode()
    end = b";\n\n// deno:https://jsr.io/@bids/schema/2.0.1/mod.ts\nvar schema = schema_default;"
    require(bundle.count(start) == bundle.count(end) == 1)
    literal = pin(bundle[bundle.index(start)+len(start):bundle.index(end)], LITERAL)
    actual = decode_schema(literal.decode())
    source = json.loads(mapped, object_pairs_hook=unique)
    # The one whole-valued decimal in this expression fixture is spelled "1" by the JS bundler.
    fixture = source["meta"]["expression_tests"][76]["result"]
    require(type(fixture[0]) is float and fixture[0] == 1.0)
    fixture[0] = 1
    require(canonical(source) == canonical(actual))
    pin(canonical(actual), CANONICAL)
    require(actual["schema_version"] == "2.0.1" and actual["bids_version"] == "1.11.2")


def git(repo, *arguments, data=None):
    env = {"PATH":"/usr/bin:/bin", "GIT_CONFIG_NOSYSTEM":"1", "GIT_CONFIG_GLOBAL":os.devnull,
           "GIT_NO_LAZY_FETCH":"1", "GIT_NO_REPLACE_OBJECTS":"1", "GIT_TERMINAL_PROMPT":"0"}
    return subprocess.run(["git", "-c", "protocol.allow=never", "-C", str(repo), *arguments],
                          input=data, capture_output=True, check=True, timeout=30, env=env).stdout


def compare_release(repo, local):
    require(repo.is_dir() and repo.resolve(strict=True) == repo)
    require(git(repo, "rev-parse", "--verify", "refs/tags/3.1.1^{commit}").strip() == RELEASE.encode())
    fingerprint = sha256()
    for name, body in sorted(local.items()):
        fingerprint.update(name.encode()+b"\0"+sha256(body).digest())
    require(fingerprint.hexdigest() == UPSTREAM)
    names = [*sorted(local), "deno.lock", "pdm_build.py"]
    stream = BytesIO(git(repo, "cat-file", "--batch", data="".join(f"{RELEASE}:{name}\n" for name in names).encode()))
    contents = {}
    for name in names:
        _, kind, size = stream.readline().split()
        require(kind == b"blob" and 0 < int(size) < MIB)
        content = stream.read(int(size))
        require(len(content) == int(size) and stream.read(1) == b"\n")
        contents[name] = content
    require(not stream.read(1))
    lock = json.loads(pin(contents.pop("deno.lock"), LOCK))
    pin(contents.pop("pdm_build.py"), BUILD)
    require(contents == local)
    package = json.loads(local["deno.json"])
    require(package["name"] == "@bids/validator" and package["version"] == "3.1.1")
    require(lock["specifiers"][package["imports"]["@bids/schema"]] == "2.0.1")


def evidence():
    for name, checksum in LAUNCHER.items():
        require(binary(HERE/name, MIB) == checksum)
    data = binary(HERE.parent/"docs/CAMRI-VALIDATION.json", MIB, content=True)
    report = json.loads(pin(data, RECEIPT))
    v = report["validator"]
    require(report["processingCleared"] is False and report["source"]["declaredBidsVersion"] == "1.0.1")
    require((v["denoSha256"], v["wheelSha256"], v["scriptSha256"]) == (DENO, WHEEL, BUNDLE))
    require((v["version"], v["deno"], v["schemaVersion"], v["schemaBidsVersion"]) ==
            ("3.1.1", "2.5.6", "2.0.1", "1.11.2") and v["matchesDeclaredBidsVersion"] is False)


def verify(repo, wheel, deno):
    evidence()
    require(binary(deno, 128*MIB) == DENO and os.access(deno, os.X_OK))
    bundle, mapped, local = wheel_members(wheel)
    compare_schema(bundle, mapped)
    compare_release(repo, local)
    return dict(schema="cerebro-bids-toolchain-v1", scope="static-after-validation",
                validationReceiptSha256=RECEIPT, invokedValidation=False, processingCleared=False,
                validationLauncherSha256=LAUNCHER["camri_validation.py"], localCodeFiles=len(LAUNCHER),
                localCodeMapSha256=sha256(canonical(LAUNCHER)).hexdigest(),
                checkerPython=platform.python_version(), checkerPythonSha256=binary(Path(sys.executable).resolve(), 256*MIB),
                nativeRuntime=dict(name="deno", version="2.5.6", executableSha256=DENO),
                distribution=dict(validator="3.1.1", release=RELEASE, wheelSha256=WHEEL, recordEntriesChecked=7,
                                  scriptSha256=BUNDLE, mapSha256=MAP, mappedProjectFilesMatched=len(local),
                                  projectSourcesSha256=UPSTREAM, buildSourceSha256=BUILD, lockSha256=LOCK),
                embeddedSchema=dict(version="2.0.1", bidsVersion="1.11.2", dataDeclaredVersion="1.0.1",
                                    declaredVersionMatches=False, sourceJsonSha256=SCHEMA_JSON,
                                    javascriptLiteralSha256=LITERAL, normalizedSha256=CANONICAL,
                                    decimalSpellingsNormalized=1, sourceAndLiteralAgree=True),
                independentlyRebuilt=False)


class Parser(argparse.ArgumentParser):
    def error(self, message):
        raise ValueError()


def main(args=None):
    cli = Parser(description=__doc__, allow_abbrev=False)
    cli.add_argument("validator_git", type=Path)
    cli.add_argument("wheel", type=Path)
    cli.add_argument("deno", type=Path)
    cli.add_argument("--expect-report", help="Require the complete reviewed JSON output SHA-256.")
    try:
        opts = cli.parse_args(args)
        result = verify(opts.validator_git, opts.wheel, opts.deno)
        raw = (json.dumps(result, sort_keys=True, indent=2, allow_nan=False)+"\n").encode()
        if opts.expect_report is not None:
            pin(raw, opts.expect_report)
        sys.stdout.buffer.write(raw)
        return 0
    except (Exception, KeyboardInterrupt):
        print('{"status":"unverified"}')
        return 1


if __name__ == "__main__":
    sys.exit(main())
