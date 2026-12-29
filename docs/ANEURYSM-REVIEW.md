# Aneurysm mask review

Open **Aneurysm mask review** at `#research-labs/aneurysm-review`.
This page compares two studies of the same public release. Neither
study requires selecting patient files or uploading scans.

## Read the three comparisons

1. The [original study](ANEURYSM-INDEX-RESULTS.md) could read none of
   the 198 masks under its fixed-header requirement. Consequently the
   overlap and volume estimates were withheld. The [separate follow-up](ANEURYSM-EXTENSIONS-RESULTS.md)
   preserved those exclusions in the original report, checked extension
   lengths in 151 candidates and retained 150 complete-record masks for
   the new analysis.
2. Choose **Primary group** or **Replication group** to compare how a
   deliberate one-index translation affects overlap. The two bars share
   the full 0 to 1 Dice scale. The interval chart uses a 0 to 0.20 range
   to show uncertainty in the average difference. Its endpoints come
   from resampling complete identifiers. The shift is synthetic.
3. Choose **Both registration steps** or an individual registration step
   to review observed return visits. The rank comparison uses ten
   identifiers from the same release. Its denominator stays fixed when
   you change the mask group. Only the combined test includes a
   permutation result. Rank similarity cannot confirm local alignment.

The source reports enclosing spheres and hand-drawn contours. Assignment
files failed to cover this version's exact visit keys, so the labeling
method is unknown. The masks and repeat visits cannot establish clinical
performance or agreement between independent readers. For a separate
analysis using your own approved inputs see [vascular review](VASCULAR-REVIEW.md).

## Inspect or export

Use Tab to reach each selector and arrow keys to change the selection.
Open **Both groups and numerical checks** and press Tab to focus the
scrollable comparison table. **Reset both comparisons** restores the
primary group and combined registration result.

**Export review JSON** includes both aggregates, current selections,
source links and checksums. To verify the exact published bytes, open
**Sources, sampling and verification** and download either original
report independently. The combined export serializes parsed JSON, so its
bytes differ from those of each frozen study.

The [verification module](../web/lib/aneurysm-review.mjs) checks both
report digests, the shared source and code digests, exclusion counts,
sampling floors, intervals, agreement differences and permutation counts.
It cannot recompute voxel comparisons from aggregates. Use the offline
replay instructions in the two study reports for those calculations.

```sh
node --test tests/aneurysm-review.test.mjs
python -B tests/aneurysm-review-browser.py
```

The route test uses Playwright and Chromium on loopback at desktop
and phone widths. It checks keyboard navigation, layout and exported
bytes without requesting any external assets.
