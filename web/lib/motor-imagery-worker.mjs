import { reproduce, matches } from './motor-imagery.mjs';
import { evidence } from './motor-imagery-evidence.mjs';

self.onmessage = async ({data}) => {
  try {
    const report = await reproduce(data, done => self.postMessage({done}));
    self.postMessage({matched:matches(report,evidence),report});
  } catch {
    self.postMessage({error:'Cannot reproduce this release. Check all 327 original EDF files and SHA256SUMS.txt.'});
  }
};
