import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PNG} from 'pngjs';
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {fixture} from '../tools/test-service.mjs';
import {arrange,analyze} from '../public/workflow.js';

test('项目创建者由服务端记录，移交负责人或移出成员后仍保留原创建者',async t=>{
  const f=await fixture();t.after(()=>f.close());
  const admin=f.client(),owner=f.client();
  await admin.login('admin');await owner.login('noah');
  const created=(await admin('projects',{name:'厂房',createdBy:'noah'})).project;
  const transfer=await admin('projects/'+created.id,{version:created.version,owner:'noah',members:['noah'],createdBy:'noah'},'PATCH');
  assert.equal(transfer.project.owner,'noah');
  assert.deepEqual(transfer.project.members,['noah']);
  assert.equal(transfer.project.createdBy,'admin');
  assert.equal((await owner('projects/'+created.id)).project.createdBy,'admin');
  assert.equal((await owner.snapshot()).projects.find(p=>p.id===created.id).createdBy,'admin');
  const own=(await owner('projects',{name:'干线',createdBy:'admin'})).project;
  assert.equal(own.createdBy,'noah');
});

test('项目中心、流程和协作工作表',async t=>{
  const f=await fixture();
  t.after(()=>f.close());
  const manager=f.client(),member=f.client(),outsider=f.client(),root=f.client();
  await manager.login('noah');await member.login('miner2');await outsider.login('builder2');await root.login('admin');
  const before=await manager.snapshot();
  const annotation={type:'map',mapId:'map-central',dimension:'overworld',name:'一号站场',
    pins:['point','line','area'].map((kind,i)=>({kind,label:'位置 '+i,color:'#009966',points:[[0.1239,63.1259,-7.9879],[3,64,4],[44,56,8]].slice(0,i+1)}))};
  const a=(await manager('projects',{name:'枢纽扩建',members:['miner2','ivy'],gallery:[annotation,{...annotation,name:'东站场'}]})).project;
  const path='projects/'+a.id,detail=async(cli=manager)=>(await cli(path)).project;
  const sidebar={root:['channels','projects/'+a.id,'workspace','control'],channels:[],workspace:[]};
  await t.test('新项目多图互相独立，项目全服可见，成员与快捷方式按账号保存',async()=>{
    assert.deepEqual((await detail(outsider)).members,['noah','miner2','ivy']);
    assert.equal(a.gallery.length,2);assert.notEqual(a.gallery[0].id,a.gallery[1].id);
    assert.deepEqual(a.gallery[0].pins[0].points[0],[0.123,63.125,-7.987]);
    assert.deepEqual((await manager.snapshot()).maps,before.maps);
    assert(!(await manager.snapshot()).projects.find(p=>p.id===a.id).gallery);
    await outsider(path,{version:1,members:['builder2']},'PATCH',403);
    await manager(path,{version:1,gallery:[{...annotation,pins:[{...annotation.pins[2],points:[[1,2,3]]}]}]},'PATCH',400);
    await manager('preferences',{sidebar},'PATCH');
    await manager('preferences',{sidebar:{...sidebar,workspace:['projects/'+a.id]}},'PATCH',400);
    await manager('preferences',{sidebar:{...sidebar,root:sidebar.root.slice(1)}},'PATCH',400);
    await manager('preferences',{sidebar:{...sidebar,channels:['channel/unavailable']}},'PATCH',409);
    assert.deepEqual((await manager.snapshot()).preferences.sidebar,sidebar);
    assert(!(await outsider.snapshot()).preferences.sidebar);
  });
  const task=async data=>(await manager(path+'/tasks',{title:'测量',assignees:['miner2','ivy'],...data})).task;
  const A=await task({title:'站台'}),B=await task({title:'供电'}),C=await task({title:'联调',dependencies:[A.id,B.id]});
  const url=t=>path+'/tasks/'+t.id;
  await t.test('多人指派、串并联合流、循环检查、撤回完成状态',async()=>{
    assert.deepEqual(A.assignees,['miner2','ivy']);
    await manager(path+'/tasks',{title:'遗漏',assignees:[]},'POST',400);
    await manager(path+'/tasks',{title:'越权',assignees:['builder2']},'POST',409);
    await manager(url(A),{version:1,dependencies:[C.id]},'PATCH',409);
    await manager(url(B),{version:1,dependencies:['task-1']},'PATCH',409);
    await member(url(C),{version:1,status:'doing',progress:10},'PATCH',409);
    await member(url(A),{version:1,status:'done'},'PATCH');
    await member(url(C),{version:1,status:'done'},'PATCH',409);
    await member(url(B),{version:1,status:'done'},'PATCH');
    await member(url(C),{version:1,status:'doing',progress:40,note:'试车'},'PATCH');
    await member(url(A),{version:2,status:'todo'},'PATCH',409);
    const p=await detail(),nodes=arrange(p.tasks);
    assert.equal(nodes[0].position.x,nodes[1].position.x);
    assert.notEqual(nodes[0].position.y,nodes[1].position.y);
    assert(nodes[0].position.x<nodes[2].position.x);
    assert.equal(analyze(p.tasks).levels.get(C.id),1);
    const flow={flowVersion:p.flowVersion,nodes};
    await member(path+'/flow',flow,'PATCH',403);
    await manager(path+'/flow',{...flow,nodes:[...nodes.slice(0,2),nodes[0]]},'PATCH',400);
    await manager(path+'/flow',flow,'PATCH');
    await manager(path+'/flow',flow,'PATCH',409);
    assert.deepEqual((await detail()).tasks[0].position,nodes[0].position);
    await manager(path,{version:(await detail()).version,members:['miner2']},'PATCH',409);
    await member(url(C),{version:2,status:'done'},'PATCH');
  });
  const sheet=(await manager(path+'/sheets',{name:'配料',rows:25})).sheet;
  const book=path+'/sheets/'+sheet.id,cells=book+'/cells';
  const put=(r,c,val,rev=0)=>({r,c,val,rev,style:{bold:true,color:'#407850'}});
  await t.test('逐表授权与单元格并发，撤回后拒绝旧页面写入',async()=>{
    assert.equal((await detail(member)).sheets[0].access,'view');
    assert(!('grants' in (await detail(member)).sheets[0]));
    assert.deepEqual((await detail(outsider)).sheets,[]);
    await outsider(cells,null,'GET',403);
    await member(cells,{cells:[put(0,0,'A')]},'PATCH',403);
    await member(book,{version:1,name:'越权'},'PATCH',403);
    await manager(book,{version:1,grants:{builder2:'edit'}},'PATCH',400);
    await manager(book,{version:1,grants:{miner2:'edit'}},'PATCH');
    const other=await root(path+'/sheets',{name:'经理备忘',grants:{miner2:'none'}});
    assert.equal((await detail(member)).sheets.length,1);
    await member(path+'/sheets/'+other.sheet.id,null,'GET',403);
    await member(cells,{cells:[put(0,0,'铁轨')]},'PATCH');
    await manager(cells,{cells:[put(0,1,'256')]},'PATCH');
    await manager(cells,{cells:[put(1,0,'不可提交'),put(0,0,'旧值')]},'PATCH',409);
    assert.equal((await member(cells)).cells.length,2);
    assert.deepEqual((await manager(cells+'?after=1')).cells,[put(0,1,'256',2)]);
    await manager(book,{version:2,cols:1},'PATCH',409);
    await manager(cells,{cells:[put(0,1,'',2)]},'PATCH');
    await manager(book,{version:2,grants:{miner2:'none'}},'PATCH');
    await member(cells,null,'GET',403);
    await member(cells,{cells:[put(0,0,'过期授权',1)]},'PATCH',403);
    await manager(book,{version:3,grants:{miner2:'edit'}},'PATCH');
    await manager(path,{version:(await detail()).version,members:['ivy']},'PATCH');
    await member(cells,null,'GET',403);
    await manager(path,{version:(await detail()).version,members:['ivy','miner2']},'PATCH');
    assert.equal((await member(cells)).sheet.access,'view');
    assert.equal((await manager(cells)).cells.find(c=>c.c===0).val,'铁轨');
    assert(!JSON.stringify((await outsider.snapshot()).projects).includes('经理备忘'));
    await manager(book,{version:5,revision:1},'DELETE',409);
    await manager(cells,{mergeOps:[{op:'merge',r:2,c:0,endR:3,endC:1}]},'PATCH');
    assert.deepEqual((await manager(cells)).sheet.merges,[{r:2,c:0,endR:3,endC:1}]);
    await manager(cells,{mergeOps:[{op:'unmerge',r:2,c:0,endR:3,endC:1}]},'PATCH');
    assert.deepEqual((await manager(cells)).sheet.merges,[]);
  });
  const photo=new PNG({width:20,height:30});photo.data.fill(255);
  const bytes=PNG.sync.write(photo);
  const upload=async()=> (await member('project-images',bytes)).file.id;
  await t.test('图片按汇报归属绑定，九图上限、缩略图与图册独立保存',async()=>{
    await member('project-images',Buffer.from('not an image'),'POST',422);
    const ids=[];
    for(let i=0;i<9;i++)ids.push(await upload());
    const img='project-files/'+ids[0];
    await member(img,null,'GET',404);
    await manager(path+'/reports',{photos:[ids[0]]},'POST',409);
    await member(path+'/reports',{photos:[...ids,ids[0]]},'POST',400);
    await member(path+'/reports',{photos:ids,note:'全线试车'});
    const reports=(await outsider(path+'/reports')).reports;
    assert.equal(reports[0].photos.length,9);assert.equal(reports[0].note,'全线试车');
    assert.equal(PNG.sync.read(await outsider(img+'?thumb=1')).width,20);
    await f.client()(img,null,'GET',401);
    await member(path+'/reports',{photos:[ids[0]]},'POST',409);
    const r=await member(url(C),{version:3,photos:[await upload()],note:'验收'},'PATCH');
    assert.equal(r.task.history[0].photos.length,1);
    const asset=(await manager('project-images',bytes)).file.id;
    const next=(await manager(path,{version:r.project.version,gallery:[...a.gallery,{type:'image',asset,name:'竣工图'}]},'PATCH')).project;
    assert.equal((await detail()).gallery[2].name,'竣工图');
    await manager(path,{version:next.version,gallery:next.gallery.slice(0,2)},'PATCH');
    await member('project-files/'+asset,null,'GET',404);
    assert.equal(PNG.sync.read(await member(img)).height,30);
  });
  await t.test('普通玩家上传资源，下载需登录，归档后锁定修改',async()=>{
    const resource=(await outsider(path+'/resources?name='+encodeURIComponent('车站.nbt'),bytes)).file;
    assert.equal((await detail()).resources.length,1);
    const response=await fetch(f.base+'/api/project-files/'+resource.id,{headers:{Cookie:member.cookie()}});
    assert.match(response.headers.get('content-disposition'),/^attachment/);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes);
    await member(path+'/resources/'+resource.id,{},'DELETE',403);
    await outsider(path+'/resources/'+resource.id,{},'DELETE');
    const p=await detail();
    await manager(path,{version:p.version,status:'archived'},'PATCH');
    await manager('preferences',{sidebar},'PATCH',409);
    await outsider(path+'/resources?name=a',bytes,'POST',409);
    await manager(path+'/reports',{note:'封存后'},'POST',409);
    await manager(book,{version:5,name:'封存后'},'PATCH',409);
    await manager(cells,{cells:[put(1,0,'封存后')]},'PATCH',403);
    assert.deepEqual((await manager.snapshot()).commands,before.commands);
  });
  await t.test('服务重启保留报表、图片、节点布局、成员和项目入口',async()=>{
    await f.close();
    const next=await fixture({baseDir:f.dir});t.after(()=>next.close());
    const login=next.client(),snapshot=await login.login('noah');
    assert.deepEqual(snapshot.preferences.sidebar,sidebar);
    const p=(await login(path)).project;
    assert.equal(p.tasks[2].assignees.length,2);assert(p.tasks[2].position);
    assert.equal(p.sheets.length,2);assert.equal(p.members.length,3);
    const first=(await login(path+'/reports')).reports[0];
    assert.equal(PNG.sync.read(await login('project-files/'+first.photos[0])).width,20);
    assert.equal((await login(cells)).cells.length,2);
  });
});

test('项目图册和封面独立、顺序跨刷新、切换插画、权限隔离',async t=>{
  const f=await fixture();t.after(()=>f.close());
  const owner=f.client(),viewer=f.client();await owner.login('noah');await viewer.login('miner2');
  const img=new PNG({width:40,height:22});img.data.fill(217);const bytes=PNG.sync.write(img);
  const upload=async client=>(await client('project-images',bytes)).file.id;
  const cover=await upload(owner),photo=await upload(owner),other=await upload(viewer);
  const map={type:'map',name:'路线规划',mapId:'map-central',dimension:'overworld',pins:[{
    kind:'line',label:'沿江线路'.repeat(32),color:'#3a8f72',textColor:'#26486a',
    points:Array.from({length:256},(_,index)=>[index,64,index])
  }]};
  const first=(await owner('projects',{name:'跨江大桥',cover,gallery:[map,{type:'image',asset:photo,name:'桥头'}, {...map,name:'区间规划'}]})).project;
  const path='projects/'+first.id,open=async()=>(await viewer(path)).project;
  const change=async(p,props,status=200)=>(await owner(path,{version:p.version,...props},'PATCH',status)).project;
  assert.equal((await open()).cover,cover);
  assert.equal(first.gallery[0].pins[0].points.length,256);
  assert.equal(first.gallery[0].pins[0].textColor,'#26486a');
  assert.equal((await viewer.snapshot()).projects.find(p=>p.id===first.id).cover,cover);
  await change(first,{cover:other},409);
  await viewer(path,{version:first.version,cover:other},'PATCH',403);
  await viewer('projects',{name:'无权使用别的项目封面',cover},'POST',409);
  const sorted=await change(first,{gallery:[first.gallery[2],first.gallery[0],first.gallery[1]],cover:photo});
  assert.deepEqual((await open()).gallery.map(g=>g.name),['区间规划','路线规划','桥头']);
  await owner('project-files/'+cover,null,'GET',404);
  const onlyCover=await change(sorted,{gallery:sorted.gallery.slice(0,2)});
  assert.equal(onlyCover.cover,photo);
  assert.equal(PNG.sync.read(await viewer('project-files/'+photo)).width,40);
  await change(onlyCover,{cover:'',theme:'harbor'});
  const restored=await open();assert.equal(restored.cover,'');assert.equal(restored.theme,'harbor');
  await viewer('project-files/'+photo,null,'GET',404);
});

test('项目频道、首页模块布局、归档恢复与彻底删除',async t=>{
  const f=await fixture();t.after(()=>f.close());
  const database=new DatabaseSync(join(f.dir,'pocket.sqlite'),{readOnly:true});
  t.after(()=>database.close());
  const owner=f.client(),member=f.client(),root=f.client();
  await owner.login('noah');await member.login('miner2');await root.login('admin');
  const source=(await root('control/modules',{name:'公开信道模块',channelId:'public:notice',
    channelIds:['public:notice'],type:'text'},'POST')).module;
  const project=(await owner('projects',{name:'项目频道'})).project;
  const path='projects/'+project.id,detail=async(client=owner)=>(await client(path)).project;
  const projectSpace=()=>{
    const row=database.prepare("SELECT json FROM records WHERE kind='channel_space' AND id=?").get(project.projectSpaceId);
    return row?JSON.parse(row.json):null;
  };
  assert.deepEqual(projectSpace(),{
    id:project.projectSpaceId,name:'项目频道 项目频道',ownerClassId:project.projectClassId,
    visibility:'project',owner:'noah',projectId:project.id,layoutVersion:project.homeLayout.version,
    createdAt:project.createdAt
  });
  assert.equal(project.homeLayout.modules.length,3);
  assert.deepEqual(new Set(project.homeLayout.modules.map(row=>row.kind)),new Set(['gallery','progress','activity']));
  assert(project.projectSpaceId.startsWith('project-home-'));
  assert(!(await owner.snapshot()).controlPlane.channels.some(row=>row.id===project.projectSpaceId));
  const projectHost=(await owner('control/hosts',{spaceId:project.projectSpaceId,name:'项目主机'})).host;
  assert.equal(projectHost.hostClassId,project.projectClassId);
  await owner('preferences',{sidebar:{
    root:['channels','projects/'+project.id,'workspace','control'],channels:[],workspace:[]
  }},'PATCH');

  const linked={id:'home-linked-module',kind:'signal',sourceModuleId:source.id,layout:{x:0,y:10,w:4,h:4}};
  const added=await owner(path+'/home',{version:project.homeLayout.version,modules:[...project.homeLayout.modules,linked]},'PATCH');
  assert.equal(added.homeLayout.modules.length,4);
  assert.equal(added.project.homeLayout.modules.at(-1).sourceModuleId,source.id);
  await owner(path+'/home',{version:added.homeLayout.version,modules:[
    ...added.homeLayout.modules,{...added.homeLayout.modules.find(row=>row.kind==='gallery'),id:'second-gallery'}
  ]},'PATCH',400);
  await owner(path+'/home',{version:added.homeLayout.version,modules:added.homeLayout.modules.map(row=>
    row.kind==='gallery'?{...row,kind:'signal',sourceModuleId:source.id}:row
  )},'PATCH',400);
  await owner(path+'/home',{version:added.homeLayout.version,modules:added.homeLayout.modules.map(row=>
    row.kind==='signal'?{...row,layout:{...row.layout,y:0}}:row
  )},'PATCH',400);
  await member(path+'/home',{version:added.homeLayout.version,modules:added.homeLayout.modules},'PATCH',403);
  await owner(path+'/home',{version:added.homeLayout.version,modules:[...added.homeLayout.modules,linked]},'PATCH',400);
  await owner(path+'/home',{version:project.homeLayout.version,modules:added.homeLayout.modules},'PATCH',409);

  await owner(path,{version:added.project.version,status:'archived'},'PATCH');
  assert.equal((await detail()).status,'archived');
  assert.equal(projectSpace(),null);
  await owner(path+'/home',{version:added.homeLayout.version,modules:added.homeLayout.modules},'PATCH',409);
  const archivedProject=await detail();
  await owner(path,{version:archivedProject.version,status:'active'},'PATCH');
  const restored=await detail();
  assert.equal(restored.projectSpaceId,project.projectSpaceId);
  assert.equal(restored.homeLayout.modules.length,4);
  assert.equal(projectSpace().projectId,project.id);
  assert.equal(projectSpace().owner,'noah');
  assert.equal(projectSpace().layoutVersion,restored.homeLayout.version);
  assert((await owner.snapshot()).preferences.sidebar.root.includes('projects/'+project.id));
  assert(!(await owner.snapshot()).controlPlane.channels.some(row=>row.id===project.projectSpaceId));

  const image=new PNG({width:8,height:8});image.data.fill(255);
  const asset=(await owner('project-images',PNG.sync.write(image))).file.id;
  const current=await detail();
  const withImage=(await owner(path,{version:current.version,gallery:[{type:'image',asset,name:'清理测试'}]},'PATCH')).project;
  await owner(path,{version:withImage.version,status:'archived'},'PATCH');
  const archived=await detail();
  await owner(path,{},'DELETE',409);
  await member(path,{version:archived.version},'DELETE',403);
  const deleted=await owner(path,{version:archived.version},'DELETE');
  assert.equal(deleted.deleted,project.id);
  assert.equal(projectSpace(),null);
  assert(!(await owner.snapshot()).preferences.sidebar.root.includes('projects/'+project.id));
  await owner(path,null,'GET',404);
  await owner('project-files/'+asset,null,'GET',404);
});
