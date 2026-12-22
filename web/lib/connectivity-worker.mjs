import { connectivity, byteLimit } from './connectivity.mjs';
self.onmessage = async ({data:file}) => {
  try {
    if(!(file instanceof File)||file.size>byteLimit) throw Error('Choose one CSV or TSV file up to 8 MiB.');
    const bytes=await file.arrayBuffer();
    const result=connectivity(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
    result.inputSha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
      b=>b.toString(16).padStart(2,'0')).join('');
    self.postMessage({result});
  } catch(error) {
    self.postMessage({error:error instanceof TypeError?'Use UTF-8 text on a secure origin.':error.message});
  }
};
