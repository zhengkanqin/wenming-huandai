// Local project tests only. Uses an isolated, disposable, headless browser profile.
import {chromium} from 'playwright-core';
import {existsSync,mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
export const dir=resolve('.cache','ui');
mkdirSync(dir,{recursive:true});
const temp=resolve('.cache','temp');
mkdirSync(temp,{recursive:true});
process.env.TEMP=temp;process.env.TMP=temp;process.env.TMPDIR=temp;
export async function startBrowser(){
  const path=[process.env.EDGE_PATH,'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','C:/Program Files/Google/Chrome/Application/chrome.exe','/usr/bin/chromium'].find(f=>f&&existsSync(f));
  if(!path)throw Error('用 EDGE_PATH 指定 Chromium 或 Edge 可执行文件');
  return chromium.launch({executablePath:path,headless:true,args:['--disable-background-networking','--no-first-run','--no-default-browser-check','--disable-crash-reporter','--disk-cache-dir='+resolve(dir,'cache')]});
}
export function watch(page,errors){
  page.on('pageerror',e=>{errors.push(e.stack);console.error(e);});
  page.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource/.test(m.text()))errors.push(m.text());});
  page.setDefaultTimeout(5500);
}
export async function login(page,base='http://127.0.0.1:31021',user='rio',save){
  if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(base))throw Error('仅允许本机测试');
  await page.goto(base);
  await page.waitForSelector('#login-btn:enabled');
  await page.fill('#user-name',user);
  if(save)await page.screenshot({path:save});
  await page.fill('#password','fixture-pass-42');
  await page.click('#login-btn');
  await page.waitForSelector('#workspace:not([hidden]) .page-head');
}
export async function idle(page){
  await page.evaluate(async()=>{
    await document.fonts.ready;
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  });
}
export async function fit(page){
  return page.evaluate(()=>{
    const ww=document.documentElement.clientWidth;
    return {width:ww,overflow:document.documentElement.scrollWidth-ww,offenders:[...document.querySelectorAll('button,a,select,label')].filter(e=>{
      const r=e.getBoundingClientRect();
      return getComputedStyle(e).visibility!=='hidden'&&e.offsetWidth>0&&(r.left<-2||r.right>ww+2)&&!e.closest('[data-scroll]');
    }).map(e=>e.dataset.act||e.id||e.textContent.slice(0,25))};
  });
}
