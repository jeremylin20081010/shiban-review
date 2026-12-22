"use strict";
// A snapshot only inspects an already open public document. There are no
// navigation, retry-click or scroll commands, even when a card has no URL.
const WxHistory=(()=>{
  const binding=v=>typeof v==="string"&&/^[A-F0-9]{64}$/.test(v);
  const valid=(s,n)=>typeof s==="string"&&s.trim()&&s.length<=n&&!/[\u0000-\u001f\u007f]/u.test(s);
  const invalid=()=>{throw Error("WX-43 · 主页或文章与选择不符，已停止。")};
  function create(job,selection="",catalog=true){
    const names=[...new Set(Array.isArray(selection)?selection:[selection])];
    if(!names.length||names.some(name=>name!==""&&!valid(name,128)))invalid();
    const accounts=names.map(name=>{
      const report={name,source:"微信只读与索引",listed:0,oldest:"",newest:"",skipped:0,
        resolved:0,missing:0,status:"待检查"};
      job.history.push(report);
      return {name,scope:"",report,links:new Set(),known:new Set(),biz:""};
    });
    job.queue.notes.push("只读已加载的公开页面和可用索引。未展开、失效或未收录的图文可能缺失。");
    job.timeline={accounts,catalog,next:0,consecutive:0};
  }
  function snapshot(t,page,W){
    if(!valid(page?.account,128)||(t.name&&page.account!==t.name))invalid();
    const rows=[];
    if(page.code==="history_open"){
      const url=W.link(page.url);
      if(!url||!valid(page.title,512)||t.scope)invalid();
      rows.push({url,title:page.title,date:""});
    }else{
      if(page.code!=="history_page"||!binding(page.scope)||(t.scope&&t.scope!==page.scope)||
        !Array.isArray(page.cards)||page.cards.length>3600||typeof page.end!=="boolean")invalid();
      const keys=new Set();
      for(const row of page.cards){
        if(!binding(row?.key)||keys.has(row.key)||!valid(row.title,512)||!row.date||row.date!==W.day(row.date))invalid();
        keys.add(row.key);
        const url=W.link(row.url);
        if(row.url&&!url)invalid();
        rows.push({title:row.title,date:row.date,url});
      }
      t.scope=page.scope;
      t.report.skipped=Math.max(t.report.skipped,Number.isSafeInteger(page.skipped)?page.skipped:0);
    }
    t.name=t.report.name=page.account;
    return rows;
  }
  async function sources(I,W,t,online,signal,notes){
    if(!I)return [];
    let all;
    try{all=await I.all()}catch{notes.push("本机索引暂不可读。");return []}
    const candidates=all.filter(a=>W.normalize(a.name)===W.normalize(t.name));
    const rows=[];
    for(const a of candidates){
      signal.throwIfAborted();
      let list=a.seeds||[];
      if(online&&a.feed){
        try{
          const result=await I.refresh(a,signal);
          list=result.rows;
          if(result.note)notes.push(a.name+" · "+result.note);
        }catch(e){
          if(signal.aborted||e.pause)throw e;
          notes.push(a.name+" · 订阅不可用，保留本机已有链接。");
        }
      }
      for(const row of list){
        const url=W.link(row.url);
        if(url&&valid(row.title,512))rows.push({url,title:row.title,date:W.day(row.date)});
      }
    }
    return rows;
  }
  function enqueue(job,t,visible,index,W){
    const {queue:q}=job,period=q.summary().period,r=t.report;
    const key=x=>x.date+"|"+W.normalize(x.title);
    const urls=new Map(),matched=new Set();
    let biz=t.biz;
    for(const x of visible.filter(x=>x.url)){
      const id=new URL(x.url).searchParams.get("__biz");
      if(id&&biz&&id!==biz)invalid();
      if(id)biz=id;
      urls.set(key(x),W.identity(x.url));
    }
    t.biz=biz;
    const picks=visible.filter(x=>x.url);
    const conflicts=new Set();
    for(const x of index){
      const id=new URL(x.url).searchParams.get("__biz");
      if(id&&biz&&id!==biz)continue;
      const k=key(x);
      if(urls.has(k)&&urls.get(k)!==W.identity(x.url)){conflicts.add(k);continue}
      urls.set(k,W.identity(x.url));
    }
    const direct=new Set(picks.map(key));
    for(const x of index){
      const k=key(x);
      if(!direct.has(k)&&!conflicts.has(k)&&urls.get(k)===W.identity(x.url))picks.push(x);
    }
    if(conflicts.size)q.notes.push(t.name+" · 同日同题出现不同链接，未自动采用有歧义的索引。");
    for(const x of [...visible,...picks]){
      t.known.add(key(x));
      if(x.date&&(!r.oldest||x.date<r.oldest))r.oldest=x.date;
      if(x.date>r.newest)r.newest=x.date;
    }
    r.listed=t.known.size;
    for(const row of picks){
      if(row.date&&!W.within(row.date,period))continue;
      matched.add(key(row));
      const id=W.identity(row.url);
      if(t.links.has(id))continue;
      t.links.add(id);
      q.add({...row,fromHistory:true},t.name);
    }
    r.resolved=t.links.size;
    r.missing=visible.filter(x=>W.within(x.date,period)&&!matched.has(key(x))).length;
    if(r.missing)q.notes.push(t.name+" · "+r.missing+" 篇未得到公开链接，未点击微信。可补充原文链接或导入 RSS。");
    if(!r.resolved)q.notes.push(t.name+" · 指定日期内没有可用链接。可选用搜狗微信补充、导入订阅或补充原文链接。");
  }
  async function supplement(lookup,name,W,signal,notes){
    const found=new Map();
    for(let page=1;page<=3;page++){
      signal.throwIfAborted();
      let data;
      try{data=await lookup(name,page,signal)}catch(e){
        signal.throwIfAborted();
        notes.push("公开搜索受限或没有返回结果，仍保留其他来源。");break;
      }
      const count=found.size;
      for(const row of data.rows||[]){
        if(W.normalize(row.account)!==W.normalize(name)||!valid(row.title,512))continue;
        const url=W.resultLink(row.url);
        if(!url)continue;
        const date=W.day(row.date);
        const id=date+"|"+W.normalize(row.title);
        if(!found.has(id))found.set(id,{title:row.title,date,url});
      }
      if(!data.more||count===found.size)break;
    }
    notes.push(name+" · 公开搜索找到 "+found.size+" 篇同名账号候选，仅覆盖返回的结果。");
    return [...found.values()];
  }
  async function run(job,{W,I,call,signal,update,drain,online=false,lookup}){
    const h=job.timeline,q=job.queue;
    const useFeeds=!!(h.catalog&&online&&I);
    job.done=false;
    try{
      if(q.todo.length||job.pages.length)await drain();
      if(useFeeds&&!h.updated){
        update("正在更新公开目录，关键词只在本机匹配…");
        try{
          const missed=await I.update(signal);
          if(missed.length)q.notes.push(missed.join("、")+" 目录未更新，使用本机记录。");
        }catch(e){if(signal.aborted)throw e;q.notes.push("目录更新失败，将使用已有索引。")}
        h.updated=true;
      }
      if(I&&h.catalog&&!online&&!h.warned){
        h.warned=true;q.notes.push("未获公开订阅权限，本次只使用微信已提供的链接和本机索引。");
      }
      while(h.next<h.accounts.length){
        signal.throwIfAborted();
        const t=h.accounts[h.next],r=t.report;
        r.status="只读检查中";
        update("正在检查"+(t.name?"「"+t.name+"」":"当前公开页面")+"，不会切换微信窗口…");
        let page;
        try{page=await call({account:t.name,scope:t.scope},signal)}
        catch(e){
          if(signal.aborted||!t.name||t.scope||!["history_page_missing","history_cards","busy","closed","multiple"].includes(e.code))throw e;
          q.notes.push(t.name+" · 当前微信页面不可用，仅匹配索引。");
        }
        signal.throwIfAborted();
        const visible=page?snapshot(t,page,W):[];
        const index=await sources(I,W,t,useFeeds,signal,q.notes);
        if(h.web&&lookup){
          update("正在从搜狗微信补充「"+t.name+"」的公开文章…");
          const extra=await supplement(lookup,t.name,W,signal,q.notes);
          const existing=new Set(index.concat(visible.filter(x=>x.url)).map(x=>W.normalize(x.title)));
          for(const x of extra)if(!existing.has(W.normalize(x.title)))index.push(x);
        }else if(h.web)q.notes.push("未授权公开搜索，仍使用其他来源。");
        signal.throwIfAborted();
        enqueue(job,t,visible,index,W);
        r.status=page?.code==="history_open"?"已检查打开的推文和索引":page?"已检查已加载列表和索引":"已检查索引";
        h.next++;
        if(q.todo.length)await drain();
      }
      job.done=true;
      update("只读检查结束");
    }catch(e){
      const r=h.accounts[h.next]?.report;
      if(r)r.status=signal.aborted?"已暂停":"未完成";
      job.done=false;throw e;
    }
  }
  return {create,run};
})();
if(typeof module!=="undefined")module.exports=WxHistory;
