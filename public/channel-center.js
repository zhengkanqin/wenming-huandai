import {$,esc,icon,mast,toast,errorText,modal,avatar} from './ui.js';
import {favoriteKeys,setFavorite,syncFavoriteButtons} from './navigation.js';

const positions={nw:[0,0],n:[.5,0],ne:[1,0],w:[0,.5],c:[.5,.5],e:[1,.5],sw:[0,1],s:[.5,1],se:[1,1]};
const positionOptions=Object.entries({nw:'左上',n:'上方',ne:'右上',w:'左侧',c:'居中',e:'右侧',sw:'左下',s:'下方',se:'右下'})
  .map(([value,label])=>`<option value="${value}">${label}</option>`).join('');

async function cropCover(file,position='c'){
  if(!file)return '';
  const src=await createImageBitmap(file,{imageOrientation:'from-image'});
  const size=Math.min(src.width,src.height),[px,py]=positions[position]||positions.c;
  const x=Math.max(0,Math.min(src.width-size,(src.width-size)*px));
  const y=Math.max(0,Math.min(src.height-size,(src.height-size)*py));
  const canvas=document.createElement('canvas');canvas.width=256;canvas.height=256;
  const c=canvas.getContext('2d');c.imageSmoothingEnabled=true;
  c.drawImage(src,x,y,size,size,0,0,256,256);src.close?.();
  return canvas.toDataURL('image/png');
}

function ownerName(ctx,c){
  const p=c.owner&&ctx.s.profiles?.[c.owner];
  return p?.name||c.owner||'公共';
}
function coverMarkup(ctx,c,large=false){
  if(c.cover)return `<span class="channel-cover"><img loading="lazy" decoding="async" src="${esc(c.cover)}" alt=""></span>`;
  if(c.visibility==='public')return `<span class="channel-cover channel-cover-radio">${icon('radio',large?34:27)}</span>`;
  return `<span class="channel-cover">${avatar(ownerName(ctx,c),ctx.s.profiles?.[c.owner]||{})}</span>`;
}

function channelForm(ctx,c){
  const editing=!!c;
  const current=c?.cover?`<img src="${esc(c.cover)}" alt="">`:coverMarkup(ctx,c||{owner:ctx.s.user.name,visibility:'private'});
  const title=editing?'编辑频道':'新建频道';
  const html=`<div class="channel-edit-form">
    <label>频道名称<input name="name" value="${esc(c?.name||'')}" maxlength="64" required autocomplete="off"></label>
    ${!editing?'<label>频道范围<select name="visibility"><option value="private">私有</option><option value="public">公开</option></select></label>':''}
    <div class="channel-cover-editor">
      <div class="channel-cover-preview" data-cover-preview>${current}</div>
      <div class="channel-cover-tools"><label class="file-picker">更换封面<input type="file" name="cover" accept="image/png,image/jpeg,image/webp"></label>
      <label>裁剪位置<select name="position">${positionOptions}</select></label>
      <small>正方形封面，未设置时使用频道所有者头像</small></div>
    </div>
  </div>`;
  modal(title,html,{label:editing?'保存':'创建',save:async(d,_fd,form)=>{
    const file=form.elements.cover.files[0];
    const body={name:d.name};
    if(!editing)body.visibility=d.visibility||'private';
    if(file)body.cover=await cropCover(file,d.position);
    const result=await ctx.mutate('control/channels'+(editing?'/'+encodeURIComponent(c.id):''),editing?'PATCH':'POST',body,'频道已保存');
    ctx.go('channel/'+result.channel.id);
  },onOpen:form=>{
    const input=form.elements.cover,position=form.elements.position,preview=form.querySelector('[data-cover-preview]');
    const refresh=async()=>{
      const file=input.files[0];if(!file)return;
      try{preview.innerHTML=`<img src="${esc(await cropCover(file,position.value))}" alt="">`;}catch(e){errorText(e);}
    };
    input.addEventListener('change',refresh);position.addEventListener('change',refresh);
  }});
}

export function makeChannelCenter(ctx,screen){
  let dead=false,signature='';
  screen.innerHTML=`<div class="page-head channel-center-head"><button type="button" class="mobile-menu icon-btn" data-act="drawer" aria-label="打开导航">${icon('menu',22)}</button>${mast('频道中心')}<div class="row channel-center-actions"><label class="center-search">${icon('search',17)}<input type="search" aria-label="搜索频道" placeholder="搜索频道"></label><button type="button" class="btn primary" data-new-channel>${icon('add',16)}新建频道</button></div></div><div class="channel-sections"></div>`;
  const search=$('.center-search input',screen),sections=$('.channel-sections',screen);
  function draw(){
    if(dead)return;
    const channels=ctx.s.controlPlane.channels.filter(c=>c.visibility!=='admin');
    const q=search.value.trim().toLowerCase();
    const visible=channels.filter(c=>!q||[c.name,c.owner,ownerName(ctx,c)].join(' ').toLowerCase().includes(q));
    const next=JSON.stringify(visible.map(c=>[c.id,c.name,c.owner,c.visibility,c.cover,c.canManage,ctx.s.profiles?.[c.owner]]));
    if(next===signature){syncFavoriteButtons(sections,ctx.s);return;}
    signature=next;
    const favorites=new Set(favoriteKeys(ctx.s));
    const mine=c=>c.visibility!=='public'&&c.owner===ctx.s.user.name;
    const groups=[
      ['我的频道',visible.filter(mine)],
      ['其他频道',visible.filter(c=>!mine(c))]
    ].filter(([,list])=>list.length);
    sections.innerHTML=`${groups.map(([title,list])=>`<section class="channel-section"><header><h2>${title}</h2><em>${list.length}</em></header><div class="channel-grid">${list.map(c=>{const key='channel/'+c.id,star=favorites.has(key),ownPrivate=c.id==='private-'+c.owner,canEdit=!ownPrivate&&(c.owner===ctx.s.user.name||c.canManage);return `<article class="channel-card panel"><a href="#channel/${esc(c.id)}" class="channel-card-link"><div class="channel-card-cover">${coverMarkup(ctx,c,true)}</div></a><div class="channel-card-footer"><a href="#channel/${esc(c.id)}" class="channel-card-text"><strong>${esc(c.name)}</strong><small>${esc(ownerName(ctx,c))}</small></a><button type="button" class="icon-btn center-favorite" data-favorite="${esc(key)}" aria-label="${star?'取消收藏':'收藏频道'}" aria-pressed="${star}">${icon('star',16)}</button></div>${canEdit?`<div class="channel-card-actions"><button type="button" class="icon-btn" data-edit-channel="${esc(c.id)}" aria-label="编辑频道">${icon('edit',16)}</button></div>`:''}</article>`;}).join('')||'<div class="channel-empty">没有频道</div>'}</div></section>`).join('')}`;
  }
  function click(e){
    const add=e.target.closest('[data-new-channel]');
    if(add){channelForm(ctx,null);return;}
    const edit=e.target.closest('[data-edit-channel]');
    if(edit){
      const channel=ctx.s.controlPlane.channels.find(c=>c.id===edit.dataset.editChannel);
      if(channel)channelForm(ctx,channel);
      return;
    }
    const b=e.target.closest('button[data-favorite]');
    if(!b||b.disabled)return;
    const next=b.ariaPressed!=='true';
    b.disabled=true;
    setFavorite(ctx,b.dataset.favorite,next)
      .then(()=>{if(!dead)toast(next?'已收藏':'已取消收藏');})
      .catch(errorText).finally(()=>{b.disabled=false;});
  }
  search.oninput=draw;
  screen.addEventListener('click',click);
  draw();
  return {mount(){},update:draw,destroy(){dead=true;screen.removeEventListener('click',click);}};
}
