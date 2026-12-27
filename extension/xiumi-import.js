"use strict";
// Only generated SMIL, ordinary bitmaps and plain text cross the page boundary.
// Do not transfer a project, arbitrary markup, template data or account fields.
function xiumiParts(doc){
  const plan=FlipPages.plan(doc.blocks);
  const turns=new Map(plan.enabled.map(f=>[f.i,f]));
  const parts=[];
  for(let i=0;i<doc.blocks.length;i++){
    const b=doc.blocks[i],f=turns.get(i);
    if(f){
      const face=p=>({w:p.w,h:p.h,src:p.src,alt:"配图"});
      const svg=FlipPages.svg(face(b),face(doc.blocks[++i]),f);
      parts.push({svg,w:b.w,h:b.h});
    }else if(b.type==="image")parts.push({photo:b.src});
    else if(typeof b.text==="string"&&b.text.trim())parts.push({text:b.text});
    else throw Error("稿件中有不支持的空白或特殊组件，请先导出离线网页核对。");
  }
  return parts;
}

// Serialized by chrome.scripting into the selected studio document only.
// Use the normal picture storage and paper clipboard, never an editable DOM
// overlay. No HTML import dialog, service hooks, system clipboard or save.
async function pasteXiumiPaper(parts,checkOnly=false){
  const fail=(reason,extra={})=>({ok:false,reason,...extra});
  if(location.protocol!=="https:"||!["xiumi.us","www.xiumi.us"].includes(location.hostname)||
     !/^\/studio\/v5(?:\/|$)/.test(location.pathname))return fail("editor");
  const startURL=location.href;
  const mime="application/xiumi-comps; category=paper.comp";
  const inline=/^data:image\/(?:jpeg|png|gif|webp|bmp|avif);base64,[a-z\d+/]+=*$/i;
  const photos=p=>p.svg?[...p.svg.matchAll(/ (?:xlink:)?href="([^"]+)"/g)].map(m=>m[1]):p.photo?[p.photo]:[];
  const images=parts.flatMap(photos);
  const turns=parts.filter(p=>p.svg).length;
  if(!images.length||parts.some(p=>p.svg&&photos(p).length!==2))return fail("format");
  let stage="editor",uploaded=0;
  try{
    const ng=window.angular;
    const injector=ng?.element(document.documentElement).injector()||ng?.element(document.body).injector();
    const manager=injector.get("tnScrolledPageManager");
    function active(){
      const page=manager.getActivePage()?.find(".tn-page-inst")?.compInst?.();
      const node=page?.compElem?.[0];
      const root=node?.closest("article.tn-paper-document-root");
      if(page?.pageMode!=="flow"||!page.comp||!node?.isConnected||!root||
         !(node.getClientRects().length||root.getClientRects().length))return null;
      return page;
    }
    const page=active();
    if(!page)return fail("editor");
    const same=()=>location.href===startURL&&active()?.comp===page.comp&&page.compElem[0].isConnected;
    // Read only content cells in the active paper. Angular references, selection
    // state, the dock, templates, drag previews and the floating input are ignored.
    function cells(){
      const list=[],seen=new Set();
      function visit(x){
        if(!x||typeof x!=="object"||seen.has(x))return;
        seen.add(x);
        if(x.type==="editable-svg"&&typeof x.htmlCode==="string"){list.push({svg:x.htmlCode});return}
        if(x.type==="image"&&x.src){list.push({photo:x.src});return}
        if(x.type==="text"&&typeof x.text==="string"){
          const text=x.text.replace(/<[^>]*>|&nbsp;|\s|\u200b/gi,"");
          if(text||/<(?:img|svg)\b/i.test(x.text))list.push({text:x.text});
          return;
        }
        if(x.type==="code-snippet-module"&&x.codeSnippet||/^(?:video|audio|music|profile|wx-miniprogram)-card$|^(?:video|audio|editable-svg|svg-layout|image|table|divider|map)$/.test(x.type)){
          list.push({other:true});return;
        }
        for(const key of Object.keys(x)){
          if(!/^[_$]/.test(key)&&!["style","pose","constraint"].includes(key))visit(x[key]);
        }
      }
      visit(page.comp);
      return list;
    }
    const url=value=>{
      if(typeof value!=="string"||value.length>8192||/[\s"'<>\\]/.test(value))return "";
      try{
        const u=new URL(value.replace(/&amp;/g,"&"),"https://xiumi.us");
        if(!/^(?:https?:)?\/\//i.test(value)||u.username||u.password||u.port||
          !/(^|\.)(?:xiumi\.us|xiumius\.cn)$/i.test(u.hostname)||u.pathname.length<2||/placeholder-img/i.test(u.pathname))return "";
        u.protocol="https:";return u.href;
      }catch{return ""}
    };
    const key=v=>url(v).split(/[?#]/)[0];
    function matches(actual,expected){
      if(!actual)return false;
      const matchPhoto=(v,w)=>!!key(v)&&(checkOnly||key(v)===key(w));
      if(expected.photo)return matchPhoto(actual.photo,expected.photo);
      if(expected.text){
        const plain=s=>s.replace(/\s|\u200b/g,"");
        if(!actual.text)return false;
        const t=document.createElement("template");t.innerHTML=actual.text;
        return plain(t.content.textContent)===plain(expected.text);
      }
      if(!actual.svg)return false;
      const from=photos(actual),to=photos(expected);
      if(from.length!==2||key(from[0])===key(from[1])||!from.every((v,i)=>matchPhoto(v,to[i])))return false;
      const a=actual.svg.match(/<animateTransform\b[^>]*>/i)?.[0]||"";
      const attr=(s,k)=>s.match(new RegExp('\\b'+k+'="([^"]+)"'))?.[1];
      return attr(actual.svg,"viewBox")==="0 0 "+expected.w+" "+expected.h&&
        ["attributeName","begin","dur","fill","type","to"].every(k=>attr(a,k)&&attr(a,k)===attr(expected.svg,k));
    }
    function inspect(want){
      const content=cells();
      let count=0,flips=0,imgs=0;
      for(const [i,item] of want.entries())if(matches(content[i],item)){
        count++;if(item.svg)flips++;
        imgs+=photos(item).length;
      }
      const node=page.compElem[0];
      const visible=[...node.querySelectorAll(".tn-cell-editable-svg svg")].filter(s=>
        !s.closest('[contenteditable="true"]')&&s.getClientRects().length&&
        s.querySelector('animateTransform[begin="click"]')&&s.querySelectorAll("image").length===2).length;
      const complete=count===want.length&&flips===turns&&imgs===images.length&&content.length===want.length;
      const ok=complete&&visible>=turns;
      return {ok,reason:ok?"":complete?"hidden":"unconfirmed",flips,imgs,count,total:content.length,visible,uploaded};
    }
    if(checkOnly)return inspect(parts);
    if(!images.every(v=>inline.test(v)))return fail("format");
    const tower=injector.get("tower"),editor=tower.require("editingManager");
    const clipboard=tower.require("clipboardManager"),storage=injector.get("wxArticleTransfer");
    if(!clipboard?.createClipboard||!storage?.fetchBase64ImgsToStorage||!editor?.facility?.createPaperCompByCharacter||
       typeof DataTransfer!=="function"||typeof ClipboardEvent!=="function")return fail("unsupported");
    const blocked=()=>["Writable","Button"].includes(editor.queryFocusState?.())||
      editor.isEditingMode?.("pattern.fragment")||editor.isEditingMode?.("writing")||
      !!document.querySelector('.modal.in,[role="dialog"][aria-modal="true"]');
    if(cells().length)return fail("nonempty");
    if(blocked())return fail("focus");
    const data=new DataTransfer();
    data.setData(mime,"{}");
    if(!data.types.includes(mime))return fail("unsupported");
    stage="upload";
    const hosted=new Map();
    async function upload(src){
      let timer;
      try{
        const pending=storage.fetchBase64ImgsToStorage([src]);
        const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("timeout")),60000)});
        return await Promise.race([pending,deadline]);
      }finally{clearTimeout(timer)}
    }
    for(const src of new Set(images)){
      if(!same()||blocked()||cells().length)return fail("changed",{uploaded});
      const result=await upload(src);
      const dest=url(result?.[src]);
      if(!dest)return fail("upload",{uploaded});
      hosted.set(src,dest);uploaded++;
    }
    stage="build";
    const want=parts.map(p=>p.svg?{...p,svg:p.svg.replace(/ href="([^"]+)"/g,(_,src)=>
      ' href="'+hosted.get(src).replace(/&/g,"&amp;")+'"')}:p.photo?{photo:hosted.get(p.photo)}:p);
    const components=want.map(p=>{
      if(p.svg){
        const [a,b]=photos(p);
        if(key(a)===key(b))throw Error();
        return {
          _comp:{tplId:"paper-cp:editable-svg",style:{display:"contents"},pose:{display:"contents"},
            constraint:{pose:{resize:"h"},opMenu:{}}},
          editableSVG:{type:"editable-svg",htmlCode:p.svg,style:{display:"contents"},
            constraint:{forceAspectRatio:{x:p.w,y:p.h}}}
        };
      }
      if(p.photo)return editor.facility.createPaperCompByCharacter("image",{src:p.photo});
      const escaped=p.text.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/\r?\n/g,"<br>");
      return editor.facility.createPaperCompByCharacter("text",{text:"<p>"+escaped+"</p>"});
    });
    const clip=clipboard.createClipboard("paper","comp",components);
    if(clip?.slices?.length!==want.length||clip.slices.some(x=>!x))return fail("build",{uploaded});
    data.setData(mime,JSON.stringify(clip));
    const event=new ClipboardEvent("paste",{clipboardData:data,bubbles:true,cancelable:true});
    if(!event.clipboardData?.getData(mime))return fail("unsupported",{uploaded});
    if(!same()||blocked()||cells().length)return fail("changed",{uploaded});
    stage="unconfirmed";
    document.body.dispatchEvent(event);
    // A canceled paste alone does not establish that the editor accepted it.
    if(!event.defaultPrevented&&!cells().length)return fail("rejected",{uploaded});
    let result;
    for(let i=0;i<32;i++){
      await new Promise(r=>setTimeout(r,250));
      if(!same())return fail("unconfirmed",{uploaded});
      const previous=result;
      result=inspect(want);
      if(result.ok&&previous?.ok)return result;
    }
    return result;
  }catch{return fail(stage,{uploaded})}
}
