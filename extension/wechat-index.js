"use strict";
// Local feed imports, previously indexed permalinks and full article snapshots.
// No automatic third-party directory updates or external keyword lookups.
const WxIndex=(()=>{
  const W=WxLibrary;
  const clean=(s,max=128)=>String(s||"").trim().slice(0,max);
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
          s.put({id:a.id,name:clean(a.name),label:a.label,feed:false,
            seeds:merge(previous?.seeds||[],a.seeds||[])});
        };
      }
    });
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
        const a=get.result||{id,name:src.account,label:"公开原文",feed:false};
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
  return {readFeed,merge,match,all,save,clear,fileAccount,remember,cached};
})();
