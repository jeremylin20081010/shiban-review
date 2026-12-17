"use strict";
// Only a small, typed description of a component crosses the page boundary.
// No copied element trees, remote references or executable markup.
const wingIcon="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 84 64">
<defs><linearGradient id="a" x1="0%" x2="95%" y1="15%" y2="75%"><stop stop-color="#f5d365"/><stop offset=".42" stop-color="#ffe799"/><stop offset="1" stop-color="#bd8829"/></linearGradient><linearGradient id="b" x1="0" y1="0" x2=".8" y2="1"><stop stop-color="#f8d875"/><stop offset="1" stop-color="#d9a634"/></linearGradient></defs>
<path fill="url(#a)" d="M40 38C50 27 68 21 79 1Q81 10 76 17L81 12Q81 20 74 26L79 23Q78 31 69 35L75 34Q67 42 54 42L44 46Z"/>
<path fill="url(#b)" d="M32 38C23 36 10 33 1 24Q9 27 19 29Q37 28 47 36Q55 41 61 41Q66 38 71 42L80 44L72 46Q65 55 53 57Q40 58 32 53L20 59L22 55L14 56L28 47L33 45L19 38Z"/>
<path fill="#fff3be" opacity=".6" d="M21 32Q42 31 50 42Q42 36 21 32M50 36L73 14Q63 28 50 36"/>
</svg>`);
builtin.push({
  id:"goldwing",name:"金羽红笺",desc:"金色飞鸽 · 弧线小标题",color:"#bc301e",
  styles:{
    title:"font-size:24px;font-weight:700;text-align:center;line-height:1.5;color:#bc301e;margin:8px 0 24px;",
    heading:"font-size:18px;font-weight:700;text-align:center;line-height:1.55;color:#bc301e;letter-spacing:0.6px;margin:0;",
    body:"font-size:15px;line-height:2;letter-spacing:1px;text-align:justify;text-indent:30px;color:#111111;margin:0 0 10px;",
    intro:"font-size:15px;line-height:2;letter-spacing:1px;text-align:justify;text-indent:30px;color:#111111;margin:0 0 10px;"
  },
  composition:{
    heading:{align:"center",box:"border-bottom:3px solid #bc301e;border-radius:0 0 10px 10px;padding:0 15px 7px;",top:16,bottom:30,ornament:{kind:"wing",width:36,offset:10,side:"right"}},
    body:{box:"border-top:3px solid #d95645;border-left:3px solid #d95645;border-right:3px solid #d95645;border-bottom:3px solid #d95645;border-radius:10px;padding:18px 11px 8px;",join:true,pictures:true,top:0,bottom:16},
    lead:{box:"border-top:3px solid #d95645;border-left:3px solid #d95645;border-right:3px solid #d95645;border-bottom:3px solid #d95645;border-radius:10px;background-color:#fdf8f2;padding:18px 11px 8px;",join:true,pictures:true,top:0,bottom:16}
  }
});
function safeComposition(src){
  const result={};
  const amount=(n,max=64)=>clamp(Number(n)||0,0,max);
  for(const role of ["heading","body","lead"]){
    const value=src?.[role];
    if(!value||typeof value!=="object")continue;
    const box=safeStyles({body:value.box}).body||"";
    const item={box,top:amount(value.top),bottom:amount(value.bottom)};
    if(role==="heading"){
      item.align=["left","center","right"].includes(value.align)?value.align:"center";
      item.full=value.full===true;
      const o=value.ornament;
      if(o){
        const icon={side:o.side==="left"?"left":"right",offset:amount(o.offset,22),width:clamp(amount(o.width,88)||32,9,88)};
        if(o.kind==="wing")icon.kind="wing";
        else if(typeof o.src==="string"&&o.src.length<=320000&&/^data:image\/(?:png|jpeg|webp|gif);base64,[a-zA-Z0-9+/]+=*$/.test(o.src))icon.src=o.src;
        if(icon.kind||icon.src)item.ornament=icon;
      }
    }else{
      item.join=value.join===true;
      item.pictures=value.pictures===true;
    }
    if(box||item.ornament||role==="heading")result[role]=item;
  }
  return Object.keys(result).length?result:null;
}
function composeArticle(blocks,parts,theme,color){
  const layout=theme.composition;
  if(!layout)return parts.join("");
  const paint=item=>escapeHTML(item.box.replaceAll(theme.color,color));
  const html=[];
  let beforeHeading=true;
  for(let i=0;i<parts.length;i++){
    const type=blocks[i].type;
    if(type==="heading"){
      beforeHeading=false;
      const h=layout.heading;
      if(!h){html.push(parts[i]);continue}
      const o=h.ornament;
      const icon=o?`<section aria-hidden="true" style="text-align:${o.side};margin-${o.side}:-${o.offset}px;line-height:0;padding-bottom:1px;"><img alt="" width="${o.width}" src="${escapeHTML(o.src||wingIcon)}" style="width:${o.width}px;max-width:100%;height:auto;display:inline-block;vertical-align:bottom;"></section>`:"";
      const inset=o?o.offset*2:0;
      html.push(`<section style="text-align:${h.align};margin:${h.top}px 0 ${h.bottom}px;line-height:0;"><section style="vertical-align:top;display:inline-block;max-width:calc(100% - ${inset}px);${h.full?"width:100%;":""}box-sizing:border-box;">${icon}<section style="box-sizing:border-box;${paint(h)}">${parts[i]}</section></section></section>`);
      continue;
    }
    const frame=beforeHeading&&layout.lead||layout.body;
    if(!frame||!(type==="body"||type==="intro"&&beforeHeading)){html.push(parts[i]);continue}
    let last=i;
    if(frame.join){
      while(last+1<parts.length){
        const next=blocks[last+1].type;
        if(!["body","note","quote"].includes(next)&&!(frame.pictures&&["image","caption"].includes(next)))break;
        last++;
      }
    }
    html.push(`<section style="box-sizing:border-box;margin:${frame.top}px 0 ${frame.bottom}px;${paint(frame)}">${parts.slice(i,last+1).join("")}</section>`);
    i=last;
  }
  return html.join("");
}
