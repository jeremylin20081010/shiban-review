"use strict";
// Each native command is bound to one public profile. Keep identifiers in
// memory only. Only public URLs, dates and content enter the saved archive.
const WxHistory=(()=>{
  const binding=v=>typeof v==="string"&&/^[A-F0-9]{64}$/.test(v);
  const valid=(s,n)=>typeof s==="string"&&s.trim()&&s.length<=n&&!/[\u0000-\u001f\u007f]/u.test(s);
  const invalid=()=>{throw Error("WX-43 · 主页或文章与本次选择不符，已暂停。")};
  function create(job,name=""){
    if(name!==""&&!valid(name,128))invalid();
    const report={name,source:"微信主页",listed:0,oldest:"",newest:"",skipped:0,resolved:0,status:"处理中"};
    job.history.push(report);
    job.queue.notes.push("仅限微信主页实际提供的公开图文。置顶、无法识别、已删除或受限内容可能缺失。");
    job.timeline={name,scope:"",biz:"",report,known:new Set(),visited:new Set(),links:new Set()};
  }
  function acceptPage(t,data,W){
    if(data?.code!=="history_page"||!valid(data.account,128)||(t.name&&data.account!==t.name)||
      !binding(data.scope)||(t.scope&&data.scope!==t.scope)||!Array.isArray(data.cards)||data.cards.length>3600||
      typeof data.end!=="boolean")invalid();
    const keys=new Set();
    for(const x of data.cards){
      if(!binding(x?.key)||keys.has(x.key)||!valid(x.title,512)||!x.date||x.date!==W.day(x.date))invalid();
      keys.add(x.key);
    }
    t.scope=data.scope;t.report.name=t.name=data.account;
    for(const x of data.cards){
      if(t.known.has(x.key))continue;
      t.known.add(x.key);t.report.listed++;
      if(!t.report.oldest||x.date<t.report.oldest)t.report.oldest=x.date;
      if(x.date>t.report.newest)t.report.newest=x.date;
    }
    t.report.skipped=Math.max(t.report.skipped,Number.isSafeInteger(data.skipped)?data.skipped:0);
    if(!keys.size&&!data.end)throw Error("微信主页未提供可用的文章卡片。");
    return data.cards;
  }
  function acceptArticle(t,row,reply,W){
    if(reply?.code!=="history_article"||reply.card!==row.key||reply.scope!==t.scope||
       reply.title!==row.title||reply.date!==row.date||reply.account!==t.name)invalid();
    const url=W.link(reply.url);
    if(!url)invalid();
    const biz=new URL(url).searchParams.get("__biz");
    if(t.biz&&biz&&t.biz!==biz)invalid();
    if(biz)t.biz=biz;
    return url;
  }
  const delay=signal=>new Promise((resolve,reject)=>{
    signal.throwIfAborted();
    const cancel=()=>{clearTimeout(timer);reject(signal.reason)};
    const timer=setTimeout(()=>{signal.removeEventListener("abort",cancel);resolve()},700);
    signal.addEventListener("abort",cancel,{once:true});
  });
  async function run(job,{W,call,signal,update,drain,wait=delay}){
    const t=job.timeline,r=t.report,period=job.queue.summary().period;
    const send=async(op,card)=>{
      signal.throwIfAborted();
      const data=await call({op,account:t.name,scope:t.scope,card},signal);
      signal.throwIfAborted();return data;
    };
    job.done=false;r.status="处理中";
    try{
      if(job.queue.todo.length)await drain();
      let operation=t.scope?"list":"begin",prev="",turns=0;
      while(true){
        update(operation==="more"?"正在向前翻查微信历史…":"正在确认微信主页和发布日期…");
        const page=await send(operation);
        const rows=acceptPage(t,page,W);
        const tail=rows.at(-1)?.key||"";
        const row=rows.find(x=>W.within(x.date,period)&&!t.visited.has(x.key));
        if(row){
          turns=0;
          update("从「"+t.name+"」核对 "+row.date+" · "+row.title.slice(0,45));
          await wait(signal);
          const result=await send("read",row.key);
          const url=acceptArticle(t,row,result,W);
          t.visited.add(row.key);
          if(!t.links.has(W.identity(url))){
            t.links.add(W.identity(url));r.resolved++;
            job.queue.add({title:row.title,date:row.date,url,fromHistory:true},t.name);
          }
          if(job.queue.todo.length)await drain();
          if(!result.returned)throw Error("WX-47 · 已保留原文，请回到「"+t.name+"」主页，再点继续。");
          // The byline may have reopened the profile at its newest page.
          operation="list";prev="";continue;
        }
        // More posts for the first included day may be on the next page.
        if(page.end||rows.length&&rows.at(-1).date<period.start){
          r.status=page.end?"已到页面末尾":"已读到起始日之前";
          if(r.skipped)job.queue.notes.push("有重复或无法确认的卡片未打开。");
          job.done=true;update(r.status);return;
        }
        if(operation==="more"&&tail===prev)throw Error("WX-45 · 没有加载到更早记录，请在主页向下翻页后继续。");
        if(++turns>120)throw Error("已连续翻页多次，请确认主页仍在加载后继续。");
        prev=tail;operation="more";await wait(signal);
      }
    }catch(e){
      job.done=false;r.status=signal.aborted?"已暂停":"未完成";
      throw e;
    }
  }
  return {create,run};
})();
if(typeof module!=="undefined")module.exports=WxHistory;
