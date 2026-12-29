export const evidence = {
  "crossCheck": {
    "files": 327,
    "method": "MNE 1.10.2",
    "samples": 410996736
  },
  "groups": {
    "unilateralImagery": {
      "allFlatSeconds": 0,
      "bytes": 833940288,
      "channelSeconds": 2582976,
      "clockFailures": 0,
      "files": 327,
      "flaggedSeconds": 21830,
      "flatChannelSeconds": 0,
      "hz128Files": 9,
      "hz128Seconds": 1113,
      "hz160Files": 318,
      "hz160Seconds": 39246,
      "largeChannelSeconds": 388758,
      "outOfRangeSamples": 0,
      "participants": 109,
      "railChannelSeconds": 0,
      "railSamples": 0,
      "samples": 410996736,
      "seconds": 40359
    }
  },
  "limitations": [
    "Samples are scalar EEG measurements. Multiple recordings come from the same 109 people.",
    "Flat, rail and large-range flags can overlap. They do not establish signal loss or pathology.",
    "The channel swap and delay are simulated on real EEG with a synchronized reference.",
    "Both replays use the same cohort. Hardware performance and external validity remain untested."
  ],
  "numpyVersion": "2.3.5",
  "protocol": "cdc3da6a38cccd5ef232b1c7391f41603b5a4868",
  "replay": {
    "r04": {
      "abstentions": 63,
      "controls": 109,
      "correctedRecordings": 48,
      "correctedRmseUv": 2.216388,
      "delayMisses": 18,
      "delaysDetected": 91,
      "exactRecoveries": 48,
      "falseAlarms": 0,
      "faultAbstentions": 61,
      "rawRmseUv": 19.517977,
      "recordings": 109,
      "skipped": 0,
      "swapMisses": 60,
      "swapsDetected": 49
    },
    "r12": {
      "abstentions": 65,
      "controls": 109,
      "correctedRecordings": 45,
      "correctedRmseUv": 2.264623,
      "delayMisses": 19,
      "delaysDetected": 90,
      "exactRecoveries": 45,
      "falseAlarms": 0,
      "faultAbstentions": 64,
      "rawRmseUv": 21.967391,
      "recordings": 109,
      "skipped": 0,
      "swapMisses": 60,
      "swapsDetected": 49
    }
  },
  "schema": "eeg-reliability-v1",
  "scope": "imagery",
  "scriptSha256": "e3e89fe3118830175249e9ce4828dfe51524df4a6251ade1b6b81d5357bfc5aa",
  "source": {
    "doi": "https://doi.org/10.13026/C28G6P",
    "indexSha256": "7f5d16957d8ee7bce86cc7ccba0e5994f63f33781607eb3f838392d49311a208",
    "license": "ODC-By 1.0",
    "title": "Schalk G (2009), EEG Motor Movement/Imagery Dataset v1.0.0, PhysioNet"
  },
  "totals": {
    "allFlatSeconds": 0,
    "bytes": 833940288,
    "channelSeconds": 2582976,
    "clockFailures": 0,
    "files": 327,
    "flaggedSeconds": 21830,
    "flatChannelSeconds": 0,
    "hz128Files": 9,
    "hz128Seconds": 1113,
    "hz160Files": 318,
    "hz160Seconds": 39246,
    "largeChannelSeconds": 388758,
    "outOfRangeSamples": 0,
    "participants": 109,
    "railChannelSeconds": 0,
    "railSamples": 0,
    "samples": 410996736,
    "seconds": 40359
  }
};
