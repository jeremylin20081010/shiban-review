"use strict";
// Compile a validated design into the same per-role styles used by the editor,
// Word exporter, native proofreader, review snapshots and Xiumi writer.
const Design=(()=>{
  function styles(t,options={}){
    const a=options.color||t.accent,body=options.size||t.bodySize,lh=options.line||t.leading;
    const font="font-family:"+(t.font==="serif"?"'Songti SC',SimSun,serif":"'Microsoft YaHei','PingFang SC',sans-serif")+";";
    const text=(size,ink,align="left",line=1.65)=>font+"margin:0;font-size:"+size+"px;color:"+ink+";text-align:"+align+";line-height:"+line+";";
    const head={
      bar:"border-left:4px solid "+a+";padding:2px 12px;",
      underline:"border-bottom:2px solid "+a+";padding:3px 2px;",
      lines:"padding:6px 12px;border-top:1px solid "+a+";border-bottom:1px solid "+a+";",
      pill:"background-color:"+t.tint+";border-radius:24px;padding:5px 15px;",
      plain:"",number:""
    };
    const quote={plain:"font-style:italic;",stripe:"border-left:3px solid "+a+";padding:4px 14px;",card:"background-color:"+t.tint+";border-radius:10px;padding:13px;"};
    return {
      title:text(t.titleSize,t.ink,t.titleAlign,1.5)+"font-weight:700;",
      heading:text(t.headingSize,a,t.headingAlign,1.55)+"font-weight:700;display:inline-block;max-width:100%;vertical-align:top;"+head[t.heading],
      intro:text(body,a,"left",lh),body:text(body,t.ink,"left",lh)+"text-indent:"+t.indent+"em;",
      meta:text(body,t.ink,"left",lh)+"background-color:"+t.tint+";padding:6px 12px;",
      note:text(t.noteSize,t.muted),caption:text(t.captionSize,t.muted,t.captionAlign),
      quote:text(body,t.ink,"left",lh)+quote[t.quote],credit:text(t.noteSize,t.muted,"right"),
      image:"border-radius:"+t.photoRadius+"px;",rule:"border-top:1px solid "+a+";margin:0;"
    };
  }
  function make(raw){
    const design=ShibanArticle.validateTheme(raw);
    return {id:crypto.randomUUID(),name:design.name,desc:"AI 设计 · "+design.bodySize+"px 正文",color:design.accent,styles:styles(design),design};
  }
  // Preserve the native block indices even for paired photos, leading captions,
  // decorative numbering and section-wide backgrounds.
  function compose(d,t,parts,groups){
    const a=d.options.color||t.accent,bs=d.blocks;
    const wrap=(html,css="")=>'<section style="box-sizing:border-box;max-width:100%;'+css+'">'+html+'</section>';
    const outline={none:"",outline:"border:1px solid "+a+";border-radius:10px;padding:10px;",card:"background-color:"+t.tint+";border-radius:10px;padding:12px;"}[t.photoFrame];
    const frame={none:"",section:"padding:14px;background-color:"+t.tint+";border-radius:10px;",topline:"padding-top:12px;border-top:2px solid "+a+";"}[t.bodyFrame];
    const gap=(html,n)=>wrap(html,"padding-top:"+n+"px;");
    const result=[];
    const push=(html,n=t.gap)=>result.push(gap(html,result.length?n:0));
    function gallery(ids){
      const rows=[];
      for(let k=0;k<ids.length;k++){
        let html=parts[ids[k]];
        if(t.gallery==="pairs" && k+1<ids.length && !groups.at.get(ids[k])?.scope.vertical){
          const ratio=i=>clamp((bs[i].w||640)/(bs[i].h||420),.05,20);
          const left=ratio(ids[k]),right=ratio(ids[k+1]);
          const width=+(98*left/(left+right)).toFixed(3);
          const style="display:inline-block;vertical-align:middle;line-height:0;width:";
          html=wrap(html,style+width.toFixed(3)+"%;margin-right:2%;")+wrap(parts[ids[++k]],style+(98-width).toFixed(3)+"%;");
        }
        rows.push(wrap(html,"font-size:0;line-height:0;padding-top:"+(rows.length?8:0)+"px;"));
      }
      return rows.join("");
    }
    for(let i=0;i<bs.length;){
      const type=bs[i].type,g=groups.at.get(i);
      if(g&&g.start===i){
        const before=g.caption===i,photos=gallery(g.images),caption=parts[g.caption];
        push(wrap(before?caption+gap(photos,7):photos+gap(caption,7),outline));i=g.end;continue;
      }
      if(type==="image"){
        const ids=[];
        do{ids.push(i++)}while(bs[i]?.type==="image"&&!groups.at.has(i));
        push(wrap(gallery(ids),outline));continue;
      }
      if(type==="body"){
        let html=parts[i++];
        while(bs[i]?.type==="body")html+=gap(parts[i++],t.gap);
        push(wrap(html,frame));continue;
      }
      if(type==="heading")push(wrap(parts[i],"text-align:"+(d.options.roleStyles?.heading?.align||t.headingAlign)+";"),t.headingGap);
      else push(parts[i],["note","credit","caption"].includes(type)?Math.min(t.gap,8):t.gap);
      i++;
    }
    return wrap(result.join(""),"width:100%;overflow-wrap:anywhere;padding:20px "+t.inset+"px 26px;background-color:"+t.paper+";color:"+t.ink+";");
  }
  return {make,styles,compose};
})();
