// Exact group receipt with the original JSON escapes and final line feed.
export const corkHourChoiceText = String.raw`{
  "allChoicesPositive": true,
  "archiveSha256": "6e92f7436bbca9a203a8d8c30e207fd210c3ee19a43374688ac49b08e0d8949f",
  "codeSha256": "d25a65febd052469a78a8103f138f7d0dfd7a06bb92feaa8ddf8920dc5512759",
  "coverage": {
    "hours": 169,
    "minutes": 10075,
    "people": 53
  },
  "descriptor": "10.1038/s41597-023-02002-8",
  "doi": "10.5281/zenodo.7477575",
  "license": "CC BY 4.0",
  "limits": "Previously studied excerpts at one unit. The choice range is conditional on these hours. No independent replication, causal, physiological or clinical inference.",
  "method": {
    "bootstrap": {
      "draws": 10000,
      "method": "linear percentile",
      "seed": 53170,
      "unit": "paired infant"
    },
    "contrast": "Grades 2\u20133 minus grade 1, adjacent quiet pairs per minute",
    "control": "Original single within-minute shuffle on the same complete hours",
    "reference": "Independent uniform choices within each side and infant",
    "selection": "One complete hour per side per infant, equal infant weights"
  },
  "observed": {
    "choice95": [
      0.9177083333333333,
      1.2895833333333333
    ],
    "lower": {
      "bootstrap95": [
        0.38122395833333333,
        1.239609375
      ],
      "value": 0.7989583333333333
    },
    "nonpositiveProbability": "0%",
    "uniform": {
      "bootstrap95": [
        0.6884483506944444,
        1.4982790798611112
      ],
      "value": 1.0944444444444446
    },
    "upper": {
      "bootstrap95": [
        0.979140625,
        1.8875
      ],
      "value": 1.434375
    }
  },
  "pairedPeople": 16,
  "parentEvidenceSha256": "ddab8130afe89cbfeb93e888630399814c8b9c4133fe44aeb9f4aa2177ff07a1",
  "parentProtocol": "ceee196c4114fc428c4ba659b040aa814b557955",
  "planSha256": "9484ff54b9c04561f29dcf14bd4ddf2e2d3f5bff4a147dc1d339c99920e8e3c5",
  "positiveWithResampling": true,
  "protocol": "25d09d7945c6e953eeee9411edddb7432c905e71",
  "residualControlContrast": false,
  "schema": "cerebro-cork-hour-choice-v1",
  "selectedHours": 32,
  "selectedMinutes": 1920,
  "shuffled": {
    "choice95": [
      -0.0375,
      0.08541666666666667
    ],
    "lower": {
      "bootstrap95": [
        -0.1875,
        -0.035416666666666666
      ],
      "value": -0.11041666666666666
    },
    "nonpositiveProbability": "23.4%",
    "uniform": {
      "bootstrap95": [
        -0.041842447916666664,
        0.08897786458333333
      ],
      "value": 0.023871527777777776
    },
    "upper": {
      "bootstrap95": [
        0.07395833333333333,
        0.228125
      ],
      "value": 0.15208333333333332
    }
  },
  "source": "John M. O\u2019Toole, Sean R. Mathieson, Fabio Magarelli, William P. Marnane, Gordon Lightbody and Geraldine B. Boylan. Neonatal EEG Graded for Severity of Background Abnormalities. Zenodo.",
  "status": "reported",
  "summariesSha256": "f203674b0df47f338bb15973b9568f7620e1e0e17267b87941f58b3035fd75f9",
  "version": "2.0"
}
`;
