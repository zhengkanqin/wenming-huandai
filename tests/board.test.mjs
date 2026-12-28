import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {fixture} from '../tools/test-service.mjs';
import {initialLink,makeModule,modules,rectangles,intersects,shift,readNumber,minimum,inventory} from '../public/layout.js';
import {PNG} from 'pngjs';
import luaparse from 'luaparse';

function board(s,id){return {version:s.controlPlane.channels.find(a=>a.id===id).layoutVersion,modules:s.controlPlane.modules.filter(m=>m.spaceId===id)};}
const path=id=>'control/boards/'+id;
const req=(row,extra={})=>({id:row.id,version:row.version,requestId:randomUUID(),...extra});
const iron=value=>({id:'public:iron',version:1,side:'right',name:'public:iron',present:true,value,strength:0,active:false,revision:3});
test('频道画布、权限、主机和读取',async t=>{
  const f=await fixture();t.after(()=>f.close());
  const admin=f.client(),c=f.client(),l=f.client(),g=f.client('public-gateway');
  const boot=await admin.login('admin');await c.login('miner2');await l.login('rio');
  const home=board(boot,'public'),demo=board(boot,'workshop');
  await t.test('公共只有地图，车间使用另外七种模块',async()=>{
    assert.deepEqual(home.modules.map(m=>m.type),['map']);
    assert.equal(home.modules[0].config.mapId,'map-central');
    assert.deepEqual(new Set(demo.modules.map(m=>m.type)),new Set(['stock','switch','button','bar','gauge','text','trend']));
    assert(!demo.modules.some(m=>m.locked));
    assert.equal(demo.modules.find(m=>m.type==='button').config.links.length,3);
    const saved=await c(path('public'),home,'PUT');
    assert.equal(saved.version,home.version+1);
    await c(path('workshop'),demo,'PUT',403);
    await c(path('private-rio')+'/series',null,'GET',403);
  });
  await t.test('按钮组独立属性、手机排布、版本冲突与越界原子回滚',async()=>{
    const b=structuredClone(demo),btn=b.modules.find(m=>m.type==='button');
    const phone=rectangles(b.modules,true);b.modules.forEach((m,i)=>m.phone=phone[i]);
    btn.config.links[0].label='发车';
    btn.config.links[0].width=8;btn.config.links[0].height=65;
    btn.config.surface='#e9f6fd';btn.config.borderColor='#3679b6';btn.config.titleColor='#173e52';
    btn.config.radius=16;btn.config.padding=18;btn.config.shadow='deep';
    btn.config.links.push({...btn.config.links[0],label:'停止',action:'signal',strength:0,width:4});
    btn.config.links[0].fontSize=22;btn.config.links[0].labelColor='#fffef5';btn.config.links[0].align='left';
    const saved=await l(path('workshop'),b,'PUT');
    assert.equal(saved.version,2);
    const draft=board(await admin.snapshot(),'workshop');
    assert.deepEqual(draft.modules.find(m=>m.id===btn.id).config.links,btn.config.links);
    const visual=draft.modules.find(m=>m.id===btn.id).config;
    assert.equal(visual.surface,btn.config.surface);assert.equal(visual.borderColor,btn.config.borderColor);
    assert.equal(visual.titleColor,btn.config.titleColor);assert.equal(visual.radius,16);
    assert.equal(visual.padding,18);assert.equal(visual.shadow,'deep');
    assert.deepEqual(draft.modules.find(m=>m.id===btn.id).phone,btn.phone);
    await admin(path('workshop'),demo,'PUT',409);
    const bad=structuredClone(draft);
    bad.modules[0].name='不能写入';
    bad.modules.at(-1).layout=bad.modules[0].layout;
    await admin(path('workshop'),bad,'PUT',400);
    bad.modules.at(-1).layout=draft.modules.at(-1).layout;
    bad.modules.find(m=>m.type==='button').config.links[0].width=0;
    await admin(path('workshop'),bad,'PUT',400);
    assert.deepEqual(board(await admin.snapshot(),'workshop'),draft);
    const other=structuredClone(draft);
    other.modules[0].config.links[0].channel='private:miner2';
    await admin(path('workshop'),other,'PUT',403);
    const action={version:1,id:btn.config.links[0].channel,ticks:20,strength:15,requestId:randomUUID(),moduleId:btn.id,layoutVersion:2,linkIndex:0};
    await admin('channels/pulse',{...action,layoutVersion:1},'POST',409);
    await admin('channels/pulse',{...action,strength:14},'POST',409);
    const cmd=(await admin('channels/pulse',action)).command;
    assert.equal((await admin('channels/pulse',action)).command.id,cmd.id);
    const {commands}=await g('gateway/poll');
    assert.equal(commands.length,1);assert.equal(commands[0].ticks,20);
    await g('gateway/ack',{...commands[0],ok:true});
  });
  await t.test('真实上报只跟踪已关联的数值，不重复制造趋势',async()=>{
    for(const count of [1,1,38,0])await g('gateway/sync',{channels:[iron(count)]});
    const series=(await admin(path('workshop')+'/series')).series;
    assert.deepEqual(series['module-workshop-trend'][0].map(p=>p[1]),[1,38,0]);
    for(let n=1;n<=34;n++)await g('gateway/sync',{channels:[iron(n)]});
    assert.equal((await c(path('workshop')+'/series')).series['module-workshop-trend'][0].length,30);
    assert.equal(readNumber({field:'value',path:'items.0.count'},{value:'{"items":[{"count":0}]}',present:true}),0);
    assert.equal(readNumber({field:'value',path:'x'},{value:'broken',present:true}),null);
  });
  await t.test('授权可查看、可编辑、取消后撤回值、模块与记录',async()=>{
    const id='private-rio',sub=(await l('control/subscriptions',{channelId:id,user:'miner2',permission:'view'})).subscription;
    const copy=await c.snapshot(),m=board(copy,id),src=copy.channels.find(c=>c.id==='private:rio');
    assert(src&&!src.canWrite);
    assert.equal(m.modules.length,1);
    await c(path(id),m,'PUT',403);
    await l('control/subscriptions/'+sub.id,{permission:'edit'},'PATCH');
    await c(path(id),m,'PUT');
    const cmd=(await c('channels/write',req(src,{value:'授权测试'}))).command;
    await l('control/subscriptions/'+sub.id,{},'DELETE');
    const after=await c.snapshot();
    assert(!after.channels.some(c=>c.id===src.id));
    assert(!after.controlPlane.modules.some(m=>m.spaceId===id));
    assert(!after.commands.find(c=>c.id===cmd.id));
    assert.equal((await f.client('private-rio')('gateway/poll')).commands.length,0);
  });
  await t.test('跨主机映射，安装包可解析，停用、删除或作废会锁定模块',async()=>{
    const {host,install}=await admin('control/hosts',{name:'公共补充主机'});
    assert(install.installer.includes(host.id));
    luaparse.parse(install.installer,{luaVersion:'5.2'});
    assert.deepEqual(JSON.parse(install.files['pocket.json']).gateway,host.id);
    assert.equal(JSON.parse((await admin('control/hosts/public-gateway/install')).install.files['pocket.json']).token,f.keys['public-gateway']);
    assert.equal((await c('control/hosts/'+host.id+'/install')).install.gateway,host.id);
    await c('control/hosts/private-rio/install',null,'GET',403);
    const def={gateway:host.id,spaceId:'public',binding:'disp',side:'back',name:'控制',type:'boolean',access:'members'};
    const row=(await admin('channels',def)).channel;assert.equal(row.gateway,host.id);
    await c('channels',{...def,spaceId:'private-miner2'},'POST',403);
    const boardDraft=board(await admin.snapshot(),'workshop');
    const m=boardDraft.modules.find(m=>m.type==='button');
    m.config.links.push({...initialLink('button',row),value:'true',action:'write'});
    await admin(path('workshop'),boardDraft,'PUT');
    const lock=async()=>board(await admin.snapshot(),'workshop').modules.find(o=>o.id===m.id);
    assert(!(await lock()).locked);
    await admin('channels/'+row.id,{version:row.version,enabled:false},'PATCH');
    assert((await lock()).locked);
    await admin('channels/'+row.id,{version:row.version+1,enabled:true},'PATCH');
    assert(!(await lock()).locked);
    await admin('control/hosts/'+host.id,{},'DELETE');
    assert((await lock()).locked);
    const old=m.config.links[0];
    await admin('channels/pulse',{id:old.channel,requestId:randomUUID(),ticks:old.ticks,strength:old.strength,moduleId:m.id,linkIndex:0,layoutVersion:3},'POST',409);
    await admin('channels/'+row.id,{version:row.version+2},'DELETE');
    assert((await lock()).locked);
    assert(!(await c.snapshot()).channels.some(c=>c.id===row.id));
    const repair=board(await admin.snapshot(),'workshop');
    repair.modules.find(o=>o.id===m.id).config.links.pop();
    await admin(path('workshop'),repair,'PUT');
    assert(!(await lock()).locked);
  });
  await t.test('新增成员即可登录，先订阅指定频道，自己的主机独立授权',async()=>{
    const details={name:'RailChief',role:'调度员',password:'test-sample-password',channelId:'private-rio',permission:'view'};
    await c('control/users',details,'POST',403);
    await admin('control/users',{...details,channelId:'missing-channel'},'POST',404);
    await admin('control/users',details,'POST');
    await admin('control/users',{...details,name:'railchief'},'POST',409);
    const r=f.client(),s=await r.login(details.name,details.password);
    assert.equal(s.user.role,'调度员');assert(s.controlPlane.channels.some(a=>a.id==='private-RailChief'&&a.canEdit));
    assert(s.channels.some(c=>c.id==='private:rio'&&!c.canWrite));
    const h=(await r('control/hosts',{name:'副站',owner:details.name})).host;
    const created=await r('channels',{gateway:h.id,name:'停车',type:'boolean',binding:'stop',access:'members',spaceId:'private-RailChief'});
    assert.equal(created.channel.gateway,h.id);
    assert(!(await l.snapshot()).channels.some(c=>c.id===created.channel.id));
  });
  await t.test('图集须登录，按页取图，不向所有用户推送图集',async()=>{
    await f.client()('items/catalog.json',null,'GET',401);
    const data=await c('items/catalog.json');
    const idx=data.items.find(([name])=>name==='minecraft:iron_ingot')[2];
    assert(idx>=0&&data.items.length>1000);
    const png=PNG.sync.read(await c('items/'+data.pages[Math.floor(idx/256)]+'.png'));
    assert.equal(png.width,768);assert.equal(png.height,768);
    assert(!JSON.stringify(boot).includes(data.pages[0]));
  });
});
test('存量支持数组、键值表、合并同物品和异常格式',()=>{
  const source=value=>({present:true,value:JSON.stringify(value)});
  const l={field:'value',list:true};
  assert.deepEqual(inventory(l,source({'minecraft:iron_ingot':5})),[{item:'minecraft:iron_ingot',count:5,label:''}]);
  const items=[{id:'create:iron_sheet',count:'0'},{name:'create:iron_sheet',count:3},{item:'minecraft:diamond',amount:64,displayName:'金刚石'}];
  assert.deepEqual(inventory({...l,path:'storage.items'},source({storage:{items}})).map(r=>r.count),[3,64]);
  assert.equal(inventory(l,source([{item:'bad',count:12}])),null);
  assert.equal(inventory(l,source({'minecraft:stone':-1})),null);
  assert.deepEqual(inventory(l,source([])),[]);
});
test('电脑和手机网格调整后尺寸合法、无重叠且独立',()=>{
  let x=0xf009;
  const rand=n=>{x=(x*16807)%2147483647;return x%n;};
  const list=[];
  for(let i=0;i<26;i++)list.push(makeModule(Object.keys(modules)[rand(8)],[],[],list));
  for(const phone of [true,false]){
    const orig=JSON.stringify(list.map(m=>m[phone?'layout':'phone']));
    for(let i=0;i<480;i++){
      const boxes=shift(list,rand(list.length),{x:rand(18)-3,y:rand(56)-5,w:rand(16),h:rand(18)},phone);
      for(const [j,b] of boxes.entries()){
        const [mw,mh]=minimum(list[j].type,phone);
        assert(b.x>=0&&b.y>=0&&b.w>=mw&&b.h>=mh&&b.x+b.w<=(phone?4:12));
        assert(!boxes.some((a,k)=>k!==j&&intersects(a,b)));
        list[j][phone?'phone':'layout']=b;
      }
    }
    assert.equal(JSON.stringify(list.map(m=>m[phone?'layout':'phone'])),orig);
  }
});

test('满版画布轻移固定、相邻换位、扩大高度只推下方邻居，键帽手机默认高度自适应',()=>{
  const deck=Array.from({length:40},(_,i)=>({type:'stock',layout:{x:3*(i%4),y:3*Math.floor(i/4),w:3,h:3}}));
  const original=rectangles(deck,false);
  const move=(x,y)=>shift(deck,0,{x,y,w:3,h:3},false);
  assert.deepEqual(move(1,0),original);
  assert.deepEqual(move(1,1),original);
  const swapped=move(2,0);
  assert.deepEqual(swapped.slice(0,2),[original[1],original[0]]);
  assert.deepEqual(swapped.slice(2),original.slice(2));
  const tall=shift(deck,0,{x:0,y:0,w:3,h:4},false);
  for(let i=1;i<deck.length;i++){
    assert.equal(tall[i].y,original[i].y+(i%4===0?1:0));assert.equal(tall[i].x,original[i].x);
  }
  const pair=deck.slice(0,2).map(m=>({...m,type:'key'}));
  assert.deepEqual(rectangles(pair,true).map(r=>[r.w,r.h]),[[2,2],[2,2]]);
  const lever={...pair[0],type:'switch'};
  for(const both of [[lever,pair[1]],[pair[0],{...lever,layout:pair[1].layout}]]){
    assert.deepEqual(rectangles(both,true).map(r=>[r.w,r.h]),[[2,2],[2,2]]);
  }
  assert.deepEqual(rectangles([pair[0]],true)[0],{x:0,y:0,w:4,h:3});
  const custom={x:0,y:0,w:4,h:5};
  assert.deepEqual(rectangles([{...pair[0],phone:custom}],true)[0],custom);
});
