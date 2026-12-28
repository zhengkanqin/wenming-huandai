import {initialAdminPassword} from './first-admin.mjs';
import {roles,demoAdmin,seedGatewayIds,seedBinding,seedData} from './seed.mjs';
import {gameIdPattern,gameUUIDPattern} from '../public/dialogue.js';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, randomUUID, createHash, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { mkdirSync, readFileSync, existsSync, writeFileSync, renameSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../', import.meta.url));
export const dir = resolve(process.env.DATA_DIR || join(root, 'data'));
export const live = process.env.NODE_ENV === 'production';
export {roles};
export const owners = Object.keys(roles);
export const administrator = 'admin';
export const roleCatalog = Object.freeze({...roles, admin:'超级管理员'});
export const gid = owner => owner ? 'private-' + owner.toLowerCase() : 'public-gateway';
export const ids = seedGatewayIds(gid);
export const newId = prefix => prefix + '-' + randomUUID();
export const randomToken = () => randomBytes(32).toString('base64url');
export const digest = value => createHash('sha256').update(value).digest('hex');
export const admin = name => name === administrator || (!live && name === demoAdmin);
export const canSee = (row,user) => row.owner == null || row.owner === user || user === administrator;
export const spaceOf = row => row.spaceId || (row.owner?'private-'+row.owner:'public');
export function spaceAccess(space,user,grants=all('subscription')){
  if(!space)return null;
  if(user===administrator||space.owner===user||space.id==='public')return 'edit';
  if(space.projectId)return 'view';
  if(space.visibility==='admin')return null;
  const matches=grants.filter(s=>s.spaceId===space.id&&s.user===user&&s.status==='active');
  if(matches.some(s=>s.permission==='edit'))return 'edit';
  return matches.length||space.visibility==='public'?'view':null;
}
export function rights(user){
  const grants=all('subscription').filter(s=>s.user===user&&s.status==='active');
  const groups=all('channel_space');
  const spaces=new Map(groups.map(s=>[s.id,spaceAccess(s,user,grants)]));
  const open=new Set(groups.filter(s=>s.visibility==='public').map(s=>s.id));
  const mapPermissions=new Map();
  for(const s of grants)if(s.channelId&&mapPermissions.get(s.channelId)!=='edit')mapPermissions.set(s.channelId,s.permission);
  const author=row=>user===administrator||row.owner===user;
  // Only the built-in public space grants everyone the same editing rights.
  // Other listed spaces still honor their own subscriptions and signal ACLs.
  const share=row=>author(row)||spaceOf(row)==='public';
  const edit=row=>share(row)||(mapPermissions.get(row.id)??spaces.get(spaceOf(row)))==='edit';
  const see=row=>author(row)||!!spaces.get(spaceOf(row))||mapPermissions.has(row.id);
  const send=row=>{
    if(!see(row))return false;
    // The built-in public channel is a shared control surface. Its legacy
    // read/selected flags must not leave a member with a weaker permission.
    if(spaceOf(row)==='public')return true;
    if(row.access==='read')return false;
    if(edit(row))return true;
    if(mapPermissions.has(row.id))return mapPermissions.get(row.id)==='write';
    return open.has(spaceOf(row))&&(row.access==='members'||!!row.writers?.includes(user));
  };
  return {grants,spaces,edit,see,send,share,configure:edit};
}
export const subscribed=(row,user)=>rights(user).see(row);
export const controls=(row,user)=>rights(user).edit(row);
export const writable=(row,user)=>rights(user).send(row);
export const modes = ['text','number','boolean','map'];
export const dimensions = ['overworld','the_nether','the_end'];
export const filters = ['all','mine','unfinished'];
export const mappingTypes = Object.freeze(['none','stock','map','array','dialogue','logistics']);
export const mappingLabels = Object.freeze({none:'无',stock:'存量',map:'地图',array:'数组',dialogue:'对话',logistics:'物流'});
export function profileOf(user) {
  const row=typeof user==='string'?get('user',user):user,p=row?.prefs?.profile;
  const name=p?.name?.trim()||row?.name||'';
  const rawGameUUID=typeof p?.gameUUID==='string'?p.gameUUID.trim().toLowerCase():'';
  const rawItem=typeof p?.item==='string'?p.item.trim():'';
  const gameUUID=gameUUIDPattern.test(rawGameUUID)?rawGameUUID:'';
  const gameId=typeof p?.gameId==='string'&&gameIdPattern.test(p.gameId)?p.gameId:'';
  const item=/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(rawItem)?rawItem:'';
  return {name,...(gameId?{gameId}:{}),...(gameUUID?{gameUUID}:{}),...(item?{item}:{}),...(p?.image?{image:p.image}:{})};
}
export function profiles(names=userNames()) { return Object.fromEntries(names.map(name=>[name,profileOf(name)])); }
export function ensureProfile(user) {
  const row=get('user',user); if(!row)return;
  row.prefs??={}; const p=profileOf(row);
  if(JSON.stringify(row.prefs.profile)!==JSON.stringify(p)){row.prefs.profile=p;put('user',row);}
  return p;
}
export function check(ok, message, status = 400) {
  if (!ok) throw Object.assign(new Error(message), { status });
}
export function text(v, max = 80, optional = false) {
  check(typeof v === 'string' && (optional || v.trim()) && [...v].length <= max && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v), '文字为空、超长或含有控制字符');
  return v.trim();
}
export function int(n, min, max, label = '数值') {
  check(Number.isInteger(n) && n >= min && n <= max, label + '须为 ' + min + ' 到 ' + max + ' 的整数');
  return n;
}
export function oneOf(value, values, label = '选项') {
  check(values.includes(value), label + '无效');
  return value;
}
export const color = v => { check(typeof v==='string' && /^#[0-9a-f]{6}$/i.test(v), '颜色无效'); return v; };

const stretch = promisify(scrypt);
export async function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  const hash = await stretch(password, salt, 32, {N:32768, r:8, p:3, maxmem:64*1024*1024});
  return salt + '.' + hash.toString('hex');
}
export async function verifyPassword(password, hash) {
  const [salt] = hash.split('.');
  const candidate = await hashPassword(password, salt);
  return candidate.length === hash.length && timingSafeEqual(Buffer.from(candidate), Buffer.from(hash));
}

mkdirSync(dir, {recursive:true, mode:0o700});
export const db = new DatabaseSync(join(dir,'pocket.sqlite'));
db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000; PRAGMA temp_store=MEMORY; PRAGMA foreign_keys=ON;');
db.exec('CREATE TABLE IF NOT EXISTS records (kind TEXT, id TEXT, json TEXT NOT NULL, PRIMARY KEY(kind,id)) WITHOUT ROWID;' +
  'CREATE TABLE IF NOT EXISTS tiles (id TEXT PRIMARY KEY, map TEXT NOT NULL, png BLOB NOT NULL);' +
  'CREATE INDEX IF NOT EXISTS tiles_map ON tiles(map);' +
  'CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY, at INTEGER, owner TEXT, actor TEXT, action TEXT, label TEXT);');
const getStmt = db.prepare('SELECT json FROM records WHERE kind=? AND id=?');
const listStmt = db.prepare('SELECT json FROM records WHERE kind=?');
const putStmt = db.prepare('INSERT OR REPLACE INTO records(kind,id,json) VALUES (?,?,?)');
const delStmt = db.prepare('DELETE FROM records WHERE kind=? AND id=?');
const auditStmt = db.prepare('INSERT INTO audit(at,owner,actor,action,label) VALUES(?,?,?,?,?)');
export const get = (kind,id) => { const value = getStmt.get(kind,String(id)); return value && JSON.parse(value.json); };
export const all = kind => listStmt.all(kind).map(row => JSON.parse(row.json));
export function put(kind,row) { putStmt.run(kind,row.id,JSON.stringify(row)); return row; }
export const remove = (kind,id) => delStmt.run(kind,id);
export function transaction(f) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = f();
    if (out instanceof Promise) throw Error('事务内不能等待异步操作');
    db.exec('COMMIT');
    return out;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
export const activity = user => db.prepare('SELECT at,actor,action,label FROM audit WHERE owner IS NULL OR owner=? ORDER BY id DESC LIMIT 35').all(user);
export function audit(actor,action,label,owner=null) {
  const result = auditStmt.run(Date.now(),owner,actor,action,label);
  if (Number(result.lastInsertRowid)%100 === 0) db.prepare('DELETE FROM audit WHERE id <= ?').run(Number(result.lastInsertRowid)-5000);
}

export function keyStore() {
  const file = join(dir,'gateways.json');
  const issued = existsSync(file) ? JSON.parse(readFileSync(file,'utf8')) : {};
  const keys = {};
  const known=[...new Set([...ids,...all('gateway').filter(g=>!g.virtual).map(g=>g.id)])];
  for (const id of known) keys[id] = issued[id] || get('gateway',id)?.token || randomToken();
  if (new Set(Object.values(keys)).size !== known.length || Object.values(keys).some(t => !/^[A-Za-z0-9_-]{40,100}$/.test(t))) throw Error('网关密钥无效或重复');
  if (JSON.stringify(issued) !== JSON.stringify(keys)) {
    writeFileSync(file+'.new', JSON.stringify(keys,null,2), {mode:0o600});
    renameSync(file+'.new',file);
  }
  return keys;
}
export function gateways() {
  const keys = keyStore();
  return new Map(Object.entries(keys).map(([id,key]) => [digest(key), id]));
}

export function accountRoles(){
  return {...roleCatalog,...Object.fromEntries(db.prepare("SELECT id,json_extract(json,'$.role') AS role FROM records WHERE kind='user' AND json_extract(json,'$.role') IS NOT NULL").all().map(u=>[u.id,u.role]))};
}
export function userNames(){return Object.keys(accountRoles());}
export async function ensureControlPlane() {
  const now=Date.now();
  const meta=get('meta','system');
  if(meta && (meta.version!=='0.4.0'||meta.name!=='文明环带'||meta.server!=='文明环带'||meta.protocol!==3))
    put('meta',{...meta,version:'0.4.0',name:'文明环带',server:'文明环带',protocol:3});
  if (!get('user',administrator)) put('user',{id:administrator,name:administrator,role:'超级管理员',
    password:await hashPassword(initialAdminPassword(live)),initial:false,prefs:{favorites:[],dense:false,live:true,showLayers:true,shortcuts:[],hiddenLayers:[],profile:{name:administrator}}});
  for(const user of all('user')){
    if(!Object.hasOwn(user,'initial')&&!Object.hasOwn(user,'inviteHash'))continue;
    const next={...user};delete next.initial;delete next.inviteHash;put('user',next);
    ensureProfile(user.name);
  }
  for (const id of ids) {
    const g=get('gateway',id);
    if(!g)continue;
    const owner=owners.find(u=>gid(u)===id)||null;
    if(g.owner===undefined||!g.kind||!g.hostClassId)put('gateway',{...g,owner,kind:owner?'private':'public',
      hostClassId:id,hostClassName:g.hostClassName||(owner?owner+' 主机类':'公共主机类')});
  }
  if (!get('channel_space','public')) put('channel_space',{id:'public',name:'公共频道',ownerClassId:'public-gateway',visibility:'public',createdAt:now});
  for (const owner of userNames()) {
    const id='private-'+owner,space=get('channel_space',id);
    if(!space)put('channel_space',{id,name:owner+' 私有频道',ownerClassId:gid(owner),visibility:'private',owner,createdAt:now});
    else if(space.ownerClassId===id&&id!==gid(owner))put('channel_space',{...space,ownerClassId:gid(owner)});
  }
  if(!get('channel_space','system'))put('channel_space',{id:'system',name:'系统管理频道',ownerClassId:null,visibility:'admin',createdAt:now});
  for(const user of userNames())ensureProfile(user);
  for(const row of all('channel')){
    const mappingType=row.mappingType||(row.type==='map'?'map':'none');
    if(!row.mappingType||!Object.hasOwn(row,'remark'))put('channel',{...row,mappingType,remark:typeof row.remark==='string'?row.remark:''});
  }
}

export function channel(id,name,type,value,access='members',owner=null,extras={}) {
  const binding = seedBinding(id);
  return {id,name,type,value,present:value !== null,access,owner,visibility:owner?'private':'public',
    gateway:gid(owner),binding,side:'',unit:'',writers:[],enabled:true,strength:0,active:false,
    dimension:'overworld',color:'#258274',mappingType:type==='map'?'map':'none',remark:'',updatedAt:0,createdAt:Date.now(),version:1, ...extras};
}

export async function initialize() {
  if (!get('meta','system')) await seedData({dir,live,owners,hashPassword,channel,ids,transaction,put});
  await ensureControlPlane();
}
