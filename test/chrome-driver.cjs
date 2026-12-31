"use strict";
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
// Poll real time so IndexedDB can open and commit before Chrome exits.
// This driver uses a fresh, disposable profile on the hosted runner.
async function driveHostedChrome(run,options={},headless=true){
    const exe=path.join(process.env.CHROMEWEBDRIVER||"","chromedriver.exe");
    assert.ok(fs.existsSync(exe),"Hosted ChromeDriver unavailable");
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
          headers:{"content-type":"application/json"},signal:AbortSignal.timeout(route==="/session"?45000:route.endsWith("/url")?40000:20000),
          body:payload===undefined?undefined:JSON.stringify(payload)});
        const result=await rs.json();
        if(!rs.ok){
          const kind=String(result.value?.error||"").replace(/[^a-z ]/gi,"").slice(0,40);
          const reason=String(result.value?.message||"").match(/net::ERR_[A-Z_]+|timed out receiving message from renderer|tab crashed/i)?.[0]||"";
          throw Error(["WebDriver",rs.status,kind,reason].filter(Boolean).join(" "));
        }
        return result.value;
      };
      const created=await request("POST","/session",{capabilities:{alwaysMatch:{
        browserName:"chrome",pageLoadStrategy:"eager",timeouts:{pageLoad:12000},
        "goog:chromeOptions":{...options,args:[...(headless?["--headless=new"]:[]),"--disable-background-networking","--no-first-run",...(options.args||[])]}
      }}});
      session="/session/"+created.sessionId;
      const execute=(script,args=[])=>request("POST",session+"/execute/sync",{script,args});
      await run({request,session,execute,pid:created.capabilities["goog:processID"]});
    }finally{
      if(session)await request("DELETE",session).catch(()=>{});
      driver.kill();
    }
}

module.exports=driveHostedChrome;
