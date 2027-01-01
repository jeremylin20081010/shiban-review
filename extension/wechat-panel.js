"use strict";
(()=>{
  const W=WxLibrary,B=WxBrowser,dlg=$("wxLibrary"),select=$("wxArticles"),I=WxIndex,offline=$("wxOffline");
  const R=WxRead;
  let originalView=false,accountMap=new Map(),work=null,job=null,shown=0,local=false,shelf=null;
  const identified=new Map();
  const selected=()=>job?.queue.results[Number(select.value)];
  const notice=(msg,bad=false)=>{
    $("wxStatus").textContent=msg;$("wxStatus").classList.toggle("wxError",bad);
  };
  function feedback(msg,bad=false){
    $("wxFeedback").textContent=msg;$("wxFeedback").classList.toggle("wxError",bad);
  }
  const lock=["wxShelf","wxReload","wxSeed","wxIdentify","wxReopen","wxSearch","wxLocal","wxOffline","wxClear","wxAddFeed","wxKeyword","wxStart","wxEnd","wxLinks","wxStartJob","wxContinue","wxImport","wxStyle"];
  function controls(){
    readerActions();
    for(const id of lock)$(id).disabled=!!work;
    for(const box of $("wxAccounts").querySelectorAll("input"))box.disabled=!!work||!!box.dataset.unavailable;
    $("wxPause").hidden=!work;
    $("wxReplace").disabled=!!work;
    if(job&&(job.queue.results.length||!job.done)&&!work)$("wxReplaceRow").hidden=false;
    $("wxContinue").hidden=!!work||!job||job.done;
    $("wxLinks").disabled=!!work||offline.checked;
    $("wxSearch").textContent=local||shelf||accountMap.size?"筛选":"读取并筛选";
    $("wxOverview").hidden=!job?.queue.results.length;
    if(job?.queue.results.length&&!work){
      const o=W.overview(job.queue.results);
      const sizes=o.bodyFontSizes.slice(0,4).map(x=>x.px+" px（"+x.count+" 篇）").join("、");
      $("wxSummary").textContent=o.accounts.map(a=>a.name+" "+a.count+" 篇").join(" · ")+"。每篇中位数为正文 "+o.medianBodyChars+" 字、"+o.medianImages+" 张图、"+o.medianHeadings+" 个小标题。"+(sizes?"检测到的正文字号有 "+sizes+"。":"没有足够的字号信息。");
    }
    $("wxStyle").disabled=!!work||!selected()?.layout?.capture;
    const busy=!!work||!job;
    $("wxJson").disabled=busy||!job.queue.results.length;
    $("wxZip").disabled=busy||!job.queue.results.length;
    $("wxSingle").disabled=!!work||!selected();
    $("wxJson").textContent=job?.queue.results.length?"合集 JSON（"+job.queue.results.length+" 篇）":"合集 JSON";
  }
  function detail(){
    if(!job)return "";
    const s=job.queue.summary(),pages=job.pages.length+(job.reader?job.reader.accounts.length-job.reader.next:0);
    const coverage=(job.history||[]).map(a=>a.name+" · "+a.source+" · 已索引 "+a.listed+" 篇"+(a.oldest?"（"+a.oldest+" 至 "+a.newest+"）":"")+(a.undated?"，"+a.undated+" 篇须核实日期":""));
    for(const r of job.history)if(r.source==="微信读书"){
      coverage.push(r.name+" · "+r.status+" · "+r.pages+" 页 · 范围内 "+r.inRange+" 篇 · 归档 "+r.archived+" 篇 · 失败 "+r.failed+" 篇");
    }
    const notes=coverage.concat(s.notes,s.errors.map(e=>(e.account+" "+(e.title||e.url||"文章")).trim()+" · "+e.reason));
    $("wxReport").hidden=!notes.length;$("wxIssues").textContent=notes.join("\n");
    const templates=job.queue.results.filter(a=>a.layout?.capture?.tree).length;
    const archived=job.queue.results.filter(a=>a.original?.html).length;
    const failure=s.errors.length?"\n最近失败 · "+s.errors.at(-1).reason:"";
    const within=job.reader?job.history.reduce((n,h)=>n+(h.inRange||0),0):0;
    return (within?"范围内 "+within+" 篇 · ":"")+"成功 "+s.success+" 篇 · 来自缓存 "+(job.reused||0)+" 篇 · 含原文 HTML "+archived+" 篇 · 含组件模板 "+templates+" 篇"+" · 范围外 "+s.outside+" · 重复 "+s.duplicates+" · 失败 "+s.errors.length+"\n待读 "+s.pending+" 篇 · 还有 "+pages+" 个账号待查"+failure;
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
    $("wxOrigin").hidden=!a.source.url;
    if(a.source.url)$("wxOrigin").href=a.source.url;
    else $("wxOrigin").removeAttribute("href");
    $("wxStyle").disabled=!!work||!cap;
    $("wxView").hidden=!a.original;
    $("wxView").textContent=originalView?"查看可编辑版":"查看原文排版";
    if(a.original){
      stats.unshift(WxArchive.summary(a.original));
      if(originalView)try{
        const host=document.createElement("div");
        host.style.contain="layout paint";
        WxArchive.build(a.original,host);
        paper.replaceChildren(host);paper.parentElement.scrollTop=0;
        $("wxStats").textContent="原文静态预览 · "+stats.join(" · ");
        return;
      }catch{stats.push("原文预览失败，已显示可编辑版")}
    }
    try{
      const t=document.createElement("template");
      t.innerHTML=renderArticle(p.doc,cap||builtin[0]);
      // Avoid contacting arbitrary remote image hosts on preview.
      for(const img of t.content.querySelectorAll("img")){
        if(img.src.startsWith("data:"))continue;
        const u=new URL(img.src);
        if(job.offline||u.protocol!=="https:"||!/(^|\.)(qpic\.cn|qlogo\.cn)$/.test(u.hostname)){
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
    accountMap.clear();$("wxAccounts").replaceChildren();feedback("");
  }
  function mode(useLocal){
    local=useLocal;resetSearch();$("wxKeyword").value="";
    $("wxLocalSource").hidden=!local;$("wxReadSource").hidden=local;
    $("wxShelf").setAttribute("aria-pressed",String(!local));
    $("wxLocal").setAttribute("aria-pressed",String(local));
  }
  function filter(){
    const rows=I.match([...accountMap.values()].map(x=>x.a),$("wxKeyword").value);
    for(const {box} of accountMap.values())box.parentElement.hidden=!box.checked;
    for(const a of rows){
      const el=accountMap.get(a.id).box.parentElement;
      el.hidden=false;$("wxAccounts").append(el);
    }
    readerActions();
    const n=[...accountMap.values()].filter(x=>x.box.checked).length;
    $("wxCount").textContent=accountMap.size+" 个公众号 · 已选 "+n+" 个";
    if(!rows.length)feedback(local?"本机没有匹配记录，可直接粘贴原文链接。":!shelf&&!accountMap.size?"先读取微信读书书架，或从一篇原文识别公众号。":"未匹配到公众号。换个关键词或用「从原文识别」。");
    else feedback("匹配 "+rows.length+" 个公众号 · 已勾选 "+n+" 个"+(n?"，筛选时保留已勾选项。":""));
  }
  function displayAccounts(list){
    const selectedIds=new Set([...accountMap.values()].filter(x=>x.box.checked).map(x=>x.a.id));
    resetSearch();
    for(const a of list){
      if(accountMap.has(a.id))continue;
      const box=document.createElement("input"),row=document.createElement("label"),info=document.createElement("span"),sub=document.createElement("small");
      box.type="checkbox";box.checked=selectedIds.has(a.id);
      info.textContent=a.name;
      const dates=(a.seeds||[]).map(x=>W.day(x.date)).filter(Boolean).sort();
      sub.textContent=local?"本机 "+a.seeds.length+" 篇"+(dates.length?" · "+dates[0]+" 至 "+dates.at(-1):""):
        a.label+" · 账号尾号 "+a.id.slice(7).slice(-5);
      box.onchange=filter;
      info.append(sub);row.append(box,info);$("wxAccounts").append(row);
      accountMap.set(a.id,{a,box});
    }
    filter();controls();
  }
  function renderShelf(){displayAccounts([...(shelf||[]),...identified.values()])}
  function setShelf(books){
    shelf=books;renderShelf();
    $("wxReload").textContent="刷新书架";
    const state=$("wxShelfState");
    state.hidden=false;state.textContent="书架可读 · "+books.length+" 个已识别的公众号";
  }
  function readerLink(entry,label="阅读页"){
    const href=R.readerUrl(entry);
    if(!href)return null;
    const link=document.createElement("a");
    link.href=href;link.target="_blank";link.rel="noopener noreferrer";
    link.textContent=label;link.title="仅在你点击时打开对应公众号的微信读书阅读页";
    return link;
  }
  // Keep the explicit shelf change out of selection, refresh, start and resume.
  // Scope consent to one named publisher and discard it on any rerender.
  function readerActions(){
    const area=$("wxReaderActions");
    area.replaceChildren();area.hidden=true;
    if(local||work)return;
    for(const {a,box} of accountMap.values()){
      if(!box.checked)continue;
      const entry=shelf?.find(b=>b.id===a.id);
      if(!entry&&!identified.has(a.id))continue;
      const card=document.createElement("div"),row=document.createElement("div"),text=document.createElement("span");
      row.className="wxRow";row.append(text);card.append(row);
      area.hidden=false;area.append(card);
      if(entry){
        text.textContent=entry.name+" · 已在书架";
        const link=readerLink(entry);
        if(link)row.append(link);
        continue;
      }
      text.textContent=a.name+(shelf?" · 未在书架中找到":" · 尚未核对书架");
      const button=document.createElement("button");button.className="outline";
      button.type="button";button.textContent="加入微信读书书架";row.append(button);
      button.onclick=()=>{
        const question=document.createElement("p"),yes=document.createElement("button"),no=document.createElement("button");
        question.textContent="把「"+a.name+"」（尾号 "+a.id.slice(7).slice(-5)+"）加入当前登录账号的微信读书书架？这会修改书架，已有的账号不会重复添加。";
        yes.type=no.type="button";yes.className="primary";yes.textContent="确认加入";
        no.className="text";no.textContent="取消";no.onclick=readerActions;
        row.replaceChildren(yes,no);card.prepend(question);
        yes.onclick=()=>{
          if(!yes.isConnected||work||local||!box.checked||!identified.has(a.id))return;
          action(async signal=>{
            await R.grant();signal.throwIfAborted();
            feedback("正在核对书架并添加「"+a.name+"」…");
            const books=await R.client(signal).join(a.id);
            signal.throwIfAborted();setShelf(books);
            const pending=job?.reader&&!job.done&&job.reader.accounts.some(x=>x.id===a.id);
            feedback("书架已确认「"+a.name+"」。"+(pending?"点「继续」恢复原批次，无需替换。":"选择日期后点「批量读取」。"));
            if(pending)refresh("书架已更新。点「继续」重新核对目录，保留已读文章。");
          },true);
        };
      };
    }
  }
  async function action(fn,searching=false){
    if(work)return;
    work=new AbortController();controls();
    try{await fn(work.signal)}
    catch(e){
      const msg=work.signal.aborted?"已暂停，已读文章仍可导出。":e.name==="TypeError"||e.name==="TimeoutError"?"网络或权限异常，请稍后再试。":e.message;
      if(searching)feedback(work.signal.aborted?"已停止读取。":msg,true);
      else{
        refresh(msg,true);
        // Bind recovery to the paused publisher, even if selections changed.
        const current=job?.reader?.accounts[job.reader.next];
        if(e.readerId&&current?.id===e.readerId&&!work.signal.aborted){
          const entry=shelf?.find(b=>b.id===e.readerId);
          const link=entry&&readerLink(entry,"打开「"+entry.name+"」阅读页");
          if(link)$("wxStatus").append(document.createElement("br"),link);
        }
      }
    }finally{work=null;controls()}
  }
  function loadShelf(){
    action(async signal=>{
      await R.grant();signal.throwIfAborted();
      $("wxShelfState").hidden=true;
      feedback("正在读取微信读书公众号…");
      const books=await R.client(signal).shelf();signal.throwIfAborted();
      setShelf(books);
      if(!books.length&&!identified.size)feedback("书架连接正常，未列出公众号。可以从一篇公开原文识别账号。");
    },true);
  }
  function search(){if(!local&&!shelf&&!accountMap.size)loadShelf();else filter()}
  function localList(){
    action(async signal=>{
      const list=await I.all();signal.throwIfAborted();
      displayAccounts(list.filter(a=>a.seeds?.length));
    },true);
  }
  function resetJob(next){
    $("wxReplaceRow").hidden=true;$("wxReplace").checked=false;
    job=next;shown=0;originalView=!!next.reader||next.queue.results.some(a=>a.original?.html);select.replaceChildren();
    $("wxView").hidden=true;$("wxPreview").replaceChildren();$("wxStats").textContent="";
    controls();refresh("正在准备文章…");
  }
  async function start(signal,resume){
    if(resume&&local&&job.reader)throw Error("请切回「微信读书」再点「继续」，保留本批结果。");
    if(resume&&local&&offline.checked&&!job.offline)throw Error("本批任务需要联网，已保持暂停。请先取消「仅用本机缓存」或返回微信读书。");
    const useReader=resume?!!job.reader:!local;
    const useCache=resume?!!job.offline:local&&offline.checked;
    const picked=[...accountMap.values()].filter(x=>x.box.checked).map(x=>x.a);
    const links=useReader||useCache?[]:W.links($("wxLinks").value);
    if(!resume&&!picked.length&&!links.length)throw Error(useReader?"先读取书架或识别账号，再勾选要读取的公众号。":"请勾选本机账号或粘贴有效的微信原文链接。");
    const period=resume?job.queue.summary().period:W.range($("wxStart").value,$("wxEnd").value);
    if(!resume&&job&&(job.queue.results.length||!job.done)&&!$("wxReplace").checked){
      $("wxReplaceRow").hidden=false;
      notice("当前还有采集结果或未完成的进度。请先导出需要的内容，再勾选「替换本批」开始新批次。",true);
      return;
    }
    let images=false;
    if(useReader){await R.grant();images=true}
    else if(!useCache)images=await B.allowImages();
    signal.throwIfAborted();
    if(!resume){
      const next=useReader?R.start(period,picked):W.batch(period,picked.map(a=>({...a,feed:false,label:"本机索引"})),links);
      next.offline=useCache;next.reused=0;resetJob(next);
    }
    const client=useReader?R.client(signal):null;
    if(useReader){
      refresh("正在核对微信读书书架…");
      $("wxShelfState").hidden=true;
      const books=await client.shelf();
      signal.throwIfAborted();
      setShelf(books);
    }
    const read=async(item,q,abort)=>{
      if(item.rid){
        const before=q.results.length;
        await B.collect(item,q,abort,true,client);
        if(q.results.length>before&&q.results.at(-1).source.url){
          try{await I.remember(q.results.at(-1),item.accountId)}
          catch{q.notes.push("本机空间或索引不可用，已读文章仍可直接导出。")}
        }
        return;
      }
      const saved=await I.cached(item);
      abort.throwIfAborted();
      if(saved&&(job.offline||!images||saved.original.images.every(x=>x.dataUrl))){
        const source=q.inspect(item,{...saved.source,title:saved.title,accountId:undefined});
        if(source){q.save(saved,{...saved.source,...source});job.reused++}
        return;
      }
      if(job.offline)throw Error("本机没有保存此篇正文");
      await new Promise(resolve=>setTimeout(resolve,1250));abort.throwIfAborted();
      const previous=q.results.length;
      try{await B.collect(item,q,abort,images)}
      catch(e){
        if(!saved||abort.aborted||e.pause)throw e;
        const source=q.inspect(item,{...saved.source,title:saved.title,accountId:undefined});
        if(source){q.save(saved,{...saved.source,...source});job.reused++;q.notes.push(saved.title+" · 重新读取失败，已使用缓存。")}
        return;
      }
      if(q.results.length>previous){
        try{await I.remember(q.results.at(-1),item.accountId)}
        catch{q.notes.push("本机空间或索引不可用，已读文章仍可直接导出。")}
      }
    };
    $("wxReplace").checked=false;
    if(useReader)await R.run(job,{client,signal,update:refresh,read});
    else await W.run(job,{read,signal,wait:async()=>{},update:refresh});
    const result=W.report(job);
    const partial=result.errors.length||result.archive.linkedImages||result.archive.templates<result.success;
    refresh(!result.success?"未归档到范围内的图文，请核对目录和日期。":partial?"本批已结束，部分正文、模板或图片未归档，请查看覆盖报告。":"本批已结束，可预览或导出。",!!partial||!result.success);
  }
  on("wxShelf",()=>{mode(false);renderShelf()});
  on("wxLocal",()=>{mode(true);localList()});
  on("wxReload",loadShelf);
  on("wxSearch",search);
  $("wxKeyword").onkeydown=e=>{if(e.key==="Enter"&&!e.isComposing){e.preventDefault();search()}};
  $("wxKeyword").oninput=()=>{if(local||shelf||accountMap.size)filter()};
  $("wxOffline").onchange=controls;
  on("wxIdentify",()=>action(async signal=>{
    feedback("正在核对微信原文中的公众号…");
    const a=await B.identify($("wxSeed").value,signal);signal.throwIfAborted();
    identified.set(a.id,a);$("wxSeed").value="";$("wxKeyword").value="";
    renderShelf();accountMap.get(a.id).box.checked=true;filter();
    feedback("已勾选「"+a.name+"」。可用日期和文章以微信读书返回的目录为准。");
  },true));
  on("wxAddFeed",()=>$("wxFeedFile").click());
  $("wxFeedFile").onchange=()=>{
    const file=$("wxFeedFile").files[0];$("wxFeedFile").value="";if(!file)return;
    action(async signal=>{
      if(file.size>8388608)throw Error("请导入不超过 8 MB 的单账号订阅。");
      const account=I.fileAccount(await file.text());
      signal.throwIfAborted();await I.save([account]);
      resetSearch();$("wxKeyword").value=account.name;
      displayAccounts((await I.all()).filter(x=>x.seeds?.length));
      feedback("新增或更新 "+account.seeds.length+" 条微信原文索引，跳过 "+account.invalid+" 条无效链接。");
    },true);
  };
  on("wxClear",()=>action(async()=>{
    if(!confirm("清空本机公众号目录、文章索引和正文缓存？保留工作台稿件、模板、密钥及当前批次。"))return;
    await I.clear();resetSearch();feedback("本机索引和正文缓存已清空。");
  },true));
  on("wxReopen",()=>$("wxFile").click());
  $("wxFile").onchange=()=>{
    const files=Array.from($("wxFile").files),file=files[0];$("wxFile").value="";if(!file)return;
    if(files.length>1){dlg.close();return ArticlePanel.openFiles(files)}
    if(/^report\.json$/i.test(file.name)){notice("report.json 是统计报告，请同时选中解压后的 collection-*.json 分卷。",true);return}
    action(async signal=>{
      if(file.size>ArticleIO.maxFile)throw Error("请选择不超过 288 MB 的分卷。");
      if(job&&(job.queue.results.length||!job.done)&&!confirm("打开合集会替换本批结果，继续吗？"))return;
      const raw=await file.text();signal.throwIfAborted();
      const loaded=B.reopen(raw);
      resetJob(loaded);refresh(loaded.volume+" · 当前稿保持不变。");
    });
  };
  on("wxOpen",()=>{
    if(!$("wxEnd").value){
      $("wxEnd").value=W.chinaDay();$("wxStart").value=W.chinaDay(Date.now()-29*86400000);
    }
    show("wxLibrary");controls();
  });
  on("wxStartJob",()=>action(signal=>start(signal,false)));
  on("wxContinue",()=>action(signal=>start(signal,true)));
  on("wxPause",()=>work?.abort());
  dlg.addEventListener("close",()=>work?.abort());
  on("wxView",()=>{originalView=!originalView;preview()});
  select.onchange=preview;
  const fileName=()=>{const p=job.queue.summary().period;return "公众号参考-"+p.start+"至"+p.end};
  function single(value,name){
    try{download(ArticleIO.file(value),name+".json")}
    catch{notice("合集超过容量或导出失败，请改用分篇 ZIP 或单篇 JSON。",true)}
  }
  on("wxJson",()=>action(async signal=>{
    const {files,report,separate}=B.collectionFiles(job);
    if(!separate){download(files[0],fileName()+".json");return}
    const archive=new JSZip();
    archive.file("report.json",JSON.stringify(report,null,2));
    files.forEach((file,i)=>archive.file("collection-"+String(i+1).padStart(3,"0")+".json",file));
    const blob=await archive.generateAsync({type:"blob"});
    signal.throwIfAborted();
    download(blob,fileName()+"-分卷.zip");
    refresh("已导出 "+job.queue.results.length+" 篇，共 "+files.length+" 卷。解压后同时选中所有 collection-*.json 打开整批。");
  }));
  on("wxSingle",()=>single(selected(),selected().title.slice(0,60)||"微信文章"));
  on("wxZip",()=>action(async signal=>{
    if(!job?.queue.results.length)throw Error("请先读取至少一篇正文。");
    const archive=new JSZip();
    archive.file("report.json",JSON.stringify(W.report(job),null,2));
    job.queue.results.forEach((a,i)=>{
      const name=String(i+1).padStart(4,"0")+".json";
      archive.file(name,ArticleIO.file(a));
    });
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
