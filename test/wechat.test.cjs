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
test("free catalogs accept only known channel IDs and never use supplied external targets",()=>{
  const gh=I.directory(JSON.stringify([{Title:"北京大学图书馆",Id:"gh_library.xml",Links:"https://not-a-feed.invalid/redirect"},
    {Title:"北京大学",Id:"wxid_10.xml"},{Title:"伪装",Id:"gh_../local.xml"}]),0);
  assert.equal(gh.length,2);
  assert.equal(I.match(gh,"北 京 大 学")[0].name,"北京大学");
  assert.equal(I.feedURL(gh[0].id),"https://raw.githubusercontent.com/osnsyc/Wechat-Scholar/main/channels/gh_library.xml");
  const id="a".repeat(40),rss=I.directory("[第二个来源](https://wechat2rss.xlab.app/feed/"+id+".xml)",1);
  assert.equal(I.feedURL(rss[0].id),"https://wechat2rss.xlab.app/feed/"+id+".xml");
  assert.equal(I.feedURL("rss:../bad"),"");
  assert.throws(()=>I.directory("[伪造](https://foreign.invalid/feed/"+id+".xml)",1));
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
test("search reader uses the public byline, ignores sidebar and reports challenges",()=>{
  const reader=new Function("WxLibrary",browser+"\nreturn readWxSearch;")(W);
  // Chrome serializes the isolated reader without the surrounding extension scripts.
  const read=new Function("return ("+reader.toString()+");")();
  const url=W.searchUrl("北京大学",1);
  const anchor={textContent:"图文",getAttribute:k=>k==="href"?a:null};
  const publisher={textContent:account,getAttribute:()=>null};
  const card={closest:s=>s.startsWith("li")?card:null,querySelector:s=>s.startsWith("h3")?anchor:s.includes("all-time-y2")?publisher:null};
  const doc={body:{innerText:"图文摘要中未找到相关结果"},querySelector:()=>null,querySelectorAll:s=>s.includes(".news-list")?[card]:[]};
  const result=read(doc,url);
  assert.equal(result.rows[0].account,account);
  assert.equal(result.rows[0].url,a);
  assert.equal(result.empty,false);
  const blank=innerText=>read({...doc,body:{innerText},querySelectorAll:()=>[]},url);
  assert.equal(blank("请输入验证码").limited,true);
  assert.equal(blank("未找到相关结果").empty,true);
  assert.equal(blank("正在加载").empty,false);
  assert.equal(read(doc,"https://weixin.sogou.com/antispider/").limited,true);
});
test("retain bylines without reusable URLs, sort exact names first and keep unsafe URLs out of the queue",()=>{
  const url=W.searchUrl("北京大学",1);
  assert.equal(new URL(url).searchParams.get("query"),"北京大学");
  assert.equal(new URL(W.searchUrl("北京大学",2)).searchParams.get("page"),"2");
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

test("background search closes only its own tab and preserves a foregrounded tab",async()=>{
  const closed=[],opened=[];
  let active=false,currentUrl="";
  const chrome={windows:{getAll:async()=>[{id:345}]},tabs:{
    create:async opts=>{opened.push(opts);currentUrl=opts.url;return {id:456}},
    get:async id=>({id,active,url:currentUrl,status:"complete"}),
    remove:async id=>{closed.push(id)}
  }};
  const runOn=async(id,reader,args)=>{
    assert.equal(id,456);
    assert.equal(reader.name,"readWxSearch");
    return [{documentId:"one",result:{rows:[post(a),post("https://example.org/s/articleA")],more:false}}];
  };
  const B=new Function("WxLibrary","chrome","sleep","runOn",browser+"\nreturn WxBrowser;")(W,chrome,async()=>{},runOn);
  const signal=new AbortController().signal;
  const res=await B.query("校园",1,signal);
  assert.equal(res.rows.length,1);
  assert.equal(opened[0].active,false);
  assert.equal(opened[0].url,W.searchUrl("校园",1));
  assert.equal(new URL(currentUrl).searchParams.get("query"),"校园");
  active=true;
  await assert.rejects(()=>B.query("校园",2,signal),e=>e.pause===true);
  assert.deepEqual(closed,[456]);
});

test("recover a slow search on the tab opened for this exact keyword without closing user tabs",async()=>{
  let current,reads=0;
  const removed=[];
  const chrome={windows:{getAll:async()=>[{id:10}],update:async()=>{}},tabs:{
    create:async({url,active})=>current={id:active?34:35,url,active,status:"loading"},
    get:async()=>current,remove:async id=>{removed.push(id)}
  }};
  const runOn=async(id,reader,args)=>{
    return [{result:++reads===1?{rows:[],empty:false}:{rows:[post(a),{...post(b),url:"",account:"仅有署名"}]}}];
  };
  const B=new Function("WxLibrary","chrome","sleep","runOn",browser+"\nreturn WxBrowser;")(W,chrome,async()=>{},runOn);
  const signal=new AbortController().signal;
  const found=await B.query("北京大学",1,signal);
  assert.equal(found.rows.length,1);assert.equal(found.unlinked[0].account,"仅有署名");
  assert.equal(reads,3);
  await B.openSearch("北京大学",1);
  await assert.rejects(()=>B.readOpened("北京大学",1,signal),/搜文章/);
  current.url=W.searchUrl("北京大学",1);
  assert.equal((await B.readOpened("北京大学",1,signal)).rows.length,1);
  current.url=W.searchUrl("其他词",1);current.status="complete";
  await assert.rejects(()=>B.readOpened("北京大学",1,signal),/关键词/);
  current.url="https://www.sogou.com/captcha/";
  await assert.rejects(()=>B.readOpened("北京大学",1,signal),e=>e.pause===true);
  assert.deepEqual(removed,[35]);
});

test("verification stops navigation and resumes on the exact same tab after a manual check",async()=>{
  let tabs=0,current,activated,reads=0;
  const removed=[];
  const chrome={windows:{getAll:async()=>[{id:1}],update:async()=>{}},tabs:{
    create:async()=>current={id:++tabs,windowId:1,url:"https://www.sogou.com/captcha/",active:false,status:"complete"},
    get:async()=>current,update:async(id,opts)=>{assert.equal(opts.active,true);activated=id},remove:async id=>removed.push(id)
  }};
  const runOn=async id=>{assert.equal(id,1);reads++;return [{result:{rows:[post(a)]}}]};
  const B=new Function("WxLibrary","chrome","sleep","runOn",browser+"\nreturn WxBrowser;")(W,chrome,async()=>{},runOn);
  const signal=new AbortController().signal;
  await assert.rejects(()=>B.query("北京大学",1,signal),e=>e.verify&&e.pause);
  assert.equal(await B.openSearch("北京大学",1),"retained");
  assert.equal(activated,1);
  await assert.rejects(()=>B.readOpened("北京大学",1,signal),e=>e.verify&&e.pause);
  assert.equal(reads,0);
  current.url=W.searchUrl("北京大学",1);
  assert.equal((await B.readOpened("北京大学",1,signal)).rows[0].url,a);
  assert.equal(tabs,1);assert.equal(reads,1);assert.deepEqual(removed,[]);
});

test("new search endpoint, page number and optional host permission agree",async()=>{
  const u=new URL(W.searchUrl("北京大学 & 校园",2));
  assert.equal(u.origin+u.pathname,"https://www.sogou.com/iweixin");
  assert.equal(u.searchParams.get("query"),"北京大学 & 校园");
  assert.equal(u.searchParams.get("tab"),"weixin_vertical");
  assert.equal(u.searchParams.get("page"),"2");
  const chrome={permissions:{request:async opt=>opt.origins}};
  const B=new Function("WxLibrary","chrome","WxIndex",browser+"\nreturn WxBrowser;")(W,chrome,I);
  assert.deepEqual(await B.grant(false),[u.origin+"/*"]);
  assert.deepEqual(await B.grant(true,false),I.origins);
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
