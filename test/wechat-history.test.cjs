const test=require("node:test");
const assert=require("node:assert/strict");
const W=require("../extension/wechat-library.js");
const H=require("../extension/wechat-history.js");
const scope="A".repeat(64),account="示例公众号";
const card=(n,d)=>({key:String(n).repeat(64),date:"2026-01-"+d,title:"图文 "+n});
const [recent,first,second,third,early]=[card(1,15),card(2,14),card(3,10),card(4,10),card(5,"09")];
const page=(cards,end=false)=>({code:"history_page",account,scope,cards,end,skipped:1});
const link=(id,biz="demo")=>"https://mp.weixin.qq.com/s?__biz="+biz+"&mid="+id+"&idx=1&sn=example";
const result=x=>({code:"history_article",scope,account,title:x.title,date:x.date,card:x.key,returned:true,
  url:link(x.key[0])+"&sessionid=OMIT_THIS"});
const noop=()=>{};
function fixture(call,read){
  const job=W.batch(W.range("2026-01-10","2026-01-14"),[],[]);
  H.create(job,account);
  const options={W,call,signal:new AbortController().signal,update:noop,wait:noop};
  options.drain=()=>W.run(job,{...options,read:read||((item,q)=>{
    const source=q.inspect(item,item);
    q.save({title:item.title,blocks:[],original:{html:"<section>正文</section>",images:[{dataUrl:"content"},{reason:"限制"}]},
      layout:{capture:{tree:{}}}},source);
  })});
  return {job,run:()=>H.run(job,options)};
}
test("profile history follows the start date across pages even if the profile resets on each return",async()=>{
  const all=[recent,first,second,third,early],reads=[];
  const {job,run}=fixture(({op,card})=>{
    if(op==="read"){reads.push(card);return result(all.find(x=>x.key===card))}
    return page(op==="more"?all:all.slice(0,3));
  });
  await run();
  const saved=W.collection(job);
  assert.equal(job.done,true);
  assert.deepEqual(reads,[first.key,second.key,third.key]);
  assert.deepEqual(saved.articles.map(a=>a.source.url),[link(2),link(3),link(4)]);
  assert.equal(saved.report.history[0].listed,5);
  assert.equal(saved.report.history[0].resolved,3);
  assert.deepEqual(saved.report.archive,{html:3,templates:3,embeddedImages:3,linkedImages:3});
  assert.doesNotMatch(JSON.stringify(saved),/OMIT_THIS|sessionid|A{64}|2{64}/);
});
test("preserve resolved articles and resume after a byline cannot return",async()=>{
  let count=0;
  const {job,run}=fixture(({op})=>op==="read"?{...result(first),returned:++count>1}:page([first],true));
  await assert.rejects(run,/WX-47/);
  assert.deepEqual(W.report(job).unfinishedAccounts,[account]);
  assert.equal(job.queue.results.length,1);
  await run();
  assert.deepEqual(W.report(job).unfinishedAccounts,[]);
  assert.equal(count,1);
});
test("refuse account/window changes, forged cards, private links and stalled pagination",async()=>{
  for(const mismatch of [{account:"其他"},{scope:"F".repeat(64)},{card:second.key},{title:"其他"},
      {url:"https://example.invalid/s/wrong"}]){
    const {job,run}=fixture(({op})=>op==="read"?{...result(first),...mismatch}:page([first],true));
    await assert.rejects(run,/WX-43/);
    assert.equal(job.queue.results.length,0);
  }
  const cross=fixture(({op,card})=>op!=="read"?page([first,second],true):
    card===first.key?result(first):{...result(second),url:link(3,"other")});
  await assert.rejects(cross.run,/WX-43/);
  assert.equal(cross.job.queue.results.length,1);
  const stalled=fixture(()=>page([recent]));
  await assert.rejects(stalled.run,/WX-45/);
  assert.equal(stalled.job.done,false);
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
test("three consecutive article failures pause even with separate queue drains",async()=>{
  const cards=[first,second,third,card(6,10)];
  const {job,run}=fixture(({op,card})=>op!=="read"?page(cards,true):result(cards.find(x=>x.key===card)),
    ()=>{throw Error("读取失败")});
  await assert.rejects(run,/连续三篇/);
  assert.equal(job.done,false);
  assert.equal(job.queue.errors.length,3);
  assert.equal(job.timeline.visited.size,3);
});
test("resume a pending article from the queue without reopening it in WeChat",async()=>{
  let calls=0,attempt=0;
  const {job,run}=fixture(({op})=>{
    if(op==="read"){calls++;return result(first)}
    return page([first],true);
  },(row,q)=>{
    if(!attempt++)throw Object.assign(Error("暂停"),{pause:true});
    q.save({title:row.title,blocks:[]},q.inspect(row,row));
  });
  await assert.rejects(run,/暂停/);
  assert.equal(job.queue.todo.length,1);
  await run();
  assert.equal(calls,1);
  assert.equal(job.queue.results.length,1);
});
