"use strict";
// Read public lists in place. Only Chrome follows article links.
const WxHistory=(()=>{
  const binding=v=>typeof v==="string"&&/^[A-F0-9]{64}$/.test(v);
  const valid=(s,n)=>typeof s==="string"&&s.trim()&&s.length<=n&&!/[\u0000-\u001f\u007f]/u.test(s);
  const invalid=()=>{throw Error("WX-43 · 主页或文章与选择不符，已停止。")};
  function create(job,selection="",catalog=true){
    const names=[...new Set(Array.isArray(selection)?selection:[selection])];
    if(!names.length||names.some(name=>name!==""&&!valid(name,128)))invalid();
    const accounts=names.map(name=>{
      const report={name,source:"微信主页与索引",pages:0,cards:0,coverage:"待检查",gaps:[],listed:0,oldest:"",newest:"",skipped:0,
        resolved:0,missing:0,status:"待检查"};
      job.history.push(report);
      return {name,scope:"",report,links:new Set(),known:new Set(),biz:"",visible:new Map(),cursors:new Set(),tried:new Map(),extra:[]};
    });
    job.queue.notes.push("按公开列表和可用索引核对。未展开、失效或未收录的图文可能缺失。");
    job.timeline={accounts,catalog,auto:true,next:0,consecutive:0};
  }
  function snapshot(t,page,W){
    if(!valid(page?.account,128)||(t.name&&page.account!==t.name))invalid();
    const rows=[];
    if(page.code==="history_open"){
      const url=W.link(page.url);
      if(!url||!valid(page.title,512)||t.scope)invalid();
      rows.push({url,title:page.title,date:""});
    }else{
      if(page.code!=="history_page"||!binding(page.scope)||(t.scope&&t.scope!==page.scope)||
        !Array.isArray(page.cards)||page.cards.length>3600||typeof page.end!=="boolean")invalid();
      const keys=new Set();
      for(const row of page.cards){
        if(!binding(row?.key)||keys.has(row.key)||!valid(row.title,512)||!row.date||row.date!==W.day(row.date))invalid();
        keys.add(row.key);
        const url=W.link(row.url);
        if(row.url&&!url)invalid();
        rows.push({title:row.title,date:row.date,url});
      }
      t.scope=page.scope;
      t.report.skipped=Math.max(t.report.skipped,Number.isSafeInteger(page.skipped)?page.skipped:0);
    }
    t.name=t.report.name=page.account;
    return rows;
  }
  async function sources(I,W,t,online,signal,notes){
    if(!I)return [];
    let all;
    try{all=await I.all()}catch{notes.push("本机索引暂不可读。");return []}
    const candidates=all.filter(a=>W.normalize(a.name)===W.normalize(t.name));
    const rows=[];
    for(const a of candidates){
      signal.throwIfAborted();
      let list=a.seeds||[];
      if(online&&a.feed){
        try{
          const result=await I.refresh(a,signal);
          list=result.rows;
          if(result.note)notes.push(a.name+" · "+result.note);
        }catch(e){
          if(signal.aborted||e.pause)throw e;
          notes.push(a.name+" · 订阅不可用，保留本机已有链接。");
        }
      }
      for(const row of list){
        const url=W.link(row.url);
        if(url&&valid(row.title,512))rows.push({url,title:row.title,date:W.day(row.date)});
      }
    }
    return rows;
  }
  function enqueue(job,t,visible,index,W){
    const {queue:q}=job,period=q.summary().period,r=t.report;
    const key=x=>x.date+"|"+W.normalize(x.title);
    const urls=new Map(),matched=new Set();
    let biz=t.biz;
    for(const x of visible.filter(x=>x.url)){
      const id=new URL(x.url).searchParams.get("__biz");
      if(id&&biz&&id!==biz)invalid();
      if(id)biz=id;
      urls.set(key(x),W.identity(x.url));
    }
    t.biz=biz;
    const picks=visible.filter(x=>x.url);
    const conflicts=new Set();
    for(const x of index){
      const id=new URL(x.url).searchParams.get("__biz");
      if(id&&biz&&id!==biz)continue;
      const k=key(x);
      if(urls.has(k)&&urls.get(k)!==W.identity(x.url)){conflicts.add(k);continue}
      urls.set(k,W.identity(x.url));
    }
    const direct=new Set(picks.map(key));
    for(const x of index){
      const k=key(x);
      if(!direct.has(k)&&!conflicts.has(k)&&urls.get(k)===W.identity(x.url))picks.push(x);
    }
    if(conflicts.size&&!t.warnedConflict){
      t.warnedConflict=true;
      q.notes.push(t.name+" · 同日同题出现不同链接，未自动采用有歧义的索引。");
    }
    for(const x of [...visible,...picks]){
      t.known.add(key(x));
      if(x.date&&(!r.oldest||x.date<r.oldest))r.oldest=x.date;
      if(x.date>r.newest)r.newest=x.date;
    }
    r.listed=t.known.size;
    for(const row of picks){
      if(row.date&&!W.within(row.date,period))continue;
      matched.add(key(row));
      const id=W.identity(row.url);
      if(t.links.has(id))continue;
      t.links.add(id);
      q.add({...row,fromHistory:true},t.name);
    }
    r.resolved=t.links.size;
    r.missing=visible.filter(x=>W.within(x.date,period)&&!matched.has(key(x))).length;
    t.matched=matched;
  }
  async function supplement(lookup,name,W,signal,notes){
    const found=new Map();
    for(let page=1;page<=3;page++){
      signal.throwIfAborted();
      let data;
      try{data=await lookup(name,page,signal)}catch(e){
        signal.throwIfAborted();if(e.pause)throw e;
        notes.push("公开搜索受限或没有返回结果，仍保留其他来源。");break;
      }
      const count=found.size;
      for(const row of data.rows||[]){
        if(W.normalize(row.account)!==W.normalize(name)||!valid(row.title,512))continue;
        const url=W.resultLink(row.url);
        if(!url)continue;
        const date=W.day(row.date);
        const id=date+"|"+W.normalize(row.title);
        if(!found.has(id))found.set(id,{title:row.title,date,url});
      }
      if(!data.more||count===found.size)break;
    }
    notes.push(name+" · 公开搜索找到 "+found.size+" 篇同名账号候选，仅覆盖返回的结果。");
    return [...found.values()];
  }
  const rowKey=(x,W)=>x.date+"|"+W.normalize(x.title);
  function remember(t,page,W){
    const rows=snapshot(t,page,W);
    for(const x of rows){
      const k=rowKey(x,W),prev=t.visible.get(k);
      if(prev?.url&&x.url&&W.identity(prev.url)!==W.identity(x.url))invalid();
      if(!prev||x.url)t.visible.set(k,x);
      const r=t.report;
      if(x.date&&(!r.listOldest||x.date<r.listOldest))r.listOldest=x.date;
      if(x.date&&(!r.listNewest||x.date>r.listNewest))r.listNewest=x.date;
    }
    if(page.code==="history_page"){
      if(page.paging===1&&!binding(page.cursor))invalid();
      t.cursors.add(page.cursor||"snapshot");
      t.report.pages=t.cursors.size;
      t.report.cards=t.visible.size;
    }
    return rows;
  }
  // Never navigate away from a profile. The host checks the profile identity
  // and list cursor again immediately before moving its scroll position.
  async function delay(signal,wait,kind,ms){
    signal.throwIfAborted();
    if(wait)await wait(kind);
    else await new Promise(resolve=>{
      const finish=()=>{clearTimeout(id);signal.removeEventListener("abort",finish);resolve()};
      const id=setTimeout(finish,ms);
      signal.addEventListener("abort",finish,{once:true});
    });
    signal.throwIfAborted();
  }
  async function scan(t,h,period,{W,call,signal,update,wait},notes,readPage){
    const r=t.report;
    const finish=(coverage,reason="")=>{
      r.coverage=coverage;
      r.stopReason=reason;
      t.scanned=!reason;
    };
    let page;
    try{page=await call({account:t.name,scope:t.scope},signal)}
    catch(e){
      signal.throwIfAborted();
      if(!t.name||t.scope||!["history_page_missing","history_cards","busy","closed","multiple"].includes(e.code))throw e;
      notes.push(t.name+" · 未能定位对应的后台主页，仅匹配索引。");
      return finish("仅索引");
    }
    signal.throwIfAborted();
    let rows=remember(t,page,W);
    if(page.code==="history_open")return finish("单篇与索引");
    if(!h.auto)return finish("仅已加载列表");
    if(page.paging!==1){
      notes.push("当前助手只支持读取已加载的文章。请单独更新 Windows 助手后再试。");
      return finish("旧版助手，仅已加载列表");
    }
    let unchanged=0,retries=0;
    // A virtual list can bounce between slices while re-entering the load
    // zone. Changing cursors alone is not proof of forward progress.
    const visited=new Set();let repeated=0;
    r.stopReason="";
    r.scrollRetries=r.scrollRetries||0;
    for(let step=0;step<400;step++){
      signal.throwIfAborted();
      // Do not stop on the first occurrence of the starting day. The next
      // screen can contain other posts from the same day.
      if(page.end&&(t.atTop||!page.needTop))return finish("已看到列表末尾");
      if(t.atTop&&rows.length&&rows.at(-1).date<period.start&&
        rows.every((x,i)=>!i||x.date<=rows[i-1].date))return finish("已翻过开始日");
      const direction=t.atTop?"older":"top",cursor=page.cursor;
      update("后台翻页 · "+t.name+" · 已识别 "+r.cards+" 篇"+(rows.length?" · 当前至 "+rows.at(-1).date:""));
      let stall="";
      const count=t.visible.size;
      try{page=await call({account:t.name,scope:t.scope,direction,cursor},signal)}
      catch(e){
        signal.throwIfAborted();
        if(e.code==="history_stalled")stall="legacy";
        else if(["history_scroll","history_limit"].includes(e.code))return finish("列表未读完",e.message);
        else throw e;
      }
      signal.throwIfAborted();
      if(!stall){
        if(page?.paging!==1||page.code!=="history_page")invalid();
        rows=remember(t,page,W);
        if(["bottom","top","stationary"].includes(page.stall))stall=page.stall;
        if(!stall&&direction==="top"){
          t.atTop=!page.seekingTop&&(page.moved===true||cursor===page.cursor);
          if(t.atTop)retries=0;
        }else if(!stall&&!page.end&&page.cursor===cursor){
          if(!page.moved||++unchanged>=50)stall="stationary";
        }else unchanged=0;
      }
      if(t.visible.size>count){retries=0;repeated=0;visited.clear()}
      if(!stall&&direction==="older"&&!page.end&&page.cursor!==cursor){
        if(visited.has(page.cursor)&&++repeated>=3)stall="cycle";
        visited.add(page.cursor);
      }
      if(!stall){
        // Checkpoint the current set before the next scroll can replace the
        // virtualized rows. Never depend on opening/returning inside WeChat.
        if(t.atTop&&(direction==="top"||page.cursor!==cursor||rows.some(x=>x.url&&!t.links.has(W.identity(x.url)))))
          await readPage();
        continue;
      }
      const detail={cycle:"列表重复显示同一批文章，未加载更早内容",bottom:"已滚到列表底部，微信未追加文章",stationary:"列表位置没有继续前移",top:"微信列表未能回到顶部",
        legacy:"旧助手未读到下一批，请更新 Windows 助手"}[stall];
      if(retries>=1)return finish("列表未读完","WX-53 · "+detail+"。已保留 "+r.cards+" 篇的列表，可继续翻页。");
      retries++;r.scrollRetries++;
      visited.clear();repeated=0;
      update("列表暂未更新，正在复查「"+t.name+"」并重试翻页…");
      await delay(signal,wait,"paging",1800);
      page=await call({account:t.name,scope:t.scope},signal);
      signal.throwIfAborted();
      if(page?.paging!==1||page.code!=="history_page")invalid();
      rows=remember(t,page,W);
      if(t.visible.size>count)retries=0;
      unchanged=0;
    }
    return finish("列表未读完","已到单轮滚动上限，点继续可从当前列表接着查。");
  }
  function addSeeds(job,t,links,W){
    const existing=new Set(job.queue.results.map(a=>W.identity(a.source.url)));
    let n=0;
    for(const raw of links){
      const url=W.link(raw);
      if(!url||existing.has(W.identity(url)))continue;
      const id=new URL(url).searchParams.get("__biz");
      if(t.biz&&id&&t.biz!==id)continue;
      const count=job.queue.todo.length;
      job.queue.add({url,seed:true,fromHistory:true},t.name);
      if(job.queue.todo.length>count)n++;
    }
    return n;
  }
  async function direct(job,t,{W,signal,drain}){
    signal.throwIfAborted();
    const rows=[...t.visible.values()];
    enqueue(job,t,rows,[],W);
    if(!t.seeded&&job.timeline.accounts.length===1&&t.name){
      t.seeded=true;
      addSeeds(job,t,job.timeline.seeds||[],W);
    }
    if(job.queue.todo.length)await drain();
    reconcile(t,job.queue,W);
  }
  // Links inside a verified WeChat article are only hints. Resolve a URL
  // against a single dated profile row, never crawl a site's arbitrary links.
  async function related(job,t,options){
    const {W,signal,drain,I,update}=options,q=job.queue;
    const extract=options.articleLinks||(typeof WxArchive!=="undefined"&&WxArchive.articleLinks);
    const r=t.report;
    if(!r.missing||!t.scope)return;
    t.refs??=new Map();
    // A later page can expose a title referenced by an earlier article.
    // Parse each original only once, including across pauses and resumes.
    t.inspected??=new WeakSet();
    const rows=[...t.visible.values()],titles=new Map();
    for(const x of rows){
      const name=W.normalize(x.title);
      titles.set(name,titles.has(name)?null:x);
    }
    function addRefs(links){
      for(const ref of links){
        const name=W.normalize(ref.title),url=W.link(ref.url);
        if(!url||!name)continue;
        const id=new URL(url).searchParams.get("__biz");
        if(t.biz&&id&&t.biz!==id)continue;
        if(!t.refs.has(name))t.refs.set(name,new Map());
        t.refs.get(name).set(W.identity(url),url);
      }
    }
    if(I?.related&&!t.savedRefs){
      try{t.savedRefs=await I.related(t.name,signal)}
      catch{signal.throwIfAborted();t.savedRefs=[];q.notes.push("本机往期链接暂不可用。")}
    }
    addRefs(job.timeline.publicHints||[]);
    addRefs(t.savedRefs||[]);
    const period=q.summary().period;
    while(r.missing){
      signal.throwIfAborted();
      const saved=new Set();
      for(const a of q.results){
        if(W.normalize(a.source.account)!==W.normalize(t.name))continue;
        saved.add(rowKey({title:a.title,date:a.source.date},W));
        if(!extract||!a.original?.html||t.inspected.has(a))continue;
        t.inspected.add(a);
        try{addRefs(extract(a.original.html))}catch{q.notes.push("一篇微信原文未能提取往期链接。")}
      }
      let added=0;
      for(const x of rows){
        const k=rowKey(x,W),name=W.normalize(x.title);
        if(x.url||!W.within(x.date,period)||!titles.get(name)||saved.has(k)||t.matched?.has(k))continue;
        const refs=t.refs.get(name);
        if(refs?.size!==1)continue;
        const url=[...refs.values()][0];
        const id=new URL(url).searchParams.get("__biz");
        if((t.biz&&id&&t.biz!==id)||t.links.has(W.identity(url)))continue;
        t.extra.push({...x,url,via:"related"});
        added++;
      }
      if(!added)break;
      update("从微信原文中匹配到 "+added+" 条往期链接，正在核对署名和日期…");
      enqueue(job,t,rows,(t.index||[]).concat(t.extra),W);
      if(!q.todo.length)break;
      await drain();
      reconcile(t,q,W);
    }
  }
  function titleHits(t,x,data,W){
    const hits=new Map(),target=W.normalize(x.title);
    let unusable=false;
    for(const row of [...(data.rows||[]),...(data.unlinked||[])]){
      if(W.normalize(row.account)!==W.normalize(t.name)||!valid(row.title,512))continue;
      const label=W.normalize(row.title),prefix=label.replace(/\.{3,}$/,"");
      // Search sometimes truncates a long headline. This can nominate a
      // candidate only. inspect() still requires the complete original title.
      if(label!==target&&!(prefix.length>=10&&prefix!==label&&target.startsWith(prefix)))continue;
      const knownDate=W.day(row.date);
      if(knownDate&&knownDate!==x.date)continue;
      const url=W.resultLink(row.url);
      if(!url){unusable=true;continue}
      const id=new URL(url).searchParams.get("__biz");
      if(t.biz&&id&&t.biz!==id)continue;
      hits.set(W.identity(url),url);
    }
    return {hits,unusable};
  }
  async function byTitle(t,rows,job,options){
    const {W,signal,lookup,update,wait,drain}=options;
    const q=job.queue,period=q.summary().period;
    const found=new Set(t.index.map(x=>rowKey(x,W)));
    for(const a of q.results){
      if(W.normalize(a.source.account)===W.normalize(t.name))
        found.add(rowKey({title:a.title,date:a.source.date},W));
    }
    let failures=0;
    for(const x of rows){
      signal.throwIfAborted();
      const k=rowKey(x,W);
      if(x.url||!W.within(x.date,period)||found.has(k)||t.tried.has(k)||t.matched?.has(k))continue;
      const terms=[t.name+" "+x.title];
      if(W.normalize(x.title).length>=10)terms.push(x.title);
      let hits=new Map(),unusable=false,failed=false;
      for(let i=t.pendingTitle===k?1:0;i<terms.length;i++){
        t.pendingTitle=i?k:null;
        update((i?"正在单独检索完整标题":"正在按账号和标题补查")+" · "+x.title.slice(0,48));
        await delay(signal,wait,"title",1500);
        let data;
        try{data=await lookup(terms[i],1,signal)}
        catch(e){
          signal.throwIfAborted();
          if(e.pause)throw e;
          failed=true;break;
        }
        signal.throwIfAborted();
        const result=titleHits(t,x,data,W);
        hits=result.hits;unusable=unusable||result.unusable;
        if(hits.size)break;
      }
      t.pendingTitle=null;
      if(failed){
        t.tried.set(k,"公开搜索未返回可读页面");
        if(++failures>=2)return "连续两篇未能查询，已停止补查。可稍后重试。";
        continue;
      }
      failures=0;
      if(hits.size!==1){
        t.tried.set(k,hits.size?"同日同题出现多条链接":unusable?"搜到标题但没有可用原文链接":"公开搜索没有匹配的原文链接");
        continue;
      }
      t.tried.set(k,"已定位");
      const url=[...hits.values()][0];
      t.extra.push({...x,url});
      // Read temporary search URLs before sending the next query.
      enqueue(job,t,rows,t.index.concat(t.extra),W);
      if(q.todo.length)await drain();
      reconcile(t,q,W);
      await related(job,t,options);
    }
  }
  // Report what was actually saved, separately from discovery and routing.
  // Only public title, day and reason are exported for a missing row.
  function reconcile(t,q,W){
    const r=t.report,period=q.summary().period,found=new Map();
    for(const a of q.results){
      if(W.normalize(a.source.account)===W.normalize(t.name))
        found.set(rowKey({date:a.source.date,title:a.title},W),a);
    }
    const gaps=[];
    let saved=0,missing=0;
    for(const x of t.visible.values()){
      if(!W.within(x.date,period))continue;
      const k=rowKey(x,W),article=found.get(k);
      if(article)saved++;
      else if(!t.matched?.has(k))missing++;
      const reason=!article?(t.matched?.has(k)?"未成功归档":t.tried.get(k)||"缺少唯一原文链接"):
        !article.original?.html?"缺原文 HTML":!article.layout?.capture?.tree?"缺可编辑组件模板":
        article.original.images?.some(i=>!i.dataUrl)?"部分图片仅保留链接":"";
      if(reason)gaps.push({title:x.title,date:x.date,reason});
    }
    r.direct=[...t.visible.values()].filter(x=>x.url&&(!x.date||W.within(x.date,period))).length;
    r.related=t.extra.filter(x=>x.via==="related"&&found.has(rowKey(x,W))).length;
    r.inRange=[...t.visible.values()].filter(x=>W.within(x.date,period)).length;
    r.lookedUp=t.tried.size;
    r.archived=saved;
    r.missing=missing;
    r.gaps=gaps;
  }
  // Resolve an existing list without requesting any new native operations,
  // including when its original window is unavailable or the scan is done.
  async function fill(job,options){
    const {W,signal,lookup,drain}=options;
    const q=job.queue,h=job.timeline;
    if(options.wechatOnly||job.filling==="wechat"){
      signal.throwIfAborted();
      const t=h.accounts[0];
      if(job.filling!=="wechat"){
        if(h.accounts.length!==1||!t?.name||!t.visible.size||job.filling||q.todo.length||job.pages.length)
          throw Error("请先完成当前任务，再给单个公众号补充微信链接。");
        if(!addSeeds(job,t,options.seeds||[],W))throw Error("未发现可用的新链接，请核对公众号或已读列表。");
      }
      job.filling="wechat";
      try{
        await drain();
        reconcile(t,q,W);
        await related(job,t,options);
      }finally{
        if(!q.todo.length)job.filling=false;
        reconcile(t,q,W);
      }
      return;
    }
    if(!lookup)throw Error("请先允许拾版访问搜狗微信。");
    const resume=job.filling;
    job.filling=true;
    try{
      if(q.todo.length)await drain();
      for(const t of h.accounts){
        signal.throwIfAborted();
        if(!t.report.missing||!t.visible.size)continue;
        t.index=t.index||[];
        if(!resume){t.tried.clear();t.pendingTitle=null}
        const rows=[...t.visible.values()];
        enqueue(job,t,rows,t.index.concat(t.extra),W);
        if(q.todo.length)await drain();
        reconcile(t,q,W);
        await related(job,t,options);
        const warning=await byTitle(t,rows,job,options);
        if(warning){q.notes.push(warning);break}
      }
      job.filling=false;
    }finally{
      for(const t of h.accounts)reconcile(t,q,W);
    }
  }
  async function run(job,options){
    const {W,I,signal,update,drain,online=false,lookup}=options;
    const h=job.timeline,q=job.queue;
    const useFeeds=!!(h.catalog&&online&&I);
    job.done=false;
    try{
      if(q.todo.length||job.pages.length)await drain();
      if(I&&h.catalog&&!online&&!h.warned){
        h.warned=true;q.notes.push("未获公开订阅权限，本次只使用微信已提供的链接和本机索引。");
      }
      while(h.next<h.accounts.length){
        signal.throwIfAborted();
        const t=h.accounts[h.next],r=t.report;
        r.status="后台检查中";
        update("正在核对"+(t.name?"「"+t.name+"」":"当前公开页面")+"…");
        const readPage=()=>direct(job,t,options);
        if(!t.scanned)await scan(t,h,q.summary().period,options,q.notes,readPage);
        await readPage();
        const visible=[...t.visible.values()];
        await related(job,t,options);
        const needMore=()=>!!(r.missing||r.skipped||!["已翻过开始日","已看到列表末尾"].includes(r.coverage));
        if(needMore()&&useFeeds&&!h.updated){
          update("正在更新公开目录，关键词只在本机匹配…");
          try{
            const missed=await I.update(signal);
            if(missed.length)q.notes.push(missed.join("、")+" 目录未更新，使用本机记录。");
          }catch(e){if(signal.aborted)throw e;q.notes.push("目录更新失败，将使用已有索引。")}
          h.updated=true;
        }
        if(!t.index||(!t.usedFeeds&&useFeeds&&needMore())){
          t.usedFeeds=useFeeds&&needMore();
          t.index=await sources(I,W,t,t.usedFeeds,signal,q.notes);
        }
        enqueue(job,t,visible,t.index.concat(t.extra),W);
        if(q.todo.length)await drain();
        reconcile(t,q,W);
        await related(job,t,options);
        if(needMore()&&h.web&&lookup&&!t.webDone){
          update("正在从搜狗微信补充「"+t.name+"」的公开文章…");
          const extra=await supplement(lookup,t.name,W,signal,q.notes);
          const existing=new Set(t.index.concat(visible.filter(x=>x.url)).map(x=>rowKey(x,W)));
          for(const x of extra)if(!existing.has(rowKey(x,W)))t.index.push(x);
          t.webDone=true;
        }
        if((h.web||h.titles)&&!lookup&&!t.noSearch){
          t.noSearch=true;q.notes.push("未授权公开搜索，仍使用其他来源。");
        }
        signal.throwIfAborted();
        enqueue(job,t,visible,t.index.concat(t.extra),W);
        if(q.todo.length)await drain();
        reconcile(t,q,W);
        if(h.titles&&lookup&&r.missing){
          await related(job,t,options);
          const warning=await byTitle(t,visible,job,options);
          if(warning)q.notes.push(warning);
        }
        signal.throwIfAborted();
        r.status=r.coverage;
        if(t.scanned)h.next++;
        if(q.todo.length)await drain();
        reconcile(t,q,W);
        if(!t.scanned){
          r.status="已暂停";
          update(r.stopReason);
          return;
        }
      }
      job.done=true;
      update("已处理可用文章");
    }catch(e){
      const r=h.accounts[h.next]?.report;
      if(r)r.status=signal.aborted?"已暂停":"未完成";
      job.done=false;throw e;
    }finally{
      for(const t of h.accounts)reconcile(t,q,W);
    }
  }
  return {create,run,fill};
})();
if(typeof module!=="undefined")module.exports=WxHistory;
