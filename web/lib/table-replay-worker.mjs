import { tableFromBytes, runTable, freezeTable, checkTable } from './table-replay.mjs';

// One worker per open panel. The uploaded table never enters the project store.
let source;
self.onmessage=async ({data})=>{
  const {id,action}=data;
  try {
    if(action==='load') {
      source=null;
      const dataSet=tableFromBytes(data.bytes);
      source=data.bytes;
      self.postMessage({id,result:{headers:dataSet.headers,records:dataSet.rows.length}});
      return;
    }
    if(!source)throw Error('Choose the local table again.');
    if(action==='freeze') self.postMessage({id,result:await freezeTable(source,data.spec)});
    else if(action==='run') self.postMessage({id,result:await runTable(source,data.recipe)});
    else if(action==='verify') self.postMessage({id,result:await checkTable(source,data.raw)});
    else throw Error('Unknown analysis step.');
  } catch(err) {
    self.postMessage({id,error:err instanceof SyntaxError?'Choose the unchanged JSON export.':err.message});
  }
};
