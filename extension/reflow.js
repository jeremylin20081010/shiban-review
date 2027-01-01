"use strict";
// The page and imported projects are both untrusted. Store only known geometry,
// typed slots and local raster/vector assets, never serialized DOM or CSS URLs.
const TemplateTree=(()=>{
  const slots=new Set(["title","intro","leadLabel","heading","body","note","caption","quote","meta","credit","image","number"]);
  const fields=/^(?:border-(?:left|top|right|bottom|radius)|background-(?:color|image|position|size|repeat)|(?:max-|min-)?width|height|display|margin|padding|color|font-(?:family|size|weight|style)|letter-spacing|text-(?:align|indent)|line-height|vertical-align|flex(?:-direction|-wrap)?|align-(?:items|self|content)|justify-content|grid-template-columns|(?:row|column)-gap|order|box-shadow|transform|clip-path|opacity|object-fit|aspect-ratio|position|left|right|top|bottom|z-index)$/;
  function clean(s){
    const out=[];
    if(typeof s!=="string")return "";
    for(const item of s.slice(0,3000).split(";")){
      const [key,val,...rest]=item.split(":");
      if(key==="overflow"&&!rest.length&&/^(hidden|clip)$/.test(val)){
        out.push(key+":"+val+";");continue;
      }
      if(key==="font-family"&&!rest.length&&val&&/^[\p{Script=Han}A-Za-z0-9 _,\-]{1,780}$/u.test(val)){
        out.push(key+":"+val+";");continue;
      }
      if(key==="text-decoration-line"&&!rest.length&&/^(underline|line-through)$/.test(val)){
        out.push(key+":"+val+";");continue;
      }
      if(!fields.test(key)||!val||rest.length||val.length>960||!/^[a-z\d .,\-+%#()\/]+$/i.test(val))continue;
      if(/(?:url|image-set|expression|attr|javascript|var|behavior|binding|fixed|sticky|paint|env|src)\s*(?:\(|$)/i.test(val))continue;
      if(key==="position"&&!/^(absolute|relative)$/.test(val))continue;
      if(key==="background-image"&&!/^(?:repeating-)?(?:linear|radial|conic)-gradient\(/.test(val))continue;
      if(key==="display"&&!/^(?:block|inline(?:-block|-flex|-grid)?|flex|grid|table(?:-cell|-row)?|list-item)$/.test(val))continue;
      if(/(?:repeat|matrix|scale)\(\s*\d{4}/i.test(val))continue;
      out.push(key+":"+val+";");
    }
    return out.join("");
  }
  function vector(d){
    if(!Array.isArray(d?.shapes))return null;
    const view=/^[-\d+., ]{1,80}$/.test(d.view)?d.view:"0 0 32 32";
    const shapes=[];
    for(const el of d.shapes.slice(0,80)){
      if(!/^(?:path|circle|rect|ellipse|polygon|line|polyline)$/.test(el?.tag))continue;
      const props={};
      for(const [k,v] of Object.entries(el.props||{})){
        if(!/^(d|x|y|width|height|x[12]|y[12]|r|rx|ry|cx|cy|points|stroke-width|stroke|fill|opacity|transform)$/.test(k))continue;
        if(typeof v==="string"&&v.length<=12000&&/^[a-z\d%.,#+() \-]+$/i.test(v)&&!/url|javascript|var\(/i.test(v))props[k]=v;
      }
      shapes.push({tag:el.tag,props});
    }
    return shapes.length?{view,shapes}:null;
  }
  function vectorImage(d){
    const shapes=d.shapes.map(el=>"<"+el.tag+Object.entries(el.props).map(([k,v])=>' '+k+'="'+v+'"').join("")+"/>").join("");
    return "data:image/svg+xml;charset=utf-8,"+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="'+d.view+'">'+shapes+"</svg>");
  }
  function sanitize(source){
    if(!source?.root||!Array.isArray(source.assets))return null;
    let count=0,length=0,content=0;
    const assets=source.assets.slice(0,32).map(s=>{
      if(typeof s!=="string"||s.length>360000||!/^\s*data:image\/(?:png|jpeg|gif|webp);base64,[a-zA-Z0-9+/]+=*$/i.test(s))return "";
      length+=s.length;return s;
    });
    function read(raw,depth){
      if(!raw||depth>64||++count>6000||length>7000000)throw Error("组件过多或装饰过大，请缩小模板范围。");
      const tag=["section","p","span","text","img"].includes(raw.tag)?raw.tag:"section";
      const n={tag,style:clean(raw.style),children:[]};
      if(raw.virtual===true&&tag==="section"&&!n.style)n.virtual=true;
      if(slots.has(raw.role)&&(raw.role==="image")===(tag==="img")){
        n.role=raw.role;n.textStyle=clean(raw.textStyle);
        if(raw.explicit===true)n.explicit=true;
        if(n.role==="number")n.num={digits:clamp(Math.trunc(+raw.num?.digits)||1,1,3),prefix:["PART","NO."].includes(raw.num?.prefix)?raw.num.prefix:""};
        else content++;
      }
      if(raw.decor===true)n.decor=true;
      if(!n.role&&tag==="img"&&raw.drawing)n.drawing=vector(raw.drawing);
      for(const k of ["art","back"])if(Number.isInteger(raw[k])&&assets[raw[k]])n[k]=raw[k];
      if(!n.role&&tag!=="img"&&Array.isArray(raw.children))n.children=raw.children.map(child=>read(child,depth+1));
      length+=n.style.length+(n.textStyle?.length||0)+(n.drawing?JSON.stringify(n.drawing).length:0);
      return n;
    }
    const root=read(source.root,0);
    if(!content||length>7000000)return null;
    // Earlier captures occasionally split a section at the grey label
    // under its image. Correct the leaf before computing repeat boundaries.
    const flow=[];
    function flatten(n){if(n.role)flow.push(n);else n.children.forEach(flatten)}
    flatten(root);
    const size=n=>parseFloat((n.textStyle||n.style).match(/font-size:([\d.]+)px/)?.[1])||0;
    const prominent=flow.some(n=>n.role==="heading"&&size(n)>=16);
    if(prominent)for(const [i,n] of flow.entries()){
      if(n.role!=="heading"||n.explicit||flow[i-1]?.role!=="image"||!size(n)||size(n)>14.5)continue;
      const s=n.textStyle||n.style;
      if(/text-align:center;/.test(s)&&/color:#(?:[89a-f][\da-f]){3};/i.test(s)&&!/font-weight:[6-9]00;/.test(s)&&
        (!flow[i+1]||["heading","credit","number","image"].includes(flow[i+1].role)))n.role="caption";
    }
    // When body, photo and caption are siblings in a larger frame, mark the
    // two consecutive branches as one unit. This virtual node never adds a
    // DOM element, and never changes the direct children of a grid/flex row.
    function group(n){
      if(n.role)return n.role;
      const labels=n.children.map(group),active=labels.filter(Boolean);
      const photos=v=>v==="image"||v==="gallery";
      const dedicated=active.length>=2&&active.at(-1)==="caption"&&active.slice(0,-1).every(photos);
      if(n.virtual&&(n===root||n.back!=null||!dedicated))delete n.virtual;
      if((n===root||!dedicated&&active.length>2)&&!(/display:(?:inline-)?(?:flex|grid);/.test(n.style)&&!n.style.includes("flex-direction:column"))){
        const list=[];
        for(let j=0;j<labels.length;j++){
          const start=j;
          if(photos(labels[j])){
            while(photos(labels[j+1]))j++;
            if(labels[j+1]==="caption"){
              list.push({tag:"section",style:"",virtual:true,children:n.children.slice(start,j+2)});
              j++;continue;
            }
          }
          list.push(...n.children.slice(start,j+1));
        }
        n.children=list;
      }
      return active.length>1?(active.every(photos)?"gallery":"group"):active[0];
    }
    group(root);
    return {root,assets,missed:clamp(Math.trunc(+source.missed)||0,0,6000),omitted:clamp(Math.trunc(+source.omitted)||0,0,6000)};
  }
  const cache=new WeakMap();
  function analyze(tree){
    if(cache.has(tree))return cache.get(tree);
    const leaves=new Map(),cards=[],rowImages=new Set(),figures=new Map(),figureOf=new Map();
    const get=n=>leaves.get(n)||[];
    const has=(n,key)=>get(n).some(l=>l.role===key);
    const collect=list=>list.flatMap(get);
    const containsText=n=>get(n).some(l=>["body","image","meta","quote","note","caption"].includes(l.role));
    function scan(n){
      n.children.forEach(scan);
      leaves.set(n,n.role?[n]:collect(n.children));
      // A caption and a picture may have several different nested wrappers.
      // Repeat their common owner, without copying a neighbouring ornament,
      // body paragraph, or a whole gallery into the new pair.
      const slots=get(n),image=slots[0],caption=slots.at(-1);
      if(n!==tree.root&&slots.length>=2&&caption.role==="caption"&&slots.slice(0,-1).every(l=>l.role==="image")){
        const photos=slots.slice(0,-1),inner=figureOf.get(photos.at(-1));
        if(!inner||n.children.length===1){
          const figure={node:n,image,images:photos,caption};
          figures.set(n,figure);photos.forEach(p=>figureOf.set(p,figure));
        }
      }
      // Side-by-side picture and copy share a row. Their DOM order is a
      // design choice, not a separate paragraph above or below the photo.
      if(/display:(?:inline-)?flex;/.test(n.style)&&!n.style.includes("flex-direction:column")||
         /grid-template-columns:(?:repeat\([2-9]|[^;]+ [^;]+;)/.test(n.style)){
        const columns=n.children.filter(c=>has(c,"body")||has(c,"intro"));
        if(columns.length===1)for(const c of n.children)if(c!==columns[0]){
          for(const l of get(c))if(l.role==="image")rowImages.add(l);
        }
      }
      const candidates=n.children.filter(c=>has(c,"body")&&get(c).length>1&&!has(c,"credit")&&!has(c,"title"));
      if(candidates.length>=2&&candidates.every(c=>has(c,"image")||has(c,"meta")||has(c,"note")||has(c,"heading")))cards.push({n,candidates});
    }
    scan(tree.root);
    const heads=get(tree.root).filter(n=>n.role==="heading");
    let host=tree.root,starts=[],kind="heading";
    if(heads.length){
      // Locate the smallest common owner of the section starts. Descending
      // into the title ornament itself would leave the body outside the loop.
      while(host.children.length){
        const anchors=host.children.filter(n=>has(n,"heading"));
        if(anchors.length!==1)break;
        const only=anchors[0];
        if(!only.children.length||heads.length===1&&(!containsText(only)||host.children.slice(host.children.indexOf(only)+1).some(containsText)))break;
        if(heads.length===1&&!has(only,"title")&&!has(only,"intro")&&!has(only,"credit")){
          // Keep a single, self-contained card intact when the new draft
          // expands it. Do not move a shared intro into the repeated group.
          const before=only.children.slice(0,only.children.findIndex(c=>has(c,"heading")));
          if(!before.some(containsText)&&(only.children.length>1||/border-|background-|box-shadow:/.test(only.style)))break;
        }
        host=only;
      }
      starts=host.children.map((c,i)=>has(c,"heading")?i:-1).filter(i=>i>=0);
      const complete=starts.filter((start,i)=>host.children.slice(start,starts[i+1]).some(containsText));
      if(complete.length)starts=complete;
      starts=starts.map(i=>{
        while(i>0){
          const prev=host.children[i-1];
          if(has(prev,"number")&&!containsText(prev)||!get(prev).length&&(prev.art!=null||prev.drawing||prev.children.length))i--;
          else break;
        }
        return i;
      });
    }else if(cards.length){
      const best=cards.sort((a,b)=>b.candidates.length-a.candidates.length)[0];
      host=best.n;starts=best.candidates.map(n=>host.children.indexOf(n));kind="card";
    }else{
      // A template with only a body frame can still repeat that frame for
      // new sections. Keep the article-level cover and credits outside it.
      kind="body";
      const first=host.children.findIndex(containsText);if(first>=0)starts=[first];
    }
    const variants=[];
    let end=host.children.length;
    if(starts.length){
      const tail=host.children.findIndex((n,i)=>i>starts.at(-1)&&has(n,"credit")&&!containsText(n));
      if(tail!==-1)end=tail;
      if(starts.length>=2&&starts.every(i=>containsText(host.children[i]))){
        while(end>starts.at(-1)+1&&!get(host.children[end-1]).length)end--;
      }
      starts.forEach((start,i)=>variants.push(host.children.slice(start,starts[i+1]??end)));
    }
    const pre=[],post=[];
    let passed=false;
    function split(n){
      if(n===host&&variants.length){
        pre.push(...collect(n.children.slice(0,starts[0])));post.push(...collect(n.children.slice(end)));passed=true;return;
      }
      if(n.role)(passed?post:pre).push(n);
      else n.children.forEach(split);
    }
    split(tree.root);
    // Infer the repeat period (A/B/A continues with B). Text lengths, photo
    // sources and individual paragraph counts do not define a new variant.
    function shape(n){
      if(n.role)return n.role+":"+(n.role==="heading"?n.textStyle:"");
      const child=n.children.map(shape).filter((v,i,a)=>!i||v!==a[i-1]);
      return n.tag+"("+n.style.replace(/(?:width|margin):[^;]+;/g,"")+child.join(",")+")";
    }
    const fingerprints=variants.map(group=>group.map(shape).join("|"));
    // A unique opening/closing design surrounding the cycle must occur once.
    // Look for the longest repeated run, keeping any exterior variants fixed.
    let period=variants.length,prefix=0,suffix=0,best=0;
    for(let d=1;d<Math.min(variants.length,32);d++){
      let run=0;
      for(let i=d;i<fingerprints.length;i++){
        run=fingerprints[i]===fingerprints[i-d]?run+1:0;
        if(!run||run<d-1||run+d<=best)continue;
        best=run+d;period=d;prefix=i+1-best;suffix=variants.length-i-1;
      }
    }
    const summary={host,kind,starts,end,variants,period,prefix,suffix,pre,post,get,collect,rowImages,figures,figureOf,
      pictures:get(tree.root).filter(n=>n.role==="image").length,
      sections:kind==="body"?0:variants.length};
    cache.set(tree,summary);return summary;
  }
  // Keep the captured tree intact. Pick repeatable components across the
  // whole article, so inserting a section never shifts later styles.
  const uniformPlans=new WeakMap();
  function layoutPlan(tree,options={}){
    const raw=analyze(tree);
    if(options.templateMode==="source")return raw;
    if(uniformPlans.has(tree))return uniformPlans.get(tree);
    const {host,variants,get,collect}=raw;
    const modules=new Map(),byLeaf=new Map(),standards=new Map(),typography=new Map();
    const sectionOf=new Map();
    variants.forEach((group,i)=>collect(group).forEach(n=>sectionOf.set(n,i)));
    const frame=/border-(?:left|top|right|bottom):|background-(?:color|image):|box-shadow:/;
    function fingerprint(n){
      const parts=n.children.map(fingerprint).filter((s,i,list)=>!i||s!==list[i-1]);
      return [n.role||n.tag,n.style,n.textStyle||"",n.art??"",n.back??"",n.drawing?"svg":"",parts.join("|")].join("/");
    }
    // Do not transplant a flex column or an isolated leaf out of a composite
    // image card. Complete rows and shared outer frames repeat as a unit.
    function visit(n,row=false){
      const leaves=get(n);
      if(!leaves.length)return;
      const role=leaves.find(l=>l.role!=="number")?.role;
      const columns=/display:(?:inline-)?(?:grid|flex);/.test(n.style)&&!n.style.includes("flex-direction:column")&&n.children.filter(c=>get(c).length).length>1;
      const pure=["body","heading","quote","note","meta","credit"].includes(role)&&
        leaves.every(l=>l.role===role||role==="heading"&&l.role==="number");
      const separate=leaves.length>1&&role!=="heading"&&n.children.some(c=>get(c).length&&frame.test(c.style));
      if(n!==host&&n!==tree.root&&pure&&!row&&!columns&&!separate){
        const item={node:n,role,leaves:leaves.filter(l=>l.role===role),key:fingerprint(n),section:sectionOf.get(leaves[0])};
        modules.set(n,item);item.leaves.forEach(l=>byLeaf.set(l,item));return;
      }
      n.children.forEach(c=>visit(c,row||columns));
    }
    visit(tree.root);
    // Count different sections first, occurrences second. Ties keep the
    // first full sample. Introductory panels never outvote the main body.
    function elect(list,key){
      const main=list.filter(x=>x.section!=null),groups=new Map();
      for(const item of main.length?main:list){
        const id=key(item);
        if(!groups.has(id))groups.set(id,{sample:item,sections:new Set(),count:0});
        const group=groups.get(id);group.sections.add(item.section);group.count++;
      }
      return [...groups.values()].sort((a,b)=>b.sections.size-a.sections.size||b.count-a.count)[0]?.sample;
    }
    const candidates=[...modules.values()];
    for(const role of new Set(candidates.map(m=>m.role))){
      standards.set(role,elect(candidates.filter(m=>m.role===role),m=>m.key));
    }
    const all=get(tree.root),textRoles=new Set(all.map(n=>n.role));
    for(const role of textRoles){
      if(["image","number"].includes(role))continue;
      const slots=all.filter(n=>n.role===role).map(n=>({n,section:sectionOf.get(n)}));
      const selected=elect(slots,x=>x.n.textStyle||x.n.style).n;
      const rules=(selected.style+";"+(selected.textStyle||"")).split(";")
        .filter(s=>/^(?:font-|color:|text-|letter-spacing:|line-height:)/.test(s));
      const base="font-style:normal;font-weight:400;letter-spacing:normal;text-indent:0;text-decoration-line:none;";
      typography.set(role,base+rules.join(";")+";");
    }
    // Give a vote to each role, not to every paragraph inside a busy card.
    const groups=variants.map(nodes=>{
      const slots=collect(nodes),roles=new Set(slots.map(n=>n.role));
      const match=role=>slots.some(n=>n.role===role&&byLeaf.has(n)&&byLeaf.get(n).key===standards.get(role)?.key);
      const score=(roles.has("body")?80:0)+(match("heading")?24:0)+(match("body")?24:0)+
        (roles.has("image")?4:0)+(roles.has("caption")?2:0)+(roles.has("note")?1:0);
      return {nodes,score};
    });
    const master=groups.sort((a,b)=>b.score-a.score)[0]?.nodes;
    const galleries=[...new Set(raw.figureOf.values())].filter(f=>!raw.rowImages.has(f.image))
      .map(f=>({...f,section:sectionOf.get(f.image),key:fingerprint(f.node)}));
    const figure=elect(galleries,f=>f.key),byCount=new Map();
    for(const count of new Set(galleries.map(f=>f.images.length)))byCount.set(count,elect(galleries.filter(f=>f.images.length===count),f=>f.key));
    const plan={...raw,master,modules,byLeaf,standards,typography,figure,byCount};
    uniformPlans.set(tree,plan);
    return plan;
  }
  // Split only at author-defined headings. Unheaded, repeated photo cards
  // can also be driven by the number of paragraphs in each original card.
  function sections(blocks,plan){
    const all=blocks.map((_,i)=>i);
    if(!plan.variants.length)return {pre:all,post:[],groups:[]};
    let end=blocks.length;
    while(end>0&&blocks[end-1].type==="credit")end--;
    const starts=all.filter(i=>i<end&&blocks[i].type==="heading");
    if(!starts.length){
      let first=0;
      while(first<end&&["title","intro"].includes(blocks[first].type))first++;
      const cardIntro=plan.kind==="card"&&!plan.pre.some(n=>n.role==="intro"||n.role==="body")&&!/^(导语|编者按|前言|引言|按语)\s*[:：]/.test(blocks[first-1]?.text||"");
      if((first===end||cardIntro)&&blocks[first-1]?.type==="intro"&&!plan.pre.some(n=>n.role==="intro"))first--;
      if(first<end)starts.push(first);
      if(plan.kind==="card"){
        const groups=photoGroups(blocks).at;
        let count=0,limit=0;
        for(let i=first;i<end;i++)if(blocks[i].type==="body"||i===first&&blocks[i].type==="intro"){
          if(count>=limit){
            if(count){
              let start=i;
              if(blocks[first].type==="image"){
                while(start>starts.at(-1)+1){
                  if(groups.has(start-1))start=groups.get(start-1).start;
                  else if(blocks[start-1].type==="image")start--;
                  else break;
                }
              }
              starts.push(start);
            }
            count=0;limit=Math.max(1,plan.collect(variant(plan,starts.length-1)).filter(s=>s.role==="body").length);
          }
          count++;
        }
      }
    }
    const pre=all.slice(0,starts[0]??end),post=all.slice(end);
    const groups=starts.map((start,i)=>all.slice(start,starts[i+1]??end));
    return {pre,post,groups};
  }
  function variant(plan,i,total=plan.variants.length){
    if(plan.master)return plan.master;
    if(i<plan.prefix)return plan.variants[i];
    if(i>=total-plan.suffix&&i<total&&i>0)return plan.variants[plan.variants.length-(total-i)];
    return plan.variants[plan.prefix+(i-plan.prefix)%plan.period];
  }
  // Allocate images that were supplied without an anchor in proportion to
  // the actual picture positions. Word images and explicit markers stay put.
  function distribute(blocks,tree,options={}){
    if(!tree)return blocks;
    const grouped=photoGroups(blocks).at;
    const automatic=(b,i)=>b.type==="image"&&b.autoPlace&&!grouped.has(i);
    const loose=blocks.filter(automatic);
    if(!loose.length)return blocks;
    const fixed=blocks.filter((b,i)=>!automatic(b,i)),plan=layoutPlan(tree,options),doc=sections(fixed,plan);
    const targets=[];
    function add(ids,slots){
      if(!ids.length)return;
      let remain=slots.filter(s=>s.role==="image").length-ids.filter(i=>fixed[i].type==="image").length;
      while(remain-->0)targets.push(ids.at(-1));
    }
    add(doc.pre,plan.pre);doc.groups.forEach((ids,i)=>add(ids,plan.collect(variant(plan,i,doc.groups.length))));add(doc.post,plan.post);
    const pending=new Map();
    if(!targets.length)return blocks;
    loose.forEach((b,i)=>{
      const pos=targets[Math.floor(i*targets.length/loose.length)];
      if(!pending.has(pos))pending.set(pos,[]);
      pending.get(pos).push(b);
    });
    return fixed.flatMap((b,i)=>[b,...(pending.get(i)||[])]);
  }

  // Reuse slots only if the original sequence is intact. Author and
  // headline can be synthetic. Number leaves are not editable paragraphs.
  function archiveBinding(blocks,positions,source){
    if(!source?.size)return null;
    const prefix=blocks.length-positions.filter(n=>n.role!=="number").length;
    if(prefix<0||prefix>2||blocks.slice(0,prefix).some(b=>b.type!=="title"&&!b.byline))return null;
    const at=new Map(),numbers=new Map(),titles=new Map();
    let i=prefix,pending=null;
    for(const n of positions){
      if(n.role==="number"){
        if(pending)return null;
        pending=n;continue;
      }
      const b=blocks[i],hit=source.get(b);
      if((n.role==="image")!==(b.type==="image")||b.byline)return null;
      if(pending){
        if(n.role!=="heading"||b.type!=="heading"||!hit?.number)return null;
        numbers.set(pending,hit.number);
        titles.set(b,hit.row.text);
        pending=null;
      }else if(hit?.number)return null;
      at.set(n,[i++]);
    }
    if(pending||i!==blocks.length)return null;
    return {prefix,at,numbers,titles,inside:true,number:true,before:new Map(),after:new Map(),inserts:new Map()};
  }
  function recoverFrames(raw,blocks,rows,frames){
    const tree=sanitize(raw);
    if(!tree)return;
    const plan=analyze(tree),source=sourceParagraphs(blocks,rows);
    const bind=archiveBinding(blocks,plan.get(tree.root),source);
    if(!bind)return;
    function walk(node){
      const leaves=plan.get(node),slot=leaves[0];
      if(leaves.length===1&&["heading","number"].includes(slot.role)){
        const row=bind.numbers.get(slot)||source.get(blocks[bind.at.get(slot)?.[0]])?.row;
        const paint=sourceColor(node.style.match(/(?:^|;)background-color:([^;]+);/)?.[1]);
        const skew=frames.get(row)?.get(paint);
        if(skew&&(paint||node===slot)&&!node.style.includes("transform:"))node.style+=clean("transform:"+skew+";");
      }
      node.children.forEach(walk);
    }
    walk(tree.root);
    return tree;
  }
  function render(doc,theme,parts,inline,interactive,source){
    const tree=theme.tree,blocks=doc.blocks,plan=layoutPlan(tree,doc.options),split=sections(blocks,plan);
    const archive=archiveBinding(blocks,plan.get(tree.root),source);
    const color=doc.options.color||theme.color,printed=new Set();
    const attr=i=>interactive?' data-index="'+i+'" tabindex="0"':"";
    const css=(node,extra="")=>{
      let s="box-sizing:border-box;min-width:0;max-width:100%;"+node.style.replaceAll(theme.color,color)+extra;
      if(tree.assets[node.back])s+="background-image:url("+tree.assets[node.back]+");";
      return escapeHTML(s);
    };
    const pairs=new Map(),grouped=photoGroups(blocks).at;
    const ordinary=i=>blocks[i].type==="body"||blocks[i].type==="intro"&&!plan.typography?.has("intro")&&!textRole(blocks[i].text);
    const plain=i=>{
      if(pairs.get(i)?.figure)return renderFigure(pairs.get(i).figure,i);
      if(pairs.has(i))return output(null,i);
      printed.add(i);return parts[i];
    };
    // A draft can start with body copy even when its template starts with
    // a heading. Give consecutive overflow paragraphs one shared container.
    function overflow(ids=[]){
      const body=plan.standards?.get("body");
      if(!body)return ids.map(plain).join("");
      const result=[];
      for(let j=0;j<ids.length;){
        if(!ordinary(ids[j])){result.push(plain(ids[j++]));continue}
        const start=j++;
        while(j<ids.length&&ordinary(ids[j])&&ids[j]===ids[j-1]+1)j++;
        result.push(series(body,ids.slice(start,j),-1));
      }
      return result.join("");
    }
    function series(sample,ids,index,number=false){
      const at=new Map([[sample.leaves[0],ids]]);
      return emit(sample.node,{standard:true,at,number,before:new Map(),after:new Map(),inserts:new Map()},index,null);
    }
    function container(n,inner){
      if(n.virtual)return inner;
      if(!inner&&!n.decor&&n.back==null)return "";
      const tag=n.tag==="text"?"span":n.tag;
      return "<"+tag+' style="'+css(n)+'">'+inner+"</"+tag+">";
    }
    function renderFigure(figure,i){
      const group=grouped.get(i),photos=group?.images||[i],at=new Map();
      photos.forEach((id,j)=>{
        const slot=figure.images[Math.min(j,figure.images.length-1)];
        if(!at.has(slot))at.set(slot,[]);
        at.get(slot).push(id);
      });
      if(group)at.set(figure.caption,[group.caption]);
      const bind={inside:true,at,before:new Map(),after:new Map(),inserts:new Map(),group};
      const node=group&&photos.length>1?{...figure.node,virtual:false,style:figure.node.style+"break-inside:avoid;"}:figure.node;
      // Geometry and leaves are keyed by the original template nodes.
      bind.frame=figure.node;bind.frameStyle=node;
      return emit(figure.node,bind,-1,null);
    }
    function output(n,i,inside=false){
      const b=blocks[i];printed.add(i);
      if(b.type==="image"){
        const pair=!inside&&pairs.get(i);
        if(pair){
          // Keep the caption in the same grid/flex cell even when the
          // template had a separate caption slot or no caption at all.
          const frame=(n?.style||"").match(/(?:^|;)(?:width|flex|order|align-self|margin):[^;]+(?=;|$)/g)||[];
          const outer=frame.map(v=>v.replace(/^;/,"")+";").join("");
          const visual=(n||pair.sample)?.style?.split(";").filter(s=>/^(?:border-|box-shadow:|background-color:|object-fit:|aspect-ratio:)/.test(s)).join(";")||"";
          const group=grouped.get(i);
          const row=group.scope.horizontal&&group.images.length===2;
          const photos=group.images.map((id,j)=>{
            printed.add(id);
            return '<img'+attr(id)+' alt="" src="'+escapeHTML(blocks[id].src)+'" style="'+css({style:visual+";"},"display:block;width:100%;height:auto;margin:"+(!row&&j?"8px 0 0":"0")+";")+'">';
          }).join("");
          const image=row?'<section style="display:grid;grid-template-columns:1fr 1fr;gap:6px;align-items:center;">'+photos+'</section>':photos;
          const cap=pair.caption;
          const label=cap?output({tag:"p",style:"margin:6px 0 0;text-indent:0;text-align:center;",textStyle:(cap.textStyle||cap.style).split(";").filter(v=>/^(?:font-|color:|letter-spacing:|line-height:|text-)/.test(v)).join(";")+";"},group.caption):plain(group.caption);
          return '<section style="box-sizing:border-box;min-width:0;max-width:100%;break-inside:avoid;text-align:center;line-height:normal;margin:12px 0 16px;'+escapeHTML(outer)+'">'+(group.scope.before?label+image:image+label)+'</section>';
        }
        const extra="height:auto;"+(!/(?:^|;)width:/.test(n.style)?"width:100%;":"")+"vertical-align:middle;";
        return '<img'+attr(i)+' alt="" src="'+escapeHTML(b.src)+'" style="'+css(n,extra)+'">';
      }
      const tag=n.tag==="text"?"span":n.tag;
      const role=n.role||b.type;
      const unified=plan.typography?.get(role);
      let local=(unified||n.textStyle||"").replaceAll(theme.color,color).replace(/margin:0;/g,"")+"overflow-wrap:anywhere;";
      if(b.type==="body"||unified&&role==="body"){
        if(doc.options.size)local+="font-size:"+doc.options.size+"px;";
        if(doc.options.line)local+="line-height:"+doc.options.line+";";
      }
      if(b.size)local+="font-size:"+b.size+"px;";
      const align=b.align||source?.get(b)?.row.align;
      if(align)local+="text-align:"+align+";";
      if(b.color)local+="color:"+b.color+";";
      if(b.bold)local+="font-weight:700;";
      const text=archive?.titles.has(b)?escapeHTML(archive.titles.get(b)):inline(b);
      return "<"+tag+attr(i)+' style="'+css(n,local)+'">'+text+"</"+tag+">";
    }
    function binding(ids,positions){
      const at=new Map(),before=new Map(),after=new Map(),inserts=new Map();
      const put=(map,n,i)=>{if(!map.has(n))map.set(n,[]);map.get(n).push(i)};
      const pool=new Map();
      positions.forEach((n,j)=>{if(n.role!=="number")put(pool,n.role,j)});
      if(plan.modules&&pool.has("body")){
        // Adjacent ordinary paragraphs share a frame. Do not merge across
        // a figure, a note, two columns, or a section boundary.
        const body=pool.get("body");
        pool.set("body",body.filter((j,i)=>!i||j!==body[i-1]+1||
          !plan.byLeaf.has(positions[j])||!plan.byLeaf.has(positions[j-1])));
      }
      // A paired caption has no independent slot. Match text first so a
      // photo can only use a position between its two manuscript neighbours.
      const items=ids.filter(i=>!grouped.has(i)||grouped.get(i).images[0]===i);
      if(pool.has("image")&&items.some(i=>grouped.has(i))){
        pool.set("image",pool.get("image").filter(j=>{
          const f=plan.figureOf.get(positions[j]);
          return !f||f.image===positions[j];
        }));
      }
      const assigned=new Map(),excess=[];
      function roleFor(i){
        const k=blocks[i].type;
        if(k==="intro"&&pool.has("leadLabel")&&/^(?:导语|编者按|前言|引言|按语)\s*[:：]?$/.test(blocks[i].text))return "leadLabel";
        if(k==="intro"&&!pool.has(k)&&pool.has("body"))return "body";
        if(k==="body"&&!pool.has(k)&&pool.has("intro"))return "intro";
        return k;
      }
      const counts=new Map();
      for(const i of items){
        const k=roleFor(i);
        counts.set(k,(counts.get(k)||0)+1);
      }
      const oneRow=counts.get("image")===1&&(counts.get("body")||counts.get("intro"))===1&&
        items.every(i=>["heading","body","intro","image"].includes(blocks[i].type))&&
        pool.get("image")?.length===1&&plan.rowImages.has(positions[pool.get("image")[0]]);
      const ordered=!oneRow&&ids.some(i=>blocks[i].type==="caption"||blocks[i].anchored);
      const used=new Map();
      let last=-1;
      for(const i of items){
        const k=roleFor(i);
        if(ordered&&k==="image")continue;
        let options=pool.get(k)||[];
        if(k==="caption")options=options.filter(j=>positions[j-1]?.role!=="image");
        if(k==="image"&&!ordered&&counts.get(k)<options.length&&!grouped.has(i)){
          const bare=options.filter(j=>positions[j+1]?.role!=="caption");
          if(bare.length>=counts.get(k))options=bare;
        }
        const seq=used.get(k)||0;
        let pos=options[Math.min(seq,Math.floor(seq*options.length/(counts.get(k)||1)))];
        used.set(k,seq+1);
        if(k!=="image"&&pos<last)pos=options.find(j=>j>=last);
        if(pos==null)continue;
        assigned.set(i,pos);
        if(k!=="image")last=pos;
      }
      const right=new Map(),images=pool.get("image")||[],captions=pool.get("caption")||[];
      if(ordered){
        let next=positions.length;
        for(let j=items.length-1;j>=0;j--){
          const i=items[j];
          if(assigned.has(i))next=assigned.get(i);
          else if(blocks[i].type==="image")right.set(i,next);
        }
      }
      last=-1;
      let cursor=0,photo=0;
      for(const i of items){
        const image=blocks[i].type==="image";
        let pos=assigned.get(i);
        if(ordered&&image){
          while(cursor<images.length&&images[cursor]<last)cursor++;
          if(images[cursor]<right.get(i)){
            // Prefer like-for-like positions, keeping enough later slots and
            // never crossing a paragraph anchor to reach a prettier frame.
            const paired=grouped.has(i),limit=images.length-(counts.get("image")-photo);
            let best=-1,pick=cursor;
            for(let j=cursor;j<=limit&&images[j]<right.get(i);j++){
              const native=plan.figureOf.get(positions[images[j]]),label=positions[images[j]+1]?.role==="caption";
              const score=paired?(native?(native.images.length===grouped.get(i).images.length?3:2):label?1:0):(!label&&!native?3:0);
              if(score>best){best=score;pick=j}
              if(best===3)break;
            }
            pos=images[pick];cursor=pick+1;
          }
          else if(positions[last]?.role==="image")pos=last;
        }
        if(image&&grouped.has(i)){
          const sample=positions[pos]||positions[images.find(j=>plan.figureOf.has(positions[j]))]||positions[images[Math.min(photo,images.length-1)]];
          const cap=positions[pos+1]?.role==="caption"?positions[pos+1]:positions[captions[Math.min(photo,captions.length-1)]];
          const own=plan.figureOf.get(sample);
          const count=grouped.get(i).images.length;
          const alternate=plan.byCount?.get(count)||plan.figure;
          const figure=plan.rowImages.has(sample)||sample&&!own?own:alternate||own;
          pairs.set(i,{sample,caption:cap,figure});
        }
        if(image)photo++;
        if(pos==null){excess.push({i,last});continue}
        put(at,positions[pos],i);
        if(ordered||!image)last=pos;
      }
      const lead=[],tail=[];
      for(const {i,last:prev} of excess){
        if(prev<0){lead.push(i);continue}
        const anchor=positions[prev];
        if(anchor.role==="heading"&&last===prev||anchor.role==="title"&&last===prev){tail.push(i);continue}
        if(anchor.role==="heading"||anchor.role==="title"){
          const next=positions.slice(prev+1).find(n=>at.has(n)&&(ordered||n.role!=="image"));
          if(next){put(before,next,i);continue}
        }
        const prior=at.get(anchor)?.findLast(idx=>idx<i);
        if(prior!=null)put(inserts,prior,i);else put(after,anchor,i);
      }
      return {at,before,after,inserts,lead,tail};
    }
    function emit(n,bind,index,hook){
      if(hook&&n===plan.host)return hook();
      if(bind.inside&&!bind.repeated&&plan.get(n).length===1){
        const slot=plan.get(n)[0],ids=bind.at.get(slot);
        if(slot.role==="image"&&ids?.length>1){
          // Clone the picture-only branch (including its crop), keeping the
          // shared border, ornaments and caption outside the repetition.
          const row=!bind.inGrid&&bind.group?.scope.horizontal&&ids.length===2;
          const images=ids.map((id,j)=>{
            const branch=emit(n,{...bind,repeated:true,at:new Map([[slot,[id]]])},index,null);
            return bind.inGrid?branch:'<section style="box-sizing:border-box;max-width:100%;min-width:0;line-height:0;'+(!row&&j?"padding-top:8px;":"")+'">'+branch+'</section>';
          }).join("");
          return row?'<section style="display:grid;grid-template-columns:1fr 1fr;gap:6px;align-items:center;">'+images+'</section>':images;
        }
      }
      const component=!bind.standard&&!bind.inside&&plan.modules?.get(n);
      if(component){
        const sample=plan.standards.get(component.role);
        if(sample.node!==component.node&&sample.key!==component.key){
          const result=[];
          for(const leaf of component.leaves){
            if(bind.before.has(leaf))result.push(overflow(bind.before.get(leaf)));
            const ids=bind.at.get(leaf)||[];
            let run=[];
            for(const i of ids){
              run.push(i);
              if(i===ids.at(-1)||bind.inserts.has(i)){
                result.push(series(sample,run,index,bind.number));run=[];
                if(bind.inserts.has(i))result.push(overflow(bind.inserts.get(i)));
              }
            }
            if(bind.after.has(leaf))result.push(overflow(bind.after.get(leaf)));
          }
          return result.join("");
        }
      }
      const figure=!bind.inside&&plan.figures.get(n);
      if(figure&&(figure.images.length===1||figure.images.some(slot=>bind.at.get(slot)?.some(i=>grouped.has(i))))){
        const ids=bind.at.get(figure.image)||[];
        return overflow(bind.before.get(figure.image))+
          ids.map(i=>renderFigure(pairs.get(i)?.figure||figure,i)+overflow(bind.inserts.get(i))).join("")+
          overflow(bind.after.get(figure.image));
      }
      // Keep overflow paragraphs out of a single labelled or painted slot.
      // Split only at insertions. Consecutive body paragraphs can still share
      // the original frame. The outer scope handles the inserted neighbours.
      if(!hook&&!bind.inside&&!n.role&&plan.get(n).length===1){
        const leaf=plan.get(n)[0],ids=bind.at.get(leaf)||[];
        const cropped=leaf.role==="image"&&/overflow:(?:hidden|clip);/.test(n.style)&&!plan.rowImages.has(leaf);
        if(ids.length&&(bind.before.has(leaf)||bind.after.has(leaf)||ids.some(i=>bind.inserts.has(i)||cropped&&pairs.has(i)))){
          let result=overflow(bind.before.get(leaf)),batch=[];
          for(const i of ids){
            batch.push(i);
            if(!cropped&&!bind.inserts.has(i)&&i!==ids.at(-1))continue;
            const g=cropped&&grouped.get(i);
            const nested={inside:cropped,at:new Map([[leaf,g?g.images:batch]]),before:new Map(),after:new Map(),inserts:new Map()};
            const pic=emit(n,nested,index,null);
            if(g){
              const label=plain(g.caption);
              result+='<section style="break-inside:avoid;">'+(g.scope.before?label+pic:pic+label)+'</section>';
            }else result+=pic;
            result+=overflow(bind.inserts.get(i));
            batch=[];
          }
          return result+overflow(bind.after.get(leaf));
        }
      }
      if(n.role==="number"){
        if(index<0||!bind.number)return "";
        const original=archive?.numbers.get(n);
        const num=original?escapeHTML(original.text):n.num.prefix+(n.num.prefix?" ":"")+String(index+1).padStart(n.num.digits,"0");
        const tag=n.tag==="span"?"span":"section";
        const bold=original?.runs?.length&&original.runs.every(r=>r.weight>=600);
        return '<'+tag+' aria-hidden="true" data-proof-label="true" style="'+css(n,bold?"font-weight:700;":"")+'">'+num+"</"+tag+">";
      }
      if(n.role){
        const ids=bind.at.get(n)||[];
        return overflow(bind.before.get(n))+ids.map(i=>output(n,i,bind.inside)+overflow(bind.inserts.get(i))).join("")+overflow(bind.after.get(n));
      }
      if(n.tag==="img"){
        const src=n.drawing?vectorImage(n.drawing):tree.assets[n.art];
        return src?'<img aria-hidden="true" alt="" style="'+css(n,"height:auto;")+'" src="'+escapeHTML(src)+'">':"";
      }
      const leaves=plan.get(n);
      if(!hook&&leaves.length&&!leaves.some(l=>bind.at.has(l)||l.role==="number"&&bind.number))return "";
      const grid=bind.inside&&/display:(?:inline-)?grid;/.test(n.style);
      const nested=grid?{...bind,inGrid:true}:bind;
      const rendered=n.children.map(c=>emit(c,nested,index,hook));
      if(bind.inside&&bind.group?.scope.before){
        const label=n.children.findIndex(c=>plan.get(c).length===1&&plan.get(c)[0].role==="caption");
        const photo=n.children.findIndex(c=>plan.get(c).some(l=>l.role==="image"));
        if(photo>=0&&label>photo)rendered.splice(photo,0,rendered.splice(label,1)[0]);
      }
      const inner=rendered.join("");
      const outer=bind.frame===n?bind.frameStyle:n;
      if(bind.group&&leaves.length>1&&leaves.every(l=>l.role==="image")){
        const {vertical,horizontal}=bind.group.scope;
        if(vertical||horizontal&&bind.group.images.length===2)return container({...outer,style:outer.style+
          "display:grid;grid-template-columns:"+(vertical?"1fr":"1fr 1fr")+";gap:8px;align-items:center;"},inner);
      }
      if(!hook&&/(?:^|;)display:(?:inline-)?(?:grid|flex);/.test(n.style)){
        const present=rendered.filter(Boolean).length;
        if(present&&present<n.children.length&&n.children.some((c,i)=>!rendered[i]&&plan.get(c).some(k=>k.role==="image"))){
          const cols="grid-template-columns:repeat("+present+",minmax(0,1fr));";
          const expanded=present===1&&n.style.includes("flex;")?inner.replace(/^(<[^>]+style="[^"]*)"/,'$1width:100%;flex:1 1 auto;"'):inner;
          return container({...outer,style:outer.style+cols},expanded);
        }
      }
      return container(outer,inner);
    }
    function unit(nodes,ids,index){
      if(!ids.length)return "";
      const bind=binding(ids,plan.collect(nodes));
      bind.number=ids.some(i=>blocks[i].type==="heading"&&!numbered.test(blocks[i].text))||plan.kind==="card";
      return overflow(bind.lead)+nodes.map(n=>emit(n,bind,index,null)).join("")+overflow(bind.tail);
    }
    let html="";
    if(archive){
      html=blocks.slice(0,archive.prefix).map((_,i)=>plain(i)).join("")+emit(tree.root,archive,0,null);
    }else if(!plan.variants.length)html=unit([tree.root],split.pre,0);
    else{
      const pre=binding(split.pre,plan.pre),post=binding(split.post,plan.post);
      const fixed={};
      for(const key of ["at","before","after","inserts"])fixed[key]=new Map([...pre[key],...post[key]]);
      const wrap=()=>{
        const before=plan.host.children.slice(0,plan.starts[0]).map(n=>emit(n,fixed,-1,null)).join("");
        const after=plan.host.children.slice(plan.end).map(n=>emit(n,fixed,-1,null)).join("");
        const main=split.groups.map((ids,i)=>unit(variant(plan,i,split.groups.length),ids,i)).join("");
        return container(plan.host,before+overflow(pre.tail)+main+overflow(post.lead)+after);
      };
      html=overflow(pre.lead)+emit(tree.root,fixed,-1,wrap)+overflow(post.tail);
    }
    if(printed.size!==blocks.length)throw new Error("套版后段落数量不一致，已保留全部文稿。");
    return '<section style="box-sizing:border-box;max-width:100%;overflow-wrap:anywhere;word-break:break-word;font-family:Microsoft YaHei,PingFang SC,sans-serif;">'+html+"</section>";
  }
  function describe(tree,blocks,options={}){
    const p=layoutPlan(tree,options),groups=sections(blocks,p).groups;
    const used=groups.reduce((n,_,i)=>n+p.collect(variant(p,i,groups.length)).filter(x=>x.role==="image").length,0)+p.pre.concat(p.post).filter(x=>x.role==="image").length;
    const supplied=blocks.filter(b=>b.type==="image").length;
    const label=p.kind==="card"?"组卡片":"节";
    const messages=[p.sections?"原模板 "+p.sections+" "+label+"，当前稿 "+groups.length+" "+label:"按文稿复用原组件"];
    if(p.typography)messages.push("同级标题与正文已按全文统一，图注和注释分别排版");
    else if(p.period>1&&groups.length>p.variants.length)messages.push("按 "+p.period+" 种版式依次复用");
    if(used||supplied)messages.push("配图 "+supplied+" 张，模板图位 "+used+" 个"+(supplied<used?"，空位自动收起":supplied>used?"，多出的图片自动补排":""));
    if(tree.missed)messages.push(tree.missed+" 个装饰资源未能读取");
    if(tree.omitted)messages.push("已略过不支持的媒体组件");
    return messages.join(" · ");
  }
  return {sanitize,render,analyze,layoutPlan,describe,distribute,recoverFrames};
})();
