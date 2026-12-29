# Qualifying selected local research inputs

Use [the private runner](../scripts/private_qualification.py) to execute
specific Python checks that [routine CI](CI-QUALIFICATION.md) skips.
This is an operator action on a trusted Linux machine. The command has
no download, hosted-run, browser, training or approval mode. A passing
check says that a particular local comparison passed. It does not grant
permission to use data or establish clinical validity.

The [source manifest](QUALIFICATION-SOURCES.json) maps the local
revisions below to combined GitHub releases. Follow the
[offline comparison](QUALIFICATION-SNAPSHOTS.md) to verify each
selection without any study data.

## Expanded replay of 27 methods

On December 29, all 27 input-dependent Python checks at
[the observation build](https://github.com/alovladi007/CERBRO-OS/commit/f8bf763c128a2e4418fa42a095ffd7201ba23456)
passed on one serial invocation. There were zero skips and zero
failures. The [aggregate report](PRIVATE-QUALIFICATION-27.json)
records 277.541 seconds and 261,896 KiB peak. All 1,321 tracked
files matched tree `52b63c8a4fdb15e3e0450ae60e1b783463c4c1c8` before
and after the run. This check covered real local inputs. It did not
exercise every browser flow or repeat every original acquisition.

The [ordered selection](PRIVATE-SELECTION-27.json) kept the exact 25
earlier suite files, methods and runtime assignments. The runner and
discovery code changed to support the expanded set. New tests covered
the [fMRI donor comparison](STATE-DONORS-RESULTS.md) and
[sleep context analysis](SLEEP-CONTEXT-BUDGET-RESULTS.md).
The [29-file manifest](QUALIFICATION-SOURCES-27.json) records the
expanded invocation separately. Its selection commitment is
`7e304cfd563b292baf50db831be9f44b50679c4f162c814dc0fe49dff5d9dc27`.
The byte digest of the report is
`b47c0814153d9ac2fea4068ee98515ecdd034900ead10b383c31152aa8427253`.

The previous CAMRI failure remains in the comparison below. A later
pass cannot identify why that attempt failed or clear the study's
processing hold.

## Combined replay of 25 methods

On December 29 the same [ordered selection](PRIVATE-SELECTION-25.json)
ran twice at [5617723](https://github.com/alovladi007/CERBRO-OS/commit/561772360bfacf2a9807d8a9be2663c77e2d522f).
All 1,253 tracked files were checked against tree
`69cb33f2c910531eef0021c4678ce65232727a1e` before and after the
successful retry. The [separate manifest](QUALIFICATION-SOURCES-25.json)
covers the runner, discovery code and 25 selected suites.

| Attempt | Passed | Failed | Skipped | Elapsed seconds | Peak KiB |
| --- | ---: | ---: | ---: | ---: | ---: |
| [First](PRIVATE-QUALIFICATION-25-FIRST.json) | 24 | 1 | 0 | 291.726 | 235,068 |
| [Full retry](PRIVATE-QUALIFICATION-25.json) | 25 | 0 | 0 | 376.520 | 256,588 |

The first CAMRI validation failed. An isolated replay with the same
validator and source matched the recorded scientific fields, including
644 warnings and zero errors. The repeat of the entire selection also
passed. The failure remains unexplained. CAMRI processing remains on
hold. Treat both attempts as observations from one machine. Several
tests share source data. The number of checks counts neither
independent studies nor participants. No rates combine these attempts
with the earlier smaller selections or subsequent additions.

Both reports commit to selection
`bbbc7047aedec5c426afec2376dcb23420eb5a17c778025906786e0a5ff7fe19`.
The [pilot review](PILOT-MEASURES.md) reproduces both attempts and
includes the first failed row. Its build pins the exact public reports.
No raw logs, participant records, input paths or credentials are bundled.

## First selection of 17 methods

On December 29, 2026 **17 of 17 selected methods passed**, with zero
skips and zero failures, in a single serial run on local inputs. The
[reviewed output](PRIVATE-QUALIFICATION-17.json) contains only public
suite and runtime names, verdicts, timing and memory measurements.
Its SHA-256 is
`2b7a319d58a694b2a208d73de48ad137fb1010a57e934e0f02d2261f781bd830`.

| Runtime | Methods passed | Sum of method times in seconds | Peak KiB |
| --- | ---: | ---: | ---: |
| Regression | 7 | 219.382 | 259,884 |
| Encoder | 10 | 125.484 | 177,308 |

The total elapsed time measured by the runner was 344.875 seconds.
The sum of individually rounded measurements was 344.866 seconds.
The EPI water phantom, aneurysm extension and connectome contrasts
accounted for 274.673 seconds of those method times. This is a timing
observation under one host's workload. The trials share inputs and
include metadata-only checks. They are neither 17 independent cohorts
nor a complete verification of every source recording.

The run used the private runner at local commit `50c32a8e9e68d9834d5f811929822aad19637d85`
with SHA-256 `7f8af42f7efbf26a10d427010aa11ecb605ef0ce2f6ded2ef732efc91b9e3309`
and the discovery code at local commit `eb9d270a52252a0ec2c56e361bf702d9460e8928`
with SHA-256 `428ddd5cc6d58ec5013943a831bb312cf6a0ba562cd481ec0ce6c7bac03ac69c`.
The output identifies this selection by suite. It does not contain
private paths, dataset hashes or a snapshot of the entire working
tree. The runner checks each selected test file during execution.
The [GitHub revision containing the report](https://github.com/alovladi007/CERBRO-OS/commit/1838748aa98205268cb2b267272062dc2636ee05)
contains both script versions. Its 17 suite files match the local
report revision. This later file comparison cannot recover a selection
commitment at the time of the run.
The [public evidence checks](../tests/test_operator_evidence.py)
verify the retained bytes and totals without accessing the sources.
Later additions to the inventory need separate qualification.

To repeat the original selection with approved local inputs, export
only the eleven input values named in this command. Inspect `--list`
first and check that each listed suite still has one gated method.

```sh
python3 -I -B scripts/private_qualification.py \
  --regression-python "$REGRESSION_PYTHON" --encoder-python "$ENCODER_PYTHON" \
  --suite test_aneurysm_index --suite test_aneurysm_extensions \
  --suite test_brainvision_audit --suite test_brainvision_order --suite test_brainvision_snapshot \
  --suite test_chb_annotations --suite test_chb_enrichment --suite test_chb_extension \
  --suite test_chb_signal --suite test_chb_signal_release --suite test_connectome_contrasts \
  --suite test_epi_water_phantom --suite test_neonatal_agreement --suite test_pediatric_coverage \
  --suite test_phantom_shift --suite test_second_candidate --suite test_state_replay \
  --input CEREBRO_ANEURYSM_CACHE --input CEREBRO_EPI_WATER_CACHE \
  --input DS004148_METADATA --input DS004148_ORDER_METADATA --input DS007558_METADATA \
  --input CHB_ANNOTATIONS_DIR --input CHB_SIGNAL_DIR --input CEREBRO_NEONATAL_CACHE \
  --input CEREBRO_CONTRAST_CACHE --input PHANTOM_SHIFT_KIT --input STATE_REPLAY_DIR
```

## Separate selection of three methods

A later December 29, 2026 [three-method run](PRIVATE-QUALIFICATION-3.json)
passed all three checks with no skips or failures. The reviewed
[selection](PRIVATE-SELECTION-3.json) and report agree on SHA-256
`68d0e4feacaa74d57a198da148bfa17593fb3fd290e51b51945a19a6655f93a1`.
The report itself has SHA-256
`603f532e6152200ea39a09e5e150985097f26403162017571e38e02b6fb2d6ab`.
The public runner, discovery and test hashes match local commit
`adc9b86eadce26f3c2ba66682d5fcf77a87653e1` and the
[combined GitHub revision](https://github.com/alovladi007/CERBRO-OS/commit/cf1747117ded039a35c5497a7b99550caefd6190).

| Local replay | What the pass preserves | Seconds | Peak KiB |
| --- | --- | ---: | ---: |
| [IvyGAP](IVYGAP-AGREEMENT-RESULTS.md) | Original whole-tumor rejection and eligible region estimates | 1.081 | 45,056 |
| [Dallas](DALLAS-FORECAST-AMENDMENT.md) | Amended source rules for the two disjoint forecasts | 7.371 | 56,872 |
| [CAMRI](CAMRI-VALIDATION.md) | One negative control, two full validations, all warnings and the version mismatch | 16.112 | 242,376 |

Total wall time was 24.564 seconds. CAMRI includes the integrity checks
and all subprocesses. These are three additional comparisons, separate
from the earlier run of 17. The two commands used different runner
revisions. There is no single combined pass for a frozen release.
To inspect the second selection, use the command below in the reviewed
checkout. Later additions can change the selection digest.

```sh
python3 -I -B scripts/private_qualification.py --preview \
  --suite test_ivygap_agreement --suite test_dallas_forecast --suite test_camri_validation \
  --input CEREBRO_IVYGAP_ZIP --input CEREBRO_DALLAS_CACHE \
  --input CEREBRO_CAMRI_DIR --input CEREBRO_CAMRI_DENO
```

## Separate selection of two methods

On December 29, 2026 a third [serial run](PRIVATE-QUALIFICATION-2.json)
passed both selected methods with no failures or skips. The report
SHA-256 is
`9294e789f58b909dcaf769cf019b6d34f750ee8c27cfdbef97c4d4806732f551`.
The [reviewed selection](PRIVATE-SELECTION-2.json) and report agree
on SHA-256
`c8519c5a8b11f26799fdc24f6b247fd399dcdf2e0f107ab41a94f13d0dd6d4a1`.
The public runner, discovery and both test files match local commit
`e60f83499935966baf59e0e03fee9103dc0d2c53` and the
[combined GitHub revision](https://github.com/alovladi007/CERBRO-OS/commit/719fe6ab422507999f681968691d11626622059c).

| Local replay | What was checked | Seconds | Peak KiB |
| --- | --- | ---: | ---: |
| [Phantom stability](EPI-STABILITY-RESULTS.md) | Recomputed temporal stability from the original water phantom acquisition | 21.833 | 168,412 |
| [Cork](CORK-CONTINUITY-RESULTS.md) | Replayed estimates and bootstrap from private hourly summaries | 2.644 | 50,680 |

Total wall time was 24.477 seconds. The Cork check did not repeat
waveform extraction. The three recorded runs used different revisions
and selections. They cannot establish a single run of all 22 methods
on a fixed checkout. To inspect the third selection in its reviewed
checkout, use the following command.

```sh
python3 -I -B scripts/private_qualification.py --preview \
  --suite test_fmri_stability --suite test_cork_continuity \
  --input CEREBRO_EPI_WATER_CACHE --input CEREBRO_CORK_SUMMARIES
```

## Follow-up and interval replays

The fourth [operator report](PRIVATE-QUALIFICATION-FOLLOWUPS.json) on December 29, 2026
replayed the [complete-case Dallas analysis](DALLAS-COMPLETE-CASE-RESULTS.md)
in 19.600 seconds and the [neonatal interval analysis](NEONATAL-INTERVAL-RESULTS.md)
in 9.521 seconds. Both passed without skips. Peak memory was 64,724 KiB.
The [selection](PRIVATE-SELECTION-FOLLOWUPS.json) agrees with the two test files,
runner and discovery code at [11e5779](https://github.com/alovladi007/CERBRO-OS/commit/11e57790d7db917c3b0b80608a7c07319777afd9).
Report SHA-256 is
`bccdf3206e6a07658f864cf805858139213fd1893548054364c93011c421e1b3`.

The neonatal check repeats the analytical pass on a separate copy of
the four original files after digest verification. The study-specific
command independently checked two fresh processes. These checks use
the same datasets and do not supply independent cohort validation.
The four reports cover 24 selected methods across different revisions.

```sh
python3 -I -B scripts/private_qualification.py --preview \
  --suite test_dallas_complete_case --suite test_neonatal_intervals_replay \
  --input CEREBRO_DALLAS_CACHE --input CEREBRO_NEONATAL_CACHE
```

## Choose the checks

```sh
python3 -I -B scripts/private_qualification.py --list
```

Listing inspects the test declarations. It does not import studies or
look for any inputs. The list shows each module name, exact unittest
method, required variable names, runtime profile and whether Node is
needed. Each row also gives the test file hash and a `selectionSha256`
for **all** optional methods in that one suite. Only the optional
Python methods identified by
[discovery](../scripts/qualification.py) are eligible. A new gate needs
a reviewed runtime assignment.

Name each suite with `--suite` and each required variable name with
`--input`. Repeating a suite or input, omitting a required variable
name, providing a path as an input name or adding an unrelated name
fails selection. There is no implicit selection from the environment.
A suite runs only its discovered optional methods. No ordinary test
from that module runs as a side effect of suite selection.

Set the approved values in the operator's environment, using canonical
absolute paths outside the checkout. Supply directories except for the
original phantom ZIP, the IvyGAP ZIP, the CAMRI Deno executable and
the Cork hourly summaries JSON.
Preserve the source-specific permissions and
layout required by the original study. Use only approved immutable
copies and the checks appropriate to those copies. The tool does not
acquire missing data, infer eligibility or replace the study's checks.

| Named inputs | Suites | Runtime |
| --- | --- | --- |
| `CEREBRO_ANEURYSM_CACHE` | `test_aneurysm_index`, `test_aneurysm_extensions` | Regression and Node |
| `CEREBRO_EPI_WATER_CACHE` | `test_epi_water_phantom`, `test_fmri_stability` | Regression |
| `DS004148_METADATA` | `test_brainvision_audit`, `test_brainvision_snapshot` | Regression and local Git |
| `DS004148_ORDER_METADATA` | `test_brainvision_order` | Regression and local Git, both tags |
| `DS007558_METADATA` | `test_second_candidate` | Regression and local Git |
| `CHB_ANNOTATIONS_DIR` | `test_chb_annotations`, `test_chb_enrichment`, `test_chb_signal`, `test_pediatric_coverage` | Encoder |
| `CHB_ANNOTATIONS_DIR` and `CHB_SIGNAL_DIR` | `test_chb_extension`, `test_chb_signal_release` | Encoder and Node |
| `CEREBRO_NEONATAL_CACHE` | `test_neonatal_agreement`, `test_neonatal_intervals_replay` | Encoder, interval input directory outside every Git tree |
| `CEREBRO_SLEEP_CACHE` | `test_sleep_context_budget` | Encoder, private parent of both `cassette/` and `telemetry/`. Added after the combined replay. |
| `CEREBRO_CORK_SUMMARIES` | `test_cork_continuity` | Encoder, one private hourly summaries JSON file |
| `CEREBRO_IVYGAP_ZIP` | `test_ivygap_agreement` | Encoder, one private SRI ZIP file |
| `CEREBRO_DALLAS_CACHE` | `test_dallas_forecast`, `test_dallas_complete_case` | Regression, private directory |
| `CEREBRO_CAMRI_DIR` and `CEREBRO_CAMRI_DENO` | `test_camri_validation` | Regression, cached validation directory and pinned Deno executable |
| `CEREBRO_CONTRAST_CACHE` | `test_connectome_contrasts` | Encoder |
| `PHANTOM_SHIFT_KIT` | `test_phantom_shift` | Encoder |
| `STATE_REPLAY_DIR` | `test_state_replay` | Encoder |

The pediatric comparison also requires the original `SUBJECT-INFO`
metadata. Its conditional skip is a failed qualification if requested.
The [temporal stability study](EPI-STABILITY-RESULTS.md) reuses the
original water phantom acquisition. Select its suite separately even
when the same approved cache is already supplied. The first run of 17
predates this follow-up.
The [Cork comparison](CORK-CONTINUITY-RESULTS.md) verifies the derived
hourly summaries and replays the estimates and bootstrap. Waveform
extraction and download stay outside this check.
The CHB extension test checks the previously verified subset against
the extension's missing-data bounds. Passing it cannot establish a
complete 473-recording analysis. Git metadata tests cover their pinned
inventories only. They cannot establish signal availability.
The [IvyGAP amendment](IVYGAP-AGREEMENT-AMENDMENT.md) requires
reproducing the whole-tumor integrity failures. Passing the comparison
preserves those exclusions and authorizes no whole-tumor estimate.
Use only the amended [Dallas source definition](DALLAS-FORECAST-AMENDMENT.md).
The [CAMRI validation](CAMRI-VALIDATION-PLAN.md) requires its own
wheel, Git metadata, public mouse MRI files and exact Deno binary.
It tests one BIDS release under current rules without authorizing
processing. Neither input gate invokes an acquisition script.

## Pin a selection before opening inputs

Use `--preview` with the exact suites and input names. Neither
interpreter paths nor exported input values are needed for this step.

```sh
python3 -I -B scripts/private_qualification.py --preview \
  --suite test_epi_water_phantom --suite test_state_replay \
  --input CEREBRO_EPI_WATER_CACHE --input STATE_REPLAY_DIR
```

Review the returned `selection` object. Save its `selectionSha256`
separately. Supply that approved value as
`--expect-selection "$REVIEWED_SELECTION"` when running the same
command without `--preview` and with the required interpreters. A
mismatch exits 2 before input lookup. Generating a fresh digest
automatically at launch would omit the independent review step.

The digest is SHA-256 of the ASCII JSON encoding of `selection`, with
sorted keys, no spaces and no trailing newline. It binds the runner,
discovery script, ordered methods, test file hashes, exact input
variable names, runtime routes and Node flags. Input names within a
method are sorted. Suite order matters. A change to either runner
script, an edited test or another method added to a selected suite
requires review. Children recheck their part of this commitment before
importing a test and after execution. Run reports include the combined
digest even when the optional `--expect-selection` check is omitted.

This commitment covers public code and selection only. It contains no
input paths or values. It cannot prove the identity of an operator,
protect against untrusted code, pin all transitive imports or identify
the research data. Preserve the approved checkout and each study's own
input commitments separately. The original 17-method report predates
the selection digest.

## Match the study environment

Set `REGRESSION_PYTHON` and `ENCODER_PYTHON` to the relevant trusted
interpreters. Supplying a profile requires its interpreter path.
Keep the environment entry point for a virtual environment. Resolving
a Python symlink to the underlying base executable can lose the
installed packages.

| Profile | CPython | NumPy | SciPy | NiBabel |
| --- | --- | --- | --- | --- |
| Regression | 3.12.16 | 2.2.6 | 1.15.3 | 5.3.2 |
| Encoder | 3.12.16 | 2.3.5 | 1.17.0 | 5.3.2 |

These profiles identify the two installed release stacks. Individual
checks may use only part of a stack. The encoder profile also serves
numerical studies with no model training. A method needing Node
checks v24.24.0 from the trusted search path. Supply `--node` with
an absolute path to the `node` executable to override its location.
Local Git must be available in the system executable directories for
the metadata checks.

With approved CHB text and the original private receipt directory
already exported, request only the two receipt-based comparisons.

```sh
python3 -I -B scripts/private_qualification.py \
  --encoder-python "$ENCODER_PYTHON" \
  --suite test_chb_signal_release --suite test_chb_extension \
  --input CHB_ANNOTATIONS_DIR --input CHB_SIGNAL_DIR
```

To check two studies that require different numerical stacks, export
their approved paths and supply both interpreters.

```sh
python3 -I -B scripts/private_qualification.py \
  --regression-python "$REGRESSION_PYTHON" --encoder-python "$ENCODER_PYTHON" \
  --suite test_epi_water_phantom --suite test_state_replay \
  --input CEREBRO_EPI_WATER_CACHE --input STATE_REPLAY_DIR
```

## Execution and interpretation

The runner launches one method at a time in a fresh isolated interpreter.
Each child uses one CPU from the available affinity mask, one numerical
thread, private scratch storage, a temporary home, no bytecode writes and
no core dumps. The environment contains only the current method's named
inputs and a small set of execution controls. Other inputs, proxy
settings, credentials, Python package search paths and Node runtime
options are not forwarded.

The child checks the test file digest before and after execution. A
Python audit hook denies outbound socket operations and limits child
commands to approved local utility patterns. Local Git reads disable
protocol access. The hook cannot sandbox native libraries, executable
files or their subprocesses. Keep the trusted checkout and reviewed
inputs on a host with external network access disabled.

Each method has a 1,200-second wall limit. `--timeout` can set 1 to
3,600 seconds per method. A timeout stops the isolated process group.
Elapsed milliseconds use a monotonic clock and include process launch,
runtime checks and cleanup. Peak KiB comes from Linux `wait4` if
available. The reported peak is the maximum observed across methods,
never the sum of concurrent memory use.

The command discards child output and receives only a fixed verdict
code through a dedicated pipe. An early successful process exit with
no verdict fails. The JSON gives selected, passed, skipped and failed
counts, a breakdown by outcome, timings and RSS. Per-method entries
include public test module and runtime names. They omit paths, input
values, exception messages and test data. Keep even these summaries
private pending review.

| Exit | Meaning |
| --- | --- |
| 0 | Listing succeeded, or every selected method actually ran and passed |
| 1 | One or more methods skipped, failed, timed out or could not run |
| 2 | Discovery, arguments or suite selection failed |
| 130 | The operator interrupted the run |

Resolve missing inputs or runtime mismatches before repeating. A test
error can reflect a source, integrity or numerical issue. Investigate
through the original study's authorized private procedure. Never paste
raw test output or individual records into public logs.

## Generated checks

Run [the fixture suite](../tests/test_private_qualification.py) with
each interpreter in turn.

```sh
"$REGRESSION_PYTHON" -B -m unittest discover -s tests -p test_private_qualification.py
"$ENCODER_PYTHON" -B -m unittest discover -s tests -p test_private_qualification.py
```

Both release profiles passed the generated checks locally. The fixtures
exercise exact input selection, isolated imports, sibling scripts,
subprocesses bound to the selected Python, timeout, skip handling,
unexpected exits and redaction. A separate generated two-profile run
checked scientific-package imports and Node 24.24.0. Eight deliberately
empty input fixtures produced seven test errors and one skip. The
command exited 1 with no false pass. These are runner checks. They
supply no evidence about the contents of a real private cache.
