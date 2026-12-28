import {$,$$,icon,esc,field,modal,errorText} from './ui.js';
import {side,initials,fromImage,raster,beadCrop,empty} from './beads.js';
import {itemIcon,itemName,picker} from './items.js';

// Profiles use a generated 32 × 32 bead avatar. Users can choose an uploaded
// image and its crop, but the bead raster is produced internally and is never
// exposed as an editable canvas.
export function editAvatar(ctx){
  const profile=ctx.s.user.profile||{};
  let selectedItem=profile.item||'',loading=false,generated=null,existingImage=null;
  let cropImage=null,cropData,cropState={zoom:1,x:0,y:0},frame=0,drag=null;
  const html=`<section class="avatar-studio">
    <div class="avatar-preview-panel">
      <div class="avatar-preview-frame">
        <canvas class="profile-preview" width="32" height="32" aria-label="头像预览"></canvas>
        <span class="profile-item-preview" hidden></span>
      </div>
      <div class="crop-view" hidden><canvas width="640" height="640" aria-label="拖动调整头像位置"></canvas></div>
    </div>
    <div class="avatar-tools">
      ${field('显示名称','name',profile.name,'required maxlength="32"')}
      <div class="avatar-options">
        <input hidden type="file" accept="image/png,image/jpeg,image/webp" aria-label="选择头像图片">
        <div class="two">
          <button type="button" class="btn small" data-avatar="upload">${icon('upload',15)}上传图片</button>
          <button type="button" class="btn small" data-avatar="item-picker" aria-expanded="false">${icon('search',15)}物品头像</button>
        </div>
        <div class="avatar-item-picker item-select" hidden></div>
        <div class="avatar-item-row" hidden>
          <span class="avatar-item-current" data-item-current></span>
          <button type="button" class="btn link small" data-avatar="item-clear">清除</button>
        </div>
        <button type="button" class="btn link small" data-avatar="default">恢复首字母</button>
      </div>
      <section class="avatar-crop" hidden>
        <header><b>裁剪头像</b><small>拖动取景</small></header>
        <label>缩放<input type="range" data-crop="zoom" min="1" max="8" step="0.01" value="1"><output>100%</output></label>
        <label>水平<input type="range" data-crop="x" min="-100" max="100" step="1" value="0"></label>
        <label>垂直<input type="range" data-crop="y" min="-100" max="100" step="1" value="0"></label>
        <div class="two"><button type="button" class="btn small" data-avatar="crop-cancel">取消裁剪</button>
        <button type="button" class="btn small primary" data-avatar="crop-apply">应用裁剪</button></div>
      </section>
    </div></section>`;
  const form=modal('编辑个人资料',html,{wide:true,close:release,save:async d=>{
    if(loading)throw Error('正在载入头像');
    if(cropImage)applyCrop();
    const update={name:d.name};
    if(selectedItem!==(profile.item||'')||cropData!==undefined)update.item=selectedItem;
    if(cropData!==undefined)update.cover=cropData;
    await ctx.mutate('preferences','PATCH',{profile:update},'个人资料已保存');
  }});
  const box=$('.avatar-studio',form),preview=$('.profile-preview',box),thumb=preview.getContext('2d');
  const itemPreview=$('.profile-item-preview',box),itemCurrent=$('[data-item-current]',box),itemPicker=$('.avatar-item-picker',box);
  const file=$('input[type=file]',box),crop=$('.avatar-crop',box),viewport=$('.crop-view',box),cropCanvas=$('canvas',viewport),cropG=cropCanvas.getContext('2d');
  const name=form.elements.namedItem('name');
  function renderPixels(pixels){thumb.putImageData(new ImageData(raster(pixels),side),0,0);}
  function paint(){
    if(cropImage)return;
    if(selectedItem){preview.hidden=true;itemPreview.hidden=false;itemPreview.innerHTML=itemIcon(selectedItem,48);}
    else{preview.hidden=false;itemPreview.hidden=true;if(generated)renderPixels(generated);else if(existingImage){thumb.clearRect(0,0,side,side);thumb.imageSmoothingEnabled=false;thumb.drawImage(existingImage,0,0,side,side);}else renderPixels(initials(name.value));}
    itemCurrent.parentElement.hidden=!selectedItem;
    itemCurrent.innerHTML=selectedItem?'<span class="ellip">'+esc(itemName(selectedItem))+'</span>':'';
  }
  function rect(){
    const {width:w,height:h}=cropImage,size=Math.min(w,h)/cropState.zoom;
    return {size,x:(w-size)*(100+cropState.x)/200,y:(h-size)*(100+cropState.y)/200};
  }
  function drawCrop(){
    if(frame||!cropImage)return;
    frame=requestAnimationFrame(()=>{
      frame=0;const r=rect(),d=cropCanvas.width;cropG.clearRect(0,0,d,d);cropG.drawImage(cropImage,r.x,r.y,r.size,r.size,0,0,d,d);
      renderPixels(fromImage(cropImage,r));
      for(const control of $$('[data-crop]',crop)){const key=control.dataset.crop;control.value=String(cropState[key]);control.disabled=key==='x'?r.size===cropImage.width:key==='y'&&r.size===cropImage.height;}
      $('output',crop).textContent=Math.round(cropState.zoom*100)+'%';
    });
  }
  function toggleCrop(active){
    crop.hidden=viewport.hidden=!active;
    $('.avatar-options',box).hidden=active;
    box.classList.toggle('cropping',active);
    if(active){preview.hidden=false;itemPreview.hidden=true;$('#dialog-content').scrollTop=0;}
    else paint();
  }
  function release(){cancelAnimationFrame(frame);frame=0;drag=null;cropImage?.close?.();cropImage=null;if(box?.isConnected)toggleCrop(false);}
  function resetCrop(){cropState={zoom:1,x:0,y:0};drag=null;drawCrop();}
  function applyCrop(){
    if(!cropImage)return;
    const r=rect(),cover=document.createElement('canvas'),cg=cover.getContext('2d');
    let size=Math.min(4096,Math.max(1,Math.round(r.size))),data;
    // Keep the original crop resolution whenever it fits the upload limit.
    for(;;){
      cover.width=cover.height=size;
      cg.imageSmoothingQuality='high';
      cg.drawImage(cropImage,r.x,r.y,r.size,r.size,0,0,size,size);
      data=cover.toDataURL('image/png');
      if(data.length<=16*1024*1024+22)break;
      size=Math.floor(size*.8);
    }
    const pixels=beadCrop(cg.getImageData(0,0,size,size).data,size);
    if(pixels.every(v=>v===empty))throw Error('头像不能完全透明');
    cropData=data;generated=pixels;selectedItem='';existingImage=null;
    release();
  }
  async function decode(source){
    if(typeof createImageBitmap==='function')try{return await createImageBitmap(source);}catch{}
    const url=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(reader.error);reader.readAsDataURL(source);});
    const img=new Image();img.src=url;await img.decode();return img;
  }
  async function load(source){
    loading=true;$('#modal-error').textContent='';$('[data-avatar=upload]',box).disabled=true;
    try{
      if(source.size>12*1024*1024)throw Error('图片不能超过 12 MB');
      const image=await decode(source);
      if(!box.isConnected){image.close?.();return;}
      cropImage=image;toggleCrop(true);resetCrop();
    }catch(e){if(box.isConnected)errorText(Error(e.message.includes('12 MB')?e.message:'无法读取头像图片'));}
    finally{loading=false;$('[data-avatar=upload]',box).disabled=false;}
  }
  cropCanvas.onpointerdown=e=>{if(e.button||!cropImage)return;cropCanvas.setPointerCapture(e.pointerId);drag={id:e.pointerId,x:e.clientX,y:e.clientY,origin:{...cropState}};};
  cropCanvas.onpointermove=e=>{if(drag?.id!==e.pointerId)return;const {size}=rect(),factor=200*size/cropCanvas.getBoundingClientRect().width;for(const [k,v,n] of [['x',e.clientX,cropImage.width],['y',e.clientY,cropImage.height]])cropState[k]=n===size?0:Math.max(-100,Math.min(100,drag.origin[k]-(v-drag[k])*factor/(n-size)));drawCrop();};
  cropCanvas.onlostpointercapture=cropCanvas.onpointercancel=cropCanvas.onpointerup=e=>{if(drag?.id===e.pointerId)drag=null;};
  cropCanvas.addEventListener('wheel',e=>{if(!cropImage||e.ctrlKey)return;e.preventDefault();cropState.zoom=Math.max(1,Math.min(8,cropState.zoom*(e.deltaY>0?1/1.1:1.1)));drawCrop();},{passive:false});
  file.onchange=()=>{const source=file.files[0];file.value='';if(source&&!loading)load(source);};
  crop.oninput=e=>{const key=e.target.dataset.crop;if(key){cropState[key]=Number(e.target.value);drawCrop();}};
  name.oninput=()=>{if(!generated&&!selectedItem)paint();};
  box.onclick=e=>{
    const b=e.target.closest('button[data-avatar]');if(!b||loading)return;const action=b.dataset.avatar;
    $('#modal-error').textContent='';
    const select=$('[data-avatar=item-picker]',box);
    const showItems=action==='item-picker'&&itemPicker.hidden;
    itemPicker.hidden=!showItems;select.ariaExpanded=String(showItems);
    if(action==='upload')file.click();
    else if(action==='crop-apply'){try{applyCrop();}catch(err){errorText(err);}}
    else if(action==='crop-cancel')release();
    else if(action==='default'){selectedItem='';existingImage=null;generated=null;cropData=null;paint();}
    else if(showItems)picker(itemPicker,selectedItem,id=>{
      selectedItem=id;itemPicker.hidden=true;select.ariaExpanded='false';paint();
    },{iconsOnly:true});
    else if(action==='item-clear'){selectedItem='';paint();}
  };
  if(profile.image){
    const image=new Image();
    image.onload=()=>{if(box.isConnected&&cropData===undefined){existingImage=image;paint();}};
    image.src=profile.image;
  }
  paint();
}
