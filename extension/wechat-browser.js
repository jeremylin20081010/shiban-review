"use strict";
// These two readers execute on the selected public sites in an isolated world.
function readWxSearch(){
  if(location.hostname!=="weixin.sogou.com"||location.pathname!=="/weixin")return {limited:true};
  const rows=[];
  for(const entry of document.querySelectorAll(".news-list li,.news-list2 li,li[id^='sogou_vr_11002601_box']")){
    const a=entry.querySelector("h3 a[href]");
    const publisher=entry.querySelector(".s-p .all-time-y2,.s-p .account,.s-p [id*='account'],.s-p .account-name");
    if(!a||!publisher)continue;
    const account=publisher.textContent.trim().slice(0,128);
    const date=entry.querySelector(".s-p time")?.getAttribute("datetime")||
      entry.querySelector(".s-p .s2,.s-p .time")?.innerText?.trim()||"";
    if(account)rows.push({account,title:a.innerText.trim().slice(0,512),url:a.href,date});
  }
  const more=!!document.querySelector('a#sogou_next[href],a.np[href][id*="next"],a[rel="next"]');
  const text=document.body.innerText.slice(0,1800);
  return {rows,more,empty:/没有找到|未找到|没有相关|暂无相关/.test(text),
    limited:!rows.length&&/验证码|访问过于频繁|异常访问|请输入验证|安全验证/.test(text)};
}
function readWxHeader(){
  const read=selector=>document.querySelector(selector)?.textContent.trim()||"";
  const account=read("#js_name")||read(".rich_media_meta_nickname");
  const date=read("#publish_time")||document.querySelector('meta[property="article:published_time"]')?.content||"";
  const title=read("#activity-name")||read(".rich_media_title");
  const ready=!!document.querySelector("#js_content")&&!!account;
  const canonical=document.querySelector('link[rel="canonical"]')?.href||"";
  const shared=document.querySelector('meta[property="og:url"]')?.content||"";
  return {account,date,title,ready,url:location.href,canonical,shared,
    limited:!ready&&/环境异常|验证后|访问过于频繁|操作频繁|安全验证/.test(document.body.innerText.slice(0,700))};
}
const WxBrowser=(()=>{
  const W=WxLibrary,provider="https://api.xmedi.cn",vault="wx-history:"+provider;
  const limited=()=>Object.assign(Error("页面需要验证或访问受限，已暂停。请在浏览器正常打开来源页核对后再继续。"),{pause:true});
  function grant(paid){
    return chrome.permissions.request({origins:[(paid?provider:"https://weixin.sogou.com")+"/*"]});
  }
  async function serviceKey(input){
    const key=input.trim()||await KeyStore.read(vault);
    if(!key||!/^xm_[a-zA-Z0-9_-]{6,200}$/.test(key))throw Error("请填写极媒的数据密钥。请勿使用模型密钥。");
    return key;
  }
  async function request(key,params,signal){
    const accounts=!!params.keyword;
    const url=provider+"/api/v1/wechat/"+(accounts?"search/accounts":"accounts/posts/list");
    const res=await fetch(url,{method:"POST",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer",
      signal:AbortSignal.any([signal,AbortSignal.timeout(25000)]),headers:{"Content-Type":"application/json","X-XMEDI-Key":key},
      body:JSON.stringify(params)});
    if(!res.ok)throw Error("历史数据服务返回 "+res.status+"，请检查授权、余额和访问频率。");
    const body=await res.json();
    return W.apiPage(body.data,accounts);
  }
  // One temporary tab per page. Never reuse or close an existing user tab.
  function articlePage(u){
    return u.origin==="https://mp.weixin.qq.com"&&!u.username&&!u.password&&
      (u.pathname==="/s"||!!W.link(u.href));
  }
  async function visit(url,search,signal,work){
    const windows=await chrome.windows.getAll({windowTypes:["normal"]});
    if(!windows.length)throw Error("请先打开一个普通 Chrome 窗口。");
    signal.throwIfAborted();
    const tab=await chrome.tabs.create({windowId:windows[0].id,url,active:false});
    let foreground=false;
    try{
      for(let i=0;i<50;i++){
        await sleep(400);signal.throwIfAborted();
        const t=await chrome.tabs.get(tab.id);
        if(t.active){foreground=true;throw Object.assign(Error("临时标签已切到前台，已暂停并为你保留页面。"),{pause:true})}
        if(t.status!=="complete"||!t.url)continue;
        const u=new URL(t.url);
        if(u.hostname==="weixin.sogou.com"&&u.pathname==="/link"&&!search)continue;
        if(search?u.origin!=="https://weixin.sogou.com"||u.pathname!=="/weixin":!articlePage(u))throw limited();
        const [frame]=await runOn(t.id,search?readWxSearch:readWxHeader);
        const data=frame?.result;
        if(data?.limited)throw limited();
        if(search?data?.rows?.length||data?.empty:data?.ready&&(data.date||i>=5)){
          signal.throwIfAborted();return await work(t.id,frame.documentId,data);
        }
        if(i>=15)break;
      }
      throw Error(search?"未识别搜索列表，请检查搜狗微信页面或改贴分享链接。":"未读到公开正文，可能已失效、需要验证或页面加载超时。");
    }finally{
      if(!foreground)try{
        const t=await chrome.tabs.get(tab.id);
        if(!t.active&&t.url&&(W.resultLink(t.url)||t.url===url||articlePage(new URL(t.url))||t.url==="about:blank"))await chrome.tabs.remove(t.id);
      }catch{}
    }
  }
  async function query(word,page,signal){
    return visit(W.searchUrl(word,page),true,signal,async(id,documentId,data)=>{
      const rows=data.rows.filter(r=>W.resultLink(r.url));
      if(!rows.length&&!data.empty)throw Error("搜索页未提供可打开的微信文章链接。可改用微信分享链接。");
      return {rows,more:data.more};
    });
  }
  function prepare(reading,header,capture){
    if(!reading||reading.error||(!reading.rows?.length&&!reading.assets?.length))throw Error("正文为空、受限或超出插件容量。");
    const rows=reading.rows.slice();
    if(header.title&&rows[0]?.role!=="title")rows.unshift({text:header.title,role:"title",runs:[]});
    const shift=rows.length-reading.rows.length;
    const assets=reading.assets.map(a=>{
      if(a.src.startsWith("data:"))return {...a,at:a.at+shift};
      const url=new URL(a.src);
      if(/(^|\.)(qpic\.cn|qlogo\.cn)$/.test(url.hostname))url.protocol="https:";
      for(const key of [...url.searchParams.keys()]){
        if(/^(?:token|access_token|auth|api_key|apikey|key|pass_ticket|uin|sessionid|cookie)$/i.test(key))url.searchParams.delete(key);
      }
      url.hash="";
      return {...a,at:a.at+shift,src:url.href};
    });
    if(!assets.length&&rows.every(r=>r.role==="title"))throw Error("仅有标题，未读取到有效正文。");
    const article=ArticleIO.fromPage({...reading,author:header.account,rows,assets});
    let style="未提取版式";
    if(capture?.styles){
      try{
        const styles=safeStyles(capture.styles);
        if(Object.keys(styles).length){
          const tree=TemplateTree.sanitize(capture.tree);
          const sample={name:(header.account+" · "+header.title).slice(0,30),styles,tree,
            composition:safeComposition(capture.composition),color:isColor(capture.color)?capture.color:"#343d53"};
          // Only store a layout that the normal article renderer accepts.
          renderArticle(ArticleIO.decode(article).doc,sample);
          article.layout.capture=sample;style=tree?"组件与样式":"段落样式";
        }
      }catch{style="版式不兼容，已保留图文"}
    }
    if(reading.missed)style+=" · "+reading.missed+" 张图片未读到";
    if(capture?.missingArt||capture?.tree?.missed||capture?.tree?.omitted)style+=" · 部分装饰缺失";
    return {article,style};
  }
  async function collect(item,queue,signal){
    const url=W.resultLink(item.url);
    if(!url)throw Error("链接不受支持");
    return visit(url,false,signal,async(tabId,documentId,header)=>{
      const source=queue.inspect(item,header);
      if(!source)return;
      const target={tabId,documentIds:[documentId]};
      if(header.account.length>128||header.title.length>512)throw Error("页面标题或账号名称异常");
      const [read]=await runOn(tabId,readProofPage,["article"],{documentIds:[documentId]});
      signal.throwIfAborted();
      let capture;
      try{
        await chrome.scripting.executeScript({target,files:["inspect.js","capture-tree.js"]});
        const [frame]=await runOn(tabId,measurePage,[null,templateRules,"auto"],{documentIds:[documentId]});
        capture=frame.result;
      }catch{/* Text and photos are still usable when layout measurement fails. */}
      signal.throwIfAborted();
      const {article,style}=prepare(read.result,header,capture);
      queue.save(article,{...source,style});
    });
  }
  function reopen(raw){
    const value=ShibanArticle.parseJSON(raw);
    if(value?.schema!=="shiban.collection"||value.version!==1||!Array.isArray(value.articles)||!value.articles.length)
      throw Error("请选择由「合集 JSON」生成的文件。单篇文章请用「读取推文与 JSON」。");
    const period=value.report?.period;
    const job=WxLibrary.batch(W.range(period?.start,period?.end),[],[],false);
    for(const a of value.articles){
      const url=W.link(a?.source?.url),date=W.day(a?.source?.date),account=String(a?.source?.account||"").slice(0,128);
      if(!url||!account||!date||a.schema!=="shiban.article")throw Error("合集来源或日期格式不正确。");
      const p=ArticleIO.decode(a),v=p.theme;
      let cap=null;
      if(v?.styles&&isColor(v.color))cap={name:String(v.name||"参考模板").slice(0,30),color:v.color,
        styles:safeStyles(v.styles),composition:safeComposition(v.composition),tree:TemplateTree.sanitize(v.tree)};
      const article=ArticleIO.pack(p.doc,cap);
      job.queue.save(article,{account,date,url,style:cap?.tree?"组件与样式":cap?"段落样式":"未提取版式"});
    }
    job.queue.notes.push("从文件载入已成功保存的文章。原始失败记录与待查范围见原文件。");
    job.done=true;return job;
  }
  return {query,collect,grant,serviceKey,request,prepare,reopen,vault};
})();
