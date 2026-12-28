import {db,get,live} from './core.mjs';
import {indexDevices} from '../public/directory.js';

// The channel owns policy, grants, history and module references. Routes only
// hold physical coordinates and their independent AFN revisions/readbacks.
const physical=['gateway','side','binding','bridge','value','present','active','strength','receiving',
  'revision','observedRevision','error','reported','updatedAt','deferred','readCompletedAt'];
export function endpoint(row,id=row.id){
  const out={id};
  for(const key of physical)if(row[key]!==undefined)out[key]=row[key];
  return out;
}
export function project(row,route){
  const out={...row};
  for(const key of physical)delete out[key];
  return {...out,...route,id:row.id,activeRouteId:route.id};
}
export const endpoints=c=>c.routes||[c];
export function usableRoutes(row,hosts=hostCache()){
  return endpoints(row).filter(r=>{
    const h=hosts.get(r.gateway);
    return h&&!h.revoked;
  });
}
export function hostCache(first){
  const hosts=new Map(first?[[first.id,first]]:[]);
  return {get(id){if(!hosts.has(id))hosts.set(id,get('gateway',id));return hosts.get(id)}};
}
export function detectedCount(r,h,detected){
  if(!h?.scanned)return;
  if(!detected.has(h.id))detected.set(h.id,indexDevices(h));
  const sides=detected.get(h.id).get(r.binding.toLowerCase());
  return r.side?Number(!!sides?.has(r.side)):sides?.size||0;
}
export function routeChoice(row,hosts=hostCache(),now=Date.now(),detected=new Map()){
  if(!row.routes)return row;
  let unreported,unavailable;
  for(const r of row.routes){
    const h=hosts.get(r.gateway);
    if(!h||h.revoked)continue;
    unavailable??=r;
    if(!(h.virtual&&!live)&&!(h.seen>now-20000))continue;
    const count=detectedCount(r,h,detected);
    if(r.error||count!=null&&count!==1)continue;
    if(r.reported)return r;
    unreported??=r;
  }
  return unreported||unavailable||row.routes[0];
}
export function resolveMapping(row,hosts=hostCache(),now=Date.now(),detected=new Map()){
  if(!row?.routes)return row;
  const r=routeChoice(row,hosts,now,detected);
  const out=project(row,r);
  const h=hosts.get(r.gateway),count=detectedCount(r,h,detected);
  if(!h||h.revoked||!(h.virtual&&!live)&&!(h.seen>now-20000))out.error='offline';
  else if(count===0)out.error='missing_channel';
  else if(count>1)out.error='ambiguous_bridge';
  return out;
}
export function mappingView(row,hosts=hostCache(),now=Date.now(),detected=new Map()){
  const c=resolveMapping(row,hosts,now,detected);
  const host=hosts.get(c.gateway);
  if(!host||host.revoked)return null;
  if(!c.routes)return c;
  // Keep the original route IDs while other computers may be acknowledging
  // commands issued before revocation. Do not expose withdrawn targets.
  const routes=usableRoutes(c,hosts).map(r=>{
    const {id,gateway,side,binding,active,strength,reported,error,bridge,updatedAt}=r;
    return {id,gateway,side,binding,active,strength,reported,error,bridge,updatedAt,
      detected:detectedCount(r,hosts.get(gateway),detected)};
  });
  const {observedRevision,...out}=c;
  return {...out,routes};
}

// Only parallel bindings need a secondary index. Ordinary sync never scans
// unrelated computers or parses their channel JSON.
db.exec(`
  CREATE INDEX IF NOT EXISTS channels_by_gateway ON records(json_extract(json,'$.gateway')) WHERE kind='channel';
  CREATE TABLE IF NOT EXISTS route_hosts(gateway TEXT,channel TEXT,PRIMARY KEY(gateway,channel)) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS hosts_by_channel ON route_hosts(channel);
`);
const ordinary=db.prepare("SELECT json FROM records WHERE kind='channel' AND json_extract(json,'$.gateway')=? AND json_extract(json,'$.enabled')=1 AND json_type(json,'$.routes') IS NULL");
const multi=db.prepare("SELECT json FROM records WHERE kind='channel' AND id IN (SELECT channel FROM route_hosts WHERE gateway=?) AND json_extract(json,'$.enabled')=1");
const drop=db.prepare("DELETE FROM route_hosts WHERE channel=?");
const add=db.prepare("INSERT OR IGNORE INTO route_hosts(gateway,channel) VALUES(?,?)");
export function reindex(row){
  drop.run(row.id);
  for(const r of row.routes||[])add.run(r.gateway,row.id);
}
export function byGateway(g){
  const rows=ordinary.all(g).map(c=>JSON.parse(c.json));
  for(const {json} of multi.iterate(g)){
    const parent=JSON.parse(json);
    for(const r of parent.routes)if(r.gateway===g)rows.push({...project(parent,r),id:r.id,parent});
  }
  return rows;
}
