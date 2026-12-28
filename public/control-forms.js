import {$,$$,esc,avatar,field,select,checkbox,dimensions,signalTypes,area} from './ui.js';
import {pathKey,sideName} from './directory.js';

const pair=(a,b)=>`<div class="two">${a}${b}</div>`;
const perms=(signal,writable)=>signal?{view:'仅查看',...(writable?{write:'可读写'}:{}),edit:'可编辑映射'}:{view:'查看',edit:'编辑'};
export const permissionOptions=(c,permission)=>perms(!!c,c?.access!=='read'||permission==='write');

export function editorForms(ctx,form){
  const admin=()=>ctx.s.user.superuser;
  const members=()=>Object.keys(ctx.s.accounts);
  const spaces=()=>[...ctx.s.controlPlane.channels,...(ctx.s.controlPlane.projectChannels||[])];
  function newHost(a){
    form('新建 CCT 主机',
      field('所属频道','target',a.name,'disabled')+field('主机名称','name','','required maxlength="64" autocomplete="off"'),
      async d=>{
        const result=await ctx.mutate('control/hosts','POST',{name:d.name,spaceId:a.id},'已建立主机');
        return pathKey(a.id,result.host.id);
      },'新建');
  }
  function editSpace(a){
    const fixed=a&&(a.id==='public'||a.id.startsWith('private-'));
    const owners=Object.fromEntries(members().map(k=>[k,ctx.s.profiles[k]?.name&&ctx.s.profiles[k].name!==k?ctx.s.profiles[k].name+' ('+k+')':k]));
    form(a?'编辑频道':'新建频道',field('频道名称','name',a?.name,'required maxlength="64"')+
      (a||!admin()?'':select('所属用户','owner',owners,ctx.s.user.name)+
        select('主机类','group',{new:'新建独立主机类',default:'使用该用户的默认主机类'},'new'))+
      (fixed?'':select('范围','visibility',{public:'公开',private:'私有'},a?.visibility||'private')),
      async d=>{
        if(d.group==='default')d.ownerClassId='private-'+d.owner.toLowerCase();
        delete d.group;
        const res=await ctx.mutate('control/channels'+(a?'/'+a.id:''),a?'PATCH':'POST',d,'频道已保存');
        return pathKey(res.channel.id);
      });
  }
  function mapping(node,{returnToHost=false}={}){
    const {c,h,sid,space}=node;
    const raw=!c&&node.level===2,route=!c||c.canRoute,main=!c||c.canEdit;
    const physical=node.route||c;
    const source=c?spaces().find(a=>a.id===c.spaceId):space;
    const canList=route&&source?.visibility==='public'&&source.id!=='public';
    const candidates=new Map((route&&!c?.routes?ctx.s.channels:[]).filter(other=>
      other.canRoute&&other.spaceId===source?.id&&other.id!==c?.id).map(other=>[other.name,other]));
    const unbound=new Map((route&&!c?.routes?ctx.s.controlPlane.unbound||[]:[]).filter(other=>
      other.spaceId===source?.id&&other.id!==c?.id).map(other=>[other.name,other]));
    const routeMode=c?.routes?(c.routes.length>1?'<div class="route-summary">并联 '+c.routes.length+' 路，共用配置</div>':''):
      candidates.size?select('映射方式','routeTarget',{'':'独立映射',...Object.fromEntries(
        Array.from(candidates,([name,r])=>[r.id,'并联　'+name]))},'')+'<p class="route-summary" hidden></p>':
        unbound.size?'<p class="route-summary" hidden></p>':'';
    const access={read:'只读',members:source?.visibility==='public'?'成员可写':'编辑者可写'};
    if(canList||source?.id!=='public'&&c?.access==='selected')access.selected='指定成员可写';
    const writers=canList?'<div class="writers">'+members().filter(k=>k!=='admin').map(k=>'<label class="writer-tile"><input type="checkbox" name="writer-'+esc(k)+'" '+(c?.writers?.includes(k)?'checked':'')+'>'+avatar(k,ctx.s.profiles[k])+'<span>'+esc(ctx.s.profiles[k].name)+'</span></label>').join('')+'</div>':'';
    const hint='<p class="mapping-source"><span>主机 <b>'+esc(h.name)+'</b></span><span>外设 <b>'+esc(sideName(physical?.side??node.side))+'</b></span></p>';
    const name=field('显示名称','name',c?.name||node.binding||'','required maxlength="40" autocomplete="off"');
    const binding=route&&!raw?field('桥接器信道名','binding',physical?.binding,'required maxlength="16" autocomplete="off"'):'';
    const mappingTypes={none:'无',stock:'存量',map:'地图',array:'数组',dialogue:'对话',logistics:'物流'};
    const kind=select('映射类型','mappingType',mappingTypes,c?.mappingType||'none');
    const policy=select('读取策略','readMode',{live:'持续读取',demand:'按需读取'},c?.readMode||'live');
    let join,draft,unlinked=c?.name||node.binding||'';
    const fields=(raw?'':hint)+(binding?pair(name,binding):name)+routeMode+
      (main?pair(kind,policy)+
        '<div class="mapping-options">'+(route?select('访问','access',access,Object.hasOwn(access,c?.access)?c.access:'members'):'')+
        select('维度','dimension',dimensions,c?.dimension)+'</div>'+writers:'')+
      area('备注','remark',c?.remark||'',240)+
      (main?checkbox('启用映射','enabled',c?.enabled!==false):'');
    const f=form(raw?'完成映射':c?'编辑映射':'新增信道映射',fields,async (d,data)=>{
      const payload={name:d.name,remark:d.remark,version:c?.version};
      if(c?.routes)payload.routeId=physical.id;
      if(route&&!c?.routes)payload.routing=join?'parallel':'single';
      if(join)Object.assign(payload,{joinId:join.id,joinVersion:join.version});
      if(main){
        Object.assign(payload,{enabled:data.has('enabled'),mappingType:d.mappingType,readMode:d.readMode});
        if(d.mappingType==='map')payload.dimension=d.dimension;
        if(route){
          payload.access=d.access;
          if(canList&&d.access==='selected')payload.writers=members().filter(k=>data.has('writer-'+k));
          if(!c)Object.assign(payload,{gateway:h.id,side:raw?node.side:'',spaceId:sid});
          payload.binding=raw?node.binding:d.binding;
        }
      }
      const result=await ctx.mutate('channels'+(c?'/'+encodeURIComponent(c.id):''),c?'PATCH':'POST',payload,'映射已保存');
      const mapped=result.channel;
      const matched=mapped.routes?.find(r=>r.gateway===h.id&&r.binding===(payload.binding??physical?.binding)&&
        r.side===(physical?.side??(raw?node.side:'')));
      return returnToHost?null:pathKey(sid,h.id,matched?.id||mapped.id);
    },raw?'完成映射':'保存',raw);
    if(!main)return;
    const e=f.elements;
    const controls=Array.from(e).filter(x=>x.name&&!['name','binding','routeTarget'].includes(x.name));
    const policyValue=input=>input.type==='checkbox'?input.checked:input.value;
    const setControl=(input,v)=>{if(input.type==='checkbox')input.checked=!!v;else input.value=v??'';};
    const inherit=()=>{
      const key=e.name.value.trim();
      const next=candidates.get(key)||unbound.get(key);
      const line=$('.route-summary',f);
      if(next&&!join)draft=new Map(controls.map(input=>[input,policyValue(input)]));
      if(e.routeTarget)e.routeTarget.value=candidates.get(key)?.id||'';
      for(const input of controls){
        if(next){
          const key=input.name;
          setControl(input,key.startsWith('writer-')?next.writers?.includes(key.slice(7)):key==='readMode'?next.readMode||'live':next[key]);
        }else if(join)setControl(input,draft.get(input));
        input.disabled=!!next;
      }
      join=next;line.hidden=!join;
      if(join)line.textContent=unbound.has(key)?'重新绑定同名映射，保留原配置和权限':'取首个在线信道，发送至全部 '+((join.routes?.length||1)+1)+' 路'+(c?'。合并后沿用目标权限和日志':'');
    };
    const refresh=()=>{
      const map=e.mappingType.value==='map';
      const dialogue=e.mappingType.value==='dialogue';
      e.dimension.parentElement.hidden=!map;
      $('.mapping-options',f).hidden=!map&&!route;
      if(writers)$('.writers',f).hidden=e.access.value!=='selected';
      if(dialogue){e.readMode.value='live';e.readMode.disabled=true;e.readMode.title='对话映射始终持续读取';}
      else{e.readMode.disabled=!!join;e.readMode.title=e.readMode.value==='live'?'每轮同步更新信道值':'在信道详情点击刷新获取最新值';}
    };
    if(e.routeTarget||unbound.size){
      if(e.routeTarget)e.routeTarget.onchange=()=>{
        const target=Array.from(candidates.values()).find(row=>row.id===e.routeTarget.value);
        e.name.value=target?.name||(candidates.has(unlinked.trim())?'':unlinked);
        inherit();refresh();
      };
      e.name.oninput=()=>{
        if(!candidates.has(e.name.value.trim()))unlinked=e.name.value;
        inherit();refresh();
      };
      inherit();
    }
    f.addEventListener('change',refresh);refresh();
  }
  function grant(node){
    const {space:a,c}=node,subject=c||a,allowNew=admin()&&!c;
    const existing=new Map(ctx.s.controlPlane.subscriptions.filter(t=>(c?t.channelId:t.spaceId)===subject.id).map(t=>[t.user,t]));
    const fixed=k=>k==='admin'?'管理员':k===subject.owner?'所有者':'';
    const tile=k=>{
      const p=ctx.s.profiles[k],old=existing.get(k),permission=old?.permission||'';
      const choices={'':c?'继承':a.visibility==='public'?'默认':'未订阅',...permissionOptions(c,permission)};
      const controls=Object.entries(choices).map(([key,label])=>`<label><input type="radio" name="grant-${esc(k)}" value="${key}" ${key===permission?'checked':''}><span>${esc(key==='edit'?'编辑':key==='view'?'查看':key==='write'?'读写':label)}</span></label>`).join('');
      return `<div class="player-permission" data-member="${esc(k)}">
        <header>${avatar(k,p)}<div><b>${esc(p.name)}</b><small>${esc(k!==p.name?k:ctx.s.accounts[k])}</small></div></header>
        ${fixed(k)?'<span class="fixed-level">'+fixed(k)+'</span>':'<div class="levels" role="group" aria-label="'+esc(k)+'">'+controls+'</div>'}
      </div>`;
    };
    const create=allowNew?'<div class="new-player">'+checkbox('新建账号','create',false)+
      '<div class="stack add-account" hidden>'+field('账号','name','','maxlength="32" pattern="[A-Za-z0-9_]{2,32}" required disabled')+
      field('头衔','role','','maxlength="32" placeholder="成员" disabled')+
      field('初始密码','password','','required autocomplete="new-password" minlength="6" maxlength="128" disabled','password')+
      select('权限','permission',permissionOptions(null),'view','disabled')+'</div></div>':'';
    const f=form(c?'信道授权':'分享频道','<strong class="grant-target">'+esc(subject.name)+'</strong>'+
      '<div class="player-grid">'+members().map(tile).join('')+'</div>'+create,async d=>{
        if(d.create){
          const r=await ctx.mutate('control/users','POST',{name:d.name,role:d.role,password:d.password,permission:d.permission,channelId:a.id},'账号已创建');
          return;
        }
        const changes=[];
        for(const user of members()){
          const old=existing.get(user),permission=d['grant-'+user];
          if(permission===undefined||permission===(old?.permission||''))continue;
          changes.push({user,permission,previous:old?.permission||'',id:old?.id||null});
        }
        if(changes.length)await ctx.mutate('control/subscriptions','PUT',{channelId:subject.id,changes},'权限已保存');
      });
    f.classList.add('grant-form');
    if(allowNew)f.elements.create.onchange=()=>{
      const active=f.elements.create.checked;
      $('.player-grid',f).hidden=active;
      $('.add-account',f).hidden=!active;
      for(const el of $$('.add-account input,.add-account select',f))el.disabled=!active;
    };
  }
  function send(c){
    const input=c.type==='boolean'?select('信道值','value',{true:'开启',false:'关闭'},String(!!c.value)):
      c.type==='number'?field('信道值','value',c.value,'step="any"','number'):area('信道值','value',c.value??'');
    const f=form('发送至 '+c.name,select('动作','action',signalTypes,c.defaultAction||'write')+input+
      field('信号强度','strength',15,'min="0" max="15" required','number')+
      field('时长（刻）','ticks',20,'min="1" max="1200" required','number'),
      async d=>{
        const payload=d.action==='write'?{value:d.value}:{strength:+d.strength,...(d.action==='pulse'?{ticks:+d.ticks}:{})};
        await ctx.send(c,d.action,payload);
      },'发送');
    const e=f.elements;
    const adjust=()=>{
      const act=e.action.value;
      for(const [input,enabled] of [[e.strength,act!=='write'],[e.ticks,act==='pulse'],[e.value,act==='write']]){
        input.parentElement.hidden=!enabled;input.disabled=!enabled;
      }
      e.strength.min=act==='pulse'?'1':'0';
      e.value.required=act==='write'&&c.type!=='text';
    };
    e.action.onchange=adjust;adjust();
  }
  return {grant,newHost,editSpace,mapping,send};
}
