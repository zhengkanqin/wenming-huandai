import {shareChart} from './share-chart.js';
import {modules,categories,category,isAnalogType} from './module-defs.js';
import {mountFader,mountToggles} from './adjusters.js';
import {mountGauge} from './gauge.js';
import {mountSwitch} from './switch.js';
import {mountButtons} from './buttons.js';
import {labelColor} from './material.js';
import {esc,empty} from './ui.js';
import {pixel} from './pixels.js';

// Only drawing code runs in the picker. No observers, data subscriptions, map
// tiles, item pages, active buttons or live queries are attached to a sample.
const ink=['#379c79','#448cca','#f2ad47','#d97355','#8a78ba'];
const svg=body=>`<svg viewBox="0 0 136 80" aria-hidden="true">${body}</svg>`;
const ruled='<path fill="none" stroke="#cadaCF" stroke-width="1.25" d="M9 10H127M9 30H127M9 50H127M9 70H127"/>';
const graph=(points,color,dots=true)=>{
  return `<polyline points="${points.join(' ')}" fill="none" stroke="${color}" stroke-width="3.5" stroke-linejoin="round" stroke-linecap="round"/>`+
    (dots?points.map(([x,y])=>`<circle cx="${x}" cy="${y}" r="4" fill="${color}" stroke="ivory" stroke-width="1.6"/>`).join(''):'');
};
function sample(type){
  switch(type){
    case 'divider':return svg('<g shape-rendering="crispEdges"><path d="M7 40H129" stroke="#245955" stroke-width="6"/><path d="M7 39H129" stroke="#62ad88" stroke-width="2"/><rect x="9" y="26" width="72" height="28" rx="4" fill="#fffde9" stroke="#245955" stroke-width="3"/><path d="M16 36h4v4h4v-4h4v5h-4v4h-4v-4h-4zM35 37h36v6H35z" fill="#287c66"/><rect x="124" y="36" width="8" height="8" fill="#ffcf68" stroke="#245955" stroke-width="2"/></g>');
    case 'stock':return svg([['#dbe1df','#86a3ad','384'],['#f6a366','#b35841','192'],['#f8d64e','#b68025','96']].map(([tone,rim,num],i)=>`
      <g transform="translate(8 ${6+24*i})"><path d="M2 10L9 3H25V11L18 18H2Z" fill="${rim}" stroke="#354b52" stroke-width="2"/>
      <path d="M3 10L10 4H24L18 10ZM3 12H17V16H3Z" fill="${tone}"/><path fill="#fff9" d="M6 8L9 5H13L10 8Z"/>
      <rect fill="#dbe7dc" x="34" y="7" width="48" height="7" rx="1"/><rect fill="${rim}" x="34" y="7" width="${44-i*13}" height="7"/>
      <text x="118" y="15" font-size="14" font-weight="700" text-anchor="end" fill="#294953">${num}</text></g>`).join(''));
    case 'trend':return svg(ruled+
      graph([[10,58],[18,53],[26,57],[36,41],[48,43],[57,23],[68,36],[82,31],[94,43],[106,26],[118,29],[126,10]],ink[0],false)+
      graph([[10,64],[20,65],[32,55],[42,59],[52,48],[62,60],[74,48],[86,51],[98,42],[110,55],[126,34]],ink[1],false));
    case 'line':return svg(ruled+graph([[12,53],[39,36],[67,44],[95,13],[123,22]],ink[1]));
    case 'bar':return svg(ruled+[27,46,36,61,42].map((v,i)=>`<g transform="translate(${14+i*23},${70-v})"><rect width="15" height="${v}" rx="1.8" fill="${ink[i]}"/><path d="M1 3H14" stroke="#fff7" stroke-width="3"/></g>`).join(''));
    case 'pie':case 'donut':case 'voronoi':
      return shareChart({type,name:modules[type].name,config:{legendMode:'none',digits:0}},{},
        [37,27,20,16].map((n,i)=>({l:{label:String(i+1),color:ink[i]},sourceIndex:0,valueIndex:i,n})));
    case 'map':return svg(`<g shape-rendering="crispEdges"><rect x="5" y="4" width="126" height="72" rx="4" fill="#a7cd7d"/><path fill="#76b071" d="M5 4H49V11H37V25H20V31H5ZM102 76V59H111V44H131V76Z"/>
      <path d="M24 76V59H42V47H55V35H77V24H90V4" fill="none" stroke="#fbe5ac" stroke-width="21"/>
      <path d="M24 76V59H42V47H55V35H77V24H90V4" fill="none" stroke="#65bade" stroke-width="13"/>
      <path d="M26 24H64V55H103" stroke="#ffffeb" stroke-width="7" fill="none"/><path d="M26 24H64V55H103" stroke="#be602c" stroke-width="3" fill="none"/>
      <path fill="#f47846" stroke="#9b492b" stroke-width="2" d="M21 19H31V29H21ZM98 50H108V60H98Z"/></g>`);
    case 'dialogue':return '<div class="sample-chat"><i>发车吗？</i><i>出发！</i></div>';
    case 'logistics':return '<div class="sample-parcel">'+pixel('parcel',43)+'<span>东站仓库<b>铁轨　× 64</b></span></div>';
    case 'text':case 'paper':case 'card':case 'ticker':case 'terminal':{
      const label={text:'文明环带',card:'车间就绪',ticker:'下一站　东站',paper:'今日清单',terminal:'> READY'};
      return `<strong class="sample-note">${label[type]}</strong>`;
    }
  }
}
export function drawModuleSample(root,type){
  const model=modules[type];
  if(model.family==='gauge'){
    mountGauge(root,model.face)(model.name,{min:0,max:100,digits:0},68,'%',false);
  }else if(isAnalogType(type)||['compact','switch-bank'].includes(type)){
    const rows=(model.multi?['A','B','C']:['']).map((label,i)=>({
      l:{label,color:ink[i]},c:{value:i!==1,strength:[10,4,13][i],canWrite:true},online:true,ready:true
    }));
    const m={type,name:model.name,config:{links:rows.map(r=>r.l),columns:1}};
    if(isAnalogType(type))mountFader(root,m,rows)(rows);
    else mountToggles(root,m,rows)(rows);
  }else if(model.family==='switch'){
    root.innerHTML='<span class="face-head" hidden></span>';
    mountSwitch(root,model.face)(model.name,'',true,false,true);
  }else if(model.family==='button'){
    const labels=model.solo?[type==='arcade'?'启动':'运行']:['A','B','C','D'];
    const rows=labels.map((label,i)=>({ready:true,online:true,l:{label,color:ink[(i+(model.solo?type==='arcade'?3:1:0))%4],width:6,height:31}}));
    mountButtons(root,{font:14},rows,()=>'',labelColor,model)(rows);
  }else root.innerHTML=sample(type);
}
export function buildCatalog(el,closeButton,extras,blocked=[]){
  const models=Object.entries(modules).filter(([type])=>!blocked.includes(type));
  const options=(extras||[]).filter(m=>!blocked.includes(m.sourceType||m.type));
  const visible=new Set(models.map(([type])=>category(type)));
  for(const m of options)visible.add(m.source?'reference':'project');
  const tabs={all:'全部',project:'项目',...categories,reference:'引用'};
  const filters=Object.entries(tabs).filter(([id])=>id==='all'||visible.has(id))
    .map(([id,name])=>`<button type="button" data-tool="filter" data-key="${id}" aria-pressed="${id==='all'}">${name}</button>`).join('');
  const extra=options.map(({type,name,art,source,disabled})=>
    '<div class="catalog-tile home-sample" data-category="'+(source?'reference':'project')+'" data-model="'+esc(type)+'"'+(source?' hidden':'')+'>'+
      '<div class="sample-art" inert aria-hidden="true">'+art+'</div>'+
      '<button type="button" data-tool="add" data-key="'+esc(type)+'" aria-label="添加'+esc(name)+'" '+(disabled?'disabled':'')+'>'+
      '<span class="ellip">'+esc(name)+(disabled?'（已添加）':'')+'</span></button></div>').join('');
  const tiles=models.map(([type,model])=>`<div class="catalog-tile" data-category="${category(type)}" data-model="${type}">
      <div class="sample-art ${model.solo?'single-key':''}" aria-hidden="true" inert></div>
      <button type="button" data-tool="add" data-key="${type}" aria-label="添加${model.name}"><span>${model.name}</span></button>
    </div>`).join('');
  el.innerHTML=`<header class="studio-title"><h2 id="studio-title">添加模块</h2>
    <nav class="catalog-filters" aria-label="模块分类">${filters}</nav>${closeButton}</header>
    <div class="catalog-list" data-scroll>${extra+tiles||empty('暂无可添加的模块','grid')}</div>`;
  for(const tile of el.querySelectorAll('.catalog-tile:not(.home-sample)'))drawModuleSample(tile.firstElementChild,tile.dataset.model);
}
export function filterCatalog(el,key){
  for(const b of el.querySelectorAll('[data-tool=filter]'))b.ariaPressed=String(b.dataset.key===key);
  for(const card of el.querySelectorAll('.catalog-tile'))card.hidden=key==='all'?card.dataset.category==='reference':card.dataset.category!==key;
  el.querySelector('.catalog-list').scrollTop=0;
}
