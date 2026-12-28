import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from '../tools/test-service.mjs';
import {myTodos} from '../public/workflow.js';

test('个人待办汇总多个在建项目，包含多人指派及等待前置，跳过完成和归档',async t=>{
  const f=await fixture();t.after(()=>f.close());
  const owner=f.client(),member=f.client();
  await owner.login('noah');await member.login('miner2');
  const project=async name=>'projects/'+(await owner('projects',{name,members:['miner2','ivy']})).project.id;
  const a=await project('南站'),b=await project('南桥'),c=await project('旧站');
  const add=async (path,title,extra={})=>(await owner(path+'/tasks',{title,assignees:['miner2'],...extra})).task;
  const first=await add(a,'试车',{assignees:['ivy','miner2']});
  const behind=await add(a,'开通',{dependencies:[first.id]});
  await add(a,'调度',{assignees:['ivy']});
  const complete=await add(b,'测量');
  await member(b+'/tasks/'+complete.id,{version:complete.version,progress:100},'PATCH');
  const line=await add(b,'铺轨',{due:'2026-03-04'});
  await add(c,'已归档');
  await owner(c,{version:(await owner(c)).project.version,status:'archived'},'PATCH');
  const list=async()=>myTodos((await member('projects')).projects,'miner2').filter(g=>[a,b,c].includes('projects/'+g.project.id));
  const groups=await list();
  assert.equal(groups.length,2);
  const tasks=groups.find(g=>g.project.name==='南站').tasks;
  assert.deepEqual(tasks.map(r=>r.id),[first.id,behind.id]);
  assert.equal(tasks[1].waiting,true);
  assert.equal(tasks[1].dependencies,undefined);
  assert.deepEqual(groups.find(g=>g.project.name==='南桥').tasks.map(r=>r.id),[line.id]);
  await member(a+'/tasks/'+first.id,{version:first.version,status:'done'},'PATCH');
  const updated=(await list()).find(g=>g.project.name==='南站').tasks;
  assert.equal(updated.length,1);assert(!updated[0].waiting);
});

test('动态可公开阅读，非成员含 admin、移出的成员和未获指派者不能越权提交',async t=>{
  const f=await fixture();t.after(()=>f.close());
  const owner=f.client(),admin=f.client(),guest=f.client(),member=f.client();
  await owner.login('noah');await admin.login('admin');await guest.login('miner2');await member.login('ivy');
  const p=(await owner('projects',{name:'北港',members:['ivy']})).project;
  const path='projects/'+p.id;
  const {task}=await owner(path+'/tasks',{title:'装卸',assignees:['noah']});
  await member(path+'/reports',{note:'港口就绪'});
  for(const client of [guest,admin]){
    await client(path+'/reports',{note:'尝试汇报'},'POST',403);
    await client(path+'/tasks/'+task.id,{version:task.version,note:'尝试写入任务'},'PATCH',403);
    assert.deepEqual((await client(path+'/reports')).reports.map(h=>h.note),['港口就绪']);
  }
  await member(path+'/tasks/'+task.id,{version:task.version,progress:30},'PATCH',403);
  await owner(path,{version:(await owner(path)).project.version,members:[]},'PATCH');
  await member(path+'/reports',{note:'已被移除'},'POST',403);
  await owner(path+'/reports',{note:'负责人汇报'});
  assert.equal((await member(path+'/reports')).reports.length,2);
});
