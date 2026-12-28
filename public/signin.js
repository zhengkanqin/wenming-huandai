import {$,icon,avatar} from './ui.js';
import {request} from './request.js';

const login=$('#login'),launch=$('#launch'),form=$('#login-form'),submit=$('#login-btn');
const account=$('#user-name'),password=$('#password'),remember=$('#remember'),reveal=$('#reveal');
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
  const {enter}=await workspace();
  password.value='';showPassword(false);
  launch.hidden=login.hidden=true;
  enter(snapshot,showLogin);
  try{sessionStorage.setItem(warm,'1');}catch{}
}

form.onsubmit=async event=>{
  event.preventDefault();
  if(submit.disabled)return;
  error.textContent='';submit.disabled=true;submit.textContent='登录中…';
  try{
    const response=request('auth/login','POST',{name:account.value.trim(),password:password.value});
    workspace();
    const {snapshot}=await response;
    rememberChoice(snapshot.user.name);
    await open(snapshot);
  }catch(err){error.textContent=err.message;password.select();}
  finally{submit.disabled=false;submit.textContent='登录';}
};

async function boot(){
  let settled=false,timer;
  let warmHint=false;
  try{warmHint=sessionStorage.getItem(warm)==='1';}catch{}
  // A fresh visitor should see the form promptly even if session probing is slow.
  // A returning visitor keeps the warm hint and never flashes the login page.
  if(!warmHint)timer=setTimeout(()=>{if(!settled)showLogin();},900);
  try{
    const session=request('session');
    if(warmHint)workspace();
    const {snapshot}=await session;
    if(snapshot)await open(snapshot);
    else showLogin();
  }catch(err){showLogin(err.message);}
  finally{settled=true;if(timer)clearTimeout(timer);}
}
boot();
