// Sample only numeric properties used by saved trend modules. The ring lives in
// memory and is never written to SQLite or attached to the bootstrap response.
import {all,get,check,spaceAccess,rights} from './core.mjs';
import {numericValues} from '../public/layout.js';
let tracked=new Map();
const byKey=l=>JSON.stringify([l.field,l.path]);
export function followTrends(){
  const next=new Map();
  for(const m of all('module')){
    if(m.type!=='trend'||m.enabled===false)continue;
    for(const l of m.config.links){
      const id=l.channel,key=byKey(l);
      if(!next.has(id))next.set(id,new Map());
      next.get(id).set(key,tracked.get(id)?.get(key)||{link:l,data:[]});
    }
  }
  tracked=next;
}
export function resetTrend(id){
  for(const entry of tracked.get(id)?.values()||[])entry.data.length=0;
}
export function sample(row,now){
  const series=tracked.get(row.id);
  if(!series||!row.enabled||row.error)return;
  for(const {link,data} of series.values()){
    const values=numericValues(link,row)||[],vector=values.length>1;
    const value=vector?values.map(v=>v.value):values[0]?.value,last=data.at(-1);
    if(value==null||last&&JSON.stringify(last[1])===JSON.stringify(value)&&now-last[0]<15000)continue;
    data.push([now,value]);
    if(data.length>120)data.shift();
  }
}
export function readTrends(user,spaceId){
  const space=get('channel_space',spaceId);
  check(spaceAccess(space,user),'无权读取此频道',403);
  const access=rights(user),out={};
  for(const m of all('module')){
    if(m.spaceId!==spaceId||m.type!=='trend'||m.enabled===false)continue;
    out[m.id]=m.config.links.map(l=>{
      const row=get('channel',l.channel);
      if(!row?.enabled||!access.see(row))return [];
      return tracked.get(l.channel)?.get(byKey(l))?.data.slice(-m.config.points)||[];
    });
  }
  return {version:space.layoutVersion||1,series:out};
}
