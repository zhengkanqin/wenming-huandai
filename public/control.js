import {$,$$,icon,esc,field,mast,toast,errorText,empty,time,confirmAction,modal} from './ui.js';
import {directory,pathKey,shared} from './directory.js';
import {button,tiny,treeView,crumbs,showSpace,showHost,showMapping,logView,canEditMapping} from './control-view.js';
import {editorForms} from './control-forms.js';
import {archiveProject} from './project-forms.js';

function download(name,content){
  const a=document.createElement('a'),url=URL.createObjectURL(new Blob([content],{type:'text/plain;charset=utf-8'}));
  a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),4000);
}
function mappingSummary({created,joined,skipped}){
  const labels={busy:'等待指令回执',restricted:'无并联权限',invalid:'名称或外设无效',full:'超出主机上限'};
  const result=[];
  if(created)result.push('新增 '+created+' 条');
  if(joined)result.push('并联 '+joined+' 路');
  for(const [reason,n] of Object.entries(skipped))if(n)result.push(n+' 条'+labels[reason]);
  return result.join('，')||'没有待映射的信道';
}

export function makeControl(ctx,screen){
  const controller=new AbortController(),signal=controller.signal;
  const opened=new Set([pathKey('public')]),collapsed=new Set(),edit=editorForms(ctx,form);
  let tree,detail,pane,search,layout,top,query='',selected=pathKey(ctx.requestedFolder||'public'),prevTree='',prevDetail='';
  let scope='all';
  const inScope=node=>scope==='all'||Boolean(node.space.projectId)===(scope==='project');
  let dead=false,busy=false,editing=false,changed=false,logOpen=false,logPage=1,logKind='all',logToken=0,logVersion='',logTimer,logTime=0;
  const narrow=matchMedia('(max-width:730px)');
  const chosen=()=>tree.byKey.get(selected);
  const canLeave=()=>!busy&&(!changed||confirm('放弃未保存的修改？'));
  function mount(){
    screen.innerHTML=`<div class="page-head">${mast('管理中心')}<div class="row"></div></div>
      <section class="control-layout">
        <aside class="management-list panel" aria-label="频道目录">
          <div class="manage-search">${icon('search',17)}<input name="filter-search" aria-label="搜索目录" placeholder="搜索频道、主机或信道" autocomplete="off">${tiny('clear-search','清空搜索','close')}</div>
          <header class="tree-toolbar"><div class="segments tree-scope" role="group" aria-label="频道目录"><button type="button" data-admin="all-spaces" aria-pressed="true">全部频道</button><button type="button" data-admin="normal-spaces" aria-pressed="false">普通频道</button><button type="button" data-admin="project-spaces" aria-pressed="false">项目频道</button></div>${tiny('collapse-all','全部收起','shrink')}</header>
          <div class="records folder-tree" data-scroll></div>
        </aside>
        <div class="detail panel" tabindex="-1"></div>
      </section>`;
    [layout,pane,detail,search,top]=['.control-layout','.records','.detail','[name=filter-search]','.page-head .row'].map(s=>$(s,screen));
    top.innerHTML=button('new-space','新建频道','add','','primary');
    screen.addEventListener('click',e=>{
      const b=e.target.closest('button[data-admin]');
      if(!b||b.disabled||busy)return;
      go(b.dataset.admin,b.dataset.val,b).catch(errorText);
    },{signal});
    screen.addEventListener('input',e=>{
      if(e.target===search){filter(e.target.value);return;}
      if(e.target.closest('.control-form'))changed=true;
    },{signal});
    screen.addEventListener('change',e=>{
      const el=e.target;
      if(el.closest('.control-form'))changed=true;
    },{signal});
    screen.addEventListener('keydown',keyboard,{signal});
    narrow.addEventListener('change',()=>{if(narrow.matches&&chosen()?.level>0)layout.classList.add('show-detail');},{signal});
    rebuild();
    const resume=!ctx.requestedFolder&&tree.byKey.has(ctx.recent.current.node);
    if(resume)selected=ctx.recent.current.node;
    if(ctx.requestedFolder&&chosen()?.space.projectId)scope='project';
    reveal(selected);drawTree();drawDetail(true);
    if(ctx.requestedFolder||resume){ctx.recent.set({node:selected});layout.classList.add('show-detail');ctx.requestedFolder=null;$('.tree-row[aria-pressed=true]',pane)?.scrollIntoView({block:'nearest'});}
  }
  function keyboard(e){
    if(e.isComposing||busy)return;
    if(e.key==='Escape'){
      if(search===e.target&&query){e.preventDefault();filter('');return;}
      if(editing){e.preventDefault();back();return;}
      if(narrow.matches&&layout.classList.contains('show-detail'))go('directory').catch(errorText);
      return;
    }
    if(!['ArrowUp','ArrowDown','ArrowRight','ArrowLeft','Home','End','Enter'].includes(e.key))return;
    const rows=$$('.tree-row',pane);
    if(e.target===search){
      if(!['ArrowDown','Enter'].includes(e.key))return;
      e.preventDefault();if(e.key==='Enter'&&rows.length===1)rows[0].click();else rows[0]?.focus();return;
    }
    const current=rows.indexOf(e.target);if(current<0||e.key==='Enter')return;
    const node=tree.byKey.get(e.target.dataset.node);
    if(!node)return;
    e.preventDefault();
    const expanded=query?!collapsed.has(node.key):opened.has(node.key);
    if(e.key==='ArrowRight'&&node.level<2&&!expanded||e.key==='ArrowLeft'&&node.level<2&&expanded){toggle(node);return;}
    if(e.key==='ArrowLeft'){rows.find(r=>r.dataset.node===node.parent)?.focus();return;}
    if(e.key==='ArrowRight'&&tree.byKey.get(rows[current+1]?.dataset.node)?.parent!==node.key)return;
    const n=e.key==='Home'?0:e.key==='End'?rows.length-1:current+(e.key==='ArrowUp'?-1:1);
    rows[n]?.focus();
  }
  function filter(term){
    query=term.trim();collapsed.clear();
    if(search.value!==term)search.value=term;
    drawTree();pane.scrollTop=0;
  }
  function rebuild(){
    tree=directory(ctx.s,ctx.online);
    if(!chosen()){
      const parts=JSON.parse(selected);
      while(parts.length>1&&!chosen()){parts.pop();selected=pathKey(...parts);}
      if(!chosen())selected=tree.roots.find(inScope)?.key||pathKey('');
      prevDetail='';
      // A new channel is independent of the previously selected computer.
      // Keep its form open if that computer or its grant disappears via SSE.
      if(editing!=='new-space')changed=editing=false;
    }
  }
  function toggle(node){
    const set=query?collapsed:opened;
    if(set.has(node.key))set.delete(node.key);else set.add(node.key);
    drawTree();
  }
  function drawTree(){
    $('[data-admin=clear-search]',layout).hidden=!query;
    for(const tab of $$('.tree-scope button',layout))tab.ariaPressed=String(tab.dataset.admin===scope+'-spaces');
    const html=treeView(tree.roots.filter(inScope),query,opened,collapsed,selected);
    if(html===prevTree)return;
    const pos=pane.scrollTop,focused=pane.contains(document.activeElement)?document.activeElement.dataset:null;
    pane.innerHTML=html;prevTree=html;
    if(focused)$$('[data-node]',pane).find(b=>b.dataset.node===focused.node&&b.dataset.admin===focused.admin)?.focus({preventScroll:true});
    pane.scrollTop=pos;
  }
  function reveal(key){
    let n=tree.byKey.get(key);
    while(n){
      if(n.level<2){opened.add(n.key);collapsed.delete(n.key);}
      n=tree.byKey.get(n.parent);
    }
  }
  function switchTo(key,options={}){
    if(dead||busy)return;
    if(!options.saved&&!canLeave())return;
    if(options.resetFilter){query='';search.value='';collapsed.clear();}
    selected=key;ctx.recent.set({node:key});changed=editing=false;prevDetail='';
    if(options.saved)rebuild();
    if(!chosen()){rebuild();if(!chosen())return;}
    if(!inScope(chosen()))scope='all';
    const fold=options.toggle&&(query?!collapsed.has(key):opened.has(key));
    reveal(selected);
    if(fold){opened.delete(key);collapsed.add(key);}
    drawTree();
    if(!$('.tree-row[aria-pressed=true]',pane)&&query)filter('');
    const row=$('.tree-row[aria-pressed=true]',pane);
    if(row&&!narrow.matches)row.scrollIntoView({block:'nearest'});
    layout.classList.add('show-detail');
    logOpen=false;logPage=1;logKind='all';resetLog();drawDetail(true);
  }
  function drawDetail(force=false){
    if(dead||editing||busy)return;
    const node=chosen(),s=ctx.s;
    if(!node){detail.innerHTML=empty('暂无频道');return;}
    const {h,c}=node;
    const text=crumbs(node,tree.byKey)+(node.level===0?showSpace(node,s):node.level===1?showHost(node):showMapping(node,s,c&&ctx.waiting(c.id)));
    if(force||text!==prevDetail){
      if(!force&&changed&&node.level===2&&!c)return;
      const pos=force?0:detail.scrollTop;
      const sameAccess=c&&Boolean($('.logs [data-admin=clear-log]',detail))===c.canShare;
      const oldLog=!force&&sameAccess?$('.logs',detail):null;
      const focus=detail.contains(document.activeElement)?document.activeElement:null;
      detail.innerHTML=text;prevDetail=text;
      if(oldLog&&$('.logs',detail))$('.logs',detail).replaceWith(oldLog);
      if(node.level===2&&!c)edit.mapping(node);
      if(!force&&focus?.dataset.admin)$$('button[data-admin]',detail).find(b=>b.dataset.admin===focus.dataset.admin&&b.dataset.val===focus.dataset.val&&b.dataset.node===focus.dataset.node)?.focus({preventScroll:true});
      if(c&&ctx.waiting(c.id)){const send=$('[data-admin=send]',detail);if(send)send.disabled=true;}
      detail.scrollTop=pos;
    }
    if(h&&$('[data-seen]',detail))$('[data-seen]',detail).textContent=h.seen?'最后在线 '+time(h.seen,true):'暂无上报';
    if(c&&logOpen)loadLog(force);
    else resetLog();
  }
  function resetLog(){
    ++logToken;logVersion='';clearTimeout(logTimer);logTimer=null;
  }
  function loadLog(now=false){
    const node=chosen(),c=node?.c;
    const lines=$('.log-lines',detail);
    if(dead||!c||!lines||editing||!logOpen)return;
    $('.log-panel',detail).hidden=false;
    $('.log-toggle',detail).ariaExpanded='true';
    for(const btn of $$('[data-admin=log-kind]',detail))btn.ariaPressed=String(btn.dataset.val===logKind);
    const version=JSON.stringify([c.id,logKind,logPage,c.version,c.readAt,c.logClearedAt,ctx.s.commands.filter(q=>q.channel===c.id).map(q=>[q.id,q.status,q.delivered])]);
    if(!now&&logVersion===version)return;
    if(!now&&Date.now()-logTime<1000){
      if(!logTimer)logTimer=setTimeout(()=>{logTimer=null;loadLog();},1050-(Date.now()-logTime));
      return;
    }
    clearTimeout(logTimer);logTimer=null;
    const token=++logToken;
    logVersion=version;logTime=Date.now();
    const valid=()=>!dead&&logToken===token&&node.key===selected&&lines.isConnected;
    ctx.api('channels/'+encodeURIComponent(c.id)+'/logs?kind='+logKind+'&page='+logPage).then(result=>{
      if(!valid())return;
      logPage=result.page;
      const nav=$('.log-pages',detail);
      nav.hidden=result.pages<=1;
      $('span',nav).textContent=result.page+' / '+result.pages;
      $('[data-admin=log-prev]',nav).disabled=result.page===1;
      $('[data-admin=log-next]',nav).disabled=result.page===result.pages;
      lines.innerHTML=logView(result.events,c,ctx.s.user.name,ctx.s.gateways);
    }).catch(err=>{if(valid()){logVersion='';lines.textContent=err.message;}});
  }
  function back(){
    if(!canLeave())return;
    editing=changed=false;rebuild();drawTree();drawDetail(true);
  }
  function form(label,fields,save,submit='保存',inline=false){
    if(!inline){
      editing=true;changed=false;resetLog();
      detail.innerHTML=`<div class="detail-title">${tiny('back','返回','left')}<h2>${esc(label)}</h2></div>`;
      detail.scrollTop=0;layout.classList.add('show-detail');
    }
    const slot=inline?$('.inline-mapping',detail):detail;
    slot.insertAdjacentHTML('beforeend',`<form class="control-form">
      <div class="form-fields">${fields}</div>
      <div class="form-error error" role="alert"></div>
      <div class="form-actions">${inline?'':button('back','取消')}<button class="btn primary" type="submit">${esc(submit)}</button></div>
    </form>`);
    const f=$('form',slot);
    f.onsubmit=async e=>{
      e.preventDefault();if(busy)return;
      busy=true;f.ariaBusy='true';
      const data=new FormData(f);
      const failure=$('.form-error',f);failure.textContent='';
      let next;
      try{next=await save(Object.fromEntries(data),data);}
      catch(err){failure.textContent=err.message;return;}
      finally{busy=false;f.ariaBusy='false';}
      if(!dead)switchTo(next||selected,{saved:true,resetFilter:!!next});
    };
    return f;
  }
  function notice(title,what,callback){
    form(title,`<p>${esc(what)}</p>`,callback,'确认');
  }
  async function downloadHost(h){
    const {install}=await ctx.api('control/hosts/'+h.id+'/install');
    if(!dead)download('install-'+install.gateway+'.lua',install.installer);
  }
  function installGuide(h){
    modal('CCT 主机使用介绍',`<ol class="host-guide">
      <li><strong>放置设备</strong><p>将 CCT 电脑紧贴一台或多台 AFN 桥接器，在桥接器上建好信道。推荐使用动力加载器，让服务器持续加载电脑和桥接器所在的区块。</p></li>
      <li><strong>拖入安装脚本</strong><p>下载本机脚本，保留原文件名。在 CCT 电脑中输入 <code>import</code> 并回车，看到 <code>Drop files</code> 提示后，把下载的 <code>.lua</code> 文件拖进游戏窗口。</p></li>
      <li><strong>安装并重启</strong><p>传输完成后，输入 <code>install-</code>，按 <kbd>Tab</kbd> 补全文件名，回车运行。出现 <code>Installed</code> 后输入 <code>reboot</code> 并回车。</p></li>
      <li><strong>映射信道</strong><p>电脑显示 <code>Online</code> 后，回到本页点击「一键映射」。同频道同名信道自动并联，读取首个在线可用的信道，写入时发给所有并联线路。</p></li>
    </ol><p class="host-secret">每台电脑使用独立脚本，含连接凭据，请勿转发。若未上线，请检查服务端是否允许 CCT 通过 HTTP 访问文明环带。</p>`,
      {label:'下载脚本',save:()=>downloadHost(h)});
  }
  async function go(act,id,b){
    const n=chosen(),{h,c,space:a}=n||{};
    switch(act){
      case 'all-spaces':case 'normal-spaces':case 'project-spaces':{
        if(!canLeave())return;
        scope=act.split('-')[0];
        const next=chosen()&&inScope(chosen())?chosen():tree.roots.find(inScope);
        query='';search.value='';collapsed.clear();editing=changed=false;
        if(next)switchTo(next.key,{saved:true});
        else{selected=pathKey('');prevDetail='';resetLog();drawTree();drawDetail(true);}
        if(narrow.matches)layout.classList.remove('show-detail');
        pane.scrollTop=0;
        break;
      }
      case 'clear-search':filter('');search.focus();break;
      case 'collapse-all':opened.clear();if(query)filter('');else drawTree();break;
      case 'tree-toggle':toggle(tree.byKey.get(b.dataset.node));break;
      case 'tree-space':case 'tree-host':
        if(narrow.matches)toggle(tree.byKey.get(b.dataset.node));
        else switchTo(b.dataset.node,{toggle:true});
        break;
      case 'tree-channel':case 'jump':switchTo(b.dataset.node);break;
      case 'directory':
        if(!canLeave())return;
        if(editing||changed){editing=changed=false;drawDetail(true);}
        ctx.recent.set({node:null});layout.classList.remove('show-detail');
        $('.tree-row[aria-pressed=true]',pane)?.scrollIntoView({block:'nearest'});break;
      case 'back':back();break;
      case 'new-host':edit.newHost(a);break;
      case 'rename':form('修改主机名称',field('主机名称','name',h.name,'required maxlength="64"'),async d=>{await ctx.mutate('control/hosts/'+h.id,'PATCH',d,'名称已更新');});break;
      case 'install-guide':installGuide(h);break;
      case 'install':{
        b.disabled=true;
        try{await downloadHost(h);}finally{b.disabled=false;}
        break;
      }
      case 'map-all':{
        if(!n.canMap||!n.pending)return;
        busy=true;b.disabled=true;b.setAttribute('aria-busy','true');
        try{
          const result=await ctx.mutate('control/hosts/'+h.id+'/map-all','POST',{spaceId:n.sid});
          if(!dead)toast(mappingSummary(result));
        }finally{
          busy=false;b.disabled=false;b.removeAttribute('aria-busy');update();
        }
        break;
      }
      case 'revoke':notice('作废主机',h.name+' 将从目录移除，旧脚本将失效。没有备用信道的关联模块将锁定。',async()=>{
        await ctx.mutate('control/hosts/'+h.id,'DELETE',{},'主机已移除');
        return n.parent;
      });break;
      case 'quick-mapping':{
        const leaf=tree.byKey.get(b.dataset.node);
        if(leaf?.parent===n.key&&canEditMapping(leaf))edit.mapping(leaf,{returnToHost:true});
        break;
      }
      case 'host-mapping':case 'edit-mapping':edit.mapping(n);break;
      case 'delete-mapping':notice('移除映射',c.routes?.length>1?'从「'+c.name+'」移除 '+h.name+' 的 '+n.binding+'，保留其他线路。':'移除「'+c.name+'」后，使用该信道的模块将锁定。',async()=>{
        await ctx.mutate('channels/'+encodeURIComponent(c.id),'DELETE',{version:c.version,routeId:n.route?.id},'映射已移除');return n.parent;
      });break;
      case 'send':if(!ctx.waiting(c.id))edit.send(c);break;
      case 'toggle-log':
        logOpen=!logOpen;b.ariaExpanded=String(logOpen);
        $('.log-panel',detail).hidden=!logOpen;
        if(logOpen)loadLog(true);else resetLog();break;
      case 'log-prev':case 'log-next':
        logPage=Math.max(1,Math.min(5,logPage+(act==='log-prev'?-1:1)));loadLog(true);break;
      case 'clear-log':
        confirmAction('清空读写日志','清空「'+c.name+'」的全部读写记录？','清空',async()=>{
          await ctx.mutate('channels/'+encodeURIComponent(c.id)+'/logs','DELETE',{},'日志已清空');
          if(chosen()?.c?.id===c.id){logPage=1;loadLog(true);}
        },true);break;
      case 'log-kind':logKind=id;logPage=1;loadLog(true);break;
      case 'refresh-log':loadLog(true);break;
      case 'refresh-channel':if(!c.refreshRequestedAt)await ctx.refreshChannel(c.id);break;
      case 'cancel-command':await ctx.mutate('commands/'+id,'DELETE',{},'已撤回');break;
      case 'new-space':
        if(canLeave()){edit.editSpace(null);editing='new-space';}
        break;
      case 'edit-space':edit.editSpace(a);break;
      case 'archive-project':{
        const project=ctx.s.projects.find(p=>p.id===a.projectId);
        if(!project||!a.canManage||!canLeave())return;
        archiveProject(ctx,project,async()=>{
          await ctx.refresh();toast('项目已归档');
          if(!dead&&narrow.matches)layout.classList.remove('show-detail');
        });
        break;
      }
      case 'drop-space':{
        if(!canLeave())return;
        const path='control/channels/'+encodeURIComponent(a.id);
        const plan=await ctx.api(path+'/removal');
        if(dead||chosen()?.space?.id!==a.id)return;
        const counts=[plan.modules&&plan.modules+' 个模块',plan.mappings&&plan.mappings+' 条映射',
          plan.hosts&&plan.hosts+' 台专属主机'].filter(Boolean).join('、');
        confirmAction('删除频道','永久删除「'+plan.name+'」'+(counts?'及其 '+counts:'')+'？此操作无法撤销。','删除频道',async()=>{
          await ctx.mutate(path,'DELETE',{revision:plan.revision},'频道已删除');
          if(!dead&&narrow.matches)layout.classList.remove('show-detail');
        },true);
        break;
      }
      case 'goto':if(a.id!==shared)ctx.go(a.projectId?'projects/'+a.projectId:'channel/'+id);break;
      case 'grant':edit.grant(n);break;
      case 'ungrant':await ctx.mutate('control/subscriptions/'+id,'DELETE',{},'授权已移除');break;
    }
  }
  function update(){
    if(dead||busy)return;
    const key=selected;
    rebuild();drawTree();
    if(key!==selected)ctx.recent.set({node:selected});
    if(key!==selected||(!editing&&!changed))drawDetail(key!==selected);
  }
  return {mount,update,dirty:()=>changed||busy,destroy(){dead=true;resetLog();controller.abort();}};
}
