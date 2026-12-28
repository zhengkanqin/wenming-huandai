import {communication} from './communications.js';
import {$,$$,icon,toast,errorText,mast} from './ui.js';
import {pixel} from './pixels.js';
import {paintMaterial} from './material.js';
import {axes,family,constrain,snapAxis,makeModule,rectangles,sectionBoxes,shift,cols,newPosition,defaultMapId,lockReason} from './layout.js';
import {inspector} from './inspector.js';
import {widget} from './widgets.js';
import {makeAtlas} from './atlas.js';

export const moduleView=(ctx,face,type)=>type==='map'?makeAtlas(ctx,face):
  ['dialogue','logistics'].includes(type)?communication(ctx,face):widget(ctx,face);
const cap=(action,desc,pic,style='',show=true)=>`<button type="button" data-board="${action}" aria-label="${desc}" class="${show?'btn':'icon-btn'} ${style}">${icon(pic,17)}${show?'<span>'+desc+'</span>':''}</button>`;
const moduleData=m=>({id:m.id,name:m.name,type:m.type,layout:m.layout,phone:m.phone,config:m.config,enabled:m.enabled!==false});
const clean=modules=>modules.map(moduleData);
const serialized=modules=>JSON.stringify(clean(modules));
export function makeBoard(ctx,screen,id,home=null){
  const scroll=screen.closest('.screen')||screen;
  const special=m=>home&&m&&family(m.type)==='home';
  let list=[],editing=false,selected='',mobile=false,rev=0,editBaseline='',editingLocked=false;
  let frame,grid,props,head,bar,studio,menu,ro,drag,undo=[],redo=[];
  let at=null,hitIndex=0,menuTile='',lastDrop=-Infinity,fromView=false;
  let loading=null,series={},lastHistory=0,seriesKey='',dead=false,manualDevice=false;
  const foldKey='board-folds:'+JSON.stringify([ctx.s.user.name,id]);
  let folded=new Set();
  try{folded=new Set(JSON.parse(localStorage.getItem(foldKey)||'[]'));}catch{}
  const instances=new Map(),controller=new AbortController(),signal=controller.signal;
  const phoneSize=()=>screen.clientWidth-parseFloat(getComputedStyle(screen).paddingLeft)*2<719;
  const space=()=>home?home.space():ctx.s?.controlPlane.channels.find(s=>s.id===id);
  const records=()=>home?home.records():ctx.s.controlPlane.modules.filter(m=>m.spaceId===id);
  const index=()=>list.findIndex(m=>m.id===selected);
  const chosen=()=>list[index()];
  const rect=()=>rectangles(list,mobile)[index()];
  const sources=()=>ctx.s.channels.filter(c=>c.spaceId===id||space().ownerClassId==='public-gateway'&&c.spaceId==='public');
  const url='control/boards/'+encodeURIComponent(id);
  function mount(){
    screen.innerHTML=(home?'':'<div class="page-head">'+mast()+'<div class="row board-controls" aria-label="布局工具栏"></div></div>')+`
      <section class="board-area"><div class="board-frame"><div class="board"></div></div></section>
      <div class="board-menu" hidden></div>
      <dialog class="inspector studio" aria-labelledby="studio-title"></dialog>`;
    [head,frame,grid,bar,studio,menu]=['.page-head','.board-frame','.board','.board-controls','.studio','.board-menu'].map(s=>$(s,screen));
    if(home){
      head=home.toolbar;
      bar=document.createElement('div');
      bar.className='row board-controls';bar.ariaLabel='布局工具栏';
      head.append(bar);
      grid.classList.add('oa-home-grid');
      bar.addEventListener('click',click,{signal});
      bar.addEventListener('contextmenu',contextMenu,{signal});
    }
    ro=new ResizeObserver(()=>{
      if(dead)return;
      grid.style.setProperty('--header-size',head.offsetHeight+'px');
      const ph=phoneSize();
      if(ph!==mobile&&(!editing||!manualDevice)){mobile=ph;layout();updateActions();}
      else if(editing&&manualDevice){frame.classList.toggle('phone-preview',mobile&&!ph);frame.classList.toggle('desktop-preview',!mobile&&ph);}
      if(studio.open)props?.refresh();
    });
    ro.observe(head);ro.observe(screen);
    screen.addEventListener('click',click,{signal});
    screen.addEventListener('contextmenu',contextMenu,{signal});
    if(home&&scroll!==screen)scroll.addEventListener('contextmenu',contextMenu,{signal});
    document.addEventListener('pointerdown',e=>{if(!menu.contains(e.target))hideMenu();},{capture:true,signal});
    document.addEventListener('focusin',e=>{if(!menu.contains(e.target))hideMenu();},{signal});
    window.addEventListener('resize',hideMenu,{signal});
    scroll.addEventListener('scroll',hideMenu,{signal});
    frame.addEventListener('scroll',hideMenu,{signal});
    grid.addEventListener('dblclick',e=>{
      // Pointer capture can retarget a double click to the grid itself.
      const hit=document.elementFromPoint(e.clientX,e.clientY)||e.target;
      if(!editing||editingLocked||hit.closest('button,.resize-handle')||performance.now()-lastDrop<300)return;
      const tile=hit.closest('.module');
      if(tile){select(tile.dataset.id);if(!special(chosen()))props.open(chosen(),linkAt(tile,e));}
      else if(e.target===grid)props.open(null,0,cell(e));
    },{signal});
    grid.addEventListener('pointerdown',begin,{signal});
    grid.addEventListener('pointermove',move,{signal});
    grid.addEventListener('pointerup',finish,{signal});
    grid.addEventListener('pointercancel',cancelDrag,{signal});
    grid.addEventListener('lostpointercapture',cancelDrag,{signal});
    window.addEventListener('keydown',key,{signal});
    mobile=phoneSize();
    props=inspector(ctx,studio,{rect,sources,create,history:historyFor,ratio,
      full:()=>list.length>=72,commit,validate,
      extras:home?()=>home.extras(list):null,
      dismiss:()=>{if(fromView){fromView=false;leave();}},
      manage:()=>{ctx.requestedFolder=id;ctx.go('control');},
      sampleBox:m=>rectangles([m],mobile)[0],
      camera:()=>chosen()?.type==='map'?instances.get(selected)?.view.camera?.():null});
    syncState();
    if(!home&&space()?.canEdit&&!ctx.s.gateways.some(h=>h.hostClassId===space().ownerClassId&&!h.revoked)){
      ctx.requestedFolder=id;ctx.go('control');
    }
  }
  function ratio(r){
    const style=getComputedStyle(grid),gap=parseFloat(style.columnGap);
    const pitch=parseFloat(style.gridAutoRows)+gap;
    return ((grid.clientWidth+gap)*r.w/cols(mobile)-gap)/(r.h*pitch-gap)||1.5;
  }
  function historyFor(m){
    if(m.type!=='trend')return;
    const saved=records().filter(t=>t.type==='trend'&&series[t.id]);
    return m.config.links.map(l=>{
      for(const t of saved){
        const i=t.config.links.findIndex(k=>k.channel===l.channel&&k.field===l.field&&k.path===l.path);
        if(i>=0)return series[t.id][i];
      }
      return [];
    });
  }
  function header(){
    if(!home)$('h1',head).ariaLabel=$('h1',head).textContent=space().name;
    if(home)head.classList.toggle('arranging',editing);
    bar.innerHTML=editing?'<div class="segments device-toggle">'+cap('desktop','桌面排布','desktop','',false)+cap('mobile','手机排布','mobile','',false)+'</div>'+
      cap('undo','撤销','undo','',false)+cap('redo','重做','redo','',false)+cap('insert','添加模块','add')+
      cap('cancel','取消','close')+cap('save',home?'保存布局':'保存','check','primary'):
      space().canEdit?(home?'':cap('settings','频道设置','gear','board-settings',false)):'';
    updateActions();
  }
  function updateActions(){
    if(!editing)return;
    for(const b of $$('button',bar))b.disabled=editingLocked;
    $('[data-board=undo]',bar).disabled=!undo.length||editingLocked;
    $('[data-board=redo]',bar).disabled=!redo.length||editingLocked;
    $('[data-board=insert]',bar).disabled=list.length>=72||editingLocked;
    $('[data-board=mobile]',bar).ariaPressed=String(mobile);
    $('[data-board=desktop]',bar).ariaPressed=String(!mobile);
  }
  function syncState(){
    if(!space())return;
    hideMenu();
    if(!space().canEdit&&editing){
      cancelDrag();editing=false;editingLocked=false;fromView=false;props.close();hideMenu();document.body.classList.remove('editing');
      toast('编辑权限已更新',true);
    }
    if(!editing){
      rev=space().layoutVersion;list=structuredClone(clean(records()));
      selected='';mobile=phoneSize();
    }
    undo=[];redo=[];seriesKey='';
    header();render();
    fetchSeries();
  }
  function cleanup(key){
    const item=instances.get(key);if(!item)return;
    item.view.destroy();item.node.remove();instances.delete(key);
  }
  function paintOne(m,force=false){
    if(!m)return;
    let item=instances.get(m.id);
    if(!editing&&item?.node.hidden)return;
    if(item&&item.type!==m.type){cleanup(m.id);item=null;}
    if(!item){
      const node=document.createElement('article');
      node.className='module';node.dataset.id=m.id;node.dataset.type=m.type;
      node.innerHTML=`<div class="face"></div><div class="select-glass" hidden><div class="module-tools"><span class="drag-badge">${icon('move',15)}<span></span></span>${cap('inspect','编辑模块','edit','',false)}${cap('more','更多操作','more','',false)}</div>
        ${['nw','ne','sw','se'].map(edge=>`<i class="resize-handle ${edge}" data-handle="${edge}"></i>`).join('')}</div>`;
      grid.append(node);
      const face=$('.face',node);
      if(special(m)){
        $('[data-board=inspect]',node).remove();
        $('.module-tools',node).insertAdjacentHTML('beforeend',cap('remove','移除模块','trash','',false));
        node.dataset.homeId=m.id;
      }
      const view=special(m)?home.mountTile(m,node,face):moduleView(ctx,face,m.type);
      item={type:m.type,node,view,face};instances.set(m.id,item);
    }
    const {node,face,view}=item;
    // Read-only updates reuse the board model until its layout revision changes.
    if(editing||item.model!==m||item.editing!==editing){
      if(!special(m))paintMaterial(node,m);
      node.ariaLabel=m.name;node.tabIndex=editing?0:-1;face.inert=editing;
      if(!drag||selected!==m.id)$('.drag-badge span',node).textContent=m.name;
      $('.select-glass',node).hidden=!editing;
      item.model=m;item.editing=editing;
    }
    view.refresh(m,editing,editing?historyFor(m):series[m.id],rev,force);
  }
  function render(){
    const keys=new Set(list.map(m=>m.id));
    for(const key of instances.keys())if(!keys.has(key))cleanup(key);
    let empty=$('.empty-canvas',frame);
    if(empty&&!!$('button',empty)!==space().canEdit){empty.remove();empty=null;}
    if(!list.length&&!empty){
      frame.insertAdjacentHTML('beforeend',`<div class="empty-canvas">${pixel('chest',52)}${space().canEdit?'':'<span>暂无模块</span>'}${space().canEdit?cap('insert','添加模块','add','primary'):''}</div>`);
    }else if(list.length)empty?.remove();
    layout(rectangles(list,mobile),true);updateActions();
  }
  function toggleSection(key){
    if(editing||!list.some(m=>m.type==='divider'&&m.id===key))return;
    const next=new Set(folded);
    if(next.has(key))next.delete(key);
    else{
      next.add(key);
      const projected=sectionBoxes(list,rectangles(list,mobile),next);
      if(list.some((m,i)=>!projected[i]&&instances.get(m.id)?.view.dirty?.())){
        toast('请先保存或取消分区内的编辑');return;
      }
    }
    folded=next;
    try{localStorage.setItem(foldKey,JSON.stringify(list.filter(m=>m.type==='divider'&&folded.has(m.id)).map(m=>m.id)));}catch{}
    animateTo(()=>layout());
    fetchSeries();
  }
  function layout(boxes=rectangles(list,mobile),redraw=false){
    grid.style.setProperty('--cols',cols(mobile));
    grid.classList.toggle('phone',mobile);grid.classList.toggle('editing-grid',editing);
    frame.classList.toggle('phone-preview',mobile&&editing&&!phoneSize());
    frame.classList.toggle('desktop-preview',!mobile&&editing&&phoneSize());
    const m=list[0],b=boxes[0];
    grid.classList.toggle('solo',!home&&list.length===1&&m.type==='map'&&!b.x&&!b.y&&b.w===cols(mobile)&&b.h===9);
    const projected=editing?boxes:sectionBoxes(list,boxes,folded);
    const visualOrder=[];
    list.map((_,i)=>i).sort((i,j)=>boxes[i].y-boxes[j].y||boxes[i].x-boxes[j].x).forEach((i,rank)=>visualOrder[i]=rank);
    list.forEach((m,i)=>{
      let item=instances.get(m.id);
      const box=projected[i];
      if(!box){
        if(item&&!item.node.hidden){item.node.hidden=true;item.view.suspend();}
        return;
      }
      const waking=item?.node.hidden;
      if(waking)item.node.hidden=false;
      if(redraw||waking||!item){paintOne(m);item=instances.get(m.id);}
      const node=item.node;
      if(m.type==='divider')$('.section-rule',node).setAttribute('aria-expanded',String(editing||!folded.has(m.id)));
      node.classList.toggle('selected',editing&&m.id===selected);
      for(const key of axes)node.style.setProperty('--'+key,box[key]+(key==='x'||key==='y'?1:0));
      node.style.order=visualOrder[i];
    });
    if(editing&&!grid.classList.contains('solo')){
      const rows=Math.max(6,...boxes.map(b=>b.y+b.h))+2;
      grid.style.minHeight=`calc(var(--pitch) * ${rows} - var(--gap))`;
    }else grid.style.minHeight='';
  }
  function select(key,scroll=false){
    if(!editing||!instances.has(key))return;
    selected=key;layout();
    if(scroll)instances.get(key)?.node.scrollIntoView({block:'nearest',inline:'nearest',behavior:'smooth'});
  }
  function remember(){
    undo.push(structuredClone({list,selected}));if(undo.length>50)undo.shift();
    redo=[];updateActions();
  }
  function undoStep(from,to){
    if(!from.length||drag)return;
    to.push(structuredClone({list,selected}));({list,selected}=from.pop());
    animateTo(()=>{render();updateActions();});
  }
  function mode(phone){
    mobile=phone;manualDevice=true;layout();updateActions();
    if(selected)select(selected,true);
  }
  function apply(boxes){
    boxes.forEach((b,i)=>list[i][mobile?'phone':'layout']=b);
  }
  function position(box){
    if(!chosen())return;
    const boxes=shift(list,index(),box,mobile,rectangles(list,mobile),true);
    if(JSON.stringify(rectangles(list,mobile))!==JSON.stringify(boxes)){remember();apply(boxes);}
    animateTo(()=>layout());
  }
  function auto(){
    remember();for(const m of list)delete m.phone;
    layout();
  }
  function insert(m,anchor=null){
    if(list.length>=72)throw Error('已达到 72 个模块');
    remember();
    if(mobile){
      const size=rectangles([m],true)[0];m.phone=newPosition(list,m.type,[size.w,size.h],true);
    }
    list.push(m);selected=m.id;
    if(anchor&&anchor.phone===mobile){
      const {x,y}=anchor;
      apply(shift(list,index(),{...rect(),x,y},mobile));
    }
    render();select(selected,true);
  }
  function create(type){
    if(home&&type.startsWith('home-'))return home.create(type,list);
    const m=makeModule(type,sources(),ctx.s.maps,list);
    if(type==='map'){
      if(!ctx.s.user.admin)m.config.mapId=defaultMapId(ctx.s.maps);
      if(!ctx.s.maps.length&&m.config.links.length&&lockReason(m,ctx.sources,new Map(ctx.s.gateways.map(g=>[g.id,g])),ctx.s.maps))m.config.links=[];
    }
    if(type==='text')Object.assign(m.config,{accent:'#543f27',wood:true});
    if(type==='map'&&m.config.links[0])m.config.links[0].color=ctx.sources.get(m.config.links[0].channel)?.color||'#de8d24';
    return m;
  }
  function commit(m,creating,anchor){
    if(!space()?.canEdit||!editing||editingLocked)return;
    fromView=false;
    if(creating)return insert(m,anchor);
    if(!chosen()||chosen().id!==m.id)return;
    if(JSON.stringify(m)!==JSON.stringify(chosen())){remember();list[index()]=m;render();}
    select(m.id,true);
  }
  function validate(m){
    const a=m.config;
    if(!m.name.trim())return {message:'请填写模块名称',prop:'name'};
    if(a.max<=a.min)return {message:'上限必须大于下限',prop:'max'};
    if(m.type==='dialogue'&&a.senderMode==='fixed'&&!a.senderName?.trim())return {message:'请填写固定发送者名字',prop:'senderName'};
    for(const [index,l] of a.links.entries()){
      if(!l.channel)return {message:'请选择信道',prop:'channel',index};
      if(l.path&&l.path.split('.').some(k=>!k||['constructor','prototype','__proto__'].includes(k)))return {message:'请检查 JSON 路径',prop:'path',index};
      const c=ctx.sources.get(l.channel);
      if(family(m.type)==='button'&&l.action==='write'&&c?.type==='number'&&
        (l.value===''||!Number.isFinite(+l.value)||Math.abs(+l.value)>Number.MAX_SAFE_INTEGER))return {message:'请输入有效数值',prop:'value',index};
    }
  }
  function remove(){
    if(!chosen())return;
    remember();const i=index(),removed=chosen();list.splice(i,1);
    if(removed.type==='divider'){
      for(const mode of ['layout','phone'])for(const m of list){
        if(m[mode]&&removed[mode]&&m[mode].y>removed[mode].y)m[mode].y--;
      }
    }
    selected=list[Math.min(i,list.length-1)]?.id||'';
    render();
  }
  function start(){
    if(!space()?.canEdit||editingLocked)return false;
    if(editing)return true;
    if([...instances.values()].some(v=>v.view.dirty?.())){toast('请先保存或取消当前操作');return false;}
    editing=true;editBaseline=serialized(list);
    selected='';undo=[];redo=[];manualDevice=false;
    document.body.classList.add('editing');
    header();render();return true;
  }
  function leave(){
    cancelDrag();editing=false;editingLocked=false;
    props.close();hideMenu();document.body.classList.remove('editing');
    syncState();
    home?.onCancel?.();
  }
  async function save(){
    if(editingLocked||!editing||drag)return;
    for(const m of list){
      if(special(m))continue;
      const problem=validate(m);
      if(problem){select(m.id,true);throw Error(problem.message);}
    }
    editingLocked=true;updateActions();
    try{
      if(home){
        await home.save(rev,clean(list));
        toast('布局已保存');return;
      }
      await ctx.api(url,'PUT',{version:rev,modules:clean(list)});
      await ctx.refresh();
      if(!dead){leave();toast('频道已保存');}
    }finally{
      editingLocked=false;
      if(!dead)updateActions();
    }
  }
  function hideMenu(){menu.hidden=true;}
  function showMenu(x,y,body){
    menu.innerHTML=body;menu.hidden=false;
    menu.style.left=Math.max(6,Math.min(x,innerWidth-menu.offsetWidth-10))+'px';
    menu.style.top=Math.max(6,Math.min(y,innerHeight-menu.offsetHeight-10))+'px';
    menu.querySelector('input,button')?.focus({preventScroll:true});
  }
  function toolMenu(x,y,tile,location=null,link=0){
    menuTile=tile?.dataset.id||'';at=location;hitIndex=link;
    if(editing&&menuTile)select(menuTile);
    const action=(event,label,img,style='')=>cap(event,label,img,style);
    const edit=menuTile&&!special(list.find(m=>m.id===menuTile))?action('inspect','编辑模块','edit'):'';
    const general=(menuTile?'':list.length<72?action('insert','添加模块','add'):'')+(!editing?action('edit','编辑布局','grid'):'')+
      (editing&&mobile&&list.some(m=>m.phone)?action('auto','恢复自动排布','refresh'):'');
    const drop=menuTile?action('remove','移除模块','trash','danger-link'):'';
    if(edit||general||drop)showMenu(x,y,edit+general+drop);
  }
  function cell(e){
    const box=grid.getBoundingClientRect(),css=getComputedStyle(grid),gap=parseFloat(css.columnGap);
    return {x:Math.max(0,Math.floor((e.clientX-box.left)*cols(mobile)/(box.width+gap))),
      y:Math.max(0,Math.floor((e.clientY-box.top)/(parseFloat(css.gridAutoRows)+gap))),phone:mobile};
  }
  function linkAt(tile,e){
    const hit=$$('[data-do=push],[data-do=toggle],.bank-fader,.stock-row,.bar,.chart-legend button,.trend-legend button',tile).find(el=>{
      const r=el.getBoundingClientRect();return e.clientX>=r.left&&e.clientX<=r.right&&e.clientY>=r.top&&e.clientY<=r.bottom;
    });
    return Number(hit?.dataset.link??hit?.dataset.i??0);
  }
  async function click(e){
    const btn=e.target.closest('[data-board]');if(!btn||btn.disabled||editingLocked||drag)return;
    const popup=menu.contains(btn),tile=btn.closest('.module'),b=btn.getBoundingClientRect();
    const action=btn.dataset.board;
    if(popup)hideMenu();
    try{
      fromView=!editing&&['insert','inspect'].includes(action);
      if(['edit','insert','inspect','remove'].includes(action)&&!start())return;
      if(popup&&menuTile)select(menuTile);
      if(tile)select(tile.dataset.id);
      switch(action){
        case 'manage':ctx.requestedFolder=id;ctx.go('control');break;
        case 'settings':showMenu(b.left,b.bottom+6,cap('edit','编辑布局','grid')+cap('manage','主机管理','computer'));break;
        case 'fold-section':if(tile)toggleSection(tile.dataset.id);break;
        case 'insert':props.open(null,0,popup?at:null);break;
        case 'inspect':if(chosen()&&!special(chosen()))props.open(chosen(),popup?hitIndex:0);break;
        case 'more':toolMenu(b.left,b.bottom+6,tile);break;
        case 'remove':remove();break;
        case 'desktop':case 'mobile':if((action==='mobile')!==mobile)mode(action==='mobile');else if(mobile)toolMenu(b.left,b.bottom+6,null);break;
        case 'auto':auto();break;
        case 'cancel':leave();break;
        case 'save':await save();break;
        case 'undo':undoStep(undo,redo);break;
        case 'redo':undoStep(redo,undo);break;
      }
    }catch(e){errorText(e);}
  }
  function contextMenu(e){
    if(!space()?.canEdit||editingLocked||drag||studio.open||e.target.closest('input:not([type=range]),textarea,select,.board-menu,[contenteditable],.atlas-dock'))return;
    const surface=e.target.closest('.board-area,.page-head,.board-controls');
    const projectBlank=home&&e.target.closest('.screen')&&!e.target.closest('.page-head,.oa-tabs,.oa-head-actions,.module,.board-menu,.oa-overlay');
    if(!surface&&!projectBlank&&e.target!==screen)return;
    const tile=e.target.closest('.module');
    if(tile&&!editing&&instances.get(tile.dataset.id)?.view.dirty?.())return;
    e.preventDefault();
    toolMenu(e.clientX,e.clientY,tile,tile||surface?null:projectBlank?null:cell(e),tile?linkAt(tile,e):0);
  }
  function begin(e){
    if(!editing||editingLocked||drag||e.button!==0||!e.isPrimary||e.target.closest('button'))return;
    const tile=e.target.closest('.module');
    if(!tile){selected='';layout();return;}
    select(tile.dataset.id);tile.focus({preventScroll:true});
    if(e.pointerType==='touch'&&!e.target.closest('.resize-handle,.drag-badge'))return;
    e.preventDefault();
    const box=grid.getBoundingClientRect(),gap=parseFloat(getComputedStyle(grid).columnGap);
    const boxes=rectangles(list,mobile);
    tile.getAnimations().forEach(a=>a.cancel());
    drag={id:e.pointerId,src:boxes[index()],node:tile,boxes,gap,ux:0,uy:0,from:[e.clientX,e.clientY],scroll:scroll.scrollTop,side:frame.scrollLeft,
      dx:(box.width+gap)/cols(mobile),dy:parseFloat(getComputedStyle(grid).gridAutoRows)+gap,
      handle:e.target.dataset.handle||'',moved:false,phone:mobile};
    grid.setPointerCapture(e.pointerId);
  }
  function animateTo(change){

    const before=new Map();
    for(const {node} of instances.values())before.set(node,node.getBoundingClientRect());
    for(const node of before.keys())node.getAnimations().forEach(a=>a.cancel());
    change();
    for(const {node} of instances.values()){
      const a=before.get(node);if(!a?.width||!a.height)continue;
      const b=node.getBoundingClientRect();
      if(!b.width||!b.height)continue;
      const dx=a.x-b.x,dy=a.y-b.y,sx=a.width/b.width,sy=a.height/b.height;
      if(Math.abs(dx)+Math.abs(dy)<.5&&sx===1&&sy===1)continue;
      node.animate([{transformOrigin:'0 0',transform:'translate('+dx+'px,'+dy+'px) scale('+sx+','+sy+')'},
        {transformOrigin:'0 0',transform:'none'}],{duration:230,easing:'cubic-bezier(.2,.8,.25,1)'});
    }
  }
  function move(e){
    if(!drag||e.pointerId!==drag.id)return;
    if(drag.phone!==mobile){cancelDrag();return;}
    const {src,from,handle,dx,dy,gap,node}=drag;
    const x=e.clientX-from[0]+frame.scrollLeft-drag.side,y=e.clientY-from[1]+scroll.scrollTop-drag.scroll;
    if(!drag.moved&&Math.hypot(x,y)<(e.pointerType==='touch'?13:9))return;
    const ux=snapAxis(x,dx,drag.ux),uy=snapAxis(y,dy,drag.uy);
    const changed=!drag.moved||ux!==drag.ux||uy!==drag.uy;
    if(!drag.moved){
      drag.moved=true;grid.classList.add('moving');
      const zone=drag.zone=document.createElement('div');
      zone.className='board-drop-zone';zone.ariaHidden='true';grid.append(zone);
    }
    if(!handle){
      const tx=Math.max(-src.x*dx,Math.min(x,(cols(mobile)-src.x-src.w)*dx));
      node.style.transform='translate('+tx+'px,'+Math.max(-src.y*dy,y)+'px)';
    }
    if(changed){
      drag.ux=ux;drag.uy=uy;
      const proposal={...src};
      if(!handle){proposal.x+=ux;proposal.y+=uy;}
      else{
        if(handle.includes('w')){proposal.x=Math.max(0,src.x+ux);proposal.w=src.x+src.w-proposal.x;}
        else proposal.w=Math.min(cols(mobile)-src.x,src.w+ux);
        if(handle.includes('n')){proposal.y=Math.max(0,src.y+uy);proposal.h=src.y+src.h-proposal.y;}
        else proposal.h=src.h+uy;
        Object.assign(proposal,constrain(proposal,chosen().type,mobile,{
          west:handle.includes('w'),north:handle.includes('n'),right:src.x+src.w,bottom:src.y+src.h,x:src.x,y:src.y
        }));
      }
      const preview=drag.preview=shift(list,index(),proposal,mobile,drag.boxes);
      const box=preview[index()];
      for(const [k,v] of Object.entries({left:box.x*dx,top:box.y*dy,width:box.w*dx-gap,height:box.h*dy-gap}))
        drag.zone.style.setProperty('--'+k,v+'px');
      list.forEach((m,i)=>instances.get(m.id).node.classList.toggle('displaced',i!==index()&&preview[i]!==drag.boxes[i]));
      if(handle)for(const k of axes)node.style.setProperty('--'+k,box[k]+(k==='x'||k==='y'?1:0));
    }
    const bounds=scroll.getBoundingClientRect();
    if(y>dy*.63&&e.clientY>bounds.bottom-37)scroll.scrollTop+=10;
    if(y<-dy*.63&&e.clientY<bounds.top+65)scroll.scrollTop-=10;
  }
  function finish(e){
    if(!drag||e.pointerId!==drag.id)return;
    if(drag.moved&&drag.preview&&JSON.stringify(drag.boxes)!==JSON.stringify(drag.preview)){remember();apply(drag.preview);}
    if(drag.moved)lastDrop=performance.now();
    cancelDrag();
  }
  function cancelDrag(){
    if(!drag)return;
    const {node,zone,id,moved}=drag;
    drag=null;
    if(grid.hasPointerCapture(id))grid.releasePointerCapture(id);
    const reset=()=>{
      zone?.remove();node.style.removeProperty('transform');grid.classList.remove('moving');
      for(const {node} of instances.values())node.classList.remove('displaced');
      layout();
    };
    if(moved)animateTo(reset);else reset();
  }
  function key(e){
    if(editingLocked||e.isComposing||$('#dialog').open||studio.open)return;
    if(!menu.hidden){
      if(e.key==='Escape'){hideMenu();instances.get(selected)?.node.focus({preventScroll:true});}
      if(e.target.closest('.board-menu>.btn')&&['ArrowUp','ArrowDown'].includes(e.key)){
        e.preventDefault();
        const items=$$('button',menu),direction=e.key==='ArrowUp'?-1:1;
        items[(items.indexOf(e.target)+direction+items.length)%items.length]?.focus();
      }
      return;
    }
    if(!editing)return;
    const meta=e.ctrlKey||e.metaKey;
    if(meta&&e.key.toLowerCase()==='s'){e.preventDefault();save().catch(errorText);return;}
    if(e.target.closest('input,textarea,select,[contenteditable]')||drag&&e.key!=='Escape')return;
    const dirs={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]};
    const tile=e.target.closest('.module');
    if(tile&&!e.target.closest('button'))select(tile.dataset.id);
    if(tile&&e.target.closest('button'))return;
    if(tile&&e.key==='Enter'&&!special(chosen()))props.open(chosen());
    else if(tile&&e.shiftKey&&e.key==='F10'){const b=tile.getBoundingClientRect();toolMenu(b.left+15,b.top+30,tile);}
    else if(meta&&e.key.toLowerCase()==='z')e.shiftKey?undoStep(redo,undo):undoStep(undo,redo);
    else if(meta&&e.key.toLowerCase()==='y')undoStep(redo,undo);
    else if(e.key==='Delete'&&e.target.closest('.module'))remove();
    else if(e.key==='Escape'&&drag)cancelDrag();
    else if(e.key==='Escape'&&selected){selected='';layout();}
    else if(dirs[e.key]&&e.target.closest('.module')){
      select(e.target.closest('.module').dataset.id);
      const r=rect(),[x,y]=dirs[e.key];
      position(e.shiftKey?{...r,w:r.w+x,h:r.h+y}:{...r,x:r.x+x,y:r.y+y});
    }else return;
    e.preventDefault();
  }
  async function fetchSeries(){
    if(dead||editing||document.hidden||loading||!list.some(m=>m.type==='trend'&&instances.get(m.id)?.node.hidden===false))return;
    const key=JSON.stringify([rev,list.filter(m=>m.type==='trend').flatMap(m=>m.config.links.map(l=>ctx.sources.get(l.channel)?.updatedAt))]);
    if(key===seriesKey&&Date.now()-lastHistory<10000)return;
    seriesKey=key;lastHistory=Date.now();
    try{
      loading=ctx.api(url+'/series');
      const data=await loading;
      if(dead||data.version!==rev||editing)return;
      series=data.series;
      for(const m of list)if(m.type==='trend'&&instances.has(m.id))paintOne(m);
    }catch(e){if(!dead&&ctx.s)errorText(e);}
    finally{loading=null;}
  }
  function update(){
    if(dead||!space())return;
    if(editing&&!space().canEdit||!editing&&space().layoutVersion!==rev){syncState();return;}
    if(!home&&!editing&&!!$('[data-board=settings]',bar)!==space().canEdit){hideMenu();header();render();}
    const title=$('h1',head);
    if(!home&&title.textContent!==space().name)title.ariaLabel=title.textContent=space().name;
    for(const m of list)if(instances.has(m.id))paintOne(m);
    if(studio.open)props.refresh();
    if(scroll.scrollTop)ctx.recent.queue();
    fetchSeries();
  }
  function destroy(){
    if(home){bar.remove();head.classList.remove('arranging');}
    dead=true;controller.abort();ro?.disconnect();props.close();hideMenu();
    for(const key of instances.keys())cleanup(key);
    document.body.classList.remove('editing');
  }
  return {mount,update,destroy,editLayout:start,editing:()=>editing,dirty:()=>editing?props.dirty()||editBaseline!==serialized(list):[...instances.values()].some(v=>v.view.dirty?.())};
}
