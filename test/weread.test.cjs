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

test("WeRead: valid shelf and denied catalog are different from expired login, including nested codes",async()=>{
  const saved=global.fetch,queue=[];
  try{
    global.fetch=async(url,init)=>{
      assert.equal(init.method,"GET");
      return queue.shift();
    };
    const client=R.client(new AbortController().signal,undefined,async()=>{});
    queue.push(Response.json({books:[]}));
    await client.shelf();
    for(const [raw,kind,diagnostic] of [
      [Response.json({data:{errcode:-2042,errmsg:"PRIVATE"}}),"access","-2042"],
      [Response.json({errCode:"-2012",errMsg:"PRIVATE"}),"login","-2012"],
      [Response.json({errcode:-2041}),"unavailable","-2041"],
      [Response.json({errCode:-1234}),"service","-1234"],
      [new Response("PRIVATE",{status:403}),"access","HTTP 403"],
      [new Response("请完成验证"),"verify","验证"],
      [new Response("<html>PRIVATE</html>"),"format","未收到"],
      [new Response("PRIVATE",{status:429}),"rate","429"]
    ]){
      queue.push(raw);
      await assert.rejects(client.page(school.id,0),e=>{
        assert.ok(e.pause);assert.equal(e.kind,kind);assert.equal(e.stage,"目录");
        assert.match(e.message,/书架可读/);assert.ok(e.message.includes(diagnostic),e.message);
        assert.doesNotMatch(e.message,/PRIVATE/);
        if(kind!=="login")assert.doesNotMatch(e.message,/登录/);
        if(kind==="access")assert.match(e.message,/加入微信读书书架/);
        return true;
      });
    }
    queue.push(Response.json({data:{reviews:[]}}));
    const job=R.start(period,[school]);
    await assert.rejects(R.run(job,{...options(null),client}),/首页也没有返回文章/);
    assert.equal(job.done,false);
  }finally{global.fetch=saved}
});
test("WeRead: confirmed add posts one book ID, then verifies shelf membership and never repeats it",async()=>{
  const prev=global.fetch;
  const calls=[],books=[];
  try{
    global.fetch=async(url,init)=>{
      calls.push(init.method);
      if(init.method==="POST"){
        assert.equal(url,R.origin+"/mp/shelf/addToShelf");
        assert.deepEqual(JSON.parse(init.body),{bookIds:[school.id]});
        assert.equal(init.redirect,"error");
        books.push({bookId:school.id,title:school.name,deepLink:"weread://mp?x=1&v=abc123&ticket=PRIVATE"});
        return Response.json({success:1});
      }
      assert.ok(url.startsWith(R.origin+"/web/shelf/sync?"));
      return Response.json({books});
    };
    const client=R.client(new AbortController().signal,undefined,async()=>{});
    await assert.rejects(client.join("MP_WXS_123&other"),/标识/);
    const added=await client.join(school.id);
    assert.equal(client.shelfStatus(school.id),true);
    assert.equal(R.readerUrl(added[0]),R.origin+"/web/mp/reader/abc123");
    assert.doesNotMatch(JSON.stringify(added),/PRIVATE|ticket/);
    assert.equal(R.readerUrl({readerKey:"a/../../bad"}),"");
    await client.join(school.id);
    assert.deepEqual(calls,["GET","POST","GET","GET"]);
  }finally{global.fetch=prev}
});
test("WeRead: rejected or not yet confirmed joins never report success or silently retry",async()=>{
  const controller=new AbortController(),noop=async()=>{};
  let writes=0,status=403;
  const c=R.client(controller.signal,async(path,signal,opt)=>{
    if(opt.addId){writes++;return {status}}
    return {status:200,data:{books:[]}};
  },noop);
  await assert.rejects(c.join(school.id),e=>e.kind==="access"&&e.stage==="加入书架");
  status=200;
  await assert.rejects(c.join(school.id),/暂未返回/);
  controller.abort();
  await assert.rejects(c.join(school.id),e=>e.name==="AbortError");
  assert.equal(writes,2);
});
test("WeRead: prefer the exact publisher reading page for both directory and content without changing any tab",async()=>{
  const prev=global.chrome,targets=[];
  try{
    const links=["/","/web/mp/reader/other","/web/mp/reader/abc123?x=1"];
    global.chrome={tabs:{query:async()=>links.map((path,id)=>({id:id+1,status:"complete",url:R.origin+path}))},
      scripting:{executeScript:async ({target,args,world})=>{
        targets.push(target.tabId);
        assert.equal(world,targets.length===1?"ISOLATED":"MAIN");
        if(targets.length===1)return [{result:{status:200,data:{books:[{bookId:school.id,title:school.name,readerKey:"abc123"}]}}}];
        assert.equal(args[3],"/web/mp/reader/abc123");
        return [{result:{status:200,data:{reviews:[]},html:"正文"}}];
      }}};
    const c=R.client(new AbortController().signal,undefined,async()=>{});
    await c.shelf();await c.page(school.id,0);await c.body(school.id+"_abc");
    assert.deepEqual(targets,[1,3,3]);
  }finally{global.chrome=prev}
});

test("WeRead: -2041 pauses once, matching reader is used only when ready, no fallback on refusal",async()=>{
  const oldChrome=global.chrome,oldLocation=global.location,oldFetch=global.fetch,oldDoc=global.document;
  const root=R.origin,reader="/web/mp/reader/abc123";
  const tabs=[{id:1,url:root+"/",status:"complete"},{id:2,url:root+reader+"x",status:"complete"}];
  const requests=[];
  let prompt=false,answer=false,switched=false;
  try{
    global.document={querySelectorAll:()=>prompt?[{checkVisibility:()=>true,getClientRects:()=>[{}]}]:[]};
    global.fetch=async(url,opt)=>{
      requests.push([global.location.pathname,opt.method]);
      if(url.includes("shelf/sync"))return Response.json({books:[{bookId:school.id,title:school.name,deepLink:"weread://mp?v=abc123&secret=PRIVATE"}]});
      if(switched)global.location.pathname="/web/mp/reader/different";
      if(!answer)return Response.json({data:{errcode:"-2041",errmsg:"PRIVATE"}});
      if(url.includes("mp/content"))return new Response('<div id="js_content">正文</div>');
      return Response.json({reviews:url.endsWith("offset=0")?[group(school,["item",start])]:[]});
    };
    global.chrome={tabs:{query:async()=>tabs},scripting:{executeScript:async({target,func,args,world})=>{
      const tab=tabs.find(t=>t.id===target.tabId);
      assert.equal(world,tab.id===3?"MAIN":"ISOLATED");
      assert.ok([1,3].includes(tab.id));
      global.location=new URL(tab.url);
      if(world==="MAIN"){
        assert.equal(args[3],reader);
        assert.equal((await func("/mp/shelf/addToShelf",null,school.id,reader)).status,0);
        assert.equal((await func(R.endpoint("shelf"),null,"",reader)).status,0);
      }
      return [{result:await func(...args)}];
    }}};
    const client=R.client(new AbortController().signal,undefined,async()=>{});
    await client.shelf();
    const job=R.start(period,[school]);
    const resume=()=>R.run(job,{...options(null),client});
    await assert.rejects(resume(),e=>e.pause&&e.kind==="unavailable"&&e.readerId===school.id&&
      /北京大学.*已在书架/.test(e.message)&&/-2041/.test(e.message)&&/未匹配/.test(e.message)&&!/PRIVATE|登录|要求验证/.test(e.message));
    assert.equal(job.reader.next,0);assert.equal(job.done,false);
    assert.deepEqual(requests,[["/","GET"],["/","GET"]]);
    tabs.push({id:3,url:root+reader+"/?x=1#article",status:"loading",active:false});
    await assert.rejects(resume(),e=>e.kind==="loading");
    tabs[2].status="complete";prompt=true;
    await assert.rejects(resume(),e=>e.kind==="verify");
    assert.equal(requests.length,2);
    prompt=false;
    await assert.rejects(resume(),e=>e.kind==="unavailable"&&!e.readerId&&/已匹配/.test(e.message));
    assert.deepEqual(requests.slice(2),[[reader+"/","GET"]]);
    await assert.rejects(client.body(school.id+"_item"),e=>e.stage==="正文"&&e.kind==="unavailable"&&/已匹配/.test(e.message));
    switched=true;answer=true;
    await assert.rejects(resume(),e=>e.kind==="changed");
    switched=false;
    await resume();
    assert.equal(job.done,true);assert.equal(job.queue.results.length,1);
    assert.match(await client.body(school.id+"_item"),/正文/);
    assert.ok(requests.slice(2).every(([path,method])=>path===reader+"/"&&method==="GET"));
  }finally{
    global.chrome=oldChrome;global.location=oldLocation;global.fetch=oldFetch;
    if(oldDoc===undefined)delete global.document;else global.document=oldDoc;
  }
});
test("WeRead: unavailable body rows remain in the dated manifest without hiding later posts",async()=>{
  const job=R.start(period,[school]);
  const part=page(school,group(school,["empty",start],["movie",start],["gone",end],["good",end]));
  await R.run(job,options(async(id,n)=>n?page(school):part,async(row,q)=>{
    if(row.title==="good")return save(row,q);
    if(row.title==="movie")throw Object.assign(Error("视频消息"),{kind:"video"});
    R.response("body",{status:row.title==="gone"?410:404});
  }));
  const out=W.report(job);
  assert.equal(out.success,1);assert.equal(out.errors.length,3);
  assert.equal(out.history[0].inRange,4);
  assert.deepEqual(out.index.map(x=>x.status).sort(),["missing","missing","partial","video"]);
  assert.doesNotMatch(JSON.stringify(out.index),/MP_WXS_/);
});
