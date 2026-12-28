// Keys are laid out once. Polling and command acknowledgements only update
// the affected controls, preserving scroll, focus and the spring action.
function keyHint(l,c){
  if(l.hint)return l.hint;
  const operation=l.action==='pulse'?'脉冲 '+l.ticks+' 刻　强度 '+l.strength:
    l.action==='toggle'?'切换开关':l.action==='signal'?'信号强度 '+l.strength:'写入 '+l.value;
  return (c?.name?c.name+'　':'')+operation;
}

export function mountButtons(root,config,rows,itemIcon,labelColor,model){
  const scroll=document.createElement('div'),bank=document.createElement('div');
  scroll.className='keys-outer';
  scroll.dataset.scroll='';
  bank.className='key-bank';
  const hint=document.createElement('span');
  hint.hidden=true;hint.className='key-hint';hint.setAttribute('aria-hidden','true');
  const keys=rows.map(({l,c},index)=>{
    const key=document.createElement('button');
    const name=l.label||c?.name||'未绑定',color=l.color||config.accent||'#287c66';
    key.type='button';
    key.className=model.face==='top'?'top-button':'keycap';
    key.dataset.do='push';
    key.dataset.i=index;
    key.ariaDescription=keyHint(l,c);
    if(l.hint){
      const reveal=()=>{
        const bounds=root.getBoundingClientRect();
        hint.classList.toggle('below',key.getBoundingClientRect().top<bounds.top+bounds.height/2);
        hint.textContent=l.hint;hint.hidden=false;
      };
      key.onpointerenter=e=>{if(e.pointerType!=='touch')reveal();};
      key.onfocus=()=>{if(key.matches(':focus-visible'))reveal();};
      key.onpointerleave=key.onblur=()=>{hint.hidden=true;};
    }
    key.setAttribute('aria-label',name);
    const count=Array.from(name).reduce((n,ch)=>n+(/[\u0000-\u007f]/.test(ch)?.61:1),0);
    const props={
      '--letters':Math.max(1,Math.min(5,count)),
      '--color':color,'--label':l.labelColor||labelColor(color),'--span':l.width||12,
      '--height':(l.height||52)+'px','--key-size':(l.fontSize||config.font||16)+'px',
      '--button-align':l.align||'center'
    };
    for(const [prop,value] of Object.entries(props))key.style.setProperty(prop,value);
    key.insertAdjacentHTML('afterbegin','<span class="key-seat" aria-hidden="true"></span><span class="key-press"><span class="key-legend"><span class="key-text"></span></span></span>');
    const legend=key.querySelector('.key-legend');
    legend.firstChild.textContent=name;
    if(l.item)legend.insertAdjacentHTML('afterbegin',itemIcon(l.item,model.solo?48:Math.min(32,Math.floor((l.height||52)*.6))));
    bank.append(key);
    return key;
  });
  scroll.append(bank);root.append(scroll);
  if(rows.some(r=>r.l.hint))root.append(hint);
  return (rows,locked=false)=>{
    rows.forEach(({busy,ready,online,c},i)=>{
      const key=keys[i],disabled=locked||!ready;
      if(disabled!==key.disabled)key.disabled=disabled;
      if(key.getAttribute('aria-busy')!==String(!!busy))key.setAttribute('aria-busy',String(!!busy));
      key.classList.toggle('interlocked',!locked&&!ready&&!busy&&online&&!!c?.canWrite);
    });
  };
}
