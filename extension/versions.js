"use strict";
const ReviewVersions=(()=>{
  const stages={pending:"待审核",editing:"修改中",review:"待复审",approved:"已通过",final:"已定稿"};
  function textDiff(left,right){
    const a=left.text.filter(Boolean),b=right.text.filter(Boolean),changes=[];
    if(left.title!==right.title)changes.push({label:"标题",from:left.title,to:right.title});
    let i=0,j=0;
    function gap(endA,endB){
      while(i<endA||j<endB){
        const from=i<endA?a[i++]:"",to=j<endB?b[j++]:"";
        changes.push({label:!from?"新增第 "+j+" 段":!to?"移除原第 "+i+" 段":"原第 "+i+" 段 → 第 "+j+" 段",from,to});
      }
    }
    // Align unchanged paragraphs before pairing changed runs. Bound memory for very long documents.
    if((a.length+1)*(b.length+1)<=3000000){
      const w=b.length+1,dp=new Uint32Array((a.length+1)*w);
      for(let x=a.length-1;x>=0;x--)for(let y=b.length-1;y>=0;y--)
        dp[x*w+y]=a[x]===b[y]?1+dp[(x+1)*w+y+1]:Math.max(dp[(x+1)*w+y],dp[x*w+y+1]);
      let x=0,y=0;
      while(x<a.length&&y<b.length){
        if(a[x]===b[y]){gap(x,y);i=++x;j=++y}
        else if(dp[(x+1)*w+y]>=dp[x*w+y+1])x++;else y++;
      }
    }else{
      const positions=new Map();
      b.forEach((line,n)=>{if(!positions.has(line))positions.set(line,[]);positions.get(line).push(n)});
      for(let x=0;x<a.length;x++){
        const list=positions.get(a[x]);if(!list)continue;
        let lo=0,hi=list.length;
        while(lo<hi){const mid=(lo+hi)>>1;if(list[mid]<j)lo=mid+1;else hi=mid}
        if(lo<list.length){gap(x,list[lo]);i++;j++}
      }
    }
    gap(a.length,b.length);
    return changes;
  }
  function line(tag,value,other){
    const a=Array.from(value),b=Array.from(other);
    let l=0,r=0;
    while(l<Math.min(a.length,b.length)&&a[l]===b[l])l++;
    while(r<Math.min(a.length,b.length)-l&&a[a.length-r-1]===b[b.length-r-1])r++;
    const p=document.createElement("p"),mark=document.createElement(tag);
    mark.textContent=a.slice(l,a.length-r).join("");
    p.append(tag==="del"?"原　":"新　",a.slice(0,l).join(""),mark,a.slice(a.length-r).join(""));
    return p;
  }
  function draw(out,a,b){
    const changes=textDiff(a,b),photos=a.photos||[],next=b.photos||[];
    const extra=[];
    if(!a.layout||!b.layout)extra.push("旧版无完整配图标记，请对照原稿检查。");
    else if(photos.length!==next.length)extra.push("配图 "+photos.length+" → "+next.length+" 张");
    else if(photos.some((v,i)=>v!==next[i]))extra.push("配图内容或顺序有变");
    else if(!changes.length&&a.layout!==b.layout)extra.push("页面结构或样式有变，请核对预览。");
    out.replaceChildren();
    const note=document.createElement("p");
    note.textContent="第 "+a.version+" 版 → 第 "+b.version+" 版 · "+changes.length+" 处文字差异　"+extra.join(" · ");
    out.append(note);
    let at=0;
    function more(){
      for(const change of changes.slice(at,at+40)){
        const item=document.createElement("section"),label=document.createElement("b");label.textContent=change.label;
        item.append(label);
        if(change.from)item.append(line("del",change.from,change.to));
        if(change.to)item.append(line("ins",change.to,change.from));
        out.append(item);at++;
      }
      if(at<changes.length){
        const next=document.createElement("button");next.textContent="继续查看差异";next.className="outline";
        next.onclick=()=>{next.remove();more()};out.append(next);
      }
    }
    more();
  }
  async function photos(blocks){
    const result=[];
    for(const b of blocks){
      if(b.type!=="image")continue;
      const data=new TextEncoder().encode(b.src||"");
      const bytes=await crypto.subtle.digest("SHA-256",data);
      result.push(Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,"0")).join(""));
    }
    return result;
  }
  return {stages,textDiff,draw,photos};
})();
if(typeof module!=="undefined")module.exports=ReviewVersions;
