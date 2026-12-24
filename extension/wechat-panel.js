"use strict";
(()=>{
  const W=WxLibrary,B=WxBrowser,dlg=$("wxLibrary"),select=$("wxArticles"),I=WxIndex,offline=$("wxOffline");
  let originalView=false,accountMap=new Map(),query="",next=null,work=null,job=null,shown=0;
  const selected=()=>job?.queue.results[Number(select.value)];
  const notice=(msg,bad=false)=>{
    $("wxStatus").textContent=msg;$("wxStatus").classList.toggle("wxError",bad);
  };
  let retry=null;
  function feedback(msg,bad=false){
    $("wxFeedback").textContent=msg;$("wxFeedback").classList.toggle("wxError",bad);
    $("wxRecovery").hidden=!retry||!bad||offline.checked;
  }
  const lock=["wxAutoPages","wxTitleSearch","wxHistorySearch","wxCatalog","wxHistoryStart","wxHistorySource","wxNative","wxPing","wxInspect","wxPickLinks","wxOpenPage","wxReadPage","wxReopen","wxSearch","wxLocal","wxOffline","wxWeb","wxClear","wxAddFeed","wxMore","wxKeyword","wxStart","wxEnd","wxLinks","wxStartJob","wxContinue","wxImport","wxStyle"];
  function controls(){
    for(const id of lock)$(id).disabled=!!work;
    for(const box of $("wxAccounts").querySelectorAll("input"))box.disabled=!!work||!!box.dataset.unavailable;
    $("wxPause").hidden=!work;
    $("wxContinue").hidden=!!work||!job||job.done||!!job.filling;
    const missing=job?.timeline?.accounts.reduce((n,t)=>n+t.report.missing,0)||0;
    $("wxFillPanel").hidden=!!work||offline.checked||!job?.timeline||
      (!job.filling&&(!missing||job.queue.todo.length>0||job.pages.length>0));
    $("wxDirectFill").hidden=job?.timeline?.accounts.length!==1||job?.filling===true;
    $("wxExternalFill").hidden=job?.filling==="wechat";
    $("wxLinkFill").textContent=job?.filling==="wechat"?"继续读取补充链接":"用微信原文链接补全";
    $("wxFill").textContent=job?.filling?"继续补查已识别文章":"用搜狗微信补查 "+missing+" 篇";
    $("wxNative").disabled=$("wxWeb").disabled=$("wxHistoryStart").disabled=!!work||offline.checked;
    $("wxHistoryStart").hidden=!$("wxDesktop").open;
    $("wxStartJob").textContent=$("wxDesktop").open?"读取已勾选项":"批量读取";
    $("wxPickLinks").hidden=![...accountMap.values()].some(x=>x.a.rawLink);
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
    $("wxZip").disabled=busy||!job.queue.results.length;
    $("wxSingle").disabled=!!work||!selected();
    $("wxJson").textContent=job?.queue.results.length?"合集 JSON（"+job.queue.results.length+" 篇）":"合集 JSON";
  }
  function detail(){
    if(!job)return "";
    const s=job.queue.summary(),pages=job.pages.length+(job.timeline?job.timeline.accounts.length-job.timeline.next:0);
    const coverage=(job.history||[]).map(a=>a.name+" · "+a.source+" · 已索引 "+a.listed+" 篇"+(a.oldest?"（"+a.oldest+" 至 "+a.newest+"）":"")+(a.undated?"，"+a.undated+" 篇须核实日期":""));
    for(const {report:r} of job.timeline?.accounts||[]){
      coverage.push((r.name||"当前页")+" · "+r.status+" · "+r.pages+" 批列表"+(r.listOldest?"（"+r.listOldest+" 至 "+r.listNewest+"）":"")+" · 已识别 "+r.cards+" 篇 · 已定位 "+r.resolved+" 条链接 · 缺链接 "+r.missing+" 篇 · 不明确卡片至少 "+r.skipped+" 张");
      if(r.cards)coverage.push("微信列表直链 "+(r.direct||0)+" 篇 · 微信关联链接已归档 "+(r.related||0)+" 篇");
      if(r.inRange)coverage.push("范围内 "+r.inRange+" 篇 · 已归档 "+r.archived+" 篇 · 逐篇补查过 "+r.lookedUp+" 篇 · 翻页重试 "+(r.scrollRetries||0)+" 次");
      if(r.stopReason)coverage.push(r.stopReason);
      for(const gap of r.gaps||[])coverage.push(gap.date+" · "+gap.title+" · "+gap.reason);
    }
    const notes=coverage.concat(s.notes,s.errors.map(e=>(e.account+" "+(e.title||e.url||"文章")).trim()+" · "+e.reason));
    $("wxReport").hidden=!notes.length;$("wxIssues").textContent=notes.join("\n");
    const templates=job.queue.results.filter(a=>a.layout?.capture?.tree).length;
    const archived=job.queue.results.filter(a=>a.original?.html).length;
    const failure=s.errors.length?"\n最近失败 · "+s.errors.at(-1).reason:"";
    return "成功 "+s.success+" 篇 · 来自缓存 "+(job.reused||0)+" 篇 · 含原文 HTML "+archived+" 篇 · 含组件模板 "+templates+" 篇"+" · 范围外 "+s.outside+" · 重复 "+s.duplicates+" · 失败 "+s.errors.length+"\n待读 "+s.pending+" 篇 · 还有 "+pages+" 个账号待查"+failure;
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
    $("wxHistorySource").replaceChildren(new Option("当前主页或已打开的推文",""));
    $("wxNativeStatus").textContent="";
    query="";next=retry=null;feedback("");$("wxOpenPage").textContent="打开搜索页";accountMap.clear();$("wxAccounts").replaceChildren();controls();
  }
  function displayAccounts(list){
    for(const entry of list){
      let record=accountMap.get(entry.id);
      if(!record){
        const box=document.createElement("input"),row=document.createElement("label"),info=document.createElement("span"),sub=document.createElement("small");
        box.type="checkbox";info.textContent=entry.name;
        info.append(sub);row.append(box,info);$("wxAccounts").append(row);
        record={box,sub,a:{...entry,seeds:[]}};
        accountMap.set(entry.id,record);
      }
      const {a,box,sub}=record;
      const rows=new Map([...a.seeds,...entry.seeds||[]].map(x=>[W.identity(x.url),x]));
      a.seeds=[...rows.values()];
      const dates=a.seeds.map(x=>W.day(x.date)).filter(Boolean).sort();
      const range=dates.length?" · "+dates[0]+" 至 "+dates.at(-1):"";
      sub.textContent=[entry.example,a.label||"搜狗微信",a.seeds.length?a.seeds.length+" 篇"+range:a.passive?"可勾选，读取时查找链接":a.feed&&!offline.checked?"选中后更新订阅":"暂无可读链接"].filter(Boolean).join(" · ");
      sub.title=sub.textContent;
      if(!a.seeds.length&&!a.passive&&(!a.feed||offline.checked))box.dataset.unavailable="true";
      else delete box.dataset.unavailable;
    }
    controls();
  }
  async function action(fn,searching=false){
    if(work)return;
    work=new AbortController();controls();
    try{await fn(work.signal)}
    catch(e){
      const msg=work.signal.aborted?"已暂停，已读文章仍可导出。":e.name==="TypeError"||e.name==="TimeoutError"?"网络或权限异常，请稍后再试。":e.message;
      if(searching)$("wxOpenPage").textContent=e.verify?"查看验证页":"打开搜索页";
      if(searching)feedback(work.signal.aborted?"已停止搜索。":msg,true);
      else refresh(msg,true);
    }finally{work=null;controls()}
  }
  function search(more=false,mode="auto"){
    action(async signal=>{
      const word=$("wxKeyword").value.trim();
      if(more&&(!next||word!==query))throw Error("关键词已变化，请重新搜索。");
      const local=mode==="local"||offline.checked;
      const web=!local&&!!word&&$("wxWeb").checked;
      const resume=mode==="open"||mode==="read";
      const cursor=resume&&retry?.word===word?retry.cursor:more?next:1;
      if(!more&&!resume)resetSearch();
      query=word;
      const messages=[];
      feedback(local?"正在查询本机索引…":"正在查询免费目录与本机索引…");
      const allowed=local?false:await B.grant(!resume&&!more,web).catch(()=>false);
      signal.throwIfAborted();
      if(!more&&!resume){
        if(allowed){
          const missed=await I.update(signal);
          if(missed.length)messages.push(missed.join("、")+" 暂时不可用，沿用本机目录。");
        }else if(!local)messages.push("未获网络权限，仅显示本机记录。");
      }
      const accounts=await I.all();
      signal.throwIfAborted();
      if(!more&&!resume){
        const list=mode==="local"?accounts.filter(x=>x.seeds.length):accounts;
        displayAccounts(I.match(list,word));
      }
      if(web&&allowed){
        retry={word,cursor};
        if(mode==="open"){
          const existing=await B.openSearch(word,cursor);
          feedback(existing==="retained"?"请在原搜索页完成验证后点「读取此页」。":"请在搜狗微信用相同关键词搜文章，看到结果后点「读取此页」。",true);
          return;
        }
        feedback("目录命中 "+accountMap.size+" 个账号，正在补充公开搜索结果…");
        let data;
        try{data=await (mode==="read"?B.readOpened:B.query)(word,cursor,signal)}
        catch(e){
          signal.throwIfAborted();
          $("wxOpenPage").textContent=e.verify?"查看验证页":"打开搜索页";
          feedback([...messages,"目录命中 "+accountMap.size+" 个账号。搜狗补充失败，仍可使用已有记录。",e.message].join(" "),true);return;
        }
        signal.throwIfAborted();
        const cards=W.publicAccounts([...data.rows,...(data.unlinked||[])],word).map(a=>({...a,id:"search:"+a.id,label:"搜狗微信"}));
        const publicRows=cards.filter(a=>a.seeds.some(x=>W.link(x.url)));
        if(publicRows.length)await I.save(publicRows);
        const known=new Map(accounts.map(a=>[a.id,a]));
        for(const a of cards)if(known.has(a.id))a.seeds.push(...known.get(a.id).seeds);
        displayAccounts(cards);
        next=data.more?cursor+1:null;retry=null;
        messages.push("搜狗本页 "+data.rows.length+" 条文章链接。");
      }
      feedback([...messages,accountMap.size?"共 "+accountMap.size+" 个候选，请按来源勾选。":"当前来源没有匹配项。可导入订阅或补充微信原文链接。"].join(" "),!accountMap.size);
    },true);
  }
  async function start(signal,resume,history=false,fill=false){
    if(history&&offline.checked)throw Error("请关闭仅用本机缓存后读取微信历史。");
    const picked=[...accountMap.values()].filter(x=>x.box.checked);
    const names=picked.filter(x=>x.a.passive).map(x=>x.a.name);
    const accounts=picked.filter(x=>!x.a.rawLink&&!x.a.passive).map(x=>({...x.a,feed:x.a.feed&&!offline.checked}));
    const manual=W.links($("wxLinks").value);
    for(const item of picked)if(item.a.rawLink)manual.push(item.a.seeds[0].url);
    if(!resume&&!history&&!(accounts.length||manual.length||names.length))throw Error("请勾选公众号，或粘贴有效的微信文章链接。");
    if(!resume&&!history&&$("wxLinks").value.trim()&&!manual.length)throw Error("未识别到有效微信原文链接。");
    const batch=resume?job:W.batch(W.range($("wxStart").value,$("wxEnd").value),history?[]:accounts,history?[]:manual);
    if(!resume&&job&&(job.queue.results.length||!job.done)&&!confirm("开始新批次将替换当前结果和进度。继续吗？"))return;
    if(resume&&batch.offline!==offline.checked)throw Error("请恢复原批次的缓存选项，或新建批次。");
    if(!resume&&(history||names.length)){
      const selected=history?[$("wxHistorySource").value]:names;
      WxHistory.create(batch,selected,$("wxCatalog").checked);
      // Public links explicitly provided by the author or returned from the
      // matching WeChat search. No clipboard or other browser tabs are read.
      batch.timeline.seeds=history?manual:[];
      batch.timeline.publicHints=[...accountMap.values()].filter(x=>x.a.rawLink)
        .map(x=>({title:x.a.name,url:x.a.seeds[0]?.url}));
    }
    if(batch.timeline&&!fill){
      batch.timeline.auto=$("wxAutoPages").checked;
      batch.timeline.titles=$("wxTitleSearch").checked;
      batch.timeline.web=$("wxHistorySearch").checked;
      batch.timeline.catalog=$("wxCatalog").checked;
    }
    let images=false,lookup=null,online=false;
    if(fill){
      if(!batch.timeline||offline.checked)throw Error("请关闭仅用本机缓存后再补查。");
      if(fill==="wechat"){
        if(!W.links($("wxLinks").value).length&&batch.filling!=="wechat"){
          $("wxLinkBox").open=true;
          throw Error("请在「补充微信原文链接」中粘贴本公众号的公开图文链接，再点「用微信原文链接补全」。");
        }
        images=await B.allowImages().catch(()=>false);
      }else{
        if(!await B.grant(false,true))throw Error("未授权搜狗微信。原列表和已读文章仍保留。");
        lookup=B.query;
        images=!!(await globalThis.chrome?.permissions?.contains?.({origins:WxArchive.hosts}));
      }
    }else{
      images=batch.timeline?await WxDesktop.authorizeHistory(batch.timeline.catalog,batch.timeline.web||batch.timeline.titles):!offline.checked&&await B.allowImages().catch(()=>false);
      lookup=(batch.timeline?.web||batch.timeline?.titles)&&await globalThis.chrome?.permissions?.contains?.({origins:["https://www.sogou.com/*"]})?B.query:null;
      online=!!(batch.timeline?.catalog&&await globalThis.chrome?.permissions?.contains?.({origins:I.origins}));
    }
    signal.throwIfAborted();
    if(!resume){
      job=batch;job.reused=0;job.offline=offline.checked;
      shown=0;$("wxView").hidden=true;select.replaceChildren();$("wxPreview").replaceChildren();$("wxStats").textContent="";
    }
    const page=async(a,abort)=>{
      const result=await I.refresh(a,abort);
      const row=accountMap.get(a.id);
      if(row)displayAccounts([{...row.a,seeds:result.rows}]);
      return result;
    };
    const read=async(item,q,abort)=>{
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
    controls();refresh("正在整理索引…");
    const drain=()=>W.run(job,{page,read,signal,wait:async()=>{},update:refresh});
    if(job.timeline){
      if(fill)await WxHistory.fill(job,{W,I,signal,update:refresh,drain,lookup,wechatOnly:fill==="wechat",seeds:W.links($("wxLinks").value)});
      else await WxHistory.run(job,{W,I,signal,call:WxDesktop.history,update:refresh,drain,online,lookup});
      const reports=job.timeline.accounts.map(t=>t.report);
      const gaps=reports.reduce((n,r)=>n+r.gaps.length,0);
      const stopped=reports.find(r=>r.stopReason);
      const partial=reports.some(r=>r.skipped||!["已翻过开始日","已看到列表末尾"].includes(r.coverage))||gaps||job.queue.errors.length;
      const missing=reports.reduce((n,r)=>n+r.missing,0);
      const inRange=reports.reduce((n,r)=>n+(r.inRange||0),0);
      const queried=reports.reduce((n,r)=>n+(r.lookedUp||0),0);
      const wechat=reports.reduce((n,r)=>n+(r.direct||0)+(r.related||0),0);
      const summary=[
        fill?"本轮补查结束。":"",
        stopped?"翻页已暂停。"+stopped.stopReason:reports.map(r=>r.name+" · "+r.coverage).join("，"),
        inRange?"范围内已识别 "+inRange+" 篇，"+missing+" 篇缺少原文链接。":"",
        wechat?"从微信列表及关联文章定位 "+wechat+" 篇。":"",
        missing?(queried?"已逐篇补查 "+queried+" 篇，详情见覆盖报告。":"可点下方按钮直接补查，无需重试翻页。"):"",
        gaps>missing?(gaps-missing)+" 篇读取失败或排版、图片不完整。":"",
        job.queue.results.length?"可下载已读合集 JSON 或导入拾版。":missing?"":"尚未读到范围内的原文，请查看覆盖报告。"
      ];
      refresh(summary.filter(Boolean).join("\n"),!!(stopped||partial||!job.queue.results.length));
      return;
    }
    await drain();
    refresh(job.queue.results.length?"已处理索引中的可用文章，覆盖情况见报告。":"此范围没有成功读取的原文。请核对来源覆盖日期和失败原因。",!job.queue.results.length);
  }
  function desktop(searching){
    action(async signal=>{
      const status=$("wxNativeStatus");
      const key=$("wxKeyword").value.trim();
      if(searching)resetSearch();
      status.classList.remove("wxError");
      status.textContent=searching?"正在检查独立搜索窗口…":"正在检测本机助手…";
      try{
        if(searching&&(!key||offline.checked))throw Error("请关闭仅用本机缓存并填写关键词。");
        let data,byName=false;
        try{data=await WxDesktop.request(searching?key:"",signal)}
        catch(e){
          if(!searching||signal.aborted||!["no_results_page","empty","history_page_missing","closed","identity","field","document","document_hidden","busy"].includes(e.code))throw e;
          const local=await I.all().catch(()=>[]);
          const matches=I.match(local,key);
          data={names:[...new Set([key,...matches.map(a=>a.name)])].slice(0,40),links:[]};byName=true;
        }
        signal.throwIfAborted();
        if(!searching){
          status.textContent=data?.direct?"助手已连接 · 微信直链版（支持停滞重试）。":data?.recovery?"助手已连接 · 后台翻页版（支持停滞重试）。":data?.paging?"助手已连接 · 旧版翻页助手。请更新 Windows 助手以修复 WX-53。":"助手已连接 · 请单独更新 Windows 助手以启用后台翻页。";
          return;
        }
        let library=[],cacheNote="";
        if(data.names.length){
          try{library=await I.all()}
          catch{cacheNote=" 本机索引暂不可用，仍可选择本次返回的原文。"}
        }
        signal.throwIfAborted();
        const source=$("wxHistorySource");
        for(const name of data.names)source.add(new Option((byName?"按名称 · ":"搜索结果 · ")+name,name));
        if(data.names.length===1)source.value=data.names[0];
        const candidates=WxDesktop.candidates(data,library);
        if(byName)for(const item of candidates)item.label="按名称查找";
        displayAccounts(candidates);
        status.textContent=(byName?"没有同词结果页。可勾选完整名称，读取时匹配同名订阅。":
          "已读到 "+data.names.length+" 个账号候选、"+data.links.length+" 条公开链接。请勾选后按日期读取。")+cacheNote;
      }catch(e){
        status.classList.add("wxError");
        status.textContent=signal.aborted?"已取消。":e.message;
      }
    });
  }
  on("wxNative",()=>desktop(true));
  on("wxPing",()=>desktop(false));
  on("wxInspect",()=>action(async signal=>{
    const status=$("wxNativeStatus");
    status.classList.remove("wxError");
    status.textContent="正在只读检查独立搜一搜窗口…";
    try{status.textContent=await WxDesktop.inspect(signal)}
    catch(e){
      status.classList.add("wxError");
      status.textContent=signal.aborted?"已取消。":e.message;
    }
  }));
  on("wxPickLinks",()=>{for(const {box,a} of accountMap.values())if(a.rawLink)box.checked=true});
  on("wxLocal",()=>{$("wxKeyword").value="";search(false,"local")});
  on("wxAddFeed",()=>$("wxFeedFile").click());
  $("wxFeedFile").onchange=()=>{
    const file=$("wxFeedFile").files[0];$("wxFeedFile").value="";if(!file)return;
    action(async signal=>{
      if(file.size>8388608)throw Error("请导入不超过 8 MB 的单账号订阅。");
      const account=I.fileAccount(await file.text());
      signal.throwIfAborted();await I.save([account]);
      resetSearch();$("wxKeyword").value=account.name;
      displayAccounts(I.match(await I.all(),account.name));
      feedback("新增或更新 "+account.seeds.length+" 条微信原文索引，跳过 "+account.invalid+" 条无效链接。");
    },true);
  };
  on("wxClear",()=>action(async()=>{
    if(!confirm("清空本机公众号目录、文章索引和正文缓存？保留工作台稿件、模板、密钥及当前批次。"))return;
    await I.clear();resetSearch();feedback("本机索引和正文缓存已清空。");
  },true));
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
    $("wxExtensionId").value=globalThis.chrome?.runtime?.id||"请从完整 Chrome 插件打开";
    show("wxLibrary");controls();$("wxKeyword").focus();
  });
  offline.onchange=resetSearch;
  $("wxWeb").onchange=resetSearch;
  $("wxKeyword").onkeydown=e=>{
    if(e.key!=="Enter"||e.isComposing||e.keyCode===229)return;
    e.preventDefault();
    if(e.repeat||work)return;
    if($("wxDesktop").open&&!offline.checked)desktop(true);
    else search(false);
  };
  on("wxOpenPage",()=>search(false,"open"));
  on("wxReadPage",()=>search(false,"read"));
  on("wxSearch",()=>search(false));on("wxMore",()=>search(true));
  $("wxDesktop").addEventListener("toggle",controls);
  on("wxHistoryStart",()=>action(signal=>start(signal,false,true)));
  on("wxStartJob",()=>action(signal=>start(signal,false)));
  on("wxContinue",()=>action(signal=>start(signal,true)));
  on("wxLinkFill",()=>action(signal=>start(signal,true,false,"wechat")));
  on("wxFill",()=>action(signal=>start(signal,true,false,true)));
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
    notice("合集较大，已分成 "+files.length+" 份 JSON。解压后可逐份打开，每篇文章与图片保持在同一份文件中。");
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
