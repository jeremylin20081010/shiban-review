// One workspace per browser profile. Remember the tab the author just chose.
chrome.action.onClicked.addListener(async tab => {
  if (/^https:\/\/(?:(?:[\w-]+\.)*xiumi\.us|mp\.weixin\.qq\.com)\//i.test(tab.url || "")) {
    await chrome.storage.session.set({sourceTab:tab.id});
  }
  const url = chrome.runtime.getURL("index.html");
  const [current] = await chrome.tabs.query({url});
  if (current) {
    await chrome.windows.update(current.windowId,{focused:true});
    await chrome.tabs.update(current.id,{active:true});
    return;
  }
  await chrome.windows.create({url,type:"popup",width:1270,height:860,focused:true});
});
