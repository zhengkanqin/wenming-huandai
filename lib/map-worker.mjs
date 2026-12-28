import { parentPort, workerData } from 'node:worker_threads';
import {readMap,mergeExplored} from './xaero.mjs';
import {buildOverviews} from './map-overviews.mjs';
import {DatabaseSync} from 'node:sqlite';

try {
  const result = await readMap(Buffer.from(workerData.buffer), workerData.options);
  const {previous={},previews=[],masks={},dbPath}=workerData.options;
  if(result.tiles.length){
    const source=dbPath?new DatabaseSync(dbPath,{readOnly:true}):null;
    try{
      const fetch=source?.prepare('SELECT png FROM tiles WHERE id=?');
      const changed=[],promoted=[];
      for(const t of result.tiles){
        const key=[t.dimension,t.x,t.z,t.scale].join(':'),before=previous[key];
        const old=before&&fetch.get(before.id)?.png;
        if(old){
          const original=Buffer.from(old);
          // Old versions only stored native .xwmc tiles without a source tag.
          // Region colours may fill holes in these but never replace them.
          const previousNative=before.source!=='region',incomingNative=t.source!=='region';
          const coverage=masks[key]||previousNative!==incomingNative?
            {mask:masks[key],previousNative,incomingNative}:undefined;
          t.png=mergeExplored(t.png,original,coverage);
          if(coverage){
            (result.masks??={})[key]=coverage.next;
            if(previousNative)t.source='native';
            if(coverage.complete)t.complete=true;
          }
          if(before.complete)t.complete=true;
          if(t.png===original){
            if(t.source==='native'&&(before.source==='region'||t.complete&&!before.complete))
              promoted.push({key,complete:t.complete});
            result.unchanged++;continue;
          }
        }
        changed.push(t);
      }
      result.tiles=changed;
      result.promoted=promoted;
      result.previews=buildOverviews(changed,Object.values(previous),previews,id=>Buffer.from(fetch.get(id).png));
    }finally{source?.close();}
  }
  const buffers=new Set([...result.tiles,...(result.previews||[])].map(t=>t.png).filter(p=>p.byteLength===p.buffer.byteLength && p.byteLength>8192).map(p=>p.buffer));
  parentPort.postMessage({result},[...buffers]);
} catch (error) {
  parentPort.postMessage({error:/[\u3400-\u9fff]/.test(error.message) ? error.message : '地图文件无法解析，请检查格式和完整性'});
}
