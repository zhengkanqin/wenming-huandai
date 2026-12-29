import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,mkdtemp,writeFile,rename} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {PNG} from 'pngjs';
import {staticAssets} from '../lib/asset-cache.mjs';
import {fixture} from '../tools/test-service.mjs';

const year='max-age=31536000, immutable';
const tag=res=>res.headers.get('etag');
const validator=value=>({'If-None-Match':value});
const controls=res=>res.headers.get('cache-control');
async function temp(){
  const dir=resolve('.cache','tests');
  await mkdir(dir,{recursive:true});
  return mkdtemp(join(dir,'assets-'));
}
function png(red=77){
  const p=new PNG({width:512,height:512});
  for(let i=0;i<p.data.length;i+=4)p.data.set([red,133,56,255],i);
  return PNG.sync.write(p);
}

test('替换同尺寸素材后引用它的网页和样式自动更新，未改动素材的地址保持稳定',async()=>{
  const dir=await temp();
  await writeFile(join(dir,'index.html'),'<img src="/icon.svg"><img src="/other.png">');
  await writeFile(join(dir,'theme.css'),'body{background:url(icon.svg)}.a{background:url("data:image/svg+xml,inline")}');
  await writeFile(join(dir,'icon.svg'),'<svg id="a"/>');
  await writeFile(join(dir,'other.png'),png());
  const read=async()=>{
    const files=staticAssets(dir,true);
    const home=await files('index.html',''),css=await files('theme.css','');
    const url=home.body.toString().match(/icon\.svg(\?v=[0-9a-f]{24})/)[1];
    assert(css.body.toString().includes('icon.svg'+url));
    assert(css.body.toString().includes('data:image/svg+xml,inline'));
    assert.equal((await files('icon.svg',url)).headers['Cache-Control'],'public, '+year);
    assert.equal((await files('icon.svg','?v=wrong')).headers['Cache-Control'],'no-cache');
    return {home:home.headers.ETag,css:css.headers.ETag,url,other:home.body.toString().split('other.png')[1]};
  };
  const old=await read();
  await writeFile(join(dir,'icon.svg'),'<svg id="b"/>');
  const next=await read();
  for(const k of ['home','css','url'])assert.notEqual(old[k],next[k]);
  assert.equal(old.other,next.other);
});

test('项目图片、资源预览、头像、图集及站点素材的缓存和权限',async t=>{
  const baseDir=await temp(),dir=join(baseDir,'test-icons');
  await mkdir(dir,{recursive:true});
  const prior=process.env.ITEM_ATLAS_DIR;
  process.env.ITEM_ATLAS_DIR=dir;
  let f;
  try{f=await fixture({baseDir});}
  finally{if(prior===undefined)delete process.env.ITEM_ATLAS_DIR;else process.env.ITEM_ATLAS_DIR=prior;}
  t.after(()=>f.close());
  const a=f.client();await a.login('admin');
  const get=(path,headers={},method='GET')=>fetch(f.base+path,{method,headers:{Cookie:a.cookie(),...headers}});
  const bytes=png(),asset=(await a('project-images',bytes)).file.id;
  const {project}=await a('projects',{name:'图片检查',cover:asset});
  const root='projects/'+project.id;
  const image='/api/project-files/'+asset;
  const unchanged=async(path,r)=>{
    assert.ok(tag(r));
    const again=await get(path,validator(tag(r)));
    assert.equal(again.status,304);assert.equal(tag(again),tag(r));
    assert.equal(controls(again),controls(r));assert.equal((await again.arrayBuffer()).byteLength,0);
  };
  await t.test('图标及背景使用有效版本，HTML、脚本及样式校验最新内容',async()=>{
    for(const path of ['/','/styles.css','/modules.css','/editor.css','/signin.js']){
      const r=await get(path),text=await r.text();
      assert.equal(controls(r),'no-cache');await unchanged(path,r);
      if(path.endsWith('.js'))continue;
      const urls=new Set(text.match(/[\w-]+\.svg\?v=[a-f0-9]{24}/g));
      assert(urls.size>0);
      for(const url of urls){
        const res=await get('/'+url),head=await get('/'+url,{},'HEAD');
        assert.equal(controls(res),'public, '+year);
        assert.equal(tag(head),tag(res));assert.equal((await head.arrayBuffer()).byteLength,0);
        const file=Buffer.from(await res.arrayBuffer());
        assert.equal(+head.headers.get('content-length'),file.length);
        assert.equal(createHash('sha256').update(file).digest('hex').slice(0,24),url.split('=')[1]);
        assert.equal(controls(await get('/'+url.split('?')[0])),'no-cache');
        await unchanged('/'+url,res);
      }
    }
  });
  await t.test('封面缩略图与原图分开缓存，换图后旧地址的校验请求返回 404',async()=>{
    const full=await get(image),thumb=await get(image+'?thumb=1');
    assert.equal(controls(full),'private, '+year);assert.equal(controls(thumb),controls(full));
    assert.equal(full.headers.get('vary'),'Cookie');assert.notEqual(tag(full),tag(thumb));
    assert.equal(PNG.sync.read(Buffer.from(await thumb.arrayBuffer())).width,460);
    assert.equal(PNG.sync.read(Buffer.from(await full.arrayBuffer())).width,512);
    await unchanged(image,full);await unchanged(image+'?thumb=1',thumb);
    assert.equal((await get(image,validator(tag(thumb)))).status,200);
    assert.equal((await fetch(f.base+image,{headers:validator(tag(full))})).status,401);
    const replacement=(await a('project-images',png(111))).file.id;
    await a(root,{version:project.version,cover:replacement},'PATCH');
    assert.notEqual(replacement,asset);
    assert.equal((await get(image,validator(tag(full)))).status,404);
    assert.equal((await get('/api/project-files/'+replacement,validator(tag(full)))).status,200);
  });
  await t.test('头像与默认频道封面按内容换地址',async()=>{
    const update=async data=>{
      await a('preferences',{profile:{cover:'data:image/png;base64,'+data.toString('base64')}},'PATCH');
      const s=await a.snapshot();
      return [s.profiles.admin.image,s.controlPlane.channels.find(c=>c.id==='private-admin').cover];
    };
    const original=await update(bytes);
    for(const url of original){
      const r=await get(url);assert.equal(controls(r),'private, '+year);await unchanged(url,r);
    }
    const changed=await update(png(220));
    for(let i=0;i<2;i++){
      assert.notEqual(original[i],changed[i]);
      assert.equal((await get(original[i])).status,404);
      assert.equal((await get(changed[i])).status,200);
    }
  });
  await t.test('目录换版立即生效，物品图集长缓存，匿名校验不能跳过登录',async()=>{
    const file='1234567890abcdefaaaa.png',base='/api/items/';
    await writeFile(join(dir,file),bytes);
    const sheet=await get(base+file);
    assert.equal(controls(sheet),'private, '+year);await unchanged(base+file,sheet);
    assert.equal((await fetch(f.base+base+file,{headers:validator(tag(sheet))})).status,401);
    const name='catalog.json';
    await writeFile(join(dir,name),'{"version":1}');
    const r=await get(base+name);assert.equal(controls(r),'private, no-cache');await unchanged(base+name,r);
    await writeFile(join(dir,'next.json'),'{"version":2}');
    await rename(join(dir,'next.json'),join(dir,name));
    const next=await get(base+name,validator(tag(r)));
    assert.equal(next.status,200);assert.equal((await next.json()).version,2);
  });
  await t.test('资源图片仅预览可复用，下载、跨项目、切换账号、删除、退出分别校验',async()=>{
    const resource=async name=>(await a(root+'/resources?name='+name,bytes)).file.id;
    const id=await resource('photo.PNG'),pdf=await resource('other.pdf');
    const path='/api/project-files/'+id,url=path+'?preview='+project.id;
    const r=await get(url),h=validator(tag(r));
    assert.equal(controls(r),'private, no-cache, must-revalidate');assert.equal(r.headers.get('vary'),'Cookie');
    assert.equal(r.headers.get('content-type'),'application/octet-stream');
    assert.match(r.headers.get('content-disposition'),/^attachment/);
    assert.deepEqual(Buffer.from(await r.arrayBuffer()),bytes);await unchanged(url,r);
    const download=await get(path,h);
    assert.equal(controls(download),'no-store');assert.equal(download.status,200);
    assert.equal((await get(url+'&thumb=1',h)).status,404);
    assert.equal((await get(path+'?preview=other',h)).status,404);
    assert.equal((await get('/api/project-files/'+pdf+'?preview='+project.id,h)).status,404);
    assert.equal((await get(url,{...h,'X-Pocket-Member':'different'})).status,401);
    assert.equal((await fetch(f.base+url,{headers:h})).status,401);
    await a(root+'/resources/'+id,null,'DELETE');
    assert.equal((await get(url,h)).status,404);
    const next=await resource('new.png'),preview='/api/project-files/'+next+'?preview='+project.id;
    const logged=await get(preview);
    await a('auth/logout',{});assert.equal((await get(preview,validator(tag(logged)))).status,401);
  });
});
