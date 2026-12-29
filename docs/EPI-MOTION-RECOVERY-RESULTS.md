# Realignment reduced error for 24 digital movements of one scanner phantom

The fitted map brought a water-phantom image closer to the known position
for **24 of 24 nonzero commands**. No fits tied, worsened or were refused.
All six commands improved in each of the four groups defined by movement
type and magnitude. **Residual error remained in every case.** For example,
a rotation of +0.020 rad about Z produced an estimate of +0.014883 rad.
Geometric error fell from 1.054194 to 0.282560 mm even though spatial
correlation was already 0.997915 before fitting.

We digitally moved one measured image from the [original scanner
study](EPI-WATER-PHANTOM-RESULTS.md). The [slice timing analysis](EPI-STABILITY-RESULTS.md)
also used that acquisition. This study adds no acquisitions or people.
Its 24 commands share the same image, interpolation and masks. They
cannot establish a population success rate or scanner accuracy.

The [protocol](EPI-MOTION-RECOVERY-PLAN.md) was published at
[01a52ae](https://github.com/alovladi007/CERBRO-OS/blob/01a52ae261d0e7045722b7d53ac639d67f245cba/docs/EPI-MOTION-RECOVERY-PLAN.md)
before generating the challenges. The [aggregate JSON](EPI-MOTION-RECOVERY-RESULTS.json)
contains every scalar result, sign pair, control, source fingerprint and
software version. The [verifier](https://github.com/alovladi007/CERBRO-OS/blob/348fe807cda8efc4e5af9caa3673b9e22c2ddf22/scripts/epi_motion_recovery.py)
was published at `348fe807cda8efc4e5af9caa3673b9e22c2ddf22`.

## Comparing the two directions

We used native volume index 4, counting from zero, from the 3 T, 5 mm
isotropic acquisition. Each command started from that volume. We applied
the inverse physical map with trilinear interpolation and zero outside
the image. The unchanged six-parameter fitter started at zero and used
cubic interpolation at 2,048 fixed locations from the 17,204-voxel fit
mask. We evaluated each map at the same 13,575 measurement voxel centers.

The root mean square (RMS) distance in millimeters compares the known
positions with either the unchanged positions or the fitted positions.
An improvement required a reduction greater than 10⁻⁷ mm. The baseline
is the same for either direction at the precision shown. The last column
is the absolute sum of the two signed component estimates. Zero would
mean equal and opposite estimates, even if both magnitudes were wrong.

| World component | Command | Baseline RMS, mm | Fitted RMS, negative, mm | Fitted RMS, positive, mm | Sign discrepancy |
| --- | ---: | ---: | ---: | ---: | ---: |
| Translation X | ±0.25 mm | 0.250000 | 0.034629 | 0.053246 | 0.0167079 mm |
| Translation X | ±1.0 mm | 1.000000 | 0.125343 | 0.192393 | 0.0635334 mm |
| Translation Y | ±0.25 mm | 0.250000 | 0.037762 | 0.032889 | 0.0047988 mm |
| Translation Y | ±1.0 mm | 1.000000 | 0.121463 | 0.109367 | 0.0183264 mm |
| Translation Z | ±0.25 mm | 0.250000 | 0.033445 | 0.024137 | 0.0083953 mm |
| Translation Z | ±1.0 mm | 1.000000 | 0.076344 | 0.056984 | 0.0133498 mm |
| Rotation X | ±0.005 rad | 0.227022 | 0.070360 | 0.045770 | 0.0005451 rad |
| Rotation X | ±0.020 rad | 0.908076 | 0.256037 | 0.167518 | 0.0019689 rad |
| Rotation Y | ±0.005 rad | 0.234619 | 0.069795 | 0.064895 | 0.0001050 rad |
| Rotation Y | ±0.020 rad | 0.938460 | 0.265271 | 0.265903 | 0.0000235 rad |
| Rotation Z | ±0.005 rad | 0.263553 | 0.064596 | 0.068518 | 0.0000448 rad |
| Rotation Z | ±0.020 rad | 1.054194 | 0.274325 | 0.282560 | 0.0000577 rad |

## A displacement threshold answers a different question

Framewise displacement (FD) sums absolute translations and rotations,
weighting each radian by 50 mm. Only values strictly above 0.5 mm cross
the threshold. The fitted FD stayed on the correct side in 12 of 12 low
commands (truth 0.25 mm) and 12 of 12 high commands (truth 1 mm). Neither
level had incorrect or unavailable decisions. These two levels leave a
gap around the threshold.

For the +1 mm translation along X, the fit estimated +0.828203 mm on X.
The other five components contributed 0.139175 mm of FD, bringing the
total to 0.967378 mm. This correctly crossed the threshold while the
geometric RMS error remained 0.192393 mm. High correlation and a correct
threshold decision can both conceal errors in the movement itself.

## Verification and limits

The zero-command control reproduced the reference bit for bit. Its fitted
RMS and FD were both zero and fitted correlation was one. It is separate
from the 24 commands. All fixed measurement centers stayed in the field.
Both masks retained their original digests through the fits. The table
gives upper bounds rounded outward for the maximum absolute disagreements.

| Independent check | Maximum below | Required below |
| --- | ---: | ---: |
| Inverse sampling coordinates | 2.85 × 10⁻¹⁴ index units | 10⁻⁷ |
| Eight-corner interpolation | 4.24 × 10⁻¹¹ intensity units | 10⁻⁶ |
| Forward and inverse points | 1.43 × 10⁻¹⁴ mm | 10⁻⁷ |
| Explicit rotations against fitted map | 1.14 × 10⁻¹³ mm | 10⁻⁷ |
| RMS against centroid and covariance, both maps | 1.12 × 10⁻¹⁵ mm | 10⁻⁷ |
| Baseline against geometric formula | 1.67 × 10⁻¹⁶ mm | 10⁻⁷ |
| FD against weighted sum | 2.23 × 10⁻¹⁶ mm | 10⁻¹⁰ |

The acquisition provides the intensities. All movement is simulated.
Voxel resolution, resampling and a nearly symmetric object limit
interpretation. Some evaluation points may also be fit samples. There
was no independent movement sensor, moving hardware, anatomical target
or clinical assessment. Separate arithmetic checks and repeated execution
do not establish replication by an independent laboratory.

## Offline reproduction

Two separate one-thread Linux processes produced byte-identical JSON
with SHA-256 `6d3eafa635da7e8ccd5f6d0e3c481cd8b2b00ac49bc843f75ec1b4de2d9f66c1`.
Both exited successfully. Peak resident memory was 107,364 and 98,984 KiB,
below the 200,000,000-byte limit. Elapsed times were 20.165 and 30.773
seconds. Exact reproduction can depend on the numerical environment.
Use CPython 3.12.16, NumPy 2.2.6, SciPy 1.15.3 and NiBabel 5.3.2.

Use only the original verified five-file cache, with owner-only access
outside the checkout. Set `CEREBRO_EPI_WATER_CACHE` to that folder and
`PRIVATE` to a private output directory. The commands use no network.

```sh
set -e
umask 077
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1 NUMEXPR_NUM_THREADS=1
python -I -B scripts/epi_motion_recovery.py "$CEREBRO_EPI_WATER_CACHE" > "$PRIVATE/motion-1.json"
python -I -B scripts/epi_motion_recovery.py "$CEREBRO_EPI_WATER_CACHE" > "$PRIVATE/motion-2.json"
cmp "$PRIVATE/motion-1.json" "$PRIVATE/motion-2.json"
cmp "$PRIVATE/motion-1.json" docs/EPI-MOTION-RECOVERY-RESULTS.json
```

The [test suite](../tests/test_epi_motion_recovery.py) exercises generated
asymmetric images, nonidentity axes, known shifts, refusals, ties, field
boundaries and the published digest. Only the explicitly enabled cache
gate runs a private replay.

**Credit.** Hsu AL, Chou KH, Chao YP, Fan HY, Wu CW and Chen JH,
[PLOS ONE 2016](https://doi.org/10.1371/journal.pone.0148393).
[OpenNeuro ds000172 v1.0.1](https://openneuro.org/datasets/ds000172/versions/1.0.1),
[release statement](https://github.com/OpenNeuroDatasets/ds000172/blob/db43ca0eb71060163c98c24d98f3f65c6145664d/README),
[PDDL 1.0](https://opendatacommons.org/licenses/pddl/1-0/).
We acknowledge OpenfMRI and NSF grant OCI-1131441 (R. Poldrack, PI).
Digital resampling and this motion audit are additions to the release.
