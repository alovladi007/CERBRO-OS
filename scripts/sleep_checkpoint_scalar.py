"""Independent binary64 reader and five-score inference for the private Sleep-EDF replay.

No model paths, serializers, training code, array libraries or historical labels.
Only the writer may create the anonymous file and supply its expected digest.
"""
from hashlib import sha256
import math
import os
import stat
import struct

PLAN = "c66a66314b137cb33939cadcd0cddee2ecceb8cf3225ea2f7a1144d02b0f7c36"
SIZE = 3000


def validate_descriptor(fd, length):
    meta = os.fstat(fd)
    if (not stat.S_ISREG(meta.st_mode) or stat.S_IMODE(meta.st_mode) != 0o600
            or meta.st_nlink != 0 or meta.st_uid != os.geteuid() or meta.st_size != length):
        raise ValueError("Invalid anonymous checkpoint")


def decode(raw, expected):
    if (type(raw) is not bytes or len(raw) != SIZE or sha256(raw).hexdigest() != expected
            or raw[:8] != b"SLPCP001" or raw[8:40] != bytes.fromhex(PLAN)):
        raise ValueError("Checkpoint integrity failure")
    blocks = tuple(tuple(struct.unpack_from("<5d", raw, start+40*row) for row in range(37))
                   for start in (40, 1520))
    if not all(math.isfinite(x) for block in blocks for row in block for x in row):
        raise ValueError("Nonfinite coefficient")
    return blocks


def reload_descriptor(fd, expected):
    validate_descriptor(fd, SIZE)
    data = os.pread(fd, SIZE+1, 0)
    validate_descriptor(fd, SIZE)
    return decode(data, expected)


def predict(features, block):
    """One feature vector, one decoded block. Strict comparison keeps the first exact tie."""
    if len(features) != 36 or not all(type(x) is float and math.isfinite(x) for x in features):
        raise ValueError("Invalid scalar inputs")
    scores = []
    best = 0
    for column in range(5):
        products = [x*block[i][column] for i, x in enumerate(features)]
        products.append(block[36][column])
        value = math.fsum(products)
        if not math.isfinite(value):
            raise ValueError("Nonfinite stage score")
        scores.append(value)
        if value > scores[best]:
            best = column
    return tuple(scores), best
