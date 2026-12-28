// Local demo only. This computer has no installable token or network transport.
// The same queue, revision checks, snapshots, logs and history as a CC host are used.
import {administrator,channel,get,put,remove,all,gid,live,transaction,spaceOf} from '../lib/core.mjs';
import {byGateway,resolveMapping} from '../lib/routing.mjs';
import {gatewayCall} from '../lib/channels.mjs';

const owner=administrator,spaceId='private-admin',id='demo-admin-local';
const sampleId=key=>'lab:admin:'+key;
const seeds=[
  ['switch','车间开关','boolean',false],
  ['pulse','投料计数','number',0,{defaultAction:'pulse',unit:'次',remark:'每个脉冲计一次'}],
  ['level','水箱液位','number',63,{unit:'%'}],
  ['rpm','转速曲线','number',96,{access:'read',unit:'rpm',remark:'本地模拟，每 5 秒采样'}],
  ['iron','铁锭库存','number',384,{unit:'个'}],
  ['copper','铜锭库存','number',192,{unit:'个'}],
  ['gold','金锭库存','number',96,{unit:'个'}],
  ['items','仓库清单 JSON','text',{items:[
    {id:'minecraft:iron_ingot',count:384,displayName:'铁锭'},{id:'minecraft:copper_ingot',count:192,displayName:'铜锭'},
    {id:'minecraft:gold_ingot',count:96,displayName:'金锭'},{id:'minecraft:diamond',count:24,displayName:'钻石'}
  ]},{mappingType:'stock'}],
  ['stock','仓库清单 MAP','text',{'minecraft:rail':128,'minecraft:redstone':90,'minecraft:quartz':56},{mappingType:'stock'}],
  ['array','三线产量','text',[62,38,24],{mappingType:'array',remark:'铁锭、铜锭、金锭'}],
  ['notice','车间公告','text','东站补给列车即将进站'],
  ['chat','调度对话','text',[{sender:'调度室',text:'一号线可以发车了。'},{sender:'admin',text:'收到。'}],{mappingType:'dialogue'}],
  ['order','补给订单','text',{address:'东站仓库',items:[{item:'minecraft:rail',count:128},{item:'minecraft:iron_ingot',count:64}]},{mappingType:'logistics'}],
  ['map','试验线路','map',{points:[{x:-46,y:68,z:310,name:'东站'}],lines:[[[-192,68,98],[-192,68,244],[-46,68,310],[168,68,310]]],areas:[[[10,64,150],[108,64,150],[108,64,240],[10,64,240]]]},{color:'#df7f27'}]
];
function seed(){
  if(live||!get('meta','system')?.demo||get('channel_space',spaceId)?.owner!==owner)return false;
  if(get('meta',id))return get('gateway',id)?.virtual===true;
  return transaction(()=>{
    if(get('gateway',id))return false;
    const now=Date.now(),names=new Set(all('channel').filter(c=>spaceOf(c)===spaceId).map(c=>c.name));
    const channels=[];
    seeds.forEach(([key,base,type,value,extra={}],i)=>{
      if(get('channel',sampleId(key)))return;
      let name=base,n=1;while(names.has(name))name=base+' '+(++n);
      names.add(name);
      const v=typeof value==='object'?JSON.stringify(value):value;
      put('channel',channel(sampleId(key),name,type,v,'members',owner,{
        spaceId,gateway:id,binding:base,side:'back',bridge:'back',revision:1,readMode:'live',
        defaultAction:'write',reported:true,createdAt:now+i,updatedAt:now,...extra
      }));
      channels.push(base);
    });
    put('gateway',{id,hostClassId:gid(owner),owner,hostClassName:'admin 主机类',name:'本地模拟主机',virtual:true,
      kind:'private',createdAt:now,seen:now,scanned:true,devices:[{side:'back',channels}],computer:null});
    put('meta',{id,createdAt:now});
    return true;
  });
}
export function startAdminLab(notify,watching){
  if(live||!get('meta','system')?.demo)return;
  const hosts=new Map();
  if(seed())hosts.set(id,simulate({id,spaceId,sampleId,owner},notify,watching));
  // This additional gateway only exists after an explicit local gallery setup.
  const display='demo-workshop-local';
  if(get('gateway',display)?.virtual===true&&get('meta',display)?.spaceId==='workshop'){
    hosts.set(display,simulate({id:display,spaceId:'workshop',owner:null,sampleId:key=>'lab:workshop:'+key},notify));
  }
  return {
    schedule:gateway=>hosts.get(gateway)?.schedule(gateway),
    read:(key,explicit)=>{
      const row=resolveMapping(get('channel',key));
      hosts.get(row?.gateway)?.read(row.activeRouteId||key,explicit);
    }
  };
}

function simulate({id,spaceId,sampleId,owner},notify,watching){
  const pending=new Map();
  let wake;
  const valid=c=>c?.enabled&&c.gateway===id&&spaceOf(c)===spaceId&&get('gateway',id)?.virtual&&!get('gateway',id).revoked;
  function lookup(key){
    const direct=get('channel',key);
    return direct&&!direct.routes?direct:byGateway(id).find(r=>r.id===key);
  }
  function publish(c,patch={}){
    if(!valid(c))return;
    const row={id:c.id,name:c.binding,side:c.side||'back',version:c.version,strength:c.strength,active:c.active,
      present:c.present,value:c.value,revision:c.revision||0,...patch};
    if(c.readMode==='demand'&&!c.refreshRequestedAt&&Object.hasOwn(patch,'value'))put('channel',{...(c.parent||c),refreshRequestedAt:Date.now()});
    return gatewayCall(id,'POST','snapshot',{channels:[row]});
  }
  function release(key){
    clearTimeout(pending.get(key));pending.delete(key);remove('lab_pulse',key);
  }
  function pulse(c,until){
    const key=c.id;
    clearTimeout(pending.get(key));
    put('lab_pulse',{id:key,until,version:c.version});
    const timer=setTimeout(()=>{
      release(key);const current=lookup(key);
      if(valid(current)&&current.active&&current.version===c.version){publish(current,{active:false,strength:0});notify(owner)}
    },Math.max(0,until-Date.now()));
    timer.unref();pending.set(key,timer);
  }
  function apply(q){
    const c=lookup(q.channel);
    if(!valid(c)||q.version!==c.version)return '测试映射已改变';
    if(q.expectedRevision!=null&&q.expectedRevision!==c.revision)return '信道值已变化';
    const patch={};
    if(q.value!==undefined)Object.assign(patch,{value:q.value,present:true});
    if(q.kind==='channel.pulse'&&c.id===sampleId('pulse')&&c.type==='number')Object.assign(patch,{value:(Number(c.value)||0)+1,present:true});
    if('value' in patch)patch.revision=(c.revision||0)+1;
    if(q.strength!=null)Object.assign(patch,{strength:q.strength,active:q.strength>0});
    if(publish(c,patch)?.ignored)return '信道值不符合映射格式';
    if(q.ticks)pulse(c,Date.now()+q.ticks*50);
    else if(q.strength!=null)release(q.channel);
    return '';
  }
  function drain(){
    wake=null;
    const host=get('gateway',id);
    if(!host?.virtual||host.revoked)return;
    const {commands}=gatewayCall(id,'GET','poll',{});
    for(const q of commands){
      const error=apply(q);
      gatewayCall(id,'POST','ack',{id:q.id,lease:q.lease,ok:!error,error});
    }
    if(commands.length){notify(owner);schedule(id)}
  }
  function schedule(gateway){
    if(gateway===id&&!wake)wake=setTimeout(drain,180).unref();
  }
  function read(key,explicit=false){
    const c=lookup(key);
    if(!valid(c)||c.readMode==='demand'&&!explicit)return;
    const step=Math.floor(Date.now()/5000);
    const rpm=key===sampleId('rpm')&&c.type==='number'&&c.access==='read';
    const patch=rpm?{value:Math.round(95+34*Math.sin(step*.47)+15*Math.sin(step*1.7)),present:true,revision:step}:{};
    if(publish(c,patch)?.changed)notify(owner);
  }
  for(const p of all('lab_pulse')){
    const c=lookup(p.id);
    if(c?.gateway!==id)continue;
    if(valid(c)&&c.version===p.version)pulse(c,p.until);else release(p.id);
  }
  schedule(id);
  if(watching)setInterval(()=>{if(watching(owner))read(sampleId('rpm'))},5000).unref();
  return {schedule,read};
}
