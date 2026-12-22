const test=require("node:test");
const assert=require("node:assert/strict");
const W=require("../extension/wechat-library.js");
const H=require("../extension/wechat-history.js");
const scope="A".repeat(64),account="示例公众号";
const card=(n,d)=>({key:String(n).repeat(64),date:"2026-01-"+d,title:"图文 "+n});
const [recent,first,second,third,early]=[card(1,15),card(2,14),card(3,10),card(4,10),card(5,"09")];
const page=(cards,end=false)=>({code:"history_page",account,scope,cards,end,skipped:1});
const link=(id,biz="demo")=>"https://mp.weixin.qq.com/s?__biz="+biz+"&mid="+id+"&idx=1&sn=example";
const noop=()=>{};
const linked=x=>({...x,url:link(x.key[0])+"&sessionid=OMIT_THIS"});
function fixture(call,read,extra={}){
  const job=W.batch(W.range("2026-01-10","2026-01-14"),[],[]);
  H.create(job,account);
  const options={W,call,signal:new AbortController().signal,update:noop,wait:noop,...extra};
  options.drain=()=>W.run(job,{...options,read:read||((item,q)=>{
    const source=q.inspect(item,{...item,date:item.date||first.date});
    if(source)q.save({title:item.title,blocks:[],original:{html:"<section>正文</section>",images:[{dataUrl:"content"},{reason:"限制"}]},
      layout:{capture:{tree:{}}}},source);
  })});
  return {job,run:()=>H.run(job,options)};
}
test("one read-only snapshot keeps both boundary dates and never sends navigation commands",async()=>{
  const messages=[];
  const {job,run}=fixture(msg=>{messages.push(msg);return page([recent,first,second,third,early].map(linked))});
  await run();
  assert.deepEqual(messages,[{account,scope:""}]);
  const value=W.collection(job);
  assert.deepEqual(value.articles.map(a=>a.source.url),[link(2),link(3),link(4)]);
  assert.equal(value.report.history[0].resolved,3);
  assert.deepEqual(value.report.archive,{html:3,templates:3,embeddedImages:3,linkedImages:3});
  assert.doesNotMatch(JSON.stringify(value),/OMIT_THIS|sessionid|A{64}|2{64}/);
});
test("read the already open article with no profile or return step",async()=>{
  const {job,run}=fixture(()=>({code:"history_open",title:first.title,account,url:linked(first).url}));
  await run();
  assert.equal(job.queue.results[0].source.url,link(2));
  assert.equal(job.queue.results[0].source.date,first.date);
});
test("reject a different account, private address and mixed profile identities",async()=>{
  for(const reply of [{...page([]),account:"其他"},page([{...first,url:"https://example.invalid/wrong"}]),
    page([linked(first),{...second,url:link(3,"another")}]),{code:"history_open",account,title:"foo",url:"weixin://not-public"}]){
    const {job,run}=fixture(()=>reply);
    await assert.rejects(run,/WX-43/);
    assert.equal(job.queue.results.length,0);
  }
});
test("name-only selection finds the exact public feed without clicking a result",async()=>{
  const I={update:async()=>[],all:async()=>[{name:account+"附属",feed:true},{name:account,feed:true}],
    refresh:async a=>{assert.equal(a.name,account);return {rows:[linked(first),linked(second)]}}};
  const {job,run}=fixture(()=>{throw Object.assign(Error("not open"),{code:"history_page_missing"})},null,{I,online:true});
  await run();
  assert.equal(job.queue.results.length,2);
});
test("unlinked cards use unambiguous account, title and date matches and list unresolved cards",async()=>{
  const I={all:async()=>[{name:account,seeds:[linked(second),linked(first),{...first,url:link(9)}]}]};
  const {job,run}=fixture(()=>page([first,second,third]),null,{I});
  await run();
  assert.deepEqual(job.queue.results.map(x=>x.source.url),[link(3)]);
  assert.equal(job.history[0].missing,2);
});
test("web supplement requires opt-in and rejects similar account names",async()=>{
  let calls=0;
  const lookup=async name=>{
    calls++;assert.equal(name,account);
    return {rows:[{...linked(first),account},{...linked(second),account:account+"附属"}]};
  };
  for(const web of [false,true]){
    const {job,run}=fixture(()=>page([first]),null,{lookup});
    job.timeline.web=web;
    await run();
    assert.equal(job.queue.results.length,Number(web));
  }
  assert.equal(calls,1);
});
test("recheck dates, titles, canonical links and author on the public article",()=>{
  const q=W.createQueue(W.range("2026-01-10","2026-01-14"));
  q.add({...first,url:link(2),fromHistory:true},account);
  const row=q.todo[0];
  for(const changed of [{date:""},{account:"其他"},{title:"不符"},{canonical:link(8)}])
    assert.throws(()=>q.inspect(row,{...row,...changed}));
  assert.equal(q.inspect(row,{...row,date:"2026-01-15"}),null);
  assert.equal(q.summary().outside,1);
});
test("pause after three failures and resume without accessing WeChat again",async()=>{
  let calls=0;
  const cards=[first,second,third,card(6,10)].map(linked);
  const {job,run}=fixture(()=>{calls++;return page(cards)},()=>{throw Error("读取失败")});
  await assert.rejects(run,/连续三篇/);
  assert.equal(job.queue.errors.length,3);
  assert.equal(job.done,false);
  await run();
  assert.equal(calls,1);
  assert.equal(job.queue.errors.length,4);
});
test("resume a pending article after an interruption without reopening it in WeChat",async()=>{
  let calls=0,attempt=0;
  const {job,run}=fixture(()=>{calls++;return page([linked(first)])},(row,q)=>{
    if(!attempt++)throw Object.assign(Error("暂停"),{pause:true});
    q.save({title:row.title,blocks:[]},q.inspect(row,row));
  });
  await assert.rejects(run,/暂停/);
  assert.equal(job.queue.todo.length,1);
  await run();
  assert.equal(calls,1);
  assert.equal(job.queue.results.length,1);
});
