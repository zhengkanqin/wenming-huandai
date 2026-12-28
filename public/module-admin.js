import {$,$$,esc,icon,mast,empty,errorText} from './ui.js';
import {placeableModels,categories,category} from './module-defs.js';
import {drawModuleSample} from './catalog.js';
import {landscape} from './project-art.js';
import {bar} from './project-ui.js';

const groups={...categories,home:'项目首页'};
const types=Object.keys(placeableModels);
const groupOf=type=>category(type)||'home';

function tile(type){
  const model=placeableModels[type];
  return `<article class="policy-card" data-model="${type}">
    <div class="sample-art ${model.solo?'single-key':''}" inert aria-hidden="true"></div>
    <button type="button" role="switch" data-policy="${type}" aria-label="允许新增${esc(model.name)}">
      <span>${esc(model.name)}</span><i aria-hidden="true"></i>
    </button>
  </article>`;
}
function sample(el,type){
  if(type==='home-gallery')el.innerHTML=landscape('rail');
  else if(type==='home-progress')el.innerHTML='<div class="oa-sample-progress"><b>72%</b>'+bar(72)+'</div>';
  else if(type==='home-activity')el.innerHTML='<div class="oa-sample-activity">'+icon('history',24)+'<i></i><i></i></div>';
  else drawModuleSample(el,type);
}

export function makeModuleAdmin(ctx,screen){
  const pending=new Map(),events=new AbortController();
  let search,groupsRoot,disabledOnly=false,signature='';
  function draw(){
    if(events.signal.aborted)return;
    const blocked=new Set(ctx.s.disabledModules);
    for(const [type,off] of pending)if(off)blocked.add(type);else blocked.delete(type);
    const q=search.value.trim().toLowerCase();
    const next=JSON.stringify([q,disabledOnly,[...blocked],[...pending]]);
    if(signature===next)return;
    signature=next;
    $('[data-disabled-count]',screen).textContent=blocked.size;
    for(const tab of $$('[data-policy-filter]',screen))tab.ariaPressed=String((tab.dataset.policyFilter==='disabled')===disabledOnly);
    let total=0;
    for(const group of $$('.policy-group',groupsRoot)){
      let count=0;
      for(const card of $$('.policy-card',group)){
        const type=card.dataset.model,off=blocked.has(type),control=$('[data-policy]',card);
        control.setAttribute('aria-checked',String(!off));
        control.setAttribute('aria-busy',String(pending.has(type)));
        const match=type.includes(q)||placeableModels[type].name.toLowerCase().includes(q)||groups[groupOf(type)]===q;
        card.hidden=disabledOnly&&!off||!match;
        if(!card.hidden)count++;
      }
      total+=count;
      group.hidden=!count;
    }
    const none=$('.policy-empty',screen);
    none.hidden=total>0;
    if(!total)none.innerHTML=empty(q?'没有匹配的模块':'暂无禁用的模块','grid');
  }
  async function change(e){
    const button=e.target.closest('[data-policy]');
    if(!button)return;
    const type=button.dataset.policy;
    if(pending.has(type))return;
    const disabled=button.getAttribute('aria-checked')==='true';
    pending.set(type,disabled);draw();
    try{
      await ctx.mutate('control/module-policy','PATCH',{type,disabled});
    }catch(error){errorText(error);}
    finally{pending.delete(type);draw();}
  }
  function mount(){
    screen.innerHTML=`<div class="page-head">${mast('模块管理')}
      <label class="oa-search">${icon('search',17)}<input type="search" placeholder="搜索模块" aria-label="搜索模块"></label></div>
      <section class="panel policy-panel">
        <header><div><h2>新增权限</h2><small>关闭后，已有模块仍可使用和编辑</small></div>
          <nav class="segments" aria-label="权限筛选">
            <button type="button" data-policy-filter="all">全部 ${types.length}</button>
            <button type="button" data-policy-filter="disabled">已禁用 <span data-disabled-count></span></button>
          </nav>
        </header>
        <div class="policy-groups">
          ${Object.entries(groups).filter(([id])=>id!=='all').map(([id,name])=>`
            <section class="policy-group"><h3>${name}</h3>
              <div>${types.filter(type=>groupOf(type)===id).map(tile).join('')}</div>
            </section>`).join('')}
        </div>
        <div class="policy-empty" hidden></div>
      </section>`;
    groupsRoot=$('.policy-groups',screen);
    search=$('.oa-search input',screen);
    for(const card of $$('.policy-card',groupsRoot))sample(card.firstElementChild,card.dataset.model);
    search.oninput=draw;
    for(const tab of $$('[data-policy-filter]',screen)){
      tab.onclick=()=>{disabledOnly=tab.dataset.policyFilter==='disabled';draw();};
    }
    groupsRoot.addEventListener('click',change,{signal:events.signal});
    draw();
  }
  return {mount,update:draw,destroy:()=>events.abort()};
}
