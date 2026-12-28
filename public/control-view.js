import {esc,icon,avatar,statusNames,time,tag,empty} from './ui.js';
import {pixel} from './pixels.js';
import {searchTree,sideName,shared,explain,pathKey,signalState} from './directory.js';
import {permissionOptions} from './control-forms.js';
export const button=(name,label,pic='',id='',cls='')=>`<button data-admin="${name}" data-val="${esc(id)}" type="button" class="btn ${cls}">${pic?icon(pic,16):''}${esc(label)}</button>`;
export const tiny=(name,label,pic,id='',cls='')=>`<button data-admin="${name}" data-val="${esc(id)}" type="button" title="${esc(label)}" aria-label="${esc(label)}" class="icon-btn ${cls}">${icon(pic,16)}</button>`;
const led=on=>`<span class="net-status ${on?'up':''}"><i class="bead"></i>${on?'在线':'离线'}</span>`;
const face=`<svg class="cc" viewBox="0 0 66 53" shape-rendering="crispEdges" aria-hidden="true">
 <path fill="#404b50" d="M3 1h56v3h4v4h2v41H5v-3H1V5h2z"/><path fill="#74848a" d="M3 4h54v3h4v3h2v37H7v-4H3z"/>
 <path fill="#bbc5bf" d="M3 3h54v40H3z"/><path fill="#e1e6dd" d="M3 3h53v2H5v36H3z"/>
 <path fill="#556566" d="M7 7h46v29H7zM55 39h2v4H5v-2h50z"/><path fill="#203335" d="M9 10h42v24H9z"/>
 <path fill="#87dc99" d="M13 14h3v2h3v2h3v3h-3v2h-3v2h-3v-3h3v-2h2v-1h-2v-2h-3zm11 9h10v2H24z"/>
 <path fill="#81948c" d="M9 38h15v2H9zM47 38h6v2h-6z"/><path class="cc-led" fill="#67ba6d" d="M48 38h4v2h-4z"/>
</svg>`;

const entry=(act,node,attrs,content)=>`<button type="button" data-admin="${act}" data-node="${esc(node.key)}" data-val="${esc(node.c?.id||node.binding||node.hid||node.sid)}" ${attrs}>${content}</button>`;
const value=(v,u='')=>v==null?'—':(v===true?'开':v===false?'关':v===''?'空文本':String(v))+(u?' '+u:'');
const visibleValue=c=>value(c.present?c.value:null,c.unit);
const computerName=h=>h.virtual?'本地模拟':h.computer==null?(h.seen?'CCT 电脑':'未连接'):'CCT #'+h.computer;
const lamp=s=>`<i class="signal-lamp ${s.kind}" title="${esc(s.label)}" aria-label="${esc(s.label)}" style="--intensity:${(s.power||0)/15}"></i>`;
const signalNote=l=>l.c?(l.state.kind==='off'?l.state.label:l.c.routes?.length>1?l.route.id===l.c.activeRouteId?'取值':'并联':l.alias?'共享':''):'待映射';
const title=(name,end='',status='')=>`<header class="detail-title"><h2>${esc(name)}</h2>${status}<span class="grow"></span>${end}</header>`;
const subhead=(label,action='',count=null)=>`<header class="detail-sub"><h3>${esc(label)}${count!=null?'<small>'+count+'</small>':''}</h3>${action}</header>`;
const metric=(name,n,color='')=>`<div class="metric ${color}"><span>${esc(name)}</span><strong>${esc(n)}</strong></div>`;
const note=(label,text)=>`<div class="note-line"><span>${esc(label)}</span><b>${esc(text)}</b></div>`;
export function treeView(roots,query,open,collapsed,selected){
  const filtered=searchTree(roots,query);
  const show=node=>query.trim()?!collapsed.has(node.key):open.has(node.key);
  function branch(node){
    const isPC=!!node.h,expanded=show(node),picked=node.key===selected;
    const label=isPC?node.h.name:node.space.name;
    const glyph=isPC?pixel('computer',20):pixel(node.space.projectId?'projects':'radio',23);
    const end=isPC?led(node.online):`<span class="tree-count" title="主机数量">${node.hosts.length}</span>`;
    const toggle=entry('tree-toggle',node,`class="tree-caret" aria-expanded="${expanded}" aria-label="${expanded?'收起':'展开'}${esc(label)}"`,icon('right',14));
    const main=entry(isPC?'tree-host':'tree-space',node,`class="tree-row" aria-expanded="${expanded}" aria-pressed="${picked}" title="${esc(label)}"`,glyph+
      `<b class="ellip">${esc(label)}</b>${end}`);
    let body='';
    if(expanded){
      const children=isPC?node.signals.map(leaf).join(''):node.hosts.map(branch).join('');
      body=`<div class="tree-children">${children||'<p class="tree-empty">'+(isPC?'暂无信道':'暂无主机')+'</p>'}</div>`;
    }
    const details=entry('jump',node,`class="tree-detail" aria-label="查看${esc(label)}详情"`,icon('right',16));
    return `<div class="branch level-${node.level}"><div class="tree-line${picked?' selected':''}">${toggle}${main}${details}</div>${body}</div>`;
  }
  function leaf(l){
    const label=l.c?.name||(l.repeated?l.binding+' / '+sideName(l.side):l.binding),detail=signalNote(l);
    const tip=[label,l.c?l.binding:'',sideName(l.side),l.state.label].filter(Boolean).join(' / ');
    return entry('tree-channel',l,`class="tree-row tree-leaf ${l.c?'':'unmapped'}" aria-pressed="${l.key===selected}" title="${esc(tip)}"`,
      lamp(l.state)+`<span class="ellip">${esc(label)}</span>${detail?'<small class="ellip">'+esc(detail)+'</small>':''}`);
  }
  return filtered.map(branch).join('')||empty('没有匹配的内容','search');
}

export function crumbs(node,all){
  const links=[];
  let parent=all.get(node.parent);
  while(parent){
    const label=parent.h?parent.h.name:parent.space.name;
    links.unshift(entry('jump',parent,`class="crumb ellip" title="${esc(label)}"`,esc(label))+icon('right',13));
    parent=all.get(parent.parent);
  }
  const ctl=tiny('directory','频道目录','left','','back-tree');
  return `<div class="breadcrumbs">${ctl}${links.join('')}<span>${node.level===0?'频道概览':node.level===1?'主机详情':'信道详情'}</span></div>`;
}

function sharing(n,s){
  const {space:a,c}=n;
  if(!c&&n.sid===shared)return '';
  const target=c||a,manage=target.canShare;
  if((c?c.spaceId:a.id)==='public'){
    return '<section class="sharing">'+subhead(c?'信道权限':'订阅与权限','')+
      note('全体成员','可编辑')+(c?note('信道写入',c.access==='read'?'只读':'全体成员'):'')+'</section>';
  }
  // Older databases include a null public subscriber and an owner row.
  // Both are inherited access, never individual, removable exceptions.
  const active=s.controlPlane.subscriptions.filter(t=>typeof t.user==='string'&&t.user&&t.user!=='admin'&&
    t.user!==target.owner&&t.status==='active'&&(c?t.channelId:t.spaceId)===target.id);
  const current=active.find(t=>t.user===s.user.name);
  const member=t=>{
    const level=permissionOptions(c,t.permission);
    const choose=tag(level[t.permission])+(manage?tiny('ungrant','移除授权','close',t.id,'danger-link'):'');
    const profile=s.profiles?.[t.user]||{};
    return `<div class="grant">${avatar(profile.name||t.user,profile)}<b class="ellip">${esc(profile.name||t.user)}</b><small class="ellip">${esc(s.accounts[t.user])}</small>${choose}</div>`;
  };
  if(!manage&&!current&&c)return '';
  const add=manage?button('grant',c?'管理授权':'分享频道','add','','small'):'';
  let info='';
  if(!c){
    if(a.projectId)info=note('项目负责人',a.owner)+note('首页可见','全服');
    else if(a.visibility==='public')info=note('订阅范围','全体成员');
    else if(a.owner)info=note('频道所有者',a.owner);
  }else if(c.access==='read')info=note('访问范围','只读');
  else if(c.access==='selected')info=note('允许写入',c.writers?.length?c.writers.join('、')+' 与授权成员':'编辑者与授权成员');
  else info=note('允许写入',s.controlPlane.channels.find(k=>k.id===c.spaceId)?.visibility==='public'?'频道成员':'编辑者与授权成员');
  return `<section class="sharing">${subhead(c?'信道权限':'订阅与权限',add)}
    ${info}${(manage?active:current?[current]:[]).map(member).join('')}</section>`;
}
export function showSpace(node,s){
  const a=node.space,sharedOnly=node.sid===shared,manage=!a.projectId&&a.canManage&&(a.id==='public'||a.id.startsWith('space-')||s.user.superuser&&!a.id.startsWith('private-'));
  const action=sharedOnly?'':(manage?tiny('edit-space','编辑频道','edit'):'')+button('goto',a.projectId?'项目首页':'进入频道','arrow',a.id,'small');
  const role=sharedOnly?'单独授权':a.projectId?'项目频道':a.visibility==='public'?'公开':'私有';
  const hosts=node.hosts,up=hosts.filter(pc=>pc.online).length;
  const canHost=!sharedOnly&&a.canAddHost;
  const hostRow=pc=>{
    const h=pc.h,sub=h.name==='电脑 #'+h.computer?(h.hostClassName||(h.owner?h.owner+' 主机类':'公共主机类')):computerName(h);
    const badges=`<span class="host-numbers">${pc.mapped} 条信道${pc.pending?'<small>'+pc.pending+' 待映射</small>':''}</span>`;
    return entry('jump',pc,`class="host-row ${pc.online?'online':''}"`,face+
      `<span class="host-name"><b class="ellip">${esc(h.name)}</b><small>${esc(sub)}</small></span>${badges}${led(pc.online)}${icon('right',16)}`);
  };
  const emptyHosts=`<div class="no-hosts">${pixel('computer',46)}<p>暂无主机</p></div>`;
  const name=a.projectId?s.projects.find(p=>p.id===a.projectId)?.name||a.name:a.name;
  return title(name,action,sharedOnly?'':tag(role,a.visibility==='public'?'on':''))+
    `<section class="metrics">${metric('在线主机',up+' / '+hosts.length,'good')}${metric('已映射',node.mapped)}${metric('激活中',node.active,'good')}${metric('待映射',node.pending,'amber')}</section>
    ${subhead('CCT 主机',canHost?button('new-host','新建主机','add','','small'):'',hosts.length)}
    <div class="hosts">${hosts.map(hostRow).join('')||emptyHosts}</div>
    ${sharing(node,s)}
    ${a.projectId&&a.canManage?button('archive-project','归档项目','archive','','link remove-route'):
      manage&&a.id.startsWith('space-')?button('drop-space','删除频道','trash','','link danger-link remove-route'):''}`;
}
export const canEditMapping=({c,h})=>c?.canConfigure&&(!h.revoked||c.canRoute);
export function showHost(pc){
  const h=pc.h;
  const groups=new Map();
  for(const leaf of pc.signals){
    if(!groups.has(leaf.side))groups.set(leaf.side,[]);
    groups.get(leaf.side).push(leaf);
  }
  const row=l=>{
    const subtitle=l.c&&l.c.name!==l.binding?l.binding:'';
    const val=!l.c?'待映射':l.state.kind==='off'?l.state.label:l.c.routes&&l.route.id!==l.c.activeRouteId?'并联备用':visibleValue(l.c);
    const pencil=canEditMapping(l)?entry('quick-mapping',l,
      `class="icon-btn quick-mapping" title="编辑映射" aria-label="编辑映射 ${esc(l.c.name)}"`,icon('edit',16)):'';
    const detail=entry('jump',l,`class="terminal ${l.c?'':'unmapped'}"`,lamp(l.state)+
      `<span class="terminal-name"><b class="ellip">${esc(l.c?.name||l.binding)}</b>${subtitle?'<small class="ellip">'+esc(subtitle)+'</small>':''}</span>
        <span class="ellip device-value" title="${esc(val)}">${esc(val)}</span>${icon(l.c?'right':'add',15)}`);
    return '<div class="terminal-row">'+detail+pencil+'</div>';
  };
  const devices=Array.from(groups,([side,signals])=>`<section class="device">
    <h4>${pixel('signal',18)}${esc(sideName(side))}<small>${signals.length}</small></h4>
    ${signals.map(row).join('')}</section>`).join('');
  const manage=h.canManage&&!h.revoked;
  const install=manage&&!h.virtual?`<span class="host-install">
    ${button('install-guide','使用介绍','','','link small')}${button('install','安装脚本','download','','small')}
  </span>`:'';
  const mapping=pc.canMap?`<div class="host-mappings">
    ${button('host-mapping','新增映射','add','','small')}
    <button type="button" data-admin="map-all" class="btn primary small" ${pc.pending?'':'disabled'}>
      ${icon('bind',16)}一键映射${pc.pending?`<span>${pc.pending}</span>`:''}
    </button>
  </div>`:'';
  return title(h.name,manage?tiny('rename','主机改名','edit')+tiny('revoke','作废主机','trash','','danger-link'):'',led(pc.online))+
    `<div class="machine ${pc.online?'online':''}">${face}
     <div><strong>${computerName(h)}</strong><small>${esc(h.hostClassName||(h.owner?h.owner+' 主机类':'公共主机类'))}</small>
     <small data-seen></small></div>
     ${install}</div>
     ${subhead('桥接器信道',mapping,pc.signals.length)}
     <div class="device-tree">${devices||empty('暂未发现信道','channels')}</div>`;
}

export function showMapping(node,s,waiting){
  const {c,h,state}=node;
  const origin=node.alias?s.controlPlane.channels.find(a=>a.id===c.spaceId):null;
  const target=origin?`<div class="source-note">${icon('bind',15)}${esc(origin.name)}</div>`:'';
  const route=`<div class="channel-route">${pixel('signal',21)}<strong>${esc(node.binding)}</strong>${tag(sideName(node.side))}${target}</div>`;
  const flag=`<span class="state-label ${state.kind}">${lamp(state)}${esc(state.label)}</span>`;
  if(!c)return title(node.binding,tag(sideName(node.side)),flag)+'<div class="inline-mapping"></div>';
  const available=c.routes?!c.error&&c.enabled:state.kind!=='off';
  const parallel=c.routes?.length>1;
  const hosts=parallel?new Map(s.gateways.map(h=>[h.id,h])):null;
  const members=parallel?'<section class="fan-routes"><h4>并联映射 <small>'+c.routes.length+' 路</small></h4>'+
    c.routes.map((r,i)=>{
      const host=hosts.get(r.gateway),online=host?.seen>s.now-20000;
      const status=signalState({...r,enabled:c.enabled},host,online,r.detected);
      const reading=available&&c.activeRouteId===r.id;
      const target={key:pathKey(node.sid,r.gateway,r.id),c};
      return entry('jump',target,'class="fan-endpoint" aria-current="'+(node.route?.id===r.id)+'"',
        '<small>'+(i+1)+'</small>'+lamp(status)+'<b class="ellip">'+esc(host?.name||r.gateway)+'</b><span class="ellip">'+
        esc(r.binding)+'　'+esc(sideName(r.side))+'</span><em class="'+(reading?'primary-source':'')+'">'+
        esc(reading?'正在取值':status.kind==='off'?status.label:'备用')+'</em>');
    }).join('')+'</section>':'';
  const actions=(c.readMode==='demand'&&c.enabled&&(!h.revoked||c.routes)?button('refresh-channel',c.refreshRequestedAt?'等待刷新':'刷新','refresh','','small'):'')+
    (c.canWrite&&available?button('send',waiting?'等待回执':parallel?'全部发送':'发送','send','','small primary'):'')+
    (canEditMapping(node)?button('edit-mapping','编辑','edit','','small'):'');
  const strength=Array.from({length:15},(_,i)=>`<i class="${available&&i<c.strength?'high':''}"></i>`).join('');
  const mappingLabels={none:'无',stock:'存量',map:'地图',array:'数组',dialogue:'对话',logistics:'物流'};
  const mappingNote=`<div class="mapping-meta"><span>${esc(mappingLabels[c.mappingType||'none']||'无')}</span><span>${esc(c.readMode==='demand'?'按需读取':'持续读取')}</span>${c.remark?`<small>${esc(c.remark)}</small>`:''}</div>`;
  const valueAt=c.readMode==='demand'?c.readCompletedAt:c.readAt||c.updatedAt;
  const reading=`<section class="readings"><div class="reading-value">
      <span>${!available||c.readMode==='demand'?'上次信道值':'信道值'}</span><strong class="live-value">${esc(visibleValue(c))}</strong>
      <small>${valueAt?time(valueAt,true):''}</small>${mappingNote}</div>
      <div class="reading-power"><span>激活强度</span><div class="power">${strength}<strong>${!available?'—':c.strength}</strong></div></div></section>`;
  const logs=`<section class="logs">
    <button type="button" class="log-toggle" data-admin="toggle-log" aria-expanded="false">${icon('right',16)}读写日志</button>
    <div class="log-panel" hidden>
      <div class="row wrap log-tools"><div class="segments">${Object.entries({all:'全部',read:'读取',write:'写入'}).map(([v,k])=>`<button type="button" data-admin="log-kind" data-val="${v}">${k}</button>`).join('')}</div>
        <span class="grow"></span>${tiny('refresh-log','刷新日志','refresh')}${c.canShare?tiny('clear-log','清空日志','trash','','danger-link'):''}</div>
      <div class="log-lines" aria-live="polite"></div>
      <div class="log-pages" hidden>${tiny('log-prev','上一页','left')}<span></span>${tiny('log-next','下一页','right')}</div>
    </div></section>`;
  return title(c.name,actions,flag)+route+reading+members+sharing(node,s)+logs+
    (c.canRoute?button('delete-mapping',parallel?'移除此路':'移除映射','trash','','link danger-link remove-route'):'');
}

export function logView(data,c,user,gateways=[]){
  const hostName=id=>gateways.find(h=>h.id===id)?.name||'已移除主机';
  if(!data.length)return '<div class="log-empty">暂无记录</div>';
  const line=r=>{
    const write=r.kind==='write',failed=r.error||['unknown','cancelled','failed','expired'].includes(r.status);
    const actor=write?r.actor:'CCT';
    const label=write?({write:'写入',pulse:'脉冲',signal:'信号'})[r.operation]:'读取';
    const result=write?statusNames[r.status]:r.error?'读取失败':r.active?'已激活':'未激活';
    const cancel=write&&r.status==='pending'&&!r.attempts&&(r.actor===user||c.canEdit)?tiny('cancel-command','撤回','undo',r.id):'';
    const body=[];
    if(!write&&!r.error||write&&r.operation==='write')body.push(value(r.value,c.unit));
    if(r.strength!=null)body.push('强度 '+r.strength);
    if(r.ticks!=null)body.push(r.ticks+' 刻');
    if(r.source)body.push(hostName(r.source.gateway)+' / '+r.source.binding);
    if(r.targets){
      body.push('已送达 '+r.targets.filter(d=>d.status==='acked').length+' / '+r.targets.length);
      for(const d of r.targets)if(d.status!=='acked')body.push(hostName(d.gateway)+' / '+d.binding+'　'+(explain(d.error)||statusNames[d.status]));
    }else if(r.error)body.push(explain(r.error));
    return `<div class="log-row">
      <span class="log-kind ${write?'written':''}">${label}</span>
      <div class="log-body"><div class="log-top"><b>${esc(actor)}</b><time>${time(r.at,true)}</time></div>
        <div class="log-data">${esc(body.join('　'))}</div></div>
      <div class="log-result ${failed?'bad-text':write&&r.status==='acked'?'ok':''}">${esc(result)}${cancel}</div></div>`;
  };
  return data.map(line).join('');
}
