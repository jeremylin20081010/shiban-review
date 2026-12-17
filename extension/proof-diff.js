"use strict";
// Paragraph alignment keeps insertions and deletions local. Unique unchanged
// paragraphs serve as anchors. Gaps support a paragraph split over multiple blocks.
const ProofDiff=(()=>{
  const compact=s=>s.replace(/[\s\u200b\u2060\ufeff]/g,"");
  function features(text){
    const t=compact(text),plain=t.replace(/[\p{P}]/gu,"")||t;
    const bigrams=new Set();
    for(let i=1;i<plain.length;i++)bigrams.add(plain.slice(i-1,i+1));
    return {t,plain,bigrams};
  }
  function similarity(a,b){
    if(a.t===b.t)return 1;
    if(a.plain===b.plain)return .99;
    if(Math.min(a.plain.length,b.plain.length)/Math.max(a.plain.length,b.plain.length)<.2)return 0;
    let left=a.bigrams,right=b.bigrams,hits=0;
    if(left.size>right.size)[left,right]=[right,left];
    for(const part of left)if(right.has(part))hits++;
    if(!hits&&Math.max(a.plain.length,b.plain.length)<7){
      const chars=new Set(a.plain);
      for(const s of b.plain)if(chars.has(s))return .35;
    }
    return 2*hits/Math.max(1,left.size+right.size);
  }
  function indices(i,j){return Array.from({length:j-i},(_,k)=>i+k)}
  function uniqueKeys(list){
    const ids=new Map();
    list.forEach(({t},i)=>ids.set(t,ids.has(t)?-1:i));
    return ids;
  }
  function anchors(a,b){
    const x=uniqueKeys(a),y=uniqueKeys(b),pairs=[];
    for(const [s,i] of x)if(i>=0&&y.get(s)>=0)pairs.push([i,y.get(s)]);
    const tails=[],prev=[];
    pairs.forEach(([,value],k)=>{
      let lo=0,hi=tails.length;
      while(lo<hi){let mid=(lo+hi)>>1;if(pairs[tails[mid]][1]<value)lo=mid+1;else hi=mid}
      prev[k]=tails[lo-1]??-1;tails[lo]=k;
    });
    const result=[];
    for(let k=tails.at(-1);k!=null&&k>=0;k=prev[k])result.push(pairs[k]);
    return result.reverse();
  }
  function align(original,article){
    const a=original.map(r=>features(r.text)),b=article.map(r=>features(r.text)),groups=[];
    let limited=false;
    function gap(i0,i1,j0,j1){
      const n=i1-i0,m=j1-j0;
      if(!n||!m){
        for(let i=i0;i<i1;i++)groups.push({a:[i],b:[]});
        for(let j=j0;j<j1;j++)groups.push({a:[],b:[j]});
        return;
      }
      if(n*m>180000){
        limited=true;
        for(let z=0;z<Math.max(n,m);z++)groups.push({a:z<n?[i0+z]:[],b:z<m?[j0+z]:[]});
        return;
      }
      const width=m+1,d=new Float64Array((n+1)*width),trace=new Uint8Array(d.length);
      for(let i=1;i<=n;i++){d[i*width]=i;trace[i*width]=16}
      for(let j=1;j<=m;j++){d[j]=j;trace[j]=1}
      for(let i=1;i<=n;i++){
        const first=a[i0+i-1];
        for(let j=1;j<=m;j++){
          const second=b[j0+j-1],idx=i*width+j;
          let cost=d[idx-width]+1,step=16;
          if(d[idx-1]+1<cost){cost=d[idx-1]+1;step=1}
          const sim=similarity(first,second);
          const match=d[idx-width-1]+(sim===1?0:sim<.1?1.85:1.45*(1-sim)+.04);
          if(match<=cost){cost=match;step=17}
          // Bound the work for long passages whose formatting differs throughout.
          function join(left,right,count,limit,delta,back,reverse){
            if(left.t.length<=right.t.length||!left.t.endsWith(right.t.slice(-2))&&sim<.24)return;
            let merged=right.t;
            for(let z=2;z<=Math.min(count,10);z++){
              merged=limit[delta-z].t+merged;
              if(merged.length>left.t.length*1.26+3)break;
              if(merged.length<left.t.length*.76-2)continue;
              let s=left.t===merged?1:similarity(left,features(merged));
              if(s<.76)continue;
              const c=d[idx-(reverse?1:width)-back*z]+(1-s)*2+.16*(z-1);
              if(c<cost){cost=c;step=reverse?16*z+1:16+z}
            }
          }
          if(cost>0){
            join(first,second,j,b,j0+j,1,false);
            join(second,first,i,a,i0+i,width,true);
          }
          d[idx]=cost;trace[idx]=step;
        }
      }
      const reversed=[];
      let i=n,j=m;
      while(i||j){
        const step=trace[i*width+j],na=step>>4,nb=step&15;
        reversed.push({a:indices(i0+i-na,i0+i),b:indices(j0+j-nb,j0+j)});
        i-=na;j-=nb;
      }
      groups.push(...reversed.reverse());
    }
    let i=0,j=0;
    for(const [x,y] of anchors(a,b)){
      gap(i,x,j,y);groups.push({a:[x],b:[y]});i=x+1;j=y+1;
    }
    gap(i,a.length,j,b.length);
    const missing=new Map();
    for(const g of groups)if(!g.b.length)missing.set(a[g.a[0]].t,g);
    for(const g of groups)if(!g.a.length){
      const k=b[g.b[0]].t,previous=missing.get(k);
      if(previous){g.a=previous.a;g.moved=true;previous.skip=true;missing.delete(k)}
    }
    return {groups:groups.filter(g=>!g.skip),limited};
  }
  // Diff on Unicode code points, then map offsets back to JS string indices.
  function changes(left,right){
    if(left===right)return [];
    let x=Array.from(left),y=Array.from(right),start=0,end=0;
    while(start<x.length&&start<y.length&&x[start]===y[start])start++;
    while(end<x.length-start&&end<y.length-start&&x[x.length-1-end]===y[y.length-1-end])end++;
    const cuts=[];
    function alignSlice(x0,x1,y0,y1){
      while(x0<x1&&y0<y1&&x[x0]===y[y0]){x0++;y0++}
      while(x1>x0&&y1>y0&&x[x1-1]===y[y1-1]){x1--;y1--}
      const m=x1-x0,n=y1-y0;
      if(!m&&!n)return;
      if(!m||!n){cuts.push([x0,x1,y0,y1]);return}
      if(m*n>1100000){
        const tokens=new Map();
        for(let k=y0;k+12<=y1;k+=4){const s=y.slice(k,k+12).join("");tokens.set(s,tokens.has(s)?-1:k)}
        const middle=(x0+x1)>>1;
        for(let r=0;r<=m;r++){
          const k=middle+(r&1?1:-1)*Math.ceil(r/2);
          if(k<x0||k+12>x1)continue;
          const v=tokens.get(x.slice(k,k+12).join(""));
          if(v>=0){
            alignSlice(x0,k,y0,v);alignSlice(k+12,x1,v+12,y1);return;
          }
        }
        cuts.push([x0,x1,y0,y1]);return;
      }
      const w=n+1,dp=new Uint16Array((m+1)*w);
      for(let i=m-1;i>=0;i--)for(let j=n-1;j>=0;j--){
        const k=i*w+j;
        dp[k]=x[x0+i]===y[y0+j]?dp[k+w+1]+1:Math.max(dp[k+w],dp[k+1]);
      }
      let i=0,j=0;
      while(i<m||j<n){
        if(i<m&&j<n&&x[x0+i]===y[y0+j]){i++;j++;continue}
        const u=i,v=j;
        while((i<m||j<n)&&!(i<m&&j<n&&x[x0+i]===y[y0+j])){
          if(j>=n||i<m&&dp[(i+1)*w+j]>=dp[i*w+j+1])i++;else j++;
        }
        cuts.push([x0+u,x0+i,y0+v,y0+j]);
      }
    }
    alignSlice(start,x.length-end,start,y.length-end);
    function offsets(chars){let a=[0];for(const c of chars)a.push(a.at(-1)+c.length);return a}
    const u=offsets(x),v=offsets(y);
    return cuts.map(([a,b,c,d])=>({a:u[a],b:u[b],c:v[c],d:v[d],expected:left.slice(u[a],u[b]),actual:right.slice(v[c],v[d])}));
  }
  const related=(a,b)=>compact(a)===compact(b)||similarity(features(a),features(b))>=.6;
  return {align,changes,compact,related};
})();
