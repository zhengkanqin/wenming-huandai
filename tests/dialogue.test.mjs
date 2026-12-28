import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {fixture} from '../tools/test-service.mjs';
import {makeModule} from '../public/layout.js';

test('对话发送者按账号或固定配置生成，两个账号交叉发送并检查网关实收字段',async t=>{
  const f=await fixture();t.after(()=>f.close());
  const admin=f.client(),player=f.client(),gw=f.client('public-gateway');
  const s=await admin.login('admin');await player.login('miner2');
  const adminUUID='abcdef01-2345-4000-8000-000000000001',playerUUID=randomUUID();
  const {channel}=await admin('channels',{spaceId:'public',gateway:'public-gateway',name:'联络',binding:'联络',side:'back',access:'members',mappingType:'dialogue'});
  const sync=()=>gw('gateway/sync',{computer:0,instance:'dialogue-test',devices:[{side:'back',channels:['联络']}],channels:[]});
  await sync();
  const m=makeModule('dialogue',[channel],s.maps);
  let version=s.controlPlane.channels.find(x=>x.id==='public').layoutVersion;
  const save=async (actor,config,status=200)=>{
    const next={...m,config:{...m.config,...config}};
    const result=await actor('control/boards/public',{version,modules:[next]},'PUT',status);
    if(status===200){
      version=result.version;
      m.config=(await actor.snapshot()).controlPlane.modules.find(x=>x.id===m.id).config;
    }
  };
  const send=async(actor,expect,asPulse=true)=>{
    const value=JSON.stringify({name:'伪造名字',message:'  收到  ',avatar:'player:'+randomUUID()});
    await actor('channels/write',{id:channel.id,requestId:randomUUID(),moduleId:m.id,layoutVersion:version,linkIndex:0,...(asPulse?{strength:15}:{}),value});
    const commands=(await sync()).commands;
    assert.equal(commands.length,1);
    const [q]=commands;
    assert.deepEqual(JSON.parse(q.value),{...expect,message:'收到'});
    assert.equal(q.kind,asPulse?'channel.dispatch':'channel.write');
    await gw('gateway/ack',{id:q.id,lease:q.lease,ok:true});
  };
  await save(admin,{senderMode:'current'});
  await send(player,{name:'miner2'});
  await admin('control/users/admin',{gameId:'Player_One',gameUUID:adminUUID.toUpperCase()},'PATCH');
  await admin('control/users/miner2',{gameUUID:playerUUID},'PATCH');
  await send(admin,{name:'Player_One',avatar:'player:'+adminUUID});
  await send(player,{name:'miner2',avatar:'player:'+playerUUID});
  const fixed={senderMode:'fixed',senderName:'调度站',senderAvatar:'self'};
  await save(player,{...fixed,senderName:'  '},400);
  await save(player,{...fixed,senderOwner:'admin'},403);
  for(const senderAvatar of ['player:'+adminUUID,adminUUID,'item:unknown:missing','https://invalid.example/img']){
    await save(player,{...fixed,senderAvatar},400);
  }
  await save(admin,fixed);assert.equal(m.config.senderOwner,'admin');
  await send(player,{name:'调度站',avatar:'player:'+adminUUID});
  await save(player,{showName:false});
  await send(player,{name:'调度站',avatar:'player:'+adminUUID});
  await save(player,{senderName:'另一个名字'},403);
  await admin('control/users/admin',{gameUUID:''},'PATCH');
  await send(player,{name:'调度站'});
  await save(player,{senderOwner:'miner2'});
  await send(admin,{name:'调度站',avatar:'player:'+playerUUID});
  const item='item:minecraft:cut_red_sandstone';
  await save(admin,{senderAvatar:item,links:m.config.links.map(l=>({...l,setPower:false}))});
  assert(!Object.hasOwn(m.config,'senderOwner'));
  await send(player,{name:'调度站',avatar:item},false);
  await save(admin,{senderMode:'current'});
  assert(!Object.hasOwn(m.config,'senderAvatar')&&!Object.hasOwn(m.config,'senderName'));
  await send(admin,{name:'Player_One'},false);
  await player('channels/write',{id:channel.id,requestId:randomUUID(),moduleId:m.id,layoutVersion:version,linkIndex:0,value:'{"message":" "}'},'POST',400);
  assert.deepEqual((await sync()).commands,[]);
});
