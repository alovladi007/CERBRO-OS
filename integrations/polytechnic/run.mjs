import { readFileSync, statSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { CerbroSignal } from "./signals.mjs";
export const example = {
  signal: Array.from({ length: 1800 }, (_, i) => Math.sin((2 * Math.PI * 8 * i) / 360)),
  rate: 360,
  notch: 60,
  interference: 0.3,
  cutoff: 0.5,
  q: 25,
};
export const run = (input) => CerbroSignal.process(input);
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const path = process.argv[2];
  if (path && statSync(path).size > 8000000) throw Error("Use a project under 8 MB.");
  const file = path
    ? JSON.parse(readFileSync(path, "utf8"))
    : { format: "polytechnic-experiment/1", engine: "signals", input: example };
  if (file.format !== "polytechnic-experiment/1" || file.engine !== "signals")
    throw Error("Select a Signal conditioning experiment.");
  console.log(JSON.stringify({ format: "polytechnic-result/1", engine: file.engine, output: run(file.input) }));
}
