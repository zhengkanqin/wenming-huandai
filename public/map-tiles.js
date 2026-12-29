import {tileCache} from './tile-cache.js';

const limit=110;
const previewDelay=160;
const key=(x,z,scale)=>x+':'+z+':'+scale;

// A generated overview may also hold a real, older Xaero survey. Keep that
// distinction so a transparent hole in a detailed tile never hides the survey.
export function tileIndex(originals,previews){
  const rows=new Map();
  for(const t of originals)rows.set(key(t.x,t.z,t.scale),{t,survey:true});
  for(const t of previews){
    const k=key(t.x,t.z,t.scale);
    rows.set(k,{t,survey:rows.has(k)});
  }
  return [...rows.values()].sort((a,b)=>b.t.scale-a.t.scale);
}

// Build the visible tree only on a camera or base change. Parent coordinates
// use floor division because Xaero regions also extend west and north of zero.
export function tilePlan(rows,{w,h,k,ox,oz},dpr){
  const visible=[];
  for(const {t,survey} of rows){
    const x=ox+t.x*k,y=oz+t.z*k,width=t.width*t.scale*k,height=t.height*t.scale*k;
    const dx=Math.min(w,x+width)-Math.max(0,x),dy=Math.min(h,y+height)-Math.max(0,y);
    if(dx<=0||dy<=0)continue;
    const distance=Math.hypot(x+width/2-w/2,y+height/2-h/2);
    visible.push({t,survey,x,y,width,height,area:dx*dy,distance});
  }
  const scales=[...new Set(visible.map(b=>b.t.scale))].reverse();
  let density=k*dpr,reduced=false;
  for(;;){
    const cells=new Map(),boxes=[];
    for(const b of visible){
      const {t}=b;
      let parent;
      for(const scale of scales){
        if(scale<=t.scale)continue;
        const span=scale*512,x=Math.floor(t.x/span)*span,z=Math.floor(t.z/span)*span;
        if(t.x+t.width*t.scale>x+span||t.z+t.height*t.scale>z+span)continue;
        parent=cells.get(key(x,z,scale));
        if(parent)break;
      }
      if(parent&&parent.t.scale*density<=1)continue;
      b.parent=parent;b.covered=0;b.target=t.scale*density<=1;
      b.backed=!!(parent&&(parent.survey||parent.backed));
      if(parent)parent.covered+=b.area;
      if(t.width===512&&t.height===512)cells.set(key(t.x,t.z,t.scale),b);
      boxes.push(b);
    }
    // Zoom out one sampling level before discarding any visible geography.
    if(boxes.length>limit&&boxes.some(b=>b.parent)){
      density=Math.min(density/2,1/scales[0]);reduced=true;continue;
    }
    if(boxes.length>limit){
      boxes.sort((a,b)=>a.distance-b.distance);boxes.length=limit;reduced=true;
    }
    return {boxes:boxes.reverse(),reduced};
  }
}

// Older maps did not mark fully explored tiles. Inspect such a tile at most
// once per cached image, and only if a coarser survey could fill its holes.
let scratch;
function opaque(box,entry){
  if(box.t.complete)return true;
  if(entry.opaque!=null)return entry.opaque;
  const {naturalWidth:w,naturalHeight:h}=entry.image;
  if(!scratch){
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=512;
    scratch=canvas.getContext('2d',{willReadFrequently:true});
    if(!scratch)return entry.opaque=false;
    scratch.globalCompositeOperation='copy';
  }
  scratch.drawImage(entry.image,0,0);
  let pixels;
  try{pixels=scratch.getImageData(0,0,w,h).data;}
  catch{return entry.opaque=false;}
  finally{scratch.clearRect(0,0,w,h);}
  for(let i=3;i<pixels.length;i+=4)if(pixels[i]!==255)return entry.opaque=false;
  return entry.opaque=true;
}

// Select detail first. A genuinely uncovered area needs its original survey
// even on a fast connection. A redundant preview is a delayed fallback only.
export function selectTiles(boxes,cache,slow,isOpaque=opaque){
  const requests=new Map(),pending=[],images=[];
  let failed=0,retry=Infinity,waiting=false;
  const now=Date.now();
  for(const b of boxes)b.holes=b.area-b.covered>1e-6;
  for(const b of boxes){
    const {t,parent}=b;
    if(b.target||b.survey&&b.holes){
      const e=cache.get(t.id);
      requests.set(t.id,1+t.scale+b.distance/100000);
      if(e?.ready){
        images.push({box:b,image:e.image});
        b.holes=b.holes&&b.backed&&!isOpaque(b,e);
      }else{
        const error=e?.retry>now;
        if(error){failed++;retry=Math.min(retry,e.retry-now);}
        b.holes=false;
        if(parent){
          if(slow||error)pending.push(b);
          else waiting=true;
        }
      }
    }
    if(b.holes&&parent)parent.holes=true;
  }
  for(const b of pending){
    // Nearest warm parent first. On a cold connection a single overview can
    // cover many outstanding detail requests, without fetching every level.
    let fallback;
    for(let p=b.parent;p;p=p.parent){
      const e=cache.get(p.t.id);
      if(e?.retry>now)continue;
      fallback=p;
      if(e?.ready)break;
    }
    if(!fallback||requests.has(fallback.t.id))continue;
    const id=fallback.t.id,e=cache.get(id);
    requests.set(id,0);
    if(e?.ready)images.push({box:fallback,image:e.image});
  }
  // Blend in one canvas frame, always leaving fine pixels on top.
  images.sort((a,b)=>b.box.t.scale-a.box.t.scale);
  return {requests,images,failed,retry,waiting,unresolved:waiting||pending.length>0};
}

export function tileLayer(redraw,cache=tileCache){
  let plan,source,view,dirty=true,timer,start,selection;
  const invalidate=()=>{dirty=true;redraw();};
  const sync=cache.listen(invalidate);
  function draw(g,rows,m,dpr){
    const {w,h,k,ox,oz}=m;
    if(source!==rows||!view||view.w!==w||view.h!==h||view.k!==k||view.ox!==ox||view.oz!==oz||view.dpr!==dpr){
      // A pan must not restart the delay every frame and hide the fallback.
      if(source!==rows||!selection?.unresolved)start=performance.now();
      plan=tilePlan(rows,m,dpr);source=rows;view={w,h,k,ox,oz,dpr};dirty=true;
    }
    if(dirty){
      dirty=false;
      clearTimeout(timer);
      const delay=previewDelay-(performance.now()-start);
      selection=selectTiles(plan.boxes,cache,delay<=0);
      sync(selection.requests,selection.waiting);
      const wait=Math.min(selection.waiting?delay:Infinity,selection.retry);
      if(Number.isFinite(wait))timer=setTimeout(invalidate,Math.ceil(wait));
    }
    for(const {box:{t,x,y,width,height},image} of selection.images){
      g.imageSmoothingEnabled=k*t.scale<1;
      const left=Math.round(x*dpr)/dpr,top=Math.round(y*dpr)/dpr;
      g.drawImage(image,left,top,Math.round((x+width)*dpr)/dpr-left,Math.round((y+height)*dpr)/dpr-top);
    }
    return {failed:selection.failed,reduced:plan.reduced};
  }
  function release(){
    clearTimeout(timer);sync();
    source=view=selection=plan=null;
  }
  return {draw,release};
}
