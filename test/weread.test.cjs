"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const R=require("../extension/weread.js"),W=require("../extension/wechat-library.js");
const period=W.range("2026-01-01","2026-01-02");
const school={name:"北京大学",id:"MP_WXS_12345"},second={name:"同名校区",id:"MP_WXS_23456"};
const group=(acc,...rows)=>({subReviews:rows.map(([label,date])=>({review:{
  createTime:Date.parse(date)/1000,reviewId:acc.id+"_"+label,mpInfo:{title:label,originalId:label}}}))});
const start="2025-12-31T16:00:00Z",end="2026-01-02T15:59:59Z",old="2025-12-31T15:59:59Z",future="2026-01-02T16:00:00Z";
const page=(a,...reviews)=>R.page({reviews},a.id);
const save=async(row,q)=>{
  const source=q.inspect(row,{...row,ready:true});
  if(source)q.save({title:row.title,blocks:[{type:"paragraph",text:"正文"}]},source);
};
const options=(fn,read=save)=>({client:{page:fn},update:()=>{},signal:new AbortController().signal,read});
test("WeRead: request allowlist, shelf privacy and errors",async()=>{
  const signal=new AbortController().signal,requests=[];
  const client=R.client(signal,async path=>{
    requests.push(path);
    if(path.includes("shelf"))return {status:200,data:{books:[{bookId:"123",title:"私人阅读"},
      {bookId:school.id,title:school.name,private:"SECRET"},{bookId:school.id,title:school.name}]}};
    if(path.includes("articles"))return {status:200,data:{reviews:[group(school,["id1",start])]}};
    return {status:200,html:"<article>正文</article>"};
  },async()=>{});
  assert.deepEqual(await client.shelf(),[{...school,label:"微信读书"}]);
  const sample=await client.page(school.id,2);
  assert.match(await client.body(sample.rows[0].rid),/正文/);
  assert.deepEqual(requests,["/web/shelf/sync?synckey=0&teenmode=0&album=1","/web/mp/articles?bookId=MP_WXS_12345&offset=2","/web/mp/content?reviewId=MP_WXS_12345_id1"]);
  for(const input of [["body","https://unexpected.invalid"],["body",school.id+"_id?other"],["page","MP_WXS_2",-1],["add",school.id]])assert.throws(()=>R.endpoint(...input));
  for(const status of [401,403,429,500,0])assert.throws(()=>R.response("page",{status}),e=>e.pause);
  assert.throws(()=>R.response("body",{status:200,html:"<div>请完成验证</div>"}),e=>e.pause);
  assert.throws(()=>R.shelf({}),e=>e.pause);
});
test("WeRead: direct transport uses only fixed GETs, cannot archive a login payload",async()=>{
  const original=global.fetch;
  try{
    let i=0;
    global.fetch=async(url,init)=>{
      assert.equal(new URL(url).origin,R.origin);assert.equal(init.method,"GET");
      assert.equal(init.redirect,"error");assert.equal(init.credentials,"include");
      return [Response.json({books:[{bookId:school.id,title:school.name},{bookId:"123",title:"其他"}]}),
        Response.json({errCode:-1,detail:"PRIVATE"}),new Response("<h1>登录</h1>"),Response.json({})][i++];
    };
    const client=R.client(new AbortController().signal,undefined,async()=>{});
    assert.equal((await client.shelf()).length,1);
    await assert.rejects(client.shelf(),e=>e.pause&&!e.message.includes("PRIVATE"));
    await assert.rejects(client.page(school.id,0),e=>e.pause);
    await assert.rejects(client.body(school.id+"_abc"),e=>e.pause);
  }finally{global.fetch=original}
});
test("WeRead: group offsets, pinned rows, inclusive China dates, overlap and multiple accounts",async()=>{
  const log=[],job=R.start(period,[school,school,second]);
  await R.run(job,options(async(id,n)=>{
    log.push([id,n]);
    if(id===second.id)return n?page(second):page(second,group(second,["other",start]));
    if(!n)return page(school,group(school,["pinned",old]),group(school,["future",future],["last",end],["same",end]));
    if(n===2)return page(school,group(school,["same",end],["first",start]));
    if(n===3)return page(school,group(school,["below",old]));
    assert.fail("Bad offset");
  }));
  assert.deepEqual(log.map(x=>x[1]),[0,2,3,0,0,1,0]);
  assert.deepEqual(job.queue.results.map(a=>a.title),["last","same","first","other"]);
  assert.equal(job.queue.summary().outside,3);
  assert.equal(job.history[0].inRange,3);
  assert.equal(job.history[1].archived,1);
  assert.deepEqual(W.report(job).unfinishedAccounts,[]);
  assert.doesNotMatch(JSON.stringify(W.collection(job)),/MP_WXS/);
  assert.ok(job.done);
});
test("WeRead: validate publisher, tokens and malformed or repeating pages",async()=>{
  const token="X".repeat(21)+"~";
  const h=group(school,[token,end]);
  assert.ok(page(school,h).rows[0].url.endsWith("_"));
  h.subReviews[0].review.mpInfo.originalId="Y".repeat(22);
  assert.equal(page(school,h).rows[0].url,"");
  for(const bad of [{},{reviews:null},{reviews:[{}]},{reviews:[{subReviews:[]}]},{reviews:[group(second,["x",start])]},
    {reviews:[group(school,["invalid","bad"])]},{reviews:[],hasMore:1}]){
    assert.throws(()=>R.page(bad,school.id),e=>e.pause);
  }
  const job=R.start(period,[school]);
  await assert.rejects(R.run(job,options(async()=>page(school,h))),/重复页/);
  assert.deepEqual(W.report(job).unfinishedAccounts,[school.name]);
  assert.equal(job.done,false);assert.equal(job.queue.results.length,0);
});
test("WeRead: a moving head is rescanned, persistent drift never reports success",async()=>{
  let calls=0;
  const source=()=>page(school,group(school,["item",start],["old",old]));
  const changed=()=>page(school,group(school,["item",start],["addition",end]));
  const job=R.start(period,[school]);
  await R.run(job,options(async(id,n)=>n?page(school):++calls===1?source():changed()));
  assert.equal(calls,4);assert.equal(job.queue.results.length,2);
  const moving=R.start(period,[school]);
  await assert.rejects(R.run(moving,options(async(id,n)=>n?page(school):++calls%2?source():changed())),/目录持续变化/);
  assert.equal(moving.done,false);
});
test("WeRead: verification, cancellation and resume preserve the pending post and earlier successes",async()=>{
  const job=R.start(period,[school,second]);
  let pages=0;
  const load=async(id,n)=>{
    pages++;
    return n||id!==school.id?page(second):page(school,group(school,["one",end],["two",start]));
  };
  const verify=options(load,async(row,q)=>{
    if(row.title==="two")throw R.pause("验证");await save(row,q);
  });
  await assert.rejects(R.run(job,verify),/验证/);
  assert.equal(job.queue.results.length,1);
  assert.equal(job.queue.todo[0].title,"two");
  assert.deepEqual(W.report(job).unfinishedAccounts,[school.name,second.name]);
  const stop=new AbortController();stop.abort();
  await assert.rejects(R.run(job,{...verify,signal:stop.signal}),e=>e.name==="AbortError");
  await R.run(job,options(load));
  assert.equal(pages,5);
  assert.ok(job.done);assert.deepEqual(job.queue.results.map(a=>a.title),["one","two"]);
});

test("WeRead: a pre-existing reading tab serves isolated requests without activating, navigating or closing it",async()=>{
  const oldChrome=global.chrome,oldLocation=global.location,oldFetch=global.fetch;
  let reads=0,queries=0;
  try{
    global.location={origin:R.origin};
    global.fetch=async (url,init)=>{
      assert.equal(new URL(url).origin,R.origin);
      assert.equal(init.credentials,"include");
      assert.equal(init.method,"GET");
      reads++;
      return Response.json({books:[{bookId:school.id,title:school.name,extra:"PRIVATE"},{bookId:"1",title:"PRIVATE"}]});
    };
    global.chrome={tabs:{query:async opt=>{
      assert.deepEqual(opt,{url:"https://weread.qq.com/*"});queries++;
      return [{id:6,url:R.origin+"/",status:"complete",active:false}];
    }},scripting:{executeScript:async injection=>{
      assert.deepEqual(injection.target,{tabId:6});assert.equal(injection.world,"ISOLATED");
      assert.equal(injection.args.length,1);
      const result=await injection.func(...injection.args);
      assert.doesNotMatch(JSON.stringify(result),/PRIVATE/);
      return [{result}];
    }}};
    const client=R.client(new AbortController().signal,undefined,async()=>{});
    assert.deepEqual(await client.shelf(),[{...school,label:"微信读书"}]);
    global.location={origin:"https://other.invalid"};
    await assert.rejects(client.shelf(),e=>e.pause);
    assert.equal(queries,2);assert.equal(reads,1);
  }finally{global.chrome=oldChrome;global.location=oldLocation;global.fetch=oldFetch}
});
