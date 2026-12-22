"""Verified Sleep-EDF Expanded cassette subset. Private local feature extraction only."""
import argparse
from collections import defaultdict
from hashlib import sha256
import io
import json
import os
from pathlib import Path
import re
import tempfile
from time import sleep
from urllib.request import HTTPRedirectHandler, build_opener

import numpy as np
from scipy.signal import welch
from physionet_fetch import ensure, private

PROTOCOL = "cb1c5763addb0f2a34b4c4ba34300d13d42c4fcd"
BASE = "https://physionet.org/files/sleep-edfx/1.0.0/"
INDEX = "1bc88e19e2e921f7851d7cf61e31ceb8f6d670211ca546a323e9db5a77525edf"
STAGES = {"W": 0, "1": 1, "2": 2, "3": 3, "4": 3, "R": 4, "?": -1, "M": -2}
BANDS = (.5, 4, 8, 12, 16, 30, 45)
CHANNELS = ("EEG Fpz-Cz", "EEG Pz-Oz", "EOG horizontal")


def inventory(raw):
    ensure(sha256(raw).hexdigest() == INDEX, "Sleep index changed")
    pairs = defaultdict(dict)
    seen = set()
    for line in raw.decode("ascii").splitlines():
        digest, name = line.split(maxsplit=1)
        if not name.startswith("sleep-cassette/"):
            continue
        m = re.fullmatch(r"sleep-cassette/(SC4[0-9]{2}[12][A-Z])[0-9A-Z]-(PSG|Hypnogram)\.edf", name)
        ensure(m and re.fullmatch("[a-f0-9]{64}", digest) and digest not in seen, "Unexpected entry")
        key, kind = m.groups()
        ensure(kind not in pairs[key], "Duplicate recording")
        pairs[key][kind] = (name, digest)
        seen.add(digest)
    ensure(len(pairs) == 153 and len({k[:5] for k in pairs}) == 78 and len(seen) == 306,
           "Incomplete cassette corpus")
    return dict(sorted(pairs.items()))


class PublicRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, url):
        allowed = req.full_url.replace("https://physionet.org/files/", "https://physionet-open.s3.amazonaws.com/")
        if not req.full_url.startswith(BASE) or url.split("?", 1)[0] != allowed:
            return None
        return super().redirect_request(req, fp, code, msg, headers, url)


def fetch(name, digest):
    limit = 60_000_000 if name.endswith("-PSG.edf") else 2_000_000
    for attempt in range(3):
        try:
            with build_opener(PublicRedirect()).open(BASE+name, timeout=200) as response:
                data = response.read(limit+1)
            ensure(len(data) <= limit and sha256(data).hexdigest() == digest, "Release verification failed")
            return data
        except OSError:
            if attempt == 2:
                raise
            sleep(3*(attempt+1))


def annotation(raw, frames):
    ensure(raw[192:197] == b"EDF+C" and int(raw[184:192]) == 512 and int(raw[252:256]) == 1
           and raw[256:272].strip() == b"EDF Annotations" and int(raw[236:244]) == 1
           and len(raw) == 512 + 2*int(raw[472:480]), "Incompatible hypnogram")
    labels = np.full(frames, -1, dtype=np.int8)
    entries = raw[512:].rstrip(b"\x00").split(b"\x00")
    ensure(entries[0] == b"+0\x14\x14", "Annotation clock offset")
    last = 0
    for entry in entries[1:]:
        match = re.fullmatch(rb"\+([0-9]+)\x15([0-9]+)\x14(Sleep stage [W1234R?]|Movement time)\x14", entry)
        ensure(match, "Unsupported sleep event")
        at, length = int(match[1]), int(match[2])
        ensure(at >= last and at % 30 == 0 and length % 30 == 0 and length > 0, "Sleep timing error")
        last = at+length
        tag = "M" if match[3] == b"Movement time" else match[3][-1:].decode("ascii")
        labels[at//30:last//30] = STAGES[tag]
    return labels


def header(raw):
    n = int(raw[252:256])
    start = int(raw[184:192])
    frames = int(raw[236:244])
    duration = float(raw[244:252])
    ensure(3 <= n <= 16 and start == 256*(n+1) and duration in (30, 60)
           and 1 <= frames and frames*duration <= 86400, "Unexpected PSG structure")

    def fields(offset, width):
        return [raw[256+n*offset+j*width:256+n*offset+(j+1)*width].strip().decode("ascii") for j in range(n)]

    ensure(tuple(fields(0, 16)[:3]) == CHANNELS and fields(96, 8)[:3] == ["uV"]*3, "Unexpected channels")
    counts = list(map(int, fields(216, 8)))
    stride = sum(counts)
    ensure(counts[:3] == [100*duration]*3 and min(counts) > 0 and len(raw) == start+frames*stride*2, "Bad sampling")
    low, high, dmin, dmax = (np.array(fields(i, 8)[:3], dtype=float) for i in (104, 112, 120, 128))
    ensure((high > low).all() and (dmax > dmin).all(), "Invalid calibration")
    scale = (high-low)/(dmax-dmin)
    # Each EDF record contains *all* samples for each channel in sequence.
    # Split within each channel before interleaving the 30-second windows.
    blocks = int(duration)//30
    samples = np.frombuffer(raw, dtype="<i2", offset=start).reshape(frames, stride)
    epochs = samples[:, :9000*blocks].reshape(frames, 3, blocks, 3000).transpose(0, 2, 1, 3)
    return epochs.reshape(-1, 9000), scale, low-dmin*scale


def spectral(x):
    f, psd = welch(x, fs=100, window="hann", nperseg=400, noverlap=200, detrend="constant", axis=-1)
    p = np.stack([psd[..., (f >= a) & (f < b)].sum(axis=-1)*.25 for a, b in zip(BANDS, BANDS[1:])], axis=-1)
    ensure((p.sum(axis=-1) > 0).all() and np.isfinite(p).all(), "Degenerate power")
    return np.concatenate([np.log10(np.maximum(p, 1e-12)), p/p.sum(axis=-1, keepdims=True)], axis=-1)


def extract(psg, hypno):
    ensure(psg[168:184] == hypno[168:184], "Mismatched clocks")
    frames, scale, offset = header(psg)
    labels = annotation(hypno, len(frames))
    asleep = np.flatnonzero(labels > 0)
    ensure(len(asleep) > 0, "No scored sleep")
    positions = np.flatnonzero(labels >= 0)
    features, indices = [], []
    for start in range(0, len(positions), 64):
        idx = positions[start:start+64]
        x = frames[idx, :9000].reshape(-1, 3, 3000)*scale[None, :, None] + offset[None, :, None]
        pp = np.ptp(x, axis=-1)
        keep = ((pp >= 1-1e-9) & (pp <= 1000+1e-9)).all(axis=1)
        if keep.any():
            features.append(spectral(x[keep]))
            indices.append(idx[keep])
    ensure(features, "No usable epochs")
    keep = np.concatenate(indices)
    window = (keep >= asleep[0]-60) & (keep <= asleep[-1]+60)
    audit = np.array([len(labels), sum(labels == -1), sum(labels == -2), len(positions)-len(keep)], dtype=int)
    return dict(x=np.concatenate(features), y=labels[keep], progress=(keep+.5)/len(labels),
                window=window, audit=audit)


def cache_path(root, spec):
    return root / (spec["PSG"][1]+".npz")


def process(root, spec):
    target = cache_path(root, spec)
    if target.exists():
        ensure(not target.is_symlink() and target.is_file() and target.stat().st_size < 2_000_000, "Unsafe cache")
        return
    hypno = fetch(*spec["Hypnogram"])
    psg = fetch(*spec["PSG"])
    data = extract(psg, hypno)
    with tempfile.NamedTemporaryFile(dir=root, delete=False) as tmp:
        np.savez(tmp, **data)
    try:
        os.link(tmp.name, target)
    finally:
        os.unlink(tmp.name)


def acquire(root):
    root.mkdir(mode=0o700, exist_ok=True)
    root = private(root)
    index = fetch("SHA256SUMS.txt", INDEX)
    pairs = inventory(index)
    path = root / "index"
    if not path.exists():
        with path.open("xb") as f:
            f.write(index)
    ensure(not path.is_symlink() and path.read_bytes() == index, "Local index differs")
    failures = 0
    for i, spec in enumerate(pairs.values(), 1):
        try:
            process(root, spec)
        except (OSError, ValueError) as e:
            failures += 1
            print(i, "failed", str(e) if isinstance(e, ValueError) else type(e).__name__, flush=True)
        if i % 5 == 0:
            print(i, "checked", failures, "failures", flush=True)
    ensure(not failures, "Incomplete corpus, check errors before retrying")
    print("153 nights ready", flush=True)


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    acquire(parser.parse_args().root)
