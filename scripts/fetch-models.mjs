#!/usr/bin/env node
// With no options, download missing weights from the pinned source and verify all files.
// --check             offline catalog check, tolerating absent optional files
// --check --strict    offline installation check, requiring every registered file
// --strict            shorthand for --check --strict, never downloads
// --json              optional machine-readable output in either offline mode
import { constants, closeSync, fstatSync, lstatSync, mkdirSync, openSync, readFileSync,
  readSync, renameSync, writeFileSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPolicy } from '../web/lib/models/pipeline.mjs';

const root = fileURLToPath(new URL('../web/models', import.meta.url));
const flags = process.argv.slice(2);
const strict = flags.includes('--strict'), check = strict || flags.includes('--check'), json = flags.includes('--json');
if (flags.some(x => !['--check', '--strict', '--json'].includes(x)) ||
    new Set(flags).size !== flags.length || (json && !check)) {
  console.error('Usage: node scripts/fetch-models.mjs [--check [--strict] [--json]]');
  process.exit(2); // A misspelled verification command must never trigger a download.
}
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const component = name => typeof name === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(name);
const entry = name => lstatSync(name, { throwIfNoEntry: false });

function registry() {
  const file = path.join(root, 'registry.json');
  if (!entry(root)?.isDirectory() || !entry(file)?.isFile()) throw Error();
  const bytes = readFileSync(file);
  const reg = JSON.parse(bytes);
  if (reg.schema !== 'cerebro-model-registry-1' || !Array.isArray(reg.models) || !reg.models.length)
    throw Error();
  const ids = new Set();
  for (const model of reg.models) {
    checkPolicy(reg, model);
    if (!component(model.id) || ids.has(model.id) || typeof model.source.revision !== 'string' ||
        !/^[a-f0-9]{40}$/.test(model.source.revision) ||
        model.source.repo.split('/').length !== 2 || !model.source.repo.split('/').every(component) ||
        !Array.isArray(model.files) || !model.files.some(f => f.name.endsWith('.onnx'))) throw Error();
    ids.add(model.id);
    const names = new Set();
    for (const f of model.files) {
      if (!component(f.name) || !f.sourcePath.split('/').every(component) || names.has(f.name) ||
          !Number.isSafeInteger(f.bytes) || f.bytes <= 0 || typeof f.sha256 !== 'string' ||
          typeof f.bundled !== 'boolean') throw Error();
      names.add(f.name);
    }
  }
  return { models: reg.models, registrySha256: digest(bytes) };
}

// Read a bounded regular file in chunks. Missing, mismatched and unreadable
// are distinct outcomes. Never retry an unreadable file as a download.
function inspect(file, expected) {
  const before = entry(file);
  if (!before) return 'absent';
  if (!before.isFile()) return 'unavailable';
  if (before.size !== expected.bytes) return 'wrong-size';
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const current = fstatSync(fd);
    const stable = s => s?.isFile() && s.size === before.size && s.dev === before.dev &&
      s.ino === before.ino && s.ctimeMs === before.ctimeMs && s.mtimeMs === before.mtimeMs;
    if (!stable(current)) return 'unavailable';
    const hash = createHash('sha256'), buffer = Buffer.alloc(Math.min(1024 * 1024, expected.bytes));
    let remaining = expected.bytes;
    while (remaining > 0) {
      const n = readSync(fd, buffer, 0, Math.min(buffer.length, remaining), null);
      if (!n) return 'wrong-size';
      hash.update(buffer.subarray(0, n));
      remaining -= n;
    }
    if (!stable(fstatSync(fd)) || !stable(entry(file))) return 'unavailable';
    return hash.digest('hex') === expected.sha256 ? 'verified' : 'mismatch';
  } finally { closeSync(fd); }
}

const report = { schema: 'cerebro-model-files-v1', mode: strict ? 'strict' : check ? 'catalog' : 'fetch',
  registrySha256: null, files: [], failures: 0, complete: false, inferenceRun: false };
try {
  const reg = registry();
  report.registrySha256 = reg.registrySha256;
  for (const model of reg.models) {
    const dir = path.join(root, model.id);
    if (!check) mkdirSync(dir, { recursive: true });
    for (const f of model.files) {
      const file = path.join(dir, f.name), label = model.id + '/' + f.name;
      let status;
      try {
        const parent = entry(dir);
        status = parent && !parent.isDirectory() ? 'unavailable' : inspect(file, f);
      } catch { status = 'unavailable'; }
      if (status === 'absent' && !f.bundled && !check) {
        const url = 'https://huggingface.co/' + model.source.repo + '/resolve/' +
          model.source.revision + '/' + f.sourcePath;
        console.log('fetch    ' + label + ' (' + (f.bytes / 1e6).toFixed(1) + ' MB)');
        const response = await fetch(url);
        if (!response.ok) throw Error('HTTP ' + response.status);
        const bytes = Buffer.from(await response.arrayBuffer());
        if (bytes.length !== f.bytes || digest(bytes) !== f.sha256)
          throw Error('Downloaded size or SHA-256 mismatch. File not saved.');
        const temporary = file + '.' + randomUUID() + '.part';
        writeFileSync(temporary, bytes, { flag: 'wx' });
        renameSync(temporary, file);
        status = inspect(file, f);
      }
      const optional = !strict && !f.bundled && status === 'absent';
      if (status !== 'verified' && !optional) report.failures++;
      report.files.push({ model: model.id, name: f.name, status });
      if (!json) {
        const message = status === 'verified' ? 'ok      ' : optional ? 'absent  ' :
          status === 'absent' ? 'MISSING ' : status === 'unavailable' ? 'UNREADABLE' : 'MISMATCH';
        console.log(message + ' ' + label + (optional ? ' (run npm run fetch:models)' : ''));
      }
    }
  }
  report.complete = report.files.every(f => f.status === 'verified');
} catch (error) {
  report.error = report.registrySha256 ? 'installation-failed' : 'invalid-registry';
  if (!check && report.registrySha256) console.error(error.message);
}
if (json) console.log(JSON.stringify(report));
if (report.error || report.failures) {
  if (!json) console.error(report.error || report.failures + ' file(s) failed verification.');
  process.exitCode = 1;
}
