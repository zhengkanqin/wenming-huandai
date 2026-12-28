import {nativePicker} from './picker.js';
import {initialURL} from './beads.js';
export const $=(s,root=document)=>root.querySelector(s);
export const $$=(s,root=document)=>Array.from(root.querySelectorAll(s));
import {esc} from './markup.js';
export {esc};
const paths={
  nodes:'M3 9h5v6H3zM16 3h5v6h-5zM16 15h5v6h-5zM8 12h4M16 6h-4v12h4',
  sheet:'M3 4h18v16H3zM3 9h18M3 14h18M10 9v11M16 9v11',
  picture:'M3 4h18v16H3zM3 17l6-6 5 5 3-3 4 4M14 8a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0z',
  team:'M3 20v-2a5 5 0 0 1 5-5h2a5 5 0 0 1 5 5v2M5 7a4 4 0 1 0 8 0 4 4 0 1 0-8 0M16 4a3.5 3.5 0 0 1 0 7m1 3q4 0 4 5v1',
  folder:'M2 5h8l2 3h10v12H2zM2 11h20',
  file:'M5 2h9l5 5v15H5zM14 2v6h5M8 12h8m-8 4h6',
  bold:'M6 4h7a4 4 0 0 1 0 8H6zm0 8h9a4 4 0 0 1 0 8H6z',
  center:'M4 5h16M7 10h10M4 15h16M7 20h10',
  align:'M4 5h16M4 10h10M4 15h16M4 20h10',
  alignRight:'M4 5h16M10 10h10M4 15h16M10 20h10',
  sum:'M19 7V4H5l8 8-8 8h14v-3',
  flag:'M5 21V4q3-2 7 0t8 0v10q-4 2-8 0t-7 0',
  reorder:'M8 5h.1M15 5h.1M8 12h.1M15 12h.1M8 19h.1M15 19h.1',
  erase:'M3 14 14 3h2l6 6L10 21H8l-5-5zM8 9l8 8M10 21h11',
  eyedrop:'M13 7l4-4a2.8 2.8 0 0 1 4 4l-4 4m-6-6 8 8M12 8l-9 9v4h4l9-9',
  bucket:'M4 3l8 8M3 12l8-8 9 9-8 8H10l-7-7zM4 13h15M21 17v3',

  menu:'M3 5h18M3 12h18M3 19h18',fold:'M3 4h18v16H3zM9 4v16m7-12-4 4 4 4',
  open:'M3 4h18v16H3zM9 4v16m4-12 4 4-4 4',
  redo:'M20 10H10a6 6 0 0 0 0 12m4-18 6 6-6 6',copy:'M8 8h12v13H8zM4 16V3h12',
  move:'M12 2v20M2 12h20M9 5l3-3 3 3M9 19l3 3 3-3m4-10 3 3-3 3M5 9l-3 3 3 3',
  desktop:'M2 4h20v13H2zM12 17v4m-5 0h10',mobile:'M6 3h12v18H6zM11 18h2',
  grid:'M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z',
  up:'m5 15 7-7 7 7',left:'m15 5-7 7 7 7',expand:'M14 3h7v7M21 3l-8 8M3 14v7h7M3 21l8-8',
  shrink:'M21 10h-7V3m0 7 7-7M3 14h7v7m0-7-7 7',eye:'M2 12Q12-3 22 12 12 27 2 12ZM9 12a3 3 0 1 0 6 0 3 3 0 0 0-6 0Z',
  bind:'M10 14l4-4M8 10l-3 3a4 4 0 0 0 6 6l3-3m-4-8 3-3a4 4 0 1 1 6 6l-3 3',
  hand:'M5 13V7a2 2 0 0 1 3 0v5-8a2 2 0 0 1 4 0v8-7a2 2 0 0 1 4 0v7-4a2 2 0 0 1 4 0v8l-4 6H9L2 14q0-3 3-1l3 2',
  key:'M9 12a5 5 0 1 1 3 3L7 20H3v-4zm7-4h.1',
  cross:'m4 4 16 16M4 20 20 4',save:'M4 3h13l4 4v14H4zM8 3v6h8V3M8 21v-8h9v8',
  overview:'M3 10 12 3l9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z',
  channels:'M5 4a11 11 0 0 0 0 16M19 4a11 11 0 0 1 0 16M8 7a7 7 0 0 0 0 10M16 7a7 7 0 0 1 0 10M10 12a2 2 0 1 0 4 0 2 2 0 0 0-4 0Z',
  projects:'M8 5H4v16h16V5h-4M8 3h8v4H8zM8 13l3 3 5-6',
  maps:'M2 5l7-3 6 3 7-3v17l-7 3-6-3-7 3zM9 2v17m6-14v17',
  unlock:'M3 20v-9h18v9zM7 11V8a5 5 0 0 1 10 0M12 15v2',conceal:'M3 3l18 18M9.6 5.2Q17 4 22 12l-3 3.6M6 6.5Q3.8 8 2 12q6.1 9.5 15.3 5.5M10 10a3 3 0 0 0 4 4',
  private:'M3 19v-6h18v7H3zM7 13V8a5 5 0 0 1 10 0v5M12 16v1',
  control:'M4 5h16v14H4zM8 9h8M8 13h5M8 17h3',
  person:'M8 7a4 4 0 1 0 8 0 4 4 0 0 0-8 0ZM4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2',
  add:'M12 4v16M4 12h16',minus:'M4 12h16',close:'M5 5l14 14M19 5 5 19',
  refresh:'M20 8a9 9 0 0 0-16-1M4 3v5h5m-5 8a9 9 0 0 0 16 1m0 4v-5h-5',
  edit:'M4 15 16 3a2 2 0 0 1 3 0l2 2a2 2 0 0 1 0 3L9 20l-6 1zM14 5l5 5',
  trash:'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
  star:'m12 2 3 6.4 7 1-5 5 1.1 7-6.1-3.4-6.1 3.4 1.1-7-5-5 7-1Z',
  arrow:'M4 12h16m-6-6 6 6-6 6',right:'m9 5 7 7-7 7',down:'m5 9 7 7 7-7',
  gear:'M3 6h7m4 0h7M3 18h11m4 0h3M3 12h2m4 0h12M10 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0ZM5 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0ZM14 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0Z',
  send:'m3 11 18-8-7 18-3-7zM11 14 21 3',
  notice:'M3 9h5l11-5v16L8 15H3zM8 9v6l2 6H6l-2-6m18-5v4',
  signal:'M3 18v-2m6 2v-6m6 6V8m6 10V4',pulse:'M2 12h6V5h8v7h6M6 19h12',
  boolean:'M12 2v10m-6-7a9 9 0 1 0 12 0',
  number:'M3 7 12 2l9 5v10l-9 5-9-5ZM3 7l9 5 9-5m-9 5v10M7 5l9 5',
  text:'M3 5h18v13H9l-5 3v-3H3zM7 9h10M7 13h6',
  map:'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0ZM9 10a3 3 0 1 0 6 0 3 3 0 1 0-6 0Z',
  history:'M3 12a9 9 0 1 0 2-6l-2 3M3 4v5h5m4-2v5l4 2',
  computer:'M3 4h18v13H3zM12 17v4m-5 0h10M6 8l2 2-2 2m5 0h4',
  search:'M3 10a7 7 0 1 0 14 0 7 7 0 1 0-14 0ZM15 15l6 6',
  check:'m4 12 5 5L20 6',upload:'M12 16V3M6 9l6-6 6 6M3 15v6h18v-6',download:'M12 3v12m0 0 5-5m-5 5-5-5M4 21h16',
  point:'M4 12a8 8 0 1 0 16 0 8 8 0 1 0-16 0ZM11 12a1 1 0 1 0 2 0 1 1 0 1 0-2 0Z',
  line:'M3 16h4v4H3zM10 4h4v4h-4zM17 13h4v4h-4zM6 16l5-8m2 0 5 5',
  area:'M3 5h4v4H3zM17 3h4v4h-4zM16 17h4v4h-4zM7 7l10-2m2 2-1 10m-2 1L5 9',
  aim:'M5 12a7 7 0 1 0 14 0 7 7 0 1 0-14 0ZM12 2v5m0 10v5M2 12h5m10 0h5',
  layers:'m2 7 10-5 10 5-10 5Zm0 5 10 5 10-5M2 17l10 5 10-5',
  undo:'M4 10h10a6 6 0 0 1 0 12M10 4l-6 6 6 6',
  exit:'M10 4H4v16h6m-1-8h13l-5-5m0 10 5-5',
  bolt:'M14 2 4 14h7l-1 8L20 9h-7z',
  clock:'M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0Zm9-5v5l4 2',
  more:'M4 12h.5m7.3 0h.5m7.2 0h.5',
  archive:'M3 4h18v4H3zm2 4v12h14V8m-10 4h6',
  calendar:'M3 5h18v16H3zM7 3v4m10-4v4M3 10h18',
  fit:'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6',
  list:'M8 5h13M8 12h13M8 19h13M3 5h.2M3 12h.2M3 19h.2'
};
export const icon=(name,size=18)=>`<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${name==='more'?3:1.8}" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]||paths.point}"/></svg>`;
export const button=(act,label='',pic='',cls='',id='',attrs='')=>`<button type="button" data-act="${act}" data-id="${esc(id)}" class="btn ${cls}" ${attrs}>${pic?icon(pic):''}${esc(label)}</button>`;
export const ib=(act,title,pic,id='',cls='',attrs='')=>`<button type="button" data-act="${act}" data-id="${esc(id)}" class="icon-btn ${cls}" title="${esc(title)}" aria-label="${esc(title)}" ${attrs}>${icon(pic)}</button>`;
const selectedLabel=nativePicker
  ?'<button type="button"><selectedcontent></selectedcontent></button>':'';
export const options=(values,current)=>selectedLabel+Object.entries(values).map(([k,v])=>`<option value="${esc(k)}" ${String(current)===k?'selected':''}>${esc(v)}</option>`).join('');
export const checked=v=>v?'checked':'';
export const empty=(text,pic='list')=>`<div class="empty">${icon(pic,24)}<span>${esc(text)}</span></div>`;
export const dimensions={overworld:'主世界',the_nether:'下界',the_end:'末地'};
export const types={text:'文本',number:'数值',boolean:'开关',map:'地图'};
export const signalTypes={write:'写入信道',signal:'调节信号',pulse:'发送脉冲'};
export const statusNames={pending:'待领取',leased:'执行中',acked:'已执行',partial:'部分送达',failed:'失败',unknown:'待核实',expired:'已过期',cancelled:'已撤回'};
export const tasks={todo:'待处理',doing:'进行中',done:'已完成',blocked:'受阻'};
export const time=(date,detail=false)=>date?new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',...(detail?{second:'2-digit'}:{})}).format(date):'暂无上报';
export const field=(label,name,value='',extra='',type='text')=>`<label>${esc(label)}<input name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`;
export const select=(label,name,values,current='',extra='')=>`<label>${esc(label)}<select name="${name}" ${extra}>${options(values,current)}</select></label>`;
export const area=(label,name,value='',max=1024,extra='')=>`<label>${esc(label)}<textarea name="${name}" rows="3" maxlength="${max}" ${extra}>${esc(value)}</textarea></label>`;
export const checkbox=(label,name,value,cls='check')=>`<label class="${cls}"><input type="checkbox" name="${name}" ${checked(value)}>${esc(label)}</label>`;
export function avatar(name,profile={}){
  const item=profile.item||(typeof profile.image==='string'&&profile.image.startsWith('item:')?profile.image.slice(5):'');
  if(item){
    const rendered=globalThis.__afnItemIcon?.(item,32);
    if(rendered)return '<span class="avatar avatar-item" aria-hidden="true">'+rendered+'</span>';
    return '<span class="avatar avatar-item" data-item-avatar="'+esc(item)+'" aria-hidden="true">'+icon('number',20)+'</span>';
  }
  const src=profile.anonymous?initialURL('?'):profile.image||initialURL(profile.name||name);
  return '<span class="avatar" aria-hidden="true"><img width="32" height="32" alt="" src="'+esc(src)+'"></span>';
}
export function hydrateItemAvatars(root=document){
  if(!globalThis.__afnItemIcon)return;
  const nodes=[];
  if(root.matches?.('[data-item-avatar]'))nodes.push(root);
  nodes.push(...(root.querySelectorAll?.('[data-item-avatar]')||[]));
  for(const node of nodes){
    const item=node.dataset.itemAvatar,rendered=globalThis.__afnItemIcon(item,32);
    if(rendered){
      if(node.id==='login-avatar'){
        node.className='avatar avatar-item';node.removeAttribute('data-item-avatar');node.innerHTML=rendered;
      }else node.outerHTML='<span class="avatar avatar-item" aria-hidden="true">'+rendered+'</span>';
    }
  }
}
export const tag=(value,cls='')=>`<span class="tag ${cls}">${esc(value)}</span>`;
export const group=(title,body,action='',cls='')=>`<section class="panel ${cls}"><header class="section-title"><h3>${esc(title)}</h3>${action}</header>${body}</section>`;
export const mast=(title='')=>`<div class="mast"><div class="pennant"><h1>${esc(title)}</h1></div></div>`;
export const page=(title,actions='',caption='')=>`<div class="page-head"><div>${mast(title)}${caption?`<p>${esc(caption)}</p>`:''}</div><div class="row wrap">${actions}</div></div>`;

let toastTimer;
export function toast(message,bad=false) {
  const box=$('#toast');
  box.hidden=false;box.classList.toggle('bad',bad);box.textContent=message;
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>box.hidden=true,4000);
}
const dialog=$('#dialog'),form=$('#dialog-form');
let onSave=null,epoch=0,closing;
const abort=()=>{if (!form.hasAttribute('aria-busy'))dialog.close();};
$('#dismiss').innerHTML=icon('close');
$('#dismiss').onclick=abort;
dialog.oncancel=e=>{if(form.hasAttribute('aria-busy'))e.preventDefault();};
dialog.addEventListener('close',()=>{
  if(dialog.open)return;
  epoch++;
  onSave=null;$('#dialog-content').replaceChildren();$('#modal-foot').replaceChildren();
  const fn=closing;closing=null;fn?.();
});
export function closeModal(){dialog.close();}
export function modal(title,html,{save,label='保存',extra='',danger=false,wide=false,close,onOpen}={}) {
  epoch++;
  form.removeAttribute('aria-busy');
  onSave=save;closing=close;
  $('#modal-title').textContent=title;
  $('#dialog-content').innerHTML=html;
  $('#modal-error').textContent='';
  $('#modal-foot').innerHTML=extra+`<span class="grow"></span><button type="button" data-back class="btn">${save?'取消':'关闭'}</button>`+
    (save?`<button type="submit" class="btn ${danger?'danger':'primary'}">${esc(label)}</button>`:'');
  $('[data-back]',form).onclick=abort;
  dialog.classList.toggle('wide-modal',wide);
  if(!dialog.open)dialog.showModal();
  $('#dialog-content').scrollTop=0;
  onOpen?.(form);
  return form;
}
export function errorText(e) {
  const line=e.message||String(e);
  if(dialog.open)$('#modal-error').textContent=line;
  else toast(line,true);
}
form.addEventListener('submit',async e=>{
  e.preventDefault();
  if(!onSave||form.hasAttribute('aria-busy'))return;
  const rev=epoch;
  $('#modal-error').textContent='';form.setAttribute('aria-busy','true');
  const data=new FormData(form);
  try {
    const result=await onSave(Object.fromEntries(data),data,form);
    if(rev===epoch&&result!==false)dialog.close();
  } catch(err){if(rev===epoch)errorText(err);}
  finally{if(rev===epoch) form.removeAttribute('aria-busy');}
});
export const confirmAction=(title,info,label,save,destructive=false)=>modal(title,`<p class="confirm-text">${esc(info)}</p>`,{label,save,danger:destructive});
