# What slice timing changed in a 3 T water phantom

**The smoother result depended on slice order.** After rigid realignment,
mean DVARS fell from 4.196831 to 3.262565 with the ordering specified
by BIDS. Deliberately reversing the order gave a slightly lower 3.257911.
Yet the average absolute change across 28 sector correlations was
0.039244 in that reversed check, more than twice the 0.017017 change
with increasing slice index. A lower DVARS by itself cannot select the
appropriate ordering.

The [plan](EPI-WATER-PHANTOM-PLAN.md) was published at
`61f2ca8fb5b5cedab9b323087f7d554eabdec529` before the image was acquired.
The [full aggregate record](EPI-WATER-PHANTOM-RESULTS.json) contains
the source and code digests, geometry, numerical discrepancies, sector
sizes, timing checks and censor counts. This is one physical phantom
acquisition, with no human observations and no independent motion standard.

## Input and metadata decision

We processed only the 5 mm EPI series of the spherical water phantom from
[OpenNeuro ds000172, release 1.0.1](https://openneuro.org/datasets/ds000172/versions/1.0.1).
The 14,973,738-byte compressed image matched the published Git annex MD5.
Its SHA-256 is `d22a5460c5344baaf347cbbafa47f9c3399d8a5230570dd50ace6ec19790d0b3`.
The release metadata, README and two functional sidecars matched the
preregistered hashes. The stored scan has 150 volumes of 64 × 64 × 24
voxels, 5 mm isotropic spacing and a 3-second repetition time.

The strict timing operator **rejected the original sidecar** because
`SliceEncodingDirection` was missing. All 24 interleaved slice offsets
were present. Only the third voxel axis has this length. The NIfTI header
specified neither an alternative axis nor slice times. The release declares
[BIDS 1.2.0](https://bids-specification.readthedocs.io/en/v1.2.0/04-modality-specific-files/01-magnetic-resonance-imaging-data.html),
which specifies increasing slice index when the direction is absent.
For the primary calculation we supplied `k` in memory. We separately
supplied `k-` to measure sensitivity to reversing that order. Neither
the source files nor the original operator changed. The scanner's actual
slice sequence was not independently measured.

## Denominators and motion

Reference volume 4, counting from zero, gave an intensity threshold of
846.5. The largest six-connected component had 17,375 voxels. After
dilation and the field boundary restriction, the fit mask had 17,204
voxels. The registration used 2,048 fixed sample points. All 13,575
eroded measurement voxels survived in the common field across the run.
The eight geometric sectors contained 1,608–1,794 voxels each.

The earliest four stored frames were excluded from paired summaries.
No additional frame exceeded the 0.5 mm displacement limit. The 146
remaining frames yielded 142 targets with complete temporal support
and 141 consecutive target differences. The nuisance design used an
intercept, original time and six motion parameters. Its condition number
was 5.246, leaving 134 residual degrees of freedom.

| Check | Observed |
| --- | ---: |
| Minimum fitted spatial correlation | 0.999982 |
| Largest absolute translation component | 0.031264 mm |
| Largest absolute rotation component | 0.000265 rad |
| Median displacement over 149 differences | 0.016874 mm |
| 95th percentile displacement | 0.032165 mm |
| Maximum displacement | 0.050785 mm |

These are algorithm estimates relative to one image. The sphere's near
symmetry limits rotation identifiability. There is no independent
measurement establishing that the phantom physically moved by these amounts.

## Matched signal comparisons

DVARS is the root mean square of the voxel differences between successive
volumes, averaged here over eligible adjacent pairs. The complete native
time series including the four initial frames had mean DVARS 4.212801
over 149 differences. The table uses only the 141 differences between
the supported targets. Each timed result uses native slice interpolation
to 1.5 seconds from volume onset before any spatial sampling.

| Spatial processing | Slice order | Control DVARS | Timed DVARS | Range of sector RMS shifts |
| --- | --- | ---: | ---: | ---: |
| Native grid | Increasing index | 4.219518 | 3.275409 | 0.212813–0.358660 |
| Native grid | Reversed | 4.219518 | 3.272891 | 0.244611–0.331931 |
| Rigid realignment | Increasing index | 4.196831 | 3.262565 | 0.212868–0.358707 |
| Rigid realignment | Reversed | 4.196831 | 3.257911 | 0.244676–0.331938 |

Each control omitted temporal interpolation and used the same targets
and voxels. Realigned controls used the same spatial transforms and
nuisance design. Intensity differences use the scanner file's value scale.
The RMS shifts describe changes in sector means.

| Realigned residual correlations | Pairs | Mean absolute change | Maximum absolute change |
| --- | ---: | ---: | ---: |
| Increasing index | 28 | 0.017017 | 0.050331 |
| Reversed | 28 | 0.039244 | 0.090292 |

The eight sectors are geometric subdivisions of a nonbiological object.
Their correlations can reflect common scanner noise, drift, resampling
and the nuisance projection. They share voxels across comparisons and
are dependent. This experiment cannot establish a biological effect,
the accuracy of anatomical registration or the superiority of a method
for human imaging.

## Independent numerical checks

* Integer sums over source voxels exactly reproduced native frame means
  and DVARS. Direct displacement calculations differed by at most
  6.94 × 10⁻¹⁸ mm.
* Solving the interpolation constraints independently at three in-plane
  coordinates on every slice and retained target gave 10,224 checks per
  order. The largest absolute intensity discrepancy was 1.37 × 10⁻¹².
* Both realigned controls matched the first spatial pass and each other
  exactly. An independent least-squares solve and normalized residual
  products agreed with both sets of timing and control correlations to
  within 2.00 × 10⁻¹³.

The checks met the frozen numerical limits. They verify calculations by
the same project. No independent laboratory replication, equipment
certification or human imaging validation follows. The software called
the numerical routines directly. It made no operator approval, tissue
labeling or T1 landmark claims.

## Reproduce

The [fixed-source reader](../scripts/epi_water_source.py) accepts one
specific phantom object and four metadata files. It verifies their hashes,
writes into a private directory outside the checkout and reuses verified
files. The [offline runner](../scripts/epi_water_phantom.py) invokes the
unchanged [motion QC](../scripts/fmri_motion_qc.py),
[realignment](../scripts/fmri_realign.py) and [timing](../scripts/fmri_slice_timing.py)
calculations. No image or trace enters Git.

The reference calculation used CPython 3.12.16, NumPy 2.2.6, SciPy 1.15.3
and NiBabel 5.3.2 with one compute thread. The initial run used 257,972
KiB peak resident memory. A second run reproduced every numerical result.
Exact replay across other library versions and platforms can be affected
by floating-point and optimizer differences.

```sh
umask 077
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1 NUMEXPR_NUM_THREADS=1
python -B scripts/epi_water_source.py "$PRIVATE_PHANTOM"
python -B scripts/epi_water_phantom.py "$PRIVATE_PHANTOM" | cmp - docs/EPI-WATER-PHANTOM-RESULTS.json
CEREBRO_EPI_WATER_CACHE="$PRIVATE_PHANTOM" python -B -m unittest discover -s tests -p test_epi_water_phantom.py -v
```

Omit `CEREBRO_EPI_WATER_CACHE` to run [the tests](../tests/test_epi_water_phantom.py)
without access to a scanner file. The generated and aggregate checks
make no network requests.

**Attribution.** Hsu AL, Chou KH, Chao YP, Fan HY, Wu CW and Chen JH,
[PLOS ONE 2016](https://doi.org/10.1371/journal.pone.0148393).
[Source and license statement](https://github.com/OpenNeuroDatasets/ds000172/blob/db43ca0eb71060163c98c24d98f3f65c6145664d/README),
[Public Domain Dedication and License 1.0](https://opendatacommons.org/licenses/pddl/1-0/).
We acknowledge the OpenfMRI project and NSF grant OCI-1131441
(R. Poldrack, PI).
