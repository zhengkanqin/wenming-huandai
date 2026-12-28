// Use a new simulator even when the gallery was opened against the live local
// lab. Neither the real channel board nor a connected game computer is a target.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {mkdirSync} from 'node:fs';
import {fixture} from './test-service.mjs';
import {dir,fit,idle,login,watch} from './browser.mjs';
import {makeModule,initialLink,modules} from '../public/layout.js';

export async function checkWidgets(browser,capture=false){
  const f=await fixture({adminLab:true}),api=f.client(),errors=[],writes=[];
  const out=join(dir,'review'),sid='private-admin',desktop={width:1440,height:900};
  const p=await browser.newPage({viewport:desktop,locale:'zh-CN',reducedMotion:'reduce',hasTouch:true});
  watch(p,errors);
  const head=sel=>p.locator('.board '+sel).first();
  const map=name=>head('[data-map="'+name+'"]');
  const inspector=key=>p.locator('.studio [data-tool="'+key+'"]').first();
  const prop=key=>p.locator('.studio [data-prop="'+key+'"]').first();
  const screenshot=async name=>{
    await idle(p);
    // Wait for the actual drawer animation after a viewport switch. A fixed
    // 260 ms delay may elapse before the first narrow frame in a busy browser.
    await p.locator('#sidebar').evaluate(el=>Promise.allSettled(el.getAnimations().map(a=>a.finished)));
    const check=await fit(p);
    assert.equal(check.overflow,0,name);
    assert.deepEqual(check.offenders,[],name);
    if(capture){
      mkdirSync(out,{recursive:true});
      await p.screenshot({path:join(out,name+'-test.png')});
    }
  };
  try{
    const snap=await api.login('admin'),channels=snap.channels.filter(c=>c.spaceId===sid);
    const signal=which=>channels.find(c=>c.id==='lab:admin:'+which);
    let version=snap.controlPlane.channels.find(s=>s.id===sid).layoutVersion;
    await login(p,f.base,'admin');
    p.on('request',req=>{
      if(req.method()==='POST'&&new URL(req.url()).pathname.startsWith('/api/channels/'))writes.push(req.postDataJSON());
    });
    const board=async list=>{
      const result=await api('control/boards/'+sid,{version,modules:list},'PUT');
      version=result.version;
      if(!p.url().endsWith('#channel/'+sid))await p.goto(f.base+'/#channel/'+sid);
      await p.waitForSelector('.board [data-id="'+list.at(-1).id+'"]',{state:'attached'});
      await idle(p);
      assert.equal(await p.locator('.board .module [title],.board .module svg title,.board .module[title]').count(),0);
    };
    const block=(type,x,y,w,h,channel,patch={})=>{
      const m=makeModule(type,channels,snap.maps);
      m.layout={x,y,w,h};if(channel)m.config.links=[initialLink(type,signal(channel))];
      Object.assign(m.config,patch);return m;
    };
    const all=[];
    for(const type of Object.keys(modules))all.push(makeModule(type,channels,snap.maps,all));
    await board(all);
    assert.equal(await p.locator('.board .module').count(),Object.keys(modules).length);
    // Dwell before wheeling. The containing screen must scroll even at either
    // end of an inner list, and the map must not zoom simply from hover.
    for(const selector of ['.stocks','.keys-outer','.level-bank','.switch-rack','.com-list','.chart-legend','.bar-area','.sign-text','.map-stage canvas']){
      const target=head(selector);
      await target.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));await idle(p);
      const {y,dir}=await target.evaluate(el=>{
        const screen=el.closest('.screen'),y=screen.scrollTop;
        const dir=screen.scrollHeight-screen.clientHeight-y>=150?1:-1;
        el.scrollTop=dir>0?el.scrollHeight:0;
        return {y,dir};
      });
      const before=await head('.map-stage .ruler').textContent();
      const rect=await target.boundingBox();
      assert(rect&&rect.y+rect.height/2>0&&rect.y+rect.height/2<desktop.height,selector+' outside viewport');
      await p.mouse.move(rect.x+rect.width/2,rect.y+rect.height/2);
      await p.waitForTimeout(440);
      assert(await target.evaluate(el=>el.matches(':hover')),selector+' not hovered');
      await p.mouse.wheel(0,dir*130);
      await p.waitForFunction(({y,dir})=>(document.querySelector('.screen').scrollTop-y)*dir>5,{y,dir},{timeout:2000}).catch(()=>assert.fail(selector+' trapped the wheel at '+y+' direction '+dir));
      if(selector.includes('canvas'))assert.equal(await head('.map-stage .ruler').textContent(),before);
    }
    await p.locator('.screen').evaluate(el=>el.scrollTop=0);
    await p.mouse.move(0,0);await idle(p);
    console.log('OK 模块悬停后滚轮传递给页面，地图未抢占缩放');
    await p.click('#account');await p.click('[data-act=profile]');
    await p.waitForSelector('.avatar-studio');
    assert.equal(await p.locator('.bead-canvas').count(),0);
    assert.equal(await p.locator('[name=gameId]').count(),0);
    assert.equal(await p.locator('.profile-preview').getAttribute('width'),'32');
    await p.click('#dismiss');
    const rack=block('switch-bank',8,0,4,3);
    rack.config.links=['switch','iron','copper'].map((id,i)=>({
      ...initialLink('switch-bank',signal(id),i),label:['主输送带','原料分拣','装车线'][i],strength:[15,7,11][i]
    }));
    const example=[block('analog',0,0,5,3,'level'),block('compact',5,0,3,3,'gold'),rack,
      block('minimal',0,3,4,4,'level'),block('pie',4,3,4,4,'items',{legendMode:'inside'}),
      block('donut',8,3,4,4,'array',{legendMode:'side',arrayLabels:['原料','加工','成品']})];
    await board(example);
    const slider=head('.level-rail input'),box=await slider.boundingBox();
    const expectSignal=async value=>{
      await p.waitForFunction(n=>{
        const field=document.querySelector('.board .level-rail input');
        return field&&!field.disabled&&+field.value===n;
      },value);
      assert.equal(writes.at(-1).strength,value);
      assert.equal(writes.at(-1).value,undefined);
    };
    await p.mouse.move(box.x+3,box.y+9);await p.mouse.down();
    await p.mouse.move(box.x+box.width-1,box.y+9,{steps:12});
    assert.equal(await slider.inputValue(),'15');assert.equal(writes.length,0);
    await p.mouse.up();await expectSignal(15);
    await slider.focus();
    for(let i=0;i<4;i++)await p.keyboard.down('ArrowLeft');
    assert.equal(writes.length,1);await p.keyboard.up('ArrowLeft');await expectSignal(11);
    await slider.press('Home');await expectSignal(0);
    await p.touchscreen.tap(box.x+box.width-2,box.y+9);await expectSignal(15);
    await slider.focus();await p.keyboard.down('ArrowLeft');await p.keyboard.down('ArrowLeft');
    await p.keyboard.down('ArrowLeft');await p.keyboard.up('ArrowLeft');await expectSignal(12);
    assert.deepEqual(writes.map(w=>w.strength),[15,11,0,15,12]);
    const flip=async sel=>{
      await head(sel).click();
      await p.waitForSelector('.board '+sel+'[aria-checked=true]:enabled');
    };
    await flip('.switch-rack button:nth-child(2)');
    assert.equal(writes.at(-1).linkIndex,1);assert.equal(writes.at(-1).id,signal('iron').id);
    assert.equal(writes.at(-1).strength,7);
    assert.equal(await p.locator('.switch-rack button[aria-checked=true]').count(),1);
    await flip('.switch-rack button:first-child');await flip('.switch-compact button');
    assert.equal(await p.locator('.switch-rack button[aria-checked=true]').count(),2);
    assert.equal(await head('.gauge-minimal').getAttribute('aria-label'),'简约仪表盘 63%');
    await head('.gauge-minimal').click();assert.equal(await head('.gauge-minimal').getAttribute('aria-pressed'),'true');
    await p.mouse.move(1,1);
    if(capture)await p.waitForSelector('#toast',{state:'hidden',timeout:6500});
    await screenshot('adjusters');
    const sent=writes.length;
    await head('.switch-rack button:nth-child(2)').click({button:'right'});
    await p.click('.board-menu [data-board=inspect]');
    assert.equal(await prop('channel').inputValue(),signal('iron').id);
    assert.equal(await prop('strength').inputValue(),'7');
    await p.keyboard.press('Escape');
    await p.setViewportSize({width:390,height:844});await p.waitForTimeout(260);
    await screenshot('mobile-adjusters');
    await p.setViewportSize(desktop);await p.waitForTimeout(260);

    const charts=['pie','donut','voronoi','pie','donut','voronoi'].map((type,i)=>
      block(type,i%3*4,i>=3?4:0,4,4,i===0||i===5?'items':'array',
        {legendMode:i<3?'side':'inside',arrayLabels:['铁锭','铜锭','金锭']}));
    await board(charts);
    await p.mouse.move(1,1);await screenshot('shares');
    await head('.chart-legend button').hover();
    assert.equal(await p.locator('.parts-picture .part-active').count(),1);
    await head('.chart-legend button').click();
    await p.mouse.move(1,1);
    assert.equal(await head('.chart-legend button').getAttribute('aria-pressed'),'true');
    await head('.chart-legend button').press('Escape');
    assert.equal(await head('.chart-legend button').getAttribute('aria-pressed'),'false');
    const legend=head('.ring-center text');
    assert.equal(await legend.textContent(),'合计');
    const aligned=await legend.evaluate(e=>{
      const a=e.getBoundingClientRect(),b=e.closest('svg').getBoundingClientRect();
      return Math.abs(a.left+a.width/2-b.left-b.width/2);
    });
    assert(aligned<2);
    const inside=head('.parts-chart[data-legend=inside] .part-region');
    await inside.hover();await p.waitForSelector('.share-detail:visible');
    await inside.focus();await inside.press('Enter');assert.equal(await inside.getAttribute('aria-pressed'),'true');
    await inside.press('Escape');assert.equal(await inside.getAttribute('aria-pressed'),'false');
    await inside.press('ArrowRight');assert.equal(await p.evaluate(()=>document.activeElement.dataset.part),'1');
    const examples=charts.slice(0,3).map((m,i)=>block(m.type,i*4,0,4,4,'array',{legendMode:['none','hover','inside'][i],arrayLabels:['一号线','二号线','三号线']}));
    await board(examples);
    assert.equal(await p.locator('[data-legend=none] .share-detail,[data-legend=none] .chart-legend,[data-legend=none] .part-caption').count(),0);
    // The centre of a semicircular sector's bounding box is in the donut hole.
    const ring=await head('[data-legend=hover] svg').boundingBox();
    const ringX=ring.x+.87*ring.width,ringY=ring.y+.5*ring.height;
    await p.mouse.move(ringX,ringY);
    await p.waitForSelector('[data-legend=hover] .share-detail:visible');
    await p.mouse.move(0,0);await p.waitForSelector('.share-detail:visible',{state:'detached'});
    await p.touchscreen.tap(ringX,ringY);
    await p.waitForSelector('[data-legend=hover] .share-detail:visible');
    assert.equal(writes.length,sent);

    const model=block('map',0,0,12,9,'map');
    await board([model]);
    const canvas=head('.map-stage canvas'),stage=head('.map-stage');
    const dims=()=>canvas.evaluate(e=>[e.clientWidth,e.clientHeight,e.width,e.height]);
    const camera=()=>stage.evaluate(e=>[e.querySelector('.location').textContent,e.querySelector('.ruler').style.width,e.querySelector('.ruler').textContent]);
    const initial=await dims();const route=await camera();
    assert.match(route[0],/X -12\s+Z 204/);
    await map('layers').click();await idle(p);assert.deepEqual(await dims(),initial);
    const overlay=head('.atlas-dock input[name=overlay]');
    await overlay.uncheck();await idle(p);
    assert.notDeepEqual(await camera(),route);
    await overlay.check();await idle(p);
    assert.deepEqual(await camera(),route);
    await map('close').click();
    await map('view').click();await p.fill('.atlas-dock [name=x]','-35');
    await p.fill('.atlas-dock [name=z]','44');await p.fill('.atlas-dock [name=k]','1.25');
    await p.click('.atlas-dock button[type=submit]');await idle(p);
    assert.match((await camera())[0],/X -35\s+Z 44/);
    await map('lock').click();await p.waitForSelector('.view-locked');
    const before=await camera(),r=await canvas.boundingBox(),x=r.x+r.width/2,y=r.y+r.height/2;
    await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x-34,y+85);await p.mouse.up();
    await p.mouse.dblclick(x,y);await p.mouse.wheel(0,160);
    await canvas.dispatchEvent('keydown',{key:'ArrowRight'});
    await idle(p);assert.deepEqual(await camera(),before);
    await map('hide').click();await p.waitForSelector('.map-stage.quiet');
    await map('lock').waitFor({state:'hidden'});assert(await map('restore').isVisible());
    await map('restore').click();await map('lock').click();
    await map('center').click();await idle(p);assert.deepEqual(await camera(),route);
    await canvas.click({button:'right'});await p.waitForSelector('.map-context:visible');
    await p.keyboard.press('Escape');
    await canvas.click({button:'right',modifiers:['Shift']});await p.click('.board-menu [data-board=inspect]');
    await inspector('style').click();
    await prop('fixScale').selectOption('fixed');await prop('k').fill('1.25');await prop('k').press('Tab');
    await prop('lockInteraction').check();await prop('showControls').uncheck();
    await inspector('apply').click();await p.click('.board-controls [data-board=save]');
    await p.waitForSelector('.board .map-stage.quiet.view-locked');
    const stored=(await api.snapshot()).controlPlane.modules.find(m=>m.id===model.id);
    assert.deepEqual(stored.config.camera,{k:1.25});
    assert(!stored.config.showControls&&stored.config.lockInteraction);
    await p.reload();await p.waitForSelector('.board .map-stage.quiet.view-locked');
    await map('restore').click();await map('lock').click();
    const sendMap=async chart=>api('channels/write',{id:signal('map').id,value:JSON.stringify(chart),requestId:crypto.randomUUID()});
    await sendMap({points:[{x:413,y:70,z:725}]});
    await p.waitForFunction(()=>document.querySelector('.board .location').textContent.includes('413'));
    assert.match((await camera())[0],/X 413\s+Z 725/);
    await p.setViewportSize({width:320,height:710});await p.waitForTimeout(320);
    const small=await dims();
    await map('paint').tap();await head('[data-map=draw][data-val=line]').tap();
    await p.waitForSelector('.draft-bar:visible');
    await sendMap({points:[{x:111,y:70,z:222}]});
    await p.waitForTimeout(680);
    assert.match((await camera())[0],/X 413\s+Z 725/);
    await map('discard').tap();
    await p.waitForFunction(()=>document.querySelector('.board .location').textContent.includes('111'));
    assert.match((await camera())[0],/X 111\s+Z 222/);
    await map('layers').tap();await idle(p);assert.deepEqual(await dims(),small);
    await map('close').tap();
    assert.equal(writes.length,sent);
    assert.deepEqual(errors,[]);
    console.log('OK 31 款模块无系统提示，纯色头像、拉杆、开关组、图例、地图图层及默认视角');
  }catch(error){
    await p.screenshot({path:join(dir,'widget-failure.png')}).catch(()=>{});
    throw error;
  }finally{await p.close();await f.close();}
}
