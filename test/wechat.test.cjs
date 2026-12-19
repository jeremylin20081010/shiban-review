"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const W=require("../extension/wechat-library.js");
const browser=fs.readFileSync(path.join(__dirname,"../extension/wechat-browser.js"),"utf8");
const period=W.range("2026-01-01","2026-01-31");
const a="https://mp.weixin.qq.com/s/articleA",b="https://mp.weixin.qq.com/s/articleB";
const account="校园动态";
const post=(url,date="2026-01-30")=>({account,title:"学生交流",url,date});
const service=({fetch}={})=>new Function("WxLibrary","fetch",browser+"\nreturn WxBrowser;")(W,fetch);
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
test("public keyword search groups accounts, reads exact matches across pages, and deduplicates",async()=>{
  const accounts=W.publicAccounts([post(a),post(a+"?scene=xx"),{...post(b),account:"另一个号"}]);
  assert.equal(accounts.length,2);
  const job=W.batch(period,[accounts[0]],[],false);
  const pages=[];
  await W.run(job,task(async source=>{
    pages.push(source.next);
    return source.next===1?{rows:[post(a),{...post(b),account:"另一个号"}],next:2}:
      {rows:[post(b),post("https://mp.weixin.qq.com/s/articleC","2025-12-31")],next:null};
  }));
  assert.deepEqual(pages,[1,2]);
  assert.deepEqual(job.queue.results.map(r=>r.source.url),[a,b]);
  assert.equal(job.queue.summary().outside,1);
  assert.ok(job.done);
  assert.equal(W.report(job).overview.medianBodyChars,2);
});
test("search reader uses the public byline, ignores sidebar and reports challenges",()=>{
  const read=new Function("document","location",browser+"\nreturn readWxSearch();");
  const page={hostname:"weixin.sogou.com",pathname:"/weixin"};
  const card={querySelector:s=>s.startsWith("h3")?{innerText:"图文",href:a}:s.includes("all-time-y2")?{textContent:account}:null};
  const doc={body:{innerText:"校园动态"},querySelector:()=>null,querySelectorAll:s=>s.includes(".news-list")?[card]:[]};
  assert.equal(read(doc,page).rows[0].account,account);
  assert.equal(read({...doc,body:{innerText:"请输入验证码"},querySelectorAll:()=>[]},page).limited,true);
});
test("an article reached through a temporary search URL must expose a public permalink",()=>{
  const q=W.createQueue(period);
  const temp="https://mp.weixin.qq.com/s?src=search&signature=temporary";
  const postMeta=post(temp);
  assert.throws(()=>q.inspect({},postMeta));
  const source=q.inspect({account},{...postMeta,canonical:"https://example.org/s/entry",shared:a+"?scene=20"});
  assert.equal(source.url,a);
  assert.ok(!JSON.stringify(source).includes("temporary"));
});

test("provider filters non-accounts, uses next_cursor and never exports secrets or redirect targets",async()=>{
  const params=[];
  const api=service({fetch:async(url,options)=>{
    params.push(JSON.parse(options.body));
    assert.ok(url.startsWith("https://api.xmedi.cn/api/v1/wechat/"));
    assert.equal(options.credentials,"omit");assert.equal(options.redirect,"error");
    assert.equal(options.headers["X-XMEDI-Key"],"local-key");
    const more=!params.at(-1).cursor;
    return {ok:true,json:async()=>({data:{items:[{url:more?a:b,title:"动态",publish_time:"2026-01-01T03:00:00Z"}],
      has_more:more,next_cursor:more?"private-cursor":""}})};
  }});
  const people=W.apiPage({items:[{account_id:"a@finder",name:"频道"},{account_id:"gh_test",name:account}],has_more:false},true);
  assert.equal(people.rows.length,1);
  const job=W.batch(period,people.rows,[],true);
  const options=task((s,signal)=>api.request("local-key",{account_id:s.id,cursor:s.next},signal),{quota:1});
  await W.run(job,options);assert.equal(job.done,false);
  assert.equal(W.report(job).unfinishedAccounts.length,1);
  await W.run(job,options);
  assert.deepEqual(params.map(x=>x.cursor),["","private-cursor"]);
  assert.equal(job.done,true);assert.equal(job.queue.results.length,2);
  assert.doesNotMatch(JSON.stringify(W.collection(job)),/local-key|private-cursor/);
  assert.throws(()=>W.apiPage({items:[],has_more:true},false));
});
test("abort preserves the pending article and failures never silently become successful",async()=>{
  const job=W.batch(period,[],[a,b],false),controller=new AbortController();
  await assert.rejects(()=>W.run(job,task(null,{signal:controller.signal,read:async()=>{
    controller.abort();controller.signal.throwIfAborted();
  }})));
  assert.equal(job.queue.todo.length,2);
  await W.run(job,task(null,{read:async(row,q)=>{
    if(row.url===b)throw Error("injected details ?token=private");
    await collect(row,q);
  }}));
  assert.equal(job.queue.results.length,1);
  assert.equal(job.queue.errors.length,1);
  assert.doesNotMatch(JSON.stringify(W.collection(job)),/private/);
  assert.throws(()=>job.queue.inspect({account:"别的号"},post(a)));
  assert.throws(()=>job.queue.inspect({},post(a,"")));
});
test("single and multi-article collections use the same chooser and keep layout when reopened",()=>{
  const src=name=>fs.readFileSync(path.join(__dirname,"../extension",name+".js"),"utf8");
  const scripts=["article","layout","components","reflow","bridge","article-io","wechat-library","wechat-browser"].map(src).join("\n");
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
