import {$,$$,icon,esc,empty,errorText,toast} from './ui.js';
import {indexTasks,arrange,analyze,people,nodeSize,waitingFor} from './workflow.js';
import {pill,stageOf,stackPeople,bar,due,monthDay,taskViews} from './project-ui.js';

const {w,h}=nodeSize;
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
const action=(key,pic,title,show=false,cls='')=>`<button type="button" data-flow="${key}" aria-label="${title}" class="${show?'btn small':'icon-btn'} ${cls}">${icon(pic,16)}${show?`<span>${title}</span>`:''}</button>`;
const pin=(dir,label)=>`<button type="button" class="flow-port flow-${dir}" data-port="${dir}" aria-label="${label}"></button>`;
function edgePath([x,y],[u,v],lane){
  if(u>=x+26&&!lane){
    const d=Math.max(20,(u-x)*.48);
    return `M${x} ${y}C${x+d} ${y} ${u-d} ${v} ${u} ${v}`;
  }
  const l=lane||Math.min(y,v)-h/2-23;
  const turn=Math.min(16,Math.abs(y-l)/2,Math.abs(v-l)/2);
  const a=x+25,b=u-25,dy=Math.sign(l-y),dv=Math.sign(v-l),sgn=Math.sign(b-a);
  return `M${x} ${y}H${a-turn}Q${a} ${y} ${a} ${y+dy*turn}V${l-dy*turn}Q${a} ${l} ${a+turn*sgn} ${l}H${b-turn*sgn}Q${b} ${l} ${b} ${l+dv*turn}V${v-dv*turn}Q${b} ${v} ${b+turn} ${v}H${u}`;
}
export function flowView(ctx,root,p,state,{accepted,task,assign}){
  const manage=p.manage&&p.status==='active',byId=indexTasks(p.tasks);
  const toolbar=`<div class="flow-tools"><div class="flow-info"><span>${icon('nodes',17)}<strong>${p.tasks.length}</strong> 项任务</span><span data-edge-count></span></div>
    <div class="flow-actions"></div>${taskViews(p,'flow')}</div>`;
  if(!p.tasks.length){
    root.innerHTML=`<div class="panel oa-empty-flow">${toolbar}${empty('尚未分配任务','nodes')}</div>`;
    return {};
  }
  let layout=arrange(p.tasks),nodes=indexTasks(layout),saved=structuredClone(layout),editing=false,saving=false,changed=false;
  let undo=[],redo=[],wire=null,gesture=null,hoverId='',disposed=false,frame=0,autofit=true;
  let camera={x:0,y:0,k:1},fingers=new Map(),pinch=null;
  const taskRows=()=>layout.map(n=>({...byId.get(n.id),...n}));
  const content=()=>JSON.stringify(layout);
  const updateDirty=()=>{changed=content()!==JSON.stringify(saved);};
  const selectedId=()=>wire?.id;
  const viewState=()=>{state.flowCam={...camera,auto:autofit,vw:viewport.clientWidth,vh:viewport.clientHeight};};
  const terminal=(name,txt,pic)=>`<div class="flow-end ${name}">${icon(pic,18)}<span>${txt}</span></div>`;
  root.innerHTML=`<section class="oa-flow panel">
    ${toolbar}
    <div class="flow-viewport" tabindex="0" aria-label="项目流程图">
      <div class="flow-world"><svg class="flow-wires" width="1" height="1">
        <defs>${['waiting','passed','ready','drawing'].map(k=>`<marker id="oa-arrow-${k}" orient="auto" markerWidth="8" markerHeight="8" refX="6" refY="4" markerUnits="userSpaceOnUse"><path d="M0 0L7 4 0 8Z" class="flow-tip ${k}"/></marker>`).join('')}</defs>
        <g class="flow-lines"></g><path class="flow-rubber" fill="none"/></svg>
        <div class="flow-nodes"></div>${terminal('flow-start','开始','flag')+terminal('flow-endmark','完成','check')}
      </div>
      <div class="flow-float">
        <div class="flow-hint" role="status" hidden></div>
        <div class="flow-zoom">${action('out','minus','缩小')}<button data-flow="actual" class="zoom-value" aria-label="实际大小">100%</button>${action('in','add','放大')+action('fit','fit','适应窗口')+action('full','expand','全屏')}</div>
      </div>
    </div></section>`;
  const flow=$('.oa-flow',root),viewport=$('.flow-viewport',root),world=$('.flow-world',root),block=$('.flow-nodes',root);
  const lines=$('.flow-lines',root),ghost=$('.flow-rubber',root),actions=$('.flow-actions',root),hint=$('.flow-hint',root);
  const begin=$('.flow-start',root),finish=$('.flow-endmark',root);
  const btn=(a)=>$('[data-flow="'+a+'"]',root);
  const cards=new Map(),heights=new Map();
  flow.style.setProperty('--node-w',w+'px');flow.style.setProperty('--node-h',h+'px');
  const height=id=>heights.get(id)||h;
  const center=(node,side=0)=>[node.position.x+(side?w:0),node.position.y+height(node.id)/2];
  const collides=(id,x,y)=>layout.some(n=>n.id!==id&&Math.abs(n.position.x-x)<w+12&&
    y<n.position.y+height(n.id)+10&&n.position.y<y+height(id)+10);
  // Keep saved positions whenever possible, moving only nodes obscured by a taller title.
  function pack(){
    const placed=[];
    for(const n of [...layout].sort((a,b)=>a.position.y-b.position.y)){
      const pos=n.position;
      for(const prev of placed){
        if(Math.abs(pos.x-prev.position.x)>=w+12)continue;
        const bottom=prev.position.y+height(prev.id);
        if(pos.y<bottom+10&&pos.y+height(n.id)+10>prev.position.y)pos.y=Math.min(100000,bottom+28);
      }
      placed.push(n);
    }
  }
  function bounds(){
    const coords=layout.map(a=>a.position);
    const left=Math.min(...coords.map(n=>n.x)),right=Math.max(...coords.map(n=>n.x+w));
    const top=Math.min(...coords.map(n=>n.y)),bottom=Math.max(...layout.map(n=>n.position.y+height(n.id)));
    return {left,right,top,bottom,middle:(top+bottom)/2};
  }
  function worldPoint(x,y){return {x:(x-camera.x)/camera.k,y:(y-camera.y)/camera.k};}
  function local(e){
    const b=viewport.getBoundingClientRect();
    return {x:e.clientX-b.left,y:e.clientY-b.top};
  }
  function recenter(smooth=false,overview=false){
    const {left,right,top,bottom}=bounds(),vw=viewport.clientWidth,vh=viewport.clientHeight;
    const wide=right-left+318,high=bottom-top+100;
    const fit=clamp(Math.min((vw-12)/wide,(vh-38)/high),.12,1.15);
    const readable=!overview&&vw<600&&fit<.82;
    const k=readable ? .88 : fit;
    const x=readable?Math.min(145*k+12,vw-(w+26)*k)-left*k:vw/2-(left+right)/2*k;
    const y=readable?Math.max(20-top*k,(vh-48)/2-(top+bottom)/2*k):(vh-30)/2-(top+bottom)/2*k;
    camera={x,y,k};
    autofit=!overview;applyCam(smooth);
  }
  function applyCam(smooth=false){
    world.classList.toggle('glide',smooth);
    const {x,y,k}=camera;
    world.style.transform=`translate3d(${x}px,${y}px,0) scale(${k})`;
    viewport.style.backgroundPosition=`${x}px ${y}px`;
    viewport.style.backgroundSize=(k<.48?56*k:24*k)+'px '+(k<.48?56*k:24*k)+'px';
    btn('actual').textContent=Math.round(k*100)+'%';
    viewState();
  }
  function zoom(k,x=viewport.clientWidth/2,y=viewport.clientHeight/2,smooth=false){
    const anchor=worldPoint(x,y);
    camera.k=clamp(k,.12,2.25);camera.x=x-anchor.x*camera.k;camera.y=y-anchor.y*camera.k;
    autofit=false;applyCam(smooth);
  }
  function showMessage(message='',bad=false){
    hint.hidden=!message;hint.classList.toggle('flow-error',bad);hint.textContent=message;
  }
  function panel(){
    flow.classList.toggle('flow-editing',editing);
    if(!manage)return;
    actions.innerHTML=editing?
      action('undo','undo','撤销')+action('redo','redo','重做')+action('layout','nodes','自动排布',true)+
      action('cancel','close','取消',true)+action('save','check','保存流程',true,'primary'):
      action('edit','edit','编排流程',true);
    for(const b of $$('button',actions))b.disabled=saving;
    if(editing){
      btn('undo').disabled=saving||!undo.length;btn('redo').disabled=saving||!redo.length;
      btn('save').disabled=saving||!changed;
    }
  }
  function emptyWire(){
    wire=null;hoverId='';ghost.setAttribute('d','');showMessage();
    for(const card of cards.values())card.classList.remove('connecting','targeted');
    viewport.classList.remove('linking');
  }
  function removeEdge(a,b){
    const t=nodes.get(b);
    if(!t||!t.dependencies.includes(a))return;
    remember();t.dependencies=t.dependencies.filter(id=>id!==a);refresh();
  }
  function addEdge(from,to){
    if(!from||!to||from===to){emptyWire();return;}
    const t=nodes.get(to);
    if(t.dependencies.includes(from)){emptyWire();return;}
    const before=structuredClone(layout);
    t.dependencies.push(from);
    const {error}=analyze(taskRows());
    if(error){t.dependencies.pop();emptyWire();showMessage(error,true);return;}
    remember(before);refresh();
  }
  function draw(){
    const {left,right,middle}=bounds();
    const roots=layout.filter(n=>!n.dependencies.length),outgoing=new Set(layout.flatMap(n=>n.dependencies));
    const ends=layout.filter(n=>!outgoing.has(n.id));
    const mid=rows=>Math.round(rows.reduce((s,n)=>s+center(n)[1],0)/rows.length)||middle;
    const start=mid(roots),end=mid(ends);
    begin.style.transform=`translate(${left-139}px,${start-19}px)`;
    finish.style.transform=`translate(${right+53}px,${end-19}px)`;
    const parts=[],stock=new Set(layout.filter(n=>byId.get(n.id).status==='done').map(n=>n.id));
    const route=(from,to,a,b,kind,real)=>{
      let lane=0;
      if(to[0]-from[0]>w+34){
        const obstacles=layout.filter(n=>n.id!==a&&n.id!==b&&n.position.x+w>from[0]&&n.position.x<to[0]);
        if(obstacles.some(({position:q,id})=>Math.min(from[1],to[1])<q.y+height(id)+10&&Math.max(from[1],to[1])>q.y-10)){
          const upper=Math.min(from[1]-(a?height(a)/2:19),to[1]-(b?height(b)/2:19),...obstacles.map(n=>n.position.y))-20;
          const lower=Math.max(from[1]+(a?height(a)/2:19),to[1]+(b?height(b)/2:19),...obstacles.map(n=>n.position.y+height(n.id)))+20;
          lane=(from[1]+to[1])>upper+lower?lower:upper;
        }
      }
      if(real&&to[0]-from[0]<26&&!lane)lane=Math.min(nodes.get(a).position.y,nodes.get(b).position.y)-23;
      const d=edgePath(from,to,lane);
      const link=editing&&real;
      parts.push(`<g class="flow-edge ${kind} ${link?'mutable':''}" ${link?`data-from="${a}" data-to="${b}" role="button" tabindex="0" aria-label="解除 ${esc(byId.get(a).title)} 到 ${esc(byId.get(b).title)} 的连线"`:''}>
        <path class="flow-path" d="${d}" marker-end="url(#oa-arrow-${kind})"/>
        ${link?`<path class="flow-hit" d="${d}"/><g class="flow-cut" transform="translate(${(from[0]+to[0])/2} ${lane||(to[0]-from[0]<26?Math.min(from[1],to[1])-h/2-23:(from[1]+to[1])/2)})"><circle r="9"/><path d="M-3 -3L3 3M3 -3L-3 3"/></g>`:''}</g>`);
    };
    for(const node of layout){
      const id=node.id,pos=node.position;
      cards.get(id).style.transform=`translate3d(${pos.x}px,${pos.y}px,0)`;
      if(!node.dependencies.length)route([left-53,start],[pos.x-6,pos.y+height(id)/2],'',id,stock.has(id)?'passed':'ready',false);
      if(!outgoing.has(id))route([pos.x+w,pos.y+height(id)/2],[right+49,end],id,'',stock.has(id)?'passed':'waiting',false);
      for(const parent of node.dependencies){
        const prev=nodes.get(parent);
        route(center(prev,1),[pos.x-7,pos.y+height(id)/2],parent,id,stock.has(parent)?stock.has(id)?'passed':'ready':'waiting',true);
      }
    }
    begin.classList.add('placed');finish.classList.add('placed');
    lines.innerHTML=parts.join('');
    if(wire&&wire.point)drawWire();
  }
  function drawWire(){
    const {id,dir,point}=wire,from=dir==='out',a=center(nodes.get(id),from?1:0);
    const b=hoverId?center(nodes.get(hoverId),from?0:1):[point.x,point.y];
    ghost.setAttribute('d',edgePath(...(from?[a,b]:[b,a])));
  }
  function renderCards(){
    cards.clear();
    const tasks=taskRows(),map=indexTasks(tasks);
    block.innerHTML=tasks.map((t,i)=>{
      const stage=stageOf(t,map),wait=waitingFor(t,map);
      return `<div class="flow-card" style="--order:${Math.min(14,i)}" data-node="${t.id}" data-state="${stage}">
        ${editing?pin('in','连接前置任务'):''}
        <div class="flow-face">
          <div class="flow-cap"><span>${String(i+1).padStart(2,'0')}</span>${pill(stage)}
           ${editing?action('drag','move','移动任务'):manage?action('arrange','edit','编辑任务'):''}</div>
          <button type="button" class="flow-name" data-flow="open">${esc(t.title)}</button>
          <div class="flow-base">${stackPeople(ctx,people(t),3)}
           <span class="grow"></span>${wait.length?`<span>${wait.length} 项前置</span>`:
              t.due?`<span class="${due(ctx,t)?'bad-text':''}">${icon('calendar',13)}${monthDay(t.due)}</span>`:''}
            <b>${t.progress}%</b></div>${bar(t.progress,stage)}
        </div>
        ${editing?pin('out','连接后续任务'):manage?action('next','add','新增后续任务'):''}
      </div>`;
    }).join('');
    for(const el of $$('.flow-card',block)){
      cards.set(el.dataset.node,el);
      if(!heights.has(el.dataset.node))heights.set(el.dataset.node,el.offsetHeight);
    }
    $('[data-edge-count]',flow).textContent=tasks.reduce((sum,t)=>sum+t.dependencies.length,0)+' 条依赖';
  }
  function remember(before=structuredClone(layout)){undo.push(before);if(undo.length>50)undo.shift();redo=[];}
  function refresh(){
    emptyWire();nodes=indexTasks(layout);renderCards();pack();
    if(!editing)saved=structuredClone(layout);
    updateDirty();panel();draw();
  }
  function flip(backward){
    const src=backward?undo:redo,dst=backward?redo:undo;
    if(!src.length)return;
    dst.push(layout);layout=src.pop();refresh();
  }
  async function command(act,card){
    const id=card?.dataset.node;
    if(saving)return;
    switch(act){
      case 'edit':
        editing=true;saved=structuredClone(layout);undo=[];redo=[];refresh();break;
      case 'layout':remember();layout=arrange(taskRows(),true);refresh();recenter(true);break;
      case 'undo':flip(true);break;
      case 'redo':flip(false);break;
      case 'save':
        if(!editing||!changed)return;
        saving=true;panel();
        try{
          const r=await ctx.api('projects/'+p.id+'/flow','PATCH',{flowVersion:p.flowVersion,nodes:layout});
          if(disposed)return;
          changed=false;editing=false;await accepted(r.project);toast('已保存流程');
        }catch(e){showMessage(e.message,true);}
        finally{saving=false;if(!disposed)panel();}
        break;
      case 'cancel':
        layout=saved;editing=false;refresh();recenter(true);break;
      case 'fit':recenter(true,true);break;
      case 'actual':zoom(1,undefined,undefined,true);break;
      case 'in':case 'out':zoom(camera.k*(act==='in'?1.28:1/1.28),undefined,undefined,true);break;
      case 'full':
        flow.classList.toggle('oa-full-flow');
        btn('full').innerHTML=icon(flow.classList.contains('oa-full-flow')?'shrink':'expand',16);
        btn('full').ariaLabel=flow.classList.contains('oa-full-flow')?'退出全屏':'全屏';recenter();break;
      case 'open':if(!editing)task(byId.get(id));break;
      case 'arrange':assign(byId.get(id));break;
      case 'next':assign(null,id);break;
    }
  }
  function startWire(id,dir,point){
    emptyWire();wire={id,dir,point};
    cards.get(id).classList.add('connecting');viewport.classList.add('linking');
    showMessage(dir==='out'?'选择后续任务':'选择前置任务');
  }
  function finishWire(id){
    if(!wire)return;
    if(id===wire.id){emptyWire();return;}
    if(wire.dir==='out')addEdge(wire.id,id);
    else addEdge(id,wire.id);
  }
  function pinchDistance(){
    const [a,b]=[...fingers.values()];
    return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))};
  }
  function down(e){
    if(e.button!==0||saving||e.target.closest('.flow-float,.mutable,[data-flow=next],[data-flow=arrange]'))return;
    const {x,y}=local(e),slot=e.target.closest('[data-port]'),id=e.target.closest('[data-node]')?.dataset.node;
    fingers.set(e.pointerId,{x,y});
    if(fingers.size>1){
      if(gesture?.before)layout=gesture.before;
      gesture=null;pinch=pinchDistance();refresh();viewport.setPointerCapture(e.pointerId);return;
    }
    if(editing&&wire&&id){finishWire(id);fingers.delete(e.pointerId);return;}
    if(!editing&&id&&e.target.closest('[data-flow=open]')){fingers.delete(e.pointerId);return;}
    viewport.setPointerCapture(e.pointerId);
    const mode=editing&&id?slot?'wire':'move':'pan';
    gesture={id,pointer:e.pointerId,x,y,mode,cam:{...camera},moved:false};
    if(mode==='move'){gesture.before=structuredClone(layout);gesture.pos={...nodes.get(id).position};}
    if(mode==='wire')startWire(id,slot.dataset.port,worldPoint(x,y));
    if(mode==='pan'){emptyWire();viewport.classList.add('panning');}
  }
  function requestDraw(){
    if(!frame)frame=requestAnimationFrame(()=>{frame=0;if(!disposed)draw();});
  }
  function move(e){
    const {x,y}=local(e);
    if(fingers.has(e.pointerId))fingers.set(e.pointerId,{x,y});
    if(pinch&&fingers.size>1){
      const next=pinchDistance();camera.x+=next.x-pinch.x;camera.y+=next.y-pinch.y;
      zoom(camera.k*next.d/pinch.d,next.x,next.y);pinch=next;return;
    }
    if(wire){
      wire.point=worldPoint(x,y);
      const target=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-node]')?.dataset.node;
      const over=target&&target!==selectedId()?target:'';
      if(over!==hoverId){
        cards.get(hoverId)?.classList.remove('targeted');cards.get(over)?.classList.add('targeted');hoverId=over;
      }
      drawWire();
    }
    const g=gesture;
    if(!g||g.pointer!==e.pointerId)return;
    const dx=x-g.x,dy=y-g.y;
    if(!g.moved&&Math.hypot(dx,dy)<(e.pointerType==='touch'?9:4))return;
    g.moved=true;
    if(g.mode==='pan'){
      camera.x=g.cam.x+dx;camera.y=g.cam.y+dy;autofit=false;applyCam();
    }else if(g.mode==='move'){
      const point=nodes.get(g.id).position,round=v=>clamp(Math.round(v/6)*6,-100000,100000);
      point.x=round(g.pos.x+dx/camera.k);point.y=round(g.pos.y+dy/camera.k);
      cards.get(g.id).classList.add('moving');autofit=false;requestDraw();
    }
  }
  function up(e,aborted=false){
    fingers.delete(e.pointerId);
    if(fingers.size<2)pinch=null;
    if(viewport.hasPointerCapture(e.pointerId))viewport.releasePointerCapture(e.pointerId);
    const g=gesture;
    if(!g||g.pointer!==e.pointerId)return;
    gesture=null;viewport.classList.remove('panning');
    if(g.mode==='pan'&&g.id&&!g.moved&&!aborted&&!editing){
      command('open',cards.get(g.id)).catch(errorText);
      return;
    }
    if(g.mode==='wire'){
      if(aborted||g.moved&&!hoverId)emptyWire();else if(hoverId)finishWire(hoverId);
    }else if(g.mode==='move'){
      cards.get(g.id).classList.remove('moving');
      if(!g.moved)return;
      const q=nodes.get(g.id).position;
      const collision=collides(g.id,q.x,q.y);
      if(aborted||collision){layout=g.before;nodes=indexTasks(layout);draw();if(collision)showMessage('任务位置重叠，已恢复',true);return;}
      remember(g.before);updateDirty();draw();panel();showMessage();
    }
  }
  function click(e){
    const btn=e.target.closest('[data-flow]'),link=e.target.closest('[data-from]');
    if(link&&editing&&!saving){removeEdge(link.dataset.from,link.dataset.to);return;}
    if(btn)command(btn.dataset.flow,btn.closest('[data-node]')).catch(errorText);
    if(!e.detail&&editing&&e.target.closest('[data-port]')){
      const port=e.target.closest('[data-port]'),id=port.closest('[data-node]').dataset.node;
      if(wire)finishWire(id);else startWire(id,port.dataset.port);
    }
  }
  function key(e){
    if(document.querySelector('dialog[open]')||saving)return;
    if(e.key==='Escape'&&wire)emptyWire();
    else if(e.key==='Escape'&&flow.classList.contains('oa-full-flow'))command('full');
    else if(editing&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();flip(!e.shiftKey);}
    else if(editing&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();command('save');}
    else if(editing&&['Enter',' ','Delete'].includes(e.key)&&e.target.closest('[data-from]')){
      e.preventDefault();const {from,to}=e.target.closest('[data-from]').dataset;removeEdge(from,to);
    }else if(editing&&e.key.startsWith('Arrow')&&e.target.closest('.flow-card')){
      const id=e.target.closest('.flow-card').dataset.node;
      const pos=nodes.get(id).position;
      const a={ArrowLeft:[-12,0],ArrowUp:[0,-12],ArrowRight:[12,0],ArrowDown:[0,12]}[e.key];
      if(!a)return;
      const x=pos.x+a[0],y=pos.y+a[1];
      e.preventDefault();
      if(collides(id,x,y))return;
      remember();pos.x=x;pos.y=y;updateDirty();panel();draw();
    }else if(e.target===viewport&&['+','-','0'].includes(e.key))command(e.key==='0'?'fit':e.key==='+'?'in':'out');
  }
  flow.onclick=click;
  viewport.onpointerdown=down;viewport.onpointermove=move;viewport.onpointerup=e=>up(e);viewport.onpointercancel=e=>up(e,true);
  viewport.onwheel=e=>{
    e.preventDefault();const {x,y}=local(e);
    zoom(camera.k*Math.exp(-clamp(e.deltaY*(e.deltaMode?20:1),-150,150)*.003),x,y);
  };
  window.addEventListener('keydown',key);
  const observer=new ResizeObserver(()=>{if(autofit&&!disposed)recenter();});
  const prior=state.flowCam;
  refresh();observer.observe(viewport);
  if(prior&&!prior.auto&&!state.last&&prior.vw===viewport.clientWidth&&prior.vh===viewport.clientHeight){
    camera={x:prior.x,y:prior.y,k:prior.k};autofit=false;applyCam();
  }
  else recenter();
  if(state.last){
    const focus=nodes.get(state.last);
    if(focus){
      cards.get(state.last).classList.add('recent-node');
      if(camera.k<.57){
        camera={x:viewport.clientWidth/2-focus.position.x-w/2,y:viewport.clientHeight/2-focus.position.y-height(focus.id)/2,k:1};
        autofit=false;applyCam();
      }
    }
    state.last=null;
  }
  return {dirty:()=>changed||saving,destroy(){
    disposed=true;observer.disconnect();window.removeEventListener('keydown',key);cancelAnimationFrame(frame);
  }};
}
