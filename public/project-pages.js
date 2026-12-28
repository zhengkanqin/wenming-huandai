import {$,$$,esc,icon,time,empty,confirmAction,toast,errorText} from './ui.js';
import {taskGrid} from './task-grid.js';
import {people,indexTasks,waitingFor,taskHeaders,canReport as mayReport,myTodos} from './workflow.js';
import {themes,themeOf,landscape} from './project-art.js';
import {person,stackPeople,taskPeople,monthDay,due,stageOf,pill,bar,stats,routeTo,cmd,tool,taskViews} from './project-ui.js';
import {viewPhotos,imageURL,attachPlan,drawPlan} from './project-media.js';
import {photoClick,reportEntry,reportImages} from './project-forms.js';
import {makeBoard,moduleView} from './board.js';
import {homeModels,modules} from './module-defs.js';
import {newPosition} from './layout.js';
import {paintMaterial} from './material.js';
import {readHome} from './project-home.js';
import {favoriteKeys} from './navigation.js';

export function projectCards(ctx,filter,query){
  const all=ctx.s.projects,who=ctx.s.user.name,favorites=new Set(favoriteKeys(ctx.s));
  const rows=all.filter(p=>{
    if(filter==='active'&&p.status!=='active'||filter==='archived'&&p.status!=='archived'||filter==='mine'&&!p.members.includes(who))return false;
    return [p.name,p.description,p.owner,ctx.s.profiles[p.owner]?.name].join(' ').toLowerCase().includes(query.toLowerCase().trim());
  });
  return renderProjectCards(ctx,rows,favorites,query?'没有匹配的项目':'暂无项目');
}
function renderProjectCards(ctx,rows,favorites=new Set(),emptyMessage=''){
  if(!rows.length)return emptyMessage?`<div class="panel oa-none">${empty(emptyMessage,'projects')}</div>`:'';
  return rows.map((p,i)=>{
    const {pct,n,done}=stats(p),theme=themeOf(p);
    const cover=p.cover?`<img loading="lazy" alt="" style="object-position:${esc(p.coverPosition||'center center')}" src="${imageURL(p.cover,true)}">`:landscape(theme);
    const archived=p.status==='archived';
    const remove=archived&&(p.owner===ctx.s.user.name||ctx.s.user.superuser)?
      tool('projectDelete','彻底删除项目','trash',p.id,'oa-card-delete'):'';
    const favorite=favorites.has('projects/'+p.id);
    return `<article class="oa-card panel" style="--stagger:${Math.min(i,12)*36}ms">
      <a href="#${routeTo(p)}" class="oa-open">
        <div class="oa-postcard">${cover}
        <span class="oa-ribbon ${archived?'archived':''}">${archived?'已归档':n&&done===n?'任务完成':'在建'}</span></div>
        <div class="oa-card-core">
          <div class="oa-card-title"><h2 class="ellip">${esc(p.name)}</h2>${archived?remove:`<button type="button" class="icon-btn oa-card-favorite" data-act="projectFavorite" data-id="${esc(p.id)}" aria-label="${favorite?'取消收藏':'收藏项目'}" aria-pressed="${favorite}">${icon('star',17)}</button>`}</div>
          <div class="oa-owner">${person(ctx,p.owner)}<span class="grow"></span>${stackPeople(ctx,p.members.filter(k=>k!==p.owner),3)}</div>
          <div class="oa-card-score"><span>任务　<b>${done}</b> / ${n}</span><strong>${pct}%</strong></div>
          ${bar(pct)}
        </div>
      </a>
    </article>`;
  }).join('');
}
export function center(ctx,screen,state){
  const who=ctx.s.user.name,all=ctx.s.projects;
  const groups=[
    ['我参与的',all.filter(p=>p.status==='active'&&p.members.includes(who))],
    ['在建项目',all.filter(p=>p.status==='active'&&!p.members.includes(who))],
    ['归档项目',all.filter(p=>p.status==='archived')]
  ];
  const body=`<div class="oa-project-sections">${groups.map(([title,rows],i)=>`<section class="oa-project-section" data-project-group="${esc(title)}" ${rows.length?'':'hidden'}><header>
    ${i===0?`<h2><button type="button" data-act="myTodos" aria-haspopup="dialog">${esc(title)}<em>${rows.length}</em>${icon('right',16)}</button></h2>`:
      `<h2>${esc(title)}</h2><em>${rows.length}</em>`}</header><div class="oa-cards"></div></section>`).join('')}</div>`;
  screen.insertAdjacentHTML('beforeend',body);
  const search=$('.oa-head-search input',screen);
  const render=()=>{
    const favorites=new Set(favoriteKeys(ctx.s));
    const q=state.search.trim().toLowerCase();
    for(const [title,rows] of groups){
      const section=$(`[data-project-group="${CSS.escape(title)}"]`,screen);
      const filtered=rows.filter(p=>[p.name,p.description,p.owner,ctx.s.profiles[p.owner]?.name].join(' ').toLowerCase().includes(q));
      section.hidden=!filtered.length;$('.oa-cards',section).innerHTML=renderProjectCards(ctx,filtered,favorites);
      $('em',section).textContent=filtered.length;
    }
    if(!groups.some(([title,rows])=>rows.some(p=>[p.name,p.description,p.owner,ctx.s.profiles[p.owner]?.name].join(' ').toLowerCase().includes(q)))){
      if(!$('.oa-project-empty',screen))screen.insertAdjacentHTML('beforeend',`<div class="panel oa-none oa-project-empty">${empty(q?'没有匹配的项目':'暂无项目','projects')}</div>`);
    }else $('.oa-project-empty',screen)?.remove();
  };
  if(search)search.oninput=()=>{state.search=search.value;render();};
  render();
  return {update:render};
}

export function myTodoDialog(ctx,jump){
  const form=ctx.modal('我的待办','<div class="oa-todos"></div>');
  const list=$('.oa-todos',form),scroller=list.parentElement;
  function render(){
    if(!list.isConnected)return;
    const top=scroller.scrollTop,focus=document.activeElement?.dataset.todo;
    const groups=myTodos(ctx.s.projects,ctx.s.user.name);
    list.innerHTML=groups.map(({project:p,tasks})=>`
      <section data-todo-project="${esc(p.id)}">
        <h3>${icon('projects',17)}<span class="ellip">${esc(p.name)}</span><small>${tasks.length}</small></h3>
        ${tasks.map(t=>`<button type="button" data-todo="${esc(t.id)}">
          ${pill(t.waiting?'waiting':t.status)}
          <span class="oa-todo-title">${esc(t.title)}</span>
          <span class="oa-todo-meta">${t.due?`<time datetime="${esc(t.due)}" class="${due(ctx,t)?'bad-text':''}">${due(ctx,t)?'逾期 ':''}${esc(monthDay(t.due))}</time>`:''}
          <b>${t.progress}%</b></span>${icon('right',16)}
        </button>`).join('')}
      </section>`).join('')||empty('暂无待办任务','check');
    if(focus)list.querySelector('[data-todo="'+CSS.escape(focus)+'"]')?.focus({preventScroll:true});
    scroller.scrollTop=top;
  }
  list.onclick=e=>{
    const row=e.target.closest('[data-todo]');
    if(!row)return;
    ctx.closeModal();
    jump(row.closest('[data-todo-project]').dataset.todoProject,row.dataset.todo);
  };
  render();
  return {render,close(){if(list.isConnected)ctx.closeModal();}};
}

// The server increments the project version on every report. Share only
// the first page for this detail object, including an in-flight request.
const firstReports=new WeakMap();
export function overview(ctx,root,p,state,accepted=async()=>{},onCancel){
  const detail=p;
  p={...p,homeLayout:readHome(p),gallery:p.gallery||[],members:p.members||[p.owner]};
  const frozen=p.status==='archived',can=p.manage&&!frozen;
  let dead=false,feed=[],next=null,feedBusy=false,loaded=false;
  let atlas=null,selectedArt=Math.min(Math.max(0,state.art||0),Math.max(0,p.gallery.length-1));
  function statsBody(){
    const {pct,n,done}=stats(p),byId=indexTasks(p.tasks);
    const pending=p.tasks.filter(t=>t.status!=='done').sort((a,b)=>Number(!!waitingFor(a,byId).length)-Number(!!waitingFor(b,byId).length)||
      (a.due||'9999').localeCompare(b.due||'9999'));
    const peopleRow=`<div class="oa-roster">${p.members.map(w=>`<span class="oa-roster-entry">${person(ctx,w)}${w===p.owner?'<small>负责人</small>':''}</span>`).join('')}</div>`;
    return `<div class="oa-stat-head"><span>${done} / ${n} 项任务</span><b>${pct}<small>%</small></b></div>
      ${bar(pct)}${p.description?`<p class="oa-description">${esc(p.description)}</p>`:''}
      <div class="oa-caps"><h3>项目成员 <small>${p.members.length}</small></h3>${can?tool('projectMembers','管理成员','team',p.id):''}</div>${peopleRow}
      <div class="oa-caps"><h3>待办任务 <small>${pending.length}</small></h3>
        <div class="row tight"><a href="#${routeTo(p,'tasks')}">全部任务${icon('right',15)}</a></div></div>
      <div class="oa-next">${pending.slice(0,3).map(t=>`<div class="task-name" aria-label="${esc(t.title)}">
        ${pill(stageOf(t,byId))}<span class="ellip">${esc(t.title)}</span>${stackPeople(ctx,people(t),2)}</div>`).join('')||
        (can&&!n?cmd('taskCreate','分配任务','add','link'):`<span class="dim">${n?'全部完成':'暂无任务'}</span>`)}</div>`;
  }
  function artBody(){
    const media=p.gallery;
    const choices=media.map((a,i)=>`<button type="button" data-show="${i}">${a.type==='map'?icon('maps',16):`<img src="${imageURL(a.asset,true)}" loading="lazy" alt="">`}
      <span class="ellip">${esc(a.name)}</span></button>`).join('');
    return `<div class="oa-stage"></div><div class="oa-album-line"><div class="oa-choices" data-scroll>
      ${choices||`<strong>${icon('picture',17)} 项目图册</strong>`}</div>${can?tool('projectImages','编辑图册',media.length?'edit':'add',p.id):''}</div>`;
  }
  function paintArt(){
    const stage=$('.oa-stage',root);if(!stage)return;
    atlas?.destroy();atlas=null;
    const media=p.gallery;
    if(!media.length){
      stage.innerHTML=`<div class="oa-empty-art">${p.cover?`<img src="${imageURL(p.cover)}" style="object-position:${esc(p.coverPosition||'center center')}" alt="项目封面">`:landscape(themeOf(p))}</div>`;
      return;
    }
    selectedArt=(selectedArt+media.length)%media.length;state.art=selectedArt;
    const item=media[selectedArt],photo=item.type==='image';
    stage.innerHTML=`<div class="oa-gallery-view">${photo?`<img src="${imageURL(item.asset)}" alt="${esc(item.name)}">`:''}</div>
      <button class="oa-enlarge" aria-label="打开${esc(item.name)}"><span>${icon('expand',17)}</span></button>
      <div class="oa-picture-title">${icon(photo?'picture':'maps',17)}<b class="ellip">${esc(item.name)}</b>
      <small>${selectedArt+1} / ${media.length}</small></div>
      ${media.length>1?'<button aria-label="上一张" data-step="-1">'+icon('left')+'</button><button aria-label="下一张" data-step="1">'+icon('right')+'</button>':''}`;
    if(!photo)atlas=attachPlan(ctx.s.maps,$('.oa-gallery-view',stage),item,{preview:true});
    $$('[data-show]',root).forEach((button,index)=>button.ariaPressed=String(index===selectedArt));
    const strip=$('.oa-choices',root),button=$$('[data-show]',root)[selectedArt];
    if(button&&(button.offsetLeft<strip.scrollLeft||button.offsetLeft+button.offsetWidth>strip.scrollLeft+strip.clientWidth))
      strip.scrollLeft=button.offsetLeft-(strip.clientWidth-button.offsetWidth)/2;
    $('.oa-enlarge',stage).onclick=()=>{
      if(!photo)return drawPlan(ctx.s.maps,item);
      const photos=media.filter(a=>a.type==='image');viewPhotos(photos,photos.indexOf(item));
    };
  }
  function renderFeed(){
    const log=$('.oa-feed-items',root),more=$('.oa-load',root);
    if(!log)return;
    fitNotes.disconnect();
    log.innerHTML=feed.length?feed.map(item=>reportEntry(ctx,item)).join(''):empty('还没有汇报','history');
    for(const note of $$('p',log)){
      note.classList.add('preview');
      note.insertAdjacentHTML('afterend','<button type="button" class="expand-note" aria-expanded="false" hidden>展开全文</button>');
    }
    for(const note of $$('p.preview',log))fitNotes.observe(note);
    more.hidden=!next;more.disabled=feedBusy;
  }
  const fitNotes=new ResizeObserver(entries=>{
    for(const {target} of entries){
      if(!target.classList.contains('preview'))continue;
      target.nextElementSibling.hidden=target.scrollHeight<=target.clientHeight+1;
    }
  });
  async function fetchFeed(){
    if(dead||feedBusy||!next&&feed.length)return;
    feedBusy=true;const more=$('.oa-load',root);if(more)more.disabled=true;
    try{
      const path='projects/'+p.id+'/reports';
      let request;
      if(next)request=ctx.api(path+'?before='+next);
      else{
        request=firstReports.get(detail);
        if(!request){
          request=ctx.api(path).catch(err=>{firstReports.delete(detail);throw err;});
          firstReports.set(detail,request);
        }
      }
      const result=await request;
      if(dead)return;
      feed.push(...result.reports);next=result.next;
      loaded=true;
    }catch(error){if(!dead)errorText(error);}
    finally{feedBusy=false;if(!dead)renderFeed();}
  }
  const plane=()=>ctx.s.controlPlane;
  const sourceById=id=>plane().modules.find(m=>m.id===id);
  function reference(tile,node,face){
    let view,signature='',history,lastRead=0,fetching=false,closed=false;
    const release=()=>{view?.destroy();view=null;face.replaceChildren();};
    function refresh(m,editing){
      const source=!frozen&&sourceById(tile.config.sourceModuleId);
      const space=source&&plane().channels.find(s=>s.id===source.spaceId);
      if(!space||!source.config.links.every(l=>ctx.sources.has(l.channel))){
        if(signature!=='locked'){
          release();signature='locked';
          face.textContent=frozen?'项目已归档':'来源模块不可用';
        }
        return;
      }
      const key=source.id+'|'+space.layoutVersion;
      if(signature!==key){
        release();signature=key;history=undefined;lastRead=0;
        paintMaterial(node,source);
        view=moduleView(ctx,face,source.type);
      }
      view.refresh(source,editing,history,space.layoutVersion);
      if(source.type==='trend'&&!editing&&!fetching&&!document.hidden&&Date.now()-lastRead>10000){
        fetching=true;lastRead=Date.now();
        ctx.api('control/boards/'+encodeURIComponent(space.id)+'/series').then(data=>{
          if(!closed&&key===signature&&data.version===space.layoutVersion){
            history=data.series[source.id];
            if(!face.inert)view.refresh(sourceById(source.id)||source,false,history,data.version);
          }
        }).catch(()=>{}).finally(()=>{fetching=false;});
      }
    }
    return {refresh,dirty:()=>view?.dirty?.(),suspend:()=>view?.suspend?.(),destroy(){closed=true;release();}};
  }
  function mountTile(m,node,face){
    const kind=m.type.slice(5);
    if(kind==='signal')return reference(m,node,face);
    node.classList.add('oa-home-block');
    const title='<header class="oa-home-block-head"><h2>'+m.name+'</h2>';
    if(kind==='gallery'){
      face.classList.add('oa-album');
      face.innerHTML=artBody();
      paintArt();
    }else if(kind==='progress'){
      face.classList.add('oa-summary');
      face.innerHTML=title+'</header><div class="oa-overview-stats" data-scroll>'+statsBody()+'</div>';
    }else{
      face.classList.add('oa-feed');
      face.innerHTML=title+(mayReport(p,ctx.s.user.name)?cmd('report','汇报进展','add','small'):'')+'</header>'+
        '<div class="oa-feed-items" data-scroll></div><button class="btn link oa-load" hidden>更早的记录'+icon('down',14)+'</button>';
      $('.oa-feed-items',face).onclick=e=>{
        const toggle=e.target.closest('.expand-note');
        if(!toggle)return photoClick(e);
        const collapsed=toggle.previousElementSibling.classList.toggle('preview');
        toggle.textContent=collapsed?'展开全文':'收起';toggle.ariaExpanded=String(!collapsed);
      };
      $('.oa-load',face).onclick=fetchFeed;
      renderFeed();if(!loaded)fetchFeed();
    }
    return {refresh(){},suspend(){},destroy(){
      if(kind==='gallery'){atlas?.destroy();atlas=null;}
      if(kind==='activity')fitNotes.disconnect();
    }};
  }
  function model({id,kind,layout,phone,sourceModuleId}){
    const type='home-'+kind;
    const name=sourceById(sourceModuleId)?.name||homeModels[type].name;
    return {id,type,name,layout,phone,config:{links:[],sourceModuleId}};
  }
  const projectSpace=()=>plane().projectChannels?.find(s=>s.id===p.projectSpaceId);
  const originals=p.homeLayout.modules.map(model);
  const records=()=>[...originals,...(frozen?[]:
    projectSpace()?.layoutVersion===p.homeLayout.version?
      (plane().projectModules||[]).filter(m=>m.spaceId===p.projectSpaceId):p.boardModules||[])];
  const toolbar=$('.oa-bar',root.parentElement);
  const board=makeBoard(ctx,root,p.projectSpaceId,{
    toolbar,records,mountTile,onCancel,
    space:()=>({name:p.name,layoutVersion:p.homeLayout.version,
      canEdit:can&&!!projectSpace()?.canEdit}),
    extras(list){
      const art={gallery:landscape(themeOf(p)),
        progress:'<div class="oa-sample-progress"><b>'+stats(p).pct+'%</b>'+bar(stats(p).pct)+'</div>',
        activity:'<div class="oa-sample-activity">'+stackPeople(ctx,p.members,3)+'<i></i><i></i></div>'};
      const choices=Object.entries(art).map(([kind,art])=>{
        const type='home-'+kind;
        return {type,name:homeModels[type].name,art,disabled:list.some(m=>m.type===type)};
      });
      const visible=new Map(plane().channels.map(s=>[s.id,s.name]));
      for(const src of plane().modules){
        if(!visible.has(src.spaceId)||!src.config?.links?.length||!src.config.links.every(l=>ctx.sources.has(l.channel)))continue;
        choices.push({type:'home-ref-'+src.id,name:src.name,source:true,sourceType:src.type,
          art:'<div class="oa-sample-reference">'+icon('bind',22)+'<b class="ellip">'+esc(visible.get(src.spaceId))+'</b><small>'+esc(modules[src.type].name)+'</small></div>',
          disabled:list.some(m=>m.config.sourceModuleId===src.id)});
      }
      return choices;
    },
    create(type,list){
      const sourceModuleId=type.startsWith('home-ref-')?type.slice(9):undefined;
      const kind=sourceModuleId?'signal':type.slice(5);
      type='home-'+kind;
      if(list.some(m=>m.type===type&&m.config.sourceModuleId===sourceModuleId))return null;
      const src=sourceById(sourceModuleId);
      const size=src?[Math.max(3,src.layout.w),Math.max(2,src.layout.h)]:homeModels[type].size;
      return model({id:'home-'+crypto.randomUUID(),kind,sourceModuleId,layout:newPosition(list,type,size)});
    },
    async save(version,list){
      const tiles=[],boardModules=[];
      for(const m of list){
        if(Object.hasOwn(homeModels,m.type)){
          const {id,layout,phone}=m;
          tiles.push({id,layout,phone,kind:m.type.slice(5),sourceModuleId:m.config.sourceModuleId});
        }else boardModules.push(m);
      }
      const result=await ctx.api('projects/'+p.id+'/home','PATCH',{version,modules:tiles,boardModules});
      if(dead)return;
      await accepted(result.project);
      await ctx.refresh();
    }
  });
  root.onclick=e=>{
    const art=e.target.closest('.oa-album [data-step],.oa-album [data-show]');
    if(!art)return;
    selectedArt=art.hasAttribute('data-step')?(selectedArt+Number(art.dataset.step)+p.gallery.length)%p.gallery.length:Number(art.dataset.show);
    paintArt();
  };
  board.mount();
  if(state.homeEdit){
    state.homeEdit=false;
    queueMicrotask(()=>board.editLayout());
  }
  return {
    update:board.update,dirty:board.dirty,editing:board.editing,editLayout:board.editLayout,
    destroy(){dead=true;board.destroy();fitNotes.disconnect();root.onclick=null;}
  };
}

export function taskList(ctx,root,p,state){
  const can=p.manage&&p.status==='active',frozen=p.status==='archived',index=indexTasks(p.tasks);
  const filters={all:'全部任务',mine:'我负责的',unfinished:'未完成'};
  const active=state.filter||ctx.s.preferences.taskFilter||'all';
  const rows=p.tasks.filter(t=>active==='all'||(active==='mine'?people(t).includes(ctx.s.user.name):t.status!=='done'));
  const sizes={task:[205,126],status:[101,92],owner:[138,96],progress:[120,88],
    report:[210,120],photos:[130,76],due:[84,70],actions:[112,104]};
  const columns=taskHeaders(p).map(c=>[c.system||c.id,c.name,...(sizes[c.system]||[136,72])]);
  const galleries=new Map();
  const cell=(html,cls='')=>`<td class="${cls}"><div class="task-cell">${html}</div></td>`;
  function row(t){
    const status=stageOf(t,index),waiting=waitingFor(t,index);
    const note=t.history.find(h=>h.note)?.note||t.note;
    const photos=t.history.flatMap(h=>h.photos||[]);
    const canReport=mayReport(p,ctx.s.user.name,t,p.manage||ctx.s.user.admin);
    if(photos.length)galleries.set(t.id,photos);
    const builtIn={
      task:cell(`<button type="button" class="task-name" data-act="task" data-id="${t.id}">${esc(t.title)}</button>${waiting.length?'<small>等待 '+esc(waiting.map(t=>t.title).join('、'))+'</small>':''}`),
      status:cell(pill(status)),
      owner:cell(taskPeople(ctx,t)),
      progress:cell(`<div class="oa-percent">${bar(t.progress,status)}<span>${t.progress}%</span></div>`),
      report:cell(esc(note||'—'),'task-report'),
      photos:cell(photos.length?reportImages(photos,2):'—','task-photos'),
      due:cell(monthDay(t.due)||'—',due(ctx,t)?'bad-text':''),
      actions:cell(`<div class="row tight">${can?tool('taskEdit','编辑安排','edit',t.id):''}${cmd('task',canReport?'汇报':'查看','','link',t.id)}</div>`)
    };
    return `<tr id="oa-row-${t.id}" data-row="${t.id}" data-act="task" data-id="${esc(t.id)}">${columns.map(([key])=>
      builtIn[key]??cell(esc(t.fields[key]||'—'),'oa-attribute')).join('')}</tr>`;
  }
  root.innerHTML=`<div class="panel oa-list">
    <div class="oa-taskbar"><div class="segments" id="task-filter">${Object.entries(filters).map(([k,label])=>
      `<button data-act="taskFilter" data-id="${k}" aria-pressed="${active===k}">${label}</button>`).join('')}</div>
    ${taskViews(p,'tasks')}</div>
    ${rows.length?`<div class="oa-table" data-scroll><table>
    <colgroup>${columns.map(()=>'<col>').join('')}</colgroup>
    <thead><tr>${columns.map(([,name])=>'<th scope="col">'+esc(name)+'</th>').join('')}</tr></thead><tbody>${rows.map(row).join('')}</tbody></table></div>`:
      empty(p.tasks.length?'没有符合条件的任务':'尚未分配任务','projects')}</div>`;
  if(rows.length){
    taskGrid(root,ctx.s.user.name,p,columns,state);
    $('.oa-table',root).onclick=e=>{
      const photo=e.target.closest('[data-photo]');
      if(!photo)return;
      const images=galleries.get(photo.closest('[data-row]').dataset.row);
      viewPhotos(images,images.indexOf(photo.dataset.photo));
    };
  }
  if(state.last){
    const el=document.getElementById('oa-row-'+state.last);
    if(el){el.classList.add('oa-recent');el.scrollIntoView({block:'nearest'});}
    state.last=null;
  }
  return {};
}

const size=n=>n<1024?n+' B':n<1048576?(n/1024).toFixed(1)+' KB':(n/1048576).toFixed(1)+' MB';
export function resources(ctx,root,p){
  const can=p.status==='active';
  let files=p.resources||[],busy=false,dead=false,revision=0;
  const formats=new Map(Object.entries({png:'png',jpg:'jpeg',jpeg:'jpeg',jfif:'jpeg',webp:'webp',gif:'gif',bmp:'bmp',avif:'avif',ico:'x-icon',svg:'svg+xml',apng:'apng'}));
  const typeOf=file=>formats.get(file.name.split('.').at(-1).toLowerCase());
  const controller=new AbortController();
  async function preview(file,el){
    if(!file||el.hasAttribute('aria-busy'))return;
    el.setAttribute('aria-busy','true');
    try{
      const r=await fetch(imageURL(file.id),{signal:controller.signal});
      if(!r.ok)throw Error('无法加载图片');
      // Keep the original download isolated. Only an img element consumes this blob.
      const blob=await r.blob();
      if(dead)return;
      const url=URL.createObjectURL(blob.slice(0,blob.size,'image/'+typeOf(file)));
      const layer=viewPhotos([{url,name:file.name}]);
      layer.addEventListener('close',()=>URL.revokeObjectURL(url),{once:true});
    }catch(e){if(!dead)errorText(e);}
    finally{el.removeAttribute('aria-busy');}
  }
  root.innerHTML=`<section class="panel oa-resources"><div class="oa-caps"><h2>项目资源 <small></small></h2>
    <label class="oa-search">${icon('search',17)}<input type="search" placeholder="搜索文件" aria-label="搜索文件"></label></div>
    ${can?`<button class="oa-dropzone">${icon('upload',22)}<strong>选择文件或拖到这里</strong><span>单个文件最多 64 MB</span></button><input type="file" multiple hidden>`:''}
    <div class="oa-file-items"></div><div role="alert" class="error"></div></section>`;
  const list=$('.oa-file-items',root),search=$('input[type=search]',root),info=$('.error',root);
  const render=()=>{
    $('h2 small',root).textContent=files.length;
    list.innerHTML=files.filter(f=>f.name.toLowerCase().includes(search.value.toLowerCase())).map(f=>{
      const ext=(f.name.match(/\.([a-zA-Z0-9]{1,6})$/)?.[1]||'FILE').toUpperCase();
      const del=can&&(p.manage||f.owner===ctx.s.user.name);
      const image=typeOf(f),start=image?`<button type="button" class="oa-resource-preview" data-preview="${esc(f.id)}">`:`<a href="${imageURL(f.id)}" download="${esc(f.name)}">`;
      return `<div class="oa-resource">${start}<span class="oa-file-badge" data-ext="${ext}">${ext}</span>
        <span class="grow"><strong>${esc(f.name)}</strong><small>${size(f.bytes)}</small></span>${image?'</button>':'</a>'}
        ${person(ctx,f.owner)}<time>${time(f.created)}</time>
        <div class="row tight"><a class="icon-btn" aria-label="下载 ${esc(f.name)}" href="${imageURL(f.id)}" download="${esc(f.name)}">${icon('download')}</a>
        ${del?tool('removeFile','移除资源','trash',f.id,'danger-link'):''}</div></div>`;
    }).join('')||empty(search.value?'未找到文件':'还没有资源','folder');
  };
  const sync=async()=>{
    const token=++revision;
    const result=await ctx.api('projects/'+p.id+'/resources');
    if(!dead&&revision===token){p.resources=files=result.resources;render();}
  };
  search.oninput=render;render();
  if(!p.resources)sync().catch(errorText);
  list.onclick=e=>{
    const image=e.target.closest('[data-preview]');
    if(image)return preview(files.find(f=>f.id===image.dataset.preview),image);
    const id=e.target.closest('[data-act=removeFile]')?.dataset.id;
    if(!id)return;
    const f=files.find(a=>a.id===id);
    confirmAction('移除资源','移除「'+f.name+'」？','移除',async()=>{
      await ctx.api('projects/'+p.id+'/resources/'+id,'DELETE',{});await sync();
    },true);
  };
  if(can){
    const drop=$('.oa-dropzone',root),pick=$('input[type=file]',root),label=$('strong',drop);
    const add=async items=>{
      if(!items.length||busy)return;
      busy=true;drop.disabled=true;info.textContent='';
      const failed=[];
      try{
        for(const [i,file] of items.entries()){
          if(dead)return;
          label.textContent='上传中 '+(i+1)+' / '+items.length;
          try{
            if(file.size>67108864)throw Error('超过 64 MB');
            if(!file.size)throw Error('空文件');
            await ctx.api('projects/'+p.id+'/resources?name='+encodeURIComponent(file.name),'POST',file,true);
          }catch(error){failed.push(file.name+' '+error.message);}
        }
        if(!dead){
          await sync();if(failed.length)info.textContent=failed.join('　');else toast('已上传 '+items.length+' 个文件');
        }
      }catch(e){if(!dead)errorText(e);}
      finally{busy=false;drop.disabled=false;label.textContent='选择文件或拖到这里';}
    };
    drop.onclick=()=>pick.click();pick.onchange=()=>{add([...pick.files]);pick.value='';};
    const panel=$('.oa-resources',root);
    panel.ondragover=e=>{e.preventDefault();drop.classList.add('over');};
    panel.ondragleave=e=>{if(!panel.contains(e.relatedTarget))drop.classList.remove('over');};
    panel.ondrop=e=>{e.preventDefault();drop.classList.remove('over');add([...e.dataTransfer.files]);};
  }
  return {sync,invalidate(){++revision;},dirty:()=>busy,destroy(){dead=true;controller.abort();}};
}
