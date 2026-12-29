import {navigation} from './navigation.js';
import {editAvatar} from './avatar.js';
import {$,icon,esc,ib,avatar,hydrateItemAvatars,modal,toast,closeModal,errorText} from './ui.js';
import {loadItems} from './items.js';
import {request} from './request.js';
import {makeProjects,isProjectRoute} from './projects.js';
import {makeBoard} from './board.js';
import {positions} from './position.js';
import {makeControl} from './control.js';
import {makeChannelCenter} from './channel-center.js';
import {makeUsers,passwordForm} from './users.js';
import {makeModuleAdmin} from './module-admin.js';
import {tileCache} from './tile-cache.js';

const screen=$('#screen'),nav=$('#nav'),narrow=matchMedia('(max-width:900px)');
let onLogout,skew=0,source,timer,current,epoch=0,inFlight=null,queued=null;
const ctx={s:null,view:'',now:()=>Date.now()+skew,api,mutate,go,refresh,
  refreshChannel:id=>api('channels/'+encodeURIComponent(id)+'/refresh','POST',{}).then(()=>refresh()), modal,closeModal,
  prefs:p=>mutate('preferences','PATCH',p),online:h=>!!h&&!h.revoked&&h.seen>ctx.now()-20000,
  host:id=>ctx.s?.gateways.find(h=>h.id===id),
  sources:new Map(),send,pollChannels
};
// Many widgets can display the same mapping. Only demand reads need a request.
// Coalesce their timers without creating a burst of bootstrap reads per map.
const requested=new Set();
let pollTimer,polling=false,lastPoll=0;
function pollChannels(ids){
  if(!ctx.s||document.hidden)return;
  for(const id of ids){
    const row=ctx.sources.get(id);
    if(row?.enabled&&row.readMode==='demand'&&!row.refreshRequestedAt)requested.add(id);
  }
  if(!requested.size||pollTimer||polling)return;
  pollTimer=setTimeout(async()=>{
    pollTimer=null;
    if(!requested.size||!ctx.s||document.hidden){requested.clear();return;}
    const batch=[...requested].slice(0,64);
    batch.forEach(id=>requested.delete(id));
    lastPoll=Date.now();polling=true;
    try{await api('channels/refresh','POST',{ids:batch});}
    catch{/* A subsequent interval will retry live bindings. */}
    finally{polling=false;if(requested.size)pollChannels([]);}
  },Math.max(55,750-(Date.now()-lastPoll)));
}
const projects=makeProjects(ctx,drawNav),sidebar=navigation(nav,ctx,errorText),pending=new Map();
const workspace=$('#workspace');
const account=$('#account'),menu=$('#account-menu');
const member=()=>ctx.s?.user.name;
const recent=ctx.recent=positions(screen,member);
function disconnect(){clearTimeout(timer);source?.close();source=null;}
function clearUser(reason=''){
  requested.clear();clearTimeout(pollTimer);pollTimer=null;
  recent.clear();history.replaceState(null,'',location.pathname+location.search);document.title='文明环带';
  ++epoch;sidebar.reset();disconnect();current?.destroy?.();current=null;
  if($('#dialog').open)closeModal();
  $('body').classList.remove('nav-open','folded','editing');
  $('#toast').hidden=true;workspace.hidden=true;
  screen.replaceChildren();nav.replaceChildren();account.replaceChildren();menu.hidden=true;
  ctx.s=null;ctx.sources.clear();ctx.view='';projects.reset();pending.clear();inFlight=null;queued=null;
  tileCache.clear();
  onLogout(reason);
}
async function api(path,method='GET',body,raw=false){
  const origin=epoch;
  try{
    const data=await request(path,method,body,raw,member(),path==='bootstrap'?ctx.s?.maps:undefined);
    if(origin!==epoch)throw Error('登录状态已改变');
    return data;
  }catch(error){
    if(origin===epoch&&error.status===401&&ctx.s)clearUser(error.message);
    throw error;
  }
}
async function mutate(path,method,body,message,raw=false){
  const res=await api(path,method,body,raw);await refresh();
  if(message)toast(message);return res;
}
async function send(c,action,props,module,index,version){
  if(!c?.canWrite)throw Error('此信道不可写入');
  if(!ctx.online(ctx.host(c.gateway)))throw Error('主机离线');
  if(ctx.waiting(c.id))throw Error('正在等待主机回执');
  const payload={id:c.id,version:c.version,requestId:crypto.randomUUID(),...props};
  if(c.activeRouteId)payload.expectedRoute=c.activeRouteId;
  if(action==='write'&&c.revision!=null&&payload.expectedRevision==null)payload.expectedRevision=c.revision;
  if(module)Object.assign(payload,{moduleId:module.id,layoutVersion:version,linkIndex:index});
  const request={module:module?.id,index};pending.set(c.id,request);current?.update?.();
  try{
    const post=()=>api('channels/'+action,'POST',payload);
    const result=await post().catch(e=>{if(e.status||!ctx.s)throw e;return post();});
    request.id=result.command.id;await refresh();return result.command;
  }finally{if(!request.id||!ctx.waitingCommand(request.id))pending.delete(c.id);current?.update?.();}
}
const unsettled=q=>['pending','leased'].includes(q.status);
// Disconnected recipients retain the original bounded queue and ordering.
// They must not prevent a live control from working on the other computers.
const blocks=q=>unsettled(q)&&(!q.deliveries||q.deliveries.some(d=>unsettled(d)&&ctx.online(ctx.host(d.gateway))));
ctx.waitingCommand=id=>ctx.s?.commands.some(q=>q.id===id&&blocks(q));
ctx.executing=(channel,module,index)=>{const p=pending.get(channel);return !!p&&p.module===module&&p.index===index;};
ctx.waiting=id=>pending.has(id)||ctx.s.commands.some(q=>q.channel===id&&blocks(q));
function schedule(){clearTimeout(timer);timer=setTimeout(()=>{timer=null;refresh().catch(errorText);},140);}
function connect(){
  disconnect();source=new EventSource('/api/events');
  let connected=false;
  source.onmessage=()=>{if(!document.hidden&&!timer)schedule();};
  source.addEventListener('oa',event=>{if(ctx.s)projects.changed(JSON.parse(event.data));});
  source.addEventListener('ready',()=>{
    if(connected)projects.reconnect();
    connected=true;schedule();
  });
  source.onerror=()=>{if(!document.hidden)schedule();};
}
function update(data){
  if(member()&&data.user.name!==member()){clearUser('已切换账号');return;}
  skew=data.now-Date.now();
  if(ctx.s){
    const done=data.commands.find(q=>q.actor===member()&&['acked','partial','failed','unknown','expired'].includes(q.status)&&ctx.s.commands.some(o=>o.id===q.id&&o.status!==q.status));
    const progressing=!done&&data.commands.find(q=>q.deliveries&&q.actor===member()&&unsettled(q)&&q.delivered&&
      ctx.s.commands.some(o=>o.id===q.id&&o.delivered!==q.delivered)&&
      q.deliveries.some(r=>unsettled(r)&&!ctx.online(data.gateways.find(h=>h.id===r.gateway))));
    if(progressing)toast(progressing.name+'　已送达 '+progressing.delivered+' / '+progressing.deliveries.length+'，其余等待主机');
    if(done)toast(done.name+'　'+(done.status==='acked'?(done.deliveries?'已送达全部 '+done.deliveries.length+' 路':'已执行'):done.error||'未执行'),done.status!=='acked');
  }
  if(JSON.stringify(ctx.s?.user)!==JSON.stringify(data.user))drawAccount(data);
  ctx.s=data;
  for(const [key,p] of pending)if(p.id&&!ctx.waitingCommand(p.id))pending.delete(key);
  ctx.sources=new Map(data.channels.map(c=>[c.id,c]));
}
function refresh(){
  if(!ctx.s)return Promise.resolve();
  const origin=epoch;
  if(inFlight){
    // A mutation needs a snapshot started after its response, but it must
    // not wait for all subsequent gateway broadcasts to fall silent.
    const follow=()=>{
      if(origin!==epoch)return;
      queued=null;return refresh();
    };
    return queued??=inFlight.then(follow,follow);
  }
  const before=ctx.s.projects;
  inFlight=(async()=>{
    const {snapshot}=await api('bootstrap');
    if(origin!==epoch)return;
    // The smaller OA refresh may already have overtaken a slow bootstrap.
    if(ctx.s.projects!==before)snapshot.projects=ctx.s.projects;
    update(snapshot);if(!ctx.s)return;
    drawNav();
    if(ctx.view.startsWith('channel/')&&!space(ctx.view.slice(8))){current?.destroy?.();current=null;route(true);}
    else current?.update?.();
  })().finally(()=>{if(origin===epoch)inFlight=null;});
  return inFlight;
}
function space(id){return ctx.s.controlPlane.channels.find(c=>c.id===id);}
function drawer(){
  if(narrow.matches)document.body.classList.toggle('nav-open');
  else {
    // Measure only at the two endpoints. Animating the grid track reflows every widget on every frame.
    const area=screen.querySelector('.board-area');
    const motion=Boolean(area);
    const before=motion&&area.getBoundingClientRect();
    const longBoard=motion&&before.height>screen.clientHeight*2;
    const folded=document.body.classList.toggle('folded');
    if(longBoard){
      nav.animate([{opacity:.75,transform:'translateX('+(folded?4:-6)+'px)'},{opacity:1,transform:'none'}],
        {duration:165,easing:'ease-out'});
    }else if(motion){
      const after=area.getBoundingClientRect();
      if(after.width)area.animate([
        {transformOrigin:'left top',transform:'translateX('+(before.x-after.x)+'px) scaleX('+before.width/after.width+')'},
        {transformOrigin:'left top',transform:'none'}
      ],{duration:195,easing:'cubic-bezier(.2,.75,.25,1)'});
    }
    try{localStorage.setItem('v:rail',folded?'small':'wide');}catch{}
  }
  renderFold();
}
function renderFold(){
  const folded=document.body.classList.contains('folded')&&!narrow.matches;
  $('#fold').innerHTML=icon(narrow.matches?'close':folded?'open':'fold');
  $('#fold').ariaLabel=folded?'展开侧栏':'收起侧栏';
  $('#fold').title=folded?'':$('#fold').ariaLabel;
}
function drawNav(){sidebar.render();}
function mobileMenu(){
  const head=$('.page-head',screen);if(head&&!$('.mobile-menu',head))head.insertAdjacentHTML('afterbegin',ib('drawer','打开导航','menu','','mobile-menu'));
}
function go(path){if(ctx.view===path)route(true);else location.hash=path;}
function route(force=false){
  if(!ctx.s)return;
  let dest=location.hash.slice(1)||recent.read().route||'channel/public';
  const adminPage=ctx.s.user.superuser&&['users','modules'].includes(dest);
  if(!adminPage&&!['control','channels'].includes(dest)&&!isProjectRoute(dest,ctx.s.projects)&&!(dest.startsWith('channel/')&&space(dest.slice(8))))dest='channel/public';
  if(dest===ctx.view&&force!==true){
    if(location.hash!=='#'+dest)history.replaceState(null,'','#'+dest);
    return;
  }
  if(ctx.view&&dest!==ctx.view&&current?.dirty?.()&&!confirm('放弃未保存的修改？')){
    history.replaceState(null,'','#'+ctx.view);return;
  }
  if(location.hash!=='#'+dest)history.replaceState(null,'','#'+dest);
  document.body.classList.remove('nav-open');menu.hidden=true;account.ariaExpanded='false';
  current?.destroy?.();current=null;
  recent.begin(dest);
  ctx.view=dest;drawNav();
  screen.className='screen '+dest.split('/')[0];screen.replaceChildren();screen.scrollTop=0;
  const oa=dest==='projects'||dest.startsWith('projects/');
  if(oa){current=projects.open(screen,dest);current.mount();}
  else{
    projects.leave();
    const pages={control:makeControl,channels:makeChannelCenter,users:makeUsers,modules:makeModuleAdmin};
    current=pages[dest]?pages[dest](ctx,screen):makeBoard(ctx,screen,dest.slice(8));
    current.mount();mobileMenu();recent.restore();
  }
  const titles={control:'管理中心',channels:'频道中心',users:'用户管理',modules:'模块管理'};
  document.title=(oa?(ctx.s.projects.find(p=>p.id===dest.split('/')[1])?.name||'项目中心'):titles[dest]||space(dest.slice(8)).name)+' | 文明环带';
}
function drawAccount(s){
  const u=s.user;
  account.innerHTML=avatar(u.displayName||u.name,u.profile)+`<span class="who"><strong>${esc(u.displayName||u.name)}</strong><small>${esc(u.role)}</small></span>${icon('more')}`;
}
export function enter(s,leave){
  onLogout=leave;
  update(s);workspace.hidden=false;
  try{document.body.classList.toggle('folded',localStorage.getItem('v:rail')==='small');}catch{}
  renderFold();
  menu.innerHTML=`<button data-act="profile">${icon('edit')}编辑个人资料</button><button data-act="password">${icon('key')}修改密码</button><button data-act="logout">${icon('exit')}退出登录</button>`;
  route(true);connect();
  if(Object.values(s.profiles).some(p=>p.item))loadItems().catch(()=>{});
}
const actions={drawer,password:()=>passwordForm(ctx),
  profile:()=>editAvatar(ctx),
  account:()=>{menu.hidden=!menu.hidden;account.ariaExpanded=String(!menu.hidden);},
  logout:async()=>{
    if(current?.dirty?.()&&!confirm('放弃修改并退出？'))return;
    await api('auth/logout','POST',{});clearUser();
  }
};
window.addEventListener('afn-items-ready',()=>hydrateItemAvatars(document));
document.addEventListener('click',async e=>{
  if(!ctx.s)return;
  if(!account.contains(e.target)){menu.hidden=true;account.ariaExpanded='false';}
  if(e.target.closest('.nav-link'))document.body.classList.remove('nav-open');
  const btn=e.target.closest('[data-act]');
  if(!btn||btn.disabled||btn.closest('[aria-busy=true]'))return;
  const {act,id}=btn.dataset;
  if(!Object.hasOwn(actions,act))return;
  e.preventDefault();
  try{await actions[act](id,btn,e);}catch(e){errorText(e);}
});
window.addEventListener('hashchange',()=>route());
window.addEventListener('beforeunload',e=>{if(current?.dirty?.()){e.preventDefault();e.returnValue='';}});
window.addEventListener('keydown',e=>{if(e.key==='Escape'){document.body.classList.remove('nav-open');menu.hidden=true;account.ariaExpanded='false';}});
narrow.onchange=()=>{document.body.classList.remove('nav-open');renderFold();};
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&ctx.s)schedule();});
setInterval(()=>{if(ctx.s&&!document.hidden&&!inFlight&&!timer)schedule();},12000);
// A browser may cancel pointer events when it takes over a native scroll.
// Keep this path passive. Maps, sheets, flow charts and interactive controls
// retain all of their own pan, pinch and drag gestures.
let swipe=null;
const gestureOwners='button,a,input,select,textarea,label,summary,dialog,[contenteditable=true],[role=button],[data-act],[data-scroll],.module,.flow-viewport,.oa-sheet-grid,.board-menu,.oa-lightbox,.map-stage';
workspace.addEventListener('touchstart',e=>{
  swipe=null;
  if(!narrow.matches||!ctx.s||e.touches.length!==1||document.fullscreenElement||document.querySelector('dialog[open]'))return;
  const close=document.body.classList.contains('nav-open');
  if(close){
    if(!e.target.closest('#sidebar,.shade')||e.target.closest('button:not(.shade),.channel-grip,#account-menu'))return;
  }else if(!screen.contains(e.target)||e.target.closest(gestureOwners))return;
  // A horizontal scroller needs the same movement to scroll backwards.
  for(let p=e.target;p&&p!==workspace;p=p.parentElement){
    if(p.scrollWidth>p.clientWidth+2&&/^(auto|scroll)$/.test(getComputedStyle(p).overflowX))return;
  }
  const t=e.touches[0];
  swipe={x:t.clientX,y:t.clientY,id:t.identifier,close,time:e.timeStamp};
},{passive:true});
workspace.addEventListener('touchmove',e=>{
  if(!swipe)return;
  const t=e.touches[0],{id,x,y,time,close}=swipe;
  if(e.touches.length!==1||t.identifier!==id||nav.classList.contains('sorting')||
      !narrow.matches||close!==document.body.classList.contains('nav-open')||e.timeStamp-time>650){
    swipe=null;return;
  }
  const dx=(t.clientX-x)*(close?-1:1),dy=Math.abs(t.clientY-y);
  if(dx< -10||dy>12&&dy>dx*.7){swipe=null;return;}
  if(dx>=52&&dx>dy*1.7){swipe=null;drawer();}
},{passive:true});
for(const type of ['touchend','touchcancel'])workspace.addEventListener(type,()=>{swipe=null;},{passive:true});
