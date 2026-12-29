"""Offline public metadata and byte checks for ds002868, never a processing approval."""
from hashlib import md5, sha256
import json
import math
import os
from pathlib import Path
import re
import stat
import struct
import sys
import zlib

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from bids_release_gate import git_blob_digest, safe_git

COMMIT = "19ea7dca900d73a1920998a0d8aa59ac5751a669"
TREE = "8422ff692959b08e5087993429e9c92c6907b619f8a6c47d650ffdb4be4b733d"
METADATA = "d11dc79c2ed7a0ce95b6426db361d45bef474936dd2f3607ce372414ec34359a"
ORDINARY = "e3aa7dd3a5cb69016700ec9e06039dafac4407364be4b88e0cd24ab05d630f57"
POINTERS = "5f03575b878f368b413de2b66a269a61dd39d4cf74ca1c52d237a9ed7836b19c"
DESCRIPTION = "1341c68695243ad81074e3eefeb7c54f908551e4b6a04ee4e46fbd0e1d16e16c"
PLAN = "2a837097c8d738bc1cfb06fa55014095d2464945cbf3f3cf0cf7679c94f11896"
NII = re.compile(r"(sub-[0-9]{3})/ses-([12])/anat/\1_ses-\2_acq-(RARE|EPI)_T2w\.nii\.gz")
LINK = re.compile(rb"\.\./\.\./\.\./\.git/annex/objects/[A-Za-z0-9_-]+/[A-Za-z0-9_-]+/"
                  rb"(MD5E-s([1-9][0-9]{5,6})--([0-9a-f]{32})\.nii\.gz)/\1")
CONTROLS = {".datalad/config", ".datalad/.gitattributes", ".gitattributes"}
BYTES = 23_343_133
IMAGE_BYTES = 23_337_342
EXPANDED_LIMIT = 32*1024*1024
BITPIX = {2: 8, 4: 16, 8: 32, 16: 32, 32: 64, 64: 64, 128: 24, 256: 8, 512: 16,
          768: 32, 1024: 64, 1280: 64, 1536: 128, 1792: 128, 2048: 256, 2304: 32}


def check(ok, stage="inventory"):
    if not ok:
        raise ValueError(stage)


def private(folder):
    check(folder.is_absolute() and folder.resolve(strict=True) == folder and not folder.is_relative_to(HERE.parent)
          and not HERE.parent.is_relative_to(folder), "path")
    info = folder.lstat()
    check(stat.S_ISDIR(info.st_mode) and info.st_uid == os.getuid() and info.st_mode & 0o077 == 0, "permissions")
    return folder


def read_file(path, size):
    check(path.resolve(strict=True) == path, "path")
    def identity(info):
        return info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as stream:
        info = os.fstat(stream.fileno())
        check(stat.S_ISREG(info.st_mode) and info.st_uid == os.getuid() and info.st_nlink == 1 and
              info.st_mode & 0o077 == 0 and info.st_size == size, "private-file")
        data = stream.read(size+1)
        check(len(data) == size and identity(info) == identity(os.fstat(stream.fileno())) == identity(path.lstat()),
              "changed")
        return data


def blob_hash(rows):
    h = sha256()
    for name in sorted(rows):
        h.update(name.encode("ascii")+b"\0"+sha256(rows[name]).digest())
    return h.hexdigest()


def pointer(raw):
    m = LINK.fullmatch(raw)
    check(m and 283_540 <= int(m[2]) <= 1_197_108)
    return int(m[2]), m[3].decode("ascii")


def inventory(root):
    """Read only the exact release's Git objects, never a checkout or annex target."""
    private(root)
    check(sha256((HERE.parent/"docs/CAMRI-VALIDATION-PLAN.md").read_bytes()).hexdigest() == PLAN)
    repo = private(root/"metadata")
    for name in ("HEAD", "refs/tags/1.0.1^{commit}"):
        check(safe_git(repo, "rev-parse", "--verify", name).strip() == COMMIT.encode())
    listing = safe_git(repo, "ls-tree", "-rz", "--full-tree", COMMIT)
    check(sha256(listing).hexdigest() == TREE)
    regular, links, objects = {}, {}, {}
    for entry in listing.rstrip(b"\0").split(b"\0"):
        meta, path = entry.decode("ascii").split("\t")
        mode, kind, oid = meta.split()
        check(kind == "blob" and mode in {"100644", "120000"})
        if oid not in objects:
            raw = safe_git(repo, "cat-file", "blob", oid)
            check(0 < len(raw) < 1024 and git_blob_digest(raw) == oid)
            objects[oid] = raw
        (links if mode == "120000" else regular)[path] = objects[oid]
    check(len(regular) == 37 and len(links) == 32 and len(objects) == 39)
    check(blob_hash(regular) == ORDINARY and blob_hash(links) == POINTERS and blob_hash(regular | links) == METADATA)
    check(sha256(regular["dataset_description.json"]).hexdigest() == DESCRIPTION)
    description = json.loads(regular["dataset_description.json"])
    check(description["Name"] == "CAMRI Mouse Brain MRI Data" and description["License"] == "CC0"
          and description["BIDSVersion"] == "1.0.1" and description["DatasetDOI"] == "10.18112/openneuro.ds002868.v1.0.1")
    for hidden in CONTROLS:
        del regular[hidden]
    images = {name:pointer(raw) for name, raw in links.items()}
    check(len(set(images.values())) == 32 and sum(k for k, _ in images.values()) == IMAGE_BYTES)
    check(sum(len(v) for v in regular.values())+IMAGE_BYTES == BYTES)
    sessions = {"1": set(), "2": set()}
    for name in images:
        m = NII.fullmatch(name)
        check(m and m[3] == {"1":"RARE", "2":"EPI"}[m[2]])
        check(json.loads(regular[name[:-7]+".json"])["PulseSequenceType"] == m[3])
        sessions[m[2]].add(m[1][4:])
    check(sessions["1"] == sessions["2"] and len(sessions["1"]) == 16)
    return regular, images, sessions["1"]


def image_digest(data, declaration):
    """Use the publisher's historical annex checksum for accidental changes only."""
    size, legacy = declaration
    check(len(data) == size and md5(data, usedforsecurity=False).hexdigest() == legacy, "pointer-mismatch")
    return sha256(data).digest()


def verify_structure(data):
    """Bounded single gzip stream, NIfTI-1/2 single-file layout, exact body length. No voxel statistics."""
    gzip = zlib.decompressobj(wbits=31)
    plain = gzip.decompress(data, EXPANDED_LIMIT+1)
    check(gzip.eof and not gzip.unused_data and not gzip.unconsumed_tail and
          352 <= len(plain) <= EXPANDED_LIMIT, "gzip")
    endian = "<" if int.from_bytes(plain[:4], "little") in (348, 540) else ">"
    def read(fmt, offset):
        return struct.unpack_from(endian+fmt, plain, offset)
    header, = read("i", 0)
    if header == 348:
        check(plain[344:348] == b"n+1\x00", "magic")
        dims = read("8h", 40)
        datatype, bits = read("hh", 70)
        offset, = read("f", 108)
        check(offset.is_integer(), "offset")
    else:
        check(header == 540 and len(plain) >= 544 and plain[4:12] == b"n+2\x00\r\n\x1a\n", "magic")
        dims = read("8q", 16)
        datatype, bits = read("hh", 12)
        offset, = read("q", 168)
    check(header+4 <= offset <= len(plain) and int(offset) % 16 == 0, "offset")
    shape = dims[1:dims[0]+1]
    check(3 <= dims[0] <= 7 and all(d > 0 for d in shape) and BITPIX.get(datatype) == bits, "shape")
    check(int(offset) + math.prod(shape)*(bits//8) == len(plain), "length")
    return header


def layout(folder, names):
    """Check the entire fixed tree without following directory aliases or scanning unexpected contents."""
    expected = {Path("."): set()}
    for name in names:
        path = Path(name)
        check(not path.is_absolute() and ".." not in path.parts, "scope")
        for part in (path, *path.parents[:-1]):
            expected.setdefault(part.parent, set()).add(part.name)
    for directory, entries in expected.items():
        unseen = entries.copy()
        with os.scandir(private(folder/directory)) as paths:
            for entry in paths:
                check(entry.name in unseen, "scope")
                unseen.remove(entry.name)
        check(not unseen, "scope")


def fingerprint(hashes):
    h = sha256()
    for name in sorted(hashes):
        h.update(name.encode("ascii")+b"\0"+hashes[name])
    return h.hexdigest()


def cache(root, images, destination=None):
    """Read and verify the 32 fixed private payloads. Optionally stage them at their original BIDS paths."""
    folder = root/"payload"
    layout(folder, [Path(name).name for name in images])
    hashes = {}
    for name, declaration in images.items():
        data = read_file(folder/Path(name).name, declaration[0])
        hashes[name] = image_digest(data, declaration)
        if destination is not None:
            write_new(destination, name, data)
    return hashes


def write_new(folder, name, data):
    check(not Path(name).is_absolute() and ".." not in Path(name).parts, "path")
    path = folder/name
    directory = private(folder)
    for part in Path(name).parts[:-1]:
        directory = directory/part
        directory.mkdir(mode=0o700, exist_ok=True)
        private(directory)
    with os.fdopen(os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY | os.O_NOFOLLOW, 0o600), "wb") as out:
        check(out.write(data) == len(data), "private-file")


def stage(root, destination, regular, images):
    destination.mkdir(mode=0o700)
    hashes = cache(root, images, destination)
    for name, data in regular.items():
        write_new(destination, name, data)
        hashes[name] = sha256(data).digest()
    return hashes


def examine(destination, regular, images, hashes, *, structure):
    layout(destination, hashes)
    counts = {"gzipValid":0, "nifti1":0, "nifti2":0, "lengthMismatch":0, "headerFailure":0, "gzipFailure":0}
    for name, digest in hashes.items():
        data = read_file(destination/name, images[name][0] if name in images else len(regular[name]))
        check(sha256(data).digest() == digest, "changed")
        if name not in images or not structure:
            continue
        try:
            kind = verify_structure(data)
        except (ValueError, zlib.error) as error:
            if isinstance(error, zlib.error) or str(error) == "gzip":
                counts["gzipFailure"] += 1
                continue
            counts["lengthMismatch" if str(error) == "length" else "headerFailure"] += 1
        else:
            counts["nifti1" if kind == 348 else "nifti2"] += 1
        counts["gzipValid"] += 1
    return counts
