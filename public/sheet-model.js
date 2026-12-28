// Store only edited cells. The stride stays constant when the manager resizes a sheet.
export const keyOf=(r,c)=>r*52+c;
export const rowKey=r=>-100-r,colKey=c=>-1-c;
export const letters=n=>{let s='';do{s=String.fromCharCode(65+n%26)+s;n=Math.floor(n/26)-1;}while(n>=0);return s;};
export const address=({r,c})=>letters(c)+(r+1);
export const range=(a,b)=>({r:Math.min(a.r,b.r),c:Math.min(a.c,b.c),endR:Math.max(a.r,b.r),endC:Math.max(a.c,b.c)});
export const empty={val:'',style:{},rev:0};
const same=(a,b)=>a===b||typeof a==='object'&&a.val===b.val&&
  (a.style===b.style||Object.keys(a.style).length===Object.keys(b.style).length&&Object.keys(a.style).every(k=>a.style[k]===b.style[k]));
export const clamp=(x,min,max)=>Math.max(min,Math.min(x,max));
export const fonts={sans:'默认字体',serif:'宋体',kai:'楷体',mono:'等宽'};
export const fontStack={sans:'inherit',serif:'SimSun,serif',kai:'KaiTi,STKaiti,serif',mono:'Consolas,monospace'};
export function css(s){
  return 'font-family:'+fontStack[s.font||'sans']+';font-size:'+(s.size||14)+'px;'+
    (s.bold?'font-weight:700;':'')+(s.italic?'font-style:italic;':'')+
    (s.underline||s.strike?'text-decoration:'+(s.underline?'underline ':'')+(s.strike?'line-through':'')+';':'')+
    (s.align?'text-align:'+s.align+';':'')+(s.color?'color:'+s.color+';':'')+(s.bg?'background-color:'+s.bg+';':'')+
    (s.wrap?'white-space:pre-wrap;overflow-wrap:anywhere;':'');
}
export function encodeRows(rows){
  return rows.map(row=>row.map(v=>/[\t\n\r"]/.test(v)?'"'+v.replaceAll('"','""')+'"':v).join('\t')).join('\n');
}
export function decodeRows(text){
  const rows=[[]];let quoted=false,v='';
  text=text.replace(/\r\n?/g,'\n').replace(/\n$/,'');
  for(let i=0;i<text.length;i++){
    const ch=text[i];
    if(quoted){
      if(ch!=='"')v+=ch;
      else if(text[i+1]==='"'){v+='"';i++;}
      else quoted=false;
    }else if(ch==='"'&&!v)quoted=true;
    else if(ch==='\n'||ch==='\t'){
      rows.at(-1).push(v);v='';
      if(ch==='\n')rows.push([]);
      if(rows.length>1000||rows.at(-1).length>52)throw Error('粘贴范围超过工作表');
    }else v+=ch;
  }
  rows.at(-1).push(v);
  return rows;
}
export function offsets(count,read){
  const a=[0];
  for(let i=0;i<count;i++)a.push(a[i]+read(i));
  return a;
}
export function indexAt(a,n){
  let lo=0,hi=a.length-1;
  while(lo+1<hi){const mid=(lo+hi)>>1;if(a[mid]<=n)lo=mid;else hi=mid;}
  return lo;
}
export function workbook(){
  const base=new Map(),pending=new Map(),undo=[],redo=[];
  const saved=k=>base.get(k)??(k>=0?empty:k<=-100?34:120);
  const read=k=>pending.get(k)?.value??saved(k);
  function put(k,value,original){
    if(same(value,saved(k)))pending.delete(k);
    else pending.set(k,{original:pending.get(k)?.original??original??saved(k),value});
  }
  function append(stack,steps){
    stack.push(steps);
    let n=0;
    for(let i=stack.length-1;i>=0;i--){
      n+=stack[i].length;
      if(i<stack.length-80||n>110000){stack.splice(0,i+1);break;}
    }
  }
  function apply(changes){
    const steps=[];
    for(const [k,value,expected] of changes){
      const before=expected??read(k);if(same(value,before))continue;
      steps.push({k,before,value});
    }
    if(!steps.length)return false;
    for(const {k,before,value} of steps)put(k,value,before);
    append(undo,steps);redo.length=0;return true;
  }
  function history(back){
    const from=back?undo:redo,to=back?redo:undo,steps=from.at(-1);
    if(!steps)return;
    if(steps.some(s=>!same(read(s.k),back?s.value:s.before)))throw Error('选区已被其他人修改');
    for(const s of steps){
      const pendingEdit=pending.get(s.k);
      if(back&&pendingEdit&&same(s.before,pendingEdit.original))pending.delete(s.k);
      else put(s.k,back?s.before:s.value);
    }
    from.pop();append(to,steps);
  }
  function receive(meta,cells,full){
    if(full)base.clear();
    else for(const k of base.keys())if(k<0)base.delete(k);
    for(const [i,w] of Object.entries(meta.widths))base.set(colKey(+i),w);
    for(const [i,h] of Object.entries(meta.heights))base.set(rowKey(+i),h);
    for(const cell of cells)base.set(keyOf(cell.r,cell.c),cell);
  }
  function payload(){
    const data={cells:[],formats:[],widths:[],heights:[]},styles=new Map();
    for(const [k,{value,original}] of pending){
      if(k<0){
        if(k<=-100)data.heights.push([-100-k,original,value]);
        else data.widths.push([-1-k,original,value]);
        continue;
      }
      const key=JSON.stringify(value.style);
      if(!styles.has(key))styles.set(key,data.formats.push(value.style)-1);
      data.cells.push([Math.floor(k/52),k%52,value.val,original.rev,styles.get(key)]);
    }
    return data;
  }
  function accept(rev){
    for(const [k,{value}] of pending)base.set(k,k<0?value:{...value,rev});
    pending.clear();
  }
  function discard(){pending.clear();undo.length=redo.length=0;}
  return {pending,read,receive,apply,history,accept,payload,undo,redo,discard,
    reset(){base.clear();discard();}};
}
