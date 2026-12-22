import { test } from "node:test";
import assert from "node:assert/strict";
import { run, example } from "./run.mjs";

test("Signal conditioning reference and validation", () => {
  const r = run(example);
  assert.ok(r.before > 0.29 && r.after < 0.01);
  assert.ok(r.rms > 0.65 && r.rms < 0.75);
  assert.equal(r.rows.length, 1800);
  assert.throws(() => run({ ...example, rate: 100 }));
});
