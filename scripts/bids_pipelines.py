"""Bounded, aggregate-only EEG/MRI/fMRI research metrics.

Optional scientific dependencies: numpy, nibabel, MNE-Python. No patient labels,
recordings, images, predictions or subject-level outputs are emitted. Research only.
"""
from __future__ import annotations
import math

METHOD_VERSION = "cerbro-bids-descriptive-v2"

def _np():
    try:
        import numpy as np
    except ImportError as exc:
        raise RuntimeError("Install the approved pinned NumPy runtime in the isolated operator environment") from exc
    return np

def _finite_array(data):
    np = _np()
    arr = np.asarray(data)
    if arr.size == 0 or arr.size > 60_000_000 or arr.dtype.kind not in "fiu":
        raise ValueError("Array is empty, too large or has unsupported dtype")
    if not np.isfinite(arr).all():
        raise ValueError("Non-finite scientific input requires explicit QC, not silent replacement")
    return arr

def eeg_descriptives(data, sfreq):
    """2D channels x samples; simple spectral descriptors, NOT seizure detection."""
    np = _np()
    a = _finite_array(data)
    if a.ndim != 2 or not 1 <= a.shape[0] <= 256 or not 128 <= a.shape[1] <= 1_000_000:
        raise ValueError("Expected bounded channels x samples EEG data")
    if not math.isfinite(float(sfreq)) or not 60 <= float(sfreq) <= 10000:
        raise ValueError("Invalid EEG sampling rate")
    centered = a.astype(np.float64) - np.mean(a, axis=1, keepdims=True)
    window = np.hanning(a.shape[1]); energy = (window ** 2).sum()
    spectrum = np.fft.rfft(centered * window, axis=1)
    psd = (abs(spectrum) ** 2) / (float(sfreq) * energy)
    if a.shape[1] % 2 == 0:
        psd[:, 1:-1] *= 2
    else:
        psd[:, 1:] *= 2
    freq = np.fft.rfftfreq(a.shape[1], d=1.0 / float(sfreq))
    bands = {"delta_1_4": (1, 4), "theta_4_8": (4, 8), "alpha_8_13": (8, 13), "beta_13_30": (13, 30)}
    df = float(sfreq) / a.shape[1]
    powers = {name: float(np.mean(np.sum(psd[:, (freq >= lo) & (freq < hi)], axis=1) * df))
              for name, (lo, hi) in bands.items()}
    return {"channels": int(a.shape[0]), "samplesPerChannel": int(a.shape[1]),
            "sampleRateHz": float(sfreq), "meanChannelRms": float(np.mean(np.sqrt(np.mean(centered ** 2, axis=1)))),
            "periodogramBandPower": powers}

def anat_descriptives(data):
    np = _np()
    a = _finite_array(data)
    if a.ndim != 3:
        raise ValueError("Expected a three-dimensional anatomical NIfTI")
    positive = a[a > 0]
    return {"dimensions": [int(v) for v in a.shape], "voxels": int(a.size),
            "finiteFraction": 1.0, "positiveVoxelFraction": float(positive.size / a.size),
            "medianPositiveIntensity": float(np.median(positive)) if positive.size else None}

def func_descriptives(data):
    np = _np()
    a = _finite_array(data)
    if a.ndim != 4 or a.shape[3] < 2 or a.shape[3] > 3000:
        raise ValueError("Expected a bounded four-dimensional BOLD NIfTI with two or more frames")
    flat = a.astype(np.float64).reshape(-1, a.shape[3])
    global_signal = np.mean(flat, axis=0)
    dvars = np.sqrt(np.mean(np.diff(flat, axis=1) ** 2, axis=0))
    return {"dimensions": [int(v) for v in a.shape], "frames": int(a.shape[3]),
            "globalSignalMean": float(np.mean(global_signal)),
            "globalSignalStd": float(np.std(global_signal)), "meanUnmaskedDVARS": float(np.mean(dvars))}

def read_and_measure(path, modality, sample_seconds=30):
    if modality == "eeg":
        try:
            import mne
        except ImportError as exc:
            raise RuntimeError("MNE-Python must be installed in the approved environment") from exc
        # EDF typed prefixes identify non-EEG signals such as EOG/ECG.
        # Untyped labels still require review against the BIDS channels.tsv.
        raw = mne.io.read_raw_edf(str(path), preload=False, infer_types=True, verbose="ERROR")
        try:
            picks = mne.pick_types(raw.info, eeg=True, exclude="bads")
            if len(picks) < 1:
                raise ValueError("No typed EEG channels available")
            end = min(raw.n_times, max(128, int(sample_seconds * raw.info["sfreq"])), 1_000_000, 6_000_000 // min(len(picks), 32))
            if end < 128:
                raise ValueError("Recording too short")
            data = raw.get_data(picks=picks[:32], start=0, stop=end)
            return eeg_descriptives(data, raw.info["sfreq"])
        finally:
            raw.close()
    if modality in ("anat", "func"):
        try:
            import nibabel as nib
        except ImportError as exc:
            raise RuntimeError("nibabel must be installed in the approved environment") from exc
        ni = nib.load(str(path))
        shape = ni.shape
        if len(shape) != (3 if modality == "anat" else 4) or math.prod(shape) > 60_000_000:
            raise ValueError("Unsupported NIfTI shape or voxel budget")
        data = ni.get_fdata(dtype=_np().float32)
        return anat_descriptives(data) if modality == "anat" else func_descriptives(data)
    raise ValueError("Unsupported modality")
