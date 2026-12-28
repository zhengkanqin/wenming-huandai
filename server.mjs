import {defaultXaeroRoot} from './lib/seed.mjs';
import http from 'node:http';
import {gzip} from 'node:zlib';
import {existsSync} from 'node:fs';
import { readFile, stat, readdir,realpath } from 'node:fs/promises';
import { join, resolve, relative, basename,isAbsolute,sep } from 'node:path';
import {
  root, get, all, put, transaction, initialize, live, accountRoles, userNames, administrator, activity, audit, check, text,
  randomToken, digest, verifyPassword, hashPassword, gid, gateways, rights, spaceOf, admin, profiles
} from './lib/core.mjs';
import {indexDevices} from './public/directory.js';
import {signalLog,clearLog} from './lib/channel-log.mjs';
import {initBoards,initModuleTypes,saveBoard} from './lib/boards.mjs';
import {disabledModules,setModulePolicy} from './lib/module-policy.mjs';
import {readTrends,followTrends} from './lib/series.mjs';
import {mappingView} from './lib/routing.mjs';
import { editChannel, mapHostChannels, queue, cancel, gatewayCall, retireGateway, cleanHistory, recentCommands, showCommand, requestChannelRefresh } from './lib/channels.mjs';
import {projectApi} from './lib/project-api.mjs';
import {projectList,initProjectSpaces} from './lib/projects.mjs';
import {initChannelCovers,serveChannelCover} from './lib/channel-covers.mjs';
import {localBuild} from './lib/local-build.mjs';
import {cleanProjectFiles} from './lib/project-files.mjs';
import {folderFiles,packEntries,compareEntries,fingerprint} from './public/folder.js';
import { preferences, prepareAvatar, importMap, tile, mapChange,mapManifest } from './lib/work.mjs';
import {initMapLayers,visibleMaps} from './lib/map-layers.mjs';
import { controlSnapshot, createMember, updateMember, hostInstall, adminHost, saveGrants, adminSubscription, adminModule, adminChannelSpace } from './lib/control.mjs';

process.umask(0o077);
const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT || 31021);
const localInfo=live?{}:{build:localBuild(),pid:process.pid};
const tunnel = live && process.env.POCKET_TUNNEL === '1';
const originURL=process.env.PUBLIC_ORIGIN;
if(live){
  if(!originURL)throw Error('请设置 PUBLIC_ORIGIN，例如 https://example.org');
  const target=new URL(originURL);
  if (target.origin!==originURL||(tunnel ? !/^http:\/\/127\.0\.0\.1:\d+$/.test(originURL) : target.protocol!=='https:')) throw Error('正式服务须指定 HTTPS 站点或仅绑定回环地址的 SSH 隧道');
}
const sessions = new Map(), subscribers = new Map(), rates = new Map();
const sessionTTL = 8*3600000;
const xaeroRoot = resolve(process.env.XAERO_ROOT || defaultXaeroRoot);
let loginJobs = 0;
await initialize();
if (get('meta','system').demo === live) throw Error('测试与正式环境需要各自的数据目录，不能混用');
initChannelCovers();initProjectSpaces();initBoards();initModuleTypes();initMapLayers();followTrends();
// Only the source checkout has a local practice host. Never provision one
// in a deployed server, nor in a test fixture that did not request it.
const labPath=new URL('./tools/admin-lab.mjs',import.meta.url);
const useLab=!live&&existsSync(labPath)&&(process.argv.includes('--lab')||process.env.POCKET_ADMIN_LAB==='1');
const lab=useLab?(await import(labPath.href)).startAdminLab(notify,
  owner=>[...subscribers.values()].some(viewer=>viewer.name===owner)):null;
let tokens = gateways();
process.on('SIGHUP',()=>{tokens=gateways();});

function acceptsGzip(header=''){
  return header.split(',').some(value=>{
    const match=/^\s*gzip\s*(?:;\s*q\s*=\s*(\d(?:\.\d{0,3})?))?\s*$/i.exec(value);
    if(!match)return false;
    const weight=Number(match[1]??1);
    return weight>0&&weight<=1;
  });
}

function message(res,status,obj) {
  const body=JSON.stringify(obj),size=Buffer.byteLength(body);
  const headers={'Content-Type':'application/json; charset=utf-8','Content-Length':size};
  function send(compressed){
    if(res.destroyed)return;
    if(compressed&&compressed.length<size){
      headers['Content-Encoding']='gzip';
      headers['Content-Length']=compressed.length;
    }
    headers['Server-Timing']='app;dur='+(performance.now()-res.startedAt).toFixed(1);
    res.writeHead(status,headers);
    res.end(headers['Content-Encoding']?compressed:body);
  }
  // Snapshot and workbook reads can be large even without images. Leave
  // small writes, streams and already compressed assets off the worker pool.
  if(status===200&&size>=2048&&(obj.snapshot||res.req.method==='GET')){
    headers.Vary='Accept-Encoding';
    if(acceptsGzip(res.req.headers['accept-encoding'])){
      gzip(body,{level:3},(err,bytes)=>send(err?null:bytes));
      return;
    }
  }
  send();
}
const ok = (res, data={})=>message(res,200,{ok:true,...data});
async function buffer(req,max) {
  check(Number(req.headers['content-length']||0)<=max,'请求体过大',413);
  const chunks=[];let n=0;
  for await (const piece of req) {
    n+=piece.length;
    check(n<=max,'请求体过大',413);
    chunks.push(piece);
  }
  return Buffer.concat(chunks,n);
}
async function json(req, max=96*1024) {
  check(req.headers['content-type']?.split(';')[0].trim()==='application/json','需要 JSON 请求',415);
  const raw = await buffer(req,max);
  let payload;
  try {payload=JSON.parse(raw.toString('utf8'));} catch {check(false,'JSON 格式无效');}
  check(payload && Object.getPrototypeOf(payload)===Object.prototype,'请求格式无效');
  return payload;
}
async function localXaeroBody(input,known,dimension,last,complete){
  check(!live,'正式服务不允许读取本机路径',403);
  check(typeof input==='string'&&input.length>0&&input.length<512,'Xaero 目录无效');
  const root=await realpath(xaeroRoot).catch(()=>null);
  check(root,'未找到本机 Xaero world-map 目录');
  const target=await realpath(resolve(input)).catch(()=>null);
  check(target,'未找到 Xaero 文件夹');
  const rel=relative(root,target);
  check(basename(root).toLowerCase()==='world-map'&&basename(resolve(root,'..')).toLowerCase()==='xaero'&&
    rel&&!rel.startsWith('.')&&!rel.includes(sep)&&!isAbsolute(rel),'请选择 xaero/world-map 下的世界文件夹',403);
  const files=[];
  let size=0;
  async function walk(dir){
    for(const item of await readdir(dir,{withFileTypes:true})){
      if(item.name.startsWith('.')||/^(caves|__MACOSX)$/i.test(item.name)||item.isSymbolicLink())continue;
      const file=join(dir,item.name);
      if(item.isDirectory()){await walk(file);continue;}
      if(!item.isFile()||!/(\.xwmc|\.txt|\.zip)$/i.test(item.name))continue;
      const r=relative(target,file).replaceAll('\\','/');
      const info=await stat(file);
      if(!info.size)continue;
      size+=info.size;
      check(size<128*1024*1024&&files.length<1140&&info.size<=(item.name.endsWith('.zip')?8:5)*1024*1024,'目录过大，请使用浏览器文件夹选择器');
      const blob=new Blob([await readFile(file)]);
      files.push({relativePath:r,size:blob.size,source:blob});
    }
  }
  try{
    await walk(target);
    const {entries}=folderFiles(files),source=await fingerprint(basename(target).trim().toLowerCase());
    const {pending,hashes}=await compareEntries(entries,known,dimension,undefined,last?.source===source?last.hashes:undefined,complete);
    return {source,hashes,unchanged:entries.length-pending.length,
      body:pending.length?Buffer.from(await packEntries(pending).arrayBuffer()):null};
  }catch(e){check(false,e.status?e.message:'无法读取地表缓存，请检查 Xaero 世界目录');}
}
function limit(key,quota,period) {
  const now=Date.now();
  const entry=rates.get(key);
  if (!entry || entry.until<now) rates.set(key,{until:now+period,count:1});
  else check(++entry.count<=quota,'操作过于频繁，请稍后重试',429);
}
function session(req) {
  const pattern=tunnel?/(?:^|; *)pocket_cloud=([A-Za-z0-9_-]{43})(?:;|$)/:/(?:^|; *)pocket=([A-Za-z0-9_-]{43})(?:;|$)/;
  const key = req.headers.cookie?.match(pattern)?.[1];
  const s = sessions.get(key);
  return s && s.expires>Date.now() ? s : null;
}
function revoke(s) {
  if (!s) return;
  sessions.delete(s.key);
  for (const [res,client] of subscribers) if(client===s) {subscribers.delete(res);res.end();}
}
function setCookie(res,key) {
  res.setHeader('Set-Cookie',(tunnel?'pocket_cloud':'pocket')+'='+key+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+(key?sessionTTL/1000:0)+(live&&!tunnel?'; Secure':''));
}
function notify(owner = null) {
  if(!subscribers.size)return;
  const members=new Set([owner,administrator]);
  if(owner&&[...subscribers.values()].some(s=>!members.has(s.name))){
    const owned=all('channel_space').filter(a=>a.owner===owner);
    if(owned.some(a=>a.visibility==='public'||a.projectId))owner=null;
    else{
      const spaces=new Set(owned.map(a=>a.id));
      const direct=new Set(all('channel').filter(c=>c.owner===owner).map(c=>c.id));
      for(const t of all('subscription')){
        if(t.status==='active'&&(spaces.has(t.spaceId)||direct.has(t.channelId)))members.add(t.user);
      }
    }
  }
  for(const [res,s] of subscribers){
    if(s.expires<=Date.now())revoke(s);
    else if(!owner||members.has(s.name))res.write('data: update\n\n');
  }
}
// Do not trigger a channel bootstrap or gateway fetch on a spreadsheet edit.
function notifyProject(pid,part,sheet,audience){
  const frame='event: oa\ndata: '+JSON.stringify({pid,part,sheet})+'\n\n';
  for(const [res,s] of subscribers){
    if(s.expires<=Date.now())revoke(s);
    else if(!audience||audience.has(s.name))res.write(frame);
  }
}
function snapshot(name,knownMaps='') {
  const user=get('user',name);
  const access=rights(name),gateways=new Map(all('gateway').map(g=>[g.id,g]));
  const detected=new Map(),now=Date.now();
  const channels=all('channel').filter(access.see).sort((a,b)=>a.createdAt-b.createdAt).map(row=>{
    const c=mappingView(row,gateways,now,detected);
    if(!c)return null;
    const view={...c,spaceId:spaceOf(c),canEdit:access.edit(c),canConfigure:access.configure(c),canShare:access.share(c),
      canRoute:access.edit(c)&&(access.share(c)||access.spaces.get(spaceOf(c))==='edit'),
      canWrite:access.send(c)&&c.enabled&&!gateways.get(c.gateway)?.revoked};
    const h=gateways.get(c.gateway);
    if(h?.scanned){
      if(!detected.has(h.id))detected.set(h.id,indexDevices(h));
      const sides=detected.get(h.id).get(c.binding.toLowerCase());
      view.detected=c.side?Number(!!sides?.has(c.side)):sides?.size||0;
    }
    if(!view.canRoute)delete view.writers;
    return view;
  }).filter(Boolean);
  const commands=recentCommands(name,new Map(channels.map(c=>[c.id,c.logFrom||0])));
  const bases=all('map');
  const controlPlane=controlSnapshot(name,access,channels,bases,gateways);
  const maps=visibleMaps(bases,controlPlane,name);
  if(knownMaps){
    const saved=new Set(knownMaps.split(',',20));
    for(const m of maps)if(saved.has(m.id+':'+m.version)){
      delete m.tiles;delete m.previews;m.reuseTiles=true;
    }
  }
  const accounts=accountRoles(),publicProfiles=profiles(Object.keys(accounts));
  controlPlane.channels=controlPlane.channels.map(space=>space.owner&&space.id==='private-'+space.owner&&publicProfiles[space.owner]?{...space,name:publicProfiles[space.owner].name+' 私有频道',profile:publicProfiles[space.owner]}:space);
  return {
    meta:get('meta','system'),user:{name,displayName:publicProfiles[name].name,profile:publicProfiles[name],role:accounts[name],admin:admin(name),superuser:name===administrator},
    roles:Object.fromEntries(Object.entries(accounts).filter(([id])=>id!==administrator)),
    accounts,profiles:publicProfiles,controlPlane,disabledModules:disabledModules(),projects:projectList(),maps,channels,commands,
    preferences:user.prefs,gateways:controlPlane.hosts,activity:activity(name),now:Date.now()
  };
}
async function login(req,res) {
  const data=await json(req,4096);
  const input=typeof data.name==='string'?data.name.trim():'';
  const who=userNames().find(id=>id.toLowerCase()===input.toLowerCase());
  check(who,'账号或密码不正确',401);
  limit('login-'+who,10,60000);
  check(typeof data.password==='string' && data.password.length<=128,'密码格式无效');
  check(loginJobs<3,'登录请求较多，请稍候',429);
  loginJobs++;
  try {
    const user=get('user',who);
    check(await verifyPassword(data.password,user.password),'账号或密码不正确',401);
    check(get('user',who).password===user.password,'密码已更新，请重新登录',409);
    revoke(session(req));
    const key=randomToken();
    sessions.set(key,{name:who,key,expires:Date.now()+sessionTTL});
    setCookie(res,key);
    rates.delete('login-'+who);
    return ok(res,{snapshot:snapshot(who)});
  } finally {loginJobs--;}
}
function passwordInput(value,minimum=10) {
  check(typeof value==='string' && value.length<=128 && value.trim().length>=minimum,'新密码需要 '+minimum+' 至 128 个字符');
  return value;
}
async function replacePassword(active,target,next) {
  const self=active.name===target.name;
  const password=await hashPassword(passwordInput(next,self?10:6));
  transaction(()=>{
    check(sessions.get(active.key)===active&&active.expires>Date.now(),'请重新登录',401);
    const current=get('user',target.name);
    check(current&&current.password===target.password,'密码已变化，请重新操作',409);
    put('user',{...current,password,initial:false});
    audit(active.name,self?'修改密码':'重置用户密码',self?'个人账户':target.name,active.name);
  });
  for(const s of sessions.values())if(s.name===target.name&&s!==active)revoke(s);
}
function sameOrigin(req) {
  const origin=req.headers.origin;
  const host=req.headers.host;
  if (live) {
    check(host===new URL(originURL).host,'请从本站打开',403);
    if (origin) check(origin===process.env.PUBLIC_ORIGIN,'请从本站打开',403);
  } else {
    check(/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host),'只允许本机访问',403);
    if (origin) check(origin==='http://'+host,'请从本站打开',403);
  }
  check(!req.headers['sec-fetch-site'] || ['same-origin','none'].includes(req.headers['sec-fetch-site']),'不允许跨站访问',403);
}

async function api(req,res,url) {
  const path=url.pathname, method=req.method;
  if (path==='/api/health' && method==='GET') return ok(res,{version:get('meta','system').version,...localInfo});
  if (path.startsWith('/api/gateway/')) {
    const match=req.headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]{40,100})$/);
    const gateway=match && tokens.get(digest(match[1]));
    check(gateway,'网关凭据无效',401);
    limit(gateway,180,60000);
    const data=method==='POST'?await json(req,768*1024):{gateway:url.searchParams.get('gateway'),instance:url.searchParams.get('instance')};
    const result=gatewayCall(gateway,method,path.slice(13),data);
    if(result.changed){
      const g=get('gateway',gateway);
      notify(g?.owner||null);
    }
    return ok(res,result);
  }
  sameOrigin(req);
  const avatar=path.match(/^\/api\/avatars\/([a-zA-Z0-9_]+)\/[a-f0-9]{24}\.(png|jpe?g|webp)$/);
  if(avatar&&method==='GET'){
    const blob=get('avatar',avatar[1]);
    const cover=blob?.coverImage===path,valid=cover?blob?.coverBody:blob?.image===path&&blob?.body;
    check(valid,'头像不存在',404);
    res.writeHead(200,{'Content-Type':cover?(blob.coverType||'image/jpeg'):'image/png','Cache-Control':'private, max-age=86400, immutable'});
    return res.end(Buffer.from(cover?blob.coverBody:blob.body,'base64'));
  }
  if (path==='/api/members' && method==='GET') {
    const roles=accountRoles();
    const visible=profiles(Object.keys(roles));
    for(const p of Object.values(visible)){delete p.gameId;delete p.gameUUID;}
    return ok(res,{roles,profiles:visible,demo:!live});
  }
  if (path==='/api/auth/login' && method==='POST') return login(req,res);
  const active=session(req);
  if(path==='/api/session' && method==='GET') return ok(res,{snapshot:active?snapshot(active.name):null});
  check(active,'请重新登录',401);
  const name=active.name;
  // A different tab can change the shared session cookie while this tab still has a draft open.
  const expected=req.headers['x-pocket-member'];
  check(expected==null || expected===name,'浏览器已切换账户，请重新登录',401);
  const cover=path.match(/^\/api\/channel-covers\/([\w-]+)\/[a-f0-9]{24}\.(?:png|jpeg|webp)$/);
  if(cover&&method==='GET')return serveChannelCover(req,res,name,cover[1],path);
  if(path==='/api/projects'||path.startsWith('/api/projects/')||path.startsWith('/api/project-files/')||path==='/api/project-images')
    return projectApi(req,res,url,name,{ok,json,limit,authorized:()=>sessions.has(active.key)&&active.expires>Date.now(),notify:notifyProject,
      boardChanged:hosts=>{if(hosts)tokens=gateways();followTrends();notify();}});
  if(path==='/api/control/module-policy'&&method==='PATCH'){
    check(name===administrator,'需要超级管理员权限',403);
    limit('module-policy-'+name,120,60000);
    const data=await json(req,1024);
    check(session(req)===active,'请重新登录',401);
    const out=transaction(()=>setModulePolicy(name,data));
    notify();return ok(res,out);
  }
  if(path==='/api/control/users'&&method==='POST'){
    check(name===administrator,'需要超级管理员权限',403);
    limit('user-'+name,10,60000);
    const out=await createMember(name,await json(req,4096),()=>session(req)===active);
    notify();return ok(res,out);
  }
  const passwordEdit=path.match(/^\/api\/control\/users\/([^/]+)\/password$/);
  if(passwordEdit&&method==='POST'){
    check(name===administrator,'需要超级管理员权限',403);
    limit('password-reset-'+name,10,60000);
    const data=await json(req,4096);
    check(session(req)===active,'请重新登录',401);
    const target=get('user',decodeURIComponent(passwordEdit[1]));
    check(target,'用户不存在',404);
    check(target.name!==name,'请使用个人账户修改自己的密码');
    await replacePassword(active,target,data.next);
    return ok(res);
  }
  const userEdit=path.match(/^\/api\/control\/users\/([^/]+)$/);
  if(userEdit&&method==='PATCH'){
    check(name===administrator,'需要超级管理员权限',403);
    limit('title-'+name,60,60000);
    const data=await json(req,4096);
    check(session(req)===active,'请重新登录',401);
    const out=transaction(()=>updateMember(name,decodeURIComponent(userEdit[1]),data));
    notify();return ok(res,out);
  }
  const logs=path.match(/^\/api\/channels\/([^/]+)\/logs$/);
  if(logs&&method==='GET'){
    limit('logs-'+name,240,60000);
    return ok(res,signalLog(name,decodeURIComponent(logs[1]),url.searchParams.get('kind')||'all',Number(url.searchParams.get('page')??1)));
  }
  const board=path.match(/^\/api\/control\/boards\/([^/]+)(\/series)?$/);
  if(board){
    const id=decodeURIComponent(board[1]);
    if(board[2]&&method==='GET')return ok(res,readTrends(name,id));
    if(!board[2]&&method==='PUT'){
      limit('layout-'+name,60,60000);
      const data=await json(req,768*1024);
      check(sessions.has(active.key),'请重新登录',401);
      const out=transaction(()=>saveBoard(name,id,data));followTrends();
      notify();return ok(res,out);
    }
    check(false,'请求方法无效',405);
  }
  const item=path.match(/^\/api\/items\/(catalog\.json|[a-f0-9]{20}\.png)$/);
  if(item&&method==='GET'){
    const isSheet=item[1].endsWith('.png');
    const data=await readFile(join(process.env.ITEM_ATLAS_DIR||join(root,'data','item-icons'),item[1])).catch(()=>null);
    check(data,'未建立物品图集',404);
    res.writeHead(200,{'Content-Type':isSheet?'image/png':'application/json; charset=utf-8','Content-Length':data.length,
      'Cache-Control':isSheet?'private, max-age=2592000, immutable':'private, max-age=60'});
    return res.end(data);
  }
  const control=path.match(/^\/api\/control\/(hosts|subscriptions|modules|channels)(?:\/([^/]+))?$/);
  const removal=path.match(/^\/api\/control\/channels\/([\w-]+)\/removal$/);
  if(removal&&method==='GET')return ok(res,adminChannelSpace(name,'preview',removal[1]));
  const install=path.match(/^\/api\/control\/hosts\/([^/]+)\/install$/);
  if(install && method==='GET'){ return ok(res,{install:hostInstall(name,decodeURIComponent(install[1]))}); }
  const mapAll=path.match(/^\/api\/control\/hosts\/([^/]+)\/map-all$/);
  if(mapAll&&method==='POST'){
    const {spaceId}=await json(req,2048);
    check(sessions.has(active.key),'请重新登录',401);
    limit('manage-'+name,100,60000);
    const out=transaction(()=>mapHostChannels(name,decodeURIComponent(mapAll[1]),spaceId));
    if(out.created||out.joined)notify();
    return ok(res,out);
  }
  if(control && ['POST','PATCH','DELETE'].includes(method)){
    const section=control[1],id=control[2]&&decodeURIComponent(control[2]);
    const data=method==='DELETE'?(section==='channels'&&req.headers['content-type']?await json(req,2048):{}):await json(req,768*1024);
    check(sessions.has(active.key),'请重新登录',401);
    limit('manage-'+name,100,60000);
    const out=transaction(()=>{
      if(section==='hosts'){
        const result=adminHost(name,method,id,data);
        if(result.host?.revoked)retireGateway(id);
        return result;
      }
      return section==='subscriptions'?adminSubscription(name,method,id,data):
        section==='modules'?adminModule(name,method,id,data):adminChannelSpace(name,method,id,data);
    });
    const dropped=section==='channels'&&method==='DELETE';
    if(section==='modules'||dropped)followTrends();
    if(section==='hosts'||dropped)tokens=gateways();
    notify();return ok(res,out);
  }
  if(path==='/api/control' && method==='GET') { check(name===administrator,'需要超级管理员权限',403); return ok(res,{control:controlSnapshot(name)}); }
  if (method==='GET') {
    const manifest=path.match(/^\/api\/maps\/([\w-]+)\/manifest$/);
    if(manifest){
      const value=mapManifest(manifest[1],name,url.searchParams.get('moduleId'));
      const body=JSON.stringify({ok:true,...value});
      const etag='"map-'+digest(body)+'"';
      const headers={'Cache-Control':'private, no-cache','ETag':etag,'Vary':'X-Pocket-Member'};
      if(req.headers['if-none-match']===etag){res.writeHead(304,headers);return res.end();}
      res.writeHead(200,{...headers,'Content-Type':'application/json; charset=utf-8','Content-Length':Buffer.byteLength(body)});
      return res.end(body);
    }
    if(path==='/api/bootstrap')return ok(res,{snapshot:snapshot(name,req.headers['x-pocket-maps'])});
    if(path==='/api/channels')return ok(res,{channels:snapshot(name).channels});
    if(path==='/api/events') {
      check([...subscribers.values()].filter(x=>x===active).length<6,'打开的窗口过多',429);
      res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','X-Accel-Buffering':'no','Connection':'keep-alive'});
      res.write('retry: 3500\nevent: ready\ndata: ok\n\n');
      subscribers.set(res,active);
      res.once('close',()=>subscribers.delete(res));
      return;
    }
    if(/^\/api\/tiles\/tile-[0-9a-f-]+$/.test(path)) {
      const png=tile(path.slice(11));
      check(png,'瓦片不存在',404);
      const headers={'Cache-Control':'private, max-age=604800, immutable','ETag':'"'+path.slice(11)+'"'};
      if(req.headers['if-none-match']===headers.ETag){res.writeHead(304,headers);return res.end();}
      res.writeHead(200,{...headers,'Content-Type':'image/png','Content-Length':png.length});
      return res.end(png);
    }
    check(false,'接口不存在',404);
  }
  if(path==='/api/channels/refresh'&&method==='POST'){
    limit('refresh-'+name,100,60000);
    const {ids}=await json(req,12*1024);
    check(sessions.has(active.key),'请重新登录',401);
    check(Array.isArray(ids)&&ids.length>0&&ids.length<=64&&ids.every(id=>typeof id==='string'&&id.length<=128),'信道列表无效');
    const access=rights(name),batch=[...new Set(ids)];
    transaction(()=>{for(const id of batch)requestChannelRefresh(name,id,access);});
    for(const id of batch)lab?.read(id,true);
    return ok(res,{count:batch.length});
  }
  limit('mut-'+name,100,60000);
  if(path==='/api/maps/upload' && method==='POST') {
    check(req.headers['content-type']==='application/octet-stream','文件传输格式不正确',415);
    const imported=await importMap(name,url,max=>buffer(req,max));
    notify();return ok(res,imported);
  }
  const data=logs&&method==='DELETE'?{}:await json(req,path==='/api/preferences'&&method==='PATCH'?20*1024*1024:96*1024);
  check(sessions.has(active.key),'请重新登录',401);
  if(path==='/api/maps/local' && method==='POST'){
    check(admin(name)&&!live,'仅本地管理员可以使用服务器文件夹',403);
    limit('map-local-'+name,8,60000);
    const moduleId=data.moduleId||'module-base-map';
    const state=data.id?mapManifest(data.id,name,moduleId):null;
    if(state)check(state.version===data.version,'底图已更新，请重新同步',409);
    const last=state&&!data.replace?get('map_cache',data.id)?.local:null;
    const {body,source,hashes,unchanged}=await localXaeroBody(data.path,data.replace?{}:state?.hashes,data.dimension,last,data.replace?[]:state?.complete);
    if(state?.source&&!data.replace)check(source===state.source,'请选择对应世界的 Xaero 文件夹',409);
    const rememberLocal=id=>{
      const index=get('map_cache',id);
      if(index)put('map_cache',{...index,local:{source,hashes}});
    };
    if(!body){
      check(get('map',data.id)?.version===state.version,'底图已更新，请重新同步',409);
      rememberLocal(data.id);
      return ok(res,{id:data.id,count:0,waypoints:0,unchanged,version:state.version});
    }
    const q=new URL('http://localhost/api/maps/upload');
    q.search=new URLSearchParams({file:'xaero.pmap',source,moduleId,name:data.name||basename(data.path),dimension:data.dimension||'overworld',
      ...(data.id?{id:data.id,version:data.version}:{}),...(data.replace?{replace:'1'}:{})});
    const imported=await importMap(name,q,async()=>body);
    rememberLocal(imported.id);
    notify();return ok(res,{...imported,unchanged});
  }
  const refreshChannel=path.match(/^\/api\/channels\/([^/]+)\/refresh$/);
  if(refreshChannel&&method==='POST'){
    const key=decodeURIComponent(refreshChannel[1]),result=requestChannelRefresh(name,key);
    lab?.read(key,true);
    return ok(res,result);
  }
  if (path==='/api/auth/logout' && method==='POST') {
    revoke(active);setCookie(res,'');return ok(res);
  }
  if (path==='/api/auth/password' && method==='POST') {
    limit('pwd-'+name,5,60000);
    const u=get('user',name);
    check(typeof data.current==='string' && data.current.length<=128 && await verifyPassword(data.current,u.password),'原密码不正确',403);
    await replacePassword(active,u,data.next);
    return ok(res);
  }
  let avatarUpload;
  if(path==='/api/preferences'&&method==='PATCH'&&data.profile?.cover!=null){
    limit('avatar-'+name,12,60000);
    avatarUpload=await prepareAvatar(name,data.profile.cover);
    check(session(req)===active,'请重新登录',401);
  }
  let target=null;
  const out=transaction(()=>{
    if(path==='/api/control/subscriptions'&&method==='PUT')return saveGrants(name,data);
    if(logs&&method==='DELETE')return clearLog(name,decodeURIComponent(logs[1]));
    if(path==='/api/preferences' && method==='PATCH') {
      target=data.profile?null:name;return {preferences:preferences(name,data,avatarUpload)};
    }
    const operation=path.match(/^\/api\/channels\/(write|pulse|signal)$/);
    if(operation && method==='POST'){
      const c=queue(name,data,operation[1]);target=c.owner;return {queued:true,command:showCommand(c)};
    }
    const undo=path.match(/^\/api\/commands\/([^/]+)$/);
    if(undo && method==='DELETE'){
      const c=cancel(name,undo[1]);target=c.owner;return {command:showCommand(c)};
    }
    const channel=path.match(/^\/api\/channels(?:\/([^/]+))?$/);
    if(channel && (channel[1]?['PATCH','DELETE'].includes(method):method==='POST')){
      const c=editChannel(name,data,channel[1]&&decodeURIComponent(channel[1]),method==='DELETE');
      const acl=rights(name);
      if(!acl.share(c)&&acl.spaces.get(spaceOf(c))!=='edit')delete c.writers;
      return {channel:mappingView(c)};
    }
    const map=path.match(/^\/api\/maps\/([^/]+)(\/pins(?:\/([^/]+))?)?$/);
    if(map){
      const result=mapChange(name,method,map[1],map[2]?map[3]||'':undefined,data);
      target=result.owner;return result;
    }
    check(false,'接口不存在',404);
  });
  if(lab&&out?.command?.status==='pending')for(const gateway of new Set((out.command.deliveries||[out.command]).map(d=>d.gateway)))lab.schedule(gateway);
  notify(target);
  ok(res,out);
}

const mime={html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8',svg:'image/svg+xml',png:'image/png',woff2:'font/woff2'};
export const server=http.createServer(async (req,res)=>{
  res.startedAt=performance.now();
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Security-Policy',"default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; object-src 'none'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'");
  try {
    const url=new URL(req.url,'http://localhost');
    if(url.pathname.startsWith('/api/')) return await api(req,res,url);
    sameOrigin(req);
    const file=url.pathname==='/'?'index.html':url.pathname.slice(1);
    const ext=file.split('.').pop();
    check(['GET','HEAD'].includes(req.method) && /^[\w-]+\.[a-z0-9]+$/.test(file) && Object.hasOwn(mime,ext),'页面不存在',404);
    const path=join(root,'public',file);
    const info=await stat(path).catch(()=>null);
    check(info?.isFile(),'页面不存在',404);
    const etag='"'+info.size+'-'+Math.trunc(info.mtimeMs)+'"';
    if(req.headers['if-none-match']===etag){res.writeHead(304,{'Cache-Control':'no-cache','ETag':etag});return res.end();}
    const body=req.method==='HEAD'?undefined:await readFile(path);
    res.writeHead(200,{'Content-Type':mime[ext],'Content-Length':body?.length??info.size,'Cache-Control':'no-cache','ETag':etag});
    res.end(body);
  } catch(e){
    if(res.headersSent) return res.destroy();
    if(!e.status) console.error('Request failed',e.name,e.code || '',e.stack?.split('\n')[1]);
    message(res,e.status || 500,{ok:false,error:{message:e.status?e.message:'服务器处理失败'}});
  }
});
setInterval(()=>{
  const now=Date.now();
  for(const s of sessions.values()) if(s.expires<=now) revoke(s);
  for(const [key,item] of rates) if(item.until<now)rates.delete(key);
  for(const res of subscribers.keys()) res.write(': ping\n\n');
  for(const recipient of new Set(cleanHistory(now).map(q=>q.owner)))notify(recipient);
},15000).unref();
setInterval(()=>cleanProjectFiles().catch(()=>{}),10*60000).unref();
server.requestTimeout=150000;
function shutdown(){
  for(const client of subscribers.keys())client.end();
  server.close(()=>process.exit(0));
  setTimeout(()=>process.exit(1),15000).unref();
}
process.once('SIGINT',shutdown);
process.once('SIGTERM',shutdown);
server.listen(PORT,HOST,()=>console.log('Pocket Server listening at http://'+HOST+':'+server.address().port));
