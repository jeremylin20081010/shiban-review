"use strict";
const ProofCore=(()=>{
  const {compact,align,changes}=ProofDiff;
  const categories={text:"文案",punct:"标点",style:"排版"};
  const roleNames={...roles,list:"列表"};
  const take=(s,max=38)=>{const v=Array.from(s);return v.length>max?v.slice(0,max).join("")+"…":s};
  const space=s=>s.replace(/ /g,"␣").replace(/\u3000/g,"□").replace(/\t/g,"⇥");
  const short=s=>take(space(s));
  const families={"微软雅黑":"Microsoft YaHei","微软雅黑 ui":"Microsoft YaHei UI","宋体":"SimSun","黑体":"SimHei","苹方":"PingFang SC","苹方-简":"PingFang SC","思源黑体":"Source Han Sans SC","楷体":"KaiTi"};
  function font(f){return (families[f.toLowerCase()]||f).toLowerCase()}
  function dominant(runs,text,attr,convert=x=>x){
    const weight=new Map(),sample=new Map();
    for(const r of runs){
      const size=compact(text.slice(r.from,r.to)).length;
      if(!size)continue;
      const key=convert(r[attr]);weight.set(key,(weight.get(key)||0)+size);
      sample.set(key,r[attr]);
    }
    const winner=[...weight].sort((a,b)=>b[1]-a[1])[0];
    return winner?sample.get(winner[0]):null;
  }
  function rowStats(row,i,rows,hint){
    const {text}=row;
    let runs=row.runs||[];
    // A reference marker or a parenthesized note can intentionally use
    // a smaller face. Exclude only that range from the host paragraph's stats.
    if(runs.length>1&&hint!=="note"&&row.role!=="note"){
      const marks=[...text.matchAll(inlineNoteRe)];
      if(marks.length){
        const spans=[];
        let k=0;
        for(const r of runs){
          let start=r.from;
          while(k<marks.length&&marks[k].index+marks[k][0].length<=start)k++;
          for(let j=k;j<marks.length&&marks[j].index<r.to;j++){
            const m=marks[j];
            if(m.index>start)spans.push({...r,from:start,to:m.index});
            start=m.index+m[0].length;
          }
          if(start<r.to)spans.push({...r,from:start});
        }
        if(spans.some(r=>text.slice(r.from,r.to).trim()))runs=spans;
      }
    }
    const attrs={};
    for(const key of ["family","size","line","color","weight","tracking"])attrs[key]=dominant(runs,text,key,key==="family"?font:undefined);
    let role=hint==="note"?"note":row.role||hint;
    if(!role){
      if(/^(图注|图\d+|图为|图示|▲|△|▼|↑|↓|摄影作品)/.test(text))role="caption";
      else if(creditRe.test(text)&&text.length<=100)role="credit";
      else if(infoRe.test(text)&&text.length<=160)role="meta";
      else if(/^[“「].+[”」]$/.test(text))role="quote";
      else if(i===0&&text.length<=54&&!/[。；;，,]$/.test(text)&&(attrs.size>=20||attrs.weight>=600||!/[！!？?]$/.test(text)&&rows.length>1))role="title";
      else if(text.length<=36&&!/[。.!！?？;；，,]$/.test(text)&&(numbered.test(text)||attrs.weight>=600||/^【.+】$/.test(text)||text.length<16&&row.align==="center"&&attrs.size>=18))role="heading";
      else role="body";
    }
    return {...row,role,runs,...attrs,ratio:attrs.line&&attrs.size?+(attrs.line/attrs.size).toFixed(2):0};
  }
  function checkLayout(rows,add){
    const groups=new Map();
    for(let i=0;i<rows.length;i++){
      const r=rows[i];
      if(r.blanks>=2)add(i,"连续空行","此处连续空了 "+r.blanks+" 行。请检查段落分隔和上下留白。");
      if(!r.runs?.length||!r.size)continue;
      if(!groups.has(r.role))groups.set(r.role,[]);
      groups.get(r.role).push(i);
      const within=(attr,key,name,render)=>{
        const nonempty=r.runs.filter(x=>/[\p{L}\p{N}]/u.test(r.text.slice(x.from,x.to)));
        const keys=new Map(nonempty.map(x=>[key(x[attr]),render(x[attr])]));
        if(keys.size<2)return;
        const diff=nonempty.filter(x=>key(x[attr])!==key(r[attr]));
        if(!diff.length)return;
        add(i,"段内"+name+"混用","同一段出现 "+[...keys.values()].slice(0,5).join("、")+"。请核对是否为刻意强调。",diff[0].from,diff[0].to);
      };
      within("family",font,"字体",v=>v);
      within("size",v=>Math.round(v),"字号",v=>v+"px");
      const minSize=["note","caption","credit"].includes(r.role)?10:r.role==="body"?12:11;
      if(r.size<minSize||r.role==="body"&&r.size>26)
        add(i,"字号需核对","当前字号 "+r.size+"px，建议检查手机端阅读效果。");
      if(r.ratio&&r.ratio<1.05||r.ratio>3)
        add(i,"行距异常","行高约为字号的 "+r.ratio+" 倍，请检查文字挤压或过多留白。");
      if(r.tracking>5||r.tracking< -1)
        add(i,"字间距异常","当前字间距 "+r.tracking+"px，建议检查是否过密或过疏。");
      if(r.top>=65||r.bottom>=65)
        add(i,"段落留白较大","段前 "+Math.round(r.top)+"px，段后 "+Math.round(r.bottom)+"px。请检查是否有多余留白。");
    }
    const px=v=>v+"px",identity=v=>v;
    function rgb(s){const a=s.match(/\d+/g);return a?.length===3?"#"+a.map(n=>(+n).toString(16).padStart(2,"0")).join(""):s}
    const fields=[
      ["family","字体",identity,(v,b)=>font(v)===font(b)],
      ["size","字号",px,(v,b)=>Math.abs(v-b)<.9],
      ["ratio","行距",v=>v+" 倍",(v,b)=>Math.abs(v-b)<.22],
      ["align","对齐",v=>({left:"左对齐",right:"右对齐",justify:"两端对齐",center:"居中"})[v]||v],
      ["indent","首行缩进",px,(v,b)=>Math.abs(v-b)<6],
      ["tracking","字间距",px,(v,b)=>Math.abs(v-b)<.8],
      ["color","文字颜色",rgb,(v,b)=>{
        if(v===b)return true;
        const p=v.match(/\d+/g),q=b.match(/\d+/g);
        return p?.length===3&&q?.length===3&&p.every((v,i)=>Math.abs(v-q[i])<18);
      }],
      ["weight","粗细",v=>v>=600?"粗体":"常规",(v,b)=>(v>=600)===(b>=600)],
      ["top","段前间距",px,(v,b)=>Math.abs(v-b)<12],
      ["bottom","段后间距",px,(v,b)=>Math.abs(v-b)<12]
    ];
    for(const [role,ids] of groups){
      if(ids.length<2)continue;
      const label=roleNames[role]||"同类段落";
      for(const [key,name,format,similar=(a,b)=>a===b] of fields){
        const pool=ids.filter(i=>rows[i][key]!=null&&(key!=="ratio"||rows[i].ratio>0));
        if(pool.length<2)continue;
        const freq=new Map();
        for(const i of pool){const v=rows[i][key];freq.set(v,(freq.get(v)||0)+1)}
        if(freq.size===1)continue;
        const common=[...freq].sort((a,b)=>b[1]-a[1])[0][0];
        const others=pool.filter(i=>!similar(rows[i][key],common));
        const majority=others.length<pool.length/2;
        if(!others.length)continue;
        if(!majority){
          if(!["family","size","align","ratio","tracking","indent"].includes(key)&&!(role==="note"&&key==="color"))continue;
          const list=[...new Set([...freq.keys()].map(format))].slice(0,4);
          add(others[0],label+(key==="color"?"颜色":name)+"不统一","同类段落使用了 "+list.join("、")+"，没有明显的统一值，请核对。");
        }else{
          for(const i of others){
            const r=rows[i];
            if(key==="ratio"&&(r.ratio<1.05||r.ratio>3)||key==="top"&&r.top>=65||key==="bottom"&&r.bottom>=65)continue;
            if((key==="top"||key==="bottom")&&r.role!=="body")continue;
            add(i,label+(key==="color"?"颜色":name)+"不一致","当前为 "+format(r[key])+"，其余多数"+label+"为 "+format(common)+"。");
          }
        }
      }
    }
  }
  // Local hints, not silent replacements. Preserve numeric separators, URLs,
  // email, English phrases and abbreviations when checking bilingual material.
  function scanText(rows,emit){
    const map={",":"，",".":"。",":":"：",";":"；","?":"？","!":"！","(":"（",")":"）"};
    const pairs={"（":"）","(" :")","【":"】","[":"]","《":"》","“":"”","‘":"’","「":"」","『":"』","〈":"〉","{":"}"};
    const closers=new Set(Object.values(pairs)),stack=[];
    const han=c=>/[\p{Script=Han}，。！？；：“”‘’（）【】《》、]/u.test(c||"");
    const typos=[["截止目前","截至目前"],["再接再励","再接再厉"],["迫不急待","迫不及待"],["一如继往","一如既往"],["按步就班","按部就班"],["既往开来","继往开来"],["不径而走","不胫而走"],["相辅相承","相辅相成"],["受益非浅","受益匪浅"],["默守成规","墨守成规"],["众志成诚","众志成城"],["融汇贯通","融会贯通"],["名列前矛","名列前茅"],["一愁莫展","一筹莫展"],["大有稗益","大有裨益"]];
    for(let i=0;i<rows.length;i++){
      const t=rows[i].text;
      const skip=new Uint8Array(t.length);
      function protect(re){for(const m of t.matchAll(re))skip.fill(1,m.index,m.index+m[0].length)}
      protect(/(?:https?:\/\/|www\.)[a-zA-Z\d\-._~:/?#%@!$&'()*+,;=\[\]]*[a-zA-Z0-9_/=#~%+-]|[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}|`[^`]+`/gi);
      const flag=(kind,title,n,len,desc)=>emit(i,kind,title,desc,n,n+len);
      for(const m of t.matchAll(/\.{3,}|…+|([,，。！？!?；;：:、])\1+|[，,][。.]|[，,]{2}|[。]{2}/g)){
        if(skip[m.index]||m[0]==="……")continue;
        flag("punct",/[.…]/.test(m[0])?"省略号写法":"疑似重复标点",m.index,m[0].length,
          /[.…]/.test(m[0])?"中文省略号通常写作「……」。":"检查「"+take(m[0])+"」是否为有意强调。");
        skip.fill(1,m.index,m.index+m[0].length);
      }
      const isChinese=/\p{Script=Han}/u.test(t);
      for(let j=0;j<t.length;j++){
        if(skip[j])continue;
        const ch=t[j],prev=t[j-1]||"",next=t[j+1]||"";
        if(pairs[ch])stack.push({ch,i,j});
        else if(closers.has(ch)){
          const last=stack.at(-1);
          if(last&&pairs[last.ch]===ch)stack.pop();
          else if(last&&/[）)]/.test(ch)&&/[（(]/.test(last.ch)){
            stack.pop();flag("punct","括号全半角不配对",j,1,"建议成对使用「（）」或「()」。");continue;
          }else flag("punct","缺少配对的左符号",j,1,"「"+ch+"」前没有找到对应的左符号，请核对。");
        }
        if(!isChinese)continue;
        if(map[ch]){
          if(/\d/.test(prev)&&/\d/.test(next))continue;
          if(ch==="."&&(/[a-zA-Z\d]/.test(prev)&&/[a-zA-Z\d]/.test(next)||/\b[A-Za-z]\.[A-Za-z]$/.test(t.slice(Math.max(0,j-4),j))))continue;
          const l=t.slice(Math.max(0,j-4),j).trimEnd().at(-1),r=t.slice(j+1,j+5).trimStart()[0];
          if(han(l)||han(r)||(!r&&/\d/.test(l)&&/[,:;!?]/.test(ch)))
            flag("punct","中文中使用半角标点",j,1,"「"+ch+"」建议改为「"+map[ch]+"」，英文片段和特殊格式可以保留。");
        }
        if(ch==='"'&&(han(prev)||han(next)))flag("punct","中文中使用英文引号",j,1,"中文引文建议使用成对的弯引号“”。");
        if(/[，。：；！？]/.test(ch)&&/[A-Za-z]/.test(prev)&&/[A-Za-z]/.test(t.slice(j+1,j+4).trim()[0]||"")&&
            /[a-zA-Z]{2,}$/.test(t.slice(Math.max(0,j-16),j))&&/^\s*[A-Za-z]{2}/.test(t.slice(j+1,j+6)))
          flag("punct","英文片段中使用全角标点",j,1,"核对「"+ch+"」是否属于完整的英文句子。");
      }
      if(!isChinese){
        for(const m of t.matchAll(/[，。；：！？]/g)){
          if(/[a-zA-Z]/.test(t)&&!skip[m.index])flag("punct","英文句子中使用全角标点",m.index,1,"请核对英文标点和后续空格。");
        }
      }
      for(const m of t.matchAll(/(?:[ \t\u3000]{2,}|[ \u3000]+(?=[，。；：？！、）】》])|(?<=[，。；：？！、（【《])[ \u3000]+(?=\p{Script=Han}))/gu)){
        if(!skip[m.index])flag("style","疑似多余空格",m.index,m[0].length,"检查标点附近或连续的空格，避免手动用空格对齐。");
      }
      for(const m of t.matchAll(/([的了在是将和与为及请已由把])\1|(我们|大家|活动|本次|进行|参加|现场|通过|他们|此次|可以|希望|一个|已经|非常|这个|关于|以及)\2/gu))
        flag("text","疑似重复用词",m.index,m[0].length,"发现「"+m[0]+"」，请结合语境确认。");
      for(const [a,b] of typos)if(t.includes(a))
        flag("text","疑似错别字",t.indexOf(a),a.length,"「"+a+"」通常写作「"+b+"」，请核对。");
    }
    for(const {ch,i,j} of stack)emit(i,"punct","缺少配对的右符号","「"+ch+"」未找到对应的「"+pairs[ch]+"」。",j,j+1);
  }
  function audit(article,ref=null){
    const result=ref?align(ref,article):{groups:article.map((_,i)=>({a:[],b:[i]}))};
    const hints=draftRoles(article.map(r=>({text:r.text,withImage:r.withImage})));
    if(ref){
      const fromDraft=draftRoles(ref);
      ref=ref.map((r,i)=>({...r,role:r.role||fromDraft[i]}));
      for(const g of result.groups){
        if(!g.a.length||!g.b.length)continue;
        const type=ref[g.a[0]].role;
        if(!type||!g.a.every(i=>ref[i].role===type))continue;
        // Match by aligned text, not by paragraph number after inserts/moves.
        if(!ProofDiff.related(g.a.map(i=>ref[i].text).join(""),g.b.map(i=>article[i].text).join("")))continue;
        for(const i of g.b)if(type==="note"||!hints[i])hints[i]=type;
      }
    }
    const rows=article.map((r,i)=>rowStats(r,i,article,hints[i]));
    const {groups}=result,issues=[],byRow=new Array(rows.length);
    const originalKeys=new Map(),articleKeys=new Map();
    function counts(list,map){for(const r of list){const k=compact(r.text);map.set(k,(map.get(k)||0)+1)}}
    counts(ref||[],originalKeys);counts(rows,articleKeys);
    let diffCount=0,structural=0,omitted=0;
    const register=(g,obj)=>{
      if(issues.length>=3000){omitted++;return}
      const issue={...obj,id:issues.length,group:g.index};
      issues.push(issue);g.issues.push(issue);
    };
    for(const [index,g] of groups.entries()){
      g.index=index;g.issues=[];g.left=g.a.map(i=>ref[i].text).join("");g.right=g.b.map(i=>rows[i].text).join("");
      let offset=0;
      for(const i of g.b){byRow[i]={g,offset};offset+=rows[i].text.length}
      if(!ref)continue;
      const add=(title,note,kind="text",more={})=>{
        register(g,{title,note,kind,compared:true,...more});
        if(kind==="style")structural++;else diffCount++;
      };
      if(g.moved)add("段落顺序变化","此段从原文第 "+(g.a[0]+1)+" 段移到了成稿第 "+(g.b[0]+1)+" 段。");
      if(!g.a.length){
        const key=compact(g.right),repeat=articleKeys.get(key)>1;
        add(repeat?"疑似重复段落":"成稿多出一段",repeat?"这段文字出现了 "+articleKeys.get(key)+" 次，原文中有 "+(originalKeys.get(key)||0)+" 次。":"原文中未找到这段内容，可能是新增的导语、文案或署名。","text",{c:0,d:g.right.length});continue;
      }
      if(!g.b.length){add("成稿缺少一段","未在成稿中找到原文这段文字。","text",{a:0,b:g.left.length});continue}
      if(g.a.length!==g.b.length)add(g.a.length>1?"段落合并":"段落拆分","原文 "+g.a.length+" 段，成稿 "+g.b.length+" 段，请核对换行是否符合预期。","style");
      for(const edit of changes(g.left,g.right)){
        const {actual,expected}=edit,both=expected+actual;
        let title="文字替换",kind="text";
        if(!both.trim()){kind="style";title="空格差异"}
        else if(/^[\s\p{P}]+$/u.test(both)){kind="punct";title="标点与原文不同"}
        else if(/\d/.test(both))title="数字与原文不同";
        else if(!actual)title="成稿漏字";
        else if(!expected)title="成稿多字";
        const note=expected&&actual?"原文「"+short(expected)+"」，成稿「"+short(actual)+"」。":expected?"成稿缺少「"+short(expected)+"」。":"成稿多出「"+short(actual)+"」。";
        add(title,note,kind,{a:edit.a,b:edit.b,c:edit.c,d:edit.d});
      }
    }
    function emit(i,kind,title,note,from,to){
      const {g,offset}=byRow[i];
      const c=from!=null?offset+from:null,d=to!=null?offset+to:null;
      if(kind!=="text"&&c!=null&&g.issues.some(q=>q.compared&&q.kind===kind&&q.c!=null&&q.d>c&&q.c<d&&q.d-q.c<=3))return;
      register(g,{kind,title,note,c,d,row:i});
    }
    scanText(rows,emit);
    checkLayout(rows,(i,title,note,from,to)=>emit(i,"style",title,note,from,to));
    for(let i=1;i<rows.length;i++){
      if(rows[i].text.length>=7&&compact(rows[i].text)===compact(rows[i-1].text)&&![byRow[i],byRow[i-1]].some(x=>x.g.issues.some(v=>v.title==="疑似重复段落")))
        emit(i,"text","相邻段落重复","本段与上一段相同，请确认有无重复粘贴。");
    }
    issues.sort((a,b)=>a.group-b.group||Number(!!b.compared)-Number(!!a.compared)||(a.c||0)-(b.c||0));
    return {groups,rows,ref,issues,diffCount,structural,limited:result.limited,omitted};
  }
  return {audit,categories,roleNames,take};
})();
