import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {fixture} from '../tools/test-service.mjs';
import {fingerprint,packEntries} from '../public/folder.js';

const point={label:'站点',dimension:'overworld',kind:'point',points:[[-1,64,20]],color:'#234567'};
const path='maps/map-central/pins';
const pins=async api=>(await api.snapshot()).maps.find(m=>m.id==='map-central').pins;
const board=async(api,spaceId,modules)=>{
  const {controlPlane:p}=await api.snapshot();
  const {layoutVersion:version}=p.channels.find(s=>s.id===spaceId);
  return api('control/boards/'+spaceId,{modules,version},'PUT');
};
const atlas=(m,id,y=0)=>({...m,id,config:{...m.config,links:[]},layout:{x:0,y,w:12,h:9},phone:undefined});

test('一个底图上的模块分开读写，跨模块 ID 无法修改、删除或泄漏私有标注',async t=>{
  const f=await fixture();t.after(()=>f.close());
  const a=f.client(),b=f.client(),outsider=f.client();
  const s=await a.login('admin');await b.login('miner2');await outsider.login('noah');
  const left=atlas(s.controlPlane.modules.find(m=>m.id==='module-base-map'),'module-left');
  const right=atlas(left,'module-right',9),mine=atlas(left,'module-mine');
  await board(a,'public',[left,right]);await board(b,'private-miner2',[mine]);
  await b(path,point,'POST',400);
  const p=(await b(path,{...point,moduleId:left.id})).pin;
  const q=(await b(path,{...point,moduleId:right.id,private:true,label:'个人标注'})).pin;
  const r=(await b(path,{...point,moduleId:mine.id,label:'私有频道上的公开标注'})).pin;
  assert.equal((await pins(b)).length,3);
  assert.deepEqual((await pins(outsider)).map(p=>p.moduleId),[left.id]);
  assert(!JSON.stringify((await outsider.snapshot()).activity).includes(r.label));
  await outsider(path,{...point,moduleId:mine.id},'POST',403);
  await b(path+'/'+r.id,{moduleId:left.id,version:1},'DELETE',403);
  await b(path+'/'+p.id,{...point,moduleId:right.id,version:1},'PATCH',403);
  await a(path+'/'+p.id,{moduleId:right.id,version:1},'DELETE',403);
  await b(path+'/'+p.id,{...point,moduleId:left.id,version:1,label:'左侧已改'},'PATCH');
  await b(path+'/'+p.id,{moduleId:left.id,version:1},'DELETE',409);
  assert.equal((await pins(b)).find(x=>x.id===q.id).label,q.label);
  await board(a,'public',[{...left,name:'改名'},right]);
  assert.equal((await pins(b)).find(x=>x.id===p.id).label,'左侧已改');
  await board(a,'public',[left]);await board(a,'public',[left,right]);
  assert(!(await pins(b)).some(x=>x.id===q.id));
  await b(path+'/'+p.id,{moduleId:left.id,version:2},'DELETE');
  assert.deepEqual((await pins(b)).map(x=>x.id),[r.id]);
  assert.equal((await a.snapshot()).maps[0].version,s.maps[0].version);
});

test('旧底图的标注只迁入一份，再次启动不重复',async t=>{
  let f=await fixture();
  t.after(()=>f.close());
  await f.close();
  const db=new DatabaseSync(join(f.dir,'pocket.sqlite'));
  const old={id:'pin-old',...point,by:'admin',version:1,owner:null};
  db.prepare("UPDATE records SET json=json_set(json,'$.pins',json(?)) WHERE kind='map' AND id='map-central'").run(JSON.stringify([old]));
  db.close();
  for(let i=0;i<2;i++){
    f=await fixture({baseDir:f.dir});
    const api=f.client();await api.login('admin');
    assert.deepEqual(await pins(api),[{...old,moduleId:'module-base-map'}]);
    await f.close();
  }
});

test('同一份路标的同步清单按模块独立，删除不会通过其他模块的同步复活',async t=>{
  const f=await fixture();t.after(()=>f.close());
  const admin=f.client(),s=await admin.login('admin');
  const original=s.controlPlane.modules.find(m=>m.id==='module-base-map');
  const first=atlas(original,'module-left'),second=atlas(original,'module-right',9);
  await board(admin,'public',[first,second]);
  const map=s.maps.find(m=>m.id==='map-central'),source=await fingerprint('shared');
  const name='null/waypoints_0.txt',file=new File(['waypoint:港口:H:-2:64:32:1:false:0\n'],'mw.txt');
  const body=Buffer.from(await packEntries([{name,file,size:file.size}]).arrayBuffer());
  const uri='maps/upload?file=xaero.pmap&source='+source+'&id='+map.id+'&version='+map.version+'&moduleId=';
  const manifest=id=>admin('maps/'+map.id+'/manifest?moduleId='+id);
  assert.equal((await admin(uri+first.id,body)).waypoints,1);
  assert((await manifest(first.id)).hashes[name]);
  assert(!(await manifest(second.id)).hashes[name]);
  assert.equal((await admin(uri+second.id,body)).waypoints,1);
  const p=(await pins(admin)).find(p=>p.moduleId===first.id);
  await admin(path+'/'+p.id,{moduleId:first.id,version:p.version},'DELETE');
  for(const m of [first,second])assert.equal((await admin(uri+m.id,body)).waypoints,0);
  assert.deepEqual((await pins(admin)).map(p=>p.moduleId),[second.id]);
});
