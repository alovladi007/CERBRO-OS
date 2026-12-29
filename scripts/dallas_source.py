"""Acquire verified Dallas files in private storage. The source amendment is opt-in."""
import argparse
from hashlib import sha1, sha256
import json
import os
from pathlib import Path
import stat
from tempfile import NamedTemporaryFile
from time import sleep
from urllib.error import URLError, HTTPError
from urllib.parse import parse_qs, urlsplit
from urllib.request import build_opener, HTTPRedirectHandler, Request

ROOT = Path(__file__).resolve().parents[1]
REVISION = "077d0a4e4f32b7c18e3628893a96708ef24e1178"
DOI = "10.18112/openneuro.ds004856.v1.3.0"
GIT = "https://raw.githubusercontent.com/OpenNeuroDatasets/ds004856/"+REVISION+"/"
S3 = "https://s3.amazonaws.com/openneuro.org/ds004856/"
ROSTER = "participants.tsv"
COGNITION = "derivatives/cognition/Construct4_EpisodicMemory.xlsx"
IMAGING = "derivatives/brainsummary/Template_Structural_MRI.xlsx"
PRIOR = "27484dafb59c66bd625932d4ca5299cda0c54b68"
PRIOR_DOI = "10.18112/openneuro.ds004856.v1.2.0"
PRIOR_GIT = GIT.replace(REVISION, PRIOR)
TREE = "https://api.github.com/repos/OpenNeuroDatasets/ds004856/git/trees/1.2.0"
PRIOR_FILE = "cognition/Construct4_EpisodicMemory.xlsx"
SNAPSHOT = "https://openneuro.org/crn/datasets/ds004856/snapshots/1.2.0/files/"+PRIOR_FILE.replace("/", ":")
DESCRIPTION = "1.2.0-dataset_description.json"
POINTER = "1.2.0-Construct4_EpisodicMemory.pointer"
AMENDED = "1.2.0-Construct4_EpisodicMemory.xlsx"
PINS = {
    "README": (20685, "ebbc907385e6cf1511c77fe5d2a8cc5ac22a1c08"),
    "dataset_description.json": (1409, "57cf9755301ae3f2e604b4e417df1ebcf238f7d5"),
    "participants.json": (6958, "1d6f51e9dc006f6f726e1ed98f385e4286faef96"),
    ROSTER: (65202, "7fe4d8c7ba3527f0f1546fce4dfa0b388555b1a5"),
    COGNITION: (658773, "6760fa7b5901e9ba931755b47a7c75b806dc607f1de19b8275a9c6e791953bec"),
    IMAGING: (2653261, "4de326963652a08a8b0ca5c2d9c2828b464ac10d6b279941faeee30a53b1b94f"),
    DESCRIPTION: (1221, "fd5e2a168b70d9661b6cfb91083c3c2337b0369a"),
    POINTER: (201, "03044feb5602075a982a07ddecea24c2ca4f1fdf"),
    AMENDED: (614666, "55c5ed9a82b56c2184b3117cc9f9f60de763473c7b86aa29fe977c5cf44715e2")
}


def require(test, message):
    if not test:
        raise ValueError(message)


def storage(root, create=False):
    folder = root.resolve()
    require(folder == Path(os.path.abspath(root)) and not folder.is_relative_to(ROOT),
            "Use a direct path outside the checkout")
    if create:
        folder.mkdir(mode=0o700, exist_ok=True)
    details = folder.lstat()
    require(stat.S_ISDIR(details.st_mode) and details.st_uid == os.getuid()
            and stat.S_IMODE(details.st_mode) == 0o700, "Expected owner-only 0700 storage")
    return folder


def verified(key, raw):
    size, expected = PINS[key]
    require(len(raw) == size, "Dallas source size changed")
    actual = (sha256(raw) if len(expected) == 64 else
              sha1(b"blob "+str(size).encode()+b"\0"+raw, usedforsecurity=False))
    require(actual.hexdigest() == expected, "Dallas source digest changed")
    return raw


def read(root, key):
    size = PINS[key][0]
    path = root/Path(key).name
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as stream:
        info = os.fstat(stream.fileno())
        require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and info.st_size == size
                and info.st_uid == os.getuid() and info.st_mode & 0o077 == 0, "Unsafe Dallas input")
        return verified(key, stream.read(size+1))


def metadata(root):
    release = json.loads(read(root, "dataset_description.json"))
    require(release["License"] == "CC0" and release["DatasetDOI"] == "doi:"+DOI
            and b"(CC0)" in read(root, "README"), "Unexpected release or terms")
    return json.loads(read(root, "participants.json"))


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def check_tree(raw):
    doc = json.loads(raw)
    require(doc["sha"] == PRIOR and doc.get("truncated") is False, "Earlier Dallas snapshot changed")
    for remote, key in [("dataset_description.json", DESCRIPTION), ("participants.json", "participants.json"),
                        (ROSTER, ROSTER)]:
        matches = [(item["size"], item["sha"]) for item in doc["tree"] if item["path"] == remote]
        require(matches == [PINS[key]], "Earlier Dallas roster or metadata changed")


def prior_metadata(root):
    desc = json.loads(read(root, DESCRIPTION))
    require(desc["License"] == "CC0" and desc["DatasetDOI"] == "doi:"+PRIOR_DOI, "Earlier release changed")
    pointer = read(root, POINTER).decode("ascii")
    size, digest = PINS[AMENDED]
    require(pointer.endswith(f"/SHA256E-s{size}--{digest}.xlsx"), "Unexpected older workbook pointer")


def validate_location(url):
    parts = urlsplit(url)
    query = parse_qs(parts.query, strict_parsing=True, keep_blank_values=True)
    require(parts.scheme == "https" and parts.netloc == "s3.amazonaws.com" and not parts.fragment
            and parts.path == "/openneuro.org/ds004856/"+PRIOR_FILE and set(query) == {"versionId"}
            and len(query["versionId"]) == 1 and bool(query["versionId"][0]), "Unexpected public redirect")
    return url


def get(url, size):
    opener = build_opener(NoRedirect())

    def request(target):
        req = Request(target, headers={"Accept-Encoding": "identity"})
        with opener.open(req, timeout=60) as response:
            require(response.status == 200 and response.getheader("Content-Encoding") in (None, "identity"),
                    "Unexpected public response")
            raw = response.read(size+1)
            require(len(raw) <= size, "Oversized Dallas object")
            return raw

    for delay in (0, 2, 5):
        sleep(delay)
        try:
            try:
                return request(url)
            except HTTPError as exc:
                if exc.code != 302 or url != SNAPSHOT:
                    raise
                with exc:
                    location = validate_location(exc.headers["Location"])
                return request(location)
        except HTTPError as exc:
            exc.close()
            if exc.code not in (500, 502, 503, 504):
                raise OSError(f"Public resource unavailable, HTTP {exc.code}") from None
        except (URLError, TimeoutError, ConnectionError):
            pass
    raise OSError("Could not verify a public source after three attempts")


def acquire_one(root, key, url=None):
    dest = root/Path(key).name
    if dest.exists() or dest.is_symlink():
        read(root, key)
        return
    if url is None:
        url = (S3 if key in (IMAGING, COGNITION) else GIT)+key
    raw = verified(key, get(url, PINS[key][0]))
    with NamedTemporaryFile(dir=root) as tmp:
        tmp.write(raw)
        tmp.flush()
        os.fsync(tmp.fileno())
        os.link(tmp.name, dest)


def acquire(root, amendment=False):
    root = storage(root, create=True)
    for key in ("README", "dataset_description.json", "participants.json"):
        acquire_one(root, key)
    metadata(root)
    print("Verified the public release and license.", flush=True)
    for key in (ROSTER, COGNITION, IMAGING):
        acquire_one(root, key)
    print("Verified the timing roster and both public workbooks.", flush=True)
    if amendment:
        check_tree(get(TREE, 256_000))
        acquire_one(root, DESCRIPTION, PRIOR_GIT+"dataset_description.json")
        acquire_one(root, POINTER, PRIOR_GIT+PRIOR_FILE)
        prior_metadata(root)
        print("Verified earlier roster and dictionary blob identities, terms and workbook pointer.", flush=True)
        acquire_one(root, AMENDED, SNAPSHOT)
        print("Verified the separate earlier-release workbook.", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--amendment", action="store_true", help="also verify the prespecified v1.2.0 source")
    os.umask(0o077)
    args = parser.parse_args()
    acquire(args.root, args.amendment)
