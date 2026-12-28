// Strip local paths and world names. Send native tiles and only the surface
// region archives needed to fill gaps in the native leaf cache.
const dimPattern=/(?:^|\/)(DIM-1|DIM1|DIM0|null|overworld|the_nether|the_end|minecraft\$the_nether|minecraft\$the_end|minecraft\$overworld)(?=\/)/i;
const MiB=1024*1024;
export const worldPath='xaero/world-map';
export const worldError='请选择游戏目录下的 xaero 文件夹，再选择 world-map 下的世界';
export function validWorldName(name){
  return !!name&&name.trim()&&name!=='.'&&name!=='..'&&!/[\\/\0]/.test(name)&&!name.startsWith('.');
}
// The file picker intentionally withholds the absolute path. Anchor the
// relative selection to xaero/world-map and group by exactly one child.
export function directoryWorlds(files){
  const worlds=new Map();
  for(const file of files){
    const path=(file.webkitRelativePath||'').replaceAll('\\','/');
    const [root,folder,world,...rest]=path.split('/');
    if(root.toLowerCase()!=='xaero')throw Error(worldError);
    if(folder?.toLowerCase()!=='world-map'||!validWorldName(world)||!rest.length||
      rest.some(k=>!k||k==='..'||k==='.')||!/\.(xwmc|txt|zip)$/i.test(rest.at(-1)))continue;
    if(!worlds.has(world))worlds.set(world,{name:world,files:[]});
    worlds.get(world).files.push({relativePath:rest.join('/'),size:file.size,source:file});
  }
  if(!worlds.size)throw Error('xaero/world-map 下未找到可用世界');
  return worlds;
}
export function folderFiles(list,{surfaceOnly=false,scan=false}={}){
  const entries=[];
  let tiles=0,markers=0,bytes=0;
  for(const file of Array.from(list)){
    const path=(file.relativePath||file.webkitRelativePath||file.name).replaceAll('\\','/');
    if(/(?:^|\/)(?:caves|__MACOSX|\.{1,2})\//i.test(path)||!file.size)continue;
    const cache=path.match(/(?:^|\/)(cache_\d+|cache\/[1-8])\/(-?\d+_-?\d+\.xwmc)$/i);
    const region=path.match(/^(?:-?\d+_-?\d+\.zip)$|(?:^|\/)region\/(-?\d+_-?\d+\.zip)$|(?:^|\/)(?:null|DIM-?1|DIM0|overworld)\/(mw\$-?\d+)\/(-?\d+_-?\d+\.zip)$/i);
    const waypoint=/(?:^|\/)(?:waypoints?(?:_[\w-]+)?|mw\$-?\d+(?:_\d+)?)\.txt$/i.test(path);
    if(!cache&&!region&&(surfaceOnly||!waypoint))continue;
    if(file.size>(region?8:5)*MiB)throw Error('单个缓存文件超过限制');
    const dim=path.match(dimPattern)?.[1]||'world';
    const regionName=region&&(region[3]||region[1]||region[0]);
    const group=path.match(/(?:^|\/)(?:null|DIM-?1|DIM0|overworld)\/(mw\$-?\d+)(?:\/|$)/i)?.[1]||'';
    const name=dim+'/'+(cache?cache[1]+'/'+cache[2]:region?'region/'+regionName:'waypoints_'+markers+'.txt');
    entries.push({file:file.source||file,name,size:file.size,group});
    bytes+=file.size;
    if(cache||region)tiles++;else markers++;
  }
  // A raw region is a detail fallback. When a native scale-1 cache exists at
  // the same coordinate, omit the raw file before hashing and batching.
  const native=new Set(entries.filter(e=>/\/(?:cache_\d+|cache\/[1-8])\/-?\d+_-?\d+\.xwmc$/i.test(e.name)).map(e=>cacheKey(e.name)));
  const groups=new Map(),preferred=new Map();
  for(const e of entries){
    if(!e.group||e.name.endsWith('.txt'))continue;
    const dim=e.name.split('/')[0];
    if(!groups.has(dim))groups.set(dim,new Map());
    const candidates=groups.get(dim);
    const score=candidates.get(e.group)||{native:0,raw:0};
    score[e.name.endsWith('.zip')?'raw':'native']++;
    candidates.set(e.group,score);
  }
  for(const [dim,choices] of groups){
    preferred.set(dim,[...choices].sort(([a,x],[b,y])=>y.native-x.native||y.raw-x.raw||a.localeCompare(b))[0][0]);
  }
  const kept=entries.filter(e=>{
    if(!e.name.endsWith('.zip'))return true;
    return (!e.group||preferred.get(e.name.split('/')[0])===e.group)&&!native.has(cacheKey(e.name));
  });
  if(kept.length!==entries.length){
    entries.length=0;entries.push(...kept);
    tiles=entries.filter(e=>/\/(?:cache_\d+|cache\/[1-8])\/-?\d+_-?\d+\.xwmc$|\/region\/-?\d+_-?\d+\.zip$/i.test(e.name)).length;
    markers=entries.length-tiles;bytes=entries.reduce((n,e)=>n+e.size,0);
  }
  if(!entries.length)throw Error('该世界没有可用的地表缓存、原始区块或路标');
  if(scan?(tiles>2048||entries.length>2548):(tiles>640||entries.length>1140||bytes>=128*MiB))throw Error('目录过大，请分区更新');
  return {entries,tiles,markers,bytes};
}
export function folderBody(list){
  return packEntries(folderFiles(list).entries);
}
export function packEntries(entries){
  const manifest=new TextEncoder().encode(JSON.stringify(entries.map(({name,size})=>[name,size])));
  if(manifest.length>128*1024)throw Error('目录清单过大');
  const header=new DataView(new ArrayBuffer(4));
  header.setUint32(0,manifest.byteLength);
  return new File([header,manifest,...entries.map(e=>e.file)],'xaero.pmap',{type:'application/octet-stream'});
}

// This is the same key used by the server after decoding an XWMC. File names
// and world paths are never needed in the remote tile index.
export function cacheKey(name,fallback='overworld'){
  const parts=name.split('/');
  const dim=parts[0].toLowerCase().replace('minecraft$','');
  const d=['dim-1','the_nether'].includes(dim)?'the_nether':['dim1','the_end'].includes(dim)?'the_end':
    ['null','overworld','dim0'].includes(dim)?'overworld':fallback;
  if(parts[1].toLowerCase()==='region'){const [x,z]=parts.at(-1).replace(/\.zip$/i,'').split('_').map(Number);return [d,x*512,z*512,1].join(':');}
  const lod=parts[1].toLowerCase()==='cache'?+parts[2]:0,scale=2**lod;
  const [x,z]=parts.at(-1).replace(/\.xwmc$/i,'').split('_').map(Number);
  return [d,x*512*scale,z*512*scale,scale].join(':');
}
export async function fingerprint(input){
  const bytes=typeof input==='string'?new TextEncoder().encode(input):await input.arrayBuffer();
  if(!globalThis.crypto?.subtle)throw Error('增量更新需要本机地址或 HTTPS');
  const hash=await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('');
}
// A native leaf and a fallback region at the same location are different
// inputs. Keep both digests so alternating contributors do not re-upload.
export function fileKey(name,dimension){
  if(/\.txt$/i.test(name))return name;
  return (/\.zip$/i.test(name)?'region:':'')+cacheKey(name,dimension);
}
// Compare against both the current server and our own last successful scan.
// An untouched local cache must never undo a more recent contribution.
export async function compareEntries(entries,known={},dimension='overworld',onProgress=()=>{},prior={},complete=[]){
  const hashes={};
  const covered=new Set(complete);
  let next=0,done=0;
  const pending=new Array(entries.length),keys=new Set();
  async function processFile(){
    while(next<entries.length){
      const i=next++,entry=entries[i];
      const key=fileKey(entry.name,dimension);
      if(keys.has(key))throw Error('同一地点包含多份底图，请选择一个世界');
      keys.add(key);
      if(!key.startsWith('region:')||!covered.has(key.slice(7))){
        const hash=hashes[key]=await fingerprint(entry.file);
        if(!known[key]||(hash!==known[key]&&hash!==prior[key]))pending[i]=entry;
      }
      if(++done%16===0||done===entries.length)onProgress(done,entries.length);
    }
  }
  await Promise.all(Array.from({length:3},processFile));
  return {pending:pending.filter(Boolean),hashes};
}
export async function changedEntries(...args){
  return (await compareEntries(...args)).pending;
}
export function batchEntries(entries){
  const batches=[];let bytes=0;
  for(const entry of entries){
    // Also bound decoded output: a 512² RGBA PNG can approach 1 MiB.
    if(!batches.length||batches.at(-1).length>=112||bytes+entry.size>64*MiB){batches.push([]);bytes=0;}
    batches.at(-1).push(entry);bytes+=entry.size;
  }
  return batches;
}
