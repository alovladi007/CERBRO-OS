import {checkIntervals} from './imagery-uncertainty.mjs';
import {intervals} from './imagery-intervals-evidence.mjs';
import { reproduce, matches } from './motor-imagery.mjs';
import { verifiedExport } from './imagery-overlap.mjs';
import { evidence } from './motor-imagery-evidence.mjs';

self.onmessage = async ({data}) => {
  try {
    const report = await reproduce(data, done => self.postMessage({done}));
    if(!matches(report,evidence) || !verifiedExport(report.overlap,evidence))throw Error('Mismatch');
    checkIntervals(report.uncertainty,intervals);
    self.postMessage({matched:true,report});
  } catch {
    self.postMessage({error:'Cannot reproduce this release. Check the release index and all 327 original or packed recordings. Packed input needs browser decompression support.'});
  }
};
