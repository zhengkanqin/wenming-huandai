// Keep the form's select as the source of truth on engines without ::picker.
export const nativePicker=globalThis.CSS?.supports('(appearance:base-select) and selector(select::picker(select))')&&'HTMLSelectedContentElement' in globalThis;
if(!nativePicker&&typeof document!=='undefined')installPicker();

function installPicker(){
  document.documentElement.classList.add('custom-picker');
  let active;
  function close(restore=true){
    if(!active)return;
    const {list,select,events}=active;
    active=null;
    events.abort();list.remove();select.removeAttribute('data-picker-open');
    if(restore&&select.isConnected)select.focus({preventScroll:true});
  }
  function open(select){
    close(false);
    const opts=Array.from(select.options).filter(o=>!o.hidden);
    if(!opts.some(o=>!o.disabled))return;
    const list=document.createElement('div'),events=new AbortController();
    const scope={signal:events.signal},dialog=select.closest('dialog[open]');
    list.className='pixel-list';list.setAttribute('role','listbox');
    list.setAttribute('aria-label',select.getAttribute('aria-label')||select.labels?.[0]?.firstChild?.textContent?.trim()||'选择');
    if(list.showPopover)list.popover='manual';
    const box=select.getBoundingClientRect();
    list.style.minWidth=Math.min(box.width,innerWidth-16)+'px';
    list.style.fontSize=getComputedStyle(select).fontSize;
    const rows=opts.map(o=>{
      const row=document.createElement('div');
      row.tabIndex=-1;row.textContent=o.label;
      row.setAttribute('role','option');
      row.setAttribute('aria-selected',String(o.selected));
      row.setAttribute('aria-disabled',String(o.disabled));
      row.onclick=()=>{
        if(o.disabled||!select.isConnected||select.disabled)return;
        close();
        if(select.selectedIndex===o.index)return;
        select.selectedIndex=o.index;
        for(const type of ['input','change'])select.dispatchEvent(new Event(type,{bubbles:true}));
      };
      list.append(row);return row;
    });
    (dialog||document.body).append(list);
    list.showPopover?.();
    active={select,list,events};select.setAttribute('data-picker-open','');
    const below=innerHeight-box.bottom-12,above=box.top-12,up=below<list.offsetHeight&&above>below;
    list.style.maxHeight='min(var(--picker-height),'+Math.max(40,up?above:below)+'px)';
    list.style.left=Math.max(8,Math.min(box.left,innerWidth-list.offsetWidth-8))+'px';
    list.style.top=(up?box.top-list.offsetHeight-4:box.bottom+4)+'px';
    const choices=rows.filter((_,i)=>!opts[i].disabled);
    function focus(row){
      row.focus({preventScroll:true});
      if(row.offsetTop<list.scrollTop)list.scrollTop=row.offsetTop-4;
      else if(row.offsetTop+row.offsetHeight>list.scrollTop+list.clientHeight)list.scrollTop=row.offsetTop+row.offsetHeight-list.clientHeight+4;
    }
    focus(choices.find(r=>r.getAttribute('aria-selected')==='true')||choices[0]);
    list.onkeydown=e=>{
      const i=choices.indexOf(e.target);
      if(e.key==='Tab'){close();return;}
      e.stopPropagation();e.preventDefault();
      if(e.key==='Escape')close();
      else if(e.key==='Enter'||e.key===' ')e.target.click();
      else if(e.key==='Home'||e.key==='End')focus(choices.at(e.key==='Home'?0:-1));
      else if(e.key==='ArrowDown'||e.key==='ArrowUp')focus(choices[(i+(e.key==='ArrowUp'?-1:1)+choices.length)%choices.length]);
      else if(e.key.length===1){
        const match=choices.slice(i+1).concat(choices.slice(0,i+1)).find(r=>r.textContent.toLowerCase().startsWith(e.key.toLowerCase()));
        if(match)focus(match);
      }
    };
    const leave=()=>close(false);
    window.addEventListener('resize',leave,scope);
    window.addEventListener('blur',leave,scope);
    window.addEventListener('hashchange',leave,scope);
    dialog?.addEventListener('close',leave,scope);
    document.addEventListener('scroll',e=>{if(!list.contains(e.target))leave();},{...scope,capture:true});
    document.addEventListener('focusin',e=>{if(!list.contains(e.target)&&e.target!==select)leave();},scope);
  }
  const control=e=>e.target.closest?.('select:not(:disabled,[multiple])');
  document.addEventListener('pointerdown',e=>{
    if(active&&!active.list.contains(e.target)&&control(e)!==active.select)close(false);
    if(control(e)&&!e.button)e.preventDefault();
  },true);
  document.addEventListener('mousedown',e=>{if(control(e)&&!e.button)e.preventDefault();},true);
  document.addEventListener('click',e=>{
    const select=control(e);if(!select)return;
    e.preventDefault();
    if(active?.select===select)close();else open(select);
  },true);
  document.addEventListener('keydown',e=>{
    const select=control(e);
    if(!select||!['Enter',' ','ArrowDown','ArrowUp','F4'].includes(e.key))return;
    e.preventDefault();e.stopPropagation();open(select);
  },true);
}
