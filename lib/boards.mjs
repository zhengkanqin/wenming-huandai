import {demo} from './seed.mjs';
import {disabledModules,checkModuleAddition} from './module-policy.mjs';
import {readFileSync} from 'node:fs';
import {adoptPins,dropLayer} from './map-layers.mjs';
import {join} from 'node:path';
import {senderMode,itemAvatar} from '../public/dialogue.js';
import {shareTypes,legends,isAnalogType} from '../public/module-defs.js';
import {root, all, get, put, remove, transaction, check, text, color, int, oneOf, newId, dimensions, spaceOf, spaceAccess, audit, live, gid,admin} from './core.mjs';
import {modules, family, single, axes, validSize, constrain, initialLink, makeModule, colors, nextFree, newPosition, minimum, intersects, acceptable, lockReason,defaultMapId} from '../public/layout.js';


export const belongs=(space,c)=>spaceOf(c)===space.id||
  (space.ownerClassId===gid()&&spaceOf(c)==='public');
export const choices=(space,rows)=>rows.filter(c=>belongs(space,c));
const oldTypes={map:'map',table:'bar',value:'text',control:'switch',timeline:'trend'};
const typed=(type,c)=>type==='value'?(c?.type==='boolean'?'switch':c?.type==='number'?'stock':'text'):(Object.hasOwn(oldTypes,type)?oldTypes[type]:type);
const shape=(id,list)=>list.filter(m=>m.spaceId===id).sort((a,b)=>a.layout.y-b.layout.y||a.layout.x-b.layout.x);
export const inSpace=id=>shape(id,all('module'));
const version=s=>s.layoutVersion||1;
const rKey=/^module-[A-Za-z0-9_:.-]{1,105}$/;

function staticModule(type,name,rows,layout,id,extra={}){
  const m=makeModule(type,[],all('map'));
  m.id=id;m.layout=layout;m.name=name;
  m.config={...m.config,...extra,links:rows.map((c,i)=>initialLink(type,c,i))};
  return m;
}
function store(space,m,rank=0){
  const channelIds=[...new Set(m.config.links.map(x=>x.channel))];
  return put('module',{id:m.id,spaceId:space.id,channelId:m.channelId||space.id,channelIds,type:m.type,name:m.name,
    layout:m.layout,phone:m.phone,config:m.config,enabled:m.enabled!==false,order:rank,updatedAt:Date.now()});
}
export function initBoards(){
  if(get('meta','boards-v1'))return;
  transaction(()=>{
    const rows=new Map(all('channel').map(r=>[r.id,r]));
    const spaces=new Map(all('channel_space').map(s=>[s.id,s]));
    const placed=new Map([...spaces.keys()].map(id=>[id,[]]));
    const plan=rows.get('public:plan')||[...rows.values()].find(c=>c.type==='map'&&spaceOf(c)==='public');
    const base=staticModule('map','世界地图',plan?[plan]:[],{x:0,y:0,w:12,h:9},'module-base-map');
    if(base.config.links[0])base.config.links[0].color=plan.color||'#de8d24';
    base.config.mapId=all('map').find(m=>m.tiles.length)?.id||all('map')[0]?.id||'';
    for(const old of all('module')){
      put('legacy_module',old);remove('module',old.id);
      const first=rows.get(old.channelIds?.[0]||old.channelId);
      const auto=old.id==='module-'+old.channelId&&old.channelIds?.length===1&&old.channelIds[0]===old.channelId&&
        old.name.endsWith(' 模块')&&['value','map'].includes(old.type)&&!old.config;
      if(auto)continue;
      const space=spaces.get(old.channelId)||spaces.get(first&&spaceOf(first));
      if(!space)continue;
      const type=typed(old.type,first);if(!Object.hasOwn(modules,type))continue;
      const list=placed.get(space.id);
      const layout=nextFree(list.map(m=>m.layout),modules[type].size);
      const links=(old.channelIds||[old.channelId]).map(id=>rows.get(id)||{id});
      const m=staticModule(type,old.name,links,layout,old.id);
      list.push(m);store(space,{...m,enabled:old.enabled});
    }
    for(const space of spaces.values()){
      put('channel_space',{...space,layoutVersion:1});
      if(placed.get(space.id).length)continue;
      if(space.id==='public')store(space,base);
      else if(space.owner){
        const c=[...rows.values()].find(v=>spaceOf(v)===space.id);
        if(c)store(space,staticModule(typed('value',c),c.name,[c],{x:0,y:0,w:6,h:3},'module-note-'+space.id));
      }
    }
    if(!live&&!spaces.has('workshop'))demo(rows,{put,gid,staticModule,initialLink,colors,store});
    put('meta',{id:'boards-v1',at:Date.now()});
  });
}
const retiredFields=['style','chartStyle','gaugeStyle','textStyle'];
// Normalize the local beta boards once. The style is stored only in type from
// this point on. In particular, a bank reduced to one key stays a bank later.
export function initModuleTypes(){
  if(get('meta','module-catalog-v1'))return;
  transaction(()=>{
    const touched=new Set(),boards=all('module');
    for(const m of boards){
      const a=m.config;
      if(!a||!Object.hasOwn(modules,m.type))continue;
      const old=m.type;
      if(old==='button'){
        const top=a.style==='top';
        m.type=a.links.length===1?(top?'arcade':'key'):(top?'top-group':'button');
      }else if(old==='switch'&&a.style==='rocker')m.type='rocker';
      else if(['bar','gauge','text'].includes(old)){
        const face=old==='bar'?a.chartStyle:old==='gauge'?a.gaugeStyle:a.textStyle;
        m.type=Object.keys(modules).find(k=>family(k)===old&&modules[k].face===face)||old;
      }
      let changed=old!==m.type;
      for(const key of retiredFields)if(Object.hasOwn(a,key)){delete a[key];changed=true;}
      for(const field of ['layout','phone']){
        const r=m[field],mobile=field==='phone';
        if(!r||validSize(m.type,r.w,r.h,mobile))continue;
        const box=constrain(r,m.type,mobile);
        const used=boards.filter(n=>n!==m&&n.spaceId===m.spaceId&&n[field]).map(n=>n[field]);
        m[field]=used.some(b=>intersects(b,box))?nextFree(used,[box.w,box.h],mobile?4:12):box;
        changed=true;
      }
      if(changed){put('module',m);touched.add(m.spaceId);}
    }
    for(const id of touched){
      const s=get('channel_space',id);
      if(s)put('channel_space',{...s,layoutVersion:version(s)+1});
    }
    put('meta',{id:'module-catalog-v1',at:Date.now()});
  });
}
const finite=(v,a,b)=>{check(Number.isFinite(v)&&v>=a&&v<=b,'量程超出范围');return v;};
function box(data,type,mobile){
  check(data&&typeof data==='object'&&axes.every(k=>Number.isInteger(data[k])),'模块位置无效');
  const [minW,minH]=minimum(type,mobile),maxW=mobile?4:12;
  check(validSize(type,data.w,data.h,mobile),'该款模块不支持此宽高组合');
  return {x:int(data.x,0,maxW-data.w,'横坐标'),y:int(data.y,0,1536-data.h,'纵坐标'),
    w:int(data.w,minW,maxW,'宽度'),h:int(data.h,minH,16,'高度')};
}
function validateLink(l,model,rows,origin){
  const type=family(model);
  check(l&&typeof l==='object','信道属性无效');
  const id=text(l.channel,120),c=rows.get(id);
  const exists=origin?.config?.links?.some(v=>v.channel===id)&&origin.type===model;
  check(c||exists,'只能关联本频道可用的信道',403);
  const field=oneOf(l.field??'value',['value','strength','active'],'属性');
  const path=text(l.path??'',64,true);
  check(!path||field==='value'&&path.split('.').every(k=>k&&!['constructor','prototype','__proto__'].includes(k)),'属性路径无效');
  const action=oneOf(l.action??'write',['signal','write','pulse','toggle'],'动作');
  const item=text(l.item??'',150,true);
  check(!item||/^[a-z0-9_.-]+:[a-z0-9_.\/-]+$/.test(item),'物品 ID 无效');
  const link={channel:id,field,path,action,label:text(l.label??'',40,true),item,stack:int(l.stack??64,1,9999,'每组数量'),
    color:color(l.color||colors[0]),labelColor:l.labelColor?color(l.labelColor):'',
    align:oneOf(l.align||'center',['left','center','right']),fontSize:int(l.fontSize??0,0,48,'按钮字号'),
    strength:int(l.strength??15,['pulse','toggle'].includes(action)?1:0,15,'强度'),ticks:int(l.ticks??20,1,1200,'脉冲时长'),
    value:text(l.value??'',1024,true),width:int(l.width??12,1,12,'按钮宽度'),height:int(l.height??52,32,180,'按钮高度')};
  if(typeof l.setPower==='boolean'&&['text','gauge','map','dialogue','logistics'].includes(type))link.setPower=l.setPower;
  if(link.setPower&&['dialogue','logistics'].includes(type))check(link.strength>0,'脉冲强度需要 1 到 15');
  if(l.list===true&&type==='stock'){
    check(!c&&exists||c?.type==='text'&&field==='value','物品清单需要文本信道');link.list=true;
  }
  if(type==='button'&&l.hint)link.hint=text(l.hint,96,true);
  check(!c&&exists||c&&acceptable(model,c,link)||exists&&origin.config.links.some(old=>old.channel===id&&old.field===field&&old.action===action),'模块与信道类型不匹配');
  if(isAnalogType(model))check(action==='signal'&&field==='strength'&&!path,'模拟拉杆仅调节激活强度');
  else if(type==='switch')check(['signal','write'].includes(action)&&link.strength>0,'开关强度需要 1 到 15');
  if(c&&type==='button'&&action==='write'&&(!exists||!origin.config.links.some(old=>old.channel===id&&old.value===link.value&&old.action===action))){
    if(c.type==='boolean')check(['true','false'].includes(link.value),'请选择开或关');
    if(c.type==='number')check(link.value!==''&&Number.isFinite(+link.value)&&Math.abs(+link.value)<=Number.MAX_SAFE_INTEGER,'按钮数值无效');
  }
  return link;
}
let icons;
function knownAvatarItem(id){
  if(!icons){
    const path=join(process.env.ITEM_ATLAS_DIR||join(root,'data','item-icons'),'catalog.json');
    try{icons=new Set(JSON.parse(readFileSync(path,'utf8')).items.filter(row=>row[2]>=0).map(row=>row[0]));}
    catch{check(false,'物品图集尚未建立');}
  }
  return icons.has(id);
}
function senderConfig(input,previous,user){
  const mode=oneOf(senderMode(input),['current','fixed'],'发送者');
  if(mode==='current')return {senderMode:mode};
  const senderName=text(input.senderName??'',32,true);
  check(senderName,'固定发送者需要名字');
  const senderAvatar=text(input.senderAvatar||'self',160);
  const out={senderMode:mode,senderName,senderAvatar};
  if(senderAvatar==='self'){
    // Another editor may save the board unchanged, but may not choose someone
    // else's account for a new or renamed sender.
    const retained=previous?.senderAvatar==='self'&&previous.senderOwner&&
      previous.senderName===senderName&&input.senderOwner===previous.senderOwner;
    check(retained||!input.senderOwner||input.senderOwner===user,'只能绑定自己的游戏头像',403);
    out.senderOwner=retained?previous.senderOwner:user;
  }else{
    check(itemAvatar(senderAvatar),'对话头像只能选择自己或物品图标');
    check(previous?.senderAvatar===senderAvatar||knownAvatarItem(senderAvatar.slice(5)),'请选择图集中的物品图标');
  }
  return out;
}
function validateModule(m,rows,old,maps,user){
  check(m&&typeof m.id==='string'&&typeof m.type==='string'&&rKey.test(m.id)&&Object.hasOwn(modules,m.type),'模块无效');
  const type=family(m.type), a=m.config;
  check(!old||old.type===m.type,'不能更换已选模块的款式');
  check(a&&!retiredFields.some(k=>Object.hasOwn(a,k)),'请在新增模块时选择款式');
  if(type==='divider')check(Array.isArray(a.links)&&!a.links.length,'分割线不绑定信道');
  else check(a&&Array.isArray(a.links)&&a.links.length<=(single.has(m.type)?1:24)&&(type==='map'||a.links.length),'请绑定模块所需的信道');
  const links=a.links.map(l=>validateLink(l,m.type,rows,old));
  const min=finite(a.min??0,-1e15,1e15),max=finite(a.max??100,-1e15,1e15);
  check(min<max,'上限必须大于下限');
  const queryInterval=['dialogue','button','divider'].includes(type)?0:int(a.queryInterval??0,0,86400,'查询间隔');
  const labels=Array.isArray(a.arrayLabels)?a.arrayLabels.slice(0,128).map(v=>text(String(v??''),80,true)):[];
  const config={skin:oneOf(a.skin||'paper',['paper','mint','ice','cream']),showName:a.showName!==false,
    surface:color(a.surface||'#fffef5'),borderColor:color(a.borderColor||'#668684'),titleColor:color(a.titleColor||'#253d46'),
    titleSize:int(a.titleSize??18,12,32,'标题字号'),radius:int(a.radius??9,0,28,'圆角'),padding:int(a.padding??14,4,32,'内边距'),shadow:oneOf(a.shadow||'soft',['none','soft','deep']),
    accent:color(a.accent||colors[0]),min,max,auto:a.auto!==false,unit:text(a.unit??'',10,true),queryInterval,
    digits:int(a.digits??0,0,5,'小数位'),points:int(a.points??30,2,120,'采样点数'),font:int(a.font??20,12,72,'字号'),
    align:oneOf(a.align||'left',['left','center','right']),columns:int(a.columns??1,1,6,'列数'),
    dimension:oneOf(a.dimension||'overworld',dimensions),mapId:text(a.mapId??'',120,true),links,
    dataMode:oneOf(a.dataMode||'auto',['auto','inventory','array']),arrayLabels:labels};
  if(type==='dialogue')Object.assign(config,senderConfig(a,old?.config,user));
  if(shareTypes.has(m.type))config.legendMode=oneOf(a.legendMode??'side',Object.keys(legends),'图例');
  if(m.type==='text')config.wood=a.wood!==false;
  if(type==='stock'){
    config.sort=oneOf(a.sort||'default',['default','desc','asc','name']);
    config.hideZero=!!a.hideZero;
  }
  if(type==='map'){
    // A blank module follows the first import. A supplied ID must still be real.
    check(!config.mapId||maps.some(o=>o.id===config.mapId)||config.mapId===old?.config.mapId,'底图不存在');
    if(!maps.length)config.mapId='';
    else if(!config.mapId)config.mapId=old?.config.mapId||defaultMapId(maps);
    config.showControls=a.showControls!==false;
    config.lockInteraction=a.lockInteraction===true;
    if(a.camera!=null){
      const view=a.camera;
      check(typeof view==='object'&&!Array.isArray(view)&&('x' in view||'k' in view),'地图视角无效');
      const fixed={};
      if('x' in view||'z' in view){
        check(Number.isFinite(view.x)&&Number.isFinite(view.z),'请同时填写中心 X 和 Z');
        fixed.x=finite(view.x,-30000000,30000000);
        fixed.z=finite(view.z,-30000000,30000000);
      }
      if('k' in view){
        check(Number.isFinite(view.k),'比例尺无效');
        fixed.k=finite(view.k,.000002,20);
      }
      config.camera=fixed;
    }
  }
  return {id:m.id,type:m.type,name:text(m.name,64),enabled:m.enabled!==false,config,
    layout:box(m.layout,m.type,false),phone:m.phone?box(m.phone,m.type,true):undefined};
}
export function saveBoard(user,spaceId,data,home=null){
  const space=get('channel_space',spaceId);
  check(space,'频道不存在',404);
  check(space.projectId?home?.projectId===space.projectId:!home,'项目布局请从项目首页保存',403);
  check(spaceAccess(space,user)==='edit','没有编辑此频道的权限',403);
  check(data.version===version(space),'频道已在别处更新，取消编辑后可载入新排布',409);
  check(Array.isArray(data.modules)&&data.modules.length+(home?.tiles.length||0)<=72,'每个频道最多放置 72 个模块');
  const allModules=all('module'),current=new Map(shape(spaceId,allModules).map(m=>[m.id,m]));
  const reserved=new Set(allModules.filter(m=>m.spaceId!==spaceId).map(m=>m.id));
  const sources=new Map(choices(space,all('channel')).map(c=>[c.id,c])),maps=all('map');
  const list=[],disabled=disabledModules();
  for(const tile of home?.tiles||[])reserved.add(tile.id);
  for(const input of data.modules){
    const old=current.get(input?.id);
    if(!old)checkModuleAddition(input?.type,disabled);
    const m=validateModule(input,sources,old,maps,user);
    if(m.type==='map'&&!admin(user)){
      const base=maps.length?(current.get(m.id)?.config.mapId||defaultMapId(maps)):'';
      check(m.config.mapId===base,'只有管理员可以更换底图',403);
    }
    check(!reserved.has(m.id),'模块标识重复');
    check(![...list,...(home?.tiles||[])].some(x=>intersects(x.layout,m.layout)||x.phone&&m.phone&&intersects(x.phone,m.phone)),'模块不能重叠');
    reserved.add(m.id);list.push(m);
  }
  for(const [id,m] of current)if(!reserved.has(id)){
    dropLayer(m);remove('module',id);
  }
  const placed=list.map((m,i)=>store(space,m,i));
  for(const map of maps)if(map.pins?.length)adoptPins(map,placed);
  space.layoutVersion=version(space)+1;put('channel_space',space);
  audit(user,'更新频道排布',space.name,space.owner||null);
  return {version:space.layoutVersion};
}
export function viewModules(spaces,rows,hosts,maps){
  const allowed=new Map(spaces.map(s=>[s.id,s]));
  const sources=new Map(rows.map(c=>[c.id,c])),gw=new Map(hosts.map(g=>[g.id,g]));
  return all('module').filter(m=>allowed.has(m.spaceId)).map(m=>{
    const reason=lockReason(m,sources,gw,maps);
    return {...m,locked:!!reason,lockReason:reason};
  }).sort((a,b)=>(a.order||0)-(b.order||0)||a.layout.y-b.layout.y||a.layout.x-b.layout.x);
}
// Legacy single-module endpoint delegates to the same validated, versioned layout.
export function saveSingle(user,method,id,data){
  const old=id&&get('module',id);
  if(id)check(old,'找不到模块',404);
  const key=data.channelId||old?.spaceId,src=get('channel',key);
  const space=get('channel_space',src?spaceOf(src):key);
  check(space&&(!old||old.spaceId===space.id),'频道无效');
  const list=inSpace(space.id).filter(m=>m.id!==id);
  let incoming;
  if(method!=='DELETE'){
    const ids=data.channelIds||old?.channelIds||(data.type==='divider'?[]:[key]);
    check(Array.isArray(ids)&&ids.length<=24,'信道列表无效');
    const values=ids.map(i=>get('channel',i));check(values.every(Boolean),'信道不存在');
    const chosen=typed(data.type||old?.type||'value',values[0]);
    const type=chosen==='map'&&values.some(c=>c.type!=='map')?'text':chosen;
    check(Object.hasOwn(modules,type),'模块类型无效');
    const m=staticModule(type,data.name||old?.name||modules[type].name,values,
      data.layout||old?.layout||newPosition(list,type,modules[type].size),id||newId('module'));
    incoming={...m,enabled:data.enabled??old?.enabled??true,config:{...m.config,...old?.config,links:m.config.links,...data.config}};
    list.push(incoming);
  }
  saveBoard(user,space.id,{version:version(space),modules:list});
  if(!incoming)return {};
  return {module:{...get('module',incoming.id),channelId:key}};
}
