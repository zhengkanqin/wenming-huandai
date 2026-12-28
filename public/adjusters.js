// The tiny switch and the bank share a slide, but use different layouts.
export const isOn=({l,c})=>l.action==='signal'?!!c?.active:!!c?.value;
const slide=`<svg viewBox="0 0 112 56" class="toggle-slide" aria-hidden="true">
  <rect x="2" y="4" width="108" height="50" rx="16" fill="#263e4b" opacity=".19"/>
  <rect x="2" y="2" width="108" height="50" rx="16" class="slide-track" stroke-width="3"/>
  <path d="M10 15Q11 8 18 8H94Q101 8 102 15" stroke="#fff" stroke-opacity=".25" stroke-width="3" fill="none"/>
  <path class="slide-on" fill="#fffef4" d="M29 18h5v18h-5z"/>
  <path fill="none" stroke="#fcfff8" stroke-width="4" d="M82 20a7 7 0 1 0 .01 0"/>
  <g class="slide-thumb">
    <rect x="8" y="10" width="42" height="39" rx="11" fill="#192d35" opacity=".38"/>
    <rect x="8" y="7" width="42" height="39" rx="11" fill="#d5dece"/>
    <rect x="8" y="7" width="42" height="35" rx="11" fill="#fffef2"/>
    <path d="M23 19v12m6-12v12m6-12v12" stroke="#aebfba" stroke-width="2.8"/>
    <path d="M22 18v11m6-11v11m6-11v11" stroke="#d1dfd9" stroke-width="1.5"/>
  </g>
</svg>`;

export function mountToggles(root,m,rows){
  const bank=m.type==='switch-bank',body=document.createElement('div');
  body.className=bank?'switch-rack':'switch-compact';
  if(bank){
    body.dataset.scroll='';
    body.style.setProperty('--bank-cols',Math.min(m.config.columns||1,Math.max(1,rows.length)));
  }
  const keys=rows.map(({l,c},i)=>{
    const key=document.createElement('button'),name=l.label||c?.name||m.name;
    key.type='button';key.className='mini-toggle';
    key.setAttribute('role','switch');key.ariaLabel=name;
    key.dataset.do='toggle';key.dataset.i=i;
    if(bank)key.style.setProperty('--accent',l.color);
    key.innerHTML=slide;
    if(bank||l.label){
      const caption=document.createElement('span');
      caption.className='ellip';caption.textContent=name;key.append(caption);
    }
    body.append(key);
    return key;
  });
  root.append(body);
  return (rows,locked=false)=>{
    rows.forEach((r,i)=>{
      const key=keys[i];
      key.setAttribute('aria-checked',String(isOn(r)));
      key.setAttribute('aria-busy',String(!!r.busy));
      key.disabled=locked||!r.ready;
      key.classList.toggle('interlocked',!!(r.online&&r.c?.canWrite&&!locked&&!r.ready));
    });
  };
}

// Native range input handles touch, keyboard and accessibility. Draw drafts
// locally. Only a completed gesture can issue a single signal change.
const range='<input type="range" min="0" max="15" step="1">';
const segments='<i></i>'.repeat(15);
const horizontal=`<div class="level-core">
    <div class="level-line"><span class="level-label ellip"></span><b><output>0</output><small>/ 15</small></b></div>
    <div class="level-bar" aria-hidden="true">${segments}<div class="level-wave">${segments}</div></div>
    <div class="level-rail">
      <div class="level-travel" aria-hidden="true">
        <div class="level-slot"></div>
        <div class="level-marks">${Array.from({length:16},(_,i)=>`<i>${i%5===0?'<b>'+i+'</b>':''}</i>`).join('')}</div>
        <div class="level-thumb"><i></i></div>
      </div>
      ${range}
    </div>
  </div>`;

const breaker=`<div class="breaker-plate">
  <span class="breaker-name ellip"></span>
  <div class="breaker-rail">
    <div class="breaker-path">
      <div class="breaker-slots" aria-hidden="true"><i></i><i></i></div>
      <div class="breaker-ticks" aria-hidden="true">${Array.from({length:16},(_,i)=>
        '<i>'+(i%5===0?'<b>'+(15-i)+'</b>':'')+'</i>').join('')}</div>
      <div class="breaker-grip"><i></i><output>0</output><i></i></div>
    </div>
    ${range}
  </div>
</div>`;
const compact=`<span class="ellip"></span>
  <div class="bank-slide"><div class="bank-run"><i></i></div>${range}</div><output>0</output>`;

export function mountFader(root,m,rows,commit){
  const body=document.createElement('div'),bank=m.type==='analog-bank',vertical=m.type==='analog-real';
  body.className='level-control'+(bank?' level-bank':vertical?' console-fader':'');
  root.append(body);
  if(bank){
    body.dataset.scroll='';
    body.style.setProperty('--bank-cols',Math.min(m.config.columns||1,Math.max(1,rows.length)));
  }
  const controls=rows.map(({l,c},i)=>{
    const el=bank?document.createElement('div'):body;
    const name=l.label||(bank?c?.name||'拉杆 '+(i+1):m.name);
    if(bank){
      el.className='bank-fader';el.dataset.i=i;
      el.style.setProperty('--accent',l.color);
      el.innerHTML=compact;el.querySelector('span').textContent=name;
      body.append(el);
    }else if(vertical){
      el.innerHTML=breaker;
      el.querySelector('.breaker-name').textContent=l.label||'';
    }else{
      el.innerHTML=horizontal;
      el.querySelector('.level-label').textContent=l.label||'激活强度';
    }
    const input=el.querySelector('input');
    input.ariaLabel=name+' 激活强度';
    if(vertical)input.setAttribute('aria-orientation','vertical');
    return bindRange(el,input,commit&&((value)=>commit(value,i)));
  });
  return (rows,locked=false)=>controls.forEach((update,i)=>update(rows[i],locked));
}

// Each control keeps its own readback, pending command and draft across refreshes.
function bindRange(body,input,commit){
  const read=body.querySelector('output'),ticks=body.querySelectorAll('.breaker-ticks i');
  let actual=0,held=false,keys=false,pending=null,last=-1,latest,grace;
  function paint(n){
    if(+input.value!==n)input.value=n;
    if(last===n)return;
    last=n;
    read.textContent=n;
    body.style.setProperty('--position',n/15*100+'%');
    ticks.forEach((el,i)=>el.classList.toggle('lit',15-i<=n&&n>0));
  }
  function reset(){
    held=keys=false;
    body.classList.remove('dragging');
    paint(pending?.target??actual);
  }
  function settle(){
    clearTimeout(grace);grace=null;pending=null;
    if(!held&&!keys)paint(actual);
  }
  function reconcile(){
    if(!pending||!pending.submitted)return;
    const status=latest?.receipt?.(pending.id);
    if(actual===pending.target||['failed','cancelled','expired','unknown'].includes(status)||!latest?.online)return settle();
    // An accepted HTTP request is only a queue entry. Even an acknowledgement
    // can precede the next readback. Keep the thumb at the requested detent.
    if(latest.busy||status==='pending'||status==='leased')return;
    grace??=setTimeout(settle,3000);
  }
  function finish(){
    const v=+input.value,changed=held||keys;
    held=keys=false;body.classList.remove('dragging');
    if(!changed||v===actual||input.disabled||!commit||v===pending?.target)return paint(pending?.target??actual);
    clearTimeout(grace);grace=null;
    const request=pending={target:v};
    paint(v);
    Promise.resolve().then(()=>commit(v)).then(command=>{
      if(pending!==request)return;
      if(command===false)return settle();
      request.id=command?.id;request.submitted=true;reconcile();
    }).catch(()=>{if(pending===request)settle();});
  }
  input.oninput=()=>paint(+input.value);
  input.onpointerdown=e=>{
    if(!e.isPrimary||e.button!==0)return;
    held=true;body.classList.add('dragging');
  };
  input.onpointercancel=reset;
  input.onkeydown=e=>{
    if(e.key==='Escape'){reset();return;}
    if(['ArrowUp','ArrowDown','ArrowRight','ArrowLeft','PageUp','PageDown','Home','End'].includes(e.key)){
      keys=true;body.classList.add('dragging');
    }
  };
  input.onkeyup=()=>{if(keys)finish();};
  input.onblur=()=>{if(keys)finish();else if(held)reset();};
  input.onchange=()=>{
    if(keys)return;
    // Includes changes initiated by assistive technologies.
    held=true;finish();
  };
  input.onpointerup=()=>{if(held)finish();};
  return (r,locked=false)=>{
    latest=r;
    actual=Math.max(0,Math.min(15,Math.round(r?.c?.strength||0)));
    input.disabled=locked||!r?.ready;
    body.setAttribute('aria-busy',String(!!r?.busy));
    body.classList.toggle('disconnected',!!(locked||!r?.online||!r?.c?.canWrite));
    if(input.disabled&&(held||keys))reset();
    if(locked||!r?.online||!r?.c?.canWrite)settle();else reconcile();
    if(!held&&!keys)paint(pending?.target??actual);
  };
}
