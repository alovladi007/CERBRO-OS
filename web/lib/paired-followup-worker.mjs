import { FollowupError, MAX_FOLLOWUP_BYTES, reviewPairedFollowup } from './paired-followup.mjs';

self.onmessage = async ({data: {file, options}}) => {
  try {
    if (!(file instanceof File) || file.size > MAX_FOLLOWUP_BYTES) {
      throw new FollowupError('Use a UTF-8 CSV up to 2 MiB.');
    }
    const text = new TextDecoder('utf-8', {fatal: true}).decode(await file.arrayBuffer());
    const result = reviewPairedFollowup(text, options, (done, total) => self.postMessage({done, total}));
    self.postMessage({result});
  } catch (error) {
    self.postMessage({error: error instanceof FollowupError ? error.message :
      'The local review failed. Check the UTF-8 file and review settings.'});
  }
};
