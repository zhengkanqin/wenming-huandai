// Exercise both views against a disposable service. No requests to a live site.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {fixture} from './test-service.mjs';
import {startBrowser,login,watch,idle,dir} from './browser.mjs';

const f=await fixture({server:process.argv.includes('--package')?'build/Server/server.mjs':'server.mjs'});
const browser=await startBrowser(),errors=[];
const admin=await browser.newPage({viewport:{width:1420,height:940}});
const member=await browser.newPage({viewport:{width:1180,height:800},hasTouch:true});
for(const page of [admin,member])watch(page,errors);
const go=(page,route)=>page.evaluate(h=>location.hash=h,route);
const shoot=async(page,file)=>{
  await idle(page);await page.waitForTimeout(270);
  await page.screenshot({path:join(dir,'todo-'+file+'.png')});
};
const exists=async(page,selector)=>page.waitForSelector(selector,{state:'attached'});
const absent=async(page,selector)=>page.waitForSelector(selector,{state:'detached'});
const fit=async(page,selector)=>{
  const bad=await page.locator(selector).evaluateAll(els=>els.filter(el=>el.offsetWidth&&el.scrollWidth>el.clientWidth+1)
    .map(el=>el.className+' '+el.clientWidth+'/'+el.scrollWidth));
  assert.deepEqual(bad,[]);
};
try{
  const owner=f.client();await owner.login('noah');
  const project=async name=>'projects/'+(await owner('projects',{name,members:['miner2','ivy']})).project.id;
  const a=await project('南站扩建'),b=await project('海风港货运专线');
  const add=async(path,title,options={})=>(await owner(path+'/tasks',{title,assignees:['miner2'],...options})).task;
  const track=await add(a,'铺设进站铁轨',{due:'2026-03-01',assignees:['miner2','ivy']});
  await add(a,'联调进站信号与站台照明',{dependencies:[track.id]});
  await add(a,'另一个人的事项',{assignees:['ivy']});
  const harbor=await add(b,'检查货运站台的进出港线路，确认换乘口告示牌与地图上的位置一致');
  await owner(b+'/tasks/'+harbor.id,{version:1,progress:45},'PATCH');
  await owner(a+'/reports',{note:'站前广场施工完毕'});
  await login(admin,f.base,'admin');await login(member,f.base,'miner2');
  assert.equal(await member.locator('a[href="#modules"]').count(),0);
  await go(member,'modules');await member.waitForFunction(()=>location.hash==='#channel/public');
  await go(admin,a);await exists(admin,'.oa-feed');
  assert.equal(await admin.locator('[data-act=report]').count(),0);
  await admin.getByText('站前广场施工完毕').waitFor();
  await go(member,a);await exists(member,'[data-act=report]');
  await go(member,'projects');await member.fill('[placeholder=搜索项目]','南站');
  const openTodos=()=>member.click('[data-act=myTodos]');
  await openTodos();
  const task=member.locator('[data-todo="'+track.id+'"]');
  const both=member.locator('.oa-todos [data-todo-project]').filter({hasText:/南站扩建|海风港货运专线/});
  assert.equal(await both.count(),2);
  assert.equal(await both.locator('button').count(),3);
  assert.equal(await both.locator('[data-status=waiting]').count(),1);
  await shoot(member,'desktop');
  for(const width of [320,390]){
    await member.setViewportSize({width,height:810});
    await fit(member,'#dialog-content,.oa-todos,.oa-todos button,#screen');
    await shoot(member,'mobile-'+width);
  }
  await task.tap();await member.waitForSelector('#dialog .oa-report-meta');
  assert(member.url().endsWith('#'+a+'/tasks'));
  assert.equal(await member.innerText('.oa-report-meta strong'),'铺设进站铁轨');
  await member.selectOption('#dialog select[name=status]','done');
  await member.click('#dialog [type=submit]');await absent(member,'#dialog[open]');
  await go(member,'projects');await openTodos();await absent(member,'[data-todo="'+track.id+'"]');
  assert.equal(await both.locator('button').count(),2);
  assert.equal(await both.locator('[data-status=waiting]').count(),0);
  await owner(b+'/tasks/'+harbor.id,{version:2,progress:100},'PATCH');
  await absent(member,'[data-todo="'+harbor.id+'"]');
  await member.click('#dialog [data-back]');
  console.log('Personal list, touch-width jump, completion, live update and report membership OK');
  await admin.click('a[href="#modules"]');await exists(admin,'[data-policy=map]');
  assert.equal(await admin.locator('.policy-card[data-model=switch-bank] .sample-art').evaluate(el=>getComputedStyle(el).opacity),'1');
  await shoot(admin,'module-admin');
  const card=admin.locator('[data-policy=map]');
  const switchType=async (enabled)=>{
    await card.click();
    await exists(admin,'[data-policy=map][aria-checked="'+enabled+'"][aria-busy=false]');
  };
  await member.setViewportSize({width:1180,height:800});
  await go(member,'channel/public');
  await member.click('[data-board=settings]');await member.click('[data-board=edit]');
  await member.click('.board-controls [data-board=insert]');
  await exists(member,'[data-tool=add][data-key=map]');
  await switchType(false);
  await absent(member,'[data-tool=add][data-key=map]');
  await exists(member,'[data-tool=add][data-key=dialogue]');
  await admin.click('[data-policy-filter=disabled]');
  assert.equal(await admin.locator('.policy-card:visible').count(),1);
  await shoot(admin,'module-disabled');
  await admin.click('[data-policy-filter=all]');
  for(const width of [320,375,430,768]){
    await admin.setViewportSize({width,height:824});
    await fit(admin,'#screen,.policy-panel,.policy-card,.policy-group,.policy-card>[data-policy]');
    await shoot(admin,'admin-'+width);
  }
  await admin.fill('[aria-label=搜索模块]','地图');
  assert.equal(await admin.locator('.policy-card:visible').count(),1);
  await shoot(admin,'module-search');
  await switchType(true);
  await exists(member,'[data-tool=add][data-key=map]');
  await switchType(false);await absent(member,'[data-tool=add][data-key=map]');
  await member.click('.catalog-open [data-tool=close]');
  await member.dblclick('.module[data-type=map]');
  await member.fill('.studio [data-prop=name]','保留的地图');
  await member.click('[data-tool=apply]');
  await member.click('.board-controls [data-board=save]');
  await member.waitForSelector('[data-board=settings]');
  assert((await owner.snapshot()).controlPlane.modules.some(m=>m.type==='map'&&m.name==='保留的地图'));
  const manager=await browser.newPage({viewport:{width:1360,height:815}});
  watch(manager,errors);await login(manager,f.base,'noah');
  await go(manager,a);
  await manager.click('.oa-project-settings');
  await manager.click('[data-act=projectHomeLayout]');
  await manager.click('.board-controls [data-board=insert]');
  const mapSource='[data-tool=add][data-key=home-ref-module-base-map]';
  await exists(manager,'.catalog-open[open]');
  await absent(manager,'[data-tool=add][data-key=map]');await absent(manager,mapSource);
  await switchType(true);
  await exists(manager,mapSource);
  await manager.click('[data-tool=filter][data-key=reference]');
  await manager.getByText('保留的地图',{exact:true}).waitFor();
  await admin.fill('[aria-label=搜索模块]','动态');
  await admin.click('[data-policy=home-activity]');
  await absent(manager,'[data-tool=add][data-key=home-activity]');
  await manager.click('[data-tool=close]');
  await exists(manager,'.oa-home-grid .module[data-type=home-activity]');
  await manager.click('.board-controls [data-board=save]');
  await manager.waitForSelector('.oa-project-settings');
  assert.equal((await owner(a)).project.homeLayout.modules.length,3);
  console.log('Project-only modules and reference catalog keep original instances');
  assert.deepEqual(errors,[]);
  console.log('Admin permissions, responsive layout, live catalog changes and existing map editing OK');
}catch(error){
  for(const [id,page] of [['admin',admin],['member',member]])await shoot(page,'failure-'+id).catch(()=>{});
  throw error;
}finally{await browser.close();await f.close();}
