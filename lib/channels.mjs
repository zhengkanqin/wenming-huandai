import { all, get, put, remove, transaction, audit, oneOf, check, text, int, modes, color,
  controls, writable, channel, newId, dimensions, rights, spaceOf, spaceAccess, digest, db, mappingTypes, profileOf } from './core.mjs';
import {dialoguePayload} from '../public/dialogue.js';
import {indexDevices,markOccupied,pendingBindings} from '../public/directory.js';
import {recordReading,recordWrite,clearReadings,cleanReadings} from './channel-log.mjs';
import {byGateway,endpoint,endpoints,hostCache,project,reindex,resolveMapping,routeChoice,usableRoutes} from './routing.mjs';
import {resetTrend,sample,followTrends} from './series.mjs';
import {family,inventory,lockReason} from '../public/layout.js';
import { shapes,isEmptyGeometry } from '../public/geometry.js';
import {parseStockJson,validStockAmount} from '../public/afn-formats.js';
import { isAnalogType } from '../public/module-defs.js';

const leaseMs = 30000;
const connected = new Map();
const pending = c => c.status === 'leased' || c.status === 'pending';
const isWaiting="kind='command' AND json_extract(json,'$.status') IN ('pending','leased')";
db.exec("CREATE INDEX IF NOT EXISTS pending_commands ON records(id) WHERE "+isWaiting);
db.exec("CREATE INDEX IF NOT EXISTS recent_commands ON records(json_extract(json,'$.createdAt') DESC) WHERE kind='command'");
db.exec("CREATE UNIQUE INDEX IF NOT EXISTS command_requests ON records(json_extract(json,'$.actor'),json_extract(json,'$.requestId')) WHERE kind='command'");
const waiting=db.prepare("SELECT json FROM records WHERE "+isWaiting);
db.exec("CREATE INDEX IF NOT EXISTS waiting_by_channel ON records(json_extract(json,'$.channel')) WHERE "+isWaiting);
const channelQueue=db.prepare("SELECT json FROM records WHERE "+isWaiting+" AND json_extract(json,'$.channel')=?");
const pendingFor=(id,now=Date.now())=>expireCommands(now,channelQueue.all(id).map(r=>JSON.parse(r.json))).filter(pending);
const findRequest=db.prepare("SELECT json FROM records WHERE kind='command' AND json_extract(json,'$.actor')=? AND json_extract(json,'$.requestId')=?");
const recent=db.prepare("SELECT json FROM records WHERE kind='command' ORDER BY json_extract(json,'$.createdAt') DESC LIMIT 250");
export function recentCommands(name,visible=new Map(all('channel').filter(rights(name).see).map(c=>[c.id,c.logFrom||0]))){
  const list=[];
  for(const entry of recent.iterate()){
    const q=JSON.parse(entry.json);
    if(!visible.has(q.channel)||q.createdAt<visible.get(q.channel))continue;
    list.push(showCommand(q));if(list.length>=60)break;
  }
  return list;
}
const waitingCommands=()=>waiting.all().map(row=>JSON.parse(row.json));
function detach(c,deleted=false){
  for(const user of all('user')){
    const p=user.prefs;
    const prev=JSON.stringify(p);
    if(deleted||!c.enabled)p.favorites=p.favorites.filter(id=>id!==c.id);
    if(deleted||c.type!=='map')p.hiddenLayers=p.hiddenLayers.filter(id=>id!==c.id);
    if(deleted||!c.enabled||!writable(c,user.id))p.shortcuts=p.shortcuts.filter(v=>v.channel!==c.id);
    if(prev!==JSON.stringify(p))put('user',user);
  }
}
const age = (a,b) => a.createdAt - b.createdAt || a.order - b.order;
const blank = o => o != null && typeof o === 'object' && Object.keys(o).length === 0;
let order = 0;
function config(g){
  const hosts=hostCache(),detected=new Map(),now=Date.now();
  return byGateway(g).map(c=>{
    const live=(c.readMode||'live')==='live';
    // Keep a hot standby for live feeds. Demand mappings only fetch one copy
    // of the payload, while AFN still reports the current revision on all PCs.
    const read=live||!!c.refreshRequestedAt&&(!c.parent||routeChoice(c.parent,hosts,now,detected).id===c.id);
    return {id:c.id,name:c.binding,side:c.side,version:c.version,writable:c.access!=='read',
      type:c.type,mappingType:c.mappingType||'none',readMode:c.readMode||'live',read};
  });
}
export function validateValue(type, value) {
  if (type === 'boolean') {
    if ([false,0,'0','false','关闭','关'].includes(value)) return false;
    if ([true,1,'1','true','开启','开'].includes(value)) return true;
    check(false,'请输入开或关');
  }
  if (type === 'number') {
    check((typeof value === 'number' || (typeof value === 'string' && value.trim())) &&
      Number.isFinite(Number(value)) && Math.abs(Number(value)) <= Number.MAX_SAFE_INTEGER,'数值超出范围');
    return Number(value);
  }
  if (type === 'map' && value && typeof value === 'object') value = JSON.stringify(value);
  if (type === 'text' && typeof value === 'object' && value != null) value = JSON.stringify(value);
  if (type === 'text' && ['number','boolean'].includes(typeof value)) value = String(value);
  check(typeof value === 'string' && [...value].length <= 1024 && !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value),'信道值最长 1024 个字符');
  if (type === 'map') check(shapes(value).length||isEmptyGeometry(value),'地图值需要有效的坐标、折线或区域');
  return value;
}

function validStockValue(value){
  if(typeof value==='number')return Number.isSafeInteger(value)&&value>=0;
  if(typeof value==='string'){
    const raw=value.trim();
    if(/^(0|[1-9]\d*)$/.test(raw))return validStockAmount(raw);
    if(!raw.startsWith('{')&&!raw.startsWith('[')){
      const rows=raw.split(/[;\n]/).map(row=>row.trim()).filter(Boolean);
      return rows.length>0&&rows.length<=32&&rows.every(row=>{
        const parts=row.split(',');
      return !!parts[0]?.trim()&&validStockAmount(parts[1]?.trim()||'');
      });
    }
    try{value=parseStockJson(raw);}catch{return false;}
  }
  if(!value||typeof value!=='object'||Array.isArray(value))return false;
  if(Array.isArray(value.items)){
    return value.items.length<=32&&value.items.every(row=>{
      if(!row||typeof row!=='object'||Array.isArray(row))return false;
      const item=row.id??row.item??row.name,count=row.count??row.groups;
      return typeof item==='string'&&item.trim()&&['number','bigint'].includes(typeof count)&&validStockAmount(count);
    });
  }
  const metadata=new Set(['total','count','groups','truncated','format']);
  const entries=Object.entries(value).filter(([key])=>!metadata.has(key.trim().toLowerCase()));
  return entries.length<=32&&entries.every(([item,count])=>
    item.trim()&&['number','bigint'].includes(typeof count)&&validStockAmount(count));
}

// Mapping semantics are deliberately stricter than the underlying AFN value.
// A malformed mapped value is kept out of the server snapshot, while a `none`
// mapping remains a lightweight pass-through.
export function validateMappingValue(mappingType, value) {
  const kind=mappingType||'none';
  if(kind==='none')return value;
  if(kind==='stock'){
    check(validStockValue(value),'存量需要 AFN 支持的非负整数、存量 JSON、Map 或 item,count 简写');
    return value;
  }
  if(kind==='map'){
    const raw=typeof value==='string'?value:JSON.stringify(value);
    check(shapes(raw).length||isEmptyGeometry(raw),'地图值需要有效的坐标、折线或区域');
    return value;
  }
  if(kind==='array'){
    const raw=typeof value==='string'?value.trim():value;
    const list=Array.isArray(raw)?raw:(typeof raw==='number'?[raw]:typeof raw==='string'?(raw.startsWith('[')?(()=>{try{return JSON.parse(raw)}catch{return null}})():raw.split(/[,，]/).map(s=>s.trim())):null);
    check(Array.isArray(list)&&list.length>0&&list.length<=128&&list.every(v=>['number','string'].includes(typeof v)&&String(v).trim()&&Number.isFinite(Number(v))),'数组需要 1 到 128 个有限数字');
    return value;
  }
  if(kind==='dialogue'){
    const body=typeof value==='object'&&value!==null?JSON.stringify(value):String(value??'');
    text(body,1024);
    return value;
  }
  if(kind==='logistics'){
    const raw=typeof value==='string'?value.trim():'';
    if(typeof value==='string'&&!raw)return value;
    if(raw&&!raw.startsWith('{')&&!raw.startsWith('[')){
      // AFN resolves a bare item or saved group name using the attached
      // mailbox's defaults, so compact selectors and statements stay text.
      check([...raw].length<=1024,'物流语句最长 1024 个字符');
      return value;
    }
    const obj=raw?(()=>{try{return JSON.parse(raw)}catch{return null}})():value;
    check(obj&&typeof obj==='object'&&!Array.isArray(obj),'物流值需要 AFN 支持的订单 JSON 或简写');
    const fields=new Set(['name','item','items','count','address']);
    check(Object.keys(obj).every(key=>fields.has(key)),'物流 JSON 含有 AFN 不支持的字段');
    if(Object.hasOwn(obj,'name'))check(typeof obj.name==='string'&&obj.name.trim()&&[...obj.name].length<=48,'物资组名称无效');
    if(Object.hasOwn(obj,'item'))check(typeof obj.item==='string'&&obj.item.trim()&&[...obj.item].length<=256,'物品名称无效');
    check(!(Object.hasOwn(obj,'name')&&Object.hasOwn(obj,'item')),'物流 JSON 不能同时指定物资组和物品');
    if(Object.hasOwn(obj,'address'))check(typeof obj.address==='string'&&[...obj.address].length<=128,'物流地址无效');
    const countValid=count=>Number.isSafeInteger(count)&&count>0&&count<=1000000;
    if(Object.hasOwn(obj,'count'))check(countValid(obj.count),'物流数量必须是 1 到 1000000 的正整数');
    if(Object.hasOwn(obj,'items')){
      check(obj.name==null&&obj.item==null&&Array.isArray(obj.items)&&obj.items.length>0&&obj.items.length<=32,
        '物流清单需要 1 到 32 项，且不能同时指定物资组或物品');
      let total=0;
      for(const row of obj.items){
        check(row&&typeof row==='object'&&!Array.isArray(row)&&
          Object.keys(row).every(key=>['item','count','address'].includes(key))&&
          typeof row.item==='string'&&row.item.trim()&&[...row.item].length<=256&&
          (!Object.hasOwn(row,'count')||countValid(row.count))&&
          (!Object.hasOwn(row,'address')||typeof row.address==='string'&&[...row.address].length<=128),
          '物流物品或数量无效');
        total+=row.count??obj.count??0;
      }
      check(total===0||total<=4000000,'物流总数量超出 AFN 限制');
    }
    return value;
  }
  return value;
}

function saveRoutes(row,routes){
  // An explicit mapping edit waits for outstanding commands, so it is now
  // safe to discard retired endpoints and normalize a sole remaining route.
  routes=usableRoutes({routes});
  check(routes.length,'主机已移除，请刷新映射',409);
  let merged;
  if(routes.length>1){
    merged=project({...row,routes,routing:'parallel'},routeChoice({routes}));
  }else{
    merged=project(row,routes[0]);
    delete merged.routes;delete merged.activeRouteId;delete merged.routing;
  }
  reindex(merged);
  return put('channel',merged);
}
export function retire(row,into){
  // A rename into another mapping adopts the destination's ACL. Do not union
  // grants or migrate shortcuts whose payload might no longer be valid.
  if(into){
    const spaces=new Set();
    for(const m of all('module')){
      if(!m.config?.links?.some(l=>l.channel===row.id))continue;
      for(const l of m.config.links)if(l.channel===row.id)l.channel=into.id;
      m.channelIds=[...new Set(m.config.links.map(l=>l.channel))];
      if(m.channelId===row.id)m.channelId=into.id;
      put('module',m);spaces.add(m.spaceId);
    }
    for(const id of spaces){
      const s=get('channel_space',id);
      if(s){
        s.layoutVersion=(s.layoutVersion||1)+1;put('channel_space',s);
        if(s.projectId){
          const p=get('project',s.projectId);
          p.homeLayout.version=s.layoutVersion;put('project',p);
        }
      }
    }
    if(spaces.size)followTrends();
  }
  reindex({id:row.id});remove('channel',row.id);resetTrend(row.id);clearReadings(row.id);
  for(const grant of all('subscription'))if(grant.channelId===row.id)remove('subscription',grant.id);
  detach(row,true);
}
function member(id,gateway,binding,side,prior,keep){
  return keep&&prior?endpoint(prior,id):{id,gateway,binding,side,value:null,present:false,active:false,strength:0,updatedAt:0,reported:false};
}
const bindingLimit=64;
const validSide=side=>/^[a-zA-Z0-9_:.-]+$/.test(side);
const validBinding=name=>!/[\r\n\t]/.test(name)&&[...name].length<=16;

// One inventory snapshot, one permission lookup and one transaction for the
// entire computer. Only the server's last device scan can introduce routes.
export function mapHostChannels(user,gateway,spaceId){
  const space=get('channel_space',text(spaceId,120)),host=get('gateway',gateway),permission=rights(user);
  check(space&&permission.spaces.get(space.id)==='edit','没有编辑此频道的权限',403);
  check(host&&!host.revoked&&host.hostClassId===space.ownerClassId,'请选择本频道的可用主机',403);
  const named=new Map(),taken=[],occupied=new Map();
  for(const row of all('channel')){
    if(spaceOf(row)===space.id)named.set(row.name,row);
    for(const route of endpoints(row))if(route.gateway===gateway){
      taken.push(route);markOccupied(occupied,route);
    }
  }
  const skipped={invalid:0,restricted:0,busy:0,full:0};
  const batch={space,host,permission,taken,named,skipped};
  let created=0,joined=0;
  for(const {side,binding} of pendingBindings(indexDevices(host),occupied)){
    if(!validSide(side)||!validBinding(binding)){skipped.invalid++;continue;}
    if(taken.length>=bindingLimit){skipped.full++;continue;}
    const data={spaceId:space.id,gateway,side,binding,name:binding};
    const row=saveChannel(user,data,null,false,batch);
    if(!row)continue;
    if(named.has(binding))joined++;else created++;
    named.set(binding,row);taken.push(data);
  }
  return {created,joined,skipped};
}
export function editChannel(user,data,id,deleting=false){
  return saveChannel(user,data,id,deleting);
}
function saveChannel(user,data,id,deleting,batch){
  const prior=id&&get('channel',id),permission=batch?.permission??rights(user);
  const spaceId=prior?spaceOf(prior):data.spaceId||(data.visibility==='public'?'public':'private-'+user);
  const space=batch?.space??get('channel_space',spaceId);
  const configure=prior?permission.edit(prior):permission.spaces.get(spaceId)==='edit';
  const shared=prior&&!deleting&&permission.configure(prior);
  const canRoute=c=>permission.edit(c)&&(permission.share(c)||permission.spaces.get(spaceId)==='edit');
  check(space&&(!id||prior)&&(configure||shared),'没有配置这条信道的权限',403);
  const owner=prior?prior.owner:space.owner||null;
  const ensureIdle=key=>check(!pendingFor(key).length,'这条信道还有待执行指令，请先取消或等待回执',409);
  let physical=prior;
  if(prior){
    check(data.version===prior.version,'信道配置已更新，请刷新',409);
    ensureIdle(id);
    if(prior.routes){
      physical=data.routeId?prior.routes.find(r=>r.id===data.routeId):routeChoice(prior);
      check(physical,'并联的信道已改变，请刷新',409);
    }
    if(deleting){
      check(canRoute(prior),'未授权移除映射',403);
      if(prior.routes){
        check(data.routeId,'请选择要移除的并联信道',409);
        const others=usableRoutes(prior).filter(r=>r.id!==physical.id);
        if(!others.length){
          check(!get('gateway',physical.gateway)?.revoked,'主机已移除，请刷新映射',409);
          retire(prior);audit(user,'移除信道',prior.name,owner);
          return prior;
        }
        const result=saveRoutes({...prior,version:prior.version+1},others);
        audit(user,'移除并联信道',prior.name,owner);
        return result;
      }
      retire(prior);audit(user,'移除信道',prior.name,owner);
      return prior;
    }
    if(!configure){
      data={name:data.name??prior.name,remark:data.remark??prior.remark,unit:data.unit??prior.unit,color:data.color??prior.color};
    }else if(!canRoute(prior)){
      check((data.gateway??physical.gateway)===physical.gateway&&(data.side??physical.side)===physical.side&&
        (data.binding??physical.binding)===physical.binding,'未授权更改外设或主机',403);
      check((data.access??prior.access)===prior.access&&data.writers==null,'未授权更改访问权限',403);
    }
  }
  const gateway=data.gateway??physical?.gateway??space.ownerClassId;
  const host=batch?.host??get('gateway',gateway);
  const name=text(data.name??prior?.name,40);
  const binding=text(data.binding??physical?.binding??name,16);
  check(validBinding(binding),'桥接器信道名需要单行文本');
  const side=text(data.side??physical?.side??'',80,true);
  check(!side||validSide(side),'外设名无效');
  const moved=!prior||physical.gateway!==gateway||physical.binding!==binding||physical.side!==side;
  check(host&&host.hostClassId===space.ownerClassId&&!host.revoked,'请选择本频道的可用主机',403);
  const rows=batch?null:all('channel');
  const taken=batch?.taken??rows.flatMap(c=>endpoints(c).filter(r=>c.id!==id||r.id!==physical.id)).filter(r=>r.gateway===gateway);
  check(taken.length<bindingLimit,'每台主机最多配置 64 条信道');
  check(!taken.some(r=>r.binding.toLowerCase()===binding.toLowerCase()&&(!r.side||!side||r.side===side)),'此桥接器信道已绑定');
  const match=batch?batch.named.get(name):rows.find(c=>c.id!==id&&spaceOf(c)===spaceId&&c.name===name);
  if(data.joinId!=null||data.routing==='parallel'&&!prior?.routes){
    check(match&&(!data.joinId||match.id===data.joinId)&&(data.joinVersion==null||data.joinVersion===match.version),'并联目标已改变，请刷新',409);
  }
  if(match){
    check(data.routing!=='single','同名映射刚刚建立，请刷新并确认并联',409);
    check(!prior?.routes,'请先移除并联成员，再加入另一个映射',409);
    if(batch){
      if(!canRoute(match)){batch.skipped.restricted++;return null;}
      if(pendingFor(match.id).length){batch.skipped.busy++;return null;}
    }else{
      check(canRoute(match)&&(!prior||canRoute(prior)),'未授权合并映射',403);
      ensureIdle(match.id);
    }
    // Never trust client-provided policy on a join, including writable/ACL.
    const path=member(newId('route'),gateway,binding,side,physical,!moved&&prior?.type===match.type&&prior?.mappingType===match.mappingType);
    if(prior)retire(prior,match);
    const result=saveRoutes({...match,version:match.version+1},[...(match.routes||[endpoint(match)]),path]);
    audit(user,'加入并联信道',name,match.owner);
    return result;
  }
  const format=oneOf(data.type??prior?.type??'text',modes,'信道类型');
  const mappingType=oneOf(data.mappingType??prior?.mappingType??(format==='map'?'map':'none'),mappingTypes,'映射类型');
  const type=mappingType==='map'?'map':mappingType==='none'&&format!=='map'?format:'text';
  const remark=text(data.remark??prior?.remark??'',240,true);
  const readMode=mappingType==='dialogue'?'live':oneOf(data.readMode??prior?.readMode??'live',['live','demand'],'读取策略');
  const access=oneOf(data.access??prior?.access??'members',['read','members','selected']);
  const defaultAction=oneOf(data.defaultAction??prior?.defaultAction??'write',['write','signal','pulse'],'默认操作');
  check(data.writers==null||Array.isArray(data.writers),'发送成员格式不正确');
  const writers=space.visibility==='public'&&access==='selected'?all('user').map(u=>u.id).filter(u=>(data.writers??prior?.writers??[]).includes(u)):[];
  const retype=prior&&(prior.type!==type||prior.mappingType!==mappingType);
  const reset=!prior||retype||moved&&!prior.routes;
  const result=channel(id||newId(owner?'member':'public'),name,type,null,access,owner,{
    ...(reset?{}:prior),name,binding,side,type,access,writers,defaultAction,gateway,spaceId,
    enabled:data.enabled==null?prior?.enabled!==false:data.enabled!==false,unit:text(data.unit??prior?.unit??'',10,true),mappingType,remark,readMode,
    refreshRequestedAt:!reset&&data.enabled!==false&&readMode==='demand'&&prior.refreshRequestedAt||0,
    readCompletedAt:reset?0:prior.readCompletedAt||0,
    color:color(data.color??prior?.color??'#258274'),dimension:oneOf(data.dimension??prior?.dimension??'overworld',dimensions),
    version:(prior?.version||0)+1,createdAt:prior?.createdAt||Date.now()
  });
  if(reset&&prior){
    clearReadings(result.id);result.logFrom=Date.now();
  }
  if(reset||!result.enabled)resetTrend(result.id);
  if(prior)detach(result,reset);
  audit(user,prior?'更新信道':'新增信道',name,owner);
  if(!prior?.routes)return put('channel',result);
  const routes=prior.routes.map(r=>r.id===physical.id?member(r.id,gateway,binding,side,r,!moved&&!retype):
    member(r.id,r.gateway,r.binding,r.side,r,!retype));
  return saveRoutes(result,routes);
}

export function requestChannelRefresh(user,id,access=rights(user)){
  const row=get('channel',id);check(row&&access.see(row),'找不到这条信道',404);
  check(row.enabled&&usableRoutes(row).length,'映射不可用',409);
  if(row.readMode==='demand'&&!row.refreshRequestedAt){
    row.refreshRequestedAt=Date.now();put('channel',row);
  }
  return {requested:!!row.refreshRequestedAt};
}

// Delivery IDs are standard cmd-UUIDs so the CCT journal can deduplicate a
// retry independently for each peripheral, even on the same computer.
db.exec(`CREATE TABLE IF NOT EXISTS command_routes(child TEXT PRIMARY KEY,parent TEXT NOT NULL) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS deliveries_by_parent ON command_routes(parent);
  CREATE TABLE IF NOT EXISTS command_hosts(gateway TEXT,parent TEXT,PRIMARY KEY(gateway,parent)) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS waiting_by_gateway ON records(json_extract(json,'$.gateway')) WHERE ${isWaiting};
  CREATE INDEX IF NOT EXISTS waiting_by_parent ON command_hosts(parent);`);
const indexDelivery=db.prepare('INSERT INTO command_routes(child,parent) VALUES(?,?)');
const findDelivery=db.prepare('SELECT parent FROM command_routes WHERE child=?');
const forgetDeliveries=db.prepare('DELETE FROM command_routes WHERE parent=?');
const forgetHosts=db.prepare('DELETE FROM command_hosts WHERE parent=?');
const forgetHost=db.prepare('DELETE FROM command_hosts WHERE gateway=? AND parent=?');
const indexHost=db.prepare('INSERT OR IGNORE INTO command_hosts(gateway,parent) VALUES(?,?)');
const forGateway=db.prepare(`
  SELECT json FROM records WHERE ${isWaiting} AND json_extract(json,'$.gateway')=? AND json_type(json,'$.deliveries') IS NULL
  UNION ALL
  SELECT json FROM records WHERE kind='command' AND id IN (SELECT parent FROM command_hosts WHERE gateway=?) AND json_extract(json,'$.status') IN ('pending','leased')
`);
const queuedFor=g=>forGateway.all(g,g).map(r=>JSON.parse(r.json));
function aggregate(q,now){
  if(!q.deliveries)return;
  const list=q.deliveries;
  q.attempts=list.reduce((n,d)=>n+d.attempts,0);
  q.delivered=list.filter(d=>d.status==='acked').length;
  if(list.some(pending)){
    q.status=q.attempts?'leased':'pending';
    return;
  }
  q.finishedAt=now;
  forgetHosts.run(q.id);
  const same=list.every(d=>d.status===list[0].status);
  q.status=same?list[0].status:q.delivered?'partial':list.some(d=>d.status==='unknown')?'unknown':'failed';
  q.error=q.status==='acked'?'':'已送达 '+q.delivered+' / '+list.length+'，'+(list.find(d=>d.error)?.error||'存在未执行的目标');
}
// A revoked gateway will never poll again. Finish only its own deliveries;
// the remaining computers still receive their original command.
export function retireGateway(id,now=Date.now()){
  connected.delete(id);
  for(const q of queuedFor(id)){
    let touched=false;
    for(const d of q.deliveries||[q]){
      if(!pending(d)||d.gateway!==id)continue;
      d.status=d.attempts?'unknown':'failed';
      d.error=d.attempts?'主机作废前已领取，结果待核实':'主机已作废';
      d.finishedAt=now;touched=true;
    }
    if(touched){aggregate(q,now);if(q.deliveries)forgetHost.run(id,q.id);put('command',q)}
  }
}
export function expireCommands(now=Date.now(),commands=waitingCommands()){
  for(const q of commands){
    let changed=false;
    for(const d of q.deliveries||[q]){
      if(!pending(d))continue;
      if(now>=q.expiresAt||d.status==='leased'&&d.attempts>=3&&d.leaseUntil<=now){
        d.status=d.attempts?'unknown':'expired';
        d.error=d.attempts?'未收到回执，请先核实游戏状态':'网关未在有效期内取走命令';
        d.finishedAt=now;changed=true;
      }
    }
    if(!changed)continue;
    aggregate(q,now);put('command',q);
    audit(q.actor,q.status==='partial'?'部分送达':q.attempts?'回执超时':'命令过期',q.name,q.owner);
  }
  return commands;
}
export function cleanHistory(now=Date.now()) {
  cleanReadings(now);
  const expired=expireCommands(now).filter(c=>!pending(c));
  const records = all('command').filter(c=>!pending(c)).sort(age).reverse();
  for (const [i,c] of records.entries()) if (i >= 1000 || now - c.createdAt > 7*86400000) {if(c.deliveries)forgetDeliveries.run(c.id);remove('command',c.id);}
  return expired;
}
export function queue(user, data, action) {
  const hosts=hostCache();
  const row = resolveMapping(get('channel',data.id),hosts);
  check(row && row.enabled && writable(row,user),'没有向此信道发送的权限',403);
  if (data.version != null) check(row.version===data.version,'信道配置已改变，重新确认后再发送',409);
  const requestId = text(data.requestId,80);
  const now = Date.now();
  const alias = data.shortcut == null ? null : text(data.shortcut,32);
  const signature = digest(JSON.stringify([action,data.id,data.value,data.strength,data.ticks,data.expectedRevision,data.version,data.expectedRoute,...(alias?[alias]:[])]));
  const seen=findRequest.get(user,requestId);
  const old=seen && JSON.parse(seen.json);
  if (old) { check(old.signature === signature,'同一请求号不可用于不同指令',409); return old; }
  const currentHost=hosts.get(row.gateway);
  check(currentHost&&!currentHost.revoked,'主机已作废',409);
  if(data.expectedRoute!=null)check(data.expectedRoute===row.activeRouteId,'读取来源已切换，请确认最新值',409);
  const checked=data.moduleId?checkModuleAction(user,data,row,action):null;
  const commands=pendingFor(row.id,now);
  // Queue capacity belongs to a physical destination. A disconnected
  // receiver must not consume the allocation of a working controller.
  const depth=new Map();
  if(row.routes){
    for(const q of commands)for(const d of q.deliveries)if(pending(d))depth.set(d.channel,(depth.get(d.channel)||0)+1);
  }else check(commands.length<8,'这条信道等待执行的命令过多',429);
  const cmd = {
    id:newId('cmd'), name:row.name, channel:row.id, binding:row.binding, side:row.side,
    owner:row.owner, gateway:row.gateway, version:row.version, actor:user, kind:'channel.'+action, requestId,
    signature, status:'pending', attempts:0, createdAt:now, order:++order, expiresAt:now+(action==='pulse' ? 60000:300000)
  };
  if (action === 'write') {
    cmd.value = validateMappingValue(row.mappingType,validateValue(row.type,checked?.value??data.value));
    if (data.expectedRevision != null) {
      check(row.revision === data.expectedRevision,'游戏信道值已变化，请重新打开后确认',409);
      cmd.expectedRevision = int(data.expectedRevision,0,Number.MAX_SAFE_INTEGER);
    }
  }
  if(checked?.ticks){cmd.ticks=checked.ticks;cmd.expiresAt=now+60000;}
  if (action === 'pulse') cmd.ticks = int(data.ticks,1,1200,'脉冲时间');
  if (action !== 'write' || data.strength != null) cmd.strength = int(data.strength,action==='pulse'?1:0,15,'强度');
  // The queue entry and an optional shortcut share the same request ID and transaction.
  if (alias) {
    const u=get('user',user);
    check(u.prefs.shortcuts.length < 20,'最多创建 20 个快捷操作');
    u.prefs.shortcuts.push({name:alias,action,channel:row.id,value:cmd.value,strength:cmd.strength,ticks:cmd.ticks});
    put('user',u);
  }
  if(row.routes){
    cmd.deliveries=usableRoutes(row,hosts).map(r=>{
      const id=newId('cmd'),{gateway,binding,side}=r;
      indexDelivery.run(id,cmd.id);
      // A revision from one AFN bridge cannot guard a different one.
      const expectedRevision=action==='write'&&cmd.expectedRevision!=null?
        (r.id===row.activeRouteId?cmd.expectedRevision:r.observedRevision??r.revision):undefined;
      const delivery={id,gateway,binding,side,channel:r.id,expectedRevision,attempts:0,status:'pending'};
      if(depth.get(r.id)>=8)Object.assign(delivery,{status:'failed',error:'此路待执行队列已满',finishedAt:now});
      else indexHost.run(gateway,cmd.id);
      return delivery;
    });
    check(cmd.deliveries.some(pending),'所有可用信道的待执行队列均已满',429);
    aggregate(cmd,now);
  }
  put('command',cmd);recordWrite(cmd);
  audit(user,'提交'+({write:'写入',pulse:'脉冲',signal:'信号'})[action],row.name,row.owner);
  return cmd;
}
function checkModuleAction(user,data,row,action){
  const m=get('module',data.moduleId);
  const space=m&&get('channel_space',m.spaceId);
  check(spaceAccess(space,user),'没有此频道权限',403);
  check((space.layoutVersion||1)===data.layoutVersion,'频道排布已改变，请刷新',409);
  const l=m.config.links[data.linkIndex];
  check(l?.channel===row.id,'模块绑定已改变',409);
  const cache=hostCache();
  const sources=new Map(m.channelIds.map(id=>[id,resolveMapping(get('channel',id),cache)]));
  const hosts=new Map([...sources.values()].filter(Boolean).map(c=>[c.gateway,get('gateway',c.gateway)]));
  check(!lockReason(m,sources,hosts,all('map')),'模块已锁定',409);
  const kind=family(m.type);
  if(kind==='button'){
    if(l.action==='toggle'){
      const write=row.type==='boolean',on=write?!!row.value:!!row.active;
      check(action===(write?'write':'signal')&&data.strength===(on?0:l.strength)&&(!write||data.value===!on),'开关状态已变化，请再试一次',409);
      return;
    }
    check(action===l.action&&data.strength===l.strength&&(action!=='pulse'||data.ticks===l.ticks)&&
      (action!=='write'||validateValue(row.type,l.value)===validateValue(row.type,data.value)),'按钮配置已改变',409);
  }else if(isAnalogType(m.type)){
    check(action==='signal'&&Number.isInteger(data.strength)&&data.strength>=0&&data.strength<=15&&data.value===undefined&&data.ticks===undefined,'模拟拉杆的激活强度须为 0 到 15 的整数');
  }else if(kind==='switch'){
    const on=action==='write'?!!row.value:!!row.active;
    check(action===l.action&&data.strength===(on?0:l.strength)&&(action!=='write'||data.value===!on),'开关状态已变化，请再试一次',409);
  }else{
    check(['map','text','gauge','dialogue','logistics'].includes(kind)&&action==='write'&&l.field==='value'&&!l.path,'此模块只读',403);
    const strength=(l.setPower??m.type==='map')?l.strength:undefined;
    check(data.strength===strength,'写入强度已改变',409);
    if(kind==='dialogue'){
      let body=data.value;
      if(typeof body==='string')try{body=JSON.parse(body);}catch{body=null;}
      check(typeof body?.message==='string'&&body.message.trim(),'请填写对话消息');
      // Only the message is user input. Derive the sender from the saved module.
      return {value:dialoguePayload(m.config,user,profileOf,body.message),ticks:l.setPower?l.ticks:undefined};
    }
    if(l.setPower&&kind==='logistics')return {ticks:l.ticks};
  }
}
export function cancel(user,id) {
  const q = get('command',id);
  const c=q&&get('channel',q.channel);
  check(c&&rights(user).see(c)&&(q.actor===user||controls(c,user)),'找不到这条命令',404);
  check(q.status === 'pending' && !q.attempts,'命令已取走，不能撤回',409);
  q.status = 'cancelled';
  if(q.deliveries)forgetHosts.run(q.id);
  q.finishedAt = Date.now();
  for(const d of q.deliveries||[])if(pending(d))Object.assign(d,{status:q.status,finishedAt:q.finishedAt});
  audit(user,'撤回命令',q.name,q.owner);
  return put('command',q);
}
export function showCommand(c) {
  const {lease,signature,requestId,...view} = c;
  if(c.deliveries)view.deliveries=c.deliveries.map(({lease,leaseUntil,expectedRevision,...d})=>d);
  return view;
}
function poll(g,now) {
  const commands=expireCommands(now,queuedFor(g)).filter(q=>pending(q)&&(q.deliveries||[q]).some(d=>d.gateway===g&&pending(d))).sort(age);
  const used=new Set(),out=[];
  for(const q of commands){
    let authorised,targets,changed=false;
    for(const d of q.deliveries||[q]){
      if(d.gateway!==g||!pending(d)||used.has(d.channel))continue;
      used.add(d.channel);
      if(d.status==='leased'&&now<d.leaseUntil)continue;
      if(authorised===undefined){
        const c=get('channel',q.channel);
        authorised=!!c?.enabled&&c.version===q.version&&writable(c,q.actor);
        targets=new Map((c?endpoints(c):[]).filter(r=>r.gateway===g).map(r=>[r.id,r]));
      }
      const target=targets.get(d.channel);
      if(!authorised||!target||target.binding!==d.binding||target.side!==d.side){
        changed=true;Object.assign(d,{status:'cancelled',error:'映射或权限已改变',finishedAt:now});continue
      }
      if(q.deliveries&&q.expectedRevision!=null&&d.expectedRevision==null){
        // Never turn a guarded write into an unconditional write just because
        // a freshly added standby has not reported its AFN revision yet.
        const revision=target.observedRevision??target.revision;
        if(revision==null)continue;
        d.expectedRevision=revision;
      }
      changed=true;d.status='leased';d.lease=newId('lease');d.attempts++;d.leaseUntil=now+leaseMs;
      const {id,channel,binding,side,lease,expectedRevision}=d;
      const {kind,value,ticks,strength,version}=q;
      const operation=kind==='channel.write'&&ticks?'channel.dispatch':kind;
      out.push({id,channel,binding,side,kind:operation,value,ticks,strength,lease,expectedRevision,version});
      if(out.length===8)break;
    }
    if(changed){aggregate(q,now);put('command',q)}
    if(out.length===8)break;
  }
  return out;
}
function ack(g,data,now){
  const id=text(data.id,80);
  const q=get('command',findDelivery.get(id)?.parent||id);
  const d=q?.deliveries?q.deliveries.find(item=>item.id===id):q;
  check(d&&d.gateway===g,'命令不存在',404);
  check(typeof data.lease==='string'&&d.lease===data.lease,'回执已过期',409);
  if(!pending(d))return {acknowledged:true,status:d.status,duplicate:true};
  check(d.status==='leased'&&typeof data.ok==='boolean','回执格式不正确');
  d.status=data.ok?'acked':data.uncertain?'unknown':'failed';
  d.error=data.ok?'':text(data.error||'游戏拒绝执行',240);
  d.finishedAt=now;
  aggregate(q,now);put('command',q);
  if(q.deliveries&&!q.deliveries.some(row=>row.gateway===g&&pending(row)))forgetHost.run(g,q.id);
  audit(q.actor,data.ok?'网关已执行':data.uncertain?'执行结果待核实':'网关执行失败',q.name,q.owner);
  return {acknowledged:true,status:d.status};
}

function acceptSnapshot(g,body,now) {
  const rows = new Map(byGateway(g.id).map(c => [c.id,c]));
  const groups=new Map();
  const inputs = blank(body.channels) ? [] : body.channels;
  check(Array.isArray(inputs) && inputs.length <= 64, '信道列表无效');
  let changed = false, accepted = 0, ignored = 0;
  for (const input of inputs) {
    const row = rows.get(input?.id);
    if (!row || row.version !== input.version || input.name !== row.binding || (row.side && input.side !== row.side)) {ignored++;continue;}
    rows.delete(row.id);
    let patch;
    try {
      const error = input.error ? text(input.error,180) : '';
      patch = {error,bridge:text(input.side || '',80,true)};
      if (!error) {
        check(input.deferred===true||typeof input.present === 'boolean','缺少值状态');
        const strength = int(input.strength,0,15,'强度');
        const revision = int(input.revision || 0,0,Number.MAX_SAFE_INTEGER,'版本');
        if(row.parent)patch.observedRevision=revision;
        if(row.readMode==='demand'&&(!row.refreshRequestedAt||input.deferred===true)){
          patch = {...patch,present:row.present,value:row.value,strength,active:input.active===true,receiving:input.receiving===true,revision:row.revision,reported:true,deferred:true};
        }else{
          const value = input.present ? validateMappingValue(row.mappingType,validateValue(row.type,input.value)) : null;
          patch = {...patch,present:input.present,value,strength,active:input.active===true,receiving:input.receiving===true,revision,reported:true,deferred:false};
        }
      }
      accepted++;
    } catch (err) {
      if(!err.status)throw err;
      patch={error:String(err.message).slice(0,120)};
      ignored++;
    }
    if(row.parent){
      const root=row.parent;
      if(!groups.has(root.id))groups.set(root.id,{root,dirty:false,reads:new Set()});
      const group=groups.get(root.id);
      const target=root.routes.find(r=>r.id===row.id);
      if(root.refreshRequestedAt&&input.deferred!==true){
        group.reads.add(row.id);
        if(!patch.error)patch.readCompletedAt=now;
      }
      if(Object.entries(patch).some(([k,v])=>target[k]!==v)){
        Object.assign(target,patch,{updatedAt:now});group.dirty=true;
      }
      continue;
    }
    // A heartbeat alone must not dirty SQLite or broadcast a new snapshot.
    if(row.refreshRequestedAt&&input.deferred!==true){
      patch.refreshRequestedAt=0;
      if(!patch.error)patch.readCompletedAt=now;
    }
    recordReading(row,patch,now);
    sample({...row,...patch},now);
    if (Object.entries(patch).some(([key,v])=>row[key]!==v)) {
      put('channel',{...row,...patch,updatedAt:now});
      changed = true;
    }
  }
  if (Array.isArray(body.devices) && body.devices.length<=16) {
    const devices = body.devices.map(d=>({
      side:text(d.side,80), channels:Array.isArray(d.channels)?d.channels.slice(0,128).map(name=>text(name,64)):[]
    }));
    if (!g.scanned || JSON.stringify(g.devices) !== JSON.stringify(devices)) {
      g.devices=devices;g.scanned=true;changed=true;
    }
  }
  if (Number.isInteger(body.computer)) {
    changed ||= g.computer !== body.computer;
    g.computer = int(body.computer,0,2147483647,'电脑编号');
  }
  if(groups.size){
    const hosts=hostCache({...g,seen:now}),detected=new Map();
    for(const {root,dirty,reads} of groups.values()){
      const selected=routeChoice(root,hosts,now,detected);
      const next=project(root,selected);
      if(reads.has(selected.id))next.refreshRequestedAt=0;
      const switched=root.activeRouteId!==selected.id;
      if(switched||dirty||next.refreshRequestedAt!==root.refreshRequestedAt){
        recordReading(root,next,now);
        put('channel',next);changed=true;
      }
      // Standby snapshots never add duplicate samples to the logical series.
      if(selected.gateway===g||switched)sample(next,now);
    }
  }
  return {changed,accepted,ignored};
}
export function gatewayCall(id,method,action,data) {
  const g = get('gateway',id), now = Date.now();
  check(g,'网关无效',401);
  check(!g.revoked,'主机已被作废',403);
  check(!data.gateway || data.gateway === id,'网关编号与令牌不符',403);
  if (method === 'GET' && action === 'config') return {gateway:id,channels:config(id)};
  const active=connected.get(id);
  if (action!=='ack' && active && now<active.until)
    check(data.instance===active.instance,'其他电脑正在使用此网关',409);
  if (data.instance!=null) check(typeof data.instance==='string'&&/^[\w-]{1,80}$/.test(data.instance),'网关实例编号无效');
  const result=transaction(()=>{
    let changed = !g.seen || now-g.seen > 15000;
    const output = {gateway:id};
    if (method === 'POST' && (action === 'snapshot' || action === 'sync')) {
      const snap = acceptSnapshot(g,data,now);
      changed ||= snap.changed;
      output.accepted = snap.accepted;output.ignored = snap.ignored;
    } else if (method === 'POST' && action === 'ack') {
      Object.assign(output,ack(id,data,now));
      changed ||= !output.duplicate;
    } else check(action === 'poll' && method === 'GET','网关接口不存在',404);
    if (changed || now-g.seen >= 6000) {g.seen=now;put('gateway',g);}
    if (action === 'poll' || action === 'sync') {
      output.commands = poll(id,now);changed ||= !!output.commands.length;
      if (action === 'sync') output.channels = config(id);
    }
    return {...output,changed};
  });
  if(action==='sync'&&data.instance)connected.set(id,{instance:data.instance,until:now+12000});
  return result;
}
