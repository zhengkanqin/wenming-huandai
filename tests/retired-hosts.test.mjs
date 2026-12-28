import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from '../tools/test-service.mjs';
import {directory,pathKey,searchTree} from '../public/directory.js';

test('作废主机立即从管理目录、普通频道、授权与映射候选移除，重启和主机替换保留权限',async t=>{
  const f=await fixture();
  t.after(()=>f.close());
  const owner=f.client(),guest=f.client(),admin=f.client();
  await owner.login('miner2');await guest.login('noah');await admin.login('admin');
  const {channel:space}=await owner('control/channels',{name:'独立车库'});
  const spaceId=space.id;
  const add=async name=>{
    const {host,install}=await owner('control/hosts',{spaceId,name});
    f.keys[host.id]=JSON.parse(install.files['pocket.json']).token;
    return host;
  };
  const old=await add('原车库电脑'),pc=f.client(old.id);
  await pc('gateway/sync',{devices:[{side:'left',channels:['门状态','未绑定']}],channels:[]});
  const {channel:m}=await owner('channels',{spaceId,gateway:old.id,binding:'门状态',name:'一号门',access:'read',remark:'原配置'});
  await owner('control/subscriptions',{channelId:m.id,user:'noah',permission:'view'});
  const {module}=await admin('control/modules',{name:'车库',type:'text',channelId:m.id});
  const hostsIn=plane=>plane.hostClasses.find(h=>h.id===space.ownerClassId)?.hostCount;
  assert.equal(hostsIn((await owner.snapshot()).controlPlane),1);
  assert((await guest.snapshot()).gateways.some(h=>h.id===old.id));
  await owner('control/hosts/'+old.id,{revoked:true},'PATCH');
  for(const api of [admin,owner,guest]){
    const state=await api.snapshot(),p=state.controlPlane;
    assert(!state.gateways.some(h=>h.id===old.id));
    assert(!p.hosts.some(h=>h.id===old.id));
    assert(!state.channels.some(c=>c.id===m.id));
    assert(!p.mappings.some(c=>c.gateway===old.id));
    assert(!JSON.stringify(p.unbound).includes(old.id));
    const tree=directory(state,()=>true);
    assert.equal(searchTree(tree.roots,old.name).length,0);
    assert(!tree.byKey.has(pathKey(spaceId,old.id)));
    if(api===guest){
      assert(!p.unbound.some(c=>c.id===m.id));
      assert(!tree.roots.some(n=>n.sid==='@shared'));
    }else{
      assert.equal(hostsIn(p),0);
      assert(p.modules.find(a=>a.id===module.id).locked);
      assert(p.unbound.some(c=>c.id===m.id));
    }
  }
  const direct=(await admin('control')).control;
  assert.equal(hostsIn(direct),0);
  assert(!direct.hosts.some(h=>h.id===old.id));
  assert(!direct.mappings.some(c=>c.id===m.id));
  await pc('gateway/config',null,'GET',403);
  await owner('control/hosts/'+old.id+'/install',null,'GET',403);
  await owner('control/hosts/'+old.id+'/map-all',{spaceId},'POST',403);
  const next=await add('新车库电脑');
  const replacement=(await owner('channels',{spaceId,gateway:next.id,binding:'新控制器',name:m.name,
    routing:'parallel',joinId:m.id,joinVersion:m.version,access:'members'})).channel;
  assert.equal(replacement.id,m.id);
  assert.equal(replacement.gateway,next.id);
  assert(!replacement.routes);
  assert.equal(replacement.access,'read');assert.equal(replacement.remark,m.remark);
  assert(!(await owner.snapshot()).controlPlane.modules.find(a=>a.id===module.id).locked);
  assert(!(await guest.snapshot()).channels.find(c=>c.id===m.id).canWrite);
  await f.close();
  const reboot=await fixture({baseDir:f.dir});t.after(()=>reboot.close());
  const after=await reboot.client().login('admin');
  assert(!after.gateways.some(h=>h.id===old.id));
  assert.equal(hostsIn(after.controlPlane),1);
  assert.equal(after.channels.find(c=>c.id===m.id).gateway,next.id);
  await reboot.client(old.id)('gateway/poll',null,'GET',403);
});

test('项目归档恢复不显示作废主机，独立频道没有活跃映射时可由负责人删除',async t=>{
  const f=await fixture();t.after(()=>f.close());
  const owner=f.client();await owner.login('miner2');
  const {project:p}=await owner('projects',{name:'河港站'});
  const {channel:s}=await owner('control/channels',{name:'独立车站'});
  for(const spaceId of [p.projectSpaceId,s.id]){
    const {host}=await owner('control/hosts',{spaceId,name:'旧主机'});
    await owner('channels',{name:'站台',binding:'站台',gateway:host.id,spaceId});
    await owner('control/hosts/'+host.id,{},'DELETE');
  }
  const url='projects/'+p.id;
  const archived=(await owner(url,{version:p.version,status:'archived'},'PATCH')).project;
  await owner(url,{version:archived.version,status:'active'},'PATCH');
  const tree=directory(await owner.snapshot(),()=>true);
  for(const id of [p.projectSpaceId,s.id]){
    const n=tree.byKey.get(pathKey(id));
    assert.equal(n.hosts.length,0);assert.equal(n.mapped,0);assert.equal(n.pending,0);
  }
  await owner('control/channels/'+s.id,{},'DELETE');
  const after=await owner.snapshot();
  assert(!after.controlPlane.channels.some(a=>a.id===s.id));
  assert(!after.controlPlane.unbound.some(a=>a.spaceId===s.id));
});
