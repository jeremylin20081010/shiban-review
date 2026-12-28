"use strict";
function startReader(local){
  const offline=!!local,[id,pass]=location.hash.slice(1).split(".");
  const q=s=>document.getElementById(s);
  const style=document.createElement("style");
  style.textContent="*{box-sizing:border-box}body{margin:0;background:#f5f5fa;color:#232139;font:15px/1.65 system-ui,sans-serif}main,header,footer{max-width:560px;margin:auto;background:white;padding:16px}header{position:sticky;top:0;z-index:10;border-bottom:1px solid #eee;font-size:13px}b{color:#5a46bd}article{overflow-wrap:anywhere}article p{margin:0}button{border:0;border-radius:9px;padding:10px 13px;margin:3px;color:#503da5;background:#f0edff;font:inherit;cursor:pointer}button.primary{background:#5b43c6;color:white}dialog{border:0;border-radius:18px;width:min(94%,460px);padding:20px;color:inherit}dialog::backdrop{background:#1c173660}textarea{width:100%;font:inherit;padding:10px;border:1px solid #ccc;border-radius:10px}#original{max-height:22vh;overflow:auto}#log p{padding:12px;background:#f6f5fb;white-space:pre-wrap;overflow-wrap:anywhere}#msg,#err{color:#925014}footer{border-top:1px solid #eee;padding-bottom:60px}";
  style.textContent+="main{padding:12px 0;max-width:560px}article{width:100%;min-width:0;text-size-adjust:100%;-webkit-text-size-adjust:100%}article img{max-width:100%}header{padding:9px 12px}dialog{max-height:90dvh;overflow:auto}textarea{font-size:16px}";
  style.textContent+="[hidden]{display:none!important}#resume{color:#69490a;background:#fff2d2}#autosave{font-size:12px;color:#417065}#log del,#log ins{display:block;text-decoration:none;padding:5px 8px;border-radius:5px}#log del{background:#ffebea;color:#90332a}#log ins{background:#ddf5ed;color:#11654d}#ver{font-weight:600}";
  style.textContent+=`
    header{padding:8px 14px 10px}
    #bar,#modes,#actions{display:flex;align-items:center;gap:8px}
    #bar{min-height:40px}
    #bar b{white-space:nowrap}
    #ver{color:#66617a;font-weight:500}
    header button{margin:0;min-height:40px;padding:6px 10px}
    #refresh{margin-left:auto;white-space:nowrap;background:transparent}
    #modes{padding:3px;gap:3px;background:#f2f1f8;border-radius:12px}
    #modes button{flex:1;background:transparent;color:#655f78;font-size:14px;font-weight:600}
    #modes [aria-pressed=true]{background:white;color:#523db1;box-shadow:0 1px 4px #2d245721}
    #modes #modify[aria-pressed=true]{background:#5b43c6;color:white}
    #actions{margin-top:8px;flex-wrap:wrap;gap:6px}
    #actions button{flex:1 0 auto}
    #msg:not(:empty),#draftNote{margin-top:6px}
    #draftNote{color:#755717}
    #msg{font-size:13px}
    button:disabled{opacity:.55;cursor:default}
    #content [data-index]{scroll-margin-top:210px}
    #content.editing [data-index]{cursor:pointer;outline-offset:2px}
    #content.editing [data-index]:focus-visible,button:focus-visible{outline:2px solid #6852cc}
    @media (hover:hover){#content.editing [data-index]:hover{outline:2px dashed #9382df}}
    @media (max-height:440px){header{position:static}}
  `;
  document.head.append(style);
  document.body.innerHTML=`
    <header>
      <div id="bar">
        <b>拾版 · 审稿</b><span id="ver"></span><button id="refresh">刷新</button>
      </div>
      <div id="modes" role="group" aria-label="审阅模式" hidden>
        <button id="read" aria-pressed="true">阅读模式</button>
        <button id="modify" aria-pressed="false">修改模式</button>
      </div>
      <div id="actions" hidden>
        <button id="resume" hidden>继续草稿</button>
        <button id="global">全文意见</button>
        <button id="approve" class="primary">审核通过</button>
      </div>
      <div id="draftNote" hidden>有未提交的草稿，切到修改模式可继续。</div>
      <div id="msg" role="status">正在读取…</div>
    </header>
    <main><article id="content"></article></main>
    <footer>
      <b>修改记录</b><div id="log"></div>
      <button id="out" class="primary" hidden>下载反馈文件</button>
      <details id="lockedDraft" hidden>
        <summary>查看暂存草稿</summary>
        <p style="white-space:pre-wrap;overflow-wrap:anywhere" id="draftText"></p>
      </details>
    </footer>
    <dialog id="panel" aria-labelledby="label">
      <b id="label"></b><p id="original"></p>
      <textarea id="value" aria-labelledby="label" rows="5" maxlength="12000" placeholder="写下修改意见，或直接修改原文"></textarea>
      <div id="autosave" role="status"></div><div id="err" role="alert"></div>
      <button id="discard" hidden>丢弃草稿</button><button id="comment">批注</button>
      <button id="ai">请 AI 拟改</button><button id="edit">载入原文修改</button>
      <button class="primary" id="apply">保存改文</button><button id="close">取消</button>
      <p></p>
    </dialog>`;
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
  const stages={pending:"待审核",editing:"修改中",review:"待复审",approved:"已通过",final:"已定稿"};
  // Store just the unsent input in this tab. Never persist the link, pass or a full article.
  const cacheKey="shiban.feedback.v1."+(offline?local.id:id);
  let cache=null,blocked=false;
  let editing=false;
  function canEdit(){
    return editing&&!!d&&d.stage!=="final";
  }
  function showCache(){
    q("resume").hidden=!canEdit()||!cache;
    q("discard").hidden=!cache;
    q("draftNote").hidden=!cache||!d||editing||d.stage==="final";
    const locked=cache&&d?.stage==="final";
    q("lockedDraft").hidden=!locked;
    q("draftText").textContent=locked?cache.value:"";
  }
  function setMode(modify){
    const available=!!d&&d.stage!=="final";
    editing=available&&modify;
    q("modes").hidden=!available;
    q("read").setAttribute("aria-pressed",String(!editing));
    q("modify").setAttribute("aria-pressed",String(editing));
    q("actions").hidden=!editing;
    q("content").classList.toggle("editing",editing);
    // Reuse the rendered article, including decoded images and scroll position.
    for(const item of q("content").querySelectorAll("[data-index]")){
      if(editing){
        item.tabIndex=0;
        item.setAttribute("role","button");
      }else{
        item.removeAttribute("tabindex");
        item.removeAttribute("role");
      }
    }
    for(const button of q("log").querySelectorAll("button"))button.hidden=!editing;
    showCache();
  }
  function switchMode(modify){
    if(!d||busy||q("panel").open||d.stage==="final"||editing===modify)return;
    setMode(modify);
    q("msg").textContent=editing?"点文字或照片添加意见。":"";
  }
  q("read").onclick=()=>switchMode(false);
  q("modify").onclick=()=>switchMode(true);
  function stash(clear=false){
    cache=clear||!q("value").value?null:{i,version:d.version,rev:d.rev,value:q("value").value,editing:!q("apply").hidden,when:Date.now()};
    showCache();
    try{
      if(cache)sessionStorage.setItem(cacheKey,JSON.stringify(cache));
      else sessionStorage.removeItem(cacheKey);
      q("autosave").textContent=cache?"已暂存到此标签页 · 尚未提交":"";
    }catch{q("autosave").textContent=cache?"仅在当前页面暂存，请勿刷新。":""}
  }
  try{
    const s=JSON.parse(sessionStorage.getItem(cacheKey));
    if(s&&typeof s.value==="string"&&Number.isInteger(s.i)&&Date.now()-s.when<86400000)cache=s;
    else if(s)sessionStorage.removeItem(cacheKey);
  }catch{}
  q("value").oninput=()=>{if(canEdit()&&q("panel").open&&!blocked)stash()};
  q("discard").onclick=()=>{if(canEdit()&&q("panel").open&&confirm("丢弃本标签页未提交的输入？")){stash(true);q("panel").close()}};
  q("resume").onclick=()=>{if(cache)open(cache.i,true)};
  if(offline)window.addEventListener("beforeunload",e=>{
    if(unsaved){e.preventDefault();e.returnValue=true}
  });
  else window.addEventListener("hashchange",()=>location.reload());
  q("content").onkeydown=e=>{
    if(!canEdit()||!e.target.matches("[data-index]"))return;
    if(e.key==="Enter"||e.key===" "){
      e.preventDefault();
      if(!e.repeat)open(+e.target.dataset.index);
    }
  };
  function draw(){
    document.title=d.title+" · 审阅";
    const frozen=d.stage==="final";
    q("ver").textContent=(offline?"离线 · ":"")+"第 "+d.version+" 版 · "+(stages[d.stage]||"待审核");
    q("approve").disabled=d.stage==="approved";
    q("msg").textContent=offline?"审阅完成后，请在文末下载反馈文件发回作者。":"";
    if(frozen)q("msg").textContent="作者已锁定此版，仅供阅读。";
    else if(d.restored)q("msg").textContent="从第 "+d.restored+" 版恢复，请重新核对。";
    const t=document.createElement("template");t.innerHTML=d.html;
    for(const n of t.content.querySelectorAll("*")){
      if(!/^(SECTION|P|SPAN|IMG|BR|STRONG|EM|B)$/.test(n.tagName)){n.remove();continue}
      for(const a of [...n.attributes]){
        if(["style","data-index","alt","width","height","aria-hidden"].includes(a.name))continue;
        if(n.tagName==="IMG"&&a.name==="src"&&/^data:image\//.test(a.value))continue;
        n.removeAttribute(a.name);
      }
    }
    q("content").replaceChildren(t.content);
    q("log").replaceChildren();
    for(const j of d.overlay||[]){
      const n=q("content").querySelector('[data-index="'+Number(j)+'"]');
      if(n&&typeof d.text[j]==="string"){n.textContent=d.text[j];n.style.whiteSpace="pre-wrap"}
    }
    for(const entry of d.log){
      if(entry.version===d.version&&entry.action==="edit"){
        const n=q("content").querySelector('[data-index="'+Number(entry.i)+'"]');
        if(n){n.textContent=entry.value;n.style.whiteSpace="pre-wrap"}
      }
      const p=document.createElement("p");
      p.textContent="第 "+entry.version+" 版 · "+(entry.i<0?"全文":"第 "+(entry.i+1)+" 项")+" · "+names[entry.action]+(entry.done?" · 已处理":"")+(entry.when?" · "+new Date(entry.when).toLocaleString("zh-CN"):"")+"\n";
      if(entry.action==="edit"){
        for(const [tag,label,text] of [["del","原文",entry.old],["ins","改后",entry.value]]){
          const line=document.createElement(tag);line.textContent=label+"　"+text;p.append(line);
        }
      }else p.append(document.createTextNode(entry.value));
      if(!frozen&&entry.action==="edit"&&entry.version===d.version&&d.text[entry.i]===entry.value){
        const btn=document.createElement("button");btn.textContent="还原这处";
        btn.onclick=()=>{
          if(!canEdit()||busy||!confirm("确认将这处文字还原为修改前的内容？"))return;
          i=entry.i;
          sync("edit",entry.old);
        };
        p.append(btn);
      }
      q("log").prepend(p);
    }
    setMode(editing);
  }
  async function sync(action,value){
    if(busy||action&&(!canEdit()||q("panel").open&&blocked))return;
    busy=true;q("value").readOnly=true;
    for(const k of ["close","edit","discard"])q(k).disabled=true;
    try{
      if(offline){
        d=local;
        if(action){
          unsaved=true;
          d.log.push({i,old:d.text[i]||"",action,value,version:d.version,when:Date.now()});
          if(action==="edit")d.text[i]=value;
          d.stage=action==="approve"?"approved":"editing";
        }
      }else{
        if(!/^[a-f0-9]{32}$/.test(id)||!/^[a-f0-9]{48}$/.test(pass))throw Error("请打开作者发来的完整审稿链接。");
        const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),115000);
        const r=await fetch("/api/"+id,{method:action?"POST":"GET",headers:{"Authorization":"Bearer "+pass,"Content-Type":"application/json"},body:action?JSON.stringify({action,i,value,rev:d.rev}):undefined,signal:controller.signal}).finally(()=>clearTimeout(timeout));
        const data=await r.json();if(!r.ok)throw Error(data.error);
        if(action==="suggest"){
          d.remaining=data.remaining;q("value").value=data.suggestion; q("apply").hidden=false;stash();
          q("apply").hidden=false;suggest.hidden=true;
          q("err").textContent="请核对拟改内容，确认后点「保存改文」。";return;
        }
        // A newly published version always opens for reading.
        if(d?.version!==data.version||(!action&&data.stage==="approved"))editing=false;
        d={...data,html:data.html??d.html};
      }
      if(action&&q("panel").open)stash(true);
      if(action==="approve")editing=false;
      q("panel").close();
      draw();
      if(action)q("msg").textContent=offline?"已记录。请在文末下载反馈文件。":"已保存 · "+names[action];
    }catch(e){q("msg").textContent=q("err").textContent=["TypeError","AbortError","SyntaxError"].includes(e.name)?"连接暂未完成，请稍后点刷新。若有改文，请先复制保存。":e.message}
    finally{busy=false;suggest.disabled=false;q("value").readOnly=blocked;
      for(const k of ["close","edit","discard"])q(k).disabled=false;
    }
  }
  q("panel").oncancel=e=>{if(busy)e.preventDefault()};
  function open(j,resume=false){
    if(!canEdit()||busy||q("panel").open)return;
    if(!resume&&cache){
      if(cache.i===j)resume=true;
      else if(confirm("当前还有未提交的输入。要先丢弃这份草稿吗？"))stash(true);
      else return;
    }
    i=j;blocked=false;q("value").readOnly=false;q("comment").hidden=false;
    q("autosave").textContent="";
    q("label").textContent=j<0?"全文意见":"第 "+(j+1)+" 项";
    q("original").textContent=d.text[i]||"";
    q("value").value=q("err").textContent="";
    q("apply").hidden=true;q("ai").hidden=q("edit").hidden=!d.text[i];
    suggest.hidden=!d.liveAI||!d.remaining||!d.text[i];suggest.textContent="立即拟改 · 余 "+d.remaining+" 次";
    q("ai").textContent="请作者用 AI 拟改";
    help.textContent="保存改文会更新审稿副本。"+(suggest.hidden?"":"立即拟改会将本段与意见发给作者授权的模型，核对后再保存。")+"请勿填写敏感信息。";
    if(resume&&cache){
      q("value").value=cache.value;q("apply").hidden=!cache.editing;
      blocked=d.stage==="final"||cache.version!==d.version||cache.rev!==d.rev;
      q("autosave").textContent=blocked?"稿件已更新，草稿仅供复制。请核对新版后重新填写。":"已恢复本标签页未提交的输入。";
      if(blocked){
        q("value").readOnly=true;
        for(const k of ["comment","edit","apply","ai","suggest"])q(k).hidden=true;
      }
    }
    showCache();q("panel").showModal();
  }
  q("content").onclick=e=>{
    if(!canEdit()||busy)return;
    const selection=window.getSelection();
    if(selection&&!selection.isCollapsed&&q("content").contains(selection.anchorNode))return;
    const n=e.target.closest("[data-index]");
    if(n)open(+n.dataset.index);
  };
  q("global").onclick=()=>open(-1);
  q("refresh").hidden=offline;
  q("refresh").onclick=()=>{
    if(busy||q("panel").open)return;
    setMode(false);
    sync();
  };
  q("approve").onclick=()=>{
    if(!canEdit()||busy||d.stage==="approved")return;
    if(cache){
      q("msg").textContent="请先处理未提交的草稿。";
      return;
    }
    if(confirm("确认当前版本审核通过？")){
      i=-1;
      sync("approve","审核通过");
    }
  };
  q("close").onclick=()=>q("panel").close();
  function canSubmit(){
    return canEdit()&&q("panel").open&&!busy&&!blocked;
  }
  q("edit").onclick=()=>{
    if(!canSubmit()||!d.text[i])return;
    q("value").value=d.text[i];
    q("apply").hidden=false;
    stash();
    q("value").focus();
  };
  suggest.onclick=()=>{
    if(!canSubmit()||suggest.hidden)return;
    const s=q("value").value.trim();
    if(!s||s.length>1000){q("err").textContent="请填写 1 至 1000 字的修改要求。";return}
    if(!confirm("将本段文字与要求发给作者授权的模型，消耗一次拟改额度。继续？"))return;
    suggest.disabled=true;q("err").textContent="正在拟改…";sync("suggest",s);
  };
  for(const key of ["apply","comment","ai"])q(key).onclick=()=>{
    if(!canSubmit()||q(key).hidden)return;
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
        if(r.status===403){
          d=null;
          q("content").replaceChildren();
          q("log").replaceChildren();
          q("ver").textContent="";
          setMode(false);
          q("msg").textContent="链接已停用";
          return;
        }
        if(r.ok&&(await r.json()).rev!==d.rev&&!q("panel").open)await sync();
      }catch{q("msg").textContent="暂时无法同步，请检查网络后刷新。"}
      finally{checking=false}
    }
    document.addEventListener("visibilitychange",check);setInterval(check,20000);
  }
  sync();
}
