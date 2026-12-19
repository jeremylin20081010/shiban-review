"use strict";
(()=>{
  const W=WxLibrary,B=WxBrowser,dlg=$("wxLibrary"),select=$("wxArticles"),paid=$("wxPaid");
  let accountMap=new Map(),query="",next=null,work=null,job=null,shown=0;
  const selected=()=>job?.queue.results[Number(select.value)];
  const notice=(msg,bad=false)=>{
    $("wxStatus").textContent=msg;$("wxStatus").classList.toggle("wxError",bad);
  };
  const lock=["wxReopen","wxSearch","wxPaid","wxKey","wxMore","wxKeyword","wxStart","wxEnd","wxLinks","wxStartJob","wxContinue","wxCap","wxImport","wxStyle"];
  function controls(){
    for(const id of lock)$(id).disabled=!!work;
    for(const box of $("wxAccounts").querySelectorAll("input"))box.disabled=!!work;
    $("wxPause").hidden=!work;
    $("wxContinue").hidden=!!work||!job||job.done;
    $("wxContinue").textContent=job?.paid&&job.pages.length?"继续查询（收费）":"继续";
    $("wxOverview").hidden=!job?.queue.results.length;
    if(job?.queue.results.length&&!work){
      const o=W.overview(job.queue.results);
      const sizes=o.bodyFontSizes.slice(0,4).map(x=>x.px+" px（"+x.count+" 篇）").join("、");
      $("wxSummary").textContent=o.accounts.map(a=>a.name+" "+a.count+" 篇").join(" · ")+"。每篇中位数为正文 "+o.medianBodyChars+" 字、"+o.medianImages+" 张图、"+o.medianHeadings+" 个小标题。"+(sizes?"检测到的正文字号有 "+sizes+"。":"没有足够的字号信息。");
    }
    $("wxMore").hidden=!next;
    $("wxStyle").disabled=!!work||!selected()?.layout?.capture;
    const busy=!!work||!job;
    $("wxJson").disabled=busy||!job.queue.results.length;
    $("wxZip").disabled=busy||(!job.queue.errors.length&&!job.queue.results.length);
  }
  function detail(){
    if(!job)return "";
    const s=job.queue.summary(),pages=job.pages.length;
    const notes=s.notes.concat(s.errors.map(e=>(e.account+" "+(e.title||e.url||"文章")).trim()+" · "+e.reason));
    $("wxReport").hidden=!notes.length;$("wxIssues").textContent=notes.join("\n");
    return "成功 "+s.success+" · 范围外 "+s.outside+" · 重复 "+s.duplicates+" · 失败 "+s.errors.length+"\n待读 "+s.pending+" 篇 · 还有 "+pages+" 个账号待查";
  }
  function refresh(msg="",bad=false){
    const items=job?.queue.results||[];
    while(shown<items.length){
      const a=items[shown];select.add(new Option(a.source.date+" · "+a.source.account+" · "+a.title,String(shown++)));
      if(shown===1)preview();
    }
    select.hidden=$("wxTools").hidden=!items.length;
    notice([msg,detail()].filter(Boolean).join("\n"),bad);
  }
  function preview(){
    const a=selected();if(!a)return;
    const p=ArticleIO.decode(a),cap=a.layout.capture;
    const paper=$("wxPreview");
    const stats=[a.source.style,a.blocks.filter(b=>b.type==="image").length+" 张图",a.blocks.filter(b=>b.type==="heading").length+" 个小节"];
    $("wxOrigin").href=a.source.url;
    $("wxStyle").disabled=!!work||!cap;
    try{
      const t=document.createElement("template");
      t.innerHTML=renderArticle(p.doc,cap||builtin[0]);
      // Avoid contacting arbitrary remote image hosts on preview.
      for(const img of t.content.querySelectorAll("img")){
        if(img.src.startsWith("data:"))continue;
        const u=new URL(img.src);
        if(u.protocol!=="https:"||!/(^|\.)(qpic\.cn|qlogo\.cn)$/.test(u.hostname)){
          img.replaceWith(document.createTextNode("〔外链图片 · 请看原文〕"));continue;
        }
        img.referrerPolicy="no-referrer";img.loading="lazy";
      }
      paper.replaceChildren(t.content);
      if(!cap)stats.push("使用内置样式预览");
    }catch{
      paper.textContent=p.doc.blocks.map(b=>b.text||"〔图片〕").join("\n");stats.push("仅预览文字");
    }
    $("wxStats").textContent=stats.join(" · ");paper.parentElement.scrollTop=0;
  }
  function resetSearch(){
    query="";next=null;accountMap.clear();$("wxAccounts").replaceChildren();controls();
  }
  function displayAccounts(list){
    for(const a of list){
      const known=accountMap.get(a.id);
      if(known){if(a.seeds)known.a.seeds.push(...a.seeds);continue}
      const box=document.createElement("input"),row=document.createElement("label"),info=document.createElement("span"),sub=document.createElement("small");
      box.type="checkbox";info.textContent=a.name;sub.textContent=a.example||a.id;
      info.append(sub);row.append(box,info);$("wxAccounts").append(row);accountMap.set(a.id,{box,a});
    }
  }
  async function action(fn){
    if(work)return;
    work=new AbortController();controls();
    try{await fn(work.signal)}
    catch(e){
      const msg=work.signal.aborted?"已暂停，已读文章仍可导出。":e.name==="TypeError"||e.name==="TimeoutError"?"网络或权限异常，请稍后再试。":e.message;
      refresh(msg,true);
    }finally{work=null;controls()}
  }
  function cap(){
    const n=Number($("wxCap").value);
    if(!Number.isInteger(n)||n<1||n>100)throw Error("请设置 1 到 100 的历史列表查询上限。");
    return n;
  }
  async function access(isPaid,requests){
    if(isPaid&&!confirm("将向极媒发送搜索词或所选公众号 ID，最多请求 "+requests+" 次。按服务商实际价格计费，空结果也可能计费。确认继续？"))throw Error("已取消，没有调用付费服务。");
    if(!await B.grant(isPaid))throw Error("未授权该来源。可直接粘贴微信文章链接。");
    return isPaid?B.serviceKey($("wxKey").value):"";
  }
  async function remember(key){
    if(key&&$("wxKey").value.trim()){
      await KeyStore.remember(B.vault,key);$("wxKey").value="";
      $("wxKey").placeholder="已在本机加密保存，留空沿用";
    }
  }
  function search(more){
    action(async signal=>{
      const word=$("wxKeyword").value.trim(),api=paid.checked;
      if(!word)throw Error("请输入公众号名称或感兴趣的主题。");
      if(more&&(!next||word!==query))throw Error("关键词已变化，请重新搜索。");
      if(!more)resetSearch();
      const key=await access(api,1);signal.throwIfAborted();
      notice("正在查找相关公众号…");
      const cursor=more?next:api?"":1;
      if(api){
        const res=await B.request(key,{keyword:word,cursor},signal);
        signal.throwIfAborted();await remember(key);
        displayAccounts(res.rows);next=res.next!==cursor?res.next:"";
      }else{
        const res=await B.query(word,cursor,signal);signal.throwIfAborted();
        displayAccounts(W.publicAccounts(res.rows));next=res.more?cursor+1:null;
      }
      query=word;
      notice(accountMap.size?"找到 "+accountMap.size+" 个候选账号。勾选后按发布日期读取。":"未找到可识别的账号，请换关键词或粘贴文章链接。");
    });
  }
  async function start(signal,resume){
    const accounts=[...accountMap.values()].filter(x=>x.box.checked).map(x=>x.a);
    const manual=W.links($("wxLinks").value);
    if(!resume&&!(accounts.length||manual.length))throw Error("请勾选公众号，或粘贴有效的微信文章分享链接。");
    if(!resume&&$("wxLinks").value.trim()&&!manual.length)throw Error("未识别到有效微信原文链接，请用微信的「复制链接」。");
    const batch=resume?job:W.batch(W.range($("wxStart").value,$("wxEnd").value),accounts,manual,paid.checked);
    if(!resume&&job&&(job.queue.results.length||!job.done)&&!confirm("开始新批次会清空上一次的结果与进度。已下载需要保留的文章吗？"))return;
    if(resume&&batch.pages.length&&batch.paid!==paid.checked)throw Error("请切回原批次使用的查询方式后再继续。");
    const quota=batch.paid&&batch.pages.length?cap():10;
    const key=batch.pages.length?await access(batch.paid,quota):"";
    signal.throwIfAborted();
    if(!resume){
      job=batch;shown=0;select.replaceChildren();$("wxPreview").replaceChildren();$("wxStats").textContent="";
    }
    const page=async source=>{
      if(batch.paid){
        const result=await B.request(key,{account_id:source.id,cursor:source.next,page_size:100},signal);
        await remember(key);return result;
      }
      const data=await B.query(source.name,source.next,signal);
      return {rows:data.rows,next:data.more?source.next+1:null};
    };
    controls();refresh("开始读取已选范围…");
    await W.run(job,{page,read:B.collect,signal,quota,update:refresh,
      wait:kind=>new Promise(resolve=>setTimeout(resolve,kind==="list"?2100:1250))});
    refresh(job.done?"已处理本批可用结果。":"已达本批列表页数上限，点「继续」读取后续页。");
  }
  on("wxReopen",()=>$("wxFile").click());
  $("wxFile").onchange=()=>{
    const file=$("wxFile").files[0];$("wxFile").value="";if(!file)return;
    action(async signal=>{
      if(file.size>ArticleIO.limit)throw Error("请使用不超过 128 MB 的合集。");
      if(job&&(job.queue.results.length||!job.done)&&!confirm("打开合集会替换本批结果，继续吗？"))return;
      const raw=await file.text();signal.throwIfAborted();
      const loaded=B.reopen(raw);
      job=loaded;select.replaceChildren();shown=0;refresh("已载入本机合集，当前稿保持不变。");
    });
  };
  on("wxOpen",()=>{
    if(!$("wxEnd").value){
      $("wxEnd").value=W.chinaDay();$("wxStart").value=W.chinaDay(Date.now()-29*86400000);
    }
    show("wxLibrary");controls();$("wxKeyword").focus();
  });
  paid.onchange=()=>{
    resetSearch();$("wxBilling").hidden=!paid.checked;
    $("wxKey").value="";
    $("wxHint").textContent=paid.checked?"已选极媒，搜索与历史列表按次收费。":"免费公开搜索按文章署名找号，可能漏收。";
    if(paid.checked)KeyStore.has(B.vault).then(ok=>{if(ok)$("wxKey").placeholder="已在本机加密保存，留空沿用"}).catch(()=>{});
  };
  $("wxKeyword").onkeydown=e=>{if(e.key==="Enter"&&!e.isComposing)search(false)};
  on("wxSearch",()=>search(false));on("wxMore",()=>search(true));
  on("wxStartJob",()=>action(signal=>start(signal,false)));
  on("wxContinue",()=>action(signal=>start(signal,true)));
  on("wxPause",()=>work?.abort());
  dlg.addEventListener("close",()=>{work?.abort();$("wxKey").value=""});
  select.onchange=preview;
  const fileName=()=>{const p=job.queue.summary().period;return "公众号参考-"+p.start+"至"+p.end};
  function single(value,name){
    try{download(ArticleIO.file(value),name+".json")}
    catch{notice("合集超过容量或导出失败，请改用分篇 ZIP 或单篇 JSON。",true)}
  }
  on("wxJson",()=>single(W.collection(job),fileName()));
  on("wxSingle",()=>single(selected(),selected().title.slice(0,60)||"微信文章"));
  on("wxZip",()=>action(async signal=>{
    const archive=new JSZip();
    const index=job.queue.results.map((a,i)=>{
      const name=String(i+1).padStart(4,"0")+".json";
      archive.file(name,JSON.stringify(a));return {name,title:a.title,...a.source};
    });
    archive.file("index.json",JSON.stringify({report:W.report(job),index},null,2));
    const blob=await archive.generateAsync({type:"blob"});
    signal.throwIfAborted();download(blob,fileName()+".zip");
  }));
  on("wxImport",()=>{dlg.close();ArticlePanel.preview(selected())});
  on("wxStyle",()=>{
    const a=selected(),cap=a?.layout.capture;if(!cap)return;
    try{
      previewTemplate({...cap,texts:a.blocks.filter(b=>b.text).length});
      $("templateName").value=cap.name;
      dlg.close();show("captureDialog");
      $("result").scrollIntoView({block:"nearest"});
    }catch{notice("这套版式暂时无法套用当前稿，可导出原文或换一篇。",true)}
  });
})();
