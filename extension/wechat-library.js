"use strict";
// Exchange only public article fields. Search redirects, account credentials,
// session parameters and temporary search links never enter a collection.
const WxLibrary=(()=>{
  const normalize=s=>String(s||"").normalize("NFKC").replace(/[\s\u200b\ufeff]/g,"").toLowerCase();
  function chinaDay(ms=Date.now()){
    return new Date(ms+28800000).toISOString().slice(0,10);
  }
  function day(value){
    const s=String(value??"").trim();
    if(/^\d{10}(?:\d{3})?$/.test(s))return chinaDay(+s*(s.length===10?1000:1));
    const m=/^(\d{4})[-年/.](\d{1,2})[-月/.](\d{1,2})(?:日|\b|T)/.exec(s);
    if(!m)return "";
    const date=m[1]+"-"+m[2].padStart(2,"0")+"-"+m[3].padStart(2,"0");
    const local=Date.parse(date+"T00:00:00+08:00");
    if(!Number.isFinite(local)||chinaDay(local)!==date)return "";
    if(/T.*(?:Z|[+-]\d\d:?\d\d)$/i.test(s)){
      const time=Date.parse(s);return Number.isFinite(time)?chinaDay(time):"";
    }
    return date;
  }
  function range(start,end){
    if(!start||!end||day(start)!==start||day(end)!==end||start>end)throw Error("请选择有效日期，开始日期不能晚于结束日期。");
    return {start,end};
  }
  const within=(d,r)=>!!d&&r.start<=d&&d<=r.end;
  function link(raw){
    if(typeof raw!=="string"||raw.length>4096)return "";
    try{
      const u=new URL(raw.replaceAll("&amp;","&"));
      if(!/^https?:$/.test(u.protocol)||u.hostname!=="mp.weixin.qq.com"||u.port||u.username||u.password)return "";
      const base="https://mp.weixin.qq.com";
      if(/^\/s\/[A-Za-z0-9_-]{5,128}$/.test(u.pathname))return base+u.pathname;
      if(u.pathname!=="/s")return "";
      const q=new URLSearchParams();
      for(const k of ["__biz","mid","idx","sn"]){
        const v=u.searchParams.get(k);
        if(!v||!(/^(?:mid|idx)$/.test(k)?/^\d{1,32}$/:/^[\w+=/-]{1,256}$/).test(v))return "";
        q.set(k,v);
      }
      return base+"/s?"+q;
    }catch{return ""}
  }
  function resultLink(raw){
    const direct=link(raw);if(direct)return direct;
    try{
      if(typeof raw!=="string"||raw.length>6000)return "";
      const u=new URL(raw);
      if(u.protocol==="http:"&&u.hostname==="mp.weixin.qq.com")u.protocol="https:";
      // A public search result may lead to a temporary WeChat URL. Only the
      // canonical URL found on the article may enter the exported collection.
      if(u.origin==="https://mp.weixin.qq.com"&&!u.username&&!u.password&&u.pathname==="/s"&&
        /^\d+$/.test(u.searchParams.get("src"))&&u.searchParams.get("signature")&&
        [...u.searchParams.keys()].every(k=>["src","timestamp","ver","signature","new","scene"].includes(k)))return u.href;
      return "";
    }catch{return ""}
  }
  function links(text){
    return [...new Set((text.match(/https?:\/\/mp\.weixin\.qq\.com\/s[^\s<>"'，。；、）】]+/gi)||[])
      .map(s=>link(s.replace(/[),.;]+$/,""))).filter(Boolean))];
  }
  function publicAccounts(rows,word=""){
    const accounts=new Map();
    for(const row of rows){
      const id=normalize(row.account);
      if(!id)continue;
      if(!accounts.has(id))accounts.set(id,{id,name:row.account,example:row.title,seeds:[]});
      const url=resultLink(row.url);
      if(url)accounts.get(id).seeds.push({...row,url});
    }
    const needle=normalize(word);
    const rank=a=>a.id===needle?0:a.id.includes(needle)?1:2;
    return [...accounts.values()].sort((a,b)=>rank(a)-rank(b));
  }
  function identity(url){
    const safe=link(url);
    if(!safe||!safe.includes("?"))return safe||url;
    const q=new URL(safe).searchParams;
    return [q.get("__biz"),q.get("mid"),q.get("idx")].join(":");
  }
  function overview(articles){
    const samples=[],fontSizes=new Map(),names=new Map();
    for(const a of articles){
      const by=a.source.account;
      names.set(by,(names.get(by)||0)+1);
      const sizes=[...(a.layout?.capture?.styles?.body||"").matchAll(/font-size:([\d.]+)px/g)];
      if(sizes.length){
        const size=sizes.at(-1)[1];
        fontSizes.set(size,(fontSizes.get(size)||0)+1);
      }
      let chars=0,photos=0,sections=0;
      for(const b of a.blocks){
        if(b.type==="image")photos++;
        else if(b.type==="heading")sections++;
        else if(b.type==="paragraph"&&(!b.nativeRole||b.nativeRole==="body"))chars+=Array.from(b.text.replace(/\s/g,"")).length;
      }
      samples.push({chars,photos,sections});
    }
    const median=key=>{
      const list=samples.map(x=>x[key]).sort((a,b)=>a-b);
      if(!list.length)return 0;
      return (list[(list.length-1)>>1]+list[list.length>>1])/2;
    };
    return {accounts:[...names].map(([name,count])=>({name,count})),
      medianBodyChars:median("chars"),medianImages:median("photos"),medianHeadings:median("sections"),
      bodyFontSizes:[...fontSizes].sort((a,b)=>b[1]-a[1]).map(([px,count])=>({px,count}))};
  }
  function createQueue(period){
    const seen=new Set(),todo=[],results=[],errors=[],notes=[],accepted=new Set();
    let outside=0,duplicates=0;
    function add(row,account="",accountId=""){
      const reader=/^MP_WXS_\d+$/.test(accountId)&&row.rid?.startsWith(accountId+"_")&&/^MP_WXS_\d+_[a-zA-Z0-9_~-]+$/.test(row.rid);
      const url=reader?link(row.url):resultLink(row.url);
      if(!url&&!reader)return;
      const hint=day(row.date);
      if(hint&&!within(hint,period)){outside++;return}
      const key=reader?row.rid:identity(url);
      if(seen.has(key)){duplicates++;return}
      seen.add(key);
      todo.push({url,account,accountId,date:hint,title:row.title||"",...(reader?{rid:row.rid}:{}),
        ...(row.fromHistory?{fromHistory:true}:{}),...(row.seed&&link(url)?{seed:true}:{})});
    }
    function inspect(item,meta){
      const url=link(meta.url)||link(meta.canonical)||link(meta.shared),name=String(meta.account||"").trim().slice(0,128);
      // A signed search result may have readable content but no permanent URL.
      // Never export the signed URL. Only accept a verified article page.
      const fromReader=item.rid&&item.fromHistory&&item.accountId===meta.accountId&&item.rid===meta.rid;
      const temporary=meta.ready===true&&(fromReader||resultLink(meta.url).startsWith("https://mp.weixin.qq.com/s?"));
      if(!name||(!url&&!temporary))throw Error("未识别到公开原文或公众号名称");
      if(item.accountId&&meta.accountId&&item.accountId!==meta.accountId)throw Error("正文所属公众号与所选账号不符");
      if((fromReader||!item.accountId||item.accountId!==meta.accountId)&&item.account&&normalize(name)!==normalize(item.account))throw Error("页面公众号与所选名称不符，请核对是否改名");
      if(item.fromHistory){
        if(!day(meta.date))throw Error("未能从原文确认发布日期");
        if(!meta.title||(!item.seed&&normalize(item.title)!==normalize(meta.title)))throw Error("原文标题和目录不符");
        const expected=link(item.url);
        for(const address of [meta.url,meta.canonical,meta.shared].map(link).filter(Boolean)){
          if(expected.includes("?")&&address.includes("?")&&identity(address)!==identity(expected))
            throw Error("原文身份与目录不符");
        }
      }
      const date=day(meta.date)||item.date;
      if(!date)throw Error("缺少可靠的发布日期，未纳入日期范围");
      if(!within(date,period)){outside++;return null}
      if(item.fromHistory&&item.date&&date!==item.date)throw Error("原文发布日期与列表不符");
      const target=link(item.url);
      if(target?.includes("?")&&url.includes("?")&&identity(target)!==identity(url))throw Error("原文链接与索引文章不符");
      if(accepted.has(identity(url))){duplicates++;return null}
      return {url,account:name,date,...(fromReader?{provider:"微信读书"}:item.accountId?{accountId:item.accountId}:{}),...(!url?{temporary:true}:{})};
    }
    function save(value,source){
      const key=identity(source.url)||JSON.stringify([source.account,source.date,value.title,value.blocks.map(b=>b.text||b.src)]);
      if(accepted.has(key)){duplicates++;return}
      accepted.add(key);results.push({...value,source});
    }
    function fail(item,reason){
      errors.push({account:item.account,title:item.title,date:item.date,url:link(item.url),reason,...(item.kind==="video"?{kind:"video"}:{})});
    }
    function summary(){
      return {period,success:results.length,outside,duplicates,pending:todo.length,errors:[...errors],notes:[...notes]};
    }
    return {add,inspect,save,fail,todo,results,notes,errors,summary};
  }
  function report(job){
    const articles=job.queue.results,archive={
      html:articles.filter(a=>a.original?.html).length,templates:articles.filter(a=>a.layout?.capture?.tree).length,
      embeddedImages:articles.reduce((n,a)=>n+(a.original?.images||[]).filter(x=>x.dataUrl).length,0),
      linkedImages:articles.reduce((n,a)=>n+(a.original?.images||[]).filter(x=>!x.dataUrl).length,0)
    };
    const unfinishedAccounts=job.pages.map(a=>a.name);
    if(job.reader)unfinishedAccounts.push(...job.reader.accounts.slice(job.reader.next).map(a=>a.name));
    if(job.timeline&&!job.done)unfinishedAccounts.push(...job.timeline.accounts.slice(job.timeline.next).map(t=>t.name||"当前微信页面"));
    const summary=job.queue.summary();
    // Include unavailable rows without presenting them as usable articles.
    const index=articles.map(({title,source,original,layout})=>{
      const images=original?.images||[],missing=images.filter(im=>!im.dataUrl).length;
      return {title,account:source.account,date:source.date,url:link(source.url),
        status:!original?.html||missing?"partial":"ok",images:images.length,missing,
        svg:(original?.html?.match(/<svg\b/gi)||[]).length,template:!!layout?.capture?.tree};
    });
    for(const e of summary.errors)index.push({...e,status:e.kind==="video"?"video":"missing"});
    for(const item of job.queue.todo||[])index.push({account:item.account,title:item.title,date:item.date,url:link(item.url),status:"pending"});
    index.sort((a,b)=>String(b.date||"").localeCompare(a.date||""));
    return {...summary,history:job.history||[],archive,unfinishedAccounts,index,
      overview:overview(job.queue.results)};
  }
  function collection(job){
    return {schema:"shiban.collection",version:1,articles:job.queue.results,report:report(job)};
  }
  // A feed describes its current window. Merge it with indexed posts first,
  // then select the requested dates. Never treat the window as a full archive.
  function batch(period,accounts,manual){
    const queue=createQueue(period),pages=[],history=[];
    function addAccount(a,rows){
      const dates=rows.map(r=>day(r.date)).filter(Boolean).sort();
      history.push({name:a.name,source:a.label||"公开搜索",listed:rows.length,
        oldest:dates[0]||"",newest:dates.at(-1)||"",undated:rows.length-dates.length});
      for(const row of rows)queue.add(row,a.name,a.id);
    }
    for(const a of accounts){
      if(a.feed)pages.push(a);
      else addAccount(a,a.seeds||[]);
    }
    for(const url of manual)queue.add({url});
    if(accounts.length)queue.notes.push("仅含各来源已收录的公开文章，首末日期之间可能有空缺。");
    return {queue,pages,history,addAccount,done:false};
  }
  async function run(job,{page,read,signal,wait,update}){
    const {queue:q,pages}=job;
    let failures=job.timeline?.consecutive||0;
    while(pages.length){
      const a=pages[0];
      signal.throwIfAborted();
      update("更新「"+a.name+"」的公开订阅…");
      let rows=a.seeds||[];
      try{
        const result=await page(a,signal);
        signal.throwIfAborted();
        rows=result.rows;
        if(result.note)q.notes.push(a.name+" · "+result.note);
      }catch(e){
        if(signal.aborted||e.pause)throw e;
        q.notes.push(a.name+" · 订阅更新失败，沿用本机 "+rows.length+" 条记录。");
      }
      job.addAccount(a,rows);
      pages.shift();
    }
    while(q.todo.length){
      signal.throwIfAborted();
      const item=q.todo[0];
      update("读取 "+(item.title||"微信原文").slice(0,48));
      await wait("article");signal.throwIfAborted();
      try{
        await read(item,q,signal);
        failures=0;
      }catch(e){
        if(signal.aborted||e.pause)throw e;
        const reason=e instanceof Error?e.message:"";
        q.fail(item,/^[\u4e00-\u9fff，。、\s]+$/.test(reason)?reason:"页面读取失败，请打开原文核对");
        failures++;
      }
      q.todo.shift();update("");
      // A missing offline snapshot is expected for older metadata. Keep
      // scanning for the remaining local articles without prompting for Wi-Fi.
      if(job.timeline)job.timeline.consecutive=failures;
      if(!job.offline&&failures>=3&&(q.todo.length||job.timeline)){
        if(job.timeline)job.timeline.consecutive=0;
        throw Error("连续三篇未能读取，已暂停。请检查网络和页面状态。");
      }
    }
    if(!job.timeline)job.done=true;
  }
  return {batch,run,overview,report,normalize,chinaDay,day,range,within,link,links,resultLink,publicAccounts,identity,createQueue,collection};
})();
if(typeof module!=="undefined")module.exports=WxLibrary;
