import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from '../tools/test-service.mjs';
import {voronoi} from '../public/partitions.js';
import {modules,makeModule,shift,sectionBoxes,validSize,constrain,rectangles,intersects,inventory,numericValues} from '../public/layout.js';

test('31 款模块在两种排布的初始尺寸、边界与四角吸附',()=>{
  const list=[];
  assert.equal(Object.keys(modules).length,31);
  for(const type of Object.keys(modules))list.push(makeModule(type,[],[],list));
  for(const mobile of [false,true]){
    const rects=rectangles(list,mobile);
    for(const [i,r] of rects.entries()){
      const {type}=list[i];
      assert(validSize(type,r.w,r.h,mobile),type+' default');
      assert(!rects.slice(i+1).some(t=>intersects(t,r)));
      for(const [w,h] of [[1,1],[40,2],[2,16],[12,16],[-1,888],[5,1]])for(const west of [false,true])for(const north of [false,true]){
        const box=constrain({...r,w,h},type,mobile,{west,north,right:r.x+r.w,bottom:r.y+r.h,x:r.x,y:r.y});
        assert(validSize(type,box.w,box.h,mobile),type+' resize');
        assert.equal(west?box.x+box.w:box.x,west?r.x+r.w:r.x);
        assert.equal(north?box.y+box.h:box.y,north?r.y+r.h:r.y);
      }
    }
  }
  assert(!validSize('arcade',12,2));assert(validSize('button',12,2));
});

test('泰森多边形覆盖画布，面积与读数对应。数组和存量的读数可直接用于图表',()=>{
  for(const values of [[1],[2,3],[62,38,24],[1,2,3,4,5,6],Array(24).fill(1)]){
    const sum=values.reduce((a,b)=>a+b,0);
    const cells=voronoi(values);
    assert.equal(cells.length,values.length);
    assert(Math.abs(cells.reduce((a,b)=>a+b.area,0)-1)<1e-6);
    for(const [i,cell] of cells.entries()){
      assert(cell.poly.length>=3);
      assert(Math.abs(cell.area-values[i]/sum)<.015);
    }
  }
  const link={field:'value'};
  for(const value of ['10, 20, 30','[10,20,30]','["10","20","30"]']){
    const c={mappingType:'array',present:true,value};
    assert.deepEqual(numericValues(link,c).map(v=>v.value),[10,20,30]);
    assert.deepEqual(inventory(link,c).map(v=>v.count),[10,20,30]);
  }
  const c={present:true,value:'{"items":[{"id":"minecraft:iron_ingot","count":17,"displayName":"铁锭"}]}'};
  assert.deepEqual(numericValues(link,c),[{label:'铁锭',value:17}]);
  assert.equal(numericValues(link,{present:true,value:'10,,3'}),null);
});

test('所有款式可保存并重载，拒绝替换样式、错误比例、单键多绑和跨频道绑定',async t=>{
  const f=await fixture({adminLab:true});t.after(()=>f.close());
  const admin=f.client(),start=await admin.login('admin'),id='private-admin';
  const sources=start.channels.filter(c=>c.spaceId===id),url='control/boards/'+id;
  const list=[];
  for(const type of Object.keys(modules))list.push(makeModule(type,sources,start.maps,list));
  const {version}=await admin(url,{version:start.controlPlane.channels.find(s=>s.id===id).layoutVersion,modules:list},'PUT');
  const select=s=>s.controlPlane.modules.filter(m=>m.spaceId===id);
  const current=select(await admin.snapshot());
  assert.equal(current.length,list.length);
  assert(current.every(m=>!m.locked),current.filter(m=>m.locked).map(m=>m.lockReason).join(','));
  assert(current.every(m=>!['chartStyle','textStyle','gaugeStyle','style'].some(k=>k in m.config)));
  const byType=t=>current.find(m=>m.type===t);
  assert.equal(byType('key').config.links.length,1);
  assert(byType('button').config.links.length>=2);
  assert.equal(byType('stock').config.links[0].list,true);
  const divider=byType('divider');
  assert.deepEqual(divider.config.links,[]);
  const withLink=structuredClone(current);
  withLink.find(m=>m.type==='divider').config.links=byType('key').config.links;
  await admin(url,{version,modules:withLink},'PUT',400);
  const bad=async(fn,status=400)=>{
    const copy=structuredClone(current);
    fn(copy.find(m=>m.type==='key'));
    await admin(url,{version,modules:copy},'PUT',status);
  };
  await bad(m=>m.type='arcade');
  await bad(m=>m.config.style='top');
  await bad(m=>m.layout.w=10);
  await bad(m=>m.phone={x:0,y:0,w:2,h:15});
  await bad(m=>m.config.links.push(m.config.links[0]));
  await bad(m=>m.config.links[0].channel='public:factory',403);
  await admin('control/modules/'+byType('key').id,{type:'arcade'},'PATCH',400);
  assert.deepEqual(select(await admin.snapshot()).map(m=>m.type),current.map(m=>m.type));
  const body=(type,patch)=>({moduleId:byType(type).id,layoutVersion:version,linkIndex:0,
    id:byType(type).config.links[0].channel,requestId:crypto.randomUUID(),...patch});
  await admin('channels/pulse',body('arcade',{strength:1,ticks:2}),'POST',409);
  await admin('channels/pulse',body('arcade',{strength:15,ticks:20}));
  await admin('channels/write',body('rocker',{strength:15,value:true}));
  await admin('channels/write',body('tank',{value:84}));
  await admin('channels/write',body('terminal',{value:'进站'}));
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  let result;
  for(let i=0;i<35;i++){
    result=await admin.snapshot();
    if(result.commands.filter(q=>q.status==='acked').length===4)break;
    await wait(55);
  }
  assert.equal(result.commands.filter(q=>q.status==='acked').length,4);
  for(const [type,expected] of [['key',1],['switch',true],['digital',84],['paper','进站']]){
    assert.equal(result.channels.find(c=>c.id===byType(type).config.links[0].channel).value,expected);
  }
  await f.close();
  const again=await fixture({baseDir:f.dir,adminLab:true});t.after(()=>again.close());
  const fresh=select(await again.client().login('admin'));
  assert.deepEqual(fresh.map(m=>m.type),current.map(m=>m.type));
});

test('分区按实际位置折叠，新增内容进入最后一组，桌面手机布局不被覆盖',()=>{
  const list=[];
  for(const type of ['compact','divider','compact','compact','divider','divider','key'])list.push(makeModule(type,[],[],list));
  assert.equal(list[6].layout.y,list[5].layout.y+1);
  const saved=structuredClone(list);
  for(const mobile of [false,true]){
    const boxes=rectangles(list,mobile);
    const folded=new Set([list[1].id,list[4].id,list[5].id]);
    const out=sectionBoxes(list,boxes,folded);
    assert.deepEqual(out[0],boxes[0]);
    assert.deepEqual(out.map(r=>!!r),[true,true,false,false,true,true,false]);
    assert.equal(out[4].y,out[1].y+1);
    assert.equal(out[5].y,out[4].y+1);
    assert.deepEqual(sectionBoxes(list,boxes,new Set()),boxes);
    const moved=shift(list,5,{...boxes[5],y:0},mobile,boxes);
    assert.equal(moved[5].y,0);
    assert.equal(moved[6].y,boxes[6].y);
    assert.equal(moved[0].y,boxes[0].y+1);
    assert(!moved.some((r,i)=>moved.slice(i+1).some(b=>intersects(b,r))));
    const next=sectionBoxes(list,moved,new Set([list[5].id]));
    assert.equal(next[0],null);assert(next[6]);
  }
  assert.deepEqual(list,saved);
});
