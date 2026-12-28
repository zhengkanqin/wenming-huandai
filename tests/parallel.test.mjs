import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from '../tools/test-service.mjs';
import {directory,pathKey} from '../public/directory.js';

const sid='private-miner2',name='总站库存';
const row=(route,c,value,revision,extra={})=>({id:route.id,name:route.binding,side:route.side,version:c.version,present:true,value,active:true,strength:5,revision,...extra});
async function setup(t){
  const f=await fixture();t.after(()=>f.close());
  const owner=f.client(),guest=f.client();
  await owner.login('miner2');await guest.login('noah');
  const add=async name=>{
    const {host,install}=await owner('control/hosts',{name,spaceId:sid});
    f.keys[host.id]=JSON.parse(install.files['pocket.json']).token;
    return {id:host.id,api:f.client(host.id)};
  };
  const a=await add('车站 A'),b=await add('车站 B');
  const link=async (pc,binding,extra={},status=200)=>(await owner('channels',{spaceId:sid,name,side:'left',gateway:pc.id,binding,...extra},'POST',status)).channel;
  return {f,owner,guest,a,b,link};
}
test('两台模拟网关经 HTTP 接入，同名按频道并联、独立回执、切换和解绑',async t=>{
  const {f,owner,guest,a,b,link}=await setup(t);
  const first=await link(a,'铁锭',{type:'number',remark:'车站货场',access:'members',unit:'个'});
  const id=first.id,path='channels/'+id,read=async()=>(await owner.snapshot()).channels.find(c=>c.id===id);
  const admin=f.client();await admin.login('admin');
  const {module}=await admin('control/modules',{channelId:id,type:'gauge',name:'库存读数'});
  let c=await link(b,'东站',{joinId:id,joinVersion:1,mappingType:'dialogue',access:'read',enabled:false,remark:'不可覆盖',readMode:'demand'});
  assert.equal(c.id,id);assert.equal(c.type,'number');assert.equal(c.enabled,true);assert.equal(c.access,'members');
  assert.equal(c.remark,first.remark);assert.equal(c.unit,'个');assert.equal(c.readMode,'live');
  assert.equal(c.routing,'parallel');assert.equal(c.routes.length,2);
  const [x,y]=c.routes;
  const sync=(pc,route,v,rev,extra={})=>pc.api('gateway/sync',{channels:[row(route,c,v,rev,extra)],devices:[{side:'left',channels:[route.binding]}]});
  const call=(who,val=55,rev=4,rid=x.id)=>who('channels/write',{id,requestId:crypto.randomUUID(),version:c.version,expectedRevision:rev,expectedRoute:rid,value:val},'POST',409);
  await t.test('仅同一频道合并，防止权限和配置越界，两个目录显示同一逻辑信道',async()=>{
    const other=(await guest('channels',{spaceId:'private-noah',name,binding:'铁锭',side:'right'})).channel;
    assert.notEqual(other.id,id);assert(!other.routes);
    await link(a,'铁锭',{},400);
    await link(b,'其他',{joinId:id,joinVersion:1},409);
    await owner(path,{version:1,remark:'旧版'},'PATCH',409);
    await owner('control/subscriptions',{channelId:id,user:'noah',permission:'edit'});
    await guest(path,{version:c.version,routeId:y.id,binding:'偷换'},'PATCH',403);
    await guest(path,{version:c.version,routeId:x.id},'DELETE',403);
    const report=await sync(b,y,22,40);assert.equal(report.accepted,1);
    assert.equal((await read()).value,22);
    await sync(a,x,11,4);await sync(b,y,33,41);
    const snap=await owner.snapshot(),view=await read(),tree=directory(snap,h=>!!h.seen);
    assert.equal(view.value,11);assert.equal(view.gateway,a.id);assert.equal(view.activeRouteId,x.id);
    assert(!('value' in view.routes[1]));assert.equal(snap.channels.filter(r=>r.name===name).length,1);
    assert.equal(tree.byKey.get(pathKey(sid,b.id,y.id)).c.id,id);
    assert.equal(tree.byKey.get(pathKey(sid,a.id)).pending,0);
    assert.equal(tree.byKey.get(pathKey(sid,b.id)).pending,0);
    const granted=(await guest.snapshot());
    assert.equal(granted.gateways.filter(h=>[a.id,b.id].includes(h.id)).length,2);
    assert(granted.gateways.filter(h=>[a.id,b.id].includes(h.id)).every(h=>!h.devices));
    assert.equal((await owner(path+'/logs')).total,2);
    await call(owner,44,41);await call(owner,44,4,y.id);
  });
  await t.test('一次写入按两端各自的版本下发，命令与回执重放均去重，部分失败可见',async()=>{
    const payload={id,version:c.version,expectedRevision:4,expectedRoute:x.id,value:56,requestId:crypto.randomUUID()};
    const q=(await owner('channels/write',payload)).command;
    assert.equal(q.deliveries.length,2);
    const left=(await a.api('gateway/poll')).commands[0],right=(await b.api('gateway/poll')).commands[0];
    assert.equal(left.expectedRevision,4);assert.equal(right.expectedRevision,41);
    assert.equal(left.channel,x.id);assert.equal(right.channel,y.id);
    assert.match(right.id,/^cmd-[\da-f-]{36}$/);assert.notEqual(left.id,right.id);
    const dupe=(await owner('channels/write',payload)).command;assert.equal(dupe.id,q.id);
    assert(dupe.deliveries.every(d=>!d.lease));
    await owner(path,{version:c.version,remark:'运行中'},'PATCH',409);
    assert.equal((await b.api('gateway/poll')).commands.length,0);
    const ack={id:left.id,lease:left.lease,ok:true};
    await b.api('gateway/ack',ack,'POST',404);
    await a.api('gateway/ack',ack);
    assert((await a.api('gateway/ack',ack)).duplicate);
    await b.api('gateway/ack',{id:right.id,lease:right.lease,ok:false,error:'版本冲突'});
    const finished=(await owner.snapshot()).commands.find(entry=>entry.id===q.id);
    assert.equal(finished.status,'partial');assert.equal(finished.delivered,1);
    assert(!finished.deliveries.some(d=>d.lease));
    const logs=(await owner(path+'/logs?kind=write')).events;
    assert.equal(logs.length,1);assert.equal(logs[0].targets[1].error,'版本冲突');
    const undo=(await owner('channels/pulse',{id,ticks:10,strength:15,requestId:crypto.randomUUID()})).command;
    await owner('commands/'+undo.id,{},'DELETE');
    for(const pc of [a,b])assert.equal((await pc.api('gateway/poll')).commands.length,0);
  });
  await t.test('共享修改、主路非法/恢复、按需只发一份、主机作废与解绑都保留模块',async()=>{
    c=(await owner(path,{version:c.version,routeId:y.id,remark:'所有货场',readMode:'demand'},'PATCH')).channel;
    const conf=async pc=>(await pc.api('gateway/config')).channels[0];
    for(const pc of [a,b]){const cfg=await conf(pc);assert.equal(cfg.version,c.version);assert.equal(cfg.read,false)}
    await owner(path+'/refresh',{});
    assert((await conf(a)).read);assert(!(await conf(b)).read);
    await sync(b,y,999,42,{deferred:true});
    assert((await read()).refreshRequestedAt);
    await sync(a,x,null,0,{error:'missing_channel'});
    assert((await conf(b)).read);
    await sync(b,y,42,43);
    assert.equal((await read()).value,42);assert.equal((await read()).gateway,b.id);
    assert(!(await read()).refreshRequestedAt);
    c=(await owner(path,{version:c.version,routeId:x.id,readMode:'live'},'PATCH')).channel;
    await sync(a,x,31,5);assert.equal((await read()).value,31);
    await owner('control/hosts/'+a.id,{},'DELETE');
    assert.equal((await read()).value,42);assert.equal((await read()).gateway,b.id);
    assert.deepEqual((await read()).routes.map(r=>r.gateway),[b.id]);
    await owner(path,{version:c.version,routeId:x.id,remark:'过期的表单'},'PATCH',403);
    assert.equal((await read()).remark,'所有货场');
    const survivors=directory(await owner.snapshot(),()=>true).byKey;
    assert(!survivors.has(pathKey(sid,a.id)));
    assert(survivors.has(pathKey(sid,b.id,y.id)));
    const sent=(await owner('channels/write',{id,value:57,version:c.version,requestId:crypto.randomUUID()})).command;
    assert.deepEqual(sent.deliveries.map(d=>d.gateway),[b.id]);
    const [job]=(await b.api('gateway/poll')).commands;
    assert.equal(job.channel,y.id);
    await b.api('gateway/ack',{id:job.id,lease:job.lease,ok:true});
    assert.equal((await owner.snapshot()).commands.find(q=>q.id===sent.id).status,'acked');
    const view=async()=>(await owner.snapshot()).controlPlane.modules.find(m=>m.id===module.id);
    assert(!(await view()).locked);
    await owner(path,{version:c.version},'DELETE',409);
    await owner(path,{version:c.version,routeId:x.id},'DELETE');
    const single=await read();assert.equal(single.id,id);assert(!single.routes);assert.equal(single.value,42);
    assert.equal((await conf(b)).id,id);assert(!(await view()).locked);
    await owner(path,{version:single.version},'DELETE');
    assert((await view()).locked);
  });
});

test('同一主机不同外设、重命名合并保留模块、重启后分发和首路切换',async t=>{
  const {f,owner,a,b,link}=await setup(t);
  const first=await link(a,'补货',{access:'members'});
  const original=await link(a,'补货',{name:'另一侧',side:'right',access:'members'});
  const admin=f.client();await admin.login('admin');
  const {module}=await admin('control/modules',{channelId:original.id,type:'text',name:'跨线'});
  const c=(await owner('channels/'+original.id,{name:first.name,version:1,joinId:first.id,joinVersion:1},'PATCH')).channel;
  assert.equal(c.routes.length,2);assert.equal(c.id,first.id);
  const stored=(await owner.snapshot()).controlPlane.modules.find(m=>m.id===module.id);
  assert.equal(stored.config.links[0].channel,first.id);assert.deepEqual(stored.channelIds,[first.id]);
  const group=await link(b,'南站');assert.equal(group.routes.length,3);
  const payload={id:group.id,version:group.version,requestId:crypto.randomUUID(),value:'出发'};
  const q=(await owner('channels/write',payload)).command;
  await f.close();
  const next=await fixture({baseDir:f.dir});t.after(()=>next.close());
  for(const [pc,n] of [[a,2],[b,1]]){
    const client=next.client(pc.id),cfg=(await client('gateway/config')).channels;
    const commands=(await client('gateway/poll')).commands;
    assert.equal(cfg.length,n);assert.equal(commands.length,n);
    assert.deepEqual(commands.map(d=>d.channel),cfg.map(x=>x.id));
    for(const d of commands)await client('gateway/ack',{id:d.id,lease:d.lease,ok:true});
  }
  const last=(await next.client().login('miner2')).commands.find(d=>d.id===q.id);
  assert.equal(last.status,'acked');assert.equal(last.delivered,3);
});

test('并联受保护写入等到每路首次上报版本，作废已领取的主机不影响其余目标',async t=>{
  const {owner,a,b,link}=await setup(t);
  await link(a,'一号线',{type:'number',access:'members'});
  const c=await link(b,'二号线'),[x,y]=c.routes;
  await a.api('gateway/sync',{channels:[row(x,c,400,22)]});
  const send=async value=>(await owner('channels/write',{id:c.id,version:c.version,requestId:crypto.randomUUID(),
    expectedRevision:22,expectedRoute:x.id,value})).command;
  const q=await send(404);
  assert.deepEqual((await b.api('gateway/poll')).commands,[]);
  const active=(await a.api('gateway/poll')).commands[0];assert.equal(active.expectedRevision,22);
  const standby=(await b.api('gateway/sync',{channels:[row(y,c,110,54)]})).commands[0];assert.equal(standby.expectedRevision,54);
  const second=await send(405);
  await owner('control/hosts/'+a.id,{},'DELETE');
  await b.api('gateway/ack',{id:standby.id,lease:standby.lease,ok:true});
  const more=(await b.api('gateway/poll')).commands[0];
  assert.equal(more.channel,y.id);
  await b.api('gateway/ack',{id:more.id,lease:more.lease,ok:true});
  const results=(await owner.snapshot()).commands;
  for(const [id,expected] of [[q.id,'unknown'],[second.id,'failed']]){
    const entry=results.find(x=>x.id===id);
    assert.equal(entry.status,'partial');assert.equal(entry.delivered,1);
    assert.deepEqual(entry.deliveries.map(d=>d.status),[expected,'acked']);
  }
});

test('离线目标八条队列满时不阻塞其余电脑，线上第九条仍能执行，所有路均满才拒绝',async t=>{
  const {owner,a,b,link}=await setup(t);
  await link(a,'一号线',{access:'members'});
  const c=await link(b,'二号线');
  const send=(n,status=200)=>owner('channels/signal',{id:c.id,strength:n,requestId:crypto.randomUUID()},'POST',status);
  for(let i=1;i<=8;i++)await send(i);
  await send(9,429);
  const take=async(pc,n)=>{
    const {commands}=await pc.api('gateway/poll');assert.equal(commands.length,1);
    const {id,lease,strength}=commands[0];assert.equal(strength,n);
    await pc.api('gateway/ack',{id,lease,ok:true});
  };
  for(let i=1;i<=8;i++)await take(a,i);
  const ninth=(await send(9)).command;
  assert.deepEqual(ninth.deliveries.map(d=>d.status),['pending','failed']);
  assert.match(ninth.deliveries[1].error,/已满/);
  await take(a,9);
  const report=(await owner.snapshot()).commands.find(q=>q.id===ninth.id);
  assert.equal(report.status,'partial');assert.equal(report.delivered,1);
  for(let i=1;i<=8;i++)await take(b,i);
  assert.equal((await b.api('gateway/poll')).commands.length,0);
  const more=(await send(10)).command;
  assert(more.deliveries.every(d=>d.status==='pending'));
  await take(a,10);await take(b,10);
});
