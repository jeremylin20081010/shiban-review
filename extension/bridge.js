"use strict";
// Runs in Chrome's isolated world. Keep component geometry and styles,
// not original article text, photo URLs, event handlers or HTML.
function measurePage(given,rules=templateRules,mode="auto"){
  const note=new RegExp(rules.note,"i"),inline=new RegExp(rules.inline,"u");
  const caption=new RegExp(rules.caption),credit=new RegExp(rules.credit),meta=new RegExp(rules.meta);
  const visible=e=>e.getClientRects().length&&getComputedStyle(e).visibility==="visible"&&e.closest('[aria-hidden="true"],[hidden]')===null;
  let root=given;
  let scope;
  if(!root&&typeof readProofPage==="function"&&/(^|\.)xiumi\.us$|^mp\.weixin\.qq\.com$/i.test(location.hostname)){
    scope=readProofPage(mode,null,[],true);
    if(!scope?.root)return null;
    root=scope.root;
  }
  const sel=getSelection();
  if(!root&&mode==="pick"&&sel?.rangeCount&&!sel.isCollapsed){
    const n=sel.getRangeAt(0).commonAncestorContainer;
    root=n.nodeType===1?n:n.parentElement;
  }
  if(!root){
    if(location.hostname==="mp.weixin.qq.com"){
      root=document.querySelector("#js_content");
      if(!root)return null;
    }else{
      const sheets=[...document.querySelectorAll('article,[role=article]')].filter(e=>visible(e)&&!e.closest('aside,nav,.sidebar,.template-list,.material-library,[role=toolbar]'));
      root=sheets.length===1?sheets[0]:document.querySelector("#js_content");
    }
    if(!root){
      const zones=document.querySelectorAll('article,.rich_media_content,.KolEditor,.xiumi,.xmteditor,.xmt-editor,.xmt-content,.page-content,.editor-content,.editor-body,.preview-content,.page-preview,.wx-article,main,[contenteditable="true"],[data-type="main"]');
      const score=e=>Math.min(5000,e.innerText.length)+e.querySelectorAll("p").length*14+(e.matches("article,[contenteditable=true]")?80:0);
      root=[...zones].filter(visible).sort((a,b)=>score(b)-score(a))[0];
      if(!root||root.querySelectorAll("p").length<=1){
        const count=new Map();
        for(let el of [...document.querySelectorAll("p,h1,h2,h3")].slice(0,1000)){
          if(!visible(el)||!el.innerText.trim()||el.closest("nav,header,aside,footer,button,[role=toolbar]"))continue;
          let x=el;
          for(let n=0;n<10&&(x=x.parentElement)&&x!==document.body;n++)count.set(x,(count.get(x)||0)+1);
        }
        const best=[...count].sort((a,b)=>b[1]-a[1])[0];
        if(best&&best[1]>=3)root=best[0];
      }
    }
  }
  if(!root)return null;
  const hex=color=>{
    if(!color)return "";
    let m=color.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/);
    if(!m||m[4]==="0")return "";
    return "#"+m.slice(1,4).map(n=>Math.round(255-(255-Number(n))*Number(m[4]||1)).toString(16).padStart(2,"0")).join("");
  };
  const cssCache=new WeakMap();
  function css(el){
    if(!cssCache.has(el))cssCache.set(el,getComputedStyle(el));
    return cssCache.get(el);
  }
  const number=(v,max=64)=>Math.min(max,Math.max(0,Math.round((parseFloat(v)||0)*10)/10));
  const boxCache=new WeakMap();
  // Capture the four edges independently. Xiumi often puts the bottom stroke
  // and the corner radius on a wrapper, and the type on a nested strong/span.
  function boxAt(el){
    if(boxCache.has(el))return boxCache.get(el);
    const s=css(el),fill=hex(s.backgroundColor);
    let edges="",bottom=false,vertical=false,accent="";
    for(const side of ["Top","Right","Bottom","Left"]){
      const w=number(s["border"+side+"Width"],8),c=hex(s["border"+side+"Color"]),style=s["border"+side+"Style"];
      if(!c||!w||!["solid","dashed","dotted","double"].includes(style))continue;
      edges+="border-"+side.toLowerCase()+":"+w+"px "+style+" "+c+";";
      if(side==="Bottom")bottom=true;
      if(side==="Left"||side==="Right")vertical=true;
      accent=c;
    }
    const radii=["TopLeft","TopRight","BottomRight","BottomLeft"].map(k=>number(s["border"+k+"Radius"],48));
    const pad=["Top","Right","Bottom","Left"].map(k=>number(s["padding"+k],40));
    const radius=radii.some(Boolean)?"border-radius:"+radii.map(x=>x+"px").join(" ")+";":"";
    const padding=pad.some(Boolean)?"padding:"+pad.map(x=>x+"px").join(" ")+";":"";
    const bg=fill&&fill!=="#ffffff"?"background-color:"+fill+";":"";
    const result={edges,radius,padding,bg,accent,bottom,vertical,painted:!!(edges||bg)};
    boxCache.set(el,result);return result;
  }
  const joinBox=b=>b.edges+b.radius+b.bg+b.padding;
  const excluded='nav,aside,script,style,template,noscript,button,select,textarea,svg,[role="toolbar"],[role="menu"],[role="complementary"],.sidebar,.side-panel,.template-list,.material-library,.template-panel,.floating-toolbar,[hidden]';
  const byNode=new Map(),elements=[],images=[];
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_ELEMENT|NodeFilter.SHOW_TEXT,{acceptNode(n){
    if(n.nodeType===3)return NodeFilter.FILTER_ACCEPT;
    if(n.matches(excluded)||scope?.excluded.has(n)&&!n.matches('[aria-hidden="true"]'))return NodeFilter.FILTER_REJECT;
    const s=css(n);
    return s.display==="none"||s.visibility==="hidden"||s.opacity==="0"||s.contentVisibility==="hidden"?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT;
  }});
  function picture(el){
    const s=css(el),img=el.tagName==="IMG";
    if(!img&&!el.dataset.shibanArt&&!s.backgroundImage.includes("url("))return;
    const rect=el.getBoundingClientRect();
    const w=number(rect.width||el.getAttribute("width")||s.width,2000);
    const h=number(rect.height||el.getAttribute("height")||s.height,2000);
    const small=w>=8&&w<=90&&h<=102&&(!h||w/h<4&&h/w<4);
    const url=img?(el.getAttribute("data-src")||el.getAttribute("data-original")||el.currentSrc||el.getAttribute("src")):
      s.backgroundImage.match(/^url\(["']?([^"']+)["']?\)$/)?.[1];
    images.push({el,img,small,w,h,url:url||el.dataset.shibanArt||"",pos:elements.length});
  }
  let seen=0;
  for(let n=walker.nextNode();n;n=walker.nextNode()){
    if(++seen>70000)break;
    if(n.nodeType===1){elements.push(n);picture(n);continue}
    const str=n.data.replace(/[\s\u200b\u2060\ufeff]/g,"");
    if(!str)continue;
    const el=n.parentElement;
    if(el.closest('[aria-hidden="true"]'))continue;
    let node=el.closest("p,h1,h2,h3,h4,h5,h6,figcaption,li,td,th,blockquote,section,div,article");
    if(!node||!root.contains(node))node=root;
    if(!byNode.has(node))byNode.set(node,{node,runs:new Map(),label:"",pos:elements.length});
    const item=byNode.get(node);
    item.label+=n.data;
    const s=css(el),key=[s.fontSize,s.color,s.fontWeight,s.fontFamily,s.lineHeight].join("/");
    if(!item.runs.has(key))item.runs.set(key,{el,count:0});
    item.runs.get(key).count+=str.length;
  }
  const samples=[],coverage=new Map();
  const parents=function*(start){for(let el=start;el&&root.contains(el);el=el.parentElement){yield el;if(el===root)break}};
  const isPanel=/^(?:点击输入文字|基础格式\s*[：:]|[\ue000-\uf8ff*]+$|(?:SVG互动效果|使用组件|使用功能|图片比例)\s*[丨｜|：:])/;
  for(const item of byNode.values()){
    const {node}=item,t=item.label.trim(),len=t.length;
    if(!len||len>18000||isPanel.test(t)||/^\d{1,3}$/.test(t))continue;
    const e=[...item.runs.values()].sort((a,b)=>b.count-a.count)[0].el;
    const s=css(e),block=css(node);
    const x={node,e,t,len,pos:item.pos,size:parseFloat(s.fontSize),bold:Number(s.fontWeight)>=550,color:hex(s.color)||"#333333",align:block.textAlign};
    samples.push(x);
    for(const el of parents(node))coverage.set(el,(coverage.get(el)||0)+1);
  }
  if(!samples.length)return null;
  const hasPair=t=>/^[\p{Script=Han}]{3,10}\s+[\p{Script=Han}]{3,12}$/u.test(t);
  const smallByParent=new Map();
  for(const icon of images.filter(i=>i.small))for(const p of parents(icon.el)){
    if((coverage.get(p)||0)>1)break;
    if(!smallByParent.has(p))smallByParent.set(p,icon);
  }
  const photos=images.filter(i=>!(i.w&&i.h&&i.h<=54&&i.w/i.h>=4)&&
    (i.img?(!i.small||i.el.closest("figure")||i.w>54&&!i.el.closest('[aria-hidden="true"]')):!coverage.has(i.el)&&i.w>90&&i.h>60));
  const reference=samples.filter(x=>!x.bold&&x.len>=18&&!x.node.closest("figcaption,h1,h2,h3,h4,h5,h6")).sort((a,b)=>b.len-a.len)[0];
  const light=c=>parseInt(c.slice(1,3),16)*.299+parseInt(c.slice(3,5),16)*.587+parseInt(c.slice(5,7),16)*.114;
  let lastPhoto=-1,pi=0;
  for(const [idx,x] of samples.entries()){
    const {node,e,t,len,size,bold}=x;
    while(pi<photos.length&&photos[pi].pos<=x.pos)lastPhoto=photos[pi++].pos;
    const followsPhoto=lastPhoto>=0&&lastPhoto>(samples[idx-1]?.pos??-1);
    let scope=node,center=x.align==="center"||x.align==="-webkit-center",decorated=false;
    const layers=[];
    for(const el of parents(e)){
      if((coverage.get(el)||0)>1||el===root&&node!==root&&samples.length>1)break;
      scope=el;
      const s=css(el),b=boxAt(el);
      if(s.textAlign==="center"||s.textAlign==="-webkit-center"||s.justifyContent==="center"||s.display.includes("flex")&&s.flexDirection==="column"&&s.alignItems==="center")center=true;
      if(b.painted){layers.push({el,b});decorated=true}
      if(!x.icon&&smallByParent.has(el))x.icon=smallByParent.get(el);
      // Some templates use a separate, empty strip below the heading.
      if(len<=52&&!x.strip)for(const child of el.children){
        if(coverage.has(child)||child.contains(e)||child.matches("img,br,svg")||child.querySelector("img")||css(child).display==="none")continue;
        const line=boxAt(child),h=number(css(child).height);
        if(line.bottom||line.edges&&!line.vertical||line.bg&&h>0&&h<=6&&number(css(child).width,1500)>70){
          const edge=line.edges||"border-bottom:"+h+"px solid "+hex(css(child).backgroundColor)+";";
          x.strip={...line,edges:edge,bg:"",padding:"",bottom:true};decorated=true;break;
        }
      }
    }
    const short=len<=48&&!/[。；;，,]$/.test(t);
    // A narrow decoration or a rule may be its own sibling in the editor.
    // Only use an adjacent textless block, never a full-width article photo.
    if(short&&scope!==root&&(center||bold||node.matches("h2,h3,h4,h5,h6"))){
      const before=scope.previousElementSibling,after=scope.nextElementSibling;
      if(!x.icon&&before&&!coverage.has(before)&&!before.matches(excluded))x.icon=smallByParent.get(before);
      if(!x.strip&&after&&!coverage.has(after)&&!after.matches(excluded)&&!after.querySelector("img")){
        const rule=boxAt(after);
        if(rule.bottom&&!rule.vertical){x.strip=rule;decorated=true}
      }
    }
    Object.assign(x,{scope,center,layers,decorated});
    const head=node.matches("h2,h3,h4,h5,h6")||short&&(
      hasPair(t)||bold&&size>=14||size>=18||center&&decorated||center&&x.icon||/^[一二三四五六\d]+[、.]/.test(t));
    const shared=followsPhoto&&scope!==root&&scope.contains(photos[pi-1].el);
    const muted=light(x.color)>=light(reference?.color||"#333333")+34;
    const smaller=size<=(reference?.size||16)*.94;
    const headingEvidence=hasPair(t)&&samples[idx+1]?.len>=18||/^[一二三四五六\d]+[、.]/.test(t);
    const labelScore=(shared?3:0)+(center?2:0)+(muted?2:0)+(smaller?2:0)+(short?1:0)
      -(x.icon&&!shared?3:0)-(bold?3:0)-(size>(reference?.size||16)*1.04?4:0);
    let type="body";
    if(note.test(t)||node.closest('[role="note"],[role="doc-footnote"],[role="doc-endnote"],.footnote,.endnote,.MsoFootnoteText,.MsoEndnoteText'))type="note";
    else if(node.closest("figcaption")||caption.test(t))type="caption";
    else if(credit.test(t))type="credit";
    else if(meta.test(t))type="meta";
    else if(node.closest("blockquote")||/^“.+”$/.test(t))type="quote";
    else if(node.matches("h1")||!idx&&len<60&&size>=22&&!node.matches("h2,h3,h4,h5")&&!x.icon&&!decorated)type="title";
    else if(followsPhoto&&len<=60&&!node.matches("h2,h3,h4,h5,h6")&&!headingEvidence&&
      labelScore>=4&&(short||muted||shared))type="caption";
    else if(!followsPhoto&&center&&muted&&smaller&&!bold&&!headingEvidence&&!x.icon&&!decorated&&!node.matches("h2,h3,h4,h5,h6"))type="note";
    else if(head||short&&len<=40&&center)type="heading";
    else if(/^(?:导语|编者按|前言)\s*[:：]/.test(t))type="intro";
    x.type=type;
  }
  const normal=samples.filter(x=>x.type==="body"&&!x.bold).sort((a,b)=>b.len-a.len)[0];
  const sectionBoundary=new Set();
  for(const x of samples){
    if(x.type==="body"&&!x.bold&&!x.center&&normal&&x.size<=normal.size*.9&&light(x.color)>=light(normal.color)+32)x.type="note";
    if(["title","heading","credit"].includes(x.type))for(const el of parents(x.node))sectionBoundary.add(el);
  }
  const firstHeading=samples.findIndex(x=>x.type==="heading");
  for(const [idx,x] of samples.entries()){
    if(!["body","intro"].includes(x.type))continue;
    x.lead=firstHeading>idx;
    for(const el of parents(x.node)){
      if(sectionBoundary.has(el)||el===root&&samples.length>1)break;
      const b=boxAt(el);
      if(!b.painted)continue;
      if(!x.frame||b.edges)x.frame=el;
      if(b.edges)break;
    }
  }
  // Repeated modules have more weight than a large, isolated decorative label.
  // Keep the text-facing styles on the paragraph and structural paint outside.
  const signature=x=>[x.type,x.color,x.size,x.bold,x.center,x.frame&&joinBox(boxAt(x.frame)),x.decorated,!!x.icon].join("/");
  const freq=new Map(),selected={};
  for(const x of samples)freq.set(signature(x),(freq.get(signature(x))||0)+1);
  function choose(role,x,score){
    if(!selected[role]||score>selected[role].score)selected[role]={x,score};
  }
  for(const x of samples){
    let score=12*Math.min(10,freq.get(signature(x)));
    if(x.type==="heading")score+=(x.icon?28:0)+(x.decorated?24:0)+(x.center?7:0)+(x.bold?6:0)+(hasPair(x.t)?6:0)+x.size/3;
    if(x.type==="body"){
      score+=Math.min(x.len,200)/12+(x.frame?12:0);
      if(x.lead)choose("intro",x,score);
      else score+=200;
    }
    choose(x.type,x,score);
  }
  const composition={},styles={};
  function typeStyle(x,compact=false){
    const s=css(x.e),p=css(x.node);
    const size=Math.max(["caption","note","credit"].includes(x.type)?10:11,number(x.size,38));
    const line=s.lineHeight==="normal"?p.lineHeight:s.lineHeight;
    const ratio=Math.max(1.2,Math.min(3,parseFloat(line)/size||1.65));
    let out="font-size:"+size+"px;color:"+x.color+";font-weight:"+(x.bold?700:400)+";line-height:"+ratio.toFixed(2)+";";
    const align=x.center&&x.type==="heading"?"center":x.align;
    if(/^(?:left|right|center|justify)$/.test(align))out+="text-align:"+align+";";
    if(s.fontStyle==="italic")out+="font-style:italic;";
    if(/SimSun|Songti|宋体|STSong|FangSong/i.test(s.fontFamily))out+="font-family:SimSun,serif;";
    if(parseFloat(s.letterSpacing)>0)out+="letter-spacing:"+number(s.letterSpacing,6)+"px;";
    if(parseFloat(p.textIndent)>0&&x.type!=="heading")out+="text-indent:"+number(p.textIndent,50)+"px;";
    const top=number(p.marginTop,36),bottom=number(p.marginBottom,36);
    if(compact)out+="margin:0;";
    else if(top||bottom)out+="margin:"+top+"px 0 "+bottom+"px;";
    else if(x.frame)out+="margin:0;";
    return out;
  }
  function frame(x){
    const el=x.frame,s=css(el),b=boxAt(el);
    let inner="";
    for(const p of parents(x.node)){
      if(p===el)break;
      if(!b.padding&&boxAt(p).padding){inner=boxAt(p).padding;break}
    }
    return {box:joinBox(b)+inner,top:number(s.marginTop,48),bottom:number(s.marginBottom,48),
      join:el!==x.node||(coverage.get(el)||0)>1,pictures:photos.some(i=>el.contains(i.el))};
  }
  let icon=null;
  const heading=selected.heading?.x;
  if(heading){
    const x=heading;
    const item=x.layers.find(v=>v.b.bottom)||x.layers.find(v=>v.b.edges)||x.layers[0];
    const b=item?.b||x.strip;
    if(b||x.icon){
      const h={align:x.center?"center":x.align==="right"?"right":"left",box:"",top:0,bottom:0};
      let pad="",fill="",radius="";
      for(const p of parents(x.e)){
        const s=css(p),layer=boxAt(p);
        h.top=Math.max(h.top,number(s.marginTop,48));
        h.bottom=Math.max(h.bottom,number(s.marginBottom,48));
        pad||=layer.padding;fill||=layer.bg;radius||=layer.radius;
        if(p===x.scope)break;
      }
      if(b){
        const border=b.edges+(x.strip&&b!==x.strip&&!b.bottom?x.strip.edges:"");
        h.box=border+(b.radius||x.strip?.radius||radius)+fill+(pad||(b.bottom?"padding:0 12px 6px;":""));
        const rect=item?.el.getBoundingClientRect(),width=root.getBoundingClientRect().width;
        h.full=!!(rect&&width&&rect.width>=width*.91&&(!b.bottom||b.vertical||!x.center));
      }
      icon=x.icon;
      if(icon){
        const mark=icon.el.getBoundingClientRect(),title=x.node.getBoundingClientRect();
        const side=mark.width&&title.width&&mark.left+mark.width/2<title.left+title.width/2-4?"left":"right";
        h.ornament={side,width:icon.w||34,offset:Math.min(12,Math.round((icon.w||34)*.27))};
      }
      h.top||=icon?16:20;h.bottom||=icon?28:16;
      composition.heading=h;
    }
  }
  for(const [role,{x}] of Object.entries(selected)){
    const wrapped=role==="heading"&&composition.heading;
    let style=typeStyle(x,wrapped);
    if(x.frame){
      if(role==="intro")composition.lead=frame(x);
      else if(role==="body"&&(!x.lead||firstHeading<0))composition.body=frame(x);
    }else if(!wrapped&&!["body","caption","note","credit"].includes(role)&&x.layers[0]?.el===x.node)style+=joinBox(x.layers[0].b);
    styles[role]=style;
  }
  if(styles.body&&!styles.intro&&composition.body)styles.intro=styles.body;
  if(!styles.note)for(const x of samples.filter(x=>x.type==="body")){
    const marked=[...x.node.querySelectorAll("span,small,em")].find(q=>{
      const t=q.textContent.trim();return t.length>=4&&inline.exec(t)?.[0]===t;
    });
    if(marked){
      const s=css(marked);
      styles.note=typeStyle({...x,type:"note",e:marked,size:parseFloat(s.fontSize),bold:+s.fontWeight>=550,color:hex(s.color)||x.color});
      break;
    }
  }
  if(photos.length){
    const photo=photos.sort((a,b)=>b.w-a.w)[0],b=boxAt(photo.el);
    styles.image=joinBox(b)||"border-radius:0;";
  }
  const wxTitle=document.getElementById("activity-name");
  if(root.id==="js_content"&&wxTitle&&visible(wxTitle)&&!root.contains(wxTitle)){
    const s=css(wxTitle);
    styles.title=typeStyle({e:wxTitle,node:wxTitle,type:"title",size:parseFloat(s.fontSize),bold:+s.fontWeight>=550,color:hex(s.color)||"#333333",align:s.textAlign});
  }
  if(styles.title&&!styles.heading)styles.heading=styles.title;
  const accent=[heading?.color,heading?.layers[0]?.b.accent,selected.body?.x.frame&&boxAt(selected.body.x.frame).accent,selected.title?.x.color]
    .find(c=>c&&Math.max(...c.slice(1).match(/../g).map(k=>parseInt(k,16)))-Math.min(...c.slice(1).match(/../g).map(k=>parseInt(k,16)))>20);
  const result={styles,composition,color:accent||"#343d53",texts:samples.length,images:photos.length,priority:scope?.priority||0};
  if(typeof captureComponentTree!=="function")return result;
  const captured=captureComponentTree({root,css,samples,byNode,images,elements,coverage,typeStyle,boxAt,given,icon});
  function attach(tree){
    result.tree=tree;
    if(icon){
      const src=tree?.assets[tree.primary];
      if(src)composition.heading.ornament.src=src;
      else{delete composition.heading.ornament;result.missingArt=true}
    }
    return result;
  }
  return captured?.then?captured.then(attach):attach(captured);
}
// Only this subset can enter an exported style attribute, including via local projects.
function safeStyles(src){
  const out={};
  for(let [k,value] of Object.entries(src||{})){
    if(!Object.hasOwn(roles,k)||typeof value!=="string")continue;
    const a=[];
    for(let item of value.slice(0,1800).split(";")){
      let [p,v,...rest]=item.split(":");
      if(!v||rest.length||!/^(?:font-size|font-weight|font-family|font-style|text-align|line-height|text-indent|letter-spacing|color|background-color|border-(?:left|top|bottom|right|radius)|padding|margin)$/.test(p))continue;
      if(!/^(?:#[\da-f]{6}|[\d.]+(?:px)?|solid|double|dotted|dashed|SimSun,serif|italic|center|left|right|justify)(?: (?:#[\da-f]{6}|[\d.]+(?:px)?|solid|double|dotted|dashed)){0,3}$/i.test(v))continue;
      a.push(p+":"+v+";");
    }
    if(a.length)out[k]=a.join("");
  }
  return out;
}
function clipboardStyle(html,inspect=measurePage){
  const t=document.implementation.createHTMLDocument("").createElement("template");
  t.innerHTML=html.replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi,"");
  const box=document.createElement("article");
  box.style.cssText="position:fixed;top:0;left:-800px;width:380px;line-height:1.8;pointer-events:none";
  const allowed=/^(P|SECTION|DIV|H[1-6]|STRONG|B|I|EM|SMALL|SUP|BLOCKQUOTE|SPAN|BR|FIGURE|FIGCAPTION|LI|UL|OL|ARTICLE|PRE|TD|TH|TR|TABLE|TBODY|THEAD)$/;
  let n=0;
  function clone(parent,to,depth=0){
    if(depth>130)throw new Error("粘贴内容嵌套太深，请分段校对。");
    for(const child of parent.childNodes){
      if(++n>40000)throw new Error("粘贴内容过长，请分段处理。");
      if(child.nodeType===3){to.append(document.createTextNode(child.data));continue}
      if(child.nodeType!==1||/^(STYLE|SCRIPT|OBJECT|IFRAME|LINK|META|VIDEO|AUDIO|FORM|TEMPLATE)$/.test(child.tagName))continue;
      const img=child.tagName==="IMG";
      const measuring=inspect===measurePage;
      if(child.namespaceURI==="http://www.w3.org/2000/svg"){
        if(measuring&&child.localName==="svg"){
          const shape=document.createElement("span");
          shape.shibanDrawing=readStaticVector(child);shape.style.display="inline-block";
          for(const key of ["width","height"])shape.style[key]=Math.min(parseFloat(child.getAttribute(key))||32,600)+"px";
          if(shape.shibanDrawing)to.append(shape);
        }
        continue;
      }
      let el=document.createElement(img?"img":allowed.test(child.tagName)?child.tagName:"span");
      if(measuring&&el.matches("h1,h2,h3,h4,h5,h6"))el.style.cssText="display:block;margin:0;align-items:normal;justify-content:normal";
      if(measuring){
        for(const attr of ["width","height"]){
          const size=child.getAttribute(attr);
          if(size&&/^\d{1,4}(?:\.\d+)?%?$/.test(size))el.setAttribute(attr,size);
        }
        const bg=child.style?.backgroundImage||"";
        const asset=img?child.getAttribute("src"):bg.match(/^url\(["']?([^"']+)["']?\)$/)?.[1];
        if(asset)el.dataset.shibanArt=asset.length<=320000&&/^data:image\/(?:png|webp|jpeg|gif);base64,/i.test(asset)?asset:"unavailable";
      }
      if(child.matches('[role="note"],[role="doc-footnote"],[role="doc-endnote"],.footnote,.endnote,.MsoFootnoteText,.MsoEndnoteText'))el.setAttribute("role","note");
      if(child.tagName==="FONT"&&child.getAttribute("face"))el.style.fontFamily=child.getAttribute("face");
      if(child.hasAttribute("align"))el.style.textAlign=child.getAttribute("align");
      for(let prop of child.style||[]){
        const val=child.style.getPropertyValue(prop);
        if((/^(?:font|color|text-|background-color|border|margin|padding|letter-spacing|line-height)/.test(prop)||measuring&&/^(?:width|height|max-width|min-width|box-sizing|display|flex(?:-.+)?|align-items|justify-content|vertical-align|row-gap|column-gap|grid-template-columns|box-shadow|object-fit|overflow(?:-x|-y)?|background-image|background-size|background-position|background-repeat|aspect-ratio|transform)$/.test(prop))&&!/[\\@]|url|var\(|image|src\(|paint\(/i.test(val))el.style.setProperty(prop,val);
      }
      to.append(el);clone(child,el,depth+1);
    }
  }
  clone(t.content,box);document.body.append(box);
  try{return inspect(box)}finally{box.remove()}
}
function pickArea(){
  return new Promise(resolve=>{
    let el,depth=0,original;
    const mark=document.createElement("div"),bar=document.createElement("div");
    mark.style.cssText="position:fixed;pointer-events:none;z-index:2147483645;box-shadow:0 0 0 3px #6a53da;background:#7351e315";
    bar.style.cssText="position:fixed;pointer-events:none;z-index:2147483646;top:18px;left:50%;transform:translateX(-50%);background:#342a65;color:white;padding:14px 25px;border-radius:12px;font:15px sans-serif";
    bar.textContent="拾版　移到图文上，用 ↑ 扩大、↓ 缩小范围，单击提取样式，Esc 取消";
    document.body.append(mark,bar);
    function draw(){
      el=original;
      for(let i=0;i<depth;i++)el=el.parentElement||el;
      const r=el.getBoundingClientRect();
      Object.assign(mark.style,{top:r.top+"px",left:r.left+"px",width:r.width+"px",height:r.height+"px"});
    }
    function move(e){original=e.target;draw()}
    function key(e){
      if(e.key==="Escape")return stop(null);
      if(!original||!["ArrowUp","ArrowDown"].includes(e.key))return;
      e.stopImmediatePropagation();e.preventDefault();depth=Math.max(0,Math.min(14,depth+(e.key==="ArrowUp"?1:-1)));draw();
    }
    function click(e){
      e.preventDefault();e.stopImmediatePropagation();
      if(!el){original=e.target;draw()}
      const range=document.createRange();range.selectNodeContents(el);
      const s=getSelection();s.removeAllRanges();s.addRange(range);
      stop(true);
    }
    function stop(ok){
      clearTimeout(t);mark.remove();bar.remove();
      window.removeEventListener("mousemove",move,true);window.removeEventListener("click",click,true);window.removeEventListener("keydown",key,true);resolve(ok);
    }
    const t=setTimeout(()=>stop(null),60000);
    window.addEventListener("mousemove",move,true);window.addEventListener("click",click,true);window.addEventListener("keydown",key,true);
  });
}
function editorReady(){
  if(!/(^|\.)xiumi\.us$/i.test(location.hostname))return false;
  const s=getSelection(),n=s?.anchorNode;
  const el=n?.nodeType===1?n:n?.parentElement;
  const host=el?.closest('[contenteditable="true"],[contenteditable=""],[contenteditable="plaintext-only"]');
  return !!(s?.isCollapsed&&el?.isContentEditable&&host?.getClientRects().length&&!host.closest('nav,header,[role="toolbar"]')&&host.contentEditable!=="plaintext-only");
}
function waitForCaret(){
  return new Promise(resolve=>{
    const bar=document.createElement("div");
    bar.textContent="拾版　点一下空白正文放置光标，将自动插入全文。按 Esc 取消";
    bar.style.cssText="position:fixed;top:12px;left:50%;transform:translateX(-50%);max-width:90%;z-index:2147483646;font:15px/1.6 sans-serif;color:#fff;background:#352a68;border-radius:10px;padding:12px 24px;pointer-events:none";
    document.body.append(bar);
    const timer=setTimeout(()=>finish(false),40000);
    let delay;
    function finish(value){
      clearTimeout(timer);clearTimeout(delay);
      bar.remove();window.removeEventListener("keydown",key,true);window.removeEventListener("click",click,true);
      resolve(value);
    }
    function key(e){if(e.key==="Escape")finish(false)}
    function click(){
      clearTimeout(delay);
      delay=setTimeout(()=>{
        const s=getSelection(),n=s?.anchorNode,el=n?.nodeType===1?n:n?.parentElement;
        const host=el?.closest('[contenteditable="true"],[contenteditable=""]');
        if(s?.isCollapsed&&el?.isContentEditable&&host?.getClientRects().length&&host.contains(document.activeElement)&&!host.closest('nav,header,[role="toolbar"]'))finish(true);
        else bar.textContent="暂时没有检测到可编辑的正文，可以再点一次，或按 Esc 取消。";
      },180);
    }
    window.addEventListener("keydown",key,true);
    window.addEventListener("click",click,true);
  });
}
async function writeArticle(html,plainText,expectedImages,expectedFlips=0){
  if(!/(^|\.)xiumi\.us$/i.test(location.hostname))return null;
  let s=getSelection(),n=s?.anchorNode;
  const el=n?.nodeType===1?n:n?.parentElement;
  const host=el?.closest('[contenteditable="true"],[contenteditable=""]');
  if(!s?.rangeCount||!s.isCollapsed||!el?.isContentEditable||!host?.getClientRects().length||host.closest('nav,header,[role="toolbar"]'))return null;
  const range=s.getRangeAt(0).cloneRange(),before=host.textContent,oldImages=host.querySelectorAll("img").length;
  // This function is injected on its own. Count only complete, newly inserted
  // pages; existing icons and a static first frame are not a successful import.
  function validFlip(node){
    const ns="http://www.w3.org/2000/svg";
    if(node.namespaceURI!==ns)return false;
    const [x,y,w,h]=(node.getAttribute("viewBox")||"").trim().split(/[\s,]+/).map(Number);
    const images=Array.from(node.children).filter(n=>n.namespaceURI===ns&&n.localName==="image");
    if(x!==0||y!==0||!(w>0&&h>0)||images.length!==2)return false;
    const urls=images.map(e=>e.getAttribute("href")||e.getAttribute("xlink:href")||"");
    if(urls[0]===urls[1]||urls.some(v=>!/^data:image\/(?:png|jpeg|gif|avif|webp|bmp);base64,[\da-z+/]+=*$|^https:\/\/[^/\s]+\/\S+$/i.test(v)))return false;
    if(images.some(e=>+e.getAttribute("width")!==w||+e.getAttribute("height")!==h))return false;
    const motion=Array.from(images[1].children).find(n=>n.namespaceURI===ns&&n.localName==="animateTransform");
    if(!motion||motion.getAttribute("attributeName")!=="transform"||motion.getAttribute("type")!=="translate"||
      motion.getAttribute("begin")!=="click"||motion.getAttribute("fill")!=="freeze"||
      !/^(?:\d+|\d*\.\d+)s$/.test(motion.getAttribute("dur"))||!(parseFloat(motion.getAttribute("dur"))>0))return false;
    const [dx,dy]=(motion.getAttribute("to")||"").trim().split(/[\s,]+/).map(Number);
    return Number.isFinite(dx)&&Number.isFinite(dy)&&(Math.abs(dx)>=w||Math.abs(dy)>=h);
  }
  const countFlips=()=>expectedFlips?Array.from(host.querySelectorAll("svg")).filter(validFlip):[];
  const prior=new Set(countFlips());
  host.focus();s.removeAllRanges();s.addRange(range);
  if(!s.isCollapsed||!host.contains(s.anchorNode))return null;
  const ok=document.execCommand("insertHTML",false,html);
  await new Promise(r=>setTimeout(r,550));
  const clean=x=>x.replace(/\s/g,"");
  const content=clean(host.textContent);
  const added=content.length-clean(before).length;
  const after=countFlips();
  const flips=Math.max(0,Math.min(after.length-prior.size,after.filter(node=>!prior.has(node)).length));
  const ordinary=host.querySelectorAll("img").length-oldImages;
  const imgs=ordinary+2*flips;
  const seen=plainText.every(str=>content.includes(clean(str)));
  const styled=!!host.querySelector('p[style],section[style],span[style],img[style]');
  const complete=flips===expectedFlips&&ordinary>=expectedImages-2*expectedFlips;
  return {ok:ok&&host.isConnected&&seen&&added>=clean(plainText.join("")).length&&complete&&(styled||flips>0),imgs,flips,added};
}
