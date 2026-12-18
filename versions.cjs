"use strict";
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");

// The current version lives in shiban_reviews. The ring bounds storage of image-heavy archives.
const keep=5;
const hash=s=>crypto.createHash("sha256").update(s).digest("hex");
function stage(d){
  if(d.stage)return d.stage;
  const last=d.log?.findLast(e=>e.version===d.version);
  return last?(last.action==="approve"?"approved":"editing"):d.version>1?"review":"pending";
}
function overlay(d){
  return [...new Set([...(d.overlay||[]),...d.log.filter(e=>e.version===d.version&&e.action==="edit").map(e=>e.i)])];
}
function info(d){
  return {version:d.version,title:d.title,stage:stage(d),published:d.published||null,restored:d.restored||null};
}
function archive(d){
  return {...info(d),text:d.text,overlay:overlay(d),layout:d.layout||null,photos:d.photos||[]};
}
function publish(d,input,creator,newKey,restore=false){
  return {managedBy:d?(d.managedBy||"root"):creator,key:d?.key||newKey,rev:(d?.rev||0)+1,version:(d?.version||0)+1,
    title:String(input.title).slice(0,100),html:input.html,text:input.text,
    overlay:restore?input.overlay:[],restored:restore?input.version:null,
    photos:Array.isArray(input.photos)&&input.photos.length<=input.text.length&&input.photos.every(p=>typeof p==="string"&&/^[a-f0-9]{64}$/.test(p))?input.photos:[],
    layout:hash(input.html),stage:d?"review":"pending",published:Date.now(),
    log:d?.log||[],liveAI:!!d?.liveAI&&!restore,used:0};
}
function historyStore(pool,dir){
  const local=(id,n)=>path.join(dir,id+"."+(n%keep)+".history");
  async function init(){
    if(pool)await pool.query("CREATE TABLE IF NOT EXISTS shiban_versions (id text NOT NULL REFERENCES shiban_reviews(id) ON DELETE CASCADE,slot int NOT NULL,version int NOT NULL,detail jsonb NOT NULL,html text NOT NULL,PRIMARY KEY(id,slot))");
  }
  async function list(id,d){
    let rows=[];
    if(pool){
      rows=(await pool.query("SELECT detail - 'text' - 'overlay' - 'photos' - 'layout' AS item FROM shiban_versions WHERE id=$1 AND version<$2 ORDER BY version DESC",[id,d.version])).rows.map(r=>r.item);
    }else{
      for(let n=d.version-1;n>0&&n>=d.version-keep;n--){
        const snap=await read(id,n,false);
        if(snap)rows.push(info(snap));
      }
    }
    return [info(d),...rows];
  }
  async function read(id,n,withHtml){
    if(pool){
      const r=(await pool.query("SELECT detail"+(withHtml?",html":"")+" FROM shiban_versions WHERE id=$1 AND version=$2",[id,n])).rows[0];
      return r&&{...r.detail,...(withHtml?{html:r.html}:{})};
    }
    const file=local(id,n);
    if(!fs.existsSync(file))return;
    const snap=JSON.parse(fs.readFileSync(file,"utf8"));
    if(snap.version!==n)return;
    if(!withHtml)delete snap.html;
    return snap;
  }
  function backupLocal(id,d,save){
    save(local(id,d.version),{...archive(d),html:d.html});
  }
  async function replace(id,before,sql,args){
    const client=await pool.connect();
    try{
      await client.query("BEGIN");
      // Protect against a teacher editing between the initial read and publishing.
      const row=await client.query("SELECT 1 FROM shiban_reviews WHERE id=$1 AND serial_no=$2 FOR UPDATE",[id,before.stamp]);
      if(!row.rowCount){await client.query("ROLLBACK");return false}
      await client.query("INSERT INTO shiban_versions (id,slot,version,detail,html) SELECT id,$2::int,$3::int,$4::jsonb,html FROM shiban_reviews WHERE id=$1 ON CONFLICT(id,slot) DO UPDATE SET version=excluded.version,detail=excluded.detail,html=excluded.html",
        [id,before.version%keep,before.version,JSON.stringify(archive(before))]);
      const result=await client.query(sql,args);
      await client.query(result.rowCount===1?"COMMIT":"ROLLBACK");
      return result.rowCount===1;
    }catch(err){await client.query("ROLLBACK").catch(()=>{});throw err}
    finally{client.release()}
  }
  return {init,list,read,backupLocal,replace};
}
module.exports={stage,overlay,info,archive,publish,historyStore,keep};
