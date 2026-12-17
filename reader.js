"use strict";
function startReader(local){
  const offline=!!local,[id,pass]=location.hash.slice(1).split(".");
  const q=s=>document.getElementById(s);
  const style=document.createElement("style");
  style.textContent="*{box-sizing:border-box}body{margin:0;background:#f5f5fa;color:#232139;font:15px/1.65 system-ui,sans-serif}main,header,footer{max-width:560px;margin:auto;background:white;padding:16px}header{position:sticky;top:0;z-index:10;border-bottom:1px solid #eee;font-size:13px}b{color:#5a46bd}article{overflow-wrap:anywhere}article p{margin:0}[data-index]{cursor:pointer;outline-offset:2px}[data-index]:hover{outline:2px dashed #9382df}button{border:0;border-radius:9px;padding:10px 13px;margin:3px;color:#503da5;background:#f0edff;font:inherit;cursor:pointer}button.primary{background:#5b43c6;color:white}dialog{border:0;border-radius:18px;width:min(94%,460px);padding:20px;color:inherit}dialog::backdrop{background:#1c173660}textarea{width:100%;font:inherit;padding:10px;border:1px solid #ccc;border-radius:10px}#original{max-height:22vh;overflow:auto}#log p{padding:12px;background:#f6f5fb;white-space:pre-wrap;overflow-wrap:anywhere}#msg,#err{color:#925014}footer{border-top:1px solid #eee;padding-bottom:60px}";
  style.textContent+="main{padding:12px 0;max-width:560px}article{width:100%;min-width:0;text-size-adjust:100%;-webkit-text-size-adjust:100%}article img{max-width:100%}header{padding:9px 12px}dialog{max-height:90dvh;overflow:auto}textarea{font-size:16px}#content [data-index]{scroll-margin-top:126px}";
  document.head.append(style);
  document.body.innerHTML='<header><b>拾版　·　审稿</b>　<span id="ver"></span><div id="msg">正在读取…</div><button id="refresh">刷新</button><button id="global">全文意见</button><button id="approve" class="primary">审核通过</button></header><main><article id="content"></article></main><footer><b>修改记录</b><div id="log"></div><button id="out" class="primary">下载反馈文件</button></footer><dialog id="panel"><b id="label"></b><p id="original"></p><textarea id="value" rows="5" maxlength="12000" placeholder="写下修改意见，或直接修改原文"></textarea><div id="err"></div><button id="comment">批注</button><button id="ai">请 AI 拟改</button><button id="edit">载入原文修改</button><button class="primary" id="apply">保存改文</button><button id="close">取消</button><p>直接改文会更新审稿副本。AI 意见由作者在工作台确认发送。请勿填写敏感信息。</p></dialog>';
  const names={comment:"批注",ai:"请 AI 拟改",edit:"直接改文",approve:"审核通过"};
  // Landing on the bare host tests the actual browser without reading a draft.
  if(!offline&&!location.hash){
    const test=document.createElement("main");
    test.style.cssText="margin:12vh auto;padding:26px;border-radius:18px;max-width:min(420px,92%);";
    test.innerHTML="<b>拾版 · 微信访问测试</b><h2>审稿页面可以打开</h2><p>当前页面没有加载任何稿件。若你是作者，请回工作台点「送审 → 测试并记住」。</p><p>若你是审核老师，请打开作者发来的完整链接，包括 # 后面的内容。</p>";
    const studio=document.createElement("a");
    studio.href="/studio/";studio.textContent="作者入口 · 导入推文、导出 JSON 和设计模板";
    test.append(studio);
    document.body.replaceChildren(test);
    window.addEventListener("hashchange",()=>location.reload());
    return;
  }
  const suggest=document.createElement("button");
  suggest.id="suggest";suggest.hidden=true;q("edit").before(suggest);
  const help=q("panel").querySelector("p:last-child");
  let d,i=-1,busy=false,unsaved=false;
  if(offline)window.addEventListener("beforeunload",e=>{
    if(unsaved){e.preventDefault();e.returnValue=true}
  });
  else window.addEventListener("hashchange",()=>location.reload());
  q("content").onkeydown=e=>{
    if(e.key==="Enter"&&e.target.matches("[data-index]"))open(+e.target.dataset.index);
  };
  function draw(){
    document.title=d.title+" · 审阅";
    q("ver").textContent=(offline?"离线 · ":"")+"第 "+d.version+" 版";
    q("msg").textContent=offline?"点选段落，完成后下载反馈文件发回作者。":"点正文或照片提意见。可刷新查看新版本。";
    const t=document.createElement("template");t.innerHTML=d.html;
    for(const n of t.content.querySelectorAll("*")){
      if(!/^(SECTION|P|SPAN|IMG|BR|STRONG|EM|B)$/.test(n.tagName)){n.remove();continue}
      for(const a of [...n.attributes]){
        if(["style","data-index","alt","width","height","aria-hidden","tabindex"].includes(a.name))continue;
        if(n.tagName==="IMG"&&a.name==="src"&&/^data:image\//.test(a.value))continue;
        n.removeAttribute(a.name);
      }
    }
    q("content").replaceChildren(t.content);
    q("log").replaceChildren();
    for(const entry of d.log){
      if(entry.version===d.version&&entry.action==="edit"){
        const n=q("content").querySelector('[data-index="'+Number(entry.i)+'"]');
        if(n){n.textContent=entry.value;n.style.whiteSpace="pre-wrap"}
      }
      const p=document.createElement("p");
      p.textContent="第 "+entry.version+" 版 · "+(entry.i<0?"全文":"第 "+(entry.i+1)+" 项")+" · "+names[entry.action]+(entry.done?" · 已处理":"")+"\n"+(entry.action==="edit"?entry.old+"\n→ ":"")+entry.value;
      if(entry.action==="edit"&&entry.version===d.version&&d.text[entry.i]===entry.value){
        const btn=document.createElement("button");btn.textContent="还原这处";
        btn.onclick=()=>{i=entry.i;sync("edit",entry.old)};p.append(btn);
      }
      q("log").prepend(p);
    }
  }
  async function sync(action,value){
    if(busy)return;busy=true;
    try{
      if(offline){
        d=local;
        if(action){
          unsaved=true;
          d.log.push({i,old:d.text[i]||"",action,value,version:d.version,when:Date.now()});
          if(action==="edit")d.text[i]=value;
        }
      }else{
        if(!/^[a-f0-9]{32}$/.test(id)||!/^[a-f0-9]{48}$/.test(pass))throw Error("请打开作者发来的完整审稿链接。");
        const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),115000);
        const r=await fetch("/api/"+id,{method:action?"POST":"GET",headers:{"Authorization":"Bearer "+pass,"Content-Type":"application/json"},body:action?JSON.stringify({action,i,value,rev:d.rev}):undefined,signal:controller.signal}).finally(()=>clearTimeout(timeout));
        const data=await r.json();if(!r.ok)throw Error(data.error);
        if(action==="suggest"){
          d.remaining=data.remaining;q("value").value=data.suggestion;
          q("apply").hidden=false;suggest.hidden=true;
          q("err").textContent="请核对拟改内容，确认后点「保存改文」。";return;
        }
        d={...data,html:data.html??d.html};
      }
      q("panel").close();draw();if(action)q("msg").textContent=offline?"已记录。请在文末下载反馈文件。":"已保存 · "+names[action];
    }catch(e){q("msg").textContent=q("err").textContent=["TypeError","AbortError","SyntaxError"].includes(e.name)?"连接暂未完成，请稍后点刷新。若有改文，请先复制保存。":e.message}
    finally{busy=false;suggest.disabled=false}
  }
  function open(j){
    if(!d||busy)return;i=j;
    q("label").textContent=j<0?"全文意见":"第 "+(j+1)+" 项";
    q("original").textContent=d.text[i]||"";
    q("value").value=q("err").textContent="";
    q("apply").hidden=true;q("ai").hidden=q("edit").hidden=!d.text[i];
    suggest.hidden=!d.liveAI||!d.remaining||!d.text[i];suggest.textContent="立即拟改 · 余 "+d.remaining+" 次";
    q("ai").textContent="请作者用 AI 拟改";
    help.textContent="保存改文会更新审稿副本。"+(suggest.hidden?"":"立即拟改会将本段与意见发给作者授权的模型，核对后再保存。")+"请勿填写敏感信息。";
    q("panel").showModal();
  }
  q("content").onclick=e=>{const n=e.target.closest("[data-index]");if(n)open(+n.dataset.index)};
  q("global").onclick=()=>open(-1);
  q("refresh").hidden=offline;q("refresh").onclick=()=>sync();
  q("approve").onclick=()=>{if(d&&confirm("确认当前版本审核通过？")){i=-1;sync("approve","审核通过")}};
  q("close").onclick=()=>q("panel").close();
  q("edit").onclick=()=>{q("value").value=d.text[i];q("apply").hidden=false;q("value").focus()};
  suggest.onclick=()=>{
    const s=q("value").value.trim();
    if(!s||s.length>1000){q("err").textContent="请填写 1 至 1000 字的修改要求。";return}
    if(!confirm("将本段文字与要求发给作者授权的模型，消耗一次拟改额度。继续？"))return;
    suggest.disabled=true;q("err").textContent="正在拟改…";sync("suggest",s);
  };
  for(const key of ["apply","comment","ai"])q(key).onclick=()=>{
    const s=q("value").value.trim();if(!s){q("err").textContent="请填写内容";return}
    sync(key==="apply"?"edit":key,s);
  };
  q("out").hidden=!offline;q("out").onclick=()=>{
    const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([JSON.stringify({id:d.id,log:d.log})],{type:"application/json"}));
    a.download="审稿反馈.json";a.click();unsaved=false;setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  };
  if(!offline){
    let checking=false;
    async function check(){
      if(!d||busy||checking||document.hidden||q("panel").open)return;
      checking=true;
      try{
        const r=await fetch("/api/"+id+"/check",{headers:{Authorization:"Bearer "+pass},signal:AbortSignal.timeout?.(8000)});
        if(busy||q("panel").open)return;
        if(r.status===403){d=null;q("content").replaceChildren();q("log").replaceChildren();q("msg").textContent="链接已停用";return}
        if(r.ok&&(await r.json()).rev!==d.rev&&!q("panel").open)await sync();
      }catch{q("msg").textContent="暂时无法同步，请检查网络后刷新。"}
      finally{checking=false}
    }
    document.addEventListener("visibilitychange",check);setInterval(check,20000);
  }
  sync();
}
