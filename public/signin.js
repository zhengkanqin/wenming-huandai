import {$,icon,avatar} from './ui.js';
import {request} from './request.js';

const login=$('#login'),launch=$('#launch'),form=$('#login-form'),submit=$('#login-btn');
const account=$('#user-name'),password=$('#password'),remember=$('#remember'),reveal=$('#reveal');
const keepSignedIn=$('#keep-login'),status=$('#connect-state'),retry=$('#reconnect');
const error=$('#login-error'),portrait=$('#login-avatar');
const last='pocket:last-member',optOut='pocket:forget-member',warm='pocket:workspace';
let app,profiles,loadingProfiles=false;
$('#login-key').innerHTML=icon('key',20);

function showAccount(){
  const who=account.value.trim(),profile=who&&profiles&&Object.hasOwn(profiles,who)?profiles[who]:undefined;
  portrait.innerHTML=who?avatar(who,profile):icon('person',21);
  // The directory only enhances the preview. Login never depends on it.
  if(who&&!profiles&&!loadingProfiles){
    loadingProfiles=true;
    request('members').then(result=>{profiles=result.profiles;if(!login.hidden)showAccount();})
      .catch(()=>{}).finally(()=>{loadingProfiles=false;});
  }
}
function showPassword(show){
  password.type=show?'text':'password';
  reveal.ariaLabel=show?'隐藏密码':'显示密码';
  reveal.ariaPressed=String(show);
  reveal.innerHTML=icon(show?'conceal':'eye',19);
}
function rememberChoice(name){
  try{
    if(remember.checked){
      localStorage.removeItem(optOut);
      if(name)localStorage.setItem(last,name);
    }else{
      localStorage.removeItem(last);
      localStorage.setItem(optOut,'1');
    }
  }catch{}
}
account.oninput=account.onchange=showAccount;
remember.onchange=()=>rememberChoice();
reveal.onclick=()=>showPassword(password.type==='password');

function showLogin(reason=''){
  profiles=null;
  form.reset();showPassword(false);
  keepSignedIn.checked=false;
  try{
    sessionStorage.removeItem(warm);
    remember.checked=!localStorage.getItem(optOut);
    if(remember.checked)account.value=localStorage.getItem(last)||'';
  }catch{}
  showAccount();
  error.textContent=reason;
  launch.hidden=true;login.hidden=false;submit.disabled=false;
}

// Start the board, projects and map resources only for an active session or a login.
function workspace(){
  if(!app){
    const styles=['modules','editor','atlas','control','projects','project-flow','project-sheets'].map(name=>
      new Promise((resolve,reject)=>{
        const sheet=document.createElement('link');
        sheet.rel='stylesheet';sheet.href='/'+name+'.css';sheet.onload=resolve;
        sheet.onerror=()=>reject(Error('页面样式加载失败，请刷新'));
        document.head.append(sheet);
      }));
    app=Promise.all([import('./app.js'),...styles]).then(([entry])=>entry);
    app.catch(()=>{});
  }
  return app;
}
async function open(snapshot){
  password.value='';showPassword(false);
  let entry;
  try{entry=await workspace();}
  catch{
    // A successful login is still valid when a script or stylesheet fails.
    login.hidden=true;launch.hidden=false;
    status.textContent='页面加载中断';
    retry.textContent='重新加载';retry.hidden=false;
    retry.onclick=()=>location.reload();
    return;
  }
  launch.hidden=login.hidden=true;
  entry.enter(snapshot,showLogin);
  try{sessionStorage.setItem(warm,'1');}catch{}
}

form.onsubmit=async event=>{
  event.preventDefault();
  if(submit.disabled)return;
  error.textContent='';submit.disabled=true;submit.textContent='登录中…';
  try{
    const response=request('auth/login','POST',{name:account.value.trim(),password:password.value,keepSignedIn:keepSignedIn.checked});
    workspace();
    const {snapshot}=await response;
    rememberChoice(snapshot.user.name);
    await open(snapshot);
  }catch(err){error.textContent=err.message;password.select();}
  finally{submit.disabled=false;submit.textContent='登录';}
};

// Only a definitive session response should open the password form. A slow
// connection, server restart or temporary gateway error can be retried safely.
let checking=false,finished=false,pendingRetry,failures=0;
async function boot(){
  if(checking||finished)return;
  checking=true;
  clearTimeout(pendingRetry);
  retry.hidden=true;
  const timer=setTimeout(()=>{status.textContent='正在连接服务器…';},900);
  try{
    const probe=request('session');
    try{if(sessionStorage.getItem(warm)==='1')workspace();}catch{}
    const {snapshot}=await probe;
    clearTimeout(timer);
    if(!snapshot)showLogin();
    else await open(snapshot);
    finished=true;
  }catch(err){
    if(err.status===401){finished=true;showLogin();return;}
    const unavailable=!err.status||err.status>=500||err.status===429;
    status.textContent=unavailable?(navigator.onLine?'连接中断，正在重试…':'等待网络连接…'):err.message;
    retry.hidden=false;
    if(unavailable&&navigator.onLine){
      pendingRetry=setTimeout(boot,Math.min(15000,1000*2**Math.min(failures++,4)));
    }
  }finally{
    clearTimeout(timer);
    checking=false;
  }
}
retry.onclick=boot;
window.addEventListener('online',boot);
boot();
