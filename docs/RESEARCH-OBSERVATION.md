# Observe a complete sleep review

Open **Overview → Replay and recovery → Observe a sleep review**. This
is a local procedure for an observer watching researchers use the
workspace. It measures a different question from the [team job
review](PILOT-MEASURES.md). Keep those denominators separate.

## Set up one round

Use the same installed release for the observer and both research
profiles. Choose **Practice** for a dry run. For an approved human
pilot, use **Research pilot** and follow the institution's consent,
access and retention procedures. Never treat a practice session or an
automated test as an independent researcher.

1. Before observations begin, choose 5–10 slots. Assign each researcher
   a distinct number. Retain the assignment and consent log separately.
2. Create and export one plan. Its commitment covers the fixed public
   sleep review, round identifier, purpose and number of slots.
   Reopen this exact file for later sessions. Creating a plan again
   starts a different round, even with identical settings.
3. Use a separate tab on the observer's device. Start the researcher on
   the project overview. Keep that tab and the observer tab separate.
   Keep the observer device awake. The page has no background tracking
   or automatic save. Reloading it loses unsaved work.
4. Read the task below to the researcher. Start the clock as the task
   is given. Do not provide a direct study link. Record every instance
   of help and leave the clock running during retries.

> Find Sleep Telemetry. Use full recordings with both EEG and EOG.
> For REM sleep, identify the most frequent disagreement. Export the
> review, then reopen it in a second browser profile. Export a second
> copy there and record your assessment in that profile.

## Observe each attempt

| Observer action | What to verify |
| --- | --- |
| Study found | The researcher opens **Review sleep results**. |
| Errors inspected | The researcher inspects the REM row and reports its most frequent error. Confirm the displayed count. The tool records observation of this step, without grading their answer. |
| Check first export | Choose the original downloaded JSON. The tool recomputes the published results and checks all 25 counts, the selected task and the exact export format. |
| Check second export | Observe a different browser profile load the first file successfully. Confirm the profile change, then choose the second profile’s new export. |
| Assessment saved | Check that the second profile reports a persisted decision. Either a match or an investigation request counts as recorded. |

Record a stop if a step remains incomplete. Preserve the first attempt,
including failed files. Correcting a rejected export keeps earlier
failures in the record. There is no need to include the name or contents
of the rejected file. A failed check can mean a different release,
settings, formatting, damaged data or an unreadable file. It alone
cannot identify a scientific discrepancy.

Download the session record before advancing. Keep the original files
private. If an observation cannot be retained or the clock was invalid,
leave the slot missing and explain it in the private log. An exported
plan and a finished record cannot restore a partially timed session.
The supported duration is one day per session with up to 250 actions.
The last action is reserved for stopping if the event limit is reached.

## Reconcile the pilot

Select the original plan and every exported session file for that
round, including stops. Each file is limited to 32 KiB. Check the
submitted set against the separate assignment log. Duplicate slots,
another plan, an edited record, extra fields, invalid event order and
mixed practice and pilot records block summarization. Missing slots
withhold both rates. The observer must still check that no original
attempt was replaced across tabs or separate visits.

- Completion counts saved assessments divided by planned slots.
- Unaided completion also requires no recorded help or file errors.
- Reopening counts the verified second export, including sessions that
  subsequently stopped before saving an assessment.
- Recovery is the elapsed time between the last file error and an
  accepted second export in the same session. Unresolved errors are
  counted separately.
- Each median reports its own number of measured sessions. Missing
  and stopped sessions can make observed times look shorter.
  Timings use the observer's monotonic clock and include the time
  needed to handle files. They are not direct measurements of reading
  time, attention or network performance.

The aggregate export omits individual event logs, slot numbers, round
identifiers and filenames. Review even these totals before disclosure.
Counts in small groups may identify people. Fingerprints allow an
operator to compare content. Neither a fingerprint nor two matching
exports proves reviewer identity, independence, different profiles
or absence of help. Review any discrepancies using the original
records before expanding a pilot.

## Automated checks

```sh
node --test tests/research-observation.test.mjs
python tests/research-observation-browser.py
```

The browser test makes real exports from the installed public counts
in separate browser contexts and runs an automated practice round.
It also tests a rejected file, a stopped slot and a duplicate. It
does not produce human pilot evidence.
