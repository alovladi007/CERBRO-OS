# How long did it take to launch the next EEG training block?

On December 29, 2026 the fifth development fold finished 20 selected fits
and ten pairs after 17 launches on one shared Linux host. From the first
training launch to the last reported exit, 8,054 seconds passed. This
study measures one observed fold. It provides no production reliability
estimate or commitment about future wait times.

Open **Overview → Replay and recovery → How long did training take to
restart?** Select a boundary and a wait in minutes. For example, the
supervisor launched five of eight replacements within two minutes of a
forced exit and seven within five minutes. The options are exploratory.
No service objective was set.

| Boundary used as time zero | Events | Shortest gap | Median gap | Longest gap | Epochs retained in those attempts |
| --- | ---: | ---: | ---: | ---: | ---: |
| Forced exit reported by the supervisor | 8 | 70 s | 102 s | 1,937 s | 208 |
| Supervisor requested a resource stop | 2 | 224 s | 263.5 s | 303 s | 12 |
| Normal end of a scheduled block | 6 | 20 s | 73 s | 119 s | 531 |
| Last block completed the fold | 1 | — | — | — | 49 |

The largest observed delay was 32 minutes 17 seconds. It occurred
after the sixth launch, which retained 34 additional epochs. A single
gap accounts for 1,937 of the 2,766 seconds between the eight observed
forced exits and the corresponding replacement launches. The arithmetic
median above averages the two central values. The source clock resolves
whole seconds. The two resource stops have no exact observed exit time,
so their durations begin at the earlier request. They are reported
separately. A negative process status of 9 in magnitude records a
SIGKILL. It cannot establish what caused a termination.

## Reconstruct the observations

The [relative clock record](EEG-RESUME-TIMES.json) covers all 17
launches in the fold. It removes process identities, clock dates and
absolute times. The supervisor logged launches and exits at second
resolution. For each attempt, subtract the first launch time from the
observed timestamps. Use the recorded stop request for the first and
third attempts. Compute the gap to the very next launch, including
waiting for the selected CPU, the memory checks, scheduling and
checkpoint verification. It ends before child startup is complete.
Do not interpret it as time to produce a new epoch or prediction.

- For each clean block, compare the exact standard output with the
  matching saved timing record. Require the previous state to match
  the last check and the epoch count to increase by the recorded amount.
- After a forced exit or requested stop, require a successful read-only
  invocation of the [same training operator](EEG-DEVELOPMENT-REBUILD.md).
  Require no training during that invocation and the same initial
  and final verified counts. This checkpoint check lies within the gap.
  Its time is already included in that interval.
- At every boundary, count 40 epochs per selected fit plus the active
  checkpoint. Subtract the previous verified count, starting at zero.
  A zero increase is a measured result. The first and fifth attempts
  retained no additional epochs.
- Compare the seven clean-block receipts with the [separate paused
  inventory](EEG-REBUILD-RESTORE-PROGRESS.json). They cover 580 epochs,
  2,320.435 seconds of CPU and 2,597.177 seconds of measured block time.
  The largest recorded process peak was 488,728 KiB. The other 220
  epochs survive in the checkpoint history without complete measures of
  training CPU or block time. The gaps and the supervisor's observed
  attempt durations partition the 8,054 seconds. The operator's timing
  boundaries are different. Do not add these clocks.

The [installed checker](../web/lib/encoder-restart-clock.mjs) verifies
the public file's SHA-256, checks the 17 boundaries against the
development plan and reconstructs the counts. It excludes the terminal
block from every restart denominator. The [tests](../tests/encoder-restart-clock.test.mjs)
compare the resulting totals with the earlier inventory. The browser
export always covers all 17 attempts, even when a filter is active.

```sh
sha256sum docs/EEG-RESUME-TIMES.json
node --test tests/encoder-restart-clock.test.mjs tests/encoder-progress.test.mjs
```

Expected SHA-256 is
`1c9c6bb2429884eabdbf6c30b8485a17442a3b4f2e0761dc66c4f446801e9f4b`.
These comparisons check released records. Independent re-observation
requires a live supervisor, the protected workspace and the original
run logs. The durations say nothing about subject outcomes, monetary
cost or successful replay on a separate machine.
