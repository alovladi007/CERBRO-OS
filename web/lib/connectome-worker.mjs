import { replay } from './connectome-replay.mjs';
import { evidence } from './connectome-evidence.mjs';
self.onmessage=async({data:file})=>{
  try {
    const result=await replay(file,evidence.studies['desikan-full'],done=>postMessage({done}));
    postMessage({result});
  } catch {
    postMessage({error:'Cannot reproduce. Choose the unchanged full Desikan ZIP in a browser with native deflate support.'});
  }
};
