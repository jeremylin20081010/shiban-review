"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),{execFileSync,spawnSync}=require("node:child_process");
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
  run(csc,["/nologo","/codepage:65001","/platform:x64","/out:out/PolicyTest.exe","/r:out/ShibanUIA.dll","Search.cs","../../test/WindowsSearch.cs"]);
  assert.match(run(path.resolve(cwd,"out/PolicyTest.exe"),[]),/passed/);
  const origin=spawnSync(path.resolve(cwd,"out/ShibanWechat.exe"),["https://example.invalid/"],opts);
  assert.equal(origin.status,2);
});
