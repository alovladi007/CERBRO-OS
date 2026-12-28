"""Read NiBabel's pinned Philips EPI scanner phantom and cross-check raw REC samples and DVARS."""
from contextlib import closing
import hashlib
import json
import math
from pathlib import Path
import tempfile

import nibabel as nib
import numpy as np
from fmri_motion_qc import temporal_qc, require

SOURCE = "phantom_EPI_asc_CLEAR_2_1"
DIGESTS = {"PAR": "f71ea4fc3dc7a22ef1cf1965c03d7750ca917c4c25cacabbc8c3fb65472d73f8",
           "REC": "6a27cb6d719ed93f5ce2df947c6f8dbfaba5d458cfc7fc985099dbe5424b2aac"}


def verify():
    root = Path(nib.__file__).parent / "tests/data"
    paths = {k: root / f"{SOURCE}.{k}" for k in DIGESTS}
    require(all(hashlib.sha256(paths[k].read_bytes()).hexdigest() == sha
                for k, sha in DIGESTS.items()), "Unexpected scanner phantom release")
    # Decode independently using Philips displayed values, the recorded slice and dynamic indices.
    raw = np.frombuffer(paths["REC"].read_bytes(), dtype="<u2").reshape(27, 64, 64)
    direct = np.full((64, 64, 9, 3), np.nan)
    for line in paths["PAR"].read_text().splitlines():
        fields = line.split()
        if fields and fields[0].isdigit():
            index, z, frame = int(fields[6]), int(fields[0])-1, int(fields[2])-1
            direct[:, :, z, frame] = raw[index].T * float(fields[12]) + float(fields[11])
    par = nib.load(paths["PAR"])
    with closing(par.dataobj.file_like), tempfile.TemporaryDirectory() as tmp:
        require(par.shape == direct.shape and par.header.get_zooms() == (3.75, 3.75, 8., 2.),
                "Unexpected phantom geometry")
        dest = Path(tmp)/"epi.nii.gz"
        nii = nib.Nifti1Image(par.get_fdata(), par.affine)
        nii.header.set_zooms(par.header.get_zooms())
        nii.header.set_xyzt_units("mm", "sec")
        nib.save(nii, dest)
        image = nib.load(dest)
        diff = float(np.max(np.abs(image.get_fdata() - direct)))
        require(diff < 1e-10, "Scanner phantom voxel mismatch")
        mask = np.zeros(direct.shape[:3], dtype=bool)
        mask[16:48, 16:48, 1:8] = True
        qc = temporal_qc(image, mask)
    block = direct[16:48, 16:48, 1:8].reshape(-1, 3)
    ref = [math.sqrt(math.fsum((float(x[i])-float(x[i-1]))**2 for x in block)/len(block))
           for i in (1, 2)]
    error = float(np.max(np.abs(qc["dvars"] - ref)))
    require(error < 1e-10 and qc["trSeconds"] == 2., "Temporal measurement mismatch")
    return dict(source=SOURCE, sha256=DIGESTS, nibabel=nib.__version__, shape=direct.shape,
                trSeconds=qc["trSeconds"], maskVoxels=qc["voxelCount"], dvars=qc["dvars"].tolist(),
                maxVoxelDifference=diff, maxDvarsDifference=error)


if __name__ == "__main__":
    print(json.dumps(verify(), indent=2, allow_nan=False))
