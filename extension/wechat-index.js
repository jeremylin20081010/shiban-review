"use strict";
// Public metadata and article snapshots live in this Chrome profile. Feed
// directories only supply names and IDs. Never follow an arbitrary feed URL.
const WxIndex=(()=>{
  const W=WxLibrary,gh="https://raw.githubusercontent.com",rss="https://wechat2rss.xlab.app";
  const scholar=gh+"/osnsyc/Wechat-Scholar/main/";
  const catalogs=[scholar+"channels.json",gh+"/ttttmr/Wechat2RSS/master/list/all.md"];
  const origins=[gh+"/*",rss+"/*"];
  const clean=(s,max=128)=>String(s||"").trim().slice(0,max);
  function feedURL(id){
    if(/^(gh_|wxid_)[a-zA-Z0-9_-]{1,80}$/.test(id))return scholar+"channels/"+id+".xml";
    if(/^rss:[0-9a-f]{40}$/.test(id))return rss+"/feed/"+id.slice(4)+".xml";
    return "";
  }
  function directory(raw,kind){
    const result=new Map();
    function add(id,name,label){
      name=clean(name);
      if(name&&feedURL(id))result.set(id,{id,name,label,feed:true});
    }
    if(kind===0){
      for(const entry of JSON.parse(raw)){
        const m=/^((?:gh_|wxid_)[\w-]+)\.xml$/.exec(entry?.Id);
        if(m)add(m[1],entry.Title,"Wechat-Scholar");
      }
    }else if(kind===1){
      for(const m of raw.matchAll(/^\[([^\]\n]+)\]\(https:\/\/wechat2rss\.xlab\.app\/feed\/([a-f0-9]{40})\.xml\)/gm))
        add("rss:"+m[2],m[1],"Wechat2RSS");
    }else{
      const t=document.createElement("template");t.innerHTML=raw;
      for(const a of t.content.querySelectorAll("a[href]")){
        if(a.closest("del,s"))continue;
        const m=/^(?:https:\/\/wechat2rss\.xlab\.app)?\/feed\/([a-f0-9]{40})\.xml$/.exec(a.getAttribute("href"));
        if(m)add("rss:"+m[1],a.textContent,"Wechat2RSS");
      }
    }
    if(!result.size)throw Error("目录未返回可识别的账号。");
    return [...result.values()];
  }
  function readFeed(raw){
    if(/<!DOCTYPE|<!ENTITY/i.test(raw)||raw.length>8388608)throw Error("无法读取此订阅文件。");
    const doc=new DOMParser().parseFromString(raw,"application/xml");
    if(doc.querySelector("parsererror"))throw Error("订阅内容不是有效的 XML。");
    const channel=doc.querySelector("channel,feed");
    if(!channel)throw Error("请使用 RSS 或 Atom 订阅。");
    const field=(el,k)=>el.querySelector(k)?.textContent?.trim()||"";
    const name=clean(field(channel,":scope > title"));
    const rows=[];
    let invalid=0;
    for(const item of doc.querySelectorAll("item,entry")){
      const links=[...item.querySelectorAll("link")].flatMap(a=>[a.getAttribute("href"),a.textContent?.trim()]);
      const url=[...links,field(item,"guid"),field(item,"id")].map(W.link).find(Boolean);
      if(!url){invalid++;continue}
      const published=field(item,"pubDate")||field(item,"published")||field(item,"date");
      const time=Date.parse(published);
      const date=W.day(published)||(/(?:GMT|UTC|[+-]\d{4})$/i.test(published)&&Number.isFinite(time)?W.chinaDay(time):"");
      rows.push({url,title:clean(field(item,"title"),512),date});
    }
    return {name,rows,invalid};
  }
  async function fetchText(url,signal){
    const response=await fetch(url,{credentials:"omit",redirect:"error",referrerPolicy:"no-referrer",
      signal:AbortSignal.any([signal,AbortSignal.timeout(12000)])});
    if(!response.ok||!response.body||Number(response.headers.get("content-length"))>8388608)throw Error("订阅不可用。");
    const reader=response.body.getReader(),decoder=new TextDecoder();
    let bytes=0,raw="";
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      if((bytes+=value.byteLength)>8388608){await reader.cancel();throw Error("订阅过大。")}
      raw+=decoder.decode(value,{stream:true});
    }
    return raw+decoder.decode();
  }
  // Strip temporary URLs before persisting even when the same search card is
  // visible for the duration of the current dialog.
  function merge(older,newer){
    const byKey=new Map();
    for(const row of [...older,...newer]){
      const url=W.link(row.url);
      if(!url)continue;
      const key=W.identity(url),old=byKey.get(key);
      byKey.set(key,{url,title:clean(row.title,512)||old?.title||"",date:W.day(row.date)||old?.date||""});
    }
    return [...byKey.values()].sort((a,b)=>b.date.localeCompare(a.date));
  }
  function match(accounts,keyword){
    const term=W.normalize(keyword);
    const rank=a=>W.normalize(a.name)===term?0:W.normalize(a.name).startsWith(term)?1:2;
    return accounts.filter(a=>!term||W.normalize(a.name).includes(term)||W.normalize(a.id).includes(term))
      .sort((a,b)=>rank(a)-rank(b)||(b.seeds?.length||0)-(a.seeds?.length||0)||a.name.localeCompare(b.name,"zh"));
  }
  let opening;
  function db(){
    if(!opening)opening=new Promise((resolve,reject)=>{
      const req=indexedDB.open("shiban-wx-index",1);
      req.onupgradeneeded=()=>{
        const d=req.result;
        d.createObjectStore("accounts",{keyPath:"id"});
        d.createObjectStore("articles");
        d.createObjectStore("sizes");
        d.createObjectStore("meta");
      };
      req.onsuccess=()=>resolve(req.result);
      req.onerror=()=>reject(req.error);
    }).catch(e=>{opening=null;throw e});
    return opening;
  }
  async function transaction(names,mode,fn){
    const d=await db();
    return new Promise((resolve,reject)=>{
      const t=d.transaction(names,mode);
      t.onabort=()=>reject(t.error||Error("本机索引写入失败。"));
      const result=fn(...names.map(name=>t.objectStore(name)));
      t.oncomplete=()=>resolve(result?.result);
    });
  }
  const all=()=>transaction(["accounts"],"readonly",s=>s.getAll());
  const clear=()=>transaction(["accounts","articles","sizes","meta"],"readwrite",(...stores)=>{for(const s of stores)s.clear()});
  async function save(groups){
    if(!groups.length)return;
    await transaction(["accounts"],"readwrite",s=>{
      for(const a of groups){
        const get=s.get(a.id);
        get.onsuccess=()=>{
          const previous=get.result;
          s.put({id:a.id,name:clean(a.name),label:a.label,feed:!!feedURL(a.id),
            seeds:merge(previous?.seeds||[],a.seeds||[])});
        };
      }
    });
  }
  async function update(signal){
    const results=await Promise.allSettled(catalogs.map(async(url,i)=>{
      const last=await transaction(["meta"],"readonly",s=>s.get(url));
      if(last&&Date.now()-last<86400000)return;
      let entries;
      try{entries=directory(await fetchText(url,signal),i)}
      catch(e){
        if(!i||signal.aborted)throw e;
        entries=directory(await fetchText(rss+"/list/all/",signal),2);
      }
      signal.throwIfAborted();
      await save(entries);
      await transaction(["meta"],"readwrite",s=>s.put(Date.now(),url));
    }));
    signal.throwIfAborted();
    return results.flatMap((v,i)=>v.status==="rejected"?[i?"Wechat2RSS":"Wechat-Scholar"]:[]);
  }
  async function refresh(a,signal){
    const url=feedURL(a.id);
    if(!url)throw Error("订阅地址无效。");
    const {rows,invalid}=readFeed(await fetchText(url,signal));
    signal.throwIfAborted();
    const existing=await transaction(["accounts"],"readonly",s=>s.get(a.id));
    const combined=merge(existing?.seeds||a.seeds||[],rows);
    let note=invalid?invalid+" 条没有可用的微信原文链接。":"";
    if(!rows.length)note+="本次订阅没有可用原文，已保留本机历史。";
    try{await save([{...a,seeds:rows}])}catch{note+="本机索引写入失败。"}
    return {rows:combined,note};
  }
  function fileAccount(text){
    const {name,rows,invalid}=readFeed(text);
    if(!name||!rows.length)throw Error("文件需要有公众号名称和微信原文链接。");
    const ids=new Set(rows.map(x=>new URL(x.url).searchParams.get("__biz")).filter(Boolean));
    if(ids.size>1)throw Error("请按公众号分别导入订阅，文件包含多个账号。");
    const id=ids.size?"biz:"+[...ids][0]:"file:"+W.normalize(name);
    return {id,name,label:"本地订阅",seeds:merge([],rows),invalid};
  }
  // Cache full JSON separately from the compact searchable metadata. Evict
  // only older snapshots under pressure. A cached article never expires a link.
  const cacheLimit=192*1024*1024;
  async function remember(article,accountId){
    const src=article.source,url=W.link(src.url);
    if(!url||!article.original?.html)return;
    const biz=new URL(url).searchParams.get("__biz");
    const id=accountId||(biz?"biz:"+biz:"name:"+W.normalize(src.account));
    const record={title:article.title,url,date:src.date};
    const key=W.identity(url);
    await transaction(["accounts"],"readwrite",s=>{
      const get=s.get(id);
      get.onsuccess=()=>{
        const a=get.result||{id,name:src.account,label:"公开原文",feed:!!feedURL(id)};
        s.put({...a,seeds:merge(a.seeds||[],[record])});
      };
    });
    const size=new Blob([JSON.stringify(article)]).size;
    if(size>cacheLimit)return;
    await transaction(["articles","sizes"],"readwrite",(articles,sizes)=>{
      const req=sizes.getAll();
      req.onsuccess=()=>{
        const entries=req.result.filter(x=>x.key!==key).sort((a,b)=>a.time-b.time);
        let total=entries.reduce((n,x)=>n+x.size,size);
        for(const e of entries){
          if(total<=cacheLimit)break;
          articles.delete(e.key);sizes.delete(e.key);total-=e.size;
        }
        sizes.put({key,size,time:Date.now()},key);articles.put(article,key);
      };
    });
  }
  async function cached(item){
    const url=W.link(item.url);
    if(!url)return;
    const a=await transaction(["articles"],"readonly",s=>s.get(W.identity(url)));
    if(a?.original?.html&&(!item.account||W.normalize(item.account)===W.normalize(a.source.account)))return a;
  }
  // Keep the index compact. Only inspect a bounded number of local
  // originals for the selected account when the visible list lacks URLs.
  async function related(name,signal){
    const sizes=await transaction(["sizes"],"readonly",s=>s.getAll());
    const group=(await all()).filter(a=>W.normalize(a.name)===W.normalize(name));
    const keys=new Set(group.flatMap(a=>a.seeds||[]).map(x=>W.identity(x.url)));
    const rows=[];
    let budget=48*1024*1024;
    for(const entry of sizes.filter(x=>keys.has(x.key)).sort((a,b)=>b.time-a.time).slice(0,24)){
      signal.throwIfAborted();
      if(entry.size>budget)continue;
      budget-=entry.size;
      const saved=await transaction(["articles"],"readonly",s=>s.get(entry.key));
      if(!saved?.original?.html||W.normalize(saved.source?.account)!==W.normalize(name))continue;
      try{rows.push(...WxArchive.articleLinks(saved.original.html))}catch{}
    }
    return rows;
  }
  return {related,origins,feedURL,directory,readFeed,merge,match,all,save,clear,update,refresh,fileAccount,remember,cached};
})();
