"use strict";
(()=>{
  const W=WxLibrary,B=WxBrowser,dlg=$("wxLibrary"),select=$("wxArticles"),paid=$("wxPaid");
  let originalView=false,accountMap=new Map(),query="",next=null,work=null,job=null,shown=0;
  const selected=()=>job?.queue.results[Number(select.value)];
  const notice=(msg,bad=false)=>{
    $("wxStatus").textContent=msg;$("wxStatus").classList.toggle("wxError",bad);
  };
  let retry=null;
  function feedback(msg,bad=false){
    $("wxFeedback").textContent=msg;$("wxFeedback").classList.toggle("wxError",bad);
    $("wxRecovery").hidden=paid.checked||!bad;
  }
  const lock=["wxOpenPage","wxReadPage","wxReopen","wxSearch","wxPaid","wxKey","wxMore","wxKeyword","wxStart","wxEnd","wxLinks","wxStartJob","wxContinue","wxCap","wxBodyCap","wxImport","wxStyle"];
  function controls(){
    for(const id of lock)$(id).disabled=!!work;
    for(const box of $("wxAccounts").querySelectorAll("input"))box.disabled=!!work||!!box.dataset.unavailable;
    $("wxPause").hidden=!work;
    $("wxContinue").hidden=!!work||!job||job.done;
    $("wxContinue").textContent=job?.paid&&(job.pages.length||job.queue.todo.some(x=>x.accountId))?"继续查询（收费）":"继续";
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
    const s=job.queue.summary(),pages=job.pages.length;
    const coverage=(job.history||[]).map(a=>a.name+" · 已查 "+a.pages+" 页，列出 "+a.listed+" 篇"+(a.oldest?"（"+a.oldest+" 至 "+a.newest+"）":"")+(a.exhausted?" · 已到列表末页":" · 未确认到末页"));
    const notes=coverage.concat(s.notes,s.errors.map(e=>(e.account+" "+(e.title||e.url||"文章")).trim()+" · "+e.reason));
    $("wxReport").hidden=!notes.length;$("wxIssues").textContent=notes.join("\n");
    const templates=job.queue.results.filter(a=>a.layout?.capture?.tree).length;
    const archived=job.queue.results.filter(a=>a.original?.html).length;
    const failure=s.errors.length?"\n最近失败 · "+s.errors.at(-1).reason:"";
    return "成功 "+s.success+" 篇 · 含原文 HTML "+archived+" 篇 · 含组件模板 "+templates+" 篇"+" · 范围外 "+s.outside+" · 重复 "+s.duplicates+" · 失败 "+s.errors.length+"\n待读 "+s.pending+" 篇 · 还有 "+pages+" 个账号待查"+failure;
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
    query="";next=retry=null;feedback("");$("wxOpenPage").textContent="打开搜索页";accountMap.clear();$("wxAccounts").replaceChildren();controls();
  }
  function displayAccounts(list){
    for(const a of list){
      const known=accountMap.get(a.id);
      if(known){
        if(a.seeds?.length){
          if(!known.a.seeds.length){known.sub.textContent=a.example||a.name;delete known.box.dataset.unavailable}
          known.a.seeds.push(...a.seeds);
        }
        continue;
      }
      const box=document.createElement("input"),row=document.createElement("label"),info=document.createElement("span"),sub=document.createElement("small");
      box.type="checkbox";info.textContent=a.name;sub.textContent=a.seeds&&!a.seeds.length?"只有署名，缺少文章链接":a.example||a.id;
      if(a.seeds&&!a.seeds.length){row.title=sub.textContent="此页没有可读取的链接";box.dataset.unavailable="true"}
      if(!a.seeds)sub.textContent=[a.example,a.id].filter(Boolean).join(" · ");
      info.append(sub);row.append(box,info);$("wxAccounts").append(row);accountMap.set(a.id,{box,a,sub});
    }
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
  function cap(){
    const n=Number($("wxCap").value);
    if(!Number.isInteger(n)||n<1||n>100)throw Error("请设置 1 到 100 的历史列表查询上限。");
    return n;
  }
  async function access(isPaid,lists,bodies=0){
    const plan=bodies?"将向极媒发送选中的公众号 ID 和历史文章链接。最多查 "+lists+" 页历史，取 "+bodies+" 篇正文，按文档价约 ¥"+(lists*.12+bodies*.15).toFixed(2)+"。":"将向极媒发送搜索词，查 1 页公众号，按文档价约 ¥0.15。";
    if(isPaid&&!$("wxKey").value.trim()&&!await KeyStore.has(B.vault))throw Error("查公众号历史需要极媒密钥。请填入你自己的密钥，或直接粘贴文章链接免费读取。");
    if(isPaid&&!confirm(plan+"按实际调用计费，空结果也可能计费，以服务商现价为准。继续吗？"))throw Error("已取消，没有调用付费服务。");
    if(!await B.grant(isPaid,!!bodies))throw Error(isPaid?"未授权极媒服务。":"搜索需要允许访问 www.sogou.com。也可以直接粘贴微信文章链接。");
    return isPaid?B.serviceKey($("wxKey").value):"";
  }
  async function remember(key){
    if(key&&$("wxKey").value.trim()){
      await KeyStore.remember(B.vault,key);$("wxKey").value="";
      $("wxKey").placeholder="已在本机加密保存，留空沿用";
    }
  }
  function search(more,mode="auto"){
    action(async signal=>{
      const word=$("wxKeyword").value.trim(),api=paid.checked;
      if(!word)throw Error("请输入公众号名称或感兴趣的主题。");
      if(mode!=="auto"&&api)throw Error("请先切回免费公开搜索。");
      if(more&&(!next||word!==query))throw Error("关键词已变化，请重新搜索。");
      const resume=mode!=="auto"&&retry?.word===word;
      const cursor=resume?retry.cursor:more?next:api?"":1;
      if(!more&&!resume)resetSearch();
      retry={word,cursor};
      feedback("正在查询「"+word+"」…");
      const key=await access(api,1);signal.throwIfAborted();
      let detail="";
      if(api){
        const res=await B.request(key,{keyword:word,cursor},signal);
        signal.throwIfAborted();await remember(key);
        displayAccounts(res.rows);next=res.next!==cursor?res.next:"";
      }else{
        if(mode==="open"){
          const existing=await B.openSearch(word,cursor);
          if(existing==="retained"){
            feedback("已切回原搜索页。请在搜狗完成验证，看到文章列表后点「读取此页」。",true);return;
          }
          feedback(cursor===1?"请在搜狗微信输入「"+word+"」，点「搜文章」。看到结果后回到这里点「读取此页」。":"已打开第 "+cursor+" 页。请在看到结果后点「读取此页」。",true);return;
        }
        const res=await (mode==="read"?B.readOpened:B.query)(word,cursor,signal);
        signal.throwIfAborted();
        const list=W.publicAccounts([...res.rows,...(res.unlinked||[])],word);
        displayAccounts(list);next=res.more?cursor+1:null;
        const namedOnly=list.filter(a=>!a.seeds.length).length;
        detail="本页识别 "+list.length+" 个署名，"+res.rows.length+" 条可用文章链接。";
        if(namedOnly)detail+=namedOnly+" 个署名无可读链接。";
        if(!list.length){
          query=word;
          feedback("搜狗微信本页没有返回相关结果。请打开搜索页核对，或换个关键词。",true);return;
        }
      }
      query=word;retry=null;
      feedback(accountMap.size?detail+"共 "+accountMap.size+(api?" 个公众号，请按认证主体和 ID 勾选。":" 个署名，仅处理已加载的搜索结果。"):"搜一搜未返回可用公众号，可换个关键词。",!accountMap.size);
    },true);
  }
  async function start(signal,resume){
    const accounts=[...accountMap.values()].filter(x=>x.box.checked).map(x=>x.a);
    const manual=W.links($("wxLinks").value);
    if(!resume&&!(accounts.length||manual.length))throw Error("请勾选公众号，或粘贴有效的微信文章分享链接。");
    if(!resume&&$("wxLinks").value.trim()&&!manual.length)throw Error("未识别到有效微信原文链接，请用微信的「复制链接」。");
    const batch=resume?job:W.batch(W.range($("wxStart").value,$("wxEnd").value),accounts,manual,paid.checked);
    if(!resume&&job&&(job.queue.results.length||!job.done)&&!confirm("开始新批次会清空上一次的结果与进度。已下载需要保留的文章吗？"))return;
    if(resume&&(batch.pages.length||batch.queue.todo.some(i=>i.accountId))&&batch.paid!==paid.checked)throw Error("请切回原批次使用的查询方式后再继续。");
    const billing=batch.paid&&(batch.pages.length||batch.queue.todo.some(i=>i.accountId));
    const quota=batch.pages.length?cap():0;
    const max=billing?Number($("wxBodyCap").value):0;
    if(billing&&(!Number.isInteger(max)||max<1||max>100))throw Error("请设置 1 到 100 的正文读取上限。");
    const key=billing?await access(true,quota,max):"";
    const allowed=!!billing||await B.allowImages();
    let used=0;
    signal.throwIfAborted();
    if(!resume){
      job=batch;shown=0;$("wxView").hidden=true;select.replaceChildren();$("wxPreview").replaceChildren();$("wxStats").textContent="";
    }
    const checkBodyLimit=()=>{
      if(used>=max)throw Object.assign(Error("已到本轮正文上限。继续将重新确认费用。"),{pause:true});
    };
    const page=async source=>{
      checkBodyLimit();
      const result=await B.request(key,{account_id:source.id,cursor:source.next,page_size:100},signal);
      await remember(key);return result;
    };
    const read=async(item,queue,abort)=>{
      if(!item.accountId)return B.collect(item,queue,abort,allowed);
      checkBodyLimit();
      used++;
      await B.historyArticle(key,item,queue,abort);
      if($("wxKey").value.trim())await remember(key);
    };
    controls();refresh("开始读取已选范围…");
    await W.run(job,{page,read,signal,quota,update:refresh,
      wait:kind=>new Promise(resolve=>setTimeout(resolve,billing||kind==="list"?2100:1250))});
    refresh(job.done?(job.history.some(a=>!a.exhausted||a.invalid)||job.queue.errors.length?"已停止，有未覆盖或未读到的内容，详见报告。":"已处理本批可用结果。"):"已达本批列表页数上限，点「继续」读取后续页。");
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
    if(paid.checked)KeyStore.has(B.vault).then(ok=>{if(ok)$("wxKey").placeholder="已在本机加密保存，留空沿用"}).catch(()=>{});
  });
  paid.onchange=()=>{
    resetSearch();$("wxBilling").hidden=!paid.checked;
    $("wxKey").value="";
    $("wxSearch").textContent=paid.checked?"搜公众号":"搜文章";
    $("wxMore").textContent=paid.checked?"更多公众号":"更多搜索结果";
    $("wxHint").textContent=paid.checked?"微信搜一搜找号，再按账号 ID 查询历史。极媒按次收费。":"免费仅查搜狗微信收录的文章，按署名分组。此模式不能查账号历史。";
    if(paid.checked)KeyStore.has(B.vault).then(ok=>{if(ok)$("wxKey").placeholder="已在本机加密保存，留空沿用"}).catch(()=>{});
  };
  $("wxKeyword").onkeydown=e=>{if(e.key==="Enter"&&!e.isComposing)search(false)};
  on("wxOpenPage",()=>search(false,"open"));
  on("wxReadPage",()=>search(false,"read"));
  on("wxSearch",()=>search(false));on("wxMore",()=>search(true));
  on("wxStartJob",()=>action(signal=>start(signal,false)));
  on("wxContinue",()=>action(signal=>start(signal,true)));
  on("wxPause",()=>work?.abort());
  dlg.addEventListener("close",()=>{work?.abort();$("wxKey").value=""});
  on("wxView",()=>{originalView=!originalView;preview()});
  select.onchange=preview;
  const fileName=()=>{const p=job.queue.summary().period;return "公众号参考-"+p.start+"至"+p.end};
  function single(value,name){
    try{download(ArticleIO.file(value),name+".json")}
    catch{notice("合集超过容量或导出失败，请改用分篇 ZIP 或单篇 JSON。",true)}
  }
  on("wxJson",()=>single(W.collection(job),fileName()));
  on("wxSingle",()=>single(selected(),selected().title.slice(0,60)||"微信文章"));
  on("wxZip",()=>action(async signal=>{
    if(!job?.queue.results.length)throw Error("请先读取至少一篇正文。");
    const archive=new JSZip();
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
