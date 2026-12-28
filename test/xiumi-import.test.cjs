"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const source=["article","album","flip","xiumi-import"].map(name=>fs.readFileSync(path.join(__dirname,"../extension",name+".js"),"utf8")).join("\n");
const {parts,writer}=new Function("globalThis",source+String.raw`
const escapeHTML=s=>s,photoGroups=()=>({at:new Set()}),ShibanArticle=globalThis.ShibanArticle;
return {parts:xiumiParts,writer:pasteXiumiPaper};`)({});
function album(){
  const blocks=[];
  for(let i=1;i<=17;i++){
    const paired=[1,3,7,10,13,16].includes(i);
    for(const side of paired?["a","b"]:["a"]){
      const src="data:image/jpeg;base64,"+Buffer.from("frame"+i+side).toString("base64");
      blocks.push({type:"image",src,w:1080,h:1600,alt:'"><script>',name:"private.jpg",
        ...(paired?{flip:{id:String(i),side,enabled:true,direction:"up",duration:700}}:{})});
    }
  }
  return {blocks};
}
function mock(options={}){
  const items=[],urls=new Map();
  const stats={uploads:0,pastes:0,items,urls};
  const address={protocol:"https:",hostname:"xiumi.us",pathname:"/studio/v5",href:"https://xiumi.us/studio/v5#/paper/for/new"};
  const visible=({editableSVG:{htmlCode}})=>{
    const outerHTML=options.dom?options.dom(htmlCode):htmlCode;
    return {outerHTML,closest:()=>null,getClientRects:()=>[{}],getBoundingClientRect:()=>({width:360,height:614}),
      querySelector:()=>true,querySelectorAll:()=>outerHTML.match(/<image\b/g)||[]};
  };
  const node={closest:()=>({}),isConnected:true,getClientRects:()=>[{}],
    querySelectorAll:()=>options.hidden?[]:items.filter(x=>x.editableSVG).map(visible)};
  const page={pageMode:"flow",compElem:[node],comp:{col1:{items,type:"group"}}};
  const managers={
    editingManager:{queryFocusState:()=>options.focus,isEditingMode:()=>false,
      facility:{createPaperCompByCharacter:(type,v)=>({img1:{type,...v}})}},
    clipboardManager:{createClipboard:(type,category,slices)=>({type,category,slices})}
  };
  const services={
    tower:{require:name=>managers[name]},
    tnScrolledPageManager:{getActivePage:()=>({find:()=>({compInst:()=>page})})},
    wxArticleTransfer:{fetchBase64ImgsToStorage:async ([src])=>{
      stats.uploads++;
      if(options.failAt===stats.uploads)return {};
      if(options.change)address.href+="other";
      const url=options.url||"//img.xiumi.us/ua/"+stats.uploads+".jpg?a=1&b=2";
      urls.set(src,"https:"+url);
      return {[src]:url};
    }}
  };
  const w={angular:{element:()=>({injector:()=>({get:name=>services[name]})})}};
  class Transfer{
    types=[];
    setData(k,v){this.types.push(k);this[k]=v}
    getData(k){return this[k]}
  }
  class Paste{constructor(name,props){assert.equal(name,"paste");Object.assign(this,props)}}
  const doc={querySelector:()=>null,body:{dispatchEvent(e){
    stats.pastes++;
    const payload=JSON.parse(e.clipboardData.getData("application/xiumi-comps; category=paper.comp"));
    assert.equal(payload.category,"comp");assert.equal(payload.type,"paper");
    assert.doesNotMatch(JSON.stringify(payload),/data:image|<script|private\.jpg/);
    if(options.reject)return;
    e.defaultPrevented=true;
    if(options.ghost)return;
    if(options.strip)payload.slices[0].editableSVG.htmlCode=payload.slices[0].editableSVG.htmlCode.replace("click","end");
    if(options.omit)payload.slices.pop();
    items.push(...payload.slices);
  }}};
  const run=new Function("location","window","document","DataTransfer","ClipboardEvent","setTimeout",
    "return ("+writer.toString()+");")(address,w,doc,Transfer,Paste,(f,ms)=>ms<1000?f():undefined);
  return {...stats,stats,run,address};
}
test("photo paper becomes 17 components from 23 images, then rechecks without writing",async()=>{
  const doc=album(),input=parts(doc),{stats,run,items,urls}=mock();
  assert.equal(input.length,17);
  const r=await run(input);
  assert.ok(r.ok,JSON.stringify(r));
  assert.deepEqual([r.imgs,r.flips,r.visible,items.length,stats.uploads,stats.pastes],[23,6,6,17,23,1]);
  const actual=items.flatMap(item=>item.img1?[item.img1.src]:
    Array.from(item.editableSVG.htmlCode.matchAll(/ href="([^"]+)"/g),m=>m[1].replace(/&amp;/g,"&")).reverse());
  assert.deepEqual(actual,doc.blocks.map(b=>urls.get(b.src)));
  assert.ok((await run(input,true)).ok);
  assert.equal((await run(input)).reason,"nonempty");
  assert.deepEqual([stats.uploads,stats.pastes],[23,1]);
  items[0].editableSVG.htmlCode=items[0].editableSVG.htmlCode.replace("click","mousemove");
  assert.ok(!(await run(input,true)).ok);
});
test("a floating paste, stripped click, invisible component or incomplete paper never counts as a successful import",async()=>{
  for(const k of ["reject","ghost","strip","hidden","omit"]){
    const {stats,run}=mock({[k]:true});
    const result=await run(parts(album()));
    assert.ok(!result.ok,k);
    assert.equal(stats.pastes,1);
  }
});
test("abort before insertion on failed storage, unexpected origin, nonempty paper or changed selection",async()=>{
  for(const [options,reason] of [[{change:true},"changed"],[{failAt:2},"upload"],[{url:"https://img.xiumi.us.example.com/a.jpg"},"upload"],[{focus:"Writable"},"focus"]]){
    const {run,stats}=mock(options);
    assert.equal((await run(parts(album()))).reason,reason);
    assert.equal(stats.pastes,0);
  }
  const {run,stats,address}=mock();
  address.hostname="evil.xiumi.us";
  assert.equal((await run(parts(album()))).reason,"editor");
  address.hostname="xiumi.us";
  const input=parts(album());
  input[1].photo="https://example.com/pic.png";
  assert.equal((await run(input)).reason,"format");
  assert.deepEqual([stats.uploads,stats.pastes],[0,0]);
});
test("directory paths and return motion survive the writer and are checked on reload",async()=>{
  const d=album();
  d.blocks[0].flip.book={version:1,menu:true,chapters:[4,7,11,16],pages:d.blocks.map(()=>({effect:"turn"}))};
  const input=parts(d),{run,items,stats}=mock();
  assert.equal(input[0].returns,10);
  assert.ok((await run(input)).ok);
  assert.ok((await run(input,true)).ok);
  const cell=items[0].editableSVG,saved=cell.htmlCode;
  for(const bad of [saved.replace("M1080 1680h370","M1080 1680h0"),saved.replace("21600 0","0 0")]){
    assert.notEqual(bad,saved);
    cell.htmlCode=bad;
    assert.ok(!(await run(input,true)).ok);
  }
  assert.deepEqual([stats.uploads,stats.pastes],[23,1]);
});
test("paper facets reuse the one source upload including after reopening",async()=>{
  const d=album(),pages=d.blocks.map((_,i)=>({effect:i===9?"flight":"turn"}));
  d.blocks[0].flip.book={version:1,menu:true,story:true,chapters:[4,7,11,16],pages};
  const input=parts(d),{run,items,stats}=mock();
  assert.ok((await run(input)).ok);
  assert.equal(stats.uploads,23);
  const checked=[{...input[0],svg:input[0].svg.replace(/ href="[^"]+"/g,' href="picture"')}];
  assert.ok((await run(checked,true)).ok);
  const cell=items[0].editableSVG;
  const links=Array.from(cell.htmlCode.matchAll(/ href="([^"]+)"/g),m=>m[1]);
  assert.equal(links[22],links[7]);
  cell.htmlCode=cell.htmlCode.replaceAll(links[7],links[1]);
  assert.ok(!(await run(checked,true)).ok);
});
test("a 23-picture book keeps its local animations on insert and on recheck",async()=>{
  const d=album();
  d.blocks[0].flip.book={version:1,chapters:[4,7,11,16],pages:d.blocks.map(()=>({effect:"turn"}))};
  const input=parts(d);
  assert.equal(input.length,1);
  assert.doesNotMatch(input[0].svg,/\.click|\bid="/);
  const {run,items,stats}=mock();
  assert.ok((await run(input)).ok);
  const probe=[{...input[0],svg:input[0].svg.replace(/ href="[^"]+"/g,' href="picture"')}];
  assert.ok((await run(probe,true)).ok);
  const cell=items[0].editableSVG,saved=cell.htmlCode;
  for(const bad of [saved.replace('begin="click"','begin="1s"'),saved.replace('restart="never"','restart="always"'),
    saved.replace('transform="translate(1120 0)"','transform="translate(0 0)"')]){
    cell.htmlCode=bad;
    assert.ok(!(await run(probe,true)).ok);
  }
  assert.deepEqual([stats.uploads,stats.pastes],[23,1]);
});
// Exercise the book branch without depending on a particular album theme.
function bookParts(n=3){
  const builder={has:()=>true,build:blocks=>{
    const pages=blocks.map(({src},i)=>'<g id="sb'+i+'"><image href="'+src+'"/>'+
      '<set attributeName="display" to="inline" begin="sb'+((i+n-1)%n)+'.click;sbIndex.click"/>'+
      '<animateTransform attributeName="transform" type="translate" begin="sb'+i+'.click" dur="0.6s" to="0 20"/></g>');
    return {book:true,w:1080,h:1840,images:n,svg:'<svg viewBox="0 0 1080 1840" width="100%">'+
      pages.join("")+'<rect id="sbIndex" width="160" height="64"/></svg>'};
  }};
  const make=new Function("AlbumPages","return ("+parts.toString()+");")(builder);
  return make({blocks:album().blocks.slice(0,n)});
}
test("a whole book is pasted as one SVG with ordered photos and rechecked without an upload",async()=>{
  for(const n of [3,23]){
    const input=bookParts(n);
    assert.equal(input.length,1);
    const {items,run,stats,urls}=mock({dom:svg=>svg.replace('width="100%"','width="360"').replace('/>','></image>')});
    const r=await run(input);
    assert.ok(r.ok,JSON.stringify(r));
    assert.deepEqual([r.imgs,r.flips,r.visible,items.length,stats.uploads,stats.pastes],[n,1,1,1,n,1]);
    const {editableSVG:cell}=items[0];
    assert.deepEqual(cell.constraint.forceAspectRatio,{x:1080,y:1840});
    assert.deepEqual(Array.from(cell.htmlCode.matchAll(/ href="([^"]+)"/g),m=>m[1].replace(/&amp;/g,"&")),[...urls.values()]);
    const probe=[{...input[0],svg:input[0].svg.replace(/ href="[^"]+"/g,' href="picture"')}];
    assert.ok((await run(probe,true)).ok);
    assert.equal((await run(input)).reason,"nonempty");
    const saved=cell.htmlCode;
    for(const bad of [saved.replace('id="sbIndex"','id="sbMissing"'),
      saved.replace('sbIndex.click','sb0.click'),saved.replace('sb'+(n-1)+'.click" dur','sb0.click" dur'),
      saved.replace(/<image\b[^>]*>/,""),saved.replace('dur="0.6s"','dur="0s"')]){
      cell.htmlCode=bad;
      assert.ok(!(await run(probe,true)).ok);
    }
    assert.deepEqual([stats.uploads,stats.pastes],[n,1]);
  }
});
test("unresolved book navigation stops before upload and a damaged rendering cannot pass",async()=>{
  const input=bookParts(),invalid=[{...input[0],svg:input[0].svg.replace("sbIndex.click","sbMissing.click")}];
  const {stats,run}=mock({dom:svg=>svg.replace('sb2.click','sb1.click')});
  assert.equal((await run(invalid)).reason,"format");
  assert.equal(stats.uploads,0);
  assert.equal((await run(input)).reason,"hidden");
  assert.deepEqual([stats.uploads,stats.pastes],[3,1]);
});
