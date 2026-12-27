"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const source=file=>fs.readFileSync(path.join(__dirname,"../extension",file),"utf8");
const parts=["article","design","flip","article-io","layout","components","reflow","bridge","files"];
const bundle=parts.map(n=>source(n+".js")+(n==="article"?"\nconst {ShibanArticle}=globalThis;":"")).join("\n");
const build=new Function("globalThis","crypto","URL","AbortSignal","Blob","ext",bundle+
  '\nconst isColor=s=>typeof s==="string"&&/^#[0-9a-f]{6}$/i.test(s);return {A:ShibanArticle,Design,ArticleIO,renderArticle,photoGroups,styleMap,builtin};');
const {A,Design,ArticleIO:io,renderArticle,photoGroups,styleMap,builtin}=build({},require("node:crypto"),URL,AbortSignal,Blob,false);
const photo={type:"image",src:"data:image/png;base64,AA==",w:640,h:480,anchored:true,name:"photo.png"};
const text=(type,text)=>({type,text});
const draft={reviewId:"PRIVATE",offlineId:"PRIVATE",key:"PRIVATE",log:[{value:"PRIVATE"}],
  blocks:[text("title","校园读书会"),text("intro","导语"),text("heading","第一节"),text("body","第一段。"),
    text("body","第二段。"),photo,photo,{...text("caption","小组讨论现场"),manualCount:2},
    text("quote","一段引语"),text("note","注：资料"),text("meta","集合时间"),text("rule",""),text("credit","摄影组")],
  theme:"ink",options:{size:17,color:"#112233",unknown:"PRIVATE",roleStyles:{caption:{size:12,apiKey:"PRIVATE"}}}};
test("article JSON preserves roles, photo binding and overrides, with no review link or secrets",()=>{
  const data=io.pack(draft,builtin.find(t=>t.id==="ink"));
  assert.ok(!JSON.stringify(data).includes("PRIVATE"));
  assert.equal(data.schema,"shiban.article");
  const copy=io.decode(io.parse(JSON.stringify(data)).value).doc;
  assert.deepEqual(copy.blocks.map(b=>b.type),draft.blocks.map(b=>b.type));
  assert.equal(copy.options.roleStyles.caption.size,12);
  assert.equal(copy.theme,"ink");
  assert.deepEqual(photoGroups(copy.blocks).list[0].images,[5,6]);
  assert.equal(copy.blocks[7].manualCount,2);
});
test("JSON from the web studio maps to real native blocks",()=>{
  const data=A.normalize({author:"编辑",title:"标题",blocks:["文字。",{type:"list",text:"步骤"},{type:"heading",level:3,text:"小节"}]});
  const doc=io.decode(data).doc;
  assert.equal(doc.blocks[1].byline,true);
  assert.equal(doc.blocks[3].listItem,true);
  assert.equal(doc.blocks[4].level,3);
  assert.deepEqual(A.normalize(io.pack(doc)),data);
  assert.equal(io.parse('{"news_item":[{"content":"A"},{"content":"B"}]}').list.length,2);
  assert.throws(()=>io.decode({id:"draft",log:[]}));
});
test("source page preserves order, paragraph role clues and two photos under one caption",()=>{
  const row=(text,role="",size=16,align="left")=>({role,text,align,runs:[{from:0,to:text.length,weight:400,size,color:"rgb(34, 34, 34)"}]});
  const article=io.fromPage({rows:[row("标题","title"),row("同学们抵达现场。"),row("参观活动合影","",13,"center"),row("之后，我们回到了学校。")],
    assets:[{at:2,src:"https://images.example.org/1.jpg"},{at:2,src:"https://images.example.org/2.jpg"}]});
  const d=io.decode(article).doc;
  assert.deepEqual(d.blocks.map(b=>b.type),["title","intro","image","image","caption","body"]);
  assert.deepEqual(io.origins(d),["https://images.example.org/*"]);
  assert.equal(photoGroups(d.blocks).list[0].images.length,2);
});
test("unsafe image references and unsupported schema versions are rejected",()=>{
  assert.throws(()=>io.decode([{type:"image",src:"javascript:alert(1)"}]));
  for(const src of ["http://images.example.org/a","https://127.0.0.1/a","https://file.local/b"]){
    assert.throws(()=>io.origins(io.decode([{type:"image",src}]).doc));
  }
  assert.throws(()=>io.decode({schema:"shiban.article",version:77,blocks:["a"]}));
});
test("templates preserve native indices, use one frame per group and support undoable options",()=>{
  const theme=Design.make({...A.baseTheme,bodyFrame:"section",photoFrame:"outline",gallery:"pairs",heading:"number"});
  const html=renderArticle(draft,theme,true);
  assert.deepEqual(Array.from(html.matchAll(/data-index="(\d+)"/g),m=>Number(m[1])),draft.blocks.map((_,i)=>i));
  assert.equal(html.split("border:1px solid #112233").length,2);
  assert.equal(html.split("width:49.000%").length,3);
  assert.equal(html.split("小组讨论现场").length,2);
  assert.ok(!renderArticle(draft,theme,false).includes("data-index="));
  assert.ok(styleMap(theme,draft.options).body.includes("font-size:17px"));
  assert.deepEqual(io.decode(io.pack(draft,theme)).theme.design,theme.design);
});
test("a leading caption and a vertical instruction do not reorder native indices",()=>{
  const d={blocks:[text("caption","下图：上、下两张照片"),photo,photo,text("body","正文。")],options:{}};
  const html=renderArticle(d,Design.make({...A.baseTheme,gallery:"pairs"}),true);
  assert.deepEqual(photoGroups(d.blocks).list[0].images,[1,2]);
  assert.ok(photoGroups(d.blocks).list[0].scope.vertical);
  assert.ok(!html.includes("width:49.000%"));
  assert.deepEqual(Array.from(html.matchAll(/data-index="(\d+)"/g),m=>Number(m[1])),[0,1,2,3]);
});
test("only a valid user-initiated model call can generate a new design",async()=>{
  let calls=0;
  const ask="设计深蓝色的学术简报",cfg={url:"https://api.example.org/v1",model:"demo",key:"test-only"};
  const send=async(url,opts)=>{
    calls++;
    assert.equal(url,"https://api.example.org/v1/chat/completions");
    assert.equal(opts.credentials,"omit");
    assert.equal(opts.redirect,"error");
    assert.ok(!opts.body.includes("校园读书会")&&!opts.body.includes(cfg.key));
    assert.equal(JSON.parse(opts.body).messages[1].content,ask);
    return {ok:true,json:async()=>({choices:[{message:{content:JSON.stringify({...A.baseTheme,accent:"#124478",html:"<script>"})}}]})};
  };
  await assert.rejects(()=>A.design(cfg,"  ",send));
  await assert.rejects(()=>A.design({...cfg,key:""},ask,send));
  await assert.rejects(()=>A.design({...cfg,url:"http://bad.example.org"},ask,send));
  assert.equal(calls,0);
  const theme=await A.design(cfg,ask,send);
  assert.equal(calls,1);assert.equal(theme.accent,"#124478");assert.ok(!theme.html);
  assert.throws(()=>Design.make({...theme,accent:"url(https://bad.example.org)"}));
  assert.throws(()=>Design.make({...theme,headingSize:1000}));
});
test("the original settings, review and proofreader remain reachable",()=>{
  const html=source("index.html");
  const ids=Array.from(html.matchAll(/\bid="([^"]+)"/g),m=>m[1]);
  assert.equal(new Set(ids).size,ids.length);
  for(const id of ["settings","proofBtn","reviewBtn","captureBtn","sendBtn","articleBtn","designBtn","exportDesign"])assert.ok(ids.includes(id));
  for(const m of source("features.js").matchAll(/(?:\$|on)\("([^"]+)"/g))assert.ok(ids.includes(m[1]));
  const scripts=Array.from(html.matchAll(/<script src="([^"]+)"/g),m=>m[1]);
  new Function(scripts.filter(n=>!n.includes("jszip.min")).map(source).join("\n"));
});

test("DOM reader extracts article assets in order, keeps sidebar out and leaves proof mode text-only",()=>{
  function node(tag,children=[],props={}){
    const el={tagName:tag.toUpperCase(),nodeType:1,children:[],closest:()=>null,getClientRects:()=>[{}],
      getAttribute:k=>props[k]||"",getBoundingClientRect:()=>({width:420,height:260}),
      hasAttribute:k=>!!props[k],matches:q=>q.split(",").includes(tag),contains:n=>n===el,
      querySelector:()=>null,textContent:""};
    let prev;
    for(const c of children){
      const x=typeof c==="string"?{nodeType:3,data:c,textContent:c}:c;
      if(prev)prev.nextSibling=x;else el.firstChild=x;
      x.parentElement=el;prev=x;el.textContent+=x.textContent;
      if(x.nodeType===1)el.children.push(x);
    }
    return el;
  }
  const title=node("h1",["标题"]);
  const root=node("section",[node("aside",["推荐模板",node("img",[],{"data-src":"https://side.example.org/x.png"})]),
    node("p",["展示正文。"]),node("img",[],{"data-src":"https://images.example.org/a.jpg"}),
    node("img",[],{"data-src":"https://images.example.org/b.jpg"}),node("figcaption",["现场合照"])]);
  const document={baseURI:"https://mp.weixin.qq.com/s/test",getElementById:()=>title,querySelector:q=>q==="#js_content"?root:null};
  const css=()=>({visibility:"visible",display:"block",fontFamily:"sans-serif",fontSize:"16px",color:"rgb(20,20,20)",fontWeight:"400",textAlign:"left"});
  const read=new Function("document","location","getComputedStyle","URL",source("inspect.js")+"\nreturn readProofPage")(document,{hostname:"mp.weixin.qq.com"},css,URL);
  const article=read("article");
  assert.deepEqual(article.rows.map(x=>x.text),["标题","展示正文。","现场合照"]);
  assert.deepEqual(article.assets.map(x=>x.at),[2,2]);
  assert.equal(article.assets[1].src,"https://images.example.org/b.jpg");
  assert.ok(!JSON.stringify(read("page")).includes("images.example.org"));
});
test("native text and rule types, declared side-by-side groups and template file routing",()=>{
  const d=io.decode({blocks:[{type:"title",text:"第一篇"},{type:"intro",text:"引言"},{type:"rule"},{type:"meta",text:"时间"}]}).doc;
  assert.deepEqual(d.blocks.map(b=>b.type),["title","intro","rule","meta"]);
  assert.equal(io.parse(JSON.stringify(A.baseTheme)).template.name,A.baseTheme.name);
  assert.equal(photoGroups([photo,photo,text("caption","左、右两图为现场照片")]).list[0].scope.count,2);
});
