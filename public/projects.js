import {$,esc,icon,mast,errorText,toast,confirmAction} from './ui.js';
import {routeTo,cmd,tool} from './project-ui.js';
import {projectForm,assignForm,reportForm,archiveProject} from './project-forms.js';
import {center,overview,resources,taskList,myTodoDialog} from './project-pages.js';
import {flowView} from './project-flow.js';
import {sheetView} from './project-sheets.js';
import {closeProjectLayers} from './project-media.js';
import {setFavorite,syncFavoriteButtons} from './navigation.js';
import {people} from './workflow.js';

export function isProjectRoute(dest,projects){
  const [base,id,tab,extra]=dest.split('/');
  return base==='projects'&&(dest==='projects'||extra===undefined&&projects.some(p=>p.id===id)&&
    (!tab||['tasks','flow','sheets','resources'].includes(tab)));
}
const projectPath=id=>'projects/'+id;
const tabs={home:['项目首页','overview'],tasks:['任务','projects'],sheets:['表格','sheet'],resources:['资源','folder']};
const drawer=tool('drawer','打开导航','menu','','mobile-menu');

export function makeProjects(ctx,drawNav){
  let live,headRequest=0,centerState={filter:'active',search:''},states=new Map(),timer,detail;
  const forProject=id=>{
    if(!states.has(id))states.set(id,{});
    return states.get(id);
  };
  async function list(){
    const token=++headRequest;
    const data=await ctx.api('projects');
    if(token!==headRequest||!ctx.s)return;
    ctx.s.projects=data.projects;drawNav();
    live?.update();
  }
  function changed({pid,part,sheet}){
    if(part==='project'){
      // This may be a membership change, even when the sheet itself did not change.
      if(detail?.id===pid)detail.sheet=null;
      clearTimeout(timer);timer=setTimeout(()=>list().catch(errorText),65);
    }else if(detail?.id===pid){
      // Files and spreadsheet permissions have revisions independent of the project.
      if(part==='sheets'||part==='cells'&&detail.sheet?.sheet.id===sheet)detail.sheet=null;
      if(part==='sheets'||part==='resources'){
        detail[part]++;
        if(detail.project)detail.project[part]=null;
      }
      if(live?.id===pid)live.changed(part,sheet);
    }
  }
  function reconnect(){
    if(!detail)return;
    for(const part of ['sheets','resources'])changed({pid:detail.id,part});
  }
  function open(screen,dest){
    const [,id,tab='home']=dest.split('/'),state=forProject(id),isTask=tab==='tasks'||tab==='flow';
    let todos,jump=tab==='tasks'?state.jump:null;
    delete state.jump;
    // Only the current project survives tab changes. Never persist data or drafts.
    if(!id||detail?.id!==id)detail=id?{id,sheets:0,resources:0}:null;
    const cache=detail;
    let firstPaint=true,dead=false,part=null,p,body,generation=0,key='',lazy=0,refreshToken=0,projectMenu=null;
    const head=()=>ctx.s.projects.find(a=>a.id===id);
    const editing=()=>part?.dirty?.()||false;
    const pending=()=>editing()||part?.editing?.()||!!document.querySelector('.oa-overlay[open],#dialog[open] .oa-form,#dialog[open] .oa-report-form');
    function hideProjectMenu(){projectMenu?.remove();projectMenu=null;}
    function closeProjectMenu(e){
      if(projectMenu&&!e.target.closest('.oa-project-menu,[data-act=projectSettings]'))hideProjectMenu();
    }
    function showProjectMenu(button){
      hideProjectMenu();
      if(!p?.manage)return;
      const active=p.status==='active';
      const menu=document.createElement('div');
      menu.className='oa-project-menu';
      menu.innerHTML=(active?cmd('projectEdit','编辑项目','edit')+
        cmd('projectHomeLayout','编辑首页布局','grid')+
        cmd('projectHostManage','主机管理','computer'):'')+
        cmd('projectArchive',active?'归档项目':'恢复项目',active?'archive':'undo')+
        (!active?cmd('projectDelete','彻底删除项目','trash','danger-link'):'');
      screen.append(menu);projectMenu=menu;
      const r=button.getBoundingClientRect();
      menu.style.left=Math.max(6,Math.min(r.right-menu.offsetWidth,innerWidth-menu.offsetWidth-10))+'px';
      menu.style.top=Math.max(6,Math.min(r.bottom+6,innerHeight-menu.offsetHeight-10))+'px';
      menu.querySelector('button')?.focus({preventScroll:true});
    }
    const header=(title,buttons='')=>`<div class="page-head">${drawer}${mast(title)}<div class="row oa-head-actions">${buttons}</div></div>`;
    const mark=()=>JSON.stringify([ctx.s.profiles,id?head()?.version:ctx.s.projects.map(r=>[r.id,r.version])]);
    function frame(p){
        const active=p.status==='active',can=active&&p.manage;
        const tools=p.manage?tool('projectSettings','项目设置','edit',p.id,'oa-frame oa-project-settings'):'';
        screen.innerHTML=header(p.name,(!active?'<b class="oa-archived">已归档</b>':'')+tools)+
          `<section class="oa-section">
          <div class="oa-bar"><nav class="oa-tabs">${Object.entries(tabs).map(([k,[text,pic]])=>
            `<a href="#${routeTo(p,k==='home'?'':k)}" ${(isTask&&k==='tasks'||tab===k)?'aria-current="page"':''}>${icon(pic,17)}<span>${text}</span></a>`).join('')}</nav>
          ${isTask&&can?`<div class="oa-task-actions">${cmd('taskCreate','分配任务','add','primary')}</div>`:''}</div>
          <div class="oa-body" data-tab="${tab}"></div></section>`;
        body=$('.oa-body',screen);
    }
    function paint(){
      hideProjectMenu();
      part?.destroy?.();part=null;key=mark();
      const previous=screen.scrollTop;
      if(!id){
        screen.innerHTML=header('项目中心',`<label class="oa-search oa-head-search">${icon('search',17)}<input type="search" placeholder="搜索项目" value="${esc(centerState.search)}" aria-label="搜索项目"></label>`+cmd('projectNew','新建项目','add','primary'));
        part=center(ctx,screen,centerState);
        todos?.render();
      }else{
        frame(p);
        if(tab==='home')part=overview(ctx,body,p,state,accepted,dismissed);
        else if(tab==='tasks'){
          if(jump)state.last=jump;
          part=taskList(ctx,body,p,state);
        }
        else if(tab==='flow')part=flowView(ctx,body,p,state,{accepted,task:t=>reportForm(ctx,p,t,accepted),
          assign:(t,parent)=>assignForm(ctx,p,t,accepted,parent)});
        else if(tab==='sheets')part=sheetView(ctx,body,p,cache);
        else part=resources(ctx,body,p);
        document.title=p.name+' | 文明环带';
      }
      if(firstPaint){firstPaint=false;ctx.recent.restore();}
      else if(previous>0)screen.scrollTop=previous;
      ctx.recent.queue();
      if(jump){
        const task=taskBy(jump);
        jump=null;
        if(!task||p.status!=='active'||task.status==='done'||!people(task).includes(ctx.s.user.name)){
          toast('待办已更新');return;
        }
        reportForm(ctx,p,task,accepted);
      }
    }
    function readDetail(){
      const version=head()?.version;
      if(cache.read&&cache.read.version===version)return cache.read.promise;
      const {sheets,resources}=cache;
      const read={version};
      cache.read=read;
      read.promise=ctx.api(projectPath(id)).then(({project})=>{
        // A notification can arrive while this response is still in transit.
        if(cache.sheets!==sheets)project.sheets=null;
        if(cache.resources!==resources)project.resources=null;
        return project;
      }).finally(()=>{if(cache.read===read)cache.read=null;});
      return read.promise;
    }
    async function load(force=false,retry=true){
      const request=++generation;
      if(!id||dead)return;
      let next;
      try{
        next=await readDetail();
        if(dead||request!==generation)return;
        if(!head()){ctx.go('projects');return;}
        if(next.version<head().version){
          if(retry)return load(force,false);
          throw Error('项目已更新，请重新加载');
        }
      }
      catch(error){
        if(dead||request!==generation)return;
        if(!p)body.innerHTML='<button class="btn" data-act="retryProject">重新加载</button>';
        throw error;
      }
      cache.sheet=null;cache.project=next;
      if(!force&&pending()&&p&&next.status===p.status&&tab!=='sheets'){
        lazy=next.version;return;
      }
      lazy=0;
      if(tab==='sheets'&&part?.setProject){
        p=next;key=mark();part.setProject(p);return;
      }
      p=next;paint();
    }
    async function accepted(project,created=false,task){
      if(dead)return;
      ++generation;lazy=0;
      if(task)state.last=task.id;
      if(created){
        await ctx.refresh();
        if(!dead)ctx.go(projectPath(project.id));return;
      }
      cache.read=null;cache.sheet=null;
      cache.project=p=project;paint();await list();
    }
    function update(){
      if(dead)return;
      const nextKey=mark();
      if(!id){
        if(nextKey!==key)paint();
        else syncFavoriteButtons(screen,ctx.s);
        return;
      }
      if(!head()){ctx.go('projects');return;}
      if(!p)return;
      if(nextKey===key&&!lazy&&head().version<=p.version){part?.update?.();return;}
      if(head().version>p.version||lazy){
        if(pending()&&tab!=='sheets'&&head().status===p.status){lazy=head().version;return;}
        key=nextKey;
        if(cache.project?.version>=head().version&&cache.project!==p){
          lazy=0;p=cache.project;paint();return;
        }
        load().catch(errorText);return;
      }
      key=nextKey;
      if(!editing()&&tab!=='sheets'&&tab!=='resources')paint();
    }
    function notify(what,sheet){
      if(dead)return;
      if(what==='cells'&&tab==='sheets'){part?.changed?.(sheet);return;}
      if(what==='sheets'&&tab==='sheets'||what==='resources'&&tab==='resources'){
        part?.invalidate?.();
        clearTimeout(refreshToken);
        refreshToken=setTimeout(()=>part?.sync?.()?.catch(errorText),55);
      }
    }
    const dismissed=()=>{if(lazy&&!pending())update();};
    const taskBy=tid=>p.tasks.find(t=>t.id===tid);
    function act(action,target,button){
      if(action!=='projectSettings')hideProjectMenu();

      if(action==='projectNew')return projectForm(ctx,null,accepted);
      if(action==='myTodos'&&!id){
        todos=myTodoDialog(ctx,(pid,tid)=>{
          forProject(pid).jump=tid;
          ctx.go(projectPath(pid)+'/tasks');
        });
        return;
      }
      if(action==='retryProject')return load(true);
      if(action==='projectFavorite')return setFavorite(ctx,'projects/'+target,button.ariaPressed!=='true');
      if(action==='projectDelete'){
        const item=p||ctx.s.projects.find(row=>row.id===target);
        if(!item||item.status!=='archived'||!(item.owner===ctx.s.user.name||ctx.s.user.superuser))return;
        const {name,id:pid,version}=item;
        return confirmAction('彻底删除项目','永久删除「'+name+'」及其频道、专属主机、映射、模块、任务、表格和文件？此操作无法撤销。','彻底删除',async()=>{
          await ctx.api(projectPath(pid),'DELETE',{version});
          await ctx.refresh();
          if(!dead&&id)ctx.go('projects');
          toast('项目已删除');
        },true);
      }
      if(action==='projectSettings')return showProjectMenu(button);
      if(action==='taskFilter'&&!p){centerState.filter=target;paint();return;}
      if(!p)return;
      if(['projectEdit','projectImages','projectMembers','projectArchive','taskCreate'].includes(action)&&(editing()||part?.editing?.())){
        toast('请先保存当前修改');return;
      }
      switch(action){
        case 'projectEdit':return projectForm(ctx,p,accepted);
        case 'projectHomeLayout':
          if(tab==='home')return part?.editLayout?.();
          state.homeEdit=true;return ctx.go(routeTo(p));
        case 'projectHostManage':ctx.requestedFolder=p.projectSpaceId;return ctx.go('control');
        case 'projectImages':return projectForm(ctx,p,accepted,'art');
        case 'projectMembers':return projectForm(ctx,p,accepted,'people');
        case 'projectArchive':return archiveProject(ctx,p,async project=>{await accepted(project);await ctx.refresh();});
        case 'report':return reportForm(ctx,p,null,accepted);
        case 'taskCreate':return assignForm(ctx,p,null,accepted);
        case 'taskEdit':return assignForm(ctx,p,taskBy(target),accepted);
        case 'task':return reportForm(ctx,p,taskBy(target),accepted);
        case 'taskFilter':
          state.filter=target;paint();
          return ctx.prefs({taskFilter:target});
      }
    }
    function handle(e){
      if(projectMenu&&!e.target.closest('.oa-project-menu,[data-act=projectSettings]'))hideProjectMenu();
      if(e.target.closest('.resize-col,.resize-row,[data-photo]'))return;
      const b=e.target.closest('[data-act]');
      if(!b||b.disabled||b.dataset.act==='drawer')return;
      if(b.matches('tr[data-row]')){
        const selected=window.getSelection();
        if(selected&&!selected.isCollapsed&&b.contains(selected.anchorNode))return;
      }
      if(['projectFavorite','projectDelete'].includes(b.dataset.act))e.preventDefault();
      try{Promise.resolve(act(b.dataset.act,b.dataset.id,b)).catch(errorText);}catch(error){errorText(error);}
    }
    const result={id,dirty:editing,changed:notify,update,
      mount(){
        live=result;
        screen.addEventListener('click',handle);$('#dialog').addEventListener('close',dismissed);
        document.addEventListener('pointerdown',closeProjectMenu);
        if(!id)return paint();
        if(cache.project?.version>=head().version){
          p=cache.project;paint();return;
        }
        frame(head());
        body.innerHTML='<div class="oa-loader"><span class="oa-loading"></span></div>';
        load(true).catch(e=>{if(!dead)errorText(e);});
      },
      destroy(){
        dead=true;clearTimeout(refreshToken);
        todos?.close();
        hideProjectMenu();document.removeEventListener('pointerdown',closeProjectMenu);
        part?.destroy?.();closeProjectLayers();
        $('#dialog').removeEventListener('close',dismissed);screen.removeEventListener('click',handle);
        if(live===result)live=null;
      }};
    return result;
  }
  return {open,changed,reconnect,leave(){detail=null;},reset(){live=null;detail=null;clearTimeout(timer);headRequest++;states.clear();centerState={filter:'active',search:''};}};
}
