import {all,db,put,remove} from './core.mjs';
import {clearReadings} from './channel-log.mjs';
import {retireGateway} from './channels.mjs';
import {dropLayer} from './map-layers.mjs';
import {reindex} from './routing.mjs';
import {resetTrend} from './series.mjs';

// The caller resolves ownership before entering here. Never follow links
// to another space's sources, shared computers or the underlying basemap.
export function purgeSpace(spaceId,{gateway=[],channel=[],module=[]}={},projectId){
  const channels=new Set(channel.map(c=>c.id)),hosts=new Set(gateway.map(h=>h.id));
  // Archived records already left the live namespace at archive time.
  if(!projectId){
    for(const id of hosts){retireGateway(id);remove('gateway',id);}
    for(const id of channels){reindex({id});remove('channel',id);}
    for(const m of module)remove('module',m.id);
    for(const s of all('subscription'))if(s.spaceId===spaceId||channels.has(s.channelId))remove('subscription',s.id);
  }
  for(const id of channels){clearReadings(id);resetTrend(id);}
  for(const m of module)dropLayer(m);
  const routes=db.prepare('DELETE FROM command_routes WHERE parent=?');
  const targets=db.prepare('DELETE FROM command_hosts WHERE parent=?');
  for(const q of all('command')){
    if(!channels.has(q.channel)&&!hosts.has(q.gateway))continue;
    routes.run(q.id);targets.run(q.id);remove('command',q.id);
  }
  const pin=projectId?'projects/'+projectId:'channel/'+spaceId;
  for(const account of all('user')){
    const prefs=account.prefs;
    if(!prefs)continue;
    let changed=false;
    const exclude=(obj,key,test)=>{
      if(!Array.isArray(obj?.[key]))return;
      const next=obj[key].filter(item=>!test(item));
      if(next.length!==obj[key].length){obj[key]=next;changed=true;}
    };
    for(const key of ['favorites','hiddenLayers','shortcuts'])exclude(prefs,key,v=>channels.has(v?.channel||v));
    for(const lane of ['root','channels','workspace'])exclude(prefs.sidebar,lane,k=>k===pin);
    if(projectId)exclude(prefs,'projectPins',id=>id===projectId);
    else for(const lane of ['main','more'])exclude(prefs.channelOrder,lane,k=>k===spaceId);
    if(changed)put('user',account);
  }
  remove('channel_cover',spaceId);remove('channel_space',spaceId);
}
