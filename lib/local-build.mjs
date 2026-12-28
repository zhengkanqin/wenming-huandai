import {createHash} from 'node:crypto';
import {existsSync,readFileSync,readdirSync} from 'node:fs';

// The client and the server share JS modules. Capture the files the process
// started with, never the files on disk at the time of a health request.
export function localBuild(){
  const root=new URL('../',import.meta.url);
  const files=['server.mjs','tools/admin-lab.mjs','cct/afn_gateway.lua','cct/startup.lua'];
  for(const dir of ['lib','public']){
    for(const name of readdirSync(new URL(dir+'/',root)))
      if(/\.m?js$/.test(name))files.push(dir+'/'+name);
  }
  const hash=createHash('sha256');
  for(const file of files.sort()){
    const url=new URL(file,root);
    if(existsSync(url))hash.update(file+'\0').update(readFileSync(url)).update('\0');
  }
  return hash.digest('hex');
}
if(import.meta.main)console.log(localBuild());
