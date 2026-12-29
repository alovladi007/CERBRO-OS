"""Check resampling against the SPM12 fixture and run realignment on a scanner phantom."""
from contextlib import closing
import hashlib
import json
from pathlib import Path

import nibabel as nib
import numpy as np

from fmri_motion_qc import require
from fmri_realign import estimate_motion, resample_anatomy
from verify_epi_phantom import DIGESTS, SOURCE

PINS = {"functional.nii": "0591d9f8c21f1a0af46567c47f96307ae8faf6b70771a881f4cc477502af7b26",
        "anatomical.nii": "1c089f37b6597a38bb4157a1e1b3f7f13f1bc9d4e7a8cfdfaf91d85cd8f66594",
        "resampled_anat_moved.nii": "1840a0022a316e2acacab3e18e716a15a140f2057ff88b7770a0ab3f9dd31cc3"}


def verify():
    root = Path(nib.__file__).parent / "tests/data"
    pins = PINS | {f"{SOURCE}.{ext}": sha for ext, sha in DIGESTS.items()}
    require(all(hashlib.sha256((root/name).read_bytes()).hexdigest() == sha
                for name, sha in pins.items()), "Unexpected fixture bytes")
    anatomy = nib.load(root/"anatomical.nii")
    bold = nib.load(root/"functional.nii")
    expected = nib.load(root/"resampled_anat_moved.nii").get_fdata()
    # Repeat the transform specified in NiBabel's make_moved_anat.py fixture.
    transform = nib.affines.from_matvec(nib.eulerangles.euler2mat(.1, .2, .3), [3, 4, 5])
    labels = np.ones(anatomy.shape, dtype=np.int16)
    labels[16:] = 2
    atlas = nib.Nifti1Image(labels, anatomy.affine)
    atlas.header.set_xyzt_units("mm")
    observed, mapped, _, _ = resample_anatomy(anatomy, atlas, bold, transform)
    valid = np.isfinite(observed)
    require(valid.sum() == 916 and np.array_equal(valid, mapped > 0), "Unexpected interpolation support")
    error = np.abs(observed[valid] - expected[valid])
    require(error.max() < .02 and np.allclose(observed[valid], expected[valid], rtol=3e-6, atol=1e-5),
            "SPM12 in-field reference mismatch")
    par = nib.load(root/f"{SOURCE}.PAR")
    with closing(par.dataobj.file_like):
        series = nib.Nifti1Image(par.get_fdata(), par.affine)
        series.header.set_zooms(par.header.get_zooms())
        series.header.set_xyzt_units("mm", "sec")
    mask = np.zeros(series.shape[:3], dtype=bool)
    mask[8:56, 8:56, 1:8] = True
    result = estimate_motion(series, mask, 0, 5, .1, .85)
    maximum = np.max(np.abs(result["motion"]), axis=0)
    require(maximum[:3].max() < .02 and maximum[3:].max() < .001 and
            result["correlations"][:, 1].min() > .9999, "Scanner phantom consistency failed")
    # Integer index shifts avoid generating reference motion with the optimizer's interpolator.
    # The fit mask excludes the wrapped boundaries by eight voxels on each translated axis.
    shifts = np.array([[0, 0, 0], [1, -1, 0], [-1, 1, 0]])
    source = series.dataobj[..., 0]
    moved = np.stack([np.roll(source, v, axis=(0, 1, 2)) for v in shifts], axis=-1)
    challenge = nib.Nifti1Image(moved, series.affine, series.header)
    known = shifts @ series.affine[:3, :3].T
    estimated = estimate_motion(challenge, mask, 0, 8, .1, .9)["motion"]
    shift_error = np.max(np.abs(estimated[:, :3] - known))
    rotation_error = np.abs(estimated[:, 3:]).max()
    require(shift_error < 1e-5 and rotation_error < 1e-6, "Controlled scanner shift failed")
    return dict(nibabel=nib.__version__, sha256=pins,
                injectedShifts=dict(shiftVoxels=shifts.tolist(), maxTranslationErrorMm=float(shift_error),
                                    maxRotationErrorRad=float(rotation_error)),
                spm12=dict(inField=int(valid.sum()), excluded=int((~valid).sum()),
                           maximumAbsoluteError=float(error.max()), meanAbsoluteError=float(error.mean())),
                phantom=dict(shape=series.shape, commonVoxels=len(result["xyz"]),
                             maxAbsTranslationMm=float(maximum[:3].max()),
                             maxAbsRotationRad=float(maximum[3:].max()),
                             minFitCorrelation=float(result["correlations"][:, 1].min())))


if __name__ == "__main__":
    print(json.dumps(verify(), sort_keys=True, indent=2, allow_nan=False))
