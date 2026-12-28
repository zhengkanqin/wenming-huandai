import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {fixture} from './test-service.mjs';
import {startBrowser,watch} from './browser.mjs';

const f=await fixture();
let browser;
const errors=[];
const name='LoginCheck',password=randomBytes(20).toString('hex');
const form='#login:not([hidden])',board='#workspace:not([hidden]) .page-head';
const options={viewport:{width:390,height:844},locale:'zh-CN'};
async function probe(context){
  const page=await context.newPage();
  watch(page,errors);
  await page.addInitScript(()=>{
    window.loginShown=false;
    new MutationObserver(()=>{
      if(document.querySelector('#login:not([hidden])'))window.loginShown=true;
    }).observe(document,{subtree:true,attributeFilter:['hidden']});
  });
  return page;
}
async function signIn(page,long){
  await page.waitForSelector(form);
  await page.fill('#user-name',name);
  await page.fill('#password',password);
  await page.setChecked('#keep-login',long);
  await page.click('#login-btn');
  await page.waitForSelector(board);
  assert.equal(await page.inputValue('#password'),'');
  const cookie=(await page.context().cookies()).find(c=>c.name==='pocket');
  assert.ok(cookie.httpOnly&&cookie.sameSite==='Strict');
  assert.ok(Math.abs(cookie.expires-Date.now()/1000-(long?30:1)*86400)<30);
  const visible=await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage,document.cookie]));
  assert.ok(!visible.includes(password)&&!visible.includes(cookie.value));
  return cookie;
}

try{
  const admin=f.client();await admin.login('admin');
  await admin('control/users',{name,password});
  browser=await startBrowser();
  const first=await browser.newContext(options),login=await probe(first);
  await login.goto(f.base);
  await login.waitForSelector(form);
  assert.equal(await login.isChecked('#keep-login'),false);
  assert.equal(await login.isChecked('#remember'),true);
  await login.uncheck('#remember');
  const cookie=await signIn(login,true);
  assert.equal(await login.evaluate(()=>localStorage.getItem('pocket:last-member')),null);
  await first.close();

  // Reopen with only the persistent HTTP cookie, without a tab/session hint.
  const reopened=await browser.newContext(options);
  await reopened.addCookies([cookie]);
  const page=await probe(reopened);
  const delayed=Promise.withResolvers();
  await page.route('**/api/session',async r=>{await delayed.promise;await r.continue();},{times:1});
  await page.goto(f.base,{waitUntil:'domcontentloaded'});
  await page.waitForSelector('#connect-state:not(:empty)');
  assert.equal(await page.isVisible(form),false);
  delayed.resolve();
  await page.waitForSelector(board);
  assert.equal(await page.evaluate(()=>window.loginShown),false);
  console.log('OK 30 天登录跨浏览器会话恢复，慢响应无登录页闪现');

  let count=0;
  await page.route('**/api/session',r=>{
    if(++count===1)return r.abort('connectionfailed');
    return r.continue();
  },{times:2});
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForSelector('#reconnect:visible');
  await page.waitForSelector(board);
  assert.equal(count,2);
  assert.equal(await page.evaluate(()=>window.loginShown),false);
  await page.route('**/api/session',r=>r.fulfill({status:503,json:{ok:false,error:{message:'unavailable'}}}),{times:1});
  await page.reload({waitUntil:'domcontentloaded'});
  await page.click('#reconnect:visible');
  await page.waitForSelector(board);
  assert.equal(await page.evaluate(()=>window.loginShown),false);
  console.log('OK 连接中断自动重试和临时服务故障手动重试');

  await page.setViewportSize({width:1260,height:740});
  await page.click('#account');
  await page.click('[data-act=logout]');
  await page.waitForSelector(form);
  assert.equal(await page.isChecked('#keep-login'),false);
  assert.ok(!(await reopened.cookies()).some(c=>c.name==='pocket'));
  await page.check('#remember');
  await signIn(page,false);
  assert.equal(await page.evaluate(()=>localStorage.getItem('pocket:last-member')),name);
  assert.deepEqual(errors,[]);
  console.log('OK 主动退出清除登录，记住账号与保持登录互相独立');
}finally{
  await browser?.close();
  await f.close();
}
