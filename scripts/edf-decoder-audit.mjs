// Private child of verify_edf_decoder.py. The parent passes an already verified
// read-only descriptor. Only compact, per-recording comparisons cross the pipe.
import { fstatSync, readFileSync, readSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { inspectEdf, readEdfWindow } from '../web/lib/edf-window.mjs';
import { replayRecording } from '../web/lib/recording-replay.mjs';

function requireThat(ok) { if (!ok) throw Error('Check failed'); }
const names = ['EEG Fpz-Cz', 'EEG Pz-Oz', 'EOG horizontal'];
const selection = { channels: names, start: 975, count: 3000 };
const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

function rangeFile(fd) {
  const stat = fstatSync(fd);
  requireThat(fd >= 3 && stat.isFile() && stat.nlink === 1 && stat.size > 0 && stat.size <= 60000000);
  let remaining = 1024 * 1024;
  return {
    size: stat.size,
    slice(begin, end) {
      requireThat(Number.isSafeInteger(begin) && Number.isSafeInteger(end) &&
        begin >= 0 && end > begin && end <= stat.size);
      const size = end - begin;
      return { size, arrayBuffer() {
        remaining -= size;
        requireThat(remaining >= 0);
        const bytes = new Uint8Array(size);
        requireThat(readSync(fd, bytes, 0, size, begin) === size);
        return bytes.buffer;
      } };
    }
  };
}

function proof(window, calibration) {
  requireThat(same(window.channels, names) && window.unit === 'uV' && window.hz === 100 &&
    window.start === 975 && window.count === 3000 && window.rows.length === 3000 &&
    window.firstRecord === 0 && window.lastRecord === 3);
  const clock = Buffer.alloc(3000 * 8), physical = Buffer.alloc(9000 * 8), digital = Buffer.alloc(9000 * 2);
  for (const [i, row] of window.rows.entries()) {
    requireThat(row.length === 4 && row.every(Number.isFinite));
    clock.writeDoubleLE(row[0], 8 * i);
    for (let c = 0; c < 3; c++) {
      const [low, high, lo, hi] = calibration[c];
      const value = row[c + 1], position = 3 * i + c;
      const raw = lo + (value - low) * (hi - lo) / (high - low);
      const nearest = Math.round(raw);
      requireThat(Math.abs(raw - nearest) < 1e-6);
      physical.writeDoubleLE(value, 8 * position);
      digital.writeInt16LE(nearest, 2 * position);
    }
  }
  return { clock: digest(clock), physical: digest(physical), digital: digest(digital) };
}

function replay(data, baseline, candidate) {
  const result = replayRecording({ ...data, baseline, candidate, tolerance: 1 });
  const { method, warmupSkipped, compared, failures, passed, peak, rms, worstMs, intervals } = result;
  requireThat(method === 'linear-replay-v1' && result.baseline === baseline.version && result.candidate === candidate.version);
  const ranges = intervals.map(x => [x.startIndex, x.endIndex, x.startMs, x.endMs]);
  const commonFailures = failures - Number(ranges[0]?.[0] === 0);
  return { warmupSkipped, compared, failures, passed, peak, rms, worstMs, commonFailures,
    intervals: ranges.length, boundaries: digest(JSON.stringify(ranges)) };
}

async function verify() {
  requireThat(!process.stdout.isTTY && !process.stdin.isTTY);
  const { fd, calibration } = JSON.parse(readFileSync(0, 'utf8'));
  const handle = await inspectEdf(rangeFile(fd));
  const selected = handle.channels.slice(0, 3);
  requireThat(handle.recordSeconds === 10 && same(selected.map(x => x.name), names) &&
    selected.every(x => x.hz === 100 && x.samplesPerRecord === 1000 && x.unit === 'uV' &&
      x.samples === 1000 * handle.records));
  const window = await readEdfWindow(handle, selection);
  const original = proof(window, calibration);
  const base = { version: 'base', weights: [1, -0.5, 0.25], delaySamples: 0 };
  const swapped = { version: 'exchange', weights: [-0.5, 1, 0.25], delaySamples: 0 };
  const delayed = { ...base, version: 'delay', delaySamples: 1 };
  const sham = replay(window, base, { ...base, version: 'sham' });
  const exchange = replay(window, base, swapped);
  const delay = replay(window, base, delayed);
  const contrast = replay(window, swapped, delayed);
  requireThat(same(proof(window, calibration), original));
  const reread = await readEdfWindow(handle, selection);
  requireThat(same(proof(reread, calibration), original));
  const restore = replay(reread, base, { ...base, version: 'restore' });
  return { ...original, records: handle.records, sham, exchange, delay, contrast, restore };
}

try { process.stdout.write(JSON.stringify(await verify())); }
catch { process.exitCode = 2; }
