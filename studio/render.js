(function (root) {
  "use strict";
  const A=root.ShibanArticle;
  const esc=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const lines=s=>esc(s).replace(/\n/g,"<br>");
  const px=n=>n+"px";
  // Every rule is built here from typed values. Do not pass through HTML, CSS or model attributes.
  function render(raw,choice) {
    const doc=A.normalize(raw),t=A.validateTheme(choice||doc.template||A.baseTheme);
    const text=[], sections=[];
    let count=0;
    const field=(s,role,css,more="")=>{
      const i=text.push(s)-1;
      return '<p data-index="'+i+'" data-shiban-role="'+role+'" '+more+' style="margin:0;box-sizing:border-box;max-width:100%;overflow-wrap:anywhere;'+css+'">'+lines(s)+'</p>';
    };
    const add=(html,gap=t.gap)=>sections.push('<section style="box-sizing:border-box;min-width:0;padding-top:'+(sections.length?gap:0)+'px">'+html+'</section>');
    if (doc.title) add(field(doc.title,"heading","font-weight:750;line-height:1.48;font-size:"+px(t.titleSize)+";text-align:"+t.titleAlign,"data-shiban-title"));
    if (doc.author) add(field(doc.author,"credit","color:"+t.muted+";font-size:"+px(t.noteSize)+";text-align:"+t.titleAlign,"data-shiban-author"),6);
    const groups=A.groups(doc.blocks);
    for(let j=0;j<groups.length;j++) {
      const {kind,block:b,photos,caption}=groups[j];
      if (kind==="heading") {
        count++;
        const size=Math.max(t.bodySize,t.headingSize-(b.level>2?2:0));
        const styles={
          plain:"",bar:"border-left:4px solid "+t.accent+";padding:1px 12px",
          underline:"border-bottom:2px solid "+t.accent+";padding:4px 3px",
          pill:"padding:5px 16px;background:"+t.tint+";border-radius:22px",
          number:"",lines:"padding:6px 12px;border-top:1px solid "+t.accent+";border-bottom:1px solid "+t.accent
        };
        const marker=t.heading==="number"?'<span aria-hidden="true" style="display:block;color:'+t.accent+';font-weight:800;font-size:14px;letter-spacing:2px">'+String(count).padStart(2,"0")+'</span>':"";
        add('<section style="text-align:'+t.headingAlign+'">'+marker+field(b.text,kind,"display:inline-block;vertical-align:top;line-height:1.5;color:"+t.accent+";font-size:"+px(size)+";font-weight:700;"+styles[t.heading],'data-level="'+b.level+'"')+'</section>',t.headingGap);
      } else if (kind==="gallery") {
        const frame={none:"",card:"background:"+t.tint+";padding:12px;border-radius:10px",outline:"border:1px solid "+t.accent+";padding:10px;border-radius:10px"}[t.photoFrame];
        const content=photos.map((p,i)=>{
          const pair=t.gallery==="pairs" && photos.length>1 && !(photos.length%2 && i===photos.length-1);
          const idx=text.push("")-1;
          const style="box-sizing:border-box;vertical-align:middle;display:inline-block;height:auto;max-width:100%;width:"+
            (pair?"49%":"100%")+";border-radius:"+px(t.photoRadius)+";margin:"+(i>=(pair?2:1)?"8px":"0")+" "+(pair&&i%2===0?"2%":"0")+" 0 0";
          return '<img referrerpolicy="no-referrer" data-index="'+idx+'" style="'+style+'" src="'+esc(p.src)+'" alt="'+esc(p.alt)+'">';
        }).join("");
        const label=caption?field(caption.text,"caption","padding-top:7px;line-height:1.6;text-align:"+t.captionAlign+";color:"+t.muted+";font-size:"+px(t.captionSize)):"";
        add('<section style="box-sizing:border-box;'+frame+'"><section style="line-height:0;font-size:0;text-align:center">'+content+'</section>'+label+'</section>');
      } else if (kind==="paragraph") {
        let items="";
        do {
          if (items) items+='<section style="height:'+px(t.gap)+'"></section>';
          items+=field(groups[j].block.text,kind,"color:"+t.ink+";font-size:"+px(t.bodySize)+";line-height:"+t.leading+";text-indent:"+t.indent+"em");
          if(groups[j+1]?.kind!=="paragraph") break;
          j++;
        } while (true);
        const style={none:"",section:"padding:14px;background:"+t.tint+";border-radius:10px",topline:"padding-top:12px;border-top:2px solid "+t.accent}[t.bodyFrame];
        add('<section style="'+style+'">'+items+'</section>');
      } else if(kind==="quote") {
        const style={plain:"font-style:italic",stripe:"border-left:3px solid "+t.accent+";padding:6px 14px",card:"padding:14px;border-radius:10px;background:"+t.tint}[t.quote];
        add(field(b.text,kind,"font-size:"+px(t.bodySize)+";line-height:"+t.leading+";"+style));
      } else if(kind==="list") {
        add('<section style="display:flex;align-items:baseline"><span aria-hidden="true" style="color:'+t.accent+';padding-right:9px">•</span>'+field(b.text,kind,"font-size:"+px(t.bodySize)+";line-height:"+t.leading)+'</section>',groups[j-1]?.kind==="list"?6:t.gap);
      } else {
        const cap=kind==="caption";
        add(field(b.text,kind,"line-height:1.65;color:"+t.muted+";font-size:"+px(cap?t.captionSize:t.noteSize)+";text-align:"+(cap?t.captionAlign:kind==="credit"?"right":"left")),cap?7:t.gap);
      }
    }
    const font=t.font==="serif"?"Songti SC,SimSun,serif":"system-ui,PingFang SC,Microsoft YaHei,sans-serif";
    const html='<section data-shiban-article style="width:100%;max-width:100%;box-sizing:border-box;overflow-wrap:anywhere;-webkit-text-size-adjust:100%;font-family:'+font+';background:'+t.paper+';color:'+t.ink+';font-size:'+px(t.bodySize)+';line-height:'+t.leading+';padding:22px '+px(t.inset)+' 28px">'+sections.join("")+'</section>';
    return {html,text};
  }
  root.ShibanRender=render;
})(globalThis);
