"""Acquire strictly the preregistered ds000172 water phantom EPI and four metadata objects."""
import argparse
from hashlib import md5, sha256
import json
import os
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.request import HTTPRedirectHandler, Request, build_opener

from physionet_fetch import ensure, private

RELEASE = "db43ca0eb71060163c98c24d98f3f65c6145664d"
GIT = f"https://raw.githubusercontent.com/OpenNeuroDatasets/ds000172/{RELEASE}/"
BUCKET = "https://s3.amazonaws.com/openneuro.org/ds000172/"
PATH = "sub-phantom02/func/sub-phantom02_task-rest_acq-voxelsize555_bold"
IMAGE, SIDECAR = PATH+".nii.gz", PATH+".json"
ANNEX_MD5 = "c41caa1ba8c3ccb1ec5e23f24d86f44b"
PINS = {
    "README": (1371, "d9482f745b4df5d79e55629b0eadb29cc038826e7788f27b535eb455498a997c"),
    "dataset_description.json": (910, "e75b56ffacded868a851860951c3159d5a53551dc8fc3b52a92ec12064b68dbf"),
    "task-rest_bold.json": (507, "9968e0bae1c3358ac880ebb43d521aaca5ef37a3b08dd8abccc5388b20044b74"),
    SIDECAR: (897, "9bf8f3b76ac30ddebe6edb94af90de462b1371e1b912095be22979a2987a8784"),
    IMAGE: (14973738, "d22a5460c5344baaf347cbbafa47f9c3399d8a5230570dd50ace6ec19790d0b3")
}


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def verified(key, raw):
    ensure(key in PINS and len(raw) == PINS[key][0] and sha256(raw).hexdigest() == PINS[key][1],
           "Object size or SHA-256 differs from the water phantom release")
    if key == IMAGE:
        ensure(md5(raw, usedforsecurity=False).hexdigest() == ANNEX_MD5,
               "Source image does not match Git annex")
    return raw


def storage(root):
    ensure(not root.is_symlink(), "Use a direct path to a private directory")
    folder = private(root)
    ensure(folder.stat().st_uid == os.getuid(), "Expected owner-only private storage")
    return folder


def read(root, key):
    ensure(key in PINS, "Only the water-phantom release is supported")
    path = root/Path(key).name
    ensure(path.is_file() and not path.is_symlink() and path.stat().st_nlink == 1
           and path.stat().st_size == PINS[key][0], "Missing or unsafe source object")
    with path.open("rb") as handle:
        return verified(key, handle.read(PINS[key][0]+1))


def metadata(root):
    read(root, "README")
    info = json.loads(read(root, "dataset_description.json"))
    ensure(info["License"] == "PDDL" and info["BIDSVersion"] == "1.2.0",
           "Release license or metadata changed")
    return json.loads(read(root, "task-rest_bold.json")) | json.loads(read(root, SIDECAR))


def acquire(root):
    root.mkdir(mode=0o700, exist_ok=True)
    root = storage(root)
    opener = build_opener(NoRedirect())
    for key, (size, _) in PINS.items():
        target = root/Path(key).name
        if target.exists() or target.is_symlink():
            read(root, key)
            continue
        request = Request((BUCKET if key == IMAGE else GIT)+key, headers={"Accept-Encoding": "identity"})
        with opener.open(request, timeout=90) as response:
            ensure(response.status == 200 and response.getheader("Content-Encoding") in (None, "identity"),
                   "Unexpected transfer response")
            raw = verified(key, response.read(size+1))
        with NamedTemporaryFile(dir=root) as temp:
            temp.write(raw)
            temp.flush()
            os.fsync(temp.fileno())
            os.link(temp.name, target)
        del raw
    metadata(root)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    os.umask(0o077)
    acquire(parser.parse_args().root)
    print("Verified one phantom EPI series and four metadata objects.")
