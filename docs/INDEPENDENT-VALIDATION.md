# Independent validation

Two things cannot be done from inside this project: an outside team confirming the results, and a
physical device being tested on a bench. **Neither has happened.** This page is what to hand to the
people who do them. Until a signed report exists, describe the results as "reproduced by the authors'
own code", never as independently validated.

## A. Outside laboratory

**Who qualifies.** A team with no authorship of this code, no financial interest in Cerebro OS, and its
own computer. Record any relationship in the report.

| Level | The team does | It shows |
| --- | --- | --- |
| 1. Rerun | Runs our scripts on their machine from raw public data | The numbers do not depend on our computer |
| 2. Rebuild | Writes its own analysis from the protocol documents, without reading our code | The numbers do not depend on our code |
| 3. Replicate | Applies the frozen protocol to people we never used | The finding generalises |

Levels 1 and 2 check the calculation. Only level 3 tests the scientific claim.

**Level 1 steps.** Check out the exact commit named in the report form, use Python 3.12 and
`scripts/requirements-transfer.txt`, and allow 4 GB of disk.

```sh
umask 077; export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
P="$HOME/cerebro-independent"; mkdir -p "$P"
python scripts/motor_resume.py "$P/motor" --workers 4
for group in motor position position-refits refits; do
  python scripts/replay_eeg.py "$group" "$P/motor" "$P/results"
done
```

Each report is compared with the published one to within 1e-12 and says "matches the reviewed
aggregate", or stops. A mismatch is a result: keep the files and report it.

**Rules agreed before starting.** Fix the commit, protocol, exclusions, primary outcome and tolerance in
writing, and date it. The team may publish whatever it finds. We may comment on a report but not edit it
or delay it. For level 3, confirm ethics approval and data-use terms first, and share no participant-level
data with us.

**Report form.** Team and conflicts of interest · commit · level · dates · hardware and software versions ·
data source and checksums · deviations from protocol · result for every pre-specified outcome, including
failures · conclusion in the team's own words · name and signature.

## B. EEG device on the bench

This is engineering characterisation with signal generators and phantoms. **Connect no person.** Testing on
people needs an ethics-approved protocol and an electrically safe, certified device, and is outside this page.
Use a qualified engineer and calibrated instruments; record their calibration dates.

Write the pass limits **before** measuring, from the device's own specification. The table gives the test and
what to report. It deliberately sets no limits, because the right ones depend on the device and its use.

| Test | Setup | Report, per channel |
| --- | --- | --- |
| Input noise | Inputs shorted to reference, 10 min | RMS and peak-to-peak µV in the stated band |
| Gain and linearity | Sine at 10 Hz, at least 5 amplitudes across the range | Slope, offset, largest residual |
| Frequency response | Fixed amplitude, at least 10 frequencies up to the band edge | Gain relative to 10 Hz, in dB |
| Common-mode rejection | Same mains-frequency signal on all inputs, balanced and with a known imbalance | Ratio in dB |
| Crosstalk | Drive one channel, short the others | Largest leakage in dB |
| Clock | Known pulse train, at least 1 h | Drift in parts per million, lost samples |
| Trigger timing | Pulse sent to trigger and signal inputs together, at least 1,000 events | Median, 95th percentile and worst delay |
| Head phantom | Known sources at known positions | Error against the source signal |

Repeat on at least three units and on two days, and report every unit. Save raw recordings with a SHA-256
checksum each. The **Multichannel replay**, **Device twin** and **Twin registry** pages can compare
recordings with their reference and bind the evidence to a device record. That software check does not
replace the measurement, and passing it is not a safety or regulatory approval.

**Bench report.** Device model, serial numbers and firmware · instruments and calibration dates · limits set in
advance and their source · every measurement, including failures · raw-file checksums · operator, reviewer, dates.
