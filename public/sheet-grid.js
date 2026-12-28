import {$,$$,icon,esc,options,toast,errorText} from './ui.js';
import {keyOf,rowKey,colKey,letters,address,range,empty,clamp,fonts,css,encodeRows,decodeRows,offsets,indexAt} from './sheet-model.js';

const H=32,W=48;
const btn=(action,label,art)=>'<button type="button" data-op="'+action+'" aria-label="'+label+'">'+art+'</button>';
const swatch=(key,name,art)=>'<label class="sheet-ink">'+art+'<input type="color" data-style="'+key+'" aria-label="'+name+'"></label>';
const pick=(key,name,values)=>'<select aria-label="'+name+'" data-style="'+key+'">'+options(values,Object.keys(values)[0])+'</select>';
const sizes=Object.fromEntries([9,10,11,12,13,14,15,16,18,20,22,24,28,32,36,40,48].map(v=>[v,v]));
const flags=['bold','italic','underline','strike','wrap'];
const gap='<i class="sheet-gap"></i>';
const tools=btn('undo','撤销',icon('undo',16))+btn('redo','重做',icon('redo',16))+gap+
  pick('font','字体',fonts)+pick('size','字号',sizes)+gap+
  btn('bold','加粗','<b>B</b>')+btn('italic','斜体','<em>I</em>')+btn('underline','下划线','<u>U</u>')+btn('strike','删除线','<s>S</s>')+
  swatch('color','字体颜色','<b>A</b>')+swatch('bg','填充颜色',icon('bucket',17))+gap+
  ['align','center','alignRight'].map((v,i)=>btn(['left','center','right'][i],['左对齐','居中','右对齐'][i],icon(v,17))).join('')+
  btn('wrap','自动换行','<svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M2 4h16M2 9h13a3 3 0 0 1 0 6h-5m3-3-3 3 3 3M2 15h5"/></svg>')+
  btn('reset','清除格式',icon('erase',17));
export const gridMarkup='<div class="sheet-strip"><output class="sheet-address"></output><div class="sheet-tools">'+tools+'</div></div>'+
  '<div class="oa-sheet-grid" tabindex="0" role="grid" aria-label="项目工作表"><div class="sheet-plane">'+
  '<div class="oa-sheet-corner" data-axis="all" aria-label="全选"></div><div class="oa-sheet-colheads"></div><div class="oa-sheet-rowheads"></div>'+
  '<div class="sheet-space"><div class="oa-sheet-cells"></div><div class="sheet-selection"><i></i></div><textarea spellcheck="false" aria-label="编辑单元格" class="sheet-input" maxlength="2000" hidden></textarea></div></div></div>';

export function sheetGrid(top,book,notify,save){
  const get=s=>$(s,top),grid=get('.oa-sheet-grid'),plane=get('.sheet-plane'),cells=get('.oa-sheet-cells');
  const cols=get('.oa-sheet-colheads'),rows=get('.oa-sheet-rowheads'),selection=get('.sheet-selection'),input=get('.sheet-input');
  const strip=get('.sheet-strip'),bar=get('.sheet-tools'),name=get('.sheet-address');
  const menu=document.createElement('div');menu.className='sheet-menu';menu.hidden=true;document.body.append(menu);
  const controller=new AbortController(),signal=controller.signal;
  let sheet,writable=false,xs,ys,anchor={r:0,c:0},end=anchor,drag,frame=0,auto=0,cached=null,edit=null,clip=null,lastTap=null,merges=[],mergeOps=[];
  const read=(r,c)=>book.read(keyOf(r,c));
  const bounds=()=>range(anchor,end);
  const box=(el,x,y,w,h)=>Object.assign(el.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px'});
  const contain=({r,c})=>({r:clamp(r,0,sheet.rows-1),c:clamp(c,0,sheet.cols-1)});
  function metric(){
    const width=c=>book.read(colKey(c)),height=r=>book.read(rowKey(r));
    xs=offsets(sheet.cols,i=>drag?.axis==='w'&&drag.index===i?drag.size:width(i));
    ys=offsets(sheet.rows,i=>drag?.axis==='h'&&drag.index===i?drag.size:height(i));
    plane.style.width=(W+xs.at(-1))+'px';plane.style.height=(H+ys.at(-1))+'px';
    cached=null;
  }
  function paint(force=false){
    if(!sheet)return;
    const y=indexAt(ys,grid.scrollTop),bottom=indexAt(ys,grid.scrollTop+grid.clientHeight-H);
    const x=indexAt(xs,grid.scrollLeft),right=indexAt(xs,grid.scrollLeft+grid.clientWidth-W);
    if(!force&&cached&&y>=cached.first&&bottom<=cached.last&&x>=cached.start&&right<=cached.stop)return;
    const first=Math.max(0,y-3),last=Math.min(sheet.rows-1,bottom+3);
    const start=Math.max(0,x-2),stop=Math.min(sheet.cols-1,right+2);
    cached={first,last,start,stop};
    const columns=[],lines=[],tiles=[];
    for(let c=start;c<=stop;c++)columns.push('<div class="oa-sheet-colhead" data-axis="c" data-i="'+c+'" style="left:'+xs[c]+'px;width:'+(xs[c+1]-xs[c])+'px">'+letters(c)+(writable?'<i data-resize="w"></i>':'')+'</div>');
    for(let r=first;r<=last;r++){
      const y=ys[r],h=ys[r+1]-y;
      lines.push('<div class="oa-sheet-rowhead" data-axis="r" data-i="'+r+'" style="top:'+y+'px;height:'+h+'px">'+(r+1)+(writable?'<i data-resize="h"></i>':'')+'</div>');
      for(let c=start;c<=stop;c++){
        const merged=merges.find(m=>r>=m.r&&r<=m.endR&&c>=m.c&&c<=m.endC);
        if(merged&&(r!==merged.r||c!==merged.c))continue;
        const k=keyOf(r,c),cell=book.read(k),endX=merged?.endC??c,endY=merged?.endR??r;
        tiles.push('<div role="gridcell" aria-rowindex="'+(r+1)+'" aria-colindex="'+(c+1)+'" class="oa-sheet-cell'+(book.pending.has(k)?' changed':'')+'" data-r="'+r+'" data-c="'+c+'" style="left:'+xs[c]+'px;top:'+y+'px;width:'+(xs[endX+1]-xs[c])+'px;height:'+(ys[endY+1]-ys[r])+'px;'+css(cell.style)+'"><span>'+esc(cell.val)+'</span></div>');
      }
    }
    cols.innerHTML=columns.join('');rows.innerHTML=lines.join('');cells.innerHTML=tiles.join('');
    highlight();
  }
  function highlight(){
    const {r,c,endR,endC}=bounds();
    box(selection,xs[c],ys[r],xs[endC+1]-xs[c],ys[endR+1]-ys[r]);
    selection.classList.toggle('multi',r!==endR||c!==endC);
    if(edit){const m=merges.find(v=>edit.r>=v.r&&edit.r<=v.endR&&edit.c>=v.c&&edit.c<=v.endC);box(input,xs[edit.c],ys[edit.r],xs[(m?.endC??edit.c)+1]-xs[edit.c],ys[(m?.endR??edit.r)+1]-ys[edit.r]);}
    for(const el of $$('[data-i]',plane)){
      const i=+el.dataset.i;
      el.classList.toggle('selected',el.dataset.axis==='r'?i>=r&&i<=endR:i>=c&&i<=endC);
    }
    name.textContent=address({r,c})+(r===endR&&c===endC?'':':'+address({r:endR,c:endC}));
  }
  function toolbar(){
    const style=read(anchor.r,anchor.c).style;
    for(const b of $$('button[data-op]',bar)){
      const k=b.dataset.op;
      b.disabled=!writable||(k==='undo'||k==='redo')&&!book[k].length;
      if(flags.includes(k))b.setAttribute('aria-pressed',String(!!style[k]));
      else if(['left','center','right'].includes(k))b.setAttribute('aria-pressed',String((style.align||'left')===k));
    }
    for(const el of $$('[data-style]',bar)){
      const k=el.dataset.style;el.disabled=!writable;
      const v=style[k]??({size:14,font:'sans',color:'#253d46',bg:'#fffdf7'})[k];
      if(k==='size'&&!sizes[v]&&![...el.options].some(a=>+a.value===v))el.add(new Option(v,v));
      el.value=String(v);
      if(el.type==='color')el.parentElement.style.setProperty('--ink-line',el.value);
    }
  }
  function reveal(pos){
    const {r,c}=pos;
    if(ys[r+1]>grid.scrollTop+grid.clientHeight-H)grid.scrollTop=ys[r+1]-grid.clientHeight+H;
    if(xs[c+1]>grid.scrollLeft+grid.clientWidth-W)grid.scrollLeft=xs[c+1]-grid.clientWidth+W;
    if(ys[r]<grid.scrollTop)grid.scrollTop=ys[r];
    if(xs[c]<grid.scrollLeft)grid.scrollLeft=xs[c];
    paint();
  }
  function select(a,b=a,show=false){
    anchor=contain(a);end=contain(b);
    if(show)reveal(end);
    highlight();toolbar();
  }
  function update(meta,enabled,reset=false){
    sheet=meta;writable=enabled;plane.hidden=strip.hidden=!meta;
    if(!meta||reset||!enabled){input.hidden=menu.hidden=true;edit=null;drag=null;}
    if(!meta){cols.replaceChildren();rows.replaceChildren();cells.replaceChildren();return;}
    if(reset){anchor=end={r:0,c:0};lastTap=null;mergeOps=[];}
    if(reset||!sheet||sheet.id!==meta.id||!mergeOps.length)merges=(meta.merges||[]).map(v=>({...v}));
    anchor=contain(anchor);end=contain(end);
    grid.setAttribute('aria-rowcount',meta.rows);grid.setAttribute('aria-colcount',meta.cols);
    grid.setAttribute('aria-readonly',String(!writable));
    metric();paint();toolbar();
  }
  function changed(size=false){
    if(size)metric();
    paint(true);toolbar();notify();
  }
  function batch(updates,size=false){
    if(writable&&book.apply(updates))changed(size);
  }
  function mergeSelection(unmerge=false){
    const b=bounds(),overlap=m=>m.r<=b.endR&&m.endR>=b.r&&m.c<=b.endC&&m.endC>=b.c;
    if(unmerge){
      const removed=merges.filter(overlap);
      if(!removed.length)return;
      merges=merges.filter(m=>!removed.includes(m));
      mergeOps.push(...removed.map(m=>({op:'unmerge',...m})));changed();return;
    }
    if(b.r===b.endR&&b.c===b.endC)throw Error('至少选择两个单元格');
    if(merges.some(overlap))throw Error('合并范围与已有合并重叠');
    merges.push({...b});mergeOps.push({op:'merge',...b});changed();
  }
  function transform(fn){
    const {r,c,endR,endC}=bounds(),out=[];
    for(let i=r;i<=endR;i++)for(let j=c;j<=endC;j++)out.push([keyOf(i,j),fn(read(i,j),i,j)]);
    batch(out);
  }
  function format(k,v){
    transform(cell=>{const style={...cell.style};
      if(v===false)delete style[k];else style[k]=v;
      return {val:cell.val,style};
    });
  }
  function focus(){grid.focus({preventScroll:true});}
  function openInput(init){
    if(!writable||edit)return;
    const cell=read(anchor.r,anchor.c);
    edit={...anchor,original:cell};end=anchor;reveal(anchor);
    input.style.cssText=css(cell.style);input.value=init??cell.val;
    input.hidden=false;highlight();input.focus({preventScroll:true});
    input.selectionStart=input.selectionEnd=input.value.length;
  }
  function commit(cancel=false){
    if(!edit)return;
    const {r,c,original}=edit;edit=null;input.hidden=true;
    if(!cancel)batch([[keyOf(r,c),{val:input.value,style:original.style},original]]);
    notify();
  }
  input.onblur=()=>commit();input.oninput=notify;
  function copied(){
    const {r,c,endR,endC}=bounds(),data=[];
    for(let i=r;i<=endR;i++){
      const line=[];
      for(let j=c;j<=endC;j++)line.push(read(i,j));
      data.push(line);
    }
    return {text:encodeRows(data.map(row=>row.map(cell=>cell.val))),data};
  }
  function paste(text,plain=false){
    if(!writable)return;
    const styled=!plain&&clip&&clip.text===text.replace(/\r\n/g,'\n');
    const data=styled?clip.data:decodeRows(text);
    const {r,c,endR,endC}=bounds(),cols=Math.max(...data.map(a=>a.length));
    const nr=endR-r+1,nc=endC-c+1,tile=nr%data.length===0&&nc%cols===0;
    const h=tile?nr:data.length,w=tile?nc:cols;
    if(r+h>sheet.rows||c+w>sheet.cols)throw Error('粘贴范围超过工作表');
    const out=[];
    for(let i=0;i<h;i++)for(let j=0;j<w;j++){
      const value=data[i%data.length][j%cols]??'',cell=read(r+i,c+j);
      const val=styled?value.val:value;
      if(val.length>2000)throw Error('每格最多 2000 个字符');
      out.push([keyOf(r+i,c+j),{val,style:styled?value.style:cell.style}]);
    }
    batch(out);select({r,c},{r:r+h-1,c:c+w-1});
  }
  function clipboard(e){
    if(!sheet||edit||e.target!==grid)return;
    e.preventDefault();
    try{
      if(e.type==='paste'){paste(e.clipboardData.getData('text/plain'));return;}
      clip=copied();e.clipboardData.setData('text/plain',clip.text);
      if(e.type==='cut'&&writable)transform(()=>empty);
    }catch(err){errorText(err);}
  }
  for(const t of ['copy','cut','paste'])grid.addEventListener(t,clipboard);
  function resize(axis,i,value){
    const row=axis==='h',k=row?rowKey:colKey,{r,c,endR,endC}=bounds();
    const many=row?c===0&&endC===sheet.cols-1&&i>=r&&i<=endR:r===0&&endR===sheet.rows-1&&i>=c&&i<=endC;
    const first=many?(row?r:c):i,last=many?(row?endR:endC):i;
    const out=[];for(let n=first;n<=last;n++)out.push([k(n),value]);
    batch(out,true);metric();paint();
  }
  function fitAxis(axis,i){
    const row=axis==='h';
    const measure=document.createElement('span');
    measure.className='sheet-measure';document.body.append(measure);
    let size=row?34:48;
    for(let n=0;n<(row?sheet.cols:sheet.rows);n++){
      const cell=row?read(i,n):read(n,i);if(!cell.val)continue;
      measure.style.cssText=css(cell.style);if(!row)measure.style.whiteSpace="pre";measure.textContent=cell.val;
      if(row)measure.style.width=(xs[n+1]-xs[n]-16)+'px';
      size=Math.max(size,row?measure.offsetHeight+10:measure.offsetWidth+19);
      if(size>=(row?360:600))break;
    }
    measure.remove();resize(axis,i,Math.min(size,row?360:600));
  }
  function fill(down){
    const {r,c}=bounds();
    transform((_,i,j)=>down?read(r,j):read(i,c));
  }
  // Keep the manager's row/column limits. Inserting must never truncate data.
  function shiftAxis(row,insert){
    const area=bounds(),n=row?sheet.rows:sheet.cols,m=row?sheet.cols:sheet.rows;
    const start=row?area.r:area.c,count=(row?area.endR:area.endC)-start+1;
    const key=row?keyOf:(i,j)=>keyOf(j,i),dimension=row?rowKey:colKey,base=row?34:120;
    if(insert){
      for(let i=n-count;i<n;i++){
        if(book.read(dimension(i))!==base)throw Error('表尾已有自定义尺寸，请先扩大表格');
        for(let j=0;j<m;j++){
          const cell=book.read(key(i,j));
          if(cell.val||Object.keys(cell.style).length)throw Error('表尾已有内容，请先扩大表格');
        }
      }
    }
    const out=[];
    for(let i=start;i<n;i++){
      const source=i+(insert?-count:count),inside=source>=start&&source<n;
      out.push([dimension(i),inside?book.read(dimension(source)):base]);
      for(let j=0;j<m;j++)out.push([key(i,j),inside?book.read(key(source,j)):empty]);
    }
    batch(out,true);
  }
  async function run(op){
    if(!sheet)return;
    commit();menu.hidden=true;focus();
    if(!writable&&op!=='copy'&&op!=='all')return;
    try{
      if(flags.includes(op)){format(op,!read(anchor.r,anchor.c).style[op]);return;}
      if(['left','center','right'].includes(op)){format('align',op);return;}
      const id=sheet.id,token=name.textContent;
      switch(op){
        case 'edit':openInput();break;
        case 'undo':case 'redo':book.history(op==='undo');changed(true);break;
        case 'all':select({r:0,c:0},{r:sheet.rows-1,c:sheet.cols-1});break;
        case 'clear':transform(cell=>({val:'',style:cell.style}));break;
        case 'reset':transform(cell=>({val:cell.val,style:{}}));break;
        case 'merge':mergeSelection(false);break;
        case 'unmerge':mergeSelection(true);break;
        case 'empty':transform(()=>empty);break;
        case 'down':case 'rightward':fill(op==='down');break;
        case 'addRow':case 'addCol':case 'deleteRow':case 'deleteCol':shiftAxis(op.endsWith('Row'),op.startsWith('add'));break;
        case 'fitW':fitAxis('w',anchor.c);break;
        case 'fitH':fitAxis('h',anchor.r);break;
        case 'copy':case 'cut':{
          const next=copied();
          try{await navigator.clipboard.writeText(next.text);}
          catch{clip=next;toast('已复制到表格内，请用右键粘贴');break;}
          if(signal.aborted||sheet?.id!==id)return;
          clip=next;
          if(op==='cut'&&writable&&name.textContent===token&&copied().text===next.text)transform(()=>empty);
          break;
        }
        case 'paste':case 'plain':{
          let text;
          try{text=await navigator.clipboard.readText();}
          catch{if(!clip)throw Error('请按 Ctrl+V 粘贴');text=clip.text;}
          if(!signal.aborted&&sheet?.id===id&&name.textContent===token)paste(text,op==='plain');
          break;
        }
      }
    }catch(err){errorText(err);}
  }
  const entries=[
    ['edit','编辑','F2'],['cut','剪切','Ctrl X'],['copy','复制','Ctrl C'],['paste','粘贴','Ctrl V'],['plain','仅粘贴值'],
    ['down','向下填充','Ctrl D'],['rightward','向右填充','Ctrl R'],
    ['clear','清除内容','Del'],['reset','清除格式'],['merge','合并单元格'],['unmerge','取消合并'],['empty','全部清除'],['fitW','自动列宽'],['fitH','自动行高'],['all','全选','Ctrl A']
  ];
  function popup(x,y,axis){
    const a=bounds();
    const actions=axis==='r'?[['addRow','在上方插入行'],['deleteRow','删除行'],['fitH','自动行高']]:
      axis==='c'?[['addCol','在左侧插入列'],['deleteCol','删除列'],['fitW','自动列宽']]:[];
    const list=actions.length?[...actions,...entries.filter(([op])=>!['fitW','fitH','edit','down','rightward'].includes(op))]:entries;
    menu.innerHTML=list.filter(([k])=>(writable||['all','copy'].includes(k))&&(k!=='down'||a.r<a.endR)&&(k!=='rightward'||a.c<a.endC))
      .map(([k,label,hint])=>'<button data-op="'+k+'">'+label+'<small>'+(hint||'')+'</small></button>').join('');
    menu.hidden=false;menu.style.left=clamp(x,6,innerWidth-menu.offsetWidth-6)+'px';
    menu.style.top=clamp(y,6,innerHeight-menu.offsetHeight-6)+'px';
  }
  bar.onmousedown=e=>{if(e.target.closest('button'))e.preventDefault();};
  bar.onclick=menu.onclick=e=>{const target=e.target.closest('[data-op]');if(target)run(target.dataset.op);};
  bar.onchange=e=>{const el=e.target,k=el.dataset.style;if(!k||!writable)return;
    commit();format(k,k==='size'?Number(el.value):el.value);focus();};
  document.addEventListener('pointerdown',e=>{if(!menu.contains(e.target))menu.hidden=true;},{signal,capture:true});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!menu.hidden){menu.hidden=true;focus();}},{signal});
  function move(dr,dc,extend){
    const at=extend?end:anchor;
    const next=contain({r:at.r+dr,c:at.c+dc});
    select(extend?anchor:next,next,true);
  }
  grid.onkeydown=e=>{
    if(!sheet||e.isComposing)return;
    const mod=e.ctrlKey||e.metaKey,k=e.key.toLowerCase(),shift=e.shiftKey;
    if(mod&&k==='s'){e.preventDefault();commit();save();return;}
    if(edit){
      if(k==='escape'){e.preventDefault();commit(true);focus();}
      else if(k==='tab'||k==='enter'&&!e.altKey&&!mod){
        e.preventDefault();commit();focus();const d=shift?-1:1;move(k==='enter'?d:0,k==='tab'?d:0);
      }
      return;
    }
    if(mod){
      const op=({a:'all',z:shift?'redo':'undo',y:'redo',b:'bold',i:'italic',u:'underline',d:'down',r:'rightward'})[k];
      if(op){e.preventDefault();run(op);return;}
      if(k===' '){e.preventDefault();select({r:0,c:anchor.c},{r:sheet.rows-1,c:anchor.c});return;}
      if(!k.startsWith('arrow')&&k!=='home'&&k!=='end')return;
    }
    if(e.altKey)return;
    if(k===' '&&shift){e.preventDefault();select({r:anchor.r,c:0},{r:anchor.r,c:sheet.cols-1});return;}
    const dir={arrowup:[-1,0],arrowdown:[1,0],arrowleft:[0,-1],arrowright:[0,1]}[k];
    if(dir){e.preventDefault();move(dir[0]*(mod?sheet.rows:1),dir[1]*(mod?sheet.cols:1),shift);return;}
    if(k==='home'||k==='end'||k==='pageup'||k==='pagedown'){
      e.preventDefault();const at=shift?end:anchor,last=k==='end';
      const pos=k.startsWith('page')?{r:indexAt(ys,ys[at.r]+(k==='pageup'?-1:1)*(grid.clientHeight-H)),c:at.c}:
        {r:mod?(last?sheet.rows-1:0):at.r,c:last?sheet.cols-1:0};
      select(shift?anchor:pos,pos,true);return;
    }
    if(k==='tab'){e.preventDefault();move(0,shift?-1:1);return;}
    if(k==='delete'||k==='backspace'){e.preventDefault();run('clear');return;}
    if(k==='f2'||k==='enter'){e.preventDefault();openInput();return;}
    if(k==='contextmenu'||shift&&k==='f10'){e.preventDefault();const b=selection.getBoundingClientRect();popup(b.left+10,b.top+15);return;}
    if(e.keyCode===229||k==='process'){openInput('');return;}
    if(e.key.length===1){e.preventDefault();openInput(e.key);}
  };
  function atPoint(x,y){
    const b=grid.getBoundingClientRect();
    return {c:indexAt(xs,x-b.left+grid.scrollLeft-W),r:indexAt(ys,y-b.top+grid.scrollTop-H)};
  }
  function target(e){
    const cell=e.target.closest('.oa-sheet-cell'),head=e.target.closest('[data-axis]');
    if(!cell&&!head)return;
    const axis=head?.dataset.axis||'cell',i=+head?.dataset.i;
    const a=cell?{r:+cell.dataset.r,c:+cell.dataset.c}:{r:axis==='r'?i:0,c:axis==='c'?i:0};
    return {axis,i,a};
  }
  function expand(axis,a,b){
    if(axis==='all')return select({r:0,c:0},{r:sheet.rows-1,c:sheet.cols-1});
    if(axis==='r')return select({...a,c:0},{...b,c:sheet.cols-1});
    if(axis==='c')return select({...a,r:0},{...b,r:sheet.rows-1});
    select(a,b);
  }
  function track(){
    auto=0;
    if(!drag||drag.size!=null)return;
    const b=grid.getBoundingClientRect(),{x,y,axis}=drag;
    const speed=(v,min,max)=>clamp(v<min?v-min:v>max?v-max:0,-32,32);
    const dx=axis==='r'?0:speed(x,b.left+W,b.left+grid.clientWidth);
    const dy=axis==='c'?0:speed(y,b.top+H,b.top+grid.clientHeight);
    const prevL=grid.scrollLeft,prevT=grid.scrollTop;
    grid.scrollLeft+=dx;grid.scrollTop+=dy;
    const pos=atPoint(x,y);
    if(drag.fill){
      const b=drag.fill;
      const row=Math.max(0,pos.r-b.endR)>=Math.max(0,pos.c-b.endC);
      const next={r:row?Math.max(pos.r,b.endR):b.endR,c:row?b.endC:Math.max(pos.c,b.endC)};
      if(next.r!==end.r||next.c!==end.c)select({r:b.r,c:b.c},next);
    }else if(pos.r!==end.r||pos.c!==end.c)expand(axis,anchor,pos);
    if(prevL!==grid.scrollLeft||prevT!==grid.scrollTop)auto=requestAnimationFrame(track);
  }
  grid.onpointerdown=e=>{
    if(!sheet||!e.isPrimary||e.button||e.target===input)return;
    const t=target(e),handle=e.target.closest('.sheet-selection i');if(!t&&!handle)return;
    const resize=e.target.dataset.resize;
    if(e.pointerType==='touch'&&!resize&&!handle)return;
    e.preventDefault();commit();focus();
    const axis=resize||t?.axis||'cell';
    if(resize){
      const value=book.read(axis==='w'?colKey(t.i):rowKey(t.i));
      drag={axis,index:t.i,start:axis==='w'?e.clientX:e.clientY,value,size:value};
    }else{
      if(!handle)expand(axis,e.shiftKey?anchor:t.a,t.a);
      if(axis==='all')return;
      if(handle){
        const b=bounds();
        select({r:b.r,c:b.c},{r:b.endR,c:b.endC});
        drag={axis,fill:writable&&e.pointerType==='mouse'?b:null};
      }else drag={axis};
    }
    grid.setPointerCapture(e.pointerId);
    drag.pointer=e.pointerId;
  };
  grid.onpointermove=e=>{
    if(!drag||drag.pointer!==e.pointerId)return;
    if(drag.size!=null){
      const w=drag.axis==='w',v=Math.round(drag.value+(w?e.clientX:e.clientY)-drag.start);
      drag.size=clamp(v,w?48:22,w?600:360);
      if(!frame)frame=requestAnimationFrame(()=>{frame=0;if(sheet){metric();paint();}});
    }else{drag.x=e.clientX;drag.y=e.clientY;if(!auto)track();}
  };
  function release(e){
    if(!drag||e.pointerId!==drag.pointer)return;
    const d=drag;drag=null;
    cancelAnimationFrame(auto);auto=0;
    if(d.fill){
      const b=d.fill;
      if(e.type==='pointerup'&&writable){
        const next=bounds(),out=[];
        for(let i=b.r;i<=next.endR;i++)for(let j=b.c;j<=next.endC;j++){
          if(i<=b.endR&&j<=b.endC)continue;
          const source=read(b.r+(i-b.r)%(b.endR-b.r+1),b.c+(j-b.c)%(b.endC-b.c+1));
          out.push([keyOf(i,j),source]);
        }
        batch(out);
      }else select({r:b.r,c:b.c},{r:b.endR,c:b.endC});
    }
    if(d.size!=null){
      if(e.type==='pointerup')resize(d.axis,d.index,d.size);
      else{metric();paint();}
    }
  }
  grid.onpointerup=grid.onpointercancel=grid.onlostpointercapture=release;
  grid.onclick=e=>{
    if(e.pointerType!=='touch'||!sheet||edit||!e.detail)return;
    const t=target(e);if(!t)return;
    const double=t.axis==='cell'&&lastTap?.key===address(t.a)&&e.timeStamp-lastTap.time<450;
    lastTap=double?null:{key:address(t.a),time:e.timeStamp};
    expand(t.axis,t.a,t.a);focus();if(double)openInput();
  };
  grid.ondblclick=e=>{
    if(!sheet||edit||!writable||e.target===input)return;
    const hit=document.elementFromPoint(e.clientX,e.clientY);
    const grip=hit?.closest('[data-resize]');
    if(grip)fitAxis(grip.dataset.resize,+grip.parentElement.dataset.i);
    else if(hit?.closest('.oa-sheet-cell'))openInput();
  };
  grid.oncontextmenu=e=>{
    if(!sheet||e.target===input)return;
    const t=target(e);if(!t)return;
    e.preventDefault();commit();focus();
    const b=bounds(),{r,c}=t.a;
    const inside=t.axis==='r'?b.c===0&&b.endC===sheet.cols-1&&r>=b.r&&r<=b.endR:
      t.axis==='c'?b.r===0&&b.endR===sheet.rows-1&&c>=b.c&&c<=b.endC:
      t.axis==='cell'&&r>=b.r&&r<=b.endR&&c>=b.c&&c<=b.endC;
    if(!inside)expand(t.axis,t.a,t.a);
    popup(e.clientX,e.clientY,t.axis);
  };
  function schedule(){
    menu.hidden=true;
    if(!frame)frame=requestAnimationFrame(()=>{frame=0;paint();});
  }
  grid.addEventListener('scroll',schedule,{passive:true});
  const observer=new ResizeObserver(schedule);observer.observe(grid);
  return {update,accept(meta){merges=(meta?.merges||[]).map(v=>({...v}));mergeOps=[];paint(true);},mergePayload:()=>mergeOps.map(v=>({...v})),commit,editing:()=>!!edit,dirty:()=>mergeOps.length>0||!!edit&&input.value!==edit.original.val,
    destroy(){controller.abort();observer.disconnect();cancelAnimationFrame(auto);cancelAnimationFrame(frame);menu.remove();}};
}
