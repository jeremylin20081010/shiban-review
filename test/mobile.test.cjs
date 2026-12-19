"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {pathToFileURL}=require("node:url");
const {execFileSync}=require("node:child_process");

// The hosted Windows runner includes Chrome. Keep ordinary local unit tests
// independent of a browser installation. No screenshots, accounts or live pages.
test("Chrome measures nested template widths and refreshes local checks",{
  skip:process.env.GITHUB_ACTIONS!=="true"||process.platform!=="win32"
},()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"shiban-preview-"));
  try{
    const page=path.join(dir,"index.html");
    const root=path.resolve(__dirname,"../extension");
    fs.cpSync(root,dir,{recursive:true});
    const html=fs.readFileSync(page,"utf8").replace('<script src="connect.js"></script>',"")
      .replace("</body>",'<script src="fixture.js"></script></body>');
    fs.writeFileSync(page,html);
    fs.writeFileSync(path.join(dir,"fixture.js"),"("+fixture.toString()+")()");
    const chrome=path.join(process.env.ProgramFiles,"Google","Chrome","Application","chrome.exe");
    const dom=execFileSync(chrome,["--headless=new","--disable-gpu","--no-first-run","--disable-background-networking",
      "--user-data-dir="+path.join(dir,"profile"),"--window-size=1320,900","--virtual-time-budget=8000",
      "--dump-dom",pathToFileURL(page).href],{encoding:"utf8",timeout:45000,maxBuffer:4000000,windowsHide:true});
    assert.equal(dom.match(/data-fixture="([^"]*)"/)?.[1],"passed");
  }finally{
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:300});
  }
});
async function fixture(){
  const check=(ok,msg)=>{if(!ok)throw Error(msg)};
  const wait=()=>new Promise(resolve=>setTimeout(resolve,850));
  try{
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
    const before=doc;
    const url="https://mp.weixin.qq.com/s/fixture123";
    const account="北京大学";
    const records=[{url,account,title:"活动纪实",date:"2026-01-10"}];
    WxBrowser.grant=async paid=>{check(!paid,"unexpected paid mode");return true};
    // Run the actual isolated parser against inert DOM with real selector shapes.
    const form=document.createElement("form");form.action="https://weixin.sogou.com/weixin";
    form.innerHTML='<input name="query"><input type="button" class="swz" value="搜文章">';
    const host=document.createElement("div");host.append(form);
    let submitted="";
    form.querySelector(".swz").onclick=()=>{submitted=form.elements.query.value};
    const home="https://weixin.sogou.com/";
    check(submitWxKeyword("北京大学",host,home)==="sent"&&submitted==="北京大学","native search form");
    form.action="https://weixin.sogou.com/search";
    check(submitWxKeyword("校园",host,home)==="sent"&&submitted==="校园","form controls search path");
    form.action="https://example.org/weixin";
    check(submitWxKeyword("别的词",host,home)==="missing"&&submitted==="校园","ignore external form");
    check(submitWxKeyword("别的词",host,home+"antispider/")==="moved","ignore verification");
    const page=document.createElement("template");
    page.innerHTML=`<div class="all-time-y2">以下内容来自微信公众平台</div>
      <aside><ul class="news-list"><li><h3><a href="/link?url=side">侧栏</a></h3>
        <span class="all-time-y2">侧栏署名</span></li></ul></aside>
      <div class="news-box"><ul class="news-list">
        <li id="sogou_vr_11002601_box_0"><div class="txt-box">
          <h3><a href="/link?url=example" uigs="article_title_0">另一条<em>新闻</em></a></h3>
          <p>摘要中写着未找到相关内容</p><div class="s-p"><span class="all-time-y2">其他署名</span>
          <span class="s2"><script>document.write(timeConvert('1779799010'))</script></span></div>
        </div></li>
        <li><div class="txt-box"><h3><a data-url="${url}">活动纪实</a></h3>
          <span class="all-time-y2">北京<em>大学</em></span><div class="s-p"><time datetime="2026-01-10"></time></div></div></li>
        <li><h3><a href="javascript:void(0)">待查</a></h3><div class="s-p">公众号：北京大学图书馆<span class="s2">昨天</span></div></li>
      </ul></div><a id="sogou_next" href="?page=2">下一页</a>`;
    const parsed=readWxSearch(page.content,WxLibrary.searchUrl("北京大学",1));
    check(parsed.rows.length===3&&!parsed.empty&&parsed.more,"public search DOM");
    check(parsed.rows[0].date==="1779799010"&&parsed.rows[0].url==="https://weixin.sogou.com/link?url=example","time and relative URL");
    check(parsed.rows[2].account==="北京大学图书馆"&&!parsed.rows[2].url,"plain byline");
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
    $("wxOpen").click();$("wxKeyword").value="北京大学";
    const query=WxBrowser.query;
    WxBrowser.query=async()=>{throw Error("未能识别公众号署名")};
    $("wxSearch").click();
    await new Promise(resolve=>setTimeout(resolve,20));
    check(!$("wxRecovery").hidden&&$("wxFeedback").textContent.includes("署名"),"missing recovery");
    WxBrowser.openSearch=async()=>{};
    WxBrowser.readOpened=WxBrowser.query=query;
    $("wxOpenPage").click();
    await new Promise(resolve=>setTimeout(resolve,20));
    $("wxReadPage").click();
    await new Promise(resolve=>setTimeout(resolve,20));
    const checkbox=$("wxAccounts").querySelector("input");
    check(checkbox&&$("wxAccounts").querySelectorAll("input").length===3&&$("wxRecovery").hidden,"account selection");
    check(checkbox.parentElement.textContent.startsWith("北京大学活动纪实"),"exact account first");
    checkbox.click();
    $("wxStart").value="2026-01-01";$("wxEnd").value="2026-01-31";
    $("wxStartJob").click();
    await new Promise(resolve=>setTimeout(resolve,3700));
    check($("wxArticles").options.length===1,"collection "+$("wxStatus").textContent);
    check(!$("wxJson").disabled&&!$("wxStyle").disabled,"reference actions");
    check($("wxPreview").textContent.includes("需要保留"),"reference preview");
    check($("wxSummary").textContent.includes("16 px"),"reference stats");
    $("wxImport").click();
    check($("articleDialog").open&&$("articleExcerpt").textContent.includes("需要保留"),"import staging");
    check(doc===before,"reference overwrote draft");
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
    const exe=path.join(process.env.CHROMEWEBDRIVER||"","chromedriver.exe");
    if(!fs.existsSync(exe))return t.skip("Hosted ChromeDriver unavailable");
    const driver=require("node:child_process").spawn(exe,["--port=0"],{windowsHide:true,stdio:["ignore","pipe","pipe"]});
    let session,request;
    try{
      const port=await new Promise((resolve,reject)=>{
        let output="";
        const timer=setTimeout(()=>reject(Error("ChromeDriver startup timeout")),12000);
        const read=bytes=>{
          output+=bytes;
          const match=output.match(/successfully on port (\d+)/i);
          if(match){clearTimeout(timer);resolve(Number(match[1]))}
        };
        driver.stdout.on("data",read);driver.stderr.on("data",read);
        driver.once("error",reject);
      });
      request=async(method,route,payload)=>{
        const rs=await fetch("http://127.0.0.1:"+port+route,{method,redirect:"error",
          headers:{"content-type":"application/json"},signal:AbortSignal.timeout(15000),
          body:payload===undefined?undefined:JSON.stringify(payload)});
        const result=await rs.json();
        if(!rs.ok)throw Error("WebDriver: "+rs.status);
        return result.value;
      };
      const created=await request("POST","/session",{capabilities:{alwaysMatch:{
        browserName:"chrome",pageLoadStrategy:"eager",timeouts:{pageLoad:12000},
        "goog:chromeOptions":{args:["--headless=new","--disable-background-networking","--no-first-run"]}
      }}});
      session="/session/"+created.sessionId;
      const execute=(script,args=[])=>request("POST",session+"/execute/sync",{script,args});
      const chrome={windows:{getAll:async()=>[{id:1}]},tabs:{
        create:async({url})=>{
          assert.equal(url,"https://weixin.sogou.com/");
          await request("POST",session+"/url",{url});return {id:1};
        },
        get:async()=>({id:1,url:await request("GET",session+"/url"),active:false,
          status:await execute("return document.readyState")==="complete"?"complete":"loading"}),
        update:async(id,{url})=>{
          assert.equal(url,W.searchUrl("北京大学",1));
          await request("POST",session+"/url",{url});
        },
        remove:async()=>{} // The entire session is closed in finally.
      }};
      const runOn=async(id,fn,args=[])=>{
        if(fn.name==="submitWxKeyword"){
          const meta=await execute(`const f=document.forms[0];if(!f)return null;
            const action=new URL(f.action);return [action.origin,action.pathname.slice(0,60),f.method,
              Array.from(f.elements).slice(0,12).map(el=>[el.type,el.name,el.className].join("/")).join(" ")];`);
          t.diagnostic("Search form structure: "+JSON.stringify(meta));
        }
        const result=await execute("return ("+fn.toString()+").apply(null,arguments)",args);
        if(fn.name==="submitWxKeyword"){
          t.diagnostic("Search form state: "+result);
          if(result==="missing"){
            const sizes=await execute("return [document.forms.length,!!document.querySelector('form #query'),!!document.querySelector('form input[name=query]'),!!document.querySelector('form [uigs=search_article]'),new URL(document.forms[0]?.action||location.href).pathname==='/weixin']");
            t.diagnostic("Form count/query-id/query-name/search-article/weixin: "+sizes);
          }
        }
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
      t.diagnostic("Public search "+JSON.stringify({cards:result.cards,accounts:accounts.length,links:result.rows.length,exact:accounts.some(a=>a.name==="北京大学")}));
      if(!result.cards)return t.skip("Provider returned no cards");
      assert.ok(accounts.length>0&&result.rows.length>0);
    }finally{
      if(session)await request("DELETE",session).catch(()=>{});
      driver.kill();
    }
  });
}
