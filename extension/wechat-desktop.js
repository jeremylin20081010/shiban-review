"use strict";
// Optional, one request per native process. No content script or web page
// receives a native port. Never switch to a web provider on failure.
const WxDesktop=(()=>{
  const host="com.shiban.wechat_search";
  // Only replace a query written by this open panel, on the same UIA element.
  let last=null;
  const forget=()=>{last=null};
  const errors={
    closed:"WX-20 · 未找到独立搜一搜窗口。请保持窗口未最小化，再切回拾版。",
    document:"WX-21 · 发现微信窗口，但它没有提供可识别的搜索页面。请等待页面加载后再试。",
    documents:"WX-22 · 同一窗口有多个可见页面，无法安全确定搜索范围。",
    framework:"WX-23 · 此微信版本的页面控件类型暂不支持。",
    identity:"WX-24 · 未能确认这是独立的搜一搜页面。不会在普通微信窗口里输入。",
    field:"WX-25 · 已识别页面，但没有找到可见搜索框。请确认页面已加载。",
    fields:"WX-26 · 检测到多个可见输入框，无法确认哪一个用于搜一搜。",
    field_type:"WX-27 · 不能确认输入框用途，已停止。不会使用消息输入框。",
    value:"WX-28 · 搜索框没有向 Windows 提供后台读写接口。",
    read_only:"WX-29 · 搜索框只读。可在独立窗口先搜一次，再回拾版用相同关键词试读。",
    buttons:"WX-32 · 同一行有多个可用的搜索按钮。为避免点错，已停止。",
    provider:"WX-31 · Windows 读取控件时中断。请等页面稳定后重试窗口检测。",
    busy:"搜索窗口正在使用或已切到前台。已停止，不会尝试切回。",
    occupied:"独立搜索栏中已有其他文字，助手没有覆盖。请留空后再试。",
    multiple:"检测到多个搜一搜窗口，无法确认目标。请只留一个独立搜索窗口。",
    no_submit:"WX-30 · 已识别搜索框，但没有唯一可后台调用的搜索按钮。可在独立窗口先搜一次，再回拾版用相同关键词试读。",
    focus:"当前 Windows 无法关闭自动聚焦，已停止。",
    changed:"搜索页面或输入发生变化，助手已停止。",
    empty:"未读到可核实的新账号或公开原文链接。该版本可能只显示卡片，不公开链接。",
    unsupported:"WX-19 · 旧版助手无法识别此窗口。请安装支持首页识别的新版助手。",
    request:"请求不受支持，请检查关键词或更新助手。"
  };
  function parse(reply,word,inspect=false){
    if(reply?.version!==1)throw Error("WX-33 · 插件和助手版本不兼容。请同步插件、关闭旧窗口并更新助手。");
    if(reply.revision!==2&&(!word||["identity","field_type","unsupported","provider","changed"].includes(reply.code)))
      throw Error("WX-19 · 已连通旧版助手。请用新版安装包点「安装或更新」，再重新打开拾版。");
    if(inspect&&reply.code==="request")throw Error("WX-19 · 此助手不支持窗口检测。请下载新版助手，点「安装或更新」。");
    if(Object.hasOwn(errors,reply.code))throw Error(errors[reply.code]);
    if(inspect){
      if(reply.code==="home_ready")return "已识别搜一搜首页。搜索框和提交按钮可用，未输入关键词。";
      if(reply.code==="results_ready")return "已识别微信搜索结果页。可输入相同关键词试读，不会重复提交。";
      if(reply.code==="search_ready")return "已识别独立搜一搜窗口。搜索框和提交按钮可用，未更改内容。";
      throw Error("WX-33 · 无法识别窗口检测回复。请同步插件、关闭旧窗口并更新助手。");
    }
    if(!word&&reply.code==="connected")return true;
    if(!word||reply.code!=="ok")throw Error("WX-33 · 无法识别助手状态。请同步插件、关闭旧窗口并更新助手。");
    if(!Array.isArray(reply.accounts)||!Array.isArray(reply.links))throw Error("WX-34 · 账号或原文列表格式异常。请核对插件和助手版本。");
    const names=[...new Set(reply.accounts.slice(0,40).filter(x=>typeof x==="string"&&x.length<=64&&
      !/[\p{C}<>]/u.test(x)&&WxLibrary.normalize(x).includes(WxLibrary.normalize(word))))];
    const links=[...new Set(reply.links.slice(0,60).map(WxLibrary.link).filter(Boolean))];
    if(!names.length&&!links.length)throw Error(errors.empty);
    const titles=links.map(url=>{
      const i=reply.links.findIndex(x=>WxLibrary.link(x)===url);
      const title=reply.titles?.[i];
      return typeof title==="string"&&title.length<=120&&!/[\p{C}<>]|https?:/iu.test(title)?title:"";
    });
    return {names,links,titles};
  }
  // Chrome exposes lastError only during the event callback. Translate known
  // categories here without printing paths, user names or raw native output.
  function connectionError(message){
    const reason=String(message||"");
    if(/context invalidated/i.test(reason))return Error("WX-01 · 此窗口已失效，请关闭拾版窗口，从 Chrome 工具栏重新打开。");
    if(/not found|could not find/i.test(reason))return Error("WX-02 · Chrome 找不到助手登记或安装文件。请在当前 Windows 账号下用新版助手检查安装，确认使用 Google Chrome。");
    if(/forbidden|not allowed|access denied/i.test(reason))return Error("WX-03 · Chrome 拒绝当前扩展。请复制下方 ID，在助手中核对绑定。若 ID 一致，请检查浏览器管理策略。");
    if(/failed to start|could not start/i.test(reason))return Error("WX-04 · Chrome 未能启动助手。请检查安装文件是否齐全，是否被设备策略阻止。");
    if(/host has exited|host exited|broken pipe/i.test(reason))return Error("WX-05 · 助手在回复前退出。请从新版安装包运行「检查安装」，确认本机通信正常。");
    if(/communicat|protocol/i.test(reason))return Error("WX-06 · Chrome 与助手通信异常。请更新助手并执行「检查安装」。");
    if(/permission|nativeMessaging|user gesture/i.test(reason))return Error("WX-07 · 本机通信权限未生效。请重新加载拾版，关闭旧窗口，再点「检测连接」并允许权限。");
    return Error("WX-08 · 无法连接微信助手。请打开新版助手执行「检查安装」，再重试。");
  }
  async function request(word,signal,inspect=false){
    if(typeof chrome==="undefined"||!chrome.runtime?.id||!chrome.permissions?.request)
      throw Error("微信助手仅支持 Windows 上的完整 Chrome 扩展。");
    if(word.length>80||/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(word))throw Error("请使用 80 字以内的单行关键词。");
    signal.throwIfAborted();
    const permission={permissions:["nativeMessaging"]};
    let allowed;
    try{
      allowed=await chrome.permissions.contains?.(permission)||await chrome.permissions.request(permission);
    }catch(e){throw connectionError(e?.message||"permission")}
    if(!allowed)throw Error("WX-07 · 未授权本机通信，其余来源仍可用。");
    if(typeof chrome.runtime.connectNative!=="function")throw connectionError("nativeMessaging");
    signal.throwIfAborted();
    return new Promise((resolve,reject)=>{
      let port,done=false;
      const finish=(err,result)=>{
        if(done)return;
        done=true;clearTimeout(timer);signal.removeEventListener("abort",cancel);
        try{port?.disconnect()}catch{}
        if(err)reject(err);else resolve(result);
      };
      const cancel=()=>finish(Error("已停止。"));
      const timer=setTimeout(()=>finish(Error("WX-09 · 助手未及时响应，已断开连接。")),17000);
      signal.addEventListener("abort",cancel,{once:true});
      const unavailable=message=>finish(connectionError(message));
      try{
        port=chrome.runtime.connectNative(host);
        port.onDisconnect.addListener(()=>unavailable(chrome.runtime.lastError?.message));
        port.onMessage.addListener(reply=>{
          if(done)return;
          try{
            const value=parse(reply,word,inspect);
            if(word)last=typeof reply.target==="string"&&/^[0-9:-]{3,256}$/.test(reply.target)?{target:reply.target,previous:word}:null;
            finish(null,value);
          }catch(e){finish(e)}
        });
        const payload=inspect?{command:"inspect"}:word?{command:"search",keyword:word,...last}:{command:"ping"};
        port.postMessage({version:1,revision:2,...payload});
      }catch(e){unavailable(e?.message)}
    });
  }
  // Link-only results have no trusted byline. Treat them as manual inputs
  // until the original page supplies the author and the date.
  function candidates({names,links,titles=[]},accounts){
    const rows=[];
    for(const name of names){
      const matches=accounts.filter(a=>WxLibrary.normalize(a.name)===WxLibrary.normalize(name));
      if(matches.length)rows.push(...matches.map(a=>({...a,label:"微信同名 · "+a.label})));
      else rows.push({id:"wx-name:"+name,name,label:"微信候选 · 本机暂无索引",seeds:[]});
    }
    for(const [i,url] of links.entries())rows.push({
      id:"wx-link:"+url,name:titles[i]||"公开原文 "+(i+1),label:"微信搜索 · 读原文核对账号和日期",rawLink:true,seeds:[{url}]
    });
    return rows;
  }
  return {request,parse,candidates,forget,inspect:signal=>request("",signal,true)};
})();
