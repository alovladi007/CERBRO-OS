# Inspect two decoders on the same local recording

Open **Engineering → Multichannel replay**. Choose **Try a generated channel swap** for a five-frame control, or open an authorized EDF, continuous EDF+ or private replay JSON file. The generated example fails on frames 3 and 4. Copy the reference weights and delay and rerun it to check the unchanged path. Its synthetic measurements say nothing about an instrument.

## Choose the input

Select one rate and unit in an [EDF recording](EDF-WINDOW.md), choose signals and set the zero-based first frame offset and frame count. An offset of 975 at 100 Hz starts at 9.75 seconds from the first actual sample. A 3,000-frame window stops before 39.75 seconds. EDF files store channels within each record, so the byte range used for a channel can change at every record boundary. No uniform sampling clock is imposed on all the channels in the file.

The reader checks the original layout and identities of the selected signals during the window read. Inspect the two SHA-256 values separately. Neither covers the complete recording. EDF+ event navigation uses onset timing from the inspected lists. An event can be absent if its timing list is outside the records read. An annotation's free text is never displayed. The method does not reconstruct an interrupted clock.

## Inspect the comparison

1. Set each version, weight, delay and tolerance. A delay of one **frame** reads the preceding sample, even for irregularly spaced JSON timestamps. Keep units consistent. Weights are dimensionless. For an imported EDF both outputs initially select the first chosen signal. Equal configurations provide an identity control.
2. Run the comparison. Both decoders are evaluated at every shared frame after the longer delay. The error trace is the candidate minus the reference. Equality at the absolute tolerance passes. Each consecutive series of failed frames is one interval regardless of its length. A gap in supplied timestamps is not filled. Missing observations can affect the physical interpretation of an interval.
3. Use **Largest difference**, the previous and next failed interval controls, the list of all intervals, or the frame slider. Each interval opens at its first peak. Use the arrow keys for a single frame and Home or End to reach the limits. Charts show consecutive frames around the selection, with at most 1,024 samples per displayed line. The peak and failure counts use all compared frames. Inspect the two contributing source frames under **Weights and source frames**. An EDF+ onset between samples takes you to the following eligible sample. Timing has no role in the failure rule.
4. If a setting or range changes, run again. Save a private evidence file only if permitted to store the original input. Reopen that file to recompute the input fingerprint and every result field using the original replay format. The active editor, JSON import, evidence verification and the generated control use the same scorer.

## What stays local

The project history stores counts, errors and input and result fingerprints. It omits channel labels, decoder version text, timing arrays, individual failure locations and raw rows. The full JSON evidence download includes the input and any extra fields provided by an imported file, plus the result with failure intervals. Keep it private. The maximum import and export size is 32 MiB. A matching result cannot authenticate who made the recording or confirm the cause of a difference. Reopening an interval from supplied JSON cannot verify a file that was never selected.

**Clear recording** forgets the current local selection and result. Previously saved summaries and downloaded files remain. Browser and operating system caches are outside this action. Research use only. This playback does not connect to instruments or make a clinical determination.

The [paired decoder protocol](EDF-DECODER-PLAN.md) and its [independent operator](EDF-DECODER.md) cover a specific engineering check using existing authorized recordings. They do not turn a simulated change into a measured amplifier fault.
