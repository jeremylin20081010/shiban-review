"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {pathToFileURL}=require("node:url");
const driveHostedChrome=require("./chrome-driver.cjs");

test("review modes guard reading, drafts, approval and locked copies on mobile",{
  skip:process.env.GITHUB_ACTIONS!=="true"||process.platform!=="win32"
},async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"shiban-reading-"));
  try{
    await driveHostedChrome(async({request,session,execute})=>{
      for(const offline of [true,false]){
        const source=fs.readFileSync(path.join(__dirname,offline?"../extension/reader.js":"../reader.js"),"utf8");
        const page=path.join(dir,offline?"offline.html":"online.html");
        const id=(offline?"a":"b").repeat(32);
        const data={id,version:1,rev:1,stage:"pending",title:"试读",text:["第一段",""],log:[],
          html:'<section data-index="0" tabindex="0"><span>第一段</span></section><img data-index="1" tabindex="0" alt="图例">'};
        const html='<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><body><script>'+
          source+'\n('+exercise.toString()+')('+JSON.stringify(data)+','+offline+');</script>';
        fs.writeFileSync(page,html);
        const hash=offline?"":"#"+id+"."+"c".repeat(48);
        await request("POST",session+"/url",{url:pathToFileURL(page).href+hash});
        let result;
        for(let i=0;i<60;i++){
          result=await execute("return document.body?.dataset.result");
          if(result)break;
          await new Promise(resolve=>setTimeout(resolve,100));
        }
        assert.equal(result,"passed",offline?"offline: "+result:"online: "+result);
      }
    },{mobileEmulation:{deviceMetrics:{width:320,height:640,pixelRatio:2}}});
  }finally{
    fs.rmSync(dir,{recursive:true,force:true});
  }
});

// Run the shipped reader with a local copy or an in-memory review service.
async function exercise(data,offline){
  const byId=id=>document.getElementById(id);
  const check=(ok,message)=>{if(!ok)throw Error(message)};
  const click=id=>byId(id).click();
  const text=()=>document.querySelector("#content span")||document.querySelector("#content section");
  // Response.json() may finish after the next timer tick in a cold browser.
  async function waitFor(rendered,step){
    for(let n=0;n<100;n++){
      if(rendered())return;
      await new Promise(resolve=>setTimeout(resolve,15));
    }
    throw Error(step+" · "+byId("msg")?.textContent);
  }
  let requests=0,confirmations=0;
  window.confirm=()=>{confirmations++;return true};
  window.fetch=async(url,options)=>{
    requests++;
    if(options.method==="POST"){
      const {action,i,value}=JSON.parse(options.body);
      data.log.push({i,value,action,old:data.text[i],version:data.version});
      if(action==="edit")data.text[i]=value;
      data.rev++;
      data.stage=action==="approve"?"approved":"editing";
    }
    return Response.json(data);
  };
  try{
    startReader(offline?data:null);
    await waitFor(()=>text()&&!byId("modes").hidden,"load article");
    const calls=requests;
    const first=text();
    check(byId("read").getAttribute("aria-pressed")==="true"&&byId("actions").hidden,"read first");
    check(document.documentElement.scrollWidth<=innerWidth,"narrow toolbar");
    first.click();
    document.querySelector("#content img").click();
    first.parentElement.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true}));
    click("approve");click("global");click("suggest");
    check(!byId("panel").open&&!confirmations&&requests===calls&&!document.querySelector("#content [tabindex]"),"read-only controls");
    click("modify");
    check(text()===first&&!byId("actions").hidden,"switch in place");
    document.querySelector("#content img").click();
    check(byId("panel").open&&byId("edit").hidden,"photo feedback");click("close");
    const selection=window.getSelection();
    selection.selectAllChildren(first);first.click();
    check(!byId("panel").open,"selection opens dialog");selection.removeAllRanges();
    first.parentElement.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true}));
    check(byId("panel").open,"keyboard edit");click("edit");
    byId("value").value="新文";byId("value").dispatchEvent(new Event("input"));
    click("close");click("read");first.click();
    check(!byId("panel").open&&requests===calls,"switch triggered a request");
    click("modify");click("resume");
    check(byId("value").value==="新文","draft lost");
    click("apply");
    await waitFor(()=>!byId("panel").open&&byId("log").querySelector("button"),"save edit");
    check(text().textContent==="新文","saved edit");
    click("read");
    const restore=byId("log").querySelector("button");
    check(restore.hidden,"read-only history");restore.click();
    check(!confirmations&&data.log.length===1,"unexpected restore");
    click("modify");click("approve");
    await waitFor(()=>byId("ver").textContent.includes("已通过"),"approve");
    check(byId("actions").hidden&&data.stage==="approved"&&confirmations===1,"return after approval");
    if(offline){
      check(!byId("out").hidden&&requests===0,"offline export");
    }else{
      click("modify");click("global");
      byId("value").value="暂存意见";byId("value").dispatchEvent(new Event("input"));click("close");
      data.version++;data.rev++;data.stage="review";click("refresh");
      await waitFor(()=>byId("ver").textContent.includes("待复审"),"load next version");
      check(byId("actions").hidden,"new version");
      click("modify");click("resume");
      check(byId("value").readOnly&&byId("comment").hidden,"stale draft");click("close");
      data.stage="final";data.rev++;click("refresh");
      await waitFor(()=>byId("ver").textContent.includes("已定稿"),"lock version");
      click("modify");text().click();
      check(byId("modes").hidden&&!byId("panel").open&&byId("draftText").textContent==="暂存意见","locked copy");
    }
    document.body.dataset.result="passed";
  }catch(error){document.body.dataset.result=error.stack||error.message}
}
