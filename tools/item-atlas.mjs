// Offline catalog builder. Read an existing 1.21.1 client, never execute mods or export archives.
import {PNG} from 'pngjs';
import zip from 'yauzl';
import {existsSync,readFileSync,writeFileSync,mkdirSync,renameSync,readdirSync,statSync} from 'node:fs';
import {join,resolve,basename} from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';

const root=fileURLToPath(new URL('../',import.meta.url)), pack=process.argv[2]&&resolve(process.argv[2]);
if(!pack||!existsSync(join(pack,'mods'))) throw Error('请指定 .minecraft/versions 下的实例目录');
const dir=join(root,'data','item-icons'),temp=join(root,'.cache','item-atlas');
mkdirSync(dir,{recursive:true});mkdirSync(temp,{recursive:true});
const SIDE=48, COLS=16, PAGE=COLS*COLS;
const models=new Map(), textures=new Map(), langs={en_us:{},zh_cn:{}}, files=new Map();
const parse=buf=>JSON.parse(buf.toString('utf8').replace(/^\uFEFF/,''));
const re=/^assets\/([a-z0-9_.-]+)\/(?:(lang)\/(zh_cn|en_us)\.json|(models)\/(item\/.+|block\/.+)\.json|(textures)\/(.+)\.png)$/;
function load(name,buf){
  const m=name.match(re); if(!m)return;
  try {
    if(m[2]){Object.assign(langs[m[3]],parse(buf));return;}
    if(m[4]){models.set(m[1]+':'+m[5],parse(buf));return;}
    if(m[6])textures.set(m[1]+':'+m[7],buf);
  }catch{ /* unrelated or malformed third-party resource */ }
}
const nested=/^META-INF\/jarjar\/.+\.jar$/;
async function archive(source,depth=0){
  const file=await promisify(Buffer.isBuffer(source)?zip.fromBuffer:zip.open)(source,{lazyEntries:true,autoClose:false});
  try{
    const todo=await new Promise((resolve,reject)=>{
      const entries=[];
      file.once('error',reject);file.on('entry',e=>{
        const name=e.fileName;
        if((re.test(name)&&!name.includes('/textures/gui/')&&e.uncompressedSize<4*1024*1024)||
           (depth===0&&nested.test(name)&&e.uncompressedSize<64*1024*1024))entries.push(e);
        file.readEntry();
      });file.once('end',()=>resolve(entries));file.readEntry();
    });
    // Process bounded batches. Join in archive order to make overrides deterministic.
    for(let i=0;i<todo.length;i+=18){
      const batch=await Promise.all(todo.slice(i,i+18).map(async e=>{
        const stream=await promisify(file.openReadStream.bind(file))(e);
        const chunks=[]; for await(const bytes of stream)chunks.push(bytes);
        return [e.fileName,Buffer.concat(chunks)];
      }));
      for(const [name,bytes] of batch){
        if(nested.test(name))await archive(bytes,depth+1);
        else load(name,bytes);
      }
    }
  }finally{file.close();}
}
function loose(base){
  if(!existsSync(base))return;
  for(const file of readdirSync(base,{recursive:true})){
    const r=file.replaceAll('\\','/');
    if(re.test(r)&&statSync(join(base,file)).size<4*1024*1024)load(r,readFileSync(join(base,file)));
  }
}
const vanilla=join(pack,basename(pack)+'.jar');
if(!existsSync(vanilla))throw Error('找不到实例客户端 JAR');
await archive(vanilla);
const assets=resolve(pack,'../../assets');
const index=JSON.parse(readFileSync(join(pack,basename(pack)+'.json'),'utf8')).assetIndex?.id;
if(index&&/^[\w.-]+$/.test(index)){
  const hash=parse(readFileSync(join(assets,'indexes',index+'.json'))).objects['minecraft/lang/zh_cn.json']?.hash;
  if(hash&&/^[a-f0-9]{40}$/.test(hash))load('assets/minecraft/lang/zh_cn.json',readFileSync(join(assets,'objects',hash.slice(0,2),hash)));
}
const jars=path=>existsSync(path)?readdirSync(path).filter(f=>f.endsWith('.jar')).sort().map(f=>join(path,f)):[];
for(const name of jars(join(pack,'mods')))await archive(name);
loose(join(pack,'kubejs'));
const packs=join(pack,'resourcepacks'),config=join(pack,'options.txt');
if(existsSync(packs)&&existsSync(config)){
  const chosen=readFileSync(config,'utf8').match(/^resourcePacks:(.+)$/m)?.[1];
  for(const name of (chosen?JSON.parse(chosen):[])){
    if(!name.startsWith('file/')||!readdirSync(packs).includes(name.slice(5)))continue;
    const path=join(packs,name.slice(5));
    if(statSync(path).isDirectory())loose(path);
    else if(name.endsWith('.zip'))await archive(path);
  }
}
// Prefer the actual lab's AFN and Create version when it differs from the pack.
for(const name of jars(join(root,'run','mods')))await archive(name);
const custom=join(root,'data','item-overrides');
if(existsSync(custom))for(const f of readdirSync(custom,{recursive:true})){
  const path=f.replaceAll('\\','/');
  if(/^[a-z0-9_.-]+\/[a-z0-9_./-]+\.png$/.test(path))files.set(path.slice(0,-4).replace('/',':'),join(custom,f));
}
console.log(models.size,'models,',textures.size,'textures');
const resource=key=>key?.includes(':')?key:'minecraft:'+key;
function merged(id,depth=0){
  const m=models.get(id);
  if(!m||depth>15)return {};
  const p=m.parent?merged(resource(m.parent),depth+1):{};
  return {...p,...m,display:{...p.display,...m.display},textures:{...p.textures,...m.textures}};
}
const decoded=new Map();
function pixels(key){
  if(!textures.has(key))return;
  if(decoded.has(key))return decoded.get(key);
  const bytes=textures.get(key);
  if(bytes.length<30||bytes.readUInt32BE(16)*bytes.readUInt32BE(20)>4194304)return;
  let png;
  try{png=PNG.sync.read(bytes);}catch{return;}
  if(decoded.size>240)decoded.delete(decoded.keys().next().value);
  decoded.set(key,png);
  return png;
}
function tex(m,ref){
  let k=ref;
  for(let i=0;i<12&&typeof k==='string'&&k.startsWith('#');i++)k=m.textures?.[k.slice(1)];
  if(typeof k!=='string')return;
  return pixels(resource(k));
}
const clamp=(n,max)=>Math.min(max,Math.max(0,n));
const trig=a=>a*Math.PI/180;
function spin(p,axis,deg,origin=[0,0,0],rescale=false){
  if(!deg)return p;
  const a=(axis+1)%3,b=(axis+2)%3;
  const c=Math.cos(trig(deg)),s=Math.sin(trig(deg)),r=rescale?1/c:1;
  const u=p[a]-origin[a],v=p[b]-origin[b];
  p[a]=origin[a]+r*(u*c-v*s);p[b]=origin[b]+r*(u*s+v*c);
  return p;
}
const faces={
  up:[2,3,7,6], down:[4,5,1,0], north:[3,2,0,1], south:[6,7,5,4], west:[2,6,4,0], east:[7,3,1,5]
};
const mul=(a,b)=>a.map((n,i)=>n*b[i]);
function tint(id){
  if(id.includes('spruce'))return [.39,.57,.39];
  if(id.includes('birch'))return [.5,.65,.34];
  if(id.includes('redstone'))return [.86,.08,.04];
  if(id.includes('potion'))return [.23,.38,.8];
  if(id.includes('leather'))return [.65,.4,.23];
  if(id.includes('grass')||id.includes('leaves')||id.includes('vine')||id.includes('fern'))return [.52,.75,.27];
  return [1,1,1];
}
function render(id,m,custom,depth=0){
  const rgba=Buffer.alloc(SIDE*SIDE*4),z=new Float64Array(SIDE*SIDE).fill(-Infinity);
  let drawn=0;
  function dot(i,tex,u,v,t,light,depth){
    if(depth<z[i]-1e-6)return;
    const w=tex.width,h=tex.height>w&&tex.height%w===0?w:tex.height;
    const s=4*(clamp(Math.floor(u*w/16),w-1)+w*clamp(Math.floor(v*h/16),h-1));
    const a=tex.data[s+3];if(!a)return;
    for(let c=0;c<3;c++)rgba[4*i+c]=clamp(Math.round(tex.data[s+c]*light*t[c]),255);
    rgba[4*i+3]=a;z[i]=depth;drawn++;
  }
  function flat(tex,depth=1,t=[1,1,1]){
    if(!tex)return;
    for(let y=0;y<SIDE;y++)for(let x=0;x<SIDE;x++)dot(y*SIDE+x,tex,(x+.5)*16/SIDE,(y+.5)*16/SIDE,t,1,depth);
  }
  if(custom)flat(PNG.sync.read(readFileSync(custom)));
  if(drawn)return [rgba,'client'];
  if(depth<4){
    // Forge separate transforms can supply a genuine, flat GUI model in addition
    // to a hand-held model. Predicates at zero are the default un-used variant.
    const gui=m.perspectives?.gui||m.transforms?.gui;
    const neutral=Array.isArray(m.overrides)?[...m.overrides].reverse().find(o=>o.predicate&&Object.values(o.predicate).every(x=>Number(x)===0)):null;
    const candidates=[gui,...(!m.elements?.length&&!Object.keys(m.textures||{}).length?[neutral?.model]:[]),m.base];
    for(const option of candidates){
      if(!option)continue;
      const other=typeof option==='string'?merged(resource(option)):option.parent?{...merged(resource(option.parent)),...option}:option;
      const [buf,kind]=render(id,other,null,depth+1);
      if(buf&&kind!=='texture')return [buf,kind];
    }
  }
  if(m.elements?.length&&Array.isArray(m.elements)){
    const gui=m.display?.gui||{},[rx,ry,rz]=gui.rotation||[0,0,0];
    const [tx,ty]=gui.translation||[0,0,0],scale=gui.scale||[1,1,1];
    for(const el of m.elements){
      const a=el.from,b=el.to;if(!a||!b)continue;
      const pts=Array.from({length:8},(_,i)=>{
        const p=[i&1?b[0]:a[0],i&2?b[1]:a[1],i&4?b[2]:a[2]];
        const r=el.rotation;
        if(r?.axis)spin(p,'xyz'.indexOf(r.axis),r.angle,r.origin,r.rescale);
        const q=mul(p.map(n=>n-8),scale);
        spin(q,2,rz);spin(q,1,ry);spin(q,0,rx);
        return [(q[0]+8+tx)*SIDE/16,(8-q[1]-ty)*SIDE/16,q[2]];
      });
      const uv={
        north:[16-b[0],16-b[1],16-a[0],16-a[1]],south:[a[0],16-b[1],b[0],16-a[1]],
        up:[a[0],a[2],b[0],b[2]],down:[a[0],16-b[2],b[0],16-a[2]],
        east:[16-b[2],16-b[1],16-a[2],16-a[1]],west:[a[2],16-b[1],b[2],16-a[1]]
      };
      for(const [side,face] of Object.entries(el.faces||{})){
        if(!Object.hasOwn(faces,side))continue;
        const P=faces[side].map(i=>pts[i]),[p,q,,s]=P;
        const ax=q[0]-p[0],ay=q[1]-p[1],bx=s[0]-p[0],by=s[1]-p[1],det=ax*by-ay*bx;
        if(det<1e-4)continue;
        const img=tex(m,face.texture);if(!img)continue;
        const [u,v,U,V]=face.uv||uv[side];
        const x0=Math.max(0,Math.floor(Math.min(...P.map(c=>c[0])))),x1=Math.min(SIDE,Math.ceil(Math.max(...P.map(c=>c[0]))));
        const y0=Math.max(0,Math.floor(Math.min(...P.map(c=>c[1])))),y1=Math.min(SIDE,Math.ceil(Math.max(...P.map(c=>c[1]))));
        const light=m.gui_light==='front'||el.shade===false?1:({up:1.04,north:.9,south:.9,west:.72,east:.72,down:.6})[side];
        const t=face.tintindex>=0?tint(id):[1,1,1];
        for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
          const X=x+.5-p[0],Y=y+.5-p[1],a=(X*by-Y*bx)/det,b=(Y*ax-X*ay)/det;
          if(a<-.00001||a>1.00001||b<-.00001||b>1.00001)continue;
          let i=a,j=b;
          if(face.rotation===90){i=b;j=1-a;}else if(face.rotation===180){i=1-a;j=1-b;}else if(face.rotation===270){i=1-b;j=a;}
          dot(y*SIDE+x,img,u+(U-u)*i,v+(V-v)*j,t,light,p[2]+(q[2]-p[2])*a+(s[2]-p[2])*b);
        }
      }
    }
    if(drawn)return [rgba,'model'];
  }
  for(let l=0;l<8;l++)flat(tex(m,'#layer'+l),l,l?[1,1,1]:tint(id));
  if(drawn)return [rgba,'sprite'];
  const [ns,k]=id.split(':');
  for(const name of ['item/'+k+'.icon','item/'+k,'block/'+k+'_front','block/'+k,'block/'+k+'_top']) {
    flat(pixels(ns+':'+name));if(drawn)return [rgba,'texture'];
  }
  for(const key of ['particle',...Object.keys(m.textures||{})]){
    flat(tex(m,'#'+key));if(drawn)return [rgba,'texture'];
  }
  // A few OBJ items carry one named face texture under their own resource folder.
  if(m.loader?.endsWith(':obj')&&m.model?.includes(':models/block/')){
    const path=m.model.split(':models/')[1].replace(/\/item\.obj$/,'');
    for(const key of [path,path+'/'+k]){
      flat(pixels(ns+':'+key));if(drawn)return [rgba,'texture'];
    }
  }
  return [null,'missing'];
}
const ids=new Set(files.keys());
function labelParts(id){
  const [ns,item]=id.split(':'),tail=ns+'.'+item.replaceAll('/','.');
  const keys=['item.'+tail,'block.'+tail,'item.'+tail+'.name','block.'+tail+'.name'];
  const name=lang=>keys.map(k=>lang[k]).find(v=>typeof v==='string'&&v.trim()&&!v.includes('%s'));
  return [name(langs.zh_cn),name(langs.en_us)];
}
for(const key of models.keys()) {
  if(!key.includes(':item/'))continue;
  const id=key.replace(':item/',':'),path=id.split(':')[1];
  if(!/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(id))continue;
  if(!labelParts(id).some(Boolean)&&(/\/|(?:_pulling_?\d*|_in_hand|_broken|_active|_throwing|_charged|_casting|_blocking|_overlay|_trim|_template|_swing)$/.test(path)||/^(?:minecraft|create):/.test(id)))continue;
  ids.add(id);
}
// Keep named items with dynamic models searchable and allow a client-supplied override.
for(const lang of Object.values(langs))for(const key of Object.keys(lang)){
  const pair=key.match(/^item\.([a-z0-9_-]+)\.([a-z0-9_]+)$/);if(!pair||pair[2]==='air')continue;
  const id=pair[1]+':'+pair[2];
  if(pair[1]==='minecraft'&&!models.has('minecraft:item/'+pair[2]))continue;
  if(models.has(pair[1]+':item/'+pair[2])||textures.has(pair[1]+':item/'+pair[2])||files.has(id))ids.add(id);
}
// Optional registry dump: one namespace:path per line, or a JSON array. Keeps
// client-defined items searchable and trims unregistered visual variants.
const registry=join(root,'data','item-registry.txt');
if(existsSync(registry)){
  const raw=readFileSync(registry,'utf8').replace(/^\uFEFF/,'').trim();
  const keys=raw.startsWith('[')?JSON.parse(raw):raw.split(/\s+/);
  if(!Array.isArray(keys)||!keys.length||keys.some(id=>typeof id!=='string'||!/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(id)))throw Error('item-registry.txt 中有无效 ID');
  ids.clear();for(const key of keys)ids.add(key);
}
ids.delete('minecraft:air');
const pageNames=[],items=[],counts={},missing=[],rank=id=>['minecraft','create','create_afn','computercraft'].indexOf(id.split(':')[0]);
let page,idx=0;
function finish(){
  const content=PNG.sync.write(page,{deflateLevel:7});
  const hash=createHash('sha256').update(content).digest('hex').slice(0,20);
  const filename=hash+'.png';
  if(!existsSync(join(dir,filename)))writeFileSync(join(dir,filename),content);
  pageNames.push(hash);
}
for(const id of [...ids].sort((a,b)=>((rank(a)+5)%5)-((rank(b)+5)%5)||a.localeCompare(b))){
  const [ns,k]=id.split(':'),key=ns+':item/'+k,m=merged(key);
  const [zh,en]=labelParts(id),name=zh||en||k.replaceAll('_',' ');
  let bytes,kind;
  try{[bytes,kind]=render(id,m,files.get(id));}catch{kind='missing';}
  counts[kind]=(counts[kind]||0)+1;
  items.push([id,name,bytes?idx:-1,kind,en&&en!==name?en:'']);
  if(!bytes){missing.push(id);continue;}
  const local=idx%PAGE;
  if(!local){page=new PNG({width:COLS*SIDE,height:COLS*SIDE});page.data.fill(0);}
  const col=(local%COLS)*SIDE,row=Math.floor(local/COLS)*SIDE;
  for(let i=0;i<SIDE;i++)bytes.copy(page.data,4*((row+i)*page.width+col),4*i*SIDE,4*(i+1)*SIDE);
  if(++idx%PAGE===0)finish();
}
if(idx%PAGE!==0)finish();
const hash=createHash('sha256').update(JSON.stringify([items,pageNames])).digest('hex').slice(0,16);
const catalog={hash,size:SIDE,cols:COLS,pages:pageNames,items};
writeFileSync(join(temp,'catalog.json'),JSON.stringify(catalog));
renameSync(join(temp,'catalog.json'),join(dir,'catalog.json'));
const report={total:items.length,icons:idx,chinese:items.filter(x=>/[\u4e00-\u9fff]/.test(x[1])).length,counts,pages:pageNames.length};
writeFileSync(join(temp,'report.json'),JSON.stringify({...report,missing},null,2));
console.log(report);
