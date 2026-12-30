// Offline inputs can live on removable storage. Never follow a final symlink,
// block on a pipe, or read beyond the stat'ed length while a file is growing.
import { constants, promises as fs } from 'node:fs';
import { decodeSnapshot, MAX_SNAPSHOT_BYTES } from './sync-store.mjs';

export async function readBounded(file, minimum, maximum, privateFile = false) {
  const handle = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await handle.stat({ bigint: true });
    if (!stat.isFile() || stat.size < minimum || stat.size > maximum)
      throw Error('Invalid recovery file size or type.');
    if (privateFile && (stat.nlink !== 1n || stat.uid !== BigInt(process.getuid()) || (stat.mode & 0o077n)))
      throw Error('Unsafe recovery file.');
    const bytes = Buffer.alloc(Number(stat.size));
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset);
      if (!bytesRead) throw Error('Short recovery file read.');
      offset += bytesRead;
    }
    const latest = await fs.lstat(file, { bigint: true });
    if (latest.dev !== stat.dev || latest.ino !== stat.ino || latest.size !== stat.size ||
        latest.ctimeNs !== stat.ctimeNs || latest.mtimeNs !== stat.mtimeNs)
      throw Error('Recovery file changed during read.');
    return bytes;
  } finally { await handle.close(); }
}

export async function readPilot(file, key) {
  const bytes = await readBounded(file, 29, MAX_SNAPSHOT_BYTES);
  return decodeSnapshot(bytes, key);
}
