"use strict";
// Only the pointer and display settings live in localStorage. Every replacement
// is immutable so a failed migration cannot damage a working credential.
const StudioVault=(()=>{
  const name="shiban.studio.api.v1";
  async function access(mode,operation){
    const db=await new Promise((resolve,reject)=>{
      const open=indexedDB.open("shiban-studio-vault",1);
      open.onupgradeneeded=()=>open.result.createObjectStore("entries");
      open.onsuccess=()=>resolve(open.result);
      open.onerror=()=>reject(open.error);
    });
    try{
      return await new Promise((resolve,reject)=>{
        const tx=db.transaction("entries",mode,{durability:"strict"});
        const op=operation(tx.objectStore("entries"));
        tx.oncomplete=()=>resolve(op.result);
        tx.onabort=()=>reject(tx.error);
      });
    }finally{db.close()}
  }
  const records={
    add:(id,row)=>access("readwrite",s=>s.add(row,id)),
    get:id=>access("readonly",s=>s.get(id))
  };
  function open(storage=localStorage,db=records,web=crypto){
    const params=(id,url,iv)=>({name:"AES-GCM",iv,additionalData:new TextEncoder().encode(JSON.stringify([name,id,url]))});
    async function read({id,url}){
      const {handle,iv,cipher}=await db.get(id);
      const data=await web.subtle.decrypt(params(id,url,iv),handle,cipher);
      return new TextDecoder().decode(data);
    }
    function snapshot(){
      const raw=storage.getItem(name);
      if(raw===null)return {raw};
      const c=JSON.parse(raw);
      if(!c||typeof c.url!=="string"||!c.url||typeof c.model!=="string"||!c.model||
         !(typeof c.key==="string"&&c.key||c.v===2&&typeof c.id==="string"&&c.id))throw Error("设置无法识别");
      return {raw,c};
    }
    async function commit(raw,{url,model,key}){
      const id=web.randomUUID(),iv=web.getRandomValues(new Uint8Array(12));
      const handle=await web.subtle.generateKey({name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
      const cipher=await web.subtle.encrypt(params(id,url,iv),handle,new TextEncoder().encode(key));
      await db.add(id,{handle,iv,cipher});
      const next={v:2,id,url,model};
      if(await read(next)!==key)throw Error("加密回读失败");
      if(storage.getItem(name)!==raw)throw Error("设置已变更");
      storage.setItem(name,JSON.stringify(next));
      return next;
    }
    function locked(fn){
      return globalThis.navigator?.locks?navigator.locks.request(name,fn):fn();
    }
    async function load(){
      return locked(async()=>{
        const {raw,c}=snapshot();
        if(!c)return {};
        if(c.key)return commit(raw,c);
        if(!await read(c))throw Error("密钥不可用");
        return c;
      });
    }
    async function save(url,model,input,expectedId,validate){
      return locked(async()=>{
        const {raw,c}=snapshot();
        if(c?.key||c?.id!==expectedId)throw Error("设置已变更");
        const key=input||(url===c?.url?await read(c):"");
        if(!key)throw Error("缺少密钥");
        validate({url,model,key});
        return commit(raw,{url,model,key});
      });
    }
    return {load,save,read};
  }
  return {name,open};
})();
if(typeof module!=="undefined")module.exports=StudioVault;
