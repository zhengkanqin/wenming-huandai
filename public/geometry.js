const MAX_POINTS = 256;
const MAX_SHAPES = 64;
const MAX_DEPTH = 16;
const MAX_NODES = 4096;

// Deleting the last feature produces an explicit, valid empty AFN layer.
export function isEmptyGeometry(value){
  if(typeof value==='string')try{value=JSON.parse(value);}catch{return false;}
  if(!value||typeof value!=='object'||Array.isArray(value))return false;
  const keys=Object.keys(value);
  const fields=keys.filter(k=>!metadata.has(k));
  return fields.length>0&&fields.every(k=>['points','lines','areas'].includes(k)&&Array.isArray(value[k])&&!value[k].length);
}

const finiteCoordinate = value => {
  if (!['string', 'number'].includes(typeof value) || String(value).trim() === '') return null;
  const number = Number(value);
  if (!Number.isFinite(number) || Math.abs(number) > 30_000_000) return null;
  return Math.trunc(number * 1000) / 1000;
};

const metadata=new Set(['name','label','title','type','properties','类型','名称','名字','标签','color','text_color','textColor','颜色','字色','文字颜色']);
const record=v=>v&&typeof v==='object'&&!Array.isArray(v);
const typeOf=v=>String(v.type??v['类型']??'').toLowerCase();
const coordsOf=v=>v.coordinates??v.points??v.vertices??v.path??v['坐标']??v['顶点'];
const flat=v=>v.every(item=>item==null||typeof item!=='object');
const tokens=s=>s.trim().replace(/^[,，;；\s]+|[,，;；\s]+$/g,'').split(/[,，;；]/).flatMap(k=>k.trim().split(/\s+/));
const nonPoints=new Set(['line','linestring','polyline','multiline','multilinestring','polygon','multipolygon','area','线','折线','面','多边形','feature','featurecollection','geometrycollection']);
function coordinate(value,depth=0){
  if(depth>=MAX_DEPTH)return null;
  if(record(value)){
    if(nonPoints.has(typeOf(value)))return null;
    const xyz=[value.x??value.X,value.y??value.Y,value.z??value.Z].map(finiteCoordinate);
    if(xyz.every(Number.isFinite))return xyz;
    return coordinate(value.position??value.pos??value.coordinates??value.coordinate??value.point??value['坐标']??value['位置'],depth+1);
  }
  if(typeof value==='string')value=tokens(value);
  if(!Array.isArray(value)||value.length!==3)return null;
  const parsed=value.map(finiteCoordinate);
  return parsed.every(Number.isFinite)?parsed:null;
}

function color(value, fallback) {
  if (Array.isArray(value) && value.length === 3) {
    const channels = value.map(Number);
    if (channels.every(n => Number.isInteger(n) && n >= 0 && n <= 255))
      return '#' + channels.map(n => n.toString(16).padStart(2, '0')).join('');
  }
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 0xffffff)
    return '#' + value.toString(16).padStart(6, '0');
  if (typeof value === 'string') {
    const raw = value.trim();
    if (/^\d+$/.test(raw))return color(Number(raw),fallback);
    if (/^#[\da-f]{3}$/i.test(raw))
      return '#' + [...raw.slice(1)].map(digit => digit + digit).join('').toLowerCase();
    if (/^#[\da-f]{6}$/i.test(raw)) return raw.toLowerCase();
    if (/^0x[\da-f]{1,6}$/i.test(raw))
      return '#' + Number.parseInt(raw.slice(2), 16).toString(16).padStart(6, '0');
  }
  return fallback;
}

function properties(value) {
  return value?.properties && typeof value.properties === 'object'
    ? {...value.properties, ...value}
    : value;
}

function styleOf(value, inherited) {
  const source = properties(value);
  const name = source?.name ?? source?.label ?? source?.title ?? source?.['名称'] ??
    source?.['名字'] ?? source?.['标签'] ?? inherited.label;
  const suppliedTextColor = source?.text_color ?? source?.textColor ?? source?.['字色'] ??
    source?.['文字颜色'];
  const textColor = suppliedTextColor == null ? inherited.textColor : color(suppliedTextColor, inherited.textColor);
  return {
    label: String(name ?? '').slice(0, 128),
    color: color(source?.color ?? source?.['颜色'], inherited.color),
    ...(textColor ? {textColor} : {})
  };
}

// AFN accepts individual points, collections, flat triples, named dictionaries
// and GeoJSON-like objects. A line's vertices must stay in the line, never turn
// into standalone points. Strict mode is used before modifying a game value.
export function shapes(value,fallback='#d49239',{strict=false}={}){
  const result=[];
  let nodes=0,pointCount=0,shapeCount=0;
  const invalid=(message='图形中有无效坐标')=>{if(strict)throw Error(message);};
  const visit=depth=>{
    if(depth>MAX_DEPTH||++nodes>MAX_NODES){invalid('地图数据嵌套过深或过大');return false;}
    return true;
  };
  function add(kind,points,meta,attributes){
    const min=kind==='area'?3:kind==='line'?2:1;
    if(kind!=='point'&&shapeCount>=MAX_SHAPES){invalid('线和区域合计最多 64 个');return;}
    if(points.length+pointCount>MAX_POINTS)invalid('地图最多 256 个节点');
    const bounded=points.slice(0,MAX_POINTS-pointCount);
    if(bounded.length<min){invalid('图形节点不足');return;}
    const row={...meta,kind,points:bounded};
    if(attributes?.some(Boolean))row.vertices=attributes.slice(0,bounded.length);
    result.push(row);
    if(kind!=='point')shapeCount++;
    pointCount+=bounded.length;
  }
  function triples(v){
    const parts=typeof v==='string'?tokens(v):v;
    if(!Array.isArray(parts)||parts.length<3){invalid();return [];}
    if(parts.length%3)invalid('坐标需要完整的 X、Y、Z');
    const length=parts.length%3?3:parts.length;
    if(length>MAX_POINTS*3)invalid('地图最多 256 个节点');
    const points=[];
    for(let i=0;i<Math.min(length,MAX_POINTS*3);i+=3){
      const p=coordinate(parts.slice(i,i+3));
      if(p)points.push(p);else invalid();
    }
    return points;
  }
  function shape(v,kind,inherited,depth){
    if(!visit(depth))return;
    const meta=styleOf(v,inherited),points=[],attrs=[];
    function append(p,details){
      if(points.length>=MAX_POINTS){invalid('地图最多 256 个节点');return;}
      points.push(p);attrs.push(details);
    }
    function vertices(raw,d,name=''){
      if(!visit(d))return;
      const point=coordinate(raw);
      if(point){
        const attr=record(raw)||name?styleOf(raw,{...meta,label:name}):null;
        append(point,attr);return;
      }
      if(Array.isArray(raw)&&!flat(raw)){
        for(const item of raw)vertices(item,d+1);
      }else if(record(raw)){
        const positions=coordsOf(raw)??raw.positions;
        if(positions!=null)vertices(positions,d+1);
        else for(const [k,child] of Object.entries(raw)){
          if(!metadata.has(k))vertices(child,d+1,k);
        }
      }else for(const p of triples(raw))append(p);
    }
    vertices(v,depth+1);
    add(kind,points,meta,attrs);
  }
  function group(v,kind,inherited,depth){
    if(!visit(depth))return;
    const meta=styleOf(v,inherited);
    if(Array.isArray(v)){
      if(!v.length)return;
      if(flat(v)||coordinate(v[0]))shape(v,kind,meta,depth+1);
      else for(const row of v)shape(row,kind,meta,depth+1);
    }else if(record(v)&&coordsOf(v)==null&&v.positions==null){
      for(const [name,child] of Object.entries(v)){
        if(!metadata.has(name))shape(child,kind,{...meta,label:name},depth+1);
      }
    }else shape(v,kind,meta,depth+1);
  }
  function polygon(data,meta,depth){
    const nested=Array.isArray(data?.[0])&&!coordinate(data[0]);
    shape(nested?data[0]:data,'area',meta,depth+1);
  }
  function read(v,inherited,depth){
    if(!visit(depth))return;
    const meta=styleOf(v,inherited),point=coordinate(v);
    if(point){
      add('point',[point],meta);
      if(!record(v)||!['points','lines','areas','polygons','line','area','polygon','点','线','面'].some(k=>v[k]!=null))return;
    }
    if(Array.isArray(v)&&!flat(v)){
      for(const item of v)read(item,meta,depth+1);
      return;
    }
    if(!record(v)){
      if(Array.isArray(v)&&!v.length)return;
      for(const p of triples(v))add('point',[p],meta);
      return;
    }
    const coords=coordsOf(v);
    switch(typeOf(v)){
      case 'feature':return read(v.geometry,meta,depth+1);
      case 'featurecollection':return read(v.features,meta,depth+1);
      case 'geometrycollection':return read(v.geometries,meta,depth+1);
      case 'point':case 'multipoint':case '点':return read(coords,meta,depth+1);
      case 'line':case 'linestring':case 'polyline':case '线':case '折线':return shape(coords,'line',meta,depth+1);
      case 'multiline':case 'multilinestring':return group(coords,'line',meta,depth+1);
      case 'polygon':return polygon(coords,meta,depth+1);
      case 'multipolygon':
        if(Array.isArray(coords))for(const area of coords)polygon(area,meta,depth+1);
        else invalid();
        return;
      case 'area':case '面':case '多边形':return shape(coords,'area',meta,depth+1);
    }
    let known=false;
    for(const [key,child] of Object.entries(v)){
      switch(key.toLowerCase()){
        case 'point':if(!point)read(child,meta,depth+1);break;
        case 'points':case 'positions':case '点':case '点集':case 'features':case 'geometries':
          read(child,meta,depth+1);break;
        case 'lines':case 'polylines':case '线':case '线集':group(child,'line',meta,depth+1);break;
        case 'line':case 'polyline':case '折线':shape(child,'line',meta,depth+1);break;
        case 'areas':case 'polygons':case '面':case '面集':group(child,'area',meta,depth+1);break;
        case 'area':case 'polygon':case '多边形':shape(child,'area',meta,depth+1);break;
        default:continue;
      }
      known=true;
    }
    if(!known){
      if(coords!=null)read(coords,meta,depth+1);
      else for(const [name,child] of Object.entries(v)){
        if(!metadata.has(name))read(child,{...meta,label:name},depth+1);
      }
    }
  }
  if(typeof value==='string'&&/^\s*[\[{]/.test(value)){
    try{value=JSON.parse(value);}catch{invalid('AFN 地图 JSON 格式有误');return [];}
  }
  read(value,{color:fallback,label:''},0);
  return result;
}

export function toAFN(shape) {
  const {kind, points, label, color, textColor} = shape;
  const style = {name: label, color, ...(textColor ? {text_color: textColor} : {})};
  if (kind === 'point') {
    const [x, y, z] = points[0];
    return JSON.stringify({points: [{...style, position: [x, y, z]}]});
  }
  return JSON.stringify({[kind === 'line' ? 'lines' : 'areas']: [{...style, points}]});
}

/** Parses one AFN map shape for the project-map editor. */
export function parseEditorShape(raw, kind) {
  const minimum = {point: 1, line: 2, area: 3}[kind];
  if (!minimum) throw Error('未知的地图图形');
  const value = String(raw ?? '').trim();
  let parsed;
  if (value.startsWith('{') || value.startsWith('[')) {
    const result = shapes(value,undefined,{strict:true});
    if (result.length !== 1 || result[0].kind !== kind) {
      throw Error('AFN 数据需要只包含一个' + ({point: '点位', line: '线路', area: '区域'})[kind]);
    }
    parsed = result[0];
  } else {
    const rows = value.split(/\r?\n/).filter(line => line.trim());
    const points = rows.map(row => coordinate(row));
    if (points.some(point => !point) || points.length < minimum || points.length > 256) {
      throw Error('节点数量或坐标不符合' + ({point: '点位', line: '线路', area: '区域'})[kind] + '要求');
    }
    parsed = {kind, points};
  }
  if (parsed.points.length < minimum || parsed.points.length > (kind === 'point' ? 1 : 256)) {
    throw Error('节点数量不符合' + ({point: '点位', line: '线路', area: '区域'})[kind] + '要求');
  }
  const source = value.startsWith('{') || value.startsWith('[') ? value : '';
  return {
    ...parsed,
    hasLabel: /"(?:name|label|title|名称|名字|标签)"\s*:/i.test(source),
    hasColor: /"(?:color|颜色)"\s*:/i.test(source),
    hasTextColor: /"(?:text_color|textColor|字色|文字颜色)"\s*:/i.test(source)
  };
}
