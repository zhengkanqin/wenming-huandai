import test from 'node:test';
import assert from 'node:assert/strict';
import {createTileCache} from '../public/tile-cache.js';
import {tileIndex,tilePlan,selectTiles,tileLayer} from '../public/map-tiles.js';

const tile=(id,scale=1,x=0,z=0)=>({id,scale,x,z,width:512,height:512});
const view={w:512,h:512,k:1,ox:0,oz:0};
const rendered=pick=>pick.images.map(p=>p.image.id);
const ready=(...ids)=>new Map(ids.map(id=>[id,{ready:true,image:{id}}]));
const detail=tile('detail'),near=tile('near',2),wide=tile('wide',4);
const tree=tileIndex([detail],[near,wide]);

test('清晰瓦片优先，加载慢时只用一层预览，高清完成立即撤掉预览',()=>{
  const {boxes}=tilePlan(tree,view,1);
  const cold=selectTiles(boxes,new Map(),false);
  assert.deepEqual([...cold.requests.keys()],['detail']);
  assert.equal(cold.waiting,true);
  const slow=selectTiles(boxes,new Map(),true);
  assert.deepEqual([...slow.requests.keys()],['detail','wide']);
  assert.equal(slow.requests.get('wide'),0);
  const cached=ready('wide','near');
  assert.deepEqual(rendered(selectTiles(boxes,cached,false)),[]);
  assert.deepEqual(rendered(selectTiles(boxes,cached,true)),['near']);
  cached.set('detail',{retry:Date.now()+30000});
  const failed=selectTiles(boxes,cached,false);
  assert.equal(failed.failed,1);
  assert(failed.retry>0&&failed.retry<=30000);
  assert.deepEqual(rendered(failed),['near']);
  const done=selectTiles(boxes,ready('near','wide','detail'),true);
  assert.deepEqual(rendered(done),['detail']);
  assert.deepEqual([...done.requests.keys()],['detail']);
});

test('同坐标的新瓦片不取旧图，负坐标和高像素密度选择合适的精度',()=>{
  const old=ready('detail','wide','near');
  const changed=tilePlan(tileIndex([tile('changed')],[near,wide]),view,1);
  assert.deepEqual([...selectTiles(changed.boxes,old,false).requests.keys()],['changed']);
  const neg=tileIndex([tile('a',1,-512,-512)],[tile('b',2,-1024,-1024),tile('c',4,-2048,-2048)]);
  const m={...view,w:240,h:240,ox:256,oz:256,k:.5};
  assert.deepEqual([...selectTiles(tilePlan(neg,m,1).boxes,new Map(),false).requests.keys()],['b']);
  assert.deepEqual([...selectTiles(tilePlan(neg,m,2).boxes,new Map(),false).requests.keys()],['a']);
  assert.deepEqual(tilePlan(neg,view,1).boxes,[]);
  assert.deepEqual(tilePlan([],view,1).boxes,[]);
});

test('原始底图补全透明区域和未覆盖地形，纯合成缩略图不额外下载',()=>{
  const rows=tileIndex([detail,tile('survey',2)],[near,wide]);
  const {boxes}=tilePlan(rows,view,1),all=ready('detail','near','wide');
  assert.deepEqual(rendered(selectTiles(boxes,all,false,()=>true)),['detail']);
  assert.deepEqual(rendered(selectTiles(boxes,all,false,()=>false)),['near','detail']);
  const partial=tilePlan(rows,{...view,w:600},1);
  assert.deepEqual(rendered(selectTiles(partial.boxes,all,false,()=>true)),['near','detail']);
  const outside=tilePlan(tree,{...view,ox:-512},1);
  assert.equal(selectTiles(outside.boxes,all,false).requests.size,0);
  const four=tileIndex([detail,tile('e',1,512,0),tile('s',1,0,512),tile('se',1,512,512),near],[]);
  const merged=tilePlan(four,{...view,w:1024,h:1024},1);
  const pick=selectTiles(merged.boxes,ready('detail','e','s','se','near'),false,()=>true);
  assert.equal(pick.requests.size,4);assert(!pick.requests.has('near'));
});

test('视野超过预算时降采样，优先保证整幅图被覆盖',()=>{
  const fine=[],overviews=[];
  for(let x=0;x<16;x++)for(let z=0;z<16;z++){
    fine.push(tile('f'+x+'-'+z,1,x*512,z*512));
    if(!(x%2||z%2))overviews.push(tile('p'+x+'-'+z,2,x*512,z*512));
  }
  const plan=tilePlan(tileIndex(fine,overviews),{...view,w:8192,h:8192},1);
  assert.equal(plan.reduced,true);assert.equal(plan.boxes.length,64);
  assert.equal(selectTiles(plan.boxes,new Map(),false).requests.size,64);
  const leaves=tilePlan(tileIndex(fine,[]),{...view,w:8192,h:8192},1);
  assert.equal(leaves.boxes.length,110);
});

function harness(opts={}){
  const images=[];
  const cache=createTileCache({...opts,makeImage(){
    const image={naturalWidth:512,naturalHeight:512,removeAttribute(){this.cancelled=true;}};
    images.push(image);return image;
  }});
  return {cache,images,ids:()=>images.map(i=>i.src.split('/').at(-1))};
}
const need=(...ids)=>new Map(ids.map((id,i)=>[id,i+1]));

test('跨模块共用请求与解码结果，离开频道后再进首帧直接绘制',()=>{
  const {cache,images,ids}=harness();
  const draws=[],g={drawImage:image=>draws.push(image)};
  let a=0,b=0;
  const left=tileLayer(()=>a++,cache),right=tileLayer(()=>b++,cache);
  left.draw(g,tree,view,1);right.draw(g,tree,view,1);
  assert.deepEqual(ids(),['detail']);
  left.release();images[0].onload();
  assert.equal(a,0);assert.equal(b,1);
  right.draw(g,tree,view,1);right.release();
  const back=tileLayer(()=>{},cache);
  back.draw(g,tree,view,1);back.release();
  assert.deepEqual(ids(),['detail']);
  assert.equal(draws.length,2);assert(draws.every(i=>i===images[0]));
});

test('前台高清下载不占满兜底位置，滑走的排队项取消，切换用户清空缓存',()=>{
  const {cache,images,ids}=harness({concurrency:3});
  const sync=cache.listen(()=>{}),requests=need('a','b','c','d');
  sync(requests,true);assert.deepEqual(ids(),['a','b']);
  requests.set('wide',0);sync(requests);
  assert.deepEqual(ids(),['a','b','wide']);
  sync(need('current'));images[0].onload();
  assert.deepEqual(ids(),['a','b','wide','current']);
  const late=images[3].onload;
  cache.clear();late();
  assert.equal(cache.get('a'),undefined);assert.equal(cache.get('current'),undefined);
  assert(images[3].cancelled);
  sync(need('a'));assert.equal(images.length,5);
});

test('按像素内存淘汰闲置瓦片，仍在显示的瓦片保留，失败不会每帧重试',()=>{
  const {cache,images,ids}=harness({maxBytes:2*512*512*4});
  const a=cache.listen(()=>{}),b=cache.listen(()=>{});
  a(need('pin'));images[0].onload();
  b(need('old'));images[1].onload();
  b(need('new'));images[2].onload();b();
  assert(cache.get('pin')?.ready);assert(cache.get('new')?.ready);assert(!cache.get('old'));
  b(need('bad'));images[3].onerror();b(need('bad'));
  assert.equal(images.length,4);
  cache.get('bad').retry=Date.now()-1;b(need('bad'));images[4].onload();
  assert.deepEqual(ids(),['pin','old','new','bad','bad']);
  assert(cache.get('bad').ready);assert(!cache.get('new'));
  a();b();
});
