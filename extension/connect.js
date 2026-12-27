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
on("sendBtn",async()=>{
  const n=FlipPages.plan(doc.blocks).enabled.length;
  $("flipWrite").hidden=!n;
  $("flipWrite").textContent=n?"将自动插入 "+n+" 组 SVG 点击翻页。插入后会检查页面结构，保存后仍请在手机预览中核对。":"";
  $("writeStatus").textContent="";show("writeDialog");await loadTabs("dest");
});
on("refreshTabs",()=>loadTabs("dest"));
on("write",async()=>{
  $("write").disabled=true;
  const status=$("writeStatus");
  let home;
  try{
    const tabId=Number($("dest").value);
    if(!tabId)throw new Error("请先打开秀米编辑页。");
    const tab=await chrome.tabs.get(tabId);
    if(!xiumi(tab.url))throw new Error("请选择秀米编辑页。");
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
    const {html,count:flips}=FlipPages.output(doc,theme());
    if(html.length>24000000)throw new Error("图文较大，请改用带图 Word 或复制图文。");
    const count=doc.blocks.filter(b=>b.type==="image").length;
    const icons=(html.match(/<img aria-hidden="true"/g)||[]).length+(theme().tree?0:theme().composition?.heading?.ornament?doc.blocks.filter(b=>b.type==="heading").length:0);
    const text=doc.blocks.filter(b=>b.text).map(b=>b.text);
    status.textContent="正在插入整篇图文并核对内容…";
    const [res]=await runOn(tabId,writeArticle,[html,text,count,flips],{documentIds:[ready[0].documentId]});
    if(flips&&res?.result?.flips!==flips){
      throw Error("秀米中仅确认 "+(res?.result?.flips||0)+" / "+flips+" 组点击动画，编辑器可能过滤了 SVG。请先检查已插入的内容，勿重复写入。可在「SVG 点击翻页」选择图床组装，或导出离线网页。");
    }
    if(!res?.result?.ok)throw new Error("没有确认图文完整写入。请先在秀米检查是否已有部分内容，必要时撤销，再使用复制或导出 Word。");
    if(res.result.imgs<count+icons){
      status.textContent="文字已经插入，秀米可能过滤了部分标题装饰或配图。请在秀米预览中核对，避免重复插入。";
      return;
    }
    if(flips)status.textContent="插入后检测到 "+flips+" 组 SVG 点击动画。请保存并重新打开草稿，确认手机预览可翻页。";
    else{$("writeDialog").close();message("已在页面中检测到插入内容，请在秀米预览核对并保存。")}
    await focusTab(tab);
  }catch(err){status.textContent=err.message;if(home)await chrome.windows.update(home.id,{focused:true}).catch(()=>{})}
  finally{$("write").disabled=false}
});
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
