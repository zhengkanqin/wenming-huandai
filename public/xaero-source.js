import {folderFiles,compareEntries,packEntries,fingerprint,batchEntries,directoryWorlds,worldPath,worldError,validWorldName} from './folder.js';
import {icon,options} from './ui.js';

// Directory handles are structured-cloneable in browsers which implement
// showDirectoryPicker. They stay on this device and are scoped per account/map.
function remember(key,record){
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('valentin-map-sources',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('dirs');
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>{
      const db=request.result;
      try{
        const tx=db.transaction('dirs',record?'readwrite':'readonly'),store=tx.objectStore('dirs');
        const op=record?store.put(record,key):store.get(key);
        tx.oncomplete=()=>resolve(op.result);
        tx.onabort=()=>reject(tx.error);
      }finally{db.close();}
    };
  });
}

async function filesOf(handle){
  if(await handle.queryPermission({mode:'read'})!=='granted'&&await handle.requestPermission({mode:'read'})!=='granted')
    throw Error('需要重新授权此文件夹');
  const files=[];
  async function read(folder,path){
    for await(const child of folder.values()){
      if(/^(caves|__MACOSX|\.)/i.test(child.name))continue;
      if(child.kind==='directory'){await read(child,path+child.name+'/');continue;}
      if(!/\.(xwmc|txt|zip)$/i.test(child.name))continue;
      const source=await child.getFile();
      files.push({relativePath:path+child.name,size:source.size,source});
      if(files.length>4096)throw Error('文件过多，请选择单个世界');
    }
  }
  await read(handle,'');
  return files;
}
const short=n=>n<1024?Math.round(n)+' B':n<1048576?(n/1024).toFixed(1)+' KiB':(n/1048576).toFixed(1)+' MiB';
export const directoryFields=`<div class="world-folder">
  <div class="folder-tools"><button type="button" class="btn" data-folder-pick>${icon('folder',17)}<span>选择 xaero 文件夹</span></button>
    <button type="button" class="icon-btn" data-folder-info aria-label="如何选择世界文件夹">?</button></div>
  <input type="file" name="directory" webkitdirectory multiple hidden aria-label="xaero 文件夹">
  <label class="world-list" hidden>world-map 下的世界<select name="world"></select></label>
  <div class="dir-selected" hidden></div><small class="dir-summary" role="status"></small>
  <button type="button" class="btn link small" data-folder-forget hidden>取消记忆</button>
</div>`;

function folderHelp(root,user){
  const key='xaero-help-v1:'+user;
  const show=()=>{
    if(root.querySelector('dialog[open]'))return;
    const box=document.createElement('dialog');
    box.className='xaero-help';
    box.setAttribute('aria-label','选择 Xaero 世界');
    box.innerHTML=`<header>${icon('folder',21)}<h3>选择 Xaero 世界</h3></header>
      <p>找到服务器游戏目录下的 <b>xaero</b> 文件夹，选中它并允许读取。返回后，在 <b>world-map</b> 列表里选择当前服务器的世界。</p>
      <code>…&bsol;xaero&bsol;world-map&bsol;Multiplayer_example.org</code>
      <footer><button type="button" class="btn primary wide">知道了</button></footer>`;
    root.append(box);
    box.querySelector('button').onclick=()=>box.close();
    box.onclose=()=>{box.remove();try{localStorage.setItem(key,'1');}catch{}};
    box.showModal();
  };
  root.querySelector('[data-folder-info]').onclick=show;
  let first=true;
  try{first=!localStorage.getItem(key);}catch{}
  if(first)show();
}
async function worldsOf(handle){
  if(handle.name.toLowerCase()!=='xaero')throw Error(worldError);
  const folder=await handle.getDirectoryHandle('world-map').catch(()=>null);
  if(!folder)throw Error('xaero 下没有 world-map 文件夹');
  const list=new Map();
  for await(const world of folder.values()){
    if(world.kind==='directory'&&validWorldName(world.name))list.set(world.name,{name:world.name,handle:world});
  }
  if(!list.size)throw Error('xaero/world-map 下未找到世界');
  return list;
}

export function folderPicker(ctx,form,map,dim,moduleId){
  const root=form.querySelector('.world-folder'),picker=root.querySelector('[data-folder-pick]');
  const summary=root.querySelector('.dir-summary'),name=root.querySelector('.dir-selected'),file=form.elements.directory;
  const forget=root.querySelector('[data-folder-forget]'),admin=ctx.s.user.admin;
  const worlds=form.elements.world,submit=form.querySelector('[type=submit]');
  const user=ctx.s.user.name,key=id=>JSON.stringify([user,id]);
  let selected=null,scan=null,generation=0,choices=new Map();
  const status=message=>summary.textContent=message;
  const describe=()=>{
    name.hidden=forget.hidden=!selected;
    name.textContent=selected?.name||'';
    name.hidden||=!worlds.parentElement.hidden;
    submit.disabled=!selected||!scan&&!selected.handle;
    picker.querySelector('span').textContent=selected?'重新选择 xaero':'选择 xaero 文件夹';
    if(scan)status(scan.tiles+' 块地表缓存'+(scan.markers?'，'+scan.markers+' 个路标文件':'')+'，'+short(scan.bytes));
    else status(selected&&!selected.handle?'请重新选择这个文件夹':'');
  };
  const reset=()=>{
    generation++;selected=null;scan=null;choices=new Map();
    worlds.replaceChildren();worlds.parentElement.hidden=true;describe();
  };
  async function pick(source){
    const ticket=++generation;
    selected=null;scan=null;describe();
    if(!source)return;
    try{
      status('正在检查目录…');
      const files=source.handle?await filesOf(source.handle):source.files;
      if(ticket!==generation||!form.isConnected)return;
      scan=folderFiles(files,{surfaceOnly:!admin,scan:true});
      selected=source;describe();
      if(!map&&admin&&!form.elements.name.value)form.elements.name.value=source.name.slice(0,56);
    }catch(err){
      if(ticket===generation)status(err.name==='Error'?err.message:'无法读取文件夹，请重新选择');
    }
  }
  async function choose(list){
    const prior=selected?.name;
    reset();choices=list;
    const names=[...list.keys()].sort((a,b)=>a.localeCompare(b,'zh-CN',{numeric:true}));
    worlds.innerHTML=options({'':'选择世界',...Object.fromEntries(names.map(k=>[k,k]))},'');
    worlds.parentElement.hidden=false;
    const value=names.length===1?names[0]:list.has(prior)?prior:'';
    worlds.value=value;
    if(value)await pick(choices.get(value));
  }
  worlds.onchange=()=>pick(choices.get(worlds.value));
  describe();folderHelp(root,user);
  if(map)remember(key(map.id)).then(record=>{
    if(!generation&&record?.base===worldPath&&validWorldName(record.name)&&form.isConnected){selected=record;describe();}
  }).catch(()=>{});
  picker.onclick=async()=>{
    if(!window.showDirectoryPicker){file.click();return;}
    try{
      const handle=await window.showDirectoryPicker({id:'valentin-xaero-root',mode:'read'});
      await choose(await worldsOf(handle));
    }catch(e){
      if(e.name==='AbortError')return;
      if(['SecurityError','NotSupportedError','TypeError'].includes(e.name))return file.click();
      reset();status(e.name==='Error'?e.message:'文件夹不可用，请重新选择');
    }
  };
  file.onchange=async()=>{
    const files=Array.from(file.files);file.value='';
    if(!files.length)return;
    try{await choose(directoryWorlds(files));}
    catch(err){reset();status(err.message);}
  };
  forget.onclick=()=>{
    reset();
    if(map)remember(key(map.id),{}).catch(()=>{});
    form.elements.directory.value='';
  };
  async function upload({title,dimension=dim,replace=false}){
    if(!selected?.name||(!scan&&!selected.handle))throw Error('请选择 Xaero 世界文件夹');
    picker.disabled=forget.disabled=worlds.disabled=submit.disabled=true;
    try{
      const source=selected;
      if(!scan){
        status('正在读取 '+source.name);
        try{scan=folderFiles(await filesOf(source.handle),{surfaceOnly:!admin,scan:true});}
        catch(e){throw Error(e.name==='Error'?e.message:'请重新选择 Xaero 世界文件夹');}
      }
      const dirId=await fingerprint(source.name.trim().toLowerCase());
      let id=map?.id,version=map?.version,count=0,waypoints=0,bytes=0;
      const manifest=map?await ctx.api('maps/'+encodeURIComponent(id)+'/manifest?moduleId='+encodeURIComponent(moduleId)):null;
      if(manifest&&manifest.version!==version)throw Error('底图已更新，请重新打开');
      if(manifest?.source&&!replace&&manifest.source!==dirId)throw Error('请选择对应世界的 Xaero 文件夹');
      const last=map&&!replace?await remember(key(id)).catch(()=>null):null;
      const prior=last?.world===dirId&&last.version<=version?
        Object.fromEntries(Object.entries(last.hashes||{}).filter(([k])=>!k.endsWith('.txt')||last.moduleId===moduleId)):undefined;
      const {pending:next,hashes}=await compareEntries(scan.entries,replace?{}:manifest?.hashes,dimension,
        (n,total)=>status('比对 '+n+' / '+total),prior,replace?[]:manifest?.complete);
      if(replace&&(scan.tiles>640||next.length>1140||scan.bytes+128*1024>=128*1024*1024))
        throw Error('完整替换须一次完成，请缩小范围或改用增量更新');
      const batches=replace?[next]:batchEntries(next);
      const unchanged=scan.entries.length-next.length;
      for(const [index,batch] of batches.entries()){
        if(!form.isConnected)throw Error('已停止同步');
        const payload=packEntries(batch);
        status('同步 '+(index+1)+' / '+batches.length+'　'+short(payload.size));
        const q=new URLSearchParams({file:'xaero.pmap',source:dirId,dimension,moduleId,
          ...(admin?{name:title}:{}),...(id?{id,version}:{}),...(replace?{replace:1}:{})});
        const r=await ctx.api('maps/upload?'+q,'POST',payload,true);
        id=r.id;version=r.version;count+=r.count;waypoints+=r.waypoints;bytes+=payload.size;
      }
      // Commit the local baseline only after the last accepted batch.
      const record={base:worldPath,name:source.name,world:dirId,handle:source.handle,version,hashes,moduleId};
      await remember(key(id),record).catch(()=>{});
      return {id,count,waypoints,unchanged,bytes,version};
    }catch(e){status(e.message);scan=selected?.handle?null:scan;throw e;}
    finally{picker.disabled=forget.disabled=worlds.disabled=submit.disabled=false;}
  }
  return {upload,root};
}
