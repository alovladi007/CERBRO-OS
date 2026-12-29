# Screening for known pretraining exposure

Use this check before a frozen probe or transfer comparison. It compares
two private partitions, plus a pretraining inventory if available. Keep
training and validation together on the development side. The original
[Universal Brain Model review](UNIVERSAL-BRAIN-REVIEW.md) found plausible
overlap on three sources. No complete checkpoint-specific inventory was
available for this check, so exposure remains unresolved.

```sh
python scripts/check_exposure.py \
  --training "$DEVELOPMENT" "$DEVELOPMENT_PIN" \
  --evaluation "$HELD" "$HELD_PIN" \
  --pretraining "$PRETRAINING" "$PRETRAINING_PIN"
```

Omit the last option if the upstream inventory is unavailable. All files
must be kept in a private directory outside the repository. Never send
them to the preview. Use independently retained expected SHA-256 values.
A matching digest verifies the bytes against that expectation. It cannot
prove completeness, identity resolution, permission or provenance.

For larger sorted inventories and an exact checkpoint comparison,
use the [streaming operator](EXPOSURE-STREAM.md). Its categorical
output can be checked offline in Foundation model validation.

## Private manifest

Use a UTF-8 JSON object with exactly these fields.

| Field | Meaning |
| --- | --- |
| schema | `cerbro-exposure-v1` |
| namespace | 64 lowercase hex digits identifying a trusted linkage convention |
| role | `training`, `evaluation` or `pretraining` |
| coverage | `complete` or, only for pretraining, `partial` |
| records | Array with one object for each unique recording |

Each record has only `person` and `recording`, both 64 lowercase hex
digits. The first is an opaque person token from an approved private
linkage process. Use the same token for all nights, visits, re-recordings
and known aliases. Never use an unprotected hash of a participant name
or short identifier. The second is the SHA-256 of the original recording
bytes under the same file definition. Conversions of the same waveform
can change that value. Run the [signal duplicate check](DREYER-CUE-RESULTS.md)
where supported. Resolve aliases and different releases before use.

## Interpret the result

The report checks each development inventory against evaluation. It
contains categorical results only. Exit 2 indicates invalid input.
Exit 1 means an overlap was found or exposure is unresolved. Missing
pretraining data, incomplete coverage or incomparable person namespaces
cannot clear the check. Exit 0 means only that no collision was listed
in the supplied complete, comparable inventories. It does not authorize
model use or establish external validity. Shared stimulus schedules,
overlapping intervals, different encodings of a signal and unreliable
identity linkage still require independent checks.
