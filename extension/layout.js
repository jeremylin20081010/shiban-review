"use strict";
const roles={title:"大标题",intro:"导语",heading:"小标题",body:"正文",quote:"引用",meta:"信息栏",note:"注释",caption:"图注",credit:"署名",image:"图片",rule:"分隔线"};
const builtin=[
  {id:"leaf",name:"青山来信",color:"#237364",desc:"活动纪实 · 自然随笔"},
  {id:"blue",name:"深蓝简报",color:"#3055a0",desc:"新闻动态 · 通知公告"},
  {id:"ink",name:"墨色书页",color:"#484748",desc:"人物专访 · 长文阅读"},
  {id:"red",name:"朱印雅集",color:"#a64137",desc:"文化讲座 · 节日主题"},
  {id:"sun",name:"日光手记",color:"#b56219",desc:"招新预告 · 生活分享"}
];
const escapeHTML=s=>String(s??"").replace(/[&<>"']/g,x=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[x]));
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
const norm=s=>s.toLowerCase().replace(/[\s\p{P}\p{S}]/gu,"");
const filename=s=>s.replace(/\.[^.]+$/,"");
function plain(text){
  return text.replace(/\r\n?/g,"\n").split("\n").map(s=>({text:s.trim()})).filter(r=>r.text);
}
const creditRe=/^(?:文案|文编|撰文|文字|文稿|文|图|图片|插图|插画|绘图|配图|海报|摄影|摄像|审核|审校|审稿|校对|编辑|统筹|指导|责编|供稿|来源|排版|策划|美编|作者|主编|出品|图文|设计|监制|记者|通讯员|一审|二审|三审|终审|初审|复审|责任编辑|图片来源|特别鸣谢)(?:\s*[：:丨|/｜·—]\s*|\s+)/;
const infoRe=/^(?:活动|讲座|比赛|报名|集合|开幕|展览|演出|截止|举办|上课|培训|入场|开讲)?(?:地点|时间|日期|方式|地址|对象|主题|费用|嘉宾|主讲人?|主持人?|联系人|联系方式|电话|邮箱|须知|流程|主办(?:方|单位)?|协办(?:方|单位)?|承办(?:方|单位)?)\s*[:：]/;
const numbered=/^(?:[一二三四五六七八九十百]+[、.．丨｜\s]|[（(][一二三四五六七八九十\d]+[）)]|第[\d一二三四五六七八九十]+[部分章节幕篇讲站期]|(?:part|chapter)\s*[\d一二三四五六七八九十]+|(?:0?\d{1,2})[、.．｜|丨\s]\s*(?!\d))/i;
const capRe=/^(?:[▲△↑▼▽↓📷]|图(?:片)?\s*[一二三四五六七八九十零〇两0-9０-９]+(?:\s|[：:、.．｜|丨—–\-~～至到和及与,，]|$)|(?:图注|照片|组图|图片说明|图说|图组)\s*[:：｜丨]|图[为示]|(?:以上|以下|上面|下面|上方|下方|上|下|左|右)(?:[一二两三四五六七八九十\d]+张?)?(?:图|张照片|幅照片)(?:[为是系：:、，\s]|分别|均|展示|记录|$)|(?:左|上)[：:].+(?:右|下)[：:])/;
const noteRe=/^(?:[（(【\[]?\s*(?:注(?:释|解)?|附注|备注|脚注|尾注|编者注|编注|译者注|译注|作者注|原注|补充说明|特别说明|说明|数据来源|资料来源|参考资料|notes?)\s*(?:[一二三四五六七八九十\d①-⑳]+)?\s*(?:[:：丨｜|】\]]|[.．、]\s|$)|(?:※|＊|\*(?![*\s]))\s*\S|\[\^[^\]\n]{1,20}\]\s*[:：])/i;
const inlineNoteRe=/[（(【\[]\s*(?:注(?:释)?|备注|编者注|译注|编注|附注|说明|原注|作者注)\s*\d*\s*[：:][^（）()【】\[\]\n]+[）)】\]]|[〔\[]\d{1,3}[〕\]]|[①-⑳]+|(?<=\p{Script=Han})[⁰¹²³⁴⁵⁶⁷⁸⁹]+/gu;
// The injected template reader receives these patterns as plain strings.
const templateRules={note:noteRe.source,inline:inlineNoteRe.source,caption:capRe.source,credit:creditRe.source,meta:infoRe.source};
const sectionLabel=/^(?:【[^】]+】|0[1-9]|[一二三四五六七八九十]|尾声|结语|前言|序言|缘起|活动回顾|活动预告|活动详情|活动安排|活动流程|报名方式|温馨提示|写在最后|精彩瞬间|嘉宾介绍|现场直击|精彩回顾|活动须知|注意事项|招募对象|参与方式|讲座信息|内容简介|关于我们|联系我们|报名须知)$/;
const pairedHeading=/^[\p{Script=Han}]{3,10}\s+[\p{Script=Han}]{3,12}$/u;
function sectionPhrase(text,next){
  const paragraph=next?.text?.trim()||"";
  return pairedHeading.test(text)&&!textRole(text)&&paragraph.length>=18&&
    !["note","caption","credit","title","heading"].includes(next.hint||next.type)&&!textRole(paragraph);
}
// Revisit ambiguous image-adjacent labels in older projects once. The
// original text, photos and manually edited types in new projects stay intact.
function restoreDraft(d){
  if(d.roleVersion===2)return d;
  const blocks=d.blocks.map((b,i)=>["caption","note"].includes(b.type)&&sectionPhrase(b.text,d.blocks[i+1])?
    {...b,type:"heading"}:b);
  return {...d,blocks,roleVersion:2};
}
function textRole(text){
  if(noteRe.test(text))return "note";
  if(text.length<120&&(capRe.test(text)||/^(?:(?:以上|以下|上面|下面|上方|下方|上|下|左[、和与]?右|上[、和与]?下)?[两一二三四五六七八九十\d]{1,2}(?:张|幅)?(?:照片|图)|从(?:左[至到]右|上[至到]下))\s*(?:[：:｜丨]|分别|均为|依次|为|展示|记录|$)/.test(text)))return "caption";
  if(creditRe.test(text)&&text.length<=100)return "credit";
  if(infoRe.test(text)&&text.length<=160)return "meta";
  if(/^(导语|编者按|前言|引言|按语)\s*(?:[:：]|$)/.test(text))return "intro";
  if(/^[“「『].+[”」』]$/.test(text)&&text.length<=200)return "quote";
  return "";
}
// Compare formatting within the original only. A small font in the proof
// target alone must never turn an accidentally misformatted paragraph into a note.
function draftRoles(rows,tree=null){
  const hints=rows.map(r=>r.hint||textRole(r.text?.trim()||""));
  // Match ambiguous labels to the template only when supported by an
  // image in the manuscript. A mixed template needs a matching photo count
  // for ordinal evidence. Otherwise use only the dominant pattern.
  const flow=tree?TemplateTree.analyze(tree).get(tree.root):[];
  const labelled=flow.flatMap((n,j)=>n.role==="image"?[flow[j+1]?.role==="caption"]:[]);
  const usual=labelled.length>0&&labelled.filter(Boolean).length/labelled.length>=.75;
  const isPhoto=r=>r?.type==="image"||placeholder(r?.text||"")!==null;
  const aligned=labelled.length&&rows.filter(isPhoto).length===labelled.length;
  let ordinal=-1;
  const sizes=new Map(),inks=new Map();
  function count(map,key,n){if(key)map.set(key,(map.get(key)||0)+n)}
  const common=map=>[...map].sort((a,b)=>b[1]-a[1])[0]?.[0];
  for(const [i,r] of rows.entries()){
    if(!r.text||hints[i]||r.list||r.center||r.bold||!r.size)continue;
    const n=Math.min(80,r.text.length);
    count(sizes,r.size,n);count(inks,r.ink,n);
  }
  const size=common(sizes),ink=common(inks)||"#333333";
  const light=c=>parseInt(c.slice(1,3),16)*.299+parseInt(c.slice(3,5),16)*.587+parseInt(c.slice(5,7),16)*.114;
  let notes=false;
  for(const [i,r] of rows.entries()){
    if(isPhoto(r))ordinal++;
    const t=r.text?.trim()||"";
    if(!t)continue;
    if(/^(?:【)?(?:注释|附注|脚注|尾注|参考资料|参考文献)(?:】|[：:])?$/.test(t)){
      notes=true;hints[i]="heading";continue;
    }
    if(hints[i]&&hints[i]!=="note")notes=false;
    if(hints[i])continue;
    // A styled caption can also consist of two parallel Chinese phrases.
    const paired=!r.list&&sectionPhrase(t,rows[i+1]);
    const prev=rows[i-1],next=rows[i+1];
    const nearImage=r.withImage||isPhoto(prev);
    const muted=r.ink&&light(r.ink)>=light(ink)+24,small=r.size&&r.size<=(size||12)*.94;
    if(paired&&!(nearImage&&!r.bold&&(small||muted)&&(r.center||small&&muted))){
      hints[i]="heading";continue;
    }
    if(!r.list&&!r.bold&&t.length<=60&&!numbered.test(t)&&!sectionLabel.test(t)&&placeholder(t)===null){
      const label=t.length<=34&&!/[。！？；.!?;，,：:]$/.test(t);
      const boundary=!next||isPhoto(next)||["credit","note","heading","title","meta"].includes(hints[i+1]);
      const slot=aligned?labelled[ordinal]:usual;
      const multiple=isPhoto(prev)&&isPhoto(rows[i-2]);
      const score=(label?2:-4)+(boundary||multiple&&label?2:0)+(r.center?2:0)+(muted?2:0)+(small?1:0)+
        (slot?2:0)+(/^（.*）$/.test(t)?2:0)-(r.size>=(size||12)*1.2?6:0);
      if(nearImage&&score>=4){hints[i]="caption";continue}
      if(!nearImage&&r.center&&muted&&small){hints[i]="note";continue}
    }
    if(notes&&/^(?:\[\d+\]|〔\d+〕|[①-⑳]|\d+[.、．]\s*|[（(]\d+[）)])/.test(t)){hints[i]="note";continue}
    notes=false;
    if(r.list||r.bold||r.center||r.withImage||rows[i-1]?.type==="image")continue;
    if(/^（[^（）\n]{2,100}）$/.test(t)&&!/^（[一二三四五六七八九十\d]+）$/.test(t)||
       r.size&&r.size<=size*.9&&r.ink&&light(r.ink)>=light(ink)+32)hints[i]="note";
  }
  return hints;
}
function placeholder(s){
  const m=s.match(/^(?:!\[[^\]]*\]\(([^)]+)\)|[【\[（(〈<]\s*(?:(?:此处)?(?:插入|放置)?(?:配图|图片|照片|图|image|img)\s*[:：#]?\s*(.*?)|([^】\]]+\.(?:png|jpe?g|webp|gif)))\s*[】\]）)〉>]|(?:图片|配图)\s*(\d+))$/i);
  return m? (m.slice(1).find(Boolean)||"").trim():null;
}
// Parse scope independently of the template. Never expand an unbounded range
// or interpret years and other numbers in the caption as file references.
function captionScope(value){
  const s=value.normalize("NFKC").trim().replace(/^(?:图注|组图|图片说明|图说|图组)\s*[:|丨]\s*/,"");
  function number(v){
    if(/^\d+$/.test(v))return +v;
    const digit=c=>"零一二三四五六七八九".indexOf(c==="两"?"二":c==="〇"?"零":c);
    if(v.includes("十")){
      const [a,b]=v.split("十");return (a?digit(a):1)*10+(b?digit(b):0);
    }
    return digit(v);
  }
  const refs=[],prefix=s.match(/^图(?:片)?\s*([一二三四五六七八九十零〇两\d]{1,3})(?!\d)/);
  if(prefix){
    refs.push(number(prefix[1]));
    let tail=s.slice(prefix[0].length);
    while(refs.length<60){
      const m=tail.match(/^\s*([、,及与和至到~—–-])\s*(?:图(?:片)?\s*)?([一二三四五六七八九十零〇两\d]{1,3})(?![\d年月日时人个])(?=$|分别|均为|[\s:、,及与和至到~—–|丨为是系-])/);
      if(!m)break;
      const n=number(m[2]),prev=refs.at(-1);
      if(/[至到~—–-]/.test(m[1])){
        if(n<=prev||n-prev>60-refs.length)break;
        for(let k=prev+1;k<=n;k++)refs.push(k);
      }else if(n>0&&!refs.includes(n))refs.push(n);
      tail=tail.slice(m[0].length);
    }
  }
  const count=s.match(/^(?:以上|以下|上面|下面|上方|下方|上|下|共|这|前|后)?([一二三四五六七八九十两\d]{1,2})(?:幅|张)?(?:图|照片)/);
  const axes=s.replace(/\s+/g,"");
  const pairedX=/左[、,和与及]?右(?:两|二|2)(?:张|幅)?(?:图|照片)/.test(axes);
  const pairedY=/上[、,和与及]?下(?:两|二|2)(?:张|幅)?(?:图|照片)/.test(axes);
  const directional=pairedX||pairedY||/左图.{0,95}右图|上图.{0,95}下图|左:.{0,95}右:|上:.{0,95}下:/.test(s);
  const single=/^(?:上图|下图|左图|右图|本图|此图|这张照片|最后一张|第[一二三四五六七八九十\d]+张)/.test(s);
  const before=/^(?:下图|下[一二两三四五六七八九十\d]+(?:张|幅)?(?:图|照片)|以下|下方|下面|[▼▽↓])/.test(s);
  const horizontal=pairedX||/左图.{0,95}右图|左:.{0,95}右:|左右两图|从左(?:至|到)右/.test(s);
  const vertical=pairedY||/上图.{0,95}下图|上:.{0,95}下:|上下两图|从上(?:至|到)下/.test(s);
  const ordered=/从左[至到]右|从上[至到]下/.test(s);
  const plural=/^(?:组图|图组|以上各图|以下各图|以上照片|以下照片|多图)/.test(value.trim())||ordered;
  // "下图：左右两张照片" is plural despite the singular prefix.
  const inner=s.match(/^(?:下图|上图|图为|图示|[▲▼△▽↑↓])\s*[:，,]?\s*(?:共)?([一二三四五六七八九十两\d]{1,2})(?:张|幅)(?:图|照片)/);
  const total=count||inner;
  return {refs,before,plural,horizontal,vertical,count:refs.length||(total?number(total[1]):directional?2:single&&!ordered?1:0)};
}
// Retain this narrow adjacency check for single-slot recognition. All
// operations involving movement, placement and output use photoGroups.
function hasCaption(blocks,i){
  return blocks[i]?.type==="image"&&blocks[i+1]?.type==="caption"&&placeholder(blocks[i+1].text)===null&&!captionScope(blocks[i+1].text).before;
}
function photoGroups(blocks){
  const at=new Map(),list=[];
  // Resolve competing leading/trailing claims on a contiguous run first.
  // Keep the original reading order for placement and diagnostics.
  const claims=[];
  for(const [c,b] of blocks.entries()){
    if(b.type!=="caption"||placeholder(b.text)!==null)continue;
    const scope=captionScope(b.text);
    const rank=b.manualCount?5:scope.refs.length?4:scope.count?3:b.photoCount?2:scope.plural?1:0;
    if(b.manualCount)scope.count=b.manualCount;
    claims.push({c,b,scope,rank});
  }
  for(const {c,b,scope} of claims.sort((a,b)=>b.rank-a.rank||a.c-b.c)){
    const dir=scope.before?1:-1;
    const images=[],max=scope.count||b.photoCount||Infinity;
    for(let j=c+dir;blocks[j]?.type==="image"&&!at.has(j)&&images.length<max;j+=dir){
      const p=blocks[j];
      if(images.length&&!scope.count&&!scope.plural&&!b.photoCount){
        // A loose file placed by the layout engine is not evidence of a
        // shared caption. An exact descriptive name can single out a photo.
        if(p.autoPlace||blocks[images[0]].autoPlace||auxiliaryPhoto(p)||auxiliaryPhoto(blocks[images[0]]))break;
        const key=photoKey(blocks[images[0]]).replace(/\d+$/,"");
        if(key.length>=3&&norm(b.text).includes(key)&&!photoKey(p).includes(key))break;
      }
      images.push(j);
    }
    if(!scope.before)images.reverse();
    const group={start:Math.min(c,images[0]??c),end:Math.max(c,images.at(-1)??c)+1,images,caption:c,scope};
    list.push(group);
    if(images.length)for(const i of [...images,c])at.set(i,group);
  }
  list.sort((a,b)=>a.caption-b.caption);
  return {at,list};
}
function photoGroup(blocks,i){
  return photoGroups(blocks).at.get(i)||{start:i,end:i+1};
}
function missingCaptions(blocks){
  return photoGroups(blocks).list.filter(g=>!g.images.length).length;
}
function classify(rows,tree=null){
  const out=[],hints=draftRoles(rows,tree);let first=true;
  for(let i=0;i<rows.length;i++){
    let r=rows[i], s=r.text?.trim();
    if(r.type==="image"){out.push(r.autoPlace?r:{...r,anchored:true});continue}
    if(!s)continue;
    let type=hints[i];
    const short=s.length<=34 && !/[。！？；.!?;，,：:]$/.test(s);
    const ph=placeholder(s);
    if(ph!==null){out.push({type:"slot",key:ph,text:s});continue}
    if(/^[-—_*·•=]{3,}$/.test(s))type="rule";
    else if(/^#{1,5}\s+/.test(s)){type=first&&/^#\s+/.test(s)?"title":"heading";s=s.replace(/^#+\s+/,"")}
    else if(/^>\s*/.test(s)){type="quote";s=s.replace(/^>\s*/,"")}
    else if(["note","caption","quote","credit","meta","intro"].includes(type)){}
    else if(first && !r.list && (type==="title"||type==="heading"||s.length<=58&&!/[。；;]$/.test(s)))type="title";
    else if(r.list||type==="body")type="body";
    else if(type==="heading"||type==="title"||/^[\p{Script=Han}]{3,10}\s+[\p{Script=Han}]{3,12}$/u.test(s)||sectionLabel.test(s)
        ||(short&&s.length<=15&&infoRe.test(rows[i+1]?.text||"")&&out.at(-1)?.type!=="title")
        ||(short&&(numbered.test(s)||r.bold||r.size>=17||r.center||
          (/^[^，,。：:！!？?；;]{2,16}$/.test(s)&&rows[i+1]?.text?.length>=20&&out.at(-1)?.type!=="heading"&&!/^[\d年月日\-/.]+$/.test(s)))))type="heading";
    else if(out.at(-1)?.type==="title"&&s.length<78&&!creditRe.test(s)&&
      (r.center||r.bold||
        (rows[i+1]?.type==="image"&&Array.from(s).length<=20&&!/[，,；;：:。！？.!?].+/u.test(s))||
        rows[i+1]?.hint==="heading"||/^#{2,5}\s/.test(rows[i+1]?.text||"")||
        !/[。！？.!?]$/.test(s)))type="intro";
    else type="body";
    if(!["rule","credit","caption","note"].includes(type))first=false;
    out.push({type,text:s,...(r.bold&&type==="body"?{bold:true}:{})});
  }
  // A standalone section number and the next short label form one heading.
  for(let i=out.length-2;i>=0;i--){
    let a=out[i],b=out[i+1];
    if((a.type==="heading"||a.type==="title")&&/^(?:0?\d{1,2}|[一二三四五六七八九十]|part\s*\d+)$/i.test(a.text)&&["heading","intro","body"].includes(b.type)&&b.text.length<=26)
      out.splice(i,2,{type:"heading",text:a.text+"  "+b.text});
  }
  return out;
}
function styleChoice(items){
  const s=items.slice(0,14).map(x=>x.text||"").join("\n");
  const score=[
    /自然|春日|山野|实践|研学|志愿|旅行|出游|回顾|校园|夏天|纪实|社团/.test(s)?4:1,
    (items.some(b=>b.type==="meta")?3:0)+(/公示|公告|通知|简报|工作会议|通报|发布|政策|申报|名单/.test(s)?6:0),
    (/专访|对话|访谈|人物|随笔|散文|书评|阅读/.test(s)?5:0)+(s.length>900?2:0),
    /讲堂|讲座|艺术|国庆|新春|春节|诗词|端午|文化节|中秋|迎新年|非遗|元宵|校庆/.test(s)?6:0,
    /征集|招新|招募|集市|美食|音乐节|大赛|报名啦|市集/.test(s)?6:0];
  return builtin[score.indexOf(Math.max(...score))].id;
}
const photoKey=p=>norm(filename(p.name||"")).replace(/^(?:img|image|图片|图|配图|照片|dsc)?\d+/,"");
const photoNumber=p=>Number(filename(p.name||"").match(/^(?:图(?:片)?|配图|照片|img|image|pic)?[\s_-]*0*(\d{1,3})(?!\d)/i)?.[1]);
const photoStem=p=>photoKey(p).replace(/\d+$/,"");
const auxiliaryPhoto=p=>/^(?:封面|封底|题图|片头|二维码|公众号二维码|校徽|尾图|logo|qrcode|cover)$/i.test(photoStem(p));
// Ephemeral evidence for loose camera files only. Never store pixel summaries
// in the article, the template, the editable project or a model request.
const photoSamples=new WeakMap();
function sameBurst(a,b,reference=a){
  const camera=p=>filename(p.name||"").match(/^(img|dscf?|dji|pxl|image|相片|照片)?[_ -]?(\d{2,8})$/i);
  const x=camera(a),y=camera(b),s=photoSamples.get(reference),t=photoSamples.get(b);
  if(!x||!y||x[1]?.toLowerCase()!==y[1]?.toLowerCase()||x[2].length!==y[2].length||
     Number(y[2])-Number(x[2])!==1||!s||!t||Math.abs(Math.log((reference.w/reference.h)/(b.w/b.h)))>.24)return false;
  let overlap=0,light=0;
  for(let k=0;k<s.hist.length;k++)overlap+=Math.min(s.hist[k],t.hist[k]);
  for(let k=0;k<s.tiles.length;k++)light+=Math.abs(s.tiles[k]-t.tiles[k]);
  return overlap>=.72&&light/s.tiles.length<=42;
}
function arrange(rows,pics=[],warnings=[],preserve=false,tree=null,options={}){
  // For a plain, unlabelled caption, require a descriptive file name
  // matching this whole line. Ordinary short headings are left alone.
  if(!preserve&&pics.length){
    const names=new Set(pics.flatMap(p=>[photoKey(p),photoStem(p)]).filter(k=>k.length>=3));
    rows=rows.map((r,i)=>i&&r.text&&!r.hint&&!r.bold&&!textRole(r.text)&&names.has(norm(r.text))?{...r,hint:"caption"}:r);
  }
  const blocks=preserve?rows.map(b=>{
    const key=b.text?placeholder(b.text):null;
    return key!==null?{type:"slot",text:b.text,key}:b;
  }):classify(rows,tree);
  const spare=pics.slice();
  function pick(key){
    if(!spare.length)return null;
    let i=key?spare.findIndex(p=>norm(p.name)===norm(key)||norm(filename(p.name))===norm(key)):-1;
    if(i<0&&/^\d+$/.test(key)){
      i=spare.findIndex(p=>photoNumber(p)===Number(key));
      if(i<0&&pics.some(p=>Number.isFinite(photoNumber(p))))return null;
      if(i<0)i=spare.indexOf(pics[Number(key)-1]);
    }
    if(i<0&&key)i=spare.findIndex(p=>norm(filename(p.name)).includes(norm(key)));
    if(i<0&&key)return null;
    return spare.splice(Math.max(i,0),1)[0];
  }
  for(let i=0;i<blocks.length;i++){
    let b=blocks[i];
    if(b.type==="slot"){
      const img=pick(b.key);
      if(!img){warnings.push("没有找到 "+b.text+"，已保留标记。");b.type="caption"}
      else blocks[i]={...img,anchored:true};
    }
  }
  // Reserve numbered and named matches before using file order. A missing
  // first photo must not consume the only file intended for a later caption.
  const pending=[],ranked=[],numberedFiles=pics.some(p=>Number.isFinite(photoNumber(p)));
  for(const g of photoGroups(blocks).list){
    const {caption:i,scope,images}=g,adjacent=blocks[i+(scope.before?1:-1)];
    if(adjacent?.type==="caption"&&placeholder(adjacent.text)!==null)continue;
    if(images.length>=Math.max(1,scope.count))continue;
    const label=norm(blocks[i].text),held=images.map(j=>blocks[j]);
    const refs=scope.refs.filter(n=>!held.some(p=>photoNumber(p)===n));
    const job={...g,held,label,refs,added:[],need:(scope.count||1)-images.length};
    pending.push(job);
    if(!scope.count){
      const names=spare.filter(p=>photoStem(p).length>=3&&label.includes(photoStem(p)));
      if(names.length>1&&new Set(names.map(photoStem)).size===1)job.need=names.length;
    }
  }
  function reserve(job,j){
    if(j<0||job.added.length>=job.need)return;
    if(!job.added.length)job.seed=spare[j];
    job.added.push({...spare.splice(j,1)[0],anchored:true,autoPlace:false});
  }
  for(const job of pending)for(const n of job.refs)reserve(job,spare.findIndex(p=>photoNumber(p)===n));
  for(const job of pending)if(!job.refs.length||!numberedFiles)for(const p of spare){
    const key=photoStem(p);
    if(key.length>=2&&job.label.includes(key))ranked.push({job,p,score:key.length+(key===job.label?100:0)});
  }
  for(const {job,p} of ranked.sort((a,b)=>b.score-a.score))reserve(job,spare.indexOf(p));
  for(const job of pending){
    if(job.refs.length&&numberedFiles)continue;
    for(const n of job.refs)reserve(job,spare.indexOf(pics[n-1]));
    while(spare.length&&job.added.length<job.need){
      const first=spare.findIndex(p=>!auxiliaryPhoto(p));
      if(first<0)break;
      reserve(job,first);
    }
  }
  // Only expand an unnumbered loose-file assignment when the caption or
  // the original layout supplies evidence for a gallery. Other captions
  // have already reserved their files, including any numbered matches.
  const looseGroups=pending.filter(job=>!job.scope.count&&job.added.length);
  const templates=tree?[...new Set(TemplateTree.analyze(tree).figureOf.values())]:[];
  const capacity=templates.length&&templates.every(f=>f.images.length===templates[0].images.length)?templates[0].images.length:0;
  for(const job of looseGroups){
    const limit=job.scope.plural&&looseGroups.length===1?pics.length:capacity;
    for(const p of spare.slice()){
      if(job.added.length>=limit)break;
      if(!auxiliaryPhoto(p)){job.need++;reserve(job,spare.indexOf(p))}
    }
    if(looseGroups.length===1&&job.added.length===1&&capacity<=1&&!job.held.length){
      const start=pics.indexOf(job.seed);
      let last=job.seed;
      for(let j=start+1;j<pics.length&&job.added.length<6;j++){
        const next=pics[j],pos=spare.indexOf(next);
        if(pos<0||!sameBurst(last,next,job.seed))break;
        job.need++;reserve(job,pos);last=next;
      }
    }
  }
  for(const job of pending.reverse()){
    if(!job.added.length)continue;
    const {caption:i,held,added,scope,start,end}=job,items=held.concat(added);
    if(scope.refs.length&&items.every(p=>scope.refs.includes(photoNumber(p)))){
      items.sort((a,b)=>scope.refs.indexOf(photoNumber(a))-scope.refs.indexOf(photoNumber(b)));
    }
    const label={...blocks[i],photoCount:items.length};
    blocks.splice(start,end-start,...(scope.before?[label,...items]:[...items,label]));
  }
  // Prefer a matching photo name. Distribute unnamed photos at paragraph boundaries.
  let candidates=blocks.map((b,i)=>["body","quote","intro","meta"].includes(b.type)&&blocks[i+1]?.type!=="image"&&!(b.type==="meta"&&blocks[i+1]?.type==="meta")?i:-1).filter(i=>i>=0);
  if(!candidates.length)candidates=[Math.max(0,blocks.findLastIndex(b=>b.type!=="credit"))];
  const protectedSlots=photoGroups(blocks).at;
  let slots=new Map(),left=[];
  function add(pos,p){if(!slots.has(pos))slots.set(pos,[]);slots.get(pos).push(p)}
  for(let p of spare){
    let key=photoKey(p);
    if(key.length<2){left.push(p);continue}
    let scores=candidates.map(pos=>{
      let head=blocks.slice(0,pos).findLast(b=>b.type==="heading")?.text||"";
      let s=norm(head+blocks[pos]?.text);
      let hits=0;
      for(let i=1;i<Math.min(key.length,32);i++)if(s.includes(key.slice(i-1,i+1)))hits++;
      return (s.includes(key)?8:hits)-(slots.get(pos)?.length||0)*0.5;
    });
    let max=Math.max(...scores);
    if(max>=1)add(candidates[scores.indexOf(max)],p);else left.push(p);
  }
  let free=candidates.filter(pos=>!slots.has(pos));
  if(!free.length)free=candidates;
  left.forEach((p,i)=>add(free[Math.floor((i+0.5)*free.length/left.length)],{...p,autoPlace:true}));
  for(let [pos,images] of [...slots].sort((a,b)=>b[0]-a[0])){
    while(blocks[pos+1]?.type==="note")pos++;
    blocks.splice(protectedSlots.get(pos)?.end??(pos+1),0,...images);
  }
  return tree?TemplateTree.distribute(blocks,tree,options):blocks;
}
function photoRows(blocks,groups){
  const slots=new Map();
  const ratio=b=>b?.type==="image"&&b.w&&b.h?b.w/b.h:0;
  // Portrait and square shots get a common height and preserve the full frame.
  for(let i=0;i<blocks.length-1;i++){
    const a=ratio(blocks[i]),b=ratio(blocks[i+1]);
    const g=groups.at.get(i);
    if(!a||!b||blocks[i].flipSlot||blocks[i+1].flipSlot||g!==groups.at.get(i+1))continue;
    if(!g?.scope.horizontal&&(Math.min(a,b)<.46||Math.max(a,b)>1.35||Math.max(a,b)/Math.min(a,b)>1.65||g?.scope.vertical))continue;
    slots.set(i,{width:(98*a/(a+b)).toFixed(3),first:true});
    slots.set(i+1,{width:(98*b/(a+b)).toFixed(3),first:false});i++;
  }
  return slots;
}
function palette(hex,alpha){
  return "#"+hex.slice(1).match(/../g).map(p=>Math.round(parseInt(p,16)*alpha+255*(1-alpha)).toString(16).padStart(2,"0")).join("");
}
function styleMap(theme,options){
  if(theme.design)return Design.styles(theme.design,options);
  const c=options.color||theme.color,soft=palette(c,.07),pale=palette(c,.21);
  let size=options.size||16,lh=options.line||1.88;
  const styles={
    title:`font-size:25px;font-weight:700;line-height:1.52;text-align:center;color:${c};margin:6px 0 20px;letter-spacing:1px;`,
    intro:`font-size:15px;line-height:1.95;letter-spacing:1px;color:${c};margin:14px 0 22px;text-align:center;`,
    heading:`font-size:19px;font-weight:700;color:${c};line-height:1.55;margin:30px 0 15px;border-left:4px solid ${c};padding:0 0 0 11px;`,
    body:`font-size:${size}px;line-height:${lh};text-align:justify;letter-spacing:1px;color:#36383d;margin:0 0 16px;`,
    quote:`font-size:15px;line-height:1.9;color:${c};margin:18px 0;padding:13px 17px;border-left:3px solid ${c};background-color:${soft};`,
    meta:`font-size:15px;line-height:1.8;background-color:${soft};padding:8px 14px;margin:0 0 3px;color:${c};`,
    caption:"font-size:13px;color:#81858b;text-align:center;margin:7px 0 19px;line-height:1.6;",
    note:"",
    credit:"font-size:13px;line-height:1.9;color:#797d82;text-align:right;margin:4px 0;",
    rule:`border-top:1px solid ${pale};margin:23px 0;`,image:"border-radius:4px;"};
  if(theme.id==="leaf"){
    styles.heading+=`border:0;padding:0 0 8px;border-bottom:1px solid ${pale};`;
    styles.title+="font-family:'Songti SC',SimSun,serif;font-size:26px;letter-spacing:2px;";
    styles.intro+="font-size:14px;";
    styles.image="border-radius:2px;";
  }
  if(theme.id==="ink"){
    styles.title+="text-align:left;letter-spacing:2px;font-family:SimSun,serif;border-bottom:2px solid;padding:0 0 18px;";
    styles.heading+="border:0;padding:0;font-family:SimSun,serif;";
    styles.body+="text-indent:2em;letter-spacing:1.2px;";
    styles.intro+="text-align:left;";
    styles.image="border-radius:0;";
  }
  if(theme.id==="red"){
    styles.heading+=`text-align:center;border:0;padding:7px;background-color:${soft};font-family:SimSun,serif;letter-spacing:2px;`;
    styles.title+="font-family:SimSun,serif;";
    styles.image=`border:1px solid ${pale};padding:4px;`;
  }
  if(theme.id==="sun"){
    styles.heading+=`background-color:${soft};padding:9px 13px;border:0;border-radius:12px;`;
    styles.image="border-radius:14px;";
    styles.quote+="border:0;border-radius:12px;";
  }
  if(theme.id==="blue"){
    styles.title+=`text-align:left;border-top:5px solid ${c};padding-top:15px;`;
    styles.intro+=`text-align:justify;background-color:${soft};padding:10px 14px;`;
  }
  if(theme.styles){
    const standard=theme.tree&&TemplateTree.layoutPlan(theme.tree,options).typography;
    for(let role of Object.keys(styles)){
      const custom=theme.styles[role];
      const wrapped=theme.composition?.[role]||role==="intro"&&theme.composition?.lead;
      if(custom)styles[role]=(role==="image"?"":wrapped?"margin:0;line-height:1.8;":`margin:${role==="heading"?"22px":"0"} 0 14px;line-height:1.8;`)+custom.replaceAll(theme.color,c);
      if(standard?.has(role))styles[role]+=standard.get(role).replaceAll(theme.color,c);
    }
    if(options.size)styles.body+=`font-size:${size}px;`;
    if(options.line)styles.body+=`line-height:${lh};`;
  }
  if(!styles.note){
    const bodySize=+(Array.from(styles.body.matchAll(/font-size:([\d.]+)px/g)).at(-1)?.[1]||size);
    const bodyColor=Array.from(styles.body.matchAll(/(?:^|;)color:(#[a-f\d]{6})/gi)).at(-1)?.[1]||"#36383d";
    const shade=palette(bodyColor,.69);
    styles.note=`font-size:${clamp(Math.round(bodySize*.82),11,18)}px;color:${shade};line-height:1.7;text-align:left;margin:4px 0 14px;`;
  }
  // The structural renderer owns frames. Unmatched text can inherit its
  // typography, never a sample's containing card or a default text box.
  for(const role of Object.keys(styles)){
    if(["image","rule"].includes(role)||!theme.tree&&!["caption","note","credit"].includes(role))continue;
    styles[role]=styles[role].split(";").filter(v=>/^(?:font-|text-|letter-spacing:|line-height:|color:|margin:)/.test(v)).join(";")+";";
  }
  return styles;
}
function inlineParts(block){
  const value=block.type==="rule"?"——":block.text;
  if(!["body","intro","quote"].includes(block.type))return [{text:value}];
  const parts=[];let offset=0;
  for(const m of value.matchAll(inlineNoteRe)){
    if(m.index===0&&/^[①-⑳]/.test(m[0]))continue;
    if(offset<m.index)parts.push({text:value.slice(offset,m.index)});
    parts.push({text:m[0],note:true});
    offset=m.index+m[0].length;
  }
  if(offset<value.length)parts.push({text:value.slice(offset)});
  return parts;
}
function uniformMode(doc,theme){
  return !!theme.design||!!theme.tree&&doc.options.templateMode!=="source";
}
function displayDraft(doc,theme){
  if(!uniformMode(doc,theme))return doc;
  // Leave manual per-block tweaks in the source draft. Use one set of
  // overrides per role for both the workbench and exported files.
  const blocks=doc.blocks.map(b=>{
    if(b.type==="image"||b.type==="rule")return b;
    const rule=doc.options.roleStyles?.[b.type];
    return {...b,bold:!!rule?.bold,align:rule?.align||"",size:rule?.size||null,color:""};
  });
  return {...doc,blocks};
}
// Captured desktop margins, fixed widths and percentage widths compound in
// nested Xiumi groups. Budget the lost width along each single-column path.
function fitReadingWidth(root,nodes,blocks,css,painted){
  const branches=new Map();
  for(const el of nodes){
    for(let n=el;n&&n!==root;n=n.parentElement){
      const p=n.parentElement;
      if(!branches.has(p))branches.set(p,new Set());
      branches.get(p).add(n);
    }
  }
  const px=(value,w)=>{
    if(!value||value==="auto"||value==="none")return 0;
    const n=Math.max(0,parseFloat(value)||0);
    return value.endsWith("%")?n*w/100:value.endsWith("em")?n*16:n;
  };
  for(const el of nodes){
    const b=blocks[+el.dataset.index],heading=b.type==="title"||b.type==="heading";
    if(!heading&&!["intro","body"].includes(b.type))continue;
    if(heading){
      const lh=el.style.lineHeight,size=parseFloat(el.style.fontSize)||18;
      const tall=lh&&parseFloat(lh)>(lh.endsWith("px")?size*1.75:lh.endsWith("%")?175:1.75);
      css(el,"text-wrap:balance;"+(tall&&b.text.length>12?"line-height:1.48;":""));
    }
    const path=[];
    let multi=false;
    for(let n=el;n&&n!==root;n=n.parentElement){
      const parent=n.parentElement,style=parent.style;
      const row=/grid|table-row/.test(style.display)||/flex/.test(style.display)&&!style.flexDirection.startsWith("column");
      if((row||/inline-block|table-cell/.test(n.style.display))&&branches.get(parent)?.size>1){
        if(row||[...branches.get(parent)].filter(s=>/inline-block|table-cell/.test(s.style.display)).length>1){multi=true;break}
      }
      path.unshift(n);
    }
    if(multi)continue;
    // Base the shared output on the narrowest preview, even when exported
    // from a desktop window. Bound nested padding once across the path.
    const viewport=320,minimum=viewport*.8;
    let w=viewport,total=0,borders=0,constrained=false;
    const insets=[];
    for(const n of path){
      const s=n.style;
      let m=0,p=0;
      for(const side of ["Left","Right"]){
        for(const kind of ["margin","padding"]){
          const amount=px(s[kind+side],w);
          if(!amount)continue;
          insets.push({n,prop:kind+"-"+side.toLowerCase(),amount});
          total+=amount;if(kind==="margin")m+=amount;else p+=amount;
        }
        const border=px(s["border"+side+"Width"],w);
        borders+=border;p+=border;
      }
      const width=px(s.width,w),max=px(s.maxWidth,w);
      if(px(s.minWidth,w)>w||width>w-m+1&&s.width!=="100%")constrained=true;
      if(s.height&&s.height!=="auto"&&!n.querySelector("img")&&!s.aspectRatio)css(n,"height:auto;");
      w=Math.min(w-m,width||w,max||w)-p;
    }
    if(w>=minimum&&!constrained)continue;
    // Do not stretch an intentionally short, compact heading decoration.
    if(heading&&!constrained&&w>=Array.from(b.text).length*(parseFloat(el.style.fontSize)||18)+8)continue;
    for(const n of path){
      const s=n.style;
      if(s.width||s.maxWidth&&s.maxWidth!=="100%"||parseFloat(s.minWidth)>0||/inline-block|inline-flex/.test(s.display)){
        css(n,"min-width:0;max-width:100%;width:"+(/inline-block|inline-flex/.test(s.display)?"100%":"auto")+";");
      }
      if(/flex/.test(n.parentElement.style.display)&&!n.parentElement.style.flexDirection.startsWith("column"))
        css(n,"flex:1 1 auto;min-width:0;");
    }
    for(const {n,prop,amount} of insets){
      const value=Math.min(amount,amount*Math.max(0,viewport-minimum-borders)/total,prop.startsWith("padding")&&painted(n)?16:12);
      css(n,prop+":"+Math.round(value)+"px;");
    }
  }
}
function renderArticle(doc,theme,interactive=false){
  if(!theme.design&&uniformMode(doc,theme)&&typeof document!=="undefined"){
    const t=document.createElement("template");
    t.innerHTML=renderRaw(doc,theme,true);
    const root=t.content.firstElementChild;
    const nodes=[...root.querySelectorAll("[data-index]")],groups=photoGroups(doc.blocks).at;
    const css=(n,s)=>n.setAttribute("style",(n.getAttribute("style")||"")+";"+s);
    const painted=n=>n.matches("img,[aria-hidden]")||/border(?:-(top|bottom|right|left))?:|background(?:-(color|image))?:|box-shadow:/.test(n.getAttribute("style")||"");
    fitReadingWidth(root,nodes,doc.blocks,css,painted);
    for(const n of [...root.querySelectorAll("section,span,p")].reverse()){
      if(!n.hasAttribute("data-index")&&!painted(n)&&!n.textContent.replace(/[\s\u200b\ufeff]/g,"")&&
        [...n.children].every(c=>c.tagName==="BR"))n.remove();
    }
    function trim(n,parent,side){
      let outer=n;
      for(;n&&n!==parent;n=n.parentElement){
        outer=n;
        if(parseFloat(n.style.getPropertyValue("margin-"+side))<0)continue;
        css(n,"margin-"+side+":0;"+(!painted(n)&&!n.style.aspectRatio&&!n.style.height?"padding-"+side+":0;":""));
        if(n.tagName==="IMG")css(n,"vertical-align:middle;");
      }
      return outer;
    }
    if(nodes.length){
      trim(nodes[0],root,"top");
      trim(nodes.at(-1),root,"bottom");
    }
    // Outer padding belongs to the transition. Keep the actual frame and
    // paragraph styles identical, regardless of which component precedes them.
    const transitions=[];
    for(let j=1;j<nodes.length;j++){
      const a=nodes[j-1],b=nodes[j],x=+a.dataset.index,y=+b.dataset.index;
      const paired=groups.has(x)&&groups.get(x)===groups.get(y);
      if(paired&&doc.blocks[x].type==="image"&&doc.blocks[y].type==="image")continue;
      let parent=a.parentElement;
      while(parent&&!parent.contains(b))parent=parent.parentElement;
      if(!parent||/grid/.test(parent.style.display)||/flex/.test(parent.style.display)&&parent.style.flexDirection!=="column")continue;
      // A photo and its label share the outer frame. Reset only the
      // inside seam, leaving horizontal image rows and ornaments intact.
      if(paired){
        if(parent.tagName==="P")continue;
        const branch=n=>{while(n.parentElement!==parent)n=n.parentElement;return n};
        const left=trim(branch(a),parent,"bottom"),right=trim(branch(b),parent,"top");
        if(left!==right&&right.style.position!=="absolute"){
          if(parent.style.rowGap)css(parent,"row-gap:0;");
          css(right,"margin-top:7px;");
        }
        continue;
      }
      const left=trim(a,parent,"bottom"),right=trim(b,parent,"top");
      if(left===right||right.style.position==="absolute")continue;
      if(parent.style.rowGap)css(parent,"row-gap:0;");
      const from=doc.blocks[x].type,to=doc.blocks[y].type;
      const gap=to==="heading"?24:from==="heading"||from==="title"?16:
        to==="note"||from==="note"||to==="credit"?8:from==="body"&&to==="body"&&!painted(left)&&!painted(right)?10:16;
      const between=[];
      for(let p=left.nextElementSibling;p&&p!==right;p=p.nextElementSibling)if(p.style.position!=="absolute")between.push(p);
      for(const p of between){
        if(p.tagName==="BR"){p.remove();continue}
        // Keep intentional offsets on decorative overlays.
        for(const side of ["top","bottom"])if(!(parseFloat(p.style.getPropertyValue("margin-"+side))<0))css(p,"margin-"+side+":0;");
      }
      transitions.push([between.find(p=>p.parentElement)||right,gap]);
    }
    for(const [next,gap] of transitions){
      if(next.parentElement.style.display==="flex"||next.parentElement.tagName==="P"){
        css(next,"margin-top:"+gap+"px;");continue;
      }
      const slot=document.createElement("section");
      slot.setAttribute("style","box-sizing:border-box;max-width:100%;padding-top:"+gap+"px;");
      next.before(slot);slot.append(next);
    }
    if(!interactive)for(const n of nodes){n.removeAttribute("data-index");n.removeAttribute("tabindex")}
    return t.innerHTML;
  }
  return renderRaw(doc,theme,interactive);
}
// An imported page can have a measured title, an inserted byline and a
// separate number above a heading. Never zip paragraphs by array index.
function sourceParagraphs(blocks,rows){
  const hits=new Map(),indices=new Map();
  for(const [i,row] of rows.entries()){
    if(!row.text)continue;
    if(!indices.has(row.text))indices.set(row.text,[]);
    indices.get(row.text).push(i);
  }
  let cursor=0;
  for(const b of blocks){
    if(!b.text||b.byline)continue;
    const next=(text,after=cursor)=>indices.get(text)?.find(i=>i>=after);
    const direct=next(b.text);
    const pair=b.type==="heading"&&b.text.match(/^((?:(?:PART|NO\.)\s*)?\d{1,3}|[一二三四五六七八九十]{1,3})\s+(.+)$/i);
    const j=pair?indices.get(pair[2])?.find(i=>i>cursor&&rows[i-1].text===pair[1]):undefined;
    if(j!==undefined&&(direct===undefined||j<direct)){
      hits.set(b,{row:rows[j],number:rows[j-1]});cursor=j+1;
    }else if(direct!==undefined){
      hits.set(b,{row:rows[direct]});cursor=direct+1;
    }
  }
  return hits;
}
function sourceRuns(row){
  let pos=0;
  if(!row?.runs?.length)return null;
  for(const r of row.runs){
    if(r.from!==pos||!Number.isSafeInteger(r.to)||r.to<=pos||r.to>row.text.length)return null;
    pos=r.to;
  }
  return pos===row.text.length?row.runs:null;
}
function repairSourceRoles(blocks,rows){
  const matches=sourceParagraphs(blocks,rows),sizes=new Map();
  for(const {row} of matches.values()){
    if(row.role!=="body"||row.text.length<20||["center","right"].includes(row.align))continue;
    for(const r of sourceRuns(row)||[])if(r.size>=10&&r.size<=40)
      sizes.set(r.size,(sizes.get(r.size)||0)+r.to-r.from);
  }
  const body=[...sizes].sort((a,b)=>b[1]-a[1])[0]?.[0];
  for(const [i,b] of blocks.entries()){
    const match=matches.get(b),row=match?.row,runs=sourceRuns(row);
    if(!runs||match.number)continue;
    if(b.bold&&runs.some(r=>r.weight>=600)&&runs.some(r=>r.weight>0&&r.weight<600))delete b.bold;
    // A photo label may be bold, long or have a coloured backing.
    if(blocks[i-1]?.type!=="image"||!["body","heading","intro"].includes(b.type)||b.listItem||
      !["body","caption"].includes(row.role)||!["right","center"].includes(row.align)||
      !runs.every(r=>r.size>0&&r.size<=body*.92))continue;
    if(row.align==="center"&&row.role!=="caption"&&!row.background&&runs.every(r=>r.weight>=600)&&
      !/(?:左右|向左|向右|上下)?滑动(?:查看|浏览|阅读)|滑动.*(?:图片|更多)/.test(b.text))continue;
    b.type="caption";delete b.level;
  }
}
function sourceColor(value){
  if(typeof value!=="string")return "";
  if(/^#[a-f\d]{6}$/i.test(value))return value;
  const rgb=value.match(/^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/i);
  if(!rgb||rgb.slice(1).some(n=>+n>255))return "";
  return "#"+rgb.slice(1).map(n=>(+n).toString(16).padStart(2,"0")).join("");
}
function sourceMarkup(b,row,options,theme){
  const runs=sourceRuns(row);
  if(!runs||b.text!==row.text||b.listItem||b.type==="meta")return "";
  const bg=sourceColor(row.background);
  const pieces=runs.map(r=>{
    let color=sourceColor(r.color);
    if(options.color&&color===theme.color)color=options.color;
    if(!bg&&b.type==="caption"&&/^#(?:[ef][\da-f]){3}$/i.test(color))color="#666666";
    let style="";
    if(!b.color&&color)style+="color:"+color+";";
    if(!b.bold&&r.weight>=100&&r.weight<=900)style+="font-weight:"+Math.round(r.weight)+";";
    if(!b.size&&!(b.type==="body"&&options.size)&&r.size>=9&&r.size<=48)style+="font-size:"+r.size+"px;";
    const text=escapeHTML(row.text.slice(r.from,r.to)).replaceAll("\n","<br>");
    return style?'<span style="'+escapeHTML(style)+'">'+text+"</span>":text;
  }).join("");
  return bg?'<span style="background-color:'+bg+';">'+pieces+"</span>":pieces;
}
function renderRaw(doc,theme,interactive=false){
  doc=displayDraft(doc,theme);
  const groups=theme.tree?null:photoGroups(doc.blocks);
  const s=styleMap(theme,doc.options), c=doc.options.color||theme.color,grid=theme.tree||theme.design?new Map():photoRows(doc.blocks,groups);
  const annotation=escapeHTML(s.note.split(";").filter(p=>/^(?:font-size|color|font-family|font-style|font-weight|letter-spacing):/.test(p)).join(";"));
  const source=doc.original&&doc.options.templateMode==="source"&&!theme.design&&doc.paragraphs?.length
    ?sourceParagraphs(doc.blocks,doc.paragraphs):null;
  const inline=b=>sourceMarkup(b,source?.get(b)?.row,doc.options,theme)||inlineParts(b).map(p=>p.note?'<span style="'+annotation+'">'+escapeHTML(p.text)+'</span>':escapeHTML(p.text)).join("").replaceAll("\n","<br>");
  let num=0;
  const attr=i=>interactive?` data-index="${i}" tabindex="0"`:"";
  const parts=doc.blocks.map((b,i)=>{
    let prev=doc.blocks[i-1],next=doc.blocks[i+1],style=s[b.type];
    if(b.type==="image"){
      const group=groups?.at.get(i);
      const slot=grid.get(i);
      const first=slot&&!slot.first?i-1:i,last=slot?.first?i+1:i;
      const before=group?.caption===first-1?7:group&&first>group.start?8:14;
      const after=theme.design||group&&last+1<group.end?0:16;
      const tile=slot?`display:inline-block;vertical-align:top;width:${slot.width}%;margin-right:${slot.first?2:0}%;`:"";
      const img=`<section${attr(i)} style="margin:${theme.design?0:before}px 0 ${after}px;line-height:0;text-align:center;${tile}"><img src="${escapeHTML(b.src)}" alt="${escapeHTML(b.alt||"")}" style="box-sizing:border-box;width:100%;max-width:100%;height:auto;display:inline-block;${escapeHTML(style)}"></section>`;
      if(!slot)return img;
      return slot.first?'<section style="line-height:0;font-size:0">'+img:img+'</section>';
    }
    if(b.type==="rule")return `<section${attr(i)} style="${escapeHTML(style)}"></section>`;
    if(!theme.design&&b.type==="caption"&&groups?.at.get(i)?.scope.before)style+="margin-bottom:0;";
    let text=inline(b);
    if(b.type==="heading"){
      num++;
      if(!numbered.test(b.text)&&(theme.design?.heading==="number"||!theme.styles&&["leaf","blue"].includes(theme.id)))
        text=`<span${interactive?' data-proof-label="true"':''} style="font-size:16px;font-weight:700;letter-spacing:1px;color:${c};margin-right:10px">${String(num).padStart(2,"0")} /</span>`+text;
    }
    if(b.type==="meta")text=text.replace(/^(.{1,12}?[：:])/,"<strong>$1</strong>");
    if(!theme.design&&!theme.tree&&b.type==="credit"&&prev&&prev.type!=="credit"&&i>doc.blocks.length/2)style+=`margin-top:28px;border-top:1px solid ${palette(c,.2)};padding-top:13px;`;
    if(b.type==="body"&&b.listItem){style+="text-indent:0;";text='<span aria-hidden="true" data-proof-label="true" style="margin-right:8px">•</span>'+text}
    if(b.bold)style+="font-weight:700;";
    const align=b.align||source?.get(b)?.row.align;
    if(align)style+="text-align:"+align+";";
    if(b.color)style+="color:"+b.color+";";
    if(b.size)style+="font-size:"+b.size+"px;";
    return `<p${attr(i)} style="overflow-wrap:anywhere;box-sizing:border-box;${escapeHTML(style)}">${text}</p>`;
  });
  if(theme.design)return Design.compose(doc,theme.design,parts,groups);
  if(theme.tree)return TemplateTree.render(doc,theme,parts,inline,interactive,source);
  for(const g of groups.list)if(g.images.length>1){
    parts[g.start]='<section style="box-sizing:border-box;max-width:100%;break-inside:avoid;">'+parts[g.start];
    parts[g.end-1]+="</section>";
  }
  const content=theme.composition?composeArticle(doc.blocks,parts,theme,c):parts.join("");
  return `<section style="font-family:'Microsoft YaHei','PingFang SC',sans-serif;padding:12px 5%;color:#343538;word-break:break-word;box-sizing:border-box">${content}</section>`;
}
