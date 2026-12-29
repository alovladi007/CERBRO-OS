# Seizure event review

Open **Research laboratories → Review seizure events** at
`/app/#research-labs/event-review`. This is an offline comparison of event
times for research. It does not analyze waveforms, generate alarms, diagnose
seizures or support clinical decisions. The public summary audit and a
user-supplied detector evaluation are separate.

## Preparing a local evaluation

Freeze the detector, threshold, event aggregation, exclusions and coverage
rules before examining the held-out recordings. Keep the original protocol
and source manifest under access control. Record SHA-256 over their exact
bytes. Use a stable, pseudonymous person code across all sessions and
encounters. Reconcile repeat participants across collections independently.
All participants used in pretraining, development, threshold choice or
validation belong in the development list if known. Unknown exposure
precludes a verified independent evaluation.

Supply one UTF-8 JSON object, up to 4 MiB, with exactly the fields below.
Only the event-time arrays and de-identified study codes belong in the file.

| Field | Required value |
|---|---|
| schema | `cerbro-event-input-v1` |
| sourceSha256 | 64 lowercase hexadecimal characters identifying the source manifest |
| protocolSha256 | 64 lowercase hexadecimal characters identifying the frozen protocol |
| development | Nonempty array of unique person codes |
| heldOut | Nonempty array of unique person codes disjoint from development |
| recordings | One to 5,000 recording objects covering every declared held-out person |

Each recording has exactly these fields.

| Field | Required value |
|---|---|
| key | Unique pseudonymous recording key |
| person | Code from heldOut |
| seconds | Positive recording duration, up to seven days |
| coverage | Non-overlapping intervals with both reference review and alarm observation |
| events | Non-overlapping reference intervals |
| alarms | Predicted event intervals, including duplicate alarms |

Use 1–64 letters, digits, underscores or dashes per key. Person codes are
case insensitive. The scorer rejects CHB-MIT case numbers as person codes
because one participant returned in a separate case. The scorer cannot
verify a person's identity, detect a reused recording given another key or
recover undisclosed prior exposure.

Intervals are two-element arrays of start and end seconds relative to file
start, with up to six decimal places. Each interval includes its start and
excludes its end. Touching coverage intervals merge. Events or alarms
crossing a gap stop scoring. Account for missing monitoring explicitly.
Retain recordings without events and include empty arrays when appropriate.
A recording with no observed time may have empty coverage and no events or
alarms. The evaluation as a whole must have observed time. A combined
limit of 50,000 intervals bounds browser work.

## How to interpret the output

The scorer compares only intervals from the same recording. It walks
reference events in chronological order. Among unmatched alarms with
positive overlap, the one ending earliest wins, followed by earliest
onset and input order. Each event and alarm matches at most once. For
disjoint references this gives a maximum number of matches. If an
alternative matching uses the chosen alarm for a later event, the
alternative alarm for the current event starts before that later event
and ends at least as late as the chosen alarm. Exchanging them preserves
both matches. This rule does not minimize delay or require a minimum overlap.
An overly long alarm can match once and should be examined in the timeline.

- Event sensitivity divides matches by all reference events.
- Participant-mean sensitivity gives equal weight to each person with at
  least one reference event. People without events still contribute their
  monitored time and false alarms.
- Precision divides matches by all alarms. Unmatched duplicate alarms count
  as false alarms.
- False alarms per hour divides unmatched alarms by all monitored hours,
  including time within events. Recording gaps stay outside the denominator.
- Signed onset difference is the alarm start minus the matched event start
  in seconds. Negative differences mean earlier onsets. Median, extrema
  and early count describe matched events only. These values do not measure
  real-time alert delivery or prospective forecasting.
- Undefined ratios and latency summaries with no matches are null in JSON.

The browser computes SHA-256 over the exact local input bytes on localhost
or HTTPS. It copies the operator's protocol and source digests without
authenticating them. The aggregate export omits keys, event times and
per-record details. Keep small-group reports private pending disclosure
review. **Clear local review** removes the current selection and results.
The app does not save the input or score to the project or sync service.

## Public text audit

[Guttag J. CHB-MIT Scalp EEG Database v1.0.0](https://physionet.org/content/chbmit/1.0.0/),
PhysioNet, 2010. [DOI 10.13026/C2K01R](https://doi.org/10.13026/C2K01R).
This aggregate uses the public summary data under the
[Open Data Commons Attribution License v1.0](https://opendatacommons.org/licenses/by/1-0/).
Also see [Shoeb, MIT, 2009](https://hdl.handle.net/1721.1/54669) and
[Pollard et al., Nature Health, 2026](https://doi.org/10.1038/s44360-026-00096-z).

The audit read 193,336 bytes across the pinned release checksum file, two
recording lists and 24 summary files. It compared each file with the release
SHA-256 values. No EDF signals, binary annotations or participant profile
files were downloaded. The web app contains aggregate counts only.

| Quantity | Observed |
|---|---:|
| EDF paths in RECORDS and the checksum list | 686 |
| Recordings covered by summary entries | 676 |
| Records without a summary entry | 10 |
| Summary entries with no start or end clocks | 12 |
| Timed files | 664 |
| Cases with timed files / distinct people per source documentation | 23 / 22 |
| Sum of timed file spans | 3,461,900 s (961.64 h) |
| Event intervals in timed files | 182 |
| Event intervals in all summaries | 198 |
| Files with events in the summaries | 141 |
| Symmetric difference from the positive recording list | 2 files |
| Records with inconsistent ordinal numbers on event markers | 1 |

The release page's narrative file counts differ from the distributed lists.
The set of summary records with events agrees with the names of binary
annotation files in the checksum list. That is a filename check only.
The audit retained all published start/end pairs in source order and flagged
the ordinal discrepancy. It never imputed a missing file duration.
Summed file spans count each file independently and do not establish
unique continuous time or usable monitoring coverage. Resolve the
discrepancies against the binary annotations, file headers and coverage
before any detector benchmark. This audit supplies no detector metrics.

### Reproduce the aggregate

Use Python 3.12 with a private cache outside the source repository.
Only the first command attempts network access. It retrieves missing
allowlisted text files only, checks the pinned manifest, and refuses to
overwrite a conflicting local copy.

```sh
python scripts/chb_annotations.py "$CHB_ANNOTATIONS_DIR" --fetch
python scripts/chb_annotations.py "$CHB_ANNOTATIONS_DIR"
CHB_ANNOTATIONS_DIR="$CHB_ANNOTATIONS_DIR" python -m unittest discover -s tests -p test_chb_annotations.py
node --test tests/event-review.test.mjs
```

The optional cache-backed test compares the independently parsed records
with the exact aggregate shipped in the app. The interval tests compare
512 small alarm combinations against exhaustive one-to-one assignments.
