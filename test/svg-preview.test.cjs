"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const drive=require("./chrome-driver.cjs");
// Public, synthetic markup only. Use an empty document in the hosted test
// runner. Compare editor/preview clones rather than testing the editor alone.
async function previewProbe(){
  const root=document.createElement("div");
  document.body.append(root);
  const wait=()=>new Promise(resolve=>setTimeout(resolve,680));
  const click=el=>el.dispatchEvent(new MouseEvent("click",{bubbles:true,view:window,cancelable:true}));
  const dx=g=>Math.round(g.getCTM().e-g.ownerSVGElement.getCTM().e);
  const svg=body=>'<svg viewBox="0 0 100 50" xmlns="http://www.w3.org/2000/svg" width="100" height="50">'+body+'</svg>';
  const box='<rect x="0" y="0" width="80" height="40" fill="#882244"/>';
  const external=svg('<g>'+box+'<animateTransform attributeName="transform" type="translate" from="0 0" to="25 0" dur="0.33s" begin="sheetNext.click" fill="freeze"/></g><rect id="sheetNext" width="10" height="10"/>');
  const single=svg('<g>'+box+'<animateTransform attributeName="transform" type="translate" from="0 0" to="25 0" dur="0.33s" begin="click" fill="freeze" restart="never"/></g>');
  const toggle=attrs=>svg('<g>'+box+'<animateTransform attributeName="transform" type="translate" begin="click" '+attrs+'/></g>');
  const variants={
    external,copy:external,local:single,localCopy:single,
    direct:single.replace(' restart="never"',''),
    set:svg('<g>'+box+'<set attributeName="transform" to="translate(25 0)" begin="click" dur="indefinite"/></g>'),
    by:toggle('by="25 0" dur=".3s" fill="freeze"'),
    spline:toggle('from="0 0" to="25 0" dur=".3s" fill="freeze" calcMode="spline" keyTimes="0;1" keySplines="0.3 0 0.2 1"'),
    toggle:toggle('values="25 0;25 0" end="click" restart="whenNotActive" dur="indefinite"'),
    repeat:toggle('from="25 0" to="25 0" end="click" restart="whenNotActive" dur="1s" repeatCount="indefinite"'),
    delta:toggle('by="25 0" dur="0.33s" fill="freeze" additive="sum"'),
    defaultEnd:toggle('from="25 0" to="25 0" end="click" dur="indefinite"'),
    removed:external.replace(' id="sheetNext"','')
  };
  root.innerHTML=Object.values(variants).join("");
  const groups=Array.from(root.querySelectorAll("g")),log={time:[],ctm:[]};
  await wait();
  for(let k=0;k<4;k++){
    for(const [i,name] of Object.keys(variants).entries()){
      if(name==="external")continue;
      const g=groups[i];
      click(name==="copy"||name==="removed"?g.nextElementSibling:g.firstElementChild);
    }
    await wait();
    log.time.push(groups[2].ownerSVGElement.getCurrentTime()); log.ctm.push(groups[2].getBoundingClientRect().left-groups[2].ownerSVGElement.getBoundingClientRect().left);
    Object.keys(variants).forEach((name,i)=>(log[name]||=[]).push(dx(groups[i])));
  }
  root.remove();return log;
}
test("local SVG click survives a second preview and missing IDs",{
  skip:process.env.GITHUB_ACTIONS!=="true"||process.platform!=="win32"
},async t=>{
  await drive(async({request,session,execute})=>{
    await request("POST",session+"/url",{url:"data:text/html,<title>Inline SVG</title>"});
    const result=await execute("return ("+previewProbe.toString()+")()");
    t.diagnostic("SMIL preview "+JSON.stringify(result));
    assert.deepEqual(result.localCopy,[25,25,25,25]);
    assert.deepEqual(result.local,result.localCopy);
    assert.equal(result.removed[0],0);
  });
});
