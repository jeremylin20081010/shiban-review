"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),{spawnSync}=require("node:child_process");
const cwd=path.resolve(__dirname,"../native/wechat");
test("background helper uses a bounded public search scope, no global input or desktop capture",()=>{
  const src=["Host.cs","Search.cs","History.cs"].map(p=>fs.readFileSync(path.join(cwd,p),"utf8")).join("\n");
  assert.doesNotMatch(src,/SendInput|SendKeys|SendMessage|PostMessage|SetCursorPos|SetForegroundWindow|SetActiveWindow|BringWindowToTop|ShowWindow|keybd_event|mouse_event|GetClipboard|Clipboard\.|SetFocus\(|CopyFromScreen|PrintWindow|OpenProcess|ReadProcessMemory|HttpClient|WebClient|Process\.Start/);
  // The installer writes its own NativeMessagingHosts registry value once.
  // Only the two guarded methods may write a list position.
  const registration='entry.SetValue("",Manifest,RegistryValueKind.String);';
  assert.equal(src.split(registration).length,2);
  const scroll="list.SetScrollPercent(-1,target);";
  assert.equal(src.split(scroll).length,2);
  assert.match(src,/verify\(\);\s*list\.SetScrollPercent\(-1,target\);\s*verify\(\);/);
  const relative="list.Scroll((ScrollAmount)2,(ScrollAmount)(up?0:3));";
  assert.equal(src.split(relative).length,2);
  assert.match(src,/verify\(\);\s*list\.Scroll\([^;]+\);\s*verify\(\);/);
  assert.doesNotMatch(src.replace(registration,"").replace(scroll,"").replace(relative,""),/\.(?:SetValue|Invoke|Select|Scroll|ScrollIntoView|SetScrollPercent|DoDefaultAction|SetFocus|Toggle|Expand|Collapse)\s*\(/);
  // The sole child process belongs to the installer's explicit self-test,
  // targets only its verified, fixed installation and receives a ping.
  const verify=src.slice(src.indexOf("internal static void Verify("),src.indexOf("static void Setup("));
  assert.doesNotMatch(src.replace(verify,""),/ProcessStartInfo|new Process\b|probe\.Start/);
  assert.match(verify,/new ProcessStartInfo\(Exe,Origin\(id\)/);
  assert.match(verify,/UseShellExecute=false,CreateNoWindow=true/);
  assert.match(verify,/command="ping"/);
  assert.doesNotMatch(verify,/command="search"/);
  assert.match(src,/AutoSetFocus=0/);
  assert.match(src,/front=GetForegroundWindow\(\)/);
  assert.match(src,/front==IntPtr.Zero\|\|front==handle\|\|GetAncestor\(front,3\)==handle/);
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
  run(csc,["/nologo","/codepage:65001","/platform:x64","/out:out/PolicyTest.exe","/r:System.Web.Extensions.dll","/r:out/ShibanUIA.dll","Search.cs","History.cs",path.join(__dirname,"WindowsSearch.cs")]);
  assert.match(run(path.resolve(cwd,"out/PolicyTest.exe"),[]),/passed/);
  const origin=spawnSync(path.resolve(cwd,"out/ShibanWechat.exe"),["https://example.invalid/"],opts);
  assert.equal(origin.status,2);
  // This test is restricted to the disposable GitHub-hosted Windows image.
  // Exercise the shipped GUI binary over Chrome's actual length-prefixed pipes.
  const tmp=path.join(process.env.LOCALAPPDATA,"Shiban","WechatSearch");
  assert.ok(!fs.existsSync(tmp));
  run(csc,["/nologo","/codepage:65001","/platform:x64","/out:out/InstallTest.exe","/main:InstallerFixture",
    "/r:out/ShibanUIA.dll","/r:System.Web.Extensions.dll","/r:System.Windows.Forms.dll","/r:System.Drawing.dll",
    "Host.cs","Search.cs","History.cs",path.join(__dirname,"WindowsInstall.cs")]);
  const [reply,legacy,current]=JSON.parse(run(path.join(cwd,"out","InstallTest.exe"),["sample"]));
  const parse=desktop({}).parse;
  assert.deepEqual(parse(reply,"示例"),{names:["示例大学"],links:[],titles:[]});
  assert.equal(legacy.code,"unsupported");
  assert.throws(()=>parse(current,"示例"),/WX-27/);
  run(path.join(cwd,"out","InstallTest.exe"),["a".repeat(32)]);
  const caller="chrome-extension://"+"a".repeat(32)+"/";
  const invoke=(command,source=caller)=>{
    const input=Buffer.from(JSON.stringify({version:1,command}));
    const header=Buffer.alloc(4);header.writeUInt32LE(input.length);
    return spawnSync(path.join(tmp,"ShibanWechat.exe"),[source,"--parent-window=0"],
      {windowsHide:true,input:Buffer.concat([header,input]),timeout:20000});
  };
  const check=id=>spawnSync(path.join(cwd,"out","InstallTest.exe"),["check-"+id],opts);
  assert.equal(check("a".repeat(32)).status,0);
  assert.match(check("b".repeat(32)).stdout,/WX-03/);
  const ping=invoke("ping");
  assert.equal(ping.status,0);
  assert.equal(ping.stdout.readUInt32LE(0),ping.stdout.length-4);
  assert.deepEqual(JSON.parse(ping.stdout.subarray(4)),{version:1,revision:2,code:"connected",history:1,searchProbe:1,passive:1,paging:1,recovery:1,direct:1});
  assert.equal(invoke("ping",caller.replace("aaaa","bbbb")).status,2);
  for(const command of ["unknown","history","search","profile_scroll"])assert.equal(JSON.parse(invoke(command).stdout.subarray(4)).code,"request");
  const dll=path.join(tmp,"ShibanUIA.dll");
  fs.renameSync(dll,dll+".missing");
  try{assert.match(check("a".repeat(32)).stdout,/WX-02/)}
  finally{fs.renameSync(dll+".missing",dll)}
  run(path.join(cwd,"out","InstallTest.exe"),["remove"]);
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
  assert.deepEqual(sent,[{version:1,revision:2,command:"results_snapshot",keyword:"北京"}]);
  assert.deepEqual(response,{names:["北京大学"],links:["https://mp.weixin.qq.com/s/test-post"],titles:[""]});
  assert.ok(disconnected);
  const choices=D.candidates(response,[{name:"北京大学",label:"本地订阅",feed:true,id:"gh_123"}]);
  assert.equal(choices[0].passive,true);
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

test("diagnose Chrome native disconnects inside the callback without leaking raw paths",async()=>{
  for(const [message,code] of [
    ["Specified native messaging host not found.","WX-02"],
    ["Access to the specified native messaging host is forbidden.","WX-03"],
    ["Failed to start native messaging host.","WX-04"],
    ["Native host has exited.","WX-05"],
    ["Error when communicating with the native messaging host.","WX-06"],
    ["Extension context invalidated.","WX-01"],
    ["Unknown diagnostic","WX-08"]
  ]){
    let close;
    const runtime={id:"fixture",connectNative:()=>({
      onDisconnect:{addListener(cb){close=cb}},onMessage:{addListener(){}},
      disconnect(){},postMessage(){runtime.lastError={message:message+" PRIVATE_PATH"};close();delete runtime.lastError}
    })};
    const D=desktop({runtime,permissions:{contains:async()=>true,request:async()=>{throw Error("unexpected request")}}});
    await assert.rejects(D.request("",new AbortController().signal),e=>e.message.includes(code)&&!e.message.includes("PRIVATE_PATH"));
  }
});
test("actual Chrome extension connects only to the registered Windows helper, without opening WeChat",{
  skip:process.platform!=="win32"||process.env.GITHUB_ACTIONS!=="true"||process.env.RUNNER_ENVIRONMENT!=="github-hosted"||!process.env.SHIBAN_TEST_CHROME,
  timeout:95000
},async()=>{
  const drive=require("./chrome-driver.cjs"),crypto=require("node:crypto");
  const install=id=>{
    const p=spawnSync(path.join(cwd,"out","InstallTest.exe"),[id],{windowsHide:true,timeout:9000,encoding:"utf8"});
    assert.equal(p.status,0,p.stderr);
  };
  const root=fs.mkdtempSync(path.join(process.env.RUNNER_TEMP,"shiban-nm-"));
  const ext=path.join(root,"extension");
  fs.cpSync(path.resolve(__dirname,"../extension"),ext,{recursive:true});
  const manifest=path.join(ext,"manifest.json"),conf=JSON.parse(fs.readFileSync(manifest,"utf8"));
  // Test an already-granted nativeMessaging permission in a disposable copy.
  // A first-run Chrome permission prompt is not automated.
  assert.deepEqual(conf.optional_permissions,["nativeMessaging"]);
  conf.permissions.push(...conf.optional_permissions);delete conf.optional_permissions;
  const pub=crypto.generateKeyPairSync("ec",{namedCurve:"prime256v1"}).publicKey.export({type:"spki",format:"der"});
  conf.key=pub.toString("base64");
  const id=crypto.createHash("sha256").update(pub).digest("hex").slice(0,32).replace(/./g,n=>String.fromCharCode(97+parseInt(n,16)));
  fs.writeFileSync(manifest,JSON.stringify(conf));
  try{
    await drive(async({request,session,execute})=>{
      await request("POST",session+"/url",{url:"chrome-extension://"+id+"/index.html"});
      assert.equal(await execute("return globalThis.chrome?.runtime?.id"),id);
      await execute('document.getElementById("wxOpen").click();document.getElementById("wxDesktop").open=true;');
      const ping=async()=>{
        await execute('document.getElementById("wxPing").click()');
        for(let i=0;i<175;i++){
          await new Promise(r=>setTimeout(r,110));
          const result=await execute('return document.getElementById("wxPing").disabled?null:document.getElementById("wxNativeStatus").textContent');
          if(result!==null)return result;
        }
        throw Error("Chrome ping timeout");
      };
      assert.match(await ping(),/WX-02/);
      install("b".repeat(32));
      assert.match(await ping(),/WX-03/);
      install(id);
      assert.match(await ping(),/助手已连接/);
      assert.match(await ping(),/助手已连接/);
      install("remove");
      assert.match(await ping(),/WX-02/);
    },{binary:process.env.SHIBAN_TEST_CHROME,args:["--load-extension="+ext]});
  }finally{
    install("remove");
  }
});

test("UI Automation recognizes the blank search form and rejects the toolbar on a local Windows Chrome fixture",{
  skip:process.platform!=="win32"||process.env.GITHUB_ACTIONS!=="true"||process.env.RUNNER_ENVIRONMENT!=="github-hosted"||!process.env.SHIBAN_TEST_CHROME,
  timeout:70000
},async()=>{
  const drive=require("./chrome-driver.cjs");
  const fixture=path.join(process.env.RUNNER_TEMP,"shiban-uia-test.html");
  fs.writeFileSync(fixture,'<!doctype html><meta charset="utf-8"><title>Shiban UIA fixture</title>'+
    '<style>button,input{font:20px sans-serif}main{margin:100px auto;width:560px}nav span{display:inline-block;margin:10px} header{text-align:right}</style>'+
    '<header><button aria-label="搜索">⌕</button></header><main><h1>搜一搜</h1>'+
    '<input type="search" placeholder="搜索"><button id="go">搜索</button>'+
    '<nav>'+["全部","视频号","文章","表情","公众号","小程序","朋友圈"].map(v=>"<span>"+v+"</span>").join("")+'</nav>'+
    '<div id="discovery">搜索发现</div></main>');
  await drive(async({pid,request,session,execute})=>{
    assert.ok(Number.isInteger(pid),"ChromeDriver process ID missing");
    await request("POST",session+"/url",{url:require("node:url").pathToFileURL(fixture).href});
    const read=async()=>{
      await new Promise(r=>setTimeout(r,550));
      const result=spawnSync(path.join(cwd,"out","PolicyTest.exe"),[String(pid)],
        {windowsHide:true,encoding:"utf8",timeout:10000});
      assert.equal(result.status,0,result.stderr||String(result.error));
      return result.stdout.trim();
    };
    assert.equal(await read(),"home-button");
    await execute('document.querySelector("input").setAttribute("aria-label","发送消息")');
    assert.equal(await read(),"field_type");
    await execute('document.querySelector("input").removeAttribute("aria-label");document.getElementById("go").hidden=true');
    assert.equal(await read(),"home-no-button");
    await execute('let b=document.getElementById("go");b.hidden=false;b.after(b.cloneNode(true))');
    assert.equal(await read(),"buttons");
    await execute('document.querySelector("nav").remove();document.getElementById("discovery").remove()');
    assert.equal(await read(),"identity");
    assert.equal(await execute('return document.querySelector("input").value'),"");
    // Match the public profile structure, including a pinned group, two
    // same-day posts, an ambiguous pair and a button without an article.
    const profile='<nav role="tablist"><div role="tab" aria-selected="true">文章</div></nav>'+
      '<div>置顶</div><button>3个内容</button><div>今天</div>'+
      '<button>12月来信，节日将至 阅读 3.0万 赞 5</button><button>校园简报 阅读 21 赞 1</button>'+
      '<div>昨天 13:05</div><button>往期通讯 阅读 88<span>原文链接：https://mp.weixin.qq.com/s/text-permalink?sessionid=omit</span></button>'+
      '<div>https://mp.weixin.qq.com/s/ignore-this-sibling</div>'+
      '<button>同名 阅读 1</button><button>同名 阅读 2</button>'+
      '<a href="https://mp.weixin.qq.com/s/public-article?sessionid=never" title="https://mp.weixin.qq.com/s/public-article?sessionid=never">档案简讯 阅读 3</a>'+
      '<a href="https://mp.weixin.qq.com/s/headline-only?token=omit">另一篇独立标题</a>'+
      '<button title="原文链接：https://mp.weixin.qq.com/s/card-description?sessionid=omit">公开社论 阅读 1</button>'+
      '<button>发消息</button><div>没有更多了</div>';
    await execute('document.title="Shiban UIA fixture profile cards";document.body.innerHTML='+JSON.stringify('<input id="unchanged" value="typing"><div role="region" aria-label="public list" style="overflow-y:scroll;height:120px">'+profile+'<div style="height:1400px"></div></div>')+';document.getElementById("unchanged").focus()');
    const snapshot=JSON.parse(await read());
    assert.equal(snapshot.code,"history_page");
    assert.equal(snapshot.end,true);
    assert.equal(snapshot.paging,1);
    assert.match(snapshot.cursor,/^[A-F0-9]{64}$/);
    assert.equal(await execute('return document.activeElement.id==="unchanged"&&document.querySelector("[role=region]").scrollTop>0'),true);
    assert.equal(snapshot.skipped,3);
    assert.deepEqual(snapshot.cards.map(x=>[x.title,x.date]),[
      ["12月来信，节日将至","2026-12-21"],["校园简报","2026-12-21"],["往期通讯","2026-12-20"],["档案简讯","2026-12-20"],["另一篇独立标题","2026-12-20"],["公开社论","2026-12-20"]
    ]);
    assert.equal(snapshot.cards[2].url,"https://mp.weixin.qq.com/s/text-permalink");
    assert.doesNotMatch(JSON.stringify(snapshot),/ignore-this-sibling/);
    assert.deepEqual(snapshot.cards.slice(-3).map(x=>x.url),["public-article","headline-only","card-description"].map(id=>"https://mp.weixin.qq.com/s/"+id));
    assert.doesNotMatch(JSON.stringify(snapshot),/sessionid|token=|omit/);
    for(const row of snapshot.cards){
      assert.deepEqual(Object.keys(row).sort(),["date","key","title","url"]);
      assert.match(row.key,/^[A-F0-9]{64}$/);
    }
    // Loading only starts on a fresh bottom transition. A passive wait or
    // setting scrollTop to the existing maximum cannot pass this test.
    const lazy='<div role="tab" aria-selected="true">文章</div><div>今天</div>'+
      Array.from({length:10},(_,i)=>'<button style="display:block;height:50px">测试图文'+i+' 阅读 2</button>').join("");
    await execute('const region=document.querySelector("[role=region]");region.innerHTML='+JSON.stringify(lazy)+';region.scrollTop=region.scrollHeight;');
    await execute(`const region=document.querySelector("[role=region]");
      let leftBottom=false,started=false;
      region.addEventListener("scroll",()=>{
        if(region.scrollTop+region.clientHeight<region.scrollHeight-2){leftBottom=true;return}
        if(leftBottom&&!started){
          started=true;
          setTimeout(()=>region.insertAdjacentHTML("beforeend","<div>昨天</div><button>延迟加载 阅读 9</button>"),550);
        }
      });`);
    const appended=JSON.parse(await read());
    assert.equal(appended.cards.length,11);
    assert.equal(appended.cards.at(-1).title,"延迟加载");
    assert.equal(await execute('return document.activeElement.id==="unchanged"'),true);
  },{binary:process.env.SHIBAN_TEST_CHROME,args:["--force-renderer-accessibility"]},false);
});
test("window check never sends a keyword or executes search, and explains old helpers",async()=>{
  let message,sent;
  const D=desktop({permissions:{request:async()=>true},runtime:{id:"fixture",connectNative:()=>({
    onDisconnect:{addListener(){}},onMessage:{addListener(cb){message=cb}},disconnect(){},
    postMessage(value){sent=value;message({version:1,revision:2,code:"home_ready"})}
  })}});
  assert.match(await D.inspect(new AbortController().signal),/首页/);
  assert.deepEqual(sent,{version:1,revision:2,command:"inspect"});
  assert.throws(()=>D.parse({version:1,code:"request"},"",true),/WX-19/);
  for(const code of ["document","document_hidden","results_missing","documents","identity","field","fields","buttons","no_submit","value","read_only","provider"])
    assert.throws(()=>D.parse({version:1,revision:2,code},"",true),/WX-\d+/);
});

test("version skew and result-page responses identify the failing stage",()=>{
  const D=desktop({});
  assert.throws(()=>D.parse({version:1,code:"connected"},""),/WX-19/);
  assert.throws(()=>D.parse({version:1,code:"identity"},"示例"),/WX-19/);
  assert.throws(()=>D.parse({version:1,revision:2,code:"identity"},"示例"),/WX-24/);
  assert.throws(()=>D.parse({version:1,revision:2,code:"future"},"示例"),/WX-33/);
  assert.throws(()=>D.parse({version:1,revision:2,code:"ok",links:[]},"示例"),/WX-34/);
  assert.match(D.parse({version:1,revision:2,code:"results_ready"},"",true),/结果页/);
});

test("native profile reader checks capability and sends only the selected public fields",async()=>{
  let callback,reply={version:1,revision:2,code:"connected",history:1};
  const sent=[],signal=new AbortController().signal;
  const D=desktop({permissions:{request:async()=>true},runtime:{id:"fixture",connectNative:()=>({
    onMessage:{addListener(fn){callback=fn}},onDisconnect:{addListener(){}},disconnect(){},
    postMessage(msg){sent.push(msg);callback(reply)}
  })}});
  assert.deepEqual(await D.request("",signal),{history:true});
  assert.deepEqual(D.parse({...reply,searchProbe:1},""),{history:true,searchProbe:true});
  assert.throws(()=>D.parse({...reply,code:"document_hidden"},"北京大学"),/WX-21B/);
  assert.throws(()=>D.parse({...reply,code:"results_missing"},"北京大学"),/WX-21C/);
  const choice={op:"read",account:"校园动态",scope:"A".repeat(64),card:"B".repeat(64)};
  assert.deepEqual(D.parse({...reply,searchProbe:1,passive:1},""),{history:true,searchProbe:true,passive:true});
  reply={version:1,revision:2,code:"history_open"};
  assert.equal(await D.history({...choice,unrelated:"private"},signal),reply);
  assert.deepEqual(sent[1],{version:1,revision:2,command:"profile_snapshot",account:choice.account,scope:choice.scope});
  const cursor="C".repeat(64);
  await D.history({...choice,direction:"older",cursor,unrelated:"private"},signal);
  assert.deepEqual(sent[2],{version:1,revision:2,command:"profile_scroll",account:choice.account,scope:choice.scope,cursor,direction:"older"});
  reply={version:1,revision:2,code:"request"};
  await assert.rejects(D.history(choice,signal),/WX-40/);
  reply.code="history_scroll";
  await assert.rejects(D.history(choice,signal),/WX-45/);
});
