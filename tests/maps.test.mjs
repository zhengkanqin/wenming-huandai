import test from 'node:test';
import assert from 'node:assert/strict';
import {zip,sample} from '../tools/test-xaero.mjs';
import {PNG} from 'pngjs';
import {readMap,decodeCache,waypoints} from '../lib/xaero.mjs';
import {folderBody,folderFiles} from '../public/folder.js';
import {shapes,toAFN,parseEditorShape} from '../public/geometry.js';
import {inventory,numericValues} from '../public/layout.js';

const marker=Buffer.from('waypoint:车站:C:-2:74:-80:1:false:0:gui.xaero_default:false\n');
test('Xaero ZIP，多个层级、维度和负坐标，黑色透明与颜色顺序',async()=>{
  const bytes=zip([['world/null/cache_1/-1_2.xwmc',sample(true)],['world/DIM-1/cache/2/-1_-2.xwmc',sample(false)],
    ['world/null/mw$-100_1.txt',marker],['world/caves/cache_1/0_0.xwmc',sample(true)],['world/null/other.txt',marker]]);
  const m=await readMap(bytes);
  assert.deepEqual(m.tiles.map(t=>[t.dimension,t.x,t.z,t.scale]),[['overworld',-512,1024,1],['the_nether',-2048,-4096,4]]);
  const img=PNG.sync.read(m.tiles[0].png);assert.deepEqual([...img.data.slice(0,8)],[190,80,123,255,0,0,0,0]);
  assert.equal(m.pins[0].label,'车站');assert.equal(m.pins.length,1);assert.equal(m.skipped,1);
});
test('目录选择仅发送缓存与路标，去除绝对路径，拒绝损坏清单',async()=>{
  const files=[['secret-world/DIM1/cache_1/-3_1.xwmc',sample(true)],['secret-world/DIM1/mw$-194_1.txt',marker],
    ['secret-world/options.txt',marker],['secret-world/caves/cache_1/0_0.xwmc',sample(true)],['secret-world/0_0.zip',zip([])]].map(([path,data])=>{
    const f=new File([data],path.split('/').at(-1));return Object.assign(f,{webkitRelativePath:path});
  });
  const f=folderFiles(files);assert.equal(f.tiles,1);assert.equal(f.markers,1);
  const body=Buffer.from(await folderBody(files).arrayBuffer());assert(!body.includes('secret-world'));
  const opts={file:'xaero.pmap'};
  const parsed=await readMap(body,opts);
  assert.equal(parsed.tiles[0].dimension,'the_end');assert.equal(parsed.pins[0].dimension,'the_end');
  await assert.rejects(readMap(body.subarray(0,-1),opts));
  assert.throws(()=>folderBody(files.slice(2)));
});
test('拒绝未知缓存、原始区块、冲突瓦片和目录越界',async()=>{
  await assert.rejects(readMap(zip([['region.xaero',Buffer.from([0,0])]])),/原始区块/);
  await assert.rejects(readMap(zip([['../x.xwmc',sample(true)]])),/路径/);
  await assert.rejects(readMap(zip([['a/cache_1/0_0.xwmc',sample(true)],['b/cache_1/0_0.xwmc',sample(true)]])),/多份/);
  assert.throws(()=>decodeCache(Buffer.alloc(48),true),/版本/);
  assert.equal(waypoints('waypoint:bad:M:0::2:1','overworld').length,0);
});
test('AFN 点、线、区域、短坐标与 JSON 往返',()=>{
  const points=[[-2,67,-3],[101,77,-400],[6,80,108]];
  for(const [i,kind] of ['point','line','area'].entries()){
    const shape={label:'车站',kind,points:points.slice(0,i+1),color:'#5149f8'};
    assert.deepEqual(shapes(toAFN(shape)),[shape]);
  }
  assert.deepEqual(shapes('-12, 68, 45')[0].points,[[-12,68,45]]);
  assert.equal(shapes('12345').length,0);
  assert.equal(shapes('{broken').length,0);
});
test('AFN 地图字段、颜色元数据、扁平坐标与千分位截断',()=>{
  const input={
    points:[{name:'仓库',position:[1.2349,64.1259,-2.9879],color:'#abc',text_color:0x26486a}],
    lines:[{name:'进站线',points:[[0,64,0],[16,64,16]]}],
    polygons:[{name:'场区',points:[[2,65,2],[8,65,2],[8,65,8]]}]
  };
  const parsed=shapes(input);
  assert.deepEqual(parsed.map(row=>row.kind),['point','line','area']);
  assert.deepEqual(parsed[0].points,[[1.234,64.125,-2.987]]);
  assert.equal(parsed[0].color,'#aabbcc');
  assert.equal(parsed[0].textColor,'#26486a');
  assert.deepEqual(shapes('0,64,0,16.75,65.5,-20.125').map(row=>row.points[0]),
    [[0,64,0],[16.75,65.5,-20.125]]);
  assert.equal(shapes(toAFN(parsed[0]))[0].label,'仓库');
  assert.deepEqual(shapes(toAFN(parsed[1]))[0].points,parsed[1].points);
  assert.deepEqual(shapes(toAFN(parsed[2]))[0].points,parsed[2].points);
});
test('地图编辑器 AFN JSON 点线面及逐行坐标简写均可往返',()=>{
  const samples=[
    {kind:'point',payload:{points:[{name:'仓库',position:[1.25,64,-2],color:'#26486a'}]}},
    {kind:'line',payload:{lines:[{name:'进站线',points:[[0,64,0],[16,65,16]],color:'#abcdef'}]}},
    {kind:'area',payload:{areas:[{name:'装卸区',points:[[0,64,0],[16,64,0],[16,64,16]],color:'#ee7733'}]}}
  ];
  for(const {kind,payload} of samples){
    const parsed=parseEditorShape(JSON.stringify(payload),kind);
    assert.equal(parsed.kind,kind);
    const encoded=toAFN(parsed);
    assert.deepEqual(shapes(encoded),shapes(JSON.stringify(payload)));
  }
  assert.deepEqual(parseEditorShape('-12,68,45','point').points,[[-12,68,45]]);
  assert.deepEqual(parseEditorShape('0,64,0\n16.5,65,-20.125','line').points,
    [[0,64,0],[16.5,65,-20.125]]);
  assert.throws(()=>parseEditorShape('0,64,0,16,64,16','line'),/节点数量或坐标/);
  assert.equal(shapes('0,64,0,16,64,16').length,2);
});
test('游戏地图编辑器保存的坐标与 AFN REAL 精度一致',async t=>{
  const f=await fixture();t.after(()=>f.close());
  const admin=f.client();await admin.login('admin');
  const map=(await admin.snapshot()).maps[0];
  const saved=await admin('maps/'+map.id+'/pins',{
    moduleId:'module-base-map',label:'小数点位',kind:'point',dimension:'overworld',color:'#26486a',
    textColor:'#abcdef',points:[[1.2349,64.1259,-2.9879]]
  },'POST');
  assert.deepEqual(saved.pin.points[0],[1.234,64.125,-2.987]);
  assert.equal(saved.pin.textColor,'#abcdef');
  const points=Array.from({length:256},(_,index)=>[index,64,index]);
  const line=await admin('maps/'+map.id+'/pins',{
    moduleId:'module-base-map',label:'AFN 最大线路',kind:'line',dimension:'overworld',color:'#26486a',points
  },'POST');
  assert.equal(line.pin.points.length,256);
  await admin('maps/'+map.id+'/pins',{
    moduleId:'module-base-map',label:'超长线路',kind:'line',dimension:'overworld',color:'#26486a',
    points:[...points,[256,64,256]]
  },'POST',400);
});
test('AFN 存量 JSON、Map、简写和数组数值显示格式',()=>{
  const link={field:'value',label:'库存'};
  const channel=(value,mappingType='stock')=>({present:true,value,mappingType,name:'库存'});
  assert.deepEqual(inventory(link,channel(JSON.stringify({
    items:[{id:'minecraft:iron_ingot',count:65},{item:'铜锭',groups:3}]
  }))).map(row=>[row.item,row.count]),[['minecraft:iron_ingot',65],['铜锭',3]]);
  assert.equal(inventory(link,channel('{"items":[{"id":"minecraft:iron_ingot","count":9223372036854775807}]}'))
    [0].count,9223372036854775807n);
  assert.deepEqual(inventory(link,channel('minecraft:iron_ingot,65;铜锭,3')).map(row=>row.count),[65,3]);
  assert.deepEqual(inventory(link,channel({items:{'minecraft:iron_ingot':65,'total':68,'format':'map'}})).map(row=>row.count),[65]);
  assert.deepEqual(inventory(link,channel('[1,2,3]','array'),['铁','铜','锌']).map(row=>[row.label,row.count]),
    [['铁',1],['铜',2],['锌',3]]);
  assert.deepEqual(numericValues(link,channel('[1.5,-2,0]','array')).map(row=>row.value),[1.5,-2,0]);
});

import {fixture} from '../tools/test-service.mjs';
import {fingerprint,compareEntries,changedEntries,packEntries,cacheKey} from '../public/folder.js';
import {chunkStep,vertexIndex,snappedPoint} from '../public/chunk-grid.js';
import {mergeExplored} from '../lib/xaero.mjs';

test('区块线随比例尺合并，优先吸附交点与边线，再吸附可见顶点并继承高度',()=>{
  assert.equal(chunkStep(1),16);assert.equal(chunkStep(.35),64);
  const m={ox:100,oz:100,w:400,h:300,k:2};
  const nodes=vertexIndex([{id:'line',points:[[7,82,7],[-16,80,-16]]}]);
  assert.deepEqual(snappedPoint([71,71],m,true,nodes),{point:[-16,64,-16],hit:'corner'});
  assert.deepEqual(snappedPoint([70,85],m,true,nodes),{point:[-16,64,-7],hit:'x'});
  assert.equal(snappedPoint([87,70],m,true,nodes).hit,'z');
  assert.deepEqual(snappedPoint([114,113],m,true,nodes).point,[7,82,7]);
  assert.deepEqual(snappedPoint([71,71],m,false,nodes).point,[-16,80,-16]);
  assert(!snappedPoint([113,113],m,false,nodes,{pin:{id:'line'}}).hit);
  assert(!snappedPoint([143,148],m,false,nodes).hit);
});
test('增量地图用透明像素保留其他成员探索过的部分',()=>{
  const a=new PNG({width:2,height:1}),b=new PNG({width:2,height:1});
  a.data.set([21,22,23,255,0,0,0,0]);b.data.set([1,2,3,255,6,7,8,255]);
  assert.deepEqual([...PNG.sync.read(mergeExplored(PNG.sync.write(a),PNG.sync.write(b))).data],[21,22,23,255,6,7,8,255]);
});
test('成员仅能增量更新指定世界目录，重复上传无变化，保留未更新的瓦片、版本与规划',async t=>{
  const f=await fixture();t.after(()=>f.close());
  const root=f.client(),c=f.client();await root.login('admin');await c.login('miner2');
  const file=(x,bytes=sample(true))=>({name:'DIM0/cache_1/'+x+'_0.xwmc',file:new File([bytes],'tile.xwmc'),size:bytes.length});
  const entries=[file(-1),file(1)],bytes=async items=>Buffer.from(await packEntries(items).arrayBuffer());
  const source=await fingerprint('test-world');
  const url='maps/upload?file=xaero.pmap&source='+source;
  const all=await bytes(entries);
  await c(url,all,'POST',403);
  const first=await root(url+'&name=枢纽',all);
  const snap=await c.snapshot();
  const central=snap.controlPlane.modules.find(m=>m.type==='map'&&m.spaceId==='public');
  const board={version:snap.controlPlane.channels.find(s=>s.id==='public').layoutVersion,modules:[central]};
  assert.notEqual(central.config.mapId,first.id);
  central.config.mapId=first.id;
  await c('control/boards/public',board,'PUT',403);
  // The owner can edit their private board and project, but may not point
  // either map at a different basemap.
  const privateBoard=snap.controlPlane.channels.find(s=>s.id==='private-miner2');
  const module={...central,id:'module-test-project-map',config:{...central.config,links:[],mapId:'map-central'}};
  const mine={version:privateBoard.layoutVersion,modules:[module]};
  mine.version=(await c('control/boards/private-miner2',mine,'PUT')).version;
  module.config.mapId=first.id;
  const denied=await c('control/boards/private-miner2',mine,'PUT',403);
  assert.match(denied.error.message,/管理员可以更换底图/);
  const project=(await c('projects',{name:'东站项目',gallery:[{type:'map',name:'东站',dimension:'overworld',mapId:'map-central',pins:[]}]})).project;
  const change={version:project.version,gallery:[{...project.gallery[0],mapId:first.id}]};
  const rejected=await c('projects/'+project.id,change,'PATCH',403);
  assert.match(rejected.error.message,/管理员可以更换底图/);
  const manifest=()=>c('maps/'+first.id+'/manifest');
  const state=async()=> (await c.snapshot()).maps.find(a=>a.id===first.id);
  const m=await state(),index=await manifest();
  assert.equal(m.tiles.length,2);
  assert.equal(m.tiles[0].rawHash,undefined);
  assert.equal(index.hashes[cacheKey(entries[0].name)],await fingerprint(entries[0].file));
  assert.deepEqual(await changedEntries(entries,index.hashes),[]);
  const next=await changedEntries([...entries,file(2)],index.hashes);
  assert.deepEqual(next.map(e=>e.name),[file(2).name]);
  const update=url+'&id='+first.id+'&version=1';
  await c(update+'&replace=1',all,'POST',403);
  await c(update+'&name=新名',all,'POST',403);
  await c(update.replace(source,await fingerprint('another')),all,'POST',409);
  await c('maps/local',{path:'/unrelated',id:first.id},'POST',403);
  await c('maps/'+first.id,{version:1},'DELETE',403);
  await c(update,await bytes([{name:'DIM0/waypoints_0.txt',file:new File([marker],'txt'),size:marker.length}]),'POST',422);
  const same=await c(update,all);
  assert.equal(same.count,0);assert.equal(same.unchanged,2);assert.deepEqual(m,await state());
  const delta=await c(update,await bytes(next));
  assert.equal(delta.count,1);assert.equal(delta.version,2);
  const after=await state();assert.equal(after.tiles.length,3);assert.deepEqual(after.tiles.slice(0,2),m.tiles);
  assert.equal(after.name,'枢纽');assert.deepEqual(after.pins,m.pins);
  await c(update,all,'POST',409);
  // Same coordinates, name, length and mtime, different actual ground colour.
  const changed=sample(true,[0,12,109,194]);
  const old=entries[0],modified=file(-1,changed);
  modified.file=new File([changed],old.file.name,{lastModified:old.file.lastModified});
  assert.equal(modified.file.size,old.file.size);
  assert.equal(modified.file.lastModified,old.file.lastModified);
  const diff=await changedEntries([modified,...entries.slice(1),...next],(await manifest()).hashes);
  assert.equal(diff.length,1);assert.equal(diff[0].name,old.name);
  const again=await c(update.replace('version=1','version=2'),await bytes(diff));
  assert.equal(again.count,1);
  const updated=await state();
  assert.equal(updated.tiles[1].id,m.tiles[1].id);
  assert.notEqual(updated.tiles[0].id,m.tiles[0].id);
  const image=PNG.sync.read(await c('tiles/'+updated.tiles[0].id));
  assert.deepEqual([...image.data.subarray(0,4)],[12,109,194,255]);
  assert.deepEqual(await changedEntries([modified],(await manifest()).hashes),[]);
  // Same visible surface, different lighting. Update the index but keep
  // the cached image, URL and version.
  const lighting=file(-1,sample(true,[7,12,109,194]));
  const lit=await c(update.replace('version=1','version=3'),await bytes([lighting]));
  assert.equal(lit.count,0);assert.equal(lit.version,3);
  assert.equal((await state()).tiles[0].id,updated.tiles[0].id);
  assert.deepEqual(await changedEntries([lighting],(await manifest()).hashes),[]);
  const empty=file(-1,sample(true,[0,0,0,0]));
  const blank=await c(update.replace('version=1','version=3'),await bytes([empty]));
  assert.equal(blank.count,0);assert.equal((await state()).tiles[0].id,updated.tiles[0].id);
  assert.deepEqual(await changedEntries([empty],(await manifest()).hashes),[]);
});

test('Xaero 原始区块只选与高清缓存相同的 mw 子目录，并保留其他坐标',()=>{
  const bytes=Buffer.from([1,2,3]);
  const file=path=>({relativePath:path,size:bytes.length,source:new File([bytes],path.split('/').at(-1))});
  const files=[
    file('null/mw$-100/0_0.zip'),file('null/mw$-100/1_0.zip'),
    file('null/mw$-200/0_0.zip'),file('null/mw$-200/2_0.zip'),
    file('null/mw$-100/cache_1/0_0.xwmc')
  ];
  const result=folderFiles(files,{surfaceOnly:true,scan:true});
  assert.deepEqual(result.entries.map(e=>e.name),['null/region/1_0.zip','null/cache_1/0_0.xwmc']);
});

test('甲更新地形后，乙未变动的本机文件不应回写，乙再次改变颜色后仍可更新',async()=>{
  const cell=(x,red)=>({name:'DIM0/cache_1/'+x+'_1.xwmc',file:new File([sample(true,[0,red,66,1])],'tile.xwmc')});
  const {hashes:local}=await compareEntries([cell(0,19),cell(1,19)]);
  const {hashes:server}=await compareEntries([cell(0,63),cell(1,19)]);
  const one=await compareEntries([cell(0,19),cell(1,30)],server,'overworld',undefined,local);
  assert.deepEqual(one.pending.map(e=>e.name),[cell(1).name]);
  assert.deepEqual(await changedEntries([cell(0,19),cell(1,30)],server,'overworld',undefined,one.hashes),[]);
  const two=await compareEntries([cell(0,41),cell(1,30)],server,'overworld',undefined,one.hashes);
  assert.deepEqual(two.pending.map(e=>e.name),[cell(0).name]);
});
