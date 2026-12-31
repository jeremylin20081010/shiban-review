"use strict";
// WeRead exposes pushes (groups) and posts (subReviews). Offsets count
// pushes, while selection, verification and deduplication operate on posts.
const WxRead=(()=>{
  const W=typeof WxLibrary!=="undefined"?WxLibrary:require("./wechat-library.js");
  const origin="https://weread.qq.com",book=/^MP_WXS_[1-9]\d{0,19}$/;
  const pause=msg=>Object.assign(Error(msg),{pause:true});
  const login="请在同一 Chrome 配置登录微信读书网页版或完成验证，再回到拾版重试。";
  const validName=s=>typeof s==="string"&&s.trim().length>0&&s.length<=128;
  function shelf(data){
    if(!Array.isArray(data?.books))throw pause("未读到微信读书书架。"+login);
    const found=new Map();
    for(const b of data.books){
      if(!book.test(b?.bookId)||!validName(b.title))continue;
      found.set(b.bookId,{id:b.bookId,name:b.title.trim(),label:"微信读书"});
    }
    return [...found.values()];
  }
  function page(data,id){
    if(!book.test(id)||!Array.isArray(data?.reviews))throw pause("目录格式有变化，未确认范围。"+login);
    const groups=data.reviews,rows=[];
    for(const group of groups){
      if(!Array.isArray(group?.subReviews)||!group.subReviews.length)throw pause("发现空的推送组，未确认本页完整性。");
      for(const entry of group.subReviews){
        const r=entry?.review,info=r?.mpInfo,rid=r?.reviewId;
        const title=typeof info?.title==="string"?info.title.trim():"";
        const date=W.day(r?.createTime||group.createTime);
        if(!date||!title||title.length>512||typeof rid!=="string"||!rid.startsWith(id+"_")||
           !/^MP_WXS_\d+_[a-zA-Z0-9_~-]{1,256}$/.test(rid))
          throw pause("目录含缺失的日期、标题或不匹配的公众号标识，本页已暂停。");
        const token=rid.slice(id.length+1);
        const url=token.length===22&&token===info.originalId?"https://mp.weixin.qq.com/s/"+token.replaceAll("~","_"):"";
        rows.push({rid,title,date,url});
      }
    }
    if(!groups.length&&(data.hasMore===true||data.hasMore===1))throw pause("目录仍有下一页，但本次未取得记录。");
    return {count:groups.length,rows};
  }
  function endpoint(action,id,offset){
    if(action==="shelf")return "/web/shelf/sync?synckey=0&teenmode=0&album=1";
    if(action==="page"&&book.test(id)&&Number.isSafeInteger(offset)&&offset>=0)
      return "/web/mp/articles?bookId="+id+"&offset="+offset;
    if(action==="body"&&/^MP_WXS_[1-9]\d{0,19}_[a-zA-Z0-9_~-]{1,256}$/.test(id))
      return "/web/mp/content?reviewId="+encodeURIComponent(id);
    throw Error("微信读书请求参数无效");
  }
  // Read only fixed same-origin GET endpoints. No cookie access, page DOM,
  // navigation, activation or login automation. This function is self-contained.
  async function getReader(path,localSignal){
    const host="https://weread.qq.com";
    if(!localSignal&&location.origin!==host)return {status:0};
    if(!/^\/(?:web\/shelf\/sync|web\/mp\/articles|web\/mp\/content)\?[^#]*$/.test(path))return {status:0};
    const control=new AbortController(),timer=setTimeout(()=>control.abort(),25000);
    const cancel=()=>control.abort();
    localSignal?.addEventListener("abort",cancel,{once:true});
    try{
      const res=await fetch(host+path,{method:"GET",credentials:"include",cache:"no-store",
        redirect:"error",signal:control.signal});
      if(!res.ok)return {status:res.status};
      if(Number(res.headers.get("content-length"))>12000000)return {status:413};
      const stream=res.body.getReader(),decoder=new TextDecoder();
      let raw="",size=0;
      for(;;){
        const {value,done}=await stream.read();
        if(done)break;
        if((size+=value.length)>12000000){await stream.cancel();return {status:413}}
        raw+=decoder.decode(value,{stream:true});
      }
      raw+=decoder.decode();
      if(path.startsWith("/web/mp/content?")&&!/^\s*[\[{]/.test(raw))return {status:200,html:raw};
      let data;
      try{data=JSON.parse(raw)}catch{return {status:401}}
      if(!data||Number(data.errCode||data.errcode||0)!==0)return {status:403};
      // Never transfer unrelated books, user details or reading progress.
      if(path.startsWith("/web/shelf/")){
        const books=Array.isArray(data.books)?data.books.filter(b=>/^MP_WXS_\d+$/.test(b?.bookId))
          .map(b=>({bookId:b.bookId,title:b.title})):null;
        return {status:200,data:{books}};
      }
      if(path.startsWith("/web/mp/content?"))return {status:401};
      return {status:200,data:{reviews:data.reviews,hasMore:data.hasMore}};
    }catch{return {status:0}}
    finally{clearTimeout(timer);localSignal?.removeEventListener("abort",cancel)}
  }
  function sleep(ms,signal){
    signal.throwIfAborted();
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{signal.removeEventListener("abort",stop);resolve()},ms);
      function stop(){clearTimeout(timer);reject(signal.reason)}
      signal.addEventListener("abort",stop,{once:true});
    });
  }
  async function exchange(path,signal){
    // Prefer the browser's own WeRead origin when the user already has it
    // open. Otherwise make the same bounded request directly from the extension.
    const api=globalThis.chrome;
    const tabs=await api?.tabs?.query?.({url:origin+"/*"}).catch(()=>[]);
    signal.throwIfAborted();
    const tab=tabs?.find(t=>t.url?.startsWith(origin+"/")&&!t.discarded&&t.status==="complete");
    if(!tab||!api.scripting)return getReader(path,signal);
    let timer,stop;
    try{
      const run=api.scripting.executeScript({target:{tabId:tab.id},world:"ISOLATED",func:getReader,args:[path]});
      const limit=new Promise((_,reject)=>{
        timer=setTimeout(()=>reject(pause("微信读书响应超时，请稍后继续。")),30000);
        stop=()=>reject(signal.reason);signal.addEventListener("abort",stop,{once:true});
      });
      const rows=await Promise.race([run,limit]);
      return rows?.[0]?.result||{status:0};
    }catch(e){
      signal.throwIfAborted();
      if(e.pause)throw e;
      throw pause("微信读书页面已变化，请在页面加载完成后继续。");
    }finally{
      clearTimeout(timer);if(stop)signal.removeEventListener("abort",stop);
    }
  }
  function response(action,result){
    if(result.status===413)throw Error("单次内容超过容量");
    if(result.status===429)throw pause("微信读书请求过于频繁，请稍后继续。");
    if([401,403].includes(result.status))throw pause(login);
    if(result.status!==200)throw pause("微信读书暂时不可用，请检查网络和登录状态后继续。");
    if(action!=="body")return result.data;
    const html=result.html;
    if(!html||(!/(?:id=["']js_content|rich_media_content)/i.test(html)&&
      /验证|扫码登录|请登录|暂无权限|访问频繁|安全检查|环境异常/.test(html)))throw pause(login);
    return html;
  }
  function client(signal,send=exchange,delay=sleep){
    let next=0;
    async function request(action,id,offset){
      const path=endpoint(action,id,offset);
      if(next>Date.now())await delay(next-Date.now(),signal);
      signal.throwIfAborted();
      next=Date.now()+3000;
      const reply=await send(path,signal);
      signal.throwIfAborted();
      return response(action,reply);
    }
    return {shelf:async()=>shelf(await request("shelf")),
      page:async(id,offset)=>page(await request("page",id,offset),id),
      body:rid=>request("body",rid)};
  }
  function start(period,accounts){
    if(!accounts.length||accounts.some(a=>!book.test(a.id)||!validName(a.name)))throw Error("请先选择微信读书公众号。");
    const job=W.batch(period,[],[]);
    job.reused=0;
    job.reader={accounts:[...new Map(accounts.map(a=>[a.id,{id:a.id,name:a.name}])).values()],next:0};
    job.queue.notes.push("仅统计微信读书可见目录，可能缺少被删除、未收录或无权读取的文章。");
    return job;
  }
  async function scan(account,period,{client,signal,update},report){
    // Do not trust an old positional offset when resuming a changing list.
    const known=new Set();
    for(let attempt=0;attempt<2;attempt++){
      const found=new Map();
      let offset=0,first="",ended=false;
      Object.assign(report,{pages:0,listed:0,inRange:0,oldest:"",newest:"",status:"核对目录中"});
      while(true){
        signal.throwIfAborted();
        update("读取「"+account.name+"」第 "+(report.pages+1)+" 页目录…");
        const part=await client.page(account.id,offset);
        signal.throwIfAborted();
        if(!offset)first=JSON.stringify(part);
        report.pages++;
        if(!part.count){ended=true;break}
        const before=found.size;
        for(const row of part.rows){
          const previous=found.get(row.rid);
          if(previous&&(previous.date!==row.date||previous.title!==row.title))throw pause("同一文章在目录中的日期或标题发生变化，请继续重新核对。");
          found.set(row.rid,row);
          if(!previous&&W.within(row.date,period)){report.inRange++;known.add(row.rid)}
          if(!report.oldest||report.oldest>row.date)report.oldest=row.date;
          if(report.newest<row.date)report.newest=row.date;
        }
        report.listed=found.size;
        if(found.size===before)throw pause("微信读书返回重复页，未确认范围，稍后点「继续」重查该号。");
        offset+=part.count;
        if(part.rows.every(row=>row.date<period.start))break;
        if(report.pages>=5000)throw pause("目录页数过多，请缩小日期范围。");
      }
      update("复核「"+account.name+"」首页，检查采集期间是否有新推送…");
      const check=await client.page(account.id,0);
      signal.throwIfAborted();
      if(JSON.stringify(check)===first&&[...known].every(id=>found.has(id))){
        report.status=ended?"已到可见目录末尾":"已翻过起始日";
        return [...found.values()];
      }
    }
    throw pause("目录持续变化，尚未确认此账号的范围。请稍后继续。");
  }
  async function run(job,options){
    const {signal,update,read}=options,{reader,queue:q}=job,period=q.summary().period;
    for(;reader.next<reader.accounts.length;reader.next++){
      const account=reader.accounts[reader.next];
      const report=job.history[reader.next]??={name:account.name,source:"微信读书",archived:0,failed:0};
      if(!q.todo.length){
        const rows=await scan(account,period,options,report);
        for(const row of rows)q.add({...row,fromHistory:true},account.name,account.id);
      }
      let failed=0;
      while(q.todo.length){
        signal.throwIfAborted();
        const item=q.todo[0];
        update("归档「"+account.name+"」"+(report.archived+report.failed+1)+"/"+report.inRange+" · "+item.title.slice(0,45));
        const before=q.results.length;
        try{
          await read(item,q,signal);
          if(q.results.length>before)report.archived++;
          failed=0;
        }catch(e){
          if(signal.aborted||e.pause)throw e;
          if(++failed>=3)throw pause("连续读取失败，已保留当前篇，请检查微信读书后继续。");
          q.fail(item,/^[\u3400-\u9fff，。、（）\s]{1,120}$/.test(e.message)?e.message:"图文读取失败，请核对原文");
          report.failed++;
        }
        q.todo.shift();
        update("");
      }
    }
    job.done=true;
  }
  async function grant(){
    if(!globalThis.chrome?.permissions?.request)throw Error("请从完整 Chrome 插件打开公众号参考库。");
    const origins=[origin+"/*",...WxArchive.hosts];
    if(!await chrome.permissions.request({origins}))throw Error("未取得微信读书和图床权限。可重新授权，或用本机索引查看已存文章。");
  }
  return {origin,shelf,page,endpoint,response,client,start,run,scan,pause,grant};
})();
if(typeof module!=="undefined")module.exports=WxRead;
