"""Read only the pinned pilot bundle. Never import code or paths from the archive."""
from hashlib import sha256
from io import BytesIO
import json
import os
from pathlib import Path
import re
import stat
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile

import numpy as np


ROOT = Path(__file__).resolve().parents[1]
ARCHIVE = "084df384caf4acb7847cadbd24f52a9b472440c65b81e1b4df221a01476ca8ba"
SIZE = 34_289_026
TOTAL = 61_706_304
AUX = {
    "SHA256SUMS": "b63e8a3ed2c0fd755c03e2dfa079af710d62e8556f8e3d1fb57af35ad1145114",
    "README.md": "e552eb764eb0eaabd2a7b1279e5c0a6b2310ec5cf1f282abf65a0d438376784d",
    "benchmark.py": "e27d37ea3a5abf70b9a195b05984acf85a6782300ab41416feeee1539f308dae",
    "result.json": "f431d96cca9c79b07ab078ad0bb995c9674a8f706a8d998174956f8c8331ef24",
    "LICENSE.html": "7d7e622bbb4b5f21b1c5cb2dd7ce8b1b747ee2c3ab9fc8309c19082e12d13b2d",
}
PEOPLE = tuple(f"S{i:03}" for i in range(1, 9))
NAMES = tuple(f"edf/{who}R{run:02}.edf" for who in PEOPLE for run in (4, 8, 12))
LEADS = ("C3", "CZ", "C4")
HZ = 160


class Mismatch(ValueError):
    """Messages are fixed categories, never archive contents or private paths."""


def require(ok, message):
    if not ok:
        raise Mismatch(message)


def archive(path):
    parent = path.parent
    require(path.resolve(strict=True) == path and not path.is_relative_to(ROOT)
            and parent.stat().st_uid == os.getuid() and not parent.stat().st_mode & 0o077,
            "Use a private directory outside the checkout and a canonical absolute path")
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as src:
        st = os.fstat(src.fileno())
        require(stat.S_ISREG(st.st_mode) and st.st_uid == os.getuid() and not st.st_mode & 0o022
                and st.st_nlink == 1 and st.st_size == SIZE, "Unexpected archive file")
        data = src.read(SIZE + 1)
    require(len(data) == SIZE and sha256(data).hexdigest() == ARCHIVE, "Archive digest mismatch")
    return ZipFile(BytesIO(data))


def inventory(z):
    members = z.infolist()
    require(len(members) == len(NAMES) + len(AUX) and set(z.namelist()) == set(NAMES) | set(AUX),
            "Invalid archive inventory")
    for item in members:
        require(item.filename == item.orig_filename and item.compress_type == ZIP_DEFLATED
                and not item.flag_bits & 1 and stat.S_ISREG(item.external_attr >> 16)
                and 0 < item.file_size <= (2_600_000 if item.filename in NAMES else 50_000),
                "Unsafe archive entry")
    aux = {name: z.read(name) for name in AUX}
    require(all(sha256(aux[key]).hexdigest() == expected for key, expected in AUX.items()),
            "Reference or checksum list changed")
    lines = aux["SHA256SUMS"].decode("ascii").splitlines()
    hashes = {}
    for line in lines:
        digest, name = line.split("  ")
        require(re.fullmatch("[0-9a-f]{64}", digest) and name in NAMES and name not in hashes,
                "Malformed recording manifest")
        hashes[name] = digest
    require(set(hashes) == set(NAMES) and len(set(hashes.values())) == len(NAMES)
            and sum(z.getinfo(key).file_size for key in NAMES) == TOTAL, "Incomplete or repeated recordings")
    # Verify every EDF before the first signal is decoded.
    for key in NAMES:
        require(sha256(z.read(key)).hexdigest() == hashes[key], "Recording digest mismatch")
    reference = json.loads(aux["result.json"])
    require(tuple(reference["training_subjects"]) == PEOPLE[:6] and tuple(reference["test_subjects"]) == PEOPLE[6:]
            and reference["training_trials"] == 270 and reference["test_trials"] == 90,
            "Archived partition changed")
    return reference


def annotation(block, second):
    clock = (f"+{second}\x14\x14\x00").encode("ascii")
    require(block.startswith(clock) and block.endswith(b"\x00"), "EDF+ clock or annotation padding changed")
    payload = block[len(clock):].rstrip(b"\x00")
    if not payload:
        return None
    fields = re.fullmatch(rb"\+([0-9]+(?:\.[0-9]+)?)\x15([0-9]+(?:\.[0-9]+)?)\x14(T[012])\x14", payload)
    require(fields, "Unknown or multiple annotations")
    onset, duration = float(fields[1]), float(fields[2])
    require(second <= onset < second + 1 and duration > 0, "Unexpected annotation timing")
    return onset, duration, fields[3].decode("ascii")


def decode(raw):
    """Direct EDF+C reader for the pilot's constant sampling and calibration."""
    n = int(raw[236:244])
    head = 66 * 256
    require(raw[:8].strip() == b"0" and raw[192:197] == b"EDF+C" and int(raw[184:192]) == head
            and n > 0 and float(raw[244:252]) == 1 and int(raw[252:256]) == 65,
            "Unexpected EDF header")

    def column(offset, width=8):
        start = 256 + offset * 65
        return [raw[start + j * width:start + (j + 1) * width].decode("ascii").strip() for j in range(65)]

    labels = column(0, 16)
    names = [s.rstrip(".").upper() for s in labels[:-1]]
    require(labels[-1] == "EDF Annotations" and len(set(names)) == 64 and set(LEADS) <= set(names)
            and column(96)[:-1] == ["uV"] * 64 and list(map(int, column(216))) == [HZ] * 64 + [80],
            "Unexpected montage, calibration units or clock")
    low, high, dmin, dmax = [list(map(float, column(offset)[:-1])) for offset in (104, 112, 120, 128)]
    require(low == dmin == [-8092] * 64 and high == dmax == [8092] * 64, "Unexpected physical scale")
    stride = 64 * HZ + 80
    require(len(raw) == head + n * stride * 2, "Truncated or extended EDF")
    records = np.frombuffer(raw, dtype="<i2", offset=head).reshape(n, stride)
    picks = [names.index(name) for name in LEADS]
    selected = records[:, :64 * HZ].reshape(n, 64, HZ)[:, picks, :]
    signal = selected.transpose(1, 0, 2).reshape(3, n * HZ).astype(np.float64)
    events = []
    for second, values in enumerate(records[:, -80:]):
        event = annotation(values.tobytes(), second)
        if event:
            events.append(event)
    require(events and events[0][0] == 0 and all(
        abs(at + duration - following[0]) < 1e-9 for (at, duration, _), following in zip(events, events[1:]))
        and sum(events[-1][:2]) <= n + 1e-9, "Gap, overlap or out-of-range annotation")
    return signal, events


def crosscheck(raw, signal, events, folder):
    """MNE uses a filesystem path. Limit the private scratch copy to one EDF."""
    import mne
    with TemporaryDirectory(dir=folder) as work:
        path = Path(work) / "recording.edf"
        path.write_bytes(raw)
        with mne.io.read_raw_edf(path, preload=True, verbose="ERROR") as recording:
            names = [s.upper().rstrip(".") for s in recording.ch_names]
            channels = recording.get_data(picks=[names.index(k) for k in LEADS], units="uV")
            labels = recording.annotations
            require(recording.info["sfreq"] == HZ and len(names) == 64 and channels.shape == signal.shape
                    and np.allclose(signal, channels, rtol=0, atol=1e-9), "Independent waveform mismatch")
            require(len(labels) == len(events) and all(
                code == tag and abs(start - t) < 1e-9 and abs(duration - d) < 1e-9
                for (start, duration, code), t, d, tag in zip(
                    events, labels.onset, labels.duration, labels.description, strict=True)),
                "Independent annotation mismatch")
    return channels
