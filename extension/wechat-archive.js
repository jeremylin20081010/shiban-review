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
  // Old templates stored the foreground of the longest run, but a colour
  // behind just the label lives on a nested span. Read inert markup only.
  function recoverPaint(original,rows){
    const unique=new Map();
    for(const row of rows)unique.set(row.text,unique.has(row.text)?null:row);
    const root=parse(original.html),found=new Map();
    applyAppearance(root,original.appearance||[]);
    for(const el of root.querySelectorAll("span[style],strong[style],b[style],mark[style],em[style]")){
      const color=sourceColor(el.style?.backgroundColor);
      if(!color)continue;
      const row=unique.get(el.textContent.trim());
      if(!row)continue;
      found.set(row,found.has(row)&&found.get(row)!==color?"":color);
    }
    for(const [row,color] of found)if(color)row.background=color;
    // Preserve only small, numeric skews on single-label frames. A page
    // transform, scale, translate or arbitrary CSS must not move the editor.
    const frames=new Map();
    for(const el of root.querySelectorAll("section[style],div[style],p[style]")){
      const skew=/^skew([XY]?)\((-?\d{1,2}(?:\.\d+)?)deg\)$/i.exec(el.style?.transform);
      if(!skew||Math.abs(+skew[2])>30)continue;
      const row=unique.get(el.textContent.trim());
      if(!row)continue;
      if(!frames.has(row))frames.set(row,new Map());
      const paint=sourceColor(el.style.backgroundColor),layers=frames.get(row);
      layers.set(paint,layers.has(paint)?"":"skew"+skew[1]+"("+Number(skew[2])+"deg)");
    }
    return frames;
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
  // Verify the file itself: CDNs sometimes return octet-stream or an HTML
  // error page with a 200. Never turn external SVG/XML into an image URL.
  function bitmap(raw){
    const sig=(...bytes)=>bytes.every((b,i)=>raw[i]===b);
    const label=String.fromCharCode(...raw.subarray(0,32));
    if(sig(255,216,255))return "jpeg";
    if(sig(137,80,78,71,13,10,26,10))return "png";
    if(/^GIF8[79]a/.test(label))return "gif";
    if(label.startsWith("RIFF")&&label.slice(8,12)==="WEBP")return "webp";
    if(label.slice(4,8)==="ftyp"&&/avi[fs]/.test(label.slice(8)))return "avif";
    if(label.startsWith("BM")&&raw.length>=26)return "bmp";
    return "";
  }
  const imageBudget=192*MB,singleImage=32*MB;
  async function download(src,signal,remaining){
    const limit=Math.min(remaining,singleImage);
    const over=()=>Error(limit<singleImage?"超出本篇图片容量":"单张超过 32 MB");
    const res=await fetch(src,{credentials:"omit",redirect:"error",referrerPolicy:"no-referrer",
      signal:AbortSignal.any([signal,AbortSignal.timeout(20000)])});
    if(!res.ok||!res.body)throw Error("图床 HTTP "+res.status);
    if(+res.headers.get("content-length")>limit){await res.body.cancel();throw over()}
    const parts=[],reader=res.body.getReader();
    let bytes=0;
    for(;;){
      const {done,value}=await reader.read();if(done)break;
      if((bytes+=value.byteLength)>limit){await reader.cancel();throw over()}
      parts.push(value);
    }
    const raw=new Uint8Array(bytes);
    let offset=0;
    for(const part of parts){raw.set(part,offset);offset+=part.length}
    const type=bitmap(raw);
    if(!type)throw Error("未返回支持的位图");
    let dataUrl="data:image/"+type+";base64,";
    for(let i=0;i<raw.length;i+=24576)dataUrl+=btoa(String.fromCharCode(...raw.subarray(i,i+24576)));
    return {dataUrl,bytes};
  }
  async function fill(images,signal,allowed,progress=()=>{}){
    const missing=images.filter(x=>!x.dataUrl);
    let remaining=imageBudget-images.reduce((n,x)=>n+Math.ceil((x.dataUrl?.length||0)*0.75),0);
    for(const [i,entry] of missing.entries()){
      signal.throwIfAborted();
      progress(i+1,missing.length);
      if(!cdn(new URL(entry.src)))entry.reason="非微信或秀米图床";
      else if(!allowed)entry.reason="未授权图床";
      else if(remaining<=0)entry.reason="超出本篇图片容量";
      else try{
        const image=await download(entry.src,signal,remaining);
        remaining-=image.bytes;entry.dataUrl=image.dataUrl;delete entry.reason;
      }catch(e){
        signal.throwIfAborted();
        entry.reason=/^(图床 HTTP \d{3}|超出本篇图片容量|单张超过 32 MB|未返回支持的位图)$/.test(e.message)?e.message:"图片读取失败或超时";
      }
    }
    signal.throwIfAborted();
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
    for(const src of references(root))images.push({src});
    await fill(images,signal,allowed);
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
  async function repair(input,signal,progress){
    const original=validate(input);
    await fill(original.images,signal,true,progress);
    return original;
  }
  const map=original=>new Map(original.images.filter(i=>i.dataUrl).map(i=>[i.src,i.dataUrl]));
  function summary(original){
    const missing=original.images.filter(x=>!x.dataUrl).length;
    const count=(original.html.match(/<svg\b/gi)||[]).length;
    return "原文 HTML"+(count?" · "+count+" 个 SVG":"")+" · 已内嵌 "+(original.images.length-missing)+"/"+original.images.length+" 张外部图片"+(missing?"（其余仅保留地址）":"");
  }
  // No source attributes, links, scripts or untrusted stylesheets are mounted.
  // Bound the static reconstruction to a shadow root and use only local bitmaps.
  const tags=new Set("section article div p h1 h2 h3 h4 h5 h6 span strong b i em s del ins mark u sub sup small font label br hr blockquote pre code ol ul li figure figcaption table thead tbody tr td th img center".split(" "));
  const svgTags=new Set("svg g path rect circle ellipse line polyline polygon defs linearGradient radialGradient stop text tspan image foreignObject clipPath mask pattern".split(" "));
  const permitted=/^(?:background(?:-color|-size|-position(?:-x|-y)?|-repeat)?|padding(?:-\w+)?|margin(?:-\w+)?|border(?:-[a-z-]+)?|box-(?:shadow|sizing)|font(?:-[a-z-]+)?|text-decoration-line|color|display|flex(?:-[a-z-]+)?|justify-content|align-(?:items|self)|gap|letter-spacing|line-height|text-(?:align|indent|decoration|shadow)|white-space|vertical-align|writing-mode|(?:max-|min-)?(?:width|height)|opacity|overflow(?:-[xy])?|word-break|transform|transform-origin|object-fit|aspect-ratio|flex-flow|z-index|float|clear|isolation|word-spacing|overflow-wrap|max-inline-size|text-transform|text-decoration-(?:color|style|thickness)|break-inside|transform-style|fill(?:-rule|-opacity)?|stroke(?:-width|-linecap|-linejoin|-opacity|-dasharray|-dashoffset|-miterlimit)?)$/;
  // Restrict motion to numeric changes on the immediate SVG parent. No
  // href targets, URL values, events, scripts or arbitrary attributes.
  function motion(e,parent){
    if(parent.namespaceURI!=="http://www.w3.org/2000/svg")return;
    const tag=e.localName,name=e.getAttribute("attributeName"),type=e.getAttribute("type");
    const transform=tag==="animateTransform",visible=tag==="set"&&name==="visibility";
    if(transform?name!=="transform"||!/^(scale|translate|rotate|skewX|skewY)$/.test(type):
      !visible&&(tag!=="animate"||!/^(opacity|x|y|width|height)$/.test(name)))return;
    const anim=document.createElementNS(parent.namespaceURI,tag);
    anim.setAttribute("attributeName",name);
    if(transform)anim.setAttribute("type",type);
    const grammar={
      begin:/^(?:click(?:\s*\+\s*\d+(?:\.\d+)?m?s?)?|-?\d+(?:\.\d+)?m?s?)$/,
      dur:/^\d+(?:\.\d+)?m?s?$/,repeatCount:/^(?:indefinite|\d{1,4})$/,
      fill:/^(?:freeze|remove)$/,restart:/^(?:never|always|whenNotActive)$/,
      calcMode:/^(?:spline|linear|discrete|paced)$/,keyTimes:/^[0-9.,;\s]+$/,keySplines:/^[0-9.,;\s]+$/
    };
    for(const [k,rule] of Object.entries(grammar)){
      const v=e.getAttribute(k)?.trim();
      if(!v)continue;
      if(v.length>4096||!rule.test(v))return;
      anim.setAttribute(k,v);
    }
    for(const key of ["to","from","values","by"]){
      const v=e.getAttribute(key)?.trim();
      if(!v)continue;
      if(v.length>4096||(visible?!/^(hidden|visible)$/.test(v):!/^[0-9.\-+%,;\s]+$/.test(v)))return;
      anim.setAttribute(key,v);
    }
    if(anim.hasAttribute("to")||anim.hasAttribute("values")||anim.hasAttribute("by"))parent.append(anim);
  }
  function build(original,host,{animate=true}={}){
    const source=parse(original.html),assets=map(original);
    applyAppearance(source,appearanceData(original.appearance));
    const root=document.createElement("article");
    const shadow=host.attachShadow({mode:"closed"});
    const localIds=new Map();
    let animations=0;
    const localId=name=>{if(!localIds.has(name))localIds.set(name,"paint"+localIds.size);return localIds.get(name)};
    root.style.cssText="all:initial;display:block;overflow-wrap:anywhere;font:16px/1.6 sans-serif;color:#333";
    const asset=ref=>/^data:image\//i.test(ref)?ShibanArticle.imageSrc(ref):assets.get(address(ref));
    function copy(e,parent,depth){
      if(depth>170)throw Error("原文嵌套过深");
      if(e.nodeType===3){parent.append(document.createTextNode(e.data));return}
      if(e.nodeType!==1||e.matches("script,style,noscript,iframe,template,object,embed,link,meta,form,input,button,video,audio,canvas"))return;
      const tag=e.localName,svg=e.namespaceURI==="http://www.w3.org/2000/svg";
      if(svg&&!svgTags.has(tag)){
        if(animate&&["animate","set","animateTransform"].includes(tag)&&++animations<=1200)motion(e,parent);
        return;
      }
      const img=tag==="img"||tag==="mp-common-image"||tag==="mp-common-latex";
      const el=svg?document.createElementNS(e.namespaceURI,tag):document.createElement(img?"img":tags.has(tag)?tag:"span");
      if(svg)for(const a of e.attributes){
        if(a.name==="id"&&/^[\w.-]{1,96}$/.test(a.value))el.id=localId(a.value);
        const paint=/^url\(#([\w.-]{1,96})\)$/.exec(a.value);
        if(paint&&/^(fill|stroke|clip-path|mask)$/.test(a.name))el.setAttribute(a.name,"url(#"+localId(paint[1])+")");
        if(/^(?:d|viewBox|x[12]?|y[12]?|cx|cy|r[xy]?|width|height|points|opacity|fill-rule|fill-opacity|stroke-opacity|stroke-width|stroke-linecap|stroke-linejoin|stroke-dasharray|preserveAspectRatio|gradientUnits|gradientTransform|fill|stroke|transform|offset|stop-color|stop-opacity)$/.test(a.name)&&
          /^[a-z0-9.,%+ #()-]+$/i.test(a.value)&&!/url/i.test(a.value))el.setAttribute(a.name,a.value);
      }
      for(const k of e.style||[]){
        const v=e.style.getPropertyValue(k);
        const paint=svg&&/^url\(["']?#([\w.-]{1,96})["']?\)$/.exec(v);
        if(paint&&/^(fill|stroke|clip-path|mask)$/.test(k))el.style.setProperty(k,"url(#"+localId(paint[1])+")");
        else if(permitted.test(k)&&!/[\\@]|url|image|var\(|attr\(|paint\(|element\(/i.test(v))el.style.setProperty(k,v);
      }
      const lazy=e.getAttribute('data-bgsrc')||e.getAttribute('data-background-image')||e.getAttribute('data-background');
      const bg=e.style?.backgroundImage||(lazy&&(/^url\(/i.test(lazy)?lazy:'url("'+lazy+'")'));
      if(bg){
        const m=/^url\(["']?([^"')]+)["']?\)$/.exec(bg);
        const data=m&&asset(m[1]);
        if(!animate&&m&&svg&&address(m[1]))el.dataset.frameSrc=address(m[1]);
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
        }else{
          if(data)el.setAttribute("href",data);
          if(!animate&&address(ref))el.dataset.frameSrc=address(ref);
        }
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
    const root=build(original,host,{animate:false});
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
      let layout;
      try{layout=await measurePage(root,templateRules,"auto")}catch{}
      // The text reader ignores SVG decoration. Expand photo frames only in
      // this disposable measurement DOM, after capturing the actual template.
      for(const svg of root.querySelectorAll("svg")){
        if(!root.contains(svg)||svg.parentElement?.closest("svg"))continue;
        const group=document.createElement("section"),seen=new Set();
        for(const node of [svg,...svg.querySelectorAll("[data-frame-src],foreignObject")]){
          if(node.localName==="foreignObject"){
            for(const child of [...node.children])if(child.namespaceURI==="http://www.w3.org/1999/xhtml")group.append(child);
            continue;
          }
          const src=node.dataset.frameSrc;
          if(!src||seen.has(src)||!cdn(new URL(src)))continue;
          seen.add(src);
          const photo=document.createElement("img");
          photo.dataset.src=src;photo.style.width="100%";group.append(photo);
        }
        if(group.childNodes.length)svg.replaceWith(group);
      }
      const reading=readProofPage("article",root);
      return {reading,layout};
    }finally{host.remove()}
  }
  return {capture,repair,measure,build,validate,map,address,summary,hosts,articleLinks,recoverPaint};
})();
