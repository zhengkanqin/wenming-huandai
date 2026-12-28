import {db,get,put,check,oneOf,rights,int,audit} from './core.mjs';

// The timeline owns only a reference to each write. Retention or a manual
// clear must never cancel an in-flight command or drop its idempotency key.
db.exec(`
  CREATE TABLE IF NOT EXISTS channel_reads (
    seq INTEGER PRIMARY KEY, channel TEXT NOT NULL, at INTEGER NOT NULL, sample TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS reads_by_channel ON channel_reads(channel,seq DESC);
  CREATE INDEX IF NOT EXISTS reads_by_age ON channel_reads(at);
`);
const save=db.prepare('INSERT INTO channel_reads(channel,at,sample) VALUES(?,?,?)');
const trim=db.prepare(`DELETE FROM channel_reads WHERE channel=? AND seq<=(
  SELECT seq FROM channel_reads WHERE channel=? ORDER BY seq DESC LIMIT 1 OFFSET 50)`);
const drop=db.prepare('DELETE FROM channel_reads WHERE channel=?');
const expire=db.prepare('DELETE FROM channel_reads WHERE at<?');
const samples=db.prepare(`SELECT e.at,e.sample,q.json AS command FROM channel_reads e
  LEFT JOIN records q ON q.kind='command' AND q.id=json_extract(e.sample,'$.command')
  WHERE e.channel=? ORDER BY e.seq DESC LIMIT 50`);
function append(id,at,item){
  save.run(id,at,JSON.stringify(item));
  trim.run(id,id);
}
const tracked=['present','value','active','strength','receiving','bridge','error','activeRouteId'];
export function recordReading(row,patch,now){
  if(row.readAt&&tracked.every(key=>!Object.hasOwn(patch,key)||patch[key]===row[key]))return;
  const {present,value,active,strength,bridge,error,activeRouteId}=patch;
  const source=activeRouteId?{gateway:patch.gateway,binding:patch.binding}:undefined;
  append(row.id,now,error?{error,source}:{present,value,active,strength,bridge,source});
  patch.readAt=now;
}
export function recordWrite(q){append(q.channel,q.createdAt,{command:q.id});}
export function clearReadings(id){drop.run(id);}
export function cleanReadings(now){expire.run(now-7*86400000);}
export function clearLog(user,id){
  const row=get('channel',id);
  check(row&&rights(user).share(row),'没有清空日志的权限',403);
  clearReadings(id);
  row.logClearedAt=Date.now();
  put('channel',row);audit(user,'清空信道日志',row.name,row.owner);
  return {channel:id};
}
export function signalLog(user,id,kind='all',page=1){
  const row=get('channel',id);
  check(row&&rights(user).see(row),'无权查看此信道',403);
  oneOf(kind,['all','read','write'],'日志类型');
  int(page,1,5,'页码');
  const events=[];
  for(const entry of samples.iterate(id)){
    const sample=JSON.parse(entry.sample);
    if(!sample.command){
      if(kind!=='write')events.push({at:entry.at,kind:'read',...sample});
    }else if(kind!=='read'&&entry.command){
      const {id,kind:operation,createdAt,finishedAt,status,actor,value,strength,ticks,error,attempts,deliveries}=JSON.parse(entry.command);
      const targets=deliveries?.map(({gateway,binding,side,status,error})=>({gateway,binding,side,status,error}));
      events.push({id,at:createdAt,finishedAt,kind:'write',operation:operation.slice(8),status,actor,value,strength,ticks,error,attempts,targets});
    }
  }
  const total=events.length,pages=Math.max(1,Math.ceil(total/10));
  page=Math.min(page,pages);
  return {channel:id,total,pages,page,events:events.slice((page-1)*10,page*10)};
}
