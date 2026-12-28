import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setTimeout as pause} from 'node:timers/promises';
import {fixture} from '../tools/test-service.mjs';

test('admin 练习主机仅在本地启用，私有可写，发信计数并恢复，重启保留',async()=>{
  let f=await fixture({adminLab:true});
  try{
    const api=f.client(),guest=f.client(),game=f.client('public-gateway');
    const original=await api.login('admin');
    const rows=s=>s.channels.filter(c=>c.spaceId==='private-admin');
    const lab=rows(original),host=original.gateways.find(g=>g.virtual);
    assert.equal(lab.length,14);
    assert(lab.every(c=>c.owner==='admin'&&c.gateway===host.id&&c.present));
    assert.equal(host.id in f.keys,false);
    assert.equal(rows(await guest.login('miner2')).length,0);
    await api('control/hosts/'+host.id+'/install',null,'GET',400);
    const id='lab:admin:switch',click='lab:admin:pulse';
    await guest('channels/write',{id,value:true,requestId:'not-authorized'},'POST',403);
    await api('channels/write',{id,value:true,expectedRevision:1,strength:14,requestId:'toggle'});
    await api('channels/pulse',{id:click,strength:7,ticks:12,requestId:'click'});
    await api('channels/pulse',{id:click,strength:7,ticks:12,requestId:'click'});
    assert.deepEqual((await game('gateway/poll')).commands,[]);
    const get=async id=>rows(await api.snapshot()).find(c=>c.id===id);
    for(let i=0;i<30&&!(await get(click)).active;i++)await pause(45);
    const p=await get(click);assert.equal(p.value,1);assert.equal(p.strength,7);
    const signal=await get(id);assert.equal(signal.value,true);assert.equal(signal.strength,14);
    assert.equal((await api.snapshot()).commands.filter(c=>c.status==='acked').length,2);
    for(let i=0;i<36&&(await get(click)).active;i++)await pause(50);
    assert.equal((await get(click)).active,false);
    const logs=await api('channels/'+encodeURIComponent(click)+'/logs');
    assert(logs.events.some(l=>l.kind==='write'&&l.status==='acked'));
    assert(logs.events.some(l=>l.kind==='read'&&l.value===1));
    await f.close();f=await fixture({adminLab:true,baseDir:f.dir});
    const again=rows(await f.client().login('admin'));
    assert.equal(again.length,lab.length);assert.equal(again.find(c=>c.id===click).value,1);
  }finally{await f.close()}
});
