"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),{spawnSync}=require("node:child_process");
const cwd=path.resolve(__dirname,"../native/wechat");
test("background helper uses a bounded public search scope, no global input or desktop capture",()=>{
  const src=["Host.cs","Search.cs"].map(p=>fs.readFileSync(path.join(cwd,p),"utf8")).join("\n");
  assert.doesNotMatch(src,/SendInput|SendKeys|SendMessage|PostMessage|SetCursorPos|SetForegroundWindow|ShowWindow|keybd_event|mouse_event|GetClipboard|Clipboard\.|SetFocus\(|CopyFromScreen|PrintWindow|OpenProcess|ReadProcessMemory|HttpClient|WebClient|Process\.Start/);
  assert.match(src,/AutoSetFocus=0/);
  assert.match(src,/GetForegroundWindow\(\)==handle/);
  assert.match(src,/allowed_origins=new\[\]\{Origin\(id\)\}/);
});
test("compile and test Windows search host in GitHub's disposable Windows runner",{
  skip:process.platform!=="win32"||process.env.GITHUB_ACTIONS!=="true"||process.env.RUNNER_ENVIRONMENT!=="github-hosted",
  timeout:90000
},()=>{
  const opts={cwd,encoding:"utf8",windowsHide:true,timeout:40000};
  function run(exe,args){
    const p=spawnSync(exe,args,opts);
    if(p.status!==0)throw Error([p.error,p.status,p.stdout,p.stderr].join("\n"));
    return p.stdout;
  }
  run(process.env.ComSpec,["/d","/c","Build.cmd"]);
  const csc=path.join(process.env.SystemRoot,"Microsoft.NET","Framework64","v4.0.30319","csc.exe");
  run(csc,["/nologo","/codepage:65001","/platform:x64","/out:out/PolicyTest.exe","/r:out/ShibanUIA.dll","Search.cs",path.join(__dirname,"WindowsSearch.cs")]);
  assert.match(run(path.resolve(cwd,"out/PolicyTest.exe"),[]),/passed/);
  const origin=spawnSync(path.resolve(cwd,"out/ShibanWechat.exe"),["https://example.invalid/"],opts);
  assert.equal(origin.status,2);
  // This test is restricted to the disposable GitHub-hosted Windows image.
  // Exercise the shipped GUI binary over Chrome's actual length-prefixed pipes.
  const tmp=path.join(process.env.LOCALAPPDATA,"Shiban","WechatSearch");
  assert.ok(!fs.existsSync(tmp));
  fs.mkdirSync(tmp,{recursive:true});
  for(const name of ["ShibanWechat.exe","ShibanUIA.dll"])fs.copyFileSync(path.join(cwd,"out",name),path.join(tmp,name));
  const caller="chrome-extension://"+"a".repeat(32)+"/";
  fs.writeFileSync(path.join(tmp,"com.shiban.wechat_search.json"),JSON.stringify({allowed_origins:[caller]}));
  const invoke=(command,source=caller)=>{
    const input=Buffer.from(JSON.stringify({version:1,command}));
    const header=Buffer.alloc(4);header.writeUInt32LE(input.length);
    return spawnSync(path.join(tmp,"ShibanWechat.exe"),[source,"--parent-window=0"],
      {windowsHide:true,input:Buffer.concat([header,input]),timeout:20000});
  };
  const ping=invoke("ping");
  assert.equal(ping.status,0);
  assert.equal(ping.stdout.readUInt32LE(0),ping.stdout.length-4);
  assert.deepEqual(JSON.parse(ping.stdout.subarray(4)),{version:1,code:"connected"});
  assert.equal(invoke("ping",caller.replace("aaaa","bbbb")).status,2);
  assert.equal(JSON.parse(invoke("unknown").stdout.subarray(4)).code,"request");
});

const W=require("../extension/wechat-library.js");
const desktopCode=fs.readFileSync(path.join(__dirname,"../extension/wechat-desktop.js"),"utf8");
const desktop=chrome=>new Function("WxLibrary","chrome",desktopCode+"\nreturn WxDesktop;")(W,chrome);
test("Chrome asks on demand, sends only the keyword, filters returned links and keeps the date/author check",async()=>{
  const sent=[];
  let message,disconnected=false;
  const chrome={permissions:{request:async options=>{
    assert.deepEqual(options,{permissions:["nativeMessaging"]});return true;
  }},runtime:{id:"fixture",connectNative(name){
    assert.equal(name,"com.shiban.wechat_search");
    return {
      onDisconnect:{addListener(){}},onMessage:{addListener(fn){message=fn}},
      postMessage(msg){sent.push(msg);message({version:1,code:"ok",accounts:["北京大学","其他账号"],links:[
        "https://mp.weixin.qq.com/s/test-post?pass_ticket=private","https://mp.weixin.qq.com/s/test-post",
        "https://mp.weixin.qq.com/s?signature=secret","https://other.example/s/test-post"
      ]})},disconnect(){disconnected=true}
    };
  }}};
  const D=desktop(chrome);
  assert.equal(sent.length,0);
  const response=await D.request("北京",new AbortController().signal);
  assert.deepEqual(sent,[{version:1,command:"search",keyword:"北京"}]);
  assert.deepEqual(response,{names:["北京大学"],links:["https://mp.weixin.qq.com/s/test-post"],titles:[""]});
  assert.ok(disconnected);
  const choices=D.candidates(response,[{name:"北京大学",label:"本地订阅",feed:true,id:"gh_123"}]);
  assert.equal(choices[0].id,"gh_123");
  assert.equal(choices[1].rawLink,true);
  const job=W.batch(W.range("2026-01-01","2026-01-01"),[],response.links);
  assert.equal(job.queue.todo[0].account,"");
  assert.equal(job.queue.inspect(job.queue.todo[0],{url:response.links[0],account:"真实署名",date:"2026-01-02"}),null);
  for(const code of ["closed","occupied","busy","multiple","unsupported","no_submit","empty","focus","changed"])
    assert.throws(()=>D.parse({version:1,code},"北京"));
  assert.throws(()=>D.parse({version:1,code:"ok",links:[],accounts:[" unrelated "]},"北京"));
});
test("declining, cancelling or losing a native session never invokes a fallback provider",async()=>{
  let attempts=0,close;
  const chrome={permissions:{request:async()=>false},runtime:{id:"fixture",connectNative(){
    attempts++;
    return {onDisconnect:{addListener(cb){close=cb}},onMessage:{addListener(){}},postMessage(){},disconnect(){}};
  }}};
  const D=desktop(chrome),c=new AbortController();
  await assert.rejects(D.request("测试",c.signal),/未授权/);
  assert.equal(attempts,0);
  chrome.permissions.request=async()=>true;
  const lost=D.request("",c.signal);await new Promise(r=>setImmediate(r));close();
  await assert.rejects(lost,/无法连接/);
  const cancelled=D.request("测试",c.signal);await new Promise(r=>setImmediate(r));c.abort();
  await assert.rejects(cancelled,/停止/);assert.equal(attempts,2);
});
