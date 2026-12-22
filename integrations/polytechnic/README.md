# Signal conditioning

Evaluate baseline drift and line interference on a one-dimensional sampled signal. Use cutoff and notch in Hz. Inspect both passband distortion and measured attenuation. Only synthetic or de-identified data should be used. The outputs are instrument measurements without diagnostic interpretation.

This module runs locally with Node.js 22 or newer. It imports the same numerical function as the Polytechnic workbench. It requires no credentials or network access.

From this folder, run a reproducible example and the regression tests.

```sh
node run.mjs > result.json
node --test experiment.test.mjs
```

To repeat a Technology Studio run, select the matching experiment, export its input JSON, then run `node run.mjs experiment.json > result.json`. The input contains a format identifier, engine name and all required input values. The command writes the numerical result to standard output. Treat saved results as practice data. The files carry no verified grade.

For integration in another JavaScript program, import `CerbroSignal` from `./signals.mjs` and call `CerbroSignal.process(input)`. See run.mjs for a complete, runnable input. Keep exported projects containing private evidence local.
