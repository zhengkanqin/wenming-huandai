import {test} from 'node:test';
import assert from 'node:assert/strict';
import {anchors} from '../public/map-labels.js';
import {parseChannelDocument,changeGeometry,geometryHit,channelShapes,channelStamp,insertPosition} from '../public/map-edit.js';
import {isEmptyGeometry,shapes} from '../public/geometry.js';
import {directoryWorlds} from '../public/folder.js';
import {fixture} from '../tools/test-service.mjs';

const channel=value=>({id:'test',version:1,gateway:'alpha',activeRouteId:'a',revision:12,present:value!=null,value});
const name='车站';
const p={kind:'point',points:[[18,70,-4]],label:name,color:'#234567'};
test('没有初值的信道可以直接绘制，最后一个图形可清空，再次添加不产生空标记',()=>{
  const initial=channel(null);
  const first=changeGeometry(initial,null,p);
  assert.deepEqual(shapes(first),[p]);
  const empty=changeGeometry(channel(first),0,null);
  assert(isEmptyGeometry(empty));assert(!isEmptyGeometry('{}'));assert(!isEmptyGeometry('{"lines":[null]}'));
  assert.deepEqual(shapes(changeGeometry(channel(empty),null,p)),[p]);
  assert.notEqual(channelStamp(initial),channelStamp({...initial,activeRouteId:'b'}));
  assert.notEqual(channelStamp(initial),channelStamp({...initial,revision:13}));
});
test('只编辑所属线路，保留旁路图形、命名节点、别名和闭合边的高度',()=>{
  const raw={lines:[{name:'甲',points:[[7,3,4],[1,1,1]]},
    {name:'乙',points:[{name:'发车',position:[-1,45,3],color:'#26486a'},[7,68,7],{name:'到达',X:2,Y:6,Z:8}],text_color:'#187369'}],
    points:[{name:'起点',x:1,y:2,z:3}],areas:[{name:'中庭',points:[[5,55,5],[10,60,10],[10,65,5]]}]};
  const row=channel(JSON.stringify(raw)),features=channelShapes(row);
  assert.deepEqual(features.map(p=>p.label),['甲','乙','起点','中庭']);
  const next=JSON.parse(changeGeometry(row,1,{...features[1],points:[[-31,45,9],[2,4,2],[7,68,7],[6,6,10]],indices:[0,-1,1,2]}));
  assert.deepEqual(next.lines[0],raw.lines[0]);assert.deepEqual(next.points,raw.points);assert.deepEqual(next.areas,raw.areas);
  assert.deepEqual(next.lines[1].points[0],{name:'发车',position:[-31,45,9],color:'#26486a'});
  assert.deepEqual(next.lines[1].points.at(-1),{name:'到达',X:6,Y:6,Z:10});
  assert.deepEqual(insertPosition(features[3].points,2),[7.5,60,5]);
  const changed=JSON.parse(changeGeometry(channel(next),2,{...features[2],points:[[12,68,-8]]}));
  assert.equal(changed.points[0].x,12);assert.equal(changed.points[0].z,-8);assert(!('position' in changed.points[0]));
  assert.deepEqual(changed.lines,next.lines);
});
test('AFN 多类型、名称映射、大小写与中文别名均可读取，部分坐标损坏时禁止覆盖',()=>{
  const value={点集:{码头:{X:1,Y:61,Z:3},航标:[4,2,3]},线:{上行:[[1,2,3],[2,3,4]],下行:[[7,8,9],[8,9,10]]},
    多边形:{名称:'船厂',顶点:[[1,2,3],[2,3,4],[5,5,5]]}};
  const items=shapes(value);
  assert.deepEqual(items.map(p=>p.label),['码头','航标','上行','下行','船厂']);
  assert.equal(shapes(changeGeometry(channel(value),null,p)).length,6);
  assert.equal(shapes({lines:[{positions:[[1,2,3],[4,5,6]]}]}).length,1);
  assert.throws(()=>parseChannelDocument('{"points":[[1,2,3],[4,5]]}'));
  assert.throws(()=>changeGeometry(channel({points:[[1,2,3],[4,5]]}),null,p));
  assert.throws(()=>parseChannelDocument('{"lines":['));
  assert.throws(()=>changeGeometry(channel({points:[{name:'名'.repeat(1000),position:[1,2,3]}]}),null,p),/1024/);
  assert.equal(shapes({points:Array.from({length:81},(_,i)=>[i,64,i])}).length,81);
  assert.equal(shapes({points:Array.from({length:299},(_,i)=>[i,64,i])}).length,256);
  assert.equal(shapes({lines:Array.from({length:79},(_,i)=>[[i,64,i],[i+1,64,i]])}).length,64);
});
test('命名在可见线段与凹形区域内部，闭合边可插点，节点优先于面积',()=>{
  assert.deepEqual(anchors('line',[[-200,10],[200,10]],100,100)[0],[50,10]);
  assert.deepEqual(anchors('line',[[-400,-1],[200,-1]],100,100),[]);
  const concave=[[0,0],[100,0],[100,20],[20,20],[20,80],[100,80],[100,100],[0,100]];
  const [x,y]=anchors('area',concave,100,100)[0];assert(x<20||y<20||y>80);
  const area={kind:'area',points:concave.map(([x,y])=>[x,70,y])};
  const m={k:1,ox:0,oz:0};
  assert.equal(geometryHit([area],[1,50],m).edge,7);
  assert.equal(geometryHit([p,area],[18,2],m).shape,p);
  assert.equal(geometryHit([area],[55,47],m),null);
});
test('目录必须从 xaero 经 world-map 到单个世界，拒绝单独缓存和伪路径',()=>{
  const file=path=>({webkitRelativePath:path,size:20});
  const leaf='DIM0/cache_1/0_0.xwmc';
  const worlds=directoryWorlds(['xaero/world-map/甲/'+leaf,'xaero/world-map/乙/'+leaf,'xaero/minimap/甲/'+leaf].map(file));
  assert.deepEqual([...worlds.keys()],['甲','乙']);assert.equal(worlds.get('甲').files.length,1);
  for(const path of ['甲/','world-map/甲/','xaero/other/甲/','xaero/world-map/../','fake/xaero/world-map/甲/','xaero/world-map//','xaero/world-map/甲/../'])
    assert.throws(()=>directoryWorlds([file(path+leaf)]));
});
test('空图层有明确格式，查询间隔按秒设置；批量请求去重并逐项校验权限',async t=>{
  const server=await fixture();t.after(()=>server.close());
  const admin=server.client(),other=server.client();
  const s=await admin.login('admin');await other.login('miner2');
  const id='public:plan',value=changeGeometry(channel(changeGeometry(channel(null),null,p)),0,null);
  const out=await admin('channels/write',{id,value,requestId:crypto.randomUUID()});
  assert.equal(out.command.value,value);
  const mod=s.controlPlane.modules.find(m=>m.type==='map'&&m.spaceId==='public');
  const board=s.controlPlane.channels.find(c=>c.id==='public');
  let version=board.layoutVersion;
  for(const seconds of [0,1,15,59]){
    mod.config.queryInterval=seconds;
    version=(await admin('control/boards/public',{version,modules:[mod]},'PUT')).version;
    assert.equal((await admin.snapshot()).controlPlane.modules.find(m=>m.id===mod.id).config.queryInterval,seconds);
  }
  assert.equal((await other('channels/refresh',{ids:[id,id]})).count,1);
  await other('channels/refresh',{ids:[id,'invalid-id']},'POST',404);
  await other('channels/refresh',{ids:new Array(65).fill(id)},'POST',400);
});
