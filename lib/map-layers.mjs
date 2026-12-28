import {admin,all,canSee,check,get,newId,put,remove,spaceAccess,transaction} from './core.mjs';

// A board layout can be replaced, archived and restored. Keep annotations out
// of its editable JSON, and scope by space as well as by the client-chosen id.
const layerId=m=>JSON.stringify([m.spaceId,m.id]);
const empty=m=>({id:layerId(m),moduleId:m.id,spaceId:m.spaceId,pins:[]});
export function mapLayer(user,moduleId,mapId){
  check(typeof moduleId==='string'&&moduleId.length>0&&moduleId.length<=120,'请选择地图模块');
  const m=get('module',moduleId);
  check(m?.type==='map'&&spaceAccess(get('channel_space',m.spaceId),user),'无权访问此地图模块',403);
  check(admin(user)||m.config.mapId===mapId,'地图模块的底图已变更',409);
  return get('map_layer',layerId(m))||empty(m);
}
export function saveLayer(layer){
  if(!layer.pins.length&&!Object.keys(layer.imports||{}).length)remove('map_layer',layer.id);
  else put('map_layer',layer);
}
export function forgetMarkerFiles(id){
  for(const layer of all('map_layer'))if(layer.imports?.[id]){
    delete layer.imports[id];saveLayer(layer);
  }
}
export function dropLayer(m){if(m.type==='map')remove('map_layer',layerId(m));}
export const hasAnnotations=id=>all('map_layer').some(l=>l.pins.some(p=>p.mapId===id));

// Old pins have no source module. Retain one copy on an existing public
// board, falling back to the oldest module bound to the same map. Unbound
// maps keep their originals until a module has been placed.
export function adoptPins(map,candidates){
  if(!map.pins?.length)return;
  const m=candidates.filter(m=>m.type==='map'&&m.config.mapId===map.id)
    .sort((a,b)=>Number(b.spaceId==='public')-Number(a.spaceId==='public')||
      (a.updatedAt||0)-(b.updatedAt||0)||a.id.localeCompare(b.id))[0];
  if(!m)return;
  const layer=get('map_layer',layerId(m))||empty(m);
  layer.pins.push(...map.pins.map(p=>({...p,mapId:map.id})));
  saveLayer(layer);
  map.pins=[];put('map',map);
}
export function initMapLayers(){
  transaction(()=>{
    const modules=all('module');
    for(const map of all('map'))adoptPins(map,modules);
  });
}
export function visibleMaps(maps,control,user){
  const active=new Set([...control.modules,...control.projectModules].filter(m=>m.type==='map').map(layerId));
  const byId=new Map(maps.map(m=>[m.id,{...m,hasPins:!!m.pins?.length,pins:[]}]));
  for(const layer of all('map_layer')){
    const visible=active.has(layer.id);
    for(const {mapId,...pin} of layer.pins){
      const m=byId.get(mapId);
      if(!m)continue;
      if(admin(user))m.hasPins=true;
      if(visible&&canSee(pin,user))m.pins.push({...pin,moduleId:layer.moduleId});
    }
  }
  return [...byId.values()];
}
const markerKey=p=>JSON.stringify([p.dimension,p.kind,p.label,p.points]);
export function importMarkers(user,moduleId,mapId,pins,hashes={}){
  if(!pins.length&&!Object.keys(hashes).length)return 0;
  const layer=mapLayer(user,moduleId,mapId);
  const before=layer.pins.length;
  const ids=new Set(layer.pins.filter(p=>p.mapId===mapId&&!p.owner).map(markerKey));
  for(const p of pins){
    const key=markerKey(p);
    if(ids.has(key))continue;
    ids.add(key);
    layer.pins.push({...p,mapId,id:newId('pin'),owner:null,by:user,at:Date.now(),version:1});
  }
  check(layer.pins.length<=1500,'该模块的规划过多');
  if(Object.keys(hashes).length){
    layer.imports??={};
    layer.imports[mapId]={...layer.imports[mapId],...hashes};
    check(Object.keys(layer.imports[mapId]).length<=500,'路标文件过多');
  }
  saveLayer(layer);
  return layer.pins.length-before;
}
