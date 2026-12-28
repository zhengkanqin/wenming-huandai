import {sector,cellPath,voronoi} from './partitions.js';
import {labelColor} from './material.js';
import {esc} from './markup.js';

const pct=n=>n===0?'0%':n<.001?'<0.1%':n>.999&&n<1?'>99.9%':+(n*100).toFixed(1)+'%';
const short=new Intl.NumberFormat('zh-CN',{notation:'compact',maximumFractionDigits:1});
const scale=(n,places)=>Number(n).toLocaleString('zh-CN',{minimumFractionDigits:places,maximumFractionDigits:places});
const pos=(t,r)=>[50+Math.sin(t*2*Math.PI)*r,50-Math.cos(t*2*Math.PI)*r];
let sequence=0;

// Only positive quantities take up area. Keep a bounded number of cells, and
// preserve the amount of every smaller entry in one selectable final group.
export function shareData(rows,weighted){
  const positive=rows.filter(r=>Number.isFinite(r.n)&&r.n>0);
  const max=weighted?24:64;
  if(positive.length<=max)return positive;
  const sorted=[...positive].sort((x,y)=>y.n-x.n);
  const tail=sorted.splice(max-1),r=tail[0];
  return [...sorted,{...r,n:tail.reduce((n,item)=>n+item.n,0),group:true,l:{...r.l,label:'其他 '+tail.length+' 项',color:'#788b94'}}];
}
function center(poly){
  let x=0,y=0,total=0;
  for(let i=0;i<poly.length;i++){
    const [a,b]=poly[i],[c,d]=poly[(i+1)%poly.length],q=a*d-b*c;
    x+=(a+c)*q;y+=(b+d)*q;total+=q;
  }
  return total?[x*100/(3*total),y*100/(3*total)]:[50,50];
}
// Four corners must fit the same region. Skip small captions before they can
// touch a separator, rather than moving their text over another value.
function fits(p,x,y,w,h){
  const {poly,donut,start,end}=p;
  for(const u of [x-w/2,x+w/2])for(const v of [y-h/2,y+h/2]){
    if(poly){
      if(!poly.length)return false;
      for(let j=0;j<poly.length;j++){
        const [a,b]=poly[j],[c,d]=poly[(j+1)%poly.length];
        if((c-a)*(v-100*b)-(d-b)*(u-100*a)<0)return false;
      }
    }else{
      const r=Math.hypot(u-50,v-50);
      if(r>48)return false;
      const t=(Math.atan2(u-50,50-v)/(2*Math.PI)+1)%1;
      if(t<start||t>end)return false;
    }
  }
  if(donut&&Math.hypot(Math.max(0,Math.abs(x-50)-w/2),Math.max(0,Math.abs(y-50)-h/2))<27)return false;
  return true;
}
const measure=s=>Array.from(s).reduce((n,c)=>n+(c.charCodeAt(0)>255?1:.63),0);
function caption(p){
  const {name,percent,color,xy}=p,[x,y]=xy;
  // Keep captions readable at normal module sizes without a resize listener.
  const tone=labelColor(color),size=5.6,amount=measure(percent)*size;
  const text=Array.from(name).slice(0,12);
  if(!fits(p,x,y,amount+2,8)){
    // A donut has less radial room. Use one line where a two-line label would cross its hole.
    if(!p.donut||!fits(p,x,y,amount*.9+1,6))return '';
    return `<text x="${x}" y="${y+1.7}" font-weight="750" text-anchor="middle" fill="${tone}" class="part-caption" aria-hidden="true" font-size="5">${esc(percent)}</text>`;
  }
  let label='';
  for(let i=text.length;i>=2;i--){
    const s=text.slice(0,i).join('')+(i<name.length?'…':'');
    if(fits(p,x,y,Math.max(amount,measure(s)*5.25)+2,14)){label=s;break;}
  }
  if(name.length===1&&fits(p,x,y,amount+2,14))label=name;
  if(!label&&p.donut&&text.length>=1&&measure(name)<=4&&fits(p,x,y,Math.max(amount*.89,measure(name)*4.8)+1,11.2)){
    return `<g transform="translate(${x} ${y})" fill="${tone}" class="part-caption" text-anchor="middle" aria-hidden="true"><text y="-.5" font-size="4.75">${esc(name)}</text><text y="4.65" font-weight="800" font-size="5">${esc(percent)}</text></g>`;
  }
  return `<g transform="translate(${x} ${y})" fill="${tone}" class="part-caption" text-anchor="middle" aria-hidden="true">
    ${label?`<text y="-1" font-size="5.1">${esc(label)}</text>`:''}
    <text y="${label?5.5:2}" font-size="${size}" font-weight="800">${esc(percent)}</text>
  </g>`;
}
const entry=(p,i,graph)=>`data-part="${i}" data-link="${p.link}" aria-pressed="false" aria-label="${esc(p.name+' '+p.value+p.unit+' '+p.percent)}"${graph?' role="button" tabindex="0"':''}`;

export function shareChart(m,s,rows){
  const a=m.config,mode=a.legendMode||'side',inside=mode==='inside',side=mode==='side';
  const weighted=m.type==='voronoi',donut=m.type==='donut';
  const data=shareData(rows,weighted),values=data.map(r=>r.n);
  if(!data.length){
    s.share=null;s.pick=null;
    return '<div class="no-points">暂无正值</div>';
  }
  const peak=Math.max(...values),sum=values.reduce((n,v)=>n+v/peak,0);
  const total=values.reduce((n,v)=>n+v,0);
  let cells;
  if(weighted){
    const key=values.join(',');
    if(s.cellKey!==key){s.cells=voronoi(values);s.cellKey=key;}
    cells=s.cells;
  }
  // Glyphs in the editor and on the board may share a module id.
  const id=s.svgId??='share-'+(++sequence);
  let start=0;
  const points=data.map(({l,c,n,sourceIndex,valueIndex,group},i)=>{
    const f=n/peak/sum,end=i+1===data.length?1:Math.min(1,start+f),poly=cells?.[i].poly;
    const d=weighted?cellPath(poly):sector(start,end,donut);
    const xy=weighted?center(poly):!donut&&f===1?[50,50]:pos((start+end)/2,donut?37.5:f>.6?25:30);
    const name=l.label||c?.name||'数值',value=scale(n,a.digits),unit=a.unit||c?.unit||'';
    const p={key:group?'rest':JSON.stringify([l.channel,sourceIndex,name,valueIndex]),link:sourceIndex,color:l.color,name,value,unit,percent:pct(f),frac:f,xy,d,start,end,poly,donut};
    start=end;
    return p;
  });
  const formatted=scale(total,a.digits),centerValue=formatted.length<=7?formatted:short.format(total);
  s.share={points,mode,centerValue};
  if(!points.some(p=>p.key===s.pick))s.pick=null;
  const pieces=points.map((p,i)=>{
    if(!p.d||p.end<=p.start)return '';
    const [x,y]=p.xy,dx=weighted?0:(x-50)*.048,dy=weighted?0:(y-50)*.048;
    return `<g class="part-piece" style="--dx:${dx}px;--dy:${dy}px">
      <path class="part-region" ${entry(p,i,!side)} d="${p.d}" fill="${p.color}" ${side?'aria-hidden="true"':''}/>
      <path class="part-enamel" d="${p.d}" fill="url(#${id})" aria-hidden="true"/>
      ${inside?caption(p):''}
    </g>`;
  }).join('');
  const legend=side?`<div class="chart-legend" data-scroll>${points.map((p,i)=>
    `<button type="button" ${entry(p,i,false)} style="--tone:${p.color};--share:${p.frac*100}%">
       <i></i><span class="part-label ellip">${esc(p.name)}</span><b class="ellip">${esc(p.value)}</b><small>${esc(p.percent)}</small>
       <span class="part-meter" aria-hidden="true"></span>
     </button>`).join('')}</div>`:'';
  return `<div class="parts-chart" data-legend="${mode}">
    <div class="parts-picture">
      <svg class="${weighted?'voronoi-chart':'chart-pie'}" viewBox="0 0 100 100" aria-label="${esc(m.name)}">
        <defs><linearGradient id="${id}" x1="0" y1="0" x2="0.25" y2="1">
          <stop stop-color="#fff" stop-opacity=".14"/><stop offset=".46" stop-color="#fff" stop-opacity=".015"/>
          <stop offset="1" stop-color="#082433" stop-opacity=".09"/>
        </linearGradient></defs>
        ${pieces}
        ${donut?`<g class="ring-center" text-anchor="middle" aria-hidden="true">
          <text x="50" y="46" font-size="5.5">合计</text><text x="50" y="57" font-size="${Math.min(9,60/centerValue.length)}">${esc(centerValue)}</text>
        </g>`:''}
      </svg>
    </div>${legend}
    ${mode==='none'?'':'<div class="share-detail" hidden><i></i><strong></strong><b></b><span></span></div>'}
  </div>`;
}

// Link legend, sector and touch/keyboard selection in place. No diagram solve,
// network request or module redraw is scheduled by an interaction.
export function bindShares(root,s){
  const chart=root.querySelector('.parts-chart');
  if(!chart||!s.share)return;
  const {points,mode,centerValue}=s.share;
  const entries=[...chart.querySelectorAll('[data-part]')],regions=[...chart.querySelectorAll('.part-region')];
  const legend=chart.querySelector('.chart-legend'),detail=chart.querySelector('.share-detail');
  const center=chart.querySelectorAll('.ring-center text');
  const pinned=()=>points.findIndex(p=>p.key===s.pick);
  let current=-2,previousPin=-2;
  function display(index=-1){
    const pin=pinned(),selected=index<0?pin:index;
    if(selected===current&&pin===previousPin)return;
    current=selected;previousPin=pin;
    const p=points[selected];
    chart.classList.toggle('spotlit',!!p);
    for(const el of entries){
      const i=+el.dataset.part;
      const node=el.classList.contains('part-region')?el.parentNode:el;
      node.classList.toggle('part-active',i===selected);
      node.classList.toggle('part-picked',i===pin);
      el.setAttribute('aria-pressed',String(i===pin));
    }
    if(center.length){
      const name=p&&mode!=='none'?p.name:'合计';
      center[0].textContent=measure(name)>7?Array.from(name).slice(0,5).join('')+'…':name;
      const amount=p&&mode!=='none'?p.percent:centerValue;
      center[1].textContent=amount;
      center[1].setAttribute('font-size',String(Math.min(9,60/amount.length)));
    }
    if(!detail)return;
    const button=legend?.querySelector('[data-part="'+selected+'"]');
    if(button){
      const label=button.querySelector('.part-label'),num=button.querySelector('b');
      const hidden=button.offsetTop<legend.scrollTop||button.offsetTop+button.offsetHeight>legend.scrollTop+legend.clientHeight;
      if(!hidden&&label.scrollWidth<=label.clientWidth&&num.scrollWidth<=num.clientWidth){
        detail.hidden=true;return;
      }
    }
    if(!p){detail.hidden=true;return;}
    detail.style.setProperty('--tone',p.color);
    detail.querySelector('strong').textContent=p.name;
    detail.querySelector('b').textContent=p.value+p.unit;
    detail.querySelector('span').textContent=p.percent;
    // Place details opposite the selected region and clear of the pointer.
    detail.classList.toggle('below',p.xy[1]<50);
    detail.classList.toggle('to-left',p.xy[0]>=50);
    detail.hidden=false;
  }
  const target=e=>e.target.closest('[data-part]');
  chart.onpointerover=e=>{const el=target(e);if(e.pointerType!=='touch')display(el?+el.dataset.part:-1);};
  chart.onpointerleave=()=>display();
  chart.onfocusin=e=>{const el=target(e);if(el&&el.matches(':focus-visible'))display(+el.dataset.part);};
  chart.onfocusout=()=>display();
  chart.onclick=e=>{
    const el=target(e),i=el?+el.dataset.part:-1;
    s.pick=i<0||i===pinned()?null:points[i].key;
    display();
  };
  chart.onkeydown=e=>{
    if(e.key==='Escape'){s.pick=null;display();return;}
    const el=target(e);if(!el)return;
    if(e.key==='Enter'||e.key===' '){
      if(el.tagName.toLowerCase()==='button')return;
      e.preventDefault();
      s.pick=pinned()===+el.dataset.part?null:points[+el.dataset.part].key;
      display();
    }else if(['ArrowRight','ArrowDown','ArrowUp','ArrowLeft'].includes(e.key)){
      e.preventDefault();
      const group=legend?[...legend.children]:regions;
      group[(group.indexOf(el)+group.length+(['ArrowRight','ArrowDown'].includes(e.key)?1:-1))%group.length]?.focus();
    }
  };
  if(pinned()>=0)display();
}
