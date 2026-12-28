// Physical routes are unique per computer + peripheral + bridge channel.
// A board may display the same route from several folders without owning a copy.
export const shared='@shared';
export const pathKey=(...parts)=>JSON.stringify(parts);
export const sideName=s=>({back:'后方',front:'前方',left:'左侧',right:'右侧',bottom:'下方',top:'上方'})[s]||s||'自动';
const fold=s=>String(s||'').toLowerCase();
const signalProblems={offline:'主机离线',missing_channel:'未找到信道',ambiguous_bridge:'同名信道冲突',binding_changed:'映射已更新'};
export const explain=error=>Object.hasOwn(signalProblems,error)?signalProblems[error]:error;

export function signalState(c,h,online,detected){
  if(!c)return {kind:'pending',label:'待映射'};
  const off=label=>({kind:'off',label});
  if(!h||h.revoked)return off(h?'主机已作废':'主机已移除');
  if(!c.enabled)return off('已停用');
  if(!online)return off('主机离线');
  if(c.error)return off(explain(c.error));
  if(detected===0||c.detected===0)return off('未找到信道');
  if(detected>1||c.detected>1)return off('同名信道冲突');
  if(!c.reported)return off('等待上报');
  return c.active?{kind:'on',label:'已激活',power:c.strength}:{kind:'idle',label:'未激活'};
}
export function indexDevices(host){
  const found=new Map();
  for(const d of host.devices||[])for(const binding of d.channels||[]){
    const key=fold(binding);
    if(!found.has(key))found.set(key,new Map());
    found.get(key).set(d.side,binding);
  }
  return found;
}
export function markOccupied(occupied,route){
  const key=fold(route.binding);
  if(!occupied.has(key))occupied.set(key,new Set());
  occupied.get(key).add(route.side||'');
}
export function* pendingBindings(found,occupied){
  for(const [key,sides] of found){
    const bound=occupied.get(key);
    if(bound?.has(''))continue;
    for(const [side,binding] of sides)if(!bound?.has(side))yield {side,binding};
  }
}
export function directory(snapshot,isOnline){
  const plane=snapshot.controlPlane,roots=[],byKey=new Map();
  const rank=a=>a.id==='public'?0:a.visibility==='public'?1:a.owner===snapshot.user?.name?2:3;
  const spaces=plane.channels.filter(a=>a.visibility!=='admin').sort((a,b)=>rank(a)-rank(b));
  // Project channels have their own sidebar route. They share the same
  // physical host / mapping tree and discovery rules as ordinary channels.
  spaces.push(...(plane.projectChannels||[]));
  const spaceIds=new Set(spaces.map(a=>a.id)),lookup=new Map(snapshot.channels.map(c=>[c.id,c]));
  const computers=new Map(snapshot.gateways.filter(h=>!h.revoked).map(h=>[h.id,h]));
  const physical=new Map(),routes=new Map();
  for(const h of computers.values())physical.set(h.id,{found:indexDevices(h),occupied:new Map()});
  function include(spaceId,c){
    for(const r of c.routes||[c]){
      if(!computers.has(r.gateway))continue;
      if(!routes.has(spaceId))routes.set(spaceId,new Map());
      const links=routes.get(spaceId);
      if(!links.has(r.gateway))links.set(r.gateway,new Map());
      links.get(r.gateway).set(r.id,{c,r});
    }
  }
  for(const c of lookup.values()){
    include(spaceIds.has(c.spaceId)?c.spaceId:shared,c);
    for(const r of c.routes||[c]){
      const occupied=physical.get(r.gateway)?.occupied;
      if(occupied)markOccupied(occupied,r);
    }
  }
  for(const m of [...plane.modules,...(plane.projectModules||[])]){
    if(!spaceIds.has(m.spaceId))continue;
    for(const link of m.config?.links||[]){
      const c=lookup.get(link.channel);
      if(c&&c.spaceId!==m.spaceId)include(m.spaceId,c);
    }
  }
  if(routes.has(shared))spaces.push({id:shared,name:'单独授权',visibility:'shared'});
  const add=node=>{byKey.set(node.key,node);return node;};
  for(const space of spaces){
    const sid=space.id,tree=add({key:pathKey(sid),level:0,space,sid,hosts:[],mapped:0,pending:0,active:0});
    roots.push(tree);
    for(const h of computers.values()){
      const hid=h.id,linked=routes.get(sid)?.get(hid);
      if(!linked&&(sid===shared||!space.ownerClassId||h.hostClassId!==space.ownerClassId))continue;
      const {found,occupied}=physical.get(hid);
      const pc=add({key:pathKey(sid,hid),parent:tree.key,level:1,sid,hid,space,h,online:isOnline(h),signals:[],mapped:0,pending:0,active:0});
      tree.hosts.push(pc);
      function register(c,binding,side,detected,route){
        const key=c?pathKey(sid,hid,route.id):pathKey(sid,hid,null,side,binding);
        const state=signalState(c?.routes?{...route,enabled:c.enabled}:c,h,pc.online,detected);
        const item=add({key,route,level:2,repeated:!c&&found.get(fold(binding))?.size>1,parent:pc.key,space,sid,hid,h,c,side,binding,state,alias:!!c&&c.spaceId!==sid&&sid!==shared});
        pc.signals.push(item);
        pc[c?'mapped':'pending']++;if(state.kind==='on')pc.active++;
      }
      for(const {c,r} of linked?.values()||[]){
        const matches=found.get(fold(r.binding));
        const count=r.side?Number(!!matches?.has(r.side)):matches?.size||0;
        const discovered=count===1?matches.keys().next().value:'';
        register(c,r.binding,r.side||discovered||r.bridge||'',h.scanned&&h.devices?count:undefined,r);
      }
      pc.canMap=!!(space.canEdit&&!h.revoked&&h.hostClassId===space.ownerClassId);
      if(pc.canMap)for(const {side,binding} of pendingBindings(found,occupied))register(null,binding,side,1);
      tree.mapped+=pc.mapped;tree.pending+=pc.pending;tree.active+=pc.active;
    }
  }
  return {roots,byKey};
}
export function searchTree(roots,term){
  const q=fold(term).trim();
  if(!q)return roots;
  const matches=(...list)=>list.some(s=>fold(s).includes(q));
  const output=[];
  for(const node of roots){
    const branchMatch=matches(node.space.name,node.space.owner);
    const hosts=[];
    for(const pc of node.hosts){
      const h=pc.h;
      if(branchMatch||matches(h.name,h.computer==null?'':'#'+h.computer,h.owner)){hosts.push(pc);continue;}
      const signals=pc.signals.filter(l=>matches(l.c?.name,l.binding,l.side,sideName(l.side),l.state.label));
      if(signals.length)hosts.push({...pc,signals});
    }
    if(branchMatch||hosts.length)output.push({...node,hosts});
  }
  return output;
}
