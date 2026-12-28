import {PNG} from 'pngjs';

// Keep Xaero's original tiles intact. Each preview covers four children.
// Transparent pixels retain the parent's original survey where available.
const key=({dimension,x,z,scale})=>[dimension,x,z,scale].join(':');
function childInto(dst,src,dx,dz){
  for(let z=0;z<256;z++){
    let at=((z+dz)*512+dx)*4;
    for(let x=0,i=z*4096;x<256;x++,i+=8,at+=4){
      let count=0,r=0,g=0,b=0;
      for(let offset=0;offset<=2048;offset+=2048){
        const j=i+offset;
        if(src[j+3]){count++;r+=src[j];g+=src[j+1];b+=src[j+2];}
        if(src[j+7]){count++;r+=src[j+4];g+=src[j+5];b+=src[j+6];}
      }
      if(!count)continue;
      dst[at]=Math.round(r/count);dst[at+1]=Math.round(g/count);
      dst[at+2]=Math.round(b/count);dst[at+3]=255;
    }
  }
}
function parent(t){
  const scale=t.scale*2,size=scale*512;
  return {dimension:t.dimension,x:Math.floor(t.x/size)*size,z:Math.floor(t.z/size)*size,scale,width:512,height:512};
}
export function buildOverviews(changed,previous,previews,load){
  if(!changed.length)return [];
  const sources=new Map(),derived=new Map(previews.map(t=>[key(t),t])),dirty=new Set();
  const images=t=>t.png||load(t.id);
  const changedDims=new Set(changed.map(t=>t.dimension));
  const initialized=new Set(previews.map(t=>t.dimension));
  const max=new Map(),counts=new Map();
  for(const t of [...previous,...changed]){
    if(!changedDims.has(t.dimension)||t.width!==512||t.height!==512)continue;
    const id=key(t);
    if(!sources.has(id))counts.set(t.dimension,(counts.get(t.dimension)||0)+1);
    sources.set(id,t);
    max.set(t.dimension,Math.max(8,t.scale,max.get(t.dimension)||0));
    if(t.png||!initialized.has(t.dimension))dirty.add(id);
  }
  const results=[];
  let bytes=0;
  const decode=t=>{
    const p=PNG.sync.read(images(t));
    if(p.width!==512||p.height!==512)throw Error('缩略图瓦片尺寸无效');
    return p;
  };
  for(let scale=2;scale<=256;scale*=2){
    const jobs=new Map();
    for(const id of dirty){
      const t=derived.get(id)||sources.get(id);
      if(!t||scale>max.get(t.dimension)||counts.get(t.dimension)<2)continue;
      if(t.scale===scale/2){const p=parent(t);jobs.set(key(p),p);}
      if(t.scale===scale)jobs.set(id,t);
    }
    for(const [id,p] of jobs){
      const source=sources.get(id),prior=derived.get(id);
      let next=null;
      for(let row=0;row<2;row++)for(let col=0;col<2;col++){
        const child=[p.dimension,p.x+col*scale*256,p.z+row*scale*256,scale/2].join(':');
        const t=derived.get(child)||sources.get(child);
        if(!t)continue;
        next??=source?decode(source):new PNG({width:512,height:512});
        childInto(next.data,decode(t).data,col*256,row*256);
      }
      if(!next)continue;
      const png=PNG.sync.write(next,{deflateLevel:3,filterType:0});
      if(prior&&png.equals(images(prior)))continue;
      bytes+=png.length;
      if(bytes>64*1024*1024||results.length>=2048)throw Error('缩略图过多，请分区更新');
      const result={dimension:p.dimension,x:p.x,z:p.z,scale,width:512,height:512,png};
      derived.set(id,result);dirty.add(id);results.push(result);
    }
  }
  return results;
}
