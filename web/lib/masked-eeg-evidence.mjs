// Development folds only. See docs/MASKED-EEG-PLAN.md.
export const evidence = {
  "plan": "b35dfe6997cdce534aae0ae5e2ef147e9315bce5",
  "training": "0f7f4e6569cd3f7c3ff4e9de1e8423e17b79ea598ae5c74b14849e8f429540bf",
  "people": 60,
  "trials": 2692,
  "folds": 5,
  "targetsPerTrial": 8,
  "windows": {
    "pre": {
      "mean": {
        "mse": 0.40946437175234335,
        "reduction": 0.0,
        "foldRange": [
          0.0,
          0.0
        ]
      },
      "sensors": {
        "mse": 0.011097894662879563,
        "reduction": 0.9728965560168641,
        "foldRange": [
          0.9674208092265175,
          0.9788349432665071
        ]
      },
      "times": {
        "mse": 0.10597867544097775,
        "reduction": 0.7411772970931965,
        "foldRange": [
          0.594125396037073,
          0.8080774012871876
        ]
      },
      "both": {
        "mse": 0.011094532640106016,
        "reduction": 0.9729047667990602,
        "foldRange": [
          0.9676605799549337,
          0.978893101309939
        ]
      }
    },
    "post": {
      "mean": {
        "mse": 0.41077488003346907,
        "reduction": 0.0,
        "foldRange": [
          0.0,
          0.0
        ]
      },
      "sensors": {
        "mse": 0.011700469962604994,
        "reduction": 0.9715161015647995,
        "foldRange": [
          0.957354561068228,
          0.9785074665800263
        ]
      },
      "times": {
        "mse": 0.10167855431405683,
        "reduction": 0.7524713431703217,
        "foldRange": [
          0.6261314016487787,
          0.8267312111517942
        ]
      },
      "both": {
        "mse": 0.01166961583489498,
        "reduction": 0.9715912135767791,
        "foldRange": [
          0.957675910852046,
          0.978573511569429
        ]
      }
    }
  }
};
