import test from 'node:test';
import assert from 'node:assert/strict';
import {PNG} from 'pngjs';
import {fixture} from '../tools/test-service.mjs';
import {makeModule,lockReason} from '../public/layout.js';

test('头像只能上传原图，服务端生成 32 方格，改名保留原图，恢复默认后移除图片',async t=>{
  const f=await fixture();t.after(()=>f.close());
  const a=f.client(),guest=f.client();await a.login('miner2');
  const update=(profile,status=200)=>a('preferences',{profile},'PATCH',status);
  const encode=img=>'data:image/png;base64,'+PNG.sync.write(img).toString('base64');
  await update({pixels:Buffer.alloc(1024,180).toString('base64')},400);
  await update({pixels:null},400);
  await update({image:'https://invalid.example/test.png'},400);
  await update({cover:'data:image/png;base64,AAAA'},400);
  await update({cover:encode(new PNG({width:40,height:20}))},400);
  await update({cover:encode(new PNG({width:64,height:64}))},400);
  const source=new PNG({width:320,height:320});
  for(let i=0;i<source.data.length;i+=4)source.data.set([248,9,1,255],i);
  const cover=encode(source);
  await update({name:'东站',cover});
  const profile=(await guest('members')).profiles.miner2;
  assert.deepEqual(Object.keys(profile).sort(),['image','name']);
  const img=PNG.sync.read(await guest(profile.image.slice(5)));
  assert.equal(img.width,32);assert.equal(img.height,32);assert.deepEqual([...img.data.subarray(0,4)],[255,0,0,255]);
  const privateCover=async()=>(await a.snapshot()).controlPlane.channels.find(c=>c.id==='private-miner2').cover;
  const original=await privateCover();
  assert.match(original,/^\/api\/avatars\/miner2\/[a-f0-9]{24}\.png$/);
  assert.deepEqual(await guest(original.slice(5)),PNG.sync.write(source));
  await update({name:'西站'});assert.equal((await a.snapshot()).user.profile.image,profile.image);
  await update({item:'minecraft:apple'});assert.equal(await privateCover(),'');
  await update({item:''});assert.equal(await privateCover(),original);
  await update({cover:null});
  const cleared=await a.snapshot();
  assert.deepEqual(cleared.user.profile,{name:'西站'});
  assert.equal(await privateCover(),'');
  await guest(profile.image.slice(5),null,'GET',404);
  await guest(original.slice(5),null,'GET',404);
});

test('资料支持物品头像，游戏内 UUID 只能由管理员设置',async t=>{
  const f=await fixture();t.after(()=>f.close());
  const a=f.client(),admin=f.client();await a.login('miner2');await admin.login('admin');
  await a('preferences',{profile:{name:'松果',item:'minecraft:apple'}},'PATCH');
  assert.deepEqual((await a.snapshot()).user.profile,{name:'松果',item:'minecraft:apple'});
  assert.equal((await a('members')).profiles.miner2.item,'minecraft:apple');
  await a('preferences',{profile:{name:'松果',gameUUID:'abcdef01-2345-4000-8000-000000000001'}},'PATCH',400);
  await a('preferences',{profile:{name:'松果',item:'not-an-item'}},'PATCH',400);
  const oldRole=(await a.snapshot()).accounts.miner2;
  const result=await admin('control/users/miner2',{role:oldRole,previous:oldRole,gameUUID:'abcdef01-2345-4000-8000-000000000001',previousGameUUID:''},'PATCH');
  assert.equal(result.user.gameUUID,'abcdef01-2345-4000-8000-000000000001');
  await a('preferences',{profile:{gameId:'NewName'}},'PATCH',400);
  await a('control/users/miner2',{gameId:'NewName'},'PATCH',403);
  await admin('control/users/miner2',{gameId:'bad name'},'PATCH',400);
  await admin('control/users/miner2',{gameUUID:'broken'},'PATCH',400);
  await admin('control/users/miner2',{gameId:'Player_One',previousGameId:''},'PATCH');
  await admin('control/users/miner2',{gameId:'Brown',previousGameId:''},'PATCH',409);
  await a('preferences',{profile:{name:'松果糖'}},'PATCH');
  const profile=(await a.snapshot()).user.profile;
  assert.equal(profile.gameUUID,result.user.gameUUID);
  assert.equal(profile.gameId,'Player_One');
  assert.deepEqual((await f.client()('members')).profiles.miner2,{name:'松果糖',item:'minecraft:apple'});
  await admin('control/users/miner2',{gameId:'',gameUUID:''},'PATCH');
  assert.deepEqual((await a.snapshot()).user.profile,{name:'松果糖',item:'minecraft:apple'});
});

test('平铺授权批量提交，权限冲突回滚整批',async t=>{
  const f=await fixture();t.after(()=>f.close());
  const a=f.client(),b=f.client();await a.login('admin');await b.login('noah');
  const channelId='private:rio',batch=(client,changes,status=200)=>client('control/subscriptions',{channelId,changes},'PUT',status);
  const rows=async()=>(await a.snapshot()).controlPlane.subscriptions.filter(r=>r.channelId===channelId&&r.status==='active'&&['noah','miner2'].includes(r.user));
  const changes=['noah','miner2'].map(user=>({user,permission:'view',previous:'',id:null}));
  await batch(b,changes,403);await batch(a,changes);const current=await rows();assert.equal(current.length,2);
  const modify=current.map(({id,user})=>({id,user,previous:'view',permission:'write'}));
  await batch(a,[modify[0],changes[1]],409);assert((await rows()).every(r=>r.permission==='view'));
  await batch(a,modify);assert((await rows()).every(r=>r.permission==='write'));
  await batch(a,modify.map(r=>({...r,previous:'write',permission:''})));assert.equal((await rows()).length,0);
});

test('对话和物流只接受匹配的映射，停用或切换类型后锁定',()=>{
  for(const type of ['dialogue','logistics']){
    const a={id:'plain',type:'text',enabled:true,mappingType:'none'},b={...a,id:'b',name:'通信',mappingType:type};
    assert.equal(makeModule(type,[a]).config.links[0].channel,'');
    const m=makeModule(type,[a,b]),link=m.config.links[0];
    assert.equal(link.channel,b.id);assert.equal(link.setPower,true);
    const reason=()=>lockReason(m,new Map([[b.id,b]]),new Map(),[]);
    assert.equal(reason(),'');b.enabled=false;assert.match(reason(),/停用/);
    b.enabled=true;b.mappingType='array';assert.match(reason(),/不匹配/);
  }
});
