// Local Edge/Chromium test, using a real HTTP cache (no request interception).
import assert from 'node:assert/strict';
import {PNG} from 'pngjs';
import {fixture} from './test-service.mjs';
import {startBrowser,login,watch} from './browser.mjs';

const f=await fixture(),a=f.client(),browser=await startBrowser();
const context=await browser.newContext({viewport:{width:1440,height:900}});
const page=await context.newPage(),errors=[];
watch(page,errors);
const png=new PNG({width:640,height:640});
for(let i=0;i<png.data.length;i+=4)png.data.set([i>>6&255,120,55,255],i);
const bytes=PNG.sync.write(png);
try{
  await a.login('admin');
  const photo=(await a('project-images',bytes)).file.id;
  const {project}=await a('projects',{name:'图片缓存',cover:photo,gallery:[{type:'image',name:'图片',asset:photo}]});
  const path='projects/'+project.id;
  const file=(await a(path+'/resources?name=graphic.png',bytes)).file.id;
  await a(path+'/resources?name=document.pdf',Buffer.from('fixture'));
  const image='/api/project-files/'+photo,thumb=image+'?thumb=1';
  const resource='/api/project-files/'+file+'?preview='+project.id;
  const wire=new Map(),requests=new Map();
  const net=await context.newCDPSession(page);
  await net.send('Network.enable');
  net.on('Network.requestWillBeSent',({requestId,request})=>{
    const url=request.url.slice(f.base.length);
    if([image,thumb,resource].includes(url))requests.set(requestId,url);
  });
  net.on('Network.responseReceivedExtraInfo',({requestId,statusCode})=>{
    const url=requests.get(requestId);
    if(!url)return;
    if(!wire.has(url))wire.set(url,[]);
    wire.get(url).push(statusCode);
  });
  await login(page,f.base,'admin');
  const goto=url=>page.goto(f.base+'/#'+url);
  const visible=async(url,width)=>{
    const img=page.locator('img[src="'+url+'"]').first();
    await img.scrollIntoViewIfNeeded();
    assert.equal(await img.evaluate(async el=>{await el.decode();return el.naturalWidth;}),width);
  };
  await goto('projects');await visible(thumb,460);
  await goto(path);await visible(image,640);
  await page.reload();await visible(image,640);
  await goto('projects');await visible(thumb,460);
  assert.deepEqual(wire.get(thumb),[200]);
  assert.deepEqual(wire.get(image),[200]);
  await goto(path+'/resources');
  const preview=async()=>{
    await page.locator('[data-preview="'+file+'"]').click();
    await page.waitForFunction(()=>document.querySelector('.oa-lightbox img')?.naturalWidth===640);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.oa-lightbox',{state:'detached'});
  };
  await preview();await preview();
  assert.deepEqual(wire.get(resource),[200,304]);
  const [download]=await Promise.all([page.waitForEvent('download'),page.locator('a[download="document.pdf"]').first().click()]);
  assert.equal(download.suggestedFilename(),'document.pdf');
  await download.delete();
  assert.deepEqual(errors,[]);
  await page.click('#account');await page.click('[data-act=logout]');
  await page.waitForSelector('#login:not([hidden])');
  const statuses=await page.evaluate(urls=>Promise.all(urls.map(async url=>(await fetch(url)).status)),[resource,image,thumb]);
  assert.deepEqual(statuses,[401,401,401]);
  console.log('OK 项目中心与图册重开复用图片，资源二次预览 304，PDF 下载，退出后三类请求均需登录');
}finally{await browser.close();await f.close();}
