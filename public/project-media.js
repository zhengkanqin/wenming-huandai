import {$,$$,esc,icon,errorText,options,dimensions} from './ui.js';
import {makeAtlas} from './atlas.js';

const action=(k,pic,name,cls='icon-btn')=>`<button type="button" class="${cls}" data-media="${k}" aria-label="${esc(name)}">${icon(pic,17)}${cls.includes('icon-btn')?'':esc(name)}</button>`;
export const imageURL=(id,small=false)=>'/api/project-files/'+encodeURIComponent(id)+(small?'?thumb=1':'');
const photoSrc=a=>a.url||imageURL(a.asset,true);
const overlay=(cls,html)=>{
  const el=document.createElement('dialog');el.className='oa-overlay '+cls;
  el.innerHTML=html;document.body.append(el);el.showModal();
  el.addEventListener('close',()=>el.remove(),{once:true});
  return el;
};
export function closeProjectLayers(){for(const el of $$('.oa-overlay'))el.close();}
export function viewPhotos(photos,index=0){
  const items=photos.map(p=>typeof p==='string'?{asset:p,name:''}:p);
  const layer=overlay('oa-lightbox',`<header><strong></strong><small></small>${action('exit','close','关闭')}</header>
    <figure>${action('prev','left','上一张')}<img alt="">${action('next','right','下一张')}</figure>`);
  const show=()=>{
    const p=items[index],img=$('img',layer);
    img.onerror=()=>errorText(Error('图片无法预览，请下载原文件查看'));
    img.src=p.url||imageURL(p.asset);img.alt=p.name||'汇报图片';
    $('strong',layer).textContent=p.name||'进度照片';$('small',layer).textContent=(index+1)+' / '+items.length;
    for(const el of $$('figure button',layer))el.hidden=items.length===1;
  };
  const step=d=>{index=(index+items.length+d)%items.length;show();};
  layer.onclick=e=>{
    const key=e.target.closest('button')?.dataset.media;
    if(key==='exit')layer.close();if(key==='prev')step(-1);if(key==='next')step(1);
  };
  layer.onkeydown=e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();step(e.key==='ArrowLeft'?-1:1);}};
  show();
  return layer;
}

// Supply only a read-only tile list and the working copy of this drawing.
// No channel, gateway, shared pin or global map write API is reachable here.
export function attachPlan(maps,root,item,settings={}){
  const base=maps.find(m=>m.id===item.mapId),editable=!!settings.editable;
  const map={id:'plan',name:item.name,tiles:base?.tiles||[],previews:base?.previews||[],version:1,pins:item.pins};
  const plan={
    editable,onError:settings.error||errorText,
    savePin(data,old){
      const {points,label,color,textColor,kind,dimension}=data;
      const n={point:1,line:2,area:3}[kind];
      if(!label.trim())throw Error('请填写标注名称');
      if(points.length>(kind==='point'?1:256)||new Set(points.map(p=>p[0]+','+p[2])).size<n)throw Error('请放置不同的节点');
      if(!old&&map.pins.length>=256)throw Error('标注已达上限');
      const pin={id:old?.id||crypto.randomUUID(),label:label.trim(),points,kind,dimension,color,
        ...(textColor?{textColor}:{}),version:++map.version};
      if(old)Object.assign(old,pin);else map.pins.push(pin);
      settings.change?.();return {pin};
    },
    removePin(pin){const i=map.pins.indexOf(pin);if(i>=0)map.pins.splice(i,1);map.version++;settings.change?.();}
  };
  root.classList.add('oa-plan');root.classList.toggle('read-plan',!editable);
  const view=makeAtlas({s:{maps:[map],gateways:[],user:{}},sources:new Map()},root,plan);
  view.refresh({type:'map',name:item.name,config:{mapId:map.id,links:[],dimension:item.dimension,camera:item.camera,
    lockInteraction:!!settings.preview,showControls:!settings.preview}},false);
  return view;
}
export function drawPlan(maps,existing,commit,index=1,admin=false){
  const base=(admin?maps.find(m=>m.tiles.length):maps.find(m=>m.id==='map-central'))||maps[0];
  const item=structuredClone(existing||{name:'项目地图 '+index,dimension:'overworld',mapId:base?.id||'',type:'map',pins:[]});
  const editable=!!commit;
  const sources=Object.fromEntries(maps.map(m=>[m.id,m.name]));
  if(!sources[item.mapId])item.mapId='';
  const layer=overlay('oa-drawing',`<header>
   ${icon('maps',22)}${editable?`<input name="drawingTitle" maxlength="64" aria-label="地图名称" value="${esc(item.name)}">
    ${admin?`<select name="source" aria-label="底图">${options({...sources,'':'空白坐标网格'},item.mapId)}</select>`:''}
    <select name="dimension" aria-label="维度">${options(dimensions,item.dimension)}</select>`:
     `<strong class="ellip">${esc(item.name)}</strong><span>${dimensions[item.dimension]}</span>`}
    ${action('quit','close','关闭地图')}</header>
    <div class="oa-sketch"></div><footer><span data-count></span><span role="alert" class="error grow"></span>
    ${editable?`<label class="check"><input type="checkbox" name="fixed" ${item.camera?'checked':''}>固定当前视角</label>${action('apply','check','收录地图','btn primary')}`:action('quit','check','完成','btn primary')}</footer>`);
  let atlas,changed=false;
  const error=e=>$('.error',layer).textContent=e?.message||'';
  const count=()=>{$('[data-count]',layer).textContent=item.pins.length+' 处标注';};
  function mount(){
    const root=$('.oa-sketch',layer);
    atlas?.destroy();root.replaceChildren();count();
    atlas=attachPlan(maps,root,item,{editable,error,change:()=>{changed=true;error();count();}});
  }
  const allow=()=>!editable||!changed&&!atlas.dirty()||confirm('放弃这张地图的修改？');
  layer.oncancel=e=>{if(!allow())e.preventDefault();};
  layer.addEventListener('close',()=>atlas?.destroy(),{once:true});
  layer.onclick=e=>{
    const key=e.target.closest('[data-media]')?.dataset.media;
    if(key==='quit'&&allow())layer.close();
    if(key!=='apply')return;
    if(atlas.dirty())return error(Error('请先完成或取消当前标注'));
    const input=$('[name=drawingTitle]',layer);
    if(!input.value.trim()){input.focus();return error(Error('请填写地图名称'));}
    item.name=input.value.trim();
    if($('[name=fixed]',layer).checked)item.camera=atlas.camera();else delete item.camera;
    commit(item);layer.close();
  };
  if(editable){
    $('[name=drawingTitle]',layer).oninput=()=>{changed=true;};
    for(const el of $$('header select',layer))el.onchange=()=>{
      const field=el.name==='source'?'mapId':'dimension';
      if(atlas.dirty()){el.value=item[field];return error(Error('请先完成或取消当前标注'));}
      item[field]=el.value;
      if(field==='dimension')for(const pin of item.pins)pin.dimension=item.dimension;
      changed=true;delete item.camera;$('[name=fixed]',layer).checked=false;mount();
    };
  }
  mount();
}

async function rasterize(file){
  if(!/^image\/(png|jpeg|webp|gif|avif|bmp)$/i.test(file.type))throw Error('请选择 PNG、JPEG、WebP 等图片');
  if(file.size>40*1048576)throw Error('原图过大，请换一张 40 MB 以内的图片');
  const src=await createImageBitmap(file,{imageOrientation:'from-image'}).catch(()=>null);
  if(!src||!src.width||!src.height)throw Error('无法读取该图片');
  const canvas=document.createElement('canvas'),ratio=Math.min(1,1920/Math.max(src.width,src.height));
  canvas.width=Math.max(1,Math.round(src.width*ratio));canvas.height=Math.max(1,Math.round(src.height*ratio));
  const g=canvas.getContext('2d');g.imageSmoothingQuality='high';
  g.drawImage(src,0,0,canvas.width,canvas.height);src.close();
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
  if(!blob)throw Error('图片处理失败');
  return {type:'image',name:file.name.replace(/\.[^.]*$/,'').slice(0,64)||'图片',blob,url:URL.createObjectURL(blob)};
}

export function mediaDraft(ctx,initial=[],reports=false,initialCover='',initialPosition='center center'){
  const items=structuredClone(initial),limit=reports?9:40,urls=new Set();
  let root,closed=false,busy=false,edited=false;
  let custom=initialCover&&(items.find(a=>a.asset===initialCover)||{asset:initialCover});
  let useCustom=!!custom,reorder,coverBusy=false,coverPosition=initialPosition||'center center';
  const html=`<div class="oa-media ${reports?'oa-report-pics':''}">
    <div class="pair"><h3>${reports?'照片':'项目图册'} <small></small></h3><div class="row tight">
    ${reports?'':action('map','maps','绘制地图','btn small')}
    ${action('pick','picture',reports?'添加照片':'上传图片','btn small')}</div></div>
    <input hidden type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif,image/bmp" multiple>
    <div class="oa-drafts"></div><div class="oa-media-error error" role="alert"></div></div>`;
  const render=()=>{
    if(!root||closed)return;
    $('h3 small',root).textContent=items.length+' / '+limit;
    for(const btn of $$('.pair button',root))btn.disabled=busy||items.length>=limit;
    const list=$('.oa-drafts',root);
    list.innerHTML=items.map((a,i)=>{
      const photo=a.type==='image';
      const thumb=photo?`<img src="${esc(photoSrc(a))}" alt="">`:icon('maps',22);
      return `<div class="oa-draft" data-index="${i}">
        ${reports?'':`<span class="oa-grip" data-grip aria-hidden="true">${icon('reorder',18)}<span>${i+1}</span></span>`}
        <button type="button" class="oa-photo" aria-label="${photo?'查看图片':'编辑地图'}" data-media="show">${thumb}</button>
        ${reports?'':`<div class="grow"><input aria-label="图册名称 ${i+1}" maxlength="64" required value="${esc(a.name)}">
        <small>${photo?'图片':dimensions[a.dimension]+'　'+a.pins.length+' 处标注'}</small></div>
        <div class="row tight">${photo?`<button type="button" data-media="cover" class="icon-btn oa-use-cover" aria-label="设为封面" aria-pressed="${useCustom&&custom===a}">${icon('picture',17)}<span>${useCustom&&custom===a?'封面':'设为封面'}</span></button>`:action('show','edit','编辑地图')}
        ${items.length>1?action('before','up','向前移动')+action('after','down','向后移动'):''}`}
        ${action('remove','close','移除')}${reports?'':'</div>'}</div>`;
    }).join('');
    if(!reports){
      const first=$('[data-media=before]',list),last=$$('[data-media=after]',list).at(-1);
      if(first)first.disabled=true;
      if(last)last.disabled=true;
    }
    if(busy)$('.oa-drafts',root).insertAdjacentHTML('beforeend','<span class="oa-loading" aria-label="处理中"></span>');
  };
  const inform=msg=>$('.oa-media-error',root).textContent=msg;
  function release(a){
    if(!a?.url||items.includes(a)||a===custom)return;
    URL.revokeObjectURL(a.url);urls.delete(a.url);
  }
  function setCover(a){
    const form=root.closest('form'),preview=$('[data-cover-custom]',form);
    const old=custom;
    if(a)custom=a;
    useCustom=!!a;
    if(a){
      for(const radio of $$('[name=theme]',form))radio.checked=false;
      preview.hidden=false;$('img',preview).src=photoSrc(a);$('img',preview).style.objectPosition=coverPosition;
    }
    const crop=$('[data-cover-position]',form);if(crop){crop.hidden=!a;for(const b of $$('[data-position]',crop))b.ariaPressed=String(b.dataset.position===coverPosition);}
    preview.ariaPressed=String(useCustom);release(old);render();
  }
  function mountCover(form){
    const select=$('[data-cover-pick]',form),file=$('[data-cover-file]',form),error=$('[data-cover-error]',form);
    $('[data-cover-custom]',form).onclick=()=>{setCover(custom);edited=true;};
    for(const radio of $$('[name=theme]',form))radio.onchange=()=>{setCover(null);edited=true;};
    select.onclick=()=>file.click();
    file.onchange=async()=>{
      const picked=file.files[0];file.value='';
      if(!picked||coverBusy)return;
      error.textContent='';coverBusy=select.disabled=true;
      try{
        const a=await rasterize(picked);
        if(closed)return URL.revokeObjectURL(a.url);
        urls.add(a.url);setCover(a);edited=true;
      }catch(e){error.textContent=e.message;}
      finally{coverBusy=select.disabled=false;}
    };
    if(custom)setCover(custom);
    const crop=$('[data-cover-position]',form);crop?.addEventListener('click',e=>{const b=e.target.closest('[data-position]');if(!b)return;coverPosition=b.dataset.position;setCover(custom);edited=true;});
  }
  function moveItem(i,to,focus){
    if(i===to||to<0||to>=items.length)return;
    items.splice(to,0,items.splice(i,1)[0]);edited=true;render();
    const row=$('[data-index="'+to+'"]',root);
    const btn=focus&&$('[data-media="'+focus+'"]:enabled',row);
    if(btn)btn.focus({preventScroll:true});
    row.scrollIntoView({block:'nearest'});
      row.animate([{backgroundColor:'#ceecbb',transform:'translateY('+(i<to?-6:6)+'px)'},{backgroundColor:'#fffdf3',transform:'none'}],{duration:240});
  }
  function mountSort(form){
    const list=$('.oa-drafts',root);
    list.onpointerdown=e=>{
      const handle=e.target.closest('[data-grip]');
      if(!handle||e.button||!e.isPrimary||items.length<2||busy||form.hasAttribute('aria-busy'))return;
      const row=handle.closest('[data-index]'),i=+row.dataset.index;
      e.preventDefault();list.setPointerCapture(e.pointerId);
      reorder={row,id:e.pointerId,i,to:i,start:e.clientY,scroll:list.scrollTop};
      row.classList.add('oa-grabbed');list.classList.add('oa-sorting');
    };
    list.onpointermove=e=>{
      if(!reorder||reorder.id!==e.pointerId)return;
      const {row,i,start,scroll}=reorder,b=list.getBoundingClientRect();
      if(e.clientY<b.top+30)list.scrollTop-=14;
      if(e.clientY>b.bottom-30)list.scrollTop+=14;
      const delta=e.clientY-start+list.scrollTop-scroll;
      const pitch=list.children[1].offsetTop-list.children[0].offsetTop;
      reorder.to=Math.max(0,Math.min(items.length-1,i+Math.round(delta/pitch)));
      row.style.transform='translateY('+delta+'px)';
      for(const [j,node] of [...list.children].entries()){
        if(row===node)continue;
        const step=j>i&&j<=reorder.to?-1:j<i&&j>=reorder.to?1:0;
        node.style.transform='translateY('+step*pitch+'px)';
      }
    };
    list.onpointerup=list.onpointercancel=list.onlostpointercapture=e=>{
      if(!reorder||reorder.id!==e.pointerId)return;
      const {i,to,row}=reorder;reorder=null;list.classList.remove('oa-sorting');row.classList.remove('oa-grabbed');
      for(const node of list.children)node.style.removeProperty('transform');
      if(e.type==='pointerup')moveItem(i,to);
    };
  }
  const add=async files=>{
    if(busy||closed||!files.length)return;
    if(files.length+items.length>limit)return inform(reports?'一次汇报最多添加 9 张照片':'最多收录 40 项');
    busy=true;render();inform('');
    try{
      for(const file of files){
        const a=await rasterize(file);
        if(closed){URL.revokeObjectURL(a.url);break;}
        urls.add(a.url);items.push(a);edited=true;
      }
    }catch(e){inform(e.message);}
    finally{busy=false;render();}
  };
  function mount(form){
    root=$('.oa-media',form);render();
    if(!reports){mountCover(form);mountSort(form);}
    const pick=$('[type=file]',root);
    pick.onchange=()=>{add([...pick.files]);pick.value='';};
    root.ondragover=e=>{e.preventDefault();e.dataTransfer.dropEffect='copy';root.classList.add('over');};
    root.ondragleave=()=>root.classList.remove('over');
    root.ondrop=e=>{e.preventDefault();root.classList.remove('over');add([...e.dataTransfer.files]);};
    form.addEventListener('paste',e=>{if(e.clipboardData.files.length){e.preventDefault();add([...e.clipboardData.files]);}},{signal:abort.signal});
    root.oninput=e=>{const el=e.target.closest('[data-index]');if(el){items[+el.dataset.index].name=e.target.value;edited=true;}};
    root.onclick=e=>{
      const k=e.target.closest('[data-media]')?.dataset.media;
      if(!k||busy||form.hasAttribute('aria-busy'))return;
      const i=Number(e.target.closest('[data-index]')?.dataset.index),item=items[i];
      if(k==='pick')return pick.click();
      if(k==='cover'){setCover(item);edited=true;return;}
      if(k==='map')return drawPlan(ctx.s.maps,null,a=>{items.push(a);edited=true;render();},items.filter(a=>a.type==='map').length+1,ctx.s.user.admin);
      if(k==='show'){
        if(item.type==='map')drawPlan(ctx.s.maps,item,a=>{items[i]=a;edited=true;render();},i+1,ctx.s.user.admin);
        else{const images=items.filter(a=>a.type==='image');viewPhotos(images,images.indexOf(item));}
        return;
      }
      if(k==='remove'){
        items.splice(i,1);release(item);
      }else if(k==='before'||k==='after')return moveItem(i,i+(k==='before'?-1:1),k);
      edited=true;render();inform('');
    };
  }
  async function serialize(){
    if(busy||coverBusy)throw Error('请等图片处理完成');
    if(items.some(a=>!a.name.trim()))throw Error('请填写图册名称');
    const pending=items.filter(a=>a.blob&&!a.asset);
    for(const [i,a] of pending.entries()){
      inform('上传中 '+(i+1)+' / '+pending.length);
      try{a.asset=(await ctx.api('project-images','POST',a.blob,true)).file.id;}
      finally{inform('');}
    }
    return items.map(({url,blob,...entry})=>reports?entry.asset:entry);
  }
  const abort=new AbortController();
  async function cover(){
    if(!useCustom)return '';
    if(!custom.asset)custom.asset=(await ctx.api('project-images','POST',custom.blob,true)).file.id;
    return custom.asset;
  }
  return {html,mount,serialize,cover,coverPosition:()=>coverPosition,changed:()=>edited,close:()=>{closed=true;abort.abort();for(const u of urls)URL.revokeObjectURL(u);}};
}
