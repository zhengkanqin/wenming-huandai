import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fixture} from '../tools/test-service.mjs';
import {workbook,keyOf,colKey,rowKey,indexAt,offsets,encodeRows,decodeRows} from '../public/sheet-model.js';

test('虚拟窗口按可变尺寸查行列，单元格中的引号、换行、制表符和空值往返',()=>{
 const data=[['a','第一行\n第二行',''],['"abc"','a\tb','123']];
 assert.deepEqual(decodeRows(encodeRows(data).replaceAll('\n','\r\n')+'\r\n'),data);
 const axis=offsets(1000,i=>i===1?100:34);
 assert.deepEqual([-10,0,33,34,133,134,1e6].map(i=>indexAt(axis,i)),[0,0,0,1,1,2,999]);
});
test('整表格式作为一笔操作，撤销、重做和已保存行高各自保留正确版本',()=>{
 const model=workbook(),items=[];
 for(let r=0;r<1000;r++)for(let c=0;c<52;c++)items.push([keyOf(r,c),{val:'',style:{bold:true}}]);
 model.apply(items);
 const payload=model.payload();
 assert.equal(payload.formats.length,1);assert.equal(payload.cells.length,52000);
 assert(JSON.stringify(payload).length<2*1024*1024);
 model.history(true);assert.equal(model.pending.size,0);
 model.history(false);model.accept(7);model.apply([[rowKey(0),44],[colKey(5),190]]);
 assert.deepEqual(model.payload().widths,[[5,120,190]]);model.history(true);assert.equal(model.pending.size,0);
 model.history(true);assert.equal(model.payload().cells[0][3],7);
});
test('工作表格式与行列大小原子保存，同格和同列冲突受保护，撤权后禁止写入',async t=>{
 const f=await fixture();t.after(()=>f.close());
 const a=f.client(),b=f.client();await a.login('admin');await b.login('miner2');
 const p=(await a('projects',{name:'场站',members:['miner2']})).project;
 const path='projects/'+p.id+'/sheets';
 const s=(await a(path,{name:'测试',rows:1000,cols:52,grants:{miner2:'edit'}})).sheet;
 const url=path+'/'+s.id,cells=url+'/cells';
 const style={font:'mono',size:20,bold:true,italic:true,strike:true,underline:true,wrap:true,color:'#234567',bg:'#abcdef',align:'right'};
 const payload={formats:[style],cells:[[0,0,'栏位',0,0]],widths:[[0,120,200]],heights:[[999,34,64]]};
 await b(cells,payload,'PATCH');const saved=await a(url);
 assert.deepEqual(saved.cells[0].style,style);assert.equal(saved.sheet.widths[0],200);assert.equal(saved.sheet.heights[999],64);
 await a(cells,{widths:[[0,120,130]],heights:[[998,34,72]]},'PATCH',409);
 await a(cells,{cells:[{r:0,c:0,val:'旧记录',rev:0}],heights:[[998,34,72]]},'PATCH',409);
 assert.deepEqual((await a(url)).sheet.heights,{999:64});
 await b(cells,{widths:[[2,120,180]]},'PATCH');
 await b(cells,{formats:[{font:'bad;'}],cells:[[1,1,'',0,0]]},'PATCH',400);
 await a(url,{version:(await a(url)).sheet.version,grants:{miner2:'view'}},'PATCH');
 await b(cells,{heights:[[999,64,98]]},'PATCH',403);
});
test('同格编辑途中收到远端更新，保留草稿原版本，撤销显示远端值',()=>{
 const m=workbook(),sheet={widths:{},heights:{}};
 const record=(val,rev)=>({val,rev,r:0,c:0,style:{}});
 m.receive(sheet,[record('一',1)],true);
 const start=m.read(0);m.receive(sheet,[record('二',2)],false);
 m.apply([[0,{val:'三',style:{}},start]]);
 assert.equal(m.payload().cells[0][3],1);
 m.history(true);assert.equal(m.read(0).val,'二');assert.equal(m.pending.size,0);
});
