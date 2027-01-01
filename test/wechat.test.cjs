"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const W=require("../extension/wechat-library.js");
const browser=fs.readFileSync(path.join(__dirname,"../extension/wechat-browser.js"),"utf8");
const period=W.range("2026-01-01","2026-01-31");
const a="https://mp.weixin.qq.com/s/articleA",b="https://mp.weixin.qq.com/s/articleB";
const account="校园动态";
const post=(url,date="2026-01-30")=>({account,title:"学生交流",url,date});
const indexCode=fs.readFileSync(path.join(__dirname,"../extension/wechat-index.js"),"utf8");
const I=new Function("WxLibrary",indexCode+"\nreturn WxIndex;")(W);
const collect=async (row,q)=>{
  const src=q.inspect(row,post(row.url,row.date));
  if(src)q.save({title:row.title,blocks:[{type:"paragraph",text:"你好"}]},src);
};
const task=(page,options={})=>({page,read:collect,update:()=>{},wait:async()=>{},signal:new AbortController().signal,quota:10,...options});

test("publishing dates are inclusive China days, including UTC midnight edges",()=>{
  assert.equal(W.day("2025-12-31T16:00:00Z"),period.start);
  assert.equal(W.day("2026年1月31日 23:59"),period.end);
  assert.equal(W.day("2026-02-29"),"");
  assert.ok(W.within(W.day("2026-01-31T15:59:59Z"),period));
  assert.ok(!W.within(W.day("2026-01-31T16:00:00Z"),period));
  assert.throws(()=>W.range(period.end,period.start));
});
test("accept canonical WeChat articles only and keep distinct positions in multi-post pushes",()=>{
  const long="http://mp.weixin.qq.com/s?__biz=QWJjZA==&mid=142&idx=2&sn=efabcd";
  assert.deepEqual(W.links(a+"?scene=1#wechat_redirect\n"+a+"，"+b),[a,b]);
  assert.notEqual(W.link(long),W.link(long.replace("idx=2","idx=1")));
  assert.ok(W.link(long+"&pass_ticket=private").startsWith("https://mp.weixin.qq.com/s?"));
  assert.ok(!W.link(long+"&pass_ticket=private").includes("private"));
  for(const url of ["https://mp.weixin.qq.com.evil.example/s/articleA","https://user@mp.weixin.qq.com/s/articleA",
    "https://mp.weixin.qq.com/cgi-bin/home","https://weixin.sogou.com/other?url=a","javascript:alert(1)"])
    assert.equal(W.resultLink(url),"");
});
test("supplementary public search never queries an account name as history",async()=>{
  const accounts=W.publicAccounts([post(a),post(a+"?scene=xx"),{...post(b),account:"另一个号"}]);
  const job=W.batch(period,[accounts[0]],[],false);
  await W.run(job,task(async()=>assert.fail("unrequested search page")));
  assert.deepEqual(job.queue.results.map(r=>r.source.url),[a]);
  assert.equal(job.queue.summary().duplicates,1);
  assert.ok(job.done);
  assert.equal(W.report(job).overview.medianBodyChars,2);
});
test("local index searches saved names without third-party directory traffic",()=>{
  assert.equal(I.update,undefined);
  assert.equal(I.refresh,undefined);
  assert.equal(typeof I.match,"function");
  assert.deepEqual(I.match([{name:"北京大学医院",id:"1"},{name:"北京大学",id:"2"}],"北京大学").map(a=>a.id),["2","1"]);
});
test("merged windows keep older posts and omit temporary search URLs and access parameters",()=>{
  const old=[post(a+"?pass_ticket=private"),post("https://weixin.sogou.com/link?url=secret")];
  const rows=I.merge(old,[post(b),{url:a}]);
  assert.equal(rows.length,2);
  assert.equal(rows.find(x=>x.url===a).date,"2026-01-30");
  assert.doesNotMatch(JSON.stringify(rows),/private|ticket|secret|sogou/);
  const long="https://mp.weixin.qq.com/s?__biz=abc&mid=123&idx=";
  assert.equal(I.merge([post(long+"1&sn=a")],[post(long+"2&sn=b"),post(long+"1&sn=c")]).length,2);
});
test("refresh two account windows before date filtering, keep cached rows when a feed fails",async()=>{
  const id="gh_alfa",other="gh_beta",z=a+"Z";
  const job=W.batch(period,[{id,name:account,feed:true},{id:other,name:account,feed:true,seeds:[post(b)]}],[]);
  assert.equal(job.queue.todo.length,0);
  const seen=[];
  await W.run(job,task(async source=>{
    seen.push(source.id);
    if(source.id===other)throw Error("unavailable");
    return {rows:[post(z,"2025-12-31"),post(a,"2025-12-31T16:00:00Z")]};
  }));
  assert.deepEqual(seen,[id,other]);
  assert.deepEqual(job.queue.results.map(x=>[x.source.accountId,x.source.url]),[[id,a],[other,b]]);
  assert.equal(W.report(job).history[0].oldest,"2025-12-31");
  assert.equal(job.queue.summary().outside,1);
  assert.match(job.queue.notes.join(""),/更新失败/);
  assert.throws(()=>job.queue.inspect({accountId:id},{accountId:other,...post(a)}),/不符/);
});
test("retain bylines without reusable URLs, sort exact names first and keep unsafe URLs out of the queue",()=>{
  const rows=[{account:"校园",url:a},{account:"北京大学图书馆",url:"javascript:alert(1)"},
    {account:"北京大学",url:""},{account:"北 京 大 学",url:b}];
  const people=W.publicAccounts(rows,"北京大学");
  assert.deepEqual(people.map(x=>x.name),["北京大学","北京大学图书馆","校园"]);
  const job=W.batch(period,people,[],false);
  assert.deepEqual(job.queue.todo.map(x=>x.url),[b,a]);
  assert.equal(job.pages.length,0);
  assert.doesNotMatch(JSON.stringify(people),/javascript:/);
});
test("an article reached through a temporary search URL must expose a public permalink",()=>{
  const q=W.createQueue(period);
  const temp="https://mp.weixin.qq.com/s?src=search&signature=temporary";
  const signed="http://mp.weixin.qq.com/s?src=11&timestamp=1750000000&ver=1&signature=temporary";
  assert.ok(W.resultLink(signed).startsWith("https://mp.weixin.qq.com/s?"));
  assert.equal(W.resultLink(signed+"&pass_ticket=forbidden"),"");
  assert.equal(W.link(signed),"");
  const postMeta=post(temp);
  assert.throws(()=>q.inspect({},postMeta));
  const recovered=q.inspect({account},{...post(signed),ready:true});
  assert.equal(recovered.url,"");
  const record={title:"活动",blocks:[{text:"原文"}]};
  q.save(record,recovered);q.save(record,recovered);
  q.save({...record,blocks:[{text:"另一篇"}]},recovered);
  assert.equal(q.results.length,2);
  assert.doesNotMatch(JSON.stringify(q.results),/signature|timestamp/);
  const source=q.inspect({account},{...postMeta,canonical:"https://example.org/s/entry",shared:a+"?scene=20"});
  assert.equal(source.url,a);
  assert.ok(!JSON.stringify(source).includes("temporary"));
});

test("pausing while refreshing preserves the unprocessed window and avoids duplicate reads",async()=>{
  const job=W.batch(period,[{id:"gh_a",name:account,feed:true}],[]);
  const ctl=new AbortController();
  await assert.rejects(W.run(job,task(async()=>{ctl.abort();return {rows:[post(a)]}},{signal:ctl.signal})));
  assert.equal(job.pages.length,1);
  await W.run(job,task(async()=>({rows:[post(a),post(a)]})));
  assert.equal(job.queue.results.length,1);
  assert.equal(W.report(job).unfinishedAccounts.length,0);
});
test("abort preserves the pending article and failures never silently become successful",async()=>{
  const job=W.batch(period,[],[a,b],false),controller=new AbortController();
  await assert.rejects(()=>W.run(job,task(null,{signal:controller.signal,read:async()=>{
    controller.abort();controller.signal.throwIfAborted();
  }})));
  assert.equal(job.queue.todo.length,2);
  await W.run(job,task(null,{read:async(row,q)=>{
    if(row.url===b)throw Error("injected details ?token=private");
    assert.equal(row.date,""); // A shared link has no date until we open the page.
    await collect({...row,date:"2026-01-30"},q);
  }}));
  assert.equal(job.queue.results.length,1);
  assert.equal(job.queue.errors.length,1);
  assert.doesNotMatch(JSON.stringify(W.collection(job)),/private/);
  assert.throws(()=>job.queue.inspect({account:"别的号"},post(a)));
  assert.throws(()=>job.queue.inspect({},post(a,"")));
});
test("offline export skips uncached metadata without blocking later cached posts",async()=>{
  const urls=[a+"1",a+"2",a+"3",b];
  const job=W.batch(period,[],urls);job.offline=true;
  await W.run(job,task(null,{read:async(row,q)=>{
    if(row.url!==b)throw Error("本机没有保存此篇正文");
    await collect({...row,date:"2026-01-10"},q);
  }}));
  assert.equal(job.queue.results.length,1);
  assert.equal(job.queue.errors.length,3);
  assert.equal(job.queue.results[0].source.url,b);
  assert.equal(job.done,true);
});
test("a manual link without a readable date stays in the failure report",async()=>{
  const job=W.batch(period,[],[a],false);
  await W.run(job,task(null));
  assert.equal(job.queue.results.length,0);
  assert.match(W.report(job).errors[0].reason,/发布日期/);
  assert.equal(W.report(job).errors[0].url,a);
});

test("retired public search and native messaging are unreachable from the extension",()=>{
  const dir=path.join(__dirname,"../extension");
  const html=fs.readFileSync(path.join(dir,"index.html"),"utf8");
  const manifest=JSON.parse(fs.readFileSync(path.join(dir,"manifest.json"),"utf8"));
  assert.doesNotMatch(html,/wxDesktop|wxHistory|wxWeb|wechat-(desktop|history)\.js|搜狗/);
  assert.doesNotMatch(browser,/sogou|openSearch|readOpened|readWxSearch|chrome\.tabs/);
  assert.ok(![...manifest.permissions,...manifest.optional_permissions||[]].includes("nativeMessaging"));
  assert.equal(W.resultLink("https://weixin.sogou.com/link?url=hidden"),"");
  for(const name of ["wechat-panel","weread","wechat-index"]){
    const src=fs.readFileSync(path.join(dir,name+".js"),"utf8");
    assert.doesNotMatch(src,/windows\.update|tabs\.(create|update|remove)|window\.open|\.focus\(|connectNative|sogou|Wechat-Scholar/);
  }
});
test("single and multi-article collections use the same chooser and keep layout when reopened",()=>{
  const src=name=>fs.readFileSync(path.join(__dirname,"../extension",name+".js"),"utf8");
  const scripts=["article","layout","components","reflow","bridge","flip","article-io","wechat-library","wechat-browser"].map(src).join("\n");
  const {io,B}=new Function("module",scripts+'\nconst isColor=x=>/^#[0-9a-f]{6}$/i.test(x);return {io:ArticleIO,B:WxBrowser}')(undefined);
  const data={rows:[{text:"标题",role:"title",runs:[]},{text:"活动开始。",role:"body",runs:[]}],assets:[]};
  const {article}=B.prepare(data,{title:"标题",account},{color:"#112233",styles:{body:"font-size:16px;"}});
  const job=W.batch(period,[],[],false);
  job.queue.save(article,post(a));
  assert.equal(W.report(job).overview.medianBodyChars,5);
  const str=JSON.stringify(W.collection(job));
  assert.equal(io.parse(str).value.title,"标题");
  assert.equal(B.reopen(str).queue.results[0].layout.capture.styles.body,"font-size:16px;");
  job.queue.save(article,post(b));
  assert.equal(io.parse(JSON.stringify(W.collection(job))).list.length,2);
  assert.throws(()=>io.parse('{"schema":"shiban.collection","version":1,"articles":[]}'));
});
test("split collections: load one part at a time, reject duplicates, wrong totals and mismatched batches",async()=>{
  const src=name=>fs.readFileSync(path.join(__dirname,"../extension",name+".js"),"utf8");
  const B=new Function("module",["article","article-io","wechat-library","wechat-browser"].map(src).join("\n")+"\nreturn WxBrowser;")(undefined);
  const signal=new AbortController().signal,read=[];
  function file(part,batchId="one",title=String(part)){
    return {name:"collection-"+part+".json",text:async()=>{
      read.push(part);
      return JSON.stringify({schema:"shiban.collection",version:1,report:{period,total:2,success:1,part,batchId},
        articles:[{schema:"shiban.article",version:1,title,blocks:[],source:{date:period.start,url:"https://mp.weixin.qq.com/s/sample"+title}}]});
    }};
  }
  const set=await B.openVolumes([file(2),file(1)],signal);
  assert.match(set.label,/2 \/ 2/);assert.equal((await set.read(0,signal)).title,"1");
  assert.equal((await set.read(0,signal)).title,"1");assert.deepEqual(read,[2,1,1]);
  assert.equal((await set.read(1,signal)).title,"2");
  assert.match((await B.openVolumes([file(2)],signal)).label,/1 \/ 2/);
  await assert.rejects(B.openVolumes([file(1),file(1)],signal),/重复/);
  await assert.rejects(B.openVolumes([file(1),file(2,"other")],signal),/不同批次/);
  await assert.rejects(B.openVolumes([file(1),file(2,"one","1")],signal),/重复原文/);
  await assert.rejects(B.openVolumes([file(1),file(3)],signal),/分卷/);
});
