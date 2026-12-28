import {esc,icon} from './ui.js';
let data,loading,lookup,rows;
export function loadItems(){
  if(!loading)loading=fetch('/api/items/catalog.json',{credentials:'same-origin'}).then(async r=>{
    if(!r.ok)throw Error('物品图集尚未建立');
    data=await r.json();lookup=new Map();rows=[];
    for(const row of data.items){
      lookup.set(row[0],row);
      rows.push([row,(row[0]+' '+row[1]+' '+row[4]).toLowerCase()]);
    }
    globalThis.__afnItemIcon=itemIcon;
    globalThis.dispatchEvent?.(new Event('afn-items-ready'));
    return data;
  }).catch(err=>{loading=null;throw err;});
  return loading;
}
export const itemName=id=>lookup?.get(id)?.[1]||id;
export function itemIcon(id,size=36){
  const entry=lookup?.get(id),fallback=`<span class="item-icon fallback" style="--size:${size}px" aria-label="${esc(id||'未选物品')}">${icon('number',Math.round(size*.73))}</span>`;
  if(!entry||entry[2]<0)return fallback;
  const i=entry[2],side=data.cols,sheet=data.pages[Math.floor(i/(side*side))];
  const x=(i%side)*100/(side-1),y=(Math.floor(i/side)%side)*100/(side-1);
  return `<span class="item-icon" aria-label="${esc(id)}" style="--size:${size}px;background-image:url(/api/items/${sheet}.png);background-size:${side*100}% ${side*100}%;background-position:${x}% ${y}%"></span>`;
}
function find(q){
  if(!q)return rows.filter(([r])=>r[2]>=0).map(([r])=>r);
  const words=q.toLowerCase().trim().split(/\s+/),exact=[],prefix=[],rest=[];
  for(const [r,idx] of rows){
    if(!words.every(w=>idx.includes(w)))continue;
    const labels=[r[0],r[0].split(':')[1],r[1],r[4]].map(x=>String(x||'').toLowerCase());
    if(labels.includes(words.join(' ')))exact.push(r);
    else if(labels.some(v=>v.startsWith(words[0])))prefix.push(r);
    else rest.push(r);
  }
  return exact.concat(prefix,rest);
}
export function picker(container,id,select,{iconsOnly=false}={}){
  container.innerHTML=`<div class="item-search">${icon('search',16)}<input placeholder="物品名或 ID" maxlength="150" aria-label="搜索物品"></div><div class="item-grid" data-scroll><div class="item-window"></div></div><div class="item-caption"></div>`;
  const input=container.querySelector('input'),grid=container.querySelector('.item-grid'),caption=container.querySelector('.item-caption');
  const content=grid.firstElementChild;
  let matches=[],timer,frame,columns=1,pitch=38,range='';
  const mounted=new Map();
  const valid=q=>/^[a-z0-9_.-]+:[a-z0-9_.\/-]+$/.test(q);
  // Keep a bounded window of real buttons even for a modpack with thousands
  // of items. Padding reserves the remaining rows so the scrollbar is exact.
  function paint(){
    const css=getComputedStyle(content);
    columns=Math.max(1,css.gridTemplateColumns.split(' ').length);
    pitch=parseFloat(css.gridAutoRows)+parseFloat(css.rowGap);
    if(!pitch)return;
    const rows=Math.ceil(matches.length/columns);
    const start=Math.max(0,Math.floor(grid.scrollTop/pitch)-2);
    const end=Math.min(rows,Math.ceil((grid.scrollTop+grid.clientHeight)/pitch)+3);
    const next=[columns,rows,start,end].join('/');
    if(range===next)return;
    range=next;
    content.style.paddingTop=(start*pitch)+'px';
    content.style.paddingBottom=((rows-end)*pitch)+'px';
    const from=start*columns,to=Math.min(matches.length,end*columns);
    for(const [i,b] of mounted)if(i<from||i>=to){b.remove();mounted.delete(i);}
    let cursor=content.firstElementChild;
    for(let i=from;i<to;i++){
      if(!mounted.has(i)){
        const [key,name]=matches[i],button=document.createElement('button');
        button.type='button';button.dataset.item=key;button.dataset.index=String(i);
        button.ariaLabel=name;button.ariaDescription=key;button.ariaPressed=String(id===key);
        button.innerHTML=itemIcon(key,30);
        content.insertBefore(button,cursor);mounted.set(i,button);
      }else cursor=cursor?.nextElementSibling;
    }
  }
  function schedule(){
    if(frame)return;
    frame=requestAnimationFrame(()=>{frame=0;paint();});
  }
  function search(){
    if(!container.isConnected||!grid.isConnected)return;
    const q=input.value.trim();matches=rows?find(q):[];
    range='';mounted.clear();content.replaceChildren();grid.scrollTop=0;
    if(iconsOnly)matches=matches.filter(row=>row[2]>=0);
    else if(valid(q)&&!lookup?.has(q))matches.unshift([q,q]);
    paint();
    caption.textContent=matches.length?(itemName(id)||matches[0][1]):rows?'未找到物品':iconsOnly?'物品图集不可用':'可直接输入物品 ID';
  }
  function info(button){
    const key=button?.dataset.item;
    if(key)caption.textContent=itemName(key)+'　'+key;
  }
  const bounds=new ResizeObserver(()=>{
    if(!grid.isConnected){bounds.disconnect();return;}
    schedule();
  });
  bounds.observe(grid);
  grid.addEventListener('scroll',schedule,{passive:true});
  grid.addEventListener('keydown',e=>{
    const step={ArrowLeft:-1,ArrowRight:1,ArrowUp:-columns,ArrowDown:columns}[e.key];
    const at=e.target.closest('[data-item]')?.dataset.index;
    if(!step||at==null)return;
    e.preventDefault();
    const index=Math.max(0,Math.min(matches.length-1,Number(at)+step)),top=Math.floor(index/columns)*pitch;
    if(top<grid.scrollTop)grid.scrollTop=top;
    if(top+pitch>grid.scrollTop+grid.clientHeight)grid.scrollTop=top+pitch-grid.clientHeight;
    paint();mounted.get(index)?.focus({preventScroll:true});
  });
  grid.addEventListener('mouseover',e=>info(e.target.closest('[data-item]')));
  grid.addEventListener('focusin',e=>info(e.target.closest('[data-item]')));
  grid.addEventListener('click',e=>{const b=e.target.closest('[data-item]');if(b)select(b.dataset.item);});
  input.oninput=()=>{clearTimeout(timer);timer=setTimeout(search,90);};
  input.onkeydown=e=>{
    if(e.isComposing)return;
    if(e.key==='Enter'||e.key==='ArrowDown'){
      e.preventDefault();clearTimeout(timer);search();
      if(e.key==='ArrowDown')mounted.get(0)?.focus();
      else if(matches.length)select(matches[0][0]);
    }
  };
  input.focus({preventScroll:true});
  loadItems().catch(()=>null).then(()=>{
    search();
    if(grid.isConnected&&container.closest('dialog[open]'))container.scrollIntoView({block:'nearest'});
  });
}
