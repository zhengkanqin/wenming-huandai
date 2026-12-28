// Preferences only describe geometry. Task text and photos stay in the project.
export function taskGrid(container,who,project,columns,state){
  const key='oa:grid:'+who+':'+project.id;
  const grid=container.querySelector('.oa-table'),table=grid.querySelector('table');
  const saved={widths:{},heights:{}};
  try{
    const data=JSON.parse(localStorage.getItem(key));
    if(data?.widths&&data?.heights)Object.assign(saved,data);
  }catch{}
  const heads=[...table.querySelectorAll('th')],rows=[...table.tBodies[0].rows];
  const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
  const width=(col,v)=>clamp(Math.round(v)||col[2],col[3],800);
  const height=v=>clamp(Math.round(v)||82,52,640);
  const widths=columns.map(c=>width(c,saved.widths[c[0]]));
  function paintWidth(i){
    const v=widths[i];
    if(!i)table.classList.toggle('freeze-labels',v<=320);
    table.querySelector('colgroup').children[i].style.width=v+'px';
    heads[i].querySelector('[role=separator]').setAttribute('aria-valuenow',v);
    table.style.width=widths.reduce((a,b)=>a+b,0)+'px';
  }
  function paintHeight(tr,v){
    tr.style.setProperty('--row-height',v+'px');
    tr.querySelector('[role=separator]').setAttribute('aria-valuenow',v);
  }
  function save(){
    try{localStorage.setItem(key,JSON.stringify(saved));}catch{}
  }
  function handle(parent,name,vertical,min,max,initial,reset,update){
    const grip=document.createElement('span');
    grip.className=vertical?'resize-col':'resize-row';
    grip.tabIndex=0;grip.setAttribute('role','separator');
    grip.setAttribute('aria-orientation',vertical?'vertical':'horizontal');
    grip.setAttribute('aria-label',name);
    grip.setAttribute('aria-valuemin',min);
    grip.setAttribute('aria-valuemax',max);
    parent.append(grip);
    let current=initial,drag,frame;
    function set(v){current=clamp(Math.round(v),min,max);update(current);}
    const axis=e=>vertical?e.clientX:e.clientY;
    grip.onpointerdown=e=>{
      if(!e.isPrimary||e.button||drag)return;
      e.preventDefault();grip.setPointerCapture(e.pointerId);
      drag={start:axis(e),size:current,id:e.pointerId};
      grip.classList.add('resizing');
    };
    grip.onpointermove=e=>{
      if(drag?.id!==e.pointerId)return;
      cancelAnimationFrame(frame);
      frame=requestAnimationFrame(()=>{if(drag)set(drag.size+axis(e)-drag.start);});
    };
    function finish(e){
      if(drag?.id!==e.pointerId)return;
      cancelAnimationFrame(frame);
      set(e.type==='pointerup'?drag.size+axis(e)-drag.start:drag.size);
      drag=null;grip.classList.remove('resizing');save();
    }
    grip.onpointerup=grip.onpointercancel=grip.onlostpointercapture=finish;
    grip.ondblclick=()=>{set(reset);save();};
    grip.onkeydown=e=>{
      const step=vertical?{ArrowLeft:-12,ArrowRight:12}:{ArrowUp:-8,ArrowDown:8};
      if(!(e.key in step)&&e.key!=='Home')return;
      e.preventDefault();set(e.key==='Home'?reset:current+step[e.key]);save();
    };
  }
  heads.forEach((el,i)=>{
    const [id,name,base,min]=columns[i];
    handle(el,name+'列宽',true,min,800,widths[i],base,v=>{widths[i]=saved.widths[id]=v;paintWidth(i);});
    paintWidth(i);
  });
  rows.forEach(tr=>{
    const id=tr.dataset.row,v=height(saved.heights[id]),task=tr.querySelector('.task-name');
    if(!task||!tr.cells[0])return;
    handle(tr.cells[0],task.textContent+'行高',false,52,640,v,82,
      next=>{saved.heights[id]=next;paintHeight(tr,next);});
    paintHeight(tr,v);
  });
  grid.scrollLeft=state.tableX||0;grid.scrollTop=state.tableY||0;
  grid.onscroll=()=>{state.tableX=grid.scrollLeft;state.tableY=grid.scrollTop;};
}
