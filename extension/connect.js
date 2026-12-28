"use strict";
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const xiumi=url=>/^https:\/\/(?:[\w-]+\.)*xiumi\.us\//i.test(url||"");
const wechat=url=>/^https:\/\/mp\.weixin\.qq\.com\//i.test(url||"");
let candidate;
async function loadTabs(dest){
  if(!ext)return;
  const select=$(dest),all=await chrome.tabs.query({url:["https://*.xiumi.us/*","https://mp.weixin.qq.com/*"]});
  const tabs=all.filter(t=>xiumi(t.url)||(dest!=="dest"&&wechat(t.url))).sort((a,b)=>b.lastAccessed-a.lastAccessed);
  const {sourceTab}=await chrome.storage.session.get("sourceTab");
  select.replaceChildren(...tabs.map(t=>new Option((xiumi(t.url)?"秀米 · ":"微信 · ")+(t.title||"未命名图文"),t.id)));
  if(!tabs.length)select.add(new Option("请先打开"+(dest==="dest"?"秀米图文编辑页":"秀米或微信文章"),""));
  else if(tabs.some(t=>t.id===sourceTab))select.value=sourceTab;
}
async function runOn(tabId,func,args=[],opts={}){
  return chrome.scripting.executeScript({target:{tabId,...opts},func,args});
}
async function focusTab(t){
  await chrome.tabs.update(t.id,{active:true});await chrome.windows.update(t.windowId,{focused:true});
}
function previewTemplate(res){
  if(!res?.styles||!Object.keys(res.styles).length)throw new Error("没有读到图文样式。请打开预览页，或复制正文后到这里粘贴。");
  candidate={id:crypto.randomUUID(),name:"抓取模板 "+(custom.length+1),color:isColor(res.color)?res.color:"#343d53",styles:safeStyles(res.styles)};
  candidate.composition=safeComposition(res.composition);
  candidate.tree=TemplateTree.sanitize(res.tree);
  if(!Object.keys(candidate.styles).length)throw new Error("未识别出可复用样式。");
  $("templateName").value=candidate.name;
  $("swatch").style.borderColor=candidate.color;
  $("swatch").textContent="已识别 "+res.texts+" 个文字样本，提取了"+Object.keys(candidate.styles).map(k=>roles[k]).join("、")+"的样式。";
  const layout=candidate.composition,h=layout?.heading,labels=[];
  if(h?.align==="center")labels.push("居中小标题");
  if(h?.box.includes("border-bottom:"))labels.push(h.box.includes("border-radius:")?"弧形底线":"标题底线");
  if(h?.ornament?.src)labels.push("原稿标题小图");
  if(layout?.lead)labels.push("开篇外框");
  if(layout?.body)labels.push(layout.body.join?"同节正文共用外框":"独立段落框");
  if(res.missingArt)labels.push("标题小图无法读取，已保留文字与边框");
  const blocks=TemplateTree.distribute(doc.blocks,candidate.tree);
  if(candidate.tree)labels.unshift(TemplateTree.describe(candidate.tree,blocks));
  else labels.unshift("未能完整识别组件，本次仅提取段落样式");
  $("structureInfo").textContent=labels.join(" · ");
  $("structurePreview").innerHTML=renderArticle({...doc,blocks,options:{}},candidate);
  $("structurePreview").scrollTop=0;
  $("result").hidden=false;$("capStatus").textContent="";
  $("result").scrollIntoView({block:"nearest"});
}
on("captureBtn",async()=>{
  $("result").hidden=true;$("capStatus").textContent="";$("url").value="";
  show("captureDialog");await loadTabs("source");
});
async function grab(mode){
  $("result").hidden=true;
  const status=$("capStatus");let home;
  try{
    home=await chrome.windows.getCurrent();
    let tabId=Number($("source").value),tab;
    if(mode==="url"){
      const url=new URL($("url").value.trim());
      if(url.protocol!=="https:"||url.username||url.password||(!xiumi(url.href)&&!wechat(url.href)))throw new Error("只支持 https 的微信文章或秀米链接。");
      const normal=await chrome.windows.getAll({windowTypes:["normal"]});
      if(!normal.length)throw new Error("请打开一个普通 Chrome 窗口后重试。");
      tab=await chrome.tabs.create({url:url.href,windowId:normal[0].id,active:true});
      tabId=tab.id;status.textContent="正在等待文章显示…";
      for(let i=0;i<32;i++){await sleep(500);tab=await chrome.tabs.get(tabId);if(tab.status==="complete")break}
      await sleep(1100);await loadTabs("source");$("source").value=String(tabId);
    }
    if(!tabId)throw new Error("没有可用的来源页，请先打开图文。");
    tab=await chrome.tabs.get(tabId);
    if(!xiumi(tab.url)&&!wechat(tab.url))throw new Error("页面地址发生变化，请重新选择。");
    if(mode==="pick"){
      status.textContent="请到原网页选择图文区域…";
      await focusTab(tab);
      const [picked]=await runOn(tabId,pickArea);
      if(!picked?.result)throw new Error("已取消选取。");
    }
    status.textContent="正在读取原模板的组件层级、插图位置和装饰…";
    await chrome.scripting.executeScript({target:{tabId,allFrames:mode!=="pick"},files:["inspect.js","capture-tree.js"]});
    let best;
    for(let i=0;i<(mode==="url"?6:mode==="pick"?1:3);i++){
      const r=await runOn(tabId,measurePage,[null,templateRules,mode],{allFrames:mode!=="pick"});
      const score=x=>Math.log2(1+x.texts)+(x.priority||0)*2+(x.tree?4:0)+(x.composition?.heading?3:0)+(x.composition?.body?2:0);
      best=r.map(o=>o.result).filter(Boolean).sort((a,b)=>score(b)-score(a))[0];
      if(best)break;await sleep(600);
    }
    previewTemplate(best);
  }catch(e){status.textContent=e.message.includes("Invalid URL")?"请输入有效的秀米或微信链接。":e.message}
  finally{if(home)await chrome.windows.update(home.id,{focused:true}).catch(()=>{})}
}
on("grab",()=>grab("auto"));on("pick",()=>grab("pick"));on("byUrl",()=>grab("url"));
$("templatePaste").onbeforeinput=e=>e.preventDefault();
$("templatePaste").ondrop=e=>e.preventDefault();
$("templatePaste").onpaste=e=>{
  e.preventDefault();e.stopPropagation();$("result").hidden=true;
  try{
    const raw=e.clipboardData.getData("text/html");
    if(!raw)throw new Error("剪贴板里没有带样式的图文，请在网页上选中图文后复制。");
    previewTemplate(clipboardStyle(raw));
  }catch(err){$("capStatus").textContent=err.message}
};
on("saveTheme",()=>{
  if(!candidate)return;
  candidate.name=$("templateName").value.trim()||candidate.name;
  change({...doc,blocks:TemplateTree.distribute(doc.blocks,candidate.tree),theme:candidate.id,options:{}},[candidate,...custom],true);
  $("captureDialog").close();message("模板已套用，后续文稿也将自动使用。");
});
function paperMode(){
  return doc.blocks.length>0&&(isAlbumPaper()||doc.blocks.every(b=>b.type==="image")||FlipPages.plan(doc.blocks).enabled.length>0);
}
function isAlbumPaper(){
  return typeof AlbumPages!=="undefined"&&AlbumPages.has(doc.blocks);
}
on("sendBtn",async()=>{
  const paper=paperMode(),book=isAlbumPaper(),flips=book?0:FlipPages.plan(doc.blocks).enabled.length;
  const images=doc.blocks.filter(b=>b.type==="image").length;
  $("ordinaryWrite").hidden=paper;
  $("ordinaryNotes").hidden=paper;
  $("flipWrite").hidden=$("checkPaper").hidden=!paper;
  const detail=book?"作为一个 SVG 插入。点目录照片选季，点页面往后翻。"+(doc.blocks[0].flip.book.menu?"点左下角「回目录」可重选。":"重开预览可重新选季。"):"一次粘贴 "+flips+" 组翻页和 "+(images-flips*2)+" 张普通图。"+(doc.blocks.length!==images?"文字按普通段落写入，不带模板装饰。":"");
  $("flipWrite").textContent=paper?"请在秀米新建空白图文，保持排版模式，关闭弹窗，不用点文字框。点击下方上传按钮后，拾版会把 "+images+" 张图上传到所选秀米账号，"+detail+"请保持页面不变。不会自动保存或发布。":"";
  $("write").textContent=paper?"上传配图并插入正文":"整篇插入光标处";
  $("writeStatus").textContent="";show("writeDialog");await loadTabs("dest");
});
on("refreshTabs",()=>loadTabs("dest"));
async function sendPaper(tab,checkOnly){
  const status=$("writeStatus");
  if(!/^https:\/\/(?:www\.)?xiumi\.us\/studio\/v5(?:[/?#]|$)/i.test(tab.url))throw Error("请选择秀米图文编辑器，不要选择预览或首页。");
  const parts=xiumiParts(doc);
  const book=parts.length===1&&parts[0].book;
  const flips=parts.filter(p=>p.svg).length;
  const images=book?parts[0].images:parts.filter(p=>p.photo).length+2*flips;
  if(parts.reduce((n,p)=>n+(p.svg||p.photo||p.text).length,0)>24000000)throw Error("配图较大，请用「SVG 点击翻页 → 图床组装」。");
  status.textContent=checkOnly?"正在核对当前秀米正文…":"正在检查空白稿、转存 "+images+" 张配图并核对正文。请勿关闭或切换稿件。";
  // A check sends only structure, animation settings and the text to compare.
  const input=checkOnly?parts.map(p=>p.svg?{...p,svg:p.svg.replace(/\s(?:xlink:)?href="[^"]+"/g,' href="picture"')}:p.photo?{photo:"picture"}:p):parts;
  let r;
  try{
    const [target]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:()=>location.href});
    if(!target?.documentId||target.result!==tab.url)throw Error();
    const [frame]=await chrome.scripting.executeScript({
      target:{tabId:tab.id,documentIds:[target.documentId]},world:"MAIN",func:pasteXiumiPaper,args:[input,checkOnly]
    });
    r=frame?.result;
  }catch{throw Error("未能完成与秀米的通信。请先检查稿纸，点「只核对正文」，不要重复上传。")}
  const counts="正文核对到 "+(r?.imgs||0)+" / "+images+" 张图、"+(r?.flips||0)+" / "+flips+(book?" 个整册 SVG 组件。":" 组翻页。");
  if(r?.ok){
    status.textContent=counts+(checkOnly?(book?"相册结构与导航设置吻合，请在手机预览核对图序、翻页和目录跳转。":"图文结构与动画设置吻合，仍请检查图片顺序和手机预览。"):"请在秀米保存，重开后点「只核对正文」，再到微信手机预览试翻。");
    return;
  }
  const errors={
    editor:"没有找到秀米图文正文。请打开新版图文排版页，等白色稿纸加载完再试。",
    unsupported:"当前编辑器不支持组件粘贴，未插入。可用「SVG 点击翻页 → 图床组装」。",
    format:book?"请核对相册的内嵌配图和目录跳转，确认图片齐全且不重复。":"请使用内嵌配图的文章 JSON，先在拾版确认图片齐全。",
    nonempty:"目标已有正文，未上传或插入。请新建空白图文，或点「只核对正文」。",
    focus:"请关闭弹窗、退出写作模式，点一下稿纸外的空白处，再回拾版。未上传或插入。",
    changed:"目标稿或编辑状态已变，已停止，未插入正文。",
    upload:"配图转存不完整，未插入正文。请检查秀米登录、图库容量和图片格式。已提交的图片可能留在图库。",
    build:"秀米没有生成完整的图文组件，未插入正文。",
    rejected:"秀米未接收组件粘贴。请先核对正文，勿重复写入。也可使用「图床组装」。",
    hidden:counts+"有些动画尚未显示。请等图片加载后再核对，勿重复插入。",
    unconfirmed:counts+(checkOnly?"未通过核对。没有上传或新增内容。":"未确认完整写入，请检查实际稿纸，勿重复插入。")
  };
  status.textContent=(errors[r?.reason]||"未确认正文，请先核对，勿重复插入。")+(r?.uploaded?" 已转存 "+r.uploaded+" 张。":"");
}
on("checkPaper",()=>deliver(true));
on("write",()=>deliver(false));
async function deliver(checkOnly){
  const status=$("writeStatus");
  const buttons=["write","checkPaper","refreshTabs","dest","sendBtn"].map(id=>$(id));
  if($("write").disabled)return;
  buttons.forEach(el=>el.disabled=true);
  let home;
  try{
    const tabId=Number($("dest").value);
    if(!tabId)throw new Error("请先打开秀米编辑页。");
    const tab=await chrome.tabs.get(tabId);
    if(!xiumi(tab.url))throw new Error("请选择秀米编辑页。");
    if(paperMode()===$("flipWrite").hidden)throw Error("稿件已变化，请重新打开写入窗口。");
    if(paperMode())return await sendPaper(tab,checkOnly);
    if(checkOnly)return;
    status.textContent="正在检查目标光标…";
    const check=async()=>(await runOn(tabId,editorReady,[],{allFrames:true})).filter(r=>r.result);
    let ready=await check();
    if(!ready.length){
      home=await chrome.windows.getCurrent();
      status.textContent="请在秀米正文中点选插入位置，按 Esc 可取消。";
      await focusTab(tab);
      const [picked]=await runOn(tabId,waitForCaret);
      if(!picked?.result)throw new Error("已取消，未写入图文。也可使用复制图文。");
      ready=await check();
    }
    if(ready.length!==1)throw new Error("未找到唯一的可编辑光标。请在秀米空白正文点一下，不要选中文字，再试一次。也可以直接复制图文。");
    const {html}=FlipPages.output(doc,theme());
    if(html.length>24000000)throw new Error("图文较大，请改用带图 Word 或复制图文。");
    const count=doc.blocks.filter(b=>b.type==="image").length;
    const icons=(html.match(/<img aria-hidden="true"/g)||[]).length+(theme().tree?0:theme().composition?.heading?.ornament?doc.blocks.filter(b=>b.type==="heading").length:0);
    const text=doc.blocks.filter(b=>b.text).map(b=>b.text);
    status.textContent="正在插入整篇图文并核对内容…";
    const [res]=await runOn(tabId,writeArticle,[html,text,count],{documentIds:[ready[0].documentId]});
    if(!res?.result?.ok)throw new Error("没有确认图文完整写入。请先在秀米检查是否已有部分内容，必要时撤销，再使用复制或导出 Word。");
    if(res.result.imgs<count+icons){
      status.textContent="文字已经插入，秀米可能过滤了部分标题装饰或配图。请在秀米预览中核对，避免重复插入。";
      return;
    }
    $("writeDialog").close();message("已在页面中检测到插入内容，请在秀米预览核对并保存。")
    await focusTab(tab);
  }catch(err){status.textContent=err.message;if(home)await chrome.windows.update(home.id,{focused:true}).catch(()=>{})}
  finally{buttons.forEach(el=>el.disabled=false)}
}
(async function initialize(){
  await API.restoreConfig();
  let work;
  try{work=await storage()}catch{$("saved").textContent="临时模式，请导出工程";$("saved").classList.add("warn")}
  if(work?.doc?.blocks?.length){
    doc=restoreDraft(work.doc);
    API.restoreReceipt(doc,work.apiRecord);
    custom=(work.custom||[]).map(t=>t.tree?{...t,tree:TemplateTree.sanitize(t.tree)}:t);
    $("saved").textContent="已保存到本机";
  }
  else doc=example();
  doc.offlineId??=newDraftId();
  render(true);
})();
