import {avatar,esc,icon} from './ui.js';
import {people} from './workflow.js';
import {pixel} from './pixels.js';

const grip='<i class="channel-grip" aria-hidden="true"></i>';
const title=(pic,name)=>pic+'<span>'+esc(name)+'</span>';
export const fixedNavigation=['channels','workspace','control'];

// The same ordered set powers the rail and both centers, including the first visit.
export function favoriteKeys({preferences,user,controlPlane,projects}){
  const {sidebar,channelOrder,projectPins}=preferences;
  const available=new Set([
    ...controlPlane.channels.filter(c=>c.visibility!=='admin').map(c=>'channel/'+c.id),
    ...projects.filter(p=>p.status!=='archived').map(p=>'projects/'+p.id)
  ]);
  const keys=sidebar?['root','channels','workspace'].flatMap(l=>sidebar[l]||[]):[
    ...[...(channelOrder?.main||[]),...(channelOrder?.more||[])].map(id=>'channel/'+id),
    ...(projectPins||[]).map(id=>'projects/'+id)
  ];
  if(!sidebar&&!keys.some(k=>available.has(k)))keys.push('channel/public','channel/workshop','channel/private-'+user.name);
  return [...new Set(keys)].filter(key=>available.has(key));
}
const saveFavorites=(ctx,keys)=>ctx.prefs({sidebar:{root:[...fixedNavigation,...keys],channels:[],workspace:[]}});
export function setFavorite(ctx,key,enabled){
  const current=favoriteKeys(ctx.s);
  if(current.includes(key)===enabled)return Promise.resolve();
  return saveFavorites(ctx,enabled?[...current,key]:current.filter(k=>k!==key));
}
// A favorite update should not replace cards, restart their animations or steal focus.
export function syncFavoriteButtons(root,state){
  const pinned=new Set(favoriteKeys(state));
  for(const button of root.querySelectorAll('button.center-favorite,button.oa-card-favorite')){
    const channel=button.dataset.favorite;
    const selected=pinned.has(channel||'projects/'+button.dataset.id);
    if(button.ariaPressed===String(selected))continue;
    button.ariaPressed=String(selected);
    button.ariaLabel=selected?'取消收藏':channel?'收藏频道':'收藏项目';
  }
}

export function navigation(nav,ctx,onError){
  let order=[],signature='',drag=null,pending=false,skip=false,frame=0;
  const rail=nav.closest('#sidebar'),tip=document.createElement('div');
  const drop=document.createElement('div');
  drop.className='rail-unpin';
  drop.innerHTML=icon('trash',21)+'<span>移出侧栏</span>';
  drop.hidden=true;
  rail.querySelector('.rail-base').append(drop);
  tip.className='rail-hint';tip.hidden=true;tip.setAttribute('aria-hidden','true');
  document.body.append(tip);
  const hideTip=()=>{tip.hidden=true;};
  function hintAt(e){
    const item=e.target.closest('.nav-link,.brand a,#account,#fold');
    if(!item||!document.body.classList.contains('folded')||!matchMedia('(min-width:901px)').matches||
       drag?.ghost||e.buttons||e.pointerType==='touch'||e.type==='focusin'&&!item.matches(':focus-visible'))return hideTip();
    const box=item.getBoundingClientRect();
    tip.textContent=item.ariaLabel||item.querySelector('.who strong')?.textContent||item.textContent.trim();
    tip.hidden=false;
    tip.style.left=rail.getBoundingClientRect().right+7+'px';
    tip.style.top=Math.max(5,Math.min(innerHeight-tip.offsetHeight-5,box.top+(box.height-tip.offsetHeight)/2))+'px';
  }
  for(const event of ['pointerover','focusin'])rail.addEventListener(event,hintAt);
  for(const event of ['pointerout','pointerdown','focusout','click'])rail.addEventListener(event,hideTip);
  window.addEventListener('resize',hideTip);
  window.addEventListener('blur',hideTip);
  nav.addEventListener('scroll',hideTip,{passive:true});
  const rows=()=>Array.from(nav.querySelectorAll('[data-entry]'));
  function render(){
    const {controlPlane,projects,user}=ctx.s;
    const route=ctx.view.startsWith('projects/')?ctx.view.split('/').slice(0,2).join('/'):ctx.view;
    const keys=favoriteKeys(ctx.s),pinned=new Set(keys);
    const items=new Map();
    for(const c of controlPlane.channels)if(pinned.has('channel/'+c.id))items.set('channel/'+c.id,[c.profile?.name||c.name,c.id==='public'?'globe':c.id==='workshop'?'factory':'radio',c.profile]);
    for(const p of projects)if(pinned.has('projects/'+p.id))items.set('projects/'+p.id,[p.name,'projects',null,p.tasks.some(t=>t.status!=='done'&&people(t).includes(user.name))]);
    const next=JSON.stringify([user.superuser,keys.map(key=>[key,...items.get(key)])]);
    // A route change only updates the selected link. Rebuilding the list or scrolling
    // to the project center here would pull the user away from the row just clicked.
    if(signature!==next){
      hideTip();finish();signature=next;order=keys;
      const link=key=>{
        const [name,pic,profile,todo]=items.get(key);
        const meta=key.startsWith('channel/')?'data-channel="'+esc(key.slice(8))+'"':'data-project="'+esc(key.slice(9))+'"';
        const art=profile?avatar(name,profile):pixel(pic,24);
        const picHtml=todo?'<i class="nav-todo" aria-hidden="true">'+art+'</i>':art;
        return '<a class="nav-link" href="#'+esc(key)+'" data-entry="'+esc(key)+'" data-favorite="true" '+meta+
          (todo?' aria-description="有我的未完成任务"':'')+' draggable="false" aria-label="'+esc(name)+'" aria-keyshortcuts="Delete Alt+ArrowUp Alt+ArrowDown">'+title(picHtml,name)+grip+'</a>';
      };
      const fixed=(id,name,pic)=>'<a class="nav-link nav-fixed" href="#'+id+'" data-fixed="true" aria-label="'+name+'">'+title(pixel(pic,24),name)+'</a>';
      const pos=nav.scrollTop;
      nav.innerHTML='<div class="nav-root" data-lane="root">'+
        fixed('channels','频道中心','radio')+fixed('projects','项目中心','workbench')+fixed('control','管理中心','computer')+
        (user.superuser?fixed('users','用户管理','users')+fixed('modules','模块管理','modules'):'')+
        (keys.length?'<div class="nav-separator" role="separator"></div>':'')+keys.map(link).join('')+'</div>';
      nav.scrollTop=pos;
    }
    const current=route.startsWith('projects/')&&!pinned.has(route)?'projects':route;
    for(const link of nav.querySelectorAll('.nav-link')){
      if(link.hash==='#'+current){
        if(!link.hasAttribute('aria-current'))link.setAttribute('aria-current','page');
      }else if(link.hasAttribute('aria-current'))link.removeAttribute('aria-current');
    }
  }
  async function move(key,index,keyboard=false){
    if(pending||!order.includes(key))return;
    const from=order.indexOf(key),keys=order.filter(id=>id!==key);
    if(index!==null){
      if(index===from||index<0||index>keys.length)return;
      keys.splice(index,0,key);
    }
    pending=true;
    try{
      await saveFavorites(ctx,keys);
      if(keyboard){
        const el=rows()[Math.min(index??from,keys.length-1)]||nav.querySelector('.nav-fixed:last-of-type');
        el?.focus({preventScroll:true});
        el?.scrollIntoView({block:'nearest'});
      }
    }catch(e){onError(e);}
    finally{pending=false;}
  }
  function target(){
    const {x,y,row}=drag,rect=nav.getBoundingClientRect(),bin=drop.getBoundingClientRect();
    if(x>=bin.left&&x<=bin.right&&y>=bin.top&&y<=bin.bottom)return {remove:true};
    if(x<rect.left||x>rect.right||y<rect.top-10||y>rect.bottom+10)return null;
    const roots=rows().filter(el=>el!==row);
    if(!roots.length)return null;
    let i=0;
    for(const el of roots){
      const r=el.getBoundingClientRect();
      if(y<r.top+r.height/2)break;
      i++;
    }
    return {i,top:roots[i]?.getBoundingClientRect().top??roots.at(-1).getBoundingClientRect().bottom};
  }
  function track(){
    const d=drag;if(!d?.ghost)return;
    const r=nav.getBoundingClientRect(),hit=target(),remove=!!hit?.remove;
    d.ghost.style.transform='translate3d('+(d.x-d.ox)+'px,'+(d.y-d.oy)+'px,0)';
    if(remove!==drop.classList.contains('over')){
      drop.classList.toggle('over',remove);
      drop.querySelector('span').textContent=remove?'松开移除':'移出侧栏';
      d.ghost.classList.toggle('unpinning',remove);
    }
    d.line.hidden=!hit||remove||!d.moved;
    if(!d.line.hidden){
      d.line.style.left=r.left+10+'px';d.line.style.width=nav.clientWidth-20+'px';
      d.line.style.top=Math.max(r.top,Math.min(hit.top-2,r.bottom-3))+'px';
    }
    const dy=d.y<r.top+25?-7:d.y>r.bottom-25?7:0;
    if(!frame&&dy&&hit&&!remove&&d.moved){
      const old=nav.scrollTop;nav.scrollTop+=dy;
      if(old!==nav.scrollTop)frame=requestAnimationFrame(()=>{frame=0;track();});
    }
  }
  function start(d){
    if(drag!==d||d.ghost||!d.row.isConnected)return;
    clearTimeout(d.timer);
    const box=d.row.getBoundingClientRect();
    d.ox=d.startX-box.left;d.oy=d.startY-box.top;
    if(d.pointer!=null)d.row.setPointerCapture(d.pointer);
    d.ghost=d.row.cloneNode(true);d.ghost.removeAttribute('href');d.ghost.inert=true;
    d.ghost.removeAttribute('data-entry');d.ghost.classList.add('channel-ghost');
    d.ghost.style.width=box.width+'px';
    d.line=document.createElement('i');d.line.className='channel-insert';
    document.body.append(d.ghost,d.line);
    d.row.classList.add('moving-channel');nav.classList.add('sorting');
    drop.hidden=false;
    track();
  }
  function finish(commit=false){
    const d=drag;if(!d)return;
    clearTimeout(d.timer);
    const hit=commit&&d.ghost&&d.moved&&d.row.isConnected?target():null;
    drag=null;if(!d.ghost)return;
    skip=true;cancelAnimationFrame(frame);frame=0;
    if(d.pointer!=null&&d.row.hasPointerCapture(d.pointer))d.row.releasePointerCapture(d.pointer);
    d.row.classList.remove('moving-channel');nav.classList.remove('sorting');
    drop.hidden=true;drop.classList.remove('over');drop.querySelector('span').textContent='移出侧栏';
    d.ghost.remove();d.line.remove();
    if(hit)move(d.key,hit.remove?null:hit.i);
  }
  nav.addEventListener('dragstart',e=>e.preventDefault());
  nav.addEventListener('contextmenu',e=>{
    if(drag?.ghost||(drag?.touch!=null||e.pointerType==='touch')&&e.target.closest('[data-entry]'))e.preventDefault();
  });
  function prepare(target,x,y,ids,waitForHold){
    skip=false;
    const row=target.closest('[data-entry]');
    if(!row||pending||drag)return;
    const d=drag={row,key:row.dataset.entry,...ids,x,y,startX:x,startY:y,
      waitForHold:waitForHold&&!target.closest('.channel-grip')};
    d.timer=setTimeout(()=>start(d),380);
  }
  function moveDrag(d,x,y){
    if(!d.row.isConnected){finish();return;}
    d.x=x;d.y=y;
    if(!d.moved){
      if(Math.hypot(x-d.startX,y-d.startY)<(d.waitForHold?9:6))return;
      if(!d.ghost&&d.waitForHold){finish();return;}
      d.moved=true;
    }
    if(!d.ghost)start(d);else track();
  }
  // iOS/Android may cancel Pointer Events after a hold. The original touch
  // continues to target this row, including when the finger is over the bin.
  nav.addEventListener('touchstart',e=>{
    if(e.touches.length!==1){finish();return;}
    const t=e.touches[0];
    if(drag?.pointer!=null&&drag.finger)finish();
    prepare(e.target,t.clientX,t.clientY,{touch:t.identifier},true);
  },{passive:true});
  nav.addEventListener('touchmove',e=>{
    const d=drag;if(d?.touch==null)return;
    const t=e.touches[0];
    if(e.touches.length!==1||t.identifier!==d.touch){finish();return;}
    moveDrag(d,t.clientX,t.clientY);
    if(d.ghost&&e.cancelable)e.preventDefault();
  },{passive:false});
  nav.addEventListener('touchend',e=>{
    if(drag?.touch==null)return;
    const t=Array.from(e.changedTouches).find(t=>t.identifier===drag.touch);
    if(!t)return;
    if(drag.ghost&&e.cancelable)e.preventDefault();
    drag.x=t.clientX;drag.y=t.clientY;finish(true);
  },{passive:false});
  nav.addEventListener('touchcancel',()=>{if(drag?.touch!=null)finish();},{passive:true});
  nav.addEventListener('pointerdown',e=>{
    if(!e.isPrimary||e.button||e.ctrlKey||e.metaKey||e.shiftKey)return;
    const finger=e.pointerType==='touch';
    if(finger&&'ontouchstart' in window)return;
    prepare(e.target,e.clientX,e.clientY,{pointer:e.pointerId,finger},finger);
  });
  window.addEventListener('pointermove',e=>{
    const d=drag;if(!d||e.pointerId!==d.pointer)return;
    if(!d.finger&&!(e.buttons&1)){finish();return;}
    moveDrag(d,e.clientX,e.clientY);
  });
  window.addEventListener('pointerup',e=>{if(drag?.pointer===e.pointerId){drag.x=e.clientX;drag.y=e.clientY;finish(true);}});
  window.addEventListener('pointercancel',e=>{if(drag?.pointer===e.pointerId)finish();});
  nav.addEventListener('lostpointercapture',e=>{if(drag?.pointer===e.pointerId)finish();});
  for(const type of ['blur','resize'])window.addEventListener(type,()=>finish());
  window.addEventListener('keydown',e=>{if(e.key==='Escape'&&drag)finish();});
  nav.addEventListener('click',e=>{
    if(skip&&e.detail||e.target.closest('.channel-grip')){
      e.preventDefault();e.stopImmediatePropagation();skip=false;
    }
  },true);
  nav.addEventListener('keydown',e=>{
    const el=e.target.closest('[data-entry]');
    if(!el||pending||drag||e.repeat)return;
    const key=el.dataset.entry,i=order.indexOf(key);
    if(e.key==='Delete'){e.preventDefault();move(key,null,true);}
    else if(e.altKey&&['ArrowUp','ArrowDown'].includes(e.key)){
      e.preventDefault();move(key,i+(e.key==='ArrowUp'?-1:1),true);
    }
  });
  return {render,reset(){hideTip();finish();signature='';order=[];nav.scrollTop=0;}};
}
