import {$,esc,icon,avatar,errorText,toast} from './ui.js';
import {dialoguePayload,itemAvatar} from './dialogue.js';
import {labelColor} from './widgets.js';
import {lockReason} from './layout.js';
import {itemIcon,itemName,loadItems,picker} from './items.js';
import {pixel} from './pixels.js';
import {parseLogisticsValue,parseStockJson,serializeLogisticsValue} from './afn-formats.js';

function dialogueText(value,depth=0){
  if(value==null||depth>12)return '';
  if(typeof value==='string')return value;
  if(typeof value==='number'||typeof value==='boolean')return String(value);
  if(Array.isArray(value))return value.map(part=>dialogueText(part,depth+1)).filter(Boolean).join(' ');
  if(typeof value!=='object')return '';
  const text=value.message??value.content??value.text;
  if(typeof text==='string')return text;
  if(value.messages!=null)return dialogueText(value.messages,depth+1);
  const item=value.item??value.id,count=value.count??value.groups;
  if(typeof item==='string'&&Number.isFinite(Number(count)))return itemName(item)+' × '+String(count);
  if(Array.isArray(value.items))return value.items.map(row=>dialogueText(row,depth+1)).filter(Boolean).join(' · ');
  const geometry=value.geometry??value.map??value;
  if(geometry&&typeof geometry==='object'&&['points','lines','areas'].some(key=>Array.isArray(geometry[key]))){
    const points=geometry.points?.length||0,lines=geometry.lines?.length||0,areas=geometry.areas?.length||0;
    const title=value.title??value.name??geometry.title??geometry.name;
    const summary=[points&&points+' 个点位',lines&&lines+' 条线路',areas&&areas+' 个区域']
      .filter(Boolean).join(' · ')||'地图';
    return typeof title==='string'&&title.trim()?title.trim()+' · '+summary:summary;
  }
  const quantities=Object.entries(value).filter(([key,amount])=>
    !['total','count','groups','truncated','format'].includes(key.toLowerCase())&&
    ['number','bigint'].includes(typeof amount)&&(typeof amount==='bigint'||Number.isFinite(amount)));
  if(quantities.length)return quantities.map(([key,amount])=>itemName(key)+' × '+amount).join(' · ');
  try{return JSON.stringify(value);}catch{return String(value);}
}
function messages(data){
  const list=Array.isArray(data)?data:[data];
  return list.slice(-30).filter(x=>x!=null).map(x=>({
    sender:String(x.sender??x.name??x.from??''),
    avatar:typeof x==='object'&&typeof x.avatar==='string'?x.avatar.slice(0,1400):'',
    text:dialogueText(x)
  })).filter(x=>x.text);
}
const action=(op,name,pic)=>'<button type="button" class="icon-btn" data-com="'+op+'" aria-label="'+name+'">'+icon(pic,16)+'</button>';
export function communication(ctx,root){
  let m,c,l,version,edit,locked,dead=false,order,rows=[],key='',last='',changed=false,baseRevision,conflict=false;
  let form,list,field,send,choose,chat,readonly,invalid=false,refreshTimer=null,refreshSpec='';
  const payload=()=>{
    if(!chat)return serializeLogisticsValue(order);
    return dialoguePayload(m.config,ctx.s.user.name,id=>ctx.s.profiles[id],field.value);
  };
  const writable=()=>!dead&&!edit&&!locked&&c?.canWrite&&ctx.online(ctx.host(c.gateway))&&!ctx.waiting(c.id);
  function controls(){
    const busy=c&&ctx.executing(c.id,m.id,0);
    const hasOrder=!!(order?.name||order?.items?.length||order?.count!=null||order?.address?.trim());
    send.disabled=!writable()||!choose.hidden||conflict||invalid||(chat?!field.value.trim():!hasOrder||!form.checkValidity());
    send.ariaBusy=String(!!busy);
    const reset=$('[data-com=reset]',root);
    if(reset){reset.hidden=!changed;reset.classList.toggle('conflict',conflict);reset.ariaLabel=conflict?'信道已更新，重新载入订单':'还原订单';}
    const refresh=$('[data-com=refresh]',root);
    refresh.hidden=c?.readMode!=='demand';
    refresh.disabled=edit||!c?.enabled||!!c.refreshRequestedAt||!ctx.online(ctx.host(c.gateway));
    $('.offline',root).textContent=!edit&&c&&!ctx.online(ctx.host(c.gateway))?'离线':readonly?'只读':conflict?'订单有更新':'';
  }
  function mount(){
    changed=conflict=invalid=false;rows=[];last='';order=null;
    root.innerHTML='<div class="face-head"><h2></h2><small class="offline"></small>'+
      (!chat?action('reset','还原订单','undo'):'')+action('refresh','刷新信道','refresh')+'</div>'+
      '<form class="com-body">'+(!chat?'<label class="destination">'+pixel('parcel',22)+'<input placeholder="收件地址" aria-label="收件地址" maxlength="128"></label>'+
      '<label class="destination"><span>物资组</span><input data-group-name placeholder="组名" aria-label="物资组名称" maxlength="48"></label>':'')+
      '<div class="com-list" data-scroll></div><div class="item-select" hidden></div><div class="com-foot">'+
      (chat?'<input placeholder="发送消息" aria-label="消息" maxlength="1024">':'<button type="button" class="btn small" data-com="choose">'+icon('add',15)+'物品</button><small class="grow"></small>')+
      '<button type="submit" class="btn primary small">'+icon('send',16)+(chat?'发送':'发出订单')+'</button></div></form><span class="locked" hidden></span>';
    form=$('form',root);field=$('input',form);send=$('[type=submit]',form);list=$('.com-list',form);choose=$('.item-select',form);
    field.readOnly=readonly;
    $('.com-foot',root).hidden=readonly;
    form.oninput=e=>{
      if(!chat){
        const i=e.target.dataset.qty;
        if(i!=null){
          if(e.target.value==='')delete order.items[i].count;
          else order.items[i].count=e.target.valueAsNumber;
        }
        else if(e.target===field)order.address=field.value;
        else if(e.target.hasAttribute('data-group-name')){
          const name=e.target.value.trim();
          if(name){order.name=name;order.items=[];}
          else delete order.name;
          displayOrder();
        }else if(e.target.hasAttribute('data-group-count')){
          if(e.target.value==='')delete order.count;
          else order.count=e.target.valueAsNumber;
        }
        else return;
        changed=true;total();
      }
      controls();
    };
    form.onsubmit=async e=>{
      e.preventDefault();
      if(!writable()||send.disabled||!choose.hidden)return;
      if(!chat&&order.items.length>32)return errorText(Error('每单最多 32 项'));
      if(!chat&&order.items.every(row=>row.count!=null)&&order.items.reduce((a,b)=>a+b.count,0)>4000000)
        return errorText(Error('每单总数量最多 400 万件'));
      const value=payload();
      if([...value].length>1024)return errorText(Error('信道值不能超过 1024 个字符'));
      const target=form,original=field.value,originalOrder=JSON.stringify(order);
      try{
        await ctx.send(c,'write',{value,expectedRevision:chat?c.revision:baseRevision,...(l.setPower?{strength:l.strength}:{})},m,0,version);
        if(dead||target!==form)return;
        if(chat&&field.value===original)field.value='';
        if(!chat&&JSON.stringify(order)===originalOrder){
          changed=conflict=false;
          if(last!==snapshot())receive();
        }
        controls();toast(chat?'消息已提交':'订单已提交');
      }catch(e){errorText(e);}
    };
    if(chat)loadItems().catch(()=>{});
    else loadItems().then(()=>{if(!dead&&order)for(const b of list.querySelectorAll('[data-product]'))b.innerHTML=product(b.dataset.product);}).catch(()=>{});
  }
  const product=id=>itemIcon(id,30)+'<span class="ellip" aria-label="'+esc(id)+'">'+esc(itemName(id))+'</span>';
  function total(){
    const known=order.items.every(row=>row.count!=null);
    const n=known?order.items.reduce((a,b)=>a+b.count,0):0;
    $('.com-foot small',root).textContent=known&&Number.isSafeInteger(n)&&n>0?n+' 件':'';
  }
  function displayOrder(){
    const pos=list.scrollTop;
    const group=order.name?'<div class="parcel-line" data-group><strong class="ellip">物资组 · '+esc(order.name)+'</strong>'+
      (readonly?'<b>× '+(order.count??'默认')+'</b>':'<input type="number" step="1" min="1" max="1000000" value="'+(order.count??'')+'" data-group-count aria-label="物资组数量">'+action('remove-group','移除物资组','trash'))+'</div>':'';
    const entries=order.items.map(({item:id,count,address},i)=>'<div class="parcel-line" data-row="'+i+'"><div data-product="'+esc(id)+'">'+product(id)+'</div>'+(address?'<small class="ellip" aria-label="'+esc(address)+'">'+esc(address)+'</small>':'')+
      (readonly?'<b>× '+(count??'默认')+'</b>':action('minus','减少','minus')+'<input type="number" step="1" min="1" max="1000000" value="'+(count??'')+'" data-qty="'+i+'" aria-label="数量">'+action('plus','增加','add')+action('remove','移除','trash'))+'</div>').join('');
    list.innerHTML=group+entries||
      '<div class="com-empty">'+pixel('parcel',40)+(invalid?'无法识别物资清单':'暂无物品')+'</div>';
    list.scrollTop=pos;total();
  }
  function displayChat(){
    const pin=list.scrollTop+list.clientHeight>=list.scrollHeight-12;
    const byUUID=new Map(Object.values(ctx.s.profiles).filter(p=>p.gameUUID).map(p=>[p.gameUUID,p]));
    const own=ctx.s.user.profile||{};
    const names=new Set([ctx.s.user.name,ctx.s.user.displayName,own.gameId].filter(Boolean).map(v=>v.toLowerCase()));
    list.innerHTML=rows.map(({sender,text,avatar:picture})=>{
      const name=sender||'匿名';
      const uuid=picture.startsWith('player:')?picture.slice(7).toLowerCase():'';
      const profile=itemAvatar(picture)?{item:picture.slice(5)}:byUUID.get(uuid);
      const visual=avatar(name,profile||{anonymous:true});
      const mine=uuid?uuid===own.gameUUID:names.has(sender.toLowerCase());
      return '<div class="chat-row'+(mine?' mine':'')+'">'+visual+'<div><small>'+esc(name)+'</small><p>'+esc(text)+'</p></div></div>';
    }).join('')||'<div class="com-empty">'+pixel('chat',40)+'暂无消息</div>';
    if(pin)list.scrollTop=list.scrollHeight;
  }
  const snapshot=()=>[c?.revision,c?.present,c?.value].join('\0');
  function receive(){
    const raw=c?.present?c.value:null;
    if(chat){
      let data=raw;
      if(typeof raw==='string'){try{data=parseStockJson(raw);}catch{}}
      const items=messages(data);
      if(Array.isArray(data)||raw==null)rows=items;
      else if(items.length&&JSON.stringify(rows.at(-1))!==JSON.stringify(items[0]))rows=rows.concat(items).slice(-30);
      displayChat();
    }else{
      const parsed=parseLogisticsValue(raw);
      invalid=!parsed;order=parsed||{address:'',items:[]};
      baseRevision=c?.revision;
      field.value=order.address||'';field.disabled=invalid;
      const group=$('[data-group-name]',form);group.value=order.name||'';group.disabled=invalid;
      $('[data-com=choose]',form).disabled=invalid;
      closePicker();displayOrder();
    }
    last=snapshot();
  }
  function closePicker(){
    choose.hidden=true;list.hidden=false;choose.replaceChildren();
    if(!chat)$('[data-com=choose]',form).innerHTML=icon('add',15)+'物品';
  }
  function refresh(module,editing,series,revision){
    m=module;version=revision;edit=editing;l=m.config.links[0];c=ctx.sources.get(l.channel);
    const seconds=Number(m.config.queryInterval)||0;
    const spec=!editing&&!dead&&m.type!=='dialogue'&&seconds>0?seconds+'|'+l.channel:'';
    if(spec!==refreshSpec){
      clearInterval(refreshTimer);refreshTimer=null;refreshSpec=spec;
      if(spec&&ctx.pollChannels)refreshTimer=setInterval(()=>ctx.pollChannels([l.channel]),seconds*1000);
    }
    chat=m.type==='dialogue';readonly=!!c&&!c.canWrite;
    locked=edit?'':lockReason(m,ctx.sources,new Map(ctx.s.gateways.map(h=>[h.id,h])),ctx.s.maps);
    const next=JSON.stringify([m.id,l.channel,c?.version,readonly,edit]);
    if(key!==next){key=next;mount();}
    root.style.setProperty('--accent',m.config.accent);
    root.style.setProperty('--on-accent',labelColor(m.config.accent));
    $('h2',root).textContent=m.name;
    const lock=$('.locked',root);lock.hidden=!locked;lock.textContent=locked;
    root.classList.toggle('unavailable',!!locked);
    form.inert=!!locked||edit;
    if(last!==snapshot()){
      if(!chat&&(changed||!choose.hidden))conflict=changed=true;
      else receive();
    }
    controls();
  }
  root.onclick=async e=>{
    const b=e.target.closest('[data-com]');if(!b||b.disabled||edit||dead)return;
    const op=b.dataset.com;
    if(op==='refresh'){try{await ctx.refreshChannel(c.id);}catch(e){errorText(e);}return;}
    if(locked||readonly)return;
    if(op==='reset'){changed=conflict=false;receive();}
    else if(op==='choose'){
      if(!choose.hidden)closePicker();
      else{
        b.textContent='返回';list.hidden=true;choose.hidden=false;
        picker(choose,'',id=>{
          const item=order.items.find(x=>x.item===id&&!x.address);
          if(item)item.count=Math.min(1000000,item.count+1);else order.items.push({item:id,count:1});
          delete order.name;delete order.count;
          $('[data-group-name]',form).value='';
          closePicker();changed=true;displayOrder();controls();list.scrollTop=list.scrollHeight;
        });
      }
    }else{
      if(op==='remove-group'){
        delete order.name;delete order.count;$('[data-group-name]',form).value='';
      }else{
        const row=b.closest('[data-row]'),i=+row.dataset.row,item=order.items[i];
        if(op==='remove')order.items.splice(i,1);
        else item.count=Math.min(1000000,Math.max(1,(item.count||0)+(op==='plus'?1:-1)));
      }
      changed=true;displayOrder();
    }
    controls();
  };
  return {refresh,suspend(){clearInterval(refreshTimer);refreshTimer=null;refreshSpec='';},dirty:()=>!!(chat?field?.value:changed),destroy(){dead=true;clearInterval(refreshTimer);refreshSpec='';root.onclick=null;}};
}
