"use strict";
// Optional, one request per native process. No content script or web page
// receives a native port. Never switch to a web provider on failure.
const WxDesktop=(()=>{
  const host="com.shiban.wechat_search";
  // Only replace a query written by this open panel, on the same UIA element.
  let last=null;
  const forget=()=>{last=null};
  const errors={
    closed:"请在电脑版微信单独打开「搜一搜」，保持窗口未最小化，再切回拾版。",
    busy:"搜索窗口正在使用或已切到前台。已停止，不会尝试切回。",
    occupied:"独立搜索栏中已有其他文字，助手没有覆盖。请留空后再试。",
    multiple:"检测到多个搜一搜窗口，无法确认目标。请只留一个独立搜索窗口。",
    no_submit:"此版本未提供可后台调用的搜索按钮。助手不会模拟回车。",
    focus:"当前 Windows 无法关闭自动聚焦，已停止。",
    changed:"搜索页面或输入发生变化，助手已停止。",
    empty:"未读到可核实的新账号或公开原文链接。该版本可能只显示卡片，不公开链接。",
    unsupported:"此窗口未提供可识别的独立搜索控件。助手没有使用聊天框或模拟输入。",
    request:"请求不受支持，请检查关键词或更新助手。"
  };
  function parse(reply,word){
    if(reply?.version!==1)throw Error("助手版本不兼容，请更新 Windows 助手。");
    if(Object.hasOwn(errors,reply.code))throw Error(errors[reply.code]);
    if(!word&&reply.code==="connected")return true;
    if(!word||reply.code!=="ok"||!Array.isArray(reply.accounts)||!Array.isArray(reply.links))throw Error("助手回复无效。");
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
  async function request(word,signal){
    if(typeof chrome==="undefined"||!chrome.runtime?.id||!chrome.permissions?.request)
      throw Error("微信助手仅支持 Windows 上的完整 Chrome 扩展。");
    if(word.length>80||/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(word))throw Error("请使用 80 字以内的单行关键词。");
    signal.throwIfAborted();
    if(!await chrome.permissions.request({permissions:["nativeMessaging"]}))throw Error("未授权本机通信，其余来源仍可用。");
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
      const timer=setTimeout(()=>finish(Error("助手未及时响应，已断开连接。")),17000);
      signal.addEventListener("abort",cancel,{once:true});
      const unavailable=()=>finish(Error("无法连接微信助手。请核对安装路径、扩展 ID 和 Chrome 权限。"));
      try{
        port=chrome.runtime.connectNative(host);
        port.onDisconnect.addListener(()=>{void chrome.runtime.lastError;unavailable()});
        port.onMessage.addListener(reply=>{
          if(done)return;
          try{
            const value=parse(reply,word);
            if(word)last=typeof reply.target==="string"&&/^[0-9:-]{3,256}$/.test(reply.target)?{target:reply.target,previous:word}:null;
            finish(null,value);
          }catch(e){finish(e)}
        });
        port.postMessage(word?{version:1,command:"search",keyword:word,...last}:{version:1,command:"ping"});
      }catch{unavailable()}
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
  return {request,parse,candidates,forget};
})();
