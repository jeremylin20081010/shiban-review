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
    document.body.dataset.fixture="passed";
  }catch(e){document.body.dataset.fixture=e.message}
}
