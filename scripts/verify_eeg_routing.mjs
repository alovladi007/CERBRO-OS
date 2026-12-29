// Receive one private frame at a time over stdin. Never log signal bytes.
import {createInterface} from 'node:readline';
import {compareRouting} from '../web/lib/eeg-routing.mjs';

try {
  const lines = createInterface({input: process.stdin, crlfDelay: Infinity});
  for await (const line of lines) {
    if (line.length > 600000) throw Error();
    const bytes = Buffer.from(line, 'base64');
    const n = bytes.length / (8 * 20);
    if (![2048, 2560].includes(n)) throw Error();
    const rows = Array.from({length: 20}, (_, row) => {
      const values = new Float64Array(n);
      for (let i = 0; i < n; i++) values[i] = bytes.readDoubleLE((row * n + i) * 8);
      return values;
    });
    const result = compareRouting(rows.slice(0, 10), rows.slice(10));
    process.stdout.write(JSON.stringify(result) + '\n');
  }
} catch {
  process.stderr.write('Routing replay rejected a comparison.\n');
  process.exitCode = 1;
}
