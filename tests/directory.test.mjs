import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from '../tools/test-service.mjs';
import {directory,searchTree,signalState,pathKey,shared} from '../public/directory.js';

test('共用电脑分频道显示，按外设区分同名，不重复列出已绑定的物理信道',()=>{
  const host={id:'pc',hostClassId:'same',name:'总控',computer:3,scanned:true,devices:[
    {side:'front',channels:['wire','other','any','AB']},{side:'back',channels:['WIRE','Any','AB','AB']}]};
  const defs=[['a','wire','front','public'],['b','other','','workshop'],['c','any','','public']];
  const snap={user:{name:'member'},gateways:[host],controlPlane:{channels:['workshop','public'].map(id=>({id,ownerClassId:'same',canEdit:true,name:id,visibility:'public'})),
    modules:[{spaceId:'workshop',config:{links:[{channel:'a'}]}}]},
    channels:defs.map(([id,binding,side,spaceId])=>({id,name:'名称'+id,spaceId,binding,side,gateway:'pc',reported:true,enabled:true,active:true,strength:13}))};
  const {roots,byKey}=directory(snap,()=>true);
  assert.deepEqual(roots.map(r=>r.sid),['public','workshop']);
  assert.equal(roots[0].mapped,2);assert.equal(roots[1].mapped,2);
  assert.equal(roots[0].pending,3);
  assert.deepEqual(roots[0].hosts[0].signals.filter(l=>!l.c).map(k=>[k.side,k.binding]),[['back','WIRE'],['front','AB'],['back','AB']]);
  assert.equal(byKey.get(pathKey('workshop','pc','a')).alias,true);
  assert.equal(byKey.get(pathKey('public','pc','c')).state.label,'同名信道冲突');
  assert.equal(byKey.get(pathKey('public','pc','a')).state.power,13);
  assert.equal(byKey.get(pathKey('public','pc','a')).state.kind,'on');
  assert.equal(searchTree(roots,'名称b').length,1);
  assert.equal(searchTree(roots,'名称b')[0].hosts[0].signals.length,1);
  assert.equal(searchTree(roots,'#3').length,2);
  assert.equal(searchTree(roots,'后方')[0].hosts[0].signals.length,2);
  assert.equal(searchTree(roots,'zz').length,0);
});
test('失效灯关闭，有效且未激活、尚未上报、待映射单独区分',()=>{
  const c={binding:'a',enabled:true,reported:true,active:false};
  assert.equal(signalState(null,{},true).kind,'pending');
  assert.equal(signalState(c,{},true,1).kind,'idle');
  assert.equal(signalState(c,{},true,0).kind,'off');
  for(const patch of [{enabled:false},{error:'missing_channel'},{reported:false},{error:'ambiguous_bridge'}]){
    assert.equal(signalState({...c,active:true,...patch},{},true,1).kind,'off');
  }
  assert.equal(signalState(c,{revoked:true},true).kind,'off');
  assert.equal(signalState(c,{},false,1).kind,'off');
});

test('单信道访问、日志、上报与重新绑定',async t=>{
  const f=await fixture();t.after(()=>f.close());
  const admin=f.client(),owner=f.client(),member=f.client(),other=f.client(),gw=f.client('private-miner2');
  await admin.login('admin');await owner.login('miner2');await member.login('noah');await other.login('builder2');
  const endpoint='private-miner2',dev={side:'front',channels:['温度','secret','待配置']};
  const channel=async(name,access='members',spaceId=endpoint)=>(await owner('channels',{name,type:'number',side:'front',binding:name,access,spaceId})).channel;
  let signal=await channel('温度');
  const secret=await channel('secret','read');
  const target=()=> 'channels/'+encodeURIComponent(signal.id);
  const row=async m=>(await m.snapshot()).channels.find(c=>c.id===signal.id);
  const sample=(v,revision=1,extra={})=>gw('gateway/sync',{instance:'signals',computer:23,devices:[dev],channels:[
    {id:signal.id,name:signal.binding,side:signal.side,version:signal.version,value:v,active:true,strength:7,present:true,revision,...extra}]});
  const getLog=async (who,kind='all')=>(await who(target()+'/logs?kind='+kind)).events;
  const issue=(who,status=200)=>who('channels/write',{id:signal.id,requestId:crypto.randomUUID(),value:55,version:signal.version},'POST',status);
  const allow=(user,permission,channelId=signal.id)=>owner('control/subscriptions',{user,permission,channelId});
  const perm=(id,permission)=>owner('control/subscriptions/'+id,{permission},'PATCH');
  const drop=id=>owner('control/subscriptions/'+id,{},'DELETE');
  const ack=q=>gw('gateway/ack',{id:q.id,lease:q.lease,ok:true});
  await t.test('相同值、心跳及重复错误不刷日志，记录状态变化、强度变化与恢复',async()=>{
    await sample(26);await sample(26,2);await sample(26,3,{strength:8});
    await sample(26,4,{active:false,strength:8});await sample(26,5,{error:'missing_channel'});
    await sample(26,6,{error:'missing_channel'});await sample(27,7);
    const items=await getLog(owner);
    assert.equal(items.length,5);
    assert.equal(items[0].value,27);assert.equal(items[1].error,'missing_channel');
    assert.equal(items[2].active,false);assert.equal(items[3].strength,8);
    assert.equal(items[4].value,26);
    assert.equal((await getLog(admin)).length,5);
    await owner(target()+'/logs?kind=invalid',null,'GET',400);
    await other(target()+'/logs',null,'GET',403);
    await issue(other,403);
  });
  await t.test('单独查看不泄露同电脑信道，写入与编辑分别授权，撤回立即阻断',async()=>{
    const grant=(await allow('noah','view')).subscription;
    const snap=await member.snapshot(),d=directory(snap,()=>true);
    assert(!snap.controlPlane.channels.some(a=>a.id===endpoint));
    assert(!snap.channels.some(c=>c.id===secret.id));
    assert.equal(snap.gateways.find(g=>g.id===endpoint).devices,undefined);
    assert.equal(d.byKey.get(pathKey(shared,endpoint)).signals.length,1);
    assert.equal((await getLog(member)).length,5);
    await issue(member,403);
    await perm(grant.id,'write');
    const writable=await row(member);assert(writable.canWrite&&!writable.canConfigure&&!writable.canShare);
    await member(target(),{version:signal.version,name:'不能编辑'},'PATCH',403);
    await member('control/subscriptions',{channelId:signal.id,user:'builder2',permission:'write'},'POST',403);
    await issue(member);
    const q=(await sample(28,8)).commands[0];assert(q);await ack(q);
    const events=await getLog(member,'write');
    assert.equal(events.length,1);
    assert.equal(events[0].actor,'noah');assert.equal(events[0].value,55);assert.equal(events[0].status,'acked');
    for(const key of ['lease','requestId','signature','gateway','binding'])assert(!Object.hasOwn(events[0],key));
    await perm(grant.id,'edit');assert(!(await row(member)).canRoute);
    await member(target(),{version:signal.version,binding:'secret'},'PATCH',403);
    await member(target(),{version:signal.version,access:'read'},'PATCH',403);
    await member(target(),{version:signal.version},'DELETE',403);
    await member(target(),{version:signal.version,binding:'待配置'},'PATCH',403);
    signal=(await member(target(),{version:signal.version,name:'环境温度'},'PATCH')).channel;
    assert.equal(signal.name,'环境温度');assert.equal((await getLog(member,'read')).length,6);
    await drop(grant.id);assert.equal(await row(member),undefined);
    await member(target()+'/logs',null,'GET',403);
  });
  await t.test('单条仅查看覆盖频道编辑，解除后恢复继承，全局只读始终优先',async()=>{
    const all=(await allow('noah','edit',endpoint)).subscription;
    assert((await row(member)).canWrite);
    const except=(await allow('noah','view')).subscription;
    assert(!(await row(member)).canWrite);assert(!(await row(member)).canConfigure);
    await issue(member,403);await drop(except.id);assert((await row(member)).canWrite);
    await owner('control/subscriptions',{channelId:secret.id,user:'noah',permission:'write'},'POST',400);
    await owner('control/subscriptions',{channelId:endpoint,user:'builder2',permission:'write'},'POST',400);
    await member('channels/write',{id:secret.id,requestId:crypto.randomUUID(),value:6},'POST',403);
    await drop(all.id);assert.equal(await row(member),undefined);
  });
  await t.test('同类电脑的其他私有频道编辑者看不到隐藏端点，且收到空扫描后移除待映射',async()=>{
    const extra=(await admin('control/channels',{name:'对外',visibility:'private',owner:'miner2',ownerClassId:'private-miner2'})).channel;
    const sub=(await allow('builder2','edit',extra.id)).subscription;
    const snap=await other.snapshot();
    assert.deepEqual(snap.gateways.find(g=>g.id===endpoint).devices[0].channels,['待配置']);
    assert.equal(directory(snap,()=>true).byKey.get(pathKey(extra.id,endpoint)).pending,1);
    await gw('gateway/sync',{instance:'signals',computer:23,devices:[],channels:[]});
    assert.equal((await row(owner)).detected,0);
    assert.equal(directory(await other.snapshot(),()=>true).byKey.get(pathKey(extra.id,endpoint)).pending,0);
    await drop(sub.id);
  });
  await t.test('每条信道读写合计 50 条，分页、清空与重绑',async()=>{
    for(let i=0;i<122;i++)await sample(i,10+i);
    const items=await getLog(owner,'read');
    assert.equal(items.length,10);assert.equal(items[0].value,121);assert.equal(items.at(-1).value,112);
    assert.equal((await getLog(owner,'write')).length,0);
    const page=await owner(target()+'/logs?page=5',null,'GET');
    assert.equal(page.total,50);assert.equal(page.pages,5);assert.equal(page.events.at(-1).value,72);
    await member(target()+'/logs',{},'DELETE',403);
    const task=await issue(owner);
    const merged=await owner(target()+'/logs',null,'GET');
    assert.equal(merged.total,50);assert.equal(merged.events[0].kind,'write');
    await owner(target()+'/logs',null,'DELETE');
    assert.equal((await getLog(owner)).length,0);
    const claim=(await sample(23)).commands[0];assert.equal(claim.id,task.command.id);await ack(claim);
    assert.equal((await getLog(owner,'write')).length,0);
    signal=(await owner(target(),{version:signal.version,binding:'待配置'},'PATCH')).channel;
    assert.equal((await getLog(owner)).length,0);
    assert.equal((await row(owner)).present,false);
    assert(!(await owner.snapshot()).commands.some(q=>q.channel===signal.id));
    await sample(71);assert.equal((await getLog(owner)).length,1);
    await owner(target(),{version:signal.version},'DELETE');
    await owner(target()+'/logs',null,'GET',403);
  });
});

test('旧库默认订阅与个人授权区分，空用户与本人不作为可编辑的授权记录',async t=>{
  const {DatabaseSync}=await import('node:sqlite');
  const {join}=await import('node:path');
  const primary=await fixture();
  const dir=primary.dir;await primary.close();
  const db=new DatabaseSync(join(dir,'pocket.sqlite'));
  try{
    const seed=db.prepare("INSERT OR REPLACE INTO records(kind,id,json) VALUES ('subscription',?,?)");
    for(const [channelId,user] of [['public:factory',null],['private:miner2','miner2'],['public:factory','noah'],['private:miner2','noah']]){
      const id=channelId+'-'+(user||'public');
      seed.run(id,JSON.stringify({id,channelId,user,permission:channelId==='public:factory'?'view':'edit',status:'active',createdAt:Date.now()}));
    }
  }finally{db.close();}
  const fresh=await fixture({baseDir:dir});t.after(()=>fresh.close());
  const admin=fresh.client(),s=await admin.login('admin');
  assert.deepEqual(s.controlPlane.subscriptions.map(t=>t.user),['noah']);
  const snapshot=await fresh.client().login('miner2');
  assert(snapshot.channels.find(c=>c.id==='private:miner2').canEdit);
  assert(snapshot.channels.find(c=>c.id==='public:factory').canWrite);
  const ordinary=await fresh.client().login('builder2');
  assert(ordinary.channels.find(c=>c.id==='public:factory').canEdit);
  assert(!ordinary.channels.find(c=>c.id==='private:miner2'));
  const editor=await fresh.client().login('noah');
  assert(editor.channels.find(c=>c.id==='public:factory').canEdit);
  assert(editor.channels.find(c=>c.id==='private:miner2').canEdit);
});

test('新电脑按频道实际使用的主机类归档，映射的指定成员权限同样适用于车间',async t=>{
  const f=await fixture();t.after(()=>f.close());
  const admin=f.client(),miner2=f.client(),noah=f.client();
  await admin.login('admin');await miner2.login('miner2');await noah.login('noah');
  const host=(await admin('control/hosts',{spaceId:'workshop',name:'车间乙'})).host;
  assert.equal(host.hostClassId,'public-gateway');
  assert.equal(host.owner,null);
  const tree=directory(await admin.snapshot(),()=>false);
  assert(tree.byKey.has(pathKey('workshop',host.id)));
  assert(tree.byKey.has(pathKey('public',host.id)));
  assert(!tree.byKey.has(pathKey('private-rio',host.id)));
  await admin('control/hosts',{owner:'rio',spaceId:'workshop',name:'指定错误主机类'},'POST',409);
  await miner2('control/hosts',{spaceId:'workshop',name:'越权新增'},'POST',403);
  const own=(await miner2('control/hosts',{spaceId:'private-miner2',name:'私人电脑'})).host;
  assert.equal(own.owner,'miner2');
  const config={spaceId:'workshop',gateway:host.id,binding:'gate',side:'front',type:'boolean',access:'selected',name:'仓库大门',writers:['noah']};
  const {channel}=await admin('channels',config);
  assert.equal((await noah.snapshot()).channels.find(c=>c.id===channel.id).canWrite,true);
  assert.equal((await miner2.snapshot()).channels.find(c=>c.id===channel.id).canWrite,false);
});
