// Coordinates are grid cells. A phone layout can be edited without changing the desktop.
import {modules,gridModels,family,single,shareTypes,isAnalogType} from './module-defs.js';
import {parseStockJson,stockAmount,validStockAmount} from './afn-formats.js';
export {modules,family,single};
export const colors=['#287c66','#3679b6','#cd751d','#b74738','#8061b7','#268a9d','#76913b','#4c6078'];
export const axes=['x','y','w','h'];
export const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
export const cols=mobile=>mobile?4:12;
export function minimum(type,mobile){
  const [w,h]=gridModels[type].min;
  return [mobile?Math.min(4,Math.max(2,Math.ceil(w*.82))):w,h];
}
export function intersects(a,b){
  return a.x<b.x+b.w && b.x<a.x+a.w && a.y<b.y+b.h && b.y<a.y+a.h;
}
// New tiles belong to the final section unless the user targets another cell.
export function newPosition(list,type,size,mobile=false){
  const boxes=rectangles(list,mobile);
  const start=boxes.reduce((y,b,i)=>type==='divider'||list[i].type==='divider'?Math.max(y,b.y+b.h):y,0);
  return nextFree(boxes,size,cols(mobile),start);
}
export function nextFree(placed,size,width=12,start=0){
  const [w,h]=size;
  for(let y=start;y<=1536-h;y++)for(let x=0;x<=width-w;x++){
    const rect={x,y,w,h};if(!placed.some(a=>intersects(rect,a)))return rect;
  }
  throw Error('画布空间不足');
}
export function maximum(type,mobile=false){
  const [w,h]=gridModels[type].max||[12,16];
  return [Math.min(w,cols(mobile)),h];
}
export function validSize(type,w,h,mobile=false){
  const [x,y]=minimum(type,mobile),[X,Y]=maximum(type,mobile),r=gridModels[type].ratio;
  return w>=x&&w<=X&&h>=y&&h<=Y&&(!r||w/h>=r[0]&&w/h<=r[1]);
}
// Snap to the nearest permitted grid rectangle. A fixed corner stays put
// during mouse/touch resizing, even along an outer edge.
export function constrain(layout,type,mobile=false,anchor){
  const width=cols(mobile),[minW,minH]=minimum(type,mobile),[maxW,maxH]=maximum(type,mobile);
  const capW=anchor?(anchor.west?anchor.right:width-anchor.x):width;
  const capH=anchor?(anchor.north?anchor.bottom:1536-anchor.y):1536;
  const reqW=clamp(Math.round(layout.w),minW,Math.min(capW,maxW)),reqH=clamp(Math.round(layout.h),minH,Math.min(capH,maxH));
  let w=reqW,h=reqH;
  if(!validSize(type,w,h,mobile)){
    let best=Infinity;
    for(let i=minW;i<=Math.min(maxW,capW);i++)for(let j=minH;j<=Math.min(maxH,capH);j++){
      const distance=(i-reqW)**2+(j-reqH)**2;
      if(distance<best&&validSize(type,i,j,mobile)){w=i;h=j;best=distance;}
    }
  }
  const x=anchor?(anchor.west?anchor.right-w:anchor.x):layout.x;
  const y=anchor?(anchor.north?anchor.bottom-h:anchor.y):layout.y;
  return {x:clamp(x,0,width-w),y:clamp(y,0,1536-h),w,h};
}
export function rectangles(list,mobile){
  if(!mobile)return list.map(m=>m.layout);
  const placed=list.map(m=>m.phone||null);
  const order=list.map((m,i)=>i).sort((i,j)=>list[i].layout.y-list[j].layout.y||list[i].layout.x-list[j].layout.x);
  let cursor=0;
  const half=m=>m&&(gridModels[m.type].solo||family(m.type)==='switch'&&single.has(m.type)&&!isAnalogType(m.type))&&m.layout.w<=4;
  for(const [pos,i] of order.entries()){
    if(placed[i])continue;
    const m=list[i],next=list[order[pos+1]];
    const beside=placed.findIndex(p=>p?.y===cursor&&p.w===2&&p.x===0);
    const left=beside>=0&&!placed.some(b=>b?.x===2&&b.y===cursor)?list[beside]:null;
    const neighbour=left||next;
    const pair=half(m)&&(!!left||half(next)),w=pair?2:4;
    // Keep a compact key and the control beside it on the same baseline.
    // Explicit phone positions belong to the operator and stay untouched.
    const keyPair=pair&&(m.type==='key'||neighbour?.type==='key'&&!neighbour.phone);
    const h=keyPair?2:m.type==='key'?3:m.type==='home-gallery'?clamp(m.layout.h,4,6):m.type==='map'?Math.max(6,m.layout.h):m.type==='stock'?Math.max(3,Math.min(6,m.layout.h)):m.layout.h;
    // The default phone order follows reading order, without filling earlier gaps.
    const box=constrain({x:0,y:cursor,w,h},m.type,true);
    while(placed.some(p=>p&&intersects(p,box))){
      box.x+=box.w;if(box.x+box.w>4){box.x=0;box.y++;}
    }
    cursor=box.y;
    placed[i]=box;
  }
  return placed;
}
// Folding is a view projection. Never feed the compacted rows back to the editor.
export function sectionBoxes(list,boxes,folded){
  if(!folded.size)return boxes;
  const out=boxes.slice();
  let start=null,offset=0;
  const order=boxes.map((_,i)=>i).sort((a,b)=>boxes[a].y-boxes[b].y);
  for(const i of order){
    const b=boxes[i];
    if(list[i].type==='divider'){
      if(start!==null)offset+=b.y-start;
      start=folded.has(list[i].id)?b.y+1:null;
    }else if(start!==null){out[i]=null;continue;}
    if(offset)out[i]={...b,y:b.y-offset};
  }
  return out;
}

// Pull out the original row, then snap to the nearest gap between whole rows.
// Even a full board can accept a divider without swapping unrelated tiles.
function moveDivider(boxes,index,target,keyboard){
  const from=boxes[index].y;
  if(target===from)return boxes;
  const rows=boxes.map(b=>b.y>from?{...b,y:b.y-1}:b);
  const others=rows.filter((_,i)=>i!==index);
  const cut=y=>others.some(b=>b.y<y&&b.y+b.h>y);
  let above=target,below=target;
  while(cut(above))above--;
  while(cut(below))below++;
  let y=target-above<below-target?above:below;
  if(keyboard)y=target<from?above:below;
  if(y===from||y>1535||others.some(b=>b.y>=y&&b.y+b.h>=1536))return boxes;
  return rows.map((b,i)=>{
    const next=i===index?y:b.y>=y?b.y+1:b.y;
    return next===boxes[i].y?boxes[i]:{...b,y:next};
  });
}

// Hysteresis keeps the snapped cell stable around the half-cell boundary.
export function snapAxis(distance,pitch,last=0){
  const n=distance/pitch;
  if(Math.abs(n-last)<.63)return last;
  return Math.round(n);
}
// When growing an edge, push only its touching neighbours along that axis.
// A full row stops horizontal resizing rather than ejecting a tile to the end.
function growAxis(boxes,index,target,axis,span,limit){
  const source=boxes[index],start=target[axis]===source[axis];
  const dir=start?1:-1;
  const out=boxes.slice();
  out[index]={...source,[axis]:target[axis],[span]:target[span]};
  if(target[span]<=source[span])return out;
  const affected=[out[index]];
  const [cross,size]=axis==='x'?['y','h']:['x','w'];
  const order=boxes.map((_,i)=>i).filter(i=>i!==index)
    .sort((a,b)=>dir*(boxes[a][axis]-boxes[b][axis]));
  for(const i of order){
    const b=boxes[i];
    if(dir>0?b[axis]<source[axis]+source[span]:b[axis]+b[span]>source[axis])continue;
    let next=b[axis];
    // An edge can cross a whole row in a single pointer event. Enforce the
    // order of all preceding neighbours, even if they passed the old bounds.
    for(const edge of affected)if(edge[cross]<b[cross]+b[size]&&b[cross]<edge[cross]+edge[size]){
      next=dir>0?Math.max(next,edge[axis]+edge[span]):Math.min(next,edge[axis]-b[span]);
    }
    if(next===b[axis])continue;
    if(next<0||next+b[span]>limit)return boxes;
    out[i]={...b,[axis]:next};affected.push(out[i]);
  }
  return out;
}
function resizeLocal(boxes,index,target,mobile,type){
  const old=boxes[index],axes=[['x','w',cols(mobile)],['y','h',1536]];
  if(axes.some(([a,s])=>old[a]!==target[a]&&old[a]+old[s]!==target[a]+target[s]))return;
  axes.sort(([,a],[,b])=>Number(target[a]>old[a])-Number(target[b]>old[b]));
  let result=boxes;
  for(const [a,s,limit] of axes)if(target[s]!==old[s])result=growAxis(result,index,target,a,s,limit);
  const {w,h}=result[index];
  return validSize(type,w,h,mobile)?result:boxes;
}
export function shift(list,index,rect,mobile,original=rectangles(list,mobile),keyboard=false){
  const output=original.slice();
  const fixed=constrain(rect,list[index].type,mobile);
  const origin=original[index];
  if(list[index].type==='divider')return moveDivider(original,index,fixed.y,keyboard);
  if(fixed.w!==origin.w||fixed.h!==origin.h){
    const resized=resizeLocal(original,index,fixed,mobile,list[index].type);
    if(resized)return resized;
  }
  output[index]=fixed;
  const hits=[],placed=[fixed],width=cols(mobile),vacated=original[index];
  original.forEach((b,i)=>{
    if(i===index)return;
    if(intersects(b,fixed))hits.push(i);else placed.push(b);
  });
  if(!hits.length)return output;
  if(hits.some(i=>list[i].type==='divider'))return original;
  // If the target is a neighbour in the same strip, cross its midpoint
  // before swapping. A one-cell nudge into a packed row should do nothing.
  if(hits.length===1&&fixed.w===origin.w&&fixed.h===origin.h){
    const victim=hits[0],b=original[victim];
    for(const [axis,span,cross,depth] of [['x','w','y','h'],['y','h','x','w']]){
      if(fixed[cross]!==b[cross]||origin[cross]!==b[cross]||b[depth]!==origin[depth])continue;
      const sign=Math.sign(fixed[axis]-origin[axis]);
      if(!sign||b[axis]!==origin[axis]+(sign>0?origin[span]:-b[span]))continue;
      const travel=Math.abs(fixed[axis]-origin[axis]);
      if(travel>=b[span])continue;
      if(!keyboard&&travel*2<b[span])return original;
      output[index]={...fixed,[axis]:origin[axis]+sign*b[span]};
      output[victim]={...b,[axis]:b[axis]-sign*origin[span]};
      return output;
    }
  }
  // Place the largest displaced tiles first. Try positions touching an edge
  // of an occupied rectangle, instead of pushing entire columns off screen.
  const order=hits.sort((a,b)=>original[b].w*original[b].h-original[a].w*original[a].h||original[a].y-original[b].y||original[a].x-original[b].x);
  for(const i of order){
    const {x,y,w,h}=original[i];
    let best=null,score=Infinity;
    const fits=b=>!placed.some(p=>intersects(p,b));
    if(w===vacated.w&&h===vacated.h&&fits(vacated))best={...vacated};
    else {
      const rows=new Set([y,vacated.y,0,...placed.flatMap(b=>[b.y-h,b.y+b.h])]);
      for(const top of rows){
        if(top<0||top+h>1536||Math.abs(top-y)>score)continue;
        for(let left=0;left<=width-w;left++){
          const insideVacancy=left>=vacated.x&&left+w<=vacated.x+vacated.w&&top>=vacated.y&&top+h<=vacated.y+vacated.h;
          if(!insideVacancy&&(Math.abs(left-x)>w||Math.abs(top-y)>h))continue;
          const cost=Math.abs(top-y)+Math.abs(left-x)+(left!==x ? .2 : 0)+(top<y ? .05 : 0);
          if(cost>=score)continue;
          const candidate={x:left,y:top,w,h};
          if(fits(candidate)){best=candidate;score=cost;}
        }
      }
    }
    if(!best)return original;
    output[i]=best;placed.push(best);
  }
  return output;
}
export function initialLink(type,c,i=0){
  const adjustable=isAnalogType(type);
  type=family(type);
  const numeric=['gauge','bar','trend','stock'].includes(type);
  const field=adjustable||numeric&&c&&c.type!=='number'&&c.type!=='text'?'strength':'value';
  const action=type==='button'?(c?.defaultAction||'pulse'):type==='switch'&&(adjustable||c?.type!=='boolean')?'signal':'write';
  return {channel:c?.id||'',...(type==='stock'&&['stock','array'].includes(c?.mappingType)?{list:true}:{}),label:'',field,path:'',color:colors[i%colors.length],action,
    strength:15,ticks:20,...(['dialogue','logistics'].includes(type)?{setPower:true}:{}),value:c?.type==='boolean'?'true':c?.type==='number'?'0':'',item:'',stack:64,width:12,height:52,
    fontSize:0,labelColor:'',align:'center'};
}
function defaultChannel(kind,sources){
  const possible=sources.filter(c=>c.enabled&&acceptable(kind,c,initialLink(kind,c))&&
    (!['switch','button'].includes(kind)||c.access!=='read'&&c.type!=='map'));
  // Prefer a useful live example over an unrelated first row. No source names
  // or ids are assumed; this also works with a blank or freshly scanned host.
  const scores={
    stock:c=>c.mappingType==='stock'?4:c.mappingType==='array'?3:c.type==='number'?2:0,
    bar:c=>c.mappingType==='array'?4:c.mappingType==='stock'?3:c.type==='number'?2:0,
    gauge:c=>c.type==='number'?(c.unit==='%'?4:c.defaultAction!=='pulse'?3:2):0,
    trend:c=>c.type==='number'?(c.unit==='rpm'?4:3):c.mappingType==='array'?2:0,
    switch:c=>c.type==='boolean'?3:1,
    button:c=>c.defaultAction==='pulse'?5:c.type==='boolean'?4:c.type==='number'?3:1,
    text:c=>c.type==='text'?(!c.mappingType||c.mappingType==='none'?4:2):1
  };
  const score=scores[kind];
  if(!score)return possible[0];
  return possible.reduce((best,c)=>!best||score(c)>score(best)?c:best,undefined);
}
export const defaultMapId=maps=>maps.find(m=>m.id==='map-central')?.id||maps[0]?.id||'';
export function makeModule(type,sources=[],maps=[],list=[]){
  const model=modules[type],kind=model.family;
  const used=new Set(isAnalogType(type)||['switch-bank','compact'].includes(type)?list.flatMap(m=>['switch','button'].includes(family(m.type))?m.config.links.map(l=>l.channel):[]):[]);
  const unused=sources.filter(c=>!used.has(c.id)&&c.enabled&&c.access!=='read'&&['boolean','number'].includes(c.type)&&c.defaultAction!=='pulse');
  const pool=used.size&&unused.length?unused:sources;
  const first=isAnalogType(type)?(pool.find(c=>c.enabled&&c.access!=='read'&&c.type==='number'&&c.defaultAction!=='pulse')||defaultChannel(kind,pool)):defaultChannel(kind,pool);
  const layout=newPosition(list,type,model.size);
  const links=kind==='divider'||kind==='map'&&!first?[]:[initialLink(type,first)];
  if(model.multi&&first){
    // A bank starts with distinct targets. Never synthesize a second copy of the same switch.
    const candidates=pool.filter(c=>c.enabled&&c.access!=='read'&&c.type!=='map'&&c.defaultAction!=='pulse');
    for(const c of [...candidates.filter(c=>c.type==='boolean'),...candidates.filter(c=>c.type==='number')]){
      if(links.length===3)break;
      if(!links.some(l=>l.channel===c.id))links.push(initialLink(type,c,links.length));
    }
  }
  if(model.solo)links[0].color=type==='key'?colors[1]:colors[3];
  if(kind==='button'&&!model.solo){
    const status=sources.find(c=>c.enabled&&c.type==='boolean'&&c.access!=='read');
    // Start a bank with a useful pair, still allowing every key to be rebound.
    if(status){
      if(first!==status)links[0].color=colors[2];else links.length=0;
      for(const [label,v,col] of [['开启',true,0],['关闭',false,3]]){
        links.push({...initialLink(type,status,col),action:'write',label,value:String(v),width:6,strength:v?15:0});
      }
    }else{
      Object.assign(links[0],{width:6,action:'pulse',label:'短脉冲',ticks:4});
      links.push({...links[0],label:'长脉冲',ticks:20,color:colors[1]});
    }
  }
  const textColor={text:'#543f27',paper:'#59452a',terminal:'#b9f7bd',ticker:'#ffda7a',card:'#295f67'};
  return {id:'module-'+crypto.randomUUID(),type,name:model.name,layout,
    config:{accent:textColor[type]||colors[0],surface:'#fffef5',borderColor:'#668684',titleColor:'#253d46',titleSize:18,radius:9,padding:14,shadow:'soft',
      min:0,max:100,auto:true,unit:'',digits:0,points:30,font:kind==='button'?model.solo?22:16:20,align:'left',queryInterval:0,
      dataMode:'auto',...(shareTypes.has(type)?{legendMode:'side'}:{}),arrayLabels:[],...(kind==='dialogue'?{senderMode:'current'}:{}),
      dimension:first?.dimension||'overworld',mapId:maps[0]?.id||'',columns:1,links}};
}
export function acceptable(type,c,link){
  if(!c||type==='divider')return false;
  if(isAnalogType(type))return c.type!=='map'&&link.action==='signal'&&link.field==='strength'&&!link.path;
  type=family(type);
  switch(type){
    case 'dialogue':case 'logistics':return c.mappingType===type&&c.type==='text'&&link.field==='value'&&!link.path&&link.action==='write';
    case 'map':return c.type==='map';
    case 'switch':return c.type!=='map'&&(link.action==='signal'||link.action==='write'&&c.type==='boolean');
    case 'button':return ['write','pulse','signal','toggle'].includes(link.action)&&c.type!=='map';
    case 'text':return true;
    default:return link.field!=='value'||['text','number'].includes(c.type);
  }
}
export function readValue(link,c){
  if(!c)return;
  if(link.field==='strength')return c.strength;
  if(link.field==='active')return c.active;
  if(!c.present)return;
  if(!link.path)return c.value;
  let v=c.value;
  if(typeof v==='string')try{v=JSON.parse(v);}catch{return;}
  for(const key of link.path.split('.')){
    if(!v||typeof v!=='object'||!Object.hasOwn(v,key))return;
    v=v[key];
  }
  return v;
}
export function readNumber(link,c){
  let value=readValue(link,c);
  if(Array.isArray(value)&&value.length===1)value=value[0];
  if(typeof value==='boolean')return +value;
  if((typeof value!=='string'&&typeof value!=='number')||!String(value).trim())return null;
  return Number.isFinite(+value)?+value:null;
}
// Numeric data accepted by charts. A channel may return a scalar, an array,
// an AFN inventory map, or a JSON object whose values are numbers.
function numericInput(raw,c){
  let value=raw;
  if(typeof value==='string'){
    try{value=JSON.parse(value);}catch{
      const parts=value.split(',').map(v=>v.trim());
      if(parts.some(v=>!v||!Number.isFinite(+v)))return null;
      value=parts.map(Number);
    }
  }
  if(c?.mappingType==='array'){
    if(['string','number'].includes(typeof value)&&String(value).trim()&&Number.isFinite(+value))return [+value];
    if(Array.isArray(value)&&value.every(v=>['string','number'].includes(typeof v)&&String(v).trim()&&Number.isFinite(+v)))return value.map(Number);
  }
  return value;
}
export function numericValues(link,c,labels=[]){
  let value=numericInput(readValue(link,c),c);
  if(typeof value==='number'&&Number.isFinite(value))return [{label:link.label||c?.name||'数值',value}];
  if(!Array.isArray(value)&&Array.isArray(value?.items))value=value.items;
  if(Array.isArray(value)){
    const out=[];
    for(let i=0;i<value.length;i++){
      const r=value[i];
      if(typeof r==='number'&&Number.isFinite(r))out.push({label:labels[i]||String(i+1),value:r});
      else if(r&&typeof r==='object'){
        const n=Number(r.value??r.count??r.amount);
        if(!Number.isFinite(n))return null;
        out.push({label:String(r.displayName??r.label??r.name??r.id??r.item??labels[i]??String(i+1)).slice(0,80),value:n});
      }else return null;
    }
    return out;
  }
  if(value&&typeof value==='object'){
    const source=value.items&&typeof value.items==='object'&&!Array.isArray(value.items)?value.items:value;
    const out=[];
    for(const [key,raw] of Object.entries(source)){
      const n=typeof raw==='object'&&raw!==null?Number(raw.value??raw.count??raw.amount):Number(raw);
      if(!Number.isFinite(n))continue;
      out.push({label:String(raw?.label??raw?.name??key).slice(0,80),value:n});
    }
    return out.length?out:null;
  }
  return null;
}
// Mirrors AFN StockDisplayPayload's items, numeric-map, and compact forms.
export function inventory(link,c,labels=[]){
  const raw=readValue(link,c);
  if(c?.mappingType==='stock'&&typeof raw==='string'&&validStockAmount(raw.trim())){
    return [{item:link.item||'',count:stockAmount(raw.trim()),label:link.label||c.name||''}];
  }
  if(c?.mappingType==='stock'&&typeof raw==='string'&&raw.trim()&&
    !raw.trim().startsWith('{')&&!raw.trim().startsWith('[')){
    const output=[];
    for(const row of raw.trim().split(/[;\n]/).slice(0,32)){
      const parts=row.split(',');
      const item=parts[0]?.trim(),count=parts[1]?.trim();
      if(item&&/^\d+$/.test(count||'')){
        if(validStockAmount(count))output.push({item:item.slice(0,256),count:stockAmount(count),label:''});
      }
    }
    return output.length?output:null;
  }
  let value=c?.mappingType==='stock'&&typeof raw==='string'&&/^[\[{]/.test(raw.trim())
    ?(()=>{try{return parseStockJson(raw.trim());}catch{return null;}})()
    :numericInput(raw,c);
  if(c?.mappingType==='stock'&&validStockAmount(value))return [{item:link.item||'',count:value,label:link.label||c.name||''}];
  if(!value||typeof value!=='object')return null;
  if(Array.isArray(value)&&link.path)value={items:value};
  if(!Array.isArray(value)&&Array.isArray(value.items)){
    const output=[];
    for(const row of value.items.slice(0,32)){
      if(!row||typeof row!=='object'||Array.isArray(row))continue;
      const item=row.id??row.item??row.name;
      const count=row.count??row.groups??row.amount;
      if(typeof item!=='string'||!item.trim()||!['number','bigint'].includes(typeof count)||!validStockAmount(count))continue;
      output.push({item:item.trim().slice(0,256),count:stockAmount(count),label:String(row.displayName??row.name??'').slice(0,80)});
    }
    return output;
  }
  if(!Array.isArray(value)&&value.items&&typeof value.items==='object')value=value.items;
  if(Array.isArray(value)&&value.every(v=>typeof v==='number'&&Number.isFinite(v)))
    return value.map((count,i)=>({item:'',count,label:String(labels[i]??(i+1)).slice(0,80)}));
  if(Array.isArray(value))return null;
  const entries=Object.entries(value)
    .filter(([key])=>!['total','count','groups','truncated','format'].includes(key.trim().toLowerCase()))
    .map(([id,count])=>({id,count}));
  const output=new Map();
  for(const r of entries){
    if(!r||typeof r!=='object'||Array.isArray(r))continue;
    const item=r.id??r.item??r.name,n=r.count??r.groups??r.amount;
    if(typeof item!=='string'||!item.trim()||!['number','bigint'].includes(typeof n)||!validStockAmount(n))continue;
    const key=item.trim().slice(0,256),previous=output.get(key)?.count||0;
    const count=typeof previous==='bigint'||typeof n==='bigint'
      ?BigInt(previous)+BigInt(n)
      :Number.isSafeInteger(previous+n)?previous+n:BigInt(previous)+BigInt(n);
    if(!validStockAmount(count))continue;
    const label=String(r.displayName??r.name??'').slice(0,80);
    output.set(key,{item:key,count:stockAmount(count),label});
  }
  return output.size?[...output.values()]:entries.length?null:[];
}
export function lockReason(m,sources,hosts,maps){
  const kind=family(m.type);
  if(m.enabled===false)return '模块已停用';
  if(m.type==='map'&&maps.length&&m.config.mapId&&!maps.some(a=>a.id===m.config.mapId))return '底图已移除';
  if(m.type!=='map'&&kind!=='divider'&&!m.config.links.length)return '未绑定信道';
  for(const link of m.config.links){
    const c=sources.get(link.channel);
    if(!c)return '信道已移除';
    if(!c.enabled)return c.name+'已停用';
    if(!acceptable(m.type,c,link))return c.name+'类型不匹配';
    if(c.error)return c.name+'读取失败';
    if(hosts.get(c.gateway)?.revoked)return '主机已作废';
    if(['switch','button'].includes(kind)&&c.access==='read')return c.name+'为只读';
    if(m.type==='stock'&&(link.list||['inventory','array'].includes(m.config.dataMode))){
      if(c.type!=='text'||link.field!=='value'||c.present&&!inventory(link,c,m.config.arrayLabels||[]))return c.name+'清单格式无效';
    }else if(['bar','trend'].includes(kind)&&c.present&&numericValues(link,c,m.config.arrayLabels||[])===null)return c.name+'数据格式无效';
    else if(['gauge','stock'].includes(kind)&&c.present&&readNumber(link,c)==null)return c.name+'没有数值';
  }
  return '';
}
