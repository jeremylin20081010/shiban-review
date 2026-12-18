(function () {
  "use strict";
  const $=id=>document.getElementById(id), A=globalThis.ShibanArticle, render=globalThis.ShibanRender;
  $("previewWidth").onchange=event=>{
    const w=event.target.value;
    $("preview").style.maxWidth=w==="auto"?"":w+"px";
  };
  const labels={paragraph:"正文",heading:"小标题",image:"图片",caption:"图注",quote:"引用",note:"注释",list:"列表",credit:"署名"};
  const library="shiban.studio.themes.v1";
  const host=location.protocol==="chrome-extension:"?"https://shiban-review.onrender.com":location.origin;
  const example=A.plain("# 在校园里，读一场春天\n## 自由阅读的午后\n树影落在纸页上。大家带着各自挑选的书，在湖边围坐，一起读出最喜欢的片段。\n> 读书也是与身边的人相遇。\n## 下一站，图书馆\n下周，我们将一起参观新开的特藏书室，了解一本书是怎样来到读者手中的。\n注：请提前十分钟到场。\n摄影：校园读书会");
  let article=example, sample=true, changed=false, candidate=null, active="write", rich="", rawDirty=false, timer, busy=false, generation=0;
  const el=(name,txt,cls)=>{const n=document.createElement(name);if(txt!=null)n.textContent=txt;if(cls)n.className=cls;return n};
  const get=(key,other)=>{try{return JSON.parse(localStorage.getItem(key))??other}catch{return other}};
  const save=(key,val)=>{try{localStorage.setItem(key,JSON.stringify(val))}catch{throw Error("当前浏览器无法保存设置。请检查站点存储权限。")}};
  function notice(s) {
    const n=$("notice");(document.querySelector("dialog[open]")||document.body).append(n);
    n.textContent=s;n.hidden=false;clearTimeout(timer);timer=setTimeout(()=>n.hidden=true,5500);
  }
  const run=fn=>async event=>{
    try{await fn(event)}catch(e){notice(e.name==="TypeError"?"操作未完成，请检查文件、网络或浏览器权限。":e.message)}
  };
  function on(id,fn){$(id).addEventListener("click",run(fn))}
  const button=(text,fn,title)=>{const b=el("button",text);b.onclick=run(fn);if(title)b.title=title;return b};
  function download(obj,name) {
    const a=el("a");
    a.download=(name||"拾版文章").replace(/[\\/:*?"<>|]/g,"_").slice(0,88)+".json";
    a.href=URL.createObjectURL(new Blob([JSON.stringify(obj,null,2)],{type:"application/json;charset=utf-8"}));
    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  }
  function current() {return A.normalize(article)}
  function json() {return JSON.stringify(current(),null,2)}
  function refreshRaw() { $("raw").value=json();rawDirty=false; }
  function tab(name) {
    if (name===active) return;
    if (rawDirty && !confirm("未读取的 JSON 修改将被放弃，继续？")) return;
    if(name==="json") {try{refreshRaw()}catch{$("raw").value=JSON.stringify(article,null,2);}}
    rawDirty=false;
    for (const b of document.querySelectorAll("[data-view]")) {
      const selected=b.dataset.view===name;
      b.setAttribute("aria-pressed",String(selected));$(b.dataset.view).hidden=!selected;
    }
    active=name;
  }
  for(const b of document.querySelectorAll("[data-view]")) b.onclick=run(()=>tab(b.dataset.view));
  for(const b of document.querySelectorAll("[data-close]")) b.onclick=()=>b.closest("dialog").close();
  const requireApplied=()=>{
    if(rawDirty) throw Error("JSON 已修改，请先点「读取 JSON」。");
    if(candidate) throw Error("请先在「AI 设计模板」里应用或放弃预览。");
  };
  function preview() {
    const t=candidate||article.template||A.baseTheme;
    $("proposal").hidden=!candidate;
    $("previewState").textContent=candidate?"新模板预览":sample?"示例预览":"手机预览";
    $("themeName").textContent=t.name;
    const n=$("preview"), photos=article.blocks.filter(b=>b.type==="image");
    $("counts").textContent=article.blocks.length+" 项 · "+photos.length+" 张图片";
    $("photos").textContent=photos.some(p=>!p.src.startsWith("data:"))?"外链图片可能失效或受防盗链限制，重要图片可用本地文件替换。":"";
    $("welcome").hidden=!sample;
    const filtered=article.blocks.filter(b=>b.type==="image"||b.text.trim());
    if (!filtered.length) { n.replaceChildren(el("div","添加文字或图片后，这里会显示排版。"));return; }
    const scroll=n.scrollTop;
    n.innerHTML=render({...article,blocks:filtered},t).html;
    n.scrollTop=scroll;
  }
  function touch() {sample=false;changed=true;preview()}
  function replaceDoc(next,force=false) {
    if(!force&&(changed||rawDirty||candidate)&&!confirm("读取新文章将替换当前内容。已导出的文件不会受影响，继续？"))return false;
    generation++;if(sample&&article.template&&!next.template)next.template=article.template;article=next;sample=changed=rawDirty=false;candidate=null;
    tab("write");fields();showThemes();$("preview").scrollTop=0;return true;
  }
  function fields(){
    $("title").value=article.title;$("author").value=article.author;
    const frag=document.createDocumentFragment();
    article.blocks.forEach((b,i)=>{
      const line=el("div"), tools=el("div",null,"between"), actions=el("div",null,"row");
      if(b.type!=="image"){
        const sel=el("select");sel.ariaLabel="第 "+(i+1)+" 项类型";
        for(const type of A.roles.filter(t=>t!=="image")){
          const opt=el("option",labels[type]);opt.value=type;sel.append(opt);
        }
        sel.value=b.type;sel.onchange=()=>{b.type=sel.value;touch()};tools.append(sel);
      }else tools.append(el("small","图片 "+(i+1)));
      for(const dir of [-1,1]){
        const dest=i+dir, move=button(dir<0?"↑":"↓",()=>{
          const list=article.blocks;[list[i],list[dest]]=[list[dest],list[i]];touch();fields();
        },dir<0?"上移":"下移");move.disabled=dest<0||dest>=article.blocks.length;actions.append(move);
      }
      actions.append(button("删除",()=>{
        article.blocks.splice(i,1);touch();fields();
      }));
      tools.append(actions);line.append(tools);
      if(b.type==="image"){
        const img=el("img");img.alt=b.alt||"文章配图";img.referrerPolicy="no-referrer";img.src=b.src;line.append(img);
        const alt=el("input");alt.placeholder="图片替代文字（可选）";alt.maxLength=1024;alt.value=b.alt;
        alt.oninput=()=>{b.alt=alt.value;touch()};line.append(alt);
      } else{
        const txt=el("textarea");txt.rows=Math.max(2,Math.min(8,Math.ceil(b.text.length/30)));txt.maxLength=60000;
        txt.ariaLabel="第 "+(i+1)+" 项内容";txt.value=b.text;txt.oninput=()=>{b.text=txt.value;touch()};
        line.append(txt);
      }
      frag.append(line);
    });
    $("blocks").replaceChildren(frag);preview();
  }
  for(const id of ["title","author"]) $(id).oninput=()=>{article[id]=$(id).value;touch()};
  on("reset",()=>{if(replaceDoc({title:"",author:"",blocks:[],...(article.template?{template:article.template}:{})}))$("title").focus()});
  on("newText",()=>{article.blocks.push({type:"paragraph",text:""});touch();fields();$("blocks").lastChild.querySelector("textarea").focus()});
  on("newImage",()=>$("images").click());
  const imageData=file=>new Promise((resolve,reject)=>{
    const reader=new FileReader();reader.onload=()=>resolve({type:"image",src:reader.result,alt:""});
    reader.onerror=()=>reject(Error("图片文件无法读取。"));reader.readAsDataURL(file);
  });
  $("images").onchange=run(async()=>{
    const files=Array.from($("images").files);$("images").value="";
    if(!files.length)return;
    if(files.reduce((sum,f)=>sum+f.size,0)>32*1024*1024)throw Error("本次图片总大小请控制在 32 MB 以内。");
    const photos=A.normalize(await Promise.all(files.map(imageData))).blocks;
    if(article.blocks.length+photos.length>3000)throw Error("内容块不能超过 3000 个。");
    article.blocks.push(...photos);touch();fields();
  });
  function ingest(raw,kind="auto") {
    if(kind==="json" || kind==="auto" && /^(?:\{|\[\s*["{\]])/.test(raw.trim())){
      const obj=A.parseJSON(raw),list=obj?.news_item??obj?.content?.news_item??obj?.articles;
      if(Array.isArray(list)&&list.length>1){
        $("articleList").replaceChildren(...list.map((item,i)=>button(String(item?.title||"第 "+(i+1)+" 篇"),()=>{
          if(replaceDoc(A.normalize(item))){$("selectArticle").close();$("source").close()}
        })));
        $("selectArticle").showModal();return false;
      }
    }
    return replaceDoc(A.ingest(raw,kind));
  }
  on("openFile",()=>$("articleFile").click());
  $("articleFile").onchange=run(async()=>{
    const file=$("articleFile").files[0];$("articleFile").value="";if(!file)return;
    if(file.size>64*1024*1024)throw Error("文章文件超过 64 MB。");
    const name=file.name.toLowerCase();
    ingest(await file.text(),name.endsWith(".json")?"json":/\.html?$/.test(name)?"html":"plain");
  });
  on("paste",()=>{$("pasteInput").value=rich=$("pasteType").textContent="";$("source").showModal();$("pasteInput").focus()});
  $("pasteInput").onpaste=e=>{
    const html=e.clipboardData.getData("text/html"),plain=e.clipboardData.getData("text/plain");
    if(!html||/^[{\[]/.test(plain.trim())||$("pasteInput").value.trim())return;
    e.preventDefault();rich=html;$("pasteInput").value=plain||"已读取图文内容";
    $("pasteType").textContent="将读取富文本和图片地址。编辑此框会切换为纯文本。";
  };
  $("pasteInput").oninput=()=>{rich="";$("pasteType").textContent="自动判断纯文本、HTML 和 JSON"};
  on("readPaste",()=>{if(ingest(rich||$("pasteInput").value,rich?"html":"auto"))$("source").close()});
  on("fromReview",()=>{$("reviewUrl").value="";$("reviewBox").showModal()});
  on("readReview",async()=>{
    const m=$("reviewUrl").value.trim().match(/^(.+)\/#([a-f0-9]{32})\.([a-f0-9]{48})$/);
    if (!m||m[1]!==host)throw Error("请使用当前站点的完整拾版审稿链接。");
    $("readReview").disabled=true;
    try {
      const res=await fetch(host+"/api/"+m[2],{headers:{Authorization:"Bearer "+m[3]},redirect:"error",credentials:"omit",signal:AbortSignal.timeout(110000)});
      if(!res.ok)throw Error("无法读取，请核对链接是否仍有效。");
      const d=await res.json(), box=el("template");box.innerHTML=d.html;
      for(const entry of d.log||[]){
        if(entry.action!=="edit"||entry.version!==d.version||!Number.isInteger(entry.i))continue;
        const n=box.content.querySelector('[data-index="'+entry.i+'"]');
        if(n&&n.tagName!=="IMG") n.textContent=entry.value;
      }
      if(replaceDoc(A.fromHtml(box.innerHTML,d.title))){$("reviewUrl").value="";$("reviewBox").close()}
    } finally {$("readReview").disabled=false}
  });
  $("raw").oninput=()=>{rawDirty=true};
  on("refreshRaw",refreshRaw);
  on("loadRaw",()=>{if(ingest($("raw").value,"json"))notice("已读取 JSON。")});
  on("copyRaw",async()=>{await navigator.clipboard.writeText($("raw").value);notice("已复制 JSON。")});
  on("download",()=>{
    requireApplied();const doc=current();
    if(new Blob([JSON.stringify(doc,null,2)]).size>64*1024*1024)throw Error("文章超过 64 MB，请压缩图片后再导出。");
    download(doc,doc.title);changed=false;notice("已生成文章 JSON。");
  });
  on("copy",async()=>{
    requireApplied();const {html,text}=render(current());
    await navigator.clipboard.write([new ClipboardItem({"text/html":new Blob([html],{type:"text/html"}),"text/plain":new Blob([text.filter(Boolean).join("\n")],{type:"text/plain"})})]);
    notice("已复制富文本，可粘贴到图文编辑器。");
  });

  let vault,settings={},openedId,checking=true,failed=false;
  const vaultError="无法校验加密存储，已保留原设置。请勿清除站点数据。请检查浏览器存储权限后刷新重试。";
  function syncConfig(){
    const ready=!checking&&!failed&&!!settings.id;
    $("connected").textContent=checking?"正在检查本机密钥…":failed?vaultError:ready?
      "已加密保存 · "+settings.model+" · "+new URL(settings.url).hostname:"请先打开 API 设置，填写自己的地址、模型和密钥。";
    $("generate").disabled=busy||!ready||!$("prompt").value.trim();
    $("generate").textContent=busy?"正在设计…":"生成模板预览";
    $("config").disabled=checking;
    $("saveConfig").disabled=checking||failed;
  }
  async function checkStorage(){
    checking=true;syncConfig();
    try{
      vault=StudioVault.open();
      settings=await vault.load();
      if(settings.id)A.endpoint(settings.url);
      failed=false;
    }catch{failed=true;settings={};notice(vaultError)}
    finally{checking=false;syncConfig()}
  }
  window.addEventListener("storage",e=>{if(!e.key||e.key===StudioVault.name)checkStorage()});
  $("prompt").oninput=syncConfig;
  $("settings").addEventListener("close",()=>{$("key").value=""});
  on("config",()=>{
    openedId=settings.id;
    $("url").value=settings.url||"";$("model").value=settings.model||"";$("key").value="";
    $("keyStatus").textContent=failed?vaultError:settings.id?"已加密保存。地址不变时，留空沿用已有密钥。":"尚未保存密钥。";
    $("settings").showModal();
  });
  on("saveConfig",async()=>{
    if(checking||failed)return;
    const url=A.endpoint($("url").value),model=$("model").value.trim(),input=$("key").value.trim();
    if(!input&&url!==settings.url)throw Error("新地址需手动填写密钥，原设置仍保留。");
    if(!model)throw Error("请填写模型 ID。");
    if(input)A.prepare({url,key:input,model},"验证输入");
    $("saveConfig").disabled=true;
    try{
      settings=await vault.save(url,model,input,openedId,c=>A.prepare(c,"验证输入"));
      $("settings").close();notice("已加密保存并校验。生成时才会请求模型。");
    }catch{notice("未保存，请关闭设置后重试。请检查其他标签页是否修改了设置，或检查站点存储权限。")}
    finally{syncConfig()}
  });
  on("generate",async()=>{
    if(busy)return;
    const c=settings,prompt=$("prompt").value.trim(),job=++generation;
    if(checking||failed||!c.id)return;
    const url=A.endpoint(c.url);
    if(!confirm("将把设计要求发往 "+new URL(url).origin+" 的 "+c.model+"，服务商可能计费。确认生成？"))return;
    busy=true;syncConfig();
    try {
      if(location.protocol==="chrome-extension:" && chrome.permissions){
        const origins=["https://"+new URL(url).hostname+"/*"];
        if(!await chrome.permissions.request({origins}))throw Error("需要允许访问你填写的模型域名才能生成。");
      }
      const key=await vault.read(c).catch(()=>{throw Error(vaultError)});
      const t=await A.design({...c,key},prompt);
      if(job!==generation)return;
      candidate=t;$("proposalName").textContent=t.name;
      $("palette").replaceChildren(...[t.accent,t.ink,t.muted,t.tint,t.paper].map(color=>{
        const n=el("i");n.style.backgroundColor=color;n.title=color;return n;
      }));
      $("summary").textContent="正文 "+t.bodySize+" px · 行距 "+t.leading+" · 图注 "+t.captionSize+" px · "+(t.gallery==="pairs"?"双图并排":"图片纵排");
      preview();notice("模板已生成。请看手机预览，确认后应用。");
      if(matchMedia("(max-width:830px)").matches)$("previewState").scrollIntoView({behavior:"smooth"});
    } finally {busy=false;syncConfig()}
  });
  const themes=()=>get(library,[]).map(t=>A.validateTheme(t));
  function apply(theme,persist){
    const t=A.validateTheme(theme);
    if(persist) {
      const all=themes().filter(v=>JSON.stringify(v)!==JSON.stringify(t));
      save(library,[t,...all]);
    }
    generation++;candidate=null;article.template=t;
    if(!sample)changed=true;
    preview();showThemes();notice("已应用「"+t.name+"」。");
  }
  function showThemes(){
    const list=[A.baseTheme,...themes()];
    if(article.template&&!list.some(t=>JSON.stringify(t)===JSON.stringify(article.template)))list.splice(1,0,article.template);
    $("themes").replaceChildren(...list.map(t=>{
      const row=el("div",null,"theme"), btns=el("div",null,"row");
      btns.append(button("应用",()=>apply(t,t!==A.baseTheme)),button("导出模板 JSON",()=>download(t,t.name+"-模板")));
      row.append(el("b",t.name),btns);return row;
    }));
  }
  on("use",()=>{if(candidate)apply(candidate,true)});
  on("discard",()=>{generation++;candidate=null;preview()});
  on("loadTheme",()=>$("themeFile").click());
  $("themeFile").onchange=run(async()=>{
    const f=$("themeFile").files[0];$("themeFile").value="";if(!f)return;
    if(f.size>64000)throw Error("文件过大，请选择独立的模板 JSON。");
    const t=A.validateTheme(A.parseJSON(await f.text()));apply(t,true);
  });
  window.addEventListener("beforeunload",e=>{if(changed||rawDirty||candidate){e.preventDefault();e.returnValue=""}});
  // Executed in the isolated world of the tab the user explicitly picked.
  function readActivePage() {
    const A=globalThis.ShibanArticle;
    const selected=window.getSelection();
    const box=document.createElement("template");
    const visible=n=>{
      if(!n.getClientRects().length) return false;
      for(let p=n;p;p=p.parentElement){
        const s=getComputedStyle(p);
        if(s.visibility==="hidden"||s.display==="none"||s.opacity==="0"||p.hidden)return false;
      }
      return true;
    };
    if(selected&&selected.rangeCount&&!selected.isCollapsed) {
      box.content.append(selected.getRangeAt(0).cloneContents());
    } else {
      const exclude="nav,aside,form,header,footer,button,script,style,template,iframe,object,video,svg,[role=toolbar],[role=navigation],.toolbar,.sidebar,.toolbox,.template-list,.recommend,.rich_media_tool,#js_pc_qr_code";
      let content;
      for(const query of ["#js_content",".rich_media_content","[data-shiban-article]",".xiumi-content",".xiumi_article","[itemprop=articleBody]","article","main"]){
        const matches=Array.from(document.querySelectorAll(query)).filter(n=>visible(n)&&!n.closest(exclude));
        if(query==="main" && /(^|\.)xiumi\.us$/.test(location.hostname))continue;
        content=matches.sort((a,b)=>b.innerText.length-a.innerText.length)[0];
        if(content) break;
      }
      if(!content)return {error:"未能可靠识别正文。请在原网页选中正文后重新读取，或打开图文预览。"};
      let count=0;
      function visit(n,to,depth) {
        if(depth>120||++count>50000)throw Error();
        if(n.nodeType===3){to.append(n.data);return}
        if(n.nodeType!==1||n.matches(exclude)||n.hidden||n.getAttribute("aria-hidden")==="true")return;
        const css=getComputedStyle(n);
        if(css.visibility==="hidden"||css.display==="none"||css.opacity==="0")return;
        if(n.tagName==="IMG"){
          const src=[n.getAttribute("data-src"),n.getAttribute("data-original"),n.currentSrc,n.src].map(A.imageSrc).find(Boolean);
          if(src && !(n.width<=2 && n.height<=2 && n.complete)) {
            const img=box.content.ownerDocument.createElement("img");img.setAttribute("data-src",src);img.alt=n.alt;to.append(img);
          }
          return;
        }
        const tag=/^(P|MAIN|ARTICLE|SECTION|DIV|FIGURE|FIGCAPTION|BLOCKQUOTE|SMALL|BR|LI|H[1-6]|TD|TR|STRONG|EM)$/.test(n.tagName)?n.tagName:"span";
        const copy=box.content.ownerDocument.createElement(tag);
        const role=n.getAttribute("data-shiban-role");
        if(role)copy.setAttribute("data-shiban-role",role);
        copy.style.fontSize=css.fontSize;copy.style.fontWeight=css.fontWeight;
        to.append(copy);
        for(const child of n.childNodes)visit(child,copy,depth+1);
      }
      visit(content,box.content,0);
    }
    try {
      for(const img of box.content.querySelectorAll("img")){
        const val=img.getAttribute("data-src")||img.getAttribute("src");
        if(val && !A.imageSrc(val)) {
          const absolute=A.imageSrc(new URL(val,document.baseURI).href);
          if(absolute)img.setAttribute("data-src",absolute);
        }
      }
      const caption=document.querySelector("#activity-name,.rich_media_title")?.innerText.trim()||"";
      const result=A.fromHtml(box.innerHTML,caption);
      result.title ||= document.querySelector("meta[property='og:title']")?.content||document.title;
      result.author ||= document.querySelector("#js_name")?.innerText.trim()||"";
      return {doc:result};
    } catch {return {error:"没有读到完整的正文或图片，请选择正文后重试。"}}
  }
  async function captureTab(){
    if (location.protocol!=="chrome-extension:")return;
    $("install").hidden=true;
    const param=new URLSearchParams(location.search).get("tab");
    if(!param||!/^\d+$/.test(param))return;
    history.replaceState(null,"",location.pathname);
    notice("正在读取当前网页正文…");
    const target={tabId:Number(param)};
    let data;
    try {
      await chrome.scripting.executeScript({target,files:["article.js"]});
      const [result]=await chrome.scripting.executeScript({target,func:readActivePage});
      data=result.result;
    } catch {throw Error("无法读取该页面。请打开文章原网页，在加载完成后点击扩展。")}
    if(!data?.doc)throw Error(data?.error||"没有找到正文。");
    if(replaceDoc(A.normalize(data.doc)))notice("已读取文章，可编辑或导出 JSON。");
  }
  if(location.protocol==="https:")$("manage").hidden=false;
  fields();checkStorage();showThemes();run(captureTab)();
})();
