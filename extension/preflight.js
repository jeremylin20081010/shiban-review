"use strict";
// Pure checks also work for image-only drafts. A figure may have one
// shared caption or no caption. Never invent one for an unlabelled photo.
function figureIssues(blocks){
  const issues=[];
  const add=(index,title,note)=>issues.push({index,title,note});
  for(const [i,b] of blocks.entries()){
    if(b.text&&placeholder(b.text)!==null)add(i,"配图标记未替换","请补充对应照片或检查文件名。");
    if(b.type==="image"&&!b.src)add(i,"图片没有来源","请选择替换照片。");
  }
  for(const g of photoGroups(blocks).list){
    const n=g.images.length,expected=g.scope.count||blocks[g.caption].photoCount;
    if(!n)add(g.caption,"图注未关联图片","请检查图注方向、相邻图片和其他图注的范围。");
    else if(expected>n)add(g.caption,"图组缺图","预计 "+expected+" 张，实际关联 "+n+" 张。");
    else if(g.scope.refs.length&&!blocks[g.caption].manualCount){
      const refs=g.images.map(i=>photoNumber(blocks[i]));
      if(refs.every(Number.isFinite)&&refs.some((v,i)=>v!==g.scope.refs[i]))
        add(g.caption,"图号与文件顺序不同","图注为 "+g.scope.refs.join("、")+"，文件编号为 "+refs.join("、")+"，请核对。");
    }
  }
  return issues;
}
function previewIssues(article,blocks){
  const issues=figureIssues(blocks),box=article.getBoundingClientRect();
  const add=(index,title,note)=>issues.push({index,title,note});
  const seen=new Set();
  for(const el of article.querySelectorAll("[data-index]")){
    const index=Number(el.dataset.index),b=blocks[index];
    if(!b)continue;
    if(seen.has(index))add(index,"内容重复排入","同一项在模板中出现多次，请核对。");
    seen.add(index);
    if(b.type==="rule")continue;
    const rect=el.getBoundingClientRect();
    const photo=b.type==="image"&&(el.matches("img")?el:el.querySelector("img"));
    if(photo&&b.src&&photo.complete&&!photo.naturalWidth){
      add(index,"图片加载失败","请核对图片来源或替换照片。");continue;
    }
    if(!box.width||!rect.width)continue;
    if(rect.left<box.left-2||rect.right>box.right+2||el.clientWidth&&el.scrollWidth>el.clientWidth+2)
      add(index,"内容超出预览宽度","请检查边距、固定宽度或长行。");
    if(b.type==="body"&&b.text?.length>=24&&box.width<=450){
      const css=getComputedStyle(el);
      const usable=rect.width-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight);
      if(css.display!=="inline"&&usable<box.width*.66)
        add(index,"正文栏偏窄","正文可用宽度约 "+Math.round(usable)+" px。请核对是否需要分栏或切换统一套版。");
    }
  }
  blocks.forEach((b,i)=>{
    if(b.type!=="rule"&&!seen.has(i))add(i,"预览中未找到此项","请核对模板和文稿。");
  });
  return issues;
}
function installPreflight(referenceForDraft,onChange){
  const article=$("article"),width=$("phoneWidth"),panel=$("recheck"),list=$("checkList");
  let timer,items=[],shown=0;
  function page(){
    for(const issue of items.slice(shown,shown+15)){
      const b=document.createElement("button"),note=document.createElement("span");
      const index=issue.index,block=doc.blocks[index];
      b.type="button";
      b.textContent=(block?"第 "+(index+1)+" 项 · "+roles[block.type]+" · ":"")+issue.title;
      note.textContent=issue.note;b.append(note);
      b.onclick=()=>{
        if(!block||doc.blocks[index]!==block){$("proofBtn").click();return}
        const el=article.querySelector('[data-index="'+index+'"]');
        el?.scrollIntoView({block:"center"});edit(index);
      };
      list.append(b);shown++;
    }
    $("checkMore").hidden=shown>=items.length;
  }
  function run(){
    if(!doc)return;
    const ref=referenceForDraft(),blocks=doc.blocks;
    let warning="",complete=false;
    items=[];shown=0;list.replaceChildren();
    try{
      items=previewIssues(article,blocks);
      const data=readProofPage("current",article,blocks.map(b=>b.type));
      if(data?.error)warning=data.error;
      else if(data?.rows?.length){
        const audit=ProofCore.audit(data.rows,ref);
        complete=true;
        for(const issue of audit.issues){
          const group=audit.groups[issue.group];
          const row=issue.row??group.b[0];
          const index=data.rows[row]?.blockIndex;
          items.push({index,title:issue.title,note:issue.note});
        }
        if(audit.omitted||audit.limited)warning="长文结果已精简，请分节校对。";
      }else if(ref||blocks.some(b=>b.text&&b.type!=="rule"))warning="无法读取成稿文字，请打开校对文章核对。";
    }catch{warning="本次复检未完成，请打开校对文章重试。"}
    panel.classList.toggle("attention",!!items.length||!!warning);
    $("checkCount").textContent=(items.length?items.length+" 项待核对":warning?"未完成":"未发现异常")+(warning&&items.length?" · 未完成":"");
    $("checkScope").textContent=[warning,complete?(ref?"已对照本稿原文。":"已查标点、版式和图组。对照文案请在「校对文章」中用当前成稿和原文完成一次比对。"):"仅检查图组和预览。","点提示核对，复检不会改写稿件。"].join(" ");
    page();
  }
  function schedule(){
    clearTimeout(timer);list.replaceChildren();$("checkMore").hidden=true;
    $("checkCount").textContent="检查中…";$("checkScope").textContent="";
    timer=setTimeout(run,320);
  }
  function mode(){
    const phone=$("paper").classList.contains("phone");
    width.hidden=!phone;
    $("phone").setAttribute("aria-pressed",String(phone));
    $("wide").setAttribute("aria-pressed",String(!phone));
    $("paper").style.setProperty("--phone-width",width.value+"px");
    schedule();
  }
  width.onchange=mode;on("phone",mode);on("wide",mode);on("checkMore",page);
  new MutationObserver(()=>{onChange();schedule()}).observe(article,{childList:true});
  new ResizeObserver(([entry])=>{
    const value=Math.round(entry.contentRect.width)+" px";
    if($("actualWidth").textContent!==value){$("actualWidth").textContent=value;schedule()}
  }).observe(article);
  article.addEventListener("error",schedule,true);
  mode();
  return schedule;
}
