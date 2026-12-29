# When the donor and personal imagery classifiers disagree

**The equal blend resolved 145 of 265 conflicts correctly.** The donor alone got 148 right and the personal model got 117 right on those same cues. Blending improved on the one-run personal classifier and finished three correct cues behind the donor. Between **5 and 17 of 40** targets had a higher balanced accuracy with the blend than with either component, given just the published participant comparisons.

This is an exploratory audit of the [original calibration results](IMAGERY-CALIBRATION-RESULTS.md). The [calculation plan](IMAGERY-BLEND-PLAN.md) was written after those results were known. No recordings, individual estimates or prediction files were opened. The original mean, uncertainty intervals and claims remain unchanged.

## Which component did the blend follow?

The same 40 targets contributed 300 left and 300 right instructions from run 12. The donor model pooled runs 04 and 08 of 20 other people. Short personal calibration used run 04. A score of zero predicts right, including when the two scores cancel. When both decisions agree, their signed mean preserves the decision. On any disagreement one component must be right because there are just two labels. A correction by the blend over the personal model therefore means it followed a correct donor decision. A loss means it followed an incorrect donor decision. Reversing the comparator gives the personal choices. The released tables cannot tell how often scores cancelled exactly.

| True instruction | Both right | Both wrong | Followed donor, right | Followed donor, wrong | Followed personal, right | Followed personal, wrong |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Left | 101 | 67 | 32 | 17 | 40 | 43 |
| Right | 120 | 47 | 34 | 21 | 39 | 39 |
| Total | 221 | 114 | 66 | 38 | 79 | 82 |

The blend followed the donor on 104 conflicts and the personal model on 161. It gained 66 correct choices and lost 38 versus personal alone, a net gain of 28. Against donor alone it gained 79 and lost 82. That three-cue deficit came entirely from left instructions. Choosing the right component with perfect knowledge of each answer would yield 486 of 600 correct, leaving 114 shared mistakes. This unattainable reference illustrates the 120 disputed decisions still missed by the blend. It gives no rule for identifying them in advance.

## Checks on the same targets and cues

All hits below count **only conflicts within the indicated setting**. The conflicting cues can change across rows. Each row draws from the same 600 cues and should be read separately.

| Setting | Conflicts | Personal hits | Donor hits | Blend hits | Blend minus donor, left / right |
| --- | ---: | ---: | ---: | ---: | ---: |
| Central post-cue, one run | 265 | 117 | 148 | 145 | −3 / 0 |
| Central post-cue, two runs | 257 | 118 | 139 | 138 | −9 / +8 |
| Central pre-cue, one run | 293 | 136 | 157 | 149 | +2 / −10 |
| Anterior post-cue, one run | 275 | 144 | 131 | 132 | +27 / −26 |

The near-zero anterior difference hides opposing changes by side. That diagnostic cannot determine the origin of the signal or establish gaze. Pre-cue data can carry information about prior instructions. The counts pool cues. For example, two-run blending lost one correct cue overall versus donor alone while the original equal-person, equal-side difference was +0.02 percentage points. The two measures assign different weights.

## What the participant comparisons identify

For one-run post-cue EEG, the blend beat the personal method for 21 people, tied for eight and lost for 11. Against the donor the counts were 17, five and 18. These two comparisons alone allow **0 to 17** strict double wins. The third comparison shows that personal beat donor for only 12 people. Among the 17 for whom blend beat donor, anyone with personal at least as good as blend must also have personal beating donor. At most 12 can satisfy that condition. Hence at least **five** must have blend strictly above both.

The audit enumerates all feasible counts on the 13 possible three-method rankings including ties. It verifies both endpoints can occur under the three sign margins. Each column reports its own logical range. They are neither confidence intervals nor inferred individual outcomes. Other information, including the distribution of each person's recall magnitudes, could narrow these ranges.

| Setting | Strictly above both | At least as high as both | Strictly below both |
| --- | ---: | ---: | ---: |
| Central post-cue, one run | 5–17 | 11–22 | 0–11 |
| Central post-cue, two runs | 3–19 | 11–24 | 0–13 |
| Central pre-cue, one run | 1–18 | 10–21 | 0–11 |
| Anterior post-cue, one run | 0–12 | 4–20 | 3–19 |

The first row precludes a strict advantage over both for a majority. It does not identify which people benefit, nor whether a small or large number of cues changed for any one person.

### A descriptive sign check

Wins count people with a higher balanced accuracy on **all** their retained test cues. The last two columns show the fraction of independent fair sign sequences with at least the observed wins among non-ties. Each column uses its own number of non-ties.

| Setting | Wins / ties / losses vs personal | Wins / ties / losses vs donor | Fair signs vs personal | Fair signs vs donor |
| --- | ---: | ---: | ---: | ---: |
| Central post-cue, one run | 21 / 8 / 11 | 17 / 5 / 18 | 5.51% | 63.21% |
| Central post-cue, two runs | 20 / 7 / 13 | 19 / 5 / 16 | 14.81% | 36.79% |
| Central pre-cue, one run | 21 / 8 / 11 | 18 / 3 / 19 | 5.51% | 62.86% |
| Anterior post-cue, one run | 12 / 8 / 20 | 16 / 5 / 19 | 94.49% | 75.02% |

For example, 21 wins means 52.5% of all 40 targets and 65.6% of the 32 non-ties. The same counts appeared before the cue, even though the magnitudes differed. Direction and mean change answer different questions. All targets share one fitted donor classifier within a signal setting. Both personal calibration budgets use that same donor fit. There are no independent donor folds here. Even conditioning on the fixed donors, the summaries cannot verify independent equiprobable signs. The fair-sign fractions are descriptive arithmetic only. They cannot establish superiority, intent, physiology, a reliable choice for an individual or live device performance. No cue-level hypothesis tests were used.

## Reproduction

[The Python operator](../scripts/imagery_blend.py) checks the source digests and reads the published [JSON literal](../web/lib/imagery-calibration-evidence.mjs) without executing the module. It reconstructs all confusion rows and paired changes by side. The [tests](../tests/test_imagery_blend.py) include generated score controls, every possible two-person sign margin combination, all four-person ranking multisets, and rejection of input drift and duplicated comparisons. Two fresh processes produced the byte-identical [group report](IMAGERY-BLEND-RESULTS.json) with SHA-256 `e382f2ed5948e4b324223d7c26da9d157d7dcc8f6f358e250f1f5771b3e5cbf8`.

Run from the repository with Python 3.12 and its standard library.

```sh
python -I -B tests/test_imagery_blend.py
python -I -B scripts/imagery_blend.py | cmp - docs/IMAGERY-BLEND-RESULTS.json
```

Derived from Schalk G (2009), [EEG Motor Movement/Imagery Dataset 1.0.0](https://doi.org/10.13026/C28G6P), PhysioNet, ODC Attribution 1.0. See the [original source credit and limits](IMAGERY-CALIBRATION-PLAN.md).
