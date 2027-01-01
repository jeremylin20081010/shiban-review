"use strict";
// Explicit import from a user-selected page is independent of batch reading.
function readWxBody(){
      if(location.hostname!=="mp.weixin.qq.com")return "";
      const body=document.getElementById("js_content");
      if(!body)return "";
      const copy=body.cloneNode(true);

      for(const el of [copy,...copy.querySelectorAll("*")]){
        for(const a of [...el.attributes]){
          if(/^on|^srcdoc$/i.test(a.name))el.removeAttribute(a.name);
          else if(/[?&](token|access_token|auth|api_key|apikey|key|pass_ticket|uin|sessionid|cookie)=/i.test(a.value))
            el.setAttribute(a.name,a.value.replace(/([?&](?:token|access_token|auth|api_key|apikey|key|pass_ticket|uin|sessionid|cookie)=)[^&"'\s)]+/gi,"$1"));
        }
      }

      const originals=[body,...body.querySelectorAll("*")],copies=[copy,...copy.querySelectorAll("*")];
      const styles=new WeakMap(),appearance=[];
      const textProps=["font-size","font-family","font-weight","font-style","letter-spacing","color","text-align","text-indent","line-height","text-decoration-line"];
      const boxProps=["margin-top","margin-bottom","padding-top","padding-bottom","padding-left","padding-right","border-radius",
        "border-top","border-bottom","border-left","border-right","background-color","background-size","background-repeat","background-position","background-image"];
      let budget=512000;
      for(let i=0;i<originals.length&&i<6000&&budget>0;i++){
        const el=originals[i];
        if(i&&!el.hasAttribute("class")&&!el.hasAttribute("id"))continue;
        const style=getComputedStyle(el),parent=i?getComputedStyle(el.parentElement):null;
        const pairs=[];
        for(const prop of textProps.concat(boxProps)){
          if(el.style?.getPropertyValue(prop))continue;
          const v=style.getPropertyValue(prop);
          if(!v||v.length>1024||/[;{}<>\\@]|(?:token|ticket|sessionid|cookie|auth|uin|key)=/i.test(v))continue;
          if(textProps.includes(prop)){
            if(parent&&parent.getPropertyValue(prop)===v)continue;
          }else{
            if(/^(0px|none|auto|repeat|0% 0%|rgba\(0, 0, 0, 0\))$|^0px none /.test(v))continue;
            if(prop.startsWith("background-")&&prop!=="background-color"&&style.backgroundImage==="none")continue;
          }
          pairs.push([prop,v]);
        }
        const size=JSON.stringify(pairs).length;
        if(pairs.length&&size<=budget){styles.set(copies[i],pairs);budget-=size}
      }
      for(const node of copy.querySelectorAll("script,form,input,noscript"))node.remove();
      [copy,...copy.querySelectorAll("*")].forEach((node,i)=>{
        const pairs=styles.get(node);
        if(pairs)appearance.push([i,pairs]);
      });
      return {html:copy.outerHTML,appearance};
}
const WxBrowser=(()=>{
  const W=WxLibrary;
  const limited=()=>WxRead.pause("原文要求验证或访问受限，已暂停，请在浏览器自行核对后继续。");
  async function allowImages(){
    return typeof chrome!=="undefined"&&chrome.permissions?.request?chrome.permissions.request({origins:WxArchive.hosts}):false;
  }
  function saveOriginal(queue,article,source,style,original){
    article.original=original;
    const missing=original.images.filter(i=>!i.dataUrl).length;
    if(missing)queue.notes.push(article.title+" · "+missing+" 张图片只保留了地址。");
    queue.save(article,{...source,style});
  }
  async function archivePage(tabId,documentId,signal,allowed){
    const scope=documentId?{documentIds:[documentId]}:{frameIds:[0]};
    const [frame]=await runOn(tabId,readWxBody,[],scope);
    const data=frame?.result;
    return WxArchive.capture(data?.html||"",signal,allowed,data?.appearance);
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
  // Read public permalinks without opening browser windows or sending cookies.
  async function publicHtml(value,signal){
    const link=W.link(value);
    if(!link)throw Error("请粘贴公众号的一篇公开原文链接。");
    signal.throwIfAborted();
    let res;
    try{
      res=await fetch(link,{credentials:"omit",redirect:"error",referrerPolicy:"no-referrer",
        signal:AbortSignal.any([signal,AbortSignal.timeout(20000)])});
    }catch{signal.throwIfAborted();throw Error("公开原文暂时无法读取")}
    if([401,403,429].includes(res.status))throw limited();
    if(!res.ok||Number(res.headers.get("content-length"))>12000000)throw Error("原文不可用或过大");
    const raw=await res.text();
    if(raw.length>12000000)throw Error("原文过大");
    return raw;
  }
  function publisher(biz){
    try{
      const n=atob(biz);
      if(/^[1-9]\d{0,19}$/.test(n)&&btoa(n).replace(/=+$/,"")===biz.replace(/=+$/,""))return "MP_WXS_"+n;
    }catch{}
    return "";
  }
  // WeRead also serves photo posts without #js_content. Read literal data
  // only. Never run the provider's scripts or insert the description as HTML.
  function mediaBody(doc){
    const script=[...doc.querySelectorAll("script")].map(e=>e.textContent).join("\n");
    const literal=raw=>raw.replace(/\\(?:u([0-9a-f]{4})|x([0-9a-f]{2})|([\\/"'nrt]))/gi,
      (_,u,x,c)=>c?({n:"\n",r:"\r",t:"\t"}[c]||c):String.fromCharCode(parseInt(u||x,16)))
      .replace(/&(?:amp|quot|lt|gt|#39);/g,m=>({"&amp;":"&","&quot;":'"',"&lt;":"<","&gt;":">","&#39;":"'"}[m]));
    const field=pattern=>{
      const m=pattern.exec(script);
      return m?literal(m[1]??m[2]??"").trim():"";
    };
    const title=field(/\bwindow\.(?:msg_title|title)\s*=\s*(?:window\.title\s*=\s*)?(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)')/);
    const video=script.match(/\bvideo_page_info\s*:\s*\{([^{}]{0,30000})\}/)?.[1];
    if(video&&/\bis_mp_video\s*:\s*['"]?1\b/.test(video)&&/\bvideo_id\s*:\s*["']wxv_\d+['"]/.test(video))
      throw Object.assign(Error("视频消息，未下载视频正文"),{kind:"video"});
    if(!/\bwindow\.appmsg_type\s*=\s*['"]?9\b/.test(script))return;
    const caption=field(/\bwindow\.desc\s*=\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)')/);
    const start=/(?:^|[,{ \r\n\t])["']?picture_page_info_list["']?\s*:\s*\[/m.exec(script);
    if(!start)return;
    const links=new Set();
    let depth=1,quote="",end=false;
    const from=start.index+start[0].length;
    for(let i=from;i<script.length&&i-from<2000000;i++){
      const c=script[i];
      if(quote){if(c==="\\")i++;else if(c===quote)quote="";continue}
      if(c==="'"||c==='"'){quote=c;continue}
      if(c==="[")depth++;
      if(c==="]"&&!--depth){
        const body=script.slice(from,i);
        for(const m of body.matchAll(/(?:^|[,{ \t\n\r])["']?cdn_url["']?\s*:\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)')/g)){
          const src=WxArchive.address(literal(m[1]??m[2]));
          if(!src||new URL(src).origin!=="https://mmbiz.qpic.cn"||links.size>=1000)return;
          links.add(src);
        }
        end=true;break;
      }
    }
    if(!end||!links.size)return;
    const root=document.createElement("section");
    for(const line of caption.split(/\r?\n/)){
      if(!line)continue;
      const p=document.createElement("p");p.textContent=line;root.append(p);
    }
    for(const url of links){
      const img=document.createElement("img");
      img.setAttribute("data-src",url);img.style.width="100%";root.append(img);
    }
    root.id="js_content";doc.append(root);
    return {root,title};
  }
  function hasBody(root){
    if(!root)return false;
    if(root.querySelector('img[src],img[data-src],img[data-original],mp-common-image,svg path,svg rect,svg circle,svg ellipse,svg polygon,svg polyline,svg line,svg image,svg text'))return true;
    if([root,...root.querySelectorAll('[style],[data-bgsrc],[data-background-image]')].some(e=>
       /url\(/i.test(e.style?.backgroundImage)||e.hasAttribute("data-bgsrc")||e.hasAttribute("data-background-image")))return true;
    const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
    for(let n=walker.nextNode();n;n=walker.nextNode()){
      if(n.data.replace(/[\s\u200b\u2060\ufeff]/g,"")&&!n.parentElement?.closest("script,style,noscript,template,form,button"))return true;
    }
    return false;
  }
  function parsePost(raw){
    const tpl=document.createElement("template");
    tpl.innerHTML=raw;
    const doc=tpl.content;
    let root=doc.querySelector("#js_content")||doc.querySelector(".rich_media_content"),media;
    if(!hasBody(root)){
      if(/环境异常|验证后|操作频繁|访问过于频繁|安全验证|权限查看|扫码登录|请完成验证/.test(raw))throw limited();
      media=mediaBody(doc);
      if(!media)throw Object.assign(Error("没有可识别的图文正文"),{kind:"missing"});
      root=media.root;
    }
    const outside=selector=>[...doc.querySelectorAll(selector)].filter(el=>!root.contains(el));
    const value=selector=>outside(selector)[0]?.textContent?.trim()||"";
    const field=name=>outside('meta[property="'+name+'"]')[0]?.getAttribute("content")?.trim()||"";
    const title=value("#activity-name")||value(".rich_media_title")||field("og:title")||media?.title||"";
    const account=value("#js_name")||value(".rich_media_meta_nickname")||field("article:author");
    const addresses=outside('meta[property="og:url"],link[rel="canonical"]')
      .map(node=>W.link(node.getAttribute("content")||node.getAttribute("href"))).filter(Boolean);
    const canonical=addresses.filter(url=>url.includes("?"));
    if(new Set(canonical.map(W.identity)).size>1)throw Error("原文标识冲突");
    const url=canonical[0]||addresses[0]||"";
    const scripts=outside("script").map(s=>s.textContent).join("\n");
    const encoded=scripts.match(/(?:^|[\s;])(?:window\.)?(?:biz|__biz)\s*=\s*["']([a-zA-Z0-9+/=]+)["']/m)?.[1]||"";
    const date=W.day(value("#publish_time"))||W.day(field("article:published_time"))||
      W.day(scripts.match(/(?:^|[\s;])(?:window\.)?(?:ct|publish_time|create_time)\s*=\s*["']?(\d{10})\b/m)?.[1]);
    const biz=canonical.length?new URL(url).searchParams.get("__biz"):encoded;
    const id=publisher(biz);
    if(canonical.length&&!id)throw Error("原文公众号标识无效");
    if(id&&encoded&&publisher(encoded)&&id!==publisher(encoded))throw Error("原文公众号标识冲突");
    return {root,doc,account,id,title,date,url};
  }
  async function identify(value,signal){
    const url=W.link(value.trim()),post=parsePost(await publicHtml(url,signal));
    const expected=url.includes("?")?publisher(new URL(url).searchParams.get("__biz")):"";
    if(!post.id||expected&&post.id!==expected||!post.account||post.account.length>128)
      throw Error("未确认公众号名称和标识。请换一篇该号原文或从微信读书书架选择。");
    return {id:post.id,name:post.account,label:"原文识别 · 仅查微信读书可见目录"};
  }
  // Only copy static declarations from matching selectors into the existing
  // bounded appearance table. Never attach a publisher stylesheet to the UI.
  function classStyles(doc,root){
    const sheet=new CSSStyleSheet(),nodes=[root,...root.querySelectorAll("*")].slice(0,6000);
    const ids=new Map(nodes.map((n,i)=>[n,i])),table=new Map();
    let budget=500000,selectors=0,pairs=0;
    for(const tag of doc.querySelectorAll("style")){
      if(!tag.textContent||tag.textContent.length>budget)continue;
      budget-=tag.textContent.length;
      try{sheet.replaceSync(tag.textContent)}catch{continue}
      for(const rule of sheet.cssRules){
        if(!rule.selectorText||!rule.style)continue;
        for(const s of rule.selectorText.split(",")){
          if(++selectors>1400||pairs>18000)break;
          const selector=s.trim();
          if(!/^[a-zA-Z0-9_.# >-]{1,120}$/.test(selector)||!/[.#]/.test(selector))continue;
          let matches;
          try{matches=doc.querySelectorAll(selector)}catch{continue}
          const weight=(selector.match(/#/g)||[]).length*100+(selector.match(/\./g)||[]).length*10+selector.split(/\s+/).length;
          for(const e of matches){
            if(!ids.has(e)||pairs>18000)continue;
            const row=table.get(ids.get(e))||new Map();
            for(const key of rule.style){
              if(++pairs>18000)break;
              const priority=weight+(rule.style.getPropertyPriority(key)?1000:0);
              const val=rule.style.getPropertyValue(key);
              if(row.size>=40||row.get(key)?.priority>priority||/[\s?&](?:token|sessionid|auth|uin|key|pass_ticket)=/i.test(val))continue;
              row.set(key,{priority,val});
            }
            if(row.size)table.set(ids.get(e),row);
          }
        }
      }
    }
    return [...table].map(([i,row])=>[i,[...row].map(([key,{val}])=>[key,val])]);
  }
  function clean(post){
    const {root,doc}=post;
    for(const node of root.querySelectorAll("script,noscript,form,input,iframe,embed,object,link,meta,template,base,button"))node.remove();
    if(root.querySelectorAll("*").length>40000)throw Error("正文结构过大");
    const styles=classStyles(doc,root);
    for(const tag of root.querySelectorAll("style"))tag.textContent="";
    for(const node of [root,...root.querySelectorAll("*")]){
      for(const a of [...node.attributes]){
        if(/^on|^srcdoc$|^srcset$|^nonce$|^data-(?:token|uin|session|cookie|auth)|^autofocus$/i.test(a.name)||
          /^(?:javascript|vbscript|data:text\/html)\s*:/i.test(a.value.trim()))node.removeAttribute(a.name);
        else{
          const clean=a.value.replace(/([?&](?:token|access_token|auth|api_key|apikey|key|pass_ticket|uin|sessionid|cookie|signature|ticket|wxtoken|exportkey|chksm|scene|from|share_token|openid|wx_header|sharer_shareinfo)=)[^&"'\s)]+/gi,"$1");
          if(clean!==a.value)node.setAttribute(a.name,clean);
        }
      }
    }
    if(!hasBody(root))throw Object.assign(Error("没有可归档的正文或图片"),{kind:"missing"});
    root.id="js_content";
    root.style.removeProperty("visibility");root.style.removeProperty("opacity");
    if(root.style.display==="none")root.style.removeProperty("display");
    return {html:root.outerHTML,styles:styles.filter(([i])=>i!==0).concat(styles.filter(([i])=>i===0)
      .map(([i,pairs])=>[i,pairs.filter(([prop])=>!["opacity","visibility","display"].includes(prop))]))};
  }
  async function archive(item,queue,signal,allowed,post,reader){
    const {id,title,date,account,url}=post;
    const linked=item.url&&W.link(item.url);
    if(item.rid){
      if(id&&id!==item.accountId)throw Error("原文公众号标识与所选账号不符");
      if(!title||W.normalize(title)!==W.normalize(item.title))throw Error("原文标题与目录不符");
      if(date&&date!==item.date)throw Error("原文日期与目录不符");
      if(account&&W.normalize(account)!==W.normalize(item.account))throw Error("原文署名与所选账号不符");
      if(!id&&!account&&!reader)throw Error("无法核对原文所属公众号");
      if(url&&!url.includes("?")&&linked&&url!==linked)throw Error("原文短链接与目录不符");
    }
    const address=url||linked||"";
    const meta={url:address,account:account||(item.rid?item.account:""),date:date||(item.rid?item.date:""),title,ready:true,
      ...(item.rid?{rid:item.rid,accountId:item.accountId}:{})};
    const source=queue.inspect(item,meta);
    if(!source)return;
    if(!title||title.length>512||meta.account.length>128)throw Error("原文标题或署名缺失");
    const body=clean(post);
    const original=await WxArchive.capture(body.html,signal,allowed,body.styles);
    signal.throwIfAborted();
    let prepared;
    try{
      const local=await WxArchive.measure(original);
      prepared=prepare(local.reading,meta,local.layout);
    }catch{
      const article=ShibanArticle.fromHtml(body.html,title);
      if(!article.blocks.length&&original.images.length){
        for(const im of original.images)article.blocks.push({type:"image",src:im.src,alt:""});
      }
      article.author=source.account;
      article.layout={theme:"auto",options:{}};
      prepared={article,style:article.blocks.length?"原文已保存 · 仅基础图文可编辑":"仅原文版 · 无可编辑正文"};
    }
    signal.throwIfAborted();
    const {article,style}=prepared;
    // Refer to the same embedded asset once in original.images.
    const refs=new Map(original.images.filter(x=>x.dataUrl).map(x=>[x.dataUrl,x.src]));
    for(const block of article.blocks)if(block.type==="image"&&refs.has(block.src))block.src=refs.get(block.src);
    article.original=original;
    ArticleIO.decode(article);
    if(!article.layout?.capture?.tree||/部分装饰缺失/.test(style))queue.notes.push(title+" · "+style);
    if(!source.url)queue.notes.push(title+" · 仅有读书正文，未提供可复用原文链接。");
    if(item.rid&&!date)queue.notes.push(title+" · 发布日期采用微信读书目录。");
    saveOriginal(queue,article,source,style,original);
  }
  async function collect(item,queue,signal,allowed=true,client){
    let post,reader=false;
    if(item.rid){
      try{
        post=parsePost(await client.body(item.rid));
        reader=true;
      }catch(e){
        if(e.pause||signal.aborted||!item.url||e.kind!=="missing")throw e;
      }
    }
    if(!post)post=parsePost(await publicHtml(item.url,signal));
    signal.throwIfAborted();
    await archive(item,queue,signal,allowed,post,reader);
  }
  // Serialize each post once. Splitting operates on UTF-8 Blob sizes, never
  // cuts an article and keeps every part independently importable.
  function collectionFiles(job,limit=ArticleIO.limit){
    const report=W.report(job),files=[];
    const items=[...job.queue.results].sort((a,b)=>b.source.date.localeCompare(a.source.date));
    if(!items.length)throw Error("请先读取微信原文。");
    const wrap=(chunks,info)=>new Blob(['{"schema":"shiban.collection","version":1,"report":',JSON.stringify(info),',"articles":[',...chunks,']}'],{type:"application/json;charset=utf-8"});
    const whole=wrap([],report).size;
    const meta={period:report.period,total:items.length,batchId:crypto.randomUUID(),failed:report.errors.length};
    const reserve=wrap([],{...meta,part:items.length,success:items.length}).size;
    let bytes=0,parts=[];
    function flush(){
      files.push(wrap(parts,{...meta,part:files.length+1,success:(parts.length+1)/2}));
      parts=[];bytes=0;
    }
    for(const article of items){
      const blob=new Blob([JSON.stringify(article)]);
      if(blob.size+reserve>ArticleIO.maxFile)throw Error("单篇超过 288 MB，请先分开处理大图。");
      if(bytes+1+blob.size+reserve>limit&&parts.length)flush();
      if(parts.length){parts.push(",");bytes++}
      parts.push(blob);bytes+=blob.size;
    }
    const separate=files.length>0||whole+bytes>limit;
    if(!separate)files.push(wrap(parts,report));
    else{
      flush();
      report.batchId=meta.batchId;
      report.parts=files.length;
    }
    return {files,report,separate};
  }
  function volumeText(report,count){
    const total=Number.isSafeInteger(report?.total)?report.total:count;
    const part=Number.isSafeInteger(report?.part)?"第 "+report.part+" 卷 · ":"";
    const failed=report?.errors?.length||report?.failed;
    return part+"已载入 "+count+" / "+total+" 篇"+(Number.isSafeInteger(failed)&&failed?" · 另有 "+failed+" 篇未归档":"")+
      (total>count?"。可同时选择所有 collection 分卷查看整批。":"");
  }
  // Keep only an index and one parsed part in memory. Old exports have no
  // batch UUID, so also check period, numbering, totals and article identities.
  async function openVolumes(files,signal,progress=()=>{}){
    const entries=[],volumes=new Map(),seen=new Set();
    let batch,report,active,loaded;
    async function parse(file){
      if(file.size>ArticleIO.maxFile)throw Error("单个文件超过 288 MB。");
      const raw=await file.text();
      signal.throwIfAborted();
      return ShibanArticle.parseJSON(raw);
    }
    if(!files.length||files.length>1000)throw Error("请一次选择 1 至 1000 份分卷。");
    for(const [i,file] of files.entries()){
      signal.throwIfAborted();progress(i+1,files.length);
      const data=await parse(file);
      if(/^report\.json$/i.test(file.name)&&!data?.schema){
        if(report||!Number.isSafeInteger(data?.success)||!data?.period)throw Error("总报告无效或重复。");
        report=data;continue;
      }
      const meta=data?.report,part=meta?.part,rows=data?.articles;
      if(data?.schema!=="shiban.collection"||data.version!==1||!Array.isArray(rows)||!rows.length||
         !Number.isSafeInteger(part)||part<1||!Number.isSafeInteger(meta.total)||meta.total<part||
         meta.success!==rows.length||!meta.period?.start||!meta.period?.end)
        throw Error("请同时选择同一批导出的 collection-*.json 分卷，可附带 report.json。");
      W.range(meta.period.start,meta.period.end);
      batch??=meta;
      if(meta.period.start!==batch.period.start||meta.period.end!==batch.period.end||
         meta.total!==batch.total||meta.batchId!==batch.batchId)throw Error("分卷来自不同批次，请重新选择。");
      if(volumes.has(part))throw Error("重复选择了第 "+part+" 卷。");
      volumes.set(part,file);
      for(const [pos,a] of rows.entries()){
        if(a?.schema!=="shiban.article"||a.version!==1||!Array.isArray(a.blocks)||typeof a.title!=="string"||
           a.title.length>512||!W.within(W.day(a.source?.date),meta.period))throw Error("第 "+part+" 卷中有无效的文章或日期。");
        const url=W.link(a.source.url);
        if(url){
          const key=W.identity(url);
          if(seen.has(key))throw Error("分卷包含重复原文，请确认所选文件来自同一批。");
          seen.add(key);
        }
        entries.push({part,pos,title:a.title,date:a.source.date});
        if(entries.length>batch.total||entries.length>50000)throw Error("篇数与分卷总数不符或文章过多。");
      }
    }
    if(!batch)throw Error("report.json 只有统计，请选择 collection 分卷。");
    if(report&&(report.success!==batch.total||report.batchId!==batch.batchId||
       report.period.start!==batch.period.start||report.period.end!==batch.period.end))throw Error("报告和分卷不属于同一批。");
    entries.sort((a,b)=>a.part-b.part||a.pos-b.pos);
    if(entries.length===batch.total&&entries.at(-1).part!==volumes.size)throw Error("分卷编号不连续，请核对文件。");
    const label=volumes.size+" 卷 · "+volumeText({total:batch.total,failed:report?.errors?.length??batch.failed},entries.length);
    async function read(index,abort){
      const row=entries[index];
      if(!row)throw Error("未找到所选文章。");
      abort.throwIfAborted();
      if(active!==row.part){
        active=loaded=null;
        const raw=await volumes.get(row.part).text();
        abort.throwIfAborted();
        loaded=ShibanArticle.parseJSON(raw).articles;active=row.part;
      }
      const value=loaded?.[row.pos];
      if(!value||value.title!==row.title||value.source?.date!==row.date)throw Error("文件内容已变化，请重新选择分卷。");
      return value;
    }
    return {entries,label,read};
  }
  function reopen(raw){
    const value=ShibanArticle.parseJSON(raw);
    if(value?.schema!=="shiban.collection"||value.version!==1||!Array.isArray(value.articles)||!value.articles.length)
      throw Error("请选择由「合集 JSON」生成的文件。单篇文章请用「读取推文与 JSON」。");
    const period=value.report?.period;
    const job=WxLibrary.batch(W.range(period?.start,period?.end),[],[]);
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
    job.volume=volumeText(value.report,value.articles.length);
    job.queue.notes.push(job.volume+"。原始失败记录与待查范围见原文件。");
    job.done=true;return job;
  }
  return {identify,readLayout,archivePage,allowImages,collect,prepare,reopen,collectionFiles,volumeText,openVolumes};
})();
