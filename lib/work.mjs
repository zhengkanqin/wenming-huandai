import { Worker } from 'node:worker_threads';
import {join} from 'node:path';
import { all, get, put, remove, transaction, audit, oneOf, check, text, int, color,
  admin, rights, newId, dimensions, db, dir, canSee, writable, filters, digest, profileOf, spaceAccess } from './core.mjs';
import { MAX_UPLOAD } from './xaero.mjs';
import {mapLayer,saveLayer,importMarkers,hasAnnotations,forgetMarkerFiles} from './map-layers.mjs';
import { validateValue } from './channels.mjs';

const mapCoordinate=value=>{
  check(typeof value==='number'&&Number.isFinite(value)&&Math.abs(value)<=30000000,'坐标须为有效的世界坐标');
  return Math.trunc(value*1000)/1000;
};

// The upload is a lossless square crop. Decode it outside SQLite transactions
// and the HTTP event loop. Only the server produces the small profile PNG.
let avatarJobs=0;
export async function prepareAvatar(user,cover){
  const prefix='data:image/png;base64,';
  check(typeof cover==='string'&&cover.startsWith(prefix),'头像原图无效');
  const bytes=Buffer.from(cover.slice(prefix.length),'base64');
  check(bytes.length<=12*1024*1024,'头像原图过大');
  check(bytes.length>=33&&bytes.subarray(0,16).toString('hex')==='89504e470d0a1a0a0000000d49484452','头像原图无效');
  const size=bytes.readUInt32BE(16);
  check(size>0&&size<=4096&&bytes.readUInt32BE(20)===size&&bytes[24]===8,'请上传正方形头像，边长不超过 4096 像素');
  check(avatarJobs<2,'头像正在处理，请稍后再试',429);
  avatarJobs++;
  try{
    const url=d=>'/api/avatars/'+user+'/'+digest(d).slice(0,24)+'.png';
    const coverImage=url(bytes),coverBody=bytes.toString('base64');
    const body=await new Promise((resolve,reject)=>{
      const raw=bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);
      const worker=new Worker(new URL('./avatar-worker.mjs',import.meta.url),{
        workerData:raw,transferList:[raw],resourceLimits:{maxOldGenerationSizeMb:128},execArgv:[]
      });
      const fail=msg=>reject(Object.assign(Error(msg),{status:400}));
      const timer=setTimeout(()=>{fail('头像处理超时');worker.terminate();},15000);
      worker.once('message',out=>{clearTimeout(timer);if(out.error)fail(out.error);else resolve(out.body);});
      worker.once('error',()=>{clearTimeout(timer);fail('无法读取头像图片');});
      worker.once('exit',code=>{clearTimeout(timer);if(code)fail('头像处理已中断');});
    });
    return {id:user,body,image:url(Buffer.from(body,'base64')),coverBody,coverImage,coverType:'image/png'};
  }finally{avatarJobs--;}
}

export function preferences(user,data,avatarUpload) {
  const u = get('user',user), p = u.prefs;
  p.profile??=profileOf(u);
  if (data.profile) {
    const edit=data.profile;
    check(typeof edit==='object'&&!Array.isArray(edit),'资料格式无效');
    check(!Object.hasOwn(edit,'gameId')&&!Object.hasOwn(edit,'gameUUID'),'游戏内身份只能由管理员设置');
    check(Object.keys(edit).every(key=>['name','item','cover'].includes(key)),'请上传图片，头像像素由系统生成');
    const current=profileOf(u);
    const name=text(edit.name??current.name,32);
    const item=text(edit.item??(edit.cover===undefined?current.item||'':''),160,true);
    check(!item||/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(item),'物品头像 ID 无效');
    const next={...current,name};
    if(item)next.item=item;else delete next.item;
    if(edit.cover===null){
      remove('avatar',user);delete next.image;
    }else if(edit.cover!==undefined){
      check(avatarUpload?.id===user,'头像原图无效');
      put('avatar',avatarUpload);next.image=avatarUpload.image;
    }
    p.profile=next;
    if(edit.cover!==undefined||item!==(current.item||'')){
      const space=get('channel_space','private-'+user);
      if(space){
        if(space.cover?.startsWith('/api/channel-covers/'))remove('channel_cover',space.id);
        space.cover=item||!next.image?'':(avatarUpload||get('avatar',user))?.coverImage||'';
        put('channel_space',space);
      }
    }
  }
  for (const key of ['dense','live','showLayers']) if (typeof data[key]==='boolean') p[key] = data[key];
  if(data.sidebar!==undefined){
    const {root,channels,workspace}=data.sidebar||{};
    check([root,channels,workspace].every(Array.isArray),'侧栏顺序无效');
    const required=['channels','workspace','control'];
    check(required.every(id=>root.includes(id)),'缺少固定入口');
    const visible=rights(user).spaces;
    const items=[...root,...channels,...workspace];
    check(new Set(items).size===items.length,'侧栏项目重复');
    const validChannel=id=>typeof id==='string'&&id.startsWith('channel/')&&visible.get(id.slice(8))&&get('channel_space',id.slice(8))?.visibility!=='admin';
    const validProject=id=>typeof id==='string'&&id.startsWith('projects/')&&get('project',id.slice(9))?.status==='active';
    check(root.every(id=>required.includes(id)||validChannel(id)||validProject(id))&&
      channels.every(validChannel)&&workspace.every(validProject),'侧栏内容已更新，请重试',409);
    p.sidebar={root,channels,workspace};
    delete p.channelOrder;delete p.projectPins;
  }
  if (data.taskFilter) p.taskFilter = oneOf(data.taskFilter,filters);
  const channels = all('channel').filter(c => canSee(c,user));
  for (const key of ['favorites','hiddenLayers']) {
    if (!Array.isArray(data[key])) continue;
    p[key] = [...new Set(data[key])].filter(id=>channels.some(c=>c.id===id)).slice(0,128);
  }
  if (Array.isArray(data.shortcuts)) {
    check(data.shortcuts.length <= 20,'最多创建 20 个快捷操作');
    p.shortcuts = data.shortcuts.map(s=>{
      const c=channels.find(c=>c.id===s.channel);
      check(c && writable(c,user),'该信道无法发送');
      const action=oneOf(s.action,['write','signal','pulse']);
      const out={name:text(s.name,32),channel:c.id,action};
      if(action==='write') out.value=validateValue(c.type,s.value);
      if(action!=='write'||s.strength!=null) out.strength=int(s.strength,action==='pulse'?1:0,15);
      if(action==='pulse') out.ticks=int(s.ticks,1,1200);
      return out;
    });
  }
  put('user',u);
  return p;
}

const tileInsert = db.prepare('INSERT INTO tiles(id,map,png) VALUES(?,?,?)');
const tileDelete = db.prepare('DELETE FROM tiles WHERE id=?');
const tileRead = db.prepare('SELECT png FROM tiles WHERE id=?');
const tileExists = db.prepare('SELECT 1 FROM tiles WHERE id=?');
export const hasTile = id => !!tileExists.get(id);
export const tile = id => tileRead.get(id)?.png;
let importing = false;
async function convert(buffer,options) {
  return new Promise((resolve,reject)=>{
    const raw=buffer.byteLength===buffer.buffer.byteLength?buffer.buffer:buffer.buffer.slice(buffer.byteOffset,buffer.byteOffset+buffer.byteLength);
    const job = new Worker(new URL('./map-worker.mjs',import.meta.url),{
      workerData:{buffer:raw,options},transferList:[raw],resourceLimits:{maxOldGenerationSizeMb:256},execArgv:[]
    });
    const fail = message => reject(Object.assign(new Error(message),{status:422}));
    const timer = setTimeout(()=>{fail('地图转换超时，请分区上传');job.terminate();},120000);
    job.once('message',m=> {clearTimeout(timer);if(m.error) fail(m.error);else resolve(m.result);});
    job.once('error',()=>{clearTimeout(timer);fail('无法转换地图，请检查格式和大小');});
    job.once('exit',code=>{clearTimeout(timer);if(code) fail('地图处理已中断');});
  });
}
const tileId = t => [t.dimension,t.x,t.z,t.scale].join(':');
// Keep hashes out of bootstrap snapshots. They are fetched only on demand
// when the operator starts a folder sync, and recomputed in the worker.
export function mapManifest(id,user,moduleId){
  const map=get('map',id);check(map,'地图不存在',404);
  const cache=get('map_cache',id);
  const hashes=Object.fromEntries(Object.entries(cache?.hashes||{}).filter(([key])=>!key.endsWith('.txt')));
  if(moduleId){
    const module=get('module',moduleId);
    if(module?.type==='map'&&module.config.mapId===id&&spaceAccess(get('channel_space',module.spaceId),user))
      Object.assign(hashes,mapLayer(user,moduleId,id).imports?.[id]||{});
  }
  const complete=map.tiles.filter(t=>t.complete&&t.source==='native').map(tileId);
  return {version:map.version,hashes,complete,source:cache?.source||''};
}
function allowImport(user,options,map){
  if(!admin(user)){
    check(options.id&&options.folder&&!options.replace,'普通成员只能用 Xaero 文件夹增量更新已有底图',403);
    check(!options.name||options.name===map?.name,'只有管理员能修改底图名称',403);
    check(options.source,'请使用 Xaero 世界文件夹更新',403);
    check(!options.dimension||options.dimension==='overworld','目录维度由 Xaero 自动识别',403);
  }
  check(options.folder,'请选择 xaero/world-map 下的世界文件夹',422);
  check(/^[0-9a-f]{64}$/.test(options.source),'文件夹标识无效');
  if(options.id){
    check(map,'地图不存在',404);
    check(map.version===options.version,'底图已更新，请重新同步',409);
    const bound=get('map_cache',options.id)?.source;
    if(options.folder&&bound&&!options.replace)check(bound===options.source,'请选择对应世界的 Xaero 文件夹',409);
  }
}
export function storeImport(user,options,data) {
  return transaction(()=>{
    const map = options.id ? get('map',options.id) : {id:newId('map'), uploadedBy:user, version:0, tiles:[],pins:[]};
    check(map,'地图不存在',404);
    allowImport(user,options,map);
    if(!admin(user))check(!data.pins.length&&options.folder,'只能更新地表缓存',403);
    const bases=options.id?null:all('map');
    check(!bases||bases.length<20,'地图数量已达上限');
    const previousName=map.name,cache=get('map_cache',map.id)||{id:map.id,hashes:{}};
    map.name = text(options.name || map.name,56);
    if(admin(user)&&options.folder&&options.source)cache.source=options.source;
    else if(options.replace)delete cache.source;
    const tiles = new Map(map.tiles.map(t=>[tileId(t),t]));
    const previews=new Map((map.previews||[]).map(t=>[tileId(t),t]));
    if (options.replace && data.tiles.length) {
      const dims = new Set(data.tiles.map(t=>t.dimension));
      for(const key of Object.keys(cache.hashes))if(dims.has(key.replace(/^region:/,'').split(':',1)[0]))delete cache.hashes[key];
      for(const key of Object.keys(cache.masks||{}))if(dims.has(key.split(':',1)[0]))delete cache.masks[key];
      for (const [key,t] of tiles) if (dims.has(t.dimension)) {tileDelete.run(t.id);tiles.delete(key);}
      for(const [key,t] of previews)if(dims.has(t.dimension)){tileDelete.run(t.id);previews.delete(key);}
      delete cache.local;
    }
    for(const {key,complete} of data.promoted||[]){
      const t=tiles.get(key);
      if(t){t.source='native';if(complete)t.complete=true;}
    }
    for (const {png,...t} of data.tiles) {
      const id = newId('tile'), key = tileId(t);
      if (tiles.has(key)) tileDelete.run(tiles.get(key).id);
      tileInsert.run(id,map.id,png);
      tiles.set(key,{...t,id});
    }
    check(tiles.size<=2048,'单张地图最多 2048 块底图，请分图导入');
    map.tiles = [...tiles.values()].sort((a,b)=>b.scale-a.scale);
    for(const {png,...t} of data.previews||[]){
      const id=newId('tile'),key=tileId(t);
      if(previews.has(key))tileDelete.run(previews.get(key).id);
      tileInsert.run(id,map.id,png);previews.set(key,{...t,id});
    }
    map.previews=[...previews.values()];
    for(const [key,mask] of Object.entries(data.masks||{})){
      if(mask)(cache.masks??={})[key]=mask;
      else if(cache.masks)delete cache.masks[key];
    }
    const markers={};
    for(const [key,hash] of Object.entries(data.hashes||{})){
      if(key.endsWith('.txt'))markers[key]=hash;
      else cache.hashes[key]=hash;
    }
    put('map_cache',cache);
    const addedPins=importMarkers(user,options.moduleId,map.id,data.pins,markers);
    const summary={id:map.id,count:data.tiles.length,waypoints:addedPins,ignored:data.skipped,unchanged:data.unchanged||0};
    if(options.id&&!data.tiles.length&&map.name===previousName){
      if(data.promoted?.length)put('map',map);
      return {...summary,version:map.version};
    }
    map.version++;
    map.updatedAt=Date.now();
    put('map',map);
    // Bind waiting modules exactly once, in the same transaction as the
    // first successful import. Later imports must not change their base.
    if(bases?.length===0)for(const m of all('module')){
      if(m.type!=='map'||!m.config)continue;
      m.config.mapId=map.id;
      put('module',m);
    }
    audit(user,options.id?'更新底图':'导入地图',map.name);
    return {...summary,version:map.version};
  });
}
export async function importMap(user,url,receive) {
  check(!importing,'已有地图在处理，请稍候再试',409);
  const params = Object.fromEntries(url.searchParams);
  const id=params.id,map=id&&get('map',id);
  const options={id,moduleId:params.moduleId,name:params.name,folder:params.file==='xaero.pmap',replace:params.replace==='1',source:params.source||'',
    version:Number(params.version),dimension:params.dimension||'overworld'};
  allowImport(user,options,map);
  importing=true;
  try {
    const raw = await receive(MAX_UPLOAD);
    const opts={file:'xaero.pmap',dimension:options.dimension,surfaceOnly:!admin(user),allowEmpty:!!map&&!options.replace};
    if(map&&!options.replace){
      const manifest=mapManifest(id,user,options.moduleId);
      opts.known=manifest.hashes;opts.complete=manifest.complete;
      opts.previous=Object.fromEntries(map.tiles.map(t=>[tileId(t),t]));
      opts.previews=map.previews||[];
      opts.masks=get('map_cache',id)?.masks;
      opts.dbPath=join(dir,'pocket.sqlite');
    }
    const data = await convert(raw,opts);
    return storeImport(user,options,data);
  } finally {importing=false;}
}
export function mapChange(user,method,id,pinId,data) {
  const map=get('map',id);
  check(map,'地图不存在',404);
  if (pinId === undefined) {
    check(method==='DELETE' && admin(user) && !map.pins.length && !hasAnnotations(id),'只有管理员可以删除没有规划的底图',403);
    check(map.version===data.version,'底图已更新',409);
    check(all('map').length>1,'至少保留一张地图');
    db.prepare('DELETE FROM tiles WHERE map=?').run(id);
    forgetMarkerFiles(id);
    remove('map_cache',id);remove('map',id);audit(user,'移除地图',map.name);return {};
  }
  const layer=mapLayer(user,data.moduleId,id);
  const old=pinId && layer.pins.find(p=>p.mapId===id&&p.id===pinId);
  if (pinId) {
    check(old && canSee(old,user) && (old.by===user || (!old.owner&&admin(user))),'没有修改此标记的权限',403);
    check(old.version===data.version,'标记已更新，请刷新重试',409);
  }
  const owner=old ? old.owner : data.private ? user : null;
  let pin;
  if (method==='DELETE' && old) {
    layer.pins=layer.pins.filter(p=>p.id!==pinId);
    audit(user,'移除规划',old.label,owner||user);
  } else {
    check((!old && method==='POST') || (old && method==='PATCH'),'操作无效');
    check(old || layer.pins.length<1500,'该模块的规划数量已达上限');
    const kind=oneOf(data.kind,['point','line','area']);
    const min={point:1,line:2,area:3}[kind];
    check(Array.isArray(data.points) && data.points.length>=min && data.points.length<=(kind==='point'?1:256),'节点数量不正确');
    const points=data.points.map(p=>{
      check(Array.isArray(p) && p.length===3,'坐标格式不正确');
      return p.map(mapCoordinate);
    });
    check(new Set(points.map(p=>p[0]+','+p[2])).size>=min,'请放置不同的节点');
    pin={id:pinId||newId('pin'),mapId:id,by:old?.by||user,owner,label:text(data.label,128),kind,color:color(data.color),
      ...(data.textColor?{textColor:color(data.textColor)}:{}),
      dimension:oneOf(data.dimension,dimensions),points,at:Date.now(),version:(old?.version||0)+1};
    if (old) Object.assign(old,pin);
    else layer.pins.push(pin);
    audit(user,old?'调整规划':'新增规划',pin.label,owner||user);
  }
  saveLayer(layer);
  return {pin:pin&&{...pin,moduleId:layer.moduleId},owner};
}
