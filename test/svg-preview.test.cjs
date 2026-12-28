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
  blocks[0].flip={id:"01",side:"a",book:{version:1,menu:true,story:true,chapters:[4,7,11,16],pages:effects.map(effect=>({effect}))}};
  const photos=blocks.map(b=>b.src);
  const svg=render({blocks})[0].svg.replace(/ data-sheet="(\d+)"/g,(_,i)=>' href="'+photos[Number(i)+1]+'"');
  return {svg,photos};
}
async function preview({svg,photos}){
  // Keep an editor instance in this document while testing the stripped clone.
  const editor=document.createElement("div");
  editor.innerHTML=svg;
  document.body.append(editor);
  const wait=()=>new Promise(resolve=>setTimeout(resolve,1180));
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
    const {p}=point(540,905);
    const showing=Array.from(root.querySelectorAll("image")).filter(image=>{
      if(image.closest('g[aria-label="flight"]'))return false;
      const box=image.getBoundingClientRect();
      return box.left<=p.x&&box.right>p.x&&box.top<=p.y&&box.bottom>p.y;
    });
    const top=showing.at(-1);
    if(!top)throw Error("no photo at page center");
    return photos.indexOf(top.getAttribute("href"))+1;
  }
  const effectsSeen=new Set();
  window.played=()=>Array.from(effectsSeen);
  async function tap(x,y){
    const {target,p}=point(x,y);
    target.dispatchEvent(new MouseEvent("click",{bubbles:true,cancelable:true,view:window,clientX:p.x,clientY:p.y}));
    const effect=target.closest('g[aria-label][opacity="0"]');
    if(effect){
      await new Promise(resolve=>setTimeout(resolve,390));
      if(Number(getComputedStyle(effect).opacity)<0.5)throw Error("effect did not open");
      const art=effect.querySelector('g[pointer-events="none"]');
      const bounds=art.getBoundingClientRect(),box=root.getBoundingClientRect();
      if(bounds.right<box.x||bounds.left>box.right||bounds.bottom<box.y||bounds.top>box.bottom)throw Error("effect out of view");
      if(effect.getAttribute("aria-label")==="flight"){
        const panels=[...effect.querySelectorAll("image")];
        if(panels.length!==8||panels.some(p=>p.getAttribute("href")!==photos[8]))throw Error("wrong paper texture");
        if(!getComputedStyle(panels[0].parentNode).clipPath.startsWith("polygon"))throw Error("lost crease");
        await new Promise(resolve=>setTimeout(resolve,500));
      }
      effectsSeen.add(effect.getAttribute("aria-label"));
    }
    await wait();
    return current();
  }
  window.framesDuringTurn=async()=>{
    open();await wait();await tap(500,900);await tap(250,700);
    const [a,b]=photos.slice(3,5).map(src=>[...root.querySelectorAll("image")].find(el=>el.getAttribute("href")===src));
    const box=root.getBoundingClientRect(),top=a.getBoundingClientRect().top;
    const result=[];
    const ready=tap(850,1755),start=performance.now();
    while(performance.now()-start<870){
      await new Promise(requestAnimationFrame);
      const x=a.getBoundingClientRect(),y=b.getBoundingClientRect();
      if(Math.abs(x.right-y.left)>1||Math.abs(x.top-top)>1||Math.abs(y.top-top)>1)throw Error("gap or vertical drift");
      result.push(Math.round((box.left-x.left)/box.width*100));
    }
    return [await ready,result];
  };
  window.follow=async points=>{
    const result=[];
    for(const xy of points)result.push(await tap(...xy));
    return result;
  };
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
test("Xiumi album works with no IDs, 23 sequential pages and repeated returns to the directory",{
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
    const [page,progress]=await execute("return window.framesDuringTurn()");
    t.diagnostic("Motion "+progress.join(" "));
    assert.equal(page,5);
    assert.ok(progress.filter(x=>x>0&&x<100).length>=3);
    assert.ok(progress.every((x,i)=>i===0||x>=progress[i-1]));
    const sequence=[...await run([840,1750],5),...await run(null,8),...await run(null,7)];
    t.diagnostic("Sequential "+sequence.join(" > "));
    assert.deepEqual(sequence,Array.from({length:23},(_,i)=>i+1));
    assert.deepEqual(await run(null,1),[23]);
    const played=await execute("return window.played()");
    t.diagnostic("Transitions "+played.join(" "));
    assert.deepEqual(played.sort(),["bloom","curtain","flight","glide","letter","scan","snow","wave"]);
    // Return directly from the credits. Re-enter both earlier and later
    // seasons without opening a new document or touching the clock.
    const home=[183,1760],autumn=[240,1160],spring=[224,700],summer=[805,700],winter=[801,1150];
    const route=async points=>{
      const result=[];
      for(let i=0;i<points.length;i+=5)result.push(...await execute("return window.follow(arguments[0])",[points.slice(i,i+5)]));
      return result;
    };
    const replay=await route([home,[540,900],autumn,[500,660],home,spring,[900,1760],home,winter,home,summer]);
    t.diagnostic("Re-entry "+replay.join(" > "));
    assert.deepEqual(replay,[2,2,11,12,2,4,5,2,16,2,7]);
    const again=await route([home,summer,home,[820,1750],home,autumn,home,spring,home,winter]);
    t.diagnostic("Same season "+again.join(" > "));
    assert.deepEqual(again,[2,7,2,3,2,11,2,4,2,16]);
    assert.deepEqual(await route([home,[806,688],[507,910]]),[2,7,8]);
    assert.deepEqual(await route([home,[900,1760]]),[8,9]);
  });
});
