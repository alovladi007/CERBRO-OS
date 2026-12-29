"""Strict streamed NIfTI-1 decoding, sparse translations and independent crop checks."""
from dataclasses import dataclass
import gzip
from hashlib import sha256
from io import BytesIO
from itertools import product
import json
from math import prod
import subprocess
import zlib

import nibabel as nib
import numpy as np

from aneurysm_source import REPO, ensure

MAX_BYTES = 512*1024**2
MAX_POSITIVE = 1_000_000
ZERO_BLOCK = bytes(2**20)
MASK_JS = REPO/"web/lib/lesion-masks.mjs"
MASK_SHA = "fc6c5ea9d2501761318f57ed697f8cb7aa3a5b076b44cbac7052507bd09f5078"
GRID_JS = REPO/"scripts/aneurysm_grid.mjs"


class Ineligible(ValueError):
    """Only fixed reason names may leave this reader."""


def require(ok, reason):
    if not ok:
        raise Ineligible(reason)


@dataclass
class Mask:
    shape: tuple
    code: int
    affine: np.ndarray
    foreground: np.ndarray
    label: int

    @property
    def steps(self):
        return np.linalg.norm(self.affine[:3, :3], axis=0)

    @property
    def voxel_ml(self):
        return abs(float(np.linalg.det(self.affine[:3, :3])))/1000


def agree(a, b, shape):
    corners = np.array(list(product(*[(0, max(v-1, 1)) for v in shape])))
    delta = (a[:3, :3]-b[:3, :3]) @ corners.T + (a[:3, 3:]-b[:3, 3:])
    return np.max(np.abs(delta)) <= .001


def same_grid(a, b):
    return a.shape == b.shape and a.code == b.code and agree(a.affine, b.affine, a.shape)


def geometry(header, shape):
    require(int(header["xyzt_units"]) & 7 == 2, "units")
    spacing = header["pixdim"][1:4].astype(float)
    require(np.all((spacing >= .01) & (spacing <= 100.)), "spacing")
    q, s = int(header["qform_code"]), int(header["sform_code"])
    require(0 <= q <= 5 and 0 <= s <= 5 and (q or s) and (not q or not s or q == s), "spaceCode")
    qform = header.get_qform() if q else None
    sform = header.get_sform() if s else None
    require(not q or not s or agree(qform, sform, shape), "affineConflict")
    affine = np.asarray(sform if s else qform, dtype=float)
    require(np.isfinite(affine).all(), "affine")
    require(np.max(np.abs(np.linalg.norm(affine[:3, :3], axis=0)-spacing)) <= .0001, "spacingConflict")
    require(abs(np.linalg.det(affine[:3, :3])) > .0001*prod(spacing), "singularAffine")
    return s or q, affine


def decode(payload):
    """Only a bounded chunk and the sparse foreground need to be resident."""
    with gzip.GzipFile(fileobj=BytesIO(payload)) as stream:
        first = stream.read(352)
        require(len(first) == 352 and first[344:348] == b"n+1\0", "format")
        # Separate extension failures from magic failures without changing the frozen gate.
        require(not any(first[348:352]), "extensions")
        hdr = nib.Nifti1Header(first[:348], check=False)
        require(int(hdr["sizeof_hdr"]) == 348 and float(hdr["vox_offset"]) == 352., "format")
        dim = list(map(int, hdr["dim"]))
        shape = tuple(dim[1:4])
        require(dim[0] == 3 and min(shape) > 0 and set(dim[4:]) <= {0, 1}, "dimension")
        dtype = hdr.get_data_dtype()
        require(dtype.kind in "iuf" and 8*dtype.itemsize == int(hdr["bitpix"]) and
                float(hdr["scl_slope"]) in (0., 1.) and float(hdr["scl_inter"]) == 0., "encoding")
        n = prod(shape)
        require(n*dtype.itemsize+352 <= MAX_BYTES, "size")
        code, affine = geometry(hdr, shape)
        blocks, label, count = [], 0, 0
        stride = len(ZERO_BLOCK)//dtype.itemsize
        for base in range(0, n, stride):
            needed = min(n-base, stride)*dtype.itemsize
            raw = stream.read(needed)
            require(len(raw) == needed, "payload")
            # Most full slabs have only positive-zero bit patterns. Every byte is still checked.
            if raw == ZERO_BLOCK:
                continue
            x = np.frombuffer(raw, dtype=dtype)
            require(dtype.kind != "f" or np.isfinite(x).all(), "finite")
            positive = np.flatnonzero(x)
            if not len(positive):
                continue
            values = x[positive]
            label = label or float(values[0])
            require(label in (1., 255.) and np.all(values == label), "labels")
            count += len(positive)
            require(count <= MAX_POSITIVE, "foregroundLimit")
            blocks.append(positive+base)
        require(not stream.read(1), "payload")
        require(0 < count < n, "emptyOrFilled")
        return Mask(shape, code, affine, np.concatenate(blocks), int(label))


def inspect_mask(payload):
    try:
        return decode(payload), None
    except Ineligible as exc:
        return None, str(exc)
    except (nib.spatialimages.HeaderDataError, ValueError, EOFError, gzip.BadGzipFile, zlib.error,
            FloatingPointError, KeyError, OverflowError):
        return None, "malformed"


def slice_counts(shape, xyz, axis):
    """Independently compare neighboring array slices in chunks of complete scan lines."""
    length = shape[axis]
    step = max(1, 2**20 // length)
    # Each column in this representation is a complete line along the chosen axis.
    other = [i for i in range(3) if i != axis]
    cols = xyz[other[0]] + shape[other[0]]*xyz[other[1]]
    group = cols//step
    order = np.argsort(group)
    boundaries = np.r_[0, 1+np.flatnonzero(np.diff(group[order])), len(order)]
    intersection = low = high = 0
    for start, end in zip(boundaries[:-1], boundaries[1:]):
        ix = order[start:end]
        offset = cols[ix] % step
        lines = np.zeros((length, int(offset.max())+1), dtype=bool)
        lines[xyz[axis][ix], offset] = True
        intersection += np.count_nonzero(lines[1:] & lines[:-1])
        low += np.count_nonzero(lines[0])
        high += np.count_nonzero(lines[-1])
    return intersection, (low, high)


def shifts(mask, xyz):
    """Only in-field voxels are translated. No face may wrap onto a different scan line."""
    n = len(mask.foreground)
    ensure(np.array_equal(mask.foreground, np.ravel_multi_index(tuple(xyz), mask.shape, order="F")),
           "Voxel coordinate order does not match the sparse mask")
    outcomes, expected = [], []
    for axis, size in enumerate(mask.shape):
        stride = prod(mask.shape[:axis])
        independent, lost = slice_counts(mask.shape, xyz, axis)
        for i, sign in enumerate((-1, 1)):
            valid = xyz[axis] != (0 if sign < 0 else size-1)
            moved = mask.foreground[valid]+sign*stride
            b = len(moved)
            overlap = len(np.intersect1d(mask.foreground, moved, assume_unique=True))
            ensure((overlap, n-b) == (independent, lost[i]), "Translated coordinates disagree with bounded slices")
            ceiling, dice = 2*min(n, b)/(n+b), 2*overlap/(n+b)
            jaccard = overlap/(n+b-overlap)
            ensure(0 <= dice <= ceiling <= 1 and abs(2*jaccard/(1+jaccard)-dice) < 1e-12,
                   "Inconsistent overlap statistics")
            outcomes.append([ceiling, dice, ceiling-dice, jaccard, float(b < n)])
            expected.append((overlap, b-overlap, n-overlap, dice, jaccard))
    return np.r_[np.mean(outcomes, axis=0), mask.steps], expected


def crop(mask, xyz):
    """Clipped halo contains the entire source and every possible supported target."""
    lo = np.maximum(0, np.min(xyz, axis=1)-1)
    hi = np.minimum(mask.shape, np.max(xyz, axis=1)+2)
    shape = tuple(int(i) for i in hi-lo)
    if prod(shape) > 32_000_000:
        return None
    coords = np.ravel_multi_index(tuple(xyz-lo[:, None]), shape, order="F")
    affine = mask.affine.copy()
    affine[:3, 3] += affine[:3, :3] @ lo
    return dict(shape=shape, points=coords.tolist(), affine=affine[:3].tolist(), space=mask.code)


class CrossCheck:
    def __init__(self):
        self.checked = self.rejections = self.unsupported = 0
        self.max_error = 0.

    def __enter__(self):
        ensure(sha256(MASK_JS.read_bytes()).hexdigest() == MASK_SHA, "Browser comparator changed")
        self.node = subprocess.Popen(["node", "--v8-pool-size=1", "--max-old-space-size=96", str(GRID_JS)],
                                     stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
        return self

    def __exit__(self, kind, value, trace):
        self.node.stdin.close()
        self.node.stdout.close()
        status = self.node.wait(timeout=30)
        if kind is None:
            ensure(status == 0, "Comparator failed")

    def evaluate(self, mask):
        xyz = np.array(np.unravel_index(mask.foreground, mask.shape, order="F"))
        outcomes, expected = shifts(mask, xyz)
        data = crop(mask, xyz)
        if data is None:
            self.unsupported += 1
            return outcomes
        self.node.stdin.write(json.dumps(data, separators=(",", ":"), allow_nan=False)+"\n")
        self.node.stdin.flush()
        js = json.loads(self.node.stdout.readline(4096))
        ensure(js.get("identity") == len(mask.foreground) and js["rejected"] == 3 and len(js["results"]) == 6,
               "Failed identity or geometry control")
        for row, target in zip(js["results"], expected):
            ensure(len(row) == 5 and tuple(row[:3]) == target[:3], "Browser confusion counts disagree")
            difference = max(abs(a-b) for a, b in zip(row[3:], target[3:]))
            ensure(difference <= 1e-12, "Browser overlap scores disagree")
            self.max_error = max(self.max_error, difference)
        self.checked += 1
        self.rejections += js["rejected"]
        return outcomes

    def report(self):
        return dict(checkedCrops=self.checked, unsupportedCrops=self.unsupported,
                    shiftedPairs=self.checked*6, rejectedAffineControls=self.rejections,
                    maxBrowserScoreDiscrepancy=self.max_error if self.checked else None)
