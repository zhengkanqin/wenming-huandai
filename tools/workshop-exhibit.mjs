// Explicit, local-only operation. The server never runs this layout on startup.
// A second run must not overwrite subsequent edits to the workshop.
import {isDeepStrictEqual} from 'node:util';
import {all,get,put,channel,administrator,gid,live,transaction,spaceOf,check} from '../lib/core.mjs';
import {inSpace,saveBoard} from '../lib/boards.mjs';
import {modules,initialLink,makeModule,rectangles,intersects,validSize} from '../public/layout.js';
import {validateMappingValue} from '../lib/channels.mjs';

const spaceId='workshop',gateway='demo-workshop-local',prefix='lab:workshop:';
const specs=[
  ['drive','传动强度','number',0,{strength:10}],
  ['throttle','供料强度','number',0,{strength:7}],
  ['feedA','一线供料','number',0,{strength:12}],
  ['feedB','二线供料','number',0,{strength:5}],
  ['feedC','三线供料','number',0,{strength:9}],
  ['light','照明总控','boolean',true,{strength:15}],
  ['belt','传送带','boolean',true,{strength:15}],
  ['pump','冷却泵','boolean',false],
  ['sort','分拣机','boolean',true,{strength:15}],
  ['gate','卸货闸门','boolean',false],
  ['speed','供能效率','number',72,{unit:'%'}],
  ['rpm','动力轴转速','number',184,{unit:'rpm'}],
  ['tank','冷却液位','number',680,{unit:'mB'}],
  ['buffer','中转仓库存','text',{items:[
    {id:'minecraft:iron_ingot',count:384,displayName:'铁锭'},
    {id:'minecraft:copper_ingot',count:192,displayName:'铜锭'},
    {id:'minecraft:gold_ingot',count:96,displayName:'金锭'},
    {id:'minecraft:diamond',count:48,displayName:'钻石'}
  ]},{mappingType:'stock'}],
  ['lines','各线产出','text',[52,28,20],{mappingType:'array'}],
  ['stores','料仓占用','text',[32,21,18,13,9,7],{mappingType:'array'}],
  ['lift','升降机','boolean',true,{strength:15}],
  ['pulse','装车计数','number',0,{defaultAction:'pulse',unit:'次'}],
  ['supply','供料选择','text','铁锭'],
  ['lane','分流选择','text','东站'],
  ['board','站台信息','text','东站　2 号站台\n下一班车已就绪'],
  ['note','工位便签','text','交班前\n检查冷却泵\n清点铁板'],
  ['schedule','装车通知','text','东站开往中央站的货运列车即将发车，请完成装车。'],
  ['terminal','流水线状态','text','LINE 03   ONLINE'],
  ['chat','车间联络','text',[{sender:'调度室',text:'东站还需要多少铁轨？'},{sender:'装车组',text:'两组，放在二号站台。'}],{mappingType:'dialogue'}],
  ['order','配送单','text',{address:'东站二号站台',items:[{item:'minecraft:rail',count:128},{item:'minecraft:iron_ingot',count:64}]},{mappingType:'logistics'}],
  ['map','车间路线','map',{points:[{x:-46,y:68,z:310,name:'中央站台'},{x:168,y:68,z:310,name:'东站'}],lines:[[[-192,68,98],[-192,68,244],[-46,68,310],[168,68,310]]],areas:[[[10,64,150],[108,64,150],[108,64,240],[10,64,240]]]},{color:'#ffb237'}],
  ['history','班次产量','text',[16,26,19,35,30,48,42,63],{mappingType:'array'}]
];

function installSignals(){
  check(!get('gateway',gateway),'本地主机名已被占用');
  const time=Date.now(),names=new Set(all('channel').filter(c=>spaceOf(c)===spaceId).map(c=>c.name));
  const channels=new Map();
  for(const [key,name,type,raw,extra={}] of specs){
    const id=prefix+key;
    check(!get('channel',id)&&!names.has(name),'演示信道名称已存在 '+name);
    const value=typeof raw==='object'?JSON.stringify(raw):raw;
    validateMappingValue(extra.mappingType||'none',value);
    const row=channel(id,name,type,value,'members',null,{
      defaultAction:'write',remark:'工厂车间本地演示',spaceId,gateway,side:'back',bridge:'back',binding:name,
      revision:1,reported:true,readMode:'live',createdAt:time+channels.size,updatedAt:time,active:!!extra.strength,...extra
    });
    channels.set(key,put('channel',row));names.add(name);
  }
  put('gateway',{id:gateway,hostClassId:gid(),owner:null,hostClassName:'公共主机类',name:'车间展示台（本地模拟）',
    virtual:true,kind:'public',createdAt:time,seen:time,scanned:true,devices:[{side:'back',channels:specs.map(s=>s[1])}],computer:null});
  return channels;
}

function gallery(prior,signals){
  const output=[],pool=prior.slice(),maps=all('map');
  const link=(type,key,i=0,extra={})=>({...initialLink(type,signals.get(key),i),...extra});
  const add=(type,x,y,w,h,key,patch={},custom)=>{
    const reuse=pool.findIndex(m=>m.type===type);
    let m;
    if(reuse>=0)m=pool.splice(reuse,1)[0];
    else{
      m=makeModule(type,[],maps);
      m.id='module-gallery-'+type;
      const links=custom||[link(type,key)];
      check(links.every(l=>l.channel.startsWith(prefix)),'演示模块的信道必须是本地模拟信道');
      Object.assign(m.config,{links,...patch});
    }
    m.layout={x,y,w,h};output.push(m);return m;
  };
  add('analog',0,0,3,3,'drive');
  add('analog-real',3,0,3,3,'throttle');
  add('compact',6,0,3,3,'light');
  add('switch-bank',9,0,3,3,null,{columns:2},['belt','pump','sort','gate'].map((key,i)=>link('switch-bank',key,i)));
  add('minimal',0,3,3,4,'speed',{auto:false,max:100});
  add('gauge',3,3,3,4,'speed');
  add('digital',6,3,3,4,'rpm',{auto:false,max:256,accent:'#327daf'});
  add('tank',9,3,3,4,'tank',{auto:false,max:1000,accent:'#419aca'});

  add('pie',0,7,4,4,'buffer',{legendMode:'side'});
  add('donut',4,7,4,4,'lines',{arrayLabels:['冲压','切割','装配'],legendMode:'hover'});
  add('voronoi',8,7,4,4,'stores',{arrayLabels:['铁锭','铜锭','黄铜','煤炭','红石','金锭'],legendMode:'inside'});

  add('rocker',0,11,3,3,'lift');
  add('arcade',3,11,3,3,null,{},[link('arcade','pulse',3,{label:'装车',action:'pulse',ticks:8})]);
  add('button',6,11,6,3,null,{},['铁锭','铜锭','金锭','铁板','铜板','黄铜板'].map((label,i)=>link('button','supply',[1,2,6,0,3,4][i],
    {label,action:'write',value:label,width:4,height:56,strength:15})));
  add('top-group',0,14,5,3,null,{},['东站','西站','南站','北站'].map((label,i)=>link('top-group','lane',[0,1,2,3][i],
    {label,action:'write',value:label,width:3,height:78,strength:15})));
  add('card',5,14,4,3,'board',{font:18});
  add('paper',9,14,3,3,'note',{font:17});
  add('ticker',0,17,7,2,'schedule');
  add('terminal',7,17,5,2,'terminal');
  add('dialogue',0,19,6,5,'chat');
  add('logistics',6,19,6,5,'order');
  add('map',0,24,12,8,'map',{mapId:maps.find(m=>m.tiles.length)?.id||maps[0]?.id},[link('map','map',0,{color:'#ffb237'})]);

  // Keep the existing controller, stop key, announcement and readouts bound
  // exactly as they were, together in the lower part of the page.
  add('stock',0,32,5,3,'buffer');
  add('switch',5,32,3,3,'belt');
  add('key',8,32,4,3,'pulse');
  add('bar',0,35,5,4,'buffer');
  add('line',5,35,7,4,'history',{arrayLabels:['一班','二班','三班','四班','五班','六班','七班','八班']});
  const trends=pool.filter(m=>m.type==='trend').length>1?2:1;
  for(let i=0;i<trends;i++)add('trend',i*6,39,12/trends,4,'rpm');
  add('text',0,43,12,2,'schedule');
  add('analog-bank',0,45,5,3,null,{},['feedA','feedB','feedC'].map((key,i)=>link('analog-bank',key,i)));
  for(const m of output)if(m.layout.y>=32)m.layout.y++;
  add('divider',0,32,12,1,null,{},[]).name='生产记录';
  let tail=49;
  for(const m of pool){
    m.layout={...m.layout,x:0,y:tail};tail+=m.layout.h;output.push(m);
  }
  // Keep explicit phone layouts. Otherwise let normal phone rules pair controls.
  for(const mobile of [false,true]){
    const boxes=rectangles(output,mobile);
    boxes.forEach((box,i)=>{
      check(validSize(output[i].type,box.w,box.h,mobile),'展示尺寸不合法 '+output[i].type);
      check(!boxes.slice(i+1).some(o=>intersects(box,o)),'展示布局重叠');
    });
  }
  check(new Set(output.map(m=>m.type)).size===Object.keys(modules).length,'目录有款式遗漏');
  return output;
}

export function populateWorkshop(expectedVersion){
  check(!live&&get('meta','system')?.demo,'只能使用本地演示库');
  return transaction(()=>{
    const space=get('channel_space',spaceId);
    check(space?.visibility==='public'&&space.ownerClassId===gid(),'未找到原工厂车间');
    if(get('meta',gateway))return {installed:true,version:space.layoutVersion};
    check(space.layoutVersion===expectedVersion,'工厂车间有新修改，请核对后再排布');
    const prior=inSpace(spaceId);
    const signals=installSignals(),list=gallery(structuredClone(prior),signals);
    const {version}=saveBoard(administrator,spaceId,{version:expectedVersion,modules:list});
    for(const original of prior){
      const now=get('module',original.id);
      check(now&&now.type===original.type&&isDeepStrictEqual(now.config.links,original.config.links),'原有绑定有变化 '+original.name);
    }
    put('meta',{id:gateway,spaceId,version,createdAt:Date.now()});
    return {spaceId,version,retained:prior.length,modules:list.length,styles:new Set(list.map(m=>m.type)).size,signals:signals.size};
  });
}

// The original local exhibition has three controls at the top, plus two
// unused cells. Only use this exact stock row. Never regenerate a user's board.
export function addConsoleExample(expectedVersion){
  check(!live&&get('meta','system')?.demo,'只能使用本地演示库');
  return transaction(()=>{
    const space=get('channel_space',spaceId),host=get('gateway',gateway);
    check(get('meta',gateway)?.spaceId===spaceId&&host?.virtual&&!host.revoked&&space?.ownerClassId===gid(),'缺少本地车间展示台');
    const list=inSpace(spaceId);
    if(list.some(m=>m.type==='analog-real'))return {installed:true,version:space.layoutVersion};
    check(space.layoutVersion===expectedVersion,'车间已有新修改，保留用户排布',409);
    const top=list.filter(m=>m.layout.y<3).sort((a,b)=>a.layout.x-b.layout.x);
    const expected=[['analog',0,4],['compact',4,3],['switch-bank',7,3]];
    check(top.length===3&&top.every((m,i)=>m.id==='module-gallery-'+expected[i][0]&&!m.phone&&
      m.layout.y===0&&m.layout.h===3&&m.layout.x===expected[i][1]&&m.layout.w===expected[i][2]),'首行已自定义，保留用户排布');
    const before=new Map(list.map(m=>[m.id,get('module',m.id)]));
    const source=host.devices.find(d=>d.side==='back');
    const [key,name,type,value,extra]=specs.find(s=>s[0]==='throttle');
    check(source&&!source.channels.includes(name)&&!get('channel',prefix+key)&&
      !all('channel').some(c=>spaceOf(c)===spaceId&&c.name===name),'模拟信道已存在');
    source.channels.push(name);put('gateway',host);
    const row=put('channel',channel(prefix+key,name,type,value,'members',null,{
      defaultAction:'write',remark:'工厂车间本地演示',spaceId,gateway,side:'back',bridge:'back',binding:name,
      revision:1,reported:true,readMode:'live',updatedAt:Date.now(),active:true,...extra
    }));
    const m=makeModule('analog-real',[row],all('map'));
    m.id='module-gallery-analog-real';m.config.links=[initialLink(m.type,row)];
    m.layout={x:3,y:0,w:3,h:3};
    top[0].layout.w=3;top[1].layout.x=6;top[2].layout.x=9;
    list.splice(list.indexOf(top[0])+1,0,m);
    const {version}=saveBoard(administrator,spaceId,{version:expectedVersion,modules:list});
    for(const [id,old] of before){
      const current=get('module',id);
      check(current.type===old.type&&isDeepStrictEqual(current.config,old.config)&&old.name===current.name&&
        isDeepStrictEqual(current.phone,old.phone)&&old.enabled===current.enabled&&
        (top.some(t=>t.id===id)||isDeepStrictEqual(current.layout,old.layout)),'原模块被改动 '+old.name);
    }
    return {version,modules:list.length,styles:new Set(list.map(m=>m.type)).size};
  });
}

// Append only to an existing local exhibit. Preserve every previous binding and rectangle.
export function addFaderBank(expectedVersion){
  check(!live&&get('meta','system')?.demo,'只能使用本地演示库');
  return transaction(()=>{
    const space=get('channel_space',spaceId),host=get('gateway',gateway);
    check(get('meta',gateway)?.spaceId===spaceId&&host?.virtual&&!host.revoked&&space?.ownerClassId===gid(),'缺少本地车间展示台');
    const list=inSpace(spaceId);
    if(list.some(m=>m.type==='analog-bank'))return {installed:true,version:space.layoutVersion};
    check(space.layoutVersion===expectedVersion,'车间已有新修改',409);
    const source=host.devices.find(d=>d.side==='back');
    const signals=specs.filter(([key])=>['feedA','feedB','feedC'].includes(key)).map(([key,name,type,value,extra])=>{
      check(source&&!source.channels.includes(name)&&!get('channel',prefix+key)&&
        !all('channel').some(c=>spaceOf(c)===spaceId&&c.name===name),'模拟信道已存在');
      source.channels.push(name);
      return put('channel',channel(prefix+key,name,type,value,'members',null,{
        defaultAction:'write',remark:'工厂车间本地演示',spaceId,gateway,side:'back',bridge:'back',binding:name,
        revision:1,reported:true,readMode:'live',updatedAt:Date.now(),active:true,...extra
      }));
    });
    put('gateway',host);
    const m=makeModule('analog-bank',signals,all('map'));
    m.id='module-gallery-analog-bank';
    m.layout.y=Math.max(...list.map(a=>a.layout.y+a.layout.h));
    check(m.config.links.length===3&&m.config.links.every(l=>l.channel.startsWith(prefix)),'模拟信道未就绪');
    const {version}=saveBoard(administrator,spaceId,{version:expectedVersion,modules:[...list,m]});
    for(const old of list){
      const current=get('module',old.id);
      for(const k of ['name','enabled','type','config','phone','layout'])check(isDeepStrictEqual(current[k],old[k]),'原模块变化 '+old.name+' '+k);
    }
    return {version,modules:list.length+1};
  });
}
