"""Technical capacity check with synthetic oblique NIfTI images and known motion. No study data."""
import json
from pathlib import Path
import sys
import tempfile

import nibabel as nib
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
from fmri_realign import analyze
from fmri_run import digest


def image(data, affine):
    result = nib.Nifti1Image(data, affine)
    result.header.set_xyzt_units("mm", "sec")
    return result


def generate(root, *, large=False):
    shape, n = ((128, 128, 96), 64) if large else ((24, 22, 18), 32)
    affine = np.eye(4)
    affine[:3, :3] = nib.eulerangles.euler2mat(.06, -.15, .12) @ np.diag([-1.7, 1.6, 2.4])
    affine[:3, 3] = [60, 30, 5]
    # Different world coordinate origins. T1-to-BOLD is a known translation.
    shift = np.array([7., -4., 3.])
    structural = affine.copy()
    structural[:3, 3] -= shift
    labels = np.zeros(shape, np.int16)
    margin = 12 if large else 3
    inner = slice(margin, -margin)
    labels[inner, inner, inner] = 1
    labels[shape[0]//2:-margin, inner, inner] = 4
    nib.save(image(labels, structural), root/"atlas.nii")
    rng = np.random.default_rng(321)
    params = rng.uniform(-1, 1, (n, 6))*[1.2, 1.2, 1.2, .035, .035, .035]
    params[0] = 0
    grids = np.ogrid[tuple(slice(v) for v in shape)]
    axes = [x - (size-1)/2 for x, size in zip(grids, shape)]
    header = nib.Nifti1Header()
    header.set_data_shape((*shape, n))
    header.set_data_dtype("<f4")
    header.set_sform(affine, code=1)
    header.set_xyzt_units("mm", "sec")
    header.set_zooms((1.7, 1.6, 2.4, 1.5))
    header.set_data_offset(352)
    with (root/"bold.nii").open("wb") as stream:
        header.write_to(stream)
        stream.seek(352)
        for k, row in enumerate(params):
            # Evaluate an analytic signal at inverse-transformed points, without resampling.
            inverse = nib.eulerangles.euler2mat(*row[3:][::-1]).T
            matrix, offset = inverse @ affine[:3, :3], -inverse @ row[:3]
            x, y, z = [sum(w*a for w, a in zip(weights, axes)) + delta
                       for weights, delta in zip(matrix, offset)]
            a = 750+60*np.sin(.22*x+.28*y)+40*np.cos(.32*z-.12*x)+50*np.sin(.42*x+.18*z)
            a += 33*np.cos(.31*y-.15*z)+1.5*np.sin(k*.31+x*.12)+1.2*np.cos(k*.54-y*.21)
            stream.write(a.astype("<f4").tobytes(order="F"))
            if k == 0:
                nib.save(image(a, structural), root/"t1.nii")
    fit = [[4, 5, 4], [15, 4, 4], [5, 16, 5], [4, 6, 14]]
    check = [[8, 15, 4], [11, 16, 8], [13, 10, 12]]

    def pairs(p):
        world = nib.affines.apply_affine(affine, np.asarray(p) * np.asarray(shape)/[24, 22, 18])
        return np.stack([world-shift, world], axis=1).tolist()

    policy = dict(fit=pairs(fit), check=pairs(check), max_error_mm=.01, reference=0,
                  max_translation_mm=3, max_rotation_rad=.1, min_correlation=.9,
                  min_coverage=.90, min_voxels=100, radius_mm=50, fd_limit_mm=20, discard=0)
    inputs = {key: dict(name=key+".nii", sha256=digest(root/(key+".nii")))
              for key in ("t1", "bold", "atlas")}
    return inputs, params, policy


def verify():
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        inputs, expected, policy = generate(root, large=True)
        images = {key: nib.load(root/item["name"]) for key, item in inputs.items()}
        report = analyze(**images, **policy)
        delta = np.abs(report["registration"]["motion"] - expected)
        if delta[:, :3].max() > .08 or delta[:, 3:].max() > .006 or report["retained"] != 64:
            raise ValueError("Capacity regression")
        return dict(synthetic=True, shape=report["shape"], values=int(np.prod(report["shape"])),
                    retained=report["retained"], residualDf=report["residualDf"],
                    maxTranslationErrorMm=float(delta[:, :3].max()),
                    maxRotationErrorRad=float(delta[:, 3:].max()))


if __name__ == "__main__":
    print(json.dumps(verify(), indent=2, allow_nan=False))
