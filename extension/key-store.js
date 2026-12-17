"use strict";
// Separate from the workspace DB, backups and project serialization. IndexedDB
// can clone a non-extractable CryptoKey without exporting its key material.
// This does not protect against code executing with the workbench's privileges.
const KeyStore=(()=>{
  const bytes=new TextEncoder();
  let database;
  async function access(mode,operation){
    if(!database)database=new Promise((resolve,reject)=>{
      const open=indexedDB.open("shiban-api-keys",1);
      open.onupgradeneeded=()=>open.result.createObjectStore("endpoints");
      open.onsuccess=()=>{
        open.result.onversionchange=()=>{open.result.close();database=null};
        resolve(open.result);
      };
      open.onerror=()=>reject(open.error);
    }).catch(e=>{database=null;throw e});
    const db=await database;
    return new Promise((resolve,reject)=>{
      const tx=db.transaction("endpoints",mode),req=operation(tx.objectStore("endpoints"));
      tx.oncomplete=()=>resolve(req.result);
      tx.onabort=()=>reject(tx.error);
    });
  }
  const params=(url,iv)=>({name:"AES-GCM",iv,additionalData:bytes.encode(url)});
  async function remember(url,value){
    if(!value)return;
    const handle=await crypto.subtle.generateKey({name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const cipher=await crypto.subtle.encrypt(params(url,iv),handle,bytes.encode(value));
    await access("readwrite",s=>s.put({handle,iv,cipher},url));
  }
  async function read(url){
    const record=await access("readonly",s=>s.get(url));
    if(!record)return "";
    const {handle,iv,cipher}=record;
    return new TextDecoder().decode(await crypto.subtle.decrypt(params(url,iv),handle,cipher));
  }
  const has=async url=>(await access("readonly",s=>s.getKey(url)))===url;
  return {remember,read,has};
})();
