"use strict";
// A self-contained book. Only the constrained layout data below is portable.
// No imported HTML, URLs in styles, scripts, foreignObject or external fonts.
const AlbumPages=(()=>{
  const W=1080,H=1840,ink="#302b2c",red="#a42734",paper="#fff9eb";
  const effects=["turn","bloom","wave","flight","scan","snow","curtain","letter","fade"];
  const safeText=(s,n)=>typeof s==="string"?Array.from(s.replace(/[\x00-\x1f\x7f<>]/g,"")).slice(0,n).join(""):"";
  const esc=s=>s.replace(/&/g,"&amp;").replace(/"/g,"&quot;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
  const color=(s,d)=>typeof s==="string"&&/^#[0-9a-f]{6}$/i.test(s)?s:d;
  function read(raw){
    if(raw?.version!==1||!Array.isArray(raw.pages)||raw.pages.length<7||raw.pages.length>60||
      !Array.isArray(raw.chapters)||raw.chapters.length!==4||
      raw.chapters.some((n,i)=>!Number.isInteger(n)||n<3||n>=raw.pages.length||i>0&&n<=raw.chapters[i-1]))return null;
    return {version:1,...(raw.mode==="portable"?{mode:"portable"}:{}),...(raw.menu===true?{menu:true,...(raw.story===true?{story:true}:{}),...(raw.sheets===true?{sheets:true}:{})}:{}),chapters:raw.chapters.slice(),title:safeText(raw.title,32)||"四季相册",
      dedication:safeText(raw.dedication,18)||"写给下一年的你",closing:safeText(raw.closing,14)||"谢谢你，一路同行",
      pages:raw.pages.map(p=>({effect:effects.includes(p?.effect)?p.effect:"turn",
        paper:color(p?.paper,paper),ink:color(p?.ink,red),label:safeText(p?.label,16),line:safeText(p?.line,21)}))};
  }
  const has=blocks=>!!blocks?.[0]?.flip?.book;
  const text=(x,y,size,s,c=ink,weight=500,face="sans-serif",anchor="middle")=>
    '<text x="'+x+'" y="'+y+'" text-anchor="'+anchor+'" font-size="'+size+'" font-family="'+face+'" font-weight="'+weight+'" fill="'+c+'">'+esc(s)+'</text>';
  const line=(d,c,w=3,extra="")=>'<path d="'+d+'" fill="none" stroke="'+c+'" stroke-width="'+w+'" stroke-linecap="round" stroke-linejoin="round" '+extra+'/>';
  const rect=(x,y,w,h,f,r=0)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+r+'" fill="'+f+'"/>';
  const join=(n,fn)=>Array.from({length:n},(_,i)=>fn(i)).join("");
  const move=(start,type,values,dur=".58s")=>'<animateTransform attributeName="transform" type="'+type+'" values="'+values+'" begin="'+start+'" dur="'+dur+'"/>';
  const anim=(start,k,values,dur=".58s")=>'<animate attributeName="'+k+'" values="'+values+'" begin="'+start+'" dur="'+dur+'"/>';
  const show=(start,dur)=>'<set attributeName="display" to="inline" begin="'+start+'" dur="'+dur+'"/>';
  const plane=(x,y,k,angle=0)=>'<g transform="translate('+x+' '+y+') rotate('+angle+') scale('+k+')" stroke="#562f22" stroke-width="3.5" stroke-linejoin="round">'+
    '<path d="M-62-7 64-39 2 42-11 17-33 34-29 10Z" fill="#fffdf3"/><path d="M-29 10 64-39-11 17-33 34Z" fill="#efa75f"/><path d="M-11 17 64-39" fill="none"/></g>';
  // Each sheet has one bitmap. The turn reveals the next sheet behind a
  // travelling crease. The clip defaults to fully open once playback ends.
  function entrance(effect,id,start){
    const clip='sbCut'+id;
    const full="M-2 -2H1082V1842H-2Q-2 950 -2 -2Z";
    let mask="",top="";
    if(effect==="turn"){
      const cuts=["M1081 -2H1082V1842H1081Q1081 950 1081 -2Z",
        "M926 -2H1082V1842H752Q726 950 926 -2Z","M545 -2H1082V1842H312Q274 950 545 -2Z",
        "M175 -2H1082V1842H61Q35 950 175 -2Z",full];
      mask='<path d="'+full+'">'+anim(start,"d",cuts.join(";"))+'</path>';
      const fold=(a,b,c,w)=>"M"+a+" -2Q"+c+" 950 "+b+" 1842L"+(b-w)+" 1842Q"+(c-w*1.6)+" 950 "+(a-w)+" -2Z";
      const edges=[[1081,1081,1081,0],[926,752,726,108],[545,312,274,166],[175,61,35,101],[-2,-2,-2,0]];
      top='<path fill="url(#sbFold)" d="'+fold(...edges[0])+'">'+anim(start,"d",edges.map(e=>fold(...e)).join(";"))+'</path>';
    }else if(effect==="bloom"){
      mask='<circle cx="525" cy="1020" r="1340">'+anim(start,"r","0;200;540;1050;1340")+'</circle>';
      top=join(9,i=>'<g transform="translate(525 1020) rotate('+i*40+')"><g>'+move(start,"translate","0 0;0 -540;0 -1280")+
        '<path d="M0 0Q-80 -58 -29 -106L0 -86L23 -113Q84 -73 0 0" fill="'+(i%2?"#f39e96":"#fff2dc")+'"/></g></g>');
    }else if(effect==="wave"){
      const d=y=>"M-2 "+y+" Q280 "+(y-145)+" 540 "+y+" T1082 "+y+" V1842H-2Z";
      mask='<path d="'+d(-180)+'">'+anim(start,"d",[2020,1380,540,-180].map(d).join(";"))+'</path>';
      top='<g>'+move(start,"translate","0 2020;0 1380;0 540;0 -180")+line("M-2 0Q280 -145 540 0T1082 0","#eaf9fb",33)+'</g>';
    }else if(effect==="flight"){
      mask='<rect width="1080" height="1840">'+anim(start,"width","0;200;770;1080")+'</rect>';
      top='<g>'+move(start,"translate","-160 1220;240 991;790 820;1310 432")+
        line("M-720 198Q-336 262 -100 34","#fff9eb",9,'stroke-dasharray="18 24"')+plane(0,0,1.95,7)+'</g>';
    }else if(effect==="scan"){
      mask='<rect width="1080" height="1840">'+anim(start,"height","0;246;768;1480;1840")+'</rect>';
      top='<g>'+move(start,"translate","0 0;0 246;0 768;0 1480;0 1840")+rect(0,-14,W,14,"#7dffd0")+rect(0,-35,W,8,"#cdffed")+'</g>';
    }else if(effect==="curtain"){
      top=join(2,i=>'<g>'+move(start,"translate","0 0;"+(i?105:-105)+" 0;"+(i?590:-590)+" 0")+
        rect(i*540,0,540,H,"url(#sbStage)")+line("M"+(i?544:536)+" 0V1840","#efc974",8)+'</g>');
    }else if(effect==="letter"){
      top='<g>'+move(start,"translate","0 -80;0 160;0 980;0 2050")+
        '<path d="M0 685 L540 170L1080 685V1930H0Z" fill="#f9ddad" stroke="#ae7059" stroke-width="7"/>'+
        '<path d="M0 685L540 1075L1080 685V1930H0Z" fill="#ffefcc"/>'+
        line("M0 685L540 1075L1080 685M0 1438L488 1042M1080 1438L592 1042","#be825e",7)+
        '<circle cx="540" cy="1060" r="83" fill="#a42734"/>'+plane(540,1060,.91)+'</g>';
    }else if(effect==="snow"){
      top=join(18,i=>'<g>'+move(start,"translate",(i*179%1040)+" "+(i*383%1590-230)+";"+(i*179%1040+84)+" "+(i*383%1590+440))+
        '<path d="M0-23V23M-20-12L20 12M20-12L-20 12" stroke="#fbffff" stroke-width="6" stroke-linecap="round"/></g>');
    }
    return {defs:mask?'<clipPath id="'+clip+'">'+mask+'</clipPath>':"",
      attr:mask?' clip-path="url(#'+clip+')"':"",
      inner:["fade","snow"].includes(effect)?anim(start,"opacity","0.1;1",".4s"):"",
      front:top?'<g pointer-events="none" display="none">'+show(start,".58s")+top+'</g>':""};
  }
  const gradients='<linearGradient id="sbFold">'+
    '<stop stop-color="#72563d" stop-opacity=".1"/><stop offset=".14" stop-color="#fffcf1"/><stop offset=".52" stop-color="#f8e8c6"/><stop offset=".91" stop-color="#ccae89"/><stop offset="1" stop-color="#60402c" stop-opacity=".48"/></linearGradient>'+
    '<linearGradient id="sbStage" x2="16%" spreadMethod="reflect"><stop stop-color="#52142a"/><stop offset="1" stop-color="#bb3845"/></linearGradient>';
  const nav=(id,x,y,w,h,label)=>'<rect id="sb'+id+'" x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" aria-label="'+esc(label)+'" fill="#fff" fill-opacity="0" pointer-events="all" style="cursor:pointer"/>';
  const chapterNames=["春","夏","秋","冬"];
  const chapterInk=["#226250","#145b7c","#ad4b1b","#263b63"];
  function route(i,book,begin){
    const n=book.pages.length,dist=k=>62+948*(k-1)/(n-1),x=Math.round(dist(i));
    const c=book.pages[i-1].ink;
    return line("M48 1663H1032","#c9bba9",3,'stroke-dasharray="9 12"')+
      line("M48 1663H"+x,c,4)+book.chapters.map((p,k)=>'<circle cx="'+Math.round(dist(p))+'" cy="1663" r="10" fill="'+chapterInk[k]+'"/>').join("")+
      '<g>'+(begin?move(begin,"translate","-72 8;0 0",".55s"):"")+plane(x,1659,.66,12)+'</g>';
  }
  function footer(i,book,begin){
    const n=book.pages.length,p=book.pages[i-1],back=i===n;
    const count=String(i).padStart(2,"0")+" / "+String(n).padStart(2,"0");
    let s=rect(0,1632,W,208,paper);
    if(i===1)return s+line("M65 1727C198 1765 245 1650 155 1680S157 1800 284 1713",red,3,'stroke-dasharray="10 12"')+
       plane(319,1706,.9,12)+text(403,1722,41,book.dedication,red,600,"serif","start")+
       line("M54 1803H1026","#d6b36d",3,'stroke-dasharray="29 18"')+(begin?nav("Next1",0,0,W,H,"翻开相册"):"");
    if(!begin)return localFooter(i,book);
    s+=route(i,book,begin);
    if(i===2){
      s+=text(545,1768,41,"点照片去四季",red,700)+
        nav("Prev2",0,1680,300,160,"返回封面")+nav("Next2",775,1680,305,160,"从岁首开始");
    }else{
      s+=rect(368,1708,344,101,"#f3e9d6",51)+text(539,1774,38,"目录  ·  "+count,ink,600)+
        nav("Prev"+i,0,1680,340,160,"上一页")+nav("Home"+i,348,1680,384,160,"回到四季目录")+
        nav("Next"+i,740,1680,340,160,back?"再读一遍":"下一页");
    }
    return s+'<g pointer-events="none">'+line("M95 1738L74 1759L95 1780",ink,6)+
      text(207,1774,41,i===2?"封面":"上一页",ink,600)+
      text(873,1774,43,i===2?"从头读":back?"再读一遍":"下一页",red,700)+
      line("M984 1737L1006 1759L984 1781",red,6)+'</g>';
  }
  function sheet(b,i,book,begin){
    const p=book.pages[i-1],last=i===book.pages.length;
    const src=ShibanArticle.imageSrc(b.src);
    if(!src||!/^data:image\/|^https:\/\//.test(src)||!(b.w>0&&b.h>0&&b.w<=50000&&b.h<=50000))throw Error("请检查第 "+i+" 页照片及尺寸。");
    if(book.sheets){
      if(Math.abs(b.w*1632/b.h-W)>3)throw Error("第 "+i+" 页比例不符。请按 1080 × 1632 导出全部画板。");
      return rect(0,0,W,H,p.paper)+'<image width="1080" height="1632" preserveAspectRatio="xMidYMid meet" href="'+esc(src)+'"/>'+footer(i,book,null);
    }
    const scale=Math.min(W/b.w,(last?545:1632)/b.h);
    const w=Math.round(b.w*scale),h=Math.round(b.h*scale);
    const spare=1632-h,short=spare>=170,top=last?820:short?Math.floor(spare*.33):Math.floor(spare/2);
    const left=Math.round((W-w)/2),accent=p.ink;
    let s=rect(0,0,W,H,p.paper);
    if(short&&!last){
      if(top>=91&&p.label)s+=text(540,Math.round(top*.62),40,p.label,accent,700,"serif")+
        line("M96 "+(top/2)+"H317M763 "+(top/2)+"H984",accent,2);
      if(p.line)s+=text(540,Math.round((top+h+1632)/2)+12,43,p.line,accent,600,"serif");
    }
    if(last){
      s+=text(540,172,40,"✦     ✦     ✦",red)+text(540,340,88,book.closing,red,800,"serif")+
        line("M-12 585C123 492 244 627 338 573S284 421 252 536S494 722 729 474",red,5,'stroke-dasharray="14 17"')+
        '<g>'+(begin?move(begin,"translate","-266 125;0 0"):"")+plane(807,446,1.64,5)+'</g>'+
        text(540,720,46,p.line||book.dedication,ink,500,"serif")+
        (begin?text(540,1504,42,"轻点回到封面",red,600)+line("M202 1490H323M757 1490H878",red):text(540,1504,40,book.menu?"纸飞机，飞回四季的起点":"重新打开相册，可再读一遍",red,600));
    }
    s+='<image x="'+left+'" y="'+top+'" width="'+w+'" height="'+h+'" preserveAspectRatio="xMidYMid meet" href="'+esc(src)+'"/>';
    if(!begin)return s+footer(i,book,null);
    if(i===2){
      for(let j=0;j<4;j++){
        const x=Math.round(left+w*(j%2?.513:.05)),y=Math.round(top+h*(j>=2?.601:.308));
        const ww=Math.round(w*.432),hh=Math.round(h*.277);
        s+='<circle cx="'+(x+ww-28)+'" cy="'+(y+35)+'" r="37" fill="'+chapterInk[j]+'"/>'+
          line('M'+(x+ww-39)+' '+(y+45)+'l21 -21m-21 0h21v21',"#fffbed",5)+
          nav("Jump"+(j+1),x,y,ww,hh,chapterNames[j]+"季");
      }
    }else if(i>2)s+=nav("Body"+i,0,0,W,1632,last?"回到封面":"翻到下一页");
    return s+footer(i,book,begin);
  }
  // The preview can coexist with an editor copy or lose its IDs. Each
  // animation therefore listens on its own SVG group. No cross-node timing,
  // fragment URLs, CSS selector state or script is needed.
  const localMotion=(type,values,dur=".6s")=>
    '<animateTransform attributeName="transform" type="'+type+'" values="'+values+'" dur="'+dur+
    '" begin="click" fill="freeze" restart="never"/>';
  function localFooter(i,book){
    const n=book.pages.length,last=i===n;
    const count=String(i).padStart(2,"0")+" / "+String(n).padStart(2,"0");
    let s=rect(0,1632,W,208,paper)+route(i,book,null);
    if(i===2)return s+text(65,1774,41,"点照片，直达四季",red,700,"serif","start")+
      rect(673,1700,353,109,red,55)+text(824,1772,42,"从头读","#fff9eb",700)+
      line("M933 1753h36m-15-16 16 16-16 16","#fff9eb",6);
    const k=book.chapters.filter(start=>start<=i).length;
    const c=chapterInk[k-1]||red;
    const label=last?"终章":k?chapterNames[k-1]+"  ·  航线":"序章";
    if(book.menu){
      s+=rect(54,1705,298,102,"#f2e5ce",51)+line("M117 1737l-19 19 19 19",red,6)+
        text(222,1772,42,"回目录",red,700)+text(540,1772,36,(last?"终":k?chapterNames[k-1]:"序")+"  ·  "+count,ink,600);
    }else s+=text(66,1773,40,label,c,700,"serif","start")+text(535,1772,36,count,ink,600);
    if(last)return s+text(1012,1773,40,"四季有信",red,700,"serif","end");
    return s+rect(737,1705,289,102,c,51)+text(851,1772,41,"下一页","#fff9eb",700)+
      line("M944 1755h35m-15-16 16 16-16 16","#fff9eb",6);
  }
  function turnPage(content,effect){
    let delta="0 0;-92 0;-405 0;-1120 0",inner="";
    switch(effect){
      case "flight":delta="0 0;-72 -80;176 -704;1140 -1890";break;
      case "letter":delta="0 0;0 91;0 772;0 1870";break;
      case "scan":delta="0 0;0 -534;0 -1304;0 -1860";break;
      case "wave":delta="0 0;34 -360;-38 -1090;0 -1870";break;
      case "curtain":delta="0 0;0 -145;0 -1050;0 -1870";break;
      case "snow":case "fade":
        inner='<animate attributeName="opacity" values="1;.7;0" begin="click" dur=".47s" fill="freeze" restart="never"/>';
        delta=effect==="snow"?"0 0;0 79;0 203;0 1870":"0 0;0 0;0 0;-1120 0";break;
      case "bloom":
        inner=localMotion("rotate","0 0 1840;-4 0 1840;-19 0 1840;-65 0 1840");
        delta="0 0;-38 0;-260 0;-1140 0";break;
      default:
        inner=localMotion("scale","1 1;.89 1;.44 1;.02 1");
        delta="0 0;-6 0;-26 0;-55 0";
    }
    return '<g>'+localMotion("translate",delta)+'<g>'+inner+content+'</g></g>';
  }
  // All motion is local to the hit path. Nested transforms share its click
  // by bubbling. Painted scenery is passive, even during rapid tapping.
  // Split the real, printed page into panels around its top-centre nose.
  // The 45-degree folds put both top corners on the centreline. The
  // second pair of folds halves the angle, then the wing roots lift.
  function foldPage(face,hit,x){
    const duration=' begin="click" dur="1.8s" restart="never"';
    const track=(type,values,times,mode="linear")=>'<animateTransform attributeName="transform" type="'+type+
      '" values="'+values+'" keyTimes="'+times+'" calcMode="'+mode+'"'+duration+'/>';
    const group=(anim,children)=>'<g>'+anim+children+'</g>';
    const pose=(s,children)=>'<g transform="'+s+'">'+children+'</g>';
    const print=face;
    const parts=[];
    const ends=[];
    let depth=0;
    function fixed(t){parts.push('<g transform="'+t+'">');depth++}
    function change(a){parts.push("<g>"+a);depth++}
    const rounded=n=>+n.toFixed(5);
    // Orthographic rotation about a crease projects to cosine scaling.
    // Restore the coordinate system after each hinge so every panel shares
    // one local click. Flip sign discretely at the edge-on instant.
    function hinge(deg,start,end){
      // Geometric subdivision bounds the error from interpolating reciprocal
      // scales so adjoining printed triangles stay joined at the crease.
      const samples=Array.from({length:62},(_,i)=>Math.pow(.035,i/61));
      const scale=[1,...samples,...samples.slice().reverse(),1];
      const middle=scale.length/2;
      const times=scale.map((s,i)=>i===0?0:i===scale.length-1?1:
        rounded(start+(end-start)*(i<middle?Math.acos(s)/Math.PI:1-Math.acos(s)/Math.PI))).join(";");
      const flip=track("scale","1 1;-1 1","0;"+rounded((start+end)/2),"discrete");
      const stretch=power=>track("scale",scale.map(s=>rounded(s**power)+" 1").join(";"),times);
      const rotate=a=>fixed("rotate("+a+")");
      rotate(-deg);change(stretch(1));change(flip);rotate(deg);
      ends.push(()=>{rotate(-deg);change(flip);change(stretch(-1));rotate(deg)});
    }
    function panel(points,tint){
      const poly=points.map(([u,v])=>(540+u)+"px "+v+"px").join(",");
      const edge=points.map(([u,v])=>(540+u)+","+v).join(" ");
      const shade=tint?rect(0,0,W,H,tint):"";
      parts.push('<g pointer-events="none" transform="translate(-540 0)">'+
        '<g style="clip-path:polygon('+poly+')">'+print+shade+'</g>'+
        '<polygon points="'+edge+'" fill="none" stroke="#734829" stroke-opacity=".28" stroke-width="2"/></g>');
    }
    const nose=[0,0],tail=[0,H],bend=540*(1+Math.SQRT2);
    const bank=angle=>track("skewY","0;0;"+angle+";"+angle,"0;0.47;0.62;1");
    // The two wings share a spine. Nested shears add as tangents.
    change(bank(32));
    for(const side of [1,-1]){
      if(side<0)change(bank(-51.334));
      const s=540*side,A=[s,0],B=[s,540],C=[s,rounded(bend)],D=[s,H];
      const E=[s,rounded(540*(Math.SQRT2-1))];
      panel([nose,C,D,tail],side===1?"":"#ffffff12");
      const lag=side===1 ? .035 : 0;
      hinge(22.5*side,.31+lag,.515+lag);
      panel([nose,B,C],side===1?"#ffd08240":"#72442337");
      hinge(45*side,.09+lag,.305+lag);
      panel([nose,E,B],"#fff2c962");
      ends.pop()();ends.pop()();
      hinge(45*side,.09+lag,.305+lag);
      panel([nose,A,E],"#ffecbd54");
      ends.pop()();
    }
    const surface=parts.join("")+pose("translate("+(-540-x)+" 0)",hit)+"</g>".repeat(depth);
    const shape=group(track("scale","1 1;1 1;.86 .79;.57 .47;.37 .27;.31 .22;.21 .15;.16 .12",
      "0;0.095;0.29;0.46;0.60;0.72;0.87;1"),pose("translate(0 -920)",surface));
    const turn=group(track("rotate","0;0;3;19;58;74;60;52","0;0.18;0.30;0.47;0.64;0.76;0.90;1"),shape);
    const fly=group(track("translate","0 0;0 0;0 41;-41 80;-96 120;-76 133;79 104;373 -30;740 -265;1010 -522",
      "0;0.12;0.29;0.46;0.60;0.67;0.76;0.85;0.94;1"),turn);
    const reveal='<animate attributeName="opacity" values="1;1"'+duration+'/>';
    const align=track("translate","0 0;1080 0","0;0.0833333","discrete");
    return '<g transform="translate('+x+' 0)" opacity="0" aria-label="flight">'+reveal+
      group(align,pose("translate(540 920)",fly))+'</g>';
  }
  function transitionArt(kind,hit,x){
    const duration=' begin="click" dur="1.1s" restart="never"';
    const motion=(type,values,times)=>'<animateTransform attributeName="transform" type="'+type+
      '" values="'+values+'" keyTimes="'+times+'"'+duration+'/>';
    const node=(anim,art,child)=>'<g>'+anim+(art?'<g pointer-events="none">'+art+'</g>':"")+child+'</g>';
    const moving=(values,times,art,child)=>node(motion("translate",values,times),art,child);
    const size=(values,times,art,child)=>node(motion("scale",values,times),art,child);
    const times="0;0.18;0.4;0.48;0.77;1";
    // The second panel is positioned relative to the first. The inverse
    // translation restores a stationary centre for the paper underneath.
    function pair(dx,left,right,child){
      const offsets=[-dx,-Math.round(dx*.62),0,0,-Math.round(dx*.72),-dx];
      const values=n=>offsets.map(a=>a*n+" 0").join(";");
      return moving(values(1),times,left,moving(values(-2),times,right,moving(values(1),times,"",child)));
    }
    const target='<g transform="translate('+(-540-x)+' -920)">'+hit+'</g>';
    let scene=target;
    if(kind==="glide"){
      const trail=line("M-1010 355Q-606 379-486 197T-70 28","#fff7df",12,'stroke-dasharray="28 20"');
      scene=moving("-840 506;-414 151;120 -104;579 -278;1940 -610","0;0.23;0.50;0.73;1",trail+plane(0,0,1.97,5),target);
    }else if(kind==="curtain"){
      const panel=rect(-565,-950,573,1900,"#8f1836")+join(5,i=>
        '<path d="M'+(-550+i*111)+' -950q48 840 0 1900h75q-43-840 0-1900Z" fill="#60122c"/>')+
        line("M0-950V950M-550 812H0","#e8bc71",12);
      scene=pair(590,panel,'<g transform="scale(-1 1)">'+panel+'</g>',target);
    }else if(kind==="letter"){
      const envelope=rect(-561,-940,1122,1880,"#fae2b5")+
        '<path d="M-560 925V-900L0-40 560-900V925Z" fill="#fff5d9"/>'+
        line("M-560 680L0-40 560 680","#ca9158",7);
      const flap='<path d="M-560 -930H560L0 46Z" fill="#f1c17b" stroke="#c28b50" stroke-width="6"/>'+
        '<circle r="82" fill="#a42734"/>'+plane(0,0,.86);
      const lid='<g transform="translate(0 930)">'+flap+'</g>';
      const open=size("1 1;1 1;1 .04;1 -.72;1 -1","0;0.46;0.62;0.78;1",lid,
        '<g transform="translate(0 930)">'+target+'</g>');
      scene=moving("0 1910;0 1220;0 0;0 0;0 530;0 2100","0;0.2;0.40;0.51;0.76;1",envelope,
        '<g transform="translate(0 -930)">'+open+'</g>');
    }else if(kind==="scan"){
      const screen=rect(-560,-946,1120,1892,"#101d35")+
        text(0,-68,76,"> 1024.exe","#80ffce",700,"monospace")+
        join(12,i=>rect(-343+i*58,37,43,55,i<10?"#80ffce":"#315969",4))+
        rect(-550,898,1100,25,"#80ffce")+rect(-550,-922,1100,10,"#80ffce");
      scene=moving("0 -1900;0 -1020;0 0;0 0;0 1320;0 1900",times,screen,target);
    }else if(kind==="bloom"||kind==="snow"){
      const winter=kind==="snow",hue=winter?"#19355e":"#f5ad99";
      const motif=join(winter?6:5,i=>'<g transform="rotate('+i*(winter?60:72)+')">'+
        (winter?line("M0 0V-420M-115-332L0-218 115-332","#fff",19):
          '<path d="M0 35Q-290-172-37-406L0-360 37-406Q290-172 0 35" fill="#fff0d4"/>')+'</g>');
      const seal='<circle r="1120" fill="'+hue+'"/>'+motif+'<circle r="46" fill="#ffe09a"/>';
      scene=node(motion("rotate","-90;0;80","0;0.44;1"),"",
        size(".001 .001;.34 .34;1 1;1 1;.24 .24;.001 .001",times,seal,target));
    }else if(kind==="wave"){
      const water='<path d="M-570-1060Q-290-1180 0-1060T570-1060V1150H-570Z" fill="#9cded8"/>'+
        '<path d="M-570-762Q-290-920 0-762T570-762V1120H-570Z" fill="#247798"/>'+
        line("M-570-712Q-290-870 0-712T570-712","#e3fbf7",15)+plane(0,-616,1.8);
      scene=moving("0 2130;0 1310;0 0;0 0;0 -1340;0 -2150",times,water,target);
    }else return hit;
    const visible='<animate attributeName="opacity" values="1;1;0" keyTimes="0;0.92;1"'+duration+'/>';
    const follow=kind==="glide"?'<g><animateTransform attributeName="transform" type="translate" begin="click" dur="1.1s" values="0 0;0 0;1080 0;1080 0" calcMode="spline" keyTimes="0;0.13636;0.73636;1" keySplines="0 0 1 1;0.32 0 0.24 1;0 0 1 1" restart="never"/>':'<g><animateTransform attributeName="transform" type="translate" values="0 0;1080 0" begin="click" calcMode="discrete" keyTimes="0;0.454545" dur="1.1s" restart="never"/>';
    return '<g transform="translate('+x+' 0)" aria-label="'+kind+'" opacity="0">'+visible+
      follow+
      '<g transform="translate(540 920)">'+scene+'</g></g></g>';
  }
  // A single strip holds the actual artwork. A tap bubbles only through
  // ancestors. Every step shifts the strip once, carrying its own targets
  // out of view. A chapter tap consumes all steps up to that chapter.
  // The return target is just beyond the last step: it consumes any steps
  // left in this pass, then cancels their combined offset in the same frame.
  // No duplicate images, event-source IDs, clocks or nested SVG viewports.
  function withDirectory(blocks,book,compact){
    const n=blocks.length,m=n-2,stride=W;
    // Keep headroom for the editor's HTML wrappers and XML parser depth.
    const returns=Math.min(10,Math.floor(268/(m+3))-1);
    const face=i=>sheet(blocks[i-1],i,book,null);
    const directory=book.sheets?{w:1080,h:1600}:blocks[1],scale=Math.min(W/directory.w,1632/directory.h);
    const w=Math.round(directory.w*scale),h=Math.round(directory.h*scale);
    const left=Math.round((W-w)/2),top=1632-h>=170?Math.floor((1632-h)*.33):Math.floor((1632-h)/2);
    const zones=new Map();
    let arrows="";
    for(let k=0;k<4;k++){
      const x=Math.round(left+w*(k%2?.513:.05)),y=Math.round(top+h*(k>=2?.601:.308));
      const ww=Math.round(w*.432),hh=Math.round(h*.277);
      zones.set(book.chapters[k]-2,"M"+x+" "+y+"h"+ww+"v"+hh+"h-"+ww+"Z");
      arrows+='<g aria-label="'+chapterNames[k]+'季"><circle cx="'+(x+ww-28)+'" cy="'+(y+35)+'" r="37" fill="'+chapterInk[k]+'"/>'+
        line("M"+(x+ww-39)+" "+(y+45)+"l21 -21m-21 0h21v21","#fffbed",5)+'</g>';
    }
    // An uncovered tap (e.g. on the credits) must stop at the backdrop.
    // Letting it reach the pictures would fire every remaining ancestor.
    const strip='<g pointer-events="none" style="pointer-events:none">'+join(m,i=>'<g transform="translate('+(i+1)*stride+' 0)">'+face(i+3)+'</g>')+'</g>';
    const before=[],after=[];
    const back=join(m,i=>"M"+(i+1)*stride+" 1680h370v160h-370Z");
    // A regular turn moves one whole sheet. On an illustrated turn the
    // sheet changes only while covered. A chapter jump moves the strip
    // below the viewport before advancing any intervening steps.
    const story=book.story===true;
    const time=' begin="click" dur="'+(story?"1s":"0.6s")+'"';
    const once=' fill="freeze" restart="never"';
    const transform=(values,config)=>'<animateTransform attributeName="transform" type="translate" values="'+values+'"'+time+config+'/>';
    const step=(x,attrs)=>transform("0 0;"+x+" 0",' calcMode="discrete" keyTimes="0;0.5"'+attrs);
    const ease=' calcMode="spline" keyTimes="0;0.5;1" keySplines="0.42 0 0.72 0.44;0.28 0.56 0.58 1"';
    const pan=story?"":transform("0 0;-540 0;-1080 0",ease);
    const lock='<animate attributeName="pointer-events" values="none;none" begin="click" dur="'+(story?"1.11s":"0.6s")+'"/>';
    const slide=d=>transform("0 0;0 0;"+d+" 0;"+d+" 0",
      ' calcMode="spline" keyTimes="0;0.15;0.81;1" keySplines="0 0 1 1;0.32 0 0.24 1;0 0 1 1"'+once);
    const lift=()=>transform("0 0;0 1850;0 1850;0 0",' keyTimes="0;0.15;0.81;1"'+once);
    function layer(from,to,shape,jump=""){
      const viaMenu=from===0||to===0;
      const d=(from-to)*stride;
      const path=s=>'<path fill="transparent" d="'+s+'"/>';
      const trigger=path(shape);
      let active=trigger;
      if(story){
        const fx=book.pages[to+1].effect;
        const glide=fx==="flight"&&book.pages[to].effect==="flight";
        const fold=!viaMenu&&fx==="flight"&&!glide;
        if(fold){
          const page=face(from+2);
          // Reuse the original upload for every printed facet.
          const texture=compact?page.replace(/ href="[^"]+"/,' data-sheet="'+from+'"'):page;
          active=foldPage(texture,trigger,from*stride);
        }else if(!viaMenu)active=transitionArt(glide?"glide":fx,trigger,from*stride);
        const cut=fold?step(d,once).replace('keyTimes="0;0.5"','keyTimes="0;0.15"'):step(d,once);
        before.push("<g>"+(viaMenu||active!==trigger&&!glide?cut:slide(d)));
        if(viaMenu)before.push("<g>"+lift());
      }else{
        before.push("<g>"+step(d-(viaMenu?W:0),once));
        if(viaMenu)before.push("<g>"+transform("0 0;540 1840;1080 0",ease+once));
      }
      after.push(active+(jump?path(jump):"")+(viaMenu?"</g>":"")+"</g>");
    }
    for(let pass=0;pass<=returns;pass++){
      if(pass===returns){
        // Expose a non-interactive hint only after the last re-entry.
        before.push("<g>"+localMotion("translate","-96000 0;-96000 0")+
          "<g>"+localMotion("translate","96000 0;96000 0"));
        after.push('<g transform="translate(96000 0)">'+rect(0,1680,370,160,paper)+
          text(189,1770,36,"重开可重读",ink,500)+'</g></g>',"</g>");
      }
      for(let j=1;j<=m;j++){
        const x=(j-1)*stride;
        const next=j===1?"M602 1680h478v160H602Z":"M"+x+" 0h1080v1840H"+(x+370)+"v-160H"+x+"Z";
        layer(j-1,j,next,zones.get(j));
      }
      if(pass<returns)layer(m,0,back);
    }
    const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1840" width="100%" style="width:100%;height:auto;display:block;overflow:hidden;max-width:100%;cursor:pointer" aria-label="'+esc(book.title)+'">'+
      '<g pointer-events="none">'+face(2)+arrows+'</g><g>'+pan+lock+'<g>'+(story?"":step(W,""))+
      before.join("")+strip+after.reverse().join("")+'</g></g>'+turnPage(face(1),"turn")+'</svg>';
    return {svg,w:W,h:H,book:true,images:n,returns};
  }
  function portable(blocks,book,compact){
    if(book.menu)return withDirectory(blocks,book,compact);
    const n=blocks.length,step=1120;
    const face=i=>sheet(blocks[i-1],i,book,null);
    // A chapter includes its earlier chapters, all initially off canvas.
    // A directory tap reaches exactly the selected group and its ancestors.
    // This puts the chosen chapter above the remaining reading sequence.
    // All buttons travel out of view on that same tap. Later page turns
    // bubble past the groups harmlessly because restart is "never".
    const starts=[3,...book.chapters],stops=[...book.chapters,n+1];
    const directory=blocks[1],scale=Math.min(W/directory.w,1632/directory.h);
    const w=Math.round(directory.w*scale),h=Math.round(directory.h*scale);
    const left=Math.round((W-w)/2),top=1632-h>=170?Math.floor((1632-h)*.33):Math.floor((1632-h)/2);
    let stack="";
    for(let k=0;k<5;k++){
      const depth=5-k,j=k-1;
      let pages="";
      for(let i=stops[k]-1;i>=starts[k];i--){
        const s=face(i);
        pages+=i===n?s:turnPage(s,book.pages[i].effect);
      }
      const x=Math.round(left+w*(j%2?.513:.05)),y=Math.round(top+h*(j>=2?.601:.308));
      const ww=Math.round(w*.432),hh=Math.round(h*.277);
      const area=k?[x,y,ww,hh]:[602,1680,478,160];
      const start='<g transform="translate(-'+depth*step+' 0)">'+
        '<rect x="'+area[0]+'" y="'+area[1]+'" width="'+area[2]+'" height="'+area[3]+
        '" fill="#fff9eb" fill-opacity=".001" aria-label="'+(k?chapterNames[j]+"季":"从头读")+'"/>'+
        (k?'<circle cx="'+(x+ww-28)+'" cy="'+(y+35)+'" r="37" fill="'+chapterInk[j]+'"/>'+
          line("M"+(x+ww-39)+" "+(y+45)+"l21 -21m-21 0h21v21","#fffbed",5):"")+'</g>';
      // Only the outermost group slides, keeping later chapters out of sight.
      const motion=localMotion("translate",k===4?"1120 0;354 0;42 0;0 0":"0 0;0 0",".4s");
      stack='<g transform="translate('+step+' 0)">'+motion+pages+stack+start+'</g>';
    }
    const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1840" width="100%" style="width:100%;height:auto;display:block;overflow:hidden;max-width:100%;cursor:pointer" aria-label="'+esc(book.title)+'">'+
      face(2)+stack+turnPage(face(1),"turn")+'</svg>';
    return {svg,w:W,h:H,book:true,images:n};
  }
  function build(blocks,forXiumi=false,compact=false){
    const book=read(blocks?.[0]?.flip?.book),n=blocks.length;
    if(!book||book.pages.length!==n||blocks.some(b=>b.type!=="image"))
      throw Error("相册结构已改变。请保留原页数与顺序，替换图片后再试。");
    if(forXiumi||book.mode==="portable"||book.menu)return portable(blocks,book,compact);
    // Source and destination state derive from the same navigation graph.
    const events=Array.from({length:n+1},()=>({enter:[],exit:[],forward:[]}));
    function link(from,to,key){
      const ev="sb"+key+".click";
      events[from].exit.push(ev+(from<to?"+0.59s":""));
      events[to].enter.push(ev);
      if(from<to)events[to].forward.push(ev);
    }
    for(let i=1;i<=n;i++){
      const next=i===n?1:i+1;
      link(i,next,"Next"+i);
      if(i>1)link(i,i-1,"Prev"+i);
      if(i>2){link(i,2,"Home"+i);link(i,next,"Body"+i)}
    }
    book.chapters.forEach((p,k)=>link(2,p,"Jump"+(k+1)));
    let defs=gradients;
    const pages=blocks.map((b,j)=>{
      const i=j+1,ev=events[i],enter=ev.enter.join(";"),exit=ev.exit.join(";");
      const fx=entrance(i===1?"fade":book.pages[j].effect,i,ev.forward.join(";")||enter);
      defs+=fx.defs;
      return '<g id="sbPage'+i+'" display="'+(i===1?"inline":"none")+'">'+
        '<set attributeName="display" to="inline" begin="'+enter+'" fill="freeze"/>'+
        '<set attributeName="display" to="none" begin="'+exit+'" fill="freeze"/>'+
        '<g'+fx.attr+'>'+fx.inner+sheet(b,i,book,enter)+'</g>'+fx.front+'</g>';
    }).join("");
    const clicks=events.flatMap(e=>e.enter).join(";");
    // Absorb fast double taps while the previous sheet is still turning.
    const guard='<rect x="0" y="0" width="1080" height="1840" display="none" fill="#fff" fill-opacity="0" pointer-events="all">'+show(clicks,".62s")+'</rect>';
    const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1840" width="100%" style="width:100%;height:auto;display:block;overflow:hidden;max-width:100%" aria-label="'+esc(book.title)+'">'+
      '<defs>'+defs+'</defs>'+pages+guard+'</svg>';
    return {svg,w:W,h:H,book:true,images:n};
  }
  return {read,has,build};
})();
