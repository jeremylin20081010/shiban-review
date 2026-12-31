"use strict";
// Original markup is evidence, never executable editor content. Only use inert
// templates for parsing. Rebuild a small static DOM for measurement and preview.
const WxArchive=(()=>{
  const MB=1024*1024;
  const hosts=["https://*.qpic.cn/*","https://*.qlogo.cn/*"];
  const cdn=u=>/(^|\.)(qpic\.cn|qlogo\.cn|xiumi\.us)$/.test(u.hostname)&&!u.port;
  function address(raw){
    if(!raw||typeof raw!=="string"||raw.length>8192)return "";
    try{
      const u=new URL(raw,"https://mp.weixin.qq.com/");
      if(!/^https?:$/.test(u.protocol)||u.username||u.password)return "";
      if(cdn(u))u.protocol="https:";
      for(const k of [...u.searchParams.keys()]){
        if(/^(token|access_token|auth|api_key|apikey|key|pass_ticket|uin|sessionid|cookie)$/i.test(k))u.searchParams.delete(k);
      }
      u.hash="";
      return u.href;
    }catch{return ""}
  }
  function parse(html){
    if(typeof html!=="string"||!html.trim()||html.length>8*MB)throw Error("缺少原文或正文过大");
    const t=document.createElement("template");
    t.innerHTML=html;
    const root=t.content.querySelector("#js_content")||t.content;
    if(root.querySelectorAll("*").length>40000)throw Error("正文结构过大");
    return root;
  }
  // Inspect only explicit public article references inside the archived
  // body. The title must also match a dated card before any URL is followed.
  function articleLinks(html){
    const root=parse(html),rows=[];
    for(const el of root.querySelectorAll("a[href],a[data-href],a[data-url],mp-common-article[data-url],mp-common-article[data-href]")){
      if(rows.length>=150)break;
      const title=(el.getAttribute("data-title")||el.getAttribute("title")||el.textContent||
        el.querySelector("img")?.getAttribute("alt")||"").replace(/\s+/g," ").trim();
      if(!title||title.length>512||/https?:\/\//i.test(title))continue;
      const urls=new Set();
      for(const field of ["href","data-url","data-href"]){
        const value=el.getAttribute(field);
        if(!value)continue;
        const url=WxLibrary.link(address(value));
        if(url)urls.add(url);
      }
      if(urls.size===1)rows.push({title,url:[...urls][0]});
    }
    return rows;
  }
  const imageRef=e=>e.getAttribute("data-src")||e.getAttribute("data-original")||e.getAttribute("src")||e.getAttribute("href")||e.getAttribute("xlink:href");
  const cssURL=/url\(\s*(?:"([^"]+)"|'([^']+)'|([^)'"]+))\s*\)/gi;
  function references(root){
    const refs=new Set();
    function add(ref){
      if(!ref||/^(?:#|data:)/i.test(ref))return;
      const src=address(ref);
      if(src)refs.add(src);
    }
    function css(value){
      for(const m of (value||"").matchAll(cssURL))add(m[1]||m[2]||m[3]);
    }
    for(const e of [root,...root.querySelectorAll("*")]){
      if(!e.getAttribute)continue;
      if(e.matches("img,image,source,mp-common-image,mp-common-latex"))add(imageRef(e));
      for(const k of ["poster","background","data-bgsrc","data-background","data-background-image"]){
        const v=e.getAttribute(k);
        if(v&&/^url\(/i.test(v))css(v);else add(v);
      }
      css(e.getAttribute("style"));
      if(e.localName==="style")css(e.textContent);
    }
    if(refs.size>1000)throw Error("原图数量过多");
    return [...refs];
  }
  async function download(src,signal,remaining){
    const res=await fetch(src,{credentials:"omit",redirect:"error",referrerPolicy:"no-referrer",
      signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])});
    const mime=res.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
    if(!res.ok||!/^image\/(jpeg|png|gif|webp|bmp|avif)$/.test(mime)||+res.headers.get("content-length")>remaining)throw Error();
    const parts=[],reader=res.body.getReader();
    let bytes=0;
    for(;;){
      const {done,value}=await reader.read();if(done)break;
      if((bytes+=value.byteLength)>remaining){await reader.cancel();throw Error()}
      parts.push(value);
    }
    if(!bytes)throw Error();
    // Keep chunks aligned to groups of three bytes. This preserves animated
    // formats and avoids a second asynchronous Blob read for every image.
    const raw=new Uint8Array(bytes);
    let offset=0;
    for(const part of parts){raw.set(part,offset);offset+=part.length}
    let dataUrl="data:"+mime+";base64,";
    for(let i=0;i<raw.length;i+=24576)dataUrl+=btoa(String.fromCharCode(...raw.subarray(i,i+24576)));
    return {dataUrl,bytes};
  }
  // Class-dependent declarations are stored as data, not a stylesheet.
  // Only static properties are eligible. Remote images still pass through
  // the same CDN allowlist, byte limits and offline asset map as inline CSS.
  function appearanceData(value){
    if(value===undefined)return [];
    if(!Array.isArray(value)||value.length>6000)throw Error("排版数据超出容量");
    const result=[];
    let budget=640000;
    for(const row of value){
      if(!Array.isArray(row)||!Number.isInteger(row[0])||row[0]<0||row[0]>40000||!Array.isArray(row[1])||row[1].length>40)continue;
      const pairs=[];
      for(const pair of row[1]){
        if(!Array.isArray(pair)||pair.length!==2)continue;
        const [prop,v]=pair;
        if(typeof prop!=="string"||typeof v!=="string"||prop.length>40||v.length>1024||
          (!permitted.test(prop)&&prop!=="background-image")||/[;{}<>\\@]|var\(|attr\(|paint\(|element\(|image-set\(/i.test(v))continue;
        if(/url\(/i.test(v)){
          const uri=/^url\(["']?([^"'()]+)["']?\)$/i.exec(v)?.[1];
          const src=uri&&address(uri);
          if(prop!=="background-image"||!src||!cdn(new URL(src)))continue;
          pairs.push([prop,'url("'+src+'")']);
        }else pairs.push(pair);
        if((budget-=prop.length+v.length+8)<0)throw Error("排版数据超出容量");
      }
      if(pairs.length)result.push([row[0],pairs]);
    }
    return result;
  }
  function applyAppearance(root,appearance){
    if(!appearance.length)return;
    const nodes=[root,...root.querySelectorAll("*")];
    for(const [index,pairs] of appearance){
      const el=nodes[index];
      if(!el?.style)continue;
      for(const [prop,v] of pairs)if(!el.style.getPropertyValue(prop))el.style.setProperty(prop,v);
    }
  }
  async function capture(html,signal,allowed=true,computed){
    const root=parse(html),images=[],appearance=appearanceData(computed);
    applyAppearance(root,appearance);
    let remaining=48*MB;
    for(const src of references(root)){
      signal.throwIfAborted();
      const entry={src};
      if(!cdn(new URL(src)))entry.reason="非微信图床";
      else if(!allowed)entry.reason="未授权图床";
      else if(!remaining)entry.reason="超出容量";
      else{
        try{
          const image=await download(src,signal,Math.min(remaining,16*MB));
          remaining-=image.bytes;entry.dataUrl=image.dataUrl;
        }catch{signal.throwIfAborted();entry.reason="读取失败或图片过大"}
      }
      images.push(entry);
    }
    signal.throwIfAborted();
    return {html,images,...(appearance.length?{appearance}:{})};
  }
  function validate(input){
    if(!input)return;
    if(typeof input.html!=="string"||!input.html.trim()||input.html.length>8*MB||
      !Array.isArray(input.images)||input.images.length>1000)throw Error("原文存档格式或大小错误。");
    const images=input.images.map(im=>{
      const src=address(im?.src);
      if(!src)throw Error("原图地址无效。");
      if(!im.dataUrl)return {src,reason:String(im.reason||"未内嵌").slice(0,40)};
      if(!/^data:image\//.test(im.dataUrl)||!ShibanArticle.imageSrc(im.dataUrl))throw Error("原图数据无效。");
      return {src,dataUrl:im.dataUrl};
    });
    const appearance=appearanceData(input.appearance);
    return {html:input.html,images,...(appearance.length?{appearance}:{})};
  }
  const map=original=>new Map(original.images.filter(i=>i.dataUrl).map(i=>[i.src,i.dataUrl]));
  function summary(original){
    const missing=original.images.filter(x=>!x.dataUrl).length;
    return "原文 HTML · 已内嵌 "+(original.images.length-missing)+"/"+original.images.length+" 张外部图片"+(missing?"（其余仅保留地址）":"");
  }
  // No source attributes, links, scripts or untrusted stylesheets are mounted.
  // Bound the static reconstruction to a shadow root and use only local bitmaps.
  const tags=new Set("section article div p h1 h2 h3 h4 h5 h6 span strong b i em s del ins mark u sub sup small font label br hr blockquote pre code ol ul li figure figcaption table thead tbody tr td th img center".split(" "));
  const svgTags=new Set("svg g path rect circle ellipse line polyline polygon defs linearGradient radialGradient stop text tspan image".split(" "));
  const permitted=/^(?:background(?:-color|-size|-position(?:-x|-y)?|-repeat)?|padding(?:-\w+)?|margin(?:-\w+)?|border(?:-[a-z-]+)?|box-(?:shadow|sizing)|font(?:-[a-z-]+)?|text-decoration-line|color|display|flex(?:-[a-z-]+)?|justify-content|align-(?:items|self)|gap|letter-spacing|line-height|text-(?:align|indent|decoration|shadow)|white-space|vertical-align|writing-mode|(?:max-|min-)?(?:width|height)|opacity|overflow(?:-[xy])?|word-break|transform|transform-origin|object-fit|aspect-ratio)$/;
  function build(original,host){
    const source=parse(original.html),assets=map(original);
    applyAppearance(source,appearanceData(original.appearance));
    const root=document.createElement("article");
    const shadow=host.attachShadow({mode:"closed"});
    const localIds=new Map();
    const localId=name=>{if(!localIds.has(name))localIds.set(name,"paint"+localIds.size);return localIds.get(name)};
    root.style.cssText="all:initial;display:block;overflow-wrap:anywhere;font:16px/1.6 sans-serif;color:#333";
    const asset=ref=>/^data:image\//i.test(ref)?ShibanArticle.imageSrc(ref):assets.get(address(ref));
    function copy(e,parent,depth){
      if(depth>170)throw Error("原文嵌套过深");
      if(e.nodeType===3){parent.append(document.createTextNode(e.data));return}
      if(e.nodeType!==1||e.matches("script,style,noscript,iframe,template,object,embed,link,meta,form,input,button,video,audio,canvas"))return;
      const tag=e.localName,svg=e.namespaceURI==="http://www.w3.org/2000/svg";
      if(svg&&!svgTags.has(tag))return;
      const img=tag==="img"||tag==="mp-common-image";
      const el=svg?document.createElementNS(e.namespaceURI,tag):document.createElement(img?"img":tags.has(tag)?tag:"span");
      if(svg)for(const a of e.attributes){
        if(a.name==="id"&&/^[\w.-]{1,96}$/.test(a.value))el.id=localId(a.value);
        const paint=/^url\(#([\w.-]{1,96})\)$/.exec(a.value);
        if(paint&&/^(fill|stroke)$/.test(a.name))el.setAttribute(a.name,"url(#"+localId(paint[1])+")");
        if(/^(?:d|viewBox|x[12]?|y[12]?|cx|cy|r[xy]?|width|height|points|opacity|stroke-width|fill|stroke|transform|offset|stop-color)$/.test(a.name)&&
          /^[a-z0-9.,%+ #()-]+$/i.test(a.value)&&!/url/i.test(a.value))el.setAttribute(a.name,a.value);
      }
      for(const k of e.style||[]){
        const v=e.style.getPropertyValue(k);
        if(permitted.test(k)&&!/[\\@]|url|image|var\(|attr\(|paint\(|element\(/i.test(v))el.style.setProperty(k,v);
      }
      const lazy=e.getAttribute('data-bgsrc')||e.getAttribute('data-background-image')||e.getAttribute('data-background');
      const bg=e.style?.backgroundImage||(lazy&&(/^url\(/i.test(lazy)?lazy:'url("'+lazy+'")'));
      if(bg){
        const m=/^url\(["']?([^"')]+)["']?\)$/.exec(bg);
        const data=m&&asset(m[1]);
        if(data)el.style.backgroundImage='url("'+data+'")';
        else if(/^(?:linear|radial)-gradient\([a-z0-9.,% #()-]+\)$/i.test(bg))el.style.backgroundImage=bg;
      }
      if(img||tag==="image"){
        const ref=imageRef(e),data=asset(ref);
        if(img){
          el.alt=e.getAttribute("alt")||"";
          el.style.maxWidth||="100%";
          for(const k of ["width","height"])if(/^\d{1,4}$/.test(e.getAttribute(k)))el.setAttribute(k,e.getAttribute(k));
          if(data)el.src=data;
          else el.alt||="〔原图未内嵌〕";
          const src=address(ref);
          if(src)el.dataset.src=src;
        }else if(data)el.setAttribute("href",data);
      }else for(const c of e.childNodes)copy(c,el,depth+1);
      parent.append(el);
    }
    if(source.nodeType===1)copy(source,root,0);
    else for(const e of source.childNodes)copy(e,root,0);
    shadow.append(root);
    return root;
  }
  async function measure(original){
    const host=document.createElement("div");
    host.style.cssText="position:fixed;left:-10000px;top:0;width:375px;pointer-events:none;contain:layout paint";
    const root=build(original,host);
    document.body.append(host);
    try{
      const photos=[...root.querySelectorAll("img[src]")];
      if(photos.length){
        let timer;
        try{
          await Promise.race([Promise.allSettled(photos.map(el=>el.decode())),
            new Promise(resolve=>{timer=setTimeout(resolve,1800)})]);
        }finally{clearTimeout(timer)}
      }
      const reading=readProofPage("article",root);
      let layout;
      try{layout=await measurePage(root,templateRules,"auto")}catch{}
      return {reading,layout};
    }finally{host.remove()}
  }
  return {capture,measure,build,validate,map,address,summary,hosts,articleLinks};
})();
