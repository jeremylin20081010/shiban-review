"use strict";
// Self-contained for chrome.scripting. Only visible text, layout measurements
// and numeric DOM paths are returned in proof mode. The explicit article
// importer also collects ordered image references. Never return page markup.
function readProofPage(mode="page",given=null,rolesByIndex=[],scopeOnly=false){
  const web=!given,wx=location.hostname==="mp.weixin.qq.com";
  if(web&&!wx&&!/(^|\.)xiumi\.us$/i.test(location.hostname))return null;
  const displayed=e=>e&&e.getClientRects().length&&getComputedStyle(e).visibility!=="hidden"&&!e.closest('[hidden],[aria-hidden="true"],nav,aside,[role="toolbar"]');
  let root=given,priority=0,editorFooter=false;
  const excluded=new Set();
  const articleSelector='article,[role="article"]';
  // The Xiumi work area itself exposes an article. Discover it *before*
  // walking the editor shell: a parent may carry a "with-sidebar" state
  // class even though it contains both the article and the palette.
  function findArticle(){
    const candidates=[...document.querySelectorAll(articleSelector)].filter(el=>{
      if(el.closest('nav,aside,[role="toolbar"],[role="menu"],[role="complementary"],[hidden],[aria-hidden="true"],.sidebar,.side-panel,.template-list,.material-library,.template-panel,.template-picker'))return false;
      if(el.parentElement?.closest(articleSelector))return false;
      if(!el.textContent.trim())return false;
      if(el.closest("li")&&/使用组件[\s丨｜|：:]/.test(el.textContent)&&/图片比例[\s丨｜|：:]/.test(el.textContent))return false;
      const range=document.createRange();range.selectNodeContents(el);
      return (el.getClientRects().length||range.getClientRects().length)&&getComputedStyle(el).visibility==="visible"&&getComputedStyle(el).opacity!=="0";
    });
    const sheets=candidates.filter(el=>[...el.querySelectorAll("a,button")].some(a=>a.textContent.trim()==="基础格式")||
        el.querySelector('[title="编辑辅助"],[title="全文统计"],[aria-label="编辑辅助"]'));
    if(sheets.length===1)return sheets[0];
    return candidates.length===1?candidates[0]:null;
  }
  function skipEditorControls(sheet){
    // Only exclude actual control subtrees. In particular "component-list"
    // and "style-list" are also used to host editable article content.
    for(const el of sheet.querySelectorAll('.sidebar,.side-panel,.template-list,.material-library,.toolbar,.tools,.floating-toolbar,[role="tablist"],[role="menu"],[role="navigation"],[role="complementary"]')){
      if(!el.querySelector('p,h1,h2,h3,[contenteditable=true]')||el.matches('.sidebar,.side-panel,.template-list,.material-library'))excluded.add(el);
    }
    for(const control of sheet.querySelectorAll('a,button,[title],[aria-label]')){
      const label=control.title||control.getAttribute("aria-label")||"";
      if(/^(?:设置全文属性|编辑辅助|全文统计|打开布局模式)/.test(label)){
        editorFooter=true;
        excluded.add(control.closest("li")||control);
      }
      if(!control.matches("a,button")||control.textContent.trim()!=="基础格式")continue;
      let bar=control.parentElement;
      for(let j=0;j<3&&bar&&bar!==sheet;j++,bar=bar.parentElement){
        const t=bar.textContent.replace(/\s+/g,"");
        if(t.length>150||bar.querySelector('img,[contenteditable="true"]'))break;
        if(/^基础格式[：:]?字号/.test(t)){editorFooter=true;excluded.add(bar);break}
      }
    }
  }
  // Do not count the editor's template tiles as article paragraphs. A template
  // can contain real formatted lists, so never drop text merely for being in a li.
  function paper(scope){
    if(!scope)return null;
    const paperSelector=articleSelector+',.rich_media_content,.editor-content,.editor-body,.preview-content,.page-preview,.wx-article,.paper-content,.article-content,.article-body,[data-type="main"]';
    const editable='[contenteditable="true"],[contenteditable=""],[contenteditable="plaintext-only"]';
    const controls='nav,aside,script,style,template,iframe,noscript,svg,canvas,video,input,textarea,select,button,[role="toolbar"],[role="tablist"],[role="menu"],[role="navigation"],[role="complementary"],[hidden],[aria-hidden="true"]';
    const uiName=/(?:^|[\s_-])(?:side[-_]?(?:bar|panel|menu)|tool[-_]?(?:bar|box|panel)|tools|navbar|popover|context-menu|(?:template|tpl|material|resource|asset|widget|component|sticker|gallery|snippet|style)[_-]?(?:library|browser|picker|list|panel|menu|sidebar|catalog|gallery|store)|(?:article|paper|editor)[_-](?:settings|properties|controls|options))(?:$|[\s_-])/i;
    const hasName=el=>(el.id+" "+el.getAttribute("class")).replace(/([a-z])([A-Z])/g,"$1-$2").split(/\s+/)
      .some(token=>!/(?:^|[-_])(?:with|has|show|hide|no|toggle|open|enable|disable|is)[-_]/i.test(token)&&uiName.test(token));
    const marks=new Map(),parts=[],boundary=new Set(),panels=new Set(),edges=new Set();
    function skip(el,panel=false){
      excluded.add(el);
      if(panel)panels.add(el);
      if(panel||el.matches('aside,nav,input,textarea,[role=navigation],[role=complementary]')||
        /side[-_]?(bar|panel)|(?:template|material|style|widget|asset)[-_]?(?:library|list|panel|picker)/i.test(el.id+" "+el.className))edges.add(el);
    }
    // Collect groups of controls. A word such as “推荐模板” on its own is not
    // enough evidence to remove a paragraph or a list inside someone's article.
    function mark(el,kind,label){
      for(let e=el;e&&e!==scope;e=e.parentElement){
        if(!marks.has(e))marks.set(e,{});
        const obj=marks.get(e);
        (obj[kind]??=new Set()).add(label);
        if(e.matches(editable))break;
      }
    }
    const walker=document.createTreeWalker(scope,NodeFilter.SHOW_ELEMENT|NodeFilter.SHOW_TEXT,{
      acceptNode(node){
        if(node.nodeType===3)return NodeFilter.FILTER_ACCEPT;
        if(node.matches(controls)){skip(node);return NodeFilter.FILTER_REJECT}
        if(hasName(node)){skip(node);return NodeFilter.FILTER_REJECT}
        const st=getComputedStyle(node);
        if(st.display==="none"||st.visibility==="hidden"||st.opacity==="0"||st.contentVisibility==="hidden")return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_SKIP;
      }
    });
    for(let n=walker.nextNode();n;n=walker.nextNode()){
      const t=n.data.replace(/[\s\u200b\u2060\ufeff]/g,"");
      if(!t)continue;
      const el=n.parentElement;
      parts.push({el,len:t.length});
      if(t.length<100){
        if(/^(?:图文模板|推荐模板|最近使用|样刊模板|更多模板|最新模板|图文收藏|图片素材|我的图库|换一换)$/.test(t))mark(el,"tabs",t);
        const detail=t.match(/^(SVG互动效果|使用组件|使用功能|图片比例)(?=[丨｜|:：]|$)/i);
        if(detail)mark(el,"details",detail[1]);
        if(/^(?:开启音乐视频等增强模式|设置标签|请输入原文链接|设置封面|原文链接)$/.test(t))mark(el,"meta",t);
        if(/^(?:撤销|重做|帮助|设置|打开|预览|保存|导出|更多|我的秀米|图文排版)$/.test(t))mark(el,"tools",t);
      }
    }
    const isPanel=e=>e.matches("ul,ol,[role=list]")||/^(?:auto|scroll)$/.test(getComputedStyle(e).overflowY);
    function hasMenu(m){return (m?.tabs?.size||0)>=3||(m?.details?.size||0)>=3}
    function hasControls(m){return (m?.tools?.size||0)>=3||(m?.meta?.size||0)>=2}
    for(const [e,m] of marks){
      if(e.matches(editable))continue;
      if(hasMenu(m)){
        // Work from the smallest evidence group upwards, stopping before
        // the common workspace. Prefer the repeated tile list or scroll pane.
        if([...e.children].some(child=>hasMenu(marks.get(child))))continue;
        if(e.closest(paperSelector)&&!m.tabs&&!m.details?.has("SVG互动效果")&&
            !e.closest("li")&&!e.querySelector("img"))continue;
        let panel=e;
        for(let p=e;p&&p!==scope&&!p.matches("main,"+paperSelector+","+editable);p=p.parentElement){
          if(isPanel(p)){panel=p;break}
          if(p.matches("li"))panel=p;
          const bounds=p.getBoundingClientRect();
          if(bounds.width>0&&bounds.width<innerWidth*.5&&
             (bounds.left<innerWidth*.15||bounds.right>innerWidth*.85))panel=p;
          if(p!==e&&bounds.width>innerWidth*.77)break;
        }
        if(!panel.matches("main,"+paperSelector)&&!panel.querySelector(editable))skip(panel,true);
      }else if(hasControls(m)&&![...e.children].some(child=>hasControls(marks.get(child)))&&
          e.textContent.trim().length<240&&!e.querySelector("article,"+editable)){
        skip(e);
      }
    }
    // Remove whole branches from the candidate set BEFORE scoring, including
    // siblings that share the template column but not its CSS classes.
    for(const p of panels){
      let last=p;
      for(let el=p.parentElement;el&&el!==scope&&!el.matches("main,"+paperSelector+","+editable);el=el.parentElement){
        const a=last.getBoundingClientRect(),b=el.getBoundingClientRect();
        if(b.width>innerWidth*.55||b.width>a.width*1.45||el.querySelector("article,"+editable))break;
        if(b.left>innerWidth*.15&&b.right<innerWidth*.85)break;
        last=el;
      }
      skip(last);
    }
    for(const el of edges)for(let p=el.parentElement;p&&p!==scope&&!boundary.has(p);p=p.parentElement)boundary.add(p);
    const candidates=new Map();
    for(const {el,len} of parts){
      let cut=false;
      for(let p=el;p&&p!==scope;p=p.parentElement)if(excluded.has(p)){cut=true;break}
      if(cut)continue;
      const editing=el.isContentEditable,article=el.closest("article");
      for(let p=el;p&&p!==scope;p=p.parentElement){
        if(!candidates.has(p))candidates.set(p,{length:0,leaves:0});
        const data=candidates.get(p);
        data.length+=len;
        if(data.last!==el){data.leaves++;data.last=el}
        if(editing)data.edits=true;
        if(article&&data.article&&article!==data.article)data.multiple=true;
        if(article)data.article=article;
      }
    }
    let best=null,max=-Infinity;
    for(const [el,v] of candidates){
      const declared=el.matches(paperSelector)||v.multiple&&!boundary.has(el),editor=el.matches(editable);
      if(el.matches("span,strong,em,b,i,a,small")&&!editor)continue;
      if(boundary.has(el)&&!declared&&!editor)continue;
      if(!declared&&!editor&&v.leaves<2&&!el.matches("p,blockquote,div,section,li"))continue;
      const box=el.getBoundingClientRect();
      if(!box.width||!box.height)continue;
      const confidence=declared?4:editor||v.edits?3:el.matches(".xmteditor,.xmt-editor,.xmt-content,.xiumi,.KolEditor")?2:1;
      // Scoring uses only text that would actually be kept. Prefer a specific
      // article to a larger editor shell, and the innermost equal-coverage box.
      const score=Math.log2(1+v.length)+Math.log2(1+v.leaves)+
        [0,0,0.4,2,3][confidence]-(boundary.has(el)?2:0)-(el.matches("main")?0.6:0);
      if(score>max){max=score;best=el;priority=confidence}
    }
    return best;
  }
  try{
    if(mode==="pick"){
      const selection=getSelection();
      if(!selection?.rangeCount||selection.isCollapsed)return null;
      const node=selection.getRangeAt(0).commonAncestorContainer;
      root=node.nodeType===1?node:node.parentElement;
      if(!root||root===document.body||root===document.documentElement)return null;
      priority=5;
    }else if(web&&wx){
      root=document.querySelector("#js_content");priority=3;
      if(!displayed(root))return null;
    }else if(web){
      root=findArticle();
      if(root)priority=6;
      else root=paper(document.body);
    }
    if(web&&!wx&&root)skipEditorControls(root);
  }catch{
    return {error:"未能解析网页的正文结构。请在图文编辑页或预览页重新抓取。"};
  }
  if(!root)return null;
  // Keep DOM references inside the isolated world. The template reader and
  // proofreader should agree on which sheet and controls belong to the editor.
  if(scopeOnly)return {root,excluded,priority};
  const path=el=>{
    const parts=[];
    while(el&&el!==document.documentElement){
      let k=0;for(let n=el.previousElementSibling;n;n=n.previousElementSibling)k++;
      parts.push(k);el=el.parentElement;
    }
    return parts.reverse();
  };
  const articleMode=mode==="article",assets=[];
  let assetBytes=0,missed=0;
  const rows=[],styles=new WeakMap(),css=e=>{if(!styles.has(e))styles.set(e,getComputedStyle(e));return styles.get(e)};
  const num=s=>Math.round((parseFloat(s)||0)*100)/100;
  const font=e=>{
    const st=css(e);
    return {family:st.fontFamily.split(",")[0].replace(/["']/g,"").trim().slice(0,80),
      size:num(st.fontSize),color:st.color.slice(0,50),weight:num(st.fontWeight),
      line:st.lineHeight==="normal"?0:num(st.lineHeight),tracking:num(st.letterSpacing)};
  };
  let blockIndex,text="",runs=[],blanks=0,withImage=false,count=0,chars=0,totalRuns=0,images=0,trailingBreak=false;
  function flush(owner){
    const clean=text.trim(),start=text.length-text.trimStart().length;
    if(clean){
      const st=css(owner),span=clean.length;
      const used=runs.map(r=>({...r,from:Math.max(0,r.from-start),to:Math.min(span,r.to-start)})).filter(r=>r.to>r.from);
      const tag=owner.tagName;
      const index=mode==="current"?blockIndex??owner.closest("[data-index]")?.dataset.index:undefined;
      let role=mode==="current"?rolesByIndex[index]:"";
      if(!role)role=owner.closest('[role="note"],[role="doc-footnote"],[role="doc-endnote"],.footnote,.endnote,.MsoFootnoteText,.MsoEndnoteText')?"note":
        tag==="H1"||owner.id==="activity-name"?"title":/^H[2-6]$/.test(tag)?"heading":
        owner.closest("blockquote")?"quote":owner.closest("figcaption")?"caption":owner.closest("li")?"list":"";
      let top=num(st.marginTop)+num(st.paddingTop),bottom=num(st.marginBottom)+num(st.paddingBottom);
      if(owner!==root){
        for(let ancestor=owner.parentElement,level=0;ancestor&&ancestor!==root&&level<3;ancestor=ancestor.parentElement,level++){
          if(ancestor.children.length!==1)break;
          const a=css(ancestor);
          top+=num(a.marginTop)+num(a.paddingTop);bottom+=num(a.marginBottom)+num(a.paddingBottom);
        }
      }
      const align=({start:"left",end:"right","-webkit-center":"center"})[st.textAlign]||st.textAlign;
      rows.push({text:clean,role,...(index!=null?{blockIndex:Number(index)}:{}),runs:used,align,indent:num(st.textIndent),top:num(top),bottom:num(bottom),
        blanks,withImage,path:web?path(owner):[]});
      chars+=span;totalRuns+=used.length;
      if(rows.length>2500||chars>120000||totalRuns>20000)throw new Error("文章过长，请框选一部分后分段校对。");
      blanks=0;withImage=false;
    }
    text="";runs=[];blockIndex=undefined;
  }
  function append(node,owner){
    const el=node.parentElement,style=css(el);
    let s=node.data.replace(/[\u200b\u2060\ufeff]/g,"").replace(/\u00a0/g," ");
    if(!s)return;
    const preserve=/pre|break-spaces/.test(style.whiteSpace);
    if(!preserve){
      if(/^[\t\r\n ]+$/.test(s)&&(!text||/[\r\n]/.test(s)))return;
      s=s.replace(/[\r\n\t ]+/g," ");
      if(s.startsWith(" ")&&text.endsWith(" "))s=s.slice(1);
    }
    for(const [i,part] of s.split(/\r?\n/).entries()){
      if(i){if(text.trim())flush(owner);else blanks++}
      if(!part)continue;
      if(mode==="current"&&part.trim()){
        const index=el.closest("[data-index]")?.dataset.index;
        if(blockIndex!=null&&index!==blockIndex)flush(owner);
        blockIndex=index;
      }
      const from=text.length;text+=part;
      if(text.length>120000)throw new Error("单段文字过长，请分段校对。");
      if(part.trim())trailingBreak=false;
      runs.push({from,to:text.length,...font(el)});
    }
  }
  function walk(el,owner,depth){
    if(++count>65000||depth>170)throw new Error("网页结构过大，请缩小抓取范围。");
    if(excluded.has(el)||el.matches('script,style,noscript,template,svg,canvas,video,iframe,nav,aside,button,select,input,textarea,[role="toolbar"],[hidden],[aria-hidden="true"],rt,rp')||
        mode==="current"&&el.hasAttribute("data-proof-label"))return;
    const st=css(el);
    if(st.display==="none"||st.visibility==="hidden"||st.visibility==="collapse"||st.opacity==="0"||st.contentVisibility==="hidden")return;
    if(el.tagName==="IMG"){
      if(articleMode){
        const box=el.getBoundingClientRect();
        if(box.width>0&&box.height>0&&box.width<45&&box.height<45)return;
        const ref=[el.getAttribute("data-src"),el.getAttribute("data-original"),el.currentSrc,el.getAttribute("src")].find(x=>x&&x.trim()&&!/^(?:blob:|javascript:)/i.test(x));
        let src="";
        if(ref)try{
          const url=new URL(ref,document.baseURI);
          if(!url.username&&!url.password&&(/^https?:$/.test(url.protocol)||/^data:image\/(?:png|jpeg|gif|webp|avif|bmp);base64,/i.test(ref)))src=url.href;
        }catch{}
        if(!src){missed++;return}
        if((assetBytes+=src.length)>18*1024*1024||assets.length>=500)throw Error("页面图片过多，请分篇读取。");
        flush(owner);
        assets.push({at:rows.length,src,alt:(el.alt||"").slice(0,1024),w:el.naturalWidth||Math.round(box.width),h:el.naturalHeight||Math.round(box.height)});
      }
      images++;withImage=true;return
    }
    if(el.tagName==="BR"){
      if(text.trim())flush(owner);else if(trailingBreak)blanks++;
      trailingBreak=true;return;
    }
    const block=el===root||el.matches("p,li,td,th,h1,h2,h3,h4,h5,h6,figcaption,blockquote,pre")||
      /^(block|flex|grid|list-item|table-cell|flow-root)$/.test(st.display);
    if(block){flush(owner);owner=el;trailingBreak=false}
    const oldBlanks=blanks;
    for(let child=el.firstChild;child;child=child.nextSibling){
      if(child.nodeType===3)append(child,owner);
      else if(child.nodeType===1)walk(child,owner,depth+1);
    }
    if(block){
      flush(owner);
      if(el.matches("p,div,section")&&!el.textContent.trim()&&!el.querySelector("p,section,div,img,svg,hr,video")&&(el.matches("p")||el.querySelector("br")))
        blanks=Math.max(blanks,oldBlanks+1);
      trailingBreak=false;
    }
  }
  try{
    if(web&&wx&&mode!=="pick"){
      const heading=document.getElementById("activity-name");
      if(displayed(heading)&&!root.contains(heading))walk(heading,heading,0);
    }
    walk(root,root,0);
    if(editorFooter){
      // The editor appends a blank typing block, a base-format readout,
      // and private-use icon glyphs after the final article paragraph.
      while(rows.length&&/^(?:点击输入文字|[\ue000-\uf8ff*]+|基础格式\s*[：:]\s*字号\s*\d.*)$/.test(rows.at(-1).text)){
        chars-=rows.pop().text.length;
      }
    }
    if(web&&!wx&&(mode==="page"||articleMode)){
      // Secondary guard for unusual templates whose labels are split across
      // several spans, or a resource iframe with no article on its own.
      let cards=0,fields=0;
      for(const row of rows){
        const t=row.text.replace(/\s+/g,"");
        if(/^SVG互动效果[丨｜|：:]/i.test(t))cards++;
        if(/^(使用组件|使用功能|图片比例)[丨｜|：:]/.test(t))fields++;
      }
      if(cards>=2&&fields>=4)return {error:"抓取范围中仍有模板卡片，已停止校对。请点「选取正文」选择稿纸。"};
    }
    if(articleMode&&(rows.length||assets.length)){
      const author=wx?(document.querySelector("#js_name")?.textContent.trim().slice(0,512)||""):"";
      return {rows,chars,images,priority,assets,author,missed};
    }
    return rows.length?{rows,chars,images,priority}:null;
  }catch(err){return {error:err.message}}
}
function locateProofParagraph(parts,excerpt){
  if(!/(^|\.)xiumi\.us$|^mp\.weixin\.qq\.com$/i.test(location.hostname))return false;
  let el=document.documentElement;
  for(const n of parts){el=el?.children[n];if(!el)return false}
  const norm=s=>s.replace(/[\s\u200b\u2060\ufeff]/g,"");
  if(!norm(el.textContent).includes(norm(excerpt)))return false;
  el.scrollIntoView({behavior:"smooth",block:"center"});
  return true;
}
