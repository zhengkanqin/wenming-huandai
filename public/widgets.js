import {shareChart,bindShares} from './share-chart.js';
import {shareTypes,isAnalogType} from './module-defs.js';
import {labelColor} from './material.js';
export {labelColor};
import {mountFader,mountToggles,isOn} from './adjusters.js';
import {mountButtons} from './buttons.js';
import {mountSwitch} from './switch.js';
import {mountGauge} from './gauge.js';
import {$,$$,esc,icon,ib,toast,errorText} from './ui.js';
import {modules,family,readNumber,readValue,clamp,lockReason,inventory,numericValues,colors} from './layout.js';
import {itemName,itemIcon,loadItems} from './items.js';
const numeric=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:5});
const clock=t=>new Date(t).toLocaleTimeString('zh-CN',{hour12:false});
const nfmt=(n,a)=>n==null?'—':Number(n).toLocaleString('zh-CN',{minimumFractionDigits:a.digits,maximumFractionDigits:a.digits});
const readable=v=>v==null?'—':typeof v==='object'?JSON.stringify(v):typeof v==='boolean'?(v?'开启':'关闭'):String(v);
const size=n=>Math.round(n*100)/100;
const control=(name,label,pic,cls='')=>`<button type="button" class="icon-btn ${cls}" data-do="${name}" aria-label="${esc(label)}">${icon(pic,17)}</button>`;

function range(values,a){
  if(!a.auto)return [a.min,a.max];
  const min=Math.min(0,...values.filter(Number.isFinite)),max=Math.max(0,...values.filter(Number.isFinite));
  const step=Math.pow(10,Math.floor(Math.log10(max-min||1)))/2;
  return [Math.floor(min/step)*step,Math.ceil(max/step)*step||(!min?1:0)];
}
const scaled=(v,lo,hi)=>clamp((v-lo)/(hi-lo),0,1);
const unit=(a,c)=>a.unit||c?.unit||'';
const getName=(l,c)=>l.label||c?.name||'未绑定';
const heading=(title,actions='')=>`<header class="face-head"><h2>${esc(title)}</h2>${actions}</header>`;
function stock(m,s,bindings){
  const a=m.config;
  const rows=bindings.flatMap(({l,c,n},index)=>{
    const normal={l,c,n,index,key:index};
    if(!l.list&&a.dataMode==='auto')return [normal];
    const items=inventory(l,c,a.arrayLabels||[]);
    if(!items)return [normal];
    return items.map((item,j)=>({l:{...l,item:item.item,label:item.label},c,n:item.count,index,key:index+'-'+j+'-'+(item.item||item.label||'value')}));
  }).filter(r=>!a.hideZero||r.n!==0&&r.n!==0n);
  const compareAmount=(a,b)=>a===b?0:a>b?1:-1;
  if(a.sort==='desc')rows.sort((a,b)=>compareAmount(b.n,a.n));
  if(a.sort==='asc')rows.sort((a,b)=>compareAmount(a.n,b.n));
  if(a.sort==='name')rows.sort((a,b)=>getName(a.l,a.c).localeCompare(getName(b.l,b.c),'zh-CN'));
  const col=Math.max(1,Math.min(a.columns,rows.length));
  return heading(m.name,`<button data-do="stacks" aria-label="切换个数与组数" class="unit-toggle" aria-pressed="${!!s.stacks}"><span>个</span><span>组</span></button>`)+
    `<div class="stocks" style="--columns:${col}" data-scroll>${rows.map(({l,c,n,key,index},i)=>{
      const stacks=s.stacks!==!!s.items?.[key];
      const stackSize=Number.isInteger(l.stack)&&l.stack>0?l.stack:64;
      const count=stacks&&n!=null?typeof n==='bigint'?n/BigInt(stackSize):Math.trunc(n/stackSize):n;
      const rem=n==null?0:typeof n==='bigint'?Number(n%BigInt(stackSize)):Math.round(n%stackSize*1e5)/1e5;
      const name=l.label||itemName(l.item)||c?.name||'选择物品';
      const quantity=typeof n==='bigint'?n.toLocaleString('zh-CN'):nfmt(n,a);
      const qty=stacks?`${count==null?'—':numeric.format(count)}<small>组</small>${rem?`<span class="remainder">+ ${numeric.format(rem)}</span>`:''}`:`${quantity}<small>${esc(unit(a,c)||'个')}</small>`;
      return `<button class="stock-row" data-do="stack" data-i="${i}" data-link="${index}" data-name="${esc(key)}" aria-label="${esc(name)}　${l.stack} 个/组">${itemIcon(l.item,39)}<span class="ellip">${esc(name)}</span><b>${qty}</b></button>`;
    }).join('')||'<div class="no-points">暂无存量</div>'}</div>`;
}
function expandReadings(rows){
  return rows.flatMap((r,sourceIndex)=>{
    const values=r.values?.length?r.values:[{label:getName(r.l,r.c),value:r.n}];
    const start=Math.max(0,colors.indexOf(r.l.color));
    return values.map((v,valueIndex)=>({...r,n:v.value,sourceIndex,valueIndex,l:{...r.l,
      label:itemName(v.label),color:valueIndex?colors[(start+valueIndex)%colors.length]:r.l.color}}));
  });
}
function bars(m,s,bindings){
  const a=m.config,rows=expandReadings(bindings);
  const [lo,hi]=range(rows.map(r=>r.n),a),baseline=scaled(0,lo,hi)*100;
  const sel=rows[s.bar],sharedUnit=new Set(rows.map(r=>unit(a,r.c))).size===1;
  const basic=`<small>${sharedUnit?esc(unit(a,rows[0]?.c)):''}</small>`;
  if(shareTypes.has(m.type))return heading(m.name,basic)+shareChart(m,s,rows);
  const active=sel?`<button class="bar-value ellip" data-do="bar" data-i="${s.bar}" aria-label="取消选中">${esc(getName(sel.l,sel.c))}　${nfmt(sel.n,a)} ${esc(unit(a,sel.c))}</button>`:basic;
  const line=m.type==='line';
  const path=line?rows.map(({n},i)=>(n==null?'':((!i||rows[i-1].n==null)?'M':'L')+size((i+.5)*100/rows.length)+' '+size(100-scaled(n,lo,hi)*100))).join(''):'';
  const plot=path?`<svg class="line-plot" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path vector-effect="non-scaling-stroke" fill="none" stroke="${rows[0].l.color}" stroke-width="3" stroke-linejoin="round" d="${path}"/></svg>`:'';
  return heading(m.name,active)+`<div class="bar-area" data-scroll><div class="bars" style="--num:${rows.length};--zero:${baseline}%">${plot}${rows.map(({l,c,n,sourceIndex},i)=>{
    const count=scaled(n??0,lo,hi)*100,y=Math.min(count,baseline),h=Math.abs(count-baseline);
    return `<button class="bar ${sel&&s.bar!==i?'muted':''}" data-do="bar" data-i="${i}" data-link="${sourceIndex}" aria-pressed="${s.bar===i}" style="--tone:${l.color};--level:${size(h)}%;--start:${size(y)}%;--end:${size(line?count:h+y)}%" aria-label="${esc(getName(l,c))}　${nfmt(n,a)}${esc(unit(a,c))}">
      ${n==null?'':line?'<span class="line-point"></span>':'<span class="rod"></span>'}<b>${nfmt(n,a)}${sharedUnit?'':'<small> '+esc(unit(a,c))+'</small>'}</b><span class="bar-label">${esc(getName(l,c))}</span>
    </button>`;
  }).join('')}</div></div>`;
}
function sign(m,s,[r]){
  const a=m.config,l=r?.l,c=r?.c,value=readValue(l,c),display=readable(value);
  const canWrite=c?.canWrite&&c.type==='text'&&l.field==='value'&&!l.path;
  return heading(m.name)+'<div class="sign-actions">'+control('copy','复制文字','copy')+(canWrite?control('write','编辑文字','edit'):'')+'</div>'+
    `<button class="sign-text text-${esc(modules[m.type].face)}" data-do="${canWrite?'write':'copy'}" data-scroll style="font-size:${a.font}px;text-align:${a.align};color:${a.accent};--duration:${Math.max(6,Math.round(display.length*a.font/44))}s" aria-label="${canWrite?'编辑文字':'复制文字'}"><span>${esc(display)}</span></button>`;
}

function trend(m,s,rows,history){
  const a=m.config;
  const expanded=expandReadings(rows);
  const series=expanded.map(({c,l,n,sourceIndex},i)=>{
    const saved=(history?.[sourceIndex]||[]).slice(-a.points).map(([t,v])=>[t,Array.isArray(v)?v[expanded[i].valueIndex]:expanded[i].valueIndex===0?v:null]).filter(([,v])=>Number.isFinite(v));
    if(!saved.length&&n!=null&&c?.updatedAt)saved.push([c.updatedAt,n]);
    if(saved.length&&n!=null&&saved.at(-1)[1]!==n&&c?.updatedAt>saved.at(-1)[0])saved.push([c.updatedAt,n]);
    return saved.slice(-a.points);
  });
  const all=series.flat(),times=all.map(p=>p[0]);
  const minT=Math.min(...times),maxT=Math.max(...times);
  const [lo,hi]=range(all.map(p=>p[1]),a);
  const x=t=>size(minT===maxT?50:100*(t-minT)/(maxT-minT)),y=v=>size(99-scaled(v,lo,hi)*96);
  const chart=series.map((values,i)=>{
    if(!values.length)return '';
    const id='fill-'+m.id+'-'+i,c=expanded[i].l.color,pts=values.map(([t,v])=>[x(t),y(v)]);
    const [px,py]=pts.at(-1);
    const d=pts.map(([x,y],j)=>(j?'L':'M')+x+' '+y).join('');
    return `<div class="trace ${s.trace!=null&&i!==s.trace?'muted':''}"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <defs><linearGradient id="${id}" x2="0%" y2="100%"><stop stop-color="${c}" stop-opacity=".19"/><stop offset="1" stop-color="${c}" stop-opacity=".01"/></linearGradient></defs>
      <path fill="url(#${id})" d="${d}V100H${pts[0][0]}Z"/><path d="${d}" vector-effect="non-scaling-stroke" fill="none" stroke-linejoin="round" stroke-width="2.5" stroke="${c}"/></svg>
      <i style="left:${px}%;top:${py}%;background:${c}"></i></div>`;
  }).join('');
  s.chart={series,minT,maxT,x,y,rows:expanded,times:[...new Set(times)].sort((a,b)=>a-b)};
  return heading(m.name,`<time class="trend-time">${times.length?clock(maxT):''}</time>`)+
    `<div class="trend-legend" data-scroll>${expanded.map(({c,l,n},i)=>`<button class="${s.trace!=null&&s.trace!==i?'muted':''}" data-link="${expanded[i].sourceIndex}" data-do="trace" data-i="${i}" aria-pressed="${s.trace===i}"><i style="background:${l.color}"></i>${esc(getName(l,c))}<b>${nfmt(n,a)}</b></button>`).join('')}</div>
    ${times.length?`<div class="plot-wrap"><div class="axis-y">${[hi,(lo+hi)/2,lo].map(n=>`<span>${numeric.format(size(n))}</span>`).join('')}</div>
      <div class="plot" role="slider" aria-label="查看历史数值" tabindex="0" aria-valuemin="1" aria-valuenow="${s.chart.times.length}" aria-valuemax="${s.chart.times.length}">${chart}<div class="probe" hidden></div>
      <span class="tick-x">${clock(minT)}</span>${maxT>minT?`<span class="tick-x end">${clock(maxT)}</span>`:''}</div></div>`:'<div class="no-points">等待采样</div>'}`;
}
function probe(root,s,m,frac,step=0){
  const {times,minT,maxT,series,x,y}=s.chart;
  if(!times.length)return;
  const t=minT+frac*(maxT-minT);
  const near=(x,y)=>Math.abs(x-t)<=Math.abs(y-t)?x:y;
  const i=step?clamp((s.pos??(times.length-1))+step,0,times.length-1):times.indexOf(times.reduce(near));
  s.pos=i;
  const when=times[i];
  $('.trend-time',root).textContent=clock(when);
  const guide=$('.probe',root);
  guide.hidden=false;guide.style.left=x(when)+'%';
  $('.plot',root).setAttribute('aria-valuenow',i+1);
  guide.innerHTML=series.map((points,j)=>{
    const point=points.findLast(p=>p[0]<=when);
    $$('.trend-legend b',root)[j].textContent=nfmt(point?.[1],m.config);
    return !point?'':`<i style="top:${y(point[1])}%;background:${s.chart.rows[j]?.l.color||m.config.accent}"></i>`;
  }).join('');
}
const screens={stock,bar:bars,text:sign,trend};
export function widget(ctx,root){
  const state={stacks:false,items:{},bar:null};
  let textEvents;
  function stopWriting(){
    textEvents?.abort();textEvents=null;typing=false;
  }
  let m,rows,edit,version,history,signature='',locked='',typing=false,dead=false,drewItems=false,refreshTimer=null,refreshSpec='';
  function refresh(module,editing,series,revision,force=false){
    m=module;edit=editing;history=series;version=revision;
    const kind=family(m.type),model=modules[m.type];
    if(kind==='divider'){
      if(signature!==m.name){
        signature=m.name;
        root.innerHTML='<button type="button" data-board="fold-section" class="section-rule" aria-expanded="true"><span>'+icon('right',18)+'<b>'+esc(m.name)+'</b></span></button>';
      }
      root.style.setProperty('--accent',m.config.accent);
      return;
    }
    const isControl=kind==='switch'||kind==='button';
    rows=m.config.links.map((l,index)=>{
      const c=ctx.sources.get(l.channel),host=ctx.host(c?.gateway),busy=ctx.executing(l.channel,m.id,index),online=ctx.online(host);
      const ready=!!(online&&!ctx.waiting(l.channel)&&c?.canWrite);
      if(isControl)return {c,l,busy,online,ready,receipt:id=>{
        const q=ctx.s?.commands?.find(q=>q.id===id);
        return q?.deliveries?.find(d=>d.channel===c?.activeRouteId)?.status??q?.status;
      }};
      return {c,l,n:readNumber(l,c),values:numericValues(l,c,m.config.arrayLabels||[]),busy,online,ready};
    });
    const seconds=kind==='button'?0:Number(m.config.queryInterval)||0;
    const ids=[...new Set(m.config.links.map(l=>l.channel).filter(Boolean))],spec=!editing&&!dead&&seconds>0?seconds+'|'+ids.join(','):'';
    if(spec!==refreshSpec){
      clearInterval(refreshTimer);refreshTimer=null;refreshSpec=spec;
      if(spec&&ctx.pollChannels)refreshTimer=setInterval(()=>ctx.pollChannels(ids),seconds*1000);
    }
    locked=lockReason(m,ctx.sources,new Map(ctx.s.gateways.map(g=>[g.id,g])),ctx.s.maps);
    if(typing&&!locked&&!editing)return;
    if(locked||edit)stopWriting();
    // Commands may reference large inventory or map payloads. Keep the current
    // row for clicks but only compare data used by these two controls.
    const on=kind==='switch'&&rows[0]&&isOn(rows[0]);
    const key=isControl
      ?JSON.stringify([m,rows.map(r=>[r.c?.name,r.c?.canWrite,r.busy,r.ready,r.online,isAnalogType(m.type)?r.c?.strength:kind==='switch'&&isOn(r)]),locked,edit])
      :JSON.stringify([m,family(m.type)==='gauge'?rows[0]?.n:null,rows.map(r=>[r.c?.name,r.c?.unit,r.c?.value,shareTypes.has(m.type)?null:r.c?.updatedAt,r.c?.canWrite,r.c?.strength,r.c?.active,r.busy,r.ready,r.online]),series,locked,edit]);
    if(signature===key&&!force)return;
    signature=key;
    if(!drewItems&&(['stock','button'].includes(kind)&&m.config.links.some(l=>l.item||l.list)||['bar','trend'].includes(kind)&&rows.some(r=>r.c?.mappingType==='stock'))){
      drewItems=true;
      loadItems().then(()=>{if(!dead){repaint();}}).catch(()=>{});
    }
    const old=$('[data-scroll]',root),pos=old&&[old.scrollLeft,old.scrollTop];
    const offline=rows.some(r=>r.c&&!r.online);
    root.classList.toggle('unavailable',!!locked&&!edit);
    root.style.setProperty('--accent',m.config.accent);
    if(family(m.type)==='gauge'){
      const r=rows[0],c=r?.c,style=model.face;
      const writable=c?.canWrite&&c.type==='number'&&r.l.field==='value'&&!r.l.path;
      const head=heading(m.name,writable?control('gauge-edit','调整数值','edit'):'');
      // Retain the instrument between readings. Rebuild its controls on access/status changes.
      const frame=JSON.stringify([head,style,locked,offline,edit]);
      const reuse=state.gaugeFrame===frame&&root.querySelector(':scope > .gauge-face');
      if(!reuse){
        root.innerHTML=head;
        state.gaugeFrame=frame;
        state.readGauge=mountGauge(root,style);
      }
      state.readGauge(m.name,m.config,r?.n??null,unit(m.config,c),!!state.pct);
      if(reuse)return;
    }else if(isAnalogType(m.type)||['compact','switch-bank'].includes(m.type)){
      const frame=JSON.stringify([m,rows.map(r=>r.c?.name),locked,offline,edit]);
      const reuse=state.controlFrame===frame&&root.querySelector(':scope > :is(.level-control,.switch-rack,.switch-compact)');
      if(!reuse){
        root.innerHTML=heading(m.name);
        state.controlFrame=frame;
        state.updateControl=isAnalogType(m.type)?mountFader(root,m,rows,async (strength,index)=>{
          if(dead||edit||locked||!rows[index]?.ready)return false;
          try{return await ctx.send(rows[index].c,'signal',{strength},m,index,version);}
          catch(err){errorText(err);return false;}
        }):mountToggles(root,m,rows);
      }
      state.updateControl(rows,!!locked);
      if(reuse)return;
    }else if(kind==='switch'){
      const r=rows[0],style=model.face;
      const frame=JSON.stringify([m.name,style,locked,offline,edit]);
      const reuse=state.switchFrame===frame&&root.querySelector(':scope > .switch-control');
      if(!reuse){
        root.innerHTML=heading(m.name);
        state.switchFrame=frame;
        state.readSwitch=mountSwitch(root,style);
      }
      root.style.setProperty('--on-symbol',labelColor(m.config.accent||'#287c66'));
      state.readSwitch(m.name,r?.l.label,on,!!r?.busy,!!r?.ready&&!locked,!!r?.online&&!!r?.c?.canWrite&&!locked);
      if(reuse)return;
    }else if(kind==='button'){
      const frame=JSON.stringify([m.type,m.name,m.config,rows.map(r=>r.c?.name),locked,offline,edit]);
      const reuse=!force&&state.buttonFrame===frame&&root.querySelector(':scope > .keys-outer');
      if(!reuse){
        root.innerHTML=heading(m.name);
        state.buttonFrame=frame;
        state.readButtons=mountButtons(root,m.config,rows,itemIcon,labelColor,model);
      }
      state.readButtons(rows,!!locked);
      if(reuse)return;
    }else root.innerHTML=screens[kind](m,state,rows,series);
    if(locked&&!edit)root.insertAdjacentHTML('beforeend',`<span class="locked">${icon('private',20)}<span>${esc(locked)}</span></span>`);
    else if(offline&&!edit) $('.face-head',root)?.insertAdjacentHTML('beforeend','<small class="offline" aria-label="显示最近一次上报">离线</small>');
    const scroll=$('[data-scroll]',root);
    if(pos&&scroll){scroll.scrollLeft=pos[0];scroll.scrollTop=pos[1];}
    if(locked&&!edit)for(const el of $$('button,[tabindex]',root)){el.disabled=true;el.tabIndex=-1;}
    if(m.type==='trend')bindChart();
    if(shareTypes.has(m.type)&&!edit&&!locked)bindShares(root,state);
  }
  function repaint(){
    if(dead)return;
    // A late icon load must not restart a folded section's polling timer.
    if(root.parentElement?.hidden){signature='';return;}
    refresh(m,edit,history,version,true);
  }
  function bindChart(){
    const el=$('.plot',root);if(!el||edit||locked)return;
    el.onpointermove=el.onpointerdown=e=>{
      const b=el.getBoundingClientRect();probe(root,state,m,clamp((e.clientX-b.left)/b.width,0,1));
    };
    el.onkeydown=e=>{
      if(!['ArrowRight','ArrowLeft'].includes(e.key))return;
      e.preventDefault();probe(root,state,m,0,e.key==='ArrowRight'?1:-1);
    };
    const reset=()=>{
      if(state.pos==null||dead)return;
      state.pos=null;
      const g=$('.probe',root);if(!g)return;g.hidden=true;
      $('.trend-time',root).textContent=clock(state.chart.maxT);
      $$('.trend-legend b',root).forEach((b,i)=>b.textContent=nfmt(state.chart.rows?.[i]?.n,m.config));
    };
    el.onpointerleave=e=>{if(e.pointerType==='mouse')reset();};el.onblur=reset;
  }
  function writeHere(){
    const r=rows[0],c=r?.c;
    if(!r?.ready)throw Error(!r.online?'主机离线':'暂时不能写入');
    const a=m.config,asNumber=family(m.type)==='gauge';
    typing=true;
    const input=asNumber?`<input type="number" step="any" min="${a.min}" ${a.auto?'':'max="'+a.max+'"'} value="${r.n??''}" aria-label="新数值" required>`:`<textarea maxlength="1024" aria-label="编辑文字" style="font-size:${Math.min(24,a.font)}px">${esc(c.value)}</textarea>`;
    root.innerHTML=`<form class="inline-write">${heading(m.name,control('cancel','取消','close')+`<button class="icon-btn" aria-label="发送" type="submit">${icon('send')}</button>`)}${input}</form>`;
    const el=$('input,textarea',root),form=$('form',root);
    el.focus();el.select();
    const cancel=()=>{if(typing&&!dead&&!el.disabled){stopWriting();repaint();}};
    if(!asNumber){
      textEvents=new AbortController();
      const outside=e=>{if(!form.contains(e.target))cancel();};
      for(const type of ['pointerdown','focusin'])document.addEventListener(type,outside,{capture:true,signal:textEvents.signal});
    }
    el.onkeydown=e=>{if(e.isComposing)return;if(e.key==='Escape')cancel();else if(e.key==='Enter'&&(e.ctrlKey||e.metaKey))form.requestSubmit();};
    form.onsubmit=async e=>{
      e.preventDefault();if(el.disabled)return;
      el.disabled=true;
      try{
        await ctx.send(c,'write',{value:asNumber?+el.value:el.value,expectedRevision:c.revision,...(r.l.setPower?{strength:r.l.strength}:{})},m,0,version);
        stopWriting();if(!dead)repaint();
      }catch(e){errorText(e);el.disabled=false;el.focus();}
    };
  }
  let tap=null;
  root.onclick=async e=>{
    if(edit||locked||dead)return;
    const btn=e.target.closest('[data-do]');if(!btn||btn.disabled)return;
    if(btn.matches('.sign-text[data-do=write]')&&e.detail){
      if(e.pointerType==='touch'){
        const previous=tap;tap=e;
        if(!previous||e.timeStamp-previous.timeStamp>430||Math.hypot(e.clientX-previous.clientX,e.clientY-previous.clientY)>26)return;
        tap=null;
      }else if(e.detail!==2)return;
    }
    const i=Number(btn.dataset.i||0),r=rows[i],l=r?.l,c=r?.c;
    try{
      switch(btn.dataset.do){
        case 'stacks':state.stacks=!state.stacks;state.items={};break;
        case 'stack':state.items[btn.dataset.name]=!state.items[btn.dataset.name];break;
        case 'toggle':{
          if(!r?.ready||isAnalogType(m.type))return;
          const on=isOn(r);
          await ctx.send(c,l.action,{...(l.action==='write'?{value:!on}:{}),strength:on?0:l.strength},m,i,version);
          return;
        }
        case 'push':{
          if(l.action==='toggle'){
            const write=c.type==='boolean',on=write?!!c.value:!!c.active;
            await ctx.send(c,write?'write':'signal',{...(write?{value:!on}:{}),strength:on?0:l.strength},m,i,version);
            return;
          }
          await ctx.send(c,l.action,{strength:l.strength,...(l.action==='write'?{value:l.value}:l.action==='pulse'?{ticks:l.ticks}:{})},m,i,version);
          return;
        }
        case 'bar':state.bar=state.bar===i?null:i;break;
        case 'percent':state.pct=!state.pct;break;
        case 'trace':state.trace=state.trace===i?null:i;break;
        case 'copy':await navigator.clipboard.writeText(readable(readValue(l,c)));toast('文字已复制');return;
        case 'write':case 'gauge-edit':writeHere();return;
        case 'cancel':stopWriting();break;
        default:return;
      }
      repaint();
      const same=$$('[data-do]',root).find(el=>el.dataset.do===btn.dataset.do&&el.dataset.i===btn.dataset.i);
      if(!e.detail)same?.focus({preventScroll:true});
    }catch(err){errorText(err);}
  };
  return {refresh,suspend(){clearInterval(refreshTimer);refreshTimer=null;refreshSpec='';},dirty:()=>typing,destroy(){dead=true;stopWriting();clearInterval(refreshTimer);refreshSpec='';root.onclick=null;}};
}
