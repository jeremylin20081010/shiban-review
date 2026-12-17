"use strict";
// Original landscape for the built-in demonstration, drawn without network assets.
function illustration(){
  const can=document.createElement("canvas"),w=can.width=1320,h=can.height=665,ctx=can.getContext("2d");
  let seed=380;
  function rand(){seed=seed*16807%2147483647;return seed/2147483647}
  function grad(y1,y2,stops){
    const g=ctx.createLinearGradient(0,y1,0,y2);
    stops.forEach((s,i)=>g.addColorStop(i/(stops.length-1),s));return g;
  }
  ctx.fillStyle=grad(0,500,["#96c7c2","#f7ebbd","#f8d49b"]);ctx.fillRect(0,0,w,h);
  ctx.fillStyle="#fff2c8";ctx.beginPath();ctx.arc(883,207,90,0,Math.PI*2);ctx.fill();
  for(let i=0;i<34;i++){
    let x=rand()*w,y=rand()*304;ctx.fillStyle="#fffbdd55";ctx.beginPath();ctx.ellipse(x,y,10+rand()*190,1+rand()*4,-.03,0,Math.PI*2);ctx.fill();
  }
  function hills(a,col,amp){
    const line=[],step=w/(a.length-1);
    ctx.beginPath();ctx.moveTo(0,h);
    for(let x=0;x<w;x++){
      const k=Math.floor(x/step),t=x/step-k;
      let y=(1-t)*a[k]+a[k+1]*t+amp*(Math.sin(x*.059)*.6+Math.sin(x*.016)*.9+Math.sin(x*.13)*.25+rand()*.3);
      ctx.lineTo(x,y);line.push(y);
    }
    ctx.lineTo(w,h);ctx.closePath();ctx.fillStyle=col;ctx.fill();return line;
  }
  hills([185,207,165,210,260,212,242,302,234,274,244,209,140,183],grad(160,405,["#82a99e","#fbe5b7"]),10);
  hills([224,189,238,275,324,286,319,337,321,275,259,233,261],grad(199,418,["#669893","#c3cfaa"]),13);
  hills([220,257,308,338,386,358,403,378,330,310,249,214],grad(246,430,["#417e76","#7caf97"]),8);
  ctx.fillStyle=grad(393,622,["#fff3c8","#8cc1ad","#509e92"]);ctx.fillRect(0,399,w,280);
  for(let i=0;i<190;i++){
    let x=rand()*w,y=400+rand()*244;
    ctx.fillStyle=rand()>.5?"#fff2bb85":"#335f6125";ctx.fillRect(x,y,rand()*80,1+rand()*2);
  }
  function pine(x,y,size,col){
    ctx.fillStyle=col;ctx.fillRect(x-size*.013,y-size,size*.026,size);
    for(let i=0;i<10;i++){
      let cy=y-size*(1-i*.075),dx=size*(.05+.012*i);
      ctx.beginPath();ctx.moveTo(x,cy-size*.1);
      for(let s of [-1,1]){ctx.lineTo(x+s*dx,cy+size*.16);ctx.lineTo(x,cy+size*.125);ctx.lineTo(x,cy-size*.1)}
      ctx.fill();
    }
  }
  const mid=hills([245,250,334,365,425,445,473,485,520,562,556,520,470,408,349,314,255],grad(270,550,["#2b665d","#5f9380"]),6);
  for(let i=0;i<460;i++){let x=Math.floor(rand()*w);if(x<380||x>980)pine(x,mid[x]+10,rand()*45+16,"#316e61")}
  const front=hills([329,385,465,538,594,639,630,607,540,464,413],grad(309,h,["#20584f","#103e3c"]),9);
  for(let i=0;i<245;i++){let x=Math.floor(rand()*w);pine(x,front[x]+24,rand()*(80+Math.abs(x-660)*.16)+15,x<660?"#194e48":"#154840")}
  for(let i=0;i<5;i++){
    const x=565+i*36,y=112+Math.sin(i*1.25)*18-i*9;
    ctx.lineWidth=3;ctx.strokeStyle="#29565a";ctx.beginPath();ctx.moveTo(x-14,y-7);ctx.quadraticCurveTo(x-6,y-7,x,y);ctx.quadraticCurveTo(x+3,y-9,x+14,y-13);ctx.stroke();
  }
  let pixels=ctx.getImageData(0,0,w,h);
  for(let i=0;i<pixels.data.length;i+=4){let n=(rand()-.5)*18;for(let j=0;j<3;j++)pixels.data[i+j]+=n}
  ctx.putImageData(pixels,0,0);
  return {type:"image",src:can.toDataURL("image/jpeg",.88),name:"山谷.jpg",w,h};
}
function example(){
  const rows=[...plain("去山野，上一堂春天的课\n沿着溪流往前走，听一听森林里的声音。"),illustration(),
    ...plain("从一张地图出发\n周六清晨，我们在校门口集合。这一次，大家带着手绘地图、放大镜和笔记本，沿着山谷里的小径，去寻找春天的第一批新叶。\n“当我们放慢脚步，山林也就有了自己的时间。”\n把发现写进手帐\n在水边，同学们用铅笔拓下叶脉的纹理。关于一片叶子从哪里来，最后又会去哪里，每个人都写下了自己的猜想。\n下一站，山谷见\n活动时间：周六上午 8:30 至 11:30\n集合地点：校园南门\n编辑｜山野观察社\n插画｜拾版")];
  return {name:"山野观察社 · 示例稿",demo:true,blocks:arrange(rows),theme:"auto",options:{},warnings:[]};
}
