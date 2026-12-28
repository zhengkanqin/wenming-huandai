import {$,$$,esc,errorText,field,area,select,modal,icon,confirmAction,toast,empty,time} from './ui.js';
import {people,indexTasks,dependencies,waitingFor,analyze,taskHeaders,taskLabels,canReport as mayReport} from './workflow.js';
import {display,person,players,separator,pill,stageOf,taskPeople} from './project-ui.js';
import {themes,landscape,themeOf} from './project-art.js';
import {mediaDraft,viewPhotos,imageURL} from './project-media.js';

const checked=(form,key)=>[...form.querySelectorAll('[name="'+key+'"]:checked')].map(e=>e.value);
function projectCandidates(ctx,p){
  const creator=p?(p.createdBy??p.owner):ctx.s.user.name;
  const showAdmin=creator==='admin'||p?.members.includes('admin');
  return Object.keys(ctx.s.accounts).filter(id=>id!=='admin'||showAdmin);
}
const labelButton=(k,name,pic)=>`<button type="button" class="icon-btn" data-form="${k}" aria-label="${esc(name)}">${icon(pic,16)}</button>`;

export function projectForm(ctx,p,accepted,focus=''){
  const owner=p?.owner||ctx.s.user.name,theme=p?themeOf(p):'rail';
  const candidates=projectCandidates(ctx,p);
  const media=mediaDraft(ctx,p?.gallery||[],false,p?.cover,p?.coverPosition);
  const content=`<div class="oa-form oa-project-form"><div class="oa-fields">
    ${field('项目名称','name',p?.name,'required maxlength="72" autocomplete="off"')}
    <div class="oa-cover"><div class="oa-caption"><h3>项目封面</h3>
      <button type="button" class="btn small" data-cover-pick>${icon('upload',16)}上传封面</button>
      <input type="file" hidden data-cover-file accept="image/png,image/jpeg,image/webp,image/gif,image/avif,image/bmp">
    </div><div class="oa-themes" role="group" aria-label="封面插画">${Object.entries(themes).map(([k,name])=>
      `<label><input type="radio" name="theme" value="${k}" ${theme===k&&!p?.cover?'checked':''}>${landscape(k)}<span>${name}</span></label>`).join('')}
      <button type="button" data-cover-custom hidden aria-label="使用自定义封面"><img alt=""><span>自定义</span></button>
    </div><div class="oa-cover-position" data-cover-position hidden aria-label="封面裁剪位置">${[['left top','左上'],['center top','上中'],['right top','右上'],['left center','左中'],['center center','居中'],['right center','右中'],['left bottom','左下'],['center bottom','下中'],['right bottom','右下']].map(([v,n])=>`<button type="button" data-position="${v}" aria-label="${n}">${n}</button>`).join('')}</div><div class="error" role="alert" data-cover-error></div></div>
    ${area('说明','description',p?.description,500)}
    </div><div class="oa-fields">
    ${p?select('项目负责人','owner',Object.fromEntries(candidates.map(w=>[w,display(ctx,w)])),owner):
      '<input type="hidden" name="owner" value="'+esc(owner)+'"><div class="oa-caption"><h3>项目负责人</h3>'+person(ctx,owner)+'</div>'}
    ${separator('项目成员','<span class="dim" data-total></span>')}
    ${players(ctx,candidates,p?.members||[owner],'members',owner)}
  </div>${media.html}</div>`;
  modal(p?'编辑项目':'新建项目',content,{
    label:p?'保存项目':'创建项目',wide:true,close:media.close,
    onOpen:f=>{
      media.mount(f);
      const update=()=>{
        for(const el of $$('[name=members]',f)){
          el.disabled=el.value===f.elements.owner.value;
          if(el.disabled)el.checked=true;
        }
        $('[data-total]',f).textContent=checked(f,'members').length+' 人';
      };
      $('.oa-project-form',f).onchange=update;update();
      if(focus==='art'||focus==='people')$(focus==='art'?'.oa-media':'.oa-players',f).scrollIntoView({block:'nearest'});
      else f.elements.name.focus();
    },
    save:async(d,fd,f)=>{
      const info={name:d.name,theme:d.theme||theme,description:d.description,owner:d.owner,members:checked(f,'members'),version:p?.version};
      if(p&&p.owner!==d.owner&&!confirm('将项目负责人改为「'+display(ctx,d.owner)+'」？'))return false;
      info.gallery=await media.serialize();
      info.cover=await media.cover();info.coverPosition=media.coverPosition();
      const result=await ctx.api(p?'projects/'+p.id:'projects',p?'PATCH':'POST',info);
      await accepted(result.project,!p);
    }
  });
}
export function archiveProject(ctx,p,accepted){
  const frozen=p.status==='archived',verb=frozen?'恢复':'归档';
  confirmAction(verb+'项目',verb+'「'+p.name+'」？'+(frozen?'项目频道、主机、映射和模块将一并恢复。':'项目将转为只读，频道和主机暂停运行。恢复时会保留映射和模块。'),verb,async()=>{
    const result=await ctx.api('projects/'+p.id,'PATCH',{version:p.version,status:frozen?'active':'archived'});
    await accepted(result.project);
  });
}
function columnRow(c={},value=''){
  if(c.system)return `<div class="oa-col system-col" data-system="${c.system}">
    <span class="column-grip" aria-hidden="true">${icon('reorder',19)}</span>
    <input class="column-name" aria-label="${taskLabels[c.system]}列名" maxlength="32" placeholder="${taskLabels[c.system]}" value="${esc(c.name)}">
    <small>系统列　${taskLabels[c.system]}</small>
    <div class="column-moves">${labelButton('raise','上移','up')}${labelButton('lower','下移','down')}</div>
  </div>`;
  return `<div class="oa-col" data-key="${esc(c.id)}">
    <span class="column-grip" aria-hidden="true">${icon('reorder',19)}</span>
    <input class="column-name" aria-label="列名" maxlength="32" placeholder="列名" value="${esc(c.name)}">
    <input class="column-value" aria-label="任务列内容" maxlength="300" placeholder="本任务的内容" value="${esc(value)}">
    <div class="column-moves">${labelButton('raise','上移','up')}${labelButton('lower','下移','down')}${labelButton('remove','移除列','trash')}</div>
  </div>`;
}
function columnEditor(p,task){
  return `<section class="assignment-columns">
    <div class="oa-caption"><h3>任务列 <small data-column-count></small></h3>
      <div class="row tight">
        <label class="show-system-columns"><input type="checkbox" data-form="systems">系统列</label>
        <button type="button" class="btn small link" data-form="batch" aria-expanded="false">批量新增</button>
        <button type="button" class="btn small" data-form="add">${icon('add',16)}新建列</button>
      </div>
    </div>
    <div class="oa-column-quick" hidden>
      <textarea aria-label="批量新增列名" name="columns" rows="2" placeholder="每行一个列名"></textarea>
      <button type="button" class="btn small" data-form="insert">加入列表</button>
    </div>
    <div class="oa-column-head" aria-hidden="true"><span>列名（项目共用）</span><span>本任务的内容</span></div>
    <div class="oa-column-list">${p.columns.map(c=>columnRow(c,task?.fields[c.id])).join('')}</div>
  </section>`;
}
function bindColumns(f,p){
  const list=$('.oa-column-list',f),quick=$('.oa-column-quick',f),box=$('textarea',quick);
  const add=$('[data-form=add]',f),batch=$('[data-form=batch]',f),count=$('[data-column-count]',f);
  const rows=()=>[...list.children];
  const toggleSystems=$('[data-form=systems]',f);
  const positions=columns=>columns.map((c,i)=>c.system?{...c,index:i,last:i===columns.length-1}:null).filter(Boolean);
  let fixed=positions(taskHeaders(p));
  function readRow(el){
    const name=$('.column-name',el).value.trim();
    const system=el.dataset.system;
    if(system)return {system,name:name||taskLabels[system]};
    return {id:el.dataset.key||undefined,name,value:$('.column-value',el).value.trim()};
  }
  function mergeSystemRows(custom,make){
    const ordered=[...custom];
    for(const {index,last,system,name} of fixed)ordered.splice(last?ordered.length:index,0,make({system,name}));
    return ordered;
  }
  toggleSystems.onchange=()=>{
    if(toggleSystems.checked){
      const ordered=mergeSystemRows(rows(),c=>{
        const template=document.createElement('template');
        template.innerHTML=columnRow(c);
        return template.content.firstElementChild;
      });
      list.replaceChildren(...ordered);
    }else{
      fixed=positions(rows().map(readRow));
      for(const el of rows())if(el.dataset.system)el.remove();
    }
    refresh();
  };
  const customCount=()=>list.querySelectorAll('.oa-col:not(.system-col)').length;
  function refresh(){
    const size=customCount();
    count.textContent=size+' / 12';
    add.disabled=size>=12;
    batch.disabled=size>=12&&quick.hidden;
    $('.oa-column-head',f).hidden=!list.childElementCount;
    for(const el of rows()){
      $('[data-form=raise]',el).disabled=!el.previousElementSibling;
      $('[data-form=lower]',el).disabled=!el.nextElementSibling;
    }
  }
  function insert(names){
    if(customCount()+names.length>12)throw Error('自定义列最多 12 项');
    if(names.some(n=>[...n].length>32))throw Error('列名最多 32 个字符');
    const tail=list.lastElementChild?.dataset.system==='actions'?list.lastElementChild:null;
    const first=list.childElementCount-Number(!!tail);
    (tail||list).insertAdjacentHTML(tail?'beforebegin':'beforeend',names.map(name=>columnRow({name})).join(''));
    refresh();
    return list.children[first];
  }
  function toggle(open){
    quick.hidden=!open;
    batch.setAttribute('aria-expanded',String(open));
    if(open)box.focus();
  }
  function applyBatch(){
    const names=box.value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
    const first=insert(names);
    box.value='';toggle(false);refresh();
    return first;
  }
  batch.onclick=()=>{toggle(quick.hidden);refresh();};
  $('[data-form=insert]',f).onclick=()=>{
    try{const first=applyBatch();if(first)$('.column-value',first).focus();}
    catch(e){errorText(e);}
  };
  add.onclick=()=>{if(!add.disabled) $('.column-name',insert([''])).focus();};
  list.onkeydown=e=>{
    if(e.key!=='Enter'||e.isComposing||!e.target.matches('input'))return;
    e.preventDefault();
    const row=e.target.closest('.oa-col');
    const next=(e.target.matches('.column-name')&&$('.column-value',row))||row.nextElementSibling?.querySelector('.column-name');
    if(next)next.focus();else add.click();
  };
  list.onclick=e=>{
    const button=e.target.closest('button'),el=e.target.closest('.oa-col');
    if(!button||!el)return;
    if(button.dataset.form==='raise'&&el.previousElementSibling)list.insertBefore(el,el.previousElementSibling);
    if(button.dataset.form==='lower'&&el.nextElementSibling)list.insertBefore(el.nextElementSibling,el);
    if(button.dataset.form==='remove')el.remove();
    refresh();
    if(el.isConnected)el.scrollIntoView({block:'nearest'});
  };
  let drag;
  list.onpointerdown=e=>{
    const grip=e.target.closest('.column-grip');
    if(!grip||e.button!==0||drag)return;
    e.preventDefault();
    const el=grip.closest('.oa-col');
    list.setPointerCapture(e.pointerId);
    drag={el,id:e.pointerId,next:el.nextElementSibling};
    el.classList.add('moving');
  };
  list.onpointermove=e=>{
    if(drag?.id!==e.pointerId)return;
    const {el}=drag;
    const next=rows().find(row=>{
      if(row===el)return false;
      const r=row.getBoundingClientRect();
      return e.clientY<r.top+r.height/2;
    })||null;
    if(next!==el.nextElementSibling){
      list.insertBefore(el,next);el.scrollIntoView({block:'nearest'});
    }
  };
  list.onpointerup=list.onpointercancel=list.onlostpointercapture=e=>{
    if(drag?.id!==e.pointerId)return;
    if(e.type==='pointercancel')list.insertBefore(drag.el,drag.next);
    drag.el.classList.remove('moving');drag=null;refresh();
  };
  refresh();
  return ()=>{
    if(!quick.hidden&&box.value.trim())applyBatch();
    const entered=rows().map(readRow).filter(c=>c.id||c.name||c.value);
    const columns=toggleSystems.checked?entered:mergeSystemRows(entered,c=>c);
    if(columns.some(c=>!c.name))throw Error('请填写列名');
    const removed=p.columns.filter(c=>!columns.some(n=>n.id===c.id)&&p.tasks.some(t=>t.fields[c.id]));
    if(removed.length&&!confirm('移除「'+removed.map(c=>c.name).join('、')+'」会删除项目中所有任务的对应内容，继续吗？'))return null;
    return columns;
  };
}

export function assignForm(ctx,p,existing,accepted,after){
  const chosen=existing?dependencies(existing):after?[after]:[],assigned=existing?people(existing):[];
  const others=projectCandidates(ctx,p).filter(w=>!p.members.includes(w));
  const available=p.tasks.filter(t=>t.id!==existing?.id);
  let readColumns;
  const title=existing?'编辑任务':'分配任务';
  const index=indexTasks(p.tasks);
  modal(title,`<div class="oa-form oa-assignment">
    <div class="oa-fields">${field('任务名称','title',existing?.title,'required maxlength="120"')}
      ${field('截止日期','due',existing?.due,'','date')}
      ${separator('负责人','<small data-assigned></small>')}
      ${players(ctx,p.members,assigned,'staff')}
      ${others.length?`<details class="oa-more" ${others.some(w=>assigned.includes(w))?'open':''}><summary>${icon('team',16)}邀请并指派 ${icon('down',15)}</summary>
        ${players(ctx,others,assigned,'invites')}</details>`:''}
    </div><div class="oa-fields oa-prerequisites">
      ${separator('前置任务','<small data-deps></small>')}
      ${available.length?`<div class="oa-deps">${available.map(t=>`<label>
        <input type="checkbox" name="deps" value="${t.id}" ${chosen.includes(t.id)?'checked':''}>
        <span>${esc(t.title)}</span>${pill(stageOf(t,index))}</label>`).join('')}</div>`:empty('可独立开始','nodes')}
    </div>
    ${columnEditor(p,existing)}
    </div>`,{
    label:existing?'保存任务':'分配',wide:true,
    onOpen:f=>{
      const update=()=>{
        const count=checked(f,'deps').length;
        $('[data-deps]',f).textContent=count?'等待 '+count+' 项完成':'独立开始';
        $('[data-assigned]',f).textContent=(checked(f,'staff').length+checked(f,'invites').length)+' 人';
      };
      readColumns=bindColumns(f,p);
      $('.oa-assignment',f).onchange=update;update();f.elements.title.focus();
    },
    save:async(d,fd,f)=>{
      const invite=checked(f,'invites'),assignees=[...checked(f,'staff'),...invite];
      if(!assignees.length)throw Error('请勾选至少一名负责人');
      const dep=checked(f,'deps');
      const payload={version:existing?.version,title:d.title,due:d.due,dependencies:dep,assignees,invite};
      payload.columns=readColumns();
      if(!payload.columns)return false;
      payload.projectVersion=p.version;
      if(existing){
        const {error}=analyze(p.tasks.map(t=>t.id===existing.id?{...t,dependencies:dep}:t));
        if(error)throw Error(error);
      }
      const result=await ctx.api('projects/'+p.id+'/tasks'+(existing?'/'+existing.id:''),existing?'PATCH':'POST',payload);
      await accepted(result.project,false,result.task);
    }
  });
}

export function reportImages(images=[],limit=images.length){
  return !images.length?'':`<div class="oa-history-pics">${images.slice(0,limit).map((id,i)=>`<button type="button" data-photo="${esc(id)}" aria-label="查看第 ${i+1} 张">
    <img alt="" loading="lazy" src="${imageURL(id,true)}">${i===limit-1&&images.length>limit?'<span>+'+(images.length-limit)+'</span>':''}</button>`).join('')}</div>`;
}
export function photoClick(e){
  const item=e.target.closest('[data-photo]');
  if(!item)return;
  const list=$$('[data-photo]',item.parentNode);
  viewPhotos(list.map(el=>el.dataset.photo),list.indexOf(item));
}
export function reportEntry(ctx,h){
  return `<article class="oa-event">${person(ctx,h.actor)}
    <div><div class="oa-event-title">${h.title?`<strong>${esc(h.title)}</strong>${pill(h.status)}<b>${h.progress}%</b>`:'<strong>项目进展</strong>'}
      <time>${time(h.at)}</time></div>
      ${h.note?`<p>${esc(h.note)}</p>`:''}${reportImages(h.photos)}</div></article>`;
}
export function reportForm(ctx,p,t,accepted){
  const frozen=p.status==='archived',canReport=mayReport(p,ctx.s.user.name,t,p.manage||ctx.s.user.admin);
  if(!t&&!canReport)return;
  const media=mediaDraft(ctx,[],true),index=indexTasks(p.tasks);
  const waiting=t?waitingFor(t,index):[],locked=frozen||!canReport||!!waiting.length;
  const summary=t?`<div class="oa-report-meta">
    <div class="pair"><strong>${esc(t.title)}</strong>${pill(stageOf(t,index))}</div>
    <div class="pair">${taskPeople(ctx,t)}<small>${t.due?esc(t.due):''}</small></div>
    ${waiting.length?`<div class="oa-wait">${icon('private',14)}等待 ${esc(waiting.map(t=>t.title).join('、'))}</div>`:''}
    </div>`:'';
  const custom=t?`<div class="two">${p.columns.map(c=>field(c.name,'custom_'+c.id,t.fields?.[c.id]||'','maxlength="300"'+(frozen||!canReport?' readonly':''))).join('')}</div>`:'';
  const progress=!t?'':locked?`<div class="row">${pill(stageOf(t,index))}<strong>${t.progress}%</strong></div>`:
    `<div class="two">${select('状态','status',{todo:'待处理',doing:'进行中',done:'已完成',blocked:'受阻'},t.status)}
    ${field('进度（%）','progress',t.progress,'min="0" max="100" required','number')}</div>`;
  const history=t?`<details class="oa-more oa-history" ${frozen?'open':''}><summary>${icon('history',17)}汇报记录 ${icon('down',15)}</summary>
    <div class="oa-history-body">${t.history.map(h=>reportEntry(ctx,h)).join('')||empty('还没有汇报','text')}</div></details>`:'';
  modal(frozen?'任务详情':t?(canReport?'汇报任务':'任务详情'):'汇报项目进展',`<div class="oa-fields oa-report-form">
      ${summary+progress+custom}${frozen||!canReport?'':area('进展','note','',800)+media.html}${history}</div>`,{
    label:'提交汇报',close:media.close,
    onOpen:f=>{
      const log=$('.oa-history',f);
      if(log){
        log.onclick=photoClick;
        if(t.history.length>=30){
          let before;
          const more=document.createElement('button');more.type='button';more.className='btn link';more.textContent='更早的记录';
          log.append(more);
          more.onclick=async()=>{
            more.disabled=true;
            try{
              const result=await ctx.api('projects/'+p.id+'/reports?task='+t.id+'&before='+(before||t.history.at(-1).id));
              $('.oa-history-body',log).insertAdjacentHTML('beforeend',result.reports.map(h=>reportEntry(ctx,h)).join(''));
              before=result.next;more.hidden=!before;
            }catch(e){errorText(e);}
            finally{more.disabled=false;}
          };
        }
      }
      if(frozen||!canReport)return;
      media.mount(f);
      const el=f.elements;
      if(t&&!locked){
        el.status.onchange=()=>{
          if(el.status.value==='done')el.progress.value='100';
          else if(el.status.value==='todo')el.progress.value='0';
          else if(+el.progress.value===100)el.progress.value='99';
        };
        el.progress.oninput=()=>{
          if(el.progress.value==='')return;
          const n=+el.progress.value;
          if(n===100)el.status.value='done';
          else if(el.status.value!=='blocked')el.status.value=n?'doing':'todo';
        };
      }
    },
    save:frozen||!canReport?null:async d=>{
      const payload={photos:await media.serialize(),note:d.note};
      if(t){
        payload.version=t.version;
        if(!locked)Object.assign(payload,{status:d.status,progress:Number(d.progress)});
        payload.fields=Object.fromEntries(p.columns.map(c=>[c.id,d['custom_'+c.id]||'']));
      }
      const res=await ctx.api('projects/'+p.id+(t?'/tasks/'+t.id:'/reports'),t?'PATCH':'POST',payload);
      await accepted(res.project);toast('已提交汇报');
    }
  });
}
