import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from '../tools/test-service.mjs';
import {parseLogisticsValue,serializeLogisticsValue,stockAmount,validStockAmount} from '../public/afn-formats.js';

test('AFN 物流语句、物资组、默认地址与可选默认数量保持原生语义',()=>{
  const cases=[
    ['minecraft:apple,16,餐厅',{address:'餐厅',items:[{item:'minecraft:apple',count:16}]}],
    ['item=minecraft:apple,count=16,address=餐厅',{address:'餐厅',items:[{item:'minecraft:apple',count:16}]}],
    ['早餐,count=2,address=工地',{address:'工地',items:[],name:'早餐',count:2}],
    ['{"name":"早餐","count":2,"address":"工地"}',{address:'工地',items:[],name:'早餐',count:2}],
    ['{"items":[{"item":"minecraft:apple"},{"item":"minecraft:bread","address":"工地"}],"address":"餐厅"}',
      {address:'餐厅',items:[{item:'minecraft:apple'},{item:'minecraft:bread',address:'工地'}]}],
    ['{"count":8,"address":"餐厅"}',{address:'餐厅',items:[],count:8}]
  ];
  for(const [raw,expected] of cases){
    const parsed=parseLogisticsValue(raw);
    assert.deepEqual(parsed,expected,raw);
    assert(parseLogisticsValue(serializeLogisticsValue(parsed)),raw);
  }
  assert.equal(parseLogisticsValue('{"items":[]}'),null);
  assert.equal(parseLogisticsValue('{"item":"minecraft:apple","count":0}'),null);
  assert.equal(parseLogisticsValue('{"name":"早餐","items":[]}'),null);
  assert.equal(parseLogisticsValue('{"items":[{"id":"minecraft:apple","count":2}]}'),null);
});

test('AFN 存量计数接受 Java long 范围并拒绝超范围值',()=>{
  assert(validStockAmount('9223372036854775807'));
  assert(!validStockAmount('9223372036854775808'));
  assert(validStockAmount(9223372036854775807n));
  assert(!validStockAmount(2**63));
  assert.equal(stockAmount('9223372036854775807'),9223372036854775807n);
  assert(validStockAmount(Number.MAX_SAFE_INTEGER));
  assert(!validStockAmount(-1));
  assert(!validStockAmount(1.5));
});

test('AFN 地图、存量、数组、对话与物流映射格式',async t=>{
  const f=await fixture();t.after(()=>f.close());
  const admin=f.client(),gateway=f.client('public-gateway');
  await admin.login('admin');
  const specs=[
    {name:'fmt-map',mappingType:'map'},
    {name:'fmt-stock',mappingType:'stock'},
    {name:'fmt-array',mappingType:'array'},
    {name:'fmt-chat',mappingType:'dialogue'},
    {name:'fmt-logistics',mappingType:'logistics'}
  ];
  const channels=[];
  for(const spec of specs){
    const result=await admin('channels',{
      spaceId:'public',gateway:'public-gateway',name:spec.name,binding:spec.name,
      type:'text',mappingType:spec.mappingType
    },'POST');
    channels.push(result.channel);
  }
  const values=[
    JSON.stringify({points:[{name:'点',position:[1.2349,64.1259,-2.9879]}],
      lines:[{name:'线',points:[[0,64,0],[1,64,1]]}],
      areas:[{name:'面',points:[[0,64,0],[1,64,0],[1,64,1]]}]}),
    JSON.stringify({items:[{id:'minecraft:iron_ingot',count:65},{item:'minecraft:copper_ingot',groups:3}]}),
    '1.25,-2,7',
    JSON.stringify({avatar:'item:minecraft:clock',name:'调度员',message:'准备发车'}),
    JSON.stringify({address:'东站',items:Array.from({length:10},(_,i)=>({
      item:'minecraft:iron_ingot',count:i+1,address:'站点'+i
    }))})
  ];
  const report=async(valueRows,revision)=>gateway('gateway/sync',{
    computer:0,instance:'afn-format-test',devices:[],
    channels:valueRows.map((value,index)=>({
      id:channels[index].id,version:channels[index].version,name:channels[index].binding,
      side:'',value,active:true,strength:15,present:true,revision
    }))
  });
  const first=await report(values,1);
  assert.equal(first.accepted,channels.length);
  const snapshot=await admin.snapshot();
  for(const row of channels){
    const current=snapshot.channels.find(channel=>channel.id===row.id);
    assert.equal(current.error,'');
    assert.equal(current.present,true);
  }
  assert.equal(snapshot.channels.find(row=>row.id===channels[4].id).value,values[4]);

  await report([
    '{"areas":[{"points":[[0,64,0],[1,64,0]]}]}',
    '{"items":[{"id":"minecraft:iron_ingot","count":1.5}]}',
    '1,not-a-number',
    'plain text is accepted by AFN dialogue channels',
    '{"unexpected":true}'
  ],2);
  const checked=await admin.snapshot();
  assert.match(checked.channels.find(row=>row.id===channels[0].id).error,/地图值/);
  assert.match(checked.channels.find(row=>row.id===channels[1].id).error,/存量/);
  assert.match(checked.channels.find(row=>row.id===channels[2].id).error,/数组/);
  assert.equal(checked.channels.find(row=>row.id===channels[3].id).error,'');
  assert.match(checked.channels.find(row=>row.id===channels[4].id).error,/物流/);
});
