"use strict";
(()=>{
  const el=id=>document.getElementById(id),sections=[...document.querySelectorAll("article section")],labels=["建仓库","传代码","建数据库","部署服务","手机测试"];
  let step=0;
  const steps=labels.map((name,i)=>{
    const button=document.createElement("button"),num=document.createElement("i");
    num.textContent=String(i+1);button.append(num,name);button.onclick=()=>go(i);
    document.querySelector("nav").append(button);return button;
  });
  function go(n){
    step=Number.isInteger(n)&&n>=0&&n<sections.length?n:0;
    sections.forEach((section,i)=>{
      section.hidden=i!==step;steps[i].setAttribute("aria-current",i===step?"step":"false");
    });
    el("count").textContent="第 "+(step+1)+" 步　/　共 5 步";
    el("prev").disabled=!step;el("next").hidden=step===sections.length-1;
    el("next").textContent="下一步 · "+labels[step+1];
    try{localStorage.setItem("shibanDeployStep",step)}catch{}
    window.scrollTo(0,0);
  }
  el("reset").onclick=()=>go(0);el("prev").onclick=()=>go(step-1);el("next").onclick=()=>go(step+1);
  const field=el("secret");
  el("make").onclick=()=>{
    if(!field.value){
      field.value=Array.from(crypto.getRandomValues(new Uint8Array(24)),n=>n.toString(16).padStart(2,"0")).join("");
      field.hidden=el("copy").hidden=false;
    }else field.type=field.type==="password"?"text":"password";
    el("make").textContent=field.type==="password"?"显示口令":"隐藏口令";
  };
  el("copy").onclick=async()=>{
    try{await navigator.clipboard.writeText(field.value);el("result").textContent="已复制，请妥善保存"}
    catch{field.type="text";field.select();el("result").textContent="请按 Ctrl+C 复制"}
  };
  let restored=0;try{restored=Number(localStorage.getItem("shibanDeployStep"))}catch{}
  go(restored);
})();
