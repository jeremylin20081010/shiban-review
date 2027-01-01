"use strict";
// Runs in the isolated extension world, or on a sanitized paste. Store geometry,
// role names and bounded decoration assets. Never copy source text, links or HTML.
function readStaticVector(svg){
  const shapes=[];
  const allowed=new Set(["path","rect","circle","ellipse","line","polygon","polyline"]);
  for(const el of svg.querySelectorAll("path,rect,circle,ellipse,line,polygon,polyline")){
    if(!allowed.has(el.localName)||el.closest("defs,mask,clipPath,foreignObject"))continue;
    const props={};
    for(const k of ["d","x","y","width","height","x1","y1","x2","y2","r","rx","ry","cx","cy","points","stroke-width","opacity","transform"]){
      const v=el.getAttribute(k);if(v&&v.length<=12000)props[k]=v;
    }
    for(const k of ["stroke","fill"]){
      const s=el.ownerDocument.defaultView?.getComputedStyle(el);
      const v=s?.[k]||el.getAttribute(k)||el.parentElement.getAttribute(k);
      if(v&&!v.includes("url("))props[k]=v;
    }
    shapes.push({tag:el.localName,props});
    if(shapes.length>=80)break;
  }
  if(!shapes.length)return null;
  return {view:svg.getAttribute("viewBox")||"0 0 "+(parseFloat(svg.getAttribute("width"))||32)+" "+(parseFloat(svg.getAttribute("height"))||32),shapes};
}
function captureComponentTree({root,css,samples,byNode,images,elements,coverage,typeStyle,boxAt,given,icon}){
  const nodes=new Set(elements);nodes.add(root);
  const content=new Map(samples.map(x=>[x.node,x]));
  const pictures=new Map(images.map(x=>[x.el,x]));
  const assets=[],pending=[],assetKeys=new Map(),raster=/^data:image\/(?:png|jpeg|webp|gif);base64,[a-zA-Z0-9+/]+=*$/i;
  let missed=0,count=0,bytes=0,primary=-1,omitted=0;
  const px=(n,max=128)=>Math.round(Math.min(max,Math.max(-max,parseFloat(n)||0))*10)/10;
  const percent=v=>/^[-+]?(?:\d{1,3}\.)?\d+%$/.test(v);
  const validImage=s=>s&&s.length<=360000&&raster.test(s);
  function encode(img){
    if(!img.naturalWidth||img.naturalWidth*img.naturalHeight>16e6)return "";
    const k=Math.min(1,720/Math.max(img.naturalHeight,img.naturalWidth)),canvas=document.createElement("canvas");
    canvas.width=Math.max(1,Math.round(img.naturalWidth*k));canvas.height=Math.max(1,Math.round(img.naturalHeight*k));
    canvas.getContext("2d").drawImage(img,0,0,canvas.width,canvas.height);
    return canvas.toDataURL("image/png");
  }
  function save(id,src){
    if(!validImage(src)||bytes+src.length>3200000){missed++;return}
    bytes+=src.length;assets[id]=src;
  }
  async function load(id,href){
    try{
      const url=new URL(href);
      if(url.protocol!=="https:"||url.port||url.username||url.password||!/(^|\.)(xiumi\.us|qpic\.cn)$/i.test(url.hostname))throw Error();
      const res=await fetch(url.href,{credentials:"omit",redirect:"error",referrerPolicy:"no-referrer",cache:"force-cache",signal:AbortSignal.timeout(3000)});
      if(!res.ok||!/^image\/(png|jpeg|webp|gif)\b/i.test(res.headers.get("content-type")||"")||+res.headers.get("content-length")>1600000)throw Error();
      const blob=await res.blob();if(blob.size>1600000)throw Error();
      const tmp=URL.createObjectURL(blob);
      try{const img=new Image();img.src=tmp;await img.decode();save(id,encode(img))}
      finally{URL.revokeObjectURL(tmp)}
    }catch{missed++}
  }
  function store(pic){
    const key=pic.url||pic.el;
    if(assetKeys.has(key))return assetKeys.get(key);
    if(assets.length>=32){missed++;return -1}
    const id=assets.push("")-1;assetKeys.set(key,id);
    if(validImage(pic.url))save(id,pic.url);
    else{
      let src="";
      if(pic.img&&pic.el.complete)try{src=encode(pic.el)}catch{}
      if(src)save(id,src);
      else if(!given&&/^https:\/\//i.test(pic.url)&&pending.length<16)pending.push(load(id,pic.url));
      else missed++;
    }
    return id;
  }
  function style(el,graphic=false,pseudo=null){
    const s=pseudo||css(el),inline=pseudo?{}:el.style;
    let out="";const set=(k,v)=>{if(v&&v!=="normal"&&v!=="none")out+=k+":"+v+";"};
    const box=boxAt(el);
    if(!pseudo)out+=box.edges+box.radius+box.padding;
    else for(const side of ["top","right","bottom","left"]){
      const border=s.getPropertyValue("border-"+side);
      if(parseFloat(border))set("border-"+side,border);
    }
    if(s.borderRadius.includes("%"))set("border-radius",s.borderRadius);
    if(!pseudo&&inline.padding?.includes("%"))set("padding",inline.padding);
    if(s.backgroundColor!=="rgba(0, 0, 0, 0)")set("background-color",s.backgroundColor);
    if(/^(?:repeating-)?(?:linear|radial|conic)-gradient\(/.test(s.backgroundImage)&&!s.backgroundImage.includes("url("))set("background-image",s.backgroundImage);
    if(s.boxShadow!=="none")set("box-shadow",s.boxShadow);
    if(+s.opacity>0&&+s.opacity<1)set("opacity",s.opacity);
    if(["hidden","clip"].includes(s.overflow)&&!coverage.has(el))set("overflow",s.overflow);
    const margin=["Top","Right","Bottom","Left"].map(k=>{
      const m=inline["margin"+k];return m==="auto"||percent(m)?m:px(s["margin"+k],80)+"px";
    });
    if(margin.some(v=>v!=="0px"))set("margin",margin.join(" "));
    else if(!pseudo&&el.matches("p,h1,h2,h3,h4,h5,h6,figcaption"))set("margin","0");
    if(["inline","inline-block","inline-flex","flex","grid","inline-grid","table","table-row","table-cell","list-item"].includes(s.display))set("display",s.display);
    if(s.display.includes("flex")||s.display.includes("grid")){
      for(const k of ["flex-direction","flex-wrap","justify-content","align-items","align-content","row-gap","column-gap"])set(k,s.getPropertyValue(k));
      if(s.display.includes("grid")){
        const cols=s.gridTemplateColumns.split(/\s+/).length;
        set("grid-template-columns",inline.gridTemplateColumns||"repeat("+Math.min(8,cols)+",minmax(0,1fr))");
      }
    }
    const parent=el.parentElement,parentStyle=parent&&css(parent);
    if(parentStyle?.display.includes("flex")){
      set("flex",inline.flex||s.flex);set("align-self",s.alignSelf);set("min-width","0");
    }
    if(s.order!=="0")set("order",s.order);
    if(s.verticalAlign!=="baseline")set("vertical-align",s.verticalAlign);
    if(["center","right","left","justify","-webkit-center"].includes(s.textAlign))set("text-align",s.textAlign.replace("-webkit-",""));
    if(inline.width&&inline.width!=="auto")set("width",inline.width);
    else if(graphic&&parseFloat(s.width)>0)set("width",px(s.width,900)+"px");
    else if(!graphic&&parent&&el.offsetWidth>0&&s.display==="block"&&!parentStyle.display.includes("flex")&&!parentStyle.display.includes("grid")&&s.marginLeft==="0px"&&s.marginRight==="0px"){
      const available=parent.clientWidth-parseFloat(parentStyle.paddingLeft)-parseFloat(parentStyle.paddingRight);
      if(el.offsetWidth<.94*available)set("width",Math.round(10000*el.offsetWidth/available)/100+"%");
    }
    if(inline.maxWidth&&inline.maxWidth!=="none")set("max-width",inline.maxWidth);
    if(graphic&&el.tagName!=="IMG"&&parseFloat(s.height)>0)set("height",px(s.height,360)+"px");
    if(inline.aspectRatio&&inline.aspectRatio!=="auto")set("aspect-ratio",inline.aspectRatio);
    if(s.position==="relative"||s.position==="absolute"&&graphic){
      set("position",s.position);
      for(const side of ["top","bottom","left","right"])if(inline[side]&&inline[side]!=="auto")set(side,inline[side]);
      if(s.zIndex!=="auto")set("z-index",String(px(s.zIndex,8)));
    }
    if(graphic&&s.transform!=="none")set("transform",inline.transform||s.transform);
    // Paired label frames often counter-skew the text inside a slanted panel.
    else if(/^skew[XY]?\(-?(?:[0-9]|[12]\d|30)(?:\.\d+)?deg\)$/i.test(inline.transform))set("transform",inline.transform);
    if(graphic&&s.clipPath?.startsWith("polygon("))set("clip-path",s.clipPath);
    if(s.backgroundImage.includes("url(")||el.dataset?.shibanArt){
      set("background-position",s.backgroundPosition);set("background-repeat",s.backgroundRepeat);set("background-size",s.backgroundSize);
    }
    if(el.tagName==="IMG"&&["contain","cover"].includes(s.objectFit))set("object-fit",s.objectFit);
    return out;
  }
  const headings=new Set();
  for(const x of samples)if(x.type==="heading"||x.type==="title"){
    for(let p=x.node;p&&p!==root&&(coverage.get(p)||0)<=1;p=p.parentElement)headings.add(p);
  }
  // A small thumbnail in a grid is still a replaceable photograph. Repeated
  // separators, header marks and backgrounds behind text are decoration.
  function artwork(pic){
    const {el,w,h,img,small}=pic;
    if(el.closest("figure")&&!headings.has(el.parentElement))return false;
    if(!img&&(coverage.has(el)||headings.has(el.parentElement)))return true;
    const explicit=/\b(icon|ornament|divider|decoration|logo|separator)\b/i.test(el.getAttribute("class")||"");
    if(explicit||el.closest('[aria-hidden="true"]')||w>0&&h>0&&h<=54&&w/h>=4)return true;
    if(pic===icon||samples.some(x=>x.icon===pic&&x.type==="heading"))return true;
    if(small){
      for(let p=el;p&&p!==root;p=p.parentElement){
        if(headings.has(p))return true;
        if(coverage.has(p))break;
      }
      if(el.parentElement?.querySelectorAll("img").length>1)return false;
      return w<=54&&h<=58;
    }
    return !img&&h>0&&h<=60;
  }
  const headNodes=new Set(samples.filter(x=>x.type==="heading").map(x=>x.node));
  const firstHeading=samples.find(x=>x.type==="heading");
  const slot=x=>x===firstHeading&&headNodes.size>1&&/^(?:导语|编者按|前言|引言|按语)\s*[:：]?$/.test(x.t)?"leadLabel":x.type;
  function typography(x){
    const s=css(x.e);
    let rules=typeStyle(x,true);
    const fonts=s.fontFamily.split(",").map(v=>v.trim().replace(/^["']|["']$/g,"")).filter(v=>/^[\p{Script=Han}A-Za-z0-9 _-]{1,64}$/u.test(v)).slice(0,12);
    if(fonts.length)rules+="font-family:"+fonts.join(",")+";";
    if(/^\d{1,4}$/.test(s.fontWeight))rules+="font-weight:"+s.fontWeight+";";
    if(/^(underline|line-through)$/.test(s.textDecorationLine))rules+="text-decoration-line:"+s.textDecorationLine+";";
    return rules;
  }
  const numbers=new Map();
  for(const [el,item] of byNode){
    const t=item.label.trim(),m=t.match(/^(?:(PART|Part|NO\.?|No\.?)\s*)?(\d{1,3})$/);
    if(!m)continue;
    const next=samples.find(x=>x.pos>item.pos);
    if(!next||!headNodes.has(next.node)||next.pos-item.pos>40)continue;
    numbers.set(el,{prefix:m[1]?.toUpperCase().startsWith("P")?"PART":m[1]?"NO.":"",digits:m[2].startsWith("0")?m[2].length:1});
    content.delete(el);
  }
  function pseudo(el,name){
    if(given)return null;
    const s=getComputedStyle(el,"::"+name);
    if(s.display==="none"||!['""',"''"].includes(s.content))return null;
    const rules=style(el,true,s);
    return rules?{tag:"span",style:rules,decor:true}:null;
  }
  function visit(el,depth){
    if(depth>64||++count>6000)throw new Error("too-large");
    if(el.localName==="svg"||el.shibanDrawing){
      if(css(el).display==="none"||css(el).visibility==="hidden"||css(el).opacity==="0")return null;
      const drawing=el.shibanDrawing||readStaticVector(el);
      if(!drawing){omitted++;return null}
      return {tag:"img",style:style(el,true),drawing};
    }
    if(!nodes.has(el))return null;
    if(el.matches("iframe,video,audio,canvas,object,embed,input,textarea,form")){omitted++;return null}
    const x=content.get(el),pic=pictures.get(el),num=numbers.get(el);
    if(pic?.img){
      if(!artwork(pic))return {tag:"img",role:"image",style:style(el)};
      const id=store(pic);if(pic===icon)primary=id;
      return {tag:"img",art:id,style:style(el,true)};
    }
    const tag=el===root?"section":el.matches("span,strong,b,em,i,small")?"span":el.matches("p,h1,h2,h3,h4,h5,h6,figcaption")?"p":"section";
    const node={tag,style:"",children:[]};
    if(pic&&!pic.img){
      if(artwork(pic)){node.back=store(pic);if(pic===icon)primary=node.back}
      else if(!x&&!coverage.get(el)){
        // A photograph represented as a zero-height box with percentage
        // padding needs no spacer once replaced with an actual image.
        node.role="image";node.tag="img";node.style=style(el).replace(/padding:[^;]+;/g,"");
        if(pic.w>0&&pic.h>0&&css(el).backgroundSize==="cover")node.style+="object-fit:cover;aspect-ratio:"+Math.round(pic.w)+" / "+Math.round(pic.h)+";";
        return node;
      }
    }
    if(num){
      node.role="number";node.num=num;
      const s=css(el);node.style=style(el)+"font-size:"+px(s.fontSize,64)+"px;color:"+s.color+";font-weight:"+s.fontWeight+";";return node;
    }
    const before=pseudo(el,"before");if(before)node.children.push(before);
    let placed=false;
    function put(){
      if(!x||placed)return;
      placed=true;
      let leaf={tag:"text",role:slot(x),style:typography(x),explicit:x.node.matches("h1,h2,h3,h4,h5,h6")};
      // A title's painted line or background may live inside its paragraph.
      // Preserve the painted inline ancestors, but only one editable text slot.
      if(x.type==="heading"||x.type==="title"){
        for(let p=x.e;p&&p!==el&&el.contains(p);p=p.parentElement){
          const paint=style(p);
          if(/border-|background-(?:color|image)|box-shadow:|padding:/.test(paint)){
            leaf={tag:"span",style:paint,children:[leaf]};
          }
        }
      }
      node.children.push(leaf);
    }
    for(const child of el.childNodes){
      if(child.nodeType===3){if(child.data.trim())put();continue}
      if(child.nodeType!==1||child.matches("br,script,style,template,button,noscript"))continue;
      const counter=x?.type==="heading"&&!placed&&child!==x.e&&child.textContent.trim().match(/^(?:PART\s*)?(\d{1,3})$/i);
      if(counter){
        const s=css(child);
        node.children.push({tag:"span",role:"number",num:{prefix:/PART/i.test(counter[0])?"PART":"",digits:counter[1].startsWith("0")?counter[1].length:1},style:style(child)+"color:"+s.color+";font-size:"+s.fontSize+";font-weight:"+s.fontWeight+";"});
        continue;
      }
      if(x&&child.contains(x.e)&&!coverage.has(child))put();
      const sub=visit(child,depth+1);
      if(sub)node.children.push(sub);
    }
    put();
    const after=pseudo(el,"after");if(after)node.children.push(after);
    const graphic=!node.children.length&&!x&&!byNode.has(el)&&!el.textContent.trim();
    if(el===root){
      node.style=given?"":style(el).replace(/(?:^|;)(?:width|margin|max-width):[^;]+;/g,";");
    }else node.style=style(el,graphic);
    if(!node.children.length&&node.back==null){
      if(!graphic||!/(?:border-(?:left|right|top|bottom):|background-|box-shadow:|height:)/.test(node.style))return null;
      node.decor=true;
    }
    if(x&&node.children.length===1&&node.children[0].tag==="text"){
      node.role=slot(x);node.textStyle=node.children[0].style;node.explicit=node.children[0].explicit;
      node.children=[];
    }
    if(!x&&node.children.length===1&&!node.style&&node.back==null&&el!==root&&tag==="span")return node.children[0];
    return node;
  }
  let tree;
  try{tree=visit(root,0)}catch{return null}
  const result=()=>tree?{root:tree,assets,missed,omitted,primary}:null;
  return pending.length?Promise.all(pending).then(result):result();
}
