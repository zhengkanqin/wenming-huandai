import {get,put,remove,all,check,db,text,newId,int,oneOf,color,userNames,audit,administrator,dimensions,admin,rights,spaceOf} from './core.mjs';
import {purgeSpace} from './space-cleanup.mjs';
import {analyze,people,taskLabels,taskHeaders,indexTasks,waitingFor,canReport} from '../public/workflow.js';
import {bindImage,removePhoto,projectResources,retireProjectFiles} from './project-files.mjs';
import {pruneGrants,listSheets} from './project-sheets.mjs';
import {transaction} from './core.mjs';
import {saveBoard,inSpace} from './boards.mjs';
import {disabledModules,checkModuleAddition} from './module-policy.mjs';
import {reindex} from './routing.mjs';
import {retireGateway} from './channels.mjs';

import {intersects,validSize} from '../public/layout.js';
import {homeDefaults,readHome} from '../public/project-home.js';

db.exec(`CREATE TABLE IF NOT EXISTS oa_reports(
 id INTEGER PRIMARY KEY AUTOINCREMENT, project TEXT NOT NULL, task TEXT, json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS oa_report_feed ON oa_reports(project,id);
CREATE INDEX IF NOT EXISTS oa_report_task ON oa_reports(project,task,id);`);
const insertReport=db.prepare('INSERT INTO oa_reports(project,task,json) VALUES(?,?,?)');
const projectReports=db.prepare('SELECT id,json FROM oa_reports WHERE project=? AND id<? ORDER BY id DESC LIMIT 31');
const taskReports=db.prepare('SELECT id,json FROM oa_reports WHERE project=? AND task=? AND id<? ORDER BY id DESC LIMIT 31');
const unique=arr=>[...new Set(arr)];
const isManager=(p,user)=>p.owner===user||user===administrator;
function accounts(rows){
  const users=userNames();
  check(Array.isArray(rows)&&rows.length<=users.length&&rows.every(name=>users.includes(name)),'请勾选有效的玩家');
  return unique(rows);
}
function normalize(p){
  // Older projects only recorded the current manager. Keep this identity across future transfers.
  p.createdBy??=p.owner;
  p.gallery??=[];p.flowVersion??=1;p.columns??=[];
  p.cover??=p.gallery.find(item=>item.type==='image')?.asset||'';
  p.coverPosition??='center center';
  p.projectSpaceId??='project-home-'+p.id;
  p.projectClassId??=newId('class');
  p.homeLayout=readHome(p);
  p.members=unique([p.owner,...(p.members??p.tasks.flatMap(people))]);
  for(const t of p.tasks){
    t.assignees=people(t);t.assignee=t.assignees[0];t.dependencies??=[];t.fields??={};t.history??=[];
  }
  return p;
}
// Remove archived bindings from all live queries, including gateway polling.
// This record stays server-side and is never part of a project detail response.
function suspendProject(p){
  const gateway=all('gateway').filter(g=>g.hostClassId===p.projectClassId);
  const channel=all('channel').filter(c=>spaceOf(c)===p.projectSpaceId);
  const ids=new Set(channel.map(c=>c.id));
  const rows={gateway,channel,module:inSpace(p.projectSpaceId),
    subscription:all('subscription').filter(s=>s.spaceId===p.projectSpaceId||ids.has(s.channelId))};
  for(const g of gateway)retireGateway(g.id);
  for(const c of channel)reindex({id:c.id});
  for(const [kind,list] of Object.entries(rows))for(const row of list)remove(kind,row.id);
  put('project_archive',{id:p.id,rows});
}
function restoreProject(p){
  const saved=get('project_archive',p.id);
  if(!saved)return;
  for(const [kind,list] of Object.entries(saved.rows))for(const row of list){
    check(!get(kind,row.id),'项目频道标识发生冲突',409);
    if(kind==='gateway')Object.assign(row,{seen:0,owner:p.owner,hostClassName:p.name+' 项目频道 主机类'});
    if(kind==='channel'){
      Object.assign(row,{owner:p.owner,version:row.version+1,refreshRequestedAt:0});
      reindex(row);
    }
    put(kind,row);
  }
  remove('project_archive',p.id);
}
function syncProjectSpace(p){
  const row=get('channel_space',p.projectSpaceId);
  if(p.status==='archived'){
    if(row){
      suspendProject(p);
      remove('channel_space',p.projectSpaceId);
    }
    return;
  }
  if(!row)restoreProject(p);
  if(row&&row.layoutVersion>p.homeLayout.version)p.homeLayout.version=row.layoutVersion;
  const space={id:p.projectSpaceId,name:p.name+' 项目频道',ownerClassId:p.projectClassId,
    visibility:'project',owner:p.owner,projectId:p.id,layoutVersion:p.homeLayout.version||1,createdAt:p.createdAt};
  if(row&&(row.owner!==p.owner||row.name!==space.name)){
    for(const g of all('gateway'))if(g.hostClassId===p.projectClassId)
      put('gateway',{...g,owner:p.owner,hostClassName:space.name+' 主机类'});
    for(const c of all('channel'))if(spaceOf(c)===p.projectSpaceId&&c.owner!==p.owner)
      put('channel',{...c,owner:p.owner,version:c.version+1});
  }
  if(JSON.stringify(row)!==JSON.stringify(space))put('channel_space',space);
}
export function initProjectSpaces(){
  transaction(()=>{
    for(const row of all('project')){
      const before=JSON.stringify([row.projectSpaceId,row.projectClassId,row.homeLayout]);
      normalize(row);
      if(before!==JSON.stringify([row.projectSpaceId,row.projectClassId,row.homeLayout]))put('project',row);
      syncProjectSpace(row);
    }
    heads=null;
  });
}
export function getProject(id){
  const p=get('project',id);
  check(p,'项目不存在',404);
  normalize(p);
  const space=get('channel_space',p.projectSpaceId);
  if(space)p.homeLayout.version=Math.max(p.homeLayout.version,space.layoutVersion||1);
  return p;
}
// Keep documents, sheet ACLs, geometry and reports out of CCT and channel refreshes.
let heads;
export function projectList(){
  heads??=all('project').map(normalize).map(p=>{
    const index=indexTasks(p.tasks);
    return {
      id:p.id,name:p.name,owner:p.owner,createdBy:p.createdBy,members:p.members,description:p.description,status:p.status,
      version:p.version,updatedAt:p.updatedAt,createdAt:p.createdAt,theme:p.theme,
      cover:p.cover,coverPosition:p.coverPosition,
      tasks:p.tasks.map(t=>({id:t.id,title:t.title,assignee:t.assignee,assignees:t.assignees,
        progress:t.progress,status:t.status,due:t.due,version:t.version,
        ...(waitingFor(t,index).length?{waiting:true}:{})}))
    };
  }).sort((a,b)=>b.updatedAt-a.updatedAt);
  return heads;
}
export function projectDetail(p,user){
  return {...p,boardModules:p.status==='active'?inSpace(p.projectSpaceId):[],manage:isManager(p,user),resources:projectResources(p.id),sheets:listSheets(p,user)};
}
export function getReports(p,before,task){
  const key=int(before,1,Number.MAX_SAFE_INTEGER,'记录序号');
  const rows=task?taskReports.all(p.id,task,key):projectReports.all(p.id,key);
  const reports=rows.slice(0,30).map(row=>({id:row.id,...JSON.parse(row.json)}));
  // Preserve reports created before the shared timeline was introduced.
  if(rows.length<=30){
    const older=p.tasks.filter(t=>!task||t.id===task).flatMap(t=>t.history.filter(h=>!h.id).map(h=>({...h,task:t.id,title:t.title})));
    reports.push(...older.sort((a,b)=>b.at-a.at));
  }
  return {reports,next:rows.length>30?reports[29].id:null};
}
function photos(data,user,p){
  const ids=data.photos??[];
  check(Array.isArray(ids)&&ids.length<=9,'每次汇报最多 9 张图片');
  return ids.map(id=>bindImage(id,p.id,user,'report'));
}
function report(p,user,data,t){
  check(canReport(p,user,t,isManager(p,user)||admin(user)),p.members.includes(user)?
    '只有指定负责人或管理员可以汇报任务':'只有项目成员可以汇报进展',403);
  const entry={actor:user,at:Date.now(),note:text(data.note??'',800,true),photos:photos(data,user,p)};
  if(t)Object.assign(entry,{task:t.id,title:t.title,assignees:t.assignees,assignee:t.assignee,status:t.status,progress:t.progress});
  else check(entry.note||entry.photos.length,'请填写进展或添加图片');
  const id=Number(insertReport.run(p.id,t?.id||null,JSON.stringify(entry)).lastInsertRowid);
  if(t){t.history.unshift({id,...entry});t.history.length=Math.min(30,t.history.length);}
  return {id,...entry};
}
const customColumns=(value,old=[])=>{
  if(value==null)return [];
  check(Array.isArray(value)&&value.length<=12,'自定义列最多 12 项');
  const seen=new Set();
  return value.map(c=>{
    const id=c?.id||newId('col');
    check(!seen.has(id)&&(!c?.id||old.some(o=>o.id===id)),'自定义列无效');
    seen.add(id);return {id,name:text(c?.name,32),type:'text'};
  });
};
function setColumns(p,columns,current){
  p.columns=columns;
  for(const task of p.tasks){
    task.fields=Object.fromEntries(columns.map(c=>[c.id,task.fields?.[c.id]??'']));
    if(task!==current)task.version++;
  }
}
function assignmentColumns(p,task,data){
  const rows=data.columns;
  const required=new Set(Object.keys(taskLabels));
  check(Array.isArray(rows)&&rows.length<=12+required.size,'自定义列最多 12 项');
  const systems=[],custom=[];
  for(const [position,row] of rows.entries()){
    if(row?.system==null){custom.push(row);continue;}
    check(required.delete(row.system)&&row.id==null&&row.value==null,'系统列无效');
    systems.push({system:row.system,name:text(row.name,32),position});
  }
  check(!systems.length||!required.size,'请保留所有系统列');
  const current=systems.length?taskHeaders(p):p.columns;
  const changed=rows.length!==current.length||rows.some((row,i)=>
    row?.id!==current[i].id||row?.system!==current[i].system||row?.name!==current[i].name);
  if(changed){
    check(data.projectVersion===p.version,'项目已更新，请重新核对任务列',409);
    setColumns(p,customColumns(custom,p.columns),task);
    if(systems.length)p.systemColumns=systems;
  }
  // Values and names travel together, even before a new column has an ID.
  for(const [i,column] of p.columns.entries()){
    if(custom[i].value!=null)task.fields[column.id]=text(custom[i].value,300,true);
  }
}
function dueDate(date){
  if(!date)return '';
  check(typeof date==='string'&&/^\d{4}-\d\d-\d\d$/.test(date)&&Number.isFinite(Date.parse(date))&&
    new Date(date).toISOString().slice(0,10)===date,'日期无效');
  return date;
}
const coordinate=(x,label)=>{
  check(typeof x==='number'&&Number.isFinite(x)&&Math.abs(x)<=30000000,
    label+'须为 -30000000 到 30000000 之间的有限坐标');
  return Math.trunc(x*1000)/1000;
};
function gallery(p,value,user){
  check(Array.isArray(value)&&value.length<=40,'项目最多 40 张地图和图片');
  const used=new Set(),bases=new Set(all('map').map(m=>m.id));
  const rows=value.map(a=>{
    const name=text(a?.name,64),type=oneOf(a.type,['map','image']);
    const id=a.id||newId('art'),prior=p.gallery.find(item=>item.id===id);
    check(!used.has(id)&&(!a.id||prior?.type===type),'图册已更新，请重新打开',409);
    used.add(id);
    if(type==='image'){
      const asset=prior?.asset===a.asset&&prior?prior.asset:bindImage(a.asset,p.id,user,'gallery');
      return {id,name,type,asset};
    }
    check(typeof a.mapId==='string'&&(bases.has(a.mapId)||a.mapId===''||prior?.mapId===a.mapId),'底图不存在');
    if(!admin(user)){
      const base=prior?.mapId??(bases.has('map-central')?'map-central':bases.values().next().value||'');
      check(a.mapId===base,'只有管理员可以更换底图',403);
    }
    const dimension=oneOf(a.dimension,dimensions);
    check(Array.isArray(a.pins)&&a.pins.length<=256,'每张项目地图最多 256 个标注');
    const ids=new Set();
    const pins=a.pins.map(item=>{
      const kind=oneOf(item?.kind,['point','line','area']),min={point:1,line:2,area:3}[kind];
      check(Array.isArray(item.points)&&item.points.length>=min&&item.points.length<=(min===1?1:256),'标注节点数量不正确');
      const points=item.points.map(row=>{
        check(Array.isArray(row)&&row.length===3,'坐标格式不正确');
        return row.map(v=>coordinate(v,'坐标'));
      });
      check(new Set(points.map(([x,,z])=>x+','+z)).size>=min,'标注需要不同的节点');
      const pinId=item.id||newId('mark');
      check(typeof pinId==='string'&&/^[a-z0-9-]{1,64}$/.test(pinId)&&!ids.has(pinId),'标注标识无效');
      ids.add(pinId);
      return {id:pinId,kind,label:text(item.label,128),color:color(item.color),
        ...(item.textColor?{textColor:color(item.textColor)}:{}),dimension,points};
    });
    const out={id,name,type,mapId:a.mapId,dimension,pins};
    if(a.camera){
      const {x,z,k}=a.camera;
      check(Number.isFinite(k)&&k>=.000002&&k<=20,'比例尺无效');
      out.camera={x:coordinate(x,'中心 X'),z:coordinate(z,'中心 Z'),k};
    }
    return out;
  });
  check(Buffer.byteLength(JSON.stringify(rows))<=1536*1024,'项目图册过大，请减少标注节点');
  return rows;
}
function details(p,data,user,create=false){
  if(create)p.owner=user;
  if(create||data.name!=null)p.name=text(data.name,72);
  if(data.description!=null)p.description=text(data.description,500,true);
  if(data.theme!=null)p.theme=oneOf(data.theme,['rail','town','harbor','field','mill'],'项目标识');
  if(!create&&data.owner!=null)p.owner=oneOf(data.owner,userNames(),'项目负责人');
  if(data.members!=null||data.owner!=null){
    const members=unique([p.owner,...accounts(data.members??p.members)]);
    const ongoing=p.tasks.find(t=>t.status!=='done'&&people(t).some(w=>!members.includes(w)&&p.members.includes(w)));
    check(!ongoing,'请先调整「'+ongoing?.title+'」的负责人',409);
    p.members=members;
    if(!create)pruneGrants(p);
  }
  if(data.columns!=null)setColumns(p,customColumns(data.columns,p.columns));
  if(data.gallery!=null||data.cover!=null){
    const previous=new Set([p.cover,...p.gallery.map(a=>a.asset)].filter(Boolean));
    const rows=data.gallery!=null?gallery(p,data.gallery,user):p.gallery;
    const retained=new Set(rows.filter(a=>a.type==='image').map(a=>a.asset));
    const cover=text(data.cover??p.cover??'',80,true);
    // A cover may point at a photo in this project or a fresh upload by the
    // editor. Never accept someone else's staging file or another project's ID.
    if(cover&&!retained.has(cover)&&!previous.has(cover))bindImage(cover,p.id,user,'gallery');
    if(cover)retained.add(cover);
    for(const id of previous)if(!retained.has(id))removePhoto(p.id,id);
    p.gallery=rows;p.cover=cover;
    const positions=['left top','center top','right top','left center','center center','right center','left bottom','center bottom','right bottom'];
    if(data.coverPosition!=null)p.coverPosition=oneOf(data.coverPosition,positions,'封面位置');
  }
}
function assign(p,t,data){
  const names=accounts(data.assignees??[data.assignee]);
  check(names.length,'请至少勾选一名负责人');
  const invites=data.assignees?accounts(data.invite??[]):names;
  check(names.every(w=>p.members.includes(w)||invites.includes(w)),'请先邀请任务负责人加入项目',409);
  p.members=unique([...p.members,...names]);
  t.assignees=names;t.assignee=names[0];
}
function checkFlow(tasks){
  const {error}=analyze(tasks);
  check(!error,error,409);
}
function taskChange(p,user,method,id,data){
  const creating=method==='POST'&&!id,allowed=isManager(p,user);
  check(creating||id&&method==='PATCH','任务操作无效');
  const t=creating?{id:newId('task'),status:'todo',progress:0,note:'',fields:Object.fromEntries(p.columns.map(c=>[c.id,''])),dependencies:[],history:[],version:0}
    :p.tasks.find(a=>a.id===id);
  check(t,'找不到任务',404);
  if(creating){
    check(allowed,'只有项目负责人可以分配任务',403);
    check(p.tasks.length<200,'单个项目最多 200 项任务');
    p.tasks.push(t);
  }else check(t.version===data.version,'任务有新进展，请重新核对',409);
  const setup=creating||['assignees','assignee','title','due','dependencies','columns'].some(k=>Object.hasOwn(data,k));
  if(setup){
    check(allowed,'只有项目负责人可以编辑任务安排',403);
    if(data.columns!=null){
      check(data.fields==null,'请勿重复提交任务列');
      assignmentColumns(p,t,data);
    }
    if(creating||data.assignees!=null||data.assignee!=null)assign(p,t,data);
    if(creating||data.title!=null)t.title=text(data.title,120);
    if(creating||data.due!=null)t.due=dueDate(data.due);
    if(data.dependencies!=null){
      check(Array.isArray(data.dependencies)&&data.dependencies.length<=200,'前置任务无效');
      t.dependencies=data.dependencies;
    }
    if(creating||data.dependencies!=null)p.flowVersion++;
  }
  if(data.fields!=null)for(const c of p.columns)if(data.fields[c.id]!=null)t.fields[c.id]=text(data.fields[c.id],300,true);
  if(data.progress!=null)t.progress=int(data.progress,0,100,'进度');
  if(data.status!=null)t.status=oneOf(data.status,['todo','doing','blocked','done'],'状态');
  else if(data.progress!=null)t.status=data.progress===100?'done':data.progress?'doing':'todo';
  if(t.status==='done')t.progress=100;
  else if(t.status==='todo')t.progress=0;
  else t.progress=Math.min(99,t.progress);
  checkFlow(p.tasks);
  const update=['progress','status','note','photos'].some(k=>data[k]!=null)||(!setup&&data.fields!=null);
  check(setup||update,'请填写任务变更');
  if(update&&!creating){
    if(data.note?.trim?.())t.note=text(data.note,800,true);
    report(p,user,data,t);
  }
  t.updatedAt=Date.now();t.version++;
  audit(user,creating?'分配任务':update?'汇报任务':'调整任务',t.title);
  return t;
}
function flowChange(p,user,data){
  check(isManager(p,user),'只有负责人可以编排任务',403);
  check(p.flowVersion===data.flowVersion,'流程已更新，请重新打开',409);
  check(Array.isArray(data.nodes)&&data.nodes.length===p.tasks.length,'流程节点与任务不符');
  const rows=new Map(data.nodes.map(n=>[n?.id,n]));
  for(const t of p.tasks){
    const row=rows.get(t.id);
    check(row?.position&&Array.isArray(row.dependencies)&&row.dependencies.length<=200,'节点数据无效');
    t.position={x:int(row.position.x,-100000,100000,'横坐标'),y:int(row.position.y,-100000,100000,'纵坐标')};
    if(JSON.stringify(t.dependencies)!==JSON.stringify(row.dependencies)){t.dependencies=row.dependencies;t.version++;}
  }
  checkFlow(p.tasks);p.flowVersion++;audit(user,'编排项目流程',p.name);
}
function homeChange(p,user,data){
  check(isManager(p,user),'只有项目负责人可以编辑首页布局',403);
  check(p.status==='active','项目已归档',409);
  check(data.version===p.homeLayout.version,'项目首页已更新，请重新打开',409);
  check(Array.isArray(data.modules)&&data.modules.length<=72,'项目首页最多放置 72 个模块');
  const ids=new Set(),special=new Set(),sources=new Set(),moduleRows=new Map(all('module').map(m=>[m.id,m]));
  const disabled=disabledModules();
  let memberAccess;
  const modules=data.modules.map(input=>{
    check(input&&typeof input==='object'&&!Array.isArray(input),'首页模块无效');
    const id=text(input.id,96),kind=oneOf(input.kind,['gallery','progress','activity','signal'],'模块类型');
    check(/^[a-z0-9-]{1,96}$/.test(id)&&!ids.has(id),'首页模块标识无效或重复');ids.add(id);
    const previous=p.homeLayout.modules.find(module=>module.id===id);
    check(!previous||previous.kind===kind,'首页模块类型不能修改，请移除后重新添加');
    if(kind!=='signal'){
      if(!previous)checkModuleAddition('home-'+kind,disabled);
      check(Object.keys(input).every(k=>['id','kind','layout','phone'].includes(k)),'项目专属模块不能编辑属性');
      check(!special.has(kind),'同类首页模块最多放置一个');special.add(kind);
    }else{
      const sourceId=text(input.sourceModuleId,120),source=moduleRows.get(sourceId);
      check(!previous||previous.sourceModuleId===sourceId,'信道模块来源不能修改，请移除后重新添加');
      const sourceSpace=source&&get('channel_space',source.spaceId);
      if(!previous)check(sourceSpace&&!sourceSpace.projectId&&rights(user).spaces.get(sourceSpace.id),'信道映射模块不存在',404);
      check(!sources.has(sourceId),'信道映射模块不能重复添加');sources.add(sourceId);
      const channelIds=source?.config?.links?.map(link=>link.channel)||[];
      if(!previous){
        checkModuleAddition(source.type,disabled);
        check(channelIds.length,'请选择绑定信道的模块');
        for(const channelId of channelIds){
          const channel=get('channel',channelId);
          memberAccess??=p.members.map(rights);
          check(channel&&memberAccess.every(access=>access.see(channel)),
            '项目成员需要拥有该模块全部信道的查看权限',403);
        }
      }
    }
    function box(r,mobile){
      const type='home-'+kind;
      check(r&&typeof r==='object'&&validSize(type,r.w,r.h,mobile),'首页模块尺寸无效');
      return {x:int(r.x,0,(mobile?4:12)-r.w,'横坐标'),y:int(r.y,0,1536-r.h,'纵坐标'),
        w:int(r.w,1,12,'宽度'),h:int(r.h,1,16,'高度')};
    }
    const layout=box(input.layout,false),phone=input.phone?box(input.phone,true):undefined;
    return {id,kind,layout,phone,...(kind==='signal'?{sourceModuleId:input.sourceModuleId}:{})};
  });
  for(const [i,m] of modules.entries())for(const n of modules.slice(i+1)){
    check(!intersects(m.layout,n.layout)&&!(m.phone&&n.phone&&intersects(m.phone,n.phone)),'首页模块不能重叠');
  }
  // Grid geometry, native bindings and the optimistic version advance together.
  const boardModules=data.boardModules===undefined?inSpace(p.projectSpaceId):data.boardModules;
  const {version}=saveBoard(user,p.projectSpaceId,{version:data.version,modules:boardModules},{projectId:p.id,tiles:modules});
  p.homeLayout={version,modules};
  audit(user,'更新项目首页布局',p.name);
  return p.homeLayout;
}
function removeProject(p,user,data){
  check(isManager(p,user),'只有项目负责人可以彻底删除项目',403);
  check(p.status==='archived','请先归档项目再彻底删除',409);
  check(p.version===data.version,'项目已更新，请重新核对',409);
  const saved=get('project_archive',p.id);
  purgeSpace(p.projectSpaceId,saved?.rows,p.id);
  remove('project_archive',p.id);
  db.prepare('DELETE FROM oa_reports WHERE project=?').run(p.id);
  db.prepare('DELETE FROM oa_sheets WHERE project=?').run(p.id);
  retireProjectFiles(p.id);
  remove('project',p.id);
  audit(user,'彻底删除归档项目',p.name);
  heads=null;
  return {deleted:p.id};
}
export function projectChange(user,method,id,section,tid,data){
  const now=Date.now(),out={};
  const p=id?getProject(id):{id:newId('proj'),owner:user,createdBy:user,members:[user],description:'',columns:[],gallery:[],status:'active',tasks:[],version:0,flowVersion:1,createdAt:now};
  if(id&&method==='DELETE'&&!section)return removeProject(p,user,data);
  if(!id){
    check(method==='POST','请求方法无效',405);
    check(projectList().length<100,'项目数量已达上限');
    p.projectSpaceId='project-home-'+p.id;p.projectClassId=newId('class');p.homeLayout=homeDefaults(p,disabledModules());
    details(p,data,user,true);audit(user,'创建项目',p.name);
  }else if(!section){
    check(isManager(p,user)&&method==='PATCH','仅项目负责人可管理项目',403);
    check(p.version===data.version,'项目已更新，请重新核对',409);
    check(p.status!=='archived'||data.status==='active','请先恢复项目',409);
    if(data.status)p.status=oneOf(data.status,['active','archived']);
    details(p,data,user);audit(user,'更新项目',p.name);
  }else{
    check(p.status==='active','项目已归档',409);
    if(section==='tasks')out.task=taskChange(p,user,method,tid,data);
    else if(section==='reports'&&method==='POST'){
      out.report=report(p,user,data);audit(user,'汇报项目进展',p.name);
    }else if(section==='flow'&&method==='PATCH')flowChange(p,user,data);
    else if(section==='home'&&method==='PATCH')out.homeLayout=homeChange(p,user,data);
    else check(false,'请求方法无效',405);
  }
  p.version++;p.updatedAt=now;
  syncProjectSpace(p);put('project',p);heads=null;
  return {...out,project:projectDetail(p,user)};
}
