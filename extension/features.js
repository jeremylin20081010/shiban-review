"use strict";
const DesignPanel=(()=>{
  const dlg=$("designDialog"),prompt=$("designBrief"),messageBox=$("designMessage");
  let proposal=null,request=null,ready=false;
  function update(){
    const active=!!request;
    $("designRun").disabled=active||!ready||!prompt.value.trim();
    for(const id of ["designConfig","designChoose","designBrief","designUse","designSave"])$(id).disabled=active;
  }
  async function config(){
    const status=$("designModel");
    ready=false;update();
    try{
      const {url,model}=API.designConfig();
      status.textContent="正在确认本机密钥…";
      const has=await KeyStore.has(url.href);
      if(!dlg.open)return;
      ready=has;
      status.textContent=model+" · "+url.hostname+(has?" · 已记住密钥":" · 还未保存密钥");
    }catch{status.textContent="请先在 API 设置保存地址、模型和密钥。"}
    update();
  }
  function preview(t){
    const html=renderArticle({...doc,theme:t.id,options:{}},t);
    const v=t.design;
    proposal=t;
    $("designName").textContent=t.name;
    $("designColors").replaceChildren(...[v.accent,v.ink,v.muted,v.tint,v.paper].map(c=>{
      const swatch=document.createElement("span");swatch.style.backgroundColor=c;swatch.title=c;return swatch;
    }));
    $("designSummary").textContent="正文 "+v.bodySize+"px · 行距 "+v.leading+" · 图注 "+v.captionSize+"px · "+
      (v.gallery==="pairs"?"双图并排":"图片纵排")+" · "+(v.bodyFrame==="none"?"正文无框":v.bodyFrame==="section"?"连续正文共用底色":"正文顶部线条");
    $("designPreview").innerHTML=html;$("designPreview").scrollTop=0;
    $("designOutput").hidden=false;$("designOutput").scrollIntoView({block:"nearest"});
  }
  function open(value=null){
    proposal=null;messageBox.textContent="";$("designOutput").hidden=true;
    if(!dlg.open)show("designDialog");
    config();
    if(value)preview(Design.make(value));
  }
  on("designBtn",()=>open());
  on("designConfig",()=>API.open());
  $("settingsDialog").addEventListener("close",()=>{if(dlg.open)config()});
  dlg.addEventListener("close",()=>{
    request?.abort();request=proposal=null;
    $("designPreview").replaceChildren();$("designOutput").hidden=true;
  });
  prompt.addEventListener("input",update);
  on("designRun",async()=>{
    if(request||!prompt.value.trim()||!ready)return;
    const controller=new AbortController();
    try{
      const {url,model}=API.designConfig();
      if(!confirm("将设计要求发送到 "+url.origin+" 的 "+model+"，服务商可能计费。确认生成？"))return;
      request=controller;update();
      messageBox.textContent="模型正在设计模板，关闭窗口可放弃结果。";
      const result=await API.createTemplate(prompt.value.trim(),controller.signal);
      if(controller.signal.aborted||!dlg.open)return;
      preview(Design.make(result));
      messageBox.textContent="模型已返回有效模板。确认后才会替换当前排版。";
    }catch(e){
      if(!controller.signal.aborted)messageBox.textContent=e.message+(proposal?" 已保留上次预览。":" 当前稿未改动。");
    }finally{if(request===controller){request=null;update()}}
  });
  function save(t){
    if(!t?.design)return;
    download(ArticleIO.file(ShibanArticle.validateTheme(t.design)),t.name+"-模板.json");
  }
  on("designSave",()=>save(proposal));on("exportDesign",()=>save(theme()));
  on("designUse",()=>{
    if(!proposal||request)return;
    const old=custom.find(t=>t.design&&JSON.stringify(t.design)===JSON.stringify(proposal.design));
    const choice=old||proposal;
    change({...doc,theme:choice.id,options:{}},old?custom:[choice,...custom],true);
    dlg.close();message("已保存并套用「"+choice.name+"」，可撤销。");
  });
  on("designChoose",()=>$("designFile").click());
  $("designFile").onchange=async()=>{
    const f=$("designFile").files[0];$("designFile").value="";
    if(!f)return;
    try{
      if(f.size>65536)throw Error("请导入单独导出的模板 JSON。");
      const input=ShibanArticle.parseJSON(await f.text());
      if(!dlg.open||request)return;
      preview(Design.make(input));messageBox.textContent="已读取模板，未调用模型。";
    }catch(e){messageBox.textContent=e.message}
  };
  return {open};
})();

const ArticlePanel=(()=>{
  const dlg=$("articleDialog"),status=$("articleMessage"),raw=$("articleRaw");
  let selection=null,project=null,rich="",job=null,multi=[],volumes=null;
  const controls=["articleRead","articleParse","articleChoose","articleApply","articleSave","articlePick","articleRaw","articleSource","articleRepair","articleStyle"];
  function clear(){
    project=selection=volumes=null;multi=[];status.textContent="";
    $("articleBatch").hidden=true;$("articlePick").replaceChildren();
    $("articlePaper").replaceChildren();$("articlePaper").hidden=true;
    $("articleSummary").hidden=$("articlePick").hidden=true;
  }
  function start(){
    clear();raw.value=rich="";$("articleKind").textContent="支持同时选择一批解压后的 JSON 分卷。";
    if(!dlg.open)show("articleDialog");
    if(ext)loadTabs("articleSource").catch(()=>{if(dlg.open)status.textContent="网页列表读取失败，可粘贴或导入文件。"});
  }
  function lock(active){
    for(const id of controls)$(id).disabled=active;
  }
  async function task(work){
    if(job)return;
    const handle=new AbortController();job=handle;lock(true);
    try{await work(handle.signal)}
    catch(e){
      if(!handle.signal.aborted)status.textContent=(e.name==="TypeError"||e.name==="TimeoutError"?"读取未完成，请检查图片地址、网络或网页访问权限。":e.message)+" 当前稿未替换。";
    }finally{if(job===handle){job=null;lock(false)}}
  }
  dlg.addEventListener("close",()=>{
    job?.abort();job=null;lock(false);clear();raw.value=rich="";$("articleExcerpt").textContent="";
  });
  function previewArchive(box,original){
    box.replaceChildren();box.hidden=!original;
    if(!original)return;
    const host=document.createElement("div");
    WxArchive.build(original,host);
    box.append(host);box.scrollTop=0;
  }
  on("savedOriginal",()=>{
    if(!doc.original)return;
    try{previewArchive($("savedPaper"),doc.original);show("archiveDialog")}
    catch{message("当前原文过于复杂，无法安全显示，原始存档仍在。")}
  });
  $("archiveDialog").addEventListener("close",()=>$("savedPaper").replaceChildren());
  function stage(input){
    const p=ArticleIO.decode(input);
    const d=p.doc,n=d.blocks.filter(b=>b.type==="image").length,links=ArticleIO.remoteImages(d);
    let info=n?"图片已内嵌。":"";
    if(links.length){
      const hosts=[...new Set(links.map(b=>new URL(b.src).hostname))];
      info=links.length+" 张为外链。下载 JSON 将保留地址，导入工作台时才会从以下站点下载图片并内嵌。\n"+hosts.join("、");
    }
    const t=p.theme?.design?Design.make(p.theme.design):p.theme?.styles&&isColor(p.theme.color)?p.theme:null;
    const value=ArticleIO.pack(d,t);
    if(value.original&&input?.source){
      const source=input.source,date=WxLibrary.day(source.date),url=WxLibrary.link(source.url);
      if(date&&typeof source.account==="string"&&(url||source.temporary===true))
        value.source={date,url,account:source.account.slice(0,128),...(!url?{temporary:true}:{})};
    }
    try{previewArchive($("articlePaper"),value.original)}
    catch{$("articlePaper").hidden=true;info+=" 原文过于复杂，暂显示可编辑内容。"}
    $("articleStyle").hidden=!value.layout?.capture;
    $("articleRepair").hidden=!value.original?.images.some(im=>!im.dataUrl);
    const book=FlipPages.isAlbum(d.blocks);
    const title=d.blocks.find(b=>b.type==="title")?.text||(book?d.blocks[0].alt||"互动相册":"未命名图文");
    $("articleTitle").textContent=title;
    if(book){
      $("articleStats").textContent="互动相册 · "+d.blocks.length+" 页 · 四季目录 · 1 个 SVG";
      info+=" 导入后，点「SVG 点击翻页」试翻整册，写入时会合成一个 SVG。";
    }else{
      $("articleStats").textContent=d.blocks.length+" 项 · "+n+" 张图片 · "+photoGroups(d.blocks).list.length+" 条图注"+(value.layout.capture?.tree?" · 已保存原模板组件":value.layout.capture?" · 仅段落样式":"");
      const flips=FlipPages.plan(d.blocks);
      if(flips.enabled.length)$("articleStats").textContent+=" · "+flips.enabled.length+" 组 SVG 点击翻页";
      if(flips.issues.length)info+=" 有 "+flips.issues.length+" 处配对需检查，将保留原图。";
    }
    $("articleExcerpt").textContent=d.blocks.map((b,i)=>book?
      String(i+1).padStart(2,"0")+"　"+(b.alt||b.name||"图片"):
      b.type==="image"?"〔图片〕":"〔"+roles[b.type]+"〕 "+b.text).join("\n");
    $("articleImages").textContent=[value.original?WxArchive.summary(value.original)+"。原文存档会随稿件 JSON 一起导出。":"",info].filter(Boolean).join("\n");
    $("articleKeepRow").hidden=doc.theme==="auto"&&!Object.keys(doc.options).length;
    $("articleKeep").checked=!$("articleKeepRow").hidden&&!t&&d.theme==="auto"&&!Object.keys(d.options).length;
    $("articleSummary").hidden=false;project=p;selection=value;
    $("articleSummary").scrollIntoView({block:"nearest"});
  }
  function accept(text,mode){
    clear();
    const parsed=ArticleIO.parse(text,mode);
    if(parsed.template){dlg.close();DesignPanel.open(parsed.template);return}
    if(parsed.report){
      $("articleBatch").textContent=WxBrowser.volumeText(parsed.report,parsed.list?.length||1);
      $("articleBatch").hidden=false;
    }
    if(parsed.list){
      multi=parsed.list;
      $("articlePick").replaceChildren(...multi.map((item,i)=>new Option((i+1)+" · "+String(item?.title||"未命名推文").slice(0,90),String(i))));
      $("articlePick").hidden=false;stage(multi[0]);return;
    }
    stage(parsed.value);
  }
  async function openFiles(files){
    if(files.length<=1)return openFile(files[0]);
    if(!dlg.open)start();
    await task(async signal=>{
      clear();raw.value=rich="";
      const batch=await WxBrowser.openVolumes(files,signal,(i,n)=>{
        $("articleKind").textContent="正在核对分卷 "+i+" / "+n+" …";
      });
      signal.throwIfAborted();
      volumes=batch;
      $("articleKind").textContent="按需载入选中文章所在的分卷。";
      $("articleBatch").textContent=batch.label;$("articleBatch").hidden=false;
      const picker=$("articlePick");
      picker.replaceChildren(...batch.entries.map((item,i)=>new Option((i+1)+" · "+item.date+" · "+item.title.slice(0,90),String(i))));
      picker.hidden=false;
      stage(await batch.read(0,signal));
    });
  }
  async function openFile(file){
    if(!file)return;
    if(!dlg.open)start();
    await task(async signal=>{
      clear();
      if(/^report\.json$/i.test(file.name))throw Error("report.json 只有统计，请选择同目录下所有 collection-*.json 分卷。");
      if(file.size>ArticleIO.maxFile)throw Error("请选择 288 MB 以内的文件。");
      const value=await file.text();signal.throwIfAborted();
      raw.value=rich="";$("articleKind").textContent=file.name;
      accept(value,/\.html?$/i.test(file.name)?"html":"json");
    });
  }
  on("articleBtn",start);
  on("articleChoose",()=>$("articleFile").click());
  $("articleFile").onchange=()=>{const list=Array.from($("articleFile").files);$("articleFile").value="";openFiles(list)};
  raw.oninput=()=>{rich="";clear();$("articleKind").textContent="自动判断 JSON、HTML 和纯文本"};
  raw.onpaste=e=>{
    const html=e.clipboardData.getData("text/html"),text=e.clipboardData.getData("text/plain");
    if(raw.value.trim()||!html||/^[{\[]/.test(text.trim()))return;
    e.preventDefault();clear();rich=html;raw.value=text||"已读取图文";
    $("articleKind").textContent="已保留图文结构，修改文本会切换为纯文字。";
  };
  on("articleParse",()=>task(()=>accept(rich||raw.value,rich?"html":"auto")));
  $("articlePick").onchange=()=>task(async signal=>{
    project=selection=null;$("articleSummary").hidden=true;$("articlePaper").replaceChildren();
    const index=Number($("articlePick").value);
    status.textContent="正在载入第 "+(index+1)+" 篇…";
    const item=volumes?await volumes.read(index,signal):multi[index];
    signal.throwIfAborted();status.textContent="";stage(item);
  });
  on("articleRepair",()=>task(async signal=>{
    if(!selection?.original)return;
    if(!await WxBrowser.allowImages())throw Error("未授权图床，原文件和已内嵌图片不变。");
    const original=await WxArchive.repair(selection.original,signal,(i,n)=>{
      status.textContent="正在补齐本篇图片 "+i+" / "+n+" …";
    });
    signal.throwIfAborted();
    const before=selection.original.images.filter(im=>!im.dataUrl).length;
    const left=original.images.filter(im=>!im.dataUrl);
    stage({...selection,original});
    status.textContent="本篇已补 "+(before-left.length)+" 张。"+(left.length?"仍缺 "+left.length+" 张，"+[...new Set(left.map(im=>im.reason))].join("、")+"。":"")+
      "切换文章前请点「下载文章 JSON」保存，原分卷不会被覆盖。";
  }));
  on("articleStyle",()=>task(()=>{
    const cap=selection?.layout?.capture;
    if(!cap)return;
    previewTemplate({...cap,texts:selection.blocks.filter(b=>b.text).length});
    $("templateName").value=cap.name;
    dlg.close();show("captureDialog");$("result").scrollIntoView({block:"nearest"});
  }));
  on("articleRead",()=>task(async signal=>{
    const id=Number($("articleSource").value);
    clear();raw.value=rich="";
    if(!ext||!id)throw Error("请先在 Chrome 打开秀米或公众号图文。");
    const isWx=$("articleSource").selectedOptions[0]?.textContent.startsWith("微信 · ");
    const allow=isWx?await WxBrowser.allowImages():null;
    status.textContent="正在读取正文、图片和模板组件…";
    const tab=await chrome.tabs.get(id);
    if(!xiumi(tab.url)&&!wechat(tab.url))throw Error("页面已变化，请重新打开。");
    const results=await runOn(id,readProofPage,["article"],{allFrames:true});
    signal.throwIfAborted();
    const good=results.map(r=>r.result).filter(v=>v?.rows?.length||v?.assets?.length);
    const score=v=>v.priority*3+Math.log2(1+v.chars)+Math.log2(1+v.images);
    const best=good.sort((x,y)=>score(y)-score(x))[0];
    if(!best)throw Error("没有找到可靠正文。请打开图文预览，或复制正文到此窗口。");
    status.textContent=best.missed?"有 "+best.missed+" 张临时或受限图片无法读取，请核对。":"";
    const frame=results.find(entry=>entry.result===best);
    const capture=await WxBrowser.readLayout(id,frame.documentId,signal);
    const header={account:best.author||"",title:best.rows.find(row=>row.role==="title")?.text||""};
    const prepared=WxBrowser.prepare(best,header,capture);
    if(wechat(tab.url)){
      const allowed=allow??await chrome.permissions.contains({origins:WxArchive.hosts});
      prepared.article.original=await WxBrowser.archivePage(id,frame.documentId,signal,allowed);
    }
    stage(prepared.article);
    status.textContent=prepared.style;
  }));
  on("articleSave",()=>task(()=>{
    if(selection)download(ArticleIO.file(selection),(selection.title||"拾版文章").slice(0,64)+".json");
  }));
  on("articleApply",()=>task(async signal=>{
    if(!project)return;
    // Work on a fresh copy. A failed image fetch must leave both the
    // original draft and the reusable preview intact, including every URL.
    const p=ArticleIO.decode(selection);
    status.textContent="正在导入…";
    await ArticleIO.embed(p,signal,(i,n)=>status.textContent="正在内嵌外链图片 "+i+" / "+n+" …");
    signal.throwIfAborted();
    if($("articleKeep").checked){
      // Reuse a local choice, never a theme ID supplied by an external file.
      const local=theme();
      p.doc.options=doc.options;
      p.doc.theme=doc.theme;
      p.theme=custom.includes(local)?local:null;
    }
    importProject(p);
    dlg.close();message("已作为新稿导入，可撤销。原稿的送审链接未变。");
  }));
  return {openFile,openFiles,preview(value){start();stage(value)}};
})();
