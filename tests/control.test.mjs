import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from '../tools/test-service.mjs';

test('频道控制平面管理员权限、主机作废和模块订阅', async t=>{
  const f=await fixture(); t.after(()=>f.close());
  const admin=f.client(), user=f.client();
  await admin.login('admin'); await user.login('miner2');
  const control=await admin('control');
  assert(control.control.hostClasses.length>=8);
  await user('control',null,'GET',403);
  const created=(await admin('control/hosts',{name:'联调主机',owner:'admin',kind:'private'},'POST')).host;
  assert(created.token);
  assert.equal(created.hostClassId,'private-admin');
  const boot=await admin.snapshot();
  assert(!JSON.stringify(boot).includes(created.token));
  const sync=await fetch(f.base+'/api/gateway/sync',{method:'POST',headers:{authorization:'Bearer '+created.token,'content-type':'application/json'},body:JSON.stringify({gateway:created.id,instance:'test',channels:[]})});
  assert.equal(sync.status,200);
  await admin('control/hosts/'+created.id,{},'DELETE');
  const revoked=await fetch(f.base+'/api/gateway/sync',{method:'POST',headers:{authorization:'Bearer '+created.token,'content-type':'application/json'},body:JSON.stringify({gateway:created.id,instance:'test-2',channels:[]})});
  assert.equal(revoked.status,403);
  const space=(await admin('control/channels',{name:'测试频道',visibility:'public'},'POST')).channel;
  const module=(await admin('control/modules',{name:'测试地图',channelId:'public:notice',type:'map',channelIds:['public:notice']},'POST')).module;
  assert.equal(module.channelId,'public:notice');
  const sub=(await admin('control/subscriptions',{channelId:space.id,user:'miner2',permission:'view'},'POST')).subscription;
  assert.equal(sub.spaceId,space.id);
  await admin('control/modules/'+module.id,{},'DELETE');
  await admin('control/subscriptions/'+sub.id,{},'DELETE');
});

test('项目协作可扩展任务列且保持独立权限', async t=>{
  const f=await fixture(); t.after(()=>f.close());
  const owner=f.client(), member=f.client(); await owner.login('miner2'); await member.login('noah');
  const project=(await owner('projects',{name:'列测试',description:''},'POST')).project;
  const edited=(await owner('projects/'+project.id,{version:project.version,columns:[{name:'站点'},{name:'备注'}]},'PATCH')).project;
  const task=(await owner('projects/'+project.id+'/tasks',{title:'检查',assignee:'noah',due:''},'POST')).task;
  const saved=(await member('projects/'+project.id+'/tasks/'+task.id,{version:task.version,status:'doing',progress:40,note:'已到场',fields:{[edited.columns[0].id]:'东门',[edited.columns[1].id]:'待复核'}},'PATCH')).task;
  assert.equal(saved.fields[edited.columns[0].id],'东门');
  assert.equal(saved.fields[edited.columns[1].id],'待复核');
});
