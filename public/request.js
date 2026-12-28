export async function request(path,method='GET',body,raw=false,member,bases){
  const init={method,headers:{},credentials:'same-origin',cache:'no-store'};
  if(path==='bootstrap')init.priority='low';
  else if(path.startsWith('projects/'))init.priority='high';
  if(method==='GET'&&/^maps\/[\w-]+\/manifest(?:\?|$)/.test(path))init.cache='no-cache';
  if(member)init.headers['X-Pocket-Member']=member;
  // Heartbeats change channel readings and pins far more often than tiles.
  // Only advertise complete lists already held by this signed-in page.
  const known=new Map();
  for(const m of bases||[])if(Array.isArray(m.tiles)&&/^[\w-]{1,80}$/.test(m.id))
    known.set(m.id+':'+m.version,m);
  if(known.size)init.headers['X-Pocket-Maps']=[...known.keys()].join(',');
  if(path==='session'&&AbortSignal.timeout)init.signal=AbortSignal.timeout(20000);
  if(body!==undefined){
    init.headers['Content-Type']=raw?'application/octet-stream':'application/json';
    init.body=raw?body:JSON.stringify(body);
  }
  let response,data;
  try{response=await fetch('/api/'+path,init);data=await response.json();}
  catch{throw Error('无法连接服务器，请稍后重试');}
  if(!response.ok||!data.ok)throw Object.assign(Error(data.error?.message||'请求失败'),{status:response.status});
  for(const map of data.snapshot?.maps||[]){
    if(!map.reuseTiles)continue;
    const prior=known.get(map.id+':'+map.version);
    if(!prior)throw Error('底图缓存已过期，请刷新');
    map.tiles=prior.tiles;map.previews=prior.previews;
    delete map.reuseTiles;
  }
  return data;
}
