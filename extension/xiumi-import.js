"use strict";
// Only generated SMIL, ordinary bitmaps and plain text cross the page boundary.
// Do not transfer a project, arbitrary markup, template data or account fields.
function xiumiParts(doc){
  if(typeof AlbumPages!=="undefined"&&AlbumPages.has(doc.blocks)){
    const part=AlbumPages.build(doc.blocks,true,true);
    if(!part.book||part.images!==doc.blocks.filter(b=>b.type==="image").length)
      throw Error("相册图片与原稿数量不一致，请检查单册设置。");
    return [part];
  }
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
  const photos=p=>p.svg?[...p.svg.matchAll(/\s(?:xlink:)?href="([^"]+)"/g)].map(m=>m[1]):p.photo?[p.photo]:[];
  const images=parts.flatMap(photos);
  // One upload per source image, even when several folding panels sample
  // the same sheet. Keep the reference order for post-save verification.
  const imageSlots=[];
  let slot=0;
  if(parts.length===1&&parts[0].book){
    for(const [,tag] of parts[0].svg.matchAll(/<image\b([^>]*)>/g)){
      const ref=/\sdata-sheet="(\d+)"/.exec(tag);
      if(ref&&(+ref[1]>=slot||/\shref=/.test(tag)))return fail("format");
      imageSlots.push(ref?+ref[1]:slot++);
    }
    if(slot!==images.length)return fail("format");
  }
  const turns=parts.filter(p=>p.svg).length;
  const book=parts.length===1&&parts[0].book===true?parts[0]:null;
  if(!images.length||(!book&&parts.some(p=>p.book||p.svg&&photos(p).length!==2)))return fail("format");
  // Compare the generated navigation tree, not just the first transition.
  // Ignore image URLs here (checked separately), attribute order and the
  // difference between SVG self-closing elements and HTML serialization.
  function navigation(svg){
    const ids=new Set(),refs=new Set(),tree=[];
    let clicks=0,pictures=0,roots=0;
    for(const [,close,name,attrs] of svg.matchAll(/<(\/?)([\w:-]+)\b([^<>]*)>/g)){
      if(close){tree.push("/"+name);continue}
      if(name==="svg")roots++;
      if(name==="image")pictures++;
      const motion=/^(?:set|animate|animateTransform)$/.test(name);
      const keys=[];
      for(const [,k,v] of attrs.matchAll(/\s([\w:-]+)="([^"]*)"/g)){
        if(k==="id"){
          if(!v||ids.has(v))return "";
          ids.add(v);
        }
        if(motion&&(k==="begin"||k==="end")){
          if(k==="begin"&&v==="click")clicks++;
          for(const [,id,event] of v.matchAll(/(?:^|;)\s*([\w:-]+)\.(click|begin|end)\b/g)){
            refs.add(id);
            if(event==="click")clicks++;
          }
        }
        // The editor may size its outer SVG to fit the paper.
        if(name==="svg"&&(k==="width"||k==="height"))continue;
        if(k==="clip-path"){
          const ref=/^url\(#([\w:-]+)\)$/.exec(v);
          if(ref)refs.add(ref[1]);
        }
        if(motion||/^(?:id|viewBox|x|y|width|height|transform|d|display|visibility|opacity|pointer-events|clip-path)$/.test(k))
          keys.push(k+"="+v);
      }
      tree.push([name,keys.sort()]);
      if(attrs.endsWith("/"))tree.push("/"+name);
    }
    return roots===1&&pictures===imageSlots.length&&clicks&&[...refs].every(id=>ids.has(id))?JSON.stringify(tree):"";
  }
  const expectedNav=book&&book.svg&&navigation(book.svg.replace(/\s(?:xlink:)?href="[^"]+"/g,""));
  if(book&&(!expectedNav||book.images!==images.length||images.length<2||
     (!checkOnly&&new Set(images).size!==images.length)))return fail("format");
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
      if(expected.book){
        const seen=new Map();
        return from.length===imageSlots.length&&new Set(from.map(key)).size===expected.images&&
          from.every((v,i)=>{
            const index=imageSlots[i],src=key(v);
            if(seen.has(index)&&seen.get(index)!==src)return false;
            seen.set(index,src);
            return matchPhoto(v,to[i]);
          })&&navigation(actual.svg)===expectedNav;
      }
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
        imgs+=item.book?item.images:photos(item).length;
      }
      const node=page.compElem[0];
      const complete=count===want.length&&flips===turns&&imgs===images.length&&content.length===want.length;
      const visible=[...node.querySelectorAll(".tn-cell-editable-svg svg")].filter(s=>{
        if(s.closest('[contenteditable="true"]')||!s.getClientRects().length)return false;
        if(!book)return s.querySelector('animateTransform[begin="click"]')&&s.querySelectorAll("image").length===2;
        if(!complete||s.ownerSVGElement||s.checkVisibility?.({checkOpacity:true,checkVisibilityCSS:true})===false)return false;
        const rect=s.getBoundingClientRect();
        return rect.width>0&&rect.height>0&&s.querySelectorAll("image").length===imageSlots.length&&
          matches({svg:s.outerHTML},want[0]);
      }).length;
      const ok=complete&&(book?visible===1:visible>=turns);
      return {ok,reason:ok?"":complete?"hidden":"unconfirmed",flips,imgs,count,total:content.length,visible,uploaded};
    }
    if(checkOnly)return inspect(parts);
    if(!images.every(v=>inline.test(v)))return fail("format");
    const tower=injector.get("tower"),editor=tower.require("editingManager");
    const clipboard=tower.require("clipboardManager"),storage=injector.get("wxArticleTransfer");
    if(!clipboard?.createClipboard||!storage?.fetchBase64ImgsToStorage||(!book&&!editor?.facility?.createPaperCompByCharacter)||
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
    const want=parts.map(p=>p.svg?{...p,svg:p.svg.replace(/(\s(?:xlink:)?href=")([^"]+)"/g,(_,attr,src)=>
      attr+hosted.get(src).replace(/&/g,"&amp;")+'"').replace(/ data-sheet="(\d+)"/g,
        (_,index)=>' href="'+hosted.get(images[+index]).replace(/&/g,"&amp;")+'"')}:p.photo?{photo:hosted.get(p.photo)}:p);
    const components=want.map(p=>{
      if(p.svg){
        const keys=photos(p).map(key);
        if(keys.includes("")||new Set(keys).size!==(p.book?p.images:keys.length))throw Error();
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
