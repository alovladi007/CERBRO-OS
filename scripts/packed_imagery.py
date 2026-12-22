"""Read local delta-coded EEGMMIDB caches one recording at a time, offline."""
from hashlib import sha256
import zlib

import numpy as np

from physionet_fetch import IMAGERY, LIMIT, ensure, verified


def unpack(data, expected):
    """Decode one zlib stream of little-endian uint16 differences modulo 65536."""
    stream = zlib.decompressobj()
    try:
        delta = stream.decompress(data, LIMIT + 1)
    except zlib.error as exc:
        raise ValueError("Invalid compressed data") from exc
    ensure(stream.eof and not stream.unused_data and not stream.unconsumed_tail
           and 0 < len(delta) <= LIMIT and len(delta) % 2 == 0, "Invalid difference stream")
    words = np.frombuffer(delta, dtype="<u2")
    raw = np.cumsum(words, dtype=np.uint16).astype("<u2", copy=False).tobytes()
    ensure(sha256(raw).hexdigest() == expected, "Restored recording digest mismatch")
    return raw


def recording(path, expected):
    """Prefer the standard release. A damaged original must never fall back to a cache."""
    if path.name not in IMAGERY or path.is_symlink() or path.exists():
        return verified(path, expected)
    packed = path.with_suffix(".edf.z")
    ensure(not packed.is_symlink() and packed.is_file() and packed.stat().st_size <= LIMIT + 65536,
           "Missing or unsafe packed recording")
    return unpack(packed.read_bytes(), expected)
