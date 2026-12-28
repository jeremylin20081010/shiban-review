"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const code=["article","album","flip","xiumi-import"].map(name=>fs.readFileSync(path.join(__dirname,"../extension",name+".js"),"utf8")).join("\n");
const {F,A,parts}=new Function("globalThis",code+"\nconst ShibanArticle=globalThis.ShibanArticle;return {F:FlipPages,A:AlbumPages,parts:xiumiParts}")({});
function sample(){
  const pages=["turn","fade","bloom","flight","wave","curtain","scan","snow","letter"].map(effect=>({effect}));
  const blocks=pages.map((_,n)=>({type:"image",w:1080,h:1600,src:"data:image/jpeg;base64,"+Buffer.from("p"+n).toString("base64")}));
  blocks[0].flip={id:"01",side:"a",book:{version:1,chapters:[3,5,7,8],pages}};
  return {blocks};
}
test("an interactive book stays a single SVG with four chapter links and source-order images",()=>{
  const d=sample();
  d.blocks[0].flip=F.read(d.blocks[0].flip).flip;
  const {html}=F.output(d);
  const paper=parts(d);
  assert.equal(paper.length,1);assert.equal(paper[0].svg,A.build(d.blocks,true).svg);
  assert.equal(html.match(/<svg\b/g).length,1);
  assert.deepEqual([...html.matchAll(/ href="([^"]+)"/g)].map(m=>m[1]),d.blocks.map(x=>x.src));
  const ids=Array.from(html.matchAll(/\bid="(\w+)"/g),m=>m[1]);
  assert.equal(ids.length,new Set(ids).size);
  for(const m of html.matchAll(/(sb\w+)\.click/g))assert.ok(ids.includes(m[1]),m[1]);
  assert.equal(ids.filter(n=>n.startsWith("sbJump")).length,4);
  assert.match(html,/sbNext9\.click/);
  d.blocks.pop();
  assert.throws(()=>F.output(d),/页数/);
});
test("Xiumi always uses local clicks and the portable JSON uses the same preview",()=>{
  const d=sample(),raw=d.blocks[0].flip;
  const svg=parts(d)[0].svg;
  assert.doesNotMatch(svg,/\bid=|\.click|url\(#|<set\b|<defs|<script|foreignObject|on(?:load|click)=|clip-path|display="none"/);
  assert.equal(svg.match(/<svg\b/g).length,1);
  assert.equal(svg.match(/<image\b/g).length,d.blocks.length);
  assert.equal(svg.match(/aria-label="[春夏秋冬]季"/g).length,4);
  assert.deepEqual([...svg.matchAll(/ href="([^"]+)"/g)].map(m=>m[1]).sort(),d.blocks.map(x=>x.src).sort());
  for(const [element] of svg.matchAll(/<animate(?:Transform)?\b[^>]*>/g)){
    assert.match(element,/begin="click"/);
    assert.match(element,/restart="never"/);
  }
  raw.book.mode="portable";
  d.blocks[0].flip=F.read(raw).flip;
  assert.equal(d.blocks[0].flip.book.mode,"portable");
  assert.equal(F.output(d).html,svg);
  assert.equal(A.read({...raw.book,mode:"untrusted"}).mode,undefined);
});
test("directory returns reuse all originals and keep the forward-only format available",()=>{
  for(const length of [7,8,23,60]){
    const d=sample(),f=d.blocks[0].flip;
    f.book.chapters=[3,4,5,6];
    f.book.pages=Array.from({length},()=>({effect:"turn"}));
    const other=d.blocks[0];
    d.blocks=Array.from({length},(_,i)=>i?{...other,flip:undefined,src:"data:image/jpeg;base64,"+Buffer.from("q"+i).toString("base64")}:other);
    assert.doesNotMatch(parts(d)[0].svg,/回目录/);
    f.book.menu=true;
    d.blocks[0].flip=F.read(f).flip;
    const [part]=parts(d);
    assert.ok(part.returns>=3);
    assert.equal(F.output(d).html,part.svg);
    assert.match(part.svg,/pointer-events="none" style="pointer-events:none"/);
    assert.equal(part.svg.match(/回目录/g).length,length-2);
    assert.equal(part.svg.match(/<svg\b/g).length,1);
    assert.doesNotMatch(part.svg,/\bid=|\.click|<set\b|<script|url\(#/);
    assert.deepEqual([...part.svg.matchAll(/ href="([^"]+)"/g)].map(m=>m[1]).sort(),d.blocks.map(b=>b.src).sort());
    assert.equal(A.read({...f.book,menu:"true"}).menu,undefined);
  }
});
test("flattened 1080 by 1632 content sheets receive one footer and no duplicate closing",()=>{
  const d=sample(),b=d.blocks[0].flip.book;
  b.menu=b.sheets=true;b.closing="duplicate";
  for(const p of d.blocks)p.h=1632;
  assert.doesNotMatch(parts(d)[0].svg,/duplicate/);
  d.blocks[2].h=1080;
  assert.throws(()=>parts(d),/比例/);
});
test("story transitions stay inside local buttons and survive the article round trip",()=>{
  const d=sample(),f=d.blocks[0].flip;
  Object.assign(f.book,{menu:true,story:true,mode:"portable"});
  d.blocks[0].flip=F.read(f).flip;
  assert.equal(d.blocks[0].flip.book.story,true);
  const [part]=parts(d);
  const sources=[...part.svg.matchAll(/ href="([^"]+)"/g)].map(m=>m[1]);
  assert.equal(sources.length,d.blocks.length);
  const expanded=part.svg.replace(/ data-sheet="(\d+)"/g,(_,i)=>' href="'+sources[i]+'"');
  assert.equal(F.output(d).html,expanded);
  assert.match(expanded,/clip-path:polygon/);
  assert.match(part.svg,/aria-label="flight"/);
  assert.doesNotMatch(part.svg,/\bid=|\.click|<set\b|<script|url\(#/);
  assert.equal(A.read({...f.book,story:"true"}).story,undefined);
});
test("book settings only allow built-in shapes and plain text",()=>{
  const d=sample(),b=d.blocks[0].flip.book;
  b.title='"><script>alert(1)</script>';
  b.pages[0]={effect:"onclick",paper:'" onload="x',ink:"url(https://example.org)",line:"<image/>"};
  const html=A.build(d.blocks).svg;
  assert.doesNotMatch(html,/<script|<image\/>|onload=|onclick=|example\.org/);
  assert.equal(A.read({...b,chapters:[3,3,9,11]}),null);
  assert.equal(A.read({...b,pages:new Array(120).fill({})}),null);
});
