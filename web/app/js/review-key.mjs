// A non-exportable signing key is local to this browser profile and origin.
// Concurrent first-use tabs must obtain the same key. Nothing enters project sync.
import { createReviewKey } from '../../lib/signed-review.mjs';

let ready;
async function loadKey() {
  const candidate = await createReviewKey();
  const db = await new Promise((resolve,reject)=>{
    const request=indexedDB.open('cerebro-local-review-keys',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('keys');
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
    request.onblocked=()=>reject(Error('Close other review tabs and retry.'));
  });
  try {
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction('keys','readwrite');
      const keys=tx.objectStore('keys');
      const read=keys.get('profile');
      let value;
      read.onsuccess=()=>{
        value=read.result;
        if (!value) {
          value=candidate;
          try { keys.add(value,'profile'); } catch { tx.abort(); }
        }
      };
      tx.oncomplete=()=>resolve(value);
      tx.onabort=()=>reject(tx.error || Error('Could not retain the local signing key.'));
    });
  } finally { db.close(); }
}

export function localReviewKey() {
  if (!globalThis.isSecureContext || !globalThis.crypto?.subtle || !globalThis.indexedDB)
    throw Error('Signing needs local browser storage and HTTPS or localhost.');
  return ready ??= loadKey().catch(err=>{ready=undefined; throw err;});
}
