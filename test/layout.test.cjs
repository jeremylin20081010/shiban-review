"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const load=file=>fs.readFileSync(path.join(__dirname,"../extension",file),"utf8");
const sources=["layout","reflow","proof-diff","proof-core","preflight"];
const {classify,photoGroups,figureIssues,captionScope,renderArticle,builtin,ProofCore}=new Function(
  sources.map(k=>load(k+".js")).join("\n")+"\nreturn {classify,photoGroups,figureIssues,captionScope,renderArticle,builtin,ProofCore}")();
const photo=n=>({type:"image",src:"data:image/png;base64,AA==",name:"图"+n+".png",w:450,h:400});
const label=text=>({type:"caption",text});
const indices=blocks=>photoGroups(blocks).list.map(g=>g.images);

test("explicit ranges and manual overrides win competing captions, without crossing paragraphs",()=>{
  const run=[label("以下照片：开幕"),photo(1),photo(2),photo(3),label("图2至3：合影")];
  assert.deepEqual(indices(run),[[1],[2,3]]);
  assert.deepEqual(indices([{...run[0],manualCount:2},...run.slice(1)]),[[1,2],[3]]);
  assert.equal(figureIssues([{...run[0],manualCount:2},...run.slice(1)])[0].title,"图组缺图");
  assert.deepEqual(indices([photo(1),{type:"body",text:"正文。"},photo(2),label("现场")]),[[2]]);
  assert.deepEqual(indices([photo(1),photo(2),label("活动合影")]),[[0,1]]);
  assert.deepEqual(indices([photo(1),{...photo(2),autoPlace:true},label("照片说明")]),[[1]]);
});
test("directional captions, notes and genuine section headings stay distinct",()=>{
  for(const [text,n] of [["下面两幅图：开幕",2],["上、下两张照片",2],["下图：三张照片为现场",3],["左、右两幅图为分会场",2]]){
    assert.equal(classify([{text}])[0].type,"caption");
    assert.equal(captionScope(text).count,n);
  }
  const front=[{text:"校园活动"},{text:"同学们抵达现场。"},photo(1)];
  assert.equal(classify(front)[1].type,"intro");
  assert.equal(classify([front[0],{...front[1],hint:"body"},front[2]])[1].type,"body");
  assert.equal(classify([front[0],{text:"大家进场后，活动正式开始。"},front[2]])[1].type,"body");
  const para={text:"这是有足够长度的正文段落，用于判断上一行究竟是标题还是图注。",size:16};
  const draft=classify([{text:"春日行记"},para,photo(1),photo(2),{text:"春日同行 研学现场",size:12,ink:"#aaaaaa",center:true},
    para,photo(3),{text:"一起出发 感受春天",bold:true},para,{text:"注：路线可能调整。"}]);
  assert.deepEqual(draft.map(x=>x.type),["title","body","image","image","caption","body","image","heading","body","note"]);
});
test("preflight distinguishes missing, numbered, uncaptioned and placeholder photos",()=>{
  assert.deepEqual(figureIssues([photo(1),photo(2)]),[]);
  assert.deepEqual(figureIssues([photo(2),photo(1),label("图1至2：全景")]).map(x=>x.index),[2]);
  assert.equal(figureIssues([label("图注：开幕")])[0].title,"图注未关联图片");
  assert.equal(figureIssues([label("[图片3]")])[0].title,"配图标记未替换");
  assert.equal(figureIssues([photo(1),photo(2),label("图1至2：全景")]).length,0);
});
test("a leading caption preserves order, spacing and each block exactly once",()=>{
  const draft={options:{},blocks:[label("下图：左右两张照片"),photo(1),photo(2)]};
  const html=renderArticle(draft,builtin[0],true);
  assert.deepEqual(Array.from(html.matchAll(/data-index="(\d+)"/g),m=>+m[1]),[0,1,2]);
  assert.equal(html.split("margin:7px 0 16px").length,3);
  assert.ok(!renderArticle(draft,builtin[0]).includes("data-index"));
});
test("proof checks distinguish changed text from intentional smaller notes",()=>{
  const row=(text,role,size)=>({role,text,runs:[{from:0,to:text.length,size,line:1.8*size,family:"sans",color:"#333",tracking:0}]});
  const rows=[row("今天,大家参观展览。","body",16),row("注：预约免费。","note",12)];
  const report=ProofCore.audit(rows);
  assert.ok(report.issues.some(x=>x.kind==="punct"&&x.row===0));
  assert.ok(report.issues.every(x=>x.row!==1));
  assert.ok(ProofCore.audit(rows,[{text:"昨天，大家参观展览。"},{text:rows[1].text}]).diffCount>0);
});
