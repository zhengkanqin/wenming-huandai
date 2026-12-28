import {db,check,text,int,oneOf,color,newId,administrator,audit} from './core.mjs';

db.exec(`CREATE TABLE IF NOT EXISTS oa_sheets(
 id TEXT PRIMARY KEY, project TEXT NOT NULL, name TEXT NOT NULL, seq INTEGER NOT NULL,
 rows INTEGER NOT NULL, cols INTEGER NOT NULL, grants TEXT NOT NULL, widths TEXT NOT NULL,
 merges TEXT NOT NULL DEFAULT '[]',
 version INTEGER NOT NULL, revision INTEGER NOT NULL, modified INTEGER NOT NULL, actor TEXT NOT NULL,
 UNIQUE(project,name)
);
CREATE INDEX IF NOT EXISTS oa_sheet_parent ON oa_sheets(project,seq);
CREATE TABLE IF NOT EXISTS oa_cells(
 sheet TEXT NOT NULL REFERENCES oa_sheets(id) ON DELETE CASCADE,
 r INTEGER NOT NULL, c INTEGER NOT NULL, val TEXT NOT NULL, style TEXT NOT NULL, rev INTEGER NOT NULL,
 PRIMARY KEY(sheet,r,c)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS oa_cell_change ON oa_cells(sheet,rev);`);
// Older workbooks only stored column widths. Keep their existing rows at 34 px.
if(!db.prepare('PRAGMA table_info(oa_sheets)').all().some(f=>f.name==='heights'))
  db.exec("ALTER TABLE oa_sheets ADD COLUMN heights TEXT NOT NULL DEFAULT '{}'");
if(!db.prepare('PRAGMA table_info(oa_sheets)').all().some(f=>f.name==='merges'))
  db.exec("ALTER TABLE oa_sheets ADD COLUMN merges TEXT NOT NULL DEFAULT '[]'");
const all=db.prepare('SELECT * FROM oa_sheets WHERE project=? ORDER BY seq,id');
const byId=db.prepare('SELECT * FROM oa_sheets WHERE id=? AND project=?');
const read=db.prepare('SELECT r,c,val,style,rev FROM oa_cells WHERE sheet=? AND rev>?');
const current=db.prepare('SELECT rev FROM oa_cells WHERE sheet=? AND r=? AND c=?');
const change=db.prepare(`INSERT INTO oa_cells(sheet,r,c,val,style,rev) VALUES(?,?,?,?,?,?)
 ON CONFLICT(sheet,r,c) DO UPDATE SET val=excluded.val,style=excluded.style,rev=excluded.rev`);
const resize=db.prepare("SELECT 1 FROM oa_cells WHERE sheet=? AND (r>=? OR c>=?) AND (val<>'' OR style<>'{}') LIMIT 1");
const defaultStyle={};
const manager=(p,user)=>p.owner===user||user===administrator;
const permission=(p,user,sheet)=>{
  if(manager(p,user))return 'manage';
  if(!p.members.includes(user))return 'none';
  const rules=JSON.parse(sheet.grants);
  return Object.hasOwn(rules,user)?rules[user]:'view';
};
function present(p,user,sheet){
  const right=permission(p,user,sheet);
  if(right==='none')return null;
  return {id:sheet.id,name:sheet.name,rows:sheet.rows,cols:sheet.cols,widths:JSON.parse(sheet.widths),heights:JSON.parse(sheet.heights),merges:JSON.parse(sheet.merges||'[]'),
    version:sheet.version,revision:sheet.revision,modified:sheet.modified,actor:sheet.actor,
    access:right,canWrite:p.status==='active'&&right!=='view',...(right==='manage'?{grants:JSON.parse(sheet.grants)}:{})};
}
export const listSheets=(p,user)=>all.all(p.id).map(row=>present(p,user,row)).filter(Boolean);
export function pruneGrants(p){
  for(const sheet of all.all(p.id)){
    const rights=JSON.parse(sheet.grants);
    for(const who of Object.keys(rights))if(!p.members.includes(who)||who===p.owner)delete rights[who];
    if(JSON.stringify(rights)!==sheet.grants)db.prepare('UPDATE oa_sheets SET grants=?,version=version+1 WHERE id=?').run(JSON.stringify(rights),sheet.id);
  }
}
function sheetFor(p,user,id){
  const row=byId.get(id,p.id);
  check(row,'工作表不存在',404);
  const sheet=present(p,user,row);
  check(sheet,'没有这张工作表的访问权限',403);
  return sheet;
}
export function editSheet(p,user,method,id,data){
  check(manager(p,user),'仅负责人可以管理工作表',403);
  check(p.status==='active','项目已归档',409);
  const list=all.all(p.id);
  const sheet=id?sheetFor(p,user,id):null;
  if(id){
    check(['PATCH','DELETE'].includes(method),'请求方法无效',405);
    check(sheet.version===data.version,'工作表设置已更新，请重新打开',409);
    if(method==='DELETE'){
      check(sheet.revision===data.revision,'表格内容已更新，请核对后删除',409);
      db.prepare('DELETE FROM oa_sheets WHERE project=? AND id=?').run(p.id,id);
      audit(user,'删除项目工作表',p.name);return {removed:id};
    }
  }else{
    check(method==='POST','请求方法无效',405);check(list.length<32,'一个项目最多 32 张工作表');
  }
  const name=text(data.name??sheet?.name,48);
  check(!list.some(s=>s.id!==id&&s.name===name),'项目中已有同名工作表',409);
  const rows=int(data.rows??sheet?.rows??40,1,1000,'行数');
  const cols=int(data.cols??sheet?.cols??12,1,52,'列数');
  if(sheet&&(rows<sheet.rows||cols<sheet.cols))check(!resize.get(id,rows,cols),'范围外还有数据，请先清空相应单元格',409);
  const rules=data.grants??sheet?.grants??{},grants=Object.create(null);
  check(!Array.isArray(rules)&&typeof rules==='object','权限格式无效');
  for(const [key,permission] of Object.entries(rules)){
    check(p.members.includes(key)&&key!==p.owner,'请先将该玩家加入项目');
    grants[key]=oneOf(permission,['none','view','edit'],'工作表权限');
  }
  function dimension(values,n,min,max,label){
    check(values&&typeof values==='object'&&!Array.isArray(values),label+'格式无效');
    const out={};
    for(const [k,v] of Object.entries(values)){
      check(/^(0|[1-9]\d{0,2})$/.test(k),label+'编号无效');
      if(+k<n)out[k]=int(v,min,max,label);
    }
    return JSON.stringify(out);
  }
  const widths=dimension(data.widths??sheet?.widths??{},cols,48,600,'列宽');
  const heights=dimension(data.heights??sheet?.heights??{},rows,22,360,'行高');
  const now=Date.now(),next=id||newId('sheet');
  if(id){
    db.prepare('UPDATE oa_sheets SET name=?,rows=?,cols=?,grants=?,widths=?,heights=?,version=version+1,modified=?,actor=? WHERE id=?')
      .run(name,rows,cols,JSON.stringify(grants),widths,heights,now,user,id);
  }else{
    db.prepare('INSERT INTO oa_sheets(id,project,name,seq,rows,cols,grants,widths,heights,merges,version,revision,modified,actor) VALUES(?,?,?,?,?,?,?,?,?,?,1,0,?,?)')
      .run(next,p.id,name,(list.at(-1)?.seq||0)+1,rows,cols,JSON.stringify(grants),widths,heights,'[]',now,user);
  }
  audit(user,id?'修改项目工作表':'新增项目工作表',p.name);
  return {sheet:sheetFor(p,user,next)};
}
export function readCells(p,user,id,after){
  const sheet=sheetFor(p,user,id);
  const rev=int(after,0,Number.MAX_SAFE_INTEGER,'工作表版本');
  const cells=read.all(id,rev).filter(c=>c.r<sheet.rows&&c.c<sheet.cols).map(c=>({...c,style:JSON.parse(c.style)}));
  return {sheet,cells};
}
function cellStyle(s){
  check(s&&typeof s==='object'&&!Array.isArray(s),'格式无效');
  const style={};
  for(const key of ['bold','italic','underline','strike','wrap'])if(s[key]===true)style[key]=true;
  if(s.font)style.font=oneOf(s.font,['sans','serif','mono','kai'],'字体');
  if(s.size!=null)style.size=int(s.size,9,48,'字号');
  if(s.align)style.align=oneOf(s.align,['left','center','right']);
  if(s.color)style.color=color(s.color);
  if(s.bg)style.bg=color(s.bg);
  return JSON.stringify(style);
}
export function writeCells(p,user,id,data){
  const sheet=sheetFor(p,user,id);
  check(sheet.canWrite,'工作表只读',403);
  const cells=data.cells??[];
  const packed=Array.isArray(data.formats);
  check(Array.isArray(cells)&&cells.length<=(packed?sheet.rows*sheet.cols:5000),'单元格数量无效');
  const formats=packed?data.formats.map(cellStyle):null;
  const mergeOps=data.mergeOps??[];
  check(Array.isArray(mergeOps)&&mergeOps.length<=256,'合并范围无效');
  const rect=v=>{
    check(v&&Number.isInteger(v.r)&&Number.isInteger(v.c)&&Number.isInteger(v.endR)&&Number.isInteger(v.endC),'合并范围无效');
    check(v.r>=0&&v.c>=0&&v.endR<sheet.rows&&v.endC<sheet.cols&&v.endR>=v.r&&v.endC>=v.c,'合并范围超出工作表');
    return {r:v.r,c:v.c,endR:v.endR,endC:v.endC};
  };
  const overlaps=(a,b)=>a.r<=b.endR&&a.endR>=b.r&&a.c<=b.endC&&a.endC>=b.c;
  let merges=(sheet.merges||[]).map(rect);
  for(const op of mergeOps){
    check(op&&typeof op==='object','合并操作无效');
    const area=rect(op);
    if(op.op==='merge'){
      check(area.endR>area.r||area.endC>area.c,'至少选择两个单元格');
      check(!merges.some(m=>overlaps(m,area)),'合并范围与已有合并重叠');merges.push(area);
    }else if(op.op==='unmerge')merges=merges.filter(m=>!overlaps(m,area));
    else check(false,'合并操作无效');
  }
  function applySizes(entries=[],values,n,base,min,max,label){
    check(Array.isArray(entries)&&entries.length<=n,label+'格式无效');
    const seen=new Set();
    for(const op of entries){
      check(Array.isArray(op)&&op.length===3,label+'格式无效');
      const i=int(op[0],0,n-1,label+'编号');
      check(!seen.has(i),label+'编号重复');seen.add(i);
      check((values[i]??base)===op[1],label+'已被其他人修改',409);
      if(op[2]===base)delete values[i];else values[i]=int(op[2],min,max,label);
    }
    return entries.length;
  }
  const resized=applySizes(data.widths,sheet.widths,sheet.cols,120,48,600,'列宽')+
    applySizes(data.heights,sheet.heights,sheet.rows,34,22,360,'行高');
  check(cells.length||resized||mergeOps.length,'没有需要保存的修改');
  const rev=sheet.revision+1,keys=new Set();
  // Compare the edited cells only, so writers on disjoint ranges do not block
  // each other. Keep revisions for cleared cells to catch a stale paste.
  for(const entry of cells){
    if(packed)check(Array.isArray(entry)&&entry.length===5,'单元格格式无效');
    const cell=packed?{r:entry[0],c:entry[1],val:entry[2],rev:entry[3]}:entry;
    const r=int(cell?.r,0,sheet.rows-1,'行'),c=int(cell?.c,0,sheet.cols-1,'列'),k=r*52+c;
    check(!keys.has(k),'单元格重复');keys.add(k);
    check((current.get(id,r,c)?.rev||0)===cell.rev,'单元格已被其他人修改，请核对后再保存',409);
    check(typeof cell.val==='string'&&cell.val.length<=2000&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(cell.val),'每格最多 2000 个字符');
    const format=packed?formats[int(entry[4],0,formats.length-1,'格式编号')]:cellStyle(cell.style??defaultStyle);
    change.run(id,r,c,cell.val,format,rev);
  }
  if(resized)db.prepare('UPDATE oa_sheets SET widths=?,heights=?,version=version+1 WHERE id=?')
    .run(JSON.stringify(sheet.widths),JSON.stringify(sheet.heights),id);
  if(mergeOps.length)db.prepare('UPDATE oa_sheets SET merges=?,version=version+1 WHERE id=?')
    .run(JSON.stringify(merges),id);
  db.prepare('UPDATE oa_sheets SET revision=?,modified=?,actor=? WHERE id=?').run(rev,Date.now(),user,id);
  return {sheet:sheetFor(p,user,id)};
}
