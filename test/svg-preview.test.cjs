"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),drive=require("./chrome-driver.cjs");
const code=["article","album","xiumi-import"].map(n=>fs.readFileSync(path.join(__dirname,"../extension",n+".js"),"utf8")).join("\n");
const render=new Function("globalThis",code+"\nconst ShibanArticle=globalThis.ShibanArticle;return xiumiParts")({});
// Only synthetic bitmaps, in a disposable hosted browser. Exercise the output
// of the Xiumi writer, not a second hand-written sample of the animation.
function fixture(){
  const effects="fade turn turn bloom turn turn wave turn turn flight flight turn turn scan turn snow turn curtain turn turn fade letter turn".split(" ");
  const pixel=i=>{
    const bytes=Buffer.from("R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==","base64");
    bytes[13]=i;
    return "data:image/gif;base64,"+bytes.toString("base64");
  };
  const blocks=effects.map((_,i)=>({type:"image",w:1080,h:1600,
    src:pixel(i)}));
  blocks[0].flip={id:"01",side:"a",book:{version:1,chapters:[4,7,11,16],pages:effects.map(effect=>({effect}))}};
  return {svg:render({blocks})[0].svg,photos:blocks.map(b=>b.src)};
}
async function preview({svg,photos}){
  // Keep an editor instance in this document while testing the stripped clone.
  const editor=document.createElement("div");
  editor.innerHTML=svg;
  document.body.append(editor);
  const wait=()=>new Promise(resolve=>setTimeout(resolve,745));
  let copy,root;
  function open(){
    copy?.remove();
    copy=editor.cloneNode(true);
    copy.querySelectorAll("[id]").forEach(e=>e.removeAttribute("id"));
    copy.style.cssText="position:fixed;top:0;left:0;width:min(360px,52vh);background:white;z-index:3";
    document.body.append(copy);
    root=copy.querySelector("svg");
  }
  function point(x,y){
    const p=new DOMPoint(x,y).matrixTransform(root.getScreenCTM());
    const target=document.elementFromPoint(p.x,p.y);
    if(!target||!root.contains(target))throw Error("hit outside preview");
    return {p,target};
  }
  function current(){
    const {target}=point(540,905);
    return photos.indexOf(target.getAttribute("href"))+1;
  }
  async function tap(x,y){
    const {target,p}=point(x,y);
    target.dispatchEvent(new MouseEvent("click",{bubbles:true,cancelable:true,view:window,clientX:p.x,clientY:p.y}));
    await wait();
    return current();
  }
  window.trial=async function(jump,steps){
    const read=[];
    if(jump){
      open();await wait();
      read.push(current(),await tap(540,1330),await tap(...jump));
    }
    for(let i=0;i<steps;i++)read.push(await tap(i%2?850:410,i%2?1760:950));
    return read;
  };
  return true;
}
test("Xiumi album works with no IDs, four directory taps and 23 sequential pages",{
  skip:process.env.GITHUB_ACTIONS!=="true"||process.platform!=="win32"
},async t=>{
  await drive(async({request,session,execute})=>{
    await request("POST",session+"/url",{url:"data:text/html,<title>Inline SVG</title>"});
    await execute("return ("+preview.toString()+")(arguments[0])",[fixture()]);
    const run=(p,n)=>execute("return window.trial(arguments[0],arguments[1])",[p,n]);
    for(const [x,y,to] of [[250,700,4],[800,700,7],[250,1200,11],[800,1200,16]]){
      const actual=await run([x,y],1);
      t.diagnostic("Directory "+actual.join(" > "));
      assert.deepEqual(actual,[1,2,to,to+1]);
    }
    const sequence=[...await run([840,1750],5),...await run(null,8),...await run(null,7)];
    t.diagnostic("Sequential "+sequence.join(" > "));
    assert.deepEqual(sequence,Array.from({length:23},(_,i)=>i+1));
    assert.deepEqual(await run(null,1),[23]);
  });
});
