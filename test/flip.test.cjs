"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const read=name=>fs.readFileSync(path.join(__dirname,"../extension/"+name+".js"),"utf8");
const code=["article","flip","article-io","layout","components","design","reflow","bridge","files"].map(n=>read(n)+(n==="article"?"\nconst ShibanArticle=globalThis.ShibanArticle;":"")).join("\n");
const {io,F,theme,tree,write}=new Function("globalThis","URL",code+
  '\nconst isColor=s=>/^#[a-fA-F0-9]{6}$/.test(s);'+
  'return {io:ArticleIO,F:FlipPages,theme:builtin[0],tree:TemplateTree,write:writeArticle};')({},URL);
const photo=(name,n)=>({type:"image",name,src:"data:image/jpeg;base64,"+Buffer.from("frame"+n).toString("base64"),w:1080,h:1600});
const album=blocks=>({schema:"shiban.article",version:1,blocks});
const pair=()=>[photo("01a_cover.jpg",0),photo("01b_letter.jpg",1)];
test("paired image hints round trip without replacing editable source blocks",()=>{
  const d=io.decode(album(pair())).doc;
  assert.equal(F.plan(d.blocks).enabled.length,1);
  Object.assign(d.blocks[0].flip,{direction:"down",duration:750,raw:"<script>"});
  const clean=io.pack(d,theme);
  assert.equal(clean.blocks.length,2);
  assert.equal(clean.blocks[0].flip.raw,undefined);
  const round=io.decode(clean).doc,out=F.output(round,theme);
  assert.equal(out.count,1);
  assert.match(out.html,/to="0 1601" dur="0.75s" begin="click" fill="freeze"/);
  assert.ok(out.html.indexOf(round.blocks[1].src)<out.html.indexOf(round.blocks[0].src));
  assert.equal(round.blocks[0].name,"01a_cover.jpg");
  round.blocks[0].flip.enabled=false;
  const plain=F.output(io.decode(io.pack(round,theme)).doc,theme);
  assert.equal(plain.count,0);
  assert.equal(plain.html.match(/<img /g).length,2);
});
test("six independent turns in a 23-image source-mode template",()=>{
  const blocks=[];
  for(let i=1;i<=17;i++){
    const id=String(i).padStart(2,"0");
    blocks.push(photo(id+"a_front.jpg",i*2));
    if([1,3,7,10,13,16].includes(i))blocks.push(photo(id+"b_back.jpg",i*2+1));
  }
  const captured={name:"Album",color:"#962536",styles:{image:"margin:0;"},tree:tree.sanitize({
    assets:[],root:{tag:"section",style:"font-size:0;line-height:0;",children:blocks.map(()=>({tag:"img",role:"image",style:"display:block;width:100%;"}))}
  })};
  const d=io.decode({...album(blocks),layout:{options:{templateMode:"source"},capture:captured}}).doc;
  const out=F.output(d,captured);
  assert.equal(out.count,6);
  assert.equal(out.html.match(/<image /g).length,12);
  assert.equal(out.html.match(/<img /g).length,11);
  assert.equal(out.html.match(/<animateTransform /g).length,6);
  assert.doesNotMatch(out.html,/shiban-flip:|<script/);
  assert.equal(d.blocks.length,23);
  for(const b of blocks)assert.equal(out.html.split('"'+b.src+'"').length,2);
});
test("ordinary, mismatched, separated, captioned and explicitly static pictures stay visible",()=>{
  const [a,b]=pair();
  for(const blocks of [[a,{...b,name:"99b_back.jpg"}],[a,{...b,h:900}],[a,{...b,src:a.src}],[a,{type:"paragraph",text:"next"},b],[a,b,{type:"caption",text:"两张照片",manualCount:2}],[b,a]]){
    const out=F.output(io.decode(album(blocks)).doc,theme);
    assert.equal(out.count,0);
    assert.equal(out.html.match(/<img /g).length,2);
  }
  const original=io.decode({...album(pair()),layout:{capture:{name:"原稿 · 全展开版"}}}).doc;
  assert.equal(F.plan(original.blocks).enabled.length,0);
  const d=io.decode(album(pair())).doc;
  d.blocks.splice(1,0,photo("other",42));
  assert.equal(F.plan(d.blocks).issues.length,2);
});
test("unknown markup and unsafe metadata cannot become executable SVG",()=>{
  const [a,b]=pair();
  a.alt='"><script>alert(1)</script>';
  a.flip={id:"unit",side:"a",direction:'x" onload="a',duration:1};
  b.flip={id:"unit",side:"b"};
  const out=F.output(io.decode(album([a,b])).doc,theme);
  assert.equal(out.count,1);
  assert.doesNotMatch(out.html,/onload=|<script>/);
  assert.match(out.html,/dur="0.15s"/);
  assert.throws(()=>F.svg({...a,src:"data:image/svg+xml,<svg/>"},b,a.flip));
  for(const url of ["https://mmbiz.qpic.cn.evil.test/img","http://x.test/","data:text/html,a","https://a@mmecoa.qpic.cn/a"])assert.equal(F.hostedURL(url),"");
  assert.equal(F.hostedURL("http://mmbiz.qpic.cn/p?a=b&amp;c=d"),"https://mmbiz.qpic.cn/p?a=b&c=d");
});
test("injected writer does not count pre-existing or stripped SVGs as new turns",async()=>{
  const ns="http://www.w3.org/2000/svg";
  const el=(localName,attrs,children=[])=>({namespaceURI:ns,localName,getAttribute:k=>attrs[k]??null,children});
  const art=complete=>el("svg",{viewBox:"0 0 1080 1600"},pair().map((b,i)=>el("image",{width:b.w,height:b.h,href:b.src},
    complete&&i?[el("animateTransform",{attributeName:"transform",type:"translate",begin:"click",fill:"freeze",dur:"0.6s",to:"-1081 0"})]:[])));
  for(const complete of [true,false]){
    const svgs=[art(true)];
    const host={textContent:"",getClientRects:()=>[1],closest:()=>null,querySelectorAll:k=>k==="svg"?svgs:[],querySelector:()=>null,contains:()=>true,focus(){},isConnected:true};
    const selection={rangeCount:1,isCollapsed:true,anchorNode:{nodeType:1,closest:()=>host,isContentEditable:true},
      getRangeAt:()=>({cloneRange:()=>({})}),removeAllRanges(){},addRange(){}};
    let calls=0;
    const injected=new Function("location","getSelection","document","setTimeout","return ("+write.toString()+");")(
      {hostname:"xiumi.us"},()=>selection,{execCommand(){calls++;svgs.push(art(complete));return true}},f=>f());
    const result=await injected("<section></section>",[],2,1);
    assert.equal(calls,1);assert.equal(result.ok,complete);assert.equal(result.flips,complete?1:0);
  }
});
