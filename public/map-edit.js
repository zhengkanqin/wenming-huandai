import {shapes,toAFN,isEmptyGeometry} from './geometry.js';

const groups={point:'points',line:'lines',area:'areas'};
export const minNodes={point:1,line:2,area:3};
const sameXZ=(a,b)=>a[0]===b[0]&&a[2]===b[2];
const key=p=>p[0]+','+p[2];
export function validateDrawing(shape){
  const {kind,points}=shape;
  if(!Object.hasOwn(minNodes,kind)||!Array.isArray(points)||points.length>(kind==='point'?1:256)||
      points.some(p=>!Array.isArray(p)||p.length!==3||p.some(n=>!Number.isFinite(n)||Math.abs(n)>30000000)))throw Error('节点或坐标超出范围');
  if(new Set(points.map(key)).size<minNodes[kind])throw Error('请放置不同的节点');
  if(points.some((p,i)=>i&&sameXZ(p,points[i-1])))throw Error('相邻节点不能重合');
}
export function channelStamp(c){
  return JSON.stringify([c.id,c.version,c.activeRouteId,c.gateway,c.revision,c.present,c.value]);
}
export function channelShapes(c){
  if(!c.present)return [];
  return shapes(c.value,c.color).map((p,i)=>({...p,channel:c.id,index:i,id:'afn/'+c.id+'/'+i}));
}
function record(p){
  const result=JSON.parse(toAFN(p))[groups[p.kind]][0];
  if(p.kind!=='point'&&p.vertices){
    result.points=result.points.map((pos,i)=>{
      const v=p.vertices[i];
      return v?{position:pos,...(v.label?{name:v.label}:{}),...(v.color&&v.color!==p.color?{color:v.color}:{}),
        ...(v.textColor&&v.textColor!==p.textColor?{text_color:v.textColor}:{})}:pos;
    });
  }
  return result;
}
function pointRecord(old,p){
  const result={...old};
  if('x' in old||'X' in old){
    ['x','y','z'].forEach((k,i)=>{result[k in old?k:k.toUpperCase()]=p[i];});
  }else{
    const key=['position','pos','coordinates','coordinate','point','坐标','位置'].find(k=>k in old)||'position';
    result[key]=p;
  }
  return result;
}
const isRecord=v=>v&&typeof v==='object'&&!Array.isArray(v);

// Leave other records, custom fields, named vertices and their styles intact.
function mergeRecord(old,feature,original){
  const fresh=record(feature);
  if(Array.isArray(old)&&feature.kind!=='point')old={points:old};
  if(!isRecord(old))return fresh;
  const merged={...old,...fresh};
  if(!feature.textColor){delete merged.text_color;delete merged.textColor;}
  if(feature.kind==='point'){
    delete merged.position;
    return pointRecord(merged,feature.points[0]);
  }else{
    const key=['points','coordinates','vertices','path','positions','坐标','顶点'].find(k=>Array.isArray(old[k]));
    if(key){
      const source=old[key];
      if(key!=='points')delete merged.points;
      merged[key]=feature.points.map((p,i)=>{
        const j=feature.indices?.[i]??(source.length===feature.points.length?i:original.points.findIndex(q=>sameXZ(p,q)));
        const prior=source[j];
        return isRecord(prior)?pointRecord(prior,p):p;
      });
    }
  }
  return merged;
}
function sourceDocument(c,features){
  let raw=c.present?c.value:null;
  if(typeof raw==='string'&&/^\s*[\[{]/.test(raw))try{raw=JSON.parse(raw);}catch{throw Error('无法识别原有地图数据，已停止写入');}
  if(!features.length){
    if(raw!=null&&raw!==''&&!isEmptyGeometry(raw))throw Error('无法识别原有地图数据，已停止写入');
    return isEmptyGeometry(raw)?structuredClone(raw):{};
  }
  // A tolerant reader can draw a valid subset; writing back that subset
  // would damage the rest. Refuse partial or oversized documents instead.
  shapes(raw,c.color,{strict:true});
  if(isRecord(raw)&&!raw.type&&Object.values(groups).some(k=>Object.hasOwn(raw,k))){
    const names=Object.values(groups).filter(k=>Object.hasOwn(raw,k));
    if(features.every(p=>names.includes(groups[p.kind]))&&names.every(k=>Array.isArray(raw[k])&&raw[k].length===features.filter(p=>groups[p.kind]===k).length&&
      raw[k].every(item=>shapes({[k]:[item]}).length===1))){
      return structuredClone(raw);
    }
  }
  const doc={};
  for(const shape of features)(doc[groups[shape.kind]]??=[]).push(record(shape));
  return doc;
}
// Null index appends, null feature removes just one shape. The entire value is
// committed with the original AFN revision, never by replacing the other shapes.
export function changeGeometry(c,index,feature){
  const before=channelShapes(c);
  const doc=sourceDocument(c,before);
  if(feature)validateDrawing(feature);
  if(index==null){
    if(!feature)throw Error('未选择图形');
    (doc[groups[feature.kind]]??=[]).push(record(feature));
  }else{
    const prior=before[index];
    if(!prior||feature&&prior.kind!==feature.kind)throw Error('信道图形已更改，请重新选择');
    const group=groups[prior.kind],slot=before.slice(0,index).filter(p=>p.kind===prior.kind).length;
    if(feature)doc[group][slot]=mergeRecord(doc[group][slot],feature,prior);
    else doc[group].splice(slot,1);
  }
  const json=serializeChannel(doc);
  const expected=before.slice();
  if(index==null)expected.push(feature);else if(feature)expected[index]=feature;else expected.splice(index,1);
  const actual=shapes(doc,c.color,{strict:true});
  if(expected.length!==actual.length||expected.reduce((n,p)=>n+p.points.length,0)!==actual.reduce((n,p)=>n+p.points.length,0))
    throw Error('超过 AFN 图形或节点上限，已停止写入');
  return json;
}

function serializeChannel(doc){
  const value=typeof doc==='string'?doc.trim():JSON.stringify(doc);
  if([...value].length>1024)throw Error('信道内容超过 1024 个字符，请减少节点或缩短名称');
  return value;
}
export function parseChannelDocument(raw,fallback){
  const text=String(raw??'').trim();
  if(!text)throw Error('请填写 AFN 地图数据');
  if(text.length>16384)throw Error('地图数据过长');
  let doc=text;
  if(/^[\[{]/.test(text)){
    try{doc=JSON.parse(text);}catch{throw Error('AFN 地图 JSON 格式有误');}
  }
  const value=serializeChannel(doc);
  const features=shapes(doc,fallback,{strict:true});
  if(!features.length&&!isEmptyGeometry(doc))throw Error('请填写有效的点、线或区域');
  return {value,features};
}

// Prefer a vertex over an edge, and an edge over a filled polygon, even
// when a second layer is drawn on top of the requested line.
export function geometryHit(features,[x,y],m,radius=11){
  let vertex,edge,inside;
  for(let j=features.length-1;j>=0;j--){
    const shape=features[j],ps=shape.points;
    let within=false;
    for(let i=0;i<ps.length;i++){
      const p=ps[i],q=ps[(i+1)%ps.length];
      const a=p[0]*m.k+m.ox,b=p[2]*m.k+m.oz;
      const vd=(a-x)**2+(b-y)**2;
      if(vd<=radius**2&&(!vertex||vd<vertex.d))vertex={shape,node:i,d:vd};
      if(shape.kind==='point'||(i===ps.length-1&&shape.kind==='line'))continue;
      const c=q[0]*m.k+m.ox,d=q[2]*m.k+m.oz;
      const t=Math.max(0,Math.min(1,((x-a)*(c-a)+(y-b)*(d-b))/((c-a)**2+(d-b)**2||1)));
      const ed=(a+t*(c-a)-x)**2+(b+t*(d-b)-y)**2;
      if(ed<=(radius*.7)**2&&(!edge||ed<edge.d))edge={shape,edge:i,t,d:ed};
      if(shape.kind==='area'&&(b>y)!==(d>y)&&x<(c-a)*(y-b)/(d-b)+a)within=!within;
    }
    if(within&&!inside)inside={shape};
  }
  return vertex||edge||inside||null;
}
export function insertPosition(points,edge,t=.5){
  const a=points[edge],b=points[(edge+1)%points.length];
  return a.map((n,i)=>Math.round((n+(b[i]-n)*t)*1000)/1000);
}
