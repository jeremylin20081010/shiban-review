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
      // Parse provider HTML, not the displayed Chrome tab. Check original and
      // editable template independently after JSON round-trip.
      const id="MP_WXS_12345",rid=id+"_post1",account="校园动态",title="活动日记";
      const long="https://mp.weixin.qq.com/s?__biz=MTIzNDU=&mid=12&idx=1&sn="+"a".repeat(32);
      const page='<meta property="og:title" content="'+title+'"><meta property="og:url" content="'+long+'&pass_ticket=PRIVATE">'+
        '<style>.credit {font-size:13px;color:#999}</style><span id="js_name">'+account+'</span><span id="publish_time">2026年1月10日</span>'+
        '<section id="js_content" style="visibility:hidden;opacity:0">'+raw+'<p class="credit">摄影 / 同学</p></section>';
      const item={title,date:"2026-01-10",account,accountId:id,fromHistory:true,rid,url:""};
      const trial=WxRead.start(q.summary().period,[{name:account,id}]);
      const collectPage=body=>WxBrowser.collect(item,trial.queue,new AbortController().signal,true,{body:async()=>body});
      for(const [source,why] of [[page.replace("MTIzNDU=","MTIzNDY="),"标识"],[page.replace(title,"另文"),"标题"],
        [page.replace("1月10日","1月11日"),"日期"],[page.replace(account,"错误账号"),"署名"],["<h1>安全验证</h1>","验证"]]){
        let rejected=false;
        try{await collectPage(source)}catch(e){rejected=e.message.includes(why)}
        check(rejected&&!trial.queue.results.length,"mismatch "+why);
      }
      await collectPage(page);
      const json=await WxBrowser.collectionFiles(trial).files[0].text();
      const imported=WxBrowser.reopen(json).queue.results[0];
      check(!/PRIVATE|didExecute|onerror|MP_WXS_/.test(json)&&!window.didExecute,"WeRead unsafe payload");
      check(imported.source.account===account&&imported.source.date===item.date&&imported.source.url.includes("mid=12"),"WeRead source");
      check(imported.original.html.includes("border-radius")&&imported.original.images.length===2&&
        imported.original.images.every(im=>im.dataUrl)&&JSON.stringify(imported.layout.capture?.tree||"").includes("circle"),"WeRead layout round trip");
      const staticPage=WxArchive.build(imported.original,document.createElement("section"));
      check([...staticPage.querySelectorAll("p")].some(node=>node.textContent.includes("摄影")&&node.style.fontSize==="13px"),"WeRead stylesheet");
      check(staticPage.querySelector("img")?.src.startsWith("data:")&&[...staticPage.querySelectorAll("section")].some(node=>node.style.backgroundImage.includes("data:image")),"WeRead embedded assets");
      // A publisher photo carousel uses foreignObject -> SVG backgrounds.
      // Preserve the safe motion and paint, but never execute an event,
      // mutate href or resolve an external SVG resource in the live DOM.
      const carousel='<svg viewBox="0 0 400 300"><g><animateTransform attributeName="transform" type="translate" begin="-2s" dur="4s" values="0 0; 10 10"/>'+
        '<set attributeName="href" to="https://outside.invalid/never"/><path style="fill:#cc0000;stroke-width:2" d="M1 1L9 9"/>'+
        '<foreignObject width="100%" height="100%"><svg viewBox="0 0 400 300" style="background-image:url('+bg+');width:100%"></svg></foreignObject>'+
        '<foreignObject width="100%" height="100%"><section><span>图说现场</span><img data-src="'+src+'" onerror="window.didExecute=true">'+
        '<iframe src="https://outside.invalid"></iframe></section></foreignObject></g></svg>';
      const archive=await WxArchive.capture('<div id="js_content">'+carousel+'</div>',new AbortController().signal);
      const body=WxArchive.build(archive,document.createElement("div"));
      check(body.querySelectorAll("foreignObject").length===2&&body.querySelector("foreignObject svg").style.backgroundImage.includes("data:image")
        &&body.querySelector("path").style.fill&&body.querySelector("animateTransform"),"SVG photo layers or paint lost");
      check(!body.querySelector("iframe,set,[onerror]")&&!window.didExecute&&body.querySelector("img").src.startsWith("data:"),"unsafe SVG child");
      const editor=await WxArchive.measure(archive);
      check(editor.reading?.assets.some(a=>a.src===bg)&&editor.reading.rows.some(r=>r.text.includes("图说现场")),"SVG editable view");
      const missing={...archive,images:archive.images.map((x,i)=>i?x:{src:x.src,reason:"failed"})};
      const oldCount=seen.length;
      const fixed=await WxArchive.repair(missing,new AbortController().signal);
      check(fixed.images.every(im=>im.dataUrl)&&!missing.images[0].dataUrl&&seen.length===oldCount+1,"targeted image repair");
      const capturePhoto=async html=>{
        const batch=WxRead.start(q.summary().period,[{name:account,id}]);
        await WxBrowser.collect(item,batch.queue,new AbortController().signal,true,{body:async()=>html});
        return batch.queue.results[0];
      };
      const photos=await capturePhoto('<script>window.appmsg_type="9";window.msg_title=window.title="'+title+'";window.desc="图集说明";'+
        'window.cgiDataNew={picture_page_info_list:[{cdn_url:"'+src+'"},{cdn_url:"'+bg+'"}]};window.didExecute=true</script>');
      check(photos.original.images.length===2&&photos.original.html.includes("图集说明")&&!photos.original.html.includes("script"),"photo message");
      const vector=await capturePhoto('<h1 id="activity-name">'+title+'</h1><section id="js_content"><svg><circle r="10"/></svg></section>');
      check(vector.original.html.includes("circle"),"vector-only source lost");
      let empty=false;
      try{await capturePhoto('<h1 id="activity-name">'+title+'</h1><section id="js_content"><p><br></p></section>')}catch(e){empty=e.kind==="missing"}
      check(empty,"empty shell counted as a successful article");
      // Old JSON: a white photo label was classified as a heading, a
      // two-tone paragraph inherited its longest run, and two slots were
      // combined into one editable numbered heading. Use no external pages.
      {
        const label="展厅里的第一束光",normal="展览记录了策展团队连续几个月的工作，观众沿着灯光走进大厅。",
          mixed="原色文字与重点文字共同组成这段内容。",heading="灯光的故事";
        const run=(from,to,size=15,weight=400,color="rgb(45, 45, 45)")=>({from,to,size,weight,color});
        const row=(text,runs,align="left")=>({text,role:"body",runs,align});
        const labelRow=row(label,[run(0,label.length,12,700,"rgb(255, 255, 255)")],"right");
        const mixedRow=row(mixed,[run(0,4),run(4,mixed.length,15,700,"rgb(160, 36, 15)")]);
        const normalRow=row(normal,[run(0,normal.length)]);
        const rows=[{role:"title",text:"灯光展",runs:[]},labelRow,mixedRow,normalRow,
          row("07",[run(0,2,16,700)]),row(heading,[run(0,heading.length,16,700,"rgb(255, 255, 255)")],"center")];
        const leaf=(role,style="")=>({tag:"p",role,style});
        const frame={assets:[],root:{tag:"section",children:[
          {tag:"img",role:"image",style:"width:100%;"},
          leaf("body","color:#fff;font-size:12px;"),leaf("body","font-weight:700;color:#a0240f;"),
          leaf("body","color:#2d2d2d;"),
          {tag:"section",children:[{...leaf("number","background-color:#cbab73;"),num:{digits:2}},
            leaf("heading","color:#fff;background-color:#a0240f;")]}
        ]}};
        const legacy={schema:"shiban.article",version:1,title:"灯光展",author:"摄影社",
          original:{html:'<div id="js_content"><img data-src="'+src+'"><p><span style="background-color:#cbab73"><strong>'+label+'</strong></span></p><p>'+mixed+'</p><p>'+normal+'</p><p style="background-color:#cbab73;transform:skew(-12deg)">07</p><p style="transform:skew(12deg);background-color:#a0240f">'+heading+'</p></div>',images:archive.images},
          layout:{options:{templateMode:"source"},paragraphs:rows,capture:{tree:frame,color:"#a0240f",name:"灯光展",styles:{body:"font-size:15px;"}}},
          blocks:[{type:"image",src},{type:"heading",text:label},{type:"paragraph",bold:true,text:mixed},
            {type:"paragraph",text:normal},{type:"heading",text:"07  "+heading}]};
        const first=ArticleIO.decode(legacy);
        const reparsed=ArticleIO.decode(JSON.parse(await ArticleIO.file(ArticleIO.pack(first.doc,first.theme)).text()));
        const holder=document.createElement("section");
        document.body.append(holder);
        try{
          for(const [data,width] of [[first,375],[reparsed,650]]){
            const d=data.doc,t={...data.theme,tree:TemplateTree.sanitize(data.theme.tree)};
            check(d.blocks[3].type==="caption"&&!d.blocks[4].bold,"legacy roles or bold");
            holder.style.width=width+"px";
            holder.innerHTML=renderArticle(d,t,true);
            const at=i=>holder.querySelector('[data-index="'+i+'"]');
            check(Array.from(holder.querySelectorAll("[data-index]"),n=>+n.dataset.index).join(",")==="0,1,2,3,4,5,6","misplaced original block");
            const bg=getComputedStyle(at(3).firstElementChild).backgroundColor;
            check(bg==="rgb(203, 171, 115)"&&getComputedStyle(at(3)).textAlign==="right"&&at(3).textContent===label,"lost label paint");
            check(getComputedStyle(at(4).firstElementChild).fontWeight==="400"&&getComputedStyle(at(4).lastElementChild).fontWeight==="700"&&
              getComputedStyle(at(4).lastElementChild).color==="rgb(160, 36, 15)","mixed range emphasis");
            check(at(5).textContent===normal&&getComputedStyle(at(5).firstElementChild).color==="rgb(45, 45, 45)"&&at(5).offsetHeight>0,"body invisible");
            check(at(6).textContent===heading&&holder.querySelector("[data-proof-label]")?.textContent==="07"&&holder.querySelectorAll("[data-proof-label]").length===1,"invented heading number");
            check(holder.querySelector("[data-proof-label]").style.transform==="skew(-12deg)"&&at(6).style.transform==="skew(12deg)","lost original frame angles");
            const visible=holder.textContent;
            holder.innerHTML=renderArticle(d,t);
            check(holder.textContent===visible&&!holder.querySelector("[data-index]"),"editable and exported content differ");
            d.blocks[4].text="新正文 <文本>";
            holder.innerHTML=renderArticle(d,t,true);
            check(at(4).textContent===d.blocks[4].text&&!at(4).children.length,"stale original runs after editing");
          }
          const fresh=ArticleIO.fromPage({rows,assets:[{at:1,src,w:500,h:300}]});
          check(fresh.blocks[1].type==="caption"&&!fresh.blocks[2].bold,"capture reintroduced false heading or bold");
          const modified=ArticleIO.decode(legacy);
          modified.doc.blocks[3].type="heading";
          check(ArticleIO.decode(ArticleIO.pack(modified.doc,modified.theme)).doc.blocks[3].type==="heading","manual role lost");
          const bad=ArticleIO.decode(legacy);
          bad.doc.paragraphs[2].runs[0].to=900;
          check(!sourceMarkup(bad.doc.blocks[4],bad.doc.paragraphs[2],{},bad.theme),"invalid range used");
          check(!sourceColor("rgb(256,0,0)")&&!sourceColor("#aa9911;display:none"),"unsafe inline paint");
        }finally{holder.remove()}
      }
      const noLink=page.replace(/<meta property="og:url"[^>]+>/,"");
      await collectPage(noLink);
      check(WxBrowser.reopen(await WxBrowser.collectionFiles(trial).files[0].text()).queue.results.some(v=>v.source.temporary),"WeRead temporary URL");
      window.fetch=async(url,opt)=>{
        check(url==="https://mp.weixin.qq.com/s/sample123"&&opt.credentials==="omit","public article leaked credentials");
        return new Response(page);
      };
      const match=await WxBrowser.identify("https://mp.weixin.qq.com/s/sample123?pass_ticket=PRIVATE",new AbortController().signal);
      check(match.id===id&&match.name===account,"identify publisher");

    }finally{window.fetch=realFetch}
    document.body.dataset.fixture="waiting-dialog";
    sample.remove();
    const before=doc;
    const url="https://mp.weixin.qq.com/s/fixture123";
    const account="北京大学";
    const records=[{url,account,title:"活动纪实",date:"2026-01-10"}];
    // Check manual RSS import and local-only re-export with stubbed responses.
    document.body.dataset.fixture="waiting-index";
    window.confirm=()=>true;
    WxBrowser.allowImages=async()=>true;
    const originalTimer=window.setTimeout;
    const items=[1,2,3].map(i=>"https://mp.weixin.qq.com/s/post00"+i);
    const xml='<rss version="2.0"><channel><title>校园动态</title>'+items.map((link,i)=>
      '<item><link>'+link+'</link><title>无关键词文章'+i+'</title><pubDate>'+(i===2?'Wed, 31 Dec 2025 12:00:00 +0800':'Fri, 09 Jan 2026 16:00:00 GMT')+'</pubDate></item>').join("")+
      '<item><link>https://outside.invalid/x</link></item></channel></rss>';
    const atom=WxIndex.fileAccount('<feed xmlns="http://www.w3.org/2005/Atom"><title>校园动态</title><entry><title>跨年</title><link href="'+url+'"/><published>2025-12-31T16:00:00Z</published></entry></feed>');
    check(atom.seeds.length===1&&atom.seeds[0].date==="2026-01-01","Atom dates");
    check(WxIndex.fileAccount(xml).invalid===1,"external link");
    await WxIndex.save([WxIndex.fileAccount(xml)]);
    const paths=[];
    window.fetch=async request=>{paths.push(request);throw Error("unexpected network request")};
    const realCollect=WxBrowser.collect;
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
      const all=[],counts=[3,4,4,7,5,2,3];
      let serial=0;
      for(const [k,n] of counts.entries()){
        const articles=Array.from({length:n},()=>{
          const i=++serial;
          return {...q.results[0],title:"稿件"+i,source:{...q.results[0].source,date:"2026-01-10",url:"https://mp.weixin.qq.com/s/sample"+i}};
        });
        const report={period:q.summary().period,part:k+1,total:28,success:n};
        all.push(new File([JSON.stringify({schema:"shiban.collection",version:1,articles,report})],"collection-"+(k+1)+".json"));
      }
      const report=new File([JSON.stringify({period:q.summary().period,success:28,errors:[{reason:"单篇缺失"}]})],"report.json");
      await ArticlePanel.openFiles([report,...all.reverse()]);
      check($("articlePick").options.length===28&&$("articleBatch").textContent.includes("28 / 28")&&
        $("articleTitle").textContent==="稿件1"&&!$("articlePaper").hidden,"split JSON picker "+$("articleMessage").textContent);
      $("articlePick").value="27";await $("articlePick").onchange();
      check($("articleTitle").textContent==="稿件28"&&$("articlePaper").childElementCount===1&&doc===before,"wrong final article");
      $("articleDialog").close();await new Promise(resolve=>originalTimer(resolve,30));
      $("wxOpen").click();check(!$("wxDesktop")&&!$("wxWeb"),"legacy UI still visible");
      $("wxLocal").click();await idle();$("wxKeyword").value="校园";
      $("wxSearch").click();await idle();
      const hits=$("wxAccounts").querySelectorAll("input");
      check(hits.length===1,"catalog "+$("wxFeedback").textContent);
      hits[0].click();
      $("wxStart").value="2026-01-10";$("wxEnd").value="2026-01-10";
      $("wxStartJob").click();await idle();
      check($("wxArticles").options.length===2&&$("wxContinue").hidden,"batch "+$("wxStatus").textContent);
      check($("wxStatus").textContent.includes("范围外 1"),"date filter");
      check(paths.length===0&&fetched.length===2,"request count");
      check(!$("wxView").hidden&&$("wxStats").textContent.includes("HTML"),"missing original switch");
      $("wxView").click();check($("wxStats").textContent.includes("原文静态预览"),"preview toggle");$("wxView").click();
      document.body.dataset.fixture="waiting-cache";
      $("wxOffline").click();$("wxLocal").click();await idle();
      check($("wxAccounts").textContent.includes("3 篇"),"history not persisted");
      $("wxAccounts").querySelector("input").click();$("wxStartJob").click();await idle();
      check($("wxStatus").textContent.includes("替换本批")&&$("wxArticles").options.length===2,"previous batch lost");
      $("wxReplace").click();$("wxStartJob").click();await idle();
      check($("wxStatus").textContent.includes("来自缓存 2")&&paths.length===0&&fetched.length===2,"offline "+$("wxStatus").textContent);
      $("wxOffline").click();
      WxBrowser.collect=realCollect;
      $("wxShelf").click();
      document.body.dataset.fixture="waiting-reader";
      WxRead.grant=async()=>true;
      const id="MP_WXS_1010";
      let attempts=0;
      WxRead.client=()=>({
        shelf:async()=>[{name:account,id,label:"微信读书"},{name:"北京大学医院",id:"MP_WXS_1020",label:"微信读书"}],
        page:async(book,offset)=>{
          check(book===id,"wrong WeRead account");
          return !offset?{count:1,rows:[{rid:id+"_post",date:records[0].date,title:records[0].title,url:""}]}:{count:0,rows:[]};
        },
        body:async rid=>{
          check(rid===id+"_post","wrong article");
          if(!attempts++)throw WxRead.pause("登录过期");
          return '<h1 id="activity-name">活动纪实</h1><div id="js_content">'+raw.split('<section style="background-image:')[0]+'</div>';
        }
      });
      $("wxKeyword").value=account;$("wxSearch").click();await idle();
      const choices=$("wxAccounts").querySelectorAll("input");
      check(choices.length===2&&choices[0].parentElement.textContent.startsWith(account+"微信读书"),"WeRead exact name first");
      choices[0].click();$("wxReplace").click();
      $("wxStartJob").click();await idle();
      check(!$("wxContinue").hidden&&$("wxStatus").textContent.includes("登录过期")&&$("wxJson").disabled,"WeRead lost pause");
      $("wxContinue").click();await idle();
      check(attempts===2&&paths.length===0&&$("wxContinue").hidden,"WeRead did not resume");
      // Reproduce identifying an unlisted publisher, encountering a
      // permission error, confirming an add, then continuing the same job.
      const lookup=WxBrowser.identify,clientFactory=WxRead.client;
      let joined=false,adds=0,blocked=true;
      const listed={id,name:account,label:"微信读书",readerKey:"sample42"};
      const newShelf=async()=>joined?[listed]:[];
      WxRead.client=()=>({...clientFactory(),shelf:newShelf,
        page:async(book,offset)=>{
          if(!joined)WxRead.response("page",{status:200,code:-2042});
          if(blocked)throw Object.assign(WxRead.pause("目录 · 服务码 -2041"),{readerId:book});
          return clientFactory().page(book,offset);
        },
        join:async requested=>{check(requested===id,"wrong add");adds++;joined=true;return newShelf()}});
      WxBrowser.identify=async()=>({id,name:account,label:"原文识别"});
      $("wxReload").click();await idle();
      $("wxIdentify").click();await idle();
      const button=name=>[...$("wxReaderActions").querySelectorAll("button")].find(b=>b.textContent===name);
      check(button("加入微信读书书架")&&adds===0,"missing explicit shelf action");
      $("wxReplace").click();$("wxStartJob").click();await idle();
      check(!adds&&!$("wxContinue").hidden&&$("wxStatus").textContent.includes("-2042"),"incorrect catalog error");
      button("加入微信读书书架").click();button("取消").click();
      check(!adds&&button("加入微信读书书架"),"cancelled shelf add");
      button("加入微信读书书架").click();button("确认加入").click();await idle();
      check(adds===1&&$("wxReaderActions").querySelector("a")?.href.endsWith("/reader/sample42")&&
        !$("wxContinue").hidden&&!$("wxReplace").checked,"shelf recovery");
      $("wxContinue").click();await idle();
      const recovery=$("wxStatus").querySelector("a");
      check(!($("wxContinue").hidden||$("wxReplace").checked)&&$("wxStatus").textContent.includes("-2041")&&
        recovery?.href==="https://weread.qq.com/web/mp/reader/sample42"&&recovery.textContent.includes(account)&&
        recovery.rel.includes("noreferrer")&&$("wxJson").disabled,"missing reader recovery");
      blocked=false;$("wxContinue").click();await idle();
      check(!$("wxStatus").querySelector("a")&&adds===1&&$("wxContinue").hidden&&$("wxArticles").options.length===1,"resume after add "+$("wxStatus").textContent);
      WxBrowser.identify=lookup;WxRead.client=clientFactory;
      await WxIndex.clear();
      check(!(await WxIndex.all()).length&&!(await WxIndex.cached({url:items[0]})),"index cleanup");
    }finally{window.fetch=realFetch;window.setTimeout=originalTimer}
    check($("wxArticles").options.length===1,"collection "+$("wxStatus").textContent);
    check(!$("wxJson").disabled&&!$("wxStyle").disabled,"reference actions");
    check($("wxStats").textContent.includes("原文静态预览"),"WeRead should open original view");
    $("wxView").click();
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
