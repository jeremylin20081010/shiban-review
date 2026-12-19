"use strict";
// These two readers execute on the selected public sites in an isolated world.
function readWxSearch(root=document,href=location.href){
  const url=new URL(href);
  if(url.origin!=="https://weixin.sogou.com"||/antispider|captcha|verify/i.test(url.pathname)||
    (!url.searchParams.has("query")&&!/^\/weixin\/?$/.test(url.pathname)))return {limited:true};
  const clean=s=>String(s||"").replace(/[\u200b\ufeff]/g,"").replace(/\s+/g," ").trim();
  const text=el=>clean(el?.textContent);
  const rows=[],cards=new Set();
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
  const more=!!root.querySelector('a#sogou_next[href],a.np[href][id*="next"],a[rel="next"],a[uigs="page_next"]');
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
// Submit the article search on the site's own homepage, in a newly-created
// background tab. Never act on a verification page or a user-owned tab.
function submitWxKeyword(word,root=document,href=location.href){
  const here=new URL(href);
  if(here.origin!=="https://weixin.sogou.com"||here.pathname!=="/")return "moved";
  if(root.querySelector('form[action*="antispider"],input[name="seccode"],#seccodeImage')||
    /验证码|访问过于频繁|异常访问|安全验证/.test(root.body?.innerText?.slice(0,400)||""))return "limited";
  if(root.readyState==="loading")return "waiting";
  const input=root.querySelector('form input[name="query"]:not([type="hidden"])')||
    root.querySelector('form #query,form input[type="search"],form input[type="text"]');
  const form=input?.form;
  if(!form)return "missing";
  const target=new URL(form.getAttribute("action")||"/",here);
  if(target.protocol==="http:"&&target.hostname===here.hostname)target.protocol="https:";
  if(target.origin!==here.origin||target.username||target.password||form.method!=="get"||
    /antispider|captcha|verify|login/i.test(target.pathname)||form.querySelector('input[type="password"]'))return "missing";
  const button=form.querySelector('[uigs="search_article"],input.swz,button.swz,input[value="搜文章"]')||
    [...form.querySelectorAll('input[type="submit"],button')].find(el=>/^(搜文章|微信搜索|搜索)$/.test((el.value||el.textContent||"").trim()));
  if(!button&&input.name!=="query"&&form.querySelector('input[name="type"]')?.value!=="2")return "missing";
  if(button?.hasAttribute("formaction")||button?.hasAttribute("formmethod"))return "missing";
  if(form.getAttribute("action")?.startsWith("http:"))form.action=target.href;
  form.target="_self";
  input.value=word;
  input.dispatchEvent(new Event("input",{bubbles:true}));
  if(button){button.removeAttribute("formtarget");button.click()}
  else form.requestSubmit(form.querySelector('input[type=submit]:not([formaction]):not([formmethod]),button[type=submit]:not([formaction]):not([formmethod])')||undefined);
  return "sent";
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
  const home="https://weixin.sogou.com/";
  function searchPage(u){
    return u.origin==="https://weixin.sogou.com"&&u.searchParams.has("query")&&!/captcha|antispider|verify|login/i.test(u.pathname);
  }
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
    let last,stable=0,observed=false,submitted=false;
    for(let i=0;i<(manual?6:32);i++){
      signal.throwIfAborted();
      if(i||!manual)await sleep(400);
      signal.throwIfAborted();
      let tab;
      try{tab=await chrome.tabs.get(tabId)}catch{throw Error("搜索页已关闭，请重新打开。")}
      if(!manual&&tab.active)throw Object.assign(Error("搜索页已切到前台，已保留。请在结果显示后点「读取此页」。"),{pause:true,keep:true});
      if(!tab.url||tab.url==="about:blank")continue;
      const u=new URL(tab.url);
      if(u.origin+"/"===home&&u.pathname==="/"&&!u.searchParams.has("query")){
        if(manual)throw Error("请先在搜狗微信输入相同关键词，点击「搜文章」，看到结果后再读取。");
        if(submitted)continue;
        let state;
        try{
          const [frame]=await runOn(tab.id,submitWxKeyword,[expected.get("query")]);
          state=frame?.result;
        }catch{if(tab.status==="loading")continue;throw Error("无法使用搜狗微信搜索框，请打开搜索页手动搜索。")}
        if(state==="limited")throw limited();
        if(state==="sent"||state==="moved"){submitted=true;continue}
        if(state==="waiting"&&i<8)continue;
        // A different homepage design may have no usable form. Preserve
        // direct article search for that case, never on a verification page.
        const current=await chrome.tabs.get(tabId);
        signal.throwIfAborted();
        if(current.active||current.url!==tab.url)continue;
        if(state==="missing"||state==="waiting"){
          submitted=true;
          await chrome.tabs.update(tabId,{url});
          continue;
        }
        throw Error("未加载搜狗微信搜索框，请打开搜索页手动搜索。");
      }
      if(!searchPage(u)){
        if(u.origin==="https://weixin.sogou.com"&&/captcha|antispider|verify/.test(u.pathname))throw limited();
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
      if(data.limited)throw limited();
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
  async function openSearch(word,page){
    const url=W.searchUrl(word,page);
    const start=Number(page)===1?home:url;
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
    return readList(opened.id,url,signal,true);
  }
  async function visit(url,search,signal,work){
    const windows=await chrome.windows.getAll({windowTypes:["normal"]});
    if(!windows.length)throw Error("请先打开一个普通 Chrome 窗口。");
    signal.throwIfAborted();
    const start=search&&!new URL(url).searchParams.has("page")?home:url;
    const tab=await chrome.tabs.create({windowId:windows[0].id,url:start,active:false});
    let foreground=false;
    try{
      if(search){
        try{return await readList(tab.id,url,signal)}
        catch(e){
          if(e.keep){foreground=true;opened={id:tab.id,url}}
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
          const ourPage=search?(t.url===start||searchPage(u)&&u.searchParams.get("query")===new URL(url).searchParams.get("query")):
            W.resultLink(t.url)||articlePage(u);
          if(ourPage||t.url==="about:blank")await chrome.tabs.remove(t.id);
        }
      }catch{}
    }
  }
  async function query(word,page,signal){
    return visit(W.searchUrl(word,page),true,signal);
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
  return {query,openSearch,readOpened,collect,grant,serviceKey,request,prepare,reopen,vault};
})();
