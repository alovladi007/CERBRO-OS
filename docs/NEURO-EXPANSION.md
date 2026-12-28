# Research methods and qualification

The tests below use generated data to qualify the general-purpose methods.
Separate studies use [mouse recordings](FORECAST-HOLDOUT.md),
[human EEG](EEG-TRANSFER-RESULTS.md), [sleep recordings](SLEEP-CASSETTE-PROTOCOL.md)
and [paired EEG and fMRI matrices](CONNECTOME-RESULTS.md). These public
studies do not authorize any restricted-data workflow. Keep records, private event annotations,
model-training permissions, keys and outputs outside Git and Pages.

## EEG representation, motor imagery and sleep

The offline operator path in scripts/bids_neuro.py reuses the
[OpenNeuro release gate](OPENNEURO-REALDATA.md) and stable split secret.
An authorized reviewer must additionally approve training for the task and
the specific event/channel mapping. The JSON review must bind the exact bytes
of the private protocol with protocolSha256 (lowercase hexadecimal SHA-256),
benchmarkCleared and modelTrainingCleared both true, and trainingTask equal to
motor or sleep. A JSON assertion does not authenticate the reviewer. Verify
consent, permission to train, channel identities and clinical annotation
provenance independently before use.

The private protocol is an object with commit (same SHA as review), task,
channels (one ordered list of 1–32 reviewed EEG names after EDF type parsing)
and events (each exact BIDS-relative EDF path mapped to a list of pairs).
Each pair contains an integer onset in samples from zero and the exact class
string. Provide sorted, non-overlapping epochs. Use left or right for 2-second
motor imagery windows, and W, N1, N2, N3 or REM for 30-second sleep windows.
A reviewer supplies labels from verified timing and reference annotations.
Do not infer them from the subject, site, filename or trial order.
The operator must check montage, sample alignment and artifact exclusions.
This prototype supports up to 16 EDF files, 512 MiB each, 1 GiB total, and
requires every class in every split. No live BCI control is implemented.

```sh
python scripts/bids_neuro.py DATASET PRIVATE_REVIEW PRIVATE_PROTOCOL motor VALIDATOR VALIDATOR_SHA256
```

Use the local environment and private CEREBRO_SPLIT_KEY described in the release
guide. Run offline in an isolated process. The report contains aggregate counts,
confusion matrices (rows true, columns predicted), balanced accuracy, model settings
and source fingerprints. Keep even aggregate results private pending release review.
The command never uploads weights.

Each channel uses 2-second Hann windows at 50% overlap. Features are mean log
relative power in 1–4, 4–8, 8–13, 13–30 and 30–40 Hz bands. Scaling and PCA
use only training subjects. The ridge classifier chooses its penalty using
validation balanced accuracy and evaluates the reserved subjects once.
Metrics pool epochs within class. Unequal recording lengths can affect results.
Synthetic fixtures test format handling, label timing and split separation.
The EDF integration test uses a validator stub. A real approved snapshot and
a genuine validator run remain outstanding.

## Structural MRI and functional connectivity

The in-memory mri_features function accepts aligned T1, BOLD and integer ROI
atlas NIfTI objects plus a frames-by-confounds matrix. It rejects mismatched
affines, mismatched grids, invalid masks, rank-deficient designs and degenerate
residuals. It returns median T1 intensities in positive label order and the
upper triangle of the regional residual correlation matrix. The design removes
an intercept, linear trend and supplied confounds. This requires independently
quality-controlled preprocessing, registration and confound selection. The
function provides features, not a validated imaging predictor. The feature
vector is sensitive and must remain inside the authorized environment.

## Paired learning and AWS preparation

With a reviewed PyTorch runtime (tested on CPU with 2.8.0), run

```sh
python scripts/neuro_pair.py --device cpu
```

This generated paired-feature test masks one entire modality, trains a small
network with an eight-dimensional bottleneck, and compares reconstruction to
the training mean. Standardization uses the first 120 pairs only. On 40 held-out
generated pairs, EEG-to-imaging MSE was 0.0483 versus 1.0978, and the reverse
was 0.0497 versus 1.2512. Shared synthetic factors make the task intentionally
learnable. This exercises software, not a trained neuroscience foundation
model. It does not load human data or persist weights.

The optional AWS Batch request generator targets a research-account ECR image
by SHA-256 digest in us-east-1. It emits JSON locally. The command does not
verify actual account ownership or contact AWS.

```sh
python scripts/batch_gpu_plan.py RESEARCH_ACCOUNT COMMERCIAL_ACCOUNT IMAGE_SHA256
```

The image would need a compatible GPU PyTorch runtime, NumPy, Python and
/opt/cerbro/neuro_pair.py. The plan requests one GPU, 2 vCPUs and 8192 MiB
on EC2, a read-only root filesystem, temporary scratch, no job IAM role,
one attempt and a 600-second timeout. These settings do not cap AWS charges.
See [AWS deployment gates](../deploy/aws/README.md) and
[AWS GPU documentation](https://docs.aws.amazon.com/batch/latest/userguide/gpu-jobs.html).
Image building, account and queue verification, private ECR and logging endpoints,
budget approval, execution and GPU qualification remain outside this local test.

### Encoder device check

Run `python scripts/check_encoder_device.py --device cpu` locally. On an
independently authorized CUDA host, use `--device cuda`. The command fails
if CUDA is unavailable and never provisions resources. It uses 24 generated
windows and fixed initial weights, with dropout disabled and no parameter
updates. It compares float32 logits, binary cross entropy and all parameter
gradients with a float64 CPU reference at absolute tolerance 0.00002 and
relative tolerance 0.001. The JSON includes source and input hashes, runtime
versions, device details and the median of five warmed-up forward/backward
passes, excluding data transfer and comparison.

With PyTorch 2.8.0+cpu on one thread, maximum absolute differences were
5.18e-9 or less for logits, 8.06e-8 or less for loss and 6.57e-9 or less
for gradients. This checks numerical agreement on CPU only. CUDA execution,
training throughput and performance on human EEG remain separate evaluations.
