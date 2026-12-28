import {shareTypes,legends,isAnalogType} from './module-defs.js';
import {communication} from './communications.js';
import {senderMode,itemAvatar} from './dialogue.js';
import {$,$$,esc,icon,avatar,options,dimensions,types} from './ui.js';
import {modules,family,clamp,initialLink,colors,single,lockReason,defaultMapId} from './layout.js';
import {widget} from './widgets.js';
import {makeAtlas} from './atlas.js';
import {paintMaterial,surfaceColor} from './material.js';
import {buildCatalog,filterCatalog} from './catalog.js';
import {picker,itemIcon,itemName,loadItems} from './items.js';
const btn=(act,desc,pic,id='',disabled=false)=>`<button type="button" data-tool="${act}" data-key="${id}" class="icon-btn" aria-label="${desc}" ${disabled?'disabled':''}>${icon(pic,16)}</button>`;
const input=(scope,key,label,value,extra='',kind='text')=>`<label>${label}<input type="${kind}" data-scope="${scope}" data-prop="${key}" aria-label="${label}" value="${esc(value)}" ${extra}></label>`;
const num=(scope,key,label,value,min,max,step=1)=>input(scope,key,label,value,`min="${min}" max="${max}" step="${step}"`,'number');
const pick=(scope,key,label,values,value)=>`<label>${label}<select aria-label="${label}" data-scope="${scope}" data-prop="${key}">${options(values,value)}</select></label>`;
const check=(scope,key,label,value)=>`<label class="check"><input type="checkbox" data-scope="${scope}" data-prop="${key}" ${value?'checked':''}>${label}</label>`;
const pair=(a,b)=>`<div class="two">${a}${b}</div>`;
const group=(head,body)=>`<section class="property"><h4>${head}</h4>${body}</section>`;
const color=(scope,key,label,current)=>{const safe=current||colors[0],tool=key==='color'?'swatch':'color-swatch';return `<div class="swatches"><span>${label}</span>${colors.map(c=>`<button type="button" class="swatch" data-tool="${tool}" data-scope="${scope}" data-prop="${key}" data-key="${c}" style="--tone:${c}" aria-label="${c}" aria-pressed="${current===c}"></button>`).join('')}<input type="color" aria-label="自定义${label}" data-scope="${scope}" data-prop="${key}" value="${safe}"></div>`;};
const linkNames={stock:'物品',switch:'开关',button:'按钮',bar:'数据',trend:'曲线',map:'图层',gauge:'读数',text:'文字',dialogue:'对话',logistics:'物流'};
export function inspector(ctx,el,api){
  let draft=null,original='',which=0,panel='properties',creating=false,previewView,previewType='',anchor=null,returnFocus;
  const row=()=>draft;
  const refs=()=>ctx.s.gateways.map(g=>[g.id,g]);
  const links=()=>row()?.config.links;
  const src=()=>api.sources().filter(c=>{
    const type=family(row().type);
    return ['dialogue','logistics'].includes(type)?c.mappingType===type:type==='map'?c.type==='map':['button','switch'].includes(type)?c.type!=='map'&&c.access!=='read':true;
  });
  const legend=(m,i)=>m.config.links[i]?.label||ctx.sources.get(m.config.links[i]?.channel)?.name||linkNames[family(m.type)]+' '+(i+1);
  const fieldset=(a,l,c,m)=>{
    const result={};
    if(l.list)return input('link','path','JSON 路径',l.path,'maxlength="64" placeholder="留空读取整个清单"');
    if(family(m.type)==='text'||['number','text'].includes(c?.type))result.value='信道值';
    result.strength='激活强度';result.active='激活状态';
    return pick('link','field','属性',result,l.field)+
      (l.field==='value'&&c?.type==='text'?input('link','path','JSON 路径',l.path,'maxlength="64" placeholder="如 items.0.count"'):'');
  };
  function linkEditor(m,l){
    const type=family(m.type),a=m.config;
    const c=ctx.sources.get(l.channel);
    const candidates=src(),names=new Set(),repeats=new Set();
    for(const signal of candidates){
      if(names.has(signal.name))repeats.add(signal.name);
      names.add(signal.name);
    }
    const list=Object.fromEntries(candidates.map(c=>[c.id,`${c.name}　${repeats.has(c.name)?ctx.host(c.gateway)?.name+' / '+(c.side||c.binding):['dialogue','logistics'].includes(type)?modules[type].name:types[c.type]}${c.enabled?'':'（停用）'}`]));
    if(!Object.hasOwn(list,l.channel))list[l.channel]=l.channel?(c?.name||'映射已移除'):'选择信道';
    let out=pick('link','channel','信道',list,l.channel);
    if(!candidates.length)out+='<button type="button" data-tool="manage" class="manage-link">'+(api.extras?'管理项目频道':'管理此频道')+'</button>';
    if(type==='stock'&&c?.type==='text')out+=check('link','list','按物品清单读取',l.list);
    if(!l.list&&!['text','gauge','dialogue','logistics'].includes(type))out+=input('link','label',type==='button'?'按钮文字':'显示名称',l.label,`maxlength="40" placeholder="${esc(c?.name||'')}"`);
    if(!l.list&&type==='stock')out+=itemChooser(l,type);
    if(type==='stock'){
      out+=num('link','stack','每组个数',l.stack,1,9999);
    }
    if(['stock','bar','trend','gauge','text'].includes(type))out+=fieldset(a,l,c,m);
    if(type==='button'){
      out+=pick('link','action','动作',{pulse:'发送脉冲',signal:'设置信号强度',write:'写入信道值',toggle:'切换开关'},l.action);
      if(l.action==='write'){
        out+=c?.type==='boolean'?pick('link','value','写入值',{true:'开启',false:'关闭'},l.value):
          c?.type==='number'?input('link','value','写入值',l.value,'step="any" required','number'):
          `<label>写入值<textarea data-scope="link" data-prop="value" rows="2" maxlength="1024">${esc(l.value)}</textarea></label>`;
      }
      const strength=num('link','strength','信号强度',l.strength,['pulse','toggle'].includes(l.action)?1:0,15);
      out+=l.action==='pulse'?pair(strength,num('link','ticks','时长（刻）',l.ticks,1,1200)):strength;
    }
    if((['dialogue','logistics','map'].includes(type)||type==='text'&&c?.type==='text'||type==='gauge'&&c?.type==='number')&&c?.access!=='read'&&c&&(!l.path&&l.field==='value')){
      const pulse=['dialogue','logistics'].includes(type);
      out+=check('link','setPower',pulse?'写入后发送脉冲':'写入时设置信号强度',l.setPower??type==='map');
      if(l.setPower??type==='map')out+=pulse?pair(num('link','strength','脉冲强度',l.strength,1,15),num('link','ticks','时长（刻）',l.ticks,1,1200)):num('link','strength','写入强度',l.strength,0,15);
    }
    if(type==='switch'&&!isAnalogType(m.type)){
      out+=pick('link','action','开关动作',c?.type==='boolean'?{write:'写入开关值',signal:'设置信号强度'}:{signal:'设置信号强度'},l.action);
      out+=num('link','strength','开启强度',l.strength,1,15);
    }
    return out;
  }
  function linkTabs(m){
    const a=m.config;
    return !single.has(m.type)&&a.links.length?`<div class="link-tabs" data-scroll>${a.links.map((l,i)=>`<button type="button" data-tool="select-link" data-key="${i}" aria-pressed="${i===which}"><i style="background:${l.color}"></i><span>${esc(legend(m,i))}</span></button>`).join('')}</div>`:'';
  }
  function itemChooser(l,type){
    let out='';
    out+=`<button type="button" class="select-item" data-tool="items" aria-label="选择物品">${itemIcon(l.item,30)}<span class="ellip">${esc(itemName(l.item)||(type==='button'?'添加按钮图标':'选择物品'))}</span>${icon('search',16)}</button><div class="item-select" hidden></div>`;
    if(l.item&&type==='button')out+='<button type="button" class="btn link small" data-tool="clear-item">移除图标</button>';
    return out;
  }
  function linkAppearance(m){
    const type=family(m.type),l=m.config.links[which];
    if(!l)return '';
    let out='';
    if(type==='button'){
      out+=itemChooser(l,type);
      if(!modules[m.type].solo)out+=pair(num('link','width','宽度（12 格）',l.width,1,12),num('link','height','高度（像素）',l.height,32,180));
      out+=pair(num('link','fontSize','按钮字号',l.fontSize||m.config.font,12,48),pick('link','align','文字对齐',{left:'居左',center:'居中',right:'居右'},l.align||'center'));
      out+=color('link','color','按钮颜色',l.color);
      out+=check('link','autoText','自动文字颜色',!l.labelColor);
      if(l.labelColor)out+=color('link','labelColor','文字颜色',l.labelColor);
      out+=input('link','hint','悬浮说明',l.hint,'maxlength="96" placeholder="留空不显示"');
    }
    if(m.type==='analog-bank')out+=color('link','color','拉杆颜色',l.color);
    if(m.type==='switch-bank')out+=color('link','color','开关颜色',l.color);
    if(['trend','bar','map'].includes(type))out+=color('link','color','颜色',l.color);
    return out?group(m.type==='analog-bank'?'拉杆':linkNames[type],linkTabs(m)+out):'';
  }
  function senderSettings(a){
    const current=senderMode(a)==='current',own=ctx.s.user.name;
    let out=check('config','senderMode','以当前用户为准',current);
    if(!current){
      const selected=itemAvatar(a.senderAvatar)?a.senderAvatar.slice(5):'';
      const retained=!selected&&a.senderOwner&&a.senderOwner!==own;
      const profile=ctx.s.user.profile||{};
      out+=input('config','senderName','固定发送者名字',a.senderName||'','required maxlength="32" placeholder="填写名字"');
      if(retained)out+='<small class="dim">已绑定 '+esc(ctx.s.profiles[a.senderOwner]?.name||a.senderOwner)+' 的游戏头像</small>';
      out+=`<div class="dialogue-avatar-choices">
        <button type="button" class="select-item" data-tool="dialogue-self" aria-label="自己的游戏头像" aria-pressed="${!retained&&!selected}">
          ${avatar(own,profile.gameUUID?profile:{anonymous:true})}<span class="ellip">自己${profile.gameUUID?'':'（匿名）'}</span>
        </button>
        <button type="button" class="select-item" data-tool="dialogue-avatar" aria-label="选择物品头像" aria-expanded="false" aria-pressed="${!!selected}">
          ${selected?itemIcon(selected,28):icon('search',17)}<span class="ellip">${esc(selected?itemName(selected):'物品图标')}</span>
        </button>
      </div><div class="dialogue-item-select item-select" hidden></div>`;
    }
    return out;
  }

  function channelSettings(m){
    const a=m.config,t=family(m.type);
    let out='';
    if(t==='map'){
      if(ctx.s.user.admin&&ctx.s.maps.length)out+=pick('config','mapId','底图',Object.fromEntries(ctx.s.maps.map(x=>[x.id,x.name])),a.mapId||defaultMapId(ctx.s.maps));
      out+=pick('config','dimension','默认维度',dimensions,a.dimension)+
        input('config','queryInterval','查询间隔（秒）',a.queryInterval||'','min="0" max="86400" placeholder="跟随信道"','number');
    }else if(['stock','switch','gauge','bar','trend','text','logistics'].includes(t)){
      out+=input('config','queryInterval','查询间隔（秒）',a.queryInterval||'','min="0" max="86400" placeholder="跟随信道"','number');
    }
    if(t==='stock')out+=pick('config','dataMode','数据格式',{auto:'自动识别',inventory:'AFN 存量',array:'自定义数组'},a.dataMode||'auto')+
      input('config','arrayLabels','数组名称（逗号分隔）',(a.arrayLabels||[]).join(','),'maxlength="1600" placeholder="如 原料,成品,废料"')+
      pair(pick('config','sort','排序',{default:'原顺序',desc:'数量从高到低',asc:'数量从低到高',name:'物品名称'},a.sort||'default'),check('config','hideZero','隐藏零库存',a.hideZero));
    if(['bar','trend'].includes(t))out+=pick('config','dataMode','数据格式',{auto:'自动识别',inventory:'存量 JSON / MAP',array:'自定义数组'},a.dataMode||'auto')+
      input('config','arrayLabels','数组名称（逗号分隔）',(a.arrayLabels||[]).join(','),'maxlength="1600" placeholder="如 原料,成品,废料"');
    if(t==='dialogue')return group('发送者',senderSettings(a));
    if(['stock','gauge','bar','trend'].includes(t)){
      out+=pair(input('config','unit','单位',a.unit,'maxlength="10"'),num('config','digits','小数位',a.digits,0,5));
      if(t==='trend')out+=num('config','points','历史点数',a.points,2,120);
      if(t!=='stock'&&!shareTypes.has(m.type))out+=check('config','auto','自动量程',a.auto)+(!a.auto?pair(num('config','min','下限',a.min,-1e15,1e15,'any'),num('config','max','上限',a.max,-1e15,1e15,'any')):'');
    }
    return out?group('信道设置',out):'';
  }
  function styleEditor(m){
    const a=m.config,t=family(m.type);
    if(t==='divider')return group('分割线',color('config','accent','线条颜色',a.accent)+color('config','titleColor','文字颜色',a.titleColor)+num('config','titleSize','字号',a.titleSize,12,32));
    let out='';
    if(t==='map'){
      out+=pair(check('config','showControls','显示控件',a.showControls!==false),check('config','lockInteraction','锁定交互',!!a.lockInteraction));
      const center=a.camera?.x!=null,scale=a.camera?.k!=null;
      const modes={auto:'跟随数据',fixed:'固定'};
      out+=pair(pick('config','fixCenter','中心位置',modes,center?'fixed':'auto'),pick('config','fixScale','比例尺',modes,scale?'fixed':'auto'));
      if(center)out+=pair(num('camera','x','中心 X',a.camera.x,-3e7,3e7,'any'),num('camera','z','中心 Z',a.camera.z,-3e7,3e7,'any'));
      if(scale)out+=num('camera','k','比例尺（像素 / 格）',a.camera.k,.000002,20,'any');
      out+=pair('<button type="button" class="btn small" data-tool="take-camera">取当前视角</button>','<button type="button" class="btn small" data-tool="auto-camera">恢复跟随</button>');
    }
    if(m.type==='switch-bank'||m.type==='analog-bank')out+=num('config','columns','显示列数',a.columns,1,6);
    else if(['stock','text','gauge','switch','dialogue','logistics'].includes(t))out+=color('config','accent',t==='text'?'文字':'主色',a.accent);
    if(t==='text'||t==='button'&&!modules[m.type].solo)out+=num('config','font',t==='text'?'字号':'默认字号',a.font,12,t==='text'?72:48);
    if(t==='text')out+=pick('config','align','对齐',{left:'居左',center:'居中',right:'居右'},a.align);
    if(shareTypes.has(m.type))out+=pick('config','legendMode','图例',legends,a.legendMode||'side');
    if(t==='stock')out+=num('config','columns','显示列数',a.columns,1,6);
    const title=check('config','showName','显示标题',a.showName!==false);
    if(t==='map')return linkAppearance(m)+group('地图',title+out);
    const material=title+
      (a.showName!==false?num('config','titleSize','标题字号',a.titleSize??18,12,32)+color('config','titleColor','标题颜色',a.titleColor||'#253d46'):'')+
      (m.type==='text'?check('config','wood','木纹',a.wood!==false):pick('config','skin','底色预设',{paper:'米白',mint:'浅绿',ice:'浅蓝',cream:'浅杏',custom:'自定义'},a.surface&&a.surface!=='#fffef5'?'custom':a.skin||'paper'))+
      color('config','surface','面板底色',surfaceColor(m))+color('config','borderColor','边框颜色',a.borderColor||'#668684')+
      pair(num('config','radius','圆角',a.radius??9,0,28),num('config','padding','内边距',a.padding??14,4,32))+
      pick('config','shadow','阴影',{none:'无',soft:'柔和',deep:'明显'},a.shadow||'soft');
    return linkAppearance(m)+(out?group('显示',out):'')+group('面板',material);
  }
  function props(m){
    if(m.type==='divider')return '<div class="name-field">'+input('module','name','分割线名称',m.name,'required maxlength="64"')+'</div>';
    const a=m.config;
    which=clamp(which,0,Math.max(0,a.links.length-1));
    const l=a.links[which],multi=!single.has(m.type);
    const name=m.type==='analog-bank'?'拉杆':linkNames[family(m.type)],total=a.links.length;
    const tabs=linkTabs(m);
    const strip=multi?`<div class="pair"><strong>${name}${total?' '+(which+1)+' / '+total:''}</strong><div class="row tight">
      ${btn('prev-link','前移','left','',which===0)}${btn('next-link','后移','right','',which===total-1||!total)}
      ${btn('clone-link','复制'+name,'copy','',!l||total>=24)}${btn('remove-link','移除'+name,'trash','',total<=(m.type==='map'?0:1))}
      ${btn('add-link','添加'+name,'add','',total>=24)}</div></div>`:'';
    return `<div class="name-field module-name">${input('module','name','模块名称',m.name,'required maxlength="64"')}${check('module','enabled','启用模块',m.enabled!==false)}</div>
       <section class="property bindings">${strip}${tabs}${l?linkEditor(m,l):ctx.s.maps.length?'<span class="dim">仅显示底图</span>':''}</section>${channelSettings(m)}`;
  }
  function message(text=''){
    const elMsg=$('.studio-error',el);
    if(elMsg)elMsg.textContent=text;
  }
  function showPreview(force=true){
    if(!draft||!el.open)return;
    const node=$('.studio-sample',el);
    if(previewType!==draft.type){
      previewView?.destroy();
      node.innerHTML='<div class="face" inert></div>';
      const face=$('.face',node);
      previewType=draft.type;
      previewView=draft.type==='map'?makeAtlas(ctx,face):['dialogue','logistics'].includes(draft.type)?communication(ctx,face):widget(ctx,face);
    }
    paintMaterial(node,draft);
    const rect=creating?api.sampleBox(draft):api.rect();
    node.style.setProperty('--aspect',api.ratio(rect));
    const history=api.history(draft);
    // Keep the preview's SVG paint servers independent from the original graph.
    previewView.refresh(draft.type==='trend'?{...draft,id:'draft-'+draft.id}:draft,true,history,0,force);
    const reason=draft.config.links.some(l=>!l.channel)?(src().length?'请选择信道':['dialogue','logistics'].includes(draft.type)?'请先添加'+modules[draft.type].name+'映射':'此频道暂无可用信道'):lockReason(draft,ctx.sources,new Map(refs()),ctx.s.maps);
    const note=$('.studio-state',el);
    note.textContent=reason||'';
    note.hidden=!reason;
  }
  function fields(reset=false){
    const scroller=$('.props',el),pos=reset?0:scroller.scrollTop;
    scroller.innerHTML=panel==='properties'?props(draft):styleEditor(draft);
    scroller.scrollTop=pos;
    for(const b of $$('.inspector-tabs [data-tool]',el))b.ariaPressed=String(b.dataset.tool===panel);
    const tab=$('.link-tabs [aria-pressed=true]',el);
    if(tab)tab.parentElement.scrollLeft=tab.offsetLeft-20;
    if(draft.type==='dialogue'&&itemAvatar(draft.config.senderAvatar)){
      const node=$('[data-tool=dialogue-avatar]',el),id=draft.config.senderAvatar.slice(5);
      if(node)loadItems().then(()=>{if(node.isConnected)node.innerHTML=itemIcon(id,28)+'<span class="ellip">'+esc(itemName(id))+'</span>';}).catch(()=>{});
    }
    if(['button','stock'].includes(family(draft.type))){
      const id=links()[which]?.item,node=$('.select-item',el);
      if(node&&id)loadItems().then(()=>{if(node.isConnected)node.innerHTML=itemIcon(id,30)+'<span class="ellip">'+esc(itemName(id))+'</span>'+icon('search',16);}).catch(()=>{});
    }
  }
  function choose(type){
    if(api.extras&&type.startsWith('home-')){
      const tile=api.create(type),at=anchor;
      if(tile){close();api.commit(tile,true,at);}
      return;
    }
    draft=api.create(type);which=0;panel='properties';
    editor();
  }
  let catalogPolicy='';
  function catalog(){
    const filter=$('[data-tool=filter][aria-pressed=true]',el)?.dataset.key;
    const top=$('.catalog-list',el)?.scrollTop||0;
    catalogPolicy=JSON.stringify(ctx.s.disabledModules);
    buildCatalog(el,btn('close','关闭','close'),api.extras?.(),ctx.s.disabledModules);
    if(filter&&$('[data-tool=filter][data-key="'+filter+'"]',el))filterCatalog(el,filter);
    $('.catalog-list',el).scrollTop=top;
  }
  function refresh(){
    if(el.classList.contains('catalog-open')){
      if(catalogPolicy!==JSON.stringify(ctx.s.disabledModules)){
        catalog();
        $('[data-tool=filter][aria-pressed=true]',el).focus({preventScroll:true});
      }
      return;
    }
    showPreview(false);
  }
  function open(m=null,i=0,location=null){
    if(el.open)return;
    creating=!m;anchor=location;returnFocus=document.activeElement;
    original=m?JSON.stringify(m):'';
    draft=m?structuredClone(m):null;
    which=i;panel='properties';
    if(!creating){editor();return;}
    el.classList.add('catalog-open');
    catalog();
    el.showModal();
    $('[data-tool=filter]',el).focus({preventScroll:true});
  }
  function editor(){
    el.classList.remove('catalog-open');
    el.innerHTML=`<header class="studio-title"><h2 id="studio-title">${creating?'添加模块':'编辑模块'}<span>${modules[draft.type].name}</span></h2>${btn('close','关闭','close')}</header>
      <div class="studio-body"><section class="studio-visual">
        <div class="studio-stage"><div class="module studio-sample" aria-label="模块预览"></div><small class="studio-state" hidden></small></div>
      </section>
      <section class="studio-fields"><div class="inspector-tabs segments">
        <button type="button" data-tool="properties">${draft.type==='divider'?'名称':'信道'}</button><button type="button" data-tool="style">外观</button>
      </div><div class="props"></div></section></div>
      <footer class="studio-foot"><span class="studio-error" role="alert"></span>
        <button type="button" class="btn" data-tool="close">取消</button>
        <button type="button" data-tool="apply" class="btn primary">${icon('check',16)}${creating?'放到画布':'应用修改'}</button>
      </footer>`;
    if(!el.open)el.showModal();
    fields(true);showPreview();
    ($('.props input',el)||$('[data-tool=close]',el)).focus({preventScroll:true});
  }
  function close(){
    previewView?.destroy();previewView=null;previewType='';
    draft=null;el.classList.remove('catalog-open');
    if(el.open)el.close();
    el.replaceChildren();
    if(returnFocus?.isConnected)returnFocus.focus({preventScroll:true});
    returnFocus=null;
  }
  function dismiss(){close();api.dismiss();}
  function apply(){
    if(creating&&ctx.s.disabledModules?.includes(draft.type)){
      message('管理员已禁用此模块的新增');return;
    }
    const bad=api.validate(draft);
    if(bad){
      panel=bad.panel||'properties';which=bad.index||0;fields(true);
      const input=$('[data-prop="'+bad.prop+'"]',el);
      if(input)input.focus();
      message(bad.message);return;
    }
    const m=draft,at=anchor;
    if(creating&&api.full()){message('每个频道最多放置 72 个模块');return;}
    close();api.commit(m,creating,at);
  }
  function change(t,v){
    const m=draft,l=links()[which],{scope,prop}=t.dataset;
    const dest=scope==='module'?m:scope==='config'?m.config:scope==='camera'?m.config.camera:l;
    if(!dest)return;
    message();
    let redraw=['channel','field','action','auto','fixCenter','fixScale','mapId','dimension','list','setPower','showName','skin','autoText','dataMode','senderMode'].includes(prop);
    if(prop==='channel'){
      const c=ctx.sources.get(v),first=initialLink(m.type,c,which);
      Object.assign(l,{channel:v,field:first.field,path:'',action:first.action,value:first.value,list:!!first.list});
      if(m.type==='map'&&c){m.config.dimension=c.dimension;l.color=c.color;}
    }else if(prop==='field'){l.field=v;l.path='';}
    else if(prop==='senderMode'){
      dest.senderMode=v?'current':'fixed';
      if(!v&&!itemAvatar(dest.senderAvatar)){
        dest.senderAvatar='self';dest.senderOwner=ctx.s.user.name;
      }
    }else if(prop==='senderName'){
      dest.senderName=v;
      if(!itemAvatar(dest.senderAvatar)&&dest.senderOwner!==ctx.s.user.name){
        dest.senderAvatar='self';dest.senderOwner=ctx.s.user.name;
        const self=$('[data-tool=dialogue-self]',el);
        if(self){self.ariaPressed='true';self.closest('.property').querySelector('small.dim')?.remove();}
      }
    }else if(prop==='arrayLabels'){
      dest[prop]=String(v).split(/[,\n]/).map(x=>x.trim()).filter(Boolean).slice(0,128);
    }else if(prop==='fixCenter'||prop==='fixScale'){
      const camera=m.config.camera??={},from=!creating&&api.camera()||previewView.camera();
      for(const axis of prop==='fixCenter'?['x','z']:['k']){
        if(v==='fixed')camera[axis]=from[axis];
        else delete camera[axis];
      }
      if(!Object.keys(camera).length)delete m.config.camera;
    }else if(prop==='skin'){
      if(v==='custom'){m.config.surface=surfaceColor(m);m.config.skin='paper';redraw=false;$('.swatches [data-prop=surface][type=color]',el)?.click();}
      else{m.config.skin=v;m.config.surface='#fffef5';}
    }else if(prop==='autoText'){l.labelColor=v?'':'#fffef5';}
    else{
      dest[prop]=v;
      if(prop==='surface'){
        m.config.skin='paper';
        const preset=$('[data-prop=skin]',el);if(preset)preset.value='custom';
      }
      if(prop==='action'&&['pulse','toggle'].includes(v)&&!l.strength)l.strength=1;
      if(prop==='list'&&v)l.field='value';
    }
    showPreview();
    if(redraw)fields();
    else if(prop==='label'){
      const span=$('.link-tabs [aria-pressed=true] span',el);
      if(span)span.textContent=legend(m,which);
    }else if(t.type==='color'||t.classList.contains('swatch')){
      for(const b of $$('.swatch[data-prop="'+prop+'"]',el))b.ariaPressed=String(b.dataset.key===v);
      const value=$('input[type=color][data-prop="'+prop+'"]',el);if(value)value.value=v;
      if(prop==='color'){const dot=$('.link-tabs [aria-pressed=true] i',el);if(dot)dot.style.background=v;}
    }
  }
  function inputChange(e,final){
    const t=e.target;
    if(!draft||!t.matches('input[data-prop],textarea[data-prop],select[data-prop]'))return;
    if((t.matches('select')||t.type==='checkbox')&&!final)return;
    let v=t.type==='checkbox'?t.checked:t.value;
    if(t.type==='number'&&t.dataset.prop!=='value'){
      if(!final&&(!t.validity.valid||v===''))return;
      v=clamp(Number(v),Number(t.min),Number(t.max));
      if(t.step!=='any')v=Math.round(v);
      if(final)t.value=String(v);
    }
    change(t,v);
  }
  el.oninput=e=>inputChange(e,false);
  el.onchange=e=>inputChange(e,true);
  el.oncancel=e=>{e.preventDefault();dismiss();};
  el.onkeydown=e=>{
    if(e.isComposing||!draft)return;
    if((e.ctrlKey||e.metaKey)&&['Enter','s'].includes(e.key)){e.preventDefault();e.stopPropagation();apply();}
  };
  el.onclick=e=>{
    const target=e.target.closest('button[data-tool]');if(!target||target.disabled)return;
    const {tool,key}=target.dataset,m=draft,a=links();
    try{
      switch(tool){
        case 'close':dismiss();return;
        case 'manage':dismiss();api.manage();return;
        case 'apply':apply();return;
        case 'filter':if(!draft)filterCatalog(el,key);return;
        case 'add':if(!draft)choose(key);return;
        case 'style':case 'properties':panel=tool;fields(true);return;
        case 'take-camera':m.config.camera=!creating&&api.camera()||previewView.camera();break;
        case 'auto-camera':delete m.config.camera;break;
        case 'clear-item':a[which].item='';break;
        case 'items':{
          const box=$('.item-select',el);box.hidden=!box.hidden;
          if(!box.hidden){
            picker(box,a[which].item,id=>{a[which].item=id;fields();showPreview();});
            box.scrollIntoView({block:'nearest'});
          }
          return;
        }
        case 'dialogue-self':
          draft.config.senderAvatar='self';draft.config.senderOwner=ctx.s.user.name;fields();showPreview();return;
        case 'dialogue-avatar':{
          const box=$('.dialogue-item-select',el);
          box.hidden=!box.hidden;target.ariaExpanded=String(!box.hidden);
          if(!box.hidden){
            picker(box,itemAvatar(draft.config.senderAvatar)?draft.config.senderAvatar.slice(5):'',id=>{
              draft.config.senderAvatar='item:'+id;delete draft.config.senderOwner;fields();showPreview();
            },{iconsOnly:true});
            box.scrollIntoView({block:'nearest'});
          }
          return;
        }
        case 'swatch':case 'color-swatch':change(target,key);return;
        case 'select-link':which=+key;fields();return;
        case 'add-link':case 'clone-link':{
          if(a.length>=24)return;
          const values=src().filter(c=>c.enabled);
          const first=values.find(c=>!a.some(l=>l.channel===c.id)&&(['map','button','switch'].includes(family(m.type))||c.type==='number'))||values[0];
          if(tool==='add-link'&&!first){message('此频道没有可用的信道');return;}
          const next=tool==='clone-link'?structuredClone(a[which]):initialLink(m.type,first,a.length);
          if(m.type==='map'&&first&&tool==='add-link')next.color=first.color;
          if(tool==='clone-link'){a.splice(which+1,0,next);which++;}
          else{a.push(next);which=a.length-1;}
          break;
        }
        case 'prev-link':case 'next-link':{
          const to=which+(tool==='prev-link'?-1:1);
          a.splice(to,0,a.splice(which,1)[0]);which=to;break;
        }
        case 'remove-link':a.splice(which,1);break;
        default:return;
      }
      message();fields();showPreview();
    }catch(err){message(err.message);}
  };
  return {open,close,refresh,dirty:()=>!!draft&&(creating||JSON.stringify(draft)!==original)};
}
