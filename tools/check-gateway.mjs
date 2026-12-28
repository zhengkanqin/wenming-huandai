import {readFileSync,readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import luaparse from 'luaparse';
import assert from 'node:assert/strict';
for(const dir of ['lib','public','tools','tests','.']){
  for(const name of readdirSync(dir).filter(f=>/\.m?js$/.test(f))){
    const p=join(dir,name);
    const check=spawnSync(process.execPath,['--check',p]);
    if(check.status)throw Error(check.stderr.toString());
  }
}
for(const p of ['cct/startup.lua','cct/afn_gateway.lua']){
  const source=readFileSync(p,'utf8');
  luaparse.parse(source,{luaVersion:'5.2'});
  if(!p.includes('afn_gateway'))continue;
  for(const name of ['listChannels','getChannelValue','setChannelValue','set','clear','pulse'])assert.match(source,new RegExp('\\b'+name+'\\b'));
  assert.match(source,/post\("ack",result\)/);
  assert.match(source,/post\("sync",/);
  assert(source.indexOf('save(path,"{}")')<source.indexOf('pcall(apply,c,index)'));
  assert(!/loadstring|http\.get\(/.test(source));
}
console.log('JavaScript and Lua syntax, CC gateway calls OK');
