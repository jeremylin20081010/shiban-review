"use strict";
const crypto=require("node:crypto"),fs=require("node:fs"),path=require("node:path");
const digest=s=>crypto.createHash("sha256").update(s).digest("hex");
const random=()=>crypto.randomBytes(32).toString("base64url");
const equals=(a,b)=>crypto.timingSafeEqual(Buffer.from(digest(a)),Buffer.from(digest(b)));
const validId=id=>typeof id==="string"&&/^[1-9]\d{0,18}$/.test(id);
const validScope=s=>s==="own"||s==="all";
const full={id:"root",scope:"all"};
function canManage(actor,draft){
  return !!(actor&&draft&&(actor.scope==="all"||actor.scope==="own"&&actor.id===draft.managedBy));
}
function cookie(req,name){
  return (req.headers.cookie||"").split(/;\s*/).find(x=>x.startsWith(name+"="))?.slice(name.length+1)||"";
}
const hostCookie="__Host-shiban",flowCookie="__Host-shiban-flow";
const setCookie=(name,value,age)=>name+"="+value+"; Path=/; HttpOnly; Secure; SameSite="+(name===flowCookie?"Lax":"Strict")+"; Max-Age="+age;
const draftStage="COALESCE(body->>'stage', CASE WHEN (body->'log'-> -1->>'version')=body->>'version' THEN CASE WHEN (body->'log'-> -1->>'action')='approve' THEN 'approved' ELSE 'editing' END WHEN (body->>'version')::int>1 THEN 'review' ELSE 'pending' END)";
const assets={"/admin/":["index.html","text/html"],"/admin/admin.css":["admin.css","text/css"],"/admin/admin.js":["admin.js","text/javascript"]};
function createAdmin({pool,base,admin,env,request=fetch}){
  const ownerId=env.SHIBAN_OWNER_ID,client=env.GITHUB_CLIENT_ID,secret=env.GITHUB_CLIENT_SECRET;
  const ready=!!(pool&&base.startsWith("https://")&&validId(ownerId)&&client&&secret);
  const callback=base+"/admin/callback";
  const flows=new Map();
  const one=async(sql,params)=>(await pool.query(sql,params)).rows[0];
  async function init(){
    if(!pool)return;
    await pool.query("CREATE TABLE IF NOT EXISTS shiban_managers (id text PRIMARY KEY, login text NOT NULL, scope text NOT NULL CHECK (scope IN ('own','all')), token_hash text UNIQUE)");
    await pool.query("CREATE TABLE IF NOT EXISTS shiban_sessions (hash text PRIMARY KEY, account text NOT NULL, login text NOT NULL, expires timestamptz NOT NULL, reveal_until timestamptz)");
  }
  // A legacy plugin bearer can manage drafts, never the dashboard or accounts.
  async function actor(pass){
    if(pass&&equals(pass,admin))return full;
    if(!ready||!/^sbm_[a-zA-Z0-9_-]{43}$/.test(pass))return null;
    const row=await one("SELECT id,scope FROM shiban_managers WHERE token_hash=$1 AND id<>$2",[digest(pass),ownerId]);
    return row?{...row,hash:digest(pass)}:null;
  }
  async function session(hash){
    if(!hash)return null;
    const row=await one("SELECT s.account AS id,s.login,m.scope,s.reveal_until>now() AS unlocked FROM shiban_sessions s LEFT JOIN shiban_managers m ON m.id=s.account WHERE s.hash=$1 AND s.expires>now()",[hash]);
    if(!row)return null;
    if(row.id===ownerId)return {id:row.id,login:row.login,owner:true,scope:"all",unlocked:!!row.unlocked};
    if(!validScope(row.scope))return null;
    return {id:row.id,login:row.login,owner:false,scope:row.scope};
  }
  async function github(url,opts={}){
    const r=await request(url,{redirect:"error",signal:AbortSignal.timeout(12000),...opts,
      headers:{Accept:"application/json","User-Agent":"Shiban-Review",...opts.headers}});
    if(!r.ok)throw Error("GitHub");
    return r.json();
  }
  async function identity(code,verifier){
    const response=await github("https://github.com/login/oauth/access_token",{
      method:"POST",body:new URLSearchParams({client_id:client,client_secret:secret,code,redirect_uri:callback,code_verifier:verifier})
    });
    if(!response.access_token)throw Error("OAuth");
    const profile=await github("https://api.github.com/user",{headers:{Authorization:"Bearer "+response.access_token}});
    if(!validId(String(profile.id))||!profile.login)throw Error("GitHub");
    return {id:String(profile.id),login:profile.login};
  }
  function start(res,send,verification){
    for(const [id,flow] of flows)if(flow.expires<=Date.now())flows.delete(id);
    if(flows.size>=512)return send(429,{error:"登录请求较多，请稍后重试。"});
    const binding=random(),state=random(),verifier=random();
    flows.set(state,{binding,verifier,verification,expires:Date.now()+300000});
    res.setHeader("Set-Cookie",setCookie(flowCookie,binding,300));
    const q=new URLSearchParams({client_id:client,redirect_uri:callback,state,scope:"",
      code_challenge:crypto.createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method:"S256",prompt:"select_account"});
    return send(200,{url:"https://github.com/login/oauth/authorize?"+q});
  }
  async function finish(req,res,params,redirect){
    const state=params.get("state"),code=params.get("code"),flow=flows.get(state);
    if(!flow||!code||flow.expires<=Date.now()||!equals(cookie(req,flowCookie),flow.binding))return redirect("/admin/#failed");
    flows.delete(state);
    const clear=setCookie(flowCookie,"",0);
    res.setHeader("Set-Cookie",clear);
    try{
      const {id,login}=await identity(code,flow.verifier);
      if(flow.verification){
        if(id!==ownerId)return redirect("/admin/#failed");
        const ok=await one("UPDATE shiban_sessions SET reveal_until=now()+interval '60 seconds' WHERE hash=$1 AND account=$2 AND expires>now() RETURNING account",[flow.verification,ownerId]);
        return redirect(ok?"/admin/#verified":"/admin/#failed");
      }
      await pool.query("DELETE FROM shiban_sessions WHERE expires<=now()");
      const sid=random();
      const ok=await one("INSERT INTO shiban_sessions(hash,account,login,expires) SELECT $1,$2,$3,now()+interval '8 hours' WHERE $2=$4 OR EXISTS(SELECT 1 FROM shiban_managers WHERE id=$2) RETURNING account",[digest(sid),id,login,ownerId]);
      if(!ok)return redirect("/admin/#denied");
      res.setHeader("Set-Cookie",[clear,setCookie(hostCookie,sid,28800)]);
      return redirect("/admin/");
    }catch{return redirect("/admin/#failed")}
  }
  async function route(req,res,send){
    const [pathname]=req.url.split("?");
    const redirect=location=>{res.writeHead(303,{Location:location});res.end()};
    const fail=(code,error)=>send(code,{error});
    const forbidden=()=>fail(403,"当前账号没有此权限。");
    res.setHeader("Content-Security-Policy","default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'");
    res.setHeader("Cross-Origin-Resource-Policy","same-origin");
    res.setHeader("Cross-Origin-Opener-Policy","same-origin");
    res.setHeader("X-Robots-Tag","noindex, nofollow");
    if(req.method==="GET"){
      if(pathname==="/admin")return redirect("/admin/");
      if(Object.hasOwn(assets,pathname)){
        const [file,type]=assets[pathname];
        return send(200,fs.readFileSync(path.join(__dirname,"admin",file),"utf8"),type);
      }
      if(ready&&pathname==="/admin/callback")return finish(req,res,new URL(req.url,base).searchParams,redirect);
      return fail(404,"地址无效");
    }
    if(req.method!=="POST"||req.headers.origin!==base||req.headers["x-shiban"]!=="dashboard"||
      req.headers["content-type"]!=="application/json"||pathname!=="/admin/api")return forbidden();
    const chunks=[];let size=0;
    for await(const chunk of req){size+=chunk.length;if(size>4096)return fail(413,"请求过大");chunks.push(chunk)}
    let b;
    try{b=JSON.parse(Buffer.concat(chunks));if(!b||typeof b.action!=="string")throw Error()}
    catch{return fail(400,"请检查请求格式。")}
    const ok=data=>send(200,data);
    if(!ready)return b.action==="me"?ok({ready:false}):fail(503,"站点尚未配置 GitHub 登录。");
    const sid=cookie(req,hostCookie),hash=sid?digest(sid):"";
    if(b.action==="login")return start(res,send,null);
    if(b.action==="logout"){
      await pool.query("DELETE FROM shiban_sessions WHERE hash=$1",[hash]);
      res.setHeader("Set-Cookie",[setCookie(hostCookie,"",0),setCookie(flowCookie,"",0)]);
      return ok({});
    }
    const user=await session(hash);
    if(b.action==="me")return ok({ready:true,user:user||null});
    if(!user)return fail(401,"登录已失效，请重新登录。");
    if(b.action==="drafts"){
      const after=typeof b.after==="string"?b.after:"";
      const {rows}=await pool.query("SELECT id,body->>'title' AS title,body->>'version' AS version,(body->>'rev')::int AS rev,body->>'managedBy' AS author,"+draftStage+" AS stage FROM shiban_reviews WHERE id>$1 AND ($2='all' OR body->>'managedBy'=$3) ORDER BY id LIMIT 51",[after,user.scope,user.id]);
      return ok({items:rows.slice(0,50),more:rows.length>50});
    }
    if(b.action==="link"||b.action==="rotate"){
      if(!/^[a-f0-9]{32}$/.test(b.id)||!Number.isInteger(b.rev))return forbidden();
      const args=[b.id,user.scope,user.id,b.rev];
      const where=" WHERE id=$1 AND ($2='all' OR body->>'managedBy'=$3) AND (body->>'rev')::int=$4";
      let row;
      if(b.action==="link")row=await one("SELECT body->>'key' AS key FROM shiban_reviews"+where,args);
      else row=await one("UPDATE shiban_reviews SET serial_no=serial_no+1,body=body||jsonb_build_object('key',$5::text,'liveAI',false,'rev',$4::int+1)"+where+" RETURNING id",[...args,crypto.randomBytes(24).toString("hex")]);
      if(!row)return fail(409,"稿件已更新或不可用，请刷新。");
      return ok(b.action==="link"?{link:base+"/#"+b.id+"."+row.key}:{});
    }
    if(b.action==="token"&&!user.owner){
      const value="sbm_"+random();
      const row=await one("UPDATE shiban_managers SET token_hash=$1 WHERE id=$2 AND id<>$3 RETURNING id",[digest(value),user.id,ownerId]);
      return row?ok({value}):forbidden();
    }
    if(!user.owner)return forbidden();
    if(b.action==="finalize"||b.action==="unlock"){
      if(!/^[a-f0-9]{32}$/.test(b.id)||!Number.isInteger(b.rev))return forbidden();
      const lock=b.action==="finalize";
      const row=await one("UPDATE shiban_reviews SET serial_no=serial_no+1,body=body||jsonb_build_object('stage',$3::text,'rev',$2::int+1,'liveAI',false) WHERE id=$1 AND (body->>'rev')::int=$2 AND "+draftStage+"=$4 RETURNING id",
        [b.id,b.rev,lock?"final":"approved",lock?"approved":"final"]);
      return row?ok({}):fail(409,"稿件发生变化，或该版本还未通过审核。请刷新。");
    }
    if(b.action==="verify")return start(res,send,hash);
    if(b.action==="reveal"){
      const row=await one("UPDATE shiban_sessions SET reveal_until=NULL WHERE hash=$1 AND account=$2 AND expires>now() AND reveal_until>now() RETURNING account",[hash,ownerId]);
      return row?ok({value:admin}):fail(403,"请重新用 GitHub 确认身份。");
    }
    if(b.action==="members"){
      const {rows}=await pool.query("SELECT id,login,scope FROM shiban_managers WHERE id<>$1 ORDER BY lower(login)",[ownerId]);
      return ok({items:rows});
    }
    if(b.action==="lookup"){
      if(typeof b.login!=="string"||!/^[a-z0-9][a-z0-9-]{0,38}$/i.test(b.login))return fail(400,"请输入 GitHub 用户名。");
      try{
        const profile=await github("https://api.github.com/users/"+b.login);
        const id=String(profile.id);
        if(!validId(id)||profile.type!=="User"||id===ownerId)return fail(400,"请选择其他 GitHub 个人账号。");
        return ok({id,login:profile.login});
      }catch{return fail(400,"查不到此账号，或 GitHub 暂时不可用。")}
    }
    if(!validId(b.id)||b.id===ownerId)return forbidden();
    if(b.action==="grant"&&validScope(b.scope)){
      if(typeof b.login!=="string"||!/^[a-z0-9][a-z0-9-]{0,38}$/i.test(b.login))return forbidden();
      const profile=await github("https://api.github.com/users/"+b.login);
      if(String(profile.id)!==b.id||profile.type!=="User")return fail(409,"账号信息变更，请重新查询。");
      await pool.query("INSERT INTO shiban_managers(id,login,scope) VALUES($1,$2,$3) ON CONFLICT(id) DO UPDATE SET login=excluded.login,scope=excluded.scope",[b.id,profile.login,b.scope]);
      return ok({});
    }
    if(b.action==="scope"&&validScope(b.scope)){
      const row=await one("UPDATE shiban_managers SET scope=$1 WHERE id=$2 RETURNING id",[b.scope,b.id]);
      return row?ok({}):fail(409,"账号已变更，请刷新。");
    }
    if(b.action==="revoke"){
      await pool.query("WITH removed AS (DELETE FROM shiban_managers WHERE id=$1) DELETE FROM shiban_sessions WHERE account=$1",[b.id]);
      return ok({});
    }
    return forbidden();
  }
  return {init,actor,route};
}
module.exports={createAdmin,canManage};
