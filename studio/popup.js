"use strict";
async function studio(read) {
  const url=new URL(chrome.runtime.getURL("index.html"));
  if (read) {
    const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
    if(tab?.id!=null) url.searchParams.set("tab",String(tab.id));
  }
  await chrome.tabs.create({url:url.href});
  window.close();
}
document.getElementById("capture").onclick=()=>studio(true);
document.getElementById("blank").onclick=()=>studio(false);
