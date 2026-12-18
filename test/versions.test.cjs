"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const v=require("../versions.cjs"),{textDiff}=require("../extension/versions.js");
const sample={title:"样稿",text:["甲","乙"],html:"<p>样稿</p>"};
test("old reviews and approvals survive upgrades without carrying credentials into archives",()=>{
  const legacy={...sample,key:"test-only",version:1,rev:4,log:[{action:"edit",version:1,i:1},{action:"approve",version:1}]};
  assert.equal(v.stage(legacy),"approved");
  const snapshot=v.archive(legacy);
  assert.deepEqual(snapshot.overlay,[1]);
  for(const key of ["key","log","liveAI","managedBy"])assert.ok(!Object.hasOwn(snapshot,key));
  const next=v.publish(legacy,sample,"someone","unused");
  assert.equal(next.managedBy,"root");assert.equal(next.version,2);assert.equal(next.stage,"review");
  const restored=v.publish({...next,liveAI:true},{...snapshot,html:sample.html},"assistant",null,true);
  assert.equal(restored.key,legacy.key);assert.equal(restored.version,3);
  assert.equal(restored.restored,1);assert.equal(restored.liveAI,false);assert.deepEqual(v.overlay(restored),[1]);
  assert.equal(v.stage(restored),"review");
});
test("only five prior editions are kept per article in local mode",async()=>{
  const fs=require("node:fs"),path=require("node:path");
  const dir=fs.mkdtempSync(path.join(require("node:os").tmpdir(),"shiban-history-"));
  const store=v.historyStore(null,dir),id="1".repeat(32);
  try{
    let d=v.publish(null,sample,"owner","secret");
    for(let n=1;n<=7;n++){
      store.backupLocal(id,d,(file,data)=>fs.writeFileSync(file,JSON.stringify(data)));
      d=v.publish(d,{...sample,title:String(n)},"owner","unused");
    }
    assert.deepEqual((await store.list(id,d)).map(x=>x.version),[8,7,6,5,4,3]);
    assert.equal(await store.read(id,1,false),undefined);
    assert.equal((await store.read(id,5,true)).html,sample.html);
    assert.ok(!("html" in await store.read(id,5,false)));
  }finally{for(const file of fs.readdirSync(dir))fs.unlinkSync(path.join(dir,file));fs.rmdirSync(dir)}
});
test("failed or stale database writes do not advance history",async()=>{
  for(const mode of ["ok","stale","denied","failed"]){
    const trace=[];
    const pool={connect:async()=>({release(){trace.push("released")},async query(sql){
      trace.push(sql.split(" ")[0]);
      if(mode==="failed"&&sql==="UPDATE")throw Error("interrupted");
      return {rowCount:(sql.startsWith("SELECT")&&mode==="stale"||sql==="UPDATE"&&mode==="denied")?0:1};
    }})};
    const store=v.historyStore(pool),d=v.publish(null,sample,"owner","unused");
    const run=()=>store.replace("id",{...d,stamp:4},"UPDATE",[]);
    if(mode==="failed")await assert.rejects(run);else assert.equal(await run(),mode==="ok");
    assert.deepEqual(trace.slice(-2),[mode==="ok"?"COMMIT":"ROLLBACK","released"]);
    if(mode==="stale")assert.ok(!trace.includes("INSERT"));
  }
});
test("paragraph alignment handles insertions, revisions, duplicates and long articles",()=>{
  const diff=(a,b)=>textDiff({text:a},{text:b}).map(x=>[x.from,x.to]);
  assert.deepEqual(diff(["甲","乙"],["新","甲","乙"]),[["","新"]]);
  assert.deepEqual(diff(["甲","乙","丙"],["甲","新乙","丙"]),[["乙","新乙"]]);
  assert.deepEqual(diff(["相同","相同","结尾"],["相同","结尾"]),[["相同",""]]);
  const lines=Array.from({length:2200},(_,i)=>"行"+i);
  assert.deepEqual(diff(lines,["开头",...lines]),[["","开头"]]);
});
