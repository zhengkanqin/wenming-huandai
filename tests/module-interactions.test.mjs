import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {fixture} from '../tools/test-service.mjs';
import {modules,makeModule,initialLink,single} from '../public/layout.js';
import {fitBox,followCamera} from '../public/map-view.js';
import {shareData,shareChart} from '../public/share-chart.js';

const sid='private-admin',url='control/boards/'+sid;
async function study(t,types){
  const f=await fixture({adminLab:true});t.after(()=>f.close());
  const api=f.client(),snapshot=await api.login('admin');
  const sources=snapshot.channels.filter(c=>c.spaceId===sid);
  const list=[];
  for(const type of types)list.push(makeModule(type,sources,snapshot.maps,list));
  const version=snapshot.controlPlane.channels.find(s=>s.id===sid).layoutVersion;
  return {api,sources,list,version};
}

test('模拟拉杆只写 0 至 15 的激活强度，原信道值不变，普通开关仍校验目标值',async t=>{
  const {api,sources,list,version}=await study(t,['analog','compact','switch-bank','minimal']);
  const [fader,toggle,bank]=list;
  assert(single.has('analog')&&single.has('compact')&&single.has('minimal')&&!single.has('switch-bank'));
  assert.equal(bank.config.links.length,3);
  const ids=list.slice(0,3).flatMap(m=>m.config.links.map(l=>l.channel));
  assert.equal(new Set(ids).size,ids.length);
  const saved=await api(url,{version,modules:list},'PUT');
  const payload=(m,strength,index=0)=>({id:m.config.links[index].channel,moduleId:m.id,linkIndex:index,
    strength,requestId:crypto.randomUUID(),layoutVersion:saved.version});
  const load=async()=> (await api.snapshot()).channels.find(c=>c.id===fader.config.links[0].channel);
  const original=await load();
  for(const strength of [0,1,7,15,0]){
    const {command}=await api('channels/signal',payload(fader,strength));
    assert.equal(command.strength,strength);
    for(let n=0;n<30;n++){
      const snap=await api.snapshot();
      if(snap.commands.find(q=>q.id===command.id)?.status==='acked')break;
      await wait(40);
    }
    const got=await load();
    assert.equal(got.value,original.value);
    assert.equal(got.strength,strength);assert.equal(got.active,strength>0);
  }
  for(const n of [-1,15.1,3.2,16,'3',null,undefined])await api('channels/signal',payload(fader,n),'POST',400);
  await api('channels/write',{...payload(fader,4),value:'20'},'POST',400);
  await api('channels/signal',payload(toggle,8),'POST',409);
  await api('channels/signal',{...payload(bank,15),linkIndex:1},'POST',409);
  await api('channels/signal',{...payload(fader,5),layoutVersion:version},'POST',409);
  fader.config.links[0]=initialLink('compact',sources.find(c=>c.type==='boolean'));
  await api(url,{version:saved.version,modules:list},'PUT',400);
});

test('地图可分别固定中心、比例尺或二者，视角和四种图例可往返保存',async t=>{
  const {api,list,version}=await study(t,['map','pie','donut','voronoi']);
  let rev=version;
  const map=list[0].config;
  map.showControls=false;map.lockInteraction=true;
  for(const [i,camera] of [undefined,{x:-125,z:75},{k:1.5},{x:12,z:-25,k:.025}].entries()){
    const mode=['side','inside','hover','none'][i];
    for(const m of list.slice(1))m.config.legendMode=mode;
    map.camera=camera;
    rev=(await api(url,{version:rev,modules:list},'PUT')).version;
    const snap=(await api.snapshot()).controlPlane.modules.filter(m=>m.spaceId===sid);
    const view=snap.find(m=>m.type==='map').config;
    assert.deepEqual(view.camera,camera);assert(!view.showControls&&view.lockInteraction);
    for(const m of snap.filter(m=>m.type!=='map'))assert.equal(m.config.legendMode,mode);
  }
  for(const camera of [{},{x:1},{z:1,k:2},{x:0,z:30000001},{k:0},{k:21},{x:0,z:null},[]]){
    map.camera=camera;
    await api(url,{version:rev,modules:list},'PUT',400);
  }
  delete map.camera;
  list[1].config.legendMode='bad';
  await api(url,{version:rev,modules:list},'PUT',400);
});

test('可见信道优先，固定中心后自动比例尺覆盖最远节点，单点与空图保持可用',()=>{
  const route=[[-100,64,-75],[50,64,95]],markers=[[3000,10,3000]],base=[[-10000,0,-10000],[10000,0,10000]];
  const fit=(a,b,c,fixed)=>followCamera(760,550,a,b,c,fixed);
  const all=fit(route,markers,base),track=fit(route,[],[]);
  assert.deepEqual(all,track);assert.equal(track.x,-25);assert.equal(track.z,10);
  assert.deepEqual(fit([],markers,base),{x:3000,z:3000,k:2});
  assert.deepEqual(fit([],[],[]),{x:0,z:0,k:1});
  assert.deepEqual(fit(route,markers,base,{k:.25}),{...track,k:.25});
  assert.deepEqual(fitBox([],640,480,.8,{x:300,z:20}),{x:300,z:20,k:1});
  const fixed=fit(route,markers,base,{x:-125,z:-75});
  assert.equal(fixed.x,-125);assert.equal(fixed.z,-75);assert(fixed.k<track.k);
  for(const [x,,z] of route){assert(Math.abs(x-fixed.x)*fixed.k<380);assert(Math.abs(z-fixed.z)*fixed.k<275);}
});

test('占比图跳过非正数，尾项归并保留总量，文字转义，重复读数复用分区',()=>{
  const rows=Array.from({length:105},(_,i)=>({n:i-3,c:{name:'来源'},l:{label:'<数据 & '+i+'>',color:'#116699'},sourceIndex:i}));
  const total=rows.reduce((n,r)=>n+Math.max(r.n,0),0);
  for(const type of ['pie','donut','voronoi']){
    const s={},m={name:modules[type].name,type,config:{digits:0,legendMode:'side'}};
    const data=shareData(rows,type==='voronoi');
    assert.equal(data.length,type==='voronoi'?24:64);
    assert.equal(data.reduce((n,r)=>n+r.n,0),total);
    const html=shareChart(m,s,rows);
    assert(!html.includes('<title>')&&!html.includes(' title=')&&!html.includes('<数据')&&!html.includes('NaN'));
    assert(html.includes('&lt;数据 &amp;')&&html.includes('其他 '));
    const first=s.cells;
    if(type==='voronoi')assert(first.length);
    shareChart(m,s,rows);assert.equal(s.cells,first);
    assert.match(shareChart(m,s,rows.slice(0,3)),/暂无正值/);
    assert(!shareChart(m,s,rows.slice(-1)).includes('NaN'));
  }
});

test('本地车间展示保留现有绑定，新增模块使用模拟主机，重启后不再排列',async t=>{
  const {execFileSync}=await import('node:child_process');
  const f=await fixture({adminLab:true});t.after(()=>f.close());
  const snap=await f.client().login('admin');
  const space=snap.controlPlane.channels.find(c=>c.id==='workshop');
  const before=snap.controlPlane.modules.filter(m=>m.spaceId==='workshop');
  await f.close();
  const env={...process.env,DATA_DIR:f.dir,NODE_ENV:'test'};
  const run=()=>execFileSync(process.execPath,['--input-type=module','-e',
    'import {populateWorkshop} from "./tools/workshop-exhibit.mjs";populateWorkshop('+space.layoutVersion+')'],{env});
  run();run();
  const loaded=await fixture({adminLab:true,baseDir:f.dir});t.after(()=>loaded.close());
  const api=loaded.client(),now=await api.login('admin');
  const current=now.controlPlane.modules.filter(m=>m.spaceId==='workshop');
  assert.equal(new Set(current.map(m=>m.type)).size,Object.keys(modules).length);
  assert(current.every(m=>!m.locked));
  for(const original of before)assert.deepEqual(current.find(m=>m.id===original.id)?.config.links,original.config.links);
  for(const m of current.filter(m=>!before.some(o=>o.id===m.id))){
    assert(m.config.links.every(l=>l.channel.startsWith('lab:workshop:')));
  }
  const visible=(await loaded.client().login('miner2')).controlPlane.modules.filter(m=>m.spaceId==='workshop');
  assert.equal(visible.length,current.length);
  assert(!visible.some(m=>m.locked));
  const analog=current.find(m=>m.type==='analog');
  const {command}=await api('channels/signal',{id:analog.config.links[0].channel,requestId:crypto.randomUUID(),moduleId:analog.id,linkIndex:0,layoutVersion:space.layoutVersion+1,strength:9});
  for(let i=0;i<30;i++){
    if((await api.snapshot()).commands.find(c=>c.id===command.id)?.status==='acked')break;
    await wait(50);
  }
  const result=await api.snapshot();
  assert.equal(result.channels.find(c=>c.id===analog.config.links[0].channel).strength,9);
  assert.deepEqual((await loaded.client('public-gateway')('gateway/poll')).commands,[]);
});
