import {$,$$,esc,icon,field,select,checkbox,dimensions,toast,errorText} from './ui.js';
import {fitBox,followCamera,roundedView} from './map-view.js';
import {paintNames} from './map-labels.js';
import {lockReason,defaultMapId} from './layout.js';
import {toAFN,parseEditorShape} from './geometry.js';
import {minNodes as minimum,validateDrawing,parseChannelDocument,channelStamp,channelShapes,changeGeometry,geometryHit,insertPosition} from './map-edit.js';
import {drawChunks,vertexIndex,snappedPoint} from './chunk-grid.js';
import {directoryFields,folderPicker} from './xaero-source.js';
const kinds={point:'点位',line:'线路',area:'区域'};
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const tileURL=id=>'/api/tiles/'+id;
const path=(p,m)=>[p[0]*m.k+m.ox,p[2]*m.k+m.oz];
const coords=p=>p.join(',');
const pointsField=points=>points.map(coords).join('\n');
// Keep each XYZ tuple together. Only collapse numeric arrays containing
// actual line breaks inserted by JSON.stringify, never a label's contents.
function prettyMap(value){
  return JSON.stringify(value,null,2).replace(/\[\n\s*([+\d.eE-]+),\n\s*([+\d.eE-]+),\n\s*([+\d.eE-]+)\n\s*\]/g,'[$1, $2, $3]');
}
const afnShapeField=shape=>prettyMap(JSON.parse(toAFN(shape)));
function drawFeature(g,m,item,partial,labels){
  const points=item.points.map(p=>path(p,m));
  if(!points.length)return;
  const fill=item.color||'#ecab40';
  g.beginPath();points.forEach(([x,y],i)=>i?g.lineTo(x,y):g.moveTo(x,y));
  if(item.kind==='area'&&points.length>=3){
    g.closePath();g.fillStyle=fill+'39';g.fill();
  }
  g.lineJoin='round';g.lineCap='round';
  if(partial)g.setLineDash([6,4]);
  g.strokeStyle='#14322ec4';g.lineWidth=5.5;g.stroke();
  g.strokeStyle=fill;g.lineWidth=3;g.stroke();
  g.setLineDash([]);
  points.forEach(([x,z],i)=>{
    const start=!i&&item.kind==='point';
    if(!partial&&!start&&points.length>40&&!item.vertices?.[i]?.label)return;
    g.beginPath();g.arc(x,z,start?6:partial?5:3,0,Math.PI*2);
    const v=item.pin?.vertices?.[item.indices?.[i]]||item.vertices?.[i];
    g.fillStyle=v?.color||fill;g.fill();g.lineWidth=start||partial?2:1;g.strokeStyle='#fffef2';g.stroke();
    if(v?.label&&v.label!==item.label)labels.push({item,title:v.label,points:[points[i]],kind:'point',textColor:v.textColor});
  });
  if(item.label)labels.push({item,title:item.label,points,kind:item.kind,textColor:item.textColor});
}

const action=(act,title,pic,id='',label='',extra='')=>`<button type="button" data-map="${act}" data-val="${esc(id)}" aria-label="${esc(title)}" class="${label?'btn small':'icon-btn'}" ${extra}>${pic?icon(pic,18):''}${esc(label)}</button>`;
const pickList=values=>Object.fromEntries(values.map(c=>[c.id,c.name]));
const parsePoint=line=>{
  const p=line.trim().split(/[\s,，;；]+/);
  if(p.length!==3||p.some(v=>!v||!Number.isFinite(Number(v))||Math.abs(Number(v))>30000000))throw Error('坐标需要 X,Y,Z');
  return p.map(v=>Math.trunc(Number(v)*1000)/1000);
};
export function makeAtlas(ctx,root,plan=null){
  const onError=plan?.onError||errorText;
  let chunkGrid=false,vertices=null,labelBoxes=[];
  let module,editing,rev,disabled,active='',dim='overworld',canvas,stage,side,observer,raf,center={x:0,z:0,k:1};
  let draft=null,cursor=null,hover=null,drag=null,pinsVisible=true,cache=new Map(),hidden=new Set();
  let frame=0,pointerIds=new Map(),pinch=null,loading=0,lastLayerKey='',layers=[];
  let panel='',dirty=false,key='',manual=false,dead=false,config='',inView=true,io,pick=null,refreshTimer=null,refreshSpec='';
  const current=()=>ctx.s.maps.find(m=>m.id===active);
  const baseId=()=>module.config.mapId||defaultMapId(ctx.s.maps);
  const canMark=()=>plan?plan.editable:!!current();
  const pins=()=>current()?.pins.filter(p=>p.dimension===dim&&(plan||p.moduleId===module.id))||[];
  let destination='',pickStamp='',pickTargets=new Map(),lastTap,pressTimer,menuState,positionNode=-1;
  let documentPreview=null;
  const values=()=>{
    const found=new Map();
    module.config.links.forEach((l,i)=>{
      const c=ctx.sources.get(l.channel);
      if(c?.type==='map'&&c.enabled&&c.dimension===dim&&!found.has(c.id))
        found.set(c.id,{...c,name:l.label||c.name,color:l.color,linkIndex:i});
    });
    return [...found.values()];
  };
  const linkFor=id=>values().find(c=>c.id===id);
  const allowed=p=>plan?plan.editable:p.channel?!!linkFor(p.channel)?.canWrite:p.by===ctx.s.user.name||(!p.owner&&ctx.s.user.admin);
  const lookup=id=>{
    const p=id.startsWith('afn/')?channelShapes(linkFor(id.split('/')[1])||{}).find(p=>p.id===id):pins().find(p=>p.id===id);
    if(!p)throw Error('图形已更新，请重新选择');
    return p;
  };
  const labelOf=p=>p.label||kinds[p.kind]+(p.index==null?'':' '+(p.index+1));
  const webLabel=plan?'项目标注':'网页标注';
  function writable(id,stamp){
    const c=linkFor(id);
    if(!c?.canWrite)throw Error('信道不可写入');
    if(stamp!==undefined&&stamp!==channelStamp(c))throw Error('信道已变化，请重新选择图形');
    return c;
  }
  async function publish(id,stamp,index,shape){
    const c=writable(id,stamp);
    return publishValue(c,changeGeometry(c,index,shape));
  }
  async function publishValue(c,value){
    const link=module.config.links[c.linkIndex];
    await ctx.send(c,'write',{value,...(link.setPower!==false?{strength:link.strength}:{})},module,c.linkIndex,rev);
    toast('已提交 '+c.name);
  }
  let hiddenTools=false,lockedView=false,preferences='',followKey='',deferFollow=false,layerDirty=true;
  let visibleShapes=[],sortedFeatures=[],tileBoxes=[],originals=[],visiblePins=[],featureKey='',mapKey='';
  const size=()=>[stage?.clientWidth||800,stage?.clientHeight||540];
  // Only a map snapshot or a layer toggle changes geometry. Mouse movement
  // must not decode AFN JSON, rebuild the tile list or sort every feature.
  function syncGeometry(){
    if(!layerDirty)return;
    layerDirty=false;
    const v=values().filter(c=>c.present&&!hidden.has(c.id));
    const k=JSON.stringify(v.map(c=>[c.id,c.name,c.color,c.value]));
    if(k!==lastLayerKey){
      lastLayerKey=k;layers=v.flatMap(channelShapes);visibleShapes=layers.flatMap(p=>p.points);
    }
    const base=current(),map=JSON.stringify([active,dim,base?.version,base?.tiles.length]);
    if(mapKey!==map){
      mapKey=map;originals=base?.tiles.filter(t=>t.dimension===dim)||[];
      const key=t=>[t.x,t.z,t.scale].join(':');
      const tiles=new Map(originals.map(t=>[key(t),t]));
      for(const t of base?.previews||[])if(t.dimension===dim)tiles.set(key(t),t);
      tileBoxes=[...tiles.values()].sort((a,b)=>b.scale-a.scale);
    }
    visiblePins=pinsVisible?pins():[];
    sortedFeatures=[...layers,...visiblePins].sort((a,b)=>minimum[b.kind]-minimum[a.kind]);
    vertices=null;
    featureKey=visibleShapes.length?k:JSON.stringify([map,visiblePins.map(p=>[p.id,p.version,p.points])]);
  }
  const extents=()=>originals.flatMap(t=>[[t.x,0,t.z],[t.x+t.width*t.scale,0,t.z+t.height*t.scale]]);
  function fit(follow=false){
    syncGeometry();
    const [w,h]=size(),pins=visibleShapes.length?[]:visiblePins.flatMap(p=>p.points);
    const fixed=active===baseId()&&dim===module.config.dimension?module.config.camera:undefined;
    if(follow)center=followCamera(w,h,visibleShapes,pins,visibleShapes.length||pins.length?[]:extents(),fixed);
    else center=fitBox(tileBoxes.length?extents():[...visibleShapes,...pins],w,h,.92);
    manual=!follow;deferFollow=false;followKey=featureKey;redraw();
  }
  function updateView(force=false){
    layerDirty=true;syncGeometry();
    if(force||featureKey!==followKey){
      if(menuState||draft||drag||pinch||dirty||panel==='view')deferFollow=true;
      else fit(true);
    }
    redraw();
  }
  function resumeFollow(){
    if(deferFollow&&!menuState&&!draft&&!drag&&!pinch&&!dirty&&!dead&&panel!=='view')fit(true);
  }
  function setMode(){
    stage.classList.toggle('quiet',hiddenTools);
    stage.classList.toggle('view-locked',lockedView);
    const lock=$('[data-map=lock]',root),restore=$('[data-map=restore]',root);
    lock.ariaLabel=lockedView?'解锁交互':'锁定交互';
    lock.ariaPressed=String(lockedView);
    lock.innerHTML=icon(lockedView?'private':'unlock',18);
    restore.hidden=!hiddenTools;
    restore.ariaLabel=lockedView?'显示控件，地图已锁定':'显示控件';
    restore.innerHTML=icon(lockedView?'private':'eye',17);
    for(const el of $$('.map-tools,.magnify,.map-hud',stage))el.inert=hiddenTools;
    collapsePaint();
    for(const el of $$('.compact-paint button,.paint-tools button,.magnify button,[data-map=library],[data-map=layers],[data-map=view]',stage))el.disabled=lockedView;
    canvas.tabIndex=lockedView?-1:0;
    protectForm();targetBadge();
    canvas.ariaLabel=lockedView?'地图已锁定':'地图，方向键平移，加减号缩放';
    if(lockedView){
      cancelGesture();
      cursor=hover=null;
    }
    redraw();
  }
  function cancelGesture(){
    clearTimeout(pressTimer);lastTap=null;dismissMenu();
    for(const id of pointerIds.keys())if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id);
    pointerIds.clear();drag=pinch=null;
  }
  function focus(item){
    if(item.dimension&&item.dimension!==dim)change(active,item.dimension);
    center=fitBox(item.points,...size(),.61);
    if(item.points.length===1)center.k=clamp(center.k,1,2);
    manual=true;closePanel();redraw();
  }
  function create(){
    root.innerHTML=`<div class="map-stage">
      <canvas tabindex="0" aria-label="地图，方向键平移，加减号缩放"></canvas>
      <div class="map-tools">
        <div class="map-pack geography">${action('library','底图和维度','maps','','地图')}<span class="map-name"></span></div>
        <div class="map-pack compact-paint">${action('paint','绘图工具','edit','','','aria-expanded="false"')}</div>
        <div class="map-pack paint-tools">
          ${action('draw','点位','map','point')}${action('draw','线路','line','line')}${action('draw','区域','area','area')}${action('coord','坐标定位','aim')}
          ${action('grid','区块线','grid','','','aria-pressed="false"')}
        </div>
        <div class="map-pack map-modes">${action('layers','图层','layers')}${action('lock','锁定交互','unlock')}${action('hide','隐藏控件','conceal')}${action('full','全屏','expand')}</div>
      </div>
      <button type="button" class="icon-btn return-tools" data-map="restore" aria-label="显示控件" hidden>${icon('eye',17)}</button>
      <div class="north"><svg width="31" height="45" viewBox="0 0 31 45" aria-hidden="true"><path stroke="#233c43" stroke-width="2" fill="#fffbe9" d="M15 12L4 41l11-6 12 6z"/><path fill="#dc593d" d="M15 14L6 38l9-5z"/><path stroke="#fff" stroke-width="1.5" d="M12 9V2l6 7V2" fill="none"/></svg></div>
      <div class="map-hint" hidden></div>
      <div class="map-first" hidden>${action('first-base','同步底图','upload','','同步底图')}</div>
      <button type="button" class="map-hud" data-map="view" aria-label="编辑当前视角"><b class="location"></b><span class="ruler"></span>${icon('edit',14)}</button>
      <div class="map-pack magnify">${action('zoom','放大','add','in')}${action('center','恢复默认视角','aim')}${action('fit','全图','fit')}${action('zoom','缩小','minus','out')}</div>
      <button type="button" class="map-destination" data-map="target-list" hidden></button>
      <div class="map-context" role="menu" hidden></div>
      <div class="draft-bar map-pack" hidden></div>
    </div><aside class="atlas-dock" hidden></aside><div class="map-lock" hidden></div>`;
    canvas=$('canvas',root);stage=$('.map-stage',root);side=$('.atlas-dock',root);
    let wheelFocus=false;
    canvas.onpointerdown=e=>{down(e);wheelFocus=document.activeElement===canvas;};
    canvas.onpointermove=move;canvas.onpointerup=up;canvas.onpointercancel=cancelPointer;
    canvas.onpointerleave=()=>{wheelFocus=false;if(!drag){cursor=null;hover=null;redraw();}};
    canvas.onwheel=e=>{
      if(lockedView||editing||disabled)return;
      const board=root.closest('.board'),screen=board?.closest('.screen');
      if(board&&!root.matches(':fullscreen')&&!e.ctrlKey&&!(wheelFocus&&document.activeElement===canvas)&&
        (board.childElementCount>1||screen&&screen.scrollHeight>screen.clientHeight+1))return;
      e.preventDefault();
      zoom(Math.exp(-clamp(e.deltaY*(e.deltaMode?20:1),-150,150)*.0037),...xy(e));
    };
    canvas.ondblclick=e=>{
      if(lockedView||editing||disabled)return;
      e.preventDefault();e.stopPropagation();
      if(draft){if(draft.drawing)finishDrawing();return;}
      zoom(1.6,...xy(e));
    };
    canvas.oncontextmenu=e=>{
      if(lockedView||editing||disabled||e.shiftKey||plan&&!plan.editable)return;
      e.preventDefault();e.stopPropagation();clearTimeout(pressTimer);
      if(!menuState||e.pointerType!=='touch')contextAt(xy(e));
    };
    canvas.onkeydown=keyboard;
    root.onclick=e=>{
      const b=e.target.closest('button[data-map]');if(!b||b.disabled||editing||disabled)return;
      Promise.resolve().then(()=>dispatch(b.dataset.map,b.dataset.val,b)).catch(onError);
    };
    side.oninput=()=>{if(['save','upload','view','channel-doc'].includes(panel)){dirty=true;protectForm();}};
    side.onchange=e=>{
      const el=e.target;
      if(el.name==='pins')pinsVisible=el.checked;
      else if(el.name==='overlay'){if(el.checked)hidden.delete(el.value);else hidden.add(el.value);}
      else if(el.name==='dim'||el.name==='base'){change($('[name=base]',side)?.value??active,$('[name=dim]',side).value);return;}
      else return;
      updateView(true);
    };
    observer=new ResizeObserver(()=>{if(!manual&&!draft&&!dirty&&!drag&&!pinch)fit(true);else redraw();});
    observer.observe(stage);
    io=new IntersectionObserver(entries=>{inView=entries.at(-1).isIntersecting;if(inView)redraw();},{rootMargin:'160px'});io.observe(root);
    root.onfullscreenchange=()=>{
      const button=$('[data-map=full]',root),active=document.fullscreenElement===root;
      button.innerHTML=icon(active?'shrink':'expand');button.ariaLabel=active?'退出全屏':'全屏';
      redraw();
    };
  }
  function refresh(m,e,series,v){
    module=m;editing=e;rev=v;
    const seconds=Number(m.config.queryInterval)||0;
    const ids=[...new Set(m.config.links.map(l=>l.channel).filter(Boolean))],spec=!editing&&!dead&&seconds>0&&ids.length?seconds+'|'+ids.join(','):'';
    if(spec!==refreshSpec){
      clearInterval(refreshTimer);refreshTimer=null;refreshSpec=spec;
      if(spec&&ctx.pollChannels)refreshTimer=setInterval(()=>ctx.pollChannels(ids),seconds*1000);
    }
    if(!canvas)create();
    const prefs=JSON.stringify([m.config.showControls!==false,!!m.config.lockInteraction,editing]);
    const refreshPrefs=preferences!==prefs;
    if(refreshPrefs){
      preferences=prefs;
      hiddenTools=m.config.showControls===false;
      lockedView=!!m.config.lockInteraction;
      setMode();
    }
    const base=JSON.stringify([baseId(),m.config.dimension,m.config.camera]);
    // Keep the empty grid stable across heartbeats. A first import can arrive
    // in batches while its picker is still open, or during an AFN drawing.
    const firstBase=!!config&&!active&&ctx.s.maps.length>0;
    const reset=!firstBase&&(config!==base||!!active&&!current());
    config=base;
    if(reset){active=ctx.s.maps.length?baseId():'';dim=m.config.dimension;manual=false;draft=null;positionNode=-1;destination='';cancelGesture();closePanel();drawControls();}
    else if(firstBase){active=baseId();if(panel==='library')library();}
    const reason=lockReason(m,ctx.sources,new Map(ctx.s.gateways.map(g=>[g.id,g])),ctx.s.maps);
    disabled=!!reason&&!editing;
    const updateKey=JSON.stringify([base,prefs,editing,disabled,active,dim,m.name,m.config.showName,current()?.name,current()?.version,current()?.tiles.length,module.id,pins().map(p=>[p.id,p.version]),values().map(c=>[c.id,c.name,c.value,c.color,c.canWrite,c.present]),reason]);
    if(key===updateKey&&!reset)return;key=updateKey;
    const lock=$('.map-lock',root);lock.hidden=!disabled;lock.textContent=reason;
    stage.inert=disabled;side.inert=disabled;
    $('.map-name',root).textContent=dimensions[dim];
    $('[data-map=library]',root).innerHTML=icon('maps')+`<strong>${esc(m.config.showName===false?'':m.name)}</strong>${icon('down',14)}`;
    if(!draft&&destination&&!linkFor(destination)?.canWrite)destination='';
    if(editing||disabled||refreshPrefs&&(lockedView||hiddenTools)){cancelGesture();closePanel();draft=null;positionNode=-1;drawControls();}
    else if(panel==='layers')showLayers();
    protectForm();targetBadge();
    updateView(reset);
  }
  function change(id,dimension){
    if(id&&!ctx.s.maps.some(m=>m.id===id))return;
    active=id;dim=dimension;manual=false;draft=null;positionNode=-1;destination='';cancelGesture();drawControls();
    $('.map-name',root).textContent=dimensions[dim];
    refresh(module,editing,null,rev);fit(true);
    if(panel==='library')library();
  }
  function destroy(){
    dead=true;clearInterval(refreshTimer);refreshSpec='';cancelAnimationFrame(raf);observer?.disconnect();io?.disconnect();
    cancelGesture();
    root.onclick=null;root.onfullscreenchange=null;
    for(const item of cache.values())item.image.onload=item.image.onerror=null;
    cache.clear();canvas=null;
  }
  function redraw(){if(canvas&&!raf&&inView)raf=requestAnimationFrame(paint);}
  function look(t){
    let item=cache.get(t.id);
    if(item){
      item.frame=frame;
      if(item.failure&&Date.now()-item.failure>30000){cache.delete(t.id);item=null;}
    }
    if(!item&&loading<6){
      const image=new Image();item={image,frame};cache.set(t.id,item);loading++;
      image.decoding='async';
      const done=ok=>{loading--;item.ok=ok;item.failure=ok?0:Date.now();redraw();};
      image.onload=()=>done(true);image.onerror=()=>done(false);image.src=tileURL(t.id);
    }
    return item;
  }
  function view(){
    const [w,h]=size(),{x,z,k}=center;
    return {w,h,k,ox:w/2-x*k,oz:h/2-z*k};
  }
  function paint(){
    raf=0;if(!canvas||!ctx.s)return;
    const m=view(),{w,h,k,ox,oz}=m,dpr=Math.min(2,window.devicePixelRatio||1);
    const W=Math.round(w*dpr),H=Math.round(h*dpr);
    if(canvas.width!==W||canvas.height!==H){canvas.width=W;canvas.height=H;}
    const g=canvas.getContext('2d',{alpha:false});
    g.setTransform(dpr,0,0,dpr,0,0);
    g.fillStyle='#d0dfd1';g.fillRect(0,0,w,h);
    const step=2**Math.ceil(Math.log2(75/k)),spacing=step*k;
    g.strokeStyle='#bfd2c1';g.lineWidth=1;g.beginPath();
    for(let x=ox%spacing;x<w;x+=spacing){g.moveTo(x,0);g.lineTo(x,h);}
    for(let y=oz%spacing;y<h;y+=spacing){g.moveTo(0,y);g.lineTo(w,y);}
    g.stroke();
    const rows=tileBoxes;
    frame++;
    const boxes=rows.map(t=>({t,x:ox+t.x*k,y:oz+t.z*k,width:t.width*t.scale*k,height:t.height*t.scale*k}))
      .filter(b=>b.x+b.width>=0&&b.x<=w&&b.y+b.height>=0&&b.y<=h);
    // Coarse imagery remains underneath detailed tiles wherever a leaf is missing.
    const budget=110;
    const scales=new Set(boxes.map(b=>b.t.scale));
    const levels=new Set(boxes.filter(b=>b.t.width===512&&b.t.height===512).map(({t})=>[t.scale,t.x,t.z].join(':')));
    // Use a coarser tile only while it has enough samples for this viewport.
    const wanted=boxes.filter(({t})=>{
      for(const scale of scales){
        if(scale<=t.scale||scale*k*dpr>1)continue;
        const span=scale*512, x=Math.floor(t.x/span)*span,z=Math.floor(t.z/span)*span;
        if(t.x+t.width*t.scale<=x+span&&t.z+t.height*t.scale<=z+span&&levels.has([scale,x,z].join(':')))return false;
      }
      return true;
    });
    const visible=wanted.length<=budget?wanted:wanted.sort((a,b)=>b.t.scale-a.t.scale||
      Math.hypot(a.x+a.width/2-w/2,a.y+a.height/2-h/2)-Math.hypot(b.x+b.width/2-w/2,b.y+b.height/2-h/2)).slice(0,budget);
    let failed=0;
    for(const {t,x,y,width,height} of visible){
      const item=look(t);
      if(item?.failure)failed++;
      if(!item?.ok)continue;
      g.imageSmoothingEnabled=k*t.scale<1;
      const left=Math.round(x*dpr)/dpr,top=Math.round(y*dpr)/dpr;
      g.drawImage(item.image,left,top,Math.round((x+width)*dpr)/dpr-left,Math.round((y+height)*dpr)/dpr-top);
    }
    if(cache.size>144){
      for(const [id,item] of [...cache].sort((a,b)=>a[1].frame-b[1].frame)){
        if(cache.size<=125)break;
        if(item.frame<frame&&(item.ok||item.failure))cache.delete(id);
      }
    }
    if(chunkGrid)drawChunks(g,m);
    if(k>.5){
      g.strokeStyle='#fff8';g.lineWidth=1;
      g.beginPath();g.moveTo(ox-6,oz);g.lineTo(ox+6,oz);g.moveTo(ox,oz-6);g.lineTo(ox,oz+6);g.stroke();
    }
    const features=sortedFeatures,labels=[];
    for(const p of features){
      if((!draft?.pin||p.id!==draft.pin.id)&&(!documentPreview||p.channel!==documentPreview.channel))
        drawFeature(g,m,p,false,labels);
    }
    if(documentPreview)for(const p of documentPreview.items)drawFeature(g,m,p,true,labels);
    const snap=(draft?.drawing||positionNode>=0)&&cursor&&!drag&&!pinch?target(cursor,m):null;
    const tip=snap?path(snap.point,m):cursor;
    if(draft?.points.length){
      drawFeature(g,m,draft,true,labels);
      if(draft.drawing&&cursor&&draft.kind!=='point'&&!drag){
        const tail=path(draft.prepend?draft.points[0]:draft.points.at(-1),m);
        g.strokeStyle='#fff';g.lineWidth=2;g.setLineDash([4,3]);g.beginPath();g.moveTo(...tail);g.lineTo(...tip);g.stroke();g.setLineDash([]);
      }
    }
    labelBoxes=paintNames(g,m,labels);
    if(snap?.hit){
      g.save();g.translate(...tip);g.strokeStyle='#1f4a48';g.lineWidth=2;
      g.fillStyle=snap.hit==='vertex'?'#ffda7b':'#ecffc9';g.beginPath();g.arc(0,0,5,0,Math.PI*2);g.fill();g.stroke();
      g.beginPath();g.moveTo(-10,0);g.lineTo(10,0);g.moveTo(0,-10);g.lineTo(0,10);g.stroke();g.restore();
    }
    const [x,,z]=snap?.point||at(cursor||[w/2,h/2]);
    $('.location',root).textContent='X '+x+'   Z '+z;
    $('.ruler',root).style.width=spacing/2+'px';
    $('.ruler',root).textContent=step/2+' 格';
    const hint=$('.map-hint',root),first=$('.map-first',root);
    const missing=!plan&&!active&&!features.length&&!draft&&!documentPreview;
    first.hidden=!missing||editing||disabled||lockedView||hiddenTools||!!panel||!ctx.s.user.admin;
    hint.textContent=missing?(ctx.s.user.admin?(editing?'保存布局后可同步底图':''):'等待管理员同步底图'):
      !plan&&active&&!rows.length&&!features.length?'当前维度暂无底图':failed?'有 '+failed+' 块底图未加载':wanted.length>budget?'请放大查看详细瓦片':'';
    hint.hidden=!hint.textContent||!!draft;
    canvas.style.cursor=lockedView?'default':drag?'grabbing':positionNode>=0||draft?.drawing?'crosshair':hover?'pointer':'grab';
  }
  function at([x,y]){const {ox,oz,k}=view();return [Math.round((x-ox)/k),64,Math.round((y-oz)/k)];}
  function target(pos,m=view()){
    const source=positionNode>=0||drag?.started?{kind:'point',pin:draft?.pin}:draft||{};
    return snappedPoint(pos,m,chunkGrid,vertices??=vertexIndex(sortedFeatures),source);
  }
  function xy(e){const r=canvas.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top];}
  function zoom(factor,x,y){
    const {w,h,k}=view();
    x??=w/2;y??=h/2;
    manual=true;center.k=clamp(k*factor,.000002,20);
    center.x+=(x-w/2)*(1/k-1/center.k);
    center.z+=(y-h/2)*(1/k-1/center.k);
    redraw();
  }
  function hitAt(pos,touch=false){
    const hit=geometryHit(draft?[draft]:sortedFeatures,pos,view(),touch?16:11);
    if(hit?.node!=null||hit?.edge!=null||draft)return hit;
    for(let i=labelBoxes.length-1;i>=0;i--){
      const b=labelBoxes[i];
      if(pos[0]>=b.x&&pos[0]<=b.x+b.w&&pos[1]>=b.y&&pos[1]<=b.y+b.h&&sortedFeatures.includes(b.item))
        return {shape:b.item};
    }
    return hit;
  }
  function twoFingers(){
    const [[a,b],[c,d]]=[...pointerIds.values()];return {x:(a+c)/2,y:(b+d)/2,d:Math.max(1,Math.hypot(c-a,d-b))};
  }
  function down(e){
    if(e.button!==0||lockedView||disabled||editing)return;
    canvas.focus({preventScroll:true});
    const p=xy(e);cursor=p;pointerIds.set(e.pointerId,p);
    canvas.setPointerCapture(e.pointerId);
    clearTimeout(pressTimer);
    if(pointerIds.size>=2){drag=null;pinch=twoFingers();lastTap=null;return;}
    const touch=e.pointerType==='touch',hit=hitAt(p,touch);
    const node=!documentPreview&&hit?.node!=null&&positionNode<0&&(draft||allowed(hit.shape))&&(!dirty||panel==='save')?hit:null;
    drag={start:p,prev:p,moved:false,node,stamp:node&&!draft?stampFor(node.shape):undefined};
    if(touch&&(!plan||plan.editable))pressTimer=setTimeout(()=>{
      if(drag&&!drag.moved&&!pinch){drag=null;contextAt(p,true);}
    },510);
  }
  function move(e){
    if(lockedView||disabled||editing)return;
    const pos=xy(e);cursor=pos;
    if(pointerIds.has(e.pointerId))pointerIds.set(e.pointerId,pos);
    if(pinch&&pointerIds.size>=2){
      const p=twoFingers();center.x-=(p.x-pinch.x)/center.k;center.z-=(p.y-pinch.y)/center.k;
      zoom(p.d/pinch.d,p.x,p.y);pinch=p;
    }else if(drag&&pointerIds.has(e.pointerId)){
      if(Math.hypot(pos[0]-drag.start[0],pos[1]-drag.start[1])>5){
        drag.moved=true;clearTimeout(pressTimer);lastTap=null;
      }
      if(drag.moved){
        manual=true;
        if(drag.node){
          if(!drag.started){
            try{
              if(!draft)beginEdit(drag.node.shape,drag.stamp);
              if(!acceptFields())throw Error('请先修正图形数据');
              if(drag.node.node>=draft.points.length)throw Error('节点已更新');
              if(panel==='save')closePanel();
              checkpoint();drag.started=true;
            }catch(err){drag=null;onError(err);return;}
          }
          moveVertex(drag.node.node,pos);
        }else{
          center.x-=(pos[0]-drag.prev[0])/center.k;center.z-=(pos[1]-drag.prev[1])/center.k;
        }
        drag.prev=pos;
      }
    }else{
      hover=hitAt(pos);
      if(!draft){
        const [x,,z]=at(pos);
        const readout=$('.location',root),text='X '+x+'   Z '+z;
        if(readout.textContent!==text)readout.textContent=text;
        canvas.style.cursor=hover?'pointer':'grab';
        return;
      }
    }
    redraw();
  }
  function cancelPointer(e){
    clearTimeout(pressTimer);pointerIds.delete(e.pointerId);
    if(e.type==='pointercancel'&&drag?.started)undo();
    drag=null;if(pointerIds.size<2)pinch=null;resumeFollow();redraw();
  }
  function up(e){
    if(e.button!==0||lockedView||disabled||editing)return;
    const p=xy(e),click=drag&&!drag.moved&&!pinch,movedNode=drag?.started;
    cancelPointer(e);
    if(movedNode){drawControls();return;}
    if(!click||documentPreview||dirty&&panel!=='save'||menuState)return;
    if(positionNode>=0){
      checkpoint();moveVertex(positionNode,p);positionNode=-1;drawControls();redraw();return;
    }
    if(draft){
      if(!draft.drawing)return;
      const time=performance.now(),isDouble=lastTap&&time-lastTap.time<400&&
        Math.hypot(p[0]-lastTap.p[0],p[1]-lastTap.p[1])<(e.pointerType==='touch'?18:6);
      if(isDouble){finishDrawing();return;}
      lastTap={time,p};
      addNode(target(p).point);return;
    }
    if(stage.classList.contains('painting')){collapsePaint();return;}
    const selected=hitAt(p,e.pointerType==='touch');
    if(selected)details(selected.shape);
    else if(panel==='details')closePanel();
  }
  function keyboard(e){
    if(lockedView||disabled||editing)return;
    const steps={ArrowUp:[0,-1],ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowDown:[0,1]};
    if(Object.hasOwn(steps,e.key)){
      const [x,z]=steps[e.key];manual=true;center.x+=x*75/center.k;center.z+=z*75/center.k;redraw();
    }else if(e.key==='+'||e.key==='=')zoom(1.5);
    else if(e.key==='-')zoom(1/1.5);
    else if(e.key==='Escape'){
      if(menuState)dismissMenu();
      else if(positionNode>=0){positionNode=-1;drawControls();}
      else if(panel)closePanel();
      else if(draft)discard();
      else if(hiddenTools){hiddenTools=false;setMode();}
    }else if((e.key==='Backspace'||e.key==='z'&&e.ctrlKey)&&draft)undo();
    else if(e.key==='Enter'&&draft)finishDrawing();
    else return;
    e.preventDefault();e.stopPropagation();
  }
  function dismissMenu(){
    if(!menuState)return;
    menuState=null;
    const el=$('.map-context',stage);
    el.hidden=true;el.replaceChildren();
    document.removeEventListener('pointerdown',outsideMenu,true);
    document.removeEventListener('keydown',menuKeys,true);
    stage.classList.remove('menu-open');
    resumeFollow();
  }
  function outsideMenu(e){
    if(menuState&&!$('.map-context',stage).contains(e.target))dismissMenu();
  }
  function menuKeys(e){
    if(e.key==='Escape'){
      e.preventDefault();e.stopPropagation();dismissMenu();canvas?.focus({preventScroll:true});
    }
  }
  function contextAt(pos,touch=false){
    if(lockedView||editing||disabled||plan&&!plan.editable||documentPreview||dirty&&panel!=='save')return;
    if(panel==='save'&&!acceptFields())return;
    if(panel)closePanel();
    dismissMenu();collapsePaint();lastTap=null;
    if(hiddenTools){hiddenTools=false;setMode();}
    const match=hitAt(pos,touch),shape=match?.shape,node=match?.node,edge=match?.edge;
    const can=draft||shape&&allowed(shape);
    const point=node!=null?shape.points[node]:at(pos);
    const items=[];
    const option=(id,label,pic,blocked=false)=>items.push(action('ctx-'+id,label,pic,'',label,'role="menuitem"'+(blocked?' disabled':'')));
    if(shape&&can){
      if(node!=null){
        option('move','移动节点','move');
        if(shape.kind!=='point'){
          if(node<shape.points.length-1||shape.kind==='area')option('after','在后方插入节点','add',shape.points.length>=256);
          option('remove','删除节点','minus',shape.points.length<=minimum[shape.kind]);
        }
      }else if(edge!=null)option('insert','在此插入节点','add',shape.points.length>=256);
      if(shape.kind==='line'&&!draft?.drawing)option('extend',node===0?'从起点续画':'从终点续画','line');
    }
    if(draft){
      if(!draft.drawing&&draft.kind==='area')option('extend','继续绘制','area');
      option('done',draft.drawing?'完成绘制':'保存图形','edit',draft.points.length<minimum[draft.kind]);
      option('undo','撤销','undo',!draft.history.length);
      option('discard','取消编辑','close');
    }else if(shape){
      option('open',can?'编辑图形':'查看图形','edit');
      if(can)option('delete','删除图形','trash');
    }else{
      if(destination||canMark())for(const [kind,label] of Object.entries(kinds))option(kind,'绘制'+label,kind==='point'?'map':kind);
      else if(ctx.s.user.admin)option('upload','同步底图','upload');
      option('layers','选择图层','layers');
    }
    option('copy','复制坐标','copy');
    const el=$('.map-context',stage);
    menuState={match,pos,point,stamp:shape&&!draft?stampFor(shape):undefined};
    const channel=shape?(shape.channel||''):(draft?.channel??destination);
    const title=channel?'游戏信道 / '+(linkFor(channel)?.name||''):webLabel;
    el.innerHTML='<strong class="ellip">'+esc(title)+'</strong>'+items.join('');
    el.hidden=false;stage.classList.add('menu-open');
    const [w,h]=size();
    el.style.left=clamp(pos[0]+6,4,Math.max(4,w-el.offsetWidth-4))+'px';
    el.style.top=clamp(pos[1]+6,4,Math.max(4,h-el.offsetHeight-4))+'px';
    document.addEventListener('pointerdown',outsideMenu,true);
    document.addEventListener('keydown',menuKeys,true);
  }
  async function contextAction(act){
    if(!menuState)return;
    const {match,point,stamp}=menuState,shape=match?.shape;
    dismissMenu();
    if(act==='copy'){await navigator.clipboard.writeText(coords(point));toast('已复制坐标');return;}
    if(act==='layers'){showLayers();return;}
    if(act==='upload'){upload();return;}
    if(Object.hasOwn(kinds,act)){start(act);addNode(point);return;}
    if(act==='done'){finishDrawing();return;}
    if(act==='discard'){discard();return;}
    if(act==='undo'){undo();return;}
    if(!shape)return;
    if(!draft){
      verifySelection(shape,stamp);
      if(act==='delete'||!allowed(shape)){
        details(shape);
        if(act==='delete')confirmRemoval($('[data-map=delete]',side));
        return;
      }
      beginEdit(shape,stamp);
    }
    switch(act){
      case 'open':finishDrawing();return;
      case 'move':positionNode=match.node;break;
      case 'insert':case 'after':{
        const edge=match.edge??match.node;
        const p=insertPosition(draft.points,edge,match.t??.5);
        addNode(p,edge+1);draft.drawing=false;break;
      }
      case 'remove':
        if(draft.points.length<=minimum[draft.kind])return;
        checkpoint();draft.points.splice(match.node,1);draft.indices.splice(match.node,1);positionNode=-1;break;
      case 'extend':
        checkpoint();draft.drawing=true;draft.prepend=draft.kind==='line'&&match.node===0;positionNode=-1;break;
    }
    drawControls();redraw();canvas.focus({preventScroll:true});
  }

  function collapsePaint(){
    stage.classList.remove('painting');
    $('[data-map=paint]',stage).ariaExpanded='false';
  }
  function protectForm(){
    $('.map-destination',stage).disabled=!!draft||dirty;
    // A toolbar click must not silently discard a partially drawn route or form.
    for(const button of $$('[data-map=lock],[data-map=hide]',stage))button.disabled=!!draft||dirty;
    $('[data-map=paint]',stage).disabled=lockedView||dirty;
    for(const button of $$('[data-map=draw],[data-map=coord],[data-map=library],[data-map=view],[data-map=layers]',stage)){
      button.disabled=lockedView||dirty||!!draft&&button.dataset.map!=='coord'||
        button.dataset.map==='draw'&&!destination&&!canMark();
    }
  }
  function closePanel(){
    dismissMenu();
    documentPreview=null;
    panel='';dirty=false;side.hidden=true;side.replaceChildren();root.classList.remove('docked');
    delete side.dataset.panel;protectForm();resumeFollow();
    $$('[data-map=layers],[data-map=library],[data-map=coord]',root).forEach(b=>b.ariaPressed='false');
    redraw();
  }
  function dock(name,title,contents,save,label='保存'){
    const opened=panel===name&&!side.hidden;
    const previous=opened&&$('.dock-content',side)?.scrollTop;
    collapsePaint();
    dismissMenu();
    documentPreview=null;
    panel=name;dirty=false;side.dataset.panel=name;side.hidden=false;root.classList.add('docked');protectForm();
    $('.map-first',stage).hidden=true;
    side.innerHTML=`<div class="dock-head"><h3>${esc(title)}</h3>${action('close','关闭','close')}</div>
      <form><div class="dock-content" data-scroll>${contents}</div>
      ${save?`<footer><button class="btn primary wide" type="submit">${esc(label)}</button></footer>`:''}</form>`;
    $$('[data-map=layers],[data-map=library],[data-map=coord]',root).forEach(b=>b.ariaPressed=String(name===b.dataset.map));
    const f=$('form',side);
    if(previous)$('.dock-content',side).scrollTop=previous;
    f.onsubmit=async e=>{
      e.preventDefault();if(!save||f.ariaBusy==='true'||lockedView||editing||disabled)return;
      const fd=new FormData(f);f.ariaBusy='true';
      const target=f.elements.syncTarget;
      if(target)target.disabled=true;
      try{await save(Object.fromEntries(fd),fd);}
      catch(err){onError(err);}
      finally{f.ariaBusy='false';if(target)target.disabled=false;}
    };
    return f;
  }
  function targetBadge(){
    const badge=$('.map-destination',stage);
    const id=draft?.channel??destination;
    const channel=id&&linkFor(id);
    badge.hidden=!!plan||lockedView||!values().length;
    const caption=channel?'游戏信道 / '+channel.name:canMark()?webLabel:'选择图层';
    if(badge.textContent!==caption)badge.textContent=caption;
    badge.classList.toggle('game-source',!!channel);
    badge.disabled=!!draft||dirty;
  }
  function drawControls(){
    const bar=$('.draft-bar',root);bar.hidden=!draft;
    $$('[data-map=draw]',stage).forEach(b=>b.ariaPressed=String(draft?.kind===b.dataset.val));
    stage.classList.toggle('drawing',!!draft);
    protectForm();targetBadge();
    if(!draft){bar.replaceChildren();return;}
    const n=draft.points.length;
    const status=positionNode>=0?'点选新位置':kinds[draft.kind]+' '+n;
    bar.innerHTML=`<b>${status}</b>${action('undo','撤销','undo','','',draft.history.length?'':'disabled')}${
      draft.kind!=='point'||!n?action('coord','按坐标添加','add'):''}${
      action('done',draft.drawing?'完成绘制':'保存图形','','',draft.drawing?'完成':'保存',n>=minimum[draft.kind]?'':'disabled')}${action('discard','取消绘制','close')}`;
  }
  function stampFor(shape){return shape.channel?channelStamp(linkFor(shape.channel)):shape.version;}
  function verifySelection(shape,stamp){
    if(shape.channel){
      const c=linkFor(shape.channel);
      if(!c||channelStamp(c)!==stamp)throw Error('信道已变化，请重新选择图形');
    }else if(lookup(shape.id).version!==stamp)throw Error('标注已变化，请重新选择');
  }
  function beginEdit(shape,stamp){
    verifySelection(shape,stamp);
    if(!allowed(shape))throw Error('此图形为只读');
    start(shape.kind,shape);
  }
  function start(kind,p){
    if(plan&&!plan.editable)return;
    if(draft){toast('请先保存或取消当前绘制');return;}
    const channel=p?p.channel||'':destination;
    if(!channel&&!canMark())throw Error('请先同步底图，或选择可写的游戏信道');
    const c=channel?writable(channel):null;
    collapsePaint();
    if(hiddenTools){hiddenTools=false;setMode();}
    if(c)hidden.delete(channel);else pinsVisible=true;
    lastTap=null;positionNode=-1;
    draft={kind,channel,stamp:c?channelStamp(c):p?.version,history:[],drawing:!p,prepend:false,
      points:p?structuredClone(p.points):[],indices:p?p.points.map((_,i)=>i):[],
      label:p?.label||'',color:p?.color||c?.color||'#ee7934',textColor:p?.textColor||'',pin:p};
    manual=true;closePanel();layerDirty=true;syncGeometry();drawControls();redraw();canvas.focus({preventScroll:true});
  }
  function checkpoint(){
    const {points,indices,drawing,prepend,label,color,textColor}=draft;
    if(draft.history.length>=40)draft.history.shift();
    draft.history.push({points:points.slice(),indices:indices.slice(),drawing,prepend,label,color,textColor});
  }
  function moveVertex(index,pos){
    const {point,hit}=target(pos);
    if(hit!=='vertex')point[1]=draft.points[index][1];
    if(point.every(n=>Math.abs(n)<=30000000))draft.points[index]=point;
    redraw();
  }
  function addNode(p,index){
    if(!draft||!p.every(v=>Number.isFinite(v)&&Math.abs(v)<=30000000)){toast('坐标超出范围',true);return;}
    const at=index??(draft.prepend?0:draft.points.length);
    const same=q=>q&&q[0]===p[0]&&q[2]===p[2];
    if(draft.kind!=='point'&&(same(draft.points[at-1])||same(draft.points[at])))return;
    if(draft.points.length>=256){toast('最多 256 个节点',true);return;}
    checkpoint();
    if(draft.kind==='point'){draft.points=[p];draft.indices=[draft.indices[0]??-1];}
    else{draft.points.splice(at,0,p);draft.indices.splice(at,0,-1);}
    drawControls();redraw();
  }
  function undo(){
    if(!draft)return;
    if(panel==='save')closePanel();
    if(draft.history.length)Object.assign(draft,draft.history.pop());
    positionNode=-1;lastTap=null;drawControls();redraw();
  }
  function discard(){
    draft=null;positionNode=-1;lastTap=null;closePanel();drawControls();redraw();
  }
  function finishDrawing(){
    if(!draft||panel==='save')return;
    lastTap=null;positionNode=-1;
    if(draft.points.length<minimum[draft.kind]){toast(kinds[draft.kind]+'至少需要 '+minimum[draft.kind]+' 个节点');return;}
    draft.drawing=false;
    drawControls();redraw();pinForm();
  }
  function editView(){
    const {x,z,k}=roundedView(center);
    const bounds='required step="any" min="-30000000" max="30000000"';
    dock('view','当前视角',
      '<div class="two">'+field('中心 X','x',x,bounds,'number')+field('中心 Z','z',z,bounds,'number')+'</div>'+
      field('比例尺（像素 / 格）','k',k,'required step="any" min=".000002" max="20"','number')+
      action('center','恢复默认视角','aim','','恢复默认视角'),data=>{
        center={x:Number(data.x),z:Number(data.z),k:Number(data.k)};
        manual=true;deferFollow=false;followKey=featureKey;cursor=null;
        closePanel();redraw();
      },'应用视角');
  }
  function coordinate(){
    const add=!!draft;
    const f=dock('coord',add?'添加节点':'坐标定位',
      field('坐标','xyz','','required maxlength="50" placeholder="X,Y,Z"'),d=>{
        const point=parsePoint(d.xyz);closePanel();
        if(add)addNode(point);
        else focus({points:[point]});
      },add?'添加':'定位');
    f.elements.xyz.focus();
  }
  function readShape(e,item){
    const shape=parseEditorShape(e.points.value,item.kind);
    validateDrawing(shape);
    const same=JSON.stringify(shape.points)===JSON.stringify(item.points);
    if(!same){
      checkpoint();
      if(shape.points.length!==item.points.length)
        item.indices=shape.points.map(p=>item.indices[item.points.findIndex(q=>q.every((v,i)=>v===p[i]))]??-1);
      item.points=shape.points;
    }
    if(shape.hasLabel)e.label.value=shape.label||'';
    if(shape.hasColor)e.color.value=shape.color;
    if(shape.hasTextColor)item.textColor=shape.textColor||'';
    item.label=e.label.value;item.color=e.color.value;item.private=!!e.private?.checked;
  }
  function acceptFields(){
    if(!draft||panel!=='save')return true;
    try{readShape($('form',side).elements,draft);return true;}
    catch(err){onError(err);return false;}
  }
  function sourceChip(channel){
    const label=channel?'游戏信道 / '+(linkFor(channel)?.name||'已移除'):webLabel;
    return `<div class="map-source ellip${channel?' game-source':''}">${esc(label)}</div>`;
  }
  function pinForm(){
    if(!draft)return;
    const item=draft,old=item.pin,map=current(),dimension=dim;
    const game=!!item.channel;
    const form=dock('save',(old?'编辑':'保存')+kinds[item.kind],
      (plan?'':sourceChip(item.channel))+
      field('名称','label',item.label,(game?'':'required ')+'maxlength="128"')+
      `<div class="two">${field('颜色','color',item.color,'','color')}${old||plan||game?'':checkbox('私有','private',!!item.private)}</div>
       <label>AFN 点线面数据<textarea name="points" required maxlength="16384" rows="6" spellcheck="false">${esc(afnShapeField(item))}</textarea></label>
       ${action('resume','调整节点','move','','调整节点')}`,
      async ()=>{
        readShape(form.elements,item);
        const payload={label:item.label,color:item.color,textColor:item.textColor,points:item.points,
          version:old?.version,kind:item.kind,dimension,private:item.private};
        if(game){
          await publish(item.channel,item.stamp,old?.index,{...payload,indices:item.indices});
          if(!dead&&draft===item){hidden.delete(item.channel);discard();updateView();}
          return;
        }
        if(plan)plan.savePin(payload,old);else await ctx.mutate('maps/'+map.id+'/pins'+(old?'/'+old.id:''),old?'PATCH':'POST',{...payload,moduleId:module.id},'规划已保存');
        if(dead||draft!==item)return;
        pinsVisible=true;discard();updateView();
      },game?'写入信道':'保存');
    const e=form.elements;
    function applyField(){
      item.label=e.label.value;item.color=e.color.value;item.private=!!e.private?.checked;
      // Do not replace an invalid or still unconfirmed JSON edit.
      if(e.points.dataset.unparsed!=='true')e.points.value=afnShapeField(item);
      redraw();
    }
    e.label.oninput=applyField;e.color.oninput=applyField;
    if(e.private)e.private.onchange=applyField;
    e.points.oninput=()=>{e.points.dataset.unparsed='true';};
    e.points.onchange=()=>{
      try{
        readShape(e,item);delete e.points.dataset.unparsed;drawControls();redraw();
      }catch(error){onError(error);}
    };
    if(matchMedia('(pointer:fine)').matches)e.label.focus({preventScroll:true});
  }
  function details(p){
    pick=p;pickStamp=stampFor(p);
    const targets=values().filter(c=>c.canWrite&&c.id!==p.channel);
    pickTargets=new Map(targets.map(c=>[c.id,channelStamp(c)]));
    const can=allowed(p);
    const sender=targets.length?'<div class="map-transfer">'+select('追加到游戏信道','destination',pickList(targets),destination)+
      action('send','追加到游戏信道','send','','追加图形')+'</div>':'';
    dock('details',labelOf(p),
      `${plan?'':sourceChip(p.channel)}<div class="pair"><strong>${kinds[p.kind]}${p.kind==='point'?'':'　'+p.points.length+' 个节点'}</strong>${action('locate','定位','aim')}</div>
       <pre>${esc(pointsField(p.points))}</pre>
       <div class="row wrap">${action('copy','复制坐标','copy','','复制')}${can?action('edit','编辑图形','edit','','编辑')+action('delete','删除图形','trash'):''}</div>${sender}`);
    redraw();
  }
  function channelDocument(id){
    const c=linkFor(id);
    if(!c)throw Error('信道已被移除');
    const stamp=channelStamp(c);
    let initial=c.present?(typeof c.value==='string'?c.value:JSON.stringify(c.value)):'{"points":[],"lines":[],"areas":[]}';
    if(/^\s*[\[{]/.test(initial)){
      try{initial=prettyMap(JSON.parse(initial));}catch{/* Keep invalid source for correction. */}
    }
    const form=dock('channel-doc',c.name,
      sourceChip(id)+`<label>AFN 点线面数据<textarea name="channelValue" rows="13" spellcheck="false" required maxlength="16384" ${c.canWrite?'':'readonly'}>${esc(initial)}</textarea></label>
        <output class="channel-summary" aria-live="polite"></output>`,
      c.canWrite?async d=>{
        const live=writable(id,stamp);
        const {value}=parseChannelDocument(d.channelValue,live.color);
        await publishValue(live,value);
        if(!dead&&form.isConnected){hidden.delete(id);closePanel();updateView();}
      }:null,'写入整个信道');
    const input=form.elements.channelValue,summary=$('output',form),submit=$('[type=submit]',form);
    function preview(){
      try{
        const {value,features}=parseChannelDocument(input.value,c.color);
        const count=kind=>features.filter(p=>p.kind===kind).length;
        summary.textContent=`点 ${count('point')}　线 ${count('line')}　面 ${count('area')}　${[...value].length} / 1024`;
        summary.classList.remove('invalid');
        documentPreview={channel:id,items:features};
        if(submit)submit.disabled=false;
      }catch(err){
        summary.textContent=err.message;summary.classList.add('invalid');
        if(submit)submit.disabled=true;
        documentPreview={channel:id,items:channelShapes(c)};
      }
      redraw();
    }
    input.oninput=preview;preview();
  }
  const closedGroups=new Set();
  function layerBody(c,features){
    const id=c?.id||'',active=id===destination&&(!!id||canMark()),hiddenGroup=closedGroups.has(id);
    const visible=c?!hidden.has(id):pinsVisible,writable=c?c.canWrite:canMark();
    const name=c?c.name:webLabel;
    const toggle=`<label class="map-eye" aria-label="显示${esc(name)}"><input type="checkbox" name="${c?'overlay':'pins'}" value="${esc(id)}" aria-label="显示${esc(name)}" ${visible?'checked':''}>${icon('eye',17)}${icon('conceal',17)}</label>`;
    const draw=writable&&active&&!hiddenGroup?
      `<div class="layer-add">${Object.entries(kinds).map(([k,label])=>action('layer-draw','绘制'+label,k==='point'?'map':k,k,label)).join('')}</div>`:'';
    const list=hiddenGroup?'':features.map(p=>`<div class="layer-row">
        <button type="button" data-map="pin" data-val="${esc(p.id)}" class="layer-feature"><i style="color:${esc(p.color)}">${icon(p.kind==='point'?'map':p.kind,16)}</i><span class="ellip">${esc(labelOf(p))}</span>${p.owner?icon('private',12):''}</button>
        ${action('pin-focus','定位'+labelOf(p),'aim',p.id)}${allowed(p)?action('layer-edit','编辑'+labelOf(p),'edit',p.id):''}</div>`).join('');
    return `<section class="atlas-layer${active?' chosen':''}${c?' in-game':''}">
      <header>${action('layer-toggle',(hiddenGroup?'展开':'收起')+name,hiddenGroup?'right':'down',id,'','aria-expanded="'+!hiddenGroup+'"')}
        <button class="layer-target" type="button" data-map="${writable?'choose-layer':'layer-toggle'}" data-val="${esc(id)}" aria-pressed="${active}">
          <b class="ellip">${esc(name)}</b><small>${features.length}</small>${!writable?'<em>只读</em>':active?'<em>当前</em>':''}</button>
        ${c?action('signal','定位信道图形','aim',id,'',features.length?'':'disabled'):''}${toggle}
      </header>${draw}${c&&!hiddenGroup?'<div class="layer-data">'+action('channel-doc',(c.canWrite?'编辑':'查看')+'信道数据','',id,(c.canWrite?'编辑':'查看')+'信道数据')+'</div>':''}${list?'<div class="pin-list">'+list+'</div>':''}
    </section>`;
  }
  function showLayers(){
    const rows=values();
    dock('layers','图层',
      (rows.length?'<div class="layer-section">'+icon('signal',16)+'游戏信道</div>'+
        rows.map(c=>layerBody(c,channelShapes(c))).join(''):'')+
      (plan?'':'<div class="layer-section web">'+icon('maps',16)+'仅网页可见</div>')+layerBody(null,pins()));
  }
  function reveal(p){
    if(p.channel)hidden.delete(p.channel);else pinsVisible=true;
    layerDirty=true;syncGeometry();redraw();
  }
  function confirmRemoval(button){
    const act=button.dataset.map;
    button.outerHTML=action(act==='delete'?'confirm-delete':'confirm-drop','确认移除','trash','','确认移除');
  }
  function library(){
    const m=current(),can=ctx.s.user.admin;
    dock('library','底图和维度',(!m?'':can?select('底图','base',pickList(ctx.s.maps),active):'<strong class="ellip">'+esc(m.name)+'</strong>')+
      select('维度','dim',dimensions,dim)+action('view','编辑当前视角','aim','','当前视角')+
      (can||m?action('upload','同步底图',m?'refresh':'upload','','同步底图'):'<small>等待管理员同步底图</small>')+
      (can&&m&&!m.hasPins&&!m.pins.length&&ctx.s.maps.length>1?action('drop-map','移除底图','trash','','移除底图'):''));
  }
  function upload(makeNew=false){
    const admin=ctx.s.user.admin,map=makeNew?null:current();
    if(!map&&!admin)throw Error('只有管理员可以新建底图');
    const form=dock('upload','同步底图',
      (admin?(current()?select('同步到','syncTarget',{current:current().name,new:'新建底图'},map?'current':'new'):'')+
        (!map?field('地图名称','name','','required maxlength="56"'):''):'<strong class="ellip">'+esc(map.name)+'</strong>')+
      directoryFields+(admin&&map?checkbox('替换本次上传的维度','replace',false):''),
      async d=>{
        const result=await directory.upload({title:map?.name||d.name,dimension:admin?dim:'overworld',replace:!!(admin&&map&&d.replace)});
        await ctx.refresh();
        if(dead)return;
        toast(!result.count&&!result.waypoints?'底图已是最新':'已更新 '+result.count+' 块瓦片'+(result.waypoints?'，'+result.waypoints+' 个路标':'')+(result.unchanged?'，跳过 '+result.unchanged+' 个文件':''));
        const m=ctx.s.maps.find(m=>m.id===result.id);
        if(!form.isConnected)return;
        closePanel();
        const nextDim=m?.tiles.some(t=>t.dimension===dim)?dim:(m?.tiles[0]?.dimension||dim);
        if(active!==result.id||!map&&nextDim!==dim)change(result.id,nextDim);
        else updateView();
      },'同步');
    const directory=folderPicker(ctx,form,map,dim,module.id);
    if(form.elements.syncTarget)form.elements.syncTarget.onchange=()=>upload(form.elements.syncTarget.value==='new');
  }
  async function dispatch(act,val,button){
    if(plan&&(['library','send','signal','first-base','upload','drop-map','confirm-drop','full'].includes(act)||
      !plan.editable&&['draw','paint','edit','delete','confirm-delete'].includes(act)))return;
    if(lockedView&&!['hide','restore','lock','full'].includes(act))return;
    if((draft||dirty)&&['lock','hide'].includes(act))return;
    if(act.startsWith('ctx-'))return contextAction(act.slice(4));
    if(act==='target-list')act='layers';
    if(act===panel&&act!=='save'){closePanel();return;}
    if(draft&&['library','layers'].includes(act)){toast('请先完成或取消当前绘制');return;}
    switch(act){
      case 'paint':{
        const next=!stage.classList.contains('painting');
        closePanel();stage.classList.toggle('painting',next);
        button.ariaExpanded=String(next);break;
      }
      case 'lock':
        closePanel();lockedView=!lockedView;setMode();break;
      case 'hide':case 'restore':
        closePanel();hiddenTools=act==='hide';setMode();
        $(hiddenTools?'[data-map=restore]':'[data-map=hide]',stage).focus({preventScroll:true});
        break;
      case 'view':editView();break;
      case 'full':
        if(document.fullscreenElement===root)await document.exitFullscreen();
        else if(document.fullscreenEnabled)await root.requestFullscreen();
        else root.closest('.module').classList.toggle('full-map');
        break;
      case 'library':library();break;
      case 'layers':showLayers();break;
      case 'resume':if(!acceptFields())return;closePanel();canvas.focus({preventScroll:true});break;
      case 'close':closePanel();break;
      case 'zoom':zoom(val==='in'?1.6:1/1.6);break;
      case 'fit':fit();break;
      case 'center':closePanel();fit(true);break;
      case 'grid':chunkGrid=!chunkGrid;button.ariaPressed=String(chunkGrid);redraw();break;
      case 'channel-doc':channelDocument(val);break;
      case 'layer-toggle':if(closedGroups.has(val))closedGroups.delete(val);else closedGroups.add(val);showLayers();break;
      case 'choose-layer':
        if(val){writable(val);hidden.delete(val);}else pinsVisible=true;
        destination=val;closedGroups.delete(val);updateView();targetBadge();showLayers();break;
      case 'layer-draw':case 'draw':if(!draft)start(val);break;
      case 'undo':undo();break;
      case 'done':finishDrawing();break;
      case 'discard':discard();break;
      case 'coord':coordinate();break;
      case 'pin':details(lookup(val));break;
      case 'pin-focus':{const p=lookup(val);reveal(p);focus(p);break;}
      case 'layer-edit':{const p=lookup(val);reveal(p);beginEdit(p,stampFor(p));finishDrawing();break;}
      case 'locate':verifySelection(pick,pickStamp);reveal(pick);focus(pick);break;
      case 'edit':beginEdit(pick,pickStamp);finishDrawing();break;
      case 'copy':await navigator.clipboard.writeText(pointsField(pick.points));toast('已复制坐标');break;
      case 'signal':{
        const c=values().find(c=>c.id===val),points=c?channelShapes(c).flatMap(p=>p.points):[];
        if(!points.length)throw Error('暂无信道图形');
        hidden.delete(val);updateView();focus({dimension:c.dimension,points});break;
      }
      case 'send':{
        const id=$('[name=destination]',side).value;
        verifySelection(pick,pickStamp);
        if(!pickTargets.has(id))throw Error('请先选择可写入的信道');
        button.disabled=true;
        try{
          await publish(id,pickTargets.get(id),null,pick);
          if(!dead&&button.isConnected)closePanel();
        }finally{button.disabled=false;}
        break;
      }
      case 'first-base':case 'upload':upload();break;
      case 'delete':case 'drop-map':confirmRemoval(button);break;
      case 'confirm-delete':
        verifySelection(pick,pickStamp);
        if(!allowed(pick))throw Error('此图形为只读');
        button.disabled=true;
        try{
          if(plan){plan.removePin(pick);updateView();}
          else if(pick.channel)await publish(pick.channel,pickStamp,pick.index,null);
          else await ctx.mutate('maps/'+active+'/pins/'+pick.id,'DELETE',{version:pick.version,moduleId:module.id},'规划已删除');
          if(!dead&&button.isConnected)closePanel();
        }finally{button.disabled=false;}
        break;
      case 'confirm-drop':{
        const id=active;
        await ctx.mutate('maps/'+id,'DELETE',{version:current().version},'底图已删除');
        if(!dead){closePanel();change(ctx.s.maps[0].id,'overworld');}
        break;
      }
    }
  }
  return {refresh,destroy,suspend(){clearInterval(refreshTimer);refreshTimer=null;refreshSpec='';},dirty:()=>dirty||!!draft?.points.length,camera:()=>roundedView(center)};
}
