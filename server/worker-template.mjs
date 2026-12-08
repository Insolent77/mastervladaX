/*__SHORT_MODULE__*/
const PAGE = __PAGE__;
const LOGIN = __LOGIN__;
const MASK = atob(JSON.parse(PAGE.match(/<script id="data" type="application\/json">([\s\S]*?)<\/script>/)[1]).cells);
const SLOT = "canvas/v1";
const SIZE = Math.ceil(MASK.length / 8);
const baseHeaders = {'cache-control':'private, no-store','referrer-policy':'same-origin','x-content-type-options':'nosniff','x-frame-options':'DENY'};
function reply(body,status=200,extra={}){return new Response(body,{status,headers:{...baseHeaders,...extra}})}
function json(value,status=200){return reply(JSON.stringify(value),status,{'content-type':'application/json; charset=utf-8'})}
function page(body,status=200){return reply(body,status,{'content-type':'text/html; charset=utf-8'})}
function startState(){return {bits:btoa('\0'.repeat(SIZE)),clients:{},revision:0}}
async function readObject(bucket,key){const obj=await bucket.get(key);return {value:obj?await obj.json():null,etag:obj?.etag}}
async function writeObject(bucket,key,value,etag){
 const onlyIf=etag?new Headers({'if-match':'"'+etag+'"'}):new Headers({'if-none-match':'*'});
 return !!(await bucket.put(key,JSON.stringify(value),{onlyIf}))
}
async function allowAttempt(bucket){
 const now=Date.now();
 for(let n=0;n<6;n++){
  const {value,etag}=await readObject(bucket,'auth/attempts');
  const times=(value||[]).filter(t=>t>now-300000);if(times.length>=15)return false;
  times.push(now);if(await writeObject(bucket,'auth/attempts',times,etag))return true
 }return false
}
async function digest(v){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v))),b=>b.toString(16).padStart(2,'0')).join('')}
async function session(req,env){
 const m=(req.headers.get('cookie')||'').match(/(?:^|;\s*)__Host-vlada=([a-f0-9]{64})(?:;|$)/);if(!m)return false;
 const s=await env.BUCKET.get('session/'+m[1]);if(!s)return false;
 const data=await s.json();return Date.now()<data.until&&data.pin===await digest(env.CANVAS_PIN)
}
async function readLimited(req,limit){
 const reader=req.body?.getReader();if(!reader)return '';
 let count=0,result='';const decoder=new TextDecoder();
 while(true){const {value,done}=await reader.read();if(done)break;count+=value.byteLength;if(count>limit){await reader.cancel();throw new RangeError()}result+=decoder.decode(value,{stream:true})}
 return result+decoder.decode()
}
async function login(req,env){
 if(!await allowAttempt(env.BUCKET))return page(LOGIN.replace('<!--message-->','Слишком много попыток. Попробуйте через пять минут.'),429);
 const submitted=new URLSearchParams(await readLimited(req,512)).get('pin');
 if(submitted!==env.CANVAS_PIN)return page(LOGIN.replace('<!--message-->','Проверьте код и попробуйте ещё раз.'),401);
 const token=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
 const age=60*60*24*60;
 await env.BUCKET.put('session/'+token,JSON.stringify({until:Date.now()+age*1000,pin:await digest(env.CANVAS_PIN)}));
 return reply(null,303,{location:'/', 'set-cookie':'__Host-vlada='+token+'; Path=/; Max-Age='+age+'; Secure; HttpOnly; SameSite=Lax'})
}
async function ipadLink(env){
 const {value}=await readObject(env.BUCKET,SLOT),snap=value||startState();
 if(!env.IPAD_BOX_KEY)return json({error:'not configured'},503);
 const salt=Array.from(crypto.getRandomValues(new Uint8Array(24)),v=>v.toString(16).padStart(2,'0')).join('');
 const mask=new Uint8Array(await crypto.subtle.digest('SHA-512',new TextEncoder().encode('VLADA9.'+salt+'.'+env.CANVAS_PIN)));
 const secret=atob(env.IPAD_BOX_KEY),wrap=btoa(Array.from(secret,(v,i)=>String.fromCharCode(v.charCodeAt(0)^mask[i])).join(''));
 return json({s:salt,w:wrap,b:snap.bits,r:snap.revision,a:Object.fromEntries(Object.entries(snap.clients).filter(([id])=>id.startsWith('9bad0009-')))})
}
async function sync(req,env,legacy=false,packet=null){
 const payload=packet || JSON.parse(await readLimited(req,900000));
 const device=payload.device;let rows=payload.rows;
 if(legacy){
  if(typeof device!=='string'||!device.startsWith('9bad0009-')||!Array.isArray(payload.changes)||payload.changes.length>36624||
     payload.changes.some(v=>!Array.isArray(v)||v.length!==2))return json({error:'format'},400);
  rows=payload.changes.map(([seq,v])=>({seq,ops:[v]}))
 }
 if(typeof device!=='string'||!/^[a-f0-9-]{36}$/.test(device)||!Array.isArray(rows)||rows.length>(legacy?36624:48))return json({error:'format'},400);
 let last=0,count=0;
 for(const row of rows){
  if(!row||!Number.isSafeInteger(row.seq)||row.seq<=last||!Array.isArray(row.ops)||!row.ops.length)return json({error:'sequence'},400);
  last=row.seq;count+=row.ops.length;if(count>105000)return json({error:'limit'},413);
  for(const v of row.ops){const i=Math.abs(v)-1;if(!Number.isInteger(v)||i<0||i>=MASK.length||MASK.charCodeAt(i)===255)return json({error:'cell'},400)}
 }
 for(let retry=0;retry<7;retry++){
  const {value,etag}=await readObject(env.BUCKET,SLOT),state=value||startState();
  const ack=state.clients[device]||0;
  if(!rows.length||last<=ack)return json({bits:state.bits,revision:state.revision,ack});
  const bits=Uint8Array.from(atob(state.bits),c=>c.charCodeAt(0));
  for(const row of rows)if(row.seq>ack)for(const v of row.ops){
    const i=Math.abs(v)-1,b=1<<(i%8);if(v>0)bits[i>>3]|=b;else bits[i>>3]&=~b
  }
  state.bits=btoa(String.fromCharCode(...bits));state.clients[device]=last;state.revision++;
  if(await writeObject(env.BUCKET,SLOT,state,etag))return json({bits:state.bits,ack:last,revision:state.revision})
 }
 return json({error:'busy'},503)
}
export default {async fetch(req,env){
 try{
  if(!env.CANVAS_PIN||!env.BUCKET)return reply('Хранилище временно недоступно.',503);
  const url=new URL(req.url);
  if(req.method==='POST'&&req.headers.get('origin')!==url.origin)return reply('',403);
  if(url.pathname==='/login'&&req.method==='POST')return await login(req,env);
  if(url.pathname==='/'&&req.method==='GET'){
    return page(await session(req,env)?PAGE:LOGIN)
  }
  if(['/api/sync','/api/ipad-pair','/api/ipad-merge','/api/ipad-code'].includes(url.pathname)&&req.method==='POST'){
    if(!await session(req,env))return json({error:'login'},401);
    if(url.pathname==='/api/ipad-pair')return await ipadLink(env);
    if(url.pathname==='/api/ipad-code'){
     const {code,box}=JSON.parse(await readLimited(req,1350000));if(typeof code!=='string'||!/^\d{3}$/.test(code))return json({error:'format'},400);
     const k=ShortProtocol.key(Uint8Array.from(atob(env.IPAD_BOX_KEY),c=>c.charCodeAt(0)));
     if(box===undefined)return json({topic:ShortProtocol.topic(k,code)});
     if(typeof box!=='string'||box.length>1300000)return json({error:'format'},400);
     let patch;
     if(box.startsWith('V9S.')){
      try{patch=ShortProtocol.open(k,code,box)}catch{return json({error:'format'},400)}
     }else{
      const packet=JSON.parse(box);
      if(!packet||packet.code!==code||!packet.patch||typeof packet.patch!=='object')return json({error:'format'},400);
      patch=packet.patch;
     }
     return await sync(req,env,true,patch)
    }
    return await sync(req,env,url.pathname==='/api/ipad-merge')
  }
  return reply('',404)
 }catch(e){if(e instanceof SyntaxError)return json({error:'format'},400);if(e instanceof RangeError)return json({error:'too large'},413);return json({error:'temporarily unavailable'},503)}
}};

