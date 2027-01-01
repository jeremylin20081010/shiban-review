"use strict";
// Public article JSON is a separate format from a private workspace backup.
// The portable fields are shared with the web studio. The optional layout and
// per-block hints preserve richer native roles, template components and edits.
const ArticleIO=(()=>{
  const A=ShibanArticle,limit=128*1024*1024,maxFile=288*1024*1024;
  const portable={title:"heading",intro:"paragraph",meta:"paragraph",body:"paragraph",rule:"paragraph"};
  const builtinId=id=>builtin.some(t=>t.id===id)?id:"auto";
  const allowedAlign=a=>["center","right","left","justify"].includes(a)?a:"";
  const style=b=>({
    ...(b?.bold===true?{bold:true}:{}),
    ...(allowedAlign(b?.align)?{align:b.align}:{}),
    ...(Number.isFinite(b?.size)?{size:clamp(b.size,11,38)}:{}),
    ...(isColor(b?.color)?{color:b.color}:{})
  });
  function options(o={}){
    const result={};
    if(o?.templateMode==="source")result.templateMode="source";
    if(isColor(o?.color))result.color=o.color;
    if(Number.isFinite(o?.size))result.size=clamp(o.size,13,22);
    if(Number.isFinite(o?.line))result.line=clamp(o.line,1.35,2.6);
    if(o?.roleStyles)result.roleStyles=Object.fromEntries(Object.keys(roles).filter(k=>o.roleStyles[k]).map(k=>[k,style(o.roleStyles[k])]));
    return result;
  }
  // Retain measured runs. Rendering validates ranges and individual values again.
  function paragraphDetails(rows){
    if(!Array.isArray(rows))return;
    let chars=0,runs=0;
    const number=n=>Number.isFinite(n)?n:0;
    return rows.slice(0,2500).map(row=>{
      const text=typeof row?.text==="string"?row.text:"";
      const spans=Array.isArray(row?.runs)?row.runs:[];
      chars+=text.length;runs+=spans.length;
      if(chars>125000||runs>20000)throw Error("段落样式数据过大。");
      return {text,role:String(row?.role||"body").slice(0,30),align:allowedAlign(row?.align),
        ...(row?.background&&sourceColor(row.background)?{background:sourceColor(row.background)}:{}),
        indent:number(row?.indent),top:number(row?.top),bottom:number(row?.bottom),
        runs:spans.map(span=>({from:number(span?.from),to:number(span?.to),
          family:String(span?.family||"").slice(0,80),size:number(span?.size),
          color:String(span?.color||"").slice(0,50),weight:number(span?.weight),
          line:number(span?.line),tracking:number(span?.tracking)}))};
    });
  }
  function pack(d,t){
    const first=d.blocks[0]?.type==="title"?d.blocks[0]:null;
    const by=d.blocks[first?1:0]?.byline&&d.blocks[first?1:0].type==="credit"?d.blocks[first?1:0]:null;
    const original=d.original?WxArchive.validate(d.original):null;
    const urls=original?new Map([...WxArchive.map(original)].map(([src,data])=>[data,src])):null;
    const blocks=[];
    for(const b of d.blocks){
      if(b===first||b===by)continue;
      if(b.type==="image"){
        const src=urls?.get(b.src)||A.imageSrc(b.src);
        if(!src)throw Error("图片地址格式无效，请先替换该图。");
        blocks.push({type:"image",src,alt:String(b.alt||"").slice(0,1024),name:String(b.name||"图片").slice(0,256),
          w:b.w,h:b.h,autoPlace:b.autoPlace===true,anchored:b.anchored===true,...FlipPages.read(b.flip)});
        continue;
      }
      const type=b.listItem&&b.type==="body"?"list":portable[b.type]||b.type;
      const text=b.type==="rule"?b.text||"——":b.text;
      if(!text?.trim())throw Error("有一个空段落，请先补上文字或删除。");
      const x={type,text,...(type!==b.type&&type!=="list"?{nativeRole:b.type}:{}),...style(b)};
      if(type==="heading")x.level=b.level||2;
      if(type==="caption")for(const k of ["manualCount","photoCount"])if(Number.isInteger(b[k])&&b[k]>0)x[k]=b[k];
      blocks.push(x);
    }
    const layout={theme:builtinId(d.theme),options:options(d.options)};
    if(d.paragraphs)layout.paragraphs=paragraphDetails(d.paragraphs);
    if(first)layout.titleStyle=style(first);
    if(by)layout.authorStyle=style(by);
    if(t?.styles&&!t.design&&!builtin.includes(t)){
      layout.capture={name:String(t.name).slice(0,30),color:t.color,styles:safeStyles(t.styles),
        composition:safeComposition(t.composition),tree:TemplateTree.sanitize(t.tree)};
    }
    const result={schema:"shiban.article",version:1,title:first?.text||"",author:by?.text||"",blocks,layout};
    if(original){
      result.original=original;
      if(layout.options.templateMode==="source")layout.sourceRoles=1;
    }
    if(t?.design)result.template=A.validateTheme(t.design);
    A.normalize(result);
    return result;
  }
  function fromPage(reading){
    // Feed the same sequence to the native type classifier, keeping the
    // actual DOM position of every photo, without interpolating new photos.
    const rows=[],images=reading.assets||[];
    let photo=0;
    for(let i=0;i<=reading.rows.length;i++){
      while(photo<images.length&&images[photo].at===i){
        const item=images[photo++],src=A.imageSrc(item.src);
        if(src)rows.push({type:"image",name:"配图"+photo,src,w:item.w,h:item.h,alt:item.alt,anchored:true});
      }
      const r=reading.rows[i];if(!r)continue;
      const main=r.runs.reduce((v,n)=>!v||n.to-n.from>v.to-v.from?n:v,null);
      const rgb=main?.color?.match(/\d+/g);
      const ink=rgb?.length===3?"#"+rgb.map(x=>Number(x).toString(16).padStart(2,"0")).join(""):undefined;
      rows.push({text:r.text,hint:r.role==="list"?"":r.role,list:r.role==="list",withImage:r.withImage,
        center:r.align==="center",bold:main?.weight>=600&&r.runs.every(run=>run.weight>=600),size:main?.size,ink});
    }
    const blocks=classify(rows).map(b=>b.type==="slot"?{type:"caption",text:b.text}:b);
    repairSourceRoles(blocks,reading.rows);
    if(reading.author && !blocks.some(b=>b.text===reading.author)){
      blocks.splice(blocks[0]?.type==="title"?1:0,0,{type:"credit",text:reading.author,byline:true});
    }
    return pack({blocks,paragraphs:reading.rows,theme:"auto",options:{}},null);
  }
  function decode(input){
    if(input?.format==="shiban-v1")throw Error("这是拾版工程，请用原来的 .shiban 文件和「打开工程」。");
    if(Array.isArray(input))input={blocks:input};
    if(!input?.schema&&Array.isArray(input?.blocks)){
      const rows=input.blocks;
      const first=!input.title&&rows[0]?.type==="title"?rows[0]:null;
      input={...input,schema:"shiban.article",version:1,title:input.title||first?.text||"",
        blocks:rows.slice(first?1:0).map(b=>typeof b?.type==="string"&&Object.hasOwn(portable,b.type)?
          {...b,type:portable[b.type],nativeRole:b.type,text:b.type==="rule"?(b.text||"——"):b.text??b.content}:b)};
    }
    const article=A.normalize(input);
    const native=input?.schema==="shiban.article" && Array.isArray(input.blocks) && input.blocks.length===article.blocks.length;
    const layout=native?input.layout:null;
    const original=native&&input.original?WxArchive.validate(input.original):null;
    const assets=original?WxArchive.map(original):null;
    const blocks=[];
    if(article.title)blocks.push({type:"title",text:article.title,...style(layout?.titleStyle)});
    if(article.author)blocks.push({type:"credit",text:article.author,byline:true,...style(layout?.authorStyle)});
    for(const [i,b] of article.blocks.entries()){
      const extra=native?input.blocks[i]:null;
      if(b.type==="image"){
        const img={...b,name:typeof extra?.name==="string"?extra.name.slice(0,256):"配图"+(i+1),
          w:clamp(Number(extra?.w)||640,1,50000),h:clamp(Number(extra?.h)||420,1,50000),
          autoPlace:extra?.autoPlace===true,anchored:extra?.anchored!==false,...FlipPages.read(extra?.flip)};
        if(assets)img.src=assets.get(WxArchive.address(b.src))||b.src;
        blocks.push(img);continue;
      }
      const hint=extra?.nativeRole;
      const type=typeof hint==="string"&&Object.hasOwn(portable,hint)&&portable[hint]===b.type?hint:
        b.type==="paragraph"||b.type==="list"?"body":b.type;
      const item={type,text:b.text,...style(extra)};
      if(b.type==="list")item.listItem=true;
      if(type==="heading")item.level=b.level;
      if(type==="caption")for(const k of ["manualCount","photoCount"]){
        if(Number.isInteger(extra?.[k])&&extra[k]>0&&extra[k]<=6000)item[k]=extra[k];
      }
      blocks.push(item);
    }
    const paragraphs=paragraphDetails(layout?.paragraphs);
    let capture=layout?.capture;
    if(original&&paragraphs?.length&&layout?.options?.templateMode==="source"){
      const frames=WxArchive.recoverPaint(original,paragraphs);
      // Do not reclassify manual changes when reopening an edited article.
      if(layout.sourceRoles!==1)repairSourceRoles(blocks,paragraphs);
      if(frames.size&&capture?.tree){
        const tree=TemplateTree.recoverFrames(capture.tree,blocks,paragraphs,frames);
        if(tree)capture={...capture,tree};
      }
    }
    if(native)FlipPages.infer(blocks,!String(layout?.capture?.name||"").includes("全展开"));
    return {format:"shiban-v1",doc:{...(original?{original}:{}),name:article.title||"导入的图文",blocks,roleVersion:2,paragraphs,theme:builtinId(layout?.theme),options:options(layout?.options)},
      theme:article.template?{design:article.template}:capture};
  }
  function parse(raw,mode="auto"){
    if(typeof raw!=="string"||raw.length>maxFile)throw Error("请使用 288 MB 以内的文章。");
    const value=mode==="json"||mode==="auto"&&/^[\s\uFEFF]*[{\[]/.test(raw)?A.parseJSON(raw):A.ingest(raw,mode);
    if(value?.schema==="shiban.template")return {template:A.validateTheme(value)};
    const list=value?.news_item??value?.content?.news_item??value?.articles;
    if(value?.schema==="shiban.collection"){
      if(value.version!==1||!Array.isArray(value.articles)||!value.articles.length)throw Error("该合集没有可导入的文章或版本不受支持。");
      return value.articles.length===1?{value:value.articles[0],report:value.report}:{list:value.articles,report:value.report};
    }
    if(Array.isArray(list)&&list.length>1)return {list};
    return {value};
  }
  function remoteImages(d){
    return d.blocks.filter(b=>b.type==="image"&&!imageURL.test(b.src));
  }
  function origins(d){
    const hosts=new Set();
    for(const b of remoteImages(d)){
      const url=new URL(b.src);
      if(url.protocol!=="https:"||url.username||url.password||url.port||!url.hostname.includes(".")||
          /(?:\.local|\.localhost|\.internal|\.lan|\.\d+)$/i.test(url.hostname))
        throw Error("只能读取公开 HTTPS 图片。请先下载 JSON，替换非 HTTPS、临时或内网地址。");
      hosts.add("https://"+url.hostname+"/*");
    }
    if(hosts.size>35)throw Error("图片来源过多，请检查后分篇导入。");
    return [...hosts];
  }
  async function embed(p,signal,progress){
    const images=remoteImages(p.doc);
    if(!images.length)return;
    const sites=origins(p.doc);
    if(ext&&!await chrome.permissions.request({origins:sites}))throw Error("未获图片站点访问权限。可直接下载带原图地址的 JSON。");
    let total=0;
    const cache=new Map();
    for(const [i,b] of images.entries()){
      signal.throwIfAborted();
      progress(i+1,images.length);
      if(!cache.has(b.src)){
        const res=await fetch(b.src,{credentials:"omit",redirect:"error",referrerPolicy:"no-referrer",signal:AbortSignal.any([signal,AbortSignal.timeout(20000)])});
        const mime=res.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
        if(!res.ok||!/^image\/(png|jpeg|gif|webp|bmp|avif)$/.test(mime)||+res.headers.get("content-length")>32*1024*1024)
          throw Error("第 "+(i+1)+" 张外链图片无法读取。请检查原图权限或先导出 JSON。");
        const reader=res.body.getReader(),parts=[];let bytes=0;
        for(;;){
          const {done,value}=await reader.read();if(done)break;
          bytes+=value.length;
          if(bytes>32*1024*1024){await reader.cancel();throw Error("单张外链图片超过 32 MB。")}
          parts.push(value);
        }
        const image=await picture(new Blob(parts,{type:mime}),"网页配图"+(i+1)+"."+mime.slice(6));
        cache.set(b.src,image);
      }
      const photo=cache.get(b.src);
      total+=photo.src.length;
      if(total>limit)throw Error("图片数据过大，请分篇导入。");
      Object.assign(b,{src:photo.src,w:photo.w,h:photo.h});
    }
  }
  function file(value){
    const blob=new Blob([JSON.stringify(value,null,2)],{type:"application/json;charset=utf-8"});
    if(blob.size>maxFile)throw Error("JSON 超过 288 MB，请先压缩图片或导出拾版工程。");
    return blob;
  }
  return {pack,decode,parse,fromPage,remoteImages,origins,embed,file,limit,maxFile,paragraphDetails};
})();
