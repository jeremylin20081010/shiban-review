"use strict";
(()=>{
  const escape=escapeHTML,{categories,take,roleNames}=ProofCore;
  let source=null,result=null,pending=false,filter="all",active=null,refName="",warnings=[],generation=0;
  const ignored=new Set();
  let originalRows=[],dirty=false;
  // Bind a reference to the draft that was explicitly compared. Never
  // carry it to a different import or use a grabbed page as a live source.
  const identity=()=>doc?.offlineId||doc;
  const currentRef=()=>source?.kind==="current"&&source.draft===identity()&&
    source.report===result&&source.baseline===refText()?result?.ref||null:null;
  const recheck=installPreflight(currentRef,()=>{
    if(source?.kind!=="current")return;
    if(source.draft!==identity()){
      source=result=null;dirty=false;ignored.clear();active=null;clearReference();
      $("pfSetup").hidden=false;$("pfResults").hidden=true;
      $("pfDemo").hidden=false;$("pfChange").hidden=$("pfExport").hidden=true;
      return;
    }
    dirty=true;
  });
  const refText=()=>$("pfOriginal").value.trim();
  function sourceReady(){
    $("pfOnly").disabled=!source;$("pfStart").disabled=!source||!refText();
    $("pfRemoveRef").hidden=!refText();
    $("pfRefInfo").textContent=refText()?(refName||"粘贴原文")+" · "+ProofDiff.compact(refText()).length+" 字":"支持 .docx、.txt、.md，自动识别注释和图注";
    $("pfSelected").hidden=!source;
    $("pfSelected").innerHTML=source?svg("CheckCheck")+"<span>"+escape(take(source.rows[0].text,20))+"<small>"+escape(source.name)+" · "+source.rows.length+" 段 · "+source.chars+" 字</small></span>":"";
    $("pfHint").textContent=source?.kind==="web"?"末段　"+take(source.rows.at(-1).text,38):source?.note||
      (source?"已读取文字和版式，可重新抓取或粘贴替换。":"直接读取网页正文和样式，不截屏，不改动网页。");
  }
  function switchView(review){
    $("pfSetup").hidden=review;$("pfResults").hidden=!review;
    $("pfDemo").hidden=review;$("pfChange").hidden=$("pfExport").hidden=!review;
    $("pfStatus").textContent="";
    if(!review){sourceReady();if(ext)loadTabs("pfSource").catch(e=>$("pfStatus").textContent=e.message)}
  }
  async function task(label,work){
    if(pending)return;
    const run=++generation;
    pending=true;$("pfBusy").hidden=false;$("pfBusy").querySelector("strong").textContent=label;
    $("pfStatus").textContent="";
    try{
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      await work(()=>generation===run);
    }catch(e){
      if(generation===run){
        const err=e.message||"操作未完成，请重试。";
        if($("pfSetup").hidden)message(err,6200);else $("pfStatus").textContent=err;
      }
    }finally{if(generation===run){pending=false;$("pfBusy").hidden=true}}
  }
  function cleanLines(text){
    return text.split(/\r?\n/).map(t=>t.replace(/[\u200b\u2060\ufeff]/g,"").replace(/\u00a0/g," ").trim()).filter(Boolean);
  }
  function reference(){
    const ref=withDraftHints(cleanLines(refText()).map(text=>({text})),originalRows)
      .filter(r=>placeholder(r.text)===null&& !/^[-—_*·•=]{3,}$/.test(r.text))
      .map(({text,hint})=>({text:text.replace(/^#{1,5}\s+/,"").replace(/^>\s+/,""),hint:hint||(/^#{1,5}\s+/.test(text)?"heading":/^>\s+/.test(text)?"quote":"")}));
    if(!ref.length)throw new Error("原文中没有可核对的文字，请重新导入。");
    if(ref.length>2500||refText().length>120000)throw new Error("原文过长，请按章节分段校对。");
    return ref;
  }
  function plainRows(text){
    const rows=[];let blanks=0;
    for(const s of text.split(/\r?\n/)){
      const t=cleanLines(s)[0];
      if(!t){blanks++;continue}
      rows.push({text:t,blanks:rows.length?blanks:0,runs:[]});blanks=0;
    }
    return {rows,chars:rows.reduce((n,r)=>n+r.text.length,0),note:"只读到纯文字，无法判断字体、字号和段间距。"};
  }
  function accept(data,meta,automatic=true){
    if(data?.error)throw new Error(data.error);
    if(!data?.rows.length)throw new Error("没有读到正文。请打开图文预览，或直接复制正文到成稿框。");
    if(data.rows.length>2500||data.chars>120000)throw new Error("文章过长，请按章节分段校对。");
    source={...data,...meta};
    if(meta.kind==="current")source.draft=identity();
    dirty=false;sourceReady();recheck();
    if(automatic&&refText())compare();
    else if(!$("pfSetup").hidden)$("pfOriginal").focus();
  }
  function compare(only=false){
    if(!source)throw new Error("请先抓取或粘贴成稿。");
    result=ProofCore.audit(source.rows,only?null:reference());
    if(source.kind==="current"){
      source.report=result;source.baseline=refText();recheck();
    }
    ignored.clear();filter="all";active=result.issues[0]?.id??null;
    $("pfChangesOnly").checked=false;
    switchView(true);
    renderReport();
    $("pfRows").scrollTop=0;$("pfIssues").scrollTop=0;
    if(active!=null)focus(active,false);
  }
  function current(){
    const data=readProofPage("current",$("article"),doc.blocks.map(b=>b.type));
    accept(data,{name:"当前成稿",kind:"current"});
  }
  async function grab(mode,keepOnly=false){
    const old=source;
    return task("正在读取网页文字和段落样式…",async valid=>{
      let home;
      try{
        home=await chrome.windows.getCurrent();
        let tabId=mode==="again"||mode==="repick"?old.tabId:Number($("pfSource").value),tab;
        if(mode==="url"){
          let url;
          try{url=new URL($("pfUrl").value.trim())}catch{throw new Error("请输入完整的 HTTPS 文章链接。")}
          if(url.username||url.password||!xiumi(url.href)&&!wechat(url.href))throw new Error("仅支持秀米或微信公众号的 HTTPS 链接。");
          const [normal]=await chrome.windows.getAll({windowTypes:["normal"]});
          if(!normal)throw new Error("请先打开一个普通 Chrome 窗口。");
          tab=await chrome.tabs.create({url:url.href,active:true,windowId:normal.id});tabId=tab.id;
          for(let n=0;n<30&&valid();n++){await sleep(500);tab=await chrome.tabs.get(tabId);if(tab.status==="complete")break}
          await sleep(600);
        }
        if(!valid())return;
        if(!tabId)throw new Error("请先打开秀米预览或微信文章，也可以粘贴成稿。");
        tab=await chrome.tabs.get(tabId);
        if(!xiumi(tab.url)&&!wechat(tab.url))throw new Error("来源页已变化，请重新选择。");
        const picking=mode==="pick"||mode==="repick"||mode==="again"&&old.picking;
        if(picking){
          await focusTab(tab);
          const [picked]=await runOn(tabId,pickArea);
          if(!picked?.result)throw new Error("已取消选取，未替换上一次抓取的内容。");
        }
        let best,err;
        const attempts=picking?1:mode==="url"?8:4;
        for(let n=0;n<attempts&&valid();n++){
          const found=await runOn(tabId,readProofPage,[picking?"pick":"page"],{allFrames:!picking});
          err=found.find(v=>v.result?.error)?.result.error;
          const rank=r=>Math.log2(1+r.result.chars)+2.5*r.result.priority;
          best=found.filter(v=>v.result?.rows?.length).sort((a,b)=>rank(b)-rank(a))[0];
          if(best||err)break;
          if(n+1<attempts)await sleep(450);
        }
        if(!valid())return;
        if(!best)throw new Error(err||"未识别到正文。请确认上方选中的是正在编辑的图文页，或用「选取正文」直接点选稿纸。");
        if(mode==="url"){await loadTabs("pfSource");$("pfSource").value=String(tabId)}
        accept(best.result,{name:wechat(tab.url)?"微信文章":"秀米图文",tabId,documentId:best.documentId,kind:"web",picking},false);
        if(keepOnly||refText())compare(keepOnly);
      }finally{if(home)await chrome.windows.update(home.id,{focused:true}).catch(()=>{})}
    });
  }
  on("proofBtn",()=>{
    show("proof");
    if(dirty&&source?.kind==="current"){
      const report=$("pfSetup").hidden,only=!result?.ref;
      switchView(false);
      try{
        accept(readProofPage("current",$("article"),doc.blocks.map(b=>b.type)),{kind:"current",name:"当前成稿"},false);
        if(report)compare(only);
      }catch(e){source=null;sourceReady();recheck();$("pfStatus").textContent=e.message}
    }else if(!$("pfSetup").hidden)switchView(false);
  });
  $("proof").addEventListener("close",()=>{generation++;pending=false;$("pfBusy").hidden=true});
  on("pfRefresh",()=>loadTabs("pfSource"));
  on("pfGrab",()=>grab("page"));on("pfPick",()=>grab("pick"));on("pfLink",()=>grab("url"));
  $("pfUrl").addEventListener("keydown",e=>{if(e.key==="Enter")grab("url")});
  on("pfCurrent",()=>task("正在读取当前成稿…",current));
  on("pfRePick",()=>{if(source?.tabId)grab("repick",!result.ref)});
  on("pfAgain",()=>{
    if(source?.kind==="web")return grab("again",!result.ref);
    if(source?.kind==="current")return task("重新读取成稿…",()=>{
      accept(readProofPage("current",$("article"),doc.blocks.map(b=>b.type)),{kind:"current",name:"当前成稿"},false);compare(!result.ref);
    });
  });
  $("pfPaste").onbeforeinput=e=>e.preventDefault();
  $("pfPaste").ondrop=e=>e.preventDefault();
  $("pfPaste").onpaste=e=>{
    e.preventDefault();e.stopPropagation();
    const html=e.clipboardData.getData("text/html"),txt=e.clipboardData.getData("text/plain");
    task("正在提取文字和格式…",()=>{
      let data;
      if(html){
        data=clipboardStyle(html,box=>readProofPage("paste",box));
        if(data?.rows?.length)data.note="按粘贴时保留的格式检查，网页原有的部分样式可能已丢失。";
      }
      accept(data||plainRows(txt),{name:html&&data?"粘贴图文":"纯文字成稿",kind:"paste"});
    });
  };
  on("pfFileBtn",()=>$("pfFile").click());
  async function readFile(file){
    if(!file)return;
    return task("正在读取原文…",async valid=>{
      if(!isManuscript(file))throw new Error("请选择一份 .docx、.txt 或 .md 格式的原文。");
      const notes=[],rows=await readDraft(file,notes,true);
      if(!valid())return;
      const txt=rows.map(r=>r.text||"").join("\n");
      if(!txt.trim())throw new Error("原文没有可用文字。");
      $("pfOriginal").value=txt;originalRows=rows;refName=file.name;warnings=notes;sourceReady();
      if(source)compare();
    });
  }
  $("pfFile").onchange=()=>{readFile($("pfFile").files[0]);$("pfFile").value=""};
  $("pfRight").ondragover=e=>{if(e.dataTransfer.types.includes("Files")){e.preventDefault();$("pfRight").classList.add("pfDrag")}};
  $("pfRight").ondragleave=e=>{if(!$("pfRight").contains(e.relatedTarget))$("pfRight").classList.remove("pfDrag")};
  $("pfRight").ondrop=e=>{
    e.stopPropagation();e.preventDefault();$("pfRight").classList.remove("pfDrag");
    if(e.dataTransfer.files.length!==1){$("pfStatus").textContent="一次请拖入一份原文。";return}
    readFile(e.dataTransfer.files[0]);
  };
  $("pfOriginal").oninput=e=>{
    recheck();
    if(!refText())originalRows=[];
    refName="";warnings=[];sourceReady();
    if(e.inputType==="insertFromPaste"&&source&&refText())task("正在逐段比对…",()=>compare());
  };
  $("pfOriginal").onpaste=e=>{
    const t=e.clipboardData.getData("text/plain");
    if(!t)return;
    e.preventDefault();
    const area=$("pfOriginal");
    const pasted=pastedDraft(e.clipboardData.getData("text/html"));
    originalRows=area.selectionEnd-area.selectionStart===area.value.length?pasted:originalRows.concat(pasted);
    area.setRangeText(t,area.selectionStart,area.selectionEnd,"end");
    refName="";warnings=[];sourceReady();
    if(source&&refText())task("正在逐段比对…",()=>compare());
  };
  function clearReference(){$("pfOriginal").value="";originalRows=[];refName="";warnings=[];sourceReady();recheck()}
  on("pfRemoveRef",clearReference);
  on("pfStart",()=>task("正在逐段比对…",()=>compare()));
  on("pfOnly",()=>task("正在检查标点与排版…",()=>compare(true)));
  on("pfChange",()=>switchView(false));
  on("pfClear",()=>{
    source=result=null;ignored.clear();active=null;$("pfUrl").value="";clearReference();
    for(const id of ["pfRows","pfIssues","pfOverview","pfCaption","pfWarnings","pfHeaders","pfFilters"])$(id).replaceChildren();
    switchView(false);
  });
  on("pfDemo",()=>task("正在校对示例…",()=>{
    const demo=["春日自然观察活动","沿着溪流，我们第一次发现了树叶上细密的纹路。","请在周六上午 8:30 到校门口集合，自备饮用水。","同学们将用铅笔拓下叶脉，记录春天的颜色。","我们会在活动结束后，分享各自的观察手记。","请记得带上自己的笔记本，穿一双适合走路的鞋。","编辑｜山野观察社"];
    demo.splice(-1,0,"注：雨天改在自然教室集合。");
    const copy=demo.map(escape);
    copy[1]=copy[1].replace("，",",").replace("细密","细蜜");
    copy[2]=copy[2].replace("8:30","9:30");
    copy[3]=copy[3].replace("铅笔",'<span style="font-family:SimSun;font-size:21px">铅笔</span>');
    copy.splice(4,1);
    const html=copy.map((s,i)=>i===0?"<h1>"+s+"</h1>":'<p style="font-size:16px;line-height:1.8;margin:0 0 14px;'+(i===4?"text-align:center;line-height:1.2;":noteRe.test(s)?"font-size:12px;color:#82888f;":"")+'">'+s+'</p>').join("");
    $("pfOriginal").value=demo.join("\n");originalRows=[];refName="示例原文";warnings=[];
    accept(clipboardStyle(html,box=>readProofPage("paste",box)),{name:"示例成稿",kind:"demo"});
  }));
  const rangeId=ids=>ids.length?String(ids[0]+1)+(ids.length>1?"–"+(ids.at(-1)+1):""):"";
  const pos=q=>{
    const g=result.groups[q.group],labels=[];
    if(g.a.length)labels.push("原文 "+rangeId(g.a));
    if(g.b.length)labels.push("成稿 "+(q.row!=null?q.row+1:rangeId(g.b)));
    return labels.join(" · ");
  };
  function mark(text,marks,base,left,selected){
    const spans=[];
    for(const q of marks){
      const a=left?q.a:q.c,b=left?q.b:q.d;
      if(a==null||b==null||a>base+text.length||b<base)continue;
      const start=Math.max(0,a-base),end=Math.min(text.length,b-base);
      if(start===end&&a!==b)continue;
      spans.push({start,end,active:q.id===selected});
    }
    spans.sort((a,b)=>a.start-b.start||b.end-a.end);
    let str="",prev=0;
    for(const s of spans){
      let start=Math.max(prev,s.start);
      if(start>s.end)continue;
      str+=escape(text.slice(prev,start));
      if(start===s.end&&s.start===s.end)str+='<i class="pfGap" title="此处缺少文字"></i>';
      else if(start<s.end)str+='<mark'+(s.active?' class="pfHot"':"")+'>'+escape(text.slice(start,s.end))+'</mark>';
      prev=s.end;
    }
    return str+escape(text.slice(prev));
  }
  function cell(g,left,issueList=g.issues){
    const ids=left?g.a:g.b,items=left?result.ref:result.rows;
    if(!ids.length)return '<div class="pfAbsent">'+(left?"原文无此段":"成稿无此段")+'</div>';
    let offset=0;
    return '<div class="'+(left?"pfBefore":"pfAfter")+'">'+ids.map(i=>{
      const r=items[i],fmt=roleNames[r.role]||(left?"":"正文");
      const sample=!left&&r.family?" · "+r.family+" "+r.size+"px":"";
      const content=mark(r.text,issueList,offset,left,active);offset+=r.text.length;
      return `<div class="pfPara"><small>第 ${i+1} 段　${escape(fmt+sample)}</small><div>${content}</div></div>`;
    }).join("")+"</div>";
  }
  function allowed(q){return filter==="ignored"?ignored.has(q.id):!ignored.has(q.id)&&(filter==="all"||q.kind===filter)}
  function findings(){return result.issues.filter(allowed)}
  const byId=id=>result.issues.find(q=>q.id===id);
  const count=(kind="all")=>result.issues.filter(q=>!ignored.has(q.id)&&(kind==="all"||q.kind===kind)).length;
  function details(){
    const notes=result.ref?warnings.slice():[];
    if(source.note)notes.push(source.note);
    if(!result.ref)notes.push("未提供原文，未检查漏字、错字替换或段落增删。");
    if(result.limited)notes.push("部分段落差异过大，已按顺序比对，建议分段复核。");
    if(result.omitted)notes.push("超过显示上限，另有 "+result.omitted+" 条未展示，请缩小范围。");
    return notes.join(" ");
  }
  function renderReport(){
    const r=result;
    const title=r.ref?(r.diffCount?"发现 "+r.diffCount+" 处文案或标点差异":r.structural?"仅发现分段或空格差异":"文字与原文一致"):"标点与排版检查";
    $("pfOverview").textContent=title+"　·　"+(count()?count()+" 条待核对":"暂无待核对项");
    $("pfCaption").textContent=(r.ref?(refName||"原文")+" "+r.ref.length+" 段　↔　":"")+source.name+" "+r.rows.length+" 段　·　"+take(r.rows[0].text,31);
    $("pfHeaders").innerHTML=(r.ref?'<div><b>原文</b>　<span>应有内容</span></div>':"")+'<div><b>待校对成稿</b>　<span>已标出差异和疑点</span></div>';
    $("pfAgain").hidden=!["web","current"].includes(source.kind);
    $("pfRePick").hidden=source.kind!=="web"||source.picking;
    $("pfAgain").textContent=source.kind==="web"?(source.picking?"重新选取":"重新抓取"):"重读成稿";
    $("pfGrid").classList.toggle("pfSingle",!r.ref);
    $("pfWarnings").textContent=details();$("pfWarnings").hidden=!details();
    $("pfLocate").hidden=source.kind!=="web";
    const headers={all:"全部",...categories};
    $("pfFilters").innerHTML=Object.entries(headers).map(([key,name])=>`<button data-pf-filter="${key}" class="${filter===key?"pfOn":""}">${name}<span>${count(key)}</span></button>`).join("");
    $("pfIgnored").textContent=filter==="ignored"?"返回待核对":"已忽略 "+ignored.size;
    $("pfIgnored").disabled=!ignored.size&&filter!=="ignored";
    const list=findings();
    if(!list.some(q=>q.id===active))active=list[0]?.id??null;
    $("pfIssues").innerHTML=list.map(q=>`<div class="pfIssue pf-${q.kind}" data-issue="${q.id}">
      <button class="pfJump"><span class="pfWhere"><em>${q.compared?"原文差异":categories[q.kind]+"提示"}</em> ${pos(q)}</span>
      <b>${escape(q.title)}</b><span class="pfExplain">${escape(q.note)}</span></button>
      <button class="pfSkip text" data-ignore="${q.id}">${ignored.has(q.id)?"恢复":"忽略"}</button>
    </div>`).join("")||'<div class="pfNone">'+svg("CheckCheck")+"<b>"+(filter==="ignored"?"还没有忽略项":filter==="all"?"没有待核对项":"这一类没有待核对项")+'</b><small>规则提示仅供复核，原稿未被改动。</small></div>';
    $("pfRows").innerHTML=r.groups.map(g=>{
      const inside=g.issues.filter(allowed);
      if(!inside.length&&$("pfChangesOnly").checked)return "";
      return `<div class="pfTwins pfRow ${inside.length?"pfHas":""}" data-pair="${g.index}">${r.ref?cell(g,true,inside):""}${cell(g,false,inside)}</div>`;
    }).join("")||'<div class="pfNone">没有符合条件的段落</div>';
    focus(active,false,false);
  }
  function focus(id,scrollCard=true,scrollRow=true){
    const q=byId(id);active=id;
    $("proof").querySelectorAll(".pfActive").forEach(el=>el.classList.remove("pfActive"));
    const group=q&&result.groups[q.group];
    $("pfLocate").disabled=!group?.b.length;
    if(!q)return;
    const target=$("pfRows").querySelector('[data-pair="'+q.group+'"]');
    const card=$("pfIssues").querySelector('[data-issue="'+id+'"]');
    if(target){
      target.classList.add("pfActive");
      const inside=group.issues.filter(allowed);
      target.innerHTML=(result.ref?cell(group,true,inside):"")+cell(group,false,inside);
      if(scrollRow)(target.querySelector(".pfAfter .pfHot,.pfAfter .pfGap,.pfBefore .pfHot")||target).scrollIntoView({block:"center",inline:"nearest"});
    }
    if(card){card.classList.add("pfActive");if(scrollCard)card.scrollIntoView({block:"nearest"})}
  }
  function setFilter(next){
    filter=next;active=findings()[0]?.id??null;renderReport();$("pfIssues").scrollTop=0;
    if(active!==null)focus(active,false);else $("pfRows").scrollTop=0;
  }
  $("pfFilters").onclick=e=>{const key=e.target.closest("button")?.dataset.pfFilter;if(key)setFilter(key)};
  on("pfIgnored",()=>setFilter(filter==="ignored"?"all":"ignored"));
  $("pfChangesOnly").onchange=()=>{renderReport();focus(active,false)};
  $("pfIssues").onclick=e=>{
    const el=e.target.closest("[data-issue]");if(!el)return;
    const id=Number(el.dataset.issue);
    if(e.target.closest("[data-ignore]")){
      const list=findings(),idx=list.findIndex(q=>q.id===id);
      if(ignored.has(id))ignored.delete(id);else ignored.add(id);
      if(id===active)active=(list[idx+1]||list[idx-1])?.id??null;
      if(!ignored.size&&filter==="ignored")filter="all";
      renderReport();focus(active);return;
    }
    focus(id,false);
  };
  $("pfRows").onclick=e=>{
    const pair=e.target.closest("[data-pair]");if(!pair)return;
    const issue=result.groups[Number(pair.dataset.pair)].issues.find(allowed);
    if(issue)focus(issue.id,true,false);
  };
  on("pfLocate",async()=>{
    const issue=byId(active);if(!issue||!source?.tabId)return;
    const row=result.rows[issue.row??result.groups[issue.group].b[0]];
    if(!row)return;
    try{
      const t=await chrome.tabs.get(source.tabId);
      const [res]=await runOn(t.id,locateProofParagraph,[row.path,row.text],{documentIds:[source.documentId]});
      if(!res?.result)throw new Error();
      await focusTab(t);
    }catch{message("网页已变化或关闭，请重新抓取成稿。")}
  });
  on("pfExport",()=>{
    const r=result,style=`body{font:15px/1.8 "Microsoft YaHei",sans-serif;color:#28253e;margin:32px auto;padding:0 24px;max-width:1040px}h1{font-size:24px}small{color:#686681}section{break-inside:avoid;border-top:1px solid #dedde7;padding:18px 0}p{margin:7px 0}b{color:#5040ad}.pair{display:grid;grid-template-columns:repeat(auto-fit,minmax(255px,1fr));background:#f7f8fb;margin-top:13px}.pair>div{padding:14px;white-space:pre-wrap;overflow-wrap:anywhere}mark{background:#ffdfce;color:#812e04}.pfBefore mark{background:#d9f3e6;color:#135343}.pfGap{border-left:2px solid #c74730}.pfAbsent{color:#8b8284}@media(max-width:650px){body{padding:0 14px}.pair{display:block}}@media print{body{font-size:12px}mark{border-bottom:1px solid}}`;
    let body=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline'"><title>拾版 · 图文校对报告</title><style>${style}</style><body><h1>图文校对报告</h1><p>${escape($("pfCaption").textContent)}</p><p>${escape($("pfOverview").textContent)}，已忽略 ${ignored.size} 条。</p><p>${Object.entries(categories).map(([k,v])=>v+" "+count(k)).join("　·　")}</p><p>${escape(details())}</p><small>只列待复核项及所在段落。${r.ref?"每组依次为原文和成稿。":""}规则提示并非定论，请结合上下文判断。</small>`;
    for(const g of r.groups){
      const items=g.issues.filter(q=>!ignored.has(q.id));
      if(!items.length)continue;
      body+='<section>'+items.map(q=>'<p><b>'+escape(q.title)+'</b>　<small>'+pos(q)+'</small><br>'+escape(q.note)+'</p>').join("")+'<div class="pair">'+(r.ref?cell(g,true,items):"")+cell(g,false,items)+'</div></section>';
    }
    download(new Blob([body+"</body></html>"],{type:"text/html;charset=utf-8"}),"校对报告-"+take(r.rows[0].text,32)+".html");
    message("报告已导出，包含未忽略的问题和对应段落。");
  });
})();
