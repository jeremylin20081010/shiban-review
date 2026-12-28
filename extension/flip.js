"use strict";
// Pair metadata is data, never user-supplied SVG. Keep both original image blocks
// for editing, backups, review and clients which don't understand the extension.
const FlipPages=(()=>{
  const directions=["left","right","up","down"];
  function read(v){
    if(!v||typeof v.id!=="string"||!/^[a-zA-Z0-9_-]{1,40}$/.test(v.id)||!["a","b"].includes(v.side))return {};
    const flip={id:v.id,side:v.side};
    if(v.side==="a"){
      flip.direction=directions.includes(v.direction)?v.direction:"left";
      flip.duration=Number.isFinite(v.duration)?Math.max(150,Math.min(3000,Math.round(v.duration))):600;
      flip.enabled=v.enabled!==false;
      if(v.book&&typeof AlbumPages!=="undefined"){
        const book=AlbumPages.read(v.book);
        if(book)flip.book=book;
      }
    }
    return {flip};
  }
  // Legacy paired albums use e.g. 01a_cover.jpg followed by 01b_letter.jpg.
  // Only infer at import, so deletion or reordering can't pair unrelated pictures.
  function infer(blocks,enabled=true){
    const name=b=>b?.type==="image"&&!b.flip&&/^(\d{2,4})([ab])[_-].+/i.exec(b.name||"");
    for(let i=0;i<blocks.length-1;i++){
      const x=name(blocks[i]),y=name(blocks[i+1]);
      if(!x||!y||x[1]!==y[1]||x[2].toLowerCase()!=="a"||y[2].toLowerCase()!=="b")continue;
      const id=x[1];
      Object.assign(blocks[i],read({id,side:"a",enabled}));
      Object.assign(blocks[++i],read({id,side:"b"}));
    }
    return blocks;
  }
  function plan(blocks){
    const pairs=[],issues=[];
    if(!blocks.some(b=>b.type==="image"&&b.flip))return {pairs,issues,enabled:[]};
    const grouped=photoGroups(blocks).at;
    for(let i=0;i<blocks.length;i++){
      const a=blocks[i],b=blocks[i+1];
      if(a.type!=="image"||!a.flip)continue;
      const f=read(a.flip).flip;
      if(!f||f.side!=="a"||b?.type!=="image"||b.flip?.side!=="b"||b.flip.id!==f.id){
        issues.push(i+1);continue;
      }
      const dims=[a.w,a.h,b.w,b.h];
      if(!dims.every(n=>Number.isInteger(n)&&n>0&&n<=50000)||a.w!==b.w||a.h!==b.h||
        grouped.has(i)||grouped.has(i+1)||a.src===b.src){
        issues.push(i+1);
      }else pairs.push({...f,i});
      i++;
    }
    return {pairs,issues,enabled:pairs.filter(f=>f.enabled)};
  }
  function svg(a,b,settings){
    const f=read(settings).flip,w=a.w,h=a.h;
    if(!f||f.side!=="a"||![w,h].every(n=>Number.isInteger(n)&&n>0&&n<=50000)||w!==b.w||h!==b.h)
      throw Error("翻页图片尺寸不一致。");
    const to={left:(-w-1)+" 0",right:(w+1)+" 0",up:"0 "+(-h-1),down:"0 "+(h+1)}[f.direction];
    const img=(v,inside="")=>{
      const src=ShibanArticle.imageSrc(v.src);
      if(!src||!/^data:image\/|^https:\/\//.test(src))throw Error("请先完成翻页配图的导入。");
      return '<image width="'+w+'" height="'+h+'" preserveAspectRatio="none" href="'+escapeHTML(src)+'">'+inside+'</image>';
    };
    const motion='<animateTransform attributeName="transform" type="translate" from="0 0" to="'+to+
      '" dur="'+(f.duration/1000)+'s" begin="click" fill="freeze" restart="never" calcMode="spline" keyTimes="0;1" keySplines="0.3 0 0.2 1"></animateTransform>';
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+w+' '+h+'" width="100%" style="display:block;width:100%;height:auto;overflow:hidden;cursor:pointer;" aria-label="'+
      escapeHTML("点击翻页 · "+(a.alt||a.name||"正面")+" / "+(b.alt||b.name||"背面"))+'">'+img(b)+img(a,motion)+'</svg>';
  }
  function isAlbum(blocks){
    return !!blocks[0]?.flip?.book&&typeof AlbumPages!=="undefined"&&AlbumPages.has(blocks);
  }
  // Let the existing renderer choose each slot, then substitute only the generated
  // placeholders. An unbound slot is an error, never silently lose the reverse side.
  function output(doc,t){
    if(isAlbum(doc.blocks))return {html:AlbumPages.build(doc.blocks).svg,count:1};
    const {enabled}=plan(doc.blocks);
    if(!enabled.length)return {html:renderArticle(doc,t),count:0};
    const slots=new Map(enabled.map(f=>[f.i,f]));
    const blocks=[];
    for(let i=0;i<doc.blocks.length;i++){
      const b=doc.blocks[i];
      if(!slots.has(i)){blocks.push(b);continue}
      blocks.push({...b,src:"shiban-flip:"+i,flipSlot:true});
      i++;
    }
    const raw=renderArticle({...doc,blocks},t);
    const html=raw.replace(/<img\b[^>]*\ssrc="shiban-flip:(\d+)"[^>]*>/g,(_,key)=>{
      const i=Number(key),f=slots.get(i);
      if(!f)throw Error("翻页位置重复，请检查图组。");
      slots.delete(i);
      return svg(doc.blocks[i],doc.blocks[i+1],f);
    });
    if(slots.size)throw Error("模板未保留全部翻页位置，请更换模板或关闭翻页。");
    return {html,count:enabled.length};
  }
  function hostedURL(value){
    if(typeof value!=="string"||value.length>8192)return "";
    try{
      const u=new URL(value.trim().replace(/&amp;/g,"&"));
      if(!/^https?:$/.test(u.protocol)||u.username||u.password||u.port||u.pathname.length<2||
          !/^(?:mmbiz[a-z0-9-]*|mmecoa)\.(?:qpic|qlogo)\.cn$/i.test(u.hostname))return "";
      u.protocol="https:";return u.href;
    }catch{return ""}
  }
  return {read,infer,plan,svg,output,hostedURL,isAlbum};
})();
