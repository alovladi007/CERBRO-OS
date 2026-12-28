"""Pure numerical helpers; no download, model fitting or participant data access."""

import numpy as np
from scipy.signal import butter, resample_poly, sosfiltfilt

CHANNELS = ("C3", "FC3", "CP3", "C1", "C5", "C4", "FC4", "CP4", "C2", "C6")
BANDS = ((8, 13), (13, 20), (20, 30))
VARIANTS = ("band8_30", "lowpass35", "no_car", "channel_rms", "no_clip", "overlap", "reverse")
MONTAGE = ("mask_fc_cp",)
SOURCE_ONLY = ("rate250", "rate512")


def require(condition, message):
    if not condition:
        raise ValueError(message)


def native(x):
    x = np.asarray(x, dtype=np.float64)
    require(
        x.ndim == 2
        and x.shape[0] == 10
        and x.shape[1] in (320, 500, 1024, 2000)
        and np.isfinite(x).all(),
        "invalid native window",
    )
    return x


def resampled(x):
    x = native(x)
    return resample_poly(x, 320, x.shape[1], axis=1)


def common_signal(x, variant="original", cohort="source"):
    """Return 160 Hz samples before normalization; all filters are window-local."""
    require(cohort in ("source", "cho", "graz", "openbmi"), "unknown cohort")
    x = resampled(x)
    if variant in ("band8_30", "lowpass35"):
        spec, mode = ([8, 30], "bandpass") if variant == "band8_30" else (35, "lowpass")
        x = sosfiltfilt(butter(4, spec, btype=mode, fs=160, output="sos"), x, axis=-1)
    elif variant in SOURCE_ONLY:
        require(cohort == "source", "rate bridge is source only")
        n = int(variant[4:]) * 2
        x = resample_poly(resample_poly(x, n, 320, axis=1), 320, n, axis=1)
    elif variant == "overlap":
        # Shared cue-relative [1,2.75), projected onto [.75,2.75).
        # Graz original starts at +1s; others start +.75s.
        x = np.concatenate((np.zeros((10, 40)), x[:, :280] if cohort == "graz" else x[:, 40:]), axis=1)
    elif variant == "mask_fc_cp":
        # Exploratory mask, replacing FC and CP with their own hemisphere's
        # central trio average. No channel from the opposite side enters here.
        for start in (0, 5):
            x[start + 1 : start + 3] = x[[start, start + 3, start + 4]].mean(axis=0)
    elif variant == "reverse":
        x = x[:, ::-1].copy()
    else:
        require(variant in ("original", "no_car", "channel_rms", "no_clip"), "unknown variant")
    return x


def normalize(x, variant="original"):
    x = np.array(x, dtype=np.float64, copy=True)
    if variant != "no_car":
        x -= x.mean(axis=0)
    x -= x.mean(axis=1, keepdims=True)
    rms = (
        np.sqrt(np.mean(x * x, axis=1, keepdims=True))
        if variant == "channel_rms"
        else np.sqrt(np.mean(x * x))
    )
    require(np.isfinite(rms).all() and np.all(rms > 1e-10), "degenerate normalization")
    x /= rms
    out = (x if variant == "no_clip" else np.clip(x, -8, 8)).astype(np.float32)
    require(np.isfinite(out).all(), "nonfinite window")
    return out


def transform(x, variant="original", cohort="source"):
    return normalize(common_signal(x, variant, cohort), variant)


def local(x):
    return np.stack([x[i] - x[i + 1 : i + 5].mean(axis=0) for i in (0, 5)])


def qc(pre, post):
    spans = np.ptp(np.stack([local(native(pre)), local(native(post))]), axis=-1)
    return bool(((spans >= 1 - 1e-9) & (spans <= 300 + 1e-9)).all())


def covariances(x):
    """Native two-second covariance, generalized to OpenBMI 1 kHz.
    Same periodic Hann and half-Hz bin integration as the frozen spatial model."""
    x = native(x)
    x = x - x.mean(axis=0)
    n = x.shape[-1]
    w = 0.5 - 0.5 * np.cos(2 * np.pi * np.arange(n) / n)
    z = np.fft.rfft((x - x.mean(axis=-1, keepdims=True)) * w, axis=-1)
    out = []
    for lo, hi in BANDS:
        v = z[:, 2 * lo : 2 * hi]
        c = (v @ v.conj().T).real
        require(np.trace(c) > 0, "zero covariance")
        out.append(c / np.trace(c))
    return np.stack(out)


def profile(w):
    """Per-window unlabeled acquisition summaries, later averaged within person.
    Spectral fractions use native common-average, temporal-demeaned Hann power.
    High band upper edge is 75 Hz, supported by all four native rates."""
    w = native(w)
    n = w.shape[-1]
    centered = w - w.mean(axis=0)
    centered -= centered.mean(axis=1, keepdims=True)
    z = np.fft.rfft(centered * (0.5 - 0.5 * np.cos(2 * np.pi * np.arange(n) / n)), axis=-1)
    power = (abs(z) ** 2).sum(axis=0)
    total = power[2:150].sum()
    require(total > 0, "empty acquisition spectrum")
    rs = resampled(w)
    rs -= rs.mean(axis=0)
    rs -= rs.mean(axis=1, keepdims=True)
    rms = np.sqrt(np.mean(rs * rs))
    require(rms > 1e-10, "degenerate acquisition summary")
    return np.array(
        [
            np.sqrt(np.mean(centered * centered)),
            power[2:16].sum() / total,
            power[16:60].sum() / total,
            power[60:150].sum() / total,
            np.mean(np.abs(rs / rms) > 8),
        ]
    )


PROFILE_KEYS = (
    "native_car_rms_uV",
    "power_fraction_1_8Hz",
    "power_fraction_8_30Hz",
    "power_fraction_30_75Hz",
    "preclip_fraction_over_8rms",
)


def metrics(labels, predictions, ids):
    labels, predictions, ids = map(np.asarray, (labels, predictions, ids))
    require(ids.dtype.kind in "iu" and (ids >= 0).all(), "invalid participant groups")
    require(
        labels.ndim == 1
        and labels.shape == predictions.shape == ids.shape
        and len(labels) > 0
        and np.isin(labels, [-1, 1]).all()
        and np.isin(predictions, [-1, 1]).all(),
        "invalid scoring arrays",
    )
    confusion = np.array(
        [
            [[np.sum((labels == a) & (predictions == b) & (ids == i)) for b in (-1, 1)] for a in (-1, 1)]
            for i in np.unique(ids)
        ]
    )
    require(np.all(confusion.sum(axis=2) > 0), "each participant requires both sides")
    require(confusion.sum() == len(labels), "incomplete trial accounting")
    scores = (np.diagonal(confusion, axis1=1, axis2=2) / confusion.sum(axis=2)).mean(axis=1)
    return scores, confusion.sum(axis=0)


def summarize(labels, preds, ids, primary="encoder_post"):
    require(primary in preds, "missing primary arm")
    n = len(np.unique(ids))
    draws = np.random.default_rng(742).integers(n, size=(10000, n))

    def interval(v):
        return np.quantile(v[draws].mean(axis=1), [0.025, 0.975]).tolist()

    models, values = {}, {}
    for name, p in preds.items():
        s, m = metrics(labels, p, ids)
        values[name] = s
        models[name] = dict(
            balancedAccuracy=float(s.mean()),
            bootstrap95=interval(s),
            confusion=m.tolist(),
            above=int((s > 0.5 + 1e-12).sum()),
            tied=int((abs(s - 0.5) <= 1e-12).sum()),
            below=int((s < 0.5 - 1e-12).sum()),
        )
    comparisons = {}
    for name, s in values.items():
        if name in (primary, "encoder_pre", "spatial"):
            continue
        d = s - values[primary]
        comparisons[name + "-vs-" + primary] = dict(change=float(d.mean()), bootstrap95=interval(d))
    for a, b in (
        ("encoder_post", "encoder_pre"),
        ("encoder_post", "spatial"),
        ("encoder_band8_30", "spatial_band8_30"),
        ("encoder_overlap", "spatial_overlap"),
        ("encoder_mask_fc_cp", "spatial_mask_fc_cp"),
    ):
        if a in values and b in values:
            d = values[a] - values[b]
            comparisons[a + "-minus-" + b] = dict(change=float(d.mean()), bootstrap95=interval(d))
    return dict(participants=n, trials=len(labels), models=models, paired=comparisons)


def verify_original(result, original):
    require(
        result["participants"] == original["participants"] and result["trials"] == original["trials"],
        "original cohort count changed",
    )
    for here, there in (("encoder_pre", "pre"), ("encoder_post", "post"), ("spatial", "spatial")):
        a, b = result["models"][here], original["models"][there]
        require(
            a["confusion"] == b["confusion"]
            and abs(a["balancedAccuracy"] - b["balancedAccuracy"]) < 1e-12,
            "original aggregate did not reproduce: " + here,
        )
