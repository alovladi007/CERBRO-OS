"""Read one Cork EEG at a time. Only verified private hourly summaries survive a complete transfer."""
import argparse
from decimal import Decimal
import json
import os
from pathlib import Path
import re
import sys

if __name__ == "__main__":
    for key in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS", "BLIS_NUM_THREADS",
                "VECLIB_MAXIMUM_THREADS", "NUMEXPR_NUM_THREADS"):
        os.environ[key] = "1"

import numpy as np
import cork_source as source
from cork_source import require

PAIRS = (("F3", "C3"), ("C3", "O1"), ("C3", "T3"), ("F4", "C4"), ("C4", "O2"), ("C4", "T4"))
INPUTS = sorted({x for pair in PAIRS for x in pair})
CLOCK = re.compile(rb"([+-]\d+(?:\.\d+)?)\x14\x14\x00")


def layout(data, hz):
    """Check standard EDF or continuous EDF+ and ignore patient, recording and wall-clock fields."""
    require(data[:8] == b"0       " and hz in (200, 256), "Unsupported timing or voltage format")
    size = int(data[184:192])
    mode = bytes(data[192:236]).strip()
    count, duration, channels = int(data[236:244]), Decimal(data[244:252].decode()), int(data[252:256])
    require(mode in (b"", b"EDF+C") and 8 <= channels <= 32 and size == 256*(1+channels)
            and 0 < count <= 36000 and count*duration == 3600, "Invalid file clock")
    offset = 256
    def take(width):
        nonlocal offset
        before = offset
        offset += channels*width
        return [bytes(data[i:i+width]).strip() for i in range(before, offset, width)]
    labels = take(16)
    take(80)
    units = take(8)
    physical_min, physical_max, digital_min, digital_max = take(8), take(8), take(8), take(8)
    take(80)
    lengths = list(map(int, take(8)))
    take(32)
    require(offset == size and min(lengths) > 0 and len(data) == size+2*count*sum(lengths),
            "Incomplete channel payload")
    raw = np.frombuffer(data, dtype="<i2", offset=size).reshape(count, sum(lengths))
    offsets = np.cumsum([0, *lengths]).tolist()
    if mode:
        require(b"EDF Annotations" in labels, "Missing timekeeping channel")
        index = labels.index(b"EDF Annotations")
        clock = raw[:, offsets[index]:offsets[index+1]]
        for i, channel in enumerate(clock):
            match = CLOCK.match(channel.tobytes())
            require(match, "Invalid EDF+ timestamp")
            stamp = Decimal(match[1].decode())
            if not i:
                start = stamp
            require(stamp == start+i*duration, "EDF+ interruption")
    else:
        require(b"EDF Annotations" not in labels, "Ambiguous EDF type")
    entries = {}
    for label in INPUTS:
        expected = label.encode()
        require(labels.count(expected) == 1, "Missing or ambiguous electrode label")
        i = labels.index(expected)
        require(lengths[i] == hz*duration and units[i] in (b"uV", b"\xb5V", b"mV", b"V"),
                "Sample rate or voltage units changed")
        scale = {b"uV": 1, b"\xb5V": 1, b"mV": 1000, b"V": 1e6}[units[i]]
        lo, hi = float(physical_min[i])*scale, float(physical_max[i])*scale
        a, b = int(digital_min[i]), int(digital_max[i])
        require(-32768 <= a < b <= 32767 and np.isfinite([lo, hi]).all() and lo < hi,
                "Invalid digital or physical calibration")
        entries[label] = (raw[:, offsets[i]:offsets[i+1]], a, b, lo, (hi-lo)/(b-a))
    return entries, bool(mode)


def bipolar(left, right):
    def calibrated(entry):
        digital, low, _, minimum, gain = entry
        uv = digital.astype(float)
        uv -= low
        uv *= gain
        uv += minimum
        return uv
    out = calibrated(left)
    out -= calibrated(right)
    return out


def band_rms(trace):
    """Orthogonal Fourier-bin energy per second, with time-domain cross-checks."""
    n = trace.shape[1]
    coeff = np.fft.rfft(trace, axis=1)
    result = np.linalg.norm(coeff[:, 1:31], axis=1)*np.sqrt(2)/n
    subset = coeff[::60].copy()
    subset[:, 0] = 0
    subset[:, 31:] = 0
    reconstructed = np.sqrt(np.mean(np.fft.irfft(subset, n=n, axis=1)**2, axis=1))
    require(np.isfinite(result).all() and np.allclose(result[::60], reconstructed, atol=1e-10, rtol=1e-12),
            "RMS verification failed")
    return result


def adjacent(flags):
    require(flags.shape == (60,) and flags.dtype == bool and flags.sum() == 12, "Expected twelve quiet seconds")
    pairs = int(np.count_nonzero(flags[1:] & flags[:-1]))
    groups = np.flatnonzero(np.diff(np.r_[False, flags, False])).reshape(-1, 2)
    require(pairs == int(np.sum(groups[:, 1]-groups[:, 0]-1)) and 0 <= pairs <= 11, "Transition check failed")
    return pairs


def temporal(values, rejected, person, epoch):
    require(values.shape == rejected.shape == (3600,) and rejected.dtype == bool
            and np.isfinite(values).all() and np.min(values) >= 0, "Invalid timing input")
    minutes = values.reshape(60, 60)
    broken = rejected.reshape(60, 60).any(axis=1)
    ties = 0
    observed = shuffled = 0
    keep = []
    for i, row in enumerate(minutes):
        if broken[i]:
            continue
        ranked = np.sort(row)
        if ranked[11] == ranked[12]:
            ties += 1
            continue
        keep.append(i)
        flags = row <= ranked[11]
        observed += adjacent(flags)
        permutation = np.random.default_rng([71053, person, epoch, i]).permutation(60)
        shuffled += adjacent(flags[permutation])
    return dict(invalidMinutes=int(broken.sum()), ties=ties, minutes=len(keep),
                adjacent=observed, shuffled=shuffled, rmsMedian=float(np.median(minutes[keep])) if keep else None)


def measure(data, hz, person, epoch):
    records, explicit_time = layout(data, hz)
    rail = np.zeros(3600, dtype=bool)
    flat_input, flat_lead = rail.copy(), rail.copy()
    for raw, low, high, _, _ in records.values():
        seconds = raw.reshape(3600, hz)
        minimum, maximum = seconds.min(axis=1), seconds.max(axis=1)
        rail |= (minimum <= low) | (maximum >= high)
        flat_input |= minimum == maximum
    amplitudes = []
    for first, second in PAIRS:
        trace = bipolar(records[first], records[second]).reshape(3600, hz)
        flat_lead |= np.ptp(trace, axis=1) == 0
        amplitudes.append(band_rms(trace))
        del trace
    excluded = rail | flat_input | flat_lead
    result = temporal(np.median(amplitudes, axis=0), excluded, person, epoch)
    return dict(explicitTiming=explicit_time, rail=int(rail.sum()), flatInput=int(flat_input.sum()),
                flatLead=int(flat_lead.sum()), rejected=int(excluded.sum()), **result)


def acquire(root):
    directory = source.private(root)
    target = directory/"hours.json"
    require(not target.exists() and not target.is_symlink(), "Use a new private directory")
    roster = source.metadata(directory)
    def show(n):
        if n == 1 or n % 5 == 0 or n == 169:
            print(f"{n}/169 waveform members processed. Archive verification pending.", file=sys.stderr, flush=True)
    result = source.process(source.blocks(source.ZIP), roster, measure, show)
    payload = json.dumps(result, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()
    with target.open("xb") as out:
        out.write(payload)
    print("Complete archive and clock checks passed.")
    print("Archive SHA-256", result["archive"])
    print("Private summaries SHA-256", source.sha256(payload).hexdigest())


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    try:
        acquire(parser.parse_args().directory)
    except (OSError, ValueError, ArithmeticError, source.HTTPException, source.zlib.error) as exc:
        message = str(exc) if type(exc) is ValueError and "'" not in str(exc) else type(exc).__name__
        sys.exit("No complete study produced. "+message)
