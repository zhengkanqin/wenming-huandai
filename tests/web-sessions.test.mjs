import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {fixture} from '../tools/test-service.mjs';

const remember={keepSignedIn:true};
const randomPassword=()=>randomBytes(20).toString('base64url');
const cookieDigest=cookie=>createHash('sha256').update(cookie.split('=')[1]).digest('hex');
const preview=async(f,cookie)=>(await f.client()('session',null,'GET',200,{cookie})).snapshot;
const rejected=async(f,cookie)=>{
  assert.equal(await preview(f,cookie),null);
  await f.client()('bootstrap',null,'GET',401,{cookie});
};
function inspect(dir,fn){
  const db=new DatabaseSync(join(dir,'pocket.sqlite'));
  try{return fn(db);}finally{db.close();}
}
async function server(t,baseDir){
  const f=await fixture({production:true,baseDir});
  t.after(f.close);
  return f;
}

test('普通登录 24 小时，主动勾选保持登录 30 天，重启后按原期限恢复',async t=>{
  const f=await server(t),normal=f.client(),personal=f.client(),unknown=f.client();
  const start=Date.now();
  await normal.login('admin');
  await personal.login('admin',undefined,remember);
  await unknown.login('admin',undefined,{keepSignedIn:'false',expires:Number.MAX_SAFE_INTEGER});
  for(const c of [normal,personal,unknown]){
    const header=c.header();
    assert.match(header,/; HttpOnly; SameSite=Strict;/);
    assert.match(header,/; Secure$/);
    assert.equal(+header.match(/Max-Age=(\d+)/)[1],c===personal?2592000:86400);
  }
  const a=normal.cookie(),b=personal.cookie(),end=Date.now();
  assert.notEqual(a,b);
  await f.close();
  const rows=inspect(f.dir,db=>db.prepare('SELECT * FROM web_sessions ORDER BY id').all());
  assert.equal(rows.length,3);
  for(const [cookie,seconds] of [[a,86400],[b,2592000]]){
    const row=rows.find(r=>r.id===cookieDigest(cookie));
    assert.equal(row.member,'admin');
    assert.ok(row.expires>=start+seconds*1000&&row.expires<=end+seconds*1000);
    assert.ok(!JSON.stringify(rows).includes(cookie.split('=')[1]));
  }
  const back=await server(t,f.dir);
  for(const cookie of [a,b]){
    assert.equal((await preview(back,cookie)).user.name,'admin');
    await back.client()('bootstrap',null,'GET',200,{cookie});
  }
  assert.deepEqual(inspect(f.dir,db=>db.prepare('SELECT * FROM web_sessions ORDER BY id').all()),rows);
  const exit=back.client();
  await exit('auth/logout',{},'POST',200,{cookie:b});
  assert.match(exit.header(),/Max-Age=0/);
  await rejected(back,b);
  await back.close();
  const again=await server(t,f.dir);
  await rejected(again,b);
  assert.equal((await preview(again,a)).user.name,'admin');
});

test('服务端清理过期和失效的持久登录，账号切换不保留旧票据',async t=>{
  const f=await server(t),client=f.client(),old=f.client(),invalid=f.client();
  await client.login('admin',undefined,remember);
  const first=client.cookie(),name='TrialAccount',password=randomPassword();
  await client('control/users',{name,password});
  await client.login(name,password,remember);
  const switched=client.cookie();
  await rejected(f,first);
  await old.login('admin',undefined,remember);
  await invalid.login('admin',undefined,remember);
  await f.close();
  inspect(f.dir,db=>{
    db.prepare('UPDATE web_sessions SET expires=? WHERE id=?').run(Date.now()-100,cookieDigest(old.cookie()));
    db.prepare('UPDATE web_sessions SET stamp=? WHERE id=?').run('outdated',cookieDigest(invalid.cookie()));
  });
  const back=await server(t,f.dir);
  for(const cookie of [first,old.cookie(),invalid.cookie()])await rejected(back,cookie);
  assert.equal((await preview(back,switched)).user.name,name);
  await back.client()('bootstrap',null,'GET',401,{cookie:switched,'X-Pocket-Member':'admin'});
  assert.equal(inspect(f.dir,db=>db.prepare('SELECT count(*) AS n FROM web_sessions').get().n),1);
});

test('本人改密只保留当前设备，管理员重置密码撤销所有设备，包括重启后尚未上线的设备',async t=>{
  const f=await server(t),admin=f.client(),a=f.client(),b=f.client(),c=f.client();
  const name='RailPlayer',password=randomPassword(),next=randomPassword();
  await admin.login('admin',undefined,remember);
  await admin('control/users',{name,password});
  for(const device of [a,b,c])await device.login(name,password,remember);
  await f.close();
  const back=await server(t,f.dir);
  assert.equal((await preview(back,b.cookie())).user.name,name);
  await back.client()('auth/password',{current:password,next},'POST',200,{cookie:a.cookie()});
  for(const device of [b,c])await rejected(back,device.cookie());
  const more=back.client();
  await more.login(name,next,remember);
  await back.close();
  const again=await server(t,f.dir);
  assert.equal((await preview(again,a.cookie())).user.name,name);
  await again.client()('control/users/'+name+'/password',{next:randomPassword()},'POST',200,{cookie:admin.cookie()});
  for(const device of [a,b,c,more])await rejected(again,device.cookie());
  await again.close();
  const last=await server(t,f.dir);
  for(const device of [a,b,c,more])await rejected(last,device.cookie());
  assert.equal((await preview(last,admin.cookie())).user.name,'admin');
});
