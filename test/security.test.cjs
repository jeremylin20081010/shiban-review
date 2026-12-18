"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const crypto=require("node:crypto");
const {createAdmin,canManage}=require("../admin.cjs");
const vault=require("../studio/vault.js");

function browser(){
  const url="https://example.org/v1/chat/completions",model="test";
  const original=JSON.stringify({url,model,key:"test-original"});
  const storage={value:original,getItem(){return this.value},setItem(name,value){this.value=value}};
  const rows=new Map();
  const db={async add(id,row){rows.set(id,structuredClone(row))},async get(id){return rows.get(id)}};
  return {url,model,original,storage,db,rows,store:vault.open(storage,db,crypto.webcrypto)};
}
test("browser migrates only after a verified read and binds ciphertext to the API URL",async()=>{
  const {url,model,storage,store,rows}=browser();
  const c=await store.load();
  assert.equal(await store.read(c),"test-original");
  assert.equal((await store.load()).id,c.id);
  assert.equal(storage.value.includes("test-original"),false);
  const row=rows.get(c.id);
  assert.equal(row.handle.extractable,false);
  assert.equal(row.handle.algorithm.name,"AES-GCM");
  assert.equal(row.handle.algorithm.length,256);
  assert.equal(row.iv.length,12);
  await assert.rejects(()=>store.read({...c,url:"https://changed.example.org"}));
  await assert.rejects(()=>store.save("https://changed.example.org",model,"",c.id,()=>{}));
  const next=await store.save(url,"new-model","",c.id,()=>{});
  assert.equal(await store.read(next),"test-original");
  await assert.rejects(()=>store.save(url,model,"stale",c.id,()=>{}));
  assert.equal((await store.load()).id,next.id);
});
test("read, storage, corruption and concurrent migration failures preserve prior data",async()=>{
  for(const problem of ["add","get","verify","quota","stale","invalid"]){
    const {store,storage,db,original}=browser();
    if(problem==="add"||problem==="get")db[problem]=async()=>{throw Error("blocked")};
    if(problem==="verify")db.get=async()=>({cipher:null});
    if(problem==="quota")storage.setItem=()=>{throw Error("quota")};
    if(problem==="stale"){
      const add=db.add;
      db.add=async(...args)=>{await add(...args);storage.value="changed"};
    }
    if(problem==="invalid")storage.value="unreadable";
    await assert.rejects(()=>store.load());
    assert.equal(storage.value,problem==="stale"?"changed":problem==="invalid"?"unreadable":original);
  }
  const {store,storage,db,url,model}=browser();
  const c=await store.load(),prior=storage.value;
  db.add=async()=>{throw Error("quota")};
  await assert.rejects(()=>store.save(url,model,"replacement",c.id,()=>{}));
  assert.equal(storage.value,prior);assert.equal(await store.read(c),"test-original");
});
test("all drafts, own drafts and legacy drafts stay separate",()=>{
  const own={scope:"own",id:"20"};
  assert.ok(canManage(own,{managedBy:"20"}));
  for(const draft of [{},{managedBy:"root"},{managedBy:"21"}]){
    assert.ok(!canManage(own,draft));assert.ok(canManage({...own,scope:"all"},draft));
  }
  assert.ok(!canManage(null,{managedBy:"20"}));
  assert.ok(!canManage({...own,scope:"all"},null));
});

const base="https://test.example.org";
function setup(){
  const env={SHIBAN_OWNER_ID:"10",GITHUB_CLIENT_ID:"sample",GITHUB_CLIENT_SECRET:"fake"};
  const sessions=new Map(),members=new Map();
  let profile={id:10,login:"owner",type:"User"},exchanges=0;
  const request=async(url,opts)=>{
    if(url.endsWith("/access_token")){
      exchanges++;
      assert.ok(opts.body.get("code_verifier"));
      return {ok:true,json:async()=>({access_token:"test-token"})};
    }
    return {ok:true,json:async()=>profile};
  };
  const pool={async query(sql,a=[]){
    let row;
    if(sql.startsWith("SELECT s.account")){
      const s=sessions.get(a[0]);
      if(s)row={...s,scope:members.get(s.id)?.scope};
    }else if(sql.startsWith("INSERT INTO shiban_sessions")){
      if(a[1]===a[3]||members.has(a[1])){row={id:a[1],login:a[2]};sessions.set(a[0],row)}
    }else if(sql.startsWith("UPDATE shiban_sessions")){
      const s=sessions.get(a[0]),unlock=sql.includes("reveal_until=now()");
      if(s&&s.id===a[1]&&(unlock||s.unlocked)){s.unlocked=unlock;row=s}
    }else if(sql.startsWith("INSERT INTO shiban_managers"))members.set(a[0],{id:a[0],scope:a[2]});
    else if(sql.startsWith("UPDATE shiban_managers SET scope")){
      row=members.get(a[1]);if(row)row.scope=a[0];
    }else if(sql.startsWith("UPDATE shiban_managers SET token_hash")){
      row=members.get(a[1]);if(row)row.hash=a[0];
    }else if(sql.startsWith("SELECT id,scope FROM shiban_managers")){
      row=[...members.values()].find(x=>x.hash===a[0]);
    }else if(sql.startsWith("WITH removed")){
      members.delete(a[0]);for(const [k,v] of sessions)if(v.id===a[0])sessions.delete(k);
    }else if(!sql.startsWith("DELETE FROM shiban_sessions"))throw Error("unexpected query");
    return {rows:row?[row]:[]};
  }};
  const server=createAdmin({pool,base,env,admin:"test-master",request});
  async function call(action,cookie="",data={},origin=base,url="/admin/api"){
    const result={};
    const res={setHeader(k,v){result[k]=v},writeHead(status,headers){result.status=status;result.location=headers.Location},end(){}};
    const req={url,method:action?"POST":"GET",headers:{origin,cookie,"x-shiban":"dashboard","content-type":"application/json"},
      async *[Symbol.asyncIterator](){yield Buffer.from(JSON.stringify({action,...data}))}};
    await server.route(req,res,(status,body)=>Object.assign(result,{status,body}));
    return result;
  }
  async function oauth(action="login",sid=""){
    const start=await call(action,sid);
    const params=new URL(start.body.url).searchParams;
    assert.equal(params.get("redirect_uri"),base+"/admin/callback");
    assert.equal(params.get("code_challenge_method"),"S256");
    assert.equal(params.get("scope"),"");
    const binding=start["Set-Cookie"].split(";")[0];
    const finish=cookie=>call(null,cookie,{},base,"/admin/callback?code=fake&state="+params.get("state"));
    const count=exchanges;
    assert.equal((await finish("")).location,"/admin/#failed");
    assert.equal(exchanges,count);
    const result=await finish(binding);
    assert.equal((await finish(binding)).location,"/admin/#failed");
    assert.equal(exchanges,count+1);
    return result;
  }
  return {server,call,oauth,members,switchAccount(id){profile={id,login:"member",type:"User"}}};
}
test("only verified owner can perform a single reveal, never by cross-origin POST",async()=>{
  const {call,oauth,switchAccount}=setup();
  assert.equal((await call("reveal")).status,401);
  const cookie=(await oauth())["Set-Cookie"][1];
  assert.ok(cookie.includes("HttpOnly; Secure; SameSite=Strict"));
  const sid=cookie.split(";")[0];
  assert.equal((await call("me",sid)).body.user.owner,true);
  assert.equal((await call("reveal",sid)).status,403);
  assert.equal((await call("verify",sid,{},"https://other.example.org")).status,403);
  assert.equal((await oauth("verify",sid)).location,"/admin/#verified");
  assert.equal((await call("reveal",sid)).body.value,"test-master");
  assert.equal((await call("reveal",sid)).status,403);
  switchAccount(20);
  assert.equal((await oauth("verify",sid)).location,"/admin/#failed");
  assert.equal((await call("reveal",sid)).status,403);
});
test("owner alone can grant, narrow and revoke. Member sessions and tokens lose access",async()=>{
  const {server,call,oauth,switchAccount,members}=setup();
  const root=(await oauth())["Set-Cookie"][1].split(";")[0];
  switchAccount(20);
  assert.equal((await oauth()).location,"/admin/#denied");
  const grant={id:"20",login:"member",scope:"own"};
  assert.equal((await call("grant",root,{...grant,id:"99"})).status,409);
  for(const bad of [{id:"10"},{scope:"owner"}]){
    assert.equal((await call("grant",root,{...grant,...bad})).status,403);
  }
  assert.equal((await call("grant",root,grant)).status,200);
  const sid=(await oauth())["Set-Cookie"][1].split(";")[0];
  for(const action of ["verify","reveal","scope","grant","lookup","members","revoke","finalize","unlock"]){
    assert.equal((await call(action,sid,grant)).status,403);
  }
  const token=(await call("token",sid)).body.value;
  assert.notEqual(members.get("20").hash,token);
  assert.equal((await server.actor(token)).scope,"own");
  const next=(await call("token",sid)).body.value;
  assert.equal(await server.actor(token),null);
  for(const scope of ["all","own"]){
    assert.equal((await call("scope",root,{id:"20",scope})).status,200);
    assert.equal((await server.actor(next)).scope,scope);
    assert.equal((await call("me",sid)).body.user.scope,scope);
  }
  assert.equal((await call("revoke",root,{id:"10"})).status,403);
  assert.equal((await call("revoke",root,{id:"20"})).status,200);
  assert.equal(await server.actor(next),null);
  assert.equal((await call("token",sid)).status,401);
  assert.equal((await server.actor("test-master")).scope,"all");
});
