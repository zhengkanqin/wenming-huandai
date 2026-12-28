import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyAtlasFixture} from '../tools/empty-atlas-fixture.mjs';
import {testWorld} from '../tools/test-xaero.mjs';
import {lockReason,makeModule} from '../public/layout.js';

test('没有底图时地图仍可显示游戏图形，失效的信道和已移除的指定底图仍然锁定',()=>{
  const layer={id:'plan',name:'规划',type:'map',enabled:true,access:'write'};
  const sources=new Map([[layer.id,layer]]),hosts=new Map(),m=makeModule('map',[layer]);
  assert.equal(m.config.links[0].channel,layer.id);
  assert.equal(lockReason(m,sources,hosts,[]),'');
  assert.match(lockReason(m,new Map(),hosts,[]),/信道已移除/);
  assert.equal(lockReason(m,sources,hosts,[{id:'new-base'}]),'');
  m.config.mapId='removed';
  assert.equal(lockReason(m,sources,hosts,[{id:'new-base'}]),'底图已移除');
});

test('空库可保存频道和项目地图，首次成功导入自动挂接，之后新增底图不改变已有选择',async t=>{
  const f=await emptyAtlasFixture();t.after(()=>f.close());
  const admin=f.client(),owner=f.client();
  const existing=await admin.login('admin');
  assert.equal(existing.maps.length,0);
  await owner.login('miner2');
  const store=async(api,space,m,status=200)=>{
    const {layoutVersion:version}=(await api.snapshot()).controlPlane.channels.find(s=>s.id===space);
    return api('control/boards/'+space,{version,modules:[m]},'PUT',status);
  };
  const mine=makeModule('map'),privateAdmin=makeModule('map'),projectMap=makeModule('map');
  await store(owner,'private-miner2',mine);
  await store(admin,'private-admin',privateAdmin);
  const forged=structuredClone(mine);
  forged.config.mapId='not-a-real-base';
  assert.match((await store(owner,'private-miner2',forged,400)).error.message,/底图不存在/);
  const p=(await owner('projects',{name:'港口项目'})).project;
  await owner('projects/'+p.id+'/home',{version:p.homeLayout.version,modules:[],boardModules:[projectMap]},'PATCH');
  const assertBound=async expected=>{
    const snapshot=await admin.snapshot();
    const {modules,projectModules}=snapshot.controlPlane;
    const list=[...modules,...projectModules].filter(m=>m.type==='map');
    for(const id of [mine.id,privateAdmin.id,projectMap.id,existing.controlPlane.modules.find(m=>m.spaceId==='public'&&m.type==='map').id]){
      const row=list.find(m=>m.id===id);
      assert(row,'缺少地图模块 '+id);assert.equal(row.locked,false,row.lockReason);
      assert.equal(row.config.mapId,expected);
    }
  };
  await assertBound('');
  const port=await testWorld(null,'Harbor');
  const url='maps/upload?file=xaero.pmap&name=港区&source='+port.source;
  await owner(url,port.body,'POST',403);
  await admin(url,Buffer.from('invalid archive'),'POST',422);
  await assertBound('');
  const first=await admin(url,port.body);
  assert.equal(first.count,2);
  await assertBound(first.id);
  const second=await admin(url.replace('港区','工厂'),port.body);
  assert.notEqual(first.id,second.id);
  await assertBound(first.id);
  // Save a stale copy of the layout opened before the import.
  await store(owner,'private-miner2',mine);
  await assertBound(first.id);
  mine.config.mapId=second.id;
  assert.match((await store(owner,'private-miner2',mine,403)).error.message,/管理员可以更换底图/);
  await assertBound(first.id);
});
