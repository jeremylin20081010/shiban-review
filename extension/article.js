/* Shared by the Chrome extension and the web studio. Data in, data out. */
(function (root) {
  "use strict";
  const articleSchema = "shiban.article", themeSchema = "shiban.template";
  const roles = ["heading","paragraph","image","caption","quote","note","list","credit"];
  const aliases = new Map(Object.entries({
    h1:"heading",h2:"heading",h3:"heading",h4:"heading",h5:"heading",h6:"heading",subtitle:"heading",sectionTitle:"heading",
    text:"paragraph",p:"paragraph",body:"paragraph",img:"image",photo:"image",figure:"image",
    figcaption:"caption",annotation:"note",source:"credit",blockquote:"quote",li:"list"
  }));
  function fail(message) { throw new Error(message); }
  function str(s, max=60000) {
    if (s == null) return "";
    if (typeof s !== "string" || s.length > max) fail("文本字段格式或长度不符合要求（最多 "+max+" 字）。");
    return s.trim();
  }
  function imageSrc(v) {
    if (typeof v !== "string") return "";
    const s = v.trim();
    if (/^data:image\/(?:png|jpe?g|gif|webp|avif|bmp);base64,[a-zA-Z0-9+/]+=*$/i.test(s)) return /^data:image\/(?:png|jpeg|gif|webp|avif|bmp);base64,/.test(s)?s:s.replace(/^data:image\/([^;]+);base64,/i,(_,ext)=>"data:image/"+ext.toLowerCase().replace(/^jpg$/,"jpeg")+";base64,");
    if (s.length > 8192 || !/^(?:https?:)?\/\//i.test(s)) return "";
    try {
      const url = new URL(s.startsWith("//") ? "https:"+s : s);
      if (!url.username && !url.password && ["http:","https:"].includes(url.protocol)) return url.href;
    } catch {}
    return "";
  }
  function parseJSON(s) {
    try { return JSON.parse(s.trim().replace(/^\uFEFF/, "")); }
    catch { fail("JSON 格式有误，请检查括号、双引号和逗号。"); }
  }
  function classify(s, afterImages=false) {
    if (/^(?:图注|图说|图片说明|照片说明|图\s*[一二三四五六七八九十\d]+(?:[ .．、：:–—-]|$)|左图|右图|上图|下图)/.test(s)) return "caption";
    if (/^(?:注(?:释|意事项)?|备注|说明|编者按|提示)\s*[：:]/.test(s)) return "note";
    if (/^(?:文案|供稿|来源|图片来源|作者|摄影|编辑|审核|撰稿|排版|图文|责编)\s*[：:｜|]/.test(s)) return "credit";
    if (/^(?:[一二三四五六七八九十]+、|第[一二三四五六七八九十\d]+[章节部分]|[0-9]{1,2}[.、 ]\s*)/.test(s) && s.length<=32 && !/[。！？；]$/.test(s)) return "heading";
    if (afterImages && s.length<=38 && !/[，。！？；：:!?]$/.test(s) && !/^[一二三四五六七八九十]+、/.test(s)) return "caption";
    return "paragraph";
  }
  function plain(input, title="") {
    const blocks=[];
    for (let line of input.split(/\r?\n/)) {
      line=line.trim();
      if (!line) continue;
      let m;
      if ((m=line.match(/^!\[([^\]]*)\]\((.+)\)$/))) {
        blocks.push({type:"image",alt:m[1],src:m[2]});
      } else if (/^#\s+/.test(line) && !blocks.length && !title) title=line.replace(/^#\s+/,"");
      else if ((m=line.match(/^(#{1,6})\s+(.+)$/))) blocks.push({type:"heading",level:m[1].length,text:m[2]});
      else if (/^>\s*/.test(line)) blocks.push({type:"quote",text:line.replace(/^>\s*/,"")});
      else if (/^[-*+]\s+/.test(line)) blocks.push({type:"list",text:line.replace(/^[-*+]\s+/,"")});
      else blocks.push({type:classify(line,blocks.at(-1)?.type==="image"),text:line});
    }
    return normalize({title,blocks});
  }
  function normalize(input) {
    if (Array.isArray(input)) input={blocks:input};
    if (!input || typeof input!=="object") fail("需要一篇文章或段落数组。");
    if (input.schema && (input.schema!==articleSchema || input.version!==1)) fail("不支持的文章格式或版本，请使用拾版文章 v1。");
    if (!input.blocks && (input.content || input.news_item || input.articles)) {
      const items = input.news_item ?? input.content?.news_item ?? input.articles;
      if (items) {
        if (!Array.isArray(items)||items.length!==1) fail("检测到多篇图文，请单独选择一篇导入。");
        return normalize(items[0]);
      }
      if (typeof input.content==="string") {
        const article=/<[a-z][^>]*>/i.test(input.content) ? fromHtml(input.content, input.title) : plain(input.content, input.title);
        if (input.author) article.author=str(input.author,512);
        return article;
      }
    }
    const items=input.blocks ?? input.paragraphs ?? input.content;
    if (!Array.isArray(items)||(!items.length&&!str(input.title,512))||items.length>3000) fail("未找到有效正文。请提供 1 到 3000 个内容块，批注文件不包含文章。");
    const blocks=[];
    let title=str(input.title,512);
    for (const [i,item] of items.entries()) {
      const b=typeof item==="string"?{text:item}:item;
      if (!b||typeof b!=="object") fail("第 "+(i+1)+" 项格式有误。");
      const raw=b.type||b.role||b.kind||(b.src?"image":classify(str(b.text),blocks.at(-1)?.type==="image"));
      if(raw==="title" && !title && !blocks.length){title=str(b.text??b.content,512);continue;}
      const type=raw==="title"?"heading":aliases.get(raw) || raw;
      if (!roles.includes(type)) fail("第 "+(i+1)+" 项类型无法识别，请使用拾版文章格式。");
      if (type==="image") {
        const src=imageSrc(b.src||b.url);
        if (!src) fail("第 "+(i+1)+" 项缺少安全的图片地址，请使用图片文件、HTTP(S) 或内嵌图片。");
        blocks.push({type,src,alt:str(b.alt,1024)});
        if (str(b.caption)) blocks.push({type:"caption",text:str(b.caption)});
      } else {
        const text=str(b.text??b.content);
        if (!text) fail("第 "+(i+1)+" 项缺少文字。");
        const clean={type,text};
        if (type==="heading") clean.level=[1,2,3,4,5,6].includes(b.level)?b.level:/^h[1-6]$/.test(raw)?Number(raw[1]):2;
        blocks.push(clean);
      }
    }
    if (!blocks.length && !title) fail("只有标题，缺少文章正文。");
    if (blocks.length>3000) fail("内容块超过 3000 个。");
    const result={schema:articleSchema,version:1,title,author:str(input.author,512),blocks};
    if (input.template) result.template=validateTheme(input.template);
    return result;
  }
  function groups(blocks) {
    const result=[];
    for(let i=0;i<blocks.length;) {
      const start=i, b=blocks[i++];
      if (b.type!=="image") { result.push({kind:b.type,start,block:b});continue; }
      while (blocks[i]?.type==="image") i++;
      const photos=blocks.slice(start,i);
      const caption=blocks[i]?.type==="caption" ? blocks[i++] : null;
      result.push({kind:"gallery",start,photos,caption});
    }
    return result;
  }

  // Parse in inert template content. No imported markup or attributes enter the preview.
  function fromHtml(html,title="") {
    const t=document.createElement("template");
    t.innerHTML=html;
    const doc=t.content, find=selector=>doc.querySelector(selector)?.textContent.trim()||"";
    const scope=doc.querySelector("#js_content, .rich_media_content, [data-shiban-article]") ||
      doc.querySelector("article") || doc.querySelector("main") || doc;
    const author=find("#js_name, .rich_media_meta_nickname, [rel=author], [data-shiban-author]");
    title=title||find("#activity-name, .rich_media_title, [data-shiban-title]")||find("title");
    const blocks=[];
    const blockTags=/^(P|DIV|SECTION|ARTICLE|MAIN|H[1-6]|LI|UL|OL|FIGURE|FIGCAPTION|BLOCKQUOTE|PRE|TABLE|TR|TD|TH|CENTER)$/;
    const skip="script,style,link,svg,canvas,video,audio,noscript,iframe,object,embed,form,input,template,nav,aside,button,textarea,title,[hidden],[aria-hidden=true],[role=navigation],[role=toolbar],.sidebar,.toolbar,.rich_media_tool,#js_name,#activity-name,[data-shiban-author],[data-shiban-title]";
    function visit(container,role="",depth=0) {
      if (depth>120) fail("嵌套层数过多，请只复制文章正文。");
      let buf="", inferred="";
      function flush() {
        const text=buf.replace(/[\t\r\n ]+/g," ").trim();
        buf="";
        const hint=role||inferred;
        inferred="";
        if (!text) return;
        if (hint==="h1" && !blocks.length && (!title||title===text)) { title=text;return; }
        const type=hint || classify(text,blocks.at(-1)?.type==="image");
        blocks.push({type,text});
      }
      function walk(el,d) {
        if (d>120) fail("嵌套层数过多，请只复制文章正文。");
        for (const n of el.childNodes) {
          if (n.nodeType===3) { buf+=n.data;continue; }
          if (n.nodeType!==1||n.matches(skip)||n.style?.display==="none"||n.style?.visibility==="hidden") continue;
          if (n.tagName==="BR") {flush();continue;}
          if (n.tagName==="IMG") {
            flush();
            const src=imageSrc(n.getAttribute("data-src"))||imageSrc(n.getAttribute("data-original"))||imageSrc(n.getAttribute("src"));
            if (src) blocks.push({type:"image",src,alt:n.getAttribute("alt")||""});
            else if (n.getAttribute("src")||n.getAttribute("data-src")) fail("图片地址在此处无法读取，请重新复制含完整图片地址的正文，或改用图片文件。");
            continue;
          }
          const tag=n.tagName;
          let hint=n.getAttribute("data-shiban-role");
          if (!roles.includes(hint)||hint==="image") hint="";
          if (hint==="heading" && /^[1-6]$/.test(n.getAttribute("data-level"))) hint="h"+n.getAttribute("data-level");
          if (!hint) hint=/^H[1-6]$/.test(tag)?tag.toLowerCase():tag==="BLOCKQUOTE"?"quote":tag==="FIGCAPTION"?"caption":tag==="LI"?"list":role;
          const size=/px$/.test(n.style?.fontSize||"")?parseFloat(n.style.fontSize):0;
          const small=tag==="SMALL" || (size>0 && size<=13);
          if (!hint && small && n.textContent.trim().length<=100) hint=blocks.at(-1)?.type==="image"?"caption":"note";
          if (!hint && size>=18 && (n.style.fontWeight==="bold"||Number(n.style.fontWeight)>=600) && n.textContent.trim().length<=42) hint="heading";
          if (blockTags.test(tag)) {flush();visit(n,hint,d+1);}
          else {if (!buf.trim() && hint) inferred=hint;walk(n,d+1);}
        }
      }
      walk(container,depth);flush();
    }
    visit(scope);
    return normalize({title,author,blocks});
  }
  function ingest(raw,format="auto") {
    if (typeof raw!=="string" || raw.length>64*1024*1024) fail("请提供不超过 64 MB 的单篇文章。");
    const s=raw.trim();
    if (format==="json"||format==="auto"&&/^(?:\{|\[\s*["{\]])/.test(s)) return normalize(parseJSON(s));
    if (format==="html"||format==="auto"&&/^<(?:!doctype|!--|[a-z][\w-]*\b)/i.test(s)) return fromHtml(s);
    return plain(s);
  }

  // Enumerated properties only. The model cannot supply CSS, executable markup, text or assets.
  const spec={
    name:"1–32 个字的模板名",
    accent:"#RRGGBB",ink:"#RRGGBB",muted:"#RRGGBB",paper:"#RRGGBB",tint:"#RRGGBB",
    font:["sans","serif"],titleSize:[20,32],titleAlign:["left","center"],
    headingSize:[16,24],heading:["bar","underline","plain","pill","number","lines"],
    headingAlign:["left","center"],headingGap:[14,40],
    bodySize:[14,19],leading:[1.5,2.3],indent:[0,2],gap:[8,26],inset:[10,26],
    bodyFrame:["none","section","topline"],quote:["stripe","card","plain"],
    photoRadius:[0,24],gallery:["stack","pairs"],photoFrame:["none","card","outline"],
    captionSize:[11,16],captionAlign:["left","center"],noteSize:[11,16]
  };
  const baseTheme={
    schema:themeSchema,version:1,name:"清简阅读",accent:"#5847BF",ink:"#242433",muted:"#666879",paper:"#FFFFFF",tint:"#F4F3FB",
    font:"sans",titleSize:24,titleAlign:"left",headingSize:19,heading:"bar",headingAlign:"left",headingGap:26,
    bodySize:16,leading:1.85,indent:2,gap:14,inset:18,bodyFrame:"none",quote:"stripe",photoRadius:8,
    gallery:"stack",photoFrame:"none",captionSize:13,captionAlign:"center",noteSize:13
  };
  function validateTheme(v) {
    if (!v||typeof v!=="object"||Array.isArray(v)|| (v.schema && (v.schema!==themeSchema||v.version!==1))) fail("模板格式或版本错误。");
    const theme={schema:themeSchema,version:1};
    for (const [key,rule] of Object.entries(spec)) {
      let x=v[key], ok=false;
      if (key==="name") { x=str(x,32); ok=!!x && !/[<>\r\n]/.test(x); }
      else if (rule==="#RRGGBB") ok=typeof x==="string" && /^#[0-9a-f]{6}$/i.test(x);
      else if (typeof rule[0]==="number") ok=Number.isFinite(x) && x>=rule[0] && x<=rule[1] && (key==="leading" || Number.isInteger(x));
      else ok=rule.includes(x);
      if (!ok) fail("模板的 "+key+" 缺失或超出范围，请重新生成。");
      theme[key]=x;
    }
    if (theme.captionSize>theme.bodySize || theme.noteSize>theme.bodySize || theme.headingSize<theme.bodySize || theme.titleSize<theme.headingSize) fail("模板的标题、正文和注释字号层级不合理，请重新生成。");
    if (theme.ink.toLowerCase()===theme.paper.toLowerCase()) fail("文字和纸张颜色相同，请重新生成。");
    return theme;
  }
  function endpoint(value) {
    let u;
    try { u=new URL(String(value).trim()); } catch { fail("请填写完整的 HTTPS API 地址。"); }
    if (!(u.protocol==="https:" || u.protocol==="http:" && ["localhost","127.0.0.1"].includes(u.hostname)) || u.username || u.password || u.search || u.hash)
      fail("API 请使用不带账号、参数或锚点的 HTTPS 地址。");
    const path=u.pathname.replace(/\/+$/,"");
    if (!path) u.pathname="/v1/chat/completions";
    else if (!path.endsWith("/chat/completions")) u.pathname=path+"/chat/completions";
    else u.pathname=path;
    return u.href;
  }
  function prepare(settings,request) {
    const ask=str(request,2000);
    if (!ask) fail("先写下你想要的模板样式。");
    if (!settings?.url?.trim()||!settings?.model?.trim()||!settings?.key?.trim()) fail("请先填写自己的 API 地址、模型和 API Key。");
    const url=endpoint(settings.url),model=str(settings.model,180),key=str(settings.key,4096);
    if (!/^[\x21-\x7e]+$/.test(key)) fail("请检查 API Key，不能含空格或换行。");
    return {url,key,body:{model,stream:false,messages:[
      {role:"system",content:"你是微信公众号的视觉设计师。用户只提供设计要求。请自主设计一套统一、易读的移动端主题。只输出一个 JSON 对象，所有字段必须提供，不要 HTML、CSS、示例文案或额外解释。以下为完整字段规则。数字数组表示闭区间，leading 可以有小数，其余取整数。字符串数组只选一个值。颜色用六位十六进制。paper 是纸张底色，tint 是浅底色，ink 为正文色，muted 为辅助文字，accent 为强调色。各文字与背景保持清晰对比。titleSize ≥ headingSize ≥ bodySize ≥ 图注与注释字号。bodyFrame 只在用户要求时使用，图注与配图保持一组。"+JSON.stringify(spec)},
      {role:"user",content:ask}
    ]}};
  }
  async function design(settings,request,send=fetch,signal=null) {
    const {url,key,body}=prepare(settings,request);
    let res;
    try {
      res=await send(url,{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+key},
        redirect:"error",credentials:"omit",referrerPolicy:"no-referrer",body:JSON.stringify(body),signal:signal?AbortSignal.any([signal,AbortSignal.timeout(65000)]):AbortSignal.timeout(65000)});
    } catch { fail("未连接到模型，请检查地址、网络及服务商的浏览器跨域设置。"); }
    if (!res.ok) fail("模型请求失败（HTTP "+res.status+"）。"+([401,403].includes(res.status)?"请检查密钥和权限。":res.status===429?"请检查模型额度或稍后再试。":"请检查模型名和接口地址。"));
    let result;
    try { result=(await res.json()).choices[0].message.content; } catch {}
    if(Array.isArray(result))result=result.map(part=>part?.text||"").join("");
    if (typeof result!=="string" || !result.trim() || result.length>16000) fail("未收到有效的模板内容，请使用兼容 Chat Completions 的模型。");
    const parsed=parseJSON(result.trim().replace(/^```(?:json)?\s*/i,"").replace(/\s*```$/,""));
    return validateTheme(parsed);
  }
  root.ShibanArticle=Object.freeze({normalize,ingest,plain,groups,fromHtml,roles,parseJSON,imageSrc,validateTheme,
    baseTheme:Object.freeze(baseTheme),prepare,design,endpoint});
})(globalThis);
