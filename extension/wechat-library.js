"use strict";
// Exchange only public article fields. Search redirects, account credentials,
// provider responses and pagination cursors never enter a collection.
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
      if(u.protocol==="http:"&&["weixin.sogou.com","mp.weixin.qq.com"].includes(u.hostname))u.protocol="https:";
      // A public search result may lead to a temporary WeChat URL. Only the
      // canonical URL found on the article may enter the exported collection.
      if(u.origin==="https://mp.weixin.qq.com"&&!u.username&&!u.password&&u.pathname==="/s"&&
        /^\d+$/.test(u.searchParams.get("src"))&&u.searchParams.get("signature")&&
        [...u.searchParams.keys()].every(k=>["src","timestamp","ver","signature","new","scene"].includes(k)))return u.href;
      return u.origin==="https://weixin.sogou.com"&&!u.username&&!u.password&&u.pathname==="/link"&&
        u.searchParams.has("url")&&u.href.length<6000?u.href:"";
    }catch{return ""}
  }
  function links(text){
    return [...new Set((text.match(/https?:\/\/mp\.weixin\.qq\.com\/s[^\s<>"'，。；、）】]+/gi)||[])
      .map(s=>link(s.replace(/[),.;]+$/,""))).filter(Boolean))];
  }
  function searchUrl(word,page){
    const q=new URLSearchParams({tab:"weixin_vertical",query:word,s_from:"input"});
    if(Number(page)>1)q.set("page",String(page));
    return "https://www.sogou.com/iweixin?"+q;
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
  function apiPage(data,accounts){
    if(!Array.isArray(data?.items)||typeof data.has_more!=="boolean")throw Error("历史数据返回格式异常，未继续请求。");
    const next=data.has_more?String(data.next_cursor??""):"";
    if(data.has_more&&!next)throw Error("服务未返回翻页标记，列表可能不完整。");
    const rows=[];
    let invalid=0;
    for(const item of data.items){
      if(accounts){
        if(!/^gh_[A-Za-z0-9_-]+$/.test(item?.account_id)||!item?.name)continue;
        rows.push({id:item.account_id,name:String(item.name).slice(0,100),example:String(item.verify_name||item.alias||"").slice(0,128)});
      }else{
        const url=link(item?.url);
        const message=/^\d{1,32}$/.test(item?.app_msg_id)&&/^\d{1,5}$/.test(item?.idx)?item.app_msg_id+":"+item.idx:"";
        if(!url){invalid++;continue}
        rows.push({url,...(message?{message}:{}),title:String(item.title||"").slice(0,512),date:day(item.publish_time)});
      }
    }
    return {rows,next,invalid};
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
      const url=resultLink(row.url);
      if(!url)return;
      const hint=day(row.date);
      if(hint&&!within(hint,period)){outside++;return}
      const key=accountId&&row.message?accountId+":"+row.message:url;
      if(seen.has(url)||seen.has(key)){duplicates++;return}
      seen.add(url);seen.add(key);todo.push({url,account,accountId,date:hint,title:row.title||""});
    }
    function inspect(item,meta){
      const url=link(meta.url)||link(meta.canonical)||link(meta.shared),name=String(meta.account||"").trim().slice(0,128);
      // A signed search result may have readable content but no permanent URL.
      // Never export the signed URL. Only accept a verified article page.
      const temporary=meta.ready===true&&resultLink(meta.url).startsWith("https://mp.weixin.qq.com/s?");
      if(!name||(!url&&!temporary))throw Error("未识别到公开原文或公众号名称");
      if(item.accountId&&meta.accountId&&item.accountId!==meta.accountId)throw Error("正文所属公众号与所选账号不符");
      if(!(item.accountId&&item.accountId===meta.accountId)&&item.account&&normalize(name)!==normalize(item.account))throw Error("页面公众号与所选名称不符，请核对是否改名");
      const date=day(meta.date)||item.date;
      if(!date)throw Error("缺少可靠的发布日期，未纳入日期范围");
      if(!within(date,period)){outside++;return null}
      if(accepted.has(url)){duplicates++;return null}
      return {url,account:name,date,...(item.accountId?{accountId:item.accountId}:{}),...(!url?{temporary:true}:{})};
    }
    function save(value,source){
      const key=source.url||JSON.stringify([source.account,source.date,value.title,value.blocks.map(b=>b.text||b.src)]);
      if(accepted.has(key)){duplicates++;return}
      accepted.add(key);results.push({...value,source});
    }
    function fail(item,reason){
      errors.push({account:item.account,title:item.title,date:item.date,url:link(item.url),reason});
    }
    function summary(){
      return {period,success:results.length,outside,duplicates,pending:todo.length,errors:[...errors],notes:[...notes]};
    }
    return {add,inspect,save,fail,todo,results,notes,errors,summary};
  }
  function report(job){
    return {...job.queue.summary(),history:job.history||[],unfinishedAccounts:job.pages.map(a=>a.name),
      overview:overview(job.queue.results)};
  }
  function collection(job){
    return {schema:"shiban.collection",version:1,articles:job.queue.results,report:report(job)};
  }
  // Keep the current list cursor and the first unprocessed article on pause.
  // Checkpoints are in memory only and never written to the portable JSON.
  function batch(period,accounts,manual,paid){
    const queue=createQueue(period);
    // Search cards never seed an account history. Only a stable account ID
    // can be used to enumerate posts, including ones unrelated to the query.
    const history=paid?accounts.map(({id,name})=>{
      if(!/^gh_[A-Za-z0-9_-]+$/.test(id))throw Error("缺少有效公众号原始 ID，请重新搜号。");
      return {id,name,pages:0,listed:0,invalid:0,oldest:"",newest:"",exhausted:false};
    }):[];
    const pages=history.map(stats=>({id:stats.id,name:stats.name,next:"",visited:new Set(),stats}));
    if(!paid)for(const a of accounts)for(const row of a.seeds||[])queue.add(row,a.name);
    for(const url of manual)queue.add({url});
    if(accounts.length)queue.notes.push(paid?"以第三方可返回的历史列表为准。":"仅处理已勾选署名下的搜索页链接，未查公众号历史。");
    return {queue,pages,history,paid,done:false};
  }
  async function run(job,{page,read,signal,wait,update,quota}){
    const {queue:q,pages}=job;
    let count=0,failures=0;
    while(q.todo.length||pages.length){
      signal.throwIfAborted();
      if(q.todo.length){
        const item=q.todo[0];
        update("读取 "+(item.title||"微信原文").slice(0,48));
        await wait("article");signal.throwIfAborted();
        try{
          await read(item,q,signal);
          failures=0;
        }catch(e){
          if(signal.aborted||e.pause)throw e;
          const reason=e instanceof Error?e.message:"";
          q.fail(item,/^[\u4e00-\u9fff，。、\s]+$/.test(reason)?reason:"页面读取失败，请打开原文核对");failures++;
        }
        q.todo.shift();update("");
        if(failures>=3&&(q.todo.length||pages.length))throw Error("连续三篇未能读取，已暂停。请检查网络和页面状态。");
        continue;
      }
      if(count>=quota)return;
      const source=pages[0];
      update("查询「"+source.name+"」第 "+(source.visited.size+1)+" 页");
      await wait("list");signal.throwIfAborted();
      const part=await page(source,signal);count++;signal.throwIfAborted();
      const stats=source.stats;
      stats.pages++;
      source.visited.add(source.next);
      const stamp=JSON.stringify(part.rows.map(r=>[r.title,r.account||"",r.date||"",link(r.url)]));
      if(part.rows.length&&source.last===stamp){
        q.notes.push(source.name+" 返回重复列表，已停止，可能未读完。");
        pages.shift();continue;
      }
      source.last=stamp;
      stats.invalid+=part.invalid||0;
      if(part.invalid)q.notes.push(source.name+" 有 "+part.invalid+" 条缺少可用的公开文章链接。");
      for(const row of part.rows){
        stats.listed++;
        const d=day(row.date);
        if(d&&(!stats.oldest||d<stats.oldest))stats.oldest=d;
        if(d&&(!stats.newest||d>stats.newest))stats.newest=d;
        q.add(row,source.name,source.id);
      }
      // Pinned posts can be out of order. An old date alone is not an end marker.
      stats.exhausted=!part.next;
      const repeat=part.next&&source.visited.has(part.next);
      if(repeat)q.notes.push(source.name+" 返回相同分页标记，已停止，可能未读完。");
      if(!part.next||repeat)pages.shift();
      else{
        source.next=part.next;
        pages.push(pages.shift());
      }
    }
    job.done=true;
  }
  return {batch,run,overview,report,normalize,chinaDay,day,range,within,link,links,resultLink,searchUrl,publicAccounts,apiPage,createQueue,collection};
})();
if(typeof module!=="undefined")module.exports=WxLibrary;
