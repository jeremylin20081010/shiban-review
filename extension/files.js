"use strict";
const isPicture=f=>/\.(?:jpg|jpeg|png|gif|webp|avif|bmp)$/i.test(f.name);
const isManuscript=f=>/\.(?:docx|txt|md)$/i.test(f.name);
const byName=(a,b)=>a.name.localeCompare(b.name,"zh-CN",{numeric:true});
const imageURL=/^data:image\/(?:jpeg|png|gif|webp|bmp|avif);base64,[a-zA-Z0-9+/]+=*$/;
function toData(blob){
  return new Promise((resolve,reject)=>{
    let r=new FileReader();
    r.onload=()=>resolve(r.result);r.onerror=()=>reject(new Error("图片读取失败"));r.readAsDataURL(blob);
  });
}
function sampleCameraFile(photo,img){
  // Read the imported file at low resolution. No access to the screen or
  // to page content. Reject logos, flat fills and transparent artwork.
  if(!/^(?:img|dscf?|dji|pxl|image|相片|照片)?[_ -]?\d{2,8}$/i.test(filename(photo.name)))return;
  const canvas=document.createElement("canvas");canvas.width=canvas.height=32;
  const ctx=canvas.getContext("2d");if(!ctx)return;
  ctx.drawImage(img,0,0,32,32);
  const data=ctx.getImageData(0,0,32,32).data,hist=new Float32Array(64),tiles=new Float32Array(16);
  let avg=0,sq=0;
  for(let j=0;j<1024;j++){
    const offset=j*4,r=data[offset],g=data[offset+1],b=data[offset+2];
    if(data[offset+3]<240)return;
    const light=(r*3+g*6+b)/10;
    avg+=light/1024;sq+=light*light/1024;
    hist[(r>>6)*16+(g>>6)*4+(b>>6)]+=1/1024;
    tiles[(j>>8)*4+((j%32)>>3)]+=light/64;
  }
  if(sq-avg*avg>=400&&Math.max(...hist)<.76)photoSamples.set(photo,{hist,tiles});
}
async function picture(blob,name=blob.name){
  if(blob.size>32*1024*1024)throw new Error(name+" 超过 32 MB");
  const ext=name.split(".").pop().toLowerCase().replace(/^jpg$/,"jpeg");
  if(!isPicture({name}))throw new Error("暂不支持 "+name+"，请转为 PNG 或 JPG");
  const file=new Blob([blob],{type:"image/"+ext});
  const src=await toData(file);
  let img=new Image();img.src=src;
  try{await img.decode()}catch{throw new Error("无法读取图片 "+name)}
  let w=img.naturalWidth,h=img.naturalHeight;
  if(!w||!h||w*h>8e7)throw new Error(name+" 的像素尺寸过大或无效");
  let data=src;
  if(ext!=="gif"&&(w>1600||h>4000||file.size>1800000||["bmp","avif"].includes(ext))){
    let k=Math.min(1600/w,4000/h,1);
    const canvas=document.createElement("canvas");
    canvas.width=Math.max(1,Math.round(w*k));canvas.height=Math.max(1,Math.round(h*k));
    canvas.getContext("2d").drawImage(img,0,0,canvas.width,canvas.height);
    data=canvas.toDataURL(ext==="png"?"image/png":"image/jpeg",.9);
  }
  if(!imageURL.test(data))throw new Error(name+" 不能转换成安全的图片格式");
  const photo={type:"image",src:data,name,w,h};
  if(blob.name)try{sampleCameraFile(photo,img)}catch{/* Optional evidence only. */}
  return photo;
}
async function docx(file,warnings,textOnly=false){
  const zip=await JSZip.loadAsync(await file.arrayBuffer());
  const parts=Object.values(zip.files);
  if(parts.length>5000||parts.reduce((n,f)=>n+(f._data?.uncompressedSize||0),0)>240*1024*1024)throw new Error("Word 解压后过大，请分稿导入。");
  const all=(node,name)=>node?[...node.getElementsByTagNameNS("*",name)]:[];
  const one=(node,name)=>node?.getElementsByTagNameNS("*",name)[0];
  function attr(node,name){
    return node&&[...node.attributes].find(a=>a.localName===name)?.value;
  }
  async function xml(key){
    let f=zip.file(key);if(!f)return null;
    let raw=await f.async("string");
    if(/<!DOCTYPE|<!ENTITY/i.test(raw))throw new Error("不支持含有自定义实体的 Word。");
    let d=new DOMParser().parseFromString(raw,"application/xml");
    if(d.querySelector("parsererror"))throw new Error("Word 的 XML 结构有误。");
    return d;
  }
  const doc=await xml("word/document.xml");
  if(!doc)throw new Error("文件缺少 Word 正文，请另存为普通 .docx。");
  let rels=new Map(),styles=new Map(),cache=new Map();
  for(let r of all(await xml("word/_rels/document.xml.rels"),"Relationship")){
    if(r.getAttribute("TargetMode")==="External")continue;
    const path=r.getAttribute("Target");
    if(!path)continue;
    rels.set(r.getAttribute("Id"),decodeURIComponent(new URL(path,"https://word.local/word/document.xml").pathname.slice(1)));
  }
  const styleDoc=await xml("word/styles.xml");
  function typography(pr){
    const color=attr(one(pr,"color"),"val");
    return {size:Number(attr(one(pr,"sz"),"val"))/2||undefined,ink:/^[\da-f]{6}$/i.test(color)?"#"+color.toLowerCase():undefined};
  }
  const defaults=typography(one(styleDoc,"rPrDefault"));
  const noteStyle=/footnote\s*text|endnote\s*text|shibannote|脚注|尾注|注释|附注|备注|^notes?$/i;
  let defaultId;
  for(let s of all(styleDoc,"style")){
    const name=attr(one(s,"name"),"val")||"";
    const level=Number(attr(one(s,"outlineLvl"),"val"));
    const id=attr(s,"styleId");
    if(attr(s,"type")==="paragraph"&&attr(s,"default")==="1")defaultId=id;
    const hint=noteStyle.test(name)||noteStyle.test(id)?"note":/caption|题注|图注/i.test(name)?"caption":/quote|引用/i.test(name)?"quote":/^(title|标题)$/i.test(name)?"title":/heading|标题/i.test(name)||level<=5?"heading":"";
    styles.set(id,{hint,base:attr(one(s,"basedOn"),"val"),...typography(one(s,"rPr"))});
  }
  function getStyle(id){
    const result={};
    for(let i=0;id&&styles.has(id)&&i<16;i++){
      const s=styles.get(id);
      result.hint||=s.hint;result.size||=s.size;result.ink||=s.ink;
      id=s.base;
    }
    return result;
  }
  const numbers=await xml("word/numbering.xml"),defs=new Map(),sequences=new Map();
  for(const a of all(numbers,"abstractNum")){
    const levels=new Map();
    for(const level of all(a,"lvl")){
      levels.set(+attr(level,"ilvl"),{start:Number(attr(one(level,"start"),"val")||1),fmt:attr(one(level,"numFmt"),"val"),pattern:attr(one(level,"lvlText"),"val")});
    }
    defs.set(attr(a,"abstractNumId"),levels);
  }
  for(const n of all(numbers,"num")){
    sequences.set(attr(n,"numId"),{levels:defs.get(attr(one(n,"abstractNumId"),"val")),values:[]});
  }
  function prefix(num){
    const seq=sequences.get(attr(one(num,"numId"),"val"));
    const lv=Number(attr(one(num,"ilvl"),"val")||0),def=seq?.levels?.get(lv);
    if(!def||!Number.isInteger(lv)||lv<0||lv>9||def.fmt==="bullet")return "• ";
    if(def.fmt==="none")return "";
    const a=seq.values;a.length=lv+1;a[lv]=(a[lv]??def.start-1)+1;
    return (def.pattern||"%1.").replace(/%([1-9])/g,(_,v)=>{
      const i=Number(v)-1,value=a[i]||1,fmt=seq.levels.get(i)?.fmt;
      if(fmt==="decimalZero")return String(value).padStart(2,"0");
      if(value>0&&value<=26&&/^(lower|upper)Letter$/.test(fmt))return String.fromCharCode((fmt==="upperLetter"?64:96)+value);
      if(value>0&&value<=10&&/^chinese/.test(fmt))return "一二三四五六七八九十"[value-1];
      return String(value);
    })+" ";
  }
  const rows=[],notes=new Map(),references=new Map();
  for(const kind of ["footnote","endnote"]){
    if(!one(doc,kind+"Reference"))continue;
    for(const entry of all(await xml("word/"+kind+"s.xml"),kind)){
      if(attr(entry,"type")&&attr(entry,"type")!=="normal")continue;
      notes.set(kind+attr(entry,"id"),entry);
    }
  }
  let tables=0,missing=0;
  async function paragraph(p,noteMarker=null){
    const props=one(p,"pPr"),st=attr(one(props,"pStyle"),"val");
    const base=getStyle(st||defaultId);
    const hint=noteMarker!==null||noteStyle.test(st)?"note":base.hint||(/^(caption|题注|图注)/i.test(st)?"caption":/^(Heading|标题)\d+$/i.test(st)?"heading":st==="Title"?"title":"");
    const center=attr(one(props,"jc"),"val")==="center",num=one(props,"numPr"),list=!!num&&attr(one(num,"numId"),"val")!=="0";
    let marker=noteMarker??(list?prefix(num):"");
    let s="",boldLetters=0;
    const sizes=new Map(),colors=new Map();
    const common=m=>[...m].sort((a,b)=>b[1]-a[1])[0]?.[0];
    function flush(){
      s=s.trim();
      if(s){rows.push({text:marker+s,hint,center,list,bold:boldLetters>=s.length*.72,size:common(sizes),ink:common(colors)});marker=""}
      s="";boldLetters=0;sizes.clear();colors.clear();
    }
    async function visit(node){
      const t=node.localName;
      if(["del","moveFrom","pPr","rPr","instrText","fallback","Fallback"].includes(t))return;
      if(t==="t"&&node.namespaceURI===p.namespaceURI){
        const text=node.textContent; s+=text;
        const pr=one(node.parentNode,"rPr"),b=one(pr,"b");
        if(b&&!/^(false|0|off)$/i.test(attr(b,"val")||""))boldLetters+=text.length;
        const run=typography(pr),character=getStyle(attr(one(pr,"rStyle"),"val"));
        const size=run.size||character.size||base.size||defaults.size,ink=run.ink||character.ink||base.ink||defaults.ink||"#000000";
        if(size)sizes.set(size,(sizes.get(size)||0)+text.length);
        colors.set(ink,(colors.get(ink)||0)+text.length);
        return;
      }
      if(t==="footnoteReference"||t==="endnoteReference"){
        const key=t.replace("Reference","")+attr(node,"id");
        if(noteMarker!==null||!notes.has(key))return;
        if(!references.has(key))references.set(key,"["+ (references.size+1) +"]");
        if(attr(node,"customMarkFollows")!=="1")s+=references.get(key);
        return;
      }
      if(t==="br"||t==="cr"){flush();return}
      if(t==="tab"){s+="  ";return}
      if(t==="blip"||t==="imagedata"){
        if(textOnly)return;
        const id=attr(node,"embed")||attr(node,"id");
        const path=rels.get(id),f=path&&zip.file(path);flush();
        if(!f){missing++;return}
        try{
          if(!cache.has(id))cache.set(id,await picture(new Blob([await f.async("uint8array")]),path.split("/").pop()));
          rows.push({...cache.get(id)});
        }catch(err){warnings.push(err.message)}
        return;
      }
      for(const ch of node.children)await visit(ch);
    }
    await visit(p);flush();
  }
  async function walk(el){
    if(el.localName==="p"){await paragraph(el);return}
    if(el.localName==="tbl")tables++;
    if(["del","Fallback"].includes(el.localName))return;
    for(let ch of el.children)await walk(ch);
  }
  await walk(one(doc,"body"));
  for(const [key,mark] of references){
    const start=rows.length;
    for(const p of all(notes.get(key),"p"))await paragraph(p,rows.length===start?mark+" ":"");
  }
  if(references.size)warnings.push("已将 "+references.size+" 条脚注或尾注按引用顺序排在文末。");
  if(tables)warnings.push(tables+" 个表格已按单元格顺序转为段落。");
  if(missing)warnings.push(missing+" 张外链或缺失的图片未导入。");
  return rows;
}
async function readDraft(file,warnings,textOnly=false){
  if(file.size>80*1024*1024)throw new Error("单份文稿请控制在 80 MB 以内。");
  if(/\.docx$/i.test(file.name))return docx(file,warnings,textOnly);
  const data=await file.arrayBuffer();
  let text;
  try{text=new TextDecoder("utf-8",{fatal:true}).decode(data)}catch{
    const sig=new Uint8Array(data,0,2);
    text=new TextDecoder(sig[0]===255&&sig[1]===254?"utf-16le":"gb18030").decode(data);
  }
  return plain(text);
}
function download(blob,name){
  const a=document.createElement("a");
  a.href=URL.createObjectURL(blob);a.download=name.replace(/[<>:"/\\|?*\x00-\x1f]/g,"_");
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
}
function addImages(zip,blocks){
  let n=0;
  for(let b of blocks)if(b.type==="image"){
    zip.file(String(++n).padStart(2,"0")+"."+b.src.split(/[;/]/)[1].replace("jpeg","jpg"),b.src.split(",")[1],{base64:true});
  }
}
async function wordExport(d,theme){
  d=displayDraft(d,theme);
  const zip=new JSZip(),rels=[],media=zip.folder("word/media");
  const styles={};
  for(const [key,style] of Object.entries(styleMap(theme,d.options))){
    const css=document.createElement("p").style;css.cssText=style;
    styles[key]={size:parseFloat(css.fontSize),align:css.textAlign,bold:+css.fontWeight>=600,
      color:css.color.match(/\d+/g)?.slice(0,3).map(x=>Number(x).toString(16).padStart(2,"0")).join("")};
  }
  addImages(media,d.blocks);
  const ns="http://schemas.openxmlformats.org/";
  const wn=ns+"wordprocessingml/2006/main",rn=ns+"officeDocument/2006/relationships",pn=ns+"package/2006/relationships";
  const a=ns+"drawingml/2006/",c=(d.options.color||theme.color).slice(1);
  const groups=photoGroups(d.blocks).at;
  const keep=index=>groups.has(index)&&index+1<groups.get(index).end;
  let count=0;
  const body=d.blocks.map((b,index)=>{
    if(b.type==="image"){
      const ext=b.src.split(/[;/]/)[1].replace("jpeg","jpg"),i=++count;
      const w=Math.round(Math.min(5300000,(b.w||640)*9525,7700000*(b.w||640)/(b.h||420))),h=Math.round(w*(b.h||420)/(b.w||640));
      rels.push(`<Relationship Id="img${i}" Type="${rn}/image" Target="media/${String(i).padStart(2,"0")}.${ext}"/>`);
      return `<w:p><w:pPr>${keep(index)?"<w:keepNext/>":""}<w:jc w:val="center"/></w:pPr><w:r><w:drawing><wp:inline><wp:extent cx="${w}" cy="${h}"/><wp:docPr id="${i}" name="Image ${i}"/><a:graphic><a:graphicData uri="${a}picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${i}" name="Image ${i}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="img${i}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${w}" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
    }
    const key=b.type,level=key==="title"?0:key==="heading"?1:null;
    const align=b.align||styles[key].align||"left";
    const runs=inlineParts(b).map(part=>{
      const style=styles[part.note?"note":key];
      const size=Math.round(1.5*((!part.note&&b.size)||style.size||d.options.size||16));
      const color=(!part.note&&b.color?.slice(1))||style.color||c;
      const txt=escapeHTML(part.text).replaceAll("\n","</w:t><w:br/><w:t>");
      return `<w:r><w:rPr>${level!==null||b.bold||style.bold?"<w:b/>":""}<w:color w:val="${color}"/><w:sz w:val="${size}"/></w:rPr><w:t xml:space="preserve">${txt}</w:t></w:r>`;
    }).join("");
    return `<w:p><w:pPr>${key==="note"?'<w:pStyle w:val="ShibanNote"/>':key==="caption"?'<w:pStyle w:val="Caption"/><w:keepLines/>':""}${keep(index)?"<w:keepNext/>":""}<w:spacing w:after="160" w:line="390" w:lineRule="auto"/><w:jc w:val="${align==="justify"?"both":align}"/>${level!==null?'<w:outlineLvl w:val="'+level+'"/>':""}</w:pPr>${runs}</w:p>`;
  }).join("");
  rels.push(`<Relationship Id="styles" Type="${rn}/styles" Target="styles.xml"/>`);
  zip.file("word/styles.xml",`<w:styles xmlns:w="${wn}"><w:style w:type="paragraph" w:styleId="ShibanNote"><w:name w:val="注释"/></w:style><w:style w:type="paragraph" w:styleId="Caption"><w:name w:val="图注"/></w:style></w:styles>`);
  zip.file("word/document.xml",`<w:document xmlns:w="${wn}" xmlns:r="${rn}" xmlns:wp="${a}wordprocessingDrawing" xmlns:a="${a}main" xmlns:pic="${a}picture"><w:body>${body}<w:sectPr/></w:body></w:document>`);
  zip.file("_rels/.rels",`<Relationships xmlns="${pn}"><Relationship Id="doc" Type="${rn}/officeDocument" Target="word/document.xml"/></Relationships>`);
  zip.file("word/_rels/document.xml.rels",`<Relationships xmlns="${pn}">${rels.join("")}</Relationships>`);
  zip.file("[Content_Types].xml",`<Types xmlns="${ns}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${["jpg","png","webp","gif"].map(ext=>'<Default Extension="'+ext+'" ContentType="image/'+(ext==="jpg"?"jpeg":ext)+'"/>').join("")}<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`);
  return zip.generateAsync({type:"blob"});
}
