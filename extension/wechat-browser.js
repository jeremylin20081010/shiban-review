"use strict";
// These two readers execute on the selected public sites in an isolated world.
function readWxSearch(root=document,href=location.href){
  const url=new URL(href);
  if(url.origin!=="https://www.sogou.com"||!/^\/iweixin\/?$/.test(url.pathname)||
    !url.searchParams.has("query"))return {limited:true};
  const clean=s=>String(s||"").replace(/[\u200b\ufeff]/g,"").replace(/\s+/g," ").trim();
  const text=el=>clean(el?.textContent);
  const rows=[],cards=new Set();
  // The current search page streams article cards. Identify each field
  // inside its card, even when the page also contains sidebar recommendations.
  const logged=(el,field)=>(el.getAttribute("data-log")||"").match(/"linkid"\s*:\s*"([^"]+)"/)?.[1]===field;
  const looksLikeDate=s=>/^(?:\d{4}[-年./]\d{1,2}[-月./]\d{1,2}|今天|昨天|前天|刚刚|\d+\s*(?:天|小时|分钟|秒|个月|周)前)/.test(s);
  for(const item of root.querySelectorAll("article.result-card,ol.results li.result-card-wrap,li.js-result-card-data.result-card-wrap,article:has(a[data-log])")){
    if(item.closest("aside,nav,header,footer,[aria-hidden=true],.sidebar,.right-box"))continue;
    const card=item.querySelector("article.result-card")||item;
    const anchors=[...card.querySelectorAll("a[data-log]")];
    const title=anchors.find(el=>logged(el,"title"))||
      card.querySelector('h2 a,h3 a,a:has(h2),a:has(h3),a[href*="mp.weixin.qq.com/s"]');
    if(!title||cards.has(title)||!text(title))continue;
    cards.add(title);
    const meta=anchors.find(el=>logged(el,"metainfo"))||card.querySelector('[class*="meta"]');
    let parts=[...card.querySelectorAll("span.text-yb-caption")];
    if(!parts.length&&meta)parts=[...meta.querySelectorAll("span")].filter(el=>!el.querySelector("span"));
    const labels=parts.map(text).filter(Boolean);
    const account=labels.find(v=>!looksLikeDate(v)&&v.length<=128&&!/^(?:微信公众平台|广告|·|来源[:：]?)$/.test(v))||
      text(card.querySelector(".account-name,.source-name"));
    if(!account||account.length>128)continue;
    let url="";
    try{
      const raw=title.getAttribute("href")||title.getAttribute("data-url");
      if(raw&&raw.length<6000){
        const u=new URL(raw,href);
        if(u.hostname==="mp.weixin.qq.com"&&/^https?:$/.test(u.protocol)&&!u.username&&!u.password)url=u.href;
      }
    }catch{}
    rows.push({account,title:text(title).slice(0,512),url,date:labels.find(looksLikeDate)||text(card.querySelector("time"))});
    if(rows.length>=100)break;
  }
  // Each byline must belong to a result. The header has a misleading
  // .all-time-y2 element too. Never scan the whole page for account names.
  for(const item of root.querySelectorAll('.news-list li,.news-list2 li,[id^="sogou_vr_11002601_box_"],.news-box .txt-box,a[uigs^="article_title_"],a[id^="sogou_vr_11002601_title_"]')){
    if(item.closest("aside,nav,header,footer,[hidden],[aria-hidden=true],.sidebar,.right-box"))continue;
    const card=item.closest('li,[id^="sogou_vr_11002601_box_"]')||item.closest(".txt-box")||item;
    const a=card.querySelector('h3 a,a[uigs^="article_title_"],a[id^="sogou_vr_11002601_title_"],a.title');
    if(!a||cards.has(a)||!text(a))continue;
    cards.add(a);
    const info=card.querySelector(".s-p,.source-info,.article-info");
    const by=card.querySelector(".s-p .all-time-y2,.txt-box .all-time-y2,span.all-time-y2,.s-p .account,.s-p [id*='account'],.account-name,a.account,.source-info .source,.s-p .name,[data-account-name]");
    let account=clean(by?.getAttribute("data-account-name"))||text(by);
    if(!account&&info){
      const copy=info.cloneNode(true);
      for(const extra of copy.querySelectorAll(".s2,.time,.date,time,script,style,button,[hidden]"))extra.remove();
      account=text(copy);
    }
    account=account.replace(/^(?:来源|公众号|微信号)\s*[：:]\s*/,"").trim();
    if(!account||account.length>128||/^(?:以下内容来自微信公众平台|广告|微信公众平台|\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}日?)$/.test(account))continue;
    const when=card.querySelector(".s-p time,.s-p .s2,.s-p .time,.article-info time,.source-info time");
    const date=when?.getAttribute("datetime")||text(when).match(/timeConvert\(\s*["'](\d{10,13})["']/)?.[1]||text(when).slice(0,60);
    // Resolve relative URLs against the search page, never the extension's URL.
    const urls=[];
    for(const candidate of [a,card.querySelector(".img-box a")]){
      if(!candidate)continue;
      for(const key of ["href","data-url","data-href"]){
        const value=candidate.getAttribute(key);
        if(!value||value.length>6000)continue;
        try{
          const u=new URL(value,url);
          if(["http:","https:"].includes(u.protocol)&&["weixin.sogou.com","mp.weixin.qq.com"].includes(u.hostname)&&!u.username&&!u.password)urls.push(u.href);
        }catch{}
      }
    }
    rows.push({account,title:text(a).slice(0,512),url:urls[0]||"",urls,date});
    if(rows.length>=100)break;
  }
  const more=!!root.querySelector('a#sogou_next[href],a.np[href][id*="next"],a[rel="next"],a[uigs="page_next"],a[aria-label="下一页"],button[aria-label="下一页"]:not([disabled])')||
    [...root.querySelectorAll('a[href*="page="],button:not([disabled]),a[data-log]')].some(el=>
      /^下一页/.test(text(el))||logged(el,"next")||logged(el,"nextpage"));
  const body=root.body||root;
  const message=clean(body.innerText||body.textContent).slice(0,1800);
  const limited=!rows.length&&(/验证码|访问过于频繁|异常访问|请输入验证|安全验证|访问受限|访问异常/.test(message)||
    !!root.querySelector('form[action*="antispider"],input[name="seccode"],#seccodeImage'));
  const noResults=/没有找到|未找到|没有相关|暂无相关|找不到与|没有检索到/;
  const empty=!limited&&!cards.size&&(
    noResults.test(text(root.querySelector(".no-result,.no-results,.no-scope,.noresult,.results-null,.result-none")))||
    /(?:没有找到|未找到|找不到与|没有检索到).{0,100}(?:相关|结果|文章)|暂无相关(?:内容|文章|结果)/.test(message));
  return {rows,more,empty,limited,cards:cards.size};
}
function readWxHeader(){
  const read=selector=>document.querySelector(selector)?.textContent.trim()||"";
  const account=read("#js_name")||read(".rich_media_meta_nickname");
  const date=read("#publish_time")||document.querySelector('meta[property="article:published_time"]')?.content||"";
  const title=read("#activity-name")||read(".rich_media_title");
  const content=document.querySelector("#js_content");
  const ready=!!account&&!!content&&(!!content.innerText.trim()||!!content.querySelector("img"));
  const canonical=document.querySelector('link[rel="canonical"]')?.href||"";
  const shared=document.querySelector('meta[property="og:url"]')?.content||"";
  return {account,date,title,ready,url:location.href,canonical,shared,
    limited:!ready&&/环境异常|验证后|访问过于频繁|操作频繁|安全验证/.test(document.body.innerText.slice(0,700))};
}
const WxBrowser=(()=>{
  const W=WxLibrary,provider="https://api.xmedi.cn",vault="wx-history:"+provider;
  const limited=()=>Object.assign(Error("页面需要验证或访问受限，已暂停。请在浏览器正常打开来源页核对后再继续。"),{pause:true});
  function grant(paid,images=false){
    return chrome.permissions.request({origins:[(paid?provider:"https://www.sogou.com")+"/*",...(images?WxArchive.hosts:[])]});
  }
  function allowImages(){
    return typeof chrome!=="undefined"&&chrome.permissions?.request?chrome.permissions.request({origins:WxArchive.hosts}):false;
  }
  async function serviceKey(input){
    const key=input.trim()||await KeyStore.read(vault);
    if(!key||!/^xm_[a-zA-Z0-9_-]{6,200}$/.test(key))throw Error("请填写极媒的数据密钥。请勿使用模型密钥。");
    return key;
  }
  async function call(key,path,params,signal){
    const url=provider+"/api/v1/wechat/"+path;
    const res=await fetch(url,{method:"POST",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer",
      signal:AbortSignal.any([signal,AbortSignal.timeout(25000)]),headers:{"Content-Type":"application/json","X-XMEDI-Key":key},
      body:JSON.stringify(params)});
    if(!res.ok){
      const reason="极媒服务返回 "+res.status+"，请检查授权、余额和访问频率。";
      if([401,402,403,429].includes(res.status)||res.status>=500)throw Object.assign(Error(reason),{pause:true});
      throw Error(reason);
    }
    const body=await res.json();
    if(!body?.data)throw Object.assign(Error("极媒没有返回数据，请检查密钥、余额与请求频率。"),{pause:true});
    return body.data;
  }
  async function request(key,params,signal){
    const accounts=!!params.keyword;
    const data=await call(key,accounts?"search/accounts":"accounts/posts/list",params,signal);
    return W.apiPage(data,accounts);
  }
  // Only history rows are submitted for HTML, never pasted links, browser
  // cookies, search redirects or the HTML of a page open in another tab.
  async function historyArticle(key,item,queue,signal){
    const url=W.link(item.url);
    if(!url||!/^gh_[A-Za-z0-9_-]+$/.test(item.accountId))throw Error("缺少公众号原始标识或文章链接");
    const data=await call(key,"articles/html",{url},signal);
    const header={accountId:data.account_id,account:data.account_name||item.account,
      title:data.title||item.title,date:data.publish_time,url};
    const source=queue.inspect(item,header);
    if(!source)return;
    if(typeof data.html!=="string"||!data.html.trim())throw Error("服务未返回原文正文");
    const original=await WxArchive.capture(data.html,signal);
    let prepared;
    try{
      const {reading,layout}=await WxArchive.measure(original);
      prepared=prepare(reading,header,layout);
    }catch{
      // Preserve a valid HTML body even if component measurement failed.
      // Never turn a title, empty response or error field into a fake article.
      const article=ShibanArticle.fromHtml(original.html,header.title);
      if(!article.blocks.length)throw Error("未能从原文提取有效图文");
      article.author=String(header.account).slice(0,128);
      article.layout={theme:"auto",options:{}};
      prepared={article,style:"原文已保存 · 仅基础图文可编辑"};
    }
    signal.throwIfAborted();
    saveOriginal(queue,prepared.article,source,prepared.style,original);
  }
  function saveOriginal(queue,article,source,style,original){
    article.original=original;
    const missing=original.images.filter(i=>!i.dataUrl).length;
    if(missing)queue.notes.push(article.title+" · "+missing+" 张图片只保留了地址。");
    queue.save(article,{...source,style});
  }
  async function archivePage(tabId,documentId,signal,allowed){
    const scope=documentId?{documentIds:[documentId]}:{frameIds:[0]};
    const [frame]=await runOn(tabId,()=>{
      if(location.hostname!=="mp.weixin.qq.com")return "";
      const body=document.getElementById("js_content");
      if(!body)return "";
      const copy=body.cloneNode(true);
      for(const node of copy.querySelectorAll("script,form,input,noscript"))node.remove();
      for(const el of [copy,...copy.querySelectorAll("*")]){
        for(const a of [...el.attributes]){
          if(/^on|^srcdoc$/i.test(a.name))el.removeAttribute(a.name);
          else if(/[?&](token|access_token|auth|api_key|apikey|key|pass_ticket|uin|sessionid|cookie)=/i.test(a.value))
            el.setAttribute(a.name,a.value.replace(/([?&](?:token|access_token|auth|api_key|apikey|key|pass_ticket|uin|sessionid|cookie)=)[^&"'\s)]+/gi,"$1"));
        }
      }
      return copy.outerHTML;
    },[],scope);
    return WxArchive.capture(frame?.result,signal,allowed);
  }
  // One temporary tab per page. Never reuse or close an existing user tab.
  function articlePage(u){
    return u.origin==="https://mp.weixin.qq.com"&&!u.username&&!u.password&&
      (u.pathname==="/s"||!!W.link(u.href));
  }
  function searchPage(u){
    return u.origin==="https://www.sogou.com"&&/^\/iweixin\/?$/.test(u.pathname)&&u.searchParams.has("query");
  }
  const verificationPage=u=>u.origin==="https://www.sogou.com"&&/^\/(?:captcha|antispider|verify)(?:\/|$)/i.test(u.pathname);
  const verifySearch=()=>Object.assign(Error("搜狗要求验证，搜索页已保留。请完成验证，看到结果后点「读取此页」。批量任务请点「继续」。"),{pause:true,keep:true,verify:true});
  function searchResults(data){
    const rows=[],unlinked=[];
    for(const row of data.rows||[]){
      if(!row.account)continue;
      const url=[row.url,...(row.urls||[])].map(W.resultLink).find(Boolean);
      const clean={account:row.account,title:row.title,date:row.date,url:url||""};
      (url?rows:unlinked).push(clean);
    }
    return {rows,unlinked,more:!!data.more,cards:data.cards??rows.length+unlinked.length};
  }
  async function readList(tabId,url,signal,manual=false){
    const expected=new URL(url).searchParams;
    let last,stable=0,observed=false;
    for(let i=0;i<(manual?6:32);i++){
      signal.throwIfAborted();
      if(i||!manual)await sleep(400);
      signal.throwIfAborted();
      let tab;
      try{tab=await chrome.tabs.get(tabId)}catch{throw Error("搜索页已关闭，请重新打开。")}
      if(!manual&&tab.active)throw Object.assign(Error("搜索页已切到前台，已保留。请在结果显示后点「读取此页」。"),{pause:true,keep:true});
      if(!tab.url||tab.url==="about:blank"){
        if(manual&&tab.status==="complete")throw Error("请在搜狗微信用相同关键词搜文章，等结果显示后再读取。");
        continue;
      }
      const u=new URL(tab.url);
      if(manual&&u.href==="https://weixin.sogou.com/")throw Error("请在搜狗微信用相同关键词搜文章，等结果显示后再读取。");
      if(!searchPage(u)){
        if(verificationPage(u))throw verifySearch();
        if(tab.status==="loading")continue;
        throw Error("当前页面不是搜狗微信的搜索结果，请重新打开搜索页。");
      }
      if(u.searchParams.get("query")!==expected.get("query")||
        (u.searchParams.get("page")||"1")!==(expected.get("page")||"1")){
        if(tab.status==="loading")continue;
        throw Error("搜索页的关键词或页码已改变，请重新搜索。");
      }
      let frame;
      try{[frame]=await runOn(tab.id,readWxSearch)}
      catch{
        if(tab.status==="loading")continue;
        throw Error("无法读取搜索页，请确认已允许拾版访问搜狗微信。");
      }
      const data=frame?.result;
      if(!data)continue;
      observed=true;
      if(data.limited)throw verifySearch();
      if(data.rows?.length){
        // Results can appear before slow images finish. Never wait on those images.
        if(tab.status==="complete"||last?.rows?.length===data.rows.length)return searchResults(data);
      }
      if(data.empty&&!data.cards&&last?.empty&&tab.status==="complete")return searchResults(data);
      stable=last&&last.cards===data.cards?stable+1:0;
      last=data;
      if(stable>=6&&tab.status==="complete")break;
    }
    if(last?.rows?.length||last?.empty&&!last.cards)return searchResults(last);
    if(last?.cards)throw Error("页面有 "+last.cards+" 条结果，未能识别公众号署名。请打开搜索页核对。");
    if(!observed)throw Error("搜索页没有加载完成，或当前没有读取权限。请打开搜索页核对。");
    throw Error("搜狗微信没有返回可识别的列表。请打开搜索页，等文章出现后点「读取此页」。");
  }
  // Only re-read the specific tab the user requested, never an unrelated tab.
  let opened;
  async function retained(url){
    if(!opened?.verify||opened.url!==url)return;
    const current=opened;
    let tab;
    try{tab=await chrome.tabs.get(current.id)}catch{}
    if(tab?.url){
      const u=new URL(tab.url),expected=new URL(url);
      if(verificationPage(u)||searchPage(u)&&u.searchParams.get("query")===expected.searchParams.get("query")&&
        (u.searchParams.get("page")||"1")===(expected.searchParams.get("page")||"1"))return tab;
    }
    if(opened===current)opened=null;
  }
  async function openSearch(word,page){
    const url=W.searchUrl(word,page);
    const existing=await retained(url);
    if(existing){
      await chrome.tabs.update(existing.id,{active:true});
      await chrome.windows.update(existing.windowId,{focused:true});
      return "retained";
    }
    const start=Number(page)===1?"https://weixin.sogou.com/":url;
    const [win]=await chrome.windows.getAll({windowTypes:["normal"]});
    let tab;
    if(win){
      tab=await chrome.tabs.create({windowId:win.id,url:start,active:true});
      await chrome.windows.update(win.id,{focused:true});
    }else{
      const window=await chrome.windows.create({url:start,type:"normal",focused:true});
      tab=window.tabs?.[0];
    }
    if(!tab?.id)throw Error("无法打开搜索页，请先打开普通 Chrome 窗口。");
    opened={id:tab.id,url};
  }
  async function readOpened(word,page,signal){
    const url=W.searchUrl(word,page);
    if(!opened||opened.url!==url)throw Error("请先用当前关键词点「打开搜索页」。");
    const current=opened;
    const results=await readList(current.id,url,signal,true);
    current.verify=false;
    return results;
  }
  async function visit(url,search,signal,work){
    const windows=await chrome.windows.getAll({windowTypes:["normal"]});
    if(!windows.length)throw Error("请先打开一个普通 Chrome 窗口。");
    signal.throwIfAborted();
    const tab=await chrome.tabs.create({windowId:windows[0].id,url,active:false});
    let foreground=false;
    try{
      if(search){
        try{return await readList(tab.id,url,signal)}
        catch(e){
          if(e.keep){foreground=true;opened={id:tab.id,url,verify:!!e.verify}}
          throw e;
        }
      }
      for(let i=0;i<50;i++){
        await sleep(400);signal.throwIfAborted();
        const t=await chrome.tabs.get(tab.id);
        if(t.active){foreground=true;throw Object.assign(Error("临时标签已切到前台，已暂停并为你保留页面。"),{pause:true})}
        if(t.status!=="complete"||!t.url)continue;
        const u=new URL(t.url);
        if(u.hostname==="weixin.sogou.com"&&u.pathname==="/link")continue;
        if(!articlePage(u))throw limited();
        const [frame]=await runOn(t.id,readWxHeader);
        const data=frame?.result;
        if(data?.limited)throw limited();
        if(data?.ready&&(data.date||i>=5)){
          signal.throwIfAborted();return await work(t.id,frame.documentId,data);
        }
        if(i>=15)break;
      }
      throw Error("未读到公开正文，可能已失效、需要验证或页面加载超时。");
    }finally{
      if(!foreground)try{
        const t=await chrome.tabs.get(tab.id);
        if(!t.active&&t.url){
          const u=new URL(t.url);
          const ourPage=search?(t.url===url||searchPage(u)&&u.searchParams.get("query")===new URL(url).searchParams.get("query")):
            W.resultLink(t.url)||articlePage(u);
          if(ourPage||t.url==="about:blank")await chrome.tabs.remove(t.id);
        }
      }catch{}
    }
  }
  async function query(word,page,signal){
    const url=W.searchUrl(word,page);
    if(await retained(url))return readOpened(word,page,signal);
    return visit(url,true,signal);
  }
  function prepare(reading,header,capture){
    if(!reading||reading.error||(!reading.rows?.length&&!reading.assets?.length))throw Error("正文为空、受限或超出插件容量。");
    const rows=reading.rows.slice();
    if(header.title&&rows[0]?.role!=="title")rows.unshift({text:header.title,role:"title",runs:[]});
    const shift=rows.length-reading.rows.length;
    const assets=(reading.assets||[]).map(a=>{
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
    let style="已保存逐段排版 · 未提取到组件模板";
    if(capture?.styles){
      try{
        const styles=safeStyles(capture.styles);
        if(Object.keys(styles).length){
          let tree=null;
          try{tree=TemplateTree.sanitize(capture.tree)}catch{/* Preserve paragraph and section styles. */}
          const sample={name:(header.account+" · "+header.title).slice(0,30),styles,tree,
            composition:safeComposition(capture.composition),color:isColor(capture.color)?capture.color:"#343d53"};
          article.layout.capture=sample;
          article.layout.options.templateMode="source";
          style=tree?"原模板组件与样式":"仅段落样式 · 缺少组件结构";
        }
      }catch{style="版式不兼容，已保留图文"}
    }
    if(reading.missed)style+=" · "+reading.missed+" 张图片未读到";
    if(capture?.missingArt||capture?.tree?.missed||capture?.tree?.omitted)style+=" · 部分装饰缺失";
    return {article,style};
  }
  async function readLayout(tabId,documentId,signal){
    const scope=documentId?{documentIds:[documentId]}:{frameIds:[0]};
    signal.throwIfAborted();
    try{
      await chrome.scripting.executeScript({target:{tabId,...scope},files:["inspect.js","capture-tree.js"]});
      const [frame]=await runOn(tabId,measurePage,[null,templateRules,"auto"],scope);
      return frame?.result;
    }catch{
      return null;
    }finally{signal.throwIfAborted()}
  }
  async function collect(item,queue,signal,allowed=true){
    const url=W.resultLink(item.url);
    if(!url)throw Error("链接不受支持");
    return visit(url,false,signal,async(tabId,documentId,header)=>{
      const source=queue.inspect(item,header);
      if(!source)return;
      if(header.account.length>128||header.title.length>512)throw Error("页面标题或账号名称异常");
      const [read]=await runOn(tabId,readProofPage,["article"],{documentIds:[documentId]});
      const capture=await readLayout(tabId,documentId,signal);
      const {article,style}=prepare(read?.result,header,capture);
      const original=await archivePage(tabId,documentId,signal,allowed);
      saveOriginal(queue,article,source,style,original);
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
      const temporary=a?.source?.temporary===true&&a.source.url==="";
      if((!url&&!temporary)||!account||!date||a.schema!=="shiban.article")throw Error("合集来源或日期格式不正确。");
      const p=ArticleIO.decode(a),v=p.theme;
      let cap=null;
      if(v?.styles&&isColor(v.color))cap={name:String(v.name||"参考模板").slice(0,30),color:v.color,
        styles:safeStyles(v.styles),composition:safeComposition(v.composition),tree:TemplateTree.sanitize(v.tree)};
      const article=ArticleIO.pack(p.doc,cap);
      job.queue.save(article,{account,date,url,...(/^gh_[A-Za-z0-9_-]+$/.test(a.source.accountId)?{accountId:a.source.accountId}:{}),...(temporary?{temporary:true}:{}),style:cap?.tree?"组件与样式":cap?"段落样式":"未提取版式"});
    }
    job.queue.notes.push("从文件载入已成功保存的文章。原始失败记录与待查范围见原文件。");
    job.done=true;return job;
  }
  return {query,openSearch,readOpened,readLayout,archivePage,historyArticle,allowImages,collect,grant,serviceKey,request,prepare,reopen,vault};
})();
