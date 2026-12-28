"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {pathToFileURL}=require("node:url");
const driveHostedChrome=require("./chrome-driver.cjs");
// The hosted Windows runner includes Chrome. Keep ordinary local unit tests
// independent of a browser installation. No screenshots, accounts or live pages.
test("Chrome measures nested template widths and refreshes local checks",{
  skip:process.env.GITHUB_ACTIONS!=="true"||process.platform!=="win32"
},async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"shiban-preview-"));
  try{
    const page=path.join(dir,"index.html");
    const root=path.resolve(__dirname,"../extension");
    fs.cpSync(root,dir,{recursive:true});
    const html=fs.readFileSync(page,"utf8").replace('<script src="connect.js"></script>',"")
      .replace("</body>",'<script src="fixture.js"></script></body>');
    fs.writeFileSync(page,html);
    // Keep the page CSP and file URL intact. Like executeScript, give the
    // injected function its own scope, with only the test location substituted.
    const writer=new Function(fs.readFileSync(path.join(root,"xiumi-import.js"),"utf8")+"\nreturn pasteXiumiPaper;")();
    fs.writeFileSync(path.join(dir,"fixture.js"),"("+fixture.toString()+")(location=>("+writer.toString()+"))");
    await driveHostedChrome(async({request,session,execute})=>{
      await request("POST",session+"/window/rect",{width:1320,height:900});
      await request("POST",session+"/url",{url:pathToFileURL(page).href});
      let result;
      for(let i=0;i<225;i++){
        result=await execute("return document.body?.dataset.fixture || ''");
        if(result&&!result.startsWith("waiting-"))break;
        await new Promise(resolve=>setTimeout(resolve,200));
      }
      assert.equal(result,"passed");
    });
  }finally{
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:300});
  }
});
async function fixture(makeWriter){
  const check=(ok,msg)=>{if(!ok)throw Error(msg)};
  const wait=()=>new Promise(resolve=>setTimeout(resolve,850));
  try{
    document.body.dataset.fixture="waiting-initial";
    const stack=role=>({tag:"section",style:"width:72%;padding:0 36px;margin:80px auto;",children:[
      {tag:"section",style:"padding:0 35px;width:65%;border-left:2px solid red;",children:[
        {tag:"p",role,style:"font-size:16px;margin:56px 0;line-height:1.8;"}
      ]}
    ]});
    const tree=TemplateTree.sanitize({assets:[],root:{tag:"section",children:[stack("title"),stack("body")]}});
    const theme={tree,id:"test",color:"#a00000",styles:{}};
    const article=$("article");
    doc={offlineId:"sample",options:{},blocks:[
      {type:"title",text:"科学探索与团队交流主题活动纪实"},
      {type:"body",text:"今天,大家来到图书馆开展交流活动。大家一起分享阅读体验和成长故事。"}
    ]};
    article.innerHTML=renderArticle(doc,theme,true);
    $("phone").click();
    for(const width of [320,360,390,430]){
      $("phoneWidth").value=String(width);
      $("phoneWidth").dispatchEvent(new Event("change"));
      check(Math.abs(article.clientWidth-width)<2,"viewport-"+width+"-"+article.clientWidth);
      check(article.scrollWidth<=width+2,"overflow-"+width);
      for(const el of article.querySelectorAll("[data-index]")){
        check(el.clientWidth>=width*.78,"column-"+el.clientWidth);
      }
      const [a,b]=article.querySelectorAll("[data-index]");
      const gap=b.getBoundingClientRect().top-a.getBoundingClientRect().bottom;
      check(gap>=14&&gap<=20,"gap-"+gap);
    }
    await wait();
    check($("checkList").textContent.includes("半角标点"),"punctuation-"+$("checkCount").textContent);
    check(readProofPage("current",article,["title","body"]).rows[1].blockIndex===1,"block index");
    doc.blocks[1].text=doc.blocks[1].text.replace(",","，");
    article.innerHTML=renderArticle(doc,theme,true);
    await wait();
    check(!$("checkList").textContent.includes("半角标点")&&!$("checkCount").textContent.includes("未完成"),"stale issue");
    check(!renderArticle(doc,theme).includes("data-index"),"export");
    $("wide").click();
    check($("phoneWidth").hidden&&article.clientWidth>430,"wide");
    // Exercise the actual reference dialog with a synthetic public post.
    // This runner never logs in, contacts the search provider or buys data.
    // A decorated source must survive the actual DOM -> JSON -> template path.
    const sample=document.createElement("div");
    sample.style.cssText="position:absolute;left:-2000px;width:390px";
    sample.innerHTML=`<section style="border:3px solid #ba3222;border-radius:10px;background-color:#fff4e5;padding:14px">
      <h2 style="border-bottom:2px solid #ba3222;text-align:center;color:#ba3222">
        <svg width="20" height="20" viewBox="0 0 20 20"><circle cx="10" cy="10" r="8" fill="#cfaa47"></circle></svg>校园故事</h2>
      <p style="font-size:16px;line-height:32px;text-indent:2em">这里是需要保留的正文，含有<strong>重点词</strong>和完整的原文版式。</p>
      <p style="font-size:12px;color:#999;text-align:center">注：图片由活动方提供</p></section>`;
    document.body.append(sample);
    const reading=readProofPage("article",sample);
    const layout=await measurePage(sample,templateRules,"auto");
    const prepared=WxBrowser.prepare(reading,{account:"校园动态",title:"原稿标题"},layout);
    const saved=JSON.parse(await ArticleIO.file(prepared.article).text());
    const restored=ArticleIO.decode(saved);
    const serializedTree=JSON.stringify(restored.theme?.tree||{});
    check(serializedTree.includes("border-radius")&&serializedTree.includes("background-color"),"lost frame");
    check(serializedTree.includes("circle")&&serializedTree.includes("border-bottom"),"lost heading art");
    check(saved.layout.paragraphs.some(p=>p.runs.length>1&&p.text.includes("重点词")),"lost inline runs");
    check(restored.doc.options.templateMode==="source","lost source layout");
    const previewMarkup=renderArticle(restored.doc,restored.theme);
    check(previewMarkup.includes("重点词")&&previewMarkup.includes("border-radius"),"lost rendered frame");
    // Real HTML archive and article file round-trip, with stubbed
    // network responses. Neither remote images nor provider calls are live.
    document.body.dataset.fixture="waiting-capture";
    const src="https://mmbiz.qpic.cn/test.png",bg="https://mmbiz.qpic.cn/bg.png";
    const raw=sample.innerHTML+'<section style="background-image:url('+bg+')"><img data-src="'+src+'" style="width:180px;height:100px" onerror="throw Error()"></section><script>window.didExecute=true</script>';
    const realFetch=window.fetch,seen=[];
    window.fetch=async (url,options)=>{
      seen.push(url);
      check(options.credentials==="omit"&&options.redirect==="error","private request");
      check([src,bg].includes(url),"external request");
      const bytes=Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg=="),x=>x.charCodeAt(0));
      return new Response(bytes,{headers:{"Content-Type":"image/png"}});
    };
    const q=WxLibrary.createQueue(WxLibrary.range("2026-01-10","2026-01-10"));
    try{
      const original=await WxArchive.capture(raw,new AbortController().signal);
      const measured=await WxArchive.measure(original);
      const result=WxBrowser.prepare(measured.reading,{account:"校园动态",title:"活动日记"},measured.layout);
      q.save({...result.article,original},{account:"校园动态",date:"2026-01-10",url:"https://mp.weixin.qq.com/s/testpost"});
      check(seen.length===2&&seen.includes(bg)&&seen.includes(src),"missing CDN data "+seen.length);
    document.body.dataset.fixture="waiting-read-file";
      const a=q.results[0],file=await ArticleIO.file(a).text();
      check(a.original.html===raw&&a.original.images.every(i=>i.dataUrl),"HTML or image missing");
      check(a.layout.capture?.tree&&JSON.stringify(a.layout.capture.tree).includes("circle"),"lost static component");
      const p=ArticleIO.decode(ArticleIO.parse(file).value);
      check(p.doc.blocks.some(b=>b.type==="image"&&b.src.startsWith("data:image/png")),"missing embedded image");
      await ArticleIO.embed(p,new AbortController().signal,()=>{});
      check(seen.length===2&&!window.didExecute,"active HTML or unnecessary refetch");
      const packed=ArticleIO.pack(p.doc,p.theme);
      check(packed.original.html===raw&&packed.blocks.some(b=>b.src===src),"round trip lost archive");
      const reopened=WxBrowser.reopen(JSON.stringify(WxLibrary.collection({queue:q,pages:[]})));
      check(reopened.queue.results[0].original.html===raw,"reopened without original");
      const host=document.createElement("div"),root=WxArchive.build(a.original,host);
      check(!root.querySelector("script,[onerror]")&&root.querySelector("circle"),"unsafe preview");
      check(root.querySelector("img").src.startsWith("data:"),"preview refetch");
      const limited=await WxArchive.capture('<img src="https://outside.invalid/one.jpg"><img src="'+src+'">',new AbortController().signal,false);
      check(limited.images.length===2&&limited.images.every(i=>i.reason)&&seen.length===2,"image permissions");
      const refs=WxArchive.articleLinks('<div id="js_content"><a href="/s/campus-guide?sessionid=hidden">往期<span>指南</span></a><a href="https://example.com/s/wrong">其他</a></div><a href="/s/wrong">页面之外</a>');
      check(refs.length===1&&refs[0].title==="往期指南"&&refs[0].url==="https://mp.weixin.qq.com/s/campus-guide","WeChat reference links");
      const styled=await WxArchive.capture('<section id="js_content"><p class="note">这是一行注释</p></section>',new AbortController().signal,true,
        [[1,[["font-size","13px"],["color","rgb(52, 52, 52)"],["background-image",'url("'+bg+'")'],["position","fixed"]]]]);
      const enriched=ArticleIO.decode({...a,original:styled});
      const checkedStyle=ArticleIO.pack(enriched.doc,enriched.theme).original;
      const rendered=WxArchive.build(checkedStyle,document.createElement("section")).querySelector("p");
      check(checkedStyle.html===styled.html&&checkedStyle.images[0].dataUrl&&rendered.style.fontSize==="13px"&&
        !rendered.style.position&&rendered.style.backgroundImage.includes("data:image"),"class styling and background");
      const two=WxLibrary.batch(WxLibrary.range("2026-01-10","2026-01-12"),[],[]);
      two.queue.save(a,a.source);two.queue.save({...a,title:"另一篇"},{...a.source,url:a.source.url+"new",date:"2026-01-11"});
      const parts=WxBrowser.collectionFiles(two,new Blob([JSON.stringify(a)]).size+900);
      check(parts.separate&&parts.files.length===2,"split collection");
      for(const file of parts.files){
        const records=WxBrowser.reopen(await file.text()).queue.results;
        check(records.length===1&&records[0].original.html===raw&&records[0].layout.capture.tree,"reopen split collection");
      }
      check(WxBrowser.reopen(await WxBrowser.collectionFiles(two).files[0].text()).queue.results.length===2,"single collection");
    }finally{window.fetch=realFetch}
    document.body.dataset.fixture="waiting-dialog";
    sample.remove();
    const before=doc;
    const url="https://mp.weixin.qq.com/s/fixture123";
    const account="北京大学";
    const records=[{url,account,title:"活动纪实",date:"2026-01-10"}];
    // Refresh two independent free catalogs and retain historical metadata
    // outside this date range. Verify that re-export works with no network.
    document.body.dataset.fixture="waiting-index";
    window.confirm=()=>true;
    WxBrowser.grant=async()=>true;
    WxBrowser.allowImages=async()=>true;
    const originalTimer=window.setTimeout;
    const items=[1,2,3].map(i=>"https://mp.weixin.qq.com/s/post00"+i);
    const xml='<rss version="2.0"><channel><title>校园动态</title>'+items.map((link,i)=>
      '<item><link>'+link+'</link><title>无关键词文章'+i+'</title><pubDate>'+(i===2?'Wed, 31 Dec 2025 12:00:00 +0800':'Fri, 09 Jan 2026 16:00:00 GMT')+'</pubDate></item>').join("")+
      '<item><link>https://outside.invalid/x</link></item></channel></rss>';
    const atom=WxIndex.fileAccount('<feed xmlns="http://www.w3.org/2005/Atom"><title>校园动态</title><entry><title>跨年</title><link href="'+url+'"/><published>2025-12-31T16:00:00Z</published></entry></feed>');
    check(atom.seeds.length===1&&atom.seeds[0].date==="2026-01-01","Atom dates");
    check(WxIndex.fileAccount(xml).invalid===1,"external link");
    const paths=[];
    window.fetch=async (request,options)=>{
      paths.push(request);
      check(options.credentials==="omit"&&options.redirect==="error","index credentials");
      if(request.endsWith("/channels.json"))return Response.json([{Title:"校园动态",Id:"gh_demo.xml"}]);
      if(request.endsWith("/all.md"))return new Response("[其他学校](https://wechat2rss.xlab.app/feed/"+"a".repeat(40)+".xml)");
      if(request.endsWith("/gh_demo.xml"))return new Response(xml);
      throw Error("unexpected index request");
    };
    const fetched=[];
    WxBrowser.collect=async(row,queue)=>{
      fetched.push(row.url);
      const source=queue.inspect(row,{account:"校园动态",url:row.url,date:row.date});
      if(source)queue.save({...q.results[0],title:row.title},source);
    };
    window.setTimeout=(f,ms,...args)=>originalTimer(f,(ms===1250||ms===700||ms===1500||ms===1800)?1:ms,...args);
    const idle=async()=>{
      for(let i=0;i<90&&$("wxSearch").disabled;i++){
        await WxIndex.all();
        await new Promise(resolve=>originalTimer(resolve,10));
      }
      check(!$("wxSearch").disabled,"dialog stayed busy");
    };
    try{
      $("wxOpen").click();check(!$("wxWeb").checked,"public web search must be opt-in");$("wxKeyword").value="校园";
      $("wxSearch").click();await idle();
      const hits=$("wxAccounts").querySelectorAll("input");
      check(hits.length===1,"catalog "+$("wxFeedback").textContent);
      hits[0].click();
      $("wxStart").value="2026-01-10";$("wxEnd").value="2026-01-10";
      $("wxStartJob").click();await idle();
      check($("wxArticles").options.length===2&&$("wxContinue").hidden,"batch "+$("wxStatus").textContent);
      check($("wxStatus").textContent.includes("范围外 1"),"date filter");
      check(paths.length===3&&fetched.length===2,"request count");
      check(!$("wxView").hidden&&$("wxStats").textContent.includes("HTML"),"missing original switch");
      $("wxView").click();check($("wxStats").textContent.includes("原文静态预览"),"preview toggle");$("wxView").click();
      document.body.dataset.fixture="waiting-cache";
      $("wxOffline").click();$("wxLocal").click();await idle();
      check($("wxAccounts").textContent.includes("3 篇"),"history not persisted");
      $("wxAccounts").querySelector("input").click();$("wxStartJob").click();await idle();
      check($("wxStatus").textContent.includes("来自缓存 2")&&paths.length===3&&fetched.length===2,"offline "+$("wxStatus").textContent);
      $("wxOffline").click();$("wxWeb").click();
      // Use the panel and actual queue in Chrome, with synthetic results only.
      document.body.dataset.fixture="waiting-native";
      const ask=WxDesktop.request,webQuery=WxBrowser.query,collect=WxBrowser.collect;
      const allowHistory=WxDesktop.authorizeHistory,historyCall=WxDesktop.history,readHistory=WxHistory.run;
      const requests=[],inspected=[];
      let webCalls=0;
      try{
        WxBrowser.query=async()=>{webCalls++;throw Error("no fallback")};
        WxDesktop.request=async word=>{
          requests.push(word);
          if(!word)return true;
          if(word!==account)throw Error("模拟连接失败");
          return {names:[account],links:[url,url+"B"],titles:["独立搜索原文","范围外原文"]};
        };
        WxBrowser.collect=async(row,queue)=>{
          inspected.push({url:row.url,account:row.account});
          const source=queue.inspect(row,{account:"原文署名",url:row.url,date:row.url===url?"2026-01-10":"2026-01-09"});
          if(source)queue.save({...q.results[0],title:"独立搜索原文"},source);
        };
        $("wxDesktop").open=true;
        $("wxPing").click();await idle();
        check($("wxNativeStatus").textContent.includes("已连接")&&requests.length===1&&!requests[0],"native ping");
        $("wxKeyword").value=account;
        $("wxKeyword").dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",isComposing:true}));
        check(requests.length===1,"IME confirm searched");
        $("wxKeyword").dispatchEvent(new KeyboardEvent("keydown",{key:"Enter"}));
        await idle();
        const rows=$("wxAccounts").querySelectorAll("input");
        check(requests[1]===account&&rows.length===3&&!rows[0].disabled&&
          !$("wxPickLinks").hidden&&$("wxAccounts").textContent.includes("独立搜索原文"),"native candidates "+$("wxNativeStatus").textContent);
        rows[0].click();
        check(rows[0].checked&&$("wxHistorySource").value===account,"name-only account not selectable");
        WxDesktop.authorizeHistory=async()=>true;
        let passiveCalls=0;
        WxDesktop.history=async msg=>{
          passiveCalls++;
          check(msg.account===account&&!msg.op,"wrong passive account");
          return {code:"history_page",scope:"C".repeat(64),account,cards:[
            {key:"D".repeat(64),date:"2026-01-10",title:"学校简报",url:""}],end:false};
        };
        $("wxStartJob").click();await idle();
        check(passiveCalls===1&&$("wxIssues").textContent.includes("缺链接 1 篇")&&
          !$("wxAccounts").querySelector("input").disabled&&webCalls===0,"missing link handling "+$("wxStatus").textContent);
        rows[0].click();
        $("wxPickLinks").click();
        check(!rows[0].checked&&rows[1].checked&&rows[2].checked,"native selection");
        $("wxStartJob").click();await idle();
        check(inspected.length===2&&inspected.every(x=>!x.account)&&$("wxStatus").textContent.includes("范围外 1")&&
          $("wxArticles").options.length===1&&$("wxArticles").textContent.includes("原文署名")&&!$("wxJson").disabled,
          "native byline and date "+$("wxStatus").textContent);
        $("wxKeyword").value="失败";
        $("wxNative").click();await idle();
        check(requests.length===3&&webCalls===0&&paths.length===3&&$("wxNativeStatus").textContent.includes("模拟连接失败")&&
          $("wxPickLinks").hidden&&!$("wxAccounts").childElementCount&&$("wxArticles").options.length===1,
          "native failure left stale choices or contacted another source");
        document.body.dataset.fixture="waiting-profile";
        check($("wxHistorySource").options.length===1&&!$("wxHistoryStart").hidden,"history sources not reset");
        const scope="A".repeat(64),key="B".repeat(64),title="活动日记",date="2026-01-10";
        const ops=[],by="单篇示例",permalink="https://mp.weixin.qq.com/s/native-history1";
        let roundTrip;
        WxDesktop.authorizeHistory=async()=>true;
        WxDesktop.history=async msg=>{
          ops.push(Object.keys(msg).sort().join("-"));
          return {code:"history_open",account:by,title,url:permalink};
        };
        WxBrowser.collect=async(row,queue)=>{
          const source=queue.inspect(row,{url:row.url,title:row.title,date,account:row.account});
          if(source)queue.save({...q.results[0],title:row.title},source);
        };
        WxHistory.run=async(job,options)=>{
          await readHistory(job,options);
          const value=WxLibrary.collection(job);
          check(value.report.archive.templates===1&&value.report.archive.embeddedImages===2,"coverage report");
          roundTrip=WxBrowser.reopen(JSON.stringify(value)).queue.results[0];
        };
        $("wxHistoryStart").click();await idle();
        check(ops.join()==="account-scope"&&roundTrip?.source.url===permalink&&roundTrip.source.account===by&&
          roundTrip.original.html===raw&&roundTrip.original.images.every(i=>i.dataUrl)&&
          JSON.stringify(roundTrip.layout.capture.tree).includes("circle")&&$("wxArticles").options.length===1&&
          !$("wxJson").disabled&&$("wxContinue").hidden&&webCalls===0,"history archive "+$("wxStatus").textContent);
        check($("wxAutoPages").checked&&!$("wxTitleSearch").checked,"history defaults");
        const steps=[],originals=[],actor="自动翻页示例";
        WxDesktop.history=async msg=>{
          steps.push(msg.direction||"snapshot");
          const additional=msg.direction==="older";
          const cards=[{key,title,date,url:"https://mp.weixin.qq.com/s/page-1"}];
          if(additional)cards.push({key:"C".repeat(64),title:"第二篇",date,url:"https://mp.weixin.qq.com/s/page-2"});
          return {code:"history_page",account:actor,paging:1,scope,cursor:(additional?"E":"D").repeat(64),
            cards,end:additional,moved:additional};
        };
        WxHistory.run=async(job,options)=>{
          await readHistory(job,options);
          const value=WxLibrary.collection(job);
          check(value.report.archive.templates===2&&value.report.archive.html===2&&
            value.report.archive.embeddedImages===4&&value.report.history[0].gaps.length===0,"paged coverage");
          originals.push(...WxBrowser.reopen(JSON.stringify(value)).queue.results);
        };
        $("wxHistoryStart").click();await idle();
        check(steps.join()==="snapshot,top,older"&&originals.length===2&&
          originals.every(a=>a.original.html===raw&&a.layout.capture.tree&&a.source.account===actor)&&
          $("wxArticles").options.length===2&&$("wxStatus").textContent.includes("已看到列表末尾")&&
          !$("wxJson").disabled&&$("wxContinue").hidden&&webCalls===0,"paged archives "+$("wxStatus").textContent);
        WxHistory.run=readHistory;
        let nativeSteps=0;
        const missingPost={key,title:"补查测试文章",date,url:""};
        WxDesktop.history=async msg=>{
          nativeSteps++;
          return {code:"history_page",account:"补查示例",paging:1,scope,cursor:key,cards:[missingPost],
            end:false,moved:false,stall:msg.direction==="older"?"stationary":""};
        };
        $("wxHistoryStart").click();await idle();
        check(nativeSteps===5&&!$("wxFillPanel").hidden&&$("wxJson").disabled&&webCalls===0&&
          $("wxStatus").textContent.includes("WX-53")&&$("wxStatus").textContent.includes("1 篇缺少原文链接"),"missing action "+$("wxStatus").textContent);
        WxBrowser.query=async term=>{
          check(term==="补查示例 "+missingPost.title,"wrong refill term");
          webCalls++;
          return {rows:[{...missingPost,account:"补查示例",url:"https://mp.weixin.qq.com/s/refill-01"}]};
        };
        $("wxFill").click();await idle();
        check(webCalls===1&&nativeSteps===5&&$("wxFillPanel").hidden&&!$("wxContinue").hidden&&
          !$("wxJson").disabled&&$("wxArticles").options.length===1,"refill "+$("wxStatus").textContent);
        // A new title-only profile can be completed after the list has
        // closed. Neither the public search nor WeChat should be invoked.
        const manualPost={...missingPost,title:"原文补全示例"};
        WxDesktop.history=async()=>{
          nativeSteps++;
          return {code:"history_page",account:"微信示例",paging:1,scope,cursor:key,cards:[manualPost],end:true};
        };
        $("wxHistoryStart").click();await idle();
        check(!$("wxDirectFill").hidden&&!$("wxFillPanel").hidden&&nativeSteps===6,"no WeChat recovery");
        $("wxLinks").value="https://mp.weixin.qq.com/s/verified-public?sessionid=never";
        WxBrowser.collect=async(row,queue)=>{
          check(row.seed&&row.url==="https://mp.weixin.qq.com/s/verified-public","wrong WeChat seed");
          const source=queue.inspect(row,{url:row.url,title:manualPost.title,date,account:"微信示例"});
          if(source)queue.save({...q.results[0],title:manualPost.title},source);
        };
        $("wxLinkFill").click();await idle();
        check(nativeSteps===6&&webCalls===1&&$("wxFillPanel").hidden&&$("wxContinue").hidden&&
          !$("wxJson").disabled&&$("wxArticles").options.length===1,"WeChat recovery "+$("wxStatus").textContent);
        $("wxLinks").value="";
      }finally{
        WxDesktop.authorizeHistory=allowHistory;WxDesktop.history=historyCall;WxHistory.run=readHistory;
        WxDesktop.request=ask;WxBrowser.query=webQuery;WxBrowser.collect=collect;$("wxDesktop").open=false;
      }
      await WxIndex.clear();
      check(!(await WxIndex.all()).length&&!(await WxIndex.cached({url:items[0]})),"index cleanup");
    }finally{window.fetch=realFetch;window.setTimeout=originalTimer}
    WxIndex.update=async()=>[];
    // Run the actual isolated parser against inert DOM with real selector shapes.
    const page=document.createElement("template");
    page.innerHTML=`<div class="all-time-y2">以下内容来自微信公众平台</div>
      <aside><ul class="news-list"><li><h3><a href="/link?url=side">侧栏</a></h3>
        <span class="all-time-y2">侧栏署名</span></li></ul></aside>
      <ol class="results"><li class="result-card-wrap"><article class="result-card">
        <a data-log='{"linkid":"title"}' href="${url}">活动纪实</a>
        <a data-log='{"linkid":"summary"}'>摘要中写着未找到相关内容</a>
        <a data-log='{"linkid": "metainfo"}'><span class="text-yb-caption">北京<em>大学</em></span>
        <span class="text-yb-caption">2026-01-10</span></a></article></li>
        <li class="result-card-wrap"><article class="result-card">
        <a data-log='{"linkid":"title"}' href="http://mp.weixin.qq.com/s?src=11&amp;timestamp=1700000000&amp;ver=1&amp;signature=sample">新闻</a>
        <a data-log='{"linkid":"metainfo"}'><span>其他署名</span><span>昨天</span></a>
        </article></li></ol>
      <div class="news-box"><ul class="news-list">
        <li><h3><a href="javascript:void(0)">待查</a></h3><div class="s-p">公众号：北京大学图书馆<span class="s2">昨天</span></div></li>
      </ul></div><a href="?page=2">下一页</a>`;
    const parsed=readWxSearch(page.content,WxLibrary.searchUrl("北京大学",1));
    check(parsed.rows.length===3&&!parsed.empty&&parsed.more,"public search DOM");
    check(parsed.rows[0].date==="2026-01-10"&&parsed.rows[0].url===url,"current result card");
    check(parsed.rows[1].account==="其他署名"&&WxLibrary.resultLink(parsed.rows[1].url).startsWith("https://mp.weixin.qq.com/s?"),"metadata byline");
    check(parsed.rows[2].account==="北京大学图书馆"&&!parsed.rows[2].url,"plain byline");
    const firstTitle=page.content.querySelector("article a");
    firstTitle.setAttribute("href","javascript:void(0)");
    firstTitle.setAttribute("data-href",url);
    const recovered=readWxSearch(page.content,WxLibrary.searchUrl("北京大学",1));
    check(recovered.rows[0].url===url,"working data-href hidden by placeholder href");
    WxBrowser.query=async word=>{
      check(word==="北京大学","wrong keyword");
      return {rows:parsed.rows.slice(0,2),unlinked:parsed.rows.slice(2),more:false};
    };
    WxBrowser.collect=async(row,queue)=>{
      const source=queue.inspect(row,records[0]);
      if(source){
        const data={rows:[{text:"活动纪实",role:"title",runs:[]},{text:"一段需要保留的文字。",role:"body",runs:[]}],assets:[]};
        const article=WxBrowser.prepare(data,records[0],{color:"#123456",styles:{body:"font-size:16px;"}}).article;
        queue.save(article,{...source,style:"段落样式"});
      }
    };
    $("wxKeyword").value="北京大学";
    const query=WxBrowser.query;
    WxBrowser.query=async()=>{throw Error("未能识别公众号署名")};
    $("wxSearch").click();
    await idle();
    check(!$("wxRecovery").hidden&&$("wxFeedback").textContent.includes("署名"),"missing recovery");
    WxBrowser.openSearch=async()=>{};
    WxBrowser.readOpened=WxBrowser.query=query;
    $("wxOpenPage").click();
    await idle();
    $("wxReadPage").click();
    await idle();
    const checkbox=$("wxAccounts").querySelector("input");
    check(checkbox&&$("wxAccounts").querySelectorAll("input").length===3&&$("wxRecovery").hidden,"account selection");
    check(checkbox.parentElement.textContent.startsWith("北京大学活动纪实"),"exact account first");
    checkbox.click();
    $("wxStart").value="2026-01-01";$("wxEnd").value="2026-01-31";
    document.body.dataset.fixture="waiting-links";
    $("wxStartJob").click();
    await new Promise(resolve=>setTimeout(resolve,3700));
    check($("wxArticles").options.length===1,"collection "+$("wxStatus").textContent);
    check(!$("wxJson").disabled&&!$("wxStyle").disabled,"reference actions");
    check($("wxPreview").textContent.includes("需要保留"),"reference preview");
    check($("wxSummary").textContent.includes("16 px"),"reference stats");
    $("wxImport").click();
    check($("articleDialog").open&&$("articleExcerpt").textContent.includes("需要保留"),"import staging");
    check(doc===before,"reference overwrote draft");
    $("articleDialog").close();
    document.body.dataset.fixture="waiting-flip";
    const swatch=document.createElement("canvas");
    swatch.width=16;swatch.height=24;
    function makePhoto(id,color){
      const ctx=swatch.getContext("2d");ctx.fillStyle=color;ctx.fillRect(0,0,16,24);
      return {type:"image",src:swatch.toDataURL(),name:id+"_album.png",w:16,h:24};
    }
    const picDoc=ArticleIO.decode({schema:"shiban.article",version:1,blocks:[makePhoto("01a","red"),makePhoto("01b","blue")]}).doc;
    const output=FlipPages.output(picDoc,builtin[0]);
    check(output.count===1,"flip not inferred");
    const area=document.createElement("div");
    area.style.width="250px";area.contentEditable="true";
    document.body.appendChild(area);area.focus();
    const range=document.createRange();range.selectNodeContents(area);range.collapse(true);
    getSelection().removeAllRanges();getSelection().addRange(range);
    check(document.execCommand("insertHTML",false,output.html),"editor insertion");
    const front=area.querySelector("svg image:nth-of-type(2)");
    check(front?.querySelector("animateTransform"),"missing click motion");
    front.dispatchEvent(new MouseEvent("click",{bubbles:true}));
    await wait();
    check(front.transform.animVal.numberOfItems>0&&front.transform.animVal.getItem(0).matrix.e<=-16,"front did not move");
    area.remove();
    // A visible SVG in an editable field isn't a Xiumi document component.
    // Simulate the receiving editor with a real, in-memory ClipboardEvent.
    document.body.dataset.fixture="waiting-xiumi";
    const paste=makeWriter({protocol:"https:",hostname:"xiumi.us",pathname:"/studio/v5",href:"https://xiumi.us/studio/v5#/paper/for/new"});
    const paper=document.createElement("article"),pageEl=document.createElement("div");
    paper.className="tn-paper-document-root";pageEl.className="tn-page-inst";
    paper.style.cssText="position:fixed;top:0;left:0;width:320px";pageEl.style.minHeight="40px";
    paper.append(pageEl);document.body.append(paper);
    const slicesInPaper=[],inst={pageMode:"flow",compElem:[pageEl],comp:{col1:{type:"group",items:slicesInPaper}}};
    const managers={
      clipboardManager:{createClipboard:(type,category,slices)=>({type,category,slices})},
      editingManager:{facility:{createPaperCompByCharacter:(kind,{src})=>({img1:{type:"image",src}})},
        queryFocusState:()=>"None",isEditingMode:()=>false}
    };
    const images=new Map(picDoc.blocks.map((b,i)=>[b.src,"https://img.xiumi.us/test/"+(i+1)+".jpg"]));
    const services={
      tower:{require:name=>managers[name]},
      tnScrolledPageManager:{getActivePage:()=>({find:selector=>selector===".tn-page-inst"?{compInst:()=>inst}:null})},
      wxArticleTransfer:{fetchBase64ImgsToStorage:async sources=>Object.fromEntries(sources.map(src=>[src,images.get(src)]))}
    };
    const previous=window.angular;
    window.angular={element:()=>({injector:()=>({get:name=>services[name]})})};
    function receive(event){
      if(!(event instanceof ClipboardEvent))return;
      const raw=event.clipboardData.getData("application/xiumi-comps; category=paper.comp");
      if(!raw)return;
      event.preventDefault();
      const {type,category,slices}=JSON.parse(raw);
      if(type!=="paper"||category!=="comp")return;
      slicesInPaper.push(...slices);
      for(const {editableSVG} of slices){
        if(editableSVG?.type!=="editable-svg")continue;
        const cell=document.createElement("div");
        cell.className="tn-cell-editable-svg";cell.innerHTML=editableSVG.htmlCode;
        pageEl.append(cell);
      }
    }
    document.body.addEventListener("paste",receive);
    try{
      const parts=xiumiParts(picDoc),result=await paste(parts);
      check(result.ok&&result.flips===1,"Xiumi paste "+JSON.stringify(result));
      check(slicesInPaper.length===1&&pageEl.querySelector(".tn-cell-editable-svg svg animateTransform[begin='click']"),"missing Xiumi flip component");
      for(const url of images.values())check(pageEl.innerHTML.includes(url),"missing hosted side "+url);
      const verified=await paste(parts,true);
      check(verified.ok&&slicesInPaper.length===1,"Xiumi verification "+JSON.stringify(verified));
      slicesInPaper.length=0;
      check(!(await paste(parts,true)).ok,"visible SVG without a paper component counted as saved");
    }finally{
      document.body.removeEventListener("paste",receive);
      paper.remove();
      if(previous===undefined)delete window.angular;else window.angular=previous;
    }

    // Hit-test the displayed SVG rather than dispatching to a hidden navigation
    // node. Only the SMIL in the album may change the active page.
    document.body.dataset.fixture="waiting-book";
    const effects=["turn","turn","turn","bloom","flight","scan","snow","letter"];
    const bookBlocks=effects.map((_,i)=>makePhoto(i+1,"hsl("+(i*41)+" 80% 55%)"));
    bookBlocks[0].flip={id:"01",side:"a",enabled:true,book:{
      version:1,chapters:[4,5,6,7],pages:effects.map(effect=>({effect}))
    }};
    const album=AlbumPages.build(bookBlocks);
    const reader=document.createElement("div");
    reader.style.cssText="position:fixed;top:0;left:0;width:min(340px,54vh);z-index:2147483647";
    reader.innerHTML=album.svg;
    document.body.append(reader);
    try{
      check(reader.querySelectorAll("svg").length===1&&reader.querySelectorAll("image").length===8,"book must be one SVG with eight images");
      function checkPage(page,action){
        const open=[...reader.querySelectorAll('g[id^="sbPage"]')].filter(g=>
          /^sbPage\d+$/.test(g.id)&&getComputedStyle(g).display!=="none"&&getComputedStyle(g).visibility==="visible");
        check(open.length===1&&open[0].id==="sbPage"+page,action+" expected page "+page+", visible "+open.map(g=>g.id));
      }
      await wait();
      checkPage(1,"cover");
      for(const [step,to] of [["Next1",2],["Jump3",6],["Prev6",5],["Next5",6],["Home6",2],["Jump4",7],["Next7",8],["Next8",1]]){
        const id="sb"+step;
        document.body.dataset.fixture="waiting-book-"+id;
        const rect=reader.querySelector("#"+id)?.getBoundingClientRect();
        check(rect?.width>0&&rect.height>0,"missing book control "+id);
        const clientX=rect.x+rect.width/2,clientY=rect.y+rect.height/2;
        const hit=document.elementFromPoint(clientX,clientY);
        check(hit?.id===id,"book "+id+" covered by "+(hit?.id||hit?.tagName));
        hit.dispatchEvent(new MouseEvent("click",{bubbles:true,cancelable:true,clientX,clientY,view:window}));
        await wait();
        checkPage(to,id);
      }
    }finally{reader.remove()}
    document.body.dataset.fixture="passed";
  }catch(e){document.body.dataset.fixture=e.message}
}

// Hosted opt-in only. One fixed public query in a disposable Chrome profile.
// Never access a desktop browser, use saved credentials or log page contents.
if(process.env.GITHUB_ACTIONS==="true"&&process.env.RUNNER_ENVIRONMENT==="github-hosted"&&
  process.platform==="win32"&&process.env.GITHUB_EVENT_NAME==="push"&&
  JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH,"utf8")).head_commit?.message?.includes("[check-wx-search]")){
  test("public WeChat search smoke test on the hosted runner",{timeout:65000},async t=>{
    const W=require("../extension/wechat-library.js");
    const browser=fs.readFileSync(path.join(__dirname,"../extension/wechat-browser.js"),"utf8");
    await driveHostedChrome(async({request,session,execute})=>{
      const chrome={windows:{getAll:async()=>[{id:1}]},tabs:{
        create:async({url})=>{
          assert.equal(url,"https://www.sogou.com/iweixin?tab=weixin_vertical&query=%E5%8C%97%E4%BA%AC%E5%A4%A7%E5%AD%A6&s_from=input");
          await request("POST",session+"/url",{url});return {id:1};
        },
        get:async()=>({id:1,url:await request("GET",session+"/url"),active:false,
          status:await execute("return document.readyState")==="complete"?"complete":"loading"}),
        remove:async()=>{} // The entire session is closed in finally.
      }};
      const runOn=async(id,fn,args=[])=>{
        const result=await execute("return ("+fn.toString()+").apply(null,arguments)",args);
        return [{result}];
      };
      const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
      const B=new Function("WxLibrary","chrome","sleep","runOn",browser+"\nreturn WxBrowser;")(W,chrome,sleep,runOn);
      let result;
      try{result=await B.query("北京大学",1,AbortSignal.timeout(30000))}
      catch(e){
        const u=new URL(await request("GET",session+"/url"));
        t.diagnostic("Search destination: "+u.origin+u.pathname.slice(0,70)+" "+[...u.searchParams.keys()].slice(0,12));
        if(e.pause)return t.skip("Search provider requested verification");
        if(/未能识别公众号署名/.test(e.message))throw e;
        const info=await execute("return [document.body?.innerText.length,document.forms.length,document.querySelectorAll('li').length]");
        return t.skip("No readable results: "+(e.message.startsWith("搜")||e.message.startsWith("未")?e.message:e.name)+" text/forms/li="+info);
      }
      const accounts=W.publicAccounts([...result.rows,...result.unlinked],"北京大学");
      t.diagnostic("Public search "+JSON.stringify({cards:result.cards,accounts:accounts.length,links:result.rows.length,more:result.more,exact:accounts.some(a=>a.name==="北京大学")}));
      if(!result.cards)return t.skip("Provider returned no cards");
      assert.ok(accounts.length>0&&result.rows.length>0);
    });
  });
}
