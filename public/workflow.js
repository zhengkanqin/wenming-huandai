const imageTypes=new Map(Object.entries({png:'png',jpg:'jpeg',jpeg:'jpeg',jfif:'jpeg',webp:'webp',gif:'gif',bmp:'bmp',avif:'avif',ico:'x-icon',svg:'svg+xml',apng:'apng'}));
export const resourceImageType=file=>imageTypes.get(file.name.split('.').at(-1).toLowerCase());

// A predecessor must be finished before work starts. Unrelated tasks can run together.
export const dependencies=t=>t.dependencies||[];
export const people=t=>t.assignees||[t.assignee].filter(Boolean);
export const canReport=(project,user,task,manager=false)=>project.status==='active'&&
  project.members.includes(user)&&(!task||manager||people(task).includes(user));
// Use the small project summaries which already drive the sidebar indicators.
export function myTodos(projects,user){
  const groups=[];
  for(const project of projects){
    if(project.status!=='active'||!project.members.includes(user))continue;
    const tasks=project.tasks.filter(t=>t.status!=='done'&&people(t).includes(user));
    if(!tasks.length)continue;
    tasks.sort((a,b)=>Number(!!a.waiting)-Number(!!b.waiting)||(a.due||'9999').localeCompare(b.due||'9999'));
    groups.push({project,tasks});
  }
  return groups;
}
export const indexTasks=tasks=>new Map(tasks.map(t=>[t.id,t]));
// The positions of the built-in fields interleave with the ordered custom
// columns. Values stay attached to stable keys even when a title changes.
export const taskLabels={task:'任务',status:'状态',owner:'负责人',progress:'完成进度',report:'汇报进展',photos:'汇报图片',due:'截止',actions:'操作'};
export function taskHeaders(project){
  const rows=project.columns.map(({id,name})=>({id,name}));
  const systems=project.systemColumns||Object.keys(taskLabels).map((system,i)=>({
    system,name:taskLabels[system],position:system==='actions'?rows.length+i:i
  }));
  for(const {system,name,position} of systems)rows.splice(position,0,{system,name});
  return rows;
}
export const waitingFor=(task,index)=>dependencies(task).map(id=>index.get(id)).filter(t=>t&&t.status!=='done');
export function analyze(tasks){
  const byId=indexTasks(tasks),next=new Map(tasks.map(t=>[t.id,[]])),count=new Map(),levels=new Map(),order=[];
  if(byId.size!==tasks.length)return {error:'任务不能重复'};
  for(const t of tasks){
    const deps=dependencies(t);
    if(!Array.isArray(deps)||new Set(deps).size!==deps.length)return {error:'前置任务不能重复'};
    if(deps.includes(t.id))return {error:'不能把自己设为前置任务'};
    if(!deps.every(id=>byId.has(id)))return {error:'前置任务不属于当前项目'};
    for(const id of deps)next.get(id).push(t.id);
    count.set(t.id,deps.length);
    if(!deps.length){order.push(t.id);levels.set(t.id,0);}
  }
  for(const id of order){
    for(const child of next.get(id)){
      levels.set(child,Math.max(levels.get(child)||0,levels.get(id)+1));
      count.set(child,count.get(child)-1);
      if(!count.get(child))order.push(child);
    }
  }
  if(order.length!==tasks.length)return {error:'任务之间不能循环依赖'};
  for(const t of tasks){
    if(t.progress>0||['doing','done'].includes(t.status)){
      const before=waitingFor(t,byId)[0];
      if(before)return {error:'「'+t.title+'」需要先完成「'+before.title+'」'};
    }
  }
  return {byId,next,levels,order};
}

export const nodeSize={w:220,h:122},pitch={x:294,y:168};
// Keep siblings next to each other and line up joins with their predecessors.
export function arrange(tasks,reset=false){
  const info=analyze(tasks);
  if(info.error)throw Error(info.error);
  const {byId,next,levels,order}=info;
  const ranks=[];
  for(const key of order)(ranks[levels.get(key)]??=[]).push(key);
  const pos=new Map(),track=keys=>keys.forEach((k,i)=>pos.set(k,i-(keys.length-1)/2));
  ranks.forEach(track);
  const rankBy=(keys,neighbors)=>{
    const center=id=>{
      const near=neighbors(id);
      return near.length?near.reduce((n,v)=>n+pos.get(v),0)/near.length:pos.get(id);
    };
    keys.sort((a,b)=>center(a)-center(b));track(keys);
  };
  for(let i=0;i<2;i++){
    for(let j=ranks.length-2;j>=0;j--)rankBy(ranks[j],id=>next.get(id));
    for(let j=1;j<ranks.length;j++)rankBy(ranks[j],id=>dependencies(byId.get(id)));
  }
  const tall=Math.max(1,...ranks.map(a=>a.length));
  const placed=new Map();
  if(!reset)for(const t of tasks)if(t.position)placed.set(t.id,{...t.position});
  for(const key of order){
    if(placed.has(key))continue;
    const x=levels.get(key)*pitch.x,y=Math.round((pos.get(key)+(tall-1)/2)*pitch.y);
    const point={x,y};
    while([...placed.values()].some(p=>Math.abs(p.x-x)<nodeSize.w+22&&Math.abs(p.y-point.y)<nodeSize.h+14))point.y+=pitch.y;
    placed.set(key,point);
  }
  return tasks.map(t=>({id:t.id,dependencies:[...dependencies(t)],position:placed.get(t.id)}));
}
