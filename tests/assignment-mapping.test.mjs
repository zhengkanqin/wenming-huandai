import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from '../tools/test-service.mjs';
import {directory,pathKey} from '../public/directory.js';
import {taskHeaders} from '../public/workflow.js';

async function clients(t){
  const f=await fixture();t.after(()=>f.close());
  const owner=f.client(),member=f.client();
  await owner.login('miner2');await member.login('noah');
  return {f,owner,member};
}

test('任务安排与列结构同时保存，旧值按列 ID 保留，取消或冲突无部分写入',async t=>{
  const {owner,member}=await clients(t);
  const p=(await owner('projects',{name:'工程表',members:['noah']})).project;
  const base='projects/'+p.id,path=base+'/tasks',detail=async()=>(await owner(base)).project;
  const create={title:'验收',assignees:['noah'],projectVersion:p.version,
    columns:[{name:'工区',value:'北站'},{name:'材料',value:'安山岩'},{name:'工期',value:'三天'}]};
  await owner(path,{...create,due:'invalid'},'POST',400);
  assert.deepEqual((await detail()).columns,[]);
  const a=await owner(path,create);
  const [zone,material,days]=a.project.columns;
  assert.equal(a.task.version,1);
  assert.deepEqual(a.task.fields,{[zone.id]:'北站',[material.id]:'安山岩',[days.id]:'三天'});
  const b=await owner(path,{title:'整备',assignees:['miner2'],projectVersion:a.project.version,
    columns:[{...days,value:'两天'},{...zone,name:'站点',value:'南站'},{name:'车次',value:'G1'},material]});
  const train=b.project.columns[2];
  assert.deepEqual(b.project.columns.map(c=>c.name),['工期','站点','车次','材料']);
  assert.deepEqual(b.project.tasks[0].fields,{...a.task.fields,[train.id]:''});
  assert.equal(b.project.tasks[0].version,2);assert.equal(b.task.version,1);
  assert.equal(b.task.fields[zone.id],'南站');assert.equal(b.task.fields[material.id],'');
  await owner(path,{...create,columns:[]},'POST',409);
  await member(path+'/'+a.task.id,{version:2,projectVersion:b.project.version,columns:[]},'PATCH',403);
  await owner(path,{...create,projectVersion:b.project.version,columns:[days,days]},'POST',400);
  await owner(path,{...create,projectVersion:b.project.version,columns:[{name:'不存在',id:'anything'}]},'POST',400);
  await owner(path,{...create,projectVersion:b.project.version,columns:Array(13).fill({name:'列'})},'POST',400);
  await owner(path,{...create,projectVersion:b.project.version,columns:[{name:'字段',value:'X'.repeat(301)}]},'POST',400);
  assert.deepEqual((await detail()).tasks,b.project.tasks);
  const c=await owner(path+'/'+b.task.id,{version:1,projectVersion:b.project.version,
    columns:[{...zone,name:'区域',value:'东站'},train]},'PATCH');
  assert.deepEqual(c.project.tasks[0].fields,{[zone.id]:'北站',[train.id]:''});
  assert.deepEqual(c.task.fields,{[zone.id]:'东站',[train.id]:'G1'});
  assert.equal(c.task.version,2);assert.equal(c.task.history.length,0);
  await member(path+'/'+a.task.id,{version:2,fields:{[zone.id]:'西站'}},'PATCH',409);
  const reported=await member(path+'/'+a.task.id,{version:3,fields:{[zone.id]:'西站'}},'PATCH');
  assert.equal(reported.task.fields[zone.id],'西站');assert.equal(reported.task.history.length,1);
  const d=await owner(path,{title:'无需改列',assignees:['noah'],projectVersion:c.project.version,columns:c.project.columns});
  assert.equal(d.project.tasks[0].version,reported.task.version);
  assert.equal(d.task.fields[zone.id],'');
  const headers=taskHeaders(d.project);
  const moved=headers.splice(7,1)[0];headers.splice(1,0,moved);
  headers[2].name='施工状态';
  const rearrange={version:d.task.version,projectVersion:d.project.version,columns:headers};
  const last=path+'/'+d.task.id;
  await owner(last,{...rearrange,columns:headers.slice(1)},'PATCH',400);
  await owner(last,{...rearrange,columns:[...headers,headers[0]]},'PATCH',400);
  await owner(last,{...rearrange,columns:[...headers,{system:'fake',name:'任务'}]},'PATCH',400);
  await member(last,rearrange,'PATCH',403);
  const sorted=await owner(last,rearrange,'PATCH');
  assert.deepEqual(taskHeaders(sorted.project),headers);
  assert.equal(sorted.project.tasks[0].fields[zone.id],'西站');
  assert.deepEqual(taskHeaders(await detail()),headers);
});

async function gateway(f,owner,spaceId,name){
  const {host,install}=await owner('control/hosts',{name,spaceId});
  f.keys[host.id]=JSON.parse(install.files['pocket.json']).token;
  const api=f.client(host.id),path='control/hosts/'+host.id;
  return {id:host.id,api,path,script:install.installer,all:()=>owner(path+'/map-all',{spaceId}),
    scan:(devices,channels=[])=>api('gateway/sync',{devices,channels})};
}
test('按主机实际扫描批量映射，跨主机和同机多桥并联，重复点击无副作用',async t=>{
  const {f,owner,member}=await clients(t),sid='private-miner2';
  const x=await gateway(f,owner,sid,'A'),y=await gateway(f,owner,sid,'B');
  assert.match(x.script,/动力加载器/);
  assert.match(x.script,/import.*拖入/);
  assert(x.script.includes('install-'+x.id+'.lua'));assert(!x.script.includes('install.lua'));
  const op=y.path+'/map-all',snap=()=>owner.snapshot();
  const rows=async()=>(await snap()).channels.filter(c=>c.spaceId===sid);
  const mapped=async name=>(await rows()).find(c=>c.name===name);
  const payload={spaceId:sid,devices:[{side:'left',channels:['虚构名称']}],gateway:x.id};
  assert.equal((await owner(op,payload)).created,0);
  assert.equal(await mapped('虚构名称'),undefined);
  const existing=(await owner('channels',{name:'料箱',binding:'储备',side:'left',gateway:x.id,spaceId:sid,
    access:'read',remark:'旧备注',mappingType:'array',readMode:'demand'})).channel;
  const prior=(await owner('channels',{name:'保留别名',binding:'已绑定',gateway:y.id,spaceId:sid})).channel;
  const devices=[{side:'front',channels:['料箱','动力','动力','已绑定']},{side:'right',channels:['料箱','动力','已绑定','送货']},
    {side:'bad side',channels:['非法外设']},{side:'left',channels:['名称太长'.repeat(5)]}];
  await y.scan(devices);
  await member(op,payload,'POST',403);await member(op,{spaceId:'private-noah'},'POST',403);
  await owner(op,{spaceId:'public'},'POST',403);
  const [a,b]=await Promise.all([y.all(),y.all()]);
  assert.equal(a.created+b.created,2);assert.equal(a.joined+b.joined,3);
  assert.equal(a.skipped.invalid,2);
  const stock=await mapped('料箱'),newOne=await mapped('送货'),motor=await mapped('动力');
  assert.equal(stock.id,existing.id);assert.equal(stock.routes.length,3);
  assert.deepEqual(stock.routes.map(r=>r.gateway),[x.id,y.id,y.id]);
  for(const k of ['remark','mappingType','readMode','access'])assert.equal(stock[k],existing[k]);
  assert.equal(stock.routes[0].binding,'储备');
  assert.deepEqual(motor.routes.map(r=>r.side),['front','right']);
  assert.equal(newOne.side,'right');assert.equal(newOne.mappingType,'none');
  assert.equal(newOne.readMode,'live');assert.equal(newOne.enabled,true);
  assert.equal(newOne.access,'members');assert.equal(newOne.remark,'');
  assert.equal((await mapped('保留别名')).version,prior.version);
  assert.equal(await mapped('已绑定'),undefined);assert.equal(await mapped('非法外设'),undefined);
  assert.equal((await y.api('gateway/config')).channels.length,6);
  const node=directory(await snap(),()=>true).byKey.get(pathKey(sid,y.id));
  assert.equal(node.pending,2);assert.equal(node.mapped,6);
  const before=await rows();const again=await y.all();
  assert.equal(again.created+again.joined,0);assert.deepEqual(await rows(),before);
  // One CCT computer, two named peripherals. Both routes need a command
  // and a receipt, with the revision of their own AFN bridge.
  const report=(r,i)=>({id:r.id,side:r.side,name:r.binding,version:motor.version,
    revision:7+i,present:true,value:'运行'+i,active:true,strength:13});
  await y.scan(devices,motor.routes.map(report));
  const result=await mapped('动力');
  assert.equal(result.value,'运行0');
  const sent=await owner('channels/write',{id:result.id,value:'停机',version:result.version,
    expectedRevision:7,expectedRoute:result.activeRouteId,requestId:crypto.randomUUID()});
  assert.equal(sent.command.deliveries.length,2);
  await x.scan([{side:'left',channels:['动力','调度台']}]);
  const busy=await x.all();
  assert.equal(busy.skipped.busy,1);assert.equal(busy.created,1);
  assert.equal((await mapped('动力')).version,motor.version);
  const commands=(await y.api('gateway/poll')).commands;
  assert.equal(commands.length,2);
  for(const [i,r] of motor.routes.entries()){
    const cmd=commands.find(c=>c.channel===r.id);
    assert.equal(cmd.side,r.side);assert.equal(cmd.expectedRevision,7+i);assert.equal(cmd.value,'停机');
    await y.api('gateway/ack',{id:cmd.id,lease:cmd.lease,ok:true});
  }
  assert.equal((await snap()).commands.find(c=>c.id===sent.command.id).delivered,2);
  assert.equal((await x.all()).joined,1);
  assert.equal((await mapped('动力')).routes.length,3);
  assert.equal((await y.api('gateway/poll')).commands.length,0);
  await owner(y.path,{},'DELETE');await owner(op,payload,'POST',403);
});
test('项目主机沿用项目权限，单台限制 64 路，其余保留待映射',async t=>{
  const {f,owner,member}=await clients(t);
  const project=(await owner('projects',{name:'中转站',members:['noah']})).project;
  const sid=project.projectSpaceId,pc=await gateway(f,owner,sid,'车站主机');
  await pc.scan([{side:'back',channels:Array.from({length:66},(_,i)=>'货道'+i)}]);
  await member(pc.path+'/map-all',{spaceId:sid},'POST',403);
  const r=await pc.all();assert.equal(r.created,64);assert.equal(r.skipped.full,2);
  const after=await pc.all();assert.equal(after.created+after.joined,0);assert.equal(after.skipped.full,2);
  assert.equal((await pc.api('gateway/config')).channels.length,64);
});
