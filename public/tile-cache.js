// One pool per signed-in page. Views own interests, never copies of the PNGs.
// Only the current viewport is pinned. When views disappear, keep recent images
// within the byte budget and let the browser reclaim the rest.
export function createTileCache({makeImage=()=>new Image(),maxBytes=64*1024*1024,concurrency=6}={}){
  const entries=new Map(),idle=new Map(),queue=new Set(),waiting=new Set();
  let bytes=0,loading=0,previews=0;
  function trim(){
    while(bytes>maxBytes&&idle.size){
      const [id,e]=idle.entries().next().value;
      idle.delete(id);entries.delete(id);bytes-=e.bytes;
    }
  }
  function release(id,listener){
    const e=entries.get(id);
    if(!e||!e.users.delete(listener)||e.users.size)return;
    queue.delete(e);
    if(e.ready)idle.set(id,e);
    else if(!e.image)entries.delete(id);
  }
  function load(e,preview){
    const image=e.image=makeImage();
    loading++;
    if(preview)previews++;
    const done=ok=>{
      if(entries.get(e.id)!==e)return;
      image.onload=image.onerror=null;
      loading--;if(preview)previews--;
      if(ok){
        e.ready=true;
        e.bytes=image.naturalWidth*image.naturalHeight*4;
        bytes+=e.bytes;
        if(!e.users.size)idle.set(e.id,e);
        trim();
      }else{
        e.image=null;e.retry=Date.now()+30000;
        if(!e.users.size)entries.delete(e.id);
      }
      for(const notify of e.users.keys())notify();
      pump();
    };
    image.decoding='async';
    image.onload=()=>{
      // Resolve all viewers together, after decoding rather than at fetch end.
      if(image.decode)image.decode().then(()=>done(true),()=>done(false));
      else done(true);
    };
    image.onerror=()=>done(false);
    image.src='/api/tiles/'+e.id;
  }
  function pump(){
    while(queue.size&&loading<concurrency){
      let best,rank=Infinity;
      for(const e of queue){
        for(const priority of e.users.values()){
          if(priority===0&&previews)continue;
          if(priority<rank){rank=priority;best=e;}
        }
      }
      if(!best)break;
      // While detail is still pending, a slow first batch must not block
      // the one overview that can cover the entire view.
      if(rank>0&&waiting.size&&!previews&&concurrency>1&&loading>=concurrency-1)break;
      queue.delete(best);load(best,rank===0);
    }
  }
  function listen(notify){
    let previous=new Set();
    return (requests=new Map(),allowPreview=false)=>{
      if(allowPreview)waiting.add(notify);else waiting.delete(notify);
      for(const id of previous)if(!requests.has(id))release(id,notify);
      for(const [id,rank] of requests){
        let e=entries.get(id);
        if(!e){
          e={id,users:new Map()};
          entries.set(id,e);
        }
        idle.delete(id);
        e.users.set(notify,rank);
        if(!e.image&&(!e.retry||e.retry<=Date.now())){
          e.retry=0;queue.add(e);
        }
      }
      previous=new Set(requests.keys());
      trim();pump();
    };
  }
  function clear(){
    for(const e of entries.values()){
      e.users.clear();
      if(e.image&&!e.ready){
        e.image.onload=e.image.onerror=null;
        e.image.removeAttribute('src');
      }
    }
    entries.clear();idle.clear();queue.clear();waiting.clear();bytes=loading=previews=0;
  }
  return {get:id=>entries.get(id),listen,clear};
}

export const tileCache=createTileCache();
