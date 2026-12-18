"use strict";
(()=>{
  const $=id=>document.getElementById(id);
  const node=(tag,text,cls)=>{
    const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;
  };
  const scopeName=s=>s==="all"?"全部稿件":"仅自己的";
  let timer,epoch=0,person,after="",pending="",noticeTimer;
  function notify(message,error=false){
    clearTimeout(noticeTimer);
    $("message").hidden=false;$("message").className=error?"error":"";
    $("message").textContent=message;
    noticeTimer=setTimeout(()=>{$("message").hidden=true},8000);
  }
  function mask(){
    epoch++;clearTimeout(timer);$("secret").textContent="";$("reveal").hidden=true;
    pending="";$("retry").hidden=true;
  }
  function reset(){
    mask();$("desk").hidden=$("logout").hidden=$("team").hidden=$("owner").hidden=$("personal").hidden=true;
    $("members").replaceChildren();$("drafts").replaceChildren();$("account").textContent="";
    $("gate").hidden=false;$("login").disabled=false;
  }
  window.addEventListener("blur",mask);
  window.addEventListener("pagehide",reset);
  window.addEventListener("pageshow",e=>{if(e.persisted)location.reload()});
  document.addEventListener("visibilitychange",()=>{if(document.hidden)mask()});
  async function api(action,data={}){
    const response=await fetch("/admin/api",{method:"POST",credentials:"same-origin",cache:"no-store",redirect:"error",
      headers:{"Content-Type":"application/json","X-Shiban":"dashboard"},body:JSON.stringify({action,...data})});
    const result=await response.json();
    if(response.status===401)reset();
    if(!response.ok)throw Error(result.error||"操作未完成，请重试。");
    return result;
  }
  function on(target,fn){
    const button=typeof target==="string"?$(target):target;
    button.onclick=async()=>{
      button.disabled=true;
      try{await fn()}catch(err){notify(err instanceof TypeError?"连接失败，请刷新后再试。":err.message,true)}
      finally{button.disabled=false}
    };
  }
  function action(label,fn,cls){
    const b=node("button",label,cls);on(b,fn);return b;
  }
  async function copy(value){
    if(!value)throw Error("已隐藏，请重新确认身份。");
    try{await navigator.clipboard.writeText(value)}
    catch{throw Error("浏览器未允许复制，请检查剪贴板权限后重试。")}
    notify("已复制。请勿把含口令的剪贴板内容发给他人。");
  }
  for(const id of ["login","verify"])on(id,async()=>{mask();location.assign((await api(id)).url)});
  on("logout",async()=>{reset();await api("logout");location.replace("/admin/")});
  on("refresh",()=>location.reload());
  on("show",async()=>{
    mask();const current=epoch;
    $("show").hidden=true;$("verify").hidden=false;
    const {value}=await api("reveal");
    if(epoch!==current||document.hidden||!document.hasFocus())return;
    $("secret").textContent=value;$("reveal").hidden=false;
    timer=setTimeout(mask,20000);
  });
  on("hide",mask);
  on("copy",async()=>{await copy($("secret").textContent);mask()});
  on("token",async()=>{
    if(!confirm("生成新个人口令后，旧个人口令将失效。确认继续？"))return;
    mask();const current=epoch;
    const {value}=await api("token");
    if(epoch!==current||document.hidden)return;
    pending=value;$("retry").hidden=false;timer=setTimeout(mask,60000);
    await copy(value);mask();
  });
  on("retry",async()=>{await copy(pending);mask()});
  function entry(title,detail,...buttons){
    const row=node("div","","row entry"),info=node("div"),buttonsBox=node("div","","actions");
    info.append(node("b",title),node("p",detail));buttonsBox.append(...buttons);row.append(info,buttonsBox);
    return row;
  }
  function clearLookup(){person=null;$("found").hidden=true;$("scope").value="own"}
  $("loginName").oninput=clearLookup;
  on("lookup",async()=>{
    clearLookup();const login=$("loginName").value.trim().replace(/^@/,"");
    const found=await api("lookup",{login});
    if(login!==$("loginName").value.trim().replace(/^@/,""))return;
    person=found;$("found").hidden=false;
    $("profile").href="https://github.com/"+encodeURIComponent(person.login);
    $("profile").textContent="@"+person.login+" · ID "+person.id+" ↗";
  });
  on("grant",async()=>{
    if(!person)return;
    const scope=$("scope").value;
    if(!confirm("确认授权 @"+person.login+" 管理「"+scopeName(scope)+"」？"))return;
    await api("grant",{...person,scope});clearLookup();$("loginName").value="";
    await members();notify("已授权。对方可以用 GitHub 登录这个管理台。");
  });
  async function members(){
    const {items}=await api("members");
    $("members").replaceChildren();
    if(!items.length)$("members").append(node("p","尚未授权其他管理员。","fine"));
    for(const {id,login,scope} of items){
      const select=$("scope").cloneNode(true);select.removeAttribute("id");select.value=scope;
      select.setAttribute("aria-label",login+" 的管理范围");
      const save=action("保存",async()=>{
        if(select.value===scope)return notify("管理范围没有变化。");
        if(!confirm("将 @"+login+" 的范围改为「"+scopeName(select.value)+"」？"))return;
        await api("scope",{id,scope:select.value});await members();notify("已更新管理范围。");
      });
      const revoke=action("撤权",async()=>{
        if(!confirm("撤回 @"+login+" 的登录权限并停用其个人插件口令？已发的审稿链接仍然有效。"))return;
        await api("revoke",{id});await members();notify("授权已撤回。");
      },"danger");
      $("members").append(entry("@"+login,"ID "+id+" · "+scopeName(scope),select,save,revoke));
    }
  }
  const stages={pending:"待审核",editing:"修改中",review:"待复审",approved:"已通过",final:"已定稿"};
  let isOwner=false;
  async function drafts(){
    const {items,more}=await api("drafts",{after});
    if(!after)$("drafts").replaceChildren();
    if(!items.length&&!after)$("drafts").append(node("p","当前管理范围内还没有稿件。","fine"));
    for(const {id,rev,author,version,title,stage} of items){
      const link=action("复制审稿链接",async()=>{
        await copy((await api("link",{id,rev})).link);notify("审稿链接已复制，只发给审核人。");
      });
      const rotate=action("停用并换新",async()=>{
        if(!confirm("停用这篇稿件之前的审稿链接，并关闭在线拟改？"))return;
        await api("rotate",{id,rev});after="";await drafts();notify("已停用旧链接，请复制新链接。");
      });
      const controls=[link,rotate];
      if(isOwner&&["approved","final"].includes(stage)){
        const lock=stage==="approved";
        controls.unshift(action(lock?"锁定定稿":"解锁改稿",async()=>{
          if(!confirm((lock?"锁定后仍可阅读，但不能修改、批注或覆盖。":"解锁后允许再次修改。")+"确认操作《"+title+"》第 "+version+" 版？"))return;
          await api(lock?"finalize":"unlock",{id,rev});
          after="";await drafts();notify(lock?"已锁定定稿。":"已解锁，可继续改稿。");
        },lock?"primary":""));
      }
      $("drafts").append(entry(title||"未命名稿件",(stages[stage]||"待审核")+" · 第 "+version+" 版 · "+(!author||author==="root"?"所有者":"账号 ID "+author),...controls));
      after=id;
    }
    $("more").hidden=!more;
  }
  on("more",drafts);
  async function boot(){
    const status=location.hash;history.replaceState(null,"","/admin/");
    const {ready,user}=await api("me");
    $("intro").textContent=ready?"仅限站点所有者和已授权的 GitHub 账号。":"本站尚未启用 GitHub 登录。请站点所有者完成服务端配置。";
    if(!ready)return;
    $("login").disabled=false;
    if(status==="#denied")notify("账号尚未获授权，请让所有者添加你的 GitHub 用户名。",true);
    if(status==="#failed")notify("验证未完成，请确认 GitHub 账号后重试。",true);
    if(!user)return;
    $("gate").hidden=true;$("desk").hidden=$("logout").hidden=false;
    isOwner=user.owner;$("locking").hidden=!isOwner;
    $("role").textContent=user.owner?"站点所有者":"受邀管理员";
    $("account").textContent="@"+user.login;$("range").textContent=scopeName(user.scope);
    $("owner").hidden=$("team").hidden=!user.owner;$("personal").hidden=user.owner;
    $("verify").hidden=!!user.unlocked;$("show").hidden=!user.unlocked;
    if(user.unlocked)notify("验证通过。请在 60 秒内点「显示 20 秒」。");
    await Promise.all([drafts(),user.owner?members():null]);
  }
  boot().catch(()=>{notify("加载失败，请刷新重试。",true);$("intro").textContent="暂时无法读取管理台。"});
})();
