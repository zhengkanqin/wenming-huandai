import {transaction,check,administrator} from './core.mjs';
import {projectChange,projectList,getProject,projectDetail,getReports} from './projects.mjs';
import {readCells,writeCells,listSheets,editSheet} from './project-sheets.mjs';
import {serveProjectFile,uploadProjectFile,deleteResource,projectResources,cleanProjectFiles} from './project-files.mjs';

export async function projectApi(req,res,url,user,{ok,json,authorized,limit,notify,boardChanged}){
  const path=url.pathname,q=url.searchParams,method=req.method;
  const blob=path.match(/^\/api\/project-files\/(asset-[a-f0-9-]+)$/);
  if(blob&&method==='GET')return serveProjectFile(res,blob[1],q.has('thumb'));
  const match=path.match(/^\/api\/projects(?:\/([\w-]+)(?:\/(reports|tasks|sheets|resources|flow|home)(?:\/([\w-]+)(\/cells)?)?)?)?$/);
  const [,pid,section,id,cells]=match||[];
  const isImage=path==='/api/project-images';
  check(match||isImage,'接口不存在',404);
  if(method==='POST'&&(isImage||section==='resources'&&!id)){
    limit('files-'+user,120,60000);
    const saved=await uploadProjectFile(req,user,pid,q.get('name'),authorized);
    if(pid)notify(pid,'resources');
    return ok(res,saved);
  }
  check(!isImage&&(!cells||section==='sheets'),'请求方法无效',405);
  const head=pid&&projectList().find(p=>p.id===pid);
  check(!pid||head,'项目不存在',404);
  if(method==='GET'){
    if(!pid)return ok(res,{projects:projectList()});
    if(!section)return ok(res,{project:projectDetail(getProject(pid),user)});
    if(section==='reports'&&!id)return ok(res,getReports(getProject(pid),Number(q.get('before')||Number.MAX_SAFE_INTEGER),q.get('task')));
    if(section==='resources'&&!id)return ok(res,{resources:projectResources(pid)});
    if(section==='sheets'){
      if(!id)return ok(res,{sheets:listSheets(head,user)});
      return ok(res,readCells(head,user,id,Number(q.get('after')||0)));
    }
    check(false,'接口不存在',404);
  }
  limit('oa-'+user,cells?360:180,60000);
  const data=method==='DELETE'&&section==='resources'?{}:await json(req,cells||!section||section==='home'?2*1024*1024:256*1024);
  check(authorized(),'请重新登录',401);
  let audience;
  const out=transaction(()=>{
    if(section==='sheets'){
      // Always re-read membership after receiving the body. A manager may
      // have removed a writer while a large paste was in flight.
      const p=projectList().find(row=>row.id===pid);
      if(!cells)return editSheet(p,user,method,id,data);
      check(method==='PATCH','请求方法无效',405);
      const result=writeCells(p,user,id,data);
      const grants=listSheets(p,p.owner).find(s=>s.id===id).grants;
      audience=new Set([administrator,p.owner,...p.members.filter(name=>grants[name]!=='none')]);
      return result;
    }
    if(section==='resources'&&id&&method==='DELETE')return deleteResource(pid,id,user);
    check(!id||section==='tasks','接口不存在',404);
    return projectChange(user,method,pid,section,id,data);
  });
  if(!section||section==='home')boardChanged?.(!section);
  if(out.deleted){
    await cleanProjectFiles();
    notify(pid,'project');
    return ok(res,{deleted:out.deleted});
  }
  notify(pid||out.project.id,cells?'cells':['sheets','resources'].includes(section)?section:'project',cells?id:null,audience);
  return ok(res,out);
}
