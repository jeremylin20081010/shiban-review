"use strict";
// WeRead exposes pushes (groups) and posts (subReviews). Offsets count
// pushes, while selection, verification and deduplication operate on posts.
const WxRead=(()=>{
  const W=typeof WxLibrary!=="undefined"?WxLibrary:require("./wechat-library.js");
  const origin="https://weread.qq.com",book=/^MP_WXS_[1-9]\d{0,19}$/;
  const pause=msg=>Object.assign(Error(msg),{pause:true});
  const login="微信读书未接受这次请求的登录状态，请在当前 Chrome 确认网页版账号后重试。";
  const validKey=k=>typeof k==="string"&&/^[a-zA-Z0-9]{1,160}$/.test(k);
  const readerUrl=a=>validKey(a?.readerKey)?origin+"/web/mp/reader/"+a.readerKey:"";
  const validName=s=>typeof s==="string"&&s.trim().length>0&&s.length<=128;
  function shelf(data){
    if(!Array.isArray(data?.books))throw pause("书架 · 未识别到书架列表，请刷新微信读书网页后点「读取书架」。");
    const found=new Map();
    for(const b of data.books){
      if(!book.test(b?.bookId)||!validName(b.title))continue;
      const key=validKey(b.readerKey)?b.readerKey:"";
      found.set(b.bookId,{id:b.bookId,name:b.title.trim(),label:"微信读书",...(key?{readerKey:key}:{})});
    }
    return [...found.values()];
  }
  function page(data,id){
    if(!book.test(id)||!Array.isArray(data?.reviews))throw pause("目录 · 返回格式有变化，无法确认范围。");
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
  // Self-contained transport. The publisher page may only serve the two
  // read-only requests below. Shelf reads and confirmed adds stay isolated.
  async function getReader(path,localSignal,addId="",readerPath=""){
    const host="https://weread.qq.com";
    if(!localSignal&&location.origin!==host)return {status:0};
    const sameReader=()=>location.origin===host&&location.pathname.replace(/\/$/,"")===readerPath;
    if(readerPath){
      if(addId||!/^\/web\/mp\/reader\/[a-zA-Z0-9]{1,160}$/.test(readerPath)||
         !/^\/web\/mp\/(?:articles\?bookId=MP_WXS_[1-9]\d{0,19}&offset=\d+|content\?reviewId=MP_WXS_[1-9]\d{0,19}_[a-zA-Z0-9_~-]{1,256})$/.test(path))
        return {status:0};
      if(!sameReader())return {status:0,issue:"changed"};
      // Never interact with a challenge or collect the page's text.
      const prompts=globalThis.document?.querySelectorAll('iframe[src*="captcha" i], [id*="captcha" i], [class*="tcaptcha" i]');
      if(prompts&&Array.from(prompts).some(el=>el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&el.getClientRects().length))
        return {status:0,issue:"verify"};
    }
    const adding=path==="/mp/shelf/addToShelf";
    if(adding?!/^MP_WXS_[1-9]\d{0,19}$/.test(addId):
      addId||!/^\/(?:web\/shelf\/sync|web\/mp\/articles|web\/mp\/content)\?[^#]*$/.test(path))return {status:0};
    const control=new AbortController(),timer=setTimeout(()=>control.abort(),25000);
    const cancel=()=>control.abort();
    localSignal?.addEventListener("abort",cancel,{once:true});
    try{
      const init={method:adding?"POST":"GET",credentials:"include",cache:"no-store",redirect:"error",signal:control.signal};
      if(adding){
        init.headers={"Content-Type":"application/json;charset=UTF-8"};
        init.body=JSON.stringify({bookIds:[addId]});
      }
      const res=await fetch(host+path,init);
      if(!res.body)return adding&&res.ok?{status:200,data:{}}:{status:res.status,issue:"empty"};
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
      if(readerPath&&!sameReader())return {status:0,issue:"changed"};
      const status=res.status,isBody=path.startsWith("/web/mp/content?");
      const text=raw.trimStart();
      if(adding&&res.ok&&!text)return {status:200,data:{}};
      if(!/^[\[{]/.test(text)){
        if(isBody&&res.ok&&/(?:id=["']js_content|rich_media_content)/i.test(text))return {status,html:raw};
        const snippet=text.slice(0,8000);
        const issue=/安全验证|请完成验证|人机验证|当前环境异常|滑块|captcha/i.test(snippet)?"verify":
          /扫码登录|请(?:先)?登录|登录已过期|重新登录|<h1>登录/.test(snippet)?"login":
          /暂无权限|无权访问|权限不足/.test(snippet)?"access":"format";
        if(isBody&&res.ok&&issue==="format"&&text)return {status,html:raw};
        return {status,issue};
      }
      // Keep only bounded status codes. Never send raw provider messages,
      // HTML error pages, redirects or account credentials to the UI.
      let data;
      try{data=JSON.parse(raw)}catch{return {status,issue:"format"}}
      if(!data||Array.isArray(data)||typeof data!=="object")return {status,issue:"format"};
      const codes=[data.errCode,data.errcode,data.data?.errCode,data.data?.errcode];
      for(const value of codes){
        if(value==null||value===""||value===0||value==="0")continue;
        if(!["string","number"].includes(typeof value)||!(/^-?\d{1,8}$/.test(String(value))))return {status,issue:"format"};
        return {status,code:Number(value)};
      }
      if(!res.ok)return {status};
      if(Number.isInteger(data.statusCode)&&data.statusCode>=400&&data.statusCode<=599)return {status:data.statusCode};
      if(adding)return {status:200,data:{}};
      if(isBody)return {status,issue:"format"};
      if(path.startsWith("/web/shelf/")){
        const list=data.books??data.data?.books;
        const books=Array.isArray(list)?list.filter(b=>/^MP_WXS_[1-9]\d{0,19}$/.test(b?.bookId))
          .map(b=>{
            const key=String(b.deepLink||"").match(/[?&]v=([a-zA-Z0-9]{1,160})(?:[&#]|$)/)?.[1];
            return {bookId:b.bookId,title:b.title,...(key?{readerKey:key}:{})};
          }):null;
        return {status,data:{books}};
      }
      const payload=data.reviews!==undefined?data:data.data;
      return {status,data:{reviews:payload?.reviews,hasMore:payload?.hasMore}};
    }catch{return {status:0,issue:control.signal.aborted?"timeout":"network"}}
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
  async function exchange(path,signal,{reader="",addId=""}={}){
    // Prefer an already open matching reader over the shelf or another
    // publisher's tab. Never navigate, activate or close a user tab.
    const api=globalThis.chrome;
    const tabs=await api?.tabs?.query?.({url:origin+"/*"}).catch(()=>[]);
    signal.throwIfAborted();
    const usable=(tabs||[]).filter(t=>t.url?.startsWith(origin+"/")&&!t.pendingUrl&&!t.discarded&&t.status==="complete");
    const article=!addId&&/^\/web\/mp\/(?:articles|content)\?/.test(path);
    const matches=url=>!!reader&&url?.split(/[?#]/)[0].replace(/\/$/,"")===reader;
    const exact=article&&usable.find(t=>matches(t.url));
    if(article&&!exact&&tabs?.some(t=>matches(t.pendingUrl||t.url)))
      return {status:0,issue:"loading"};
    const tab=exact||usable.find(t=>!t.url.startsWith(origin+"/web/mp/reader/"))||(!article&&usable[0]);
    if(!tab||!api.scripting)return getReader(path,signal,addId);
    let timer,stop;
    try{
      const args=exact||addId?[path,null,addId,exact?reader.slice(origin.length):""]:[path];
      // Use the site's own environment only for a matching publisher.
      // Never retry a refusal from another page or send extension state.
      const run=api.scripting.executeScript({target:{tabId:tab.id},world:exact?"MAIN":"ISOLATED",func:getReader,args});
      const limit=new Promise((_,reject)=>{
        timer=setTimeout(()=>reject(pause("微信读书响应超时，请稍后继续。")),30000);
        stop=()=>reject(signal.reason);signal.addEventListener("abort",stop,{once:true});
      });
      const rows=await Promise.race([run,limit]);
      const result=rows?.[0]?.result;
      if(!Number.isInteger(result?.status)||result.status<0||result.status>599)return {status:0,issue:"format"};
      return {...result,matchedReader:!!exact};
    }catch(e){
      signal.throwIfAborted();
      if(e.pause)throw e;
      throw pause("微信读书页面已变化，请在页面加载完成后继续。");
    }finally{
      clearTimeout(timer);if(stop)signal.removeEventListener("abort",stop);
    }
  }
  function response(action,result){
    const stage=({shelf:"书架",page:"目录",body:"正文",join:"加入书架"})[action]||"微信读书";
    const {status,code,issue}=result;
    const ref=Number.isSafeInteger(code)?"服务码 "+code:status&&status!==200?"HTTP "+status:"";
    const fail=(kind,reason)=>{throw Object.assign(pause(stage+(ref?" · "+ref:"")+" · "+reason),{kind,stage})};
    if(status===413)throw Error("单次内容超过容量");
    if(status===429)fail("rate","请求过于频繁，请稍后再试。");
    if(issue==="verify")fail("verify","微信读书页面提示验证，请在官方页面完成后再继续。");
    if(code===-2041)fail("unavailable","微信读书未返回所请求的内容，已暂停。");
    if(issue==="loading")fail("loading","该号的阅读页尚未就绪，请等网页加载完成后点「继续」。");
    if(code===-2042||issue==="access")fail("access","微信读书未授予本次访问权限。");
    if(code===-2010||code===-2012||issue==="login"||status===401)fail("login",login);
    if(status===403)fail("access","微信读书拒绝了本次请求。");
    if(action==="body"&&[404,410].includes(status))throw Object.assign(Error("此篇正文已不可用"),{kind:"missing"});
    if(code)fail("service","微信读书返回异常，请按上方服务码排查。");
    if(issue==="changed")fail("changed","所选阅读页已变化，请等页面加载后继续。");
    if(issue==="timeout")fail("network","微信读书响应超时，请稍后继续。");
    if(!status||status>=500)fail("network","网络或服务暂时不可用，请稍后继续。");
    if(issue||status!==200)fail("format","未收到可识别的数据，请检查网页版是否正常。");
    if(action!=="body")return result.data;
    const html=result.html;
    if(!html)fail("format","正文为空。");
    if(!/(?:id=["']js_content|rich_media_content)/i.test(html)&&
      /验证|扫码登录|请登录|暂无权限|访问频繁|安全检查|环境异常/.test(html))fail("verify","请在微信读书网页版核对访问提示后继续。");
    return html;
  }
  function client(signal,send=exchange,delay=sleep){
    let next=0,books;
    async function request(action,id,offset){
      const adding=action==="join"&&book.test(id);
      const path=adding?"/mp/shelf/addToShelf":endpoint(action,id,offset);
      const accountId=action==="body"?id.match(/^MP_WXS_\d+/)?.[0]:action==="page"?id:null;
      const reader=accountId?readerUrl(books?.find(b=>b.id===accountId)):"";
      if(next>Date.now())await delay(next-Date.now(),signal);
      signal.throwIfAborted();
      next=Date.now()+3000;
      const reply=await send(path,signal,{reader,addId:adding?id:""});
      signal.throwIfAborted();
      try{return response(action,reply)}
      catch(e){
        if(books&&accountId&&e.pause){
          const entry=books.find(b=>b.id===accountId);
          const scope=entry?"「"+entry.name+"」已在书架。":"本次书架中未找到该号。";
          let hint="";
          if(e.kind==="unavailable"||e.kind==="access"){
            if(!entry&&e.kind==="access")hint="可选择「加入微信读书书架」后继续。";
            else if(reply.matchedReader)hint="已匹配该号阅读页。若网页要求验证，请先完成。若可正常阅读仍报错，请暂停重试。";
            else if(reader){
              hint="未匹配到该号阅读页。请打开下方阅读页，确认文章可读，保留标签页再点「继续」。";
              e.readerId=accountId;
            }else hint="请先在微信读书网页版确认该号的文章可读。若有验证，请按网页提示处理。";
          }
          e.message="书架可读，"+scope+"\n"+e.message+(hint?"\n"+hint:"");
        }
        throw e;
      }
    }
    async function refresh(){
      books=shelf(await request("shelf"));
      return books;
    }
    // Only the dedicated confirmation handler calls this method. Check the
    // current shelf first and never infer success from the write response.
    async function join(id){
      if(typeof id!=="string"||!book.test(id))throw Error("公众号标识无效");
      const before=await refresh();
      if(before.some(b=>b.id===id))return before;
      await request("join",id);
      const after=await refresh();
      if(!after.some(b=>b.id===id))throw pause("已提交加入请求，书架暂未返回该号。请稍后点「刷新书架」核对，先不要重复提交。");
      return after;
    }
    return {shelf:refresh,join,shelfStatus:id=>books?.some(b=>b.id===id),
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
        if(!part.count){
          if(offset===0&&client.shelfStatus?.(account.id)===false)
            throw pause("书架可读，本次未找到「"+account.name+"」，目录首页也没有返回文章。可选择「加入微信读书书架」后继续。");
          ended=true;break;
        }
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
          if(e.kind==="video"||e.kind==="missing"){
            failed=0;
            if(e.kind==="video")item.kind="video";
          }else if(++failed>=3)throw pause("连续读取失败，已保留当前篇，请检查微信读书后继续。");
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
  return {origin,shelf,page,endpoint,response,client,start,run,scan,pause,grant,readerUrl};
})();
if(typeof module!=="undefined")module.exports=WxRead;
