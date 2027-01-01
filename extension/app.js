"use strict";
const $=id=>document.getElementById(id);
const on=(id,fn)=>$(id).addEventListener("click",fn);
const svg=n=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${symbols[n]}</svg>`;
const ext=location.protocol==="chrome-extension:"&&!!globalThis.chrome?.scripting;
document.body.classList.toggle("ext",ext);
$("mode").textContent=ext?"Chrome 插件版":"桌面本地版";
document.querySelectorAll("[data-icon]").forEach(i=>i.outerHTML=svg(i.dataset.icon));
document.querySelectorAll(".close").forEach(el=>el.onclick=()=>el.closest("dialog").close());
const show=id=>$(id).showModal();
const newDraftId=()=>crypto.randomUUID().replaceAll("-","");
let doc,custom=[],historyBack=[],historyNext=[],database,timer,saveRev=0,working=false;
let theme=()=>[...builtin,...custom].find(t=>t.id===(doc.theme==="auto"?styleChoice(doc.blocks):doc.theme))||builtin[0];
const title=()=>doc.blocks.find(b=>b.type==="title")?.text.slice(0,55)||filename(doc.name).slice(0,55)||"拾版图文";
function message(str,timeout=3600){
  let el=$("toast");clearTimeout(timer);(document.querySelector("dialog[open]")||document.body).append(el);
  el.textContent=str;el.hidden=false;timer=setTimeout(()=>{el.hidden=true},timeout);
}
async function busy(label,task){
  if(working)return;
  working=true;$("progress").textContent=label;$("busy").hidden=false;
  try{await task()}catch(e){console.warn(e);message(e.message||"处理失败，请检查文件。",6800)}
  finally{working=false;$("busy").hidden=true}
}
function storage(){
  return new Promise((resolve,reject)=>{
    let r=indexedDB.open("shiban",1);
    r.onupgradeneeded=()=>r.result.createObjectStore("local");
    r.onerror=()=>reject(r.error);r.onsuccess=()=>{
      database=r.result;
      let a=database.transaction("local").objectStore("local").get("work");
      a.onsuccess=()=>resolve(a.result);a.onerror=()=>reject(a.error);
    };
  });
}
function save(){
  let rev=++saveRev;
  function status(failed=false){
    if(rev!==saveRev)return;
    $("saved").classList.toggle("warn",failed);
    $("saved").textContent=failed?"未保存，请导出工程":"已保存到本机";
  }
  if(!database){status(true);return}
  $("saved").textContent="本地保存中…";
  try{
    const tx=database.transaction("local","readwrite");
    tx.objectStore("local").put({doc,custom,apiRecord:API.receipt(doc)},"work");
    tx.oncomplete=()=>status();tx.onabort=tx.onerror=()=>status(true);
  }catch{status(true)}
}
function change(d,templates=custom,reset=false){
  if((d.theme!==doc.theme||d.options!==doc.options)&&d.blocks!==doc.blocks&&API.receipt(doc)){
    const old=doc.blocks.filter(b=>b.type!=="image"),next=d.blocks.filter(b=>b.type!=="image");
    if(old.length===next.length&&old.every((b,i)=>b===next[i]))API.restoreReceipt(d,API.receipt(doc));
  }
  historyBack.push({doc,custom});if(historyBack.length>18)historyBack.shift();historyNext=[];
  doc=d;custom=templates;render(reset);save();
}
function undo(back=true){
  const [from,to]=back?[historyBack,historyNext]:[historyNext,historyBack];if(!from.length)return;
  to.push({doc,custom});({doc,custom}=from.pop());render();save();
}
on("undo",()=>undo());on("redo",()=>undo(false));
function templates(){
  let items=[{id:"auto",name:"智能匹配",desc:"按文稿内容自动选版"},...custom,...builtin];
  $("themes").innerHTML=items.map(t=>{
    const chosen=doc.theme===t.id,css=t.color?`style="--accent:${t.color};--thumb:${palette(t.color,.18)}"`:"";
    return `<div class="theme"><button class="${chosen?"selected":""}" data-theme="${t.id}" aria-pressed="${chosen}"><span class="thumb ${t.id}" ${css}>${t.color?"<em></em>":svg("WandSparkles")}</span><span class="name"><b>${escapeHTML(t.name)}</b><small>${escapeHTML(t.desc||"抓取的模板")}</small></span>${chosen?svg("Check"):""}</button>${custom.includes(t)?'<button data-delete="'+t.id+'" class="icon" title="移除模板">'+svg("Trash2")+'</button>':""}</div>`;
  }).join("");
}
$("themes").addEventListener("click",e=>{
  const b=e.target.closest("button");if(!b)return;
  if(b.dataset.delete){
    const id=b.dataset.delete;
    change(doc.theme===id?{...doc,theme:"auto",options:{}}:doc,custom.filter(t=>t.id!==id));message("模板已移除，可撤销。");
  } else if(doc.theme!==b.dataset.theme){
    const tree=custom.find(t=>t.id===b.dataset.theme)?.tree;
    change({...doc,blocks:TemplateTree.distribute(doc.blocks,tree),theme:b.dataset.theme,options:{}});
  }
});
function render(reset=false){
  const t=theme(),bs=doc.blocks;
  $("article").innerHTML=renderArticle(doc,t,true);
  $("fileLabel").innerHTML=svg("FileText")+"<span>"+escapeHTML(doc.name)+"</span>";
  $("demoTag").hidden=!doc.demo;
  $("savedOriginal").hidden=!doc.original;
  $("themeName").textContent=(doc.theme==="auto"?"智能匹配 · ":"已套用 · ")+t.name;
  const chars=bs.reduce((a,b)=>a+(b.text||"").replace(/\s/g,"").length,0),pics=bs.filter(b=>b.type==="image").length;
  $("stats").innerHTML=[[chars,"字"],[pics,"张图片"],[bs.filter(b=>b.type==="heading").length,"个小节"]].map(([n,s])=>`<div><b>${n}</b><small>${s}</small></div>`).join("");
  let n=0;
  $("toc").innerHTML=bs.map((b,i)=>["title","heading"].includes(b.type)?`<button data-go="${i}"><b>${b.type==="title"?"题":String(++n).padStart(2,"0")}</b><span>${escapeHTML(b.text)}</span></button>`:"").join("")||"<small>短稿按自然段排版</small>";
  $("undo").disabled=!historyBack.length;$("redo").disabled=!historyNext.length;
  const groups=photoGroups(bs).list,shared=groups.filter(g=>g.images.length>1);
  const missing=groups.filter(g=>!g.images.length).length,partial=groups.filter(g=>g.images.length&&g.images.length<g.scope.count);
  $("photoStatus").hidden=!shared.length;
  $("photoStatus").textContent=shared.length+" 组照片共用图注 · "+shared.reduce((sum,g)=>sum+g.images.length,0)+" 张图片。点图注可查看对应范围。";
  $("warnings").textContent=[...doc.warnings,...(missing?[missing+" 条图注还没有配图，已保留文字。可补充图片自动匹配。"]:[]),
    ...partial.slice(0,5).map(g=>"「"+bs[g.caption].text.slice(0,16)+"」应有 "+g.scope.count+" 张，已匹配 "+g.images.length+" 张。")].join(" ");
  FlipPanel.status(bs);
  $("exportDesign").hidden=!t.design;
  $("layoutInfo").hidden=!t.tree;
  $("templateChoice").hidden=!t.tree;
  $("templateMode").value=doc.options.templateMode==="source"?"source":"uniform";
  $("layoutInfo").textContent=t.tree?TemplateTree.describe(t.tree,bs,doc.options):"";
  API.status();
  const sample=$("article").querySelector('p[data-index="'+bs.findIndex(b=>b.type==="body")+'"]');
  $("color").value=doc.options.color||t.color;
  $("size").value=doc.options.size||parseFloat(sample?.style.fontSize)||16;
  $("line").value=doc.options.line||parseFloat(sample?.style.lineHeight)||1.9;
  $("sizeOut").value=$("size").value+"px";$("lineOut").value=$("line").value;
  templates();if(reset)$("scroller").scrollTop=0;
}
$("toc").onclick=e=>{let btn=e.target.closest("button");if(btn)$("article").querySelector('[data-index="'+btn.dataset.go+'"]').scrollIntoView({behavior:"smooth",block:"center"})};
for(let id of ["phone","wide"])on(id,()=>{
  $("paper").classList.toggle("phone",id==="phone");$("phone").classList.toggle("on",id==="phone");$("wide").classList.toggle("on",id==="wide");
});
for(let id of ["size","line","color"]){
  function options(){return {...doc.options,[id]:id==="color"?$(id).value:+$(id).value}}
  $(id).oninput=()=>{
    $("article").innerHTML=renderArticle({...doc,options:options()},theme(),true);
    if(id!=="color")$(id+"Out").value=$(id).value+(id==="size"?"px":"");
  };
  $(id).onchange=()=>change({...doc,options:options()});
}
$("templateMode").onchange=()=>{
  const options={...doc.options,templateMode:$("templateMode").value};
  change({...doc,options,blocks:TemplateTree.distribute(doc.blocks,theme().tree,options)});
};
on("resetStyle",()=>change({...doc,options:{},blocks:TemplateTree.distribute(doc.blocks,theme().tree)}));
const isColor=s=>typeof s==="string"&&/^#[0-9a-f]{6}$/i.test(s);
function importProject(data){
  if(data?.format!=="shiban-v1"||!Array.isArray(data.doc?.blocks)||!data.doc.blocks.length)throw new Error("无法识别该工程。");
  const d=data.doc,blocks=d.blocks.map(b=>{
    if(b.type==="image"){
      if(typeof b.src!=="string"||!imageURL.test(b.src))throw new Error("工程含外部图片或无效格式。");
      return {type:"image",name:String(b.name||"图片"),alt:typeof b.alt==="string"?b.alt.slice(0,1024):"",src:b.src,w:clamp(+b.w||640,1,50000),h:clamp(+b.h||420,1,50000),autoPlace:b.autoPlace===true,anchored:b.anchored===true,...FlipPages.read(b.flip)};
    }
    if(!Object.hasOwn(roles,b.type)||typeof b.text!=="string")throw new Error("存在无法识别的段落。");
    const scope={};
    if(b.type==="caption")for(const k of ["manualCount","photoCount"])if(Number.isInteger(b[k])&&b[k]>0&&b[k]<=6000)scope[k]=b[k];
    if(b.type==="heading"&&Number.isInteger(b.level)&&b.level>=1&&b.level<=6)scope.level=b.level;
    if(b.type==="credit"&&b.byline===true)scope.byline=true;
    if(b.type==="body"&&b.listItem===true)scope.listItem=true;
    if(isColor(b.color))scope.color=b.color;
    return {type:b.type,text:b.text,bold:!!b.bold,align:["center","left","right","justify"].includes(b.align)?b.align:"",size:+b.size?clamp(+b.size,11,38):null,...scope};
  });
  FlipPages.infer(blocks,!String(data.theme?.name||"").includes("全展开"));
  const opts=d.options||{},options={};
  if(opts.templateMode==="source")options.templateMode="source";
  if(opts.roleStyles){
    options.roleStyles={};
    for(const key of Object.keys(roles)){
      const s=opts.roleStyles[key];
      if(!s||["rule","image"].includes(key))continue;
      options.roleStyles[key]={align:["center","left","right","justify"].includes(s.align)?s.align:"",bold:s.bold===true,
        size:key!=="body"&&+s.size?clamp(+s.size,11,38):null};
    }
  }
  if(isColor(opts.color))options.color=opts.color;
  if(+opts.size)options.size=clamp(+opts.size,13,22);
  if(+opts.line)options.line=clamp(+opts.line,1.35,2.6);
  let chosen=["auto",...builtin.map(t=>t.id)].includes(d.theme)?d.theme:"auto",themes=custom;
  if(data.theme?.design){
    const t=Design.make(data.theme.design);
    const match=custom.find(x=>x.design&&JSON.stringify(x.design)===JSON.stringify(t.design));
    if(!match)themes=[t,...custom];
    chosen=(match||t).id;
  }else if(data.theme?.styles&&isColor(data.theme.color)){
    const t={id:crypto.randomUUID(),name:String(data.theme.name).slice(0,30),styles:safeStyles(data.theme.styles),color:data.theme.color};
    t.composition=safeComposition(data.theme.composition);
    t.tree=TemplateTree.sanitize(data.theme.tree);
    let match=custom.find(v=>v.name===t.name&&JSON.stringify(v.styles)===JSON.stringify(t.styles)&&v.color===t.color&&JSON.stringify(v.composition||null)===JSON.stringify(t.composition)&&JSON.stringify(v.tree||null)===JSON.stringify(t.tree));
    if(!match)themes=[t,...custom];
    chosen=(match||t).id;
  }
  const review={};
  for(const k of ["reviewId","offlineId"])if(typeof d[k]==="string"&&/^[a-f0-9]{32}$/.test(d[k]))review[k]=d[k];
  review.offlineId??=newDraftId();
  const original=d.original?WxArchive.validate(d.original):null;
  const paragraphs=ArticleIO.paragraphDetails(d.paragraphs);
  change(restoreDraft({...(original?{original}:{}),...(paragraphs?{paragraphs}:{}),name:String(d.name||"本地工程"),blocks,theme:chosen,options,...review,roleVersion:d.roleVersion,warnings:Array.isArray(d.warnings)?d.warnings.map(String):[]}),themes,true);
}
// Retain only the paragraph type of matching text. Pasting plain text,
// changing a line, or starting a new draft must not reuse unrelated styles.
function withDraftHints(rows,original){
  if(!original?.length)return rows;
  const key=s=>s.replace(/[\s\u200b\u2060\ufeff]/g,"");
  const index=new Map(),hints=draftRoles(original);
  for(const [i,r] of original.entries()){
    if(!r.text)continue;
    const id=key(r.text);
    if(!index.has(id))index.set(id,{types:[],next:0});
    index.get(id).types.push(hints[i]);
  }
  return rows.map(r=>{
    const entry=index.get(key(r.text)),hint=entry?.types[entry.next++];
    return hint?{...r,hint}:r;
  });
}
function pastedDraft(html){
  if(!html)return [];
  try{
    const data=clipboardStyle(html,box=>readProofPage("paste",box));
    return (data?.rows||[]).map(r=>{
      const main=r.runs.reduce((a,b)=>!a||b.to-b.from>a.to-a.from?b:a,null);
      const rgb=main?.color.match(/\d+/g);
      const ink=rgb?.length===3?"#"+rgb.map(x=>Number(x).toString(16).padStart(2,"0")).join(""):undefined;
      return {text:r.text,hint:r.role==="list"?"":r.role,list:r.role==="list",withImage:r.withImage,center:r.align==="center",bold:main?.weight>=600,size:main?.size,ink};
    });
  }catch{return []}
}
let pastedRows=[];
async function processFiles(files,text="",append=false,original=[]){
  const list=Array.from(files);if(!list.length&&!text.trim())return;
  if(list.some(f=>/\.(?:json|html?)$/i.test(f.name))){
    if(list.length>1&&list.every(f=>/\.json$/i.test(f.name)))return ArticlePanel.openFiles(list);
    if(list.length!==1)return message("请单独导入文章，或只选同一批 JSON 分卷。");
    return ArticlePanel.openFile(list[0]);
  }
  await busy("正在识别文稿，自动编排图文…",async()=>{
    if(list.some(f=>/\.shiban$/i.test(f.name))){
      if(list.length!==1)throw new Error("请单独打开一份拾版工程。");
      importProject(JSON.parse(await list[0].text()));return;
    }
    let manuscripts=list.filter(isManuscript),imgs=list.filter(isPicture).sort(byName),warnings=[];
    if(manuscripts.length+imgs.length!==list.length)throw new Error("请使用 .docx、.txt、.md 或常见图片。旧版 .doc 请先另存为 .docx。");
    if(manuscripts.length>1)throw new Error("一次可导入一份文稿和多张图片。");
    if(list.reduce((n,f)=>n+f.size,0)>250*1024*1024)throw new Error("请将整批文件控制在 250 MB 内。");
    const adding=append||(!manuscripts.length&&!text.trim()&&!doc.demo);
    let rows=manuscripts.length?await readDraft(manuscripts[0],warnings):withDraftHints(plain(text),original);
    if(adding){warnings=[...doc.warnings];rows=doc.blocks.map(b=>({...b}))}
    let pics=[];
    for(let f of imgs){
      $("progress").textContent="正在处理图片 "+(pics.length+1)+" / "+imgs.length;
      try{pics.push(await picture(f))}catch(e){warnings.push(e.message)}
    }
    if(adding&&!pics.length)throw new Error(warnings.join(" ")||"没有找到配图。");
    let blocks;
    if(adding){
      warnings=warnings.filter(w=>!w.startsWith("没有找到 "));
      blocks=arrange(rows,pics,warnings,true,theme().tree,doc.options);
    }else blocks=arrange(rows,pics,warnings,false,theme().tree,doc.options);
    if(!blocks.length)throw new Error(warnings.join(" ")||"没有可排版的正文或图片。");
    const name=adding?doc.name:(manuscripts[0]?.name||rows[0]?.text?.slice(0,36)||"图片集");
    change({...doc,blocks,warnings,name,demo:false,roleVersion:2,reviewId:adding?doc.reviewId:undefined,offlineId:adding?doc.offlineId:newDraftId()},custom,true);
    $("pasteDialog").close();$("draft").value="";pastedRows=[];$("batchPics").value="";$("imgLabel").textContent="选择配图（可选，可多选）";
    const notes=blocks.filter(b=>b.type==="note").length;
    message("已自动完成排版 · "+theme().name+(notes?" · "+notes+" 条注释":""));
  });
}
for(let [btn,input] of [["importBtn","uploads"],["openProject","project"],["morePics","photos"]]){
  on(btn,()=>$(input).click());
  $(input).onchange=()=>{const f=Array.from($(input).files);$(input).value="";processFiles(f,"",input==="photos")};
}
on("pasteBtn",()=>{show("pasteDialog");$("draft").focus()});
$("batchPics").onchange=()=>{$("imgLabel").textContent="已选择 "+$("batchPics").files.length+" 张图片，点击可重选"};
$("draft").onpaste=e=>{pastedRows=pastedDraft(e.clipboardData.getData("text/html"))};
on("compose",()=>{if(!$("draft").value.trim())return message("先粘贴要排版的文案。");processFiles($("batchPics").files,$("draft").value,false,pastedRows)});
document.addEventListener("paste",e=>{
  if(document.querySelector("dialog[open]")||e.target.matches("input,textarea"))return;
  const text=e.clipboardData.getData("text/plain"),files=[...e.clipboardData.files];
  if(text.trim()||files.length){e.preventDefault();processFiles(files,text,false,pastedDraft(e.clipboardData.getData("text/html")))}
});
document.addEventListener("dragover",e=>{
  if(!e.dataTransfer.types.includes("Files"))return;
  e.preventDefault();if(!document.querySelector("dialog[open]"))$("drag").hidden=false;
});
document.addEventListener("dragleave",e=>{if(!e.relatedTarget)$("drag").hidden=true});
document.addEventListener("drop",e=>{
  e.preventDefault();$("drag").hidden=true;if(!document.querySelector("dialog[open]"))processFiles(e.dataTransfer.files);
});
document.addEventListener("keydown",e=>{
  if(document.querySelector("dialog[open]"))return;
  if(e.key==="Escape")$("exportMenu").hidden=true;
  if(e.ctrlKey&&["z","y"].includes(e.key.toLowerCase())){e.preventDefault();undo(e.key.toLowerCase()==="z"&&!e.shiftKey)}
});
on("rerun",()=>{
  const warnings=[];
  const rows=doc.blocks.map((b,i)=>b.type==="image"?b:{text:b.text,hint:
    ["caption","note"].includes(b.type)&&sectionPhrase(b.text,doc.blocks[i+1])?"heading":
    ["note","caption","heading"].includes(b.type)?b.type:""});
  change({...doc,blocks:arrange(rows,[],warnings,false,theme().tree,doc.options),warnings},custom,true);message("已重新识别并自动排版。");
});
let index=0;
function readRoleStyle(){
  const key=$("role").value;
  $("scopeField").hidden=true;
  if(key==="caption"){
    const entry=doc.blocks[index],dir=captionScope(entry.text).before?1:-1;
    let count=0;
    while(doc.blocks[index+dir*(count+1)]?.type==="image")count++;
    if(count>1||entry.manualCount){
      const automatic=doc.blocks.slice();
      automatic[index]={...entry,type:"caption",manualCount:0,photoCount:0};
      const detected=photoGroup(automatic,index).images?.length||0;
      $("scopeField").hidden=false;
      $("captionRange").replaceChildren(new Option("自动判断（"+detected+" 张）",""),
        ...Array.from({length:count},(_,j)=>new Option((dir>0?"后面":"前面")+(j+1)+" 张",String(j+1))));
      $("captionRange").value=entry.manualCount?String(entry.manualCount):"";
    }
  }
  const shared=uniformMode(doc,theme());
  const b=shared?(doc.options.roleStyles?.[key]||{}):doc.blocks[index];
  $("roleScope").hidden=!shared;
  $("align").value=b.align||"";$("bold").checked=!!b.bold;
  $("blockSize").value=(shared&&key==="body"?doc.options.size:b.size)||"";
}
$("role").onchange=readRoleStyle;
$("role").innerHTML=Object.entries(roles).filter(([k])=>k!=="image").map(([k,v])=>`<option value="${k}">${v}</option>`).join("");
// Keep the last unfinished paragraph separately from the committed article.
let editEpoch=0;
function loadPendingText(i,b){
  const epoch=++editEpoch;
  const recover=$("recoverText"),status=$("pendingTextState");
  recover.hidden=true;status.textContent="";
  if(!doc.offlineId){doc={...doc,offlineId:newDraftId()};save()}
  if(!database)return;
  try{
    const req=database.transaction("local").objectStore("local").get("pendingText");
    req.onsuccess=()=>{
      const item=req.result;
      if(epoch!==editEpoch||!item||item.draft!==doc.offlineId||item.i!==i||item.original!==b.text||item.text===b.text)return;
      recover.hidden=false;status.textContent="上次有未完成的编辑";
      recover.onclick=()=>{$("blockText").value=item.text;recover.hidden=true;status.textContent="已恢复，请核对后点完成"};
    };
  }catch{status.textContent="无法读取暂存文字"}
}
$("blockText").addEventListener("input",()=>{
  const epoch=++editEpoch,status=$("pendingTextState");
  $("recoverText").hidden=true;status.textContent="正在暂存…";
  const failed=()=>{if(epoch===editEpoch)status.textContent="暂存失败，请先复制文字"};
  try{
    const tx=database.transaction("local","readwrite");
    tx.objectStore("local").put({draft:doc.offlineId,i:index,original:doc.blocks[index].text,text:$("blockText").value},"pendingText");
    tx.oncomplete=()=>{if(epoch===editEpoch)status.textContent="已暂存到本机 · 点完成后应用"};
    tx.onabort=tx.onerror=failed;
  }catch{failed()}
});
function edit(i){
  index=i;const b=doc.blocks[i],pic=b.type==="image";
  $("textFields").hidden=pic;$("imageFields").hidden=!pic;
  if(pic){$("photoPreview").src=b.src;$("replacePhoto").value=""}
  else{$("role").value=b.type;$("blockText").value=b.text;readRoleStyle();loadPendingText(i,b)}
  const group=photoGroup(doc.blocks,i);
  $("up").disabled=!group.start;$("down").disabled=group.end===doc.blocks.length;$("del").disabled=doc.blocks.length===1;
  $("up").title=group.images?group.images.length+" 张照片和图注一起上移":"上移";
  $("down").title=group.images?group.images.length+" 张照片和图注一起下移":"下移";
  show("editDialog");
}
$("article").onclick=e=>{const n=e.target.closest("[data-index]");if(n)edit(+n.dataset.index)};
$("article").onkeydown=e=>{if(e.key==="Enter")e.target.click()};
async function editAction(action){
  const blocks=doc.blocks.slice();let b=blocks[index],added;
  let options=doc.options;
  try{
    const prior=photoGroups(blocks);
    if(["up","down","del"].includes(action)){
      for(const g of prior.list)if(g.images.length&&!g.scope.count){
        const left=g.images.length-(action==="del"&&g.images.includes(index)?1:0);
        blocks[g.caption]={...blocks[g.caption],photoCount:left};
      }
      b=blocks[index];
    }
    if(action==="del")blocks.splice(index,1);
    else{
      if(b.type==="image"){
        let f=$("replacePhoto").files[0];if(f)b={...await picture(f),anchored:true,...FlipPages.read(b.flip)};
      }else{
        const sz=Number($("blockSize").value);
        const type=$("role").value,text=$("blockText").value.trim();
        const style={align:$("align").value,bold:$("bold").checked,size:sz?clamp(sz,11,38):null};
        if(uniformMode(doc,theme())){
          options={...options,roleStyles:{...options.roleStyles,[type]:style}};
          if(type==="body"){
            if(sz)options.size=clamp(sz,13,22);else delete options.size;
            style.size=null;
          }
          b={...b,type,text};
        }else b={type,text,...style};
        if(type===blocks[index].type)for(const key of ["listItem","level","byline"]){
          if(blocks[index][key]!=null)b[key]=blocks[index][key];
        }
        if(type==="caption"){
          const original=blocks[index],manualCount=$("scopeField").hidden?0:Number($("captionRange").value);
          b.manualCount=manualCount;
          b.photoCount=!manualCount&&!original.manualCount&&text===original.text?original.photoCount:0;
        }
        if(!b.text&&b.type!=="rule")return message("段落内容不能为空。");
      }
      blocks[index]=b;
      const {start,end}=photoGroup(blocks,index);
      if(["up","down"].includes(action)){
        const up=action==="up";
        const other=photoGroup(blocks,up?start-1:end);
        const dest=up?other.start:other.end-(end-start);
        if(dest>=0&&dest<=blocks.length-(end-start)){
          const moved=blocks.splice(start,end-start).map(v=>v.type==="image"?{...v,anchored:true,autoPlace:false}:v);
          blocks.splice(dest,0,...moved);
        }
      }
      if(action==="newBlock"){added=end;blocks.splice(end,0,{type:"body",text:""})}
    }
    change({...doc,blocks,options});$("editDialog").close();
    if(b.type!=="image"&&database){
      try{
        const store=database.transaction("local","readwrite").objectStore("local"),req=store.get("pendingText");
        req.onsuccess=()=>{if(req.result?.draft===doc.offlineId&&req.result?.i===index)store.delete("pendingText")};
      }catch{}
    }
    if(action==="newBlock"){edit(added);$("blockText").focus()}
  }catch(e){message(e.message)}
}
for(let id of ["apply","up","down","newBlock","del"])on(id,()=>editAction(id));
function exportFile(kind){
  return busy("正在生成文件…",async()=>{
    let data,base=title(),t=theme();
    if(kind==="json")data=ArticleIO.file(ArticleIO.pack(doc,t));
    else if(kind==="html"){
      data=new Blob([`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHTML(base)}</title><body style="max-width:680px;margin:26px auto">${FlipPages.output(doc,t).html}</body></html>`],{type:"text/html;charset=utf-8"});
    }else if(kind==="docx")data=await wordExport(doc,t);
    else if(kind==="zip"){
      if(!doc.blocks.some(b=>b.type==="image"))throw new Error("当前稿件没有图片。");
      const z=new JSZip();addImages(z,doc.blocks);data=await z.generateAsync({type:"blob"});
    }else if(kind==="shiban")data=new Blob([JSON.stringify({format:"shiban-v1",doc,theme:custom.includes(t)?t:null})],{type:"application/json"});
    download(data,base+"."+kind);
  });
}
on("exportBtn",()=>{$("exportMenu").hidden=!$("exportMenu").hidden});
$("exportMenu").onclick=e=>{let b=e.target.closest("button");if(b){$("exportMenu").hidden=true;exportFile(b.dataset.format)}};
document.addEventListener("click",e=>{if(!e.target.closest(".menuWrap"))$("exportMenu").hidden=true});
on("projectOut",()=>{$("writeDialog").close();exportFile("shiban")});
async function copy(){
  $("writeDialog").close();
  let html;
  try{html=FlipPages.output(doc,theme()).html}catch(err){message(err.message);return}
  const txt=doc.blocks.map(b=>b.type==="image"?"[图片]":b.text).join("\n\n");
  try{
    await navigator.clipboard.write([new ClipboardItem({"text/html":new Blob([html],{type:"text/html"}),"text/plain":new Blob([txt],{type:"text/plain"})})]);
  }catch{
    const handler=e=>{e.preventDefault();e.clipboardData.setData("text/html",html);e.clipboardData.setData("text/plain",txt)};
    document.addEventListener("copy",handler,{once:true});
    let ok=false;try{ok=document.execCommand("copy")}finally{document.removeEventListener("copy",handler)}
    if(!ok)return message("未获得复制权限，可导出离线网页后复制。");
  }
  message(FlipPages.plan(doc.blocks).enabled.length?"已复制 SVG 图文。粘贴后请在目标编辑器预览，检查点击效果。":"图文已复制。请在秀米正文粘贴，并核对样式与本地图片。",4800);
}
on("copyBtn",copy);on("copyAlt",copy);on("help",()=>show("helpDialog"));
