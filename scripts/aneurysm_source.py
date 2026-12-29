"""Fixed, resumable public inventories for the ds003949 v1.0.1 mask-only audit."""
import argparse
from collections import Counter, defaultdict
from hashlib import md5, sha1, sha256
import json
import os
from pathlib import Path
import re
import stat
from tempfile import NamedTemporaryFile
from time import sleep
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import HTTPRedirectHandler, Request, build_opener
from xml.etree import ElementTree as XML

REPO = Path(__file__).resolve().parents[1]
RELEASE = "896b8846d899acee68c0246cc987ca96e77267d4"
AUTHORS = "5ecdf6e5b9a811e4ec7472c210dada42e60cc3dc"
TREE = "https://api.github.com/repos/OpenNeuroDatasets/ds003949/git/trees/1.0.1?recursive=1"
GIT = f"https://raw.githubusercontent.com/OpenNeuroDatasets/ds003949/{RELEASE}/"
EXTRA = f"https://raw.githubusercontent.com/connectomicslab/Aneurysm_Detection/{AUTHORS}/"
BUCKET = "https://s3.amazonaws.com/openneuro.org"
PREFIX = "ds003949/"
MASK = "derivatives/manual_masks/"
QC = "derivatives/registrations/reg_metrics/"
MASK_NAME = re.compile(MASK+r"(sub-\d+)/(ses-\d{8})/anat/\1_\2_desc-Lesion_(\d+)_mask\.nii\.gz")
QC_NAME = re.compile(QC+r"(sub-\d+)/(ses-\d{8})/\1_\2_reg_quality_metrics_(mni2struct|struct2tof)\.csv")
STAGES = ("mni2struct", "struct2tof")
INFO = {
    "README": (1793, "b66e136ee47c7a520d8c22380a9bdf7600b9bc387f5991a89f28c4d205faa23f"),
    "dataset_description.json": (1103, "39baee3ef549835c0ae13c83eed3235a6597d7ea24b1f94bf361fc1f32fffc35")
}
GROUPS = {
    "extra_files/patients_with_voxelwise_labels.pkl": (1034, "1a532de64e5d47994f509eb0e1160697ffd2ca7d"),
    "extra_files/patients_with_weak_labels.pkl": (7103, "721272cf0e029b60bc6adeb82087c60a999084ad")
}
PINS = {
    "git": "cb6a8fe3f7567b5d4264651bcd8c6cebecbda67b2fe0cec36572b4d9d67d0cac",
    "masks": "e19205c8610008cac521a0565dfb84cd90a4e39ab56dd1575aa4d7ecdd3c8b50",
    "metrics": "bf830a39568034c25d0e5a7d21d2b923efd134c6216b782b435865edd99fe658"
}


def ensure(test, message):
    if not test:
        raise ValueError(message)


def storage(root, create=False):
    folder = root.resolve()
    ensure(folder == Path(os.path.abspath(root)) and not folder.is_relative_to(REPO),
           "Use a dedicated private directory outside the checkout, without symbolic links")
    if create:
        folder.mkdir(mode=0o700, exist_ok=True)
    check = folder.lstat()
    ensure(stat.S_ISDIR(check.st_mode) and check.st_uid == os.getuid() and stat.S_IMODE(check.st_mode) == 0o700,
           "Use a private directory with mode 0700")
    return folder


def canonical(rows):
    return json.dumps(sorted(rows), separators=(",", ":")).encode("ascii")


def visit_order(person):
    return sha256(("cerebro-ds003949-index-v1|"+person).encode()).hexdigest()


def private_path(root, key):
    return root / sha256(key.encode()).hexdigest()


def load(root, key, maximum):
    with os.fdopen(os.open(private_path(root, key), os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as f:
        s = os.fstat(f.fileno())
        ensure(stat.S_ISREG(s.st_mode) and s.st_nlink == 1 and s.st_uid == os.getuid()
               and s.st_mode & 0o077 == 0 and s.st_size <= maximum, "Unsafe or oversized local object")
        data = f.read(maximum+1)
        ensure(len(data) == s.st_size, "Incomplete object")
        return data


def save(root, key, raw):
    with NamedTemporaryFile(dir=root) as temp:
        temp.write(raw)
        temp.flush()
        os.fsync(temp.fileno())
        os.link(temp.name, private_path(root, key))


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def get(url, maximum):
    request = Request(url, headers={"Accept-Encoding": "identity"})
    for delay in (0, 1, 3):
        sleep(delay)
        try:
            with build_opener(NoRedirect()).open(request, timeout=40) as result:
                ensure(result.status == 200 and result.getheader("Content-Encoding") in (None, "identity"),
                       "Unexpected public response")
                raw = result.read(maximum+1)
                ensure(len(raw) <= maximum, "Public object exceeds the transfer bound")
                return raw
        except HTTPError as exc:
            if exc.code not in (500, 502, 503, 504):
                raise OSError(f"Public access failed with HTTP {exc.code}") from None
        except (URLError, TimeoutError, ConnectionError):
            pass
    raise OSError("Transient public object transfer failed after three attempts")


def retrieve_listing(key):
    if key == "git":
        tree = json.loads(get(TREE, 6_000_000))
        ensure(tree["sha"] == RELEASE and tree["truncated"] is False, "Wrong or incomplete Git revision")
        return canonical([[obj["path"], obj["mode"], obj["size"], obj["sha"]]
                          for obj in tree["tree"] if MASK_NAME.fullmatch(obj["path"]) or QC_NAME.fullmatch(obj["path"])])
    prefix, regex = {"masks": (MASK, MASK_NAME), "metrics": (QC, QC_NAME)}[key]
    params = urlencode({"list-type": "2", "prefix": PREFIX+prefix, "max-keys": 1000}, safe="/")
    raw = get(BUCKET+"?"+params, 1_000_000)
    ensure(b"<!DOCTYPE" not in raw, "Unexpected XML declaration")
    listing = XML.fromstring(raw)
    ensure(listing.findtext("{*}IsTruncated") == "false", "Truncated public object list")
    rows = []
    for obj in listing.findall("{*}Contents"):
        path = obj.findtext("{*}Key")
        ensure(path.startswith(PREFIX+prefix), "Incorrect release prefix")
        path = path[len(PREFIX):]
        if regex.fullmatch(path):
            rows.append([path, int(obj.findtext("{*}Size")), obj.findtext("{*}ETag").strip('"')])
    return canonical(rows)


def listing(root, key, online):
    expected = PINS[key]
    name = "metadata/"+key
    target = private_path(root, name)
    fetch = online and not target.exists() and not target.is_symlink()
    raw = retrieve_listing(key) if fetch else load(root, name, 300_000)
    ensure(sha256(raw).hexdigest() == expected, "Public manifest differs from the frozen release")
    if fetch:
        save(root, name, raw)
    return json.loads(raw)


def inventory(root, online=False):
    """Return eligible keys only. No scan, participant table or nonselected metric is retrievable."""
    git = listing(root, "git", online)
    masks = listing(root, "masks", online)
    metrics = listing(root, "metrics", online)
    ensure(len(git) == 790 and len(masks) == 198 and len(metrics) == 592 and
           len(set(p for p, *_ in git)) == len(git) and
           set(p for p, *_ in git) == set(p for p, *_ in masks+metrics),
           "Mismatched Git and object inventories")
    people, quality, visits = defaultdict(set), {}, defaultdict(list)
    for key, _, _ in masks:
        person, session, _ = MASK_NAME.fullmatch(key).groups()
        people[person].add(session)
        visits[person, session].append(key)
    for key, size, checksum in metrics:
        person, session, stage = QC_NAME.fullmatch(key).groups()
        quality.setdefault((person, session), {})[stage] = (key, size, checksum)
    ensure(Counter(map(len, people.values())) == {1: 146, 2: 9, 3: 1} and
           len(quality) == 296 and len({p for p, _ in quality}) == 284 and set(visits) <= set(quality)
           and all(set(v) == set(STAGES) for v in quality.values()), "Unexpected release counts")
    repeats = {p: (min(v), max(v)) for p, v in people.items() if len(v) > 1}
    selected = [quality[p, s][stage] for p, pair in repeats.items() for s in pair for stage in STAGES]
    ensure(len(selected) == 40, "Missing paired quality metadata")
    return ({k: (n, d) for k, n, d in masks+selected}, visits, quality, repeats)


def verify(key, raw, spec):
    if key in INFO:
        expected, checksum = INFO[key]
        digest = sha256(raw).hexdigest()
    elif key in GROUPS:
        expected, checksum = GROUPS[key]
        digest = sha1(b"blob "+str(len(raw)).encode()+b"\0"+raw, usedforsecurity=False).hexdigest()
    else:
        expected, checksum = spec[key]
        digest = md5(raw, usedforsecurity=False).hexdigest()
    ensure(len(raw) == expected and digest == checksum, "Source byte or digest mismatch")
    return raw


def read(root, key, spec):
    size, _ = INFO.get(key) or GROUPS.get(key) or spec[key]
    return verify(key, load(root, key, size), spec)


def obtain(root, key, spec):
    path = private_path(root, key)
    if path.exists() or path.is_symlink():
        return read(root, key, spec)
    if key in INFO:
        url, size = GIT+key, INFO[key][0]
    elif key in GROUPS:
        url, size = EXTRA+key, GROUPS[key][0]
    else:
        url, size = BUCKET+"/"+PREFIX+key, spec[key][0]
    raw = verify(key, get(url, size), spec)
    save(root, key, raw)
    return raw


def release_info(root, online=False):
    reader = obtain if online else read
    reader(root, "README", {})
    data = json.loads(reader(root, "dataset_description.json", {}))
    ensure(data["License"] == "CC0" and data["DatasetDOI"] == "doi:10.18112/openneuro.ds003949.v1.0.1",
           "Unverified license or release")


def acquire(root):
    root = storage(root, create=True)
    release_info(root, online=True)
    spec, visits, _, _ = inventory(root, online=True)
    print(f"Verified the source and manifests for {len(visits)} annotated visits.", flush=True)
    try:
        for key in GROUPS:
            obtain(root, key, spec)
    except (OSError, ValueError):
        print("Assignment files unavailable or unverified. Use unknown annotation method.", flush=True)
    blocked = False
    for label, pattern in (("repeat quality", QC_NAME), ("lesion mask", MASK_NAME)):
        keys = [k for k in spec if pattern.fullmatch(k)]
        for i, key in enumerate(keys, 1):
            try:
                obtain(root, key, spec)
            except (ValueError, OSError) as exc:
                blocked = True
                print(f"Blocked {label} after {i-1} of {len(keys)} objects ({type(exc).__name__}).", flush=True)
                break
            if i % 25 == 0 or i == len(keys):
                print(f"Verified {i} of {len(keys)} {label} objects.", flush=True)
    return not blocked


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    os.umask(0o077)
    try:
        complete = acquire(parser.parse_args().root)
    except (OSError, ValueError, KeyError, XML.ParseError) as exc:
        raise SystemExit(f"Manifest or license verification failed ({type(exc).__name__}).") from None
    if not complete:
        raise SystemExit("At least one branch is blocked. No partial cohort may be scored.")
