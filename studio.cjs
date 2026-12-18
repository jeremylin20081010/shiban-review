"use strict";
// Public assets only. Never walk directories or include user files in the Chrome download.
const fs=require("node:fs"),path=require("node:path");
const publicFiles={
  "index.html":"text/html","studio.css":"text/css","studio.js":"text/javascript","vault.js":"text/javascript",
  "article.js":"text/javascript","render.js":"text/javascript"
};
const extensionFiles=[...Object.keys(publicFiles),"popup.html","popup.js","manifest.json"];
const read=name=>fs.readFileSync(path.join(__dirname,"studio",name));

function extensionZip() {
  const {crc32}=require("node:zlib");
  const files=[],directory=[];
  let offset=0, length=0;
  for(const name of extensionFiles) {
    const file=read(name), filename=Buffer.from(name);
    const header=Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50);header.writeUInt16LE(20,4);
    header.writeUInt16LE(0x21,12); // 1980-01-01, reproducible archive, store only
    header.writeUInt32LE(crc32(file),14);
    header.writeUInt32LE(file.length,18);header.writeUInt32LE(file.length,22);
    header.writeUInt16LE(filename.length,26);
    files.push(header,filename,file);
    const entry=Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50);entry.writeUInt16LE(20,4);
    header.copy(entry,6,4,30);entry.writeUInt32LE(offset,42);
    directory.push(entry,filename);
    length+=entry.length+filename.length;
    offset+=header.length+filename.length+file.length;
  }
  const end=Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(extensionFiles.length,8);end.writeUInt16LE(extensionFiles.length,10);
  end.writeUInt32LE(length,12);end.writeUInt32LE(offset,16);
  return Buffer.concat([...files,...directory,end]);
}
function serveStudio(req,res) {
  const url=req.url.split("?")[0];
  if(url!=="/studio"&&!url.startsWith("/studio/"))return false;
  if(!["GET","HEAD"].includes(req.method)){res.writeHead(405);res.end();return true}
  if(url==="/studio"){res.writeHead(302,{Location:"/studio/"});res.end();return true}
  const file=url.slice("/studio/".length)||"index.html";
  const send=(type,bytes)=>{
    res.writeHead(200,{"Content-Type":type,"Content-Length":bytes.length});
    res.end(req.method==="HEAD"?undefined:bytes);
  };
  if(file==="studio.zip"){
    res.setHeader("Content-Disposition",'attachment; filename="shiban-studio.zip"');
    send("application/zip",extensionZip());
  }else if(Object.hasOwn(publicFiles,file)){
    // Reader pages retain the original restrictive policy. Only this editor talks to user-chosen models.
    res.setHeader("Content-Security-Policy","default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src data: https:; connect-src 'self' https:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'");
    send(publicFiles[file]+"; charset=utf-8",read(file));
  }else{res.writeHead(404);res.end()}
  return true;
}
module.exports={serveStudio,extensionZip};
