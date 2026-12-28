import {testItems} from './test-items.mjs';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,mkdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
export async function fixture({production=false,baseDir,adminLab=false,server='server.mjs',samples=true,initialPassword='fixture-pass-42'}={}){
  const work=resolve('.cache','tests');
  await mkdir(work,{recursive:true});
  const dir=baseDir||await mkdtemp(join(work,production?'production-':'demo-'));
  const env={...process.env,INITIAL_ADMIN_PASSWORD_FILE:'',ITEM_ATLAS_DIR:samples?await testItems(dir):join(dir,'item-icons'),PORT:'0',DATA_DIR:dir,POCKET_ADMIN_LAB:adminLab?'1':'0',NODE_ENV:production?'production':'test',POCKET_TUNNEL:'',PUBLIC_ORIGIN:production?'https://pocket.test':''};
  if(initialPassword===null)delete env.INITIAL_ADMIN_PASSWORD;
  else env.INITIAL_ADMIN_PASSWORD=initialPassword;
  const args=samples?['--import','./tools/test-env.mjs',server]:[server];
  const child=spawn(process.execPath,args,{env,stdio:['ignore','pipe','pipe']});
  let output='';
  child.stdout.on('data',chunk=>{output+=chunk;});
  child.stderr.on('data',chunk=>{output+=chunk;});
  const close=async()=>{
    if(child.exitCode==null&&child.signalCode==null){
      const done=once(child,'exit');
      child.kill();await done;
    }
  };
  let base;
  for(let i=0;i<200;i++){
    base=output.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
    if(base||child.exitCode!=null)break;
    await wait(50);
  }
  if(!base){await close();throw Error(output);}
  const keys=JSON.parse(await readFile(join(dir,'gateways.json'),'utf8').catch(error=>{
    if(!samples&&error.code==='ENOENT')return '{}';
    throw error;
  }));
  const invites={};
  const client=(id='')=>{
    let cookie='',setCookie='';
    const send=async(path,body,method=body==null?'GET':'POST',status=200,headers={})=>{
      const binary=Buffer.isBuffer(body);
      const request={method,headers:{...(body==null?{}:{'Content-Type':binary?'application/octet-stream':'application/json'}),
        ...(id?{authorization:'Bearer '+keys[id]}:{}),...(cookie?{cookie}:{}),...headers},
        body:body==null?undefined:binary?body:JSON.stringify(body)};
      let res;
      if(production){
        // A local test proxy sets the same Host header as a TLS terminator.
        const {request:req}=await import('node:http');
        res=await new Promise((ok,fail)=>{
          const length=request.body===undefined?{}:{'Content-Length':Buffer.byteLength(request.body)};
          const stream=req(base+'/api/'+path,{method,headers:{host:'pocket.test',...length,...request.headers}},r=>{
            const chunks=[];r.on('data',d=>chunks.push(d));r.on('end',()=>ok(new Response(Buffer.concat(chunks),{status:r.statusCode,headers:r.headers})));
          });
          stream.on('error',fail);stream.end(request.body);
        });
      }else res=await fetch(base+'/api/'+path,request);
      setCookie=res.headers.get('set-cookie');
      if(setCookie)cookie=setCookie.split(';')[0];
      if(res.headers.get('content-type')?.startsWith('image/')){
        assert.equal(res.status,status);return Buffer.from(await res.arrayBuffer());
      }
      assert.match(res.headers.get('content-type')||'',/^application\/json/,method+' '+path+' HTTP '+res.status);
      const data=await res.json();
      assert.equal(res.status,status,method+' '+path+' '+String(data.error?.message||''));
      return data;
    };
    send.cookie=()=>cookie;
    send.header=()=>setCookie;
    send.login=async(name,password='fixture-pass-42',extra={})=>(await send('auth/login',{name,password,...extra})).snapshot;
    send.snapshot=async()=>(await send('bootstrap')).snapshot;
    return send;
  };
  return {base,keys,invites,client,close,dir,logs:()=>output};
}
