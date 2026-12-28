import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {root,all,get,put,remove,check,text,oneOf,newId,randomToken,admin,administrator,gid,audit,keyStore,spaceOf,rights,transaction,hashPassword,userNames,live,digest,profileOf} from './core.mjs';
import {gameIdPattern,gameUUIDPattern} from '../public/dialogue.js';
import {saveSingle,viewModules} from './boards.mjs';
import {mappingView,usableRoutes} from './routing.mjs';
import {purgeSpace} from './space-cleanup.mjs';
import {storeCover} from './channel-covers.mjs';

const manager=user=>user===administrator;
const hostPublic=h=>h.hostClassId===gid();
const owns=(h,user)=>manager(user)||h.owner===user||hostPublic(h)&&(
  admin(user)||!h.owner&&!h.virtual&&(!h.originSpaceId||h.originSpaceId==='public')
);
const clean=({token,...data})=>data;
// The default class stays bound to the account. Extra classes belong to a single space.
const dedicated=s=>s.ownerClassId?.startsWith('class-');
function hostClass(s){
  const id=s.ownerClassId;
  const owner=id===gid()?null:s.owner;
  const hostClassName=dedicated(s)?s.name+' 主机类':owner?owner+' 主机类':'公共主机类';
  return {id,hostClassId:id,owner,hostClassName,kind:owner?'private':'public',hostCount:0};
}
const canAddHost=(space,user)=>!!space.ownerClassId&&(
  manager(user)||space.owner===user||space.id==='public'||!space.projectId&&space.ownerClassId===gid(user)
);
export function hostInstall(user,id){
  const h=get('gateway',id);check(h&&owns(h,user),'没有管理此主机的权限',403);
  check(!h.virtual,'本地模拟主机没有安装脚本',400);
  check(!h.revoked,'主机已作废',403);
  const endpoint=process.env.POCKET_ENDPOINT||process.env.GATEWAY_ORIGIN||process.env.PUBLIC_ORIGIN||'http://127.0.0.1:'+(Number(process.env.PORT)||31021);
  const config={gateway:h.id,token:keyStore()[id],endpoint:endpoint.replace(/\/$/,''),interval:2,sides:[]};
  const files={'pocket.json':JSON.stringify(config,null,2),'afn_gateway.lua':readFileSync(join(root,'cct','afn_gateway.lua'),'utf8'),'startup.lua':'dofile("/afn_gateway.lua")\n'};
  const chunks=Object.entries(files).map(([name,body])=>'['+JSON.stringify('/'+name)+']='+JSON.stringify(body)).join(',\n');
  // The download contains this host's credential. Do not include it in any list response.
  const installer='-- Wenming Huandai / '+h.id+'\n'+
    '-- 一台 CCT 电脑使用一份脚本。请勿转发或在不同电脑上重复安装。\n'+
    '-- 电脑紧贴 AFN 桥接器，推荐使用动力加载器持续加载两者所在的区块。\n'+
    '-- 在 CCT 电脑运行 import，将原文件拖入游戏窗口，保留文件名。\n'+
    '-- 输入 install- 后按 Tab 补全，回车运行 install-'+h.id+'.lua，成功后运行 reboot。\n'+
    '-- 看到 Online 后，回到主机管理点击「一键映射」，同频道同名信道自动并联。\n'+
    'local files={\n'+chunks+'\n}\n'+
    'for name in pairs(files) do if fs.exists(name) then printError("File already exists: "..name) return end end\n'+
    'for name,body in pairs(files) do local f=assert(fs.open(name,"wb")) f.write(body) f.close() end\n'+
    'print("Installed. Reboot to start.")\n';
  return {gateway:h.id,files,installer};
}
export function controlSnapshot(user,access=rights(user),rows,maps=all('map'),gateways=new Map(all('gateway').map(h=>[h.id,h]))){
  const stored=all('channel');
  rows??=stored.filter(access.see).map(c=>mappingView(c,gateways)).filter(Boolean);
  const hostIds=new Set(rows.flatMap(c=>(c.routes||[c]).map(r=>r.gateway)));
  const allSpaces=all('channel_space');
  const spaces=allSpaces.filter(s=>!s.projectId);
  const projectSpaces=allSpaces.filter(s=>s.projectId);
  const channels=spaces.filter(s=>access.spaces.get(s.id)).map(s=>({...s,layoutVersion:s.layoutVersion||1,
    canEdit:access.spaces.get(s.id)==='edit',canAddHost:canAddHost(s,user),canShare:manager(user)||s.id==='public'||!!s.owner&&s.owner===user,
    canManage:manager(user)||s.owner===user||s.id==='public'}));
  const projectChannels=projectSpaces.filter(s=>access.spaces.get(s.id)).map(s=>({...s,layoutVersion:s.layoutVersion||1,
    project:true,canEdit:manager(user)||s.owner===user,canAddHost:canAddHost(s,user),canShare:false,canManage:manager(user)||s.owner===user}));
  const granted=new Set([...channels,...projectChannels].filter(s=>s.canEdit).map(s=>s.ownerClassId));
  // A computer can serve several spaces. A binding hidden from this viewer
  // must not reappear in a different space as a newly discovered endpoint.
  const visibleIds=new Set(rows.map(c=>c.id)),hidden=new Map();
  const unbound=[];
  for(const c of stored){
    if(visibleIds.has(c.id))continue;
    // Keep only policy for an explicit same-name replacement. Dormant
    // bindings, device IDs and values are not selectable signal sources.
    if(access.edit(c)&&(access.share(c)||access.spaces.get(spaceOf(c))==='edit')&&!usableRoutes(c,gateways).length){
      const {id,name,version,remark,mappingType,readMode,dimension,enabled,access:mode,writers}=c;
      unbound.push({id,name,version,remark,mappingType,readMode,dimension,enabled,access:mode,writers,spaceId:spaceOf(c)});
      continue;
    }
    for(const r of c.routes||[c]){
      if(!hidden.has(r.gateway))hidden.set(r.gateway,[]);
      hidden.get(r.gateway).push(r);
    }
  }
  const classes=new Map(),hosts=[];
  for(const s of [...channels,...projectChannels])if(s.ownerClassId&&!classes.has(s.ownerClassId))classes.set(s.ownerClassId,hostClass(s));
  for(const h of gateways.values()){
    if(h.revoked)continue;
    const canManage=owns(h,user),visible=canManage||hostPublic(h)||granted.has(h.hostClassId)||hostIds.has(h.id);
    if(!visible)continue;
    const safe={...clean(h),canManage};
    if(h.virtual&&!live)safe.seen=Date.now();
    if(!canManage&&!granted.has(h.hostClassId))delete safe.devices;
    else if(hidden.has(h.id)){
      const unavailable=hidden.get(h.id);
      safe.devices=h.devices.map(d=>({...d,channels:d.channels.filter(binding=>
        !unavailable.some(c=>(!c.side||c.side===d.side)&&c.binding.toLowerCase()===binding.toLowerCase()))}));
    }
    safe.name=h.name||(h.computer!=null?'电脑 #'+h.computer:h.hostClassName||h.id);
    hosts.push(safe);
    const id=h.hostClassId||h.id;
    if(!classes.has(id))classes.set(id,{id,hostClassId:id,hostClassName:h.hostClassName||(h.owner?h.owner+' 主机类':'公共主机类'),owner:h.owner||null,kind:h.kind,hostCount:0});
    safe.hostClassName=classes.get(id).hostClassName;
    classes.get(id).hostCount++;
  }
  hosts.sort((a,b)=>Number(!hostPublic(a))-Number(!hostPublic(b))||(a.computer??Infinity)-(b.computer??Infinity));
  const mine=new Set([...channels,...projectChannels].filter(c=>c.canShare).map(c=>c.id));
  const shared=new Set(rows.filter(access.share).map(c=>c.id));
  // Legacy seed subscriptions describe implicit public or owner membership.
  // Exclude them from the editable grant list, keeping old records untouched.
  const owners=new Map([...channels,...rows].map(o=>[o.id,o.owner]));
  const publicSignals=new Set(rows.filter(c=>spaceOf(c)==='public').map(c=>c.id));
  return {hostClasses:[...classes.values()],hosts,channels,projectChannels,unbound,
    subscriptions:all('subscription').filter(s=>s.status==='active'&&s.spaceId!=='public'&&!publicSignals.has(s.channelId)&&s.user&&s.user!==administrator&&s.user!==owners.get(s.spaceId||s.channelId)&&
      (manager(user)||s.user===user||mine.has(s.spaceId)||shared.has(s.channelId))),
    modules:viewModules(channels,rows,hosts,maps),
    projectModules:viewModules(projectChannels,rows,hosts,maps),
    mappings:rows.map(c=>({id:c.id,spaceId:spaceOf(c),name:c.name,binding:c.binding,gateway:c.gateway,enabled:c.enabled}))};
}
export function adminHost(user,method,id,data={}) {
  const now=Date.now();
  if(method==='POST'&&!id){
    let owner=data.owner?text(data.owner,40):null;
    let hostGroup;
    if(data.spaceId!=null){
      // The manager of a board may use a different computer class, e.g.
      // the workshop shares the public computers with the world map.
      const space=get('channel_space',text(data.spaceId,120));
      check(space&&rights(user).spaces.get(space.id)&&canAddHost(space,user),'不能为此频道建立主机',403);
      hostGroup=hostClass(space);
      const classOwner=hostGroup.owner;
      check(classOwner!==undefined,'找不到频道所属主机类',409);
      check(data.owner==null||owner===classOwner,'所属主机类已改变，请刷新',409);
      owner=classOwner;
    }
    check(!owner||get('user',owner),'用户不存在',404);
    check(owner===user||manager(user)||!owner&&(!data.spaceId||data.spaceId==='public'||admin(user))||
      data.spaceId&&get('channel_space',data.spaceId)?.owner===user,'不能为其他用户建立主机',403);
    const classId=hostGroup?.id||gid(owner);
    check(data.hostClassId==null||data.hostClassId===classId,'请选择所属频道对应的主机类',403);
    const cls=hostGroup?.hostClassName||(owner?owner+' 主机类':'公共主机类');
    const row={id:newId('host'),name:text(data.name||cls.slice(0,64),64),hostClassId:classId,hostClassName:cls,owner,kind:owner?'private':'public',
      ...(data.spaceId&&classId===gid()?{originSpaceId:data.spaceId}:{}),
      revoked:false,seen:0,devices:[],computer:null,token:randomToken(),createdAt:now,updatedAt:now};
    put('gateway',row);audit(user,'建立主机',row.name,owner);
    return {host:row,install:hostInstall(user,row.id)};
  }
  const row=get('gateway',id);check(row,'主机不存在',404);check(owns(row,user),'没有管理此主机的权限',403);
  if(method==='DELETE')row.revoked=true;
  else {
    check(method==='PATCH'&&!row.revoked,'主机已作废');
    if(data.name)row.name=text(data.name,64);
    if(data.revoked===true)row.revoked=true;
  }
  row.updatedAt=now;put('gateway',row);audit(user,row.revoked?'作废主机':'更新主机',row.name||row.hostClassName,row.owner);
  return {host:clean(row)};
}
function gameIdentity(data,previous={}){
  const gameId=text(data.gameId===undefined?previous.gameId||'':data.gameId,32,true);
  const gameUUID=text(data.gameUUID===undefined?previous.gameUUID||'':data.gameUUID,64,true).toLowerCase();
  check(!gameId||gameIdPattern.test(gameId),'游戏内 ID 需要 3 到 16 位字母、数字或下划线');
  check(!gameUUID||gameUUIDPattern.test(gameUUID),'游戏内 UUID 无效');
  return {...(gameId?{gameId}:{}),...(gameUUID?{gameUUID}:{})};
}
export async function createMember(actor,data,active){
  check(manager(actor),'需要超级管理员权限',403);
  const name=text(data.name,32),role=text(data.role||'成员',32),identity=gameIdentity(data);
  check(/^[A-Za-z0-9_]{2,32}$/.test(name)&&!Object.hasOwn(Object.prototype,name),'账号可用 2 到 32 位字母、数字或下划线');
  check(typeof data.password==='string'&&data.password.trim().length>=6&&data.password.length<=128,'初始密码需要 6 到 128 个字符');
  const password=await hashPassword(data.password);
  return transaction(()=>{
    check(active(),'请重新登录',401);
    check(!userNames().some(id=>id.toLowerCase()===name.toLowerCase()),'账号已存在',409);
    const id='private-'+name;
    check(!get('channel_space',id),'私有频道已存在',409);
    put('user',{id:name,name,role,password,
      prefs:{profile:{name,...identity},favorites:[],shortcuts:[],hiddenLayers:[]}});
    put('channel_space',{id,name:name+' 私有频道',ownerClassId:gid(name),visibility:'private',owner:name,layoutVersion:1,createdAt:Date.now()});
    const subscription=data.channelId&&data.channelId!=='public'?adminSubscription(actor,'POST',null,{channelId:data.channelId,user:name,permission:data.permission}).subscription:null;
    audit(actor,'创建账号',name,actor);
    return {name,subscription};
  });
}
export function updateMember(actor,id,data){
  check(manager(actor),'需要超级管理员权限',403);
  const row=get('user',id);check(row,'用户不存在',404);
  const fields=['role','previous','gameId','previousGameId','gameUUID','previousGameUUID'];
  check(Object.keys(data).every(k=>fields.includes(k)),'只能修改头衔和游戏内身份');
  const {gameId='',gameUUID='',...rest}=profileOf(row);
  check(data.previous===undefined||data.previous===row.role,'头衔已在别处更新，请重新编辑',409);
  check(data.previousGameId===undefined||data.previousGameId===gameId,'游戏内 ID 已在别处更新，请重新编辑',409);
  check(data.previousGameUUID===undefined||data.previousGameUUID===gameUUID,'游戏内 UUID 已在别处更新，请重新编辑',409);
  const role=data.role===undefined?row.role:text(data.role,32),identity=gameIdentity(data,{gameId,gameUUID});
  if(role!==row.role||gameId!==(identity.gameId||'')||gameUUID!==(identity.gameUUID||'')){
    row.role=role;
    row.prefs??={};
    row.prefs.profile={...rest,...identity};
    put('user',row);audit(actor,'修改用户资料',row.name,actor);
  }
  return {user:{name:row.name,role:row.role,...identity}};
}
export function saveGrants(user,data){
  const id=text(data.channelId,120);
  const space=get('channel_space',id),channel=get('channel',id);
  check(space&&!space.projectId||channel,'频道或信道不存在',404);
  check(!(space?.id==='public'||channel&&spaceOf(channel)==='public'),'公共频道全体成员均可编辑');
  check(manager(user)||user===(space||channel).owner,'没有授权权限',403);
  const rows=new Map(all('subscription').filter(r=>r.status==='active'&&(space?r.spaceId:r.channelId)===id).map(r=>[r.user,r]));
  const applied=new Set();
  check(Array.isArray(data.changes)&&data.changes.length<=userNames().length,'授权列表无效');
  for(const change of data.changes){
    const name=text(change?.user,32),old=rows.get(name);
    check(!applied.has(name)&&change.id===(old?.id||null)&&change.previous===(old?.permission||''),'权限已更新，请重新打开',409);
    check(typeof change.permission==='string'&&(old||change.permission),'权限无效');
    applied.add(name);
    const method=old?(change.permission?'PATCH':'DELETE'):'POST';
    adminSubscription(user,method,old?.id,{user:name,channelId:id,permission:change.permission});
  }
  return {updated:applied.size};
}
export function adminSubscription(user,method,id,data={}) {
  const now=Date.now(),old=id&&get('subscription',id);
  check(method==='POST'&&!id||old,'订阅不存在',404);
  const channelId=old?(old.spaceId||old.channelId):text(data.channelId,120);
  const target=old?old.user:text(data.user,40);
  const space=get('channel_space',channelId),channel=get('channel',channelId),owner=(space||channel)?.owner;
  check(space&&!space.projectId||channel,'频道或信道不存在',404);check(get('user',target),'用户不存在',404);
  check(!(space?.id==='public'||channel&&spaceOf(channel)==='public'),'公共频道全体成员均可编辑');
  check(manager(user)||user===owner,'没有授权权限',403);
  check(target!==owner&&target!==administrator,'该成员已有管理权限');
  const allowed=channel?['view','write','edit']:['view','edit'];
  if(data.permission==='write')check(channel&&channel.access!=='read','信道未开放写入');
  if(method==='POST'){
    const permission=oneOf(data.permission||'view',allowed);
    const prev=all('subscription').find(s=>s.user===target&&s.status==='active'&&(space?s.spaceId:s.channelId)===channelId);
    const row={id:prev?.id||newId('sub'),channelId:channel?channelId:null,spaceId:space?channelId:null,user:target,permission,status:'active',createdAt:prev?.createdAt||now,updatedAt:now};
    put('subscription',row);audit(user,channel?'授权信道':'授权频道订阅',channelId+' → '+target,owner);return {subscription:row};
  }
  old.status=method==='DELETE'?'revoked':oneOf(data.status||'active',['active','revoked']);
  old.permission=data.permission?oneOf(data.permission,allowed):old.permission;old.updatedAt=now;
  put('subscription',old);audit(user,channel?'更新信道授权':'更新频道订阅',channelId,owner);return {subscription:old};
}
export function adminModule(user,method,id,data={}) {
  const old=id&&get('module',id),source=data.channelId&&get('channel',data.channelId);
  const space=old?.spaceId??(source?spaceOf(source):data.channelId);
  check(manager(user)||space==='public','需要频道编辑权限',403);
  return saveSingle(user,method,id,data);
}
export function adminChannelSpace(user,method,id,data={}) {
  const elevated=manager(user),now=Date.now();
  const visibility=value=>oneOf(value,elevated?['public','private','admin']:['public','private']);
  if(method==='POST'&&!id){
    const owner=data.owner?text(data.owner,40):user;
    check(elevated||owner===user,'只能为自己建立频道',403);
    check(get('user',owner),'用户不存在',404);
    // Only administrators may deliberately share a default class. Normal
    // creation always gets an independent class, even before the first host.
    if(data.ownerClassId!=null)check(elevated&&data.ownerClassId===gid(owner),'不能使用其他主机类',403);
    const row={id:newId('space'),name:text(data.name,64),ownerClassId:data.ownerClassId??newId('class'),layoutVersion:1,
      visibility:visibility(data.visibility||'private'),owner,createdAt:now};
    if(data.cover!==undefined)row.cover=storeCover(row.id,data.cover);
    put('channel_space',row);audit(user,'建立频道',row.name,row.owner);return {channel:row};
  }
  const row=get('channel_space',id);check(row,'频道不存在',404);
  check(!row.projectId,'项目频道需要在项目首页管理',404);
  const fixed=id==='public'||id==='system'||id.startsWith('private-');
  check(elevated||id==='public'||row.owner===user&&id.startsWith('space-'),'没有管理此频道的权限',403);
  check((data.owner===undefined||data.owner===row.owner)&&(data.ownerClassId===undefined||data.ownerClassId===row.ownerClassId),'不能更换频道所属主机类',403);
  const hosts=dedicated(row)?all('gateway').filter(h=>h.hostClassId===row.ownerClassId):[];
  if(method==='DELETE'||method==='preview'){
    check(!fixed&&id.startsWith('space-'),'默认频道不能删除');
    const channel=all('channel').filter(c=>spaceOf(c)===id);
    const module=all('module').filter(m=>m.spaceId===id);
    const shared=!dedicated(row)||all('channel_space').some(s=>s.id!==id&&s.ownerClassId===row.ownerClassId);
    const gateway=shared?[]:hosts;
    // Do not include signal values, online status or heartbeat times. These
    // change constantly, even while a user is reading the confirmation.
    const revision=digest(JSON.stringify([row,channel.map(c=>[c.id,c.version]),module.map(m=>m.id),
      gateway.map(g=>[g.id,g.name,!!g.revoked])]));
    const count=gateway.filter(g=>!g.revoked).length;
    if(method==='preview')return {name:row.name,revision,modules:module.length,mappings:channel.length,hosts:count};
    if(data.revision!==undefined||module.length||count||channel.some(c=>usableRoutes(c).length))
      check(data.revision===revision,'频道内容已变化，请重新确认删除',409);
    purgeSpace(id,{gateway,channel,module});
    audit(user,'删除频道',row.name,row.owner);return {};
  }
  check(method==='PATCH','频道操作无效');
  row.name=text(data.name||row.name,64);
  if(data.visibility&&!fixed)row.visibility=visibility(data.visibility);
  if(data.cover!==undefined)row.cover=storeCover(id,data.cover);
  for(const h of hosts)put('gateway',{...h,hostClassName:hostClass(row).hostClassName});
  put('channel_space',row);audit(user,'更新频道',row.name,row.owner);return {channel:row};
}
