const leaderboardKeys=new Set(['id','name','mode','track','seed','distance','timeMs','score','origin']);
const boundedMetric=(v,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=max&&Number.isSafeInteger(Math.round(v));
export default {
 async fetch(request,env){
  const url=new URL(request.url);if(url.pathname==='/legacy'||url.pathname==='/legacy/'||url.pathname==='/legacy/index.html')return new Response(LEGACY_PAGE,{headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-cache'}});if(url.pathname==='/legacy/game.js')return new Response(LEGACY_GAME,{headers:{'content-type':'text/javascript; charset=utf-8','cache-control':'no-cache'}});if(url.pathname==='/road'||url.pathname==='/road/'||url.pathname==='/road/index.html')return new Response(ROAD_PAGE,{headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-cache'}});if(url.pathname==='/road/game.js')return new Response(ROAD_GAME,{headers:{'content-type':'text/javascript; charset=utf-8','cache-control':'no-cache'}});if(url.pathname==='/game.js')return new Response(GAME,{headers:{'content-type':'text/javascript; charset=utf-8','cache-control':'no-cache'}});if(url.pathname==='/api/rooms')return roomApi(request,env);
  if(Object.hasOwn(COURSE_ARTWORK,url.pathname)){
   if(request.method!=='GET'&&request.method!=='HEAD')return new Response('Method not allowed',{status:405,headers:{allow:'GET, HEAD'}});
   const bytes=Uint8Array.from(atob(COURSE_ARTWORK[url.pathname]),char=>char.charCodeAt(0));
   return new Response(request.method==='HEAD'?null:bytes,{headers:{'content-type':'image/webp','content-length':String(bytes.length),'cache-control':'public, max-age=31536000, immutable','x-content-type-options':'nosniff'}});
  }
  if(typeof PBR_HDR_ARTWORK!=='undefined'&&Object.hasOwn(PBR_HDR_ARTWORK,url.pathname)){
   if(request.method!=='GET'&&request.method!=='HEAD')return new Response('Method not allowed',{status:405,headers:{allow:'GET, HEAD'}});
   const bytes=Uint8Array.from(atob(PBR_HDR_ARTWORK[url.pathname]),char=>char.charCodeAt(0));
   return new Response(request.method==='HEAD'?null:bytes,{headers:{'content-type':'image/vnd.radiance','content-length':String(bytes.length),'cache-control':'public, max-age=31536000, immutable','x-content-type-options':'nosniff'}});
  }
  if(Object.hasOwn(IMPACT_AUDIO,url.pathname)){
   if(request.method!=='GET'&&request.method!=='HEAD')return new Response('Method not allowed',{status:405,headers:{allow:'GET, HEAD'}});
   const bytes=Uint8Array.from(atob(IMPACT_AUDIO[url.pathname]),char=>char.charCodeAt(0));
   return new Response(request.method==='HEAD'?null:bytes,{headers:{'content-type':'audio/wav','content-length':String(bytes.length),'cache-control':'public, max-age=31536000, immutable','x-content-type-options':'nosniff'}});
  }
  if(url.pathname==='/api/leaderboard'){
   const reply=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store'}});
   if(request.method!=='GET'&&request.method!=='POST')return reply({error:'不支持此方法'},405);
   if(!env.DB)return reply({error:'排行榜尚未就绪'},503);
   try{
    if(request.method==='GET'){
     const rawMode=url.searchParams.get('mode'),rawTrack=url.searchParams.get('track');
     if(rawMode!==null&&rawMode!=='circuit'&&rawMode!=='endless')return reply({error:'未知榜单模式'},400);
     const mode=rawMode==='endless'?'endless':'circuit';
     if(mode==='circuit'&&rawTrack!==null&&!trackIds.has(rawTrack))return reply({error:'未知赛道'},400);
     if(mode==='endless'&&rawTrack!==null&&rawTrack!=='endless-reborn'&&!trackIds.has(rawTrack))return reply({error:'未知赛道'},400);
     const track=mode==='circuit'?(rawTrack||'coast-reborn'):'endless-reborn';
     const sql=mode==='circuit'?'SELECT name, mode, distance, time_ms AS timeMs, score FROM race_runs WHERE mode=? AND track=? ORDER BY time_ms ASC, created_at ASC LIMIT 20':'SELECT name, mode, distance, time_ms AS timeMs, score FROM race_runs WHERE mode=? AND track=? ORDER BY distance DESC, created_at ASC LIMIT 20';
     const result=await env.DB.prepare(sql).bind(mode,track).all();return reply({runs:Array.isArray(result?.results)?result.results:[]});
    }
    if(Number(request.headers.get('content-length')||0)>4096)return reply({error:'请求过大'},413);
    let raw='';
    if(request.body&&typeof request.body.getReader==='function'){
     const reader=request.body.getReader(),chunks=[];let total=0;
     while(true){
      const {done,value}=await reader.read();if(done)break;
      const bytes=value instanceof Uint8Array?value:new Uint8Array(value);
      total+=bytes.byteLength;
      if(total>4096){try{await reader.cancel()}catch{}return reply({error:'请求过大'},413)}
      chunks.push(bytes);
     }
     const merged=new Uint8Array(total);let off=0;for(const c of chunks){merged.set(c,off);off+=c.byteLength}
     raw=new TextDecoder().decode(merged);
    }else{
     raw=await request.text();if(raw.length>4096||new TextEncoder().encode(raw).length>4096)return reply({error:'请求过大'},413);
    }
    let r;try{r=JSON.parse(raw)}catch{return reply({error:'请求体必须为有效 JSON'},400)}
    if(!r||typeof r!=='object'||Array.isArray(r))return reply({error:'成绩格式无效'},400);
    if(r.roadDriving||r.drivingRevision!==undefined||r.dnf||(r.origin!==undefined&&r.origin!=='player'))return reply({error:'公路记录、自动试驾或未完赛成绩不参与在线榜单'},400);
    if(Object.keys(r).some(k=>!leaderboardKeys.has(k)))return reply({error:'包含不支持的字段'},400);
    if(r.mode!=='circuit'&&r.mode!=='endless')return reply({error:'未知榜单模式'},400);
    const mode=r.mode;
    if(mode==='circuit'&&!trackIds.has(r.track))return reply({error:'未知赛道'},400);
    if(mode==='endless'&&r.track!==undefined&&r.track!=='endless-reborn')return reply({error:'无尽模式赛道无效'},400);
    const track=mode==='circuit'?r.track:'endless-reborn';
    if(r.name!==undefined&&r.name!==null&&typeof r.name!=='string')return reply({error:'昵称格式无效'},400);
    const name=(typeof r.name==='string'?r.name:'').replace(/[\u0000-\u001f\u007f]/g,'').trim().slice(0,16)||'匿名车手';
    if(!boundedMetric(r.distance,10_000_000)||!boundedMetric(r.timeMs,86_400_000)||!boundedMetric(r.score,100_000_000)||!boundedMetric(r.seed,4_294_967_295))return reply({error:'成绩格式无效'},400);
    const distance=Math.round(r.distance),timeMs=Math.round(r.timeMs),score=Math.round(r.score),seed=Math.round(r.seed);
    if(mode==='circuit'&&(timeMs<1||distance<1))return reply({error:'跑圈完赛成绩无效'},400);
    if(r.id!==undefined&&(typeof r.id!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(r.id)))return reply({error:'成绩标识无效'},400);
    const id=r.id??crypto.randomUUID();
    await env.DB.prepare('INSERT OR IGNORE INTO race_runs (id,name,mode,track,seed,distance,time_ms,score,created_at) VALUES (?,?,?,?,?,?,?,?,?)').bind(id,name,mode,track,seed,distance,timeMs,score,Date.now()).run();
    return reply({ok:true});
   }catch(e){return reply({error:'排行榜暂不可用'},503)}
  }
  if(url.pathname==='/'||url.pathname==='/index.html')return new Response(PAGE,{headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-cache'}});
  return new Response('Not found',{status:404});
 }
};
