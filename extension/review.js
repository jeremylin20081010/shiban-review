"use strict";
(()=>{
  document.body.insertAdjacentHTML("beforeend",`<dialog id="reviewDialog" aria-labelledby="reviewTitle">
    <h3 id="reviewTitle">微信送审<button class="icon" id="closeReview" aria-label="关闭">✕</button></h3>
    <div class="rvCard">
      <b id="reviewName"></b>
      <details id="rvConfig"><summary>设置审稿服务</summary>
        <p>已有站点可直接填地址和个人口令。<a href="manual.html#admin" target="_blank" rel="noopener">管理员授权</a> · <a href="deploy.html" target="_blank" rel="noopener">自建服务</a></p>
        <label>服务地址<input type="url" id="reviewUrl" placeholder="https://你的服务名.onrender.com" autocomplete="off"></label>
        <label>管理口令<input type="password" id="reviewKey" placeholder="填写个人口令或站点所有者口令" autocomplete="off"></label>
        <div class="rvActions"><button class="outline" id="checkReview">测试并记住</button><small>仅测试连接，不发送稿件</small></div>
      </details>
      <p id="rvHost"></p>
      <div id="rvShare" hidden><label>老师链接<input readonly id="reviewLink"></label></div>
      <div class="rvActions"><button class="primary" id="copyReview" hidden>复制链接</button><button class="primary" id="publishReview">生成审稿链接</button><button class="text" id="refreshReview">刷新意见</button></div>
      <p>生成或更新时上传本稿图文。持链接者可查看历史意见并修改副本，请只发给审核人。</p>
    </div>
    <p id="reviewState" role="status"></p>
    <details id="rvMore"><summary>链接管理与离线审阅</summary>
      <div class="rvActions"><button id="separateReview" class="text">另建审稿</button><button id="rotateReview" class="text" hidden>停用旧链接并换新</button><button id="liveReview" class="text" hidden></button></div>
      <div class="rvActions"><button id="offlineReview" class="outline">导出离线审稿网页</button><button class="text" id="importFeedback">导入反馈文件</button><input type="file" id="feedbackFile" accept=".json" hidden></div>
      <p>离线时将 HTML 发给老师用电脑浏览器打开，再导入老师下载的 JSON。原局域网服务地址可填 http://127.0.0.1:8787。</p>
    </details>
    <details id="rvVersions" class="rvCard" hidden><summary>历史版本与修改对比</summary>
      <p id="rvGuide"></p>
      <div class="rvActions"><select id="rvBefore" aria-label="原版本"></select><span>→</span><select id="rvAfter" aria-label="对照版本"></select></div>
      <div class="rvActions"><button id="rvCompare" class="outline">对比文字</button><button id="rvRestore" class="text">恢复左侧版本</button></div>
      <div id="rvDiff" role="status"></div>
    </details>
    <div id="rvLog"></div>
  </dialog>`);
  const dialog=$("reviewDialog"),url=$("reviewUrl"),key=$("reviewKey");
  const status=(s,bad=false)=>{$("reviewState").textContent=s;$("reviewState").classList.toggle("rvError",bad)};
  const names={edit:"直接改文",approve:"审核通过",comment:"批注",ai:"请 AI 拟改"};
  let current,locked=false,epoch=0;
  const versions=$("rvVersions"),diff=$("rvDiff"),before=$("rvBefore"),after=$("rvAfter");
  function clearHistory(){
    epoch++;versions.hidden=true;versions.open=false;diff.replaceChildren();before.replaceChildren();after.replaceChildren();
  }
  async function readHistory(compare){
    if(!current||!versions.open||locked)return;
    const serial=++epoch,data=current,base=service(),left=before.value,right=after.value;
    const valid=()=>serial===epoch&&current===data&&dialog.open&&doc.reviewId===data.id;
    const get=async path=>{
      const secret=key.value.trim()||await KeyStore.read(vault(base));
      if(!secret||!valid())throw Error("请先刷新意见。");
      const r=await fetch(base+"/api/"+data.id+"/history"+path,{redirect:"error",credentials:"omit",referrerPolicy:"no-referrer",
        signal:AbortSignal.timeout(60000),headers:{Authorization:"Bearer "+secret}});
      const result=await r.json();
      if(!r.ok||data.rev!==result.rev)throw Error("审稿已变更或权限失效，请刷新意见。");
      return result;
    };
    try{
      diff.textContent="正在读取…";
      if(compare){
        if(!left||!right||left===right)throw Error("请选择两个不同版本。");
        const [a,b]=await Promise.all([get("/"+left),get("/"+right)]);
        if(valid())ReviewVersions.draw(diff,a.item,b.item);
      }else{
        const list=await get("");if(!valid())return;
        before.replaceChildren();after.replaceChildren();diff.replaceChildren();
        $("rvGuide").textContent="保留当前版及最近 "+list.keep+" 个历史版。恢复会新建待复审版本，保留原链接，不会替换本机工程。";
        for(const v of list.items){
          const s="第 "+v.version+" 版 · "+ReviewVersions.stages[v.stage]+(v.restored?" · 源自 "+v.restored:"")+(v.published?" · "+new Date(v.published).toLocaleDateString():"");
          for(const select of [before,after])select.add(new Option(s,v.version));
        }
        before.selectedIndex=list.items.length>1?1:0;after.selectedIndex=0;
        $("rvCompare").disabled=list.items.length<2;
        if(list.items.length<2)diff.textContent="下次更新原链接后，这一版会自动进入历史。";
        updateRestore();
      }
    }catch(err){if(valid())diff.textContent=err instanceof TypeError?"暂时无法读取，请重试。":err.message}
  }
  function updateRestore(){
    $("rvRestore").disabled=!current||current.stage==="final"||!before.value||Number(before.value)>=current.version;
    $("rvRestore").textContent=before.value?"恢复第 "+before.value+" 版":"恢复左侧版本";
  }
  for(const el of [before,after])el.onchange=()=>{epoch++;diff.replaceChildren();updateRestore()};
  versions.ontoggle=()=>{if(versions.open)readHistory(false)};
  on("rvCompare",()=>readHistory(true));
  on("rvRestore",()=>request("restore",Number(before.value)));
  const service=()=>{
    let u;
    try{u=new URL(url.value.trim())}catch{throw Error("请填写完整的审稿服务地址")}
    if(u.username||u.password||u.search||u.hash||u.pathname!=="/"||
      !(u.protocol==="https:"||u.protocol==="http:"&&["localhost","127.0.0.1"].includes(u.hostname)))
      throw Error("请使用 HTTPS 根地址，或本机 http://127.0.0.1:8787");
    return u.origin;
  };
  const vault=base=>"shiban-review:"+base;
  function host(){
    try{
      const u=new URL(service());
      $("rvHost").textContent=(u.protocol==="http:"?"本机服务 · ":"跨网服务 · ")+u.host;
    }catch{$("rvHost").textContent=""}
  }
  function reset(){
    clearHistory();current=null;$("reviewLink").value="";host();
    $("rvShare").hidden=$("copyReview").hidden=$("rotateReview").hidden=$("liveReview").hidden=true;
    $("publishReview").hidden=false;$("publishReview").className="primary";
    $("rvLog").replaceChildren();
    $("publishReview").textContent=doc.reviewId?"更新原链接":"生成审稿链接";
    $("separateReview").hidden=$("refreshReview").hidden=!doc.reviewId;
    status(doc.reviewId?"已关联审稿。请刷新意见查看当前版本。":"生成链接后可一直更新这篇稿件。");
  }
  url.oninput=()=>{key.value="";reset();hint()};
  async function hint(){
    key.placeholder="填写个人口令或站点所有者口令，切勿填写模型密钥";
    const field=url.value;
    try{if(await KeyStore.has(vault(service()))&&url.value===field)key.placeholder="本机已记住，留空沿用"}catch{}
  }
  on("reviewBtn",()=>{
    if(!doc||locked)return;
    $("reviewName").textContent=title();key.value="";
    let known="";
    try{
      known=doc.reviewId&&localStorage.getItem("reviewBase."+doc.reviewId);
      url.value=known||localStorage.getItem("reviewBase")||"";
    }catch{url.value=""}
    $("rvConfig").open=!url.value;$("rvMore").open=false;reset();hint();show("reviewDialog");
    if(known)request();
  });
  on("closeReview",()=>dialog.close());
  dialog.addEventListener("close",()=>{key.value=""});
  const snapshot=()=>({title:title(),html:renderArticle(doc,theme(),true),
    text:doc.blocks.map(b=>["rule","image"].includes(b.type)?"":b.text||"")});
  function button(label,click,kind="text"){
    const b=document.createElement("button");b.className=kind;b.textContent=label;b.onclick=click;return b;
  }
  function find(i,s){
    if(!s)return -1;
    if(doc.blocks[i]?.text===s)return i;
    const a=doc.blocks.flatMap((b,j)=>b.text===s?[j]:[]);
    return a.length===1?a[0]:-1;
  }
  function draw(data,offline){
    clearHistory();
    const frozen=!offline&&data.stage==="final";
    versions.hidden=offline||!data.history;
    const log=$("rvLog");log.replaceChildren();
    if(!offline){
      current=data;$("rvShare").hidden=$("copyReview").hidden=$("rotateReview").hidden=false;$("rvConfig").open=false;
      $("publishReview").className="outline";
      $("reviewLink").value=data.link;
      $("liveReview").hidden=frozen||!data.configured;
      $("publishReview").hidden=frozen;
      $("liveReview").textContent=data.liveAI?"关闭老师即时拟改 · 剩 "+data.remaining+" 次":"允许老师即时调用服务端 AI";
      $("publishReview").textContent="更新原链接";$("separateReview").hidden=$("refreshReview").hidden=false;
    }
    const count=data.log.filter(e=>e.version===data.version&&!e.done&&e.action!=="approve").length;
    const prefix=offline?"离线反馈":"在线第 "+data.version+" 版";
    const state=ReviewVersions.stages[data.stage]||(data.log.at(-1)?.action==="approve"&&data.log.at(-1).version===data.version?"已通过":"");
    status([prefix,state,"本版 "+count+" 条待处理","共 "+data.log.length+" 条记录"].filter(Boolean).join(" · "));
    const chain=new Map();
    data.log.forEach((e,k)=>{
      const card=document.createElement("section");card.className="rvCard";
      const heading=document.createElement("b"),detail=document.createElement("p"),actions=document.createElement("div");actions.className="rvActions";
      heading.textContent="第 "+e.version+" 版 · "+(e.i<0?"全文":"第 "+(e.i+1)+" 项")+" · "+names[e.action]+(e.done?" · 已处理":"")+(e.when?" · "+new Date(e.when).toLocaleString("zh-CN"):"");
      detail.textContent=(e.old?"原文　"+e.old+"\n":"")+(e.action==="edit"?"改为　":"")+e.value;
      card.append(heading,detail,actions);
      const position=e.old?find(e.i,e.old):e.i>=0&&doc.blocks[e.i]?.type==="image"?e.i:-1;
      if(position>=0)actions.append(button("查看位置",()=>{
        dialog.close();$("article").querySelector('[data-index="'+position+'"]')?.scrollIntoView({block:"center"});edit(position);
      }));
      // A reviewer may rewrite the same paragraph several times before the author reads it.
      const id=e.version+"."+e.i,previous=chain.get(id);
      const originals=previous?.last===e.old?[e.old,...previous.originals]:[e.old];
      if(e.action==="edit")chain.set(id,{last:e.value,originals});
      function adopt(value){
        if(!value.trim())return status("改文为空。",true);
        const i=originals.map(s=>find(e.i,s)).find(i=>i>=0);
        if(i===undefined)return status("本稿原文已变化，未自动覆盖。请对照意见手动核对。",true);
        const blocks=doc.blocks.slice();blocks[i]={...blocks[i],text:value.trim()};
        change({...doc,blocks});$("reviewName").textContent=title();
        draw(data,offline);status("已采纳到本稿，可撤销。"+(offline?"如需再次审核请重新导出网页。":"需点击「更新原链接」才会同步给老师。"));
      }
      if(e.action==="edit"&&e.old)actions.append(button("采纳到本稿",()=>adopt(e.value),"outline rvAdopt"));
      if(e.action==="ai"&&e.old){
        const ai=button("发送此段与意见给我的 API 拟改",async()=>{
          if(!confirm("仅发送这段原文与这条意见到设置中的模型接口。继续？"))return;
          ai.disabled=true;const note=document.createElement("p");note.textContent="正在拟改…";card.append(note);
          try{
            const result=await API.revise(e.old,e.value);
            const box=document.createElement("textarea");box.rows=5;box.value=result;
            note.textContent="AI 建议，核对事实后可编辑并采纳";
            card.append(box,button("采纳拟改",()=>adopt(box.value),"outline rvAdopt"));
          }catch(err){note.textContent="未完成拟改。"+err.message;ai.disabled=false}
        },"outline rvAI");actions.append(ai);
      }
      if(!frozen&&!offline&&e.action!=="approve")actions.append(button(e.done?"重新打开":"标为已处理",()=>request("resolve",k)));
      log.prepend(card);
    });
  }
  async function request(action,index){
    if(locked)return;
    const source=doc,testing=action==="test",create=!testing&&(action==="separate"||!doc.reviewId);
    if(action==="separate"&&!confirm("为本稿另建链接？原链接保留，建议先另存原工程以便管理。"))return;
    if(action==="rotate"&&!confirm("旧链接将失效，刷新后需使用新链接。继续？"))return;
    if(action==="liveAI"&&!current.liveAI&&!confirm("允许持本稿链接的人将选中段落与意见发给审稿服务配置的模型？可能产生费用。本版还可使用 "+current.remaining+" 次，更新版本后次数重置，授权延续至手动关闭或换链接。"))return;
    if(action==="restore"){
      if(create||!current||current.stage==="final"||index<1||index>=current.version)return;
      if(!confirm("将第 "+index+" 版的图文及当时已保存的改文恢复为第 "+(current.version+1)+" 版？老师需重新审核。原链接保留，本机工程保持不变。"))return;
    }
    if(action==="publish"&&!create){
      if(!current)return status("请先刷新意见，确认老师的最新修改。",true);
      if(!confirm("将用本稿覆盖《"+current.title+"》的审稿副本，未采纳的改文只保留在记录中。确定更新第 "+(current.version+1)+" 版？"))return;
    }
    locked=true;url.disabled=key.disabled=$("publishReview").disabled=$("checkReview").disabled=true;
    const input=key.value.trim(),rev=current?.rev;
    status("正在连接审稿服务，免费服务唤醒可能需要约一分钟…");
    try{
      const base=service();
      if(ext){
        const grant={origins:[new URL(base).protocol+"//"+new URL(base).hostname+"/*"]};
        if(!await chrome.permissions.contains(grant)&&!await chrome.permissions.request(grant))throw Error("请点「测试并记住」并允许访问该服务。");
      }
      const secret=input||await KeyStore.read(vault(base));
      if(!secret||secret.length<24){$("rvConfig").open=true;throw Error("请填写审稿服务的管理口令，至少 24 位。")}
      if(doc!==source)throw Error("本稿已切换，请重新打开送审。");
      let body;
      if(action&&!testing){
        if(create||action==="publish"){
          const photos=await ReviewVersions.photos(source.blocks);
          if(doc!==source)throw Error("本稿已变化，请重新送审。");
          body=JSON.stringify({action:"publish",rev,photos,...snapshot()});
        }else body=JSON.stringify(action==="restore"?{action,rev,version:index}:{action,rev,index});
      }
      const r=await fetch(base+"/api/"+(testing?"status":create?"new":doc.reviewId),{method:body?"POST":"GET",redirect:"error",credentials:"omit",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(115000),
        headers:{Authorization:"Bearer "+secret,"Content-Type":"application/json"},body});
      const result=await r.json();
      if(!r.ok){if(r.status===403)$("rvConfig").open=true;throw Error(result.error||"审稿请求失败")}
      if(testing){
        if(result.service!=="shiban")throw Error("服务地址不正确，请填写你的审稿服务根地址。");
        if(input)await KeyStore.remember(vault(base),input);
        localStorage.setItem("reviewBase",base);key.value="";hint();$("rvConfig").open=false;host();
        return status(result.storage==="postgres"?"已连接云端数据库，设置已保存。本次未发送稿件。":"已连接文件存储服务，设置已保存。本次未发送稿件。");
      }
      if(!/^[a-f0-9]{32}$/.test(result.id)||!Array.isArray(result.log)||typeof result.link!=="string"||!/^https?:\/\//.test(result.link))throw Error("请检查审稿服务的返回格式");
      if(doc!==source)throw Error("稿件已切换，请返回原稿刷新意见。");
      if(create){
        // Undoing a text edit in this draft should keep its review link.
        for(const entry of [...historyBack,...historyNext]){
          if(doc.offlineId&&entry.doc.offlineId===doc.offlineId&&entry.doc.reviewId===doc.reviewId)
            entry.doc={...entry.doc,reviewId:result.id};
        }
        doc={...doc,reviewId:result.id};save();
      }
      draw(result,false);
      if(action==="restore")status("已恢复为在线第 "+result.version+" 版 · 待复审。本机工程未改动，请勿直接覆盖线上版本。");
      try{localStorage.setItem("reviewBase",base);localStorage.setItem("reviewBase."+result.id,base);if(input)await KeyStore.remember(vault(base),input);key.value="";hint()}
      catch{status("已连接，管理口令未保存，请检查本机存储。",true)}
    }catch(err){if(!current)$("rvConfig").open=true;status(err.name==="TypeError"?"无法连接。请检查服务是否启动、地址和网络权限。":err.name==="SyntaxError"?"服务尚未就绪。请先用浏览器打开服务地址，再重试。":err.message,true)}
    finally{locked=false;url.disabled=key.disabled=$("publishReview").disabled=$("checkReview").disabled=false}
  }
  on("checkReview",()=>request("test"));
  on("publishReview",()=>request("publish"));on("separateReview",()=>request("separate"));
  on("refreshReview",()=>request());on("rotateReview",()=>request("rotate"));
  on("liveReview",()=>request("liveAI"));
  on("copyReview",async()=>{
    try{await navigator.clipboard.writeText($("reviewLink").value);status("已复制老师链接，请仅发给审核人。")}
    catch{$("reviewLink").select();status("已选中链接，请按 Ctrl+C 复制。")}
  });
  on("offlineReview",()=>{
    if(!doc.offlineId)doc={...doc,offlineId:newDraftId()};
    save();
    const data={id:doc.offlineId,version:1,log:[],...snapshot()};
    const html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';img-src data:;script-src 'unsafe-inline';base-uri 'none';form-action 'none'"><title>拾版 · 离线审阅</title><body><script>(${startReader.toString()})(${JSON.stringify(data).replace(/</g,"\\u003c")})</script></body></html>`;
    download(new Blob([html],{type:"text/html;charset=utf-8"}),title()+"-离线审稿.html");
    status("已导出离线网页。请保留本工程，供导入反馈时匹配。");
  });
  on("importFeedback",()=>$("feedbackFile").click());
  $("feedbackFile").onchange=async event=>{
    const file=event.target.files[0];event.target.value="";if(!file)return;
    try{
      if(file.size>12000000)throw Error("反馈文件过大。");
      const data=JSON.parse(await file.text());
      if(!doc.offlineId||doc.offlineId!==data.id)throw Error("这份反馈属于其他稿件，请打开送审时的工程。");
      if(!Array.isArray(data.log)||data.log.length>1500||!data.log.every(e=>e&&Object.hasOwn(names,e.action)&&e.version===1&&Number.isInteger(e.i)&&e.i>=-1&&typeof e.old==="string"&&typeof e.value==="string"&&e.value.length<=12000))throw Error("反馈格式无效。");
      draw({...data,version:1},true);
    }catch(e){status(e.name==="SyntaxError"?"请选择老师下载的反馈 JSON 文件。":e.message,true)}
  };
})();
