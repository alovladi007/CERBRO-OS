# Motion censoring and regional MRI features

For an unaligned BOLD series and reviewed T1 landmarks, use the separate
[streaming realignment operator](FMRI-REALIGNMENT.md). It estimates motion
and checks anatomical alignment before applying the censoring method below.

Use [fmri_motion_qc.py](../scripts/fmri_motion_qc.py) on one aligned run within
an authorized offline environment. The inputs are loaded NiBabel NIfTI-1
or NIfTI-2 objects for T1, BOLD and a label atlas, plus motion estimates from
upstream realignment. Supply the arrays and thresholds from an approved
protocol. Keep these measurements and outputs in the private analysis
environment. This library neither grants clearance nor replaces the
[OpenNeuro intake checks](OPENNEURO-REALDATA.md).

```python
from fmri_motion_qc import analyze
result = analyze(t1, bold, atlas, motion,
                 radius_mm=protocol["radiusMm"],
                 fd_limit_mm=protocol["fdLimitMm"],
                 dvars_limit=protocol.get("dvarsLimit"),
                 discard=protocol["discard"], extra_confounds=nuisance)
```

Run the import with `scripts/` on the Python module search path. The method
identifier is `cerbro-motion-censored-roi-v1`. Record the exact analysis
commit, data and confound digests, coordinate system and censor policy in the
private run record before comparing results across cohorts.

## Assumptions and outputs

* Check for a common spatial grid in millimeters, compatible coded transforms,
  TR in seconds, finite intensities and integral labels 0–256. Label zero
  marks the background. Reject ambiguous geometry. No resampling occurs.
  BOLD has a 60 million value limit and is loaded in float64. Plan memory
  for regional copies and the source arrays as well.
* Supply a frames × 6 matrix with three translations in millimeters then
  three continuous rotation parameters in radians. The displacement estimate
  adds the absolute translation increments and absolute angular increments
  multiplied by the specified radius. Use the same motion convention across
  runs. No rigid transforms are estimated here.
* Raw DVARS is the root mean square of consecutive BOLD intensity differences
  across atlas voxels. Set an optional threshold in these same intensity
  units. Both displacement and DVARS have one fewer value than the scan.
  Index zero compares the second frame with the first. Drop each later frame
  exceeding either limit and any requested initial frames. A comparison at
  the boundary still uses the preceding frame. No interpolation, adjacent
  padding or post-censor gap compression is applied.
* Fit an intercept, the original temporal trend, all six motion regressors
  and up to 26 additional confounds on retained frames only. QR projection
  removes their linear contribution to regional means. Insufficient rank,
  fewer than 30 retained frames, fewer than 20 residual degrees of freedom
  or degenerate residuals stop the run. These are computational checks.
  They do not establish adequate sample size or independent observations.
* `features` follows the [existing MRI feature order](NEURO-EXPANSION.md):
  regional median T1 values by ascending positive label, then the upper
  triangle of the residual Pearson correlations in row-major order.
  `labels`, `keep`, `fdMm`, `qc`, `policy`, `retained` and `residualDf` allow
  an operator to inspect the calculation. All are private run-level data.

## Reproduction and limits

```sh
python scripts/verify_epi_phantom.py
python -m unittest discover -s tests -p 'test_fmri_motion_qc.py' -v
```

The first check uses the [NiBabel 5.3.2 scanner phantom](https://github.com/nipy/nibabel/tree/5.3.2/nibabel/tests/data)
`phantom_EPI_asc_CLEAR_2_1` shipped in the pinned wheel. No scanner files
are copied into Git. The script pins both SHA-256 digests, decodes each
Philips REC plane by its PAR index and applies the displayed-value scale
and intercept. It compares every voxel to the NiBabel read after a compressed
NIfTI round trip. On December 28, 2026, the 64 × 64 × 9 × 3 sample at
TR 2 seconds matched with zero maximum absolute difference. The central
32 × 32 × 7 block had raw DVARS 4.2040377989310445 and 4.077768586082506.
A separate scalar sum over the directly decoded samples agreed within
1e-10. The phantom has only three time points. It tests decoding and
temporal QC only.

Longer generated arrays exercise actual censoring, rotation and translation
units, rejection of incompatible geometry, and nuisance projection across
time gaps. An SVD pseudoinverse and normalized residual dot products serve
as a separate numerical check. Changing only discarded intensities leaves
features unchanged with the motion-only policy. This check does not cover
acquisition artifacts, registration quality, human scans, independent
laboratory replication, individual prediction or clinical performance.
