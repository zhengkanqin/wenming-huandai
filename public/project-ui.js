import {icon,esc,avatar,tasks} from './ui.js';
import {people,waitingFor} from './workflow.js';

export const cmd=(act,caption,pic='',cls='',id='',attrs='')=>`<button type="button" data-act="${act}" class="btn ${cls}" data-id="${esc(id)}" ${attrs}>${pic?icon(pic,17):''}<span>${esc(caption)}</span></button>`;
export const tool=(act,caption,pic,id='',cls='',attrs='')=>`<button type="button" data-act="${act}" class="icon-btn ${cls}" data-id="${esc(id)}" aria-label="${esc(caption)}" ${attrs}>${icon(pic,17)}</button>`;
export const display=(ctx,user)=>ctx.s.profiles[user]?.name||user;
export const head=(ctx,user)=>avatar(user,ctx.s.profiles[user]);
export const person=(ctx,user)=>`<span class="oa-person">${head(ctx,user)}<span class="ellip">${esc(display(ctx,user))}</span></span>`;
export function stackPeople(ctx,names,max=4){
  return `<span class="oa-stack" aria-label="${esc(names.map(n=>display(ctx,n)).join('、'))}">${names.slice(0,max).map(n=>head(ctx,n)).join('')}${names.length>max?`<b>+${names.length-max}</b>`:''}</span>`;
}
export const taskPeople=(ctx,t,limit=3)=>`<span class="oa-assigned">${stackPeople(ctx,people(t),limit)}<span class="ellip">${esc(people(t).map(w=>display(ctx,w)).join('、'))}</span></span>`;
export const statuses={...tasks,waiting:'等待前置'};
export const stageOf=(task,index)=>waitingFor(task,index).length?'waiting':task.status;
export function pill(status){
  return `<span class="oa-state" data-status="${status}">${icon(({waiting:'private',todo:'clock',done:'check',doing:'pulse',blocked:'minus'})[status],13)}${statuses[status]}</span>`;
}
export function stats(p){
  const n=p.tasks.length,done=p.tasks.filter(t=>t.status==='done').length;
  const pct=n?Math.round(p.tasks.reduce((v,t)=>v+t.progress,0)/n):0;
  return {n,done,pct};
}
export const bar=(progress,status='')=>`<span class="oa-meter" data-status="${status}"><i style="--done:${progress}%"></i></span>`;
export const monthDay=date=>date?.slice(5).replace('-','/')||'';
export const due=(ctx,t)=>t.due&&t.status!=='done'&&t.due<new Date(ctx.now()+28800000).toISOString().slice(0,10);
export function players(ctx,names,checked,name='members',locked=''){
  return `<div class="oa-players">${names.map(w=>`<label class="oa-player">
      <input type="checkbox" name="${name}" value="${esc(w)}" ${checked.includes(w)?'checked':''} ${locked===w?'disabled':''}>
      ${head(ctx,w)}<span class="ellip">${esc(display(ctx,w))}</span><i>${icon('check',12)}</i>
    </label>`).join('')}</div>`;
}
export const separator=(name,action='')=>`<div class="oa-caption"><h3>${esc(name)}</h3>${action}</div>`;
export const routeTo=(p,key='')=>'projects/'+p.id+(key?'/'+key:'');
export function taskViews(p,current){
  return `<nav class="segments oa-mode" aria-label="任务视图">${['tasks','flow'].map((mode,i)=>
    `<a href="#${routeTo(p,mode)}" ${current===mode?'aria-current="page"':''}>${icon(i?'nodes':'list',16)}${i?'节点图':'列表'}</a>`
  ).join('')}</nav>`;
}
