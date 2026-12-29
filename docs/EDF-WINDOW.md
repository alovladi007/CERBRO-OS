# Local EDF windows for decoder replay

[The range reader](../web/lib/edf-window.mjs) opens a local 16-bit EDF or continuous EDF+ recording and extracts selected native samples. Different signals in a file can have different rates or units. Each replay requires **one shared native rate and one shared nonempty unit**. There is no resampling, interpolation, unit conversion, channel averaging or joining across gaps.

The module calls only local `slice` and `arrayBuffer` operations and Web Crypto. It makes no requests and writes nothing to storage. Use a stable, locally selected browser File or Blob. A trusted local adapter must supply an accurate byte `size` and synchronous `slice(begin,end)` returning an object with the exact requested `size` and an `arrayBuffer()` method. Keep the file unchanged while using the handle.

## Read a selection

```js
import {inspectEdf,readEdfWindow} from './edf-window.mjs';
import {replayRecording} from './recording-replay.mjs';

const handle = await inspectEdf(file);
const input = await readEdfWindow(handle, {
  channels: ['Left','Right'],
  start: 975,
  count: 3000
});
input.candidate.version = 'second channel with a one-frame delay';
input.candidate.weights = [0,1];
input.candidate.delaySamples = 1;
const result = replayRecording(input);
```

Choose actual labels from `handle.channels`. The example assumes both channels exist with enough frames on the same clock. The frozen descriptor contains `format` (`EDF` or `EDF+C`), `durationSeconds`, `recordSeconds`, `records`, `layoutSha256` and a frozen list of channels. Each lists `name`, `unit`, `hz`, total native frame count `samples` and `samplesPerRecord`. The file stays associated with the original object in memory. A copied or serialized descriptor cannot be used to read a file.

`start` defaults to zero and `count` is required. Both are integers measured in frames of the selected rate. The interval includes the start frame and excludes `start + count`. For a 100 Hz signal the example reads frames 975 through 3,974 with timestamps from 9,750 through 39,740 ms. The corresponding playback interval ends at 39,750 ms. Ten-second records would span zero-based indices 0 through 3. A returned failure index is relative to the selected window. Add `start` for the original frame index. The replay timestamps already include the start offset.

The result supplies `channels` in the requested order, `unit`, `rows`, editable `baseline` and `candidate` configurations, and `tolerance` zero. Both initial decoders pass through the first chosen channel without delay. An unchanged comparison checks only self-consistency. Each row contains elapsed milliseconds followed by calibrated measurements, computed as follows.

```js
const hz = samplesPerRecord / recordSeconds;
const elapsedMs = 1000 * (start + rowIndex) / hz;
const scale = (physicalMax - physicalMin) / (digitalMax - digitalMin);
const value = physicalMin + (digital - digitalMin) * scale;
```

Calibration uses the signed little-endian 16-bit code and the original scale, including reversed physical polarity. No clipping is applied. A structurally readable file does not establish valid sensor calibration. Channel labels and units come from the file. Treat them as untrusted local data, display them as text and check them for identifiers before sharing any derived material. Signal rows can also be sensitive. The reader deliberately skips patient and recording descriptions, dates, clock times, transducer and filter descriptions. It returns no filename or annotation text.

## Timing coverage

The result also gives `format`, `hz`, `start`, `count`, inclusive zero-based `firstRecord` and `lastRecord`, `clockRecords` and `events`. All times are relative to the **first actual sample**, including when EDF+C starts at a fractional second. This origin differs from the legacy full-file reader’s EDF+ timestamp convention.

- Ordinary EDF has no independent record clock. Its timeline follows the record lengths, `clockRecords` is zero and `events` is empty.
- EDF+C requires exactly one `EDF Annotations` channel. The first record clock must start at an offset from zero up to but excluding one second. The reader checks that record, the immediately preceding record if present, and every intersected record, counting each once. Each clock must equal the first offset plus the record number times record duration. Decimal times are compared in integer nanoseconds. EDF+D, missing clocks and inconsistent checked clocks fail.
- Each nonempty timed annotation list contributes one `{onsetMs,durationMs}` when its onset lies in the requested interval. An omitted duration becomes `null`. Explicit zero remains zero. Multiple text fields with one onset contribute one timing. Ties are retained. Events are sorted by onset. The reader does not interpret or return text.
- **Only annotation blocks in checked records are inspected.** Earlier events extending into the window are excluded if their onset precedes it. An annotation stored elsewhere can be missed. Empty results cannot establish the absence of events. The reader cannot detect gaps outside the checked clocks or samples silently omitted before export.

## Bounds and unsupported inputs

| Limit | Accepted range |
| --- | --- |
| Signals | 1–256 distinct nonempty signal labels, plus one timing channel for EDF+C |
| Physical records | 1–99,999,999 complete records, at most 8 MiB each |
| Replay | 1–64 unique selected channels, 2–100,000 frames, at most 240,000 scalar measurements |
| Timing | 64 KiB per annotation block, 8 MiB total across checked blocks, at most 10,000 event lists before filtering |
| Payload reads | At most 4,096 ranges of up to 512 KiB and at most 32 MiB combined |

The version field must identify 16-bit EDF and the reserved format field must be blank or `EDF+C`. A declared record count of −1 is accepted only when the payload contains an integral number of complete records. Record durations are positive decimal seconds. Annotation times require signed decimal onsets, unsigned optional durations and at most nine decimal places. Numeric header and signal fields are ASCII with the single-byte micro sign also accepted in units. The reader rejects ambiguous labels, unsupported layouts and invalid calibration even on unselected signals. Unselected units may be blank.

The header layout is checked during inspection and again before each read. The payload reader combines nearby spans with gaps of at most 128 bytes. It streams bounded batches, including only the required timing blocks and channel samples in the output. A long sparse request may exceed the read budget even if it fits the frame limit. Choose a shorter interval or fewer channels. The reader never silently shortens a selection.

## What the digests establish

Both hashes use lowercase hexadecimal SHA-256. The `layoutSha256` value covers UTF-8 `JSON.stringify` of the ordered array `['edf-layout-v1', format, records, recordNanosecondsAsDecimalString, columns]`. In source order each signal contributes `[name, unit, samplesPerRecord, physicalMin, physicalMax, digitalMin, digitalMax]`. The timing channel contributes `['EDF Annotations', samplesPerRecord]`.

The `integrityScope` is always `edf-window-v1`. The `windowSha256` value covers the same encoding of this array.

```js
['edf-window-v1', layoutSha256, channels, start, count,
 firstClockNanosecondsAsDecimalStringOrNull, clockRecords, events, selectedCodesSha256]
```

The inner digest uses selected little-endian digital codes in frame-major order, then requested channel order. The first clock is null for ordinary EDF. The timing entries use their released numeric onset and duration in milliseconds. This fingerprint binds the original selection and layout. It does not cover other signal samples, identity fields, event text, unrelated records or decoder edits. **Never present it as a whole-file checksum.** Matching excerpts do not establish who produced a recording, consent, provenance or device performance. Use a separate trusted full-file digest when a study requires source authentication.

## Generated checks

Run `node --test --test-concurrency=1 tests/edf-window.test.mjs tests/edf.test.mjs`. The [new tests](../tests/edf-window.test.mjs) use generated signals and a virtual file over 4 GiB. They cover mixed-rate calibration, record boundaries, signed signals, the channel and value limits, fractional clocks, timing-only annotations, corrupt layouts, privacy exclusions, exact range access and fingerprint scope. They do not test a physical device.
