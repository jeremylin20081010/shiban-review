// Same popup and saved data across updates. Never reload an open workbench.
const workspaceUrl=chrome.runtime.getURL("index.html");
async function focusOrOpen(open){
  const [current]=await chrome.tabs.query({url:workspaceUrl});
  if(current){
    await chrome.windows.update(current.windowId,{focused:true});
    await chrome.tabs.update(current.id,{active:true});
    return true;
  }
  if(open)await chrome.windows.create({url:workspaceUrl,type:"popup",width:1270,height:860,focused:true});
  return false;
}
async function syncMarker(){
  try{
    const r=await fetch(chrome.runtime.getURL("shiban-sync.json"),{cache:"no-store"});
    if(!r.ok)return null;
    const record=await r.json();
    if(/^(?:[a-f0-9]{32}|[a-f0-9]{40})$/.test(record.build))return record;
  }catch{}
  return null;
}
chrome.runtime.onInstalled.addListener(async()=>{
  const {shibanReopen}=await chrome.storage.local.get("shibanReopen");
  await chrome.storage.local.remove("shibanReopen");
  if(shibanReopen&&Date.now()-shibanReopen.when<60000){
    if(shibanReopen.tabId)await chrome.storage.session.set({sourceTab:shibanReopen.tabId});
    await focusOrOpen(true);
  }
});
let launching=false;
chrome.action.onClicked.addListener(async tab=>{
  if(launching)return;
  launching=true;
  try{
    const tabId=/^https:\/\/(?:(?:[\w-]+\.)*xiumi\.us|mp\.weixin\.qq\.com)\//i.test(tab.url||"")?tab.id:null;
    if(tabId)await chrome.storage.session.set({sourceTab:tabId});
    if(await focusOrOpen(false))return;
    const record=await syncMarker();
    if(record?.busy){
      await chrome.action.setBadgeText({text:"同步中"});
      await chrome.action.setTitle({title:"正在同步拾版，请稍后再点一次"});
      return;
    }
    await chrome.action.setBadgeText({text:""});
    await chrome.action.setTitle({title:"打开拾版工作台"});
    if(record){
      const {shibanBuild}=await chrome.storage.local.get("shibanBuild");
      if(record.build!==shibanBuild){
        if(await focusOrOpen(false))return;
        await chrome.storage.local.set({shibanBuild:record.build,shibanReopen:{when:Date.now(),tabId}});
        chrome.runtime.reload();
        return;
      }
    }
    await focusOrOpen(true);
  }finally{launching=false}
});
