"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
require("../studio/article.js");require("../studio/render.js");
const A=globalThis.ShibanArticle,render=globalThis.ShibanRender;
const photo={type:"image",alt:"照片",src:"data:image/png;base64,AA=="};
const doc={title:"示例",author:"作者",blocks:["开头。",photo,photo,{type:"caption",text:"活动合影"},{type:"heading",level:2,text:"第二节"},"正文。","注：请核对。"]};
const settings={url:"https://api.example.org/v1",key:"dummy",model:"design"};
test("article round trip strips private and unknown fields",()=>{
  const data=A.normalize({...doc,key:"SECRET",auth:"password",log:[{}],template:{...A.baseTheme,key:"SECRET"}});
  assert.deepEqual(A.ingest(JSON.stringify(data)),data);
  assert.ok(!JSON.stringify(data).includes("SECRET"));
  assert.equal(data.blocks.at(-1).type,"note");
});
test("single caption belongs to consecutive photos only",()=>{
  const g=A.groups(A.normalize(doc).blocks);
  assert.equal(g[1].kind,"gallery");assert.equal(g[1].photos.length,2);
  assert.equal(g[1].caption.text,"活动合影");assert.equal(g[2].kind,"heading");
  const other=A.normalize([photo,"第一幅",photo,"第二幅",photo,"这里是正文。"]);
  assert.equal(A.groups(other.blocks).length,4);
});
test("HTML is escaped; theme, heading and image pairing are reflected",()=>{
  const {html,text}=render({...doc,title:"<script>alert(1)</script>"},{...A.baseTheme,gallery:"pairs",heading:"number",accent:"#991111"});
  assert.ok(!html.includes("<script>"));assert.ok(html.includes("#991111"));
  assert.equal(html.split("width:49%").length,3);
  assert.equal(html.split("活动合影").length,2);
  assert.equal(text.length,doc.blocks.length+2);
  assert.ok(html.indexOf("活动合影")>html.lastIndexOf("<img"));
});
test("Markdown, alternate article containers, invalid files and versioning",()=>{
  const d=A.ingest("# 标题\n## 第一节\n> 引用\n- 一项\n来源：编辑");
  assert.deepEqual(d.blocks.map(x=>x.type),["heading","quote","list","credit"]);
  assert.equal(A.normalize({news_item:[{title:"一",content:"测试正文"}]}).title,"一");
  assert.equal(A.normalize({paragraphs:["正文"]}).blocks[0].text,"正文");
  assert.throws(()=>A.ingest("{bad"));
  assert.throws(()=>A.normalize({log:[],id:"x"}));
  assert.throws(()=>A.normalize({...d,version:7}));
  assert.throws(()=>A.normalize({...doc,blocks:[{type:"image",src:"javascript:alert(1)"}]}));
});
test("reject injected or incomplete styles",()=>{
  for(const patch of [{accent:"red;background:url(https://example.com)"},{bodySize:48},{heading:"<script>"},{inset:-1},{name:""}])
    assert.throws(()=>A.validateTheme({...A.baseTheme,...patch}));
  assert.throws(()=>A.validateTheme({}));
});
test("endpoint rules and missing input prevent model calls",async()=>{
  let calls=0;
  for(const [c,p] of [[settings," "],[{...settings,key:""},"蓝色"],[{...settings,model:""},"设计"],[{...settings,url:"http://example.org"},"设计"]]){
    await assert.rejects(()=>A.design(c,p,async()=>{calls++}));
  }
  assert.equal(calls,0);
  assert.equal(A.endpoint(settings.url),"https://api.example.org/v1/chat/completions");
  assert.equal(A.endpoint("https://api.example.org/v1/chat/completions/"),A.endpoint(settings.url));
  assert.throws(()=>A.endpoint("https://foo:bar@api.example.org"));
});
test("only design instructions, never article data, sent to chosen endpoint",async()=>{
  let calls=0;
  const result=await A.design(settings,"简洁蓝色",async(url,options)=>{
    calls++;
    assert.equal(url,A.endpoint(settings.url));assert.equal(options.redirect,"error");
    assert.equal(options.headers.Authorization,"Bearer dummy");
    assert.ok(!options.body.includes("dummy")&&!options.body.includes("活动合影"));
    assert.equal(JSON.parse(options.body).messages[1].content,"简洁蓝色");
    return {ok:true,json:async()=>({choices:[{message:{content:JSON.stringify({...A.baseTheme,accent:"#006699",unsafe:"script"})}}]})};
  });
  assert.equal(result.accent,"#006699");assert.equal(calls,1);
  assert.ok(!("unsafe" in result));
  await assert.rejects(()=>A.design(settings,"简洁",async()=>({ok:false,status:401})));
  await assert.rejects(()=>A.design(settings,"简洁",async()=>({ok:true,json:async()=>({choices:[]})})));
});
test("web routes serve only editor assets and a closed extension archive",()=>{
  const {serveStudio,extensionZip}=require("../studio.cjs");
  const archive=extensionZip();
  assert.equal(archive.readUInt32LE(0),0x04034b50);
  assert.equal(archive.readUInt32LE(archive.length-22),0x06054b50);
  assert.equal(archive.readUInt16LE(archive.length-12),9);
  assert.ok(archive.includes("vault.js"));
  assert.ok(archive.includes("manifest.json"));assert.ok(!archive.includes("REVIEW_ADMIN"));
  for(const [url,expected] of [["/studio",302],["/studio/",200],["/studio/../server.cjs",404],["/studio/__proto__",404],["/studio/studio.zip",200],["/studio/manifest.json",404]]){
    let status;
    const res={writeHead:n=>{status=n},setHeader(){},end(){}};
    assert.equal(serveStudio({method:"GET",url},res),true);
    assert.equal(status,expected);
  }
  assert.equal(serveStudio({url:"/api/status"},{}),false);
});
