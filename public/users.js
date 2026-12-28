import {$,esc,icon,mast,avatar,field,empty,modal} from './ui.js';

function identityFields(profile={}){
  return field('游戏内 ID','gameId',profile.gameId||'','maxlength="16" pattern="[A-Za-z0-9_]{3,16}" placeholder="留空使用显示名称" autocapitalize="none" autocomplete="off"')+
    field('游戏内 UUID','gameUUID',profile.gameUUID||'','maxlength="36" pattern="[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" placeholder="留空使用匿名头像" autocomplete="off"');
}
const identityData=d=>({gameId:d.gameId.trim(),gameUUID:d.gameUUID.trim().toLowerCase()});

export function passwordForm(ctx,id=ctx.s.user.name){
  const self=id===ctx.s.user.name,min=self?10:6;
  const profile=ctx.s.profiles[id];
  modal('修改密码',
    (self?field('原密码','current','','required maxlength="128" autocomplete="current-password"','password'):
      '<div class="user-identity">'+avatar(id,profile)+'<strong>'+esc(id)+'</strong></div>')+
    field('新密码','next','','required minlength="'+min+'" maxlength="128" placeholder="至少 '+min+' 个字符" autocomplete="new-password"','password')+
    field('确认新密码','again','','required maxlength="128" autocomplete="new-password"','password')+
    (self?'':'<small class="dim">保存后，该用户需要重新登录。</small>'),{
    label:'修改密码',
    onOpen(form){form.elements[self?'current':'next'].focus();},
    save:async d=>{
      if(d.next.trim().length<min)throw Error('新密码至少需要 '+min+' 个字符');
      if(d.next!==d.again)throw Error('两次输入不一致');
      if(self)await ctx.mutate('auth/password','POST',{current:d.current,next:d.next},'密码已更新');
      else await ctx.mutate('control/users/'+encodeURIComponent(id)+'/password','POST',{next:d.next},'已修改 '+id+' 的密码');
    }
  });
}

export function makeUsers(ctx,screen){
  const events=new AbortController();
  let search,list,count,signature='';
  function draw(){
    const {accounts,profiles}=ctx.s;
    const query=search.value.trim().toLowerCase();
    const next=JSON.stringify([query,accounts,profiles]);
    if(signature===next)return;
    signature=next;
    const names=Object.keys(accounts).filter(id=>
      [id,profiles[id]?.name,profiles[id]?.gameId,profiles[id]?.gameUUID,accounts[id]].some(v=>v?.toLowerCase().includes(query)));
    names.sort((a,b)=>Number(b===ctx.s.user.name)-Number(a===ctx.s.user.name)||a.localeCompare(b,'zh-CN',{numeric:true}));
    count.textContent=names.length;
    list.innerHTML=names.map(id=>{
      const profile=profiles[id],display=profile?.name||id;
      return `<li class="user-row" data-user="${esc(id)}">
        <div class="user-identity">${avatar(id,profile)}<div><strong>${esc(display)}</strong>${display===id?'':'<small>'+esc(id)+'</small>'}</div></div>
        <span class="user-title">${esc(accounts[id])}</span>
        <div class="user-actions">
          <button type="button" class="btn small" data-edit-title aria-label="编辑 ${esc(id)} 的用户资料">${icon('edit',15)}<span>编辑用户</span></button>
          <button type="button" class="btn small" data-edit-password aria-label="修改 ${esc(id)} 的密码">${icon('key',15)}<span>修改密码</span></button>
        </div>
      </li>`;
    }).join('')||'<li>'+empty('没有匹配的用户','team')+'</li>';
  }
  function create(){
    modal('新增用户',
      field('账号','name','','required autofocus maxlength="32" pattern="[A-Za-z0-9_]{2,32}" placeholder="2 至 32 位字母、数字或下划线" autocapitalize="none" autocomplete="off"')+
      field('头衔','role','','maxlength="32" placeholder="成员" autocomplete="off"')+
      field('初始密码','password','','required minlength="6" maxlength="128" placeholder="至少 6 个字符" autocomplete="new-password"','password')+identityFields(),
      {label:'创建用户',save:async d=>{
        await ctx.mutate('control/users','POST',{name:d.name.trim(),role:d.role.trim()||'成员',password:d.password,...identityData(d)},'用户已创建');
        if(search.isConnected){search.value='';draw();}
      }});
  }
  function edit(id){
    const {accounts,profiles}=ctx.s,previous=accounts[id],previousGameId=profiles[id]?.gameId||'',previousGameUUID=profiles[id]?.gameUUID||'';
    modal('编辑用户','<div class="user-identity">'+avatar(id,profiles[id])+'<strong>'+esc(id)+'</strong></div>'+
      field('头衔','role',previous,'required maxlength="32" autocomplete="off"')+
      identityFields(profiles[id]),{
      onOpen(form){form.elements.role.select();},
      save:async d=>{
        const {gameId,gameUUID}=identityData(d);
        if(d.role.trim()===previous&&gameId===previousGameId&&gameUUID===previousGameUUID)return;
        await ctx.mutate('control/users/'+encodeURIComponent(id),'PATCH',
          {role:d.role.trim(),previous,gameId,previousGameId,gameUUID,previousGameUUID},'用户资料已更新');
      }
    });
  }
  function mount(){
    screen.innerHTML=`<div class="page-head">${mast('用户管理')}<div class="row">
      <button type="button" class="btn primary" data-new-user>${icon('add',16)}新增用户</button>
    </div></div>
    <section class="panel users-list">
      <header><h2>全部用户 <small></small></h2>
        <label class="center-search">${icon('search',17)}<input type="search" placeholder="搜索用户或游戏 ID" aria-label="搜索用户" autocomplete="off"></label>
      </header>
      <ul class="users-table"></ul>
    </section>`;
    search=$('.users-list input',screen);list=$('.users-table',screen);count=$('.users-list small',screen);
    search.oninput=draw;
    $('[data-new-user]',screen).onclick=create;
    list.addEventListener('click',event=>{
      const button=event.target.closest('[data-edit-title],[data-edit-password]');
      if(!button)return;
      const id=button.closest('[data-user]').dataset.user;
      if(button.hasAttribute('data-edit-password'))passwordForm(ctx,id);
      else edit(id);
    },{signal:events.signal});
    draw();
  }
  return {mount,update:draw,destroy:()=>events.abort()};
}
