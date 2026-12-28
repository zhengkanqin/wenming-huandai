import {$,esc,icon,errorText,toast,options} from './ui.js';
import {tool,cmd} from './project-ui.js';
import {workbook} from './sheet-model.js';
import {gridMarkup,sheetGrid} from './sheet-grid.js';

export function sheetView(ctx,root,initial,cache={}){
  let p=initial,sheets=[],active='',meta=null,dead=false,saving=false,req=0,directory=0,refreshLater=false;
  const url='projects/'+p.id+'/sheets',book=workbook();
  root.innerHTML='<section class="oa-sheets panel"><div class="oa-sheet-top"><div class="oa-sheet-tabs"></div>'+
    '<div class="row tight"><span class="oa-sheet-status" aria-live="polite"></span>'+
    cmd('sheetSave','保存','save','small primary','','aria-label="保存"')+cmd('sheetNew','新建表格','add','small','','aria-label="新建表格"')+tool('sheetManage','设置表格','gear')+
    '</div></div>'+gridMarkup+'<div class="sheet-empty"></div></section>';
  const top=$('.oa-sheets',root),tabs=$('.oa-sheet-tabs',root),grid=$('.oa-sheet-grid',root),status=$('.oa-sheet-status',root);
  const view=sheetGrid(top,book,mark,save),action=k=>$('[data-act=sheet'+k+']',top);
  const dirty=()=>book.pending.size>0||view.dirty();
  function mark(){
    status.textContent=saving?'保存中':dirty()?'未保存':meta?.canWrite?'可编辑':meta?'只读':'';
    action('Save').hidden=!meta?.canWrite;action('Save').disabled=saving||!dirty();
    action('New').hidden=!p.manage;action('New').disabled=saving;
    action('Manage').hidden=!p.manage||!meta;action('Manage').disabled=saving;
  }
  function renderTabs(){
    tabs.innerHTML=sheets.map(s=>'<button type="button" data-sheet="'+esc(s.id)+'" aria-pressed="'+(s.id===active)+'">'+icon('sheet',15)+esc(s.name)+'</button>').join('');
    const tab=$('[aria-pressed=true]',tabs);
    if(tab)tabs.scrollLeft+=tab.getBoundingClientRect().left-tabs.getBoundingClientRect().left-(tabs.clientWidth-tab.offsetWidth)/2;
  }
  function render(reset=false){
    grid.hidden=!meta;
    const placeholder=$('.sheet-empty',top);
    placeholder.hidden=!!meta;placeholder.textContent=active?'正在加载':'暂无表格';
    view.update(meta,!!meta?.canWrite&&!saving,reset);mark();
  }
  function remember(){
    if(!dead&&meta?.id===active)ctx.recent.set({sheet:active,rowOffset:grid.scrollTop,colOffset:grid.scrollLeft});
  }
  grid.addEventListener('scroll',remember,{passive:true});
  async function pull(id=active,after=0){
    if(saving){refreshLater=true;return;}
    const token=++req;
    let result;
    try{result=await ctx.api(url+'/'+id+'?after='+after);}
    catch(error){
      if(dead||active!==id||token!==req)return;
      if(error.status!==403&&error.status!==404)throw error;
      cache.sheet=null;p.sheets=null;book.reset();meta=null;active='';sheets=[];
      renderTabs();render(true);return sync();
    }
    if(dead||active!==id||token!==req)return;
    const switching=meta?.id!==id;
    if(!switching&&result.sheet.revision<meta.revision)return;
    if(!switching&&view.editing()&&(result.sheet.cols!==meta.cols||result.sheet.rows!==meta.rows))view.commit();
    const becameReadOnly=!switching&&meta.canWrite&&!result.sheet.canWrite;
    if(switching)book.reset();
    else if(becameReadOnly){
      if(dirty())toast('权限已更改，工作表已切换为只读');
      // Incremental responses contain changed cells only. Keep the committed
      // base intact, otherwise a read-only refresh erases unchanged cells.
      book.discard();
    }
    meta=result.sheet;sheets=sheets.map(s=>s.id===id?meta:s);
    if(p.sheets){
      p.sheets=sheets;
      // Only the last small, server-confirmed sheet can be reused. The live
      // editor, its pending changes and undo history never enter this cache.
      if(!after)cache.sheet=result.cells.length<=4096?result:null;
      else if(cache.sheet?.sheet.revision!==meta.revision)cache.sheet=null;
    }
    book.receive(meta,result.cells,!after);render(switching||becameReadOnly);
    if(switching){
      const last=ctx.recent.current;
      grid.scrollTop=last.sheet===id?last.rowOffset||0:0;
      grid.scrollLeft=last.sheet===id?last.colOffset||0:0;
      remember();
    }
  }
  async function switchTo(id){
    if(saving)return;
    ++req;book.reset();meta=null;active=id;
    const saved=cache.sheet,entry=sheets.find(s=>s.id===id);
    if(saved&&entry&&saved.sheet.id===id&&saved.sheet.version===entry.version&&
      saved.sheet.revision===entry.revision&&saved.sheet.access===entry.access){
      meta=entry;book.receive(meta,saved.cells,true);
    }
    renderTabs();render(true);
    if(active)await pull(active,meta?.revision||0);
  }
  async function save(){
    if(saving||!meta?.canWrite)return;
    view.commit();if(!dirty())return;
    const payload=book.payload();
    payload.mergeOps=view.mergePayload();
    if(new Blob([JSON.stringify(payload)]).size>2*1024*1024){toast('本次修改超过 2 MB，请撤销后分批粘贴',true);return;}
    const after=meta.revision;
    ++req;cache.sheet=null;saving=true;render();
    try{
      const out=await ctx.api(url+'/'+active+'/cells','PATCH',payload);
      if(dead)return;
      book.accept(out.sheet.revision);view.accept(out.sheet);meta=out.sheet;
      toast('表格已保存');
    }catch(err){errorText(err);}
    finally{
      saving=false;
      if(!dead){
        render();
        if(refreshLater){refreshLater=false;sync().catch(errorText);}
        else pull(active,after).catch(errorText);
      }
    }
  }
  function settings(m){
    if(dirty()){toast('请先保存工作表');return;}
    const grants=m?p.members.filter(w=>w!==p.owner).map(w=>'<label class="oa-sheet-grant">'+esc(ctx.s.profiles[w]?.name||w)+
      '<select name="grant_'+esc(w)+'">'+options({none:'隐藏',view:'只读',edit:'可编辑'},m.grants?.[w]||'view')+'</select></label>').join(''):'';
    const form='<div class="oa-form"><label>表格名称<input name="name" maxlength="48" required placeholder="例如 材料清单" value="'+esc(m?.name||'')+'"></label>'+
      '<div class="two"><label>行数<input name="rows" type="number" min="1" max="1000" required value="'+(m?.rows||40)+'"></label>'+
      '<label>列数<input name="cols" type="number" min="1" max="52" required value="'+(m?.cols||12)+'"></label></div>'+
      '<div class="oa-sheet-grants">'+grants+'</div></div>';
    ctx.modal(m?'设置表格':'新建表格',form,{wide:!!m,label:m?'保存':'创建',save:async d=>{
      const data={name:d.name,rows:Number(d.rows),cols:Number(d.cols)};
      if(m){
        data.version=m.version;data.grants={};
        for(const [k,v] of Object.entries(d))if(k.startsWith('grant_'))data.grants[k.slice(6)]=v;
      }
      const {sheet}=await ctx.api(m?url+'/'+m.id:url,m?'PATCH':'POST',data);
      if(dead)return;
      ++directory;cache.sheet=null;p.sheets=sheets=sheets.filter(s=>s.id!==sheet.id).concat(sheet);
      if(m){active=m.id;await sync();}
      else await switchTo(sheet.id);
    }});
  }
  top.onclick=e=>{
    const tab=e.target.closest('[data-sheet]');
    if(tab&&!saving&&active!==tab.dataset.sheet){
      if(dirty()&&!confirm('放弃未保存的修改？'))return;
      switchTo(tab.dataset.sheet).catch(errorText);
    }
    const act=e.target.closest('[data-act]')?.dataset.act;
    if(act==='sheetSave')save();
    if(act==='sheetNew')settings(null);
    if(act==='sheetManage')settings(meta);
  };
  async function sync(known){
    if(saving){refreshLater=true;return;}
    const token=++directory,rows=known??(await ctx.api(url)).sheets;
    if(dead||token!==directory)return;
    if(saving){refreshLater=true;return;}
    p.sheets=sheets=rows;
    if(!sheets.some(s=>s.id===active)){
      await switchTo(sheets.find(s=>s.id===ctx.recent.current.sheet)?.id||sheets[0]?.id||'');return;
    }
    renderTabs();await pull();
  }
  render();sync(initial.sheets).catch(errorText);
  return {sync,invalidate(){++directory;++req;},setProject(next){p=next;sync(next.sheets).catch(errorText);},
    changed(id){if(id===active)pull(id,meta?.revision||0).catch(errorText);},dirty,
    destroy(){dead=true;view.destroy();}};
}
