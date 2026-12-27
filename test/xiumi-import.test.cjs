"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const source=["article","flip","xiumi-import"].map(name=>fs.readFileSync(path.join(__dirname,"../extension",name+".js"),"utf8")).join("\n");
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
  const visible={closest:()=>null,getClientRects:()=>[{}],querySelector:()=>true,querySelectorAll:()=>[{},{}]};
  const node={closest:()=>({}),isConnected:true,getClientRects:()=>[{}],
    querySelectorAll:()=>options.hidden?[]:items.filter(x=>x.editableSVG).map(()=>visible)};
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
