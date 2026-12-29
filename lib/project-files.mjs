import {mkdirSync,createReadStream,createWriteStream} from 'node:fs';
import {stat,unlink} from 'node:fs/promises';
import {pipeline} from 'node:stream/promises';
import {Worker} from 'node:worker_threads';
import {join} from 'node:path';
import {db,dir,transaction,get,check,newId,text,audit,administrator} from './core.mjs';
import {privateImage,notModified} from './asset-cache.mjs';
import {resourceImageType} from '../public/workflow.js';

const storage=join(dir,'project-files');
mkdirSync(storage,{recursive:true,mode:0o700});
db.exec(`CREATE TABLE IF NOT EXISTS oa_files(
  id TEXT PRIMARY KEY,project TEXT,kind TEXT NOT NULL,owner TEXT NOT NULL,name TEXT NOT NULL,
  bytes INTEGER NOT NULL,created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS oa_files_parent ON oa_files(project,kind,created);`);
const byId=db.prepare('SELECT * FROM oa_files WHERE id=?');
const list=db.prepare("SELECT * FROM oa_files WHERE project=? AND kind='resource' ORDER BY created DESC");
const staged=db.prepare("SELECT count(*) AS n FROM oa_files WHERE project IS NULL AND kind='stage' AND owner=?");
const add=db.prepare('INSERT INTO oa_files(id,project,kind,owner,name,bytes,created) VALUES(?,?,?,?,?,?,?)');
const bind=db.prepare("UPDATE oa_files SET project=?,kind=? WHERE id=? AND owner=? AND project IS NULL AND kind='stage'");
const detach=db.prepare("UPDATE oa_files SET project=NULL,kind='deleted' WHERE id=?");
const aged=db.prepare("SELECT id FROM oa_files WHERE project IS NULL AND (kind='deleted' OR created<?) LIMIT 64");
const forget=db.prepare("DELETE FROM oa_files WHERE id=? AND project IS NULL AND kind='deleted'");
export const projectResources=pid=>list.all(pid);
const path=id=>{
  check(/^asset-[0-9a-f-]{36}$/.test(id),'文件标识无效');
  return join(storage,id);
};
async function erase(id){
  for(const file of [path(id),path(id)+'.thumb']){
    try{await unlink(file);}catch(e){if(e.code!=='ENOENT')throw e;}
  }
}
let sweeping=false;
export async function cleanProjectFiles(){
  if(sweeping)return;
  sweeping=true;
  try{
    const ids=transaction(()=>{
      const rows=aged.all(Date.now()-86400000);
      for(const {id} of rows)detach.run(id);
      return rows;
    });
    for(const {id} of ids)try{await erase(id);forget.run(id);}catch{ /* A download might still hold the file open. */ }
  }finally{sweeping=false;}
}

function checkOpen(pid){
  const p=get('project',pid);
  check(p,'项目不存在',404);check(p.status!=='archived','项目已归档',409);
  return p;
}
export function bindImage(id,pid,user,kind){
  check(typeof id==='string'&&bind.run(pid,kind,id,user).changes===1,'图片已失效，请重新上传',409);
  return id;
}
export function removePhoto(pid,id){
  const item=byId.get(id);
  if(item?.project===pid&&item.kind==='gallery')detach.run(id);
}
export function retireProjectFiles(pid){
  db.prepare("UPDATE oa_files SET project=NULL,kind='deleted' WHERE project=?").run(pid);
}
export function deleteResource(pid,id,user){
  const p=checkOpen(pid),r=byId.get(id);
  check(r?.kind==='resource'&&r.project===pid,'资源不存在',404);
  check(r.owner===user||p.owner===user||user===administrator,'仅上传者和负责人可移除资源',403);
  detach.run(id);audit(user,'移除项目资源',p.name);
  return {removed:id};
}
function raster(file){
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('./project-image-worker.mjs',import.meta.url),{
      workerData:{file},resourceLimits:{maxOldGenerationSizeMb:160},execArgv:[]
    });
    const fail=()=>reject(Object.assign(Error('图片无法读取，请重新选择'),{status:422}));
    const timeout=setTimeout(()=>{worker.terminate();fail();},30000);
    worker.once('message',data=>{clearTimeout(timeout);if(data.error)fail();else resolve(data.bytes);});
    worker.once('error',fail);
    worker.once('exit',()=>{clearTimeout(timeout);fail();});
  });
}
const active=new Set();
export async function uploadProjectFile(req,user,pid,title,authorized){
  const image=!pid,max=(image?16:64)*1048576;
  check(req.headers['content-type']?.split(';')[0]==='application/octet-stream','需要二进制文件',415);
  check(active.size<6&&[...active].filter(a=>a.user===user).length<4,'上传繁忙，请稍候',429);
  const size=Number(req.headers['content-length']||0);
  check(size<=max,'文件过大，单个资源最多 64 MB',413);
  const name=image?'图片.png':text(title,180);
  check(!/[\\/\r\n\t]/.test(name)&&!['.','..'].includes(name),'文件名无效');
  if(pid)checkOpen(pid);
  else check(staged.get(user).n<96,'待提交的图片过多，请稍后再试',429);
  const id=newId('asset'),job={id,user},file=path(id);
  active.add(job);
  try{
    let bytes=0;
    await pipeline(req,async function*(chunks){
      for await(const piece of chunks){bytes+=piece.length;check(bytes<=max,'文件过大',413);yield piece;}
    },createWriteStream(file,{flags:'wx',mode:0o600}));
    check(bytes>0,'不能上传空文件');
    if(image)bytes=await raster(file);
    check(authorized(),'登录已过期',401);
    return transaction(()=>{
      if(pid){
        const p=checkOpen(pid);
        audit(user,'上传项目资源',p.name);
      }
      add.run(id,pid||null,image?'stage':'resource',user,name,bytes,Date.now());
      return {file:byId.get(id)};
    });
  }catch(error){await erase(id).catch(()=>{});throw error;}
  finally{active.delete(job);}
}

export async function serveProjectFile(req,res,id,query){
  const item=byId.get(id);
  check(item?.project&&get('project',item.project),'文件不存在',404);
  const image=item.kind!=='resource',thumb=query.has('thumb'),preview=query.has('preview');
  // Resource previews are authenticated, project-bound fetches. Keep the
  // original download isolated even if a file was named like an image.
  if(preview)check(!image&&item.project===query.get('preview')&&resourceImageType(item),'资源不支持预览',404);
  check(image||!thumb,'资源不支持预览',404);
  const file=path(id)+(thumb?'.thumb':'');
  const info=await stat(file).catch(()=>null);
  check(info&&info.isFile(),'文件不存在',404);
  const headers={'Cache-Control':'no-store'};
  if(image||preview){
    // Uploads always allocate a fresh asset ID. The original, thumbnail and
    // resource preview are different representations and must not share tags.
    headers['Cache-Control']=image?privateImage:'private, no-cache, must-revalidate';
    headers.Vary='Cookie';
    headers.ETag='"'+id+(thumb?'-thumb':preview?'-preview':'-full')+'"';
    if(notModified(req,res,headers))return;
  }
  const filename=encodeURIComponent(item.name).replace(/['()*]/g,x=>'%'+x.charCodeAt(0).toString(16));
  res.writeHead(200,{...headers,'Content-Type':image?'image/png':'application/octet-stream',
    'Content-Disposition':(image?'inline':'attachment')+"; filename*=UTF-8''"+filename,
    'Content-Length':info.size,
    'Content-Security-Policy':"default-src 'none'; sandbox"});
  await pipeline(createReadStream(file),res);
}
