"use strict";
const FlipPanel=(()=>{
  const dialog=$("flipDialog"),list=$("flipList"),box=$("flipBox");
  const directions={left:"向左",right:"向右",up:"向上",down:"向下"};
  let rows=[],original,book=false;
  function status(blocks){
    if(FlipPages.isAlbum(blocks)){
      box.hidden=false;
      $("flipSummary").textContent="整册试翻 · "+blocks.length+" 页。编辑时保留原图，写入时合成一个 SVG。";
      return;
    }
    const plan=FlipPages.plan(blocks);
    box.hidden=!plan.pairs.length&&!plan.issues.length;
    $("flipSummary").textContent="已启用 "+plan.enabled.length+" / "+plan.pairs.length+" 组"+
      (plan.issues.length?"，另有 "+plan.issues.length+" 处需检查":"")+"。编辑时保留原图。";
  }
  function preview(row){
    const {f,button,enabled,direction,duration}=row;
    const a=original.blocks[f.i],b=original.blocks[f.i+1];
    f.direction=direction.value;
    f.duration=Math.round(+duration.value*1000);
    f.enabled=enabled.checked;
    button.disabled=!f.enabled;
    direction.disabled=duration.disabled=!f.enabled;
    if(f.enabled)button.innerHTML=FlipPages.svg(a,b,f);
    else{
      button.replaceChildren();
      for(const pic of [a,b]){
        const img=document.createElement("img");img.src=pic.src;img.alt=pic.alt||"图片";
        button.append(img);
      }
    }
  }
  function card(f){
    const row=document.createElement("div");row.className="flipRow";
    row.innerHTML='<button class="flipSample" type="button" aria-label="预览点击翻页"></button>'+
      '<div><strong></strong><p></p><label><input type="checkbox"> 启用点击翻页</label>'+
      '<label>移出方向<select></select></label><label>时长（秒）<input type="number" min="0.15" max="3" step="0.05"></label></div>';
    const [enabled,duration]=row.querySelectorAll("input"),direction=row.querySelector("select");
    const button=row.querySelector("button");
    const title=i=>original.blocks[i].name||"第 "+(i+1)+" 项";
    row.querySelector("strong").textContent="图组 "+f.id;
    row.querySelector("p").textContent=title(f.i)+" → "+title(f.i+1);
    direction.replaceChildren(...Object.entries(directions).map(([id,s])=>new Option(s,id)));
    direction.value=f.direction;duration.value=f.duration/1000;enabled.checked=f.enabled;
    const item={f,enabled,direction,duration,button};
    duration.onchange=()=>{
      duration.value=Math.round(clamp(+duration.value||.6,.15,3)*100)/100;
      preview(item);
    };
    enabled.onchange=direction.onchange=()=>preview(item);
    // Native click starts SMIL on the visible image. Simulate it for the
    // accessible button when Enter/Space dispatches a keyboard click.
    button.onclick=e=>{
      if(e.target===button)button.querySelector("animateTransform")?.beginElement?.();
    };
    rows.push(item);preview(item);list.append(row);
  }
  function selected(){
    if(original!==doc)throw Error("稿件已变化，请重新打开翻页设置。");
    if(book)return original;
    const blocks=doc.blocks.slice();
    for(const {f} of rows)blocks[f.i]={...blocks[f.i],...FlipPages.read(f)};
    return {...doc,blocks};
  }
  function showBook(){
    try{
      const result=AlbumPages.build(selected().blocks,true);
      list.innerHTML=result.svg;
      $("flipBookIntro").textContent="点封面翻开。目录照片直达四季，也可点「从头读」。点页面继续。"+
        (result.returns?"左下角「回目录」可重新选季。本册每次打开可返回 "+result.returns+" 次，用完点「重播预览」重新开始。":"重开预览可再次选季。");
      $("flipIssues").textContent="";
    }catch(e){list.replaceChildren();$("flipIssues").textContent=e.message}
  }
  on("flipOpen",()=>{
    original=doc;
    book=FlipPages.isAlbum(doc.blocks);
    list.replaceChildren();rows=[];list.classList.toggle("flipBook",book);
    for(const id of ["flipPairIntro","flipAll","flipNone","flipSave","flipApplyFirst"])$(id).hidden=book;
    $("flipBookIntro").hidden=$("flipBookCount").hidden=!book;
    $("flipBookCount").textContent=book?"互动相册 · "+doc.blocks.length+" 页":"";
    $("flipDismiss").textContent=book?"关闭预览":"取消";
    $("flipHosting").open=false;
    $("flipLinks").value="";$("flipLinkStatus").textContent="";
    if(book)showBook();
    else{
      const {pairs,issues}=FlipPages.plan(doc.blocks);
      $("flipIssues").textContent=issues.length?"第 "+issues.slice(0,10).join("、")+" 项未能配对。请检查正反面顺序、尺寸、重复图或图注。已保留原图。":"";
      pairs.forEach(card);
    }
    show("flipDialog");dialog.scrollTop=0;
  });
  dialog.addEventListener("close",()=>{list.replaceChildren();rows=[];original=null;$("flipLinks").value=""});
  on("flipSave",()=>{
    try{const d=selected();change(d);dialog.close();message("已应用翻页设置。写入秀米时会自动合成。")}
    catch(e){message(e.message)}
  });
  on("flipReplay",()=>book?showBook():rows.forEach(preview));
  for(const [key,state] of [["flipAll",true],["flipNone",false]])on(key,()=>{
    for(const row of rows){row.enabled.checked=state;preview(row)}
  });
  on("flipImages",()=>busy("正在整理图片…",async()=>{
    const zip=new JSZip(),images=selected().blocks.filter(b=>b.type==="image");
    images.forEach((b,i)=>{
      if(!imageURL.test(b.src))throw Error("请先内嵌全部图片。");
      const ext=b.src.slice(11,b.src.indexOf(";")).replace("jpeg","jpg");
      zip.file(String(i+1).padStart(4,"0")+"."+ext,b.src.split(",")[1],{base64:true});
    });
    download(await zip.generateAsync({type:"blob"}),"拾版-有序配图.zip");
  }));
  const links=$("flipLinks"),notice=$("flipLinkStatus");
  function hosted(){
    const urls=links.value.trim().split(/\s+/).filter(Boolean);
    const d=selected(),count=d.blocks.filter(b=>b.type==="image").length;
    if(urls.length!==count)throw Error("需要 "+count+" 张图片，当前有 "+urls.length+" 张。");
    const valid=urls.map(FlipPages.hostedURL);
    if(valid.includes(""))throw Error("第 "+(valid.indexOf("")+1)+" 张未识别为微信图片链接。");
    if(new Set(valid).size!==count)throw Error("存在相同的图片链接，请核对图片和顺序。");
    let i=0;
    return {...d,blocks:d.blocks.map(b=>b.type==="image"?{...b,src:valid[i++]}:b)};
  }
  links.oninput=()=>{
    try{hosted();notice.textContent="数量一致。请确认顺序与解压后的图片一致。"}
    catch(e){notice.textContent=e.message}
  };
  links.onpaste=e=>{
    const html=e.clipboardData?.getData("text/html");
    if(!html)return;
    const t=document.createElement("template");t.innerHTML=html;
    const tags=[...t.content.querySelectorAll("img")];
    if(!tags.length)return;
    e.preventDefault();
    links.value=tags.map((n,i)=>["data-src","src","data-original"].map(a=>FlipPages.hostedURL(n.getAttribute(a))).find(Boolean)||"待补图"+(i+1)).join("\n");
    links.oninput();
  };
  on("flipCopy",async()=>{
    try{
      const {html,count}=FlipPages.output(hosted(),theme());
      if(!count)throw Error("请先启用至少一组翻页。");
      if(html.includes("data:image/"))throw Error("当前模板还有内嵌装饰图，请改用无装饰的模板。");
      await navigator.clipboard.write([new ClipboardItem({"text/html":new Blob([html],{type:"text/html"})})]);
      notice.textContent=(book?"已复制整本相册。":"已复制，包含 "+count+" 组翻页。")+"请粘贴到空白图文并预览。";
    }catch(e){notice.textContent=e.message}
  });
  return {status};
})();
