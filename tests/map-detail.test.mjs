import test from 'node:test';
import assert from 'node:assert/strict';
import {PNG} from 'pngjs';
import {fixture} from '../tools/test-service.mjs';
import {zip,sample} from '../tools/test-xaero.mjs';
import {packEntries,compareEntries,fileKey,cacheKey,fingerprint,batchEntries} from '../public/folder.js';
import {readMap} from '../lib/xaero.mjs';
import {buildOverviews} from '../lib/map-overviews.mjs';

function region(water=true){
  // Region 6.8, first 16×16 chunk, background grass and an optional water overlay.
  const int=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b;};
  const data=[Buffer.from([255]),int(0x60008),Buffer.from([0])];
  for(let x=0;x<16;x++)for(let z=0;z<16;z++){
    if(water&&x===3&&z===1)data.push(int((64<<12)|2),Buffer.from([1]),int(0));
    else data.push(int(64<<12));
  }
  data.push(Buffer.from([0]),int(0x7fffffff),Buffer.from([0]),Buffer.alloc(60,0xff));
  return zip([['region.xaero',Buffer.concat(data)]]);
}
const entry=(name,bytes)=>({name,file:new File([bytes],name.split('/').pop()),size:bytes.length});
const pack=async entries=>Buffer.from(await packEntries(entries).arrayBuffer());
const raw=entry('null/region/0_0.zip',region());
const native=entry('null/cache_1/0_0.xwmc',sample(true));
const pixel=(tile,x,z)=>PNG.sync.read(tile).data.readUInt32BE(4*(z*512+x));

test('区块补绘保留水面位置与透明边界，同时存在的原生缓存优先',async()=>{
  const opts={file:'xaero.pmap'};
  const result=await readMap(await pack([raw]),opts),tile=result.tiles[0];
  assert.equal(tile.source,'region');
  assert.equal(pixel(tile.png,3,1),0x436478ff);
  assert.equal(pixel(tile.png,1,3),0x62733cff);
  assert.equal(pixel(tile.png,16,0),0);
  for(const both of [[raw,native],[native,raw]]){
    const res=await readMap(await pack(both),opts);
    assert.equal(res.tiles.length,1);assert.equal(res.tiles[0].source,'native');
    assert.equal(pixel(res.tiles[0].png,0,0),0xbe507bff);
  }
  assert.deepEqual((await compareEntries([raw],{},'overworld',undefined,{},[cacheKey(native.name)])).pending,[]);
  assert.deepEqual(batchEntries(Array(236).fill(raw)).map(b=>b.length),[112,112,12]);
  await assert.rejects(readMap(await pack([{...raw,name:'null/region/60000_0.zip'}]),opts),/世界边界/);
  await assert.rejects(readMap(await pack([entry(raw.name,zip([['region.xaero',Buffer.alloc(3)]]))]),opts));
});

test('负坐标新增高清块只改对应缩略图，其他区域和未探索像素不丢失',async()=>{
  const extra=entry('null/region/-1_-1.zip',region());
  const tiles=(await readMap(await pack([extra,raw]),{file:'xaero.pmap'})).tiles;
  const all=buildOverviews(tiles,[],[],null);
  assert.equal(all.length,6);
  for(const scale of [2,4,8]){
    const left=all.find(t=>t.scale===scale&&t.x<0),start=512-512/scale;
    assert.equal(left.x,-512*scale);assert.equal(left.z,-512*scale);
    assert.equal(pixel(left.png,start,start)&255,255);
    assert.equal(pixel(left.png,start-1,start)&255,0);
  }
  const changed=(await readMap(await pack([entry(raw.name,region(false))]),{file:'xaero.pmap'})).tiles;
  const updates=buildOverviews(changed,tiles,all,null);
  assert(updates.length>0&&updates.every(t=>t.x===0&&t.z===0));
});

test('跨用户增量保留原生颜色，标注和光照变更复用瓦片，清单仍可正确重新校验',async t=>{
  const f=await fixture();t.after(()=>f.close());
  const admin=f.client(),b=f.client();
  const snapshot=await admin.login('admin');await b.login('miner2');
  const map=snapshot.maps.find(m=>m.id==='map-central'),path='maps/'+map.id;
  let version=map.version;
  const endpoint='maps/upload?file=xaero.pmap&source='+await fingerprint('demo')+'&id='+map.id+'&moduleId=module-base-map';
  const update=async(user,e)=>{
    const data=await user(endpoint+'&version='+version,await pack([e]));version=data.version;return data;
  };
  const state=async()=>(await b.snapshot()).maps.find(m=>m.id===map.id);
  const url=f.base+'/api/'+path+'/manifest';
  const fetchAs=(url,h={})=>fetch(url,{headers:{cookie:b.cookie(),...h}});
  const light=entry(native.name,sample(true,[9,190,80,123]));
  assert.equal((await update(admin,native)).count,1);
  const id=(await state()).tiles[0].id,first=await fetchAs(url),tag=first.headers.get('etag');
  await first.json();assert(tag);
  assert.equal((await fetchAs(url,{'If-None-Match':tag})).status,304);
  assert.equal((await update(b,light)).count,0);
  const altered=await fetchAs(url,{'If-None-Match':tag});
  assert.equal(altered.status,200);assert.notEqual(altered.headers.get('etag'),tag);
  assert.equal((await state()).tiles[0].id,id);
  assert.equal((await update(b,raw)).count,1);
  const mixed=(await state()).tiles[0],response=await fetchAs(f.base+'/api/tiles/'+mixed.id);
  assert.equal(response.headers.get('cache-control'),'private, max-age=31536000, immutable');
  assert.notEqual(mixed.id,id);
  assert.equal((await fetchAs(f.base+'/api/tiles/'+id,{'If-None-Match':'"'+id+'"'})).status,404);
  const pixels=Buffer.from(await response.arrayBuffer());
  assert.equal(pixel(pixels,0,0),0xbe507bff,'原生颜色受保护');
  assert.equal(pixel(pixels,3,1),0x436478ff,'原来的空白已补齐');
  const unchanged=await fetchAs(f.base+'/api/tiles/'+mixed.id,{'If-None-Match':response.headers.get('etag')});
  assert.equal(unchanged.status,304);
  assert.equal(unchanged.headers.get('cache-control'),response.headers.get('cache-control'));
  assert.equal((await unchanged.arrayBuffer()).byteLength,0);
  const hashes=(await b(path+'/manifest')).hashes;
  for(const e of [light,raw]){
    assert.equal(hashes[fileKey(e.name)],await fingerprint(e.file));
    assert.deepEqual((await compareEntries([e],hashes)).pending,[]);
    assert.equal((await update(b,e)).count,0);
  }
  const marker=await b(path+'/pins',{moduleId:'module-base-map',label:'巡检',kind:'point',points:[[1,62,3]],color:'#224455',dimension:'overworld'});
  const reuse=await b('bootstrap',null,'GET',200,{'X-Pocket-Maps':map.id+':'+version});
  const brief=reuse.snapshot.maps.find(m=>m.id===map.id);
  assert.equal(brief.reuseTiles,true);assert(!brief.tiles&&!brief.previews);
  assert(brief.pins.some(p=>p.id===marker.pin.id));
  const oldVersion=version;
  const replacement=entry(native.name,sample(true,[0,15,19,33]));
  assert.equal((await update(admin,replacement)).count,1);
  const changed=await b('bootstrap',null,'GET',200,{'X-Pocket-Maps':map.id+':'+oldVersion});
  const changedMap=changed.snapshot.maps.find(m=>m.id===map.id);
  assert(changedMap.tiles&&!changedMap.reuseTiles);
  const final=await b('tiles/'+changedMap.tiles[0].id);
  assert.equal(pixel(final,0,0),0x0f1321ff);assert.equal(pixel(final,3,1),0x436478ff);
  assert.equal((await update(b,entry(raw.name,region(false)))).count,1);
  const mixedUpdate=await b('tiles/'+(await state()).tiles[0].id);
  assert.equal(pixel(mixedUpdate,0,0),0x0f1321ff);
  assert.equal(pixel(mixedUpdate,3,1),0x62733cff,'同块补绘区的再次更新仍会生效');
});
