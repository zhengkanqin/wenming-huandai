import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {PNG} from 'pngjs';
import {fixture} from '../tools/test-service.mjs';

const image=byte=>{
  const png=new PNG({width:256,height:256});
  png.data.fill(byte);
  const bytes=PNG.sync.write(png);
  return {bytes,cover:'data:image/png;base64,'+bytes.toString('base64')};
};
const scoped=(f,c,path,headers={})=>fetch(f.base+path,{headers:{Cookie:c.cookie(),...headers}});

test('频道封面只按需返回原始字节，校验可见权限、版本、清除和删除',async t=>{
  const f=await fixture();t.after(()=>f.close());
  const a=f.client(),b=f.client();await a.login('noah');await b.login('miner2');
  const first=image(255),other=image(13);
  const {channel}=await a('control/channels',{name:'样本',cover:first.cover});
  const id=channel.id,path='control/channels/'+id;
  const cover=channel.cover;
  assert.match(cover,/^\/api\/channel-covers\/space-[\w-]+\/[a-f0-9]{24}\.png$/);
  for(const data of [await a.snapshot(),(await a('session')).snapshot]){
    assert.equal(data.controlPlane.channels.find(s=>s.id===id).cover,cover);
    assert.ok(!JSON.stringify(data).includes(first.cover));
  }
  const r=await scoped(f,a,cover);
  assert.equal(r.status,200);assert.equal(r.headers.get('content-type'),'image/png');
  assert.match(r.headers.get('cache-control'),/private/);
  assert.deepEqual(Buffer.from(await r.arrayBuffer()),first.bytes);
  const etag=r.headers.get('etag');assert.ok(etag);
  const validate={'If-None-Match':etag};
  assert.equal((await scoped(f,a,cover,validate)).status,304);
  assert.equal((await scoped(f,b,cover,validate)).status,404);
  assert.equal((await fetch(f.base+cover)).status,401);
  await a(path,{cover:'data:image/svg+xml;base64,YQ=='},'PATCH',400);
  assert.equal((await scoped(f,a,cover,validate)).status,304);
  await a(path,{visibility:'public'},'PATCH');
  assert.equal((await scoped(f,b,cover)).status,200);
  const updated=(await a(path,{cover:other.cover},'PATCH')).channel;
  assert.notEqual(updated.cover,cover);
  assert.equal((await scoped(f,a,cover,validate)).status,404);
  assert.deepEqual(await a(updated.cover.slice(5)),other.bytes);
  await a(path,{cover:''},'PATCH');
  assert.equal((await scoped(f,b,updated.cover)).status,404);
  await a(path,{cover:other.cover},'PATCH');
  await a(path,{},'DELETE');
  assert.equal((await scoped(f,a,updated.cover)).status,404);
  const db=new DatabaseSync(join(f.dir,'pocket.sqlite'),{readOnly:true});t.after(()=>db.close());
  assert.equal(db.prepare("SELECT id FROM records WHERE kind='channel_cover' AND id=?").get(id),undefined);
});

test('旧频道内嵌封面在启动时无损迁移，重启地址不变，JSON 压缩支持协商',async t=>{
  const old=await fixture();t.after(()=>old.close());
  const user=old.client();await user.login('miner2');
  const {channel}=await user('control/channels',{name:'历史封面'});
  await old.close();
  const {cover,bytes}=image(101);
  const db=new DatabaseSync(join(old.dir,'pocket.sqlite'));
  db.prepare("UPDATE records SET json=json_set(json,'$.cover',?) WHERE kind='channel_space' AND id=?").run(cover,channel.id);
  db.close();
  let url;
  for(let n=0;n<2;n++){
    const server=await fixture({baseDir:old.dir});
    try{
      const client=server.client(),s=await client.login('miner2');
      const space=s.controlPlane.channels.find(v=>v.id===channel.id);
      assert.equal(space.name,channel.name);assert.ok(space.cover.startsWith('/api/channel-covers/'));
      if(n)assert.equal(space.cover,url);
      url=space.cover;
      assert.deepEqual(await client(url.slice(5)),bytes);
      for(const [accept,gzip] of [['gzip, deflate, br',true],['gzip;q=0',false],['identity',false],['br, gzip;q=0.8',true]]){
        const r=await scoped(server,client,'/api/bootstrap',{'Accept-Encoding':accept});
        assert.equal(r.headers.get('content-encoding'),gzip?'gzip':null);
        assert.match(r.headers.get('server-timing'),/^app;dur=\d/);
        assert.match(r.headers.get('vary'),/Accept-Encoding/i);
        const raw=Buffer.from(await r.arrayBuffer());
        if(gzip)assert.ok(Number(r.headers.get('content-length'))<raw.length/2);
        assert.equal(JSON.parse(raw).snapshot.controlPlane.channels.find(v=>v.id===channel.id).cover,url);
      }
    }finally{await server.close();}
  }
});
