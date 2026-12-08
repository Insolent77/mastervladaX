async function receiveShort(code,env){
 const key=ShortProtocol.key(Uint8Array.from(atob(env.IPAD_BOX_KEY),c=>c.charCodeAt(0)));
 const topic=ShortProtocol.topic(key,code),origin='https://ntfy.sh';
 async function body(url,cap){
  const res=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(16000),headers:{accept:'*/*'}});
  if(!res.ok)throw Error('relay');return readLimited(res,cap)
 }
 const events=(await body(origin+'/'+topic+'/json?poll=1&since=20m',64000)).trim().split('\n').filter(Boolean).map(s=>JSON.parse(s)).filter(e=>e.event==='message'&&e.topic===topic&&e.time>=Date.now()/1000-1200);
 if(!events.length)return {error:'missing'};
 if(events.length!==1)return {error:'collision'};
 const e=events[0];let msg=e.message;
 if(e.attachment){
  const u=new URL(e.attachment.url);
  if(u.origin!==origin||!/^\/file\/[a-zA-Z0-9._-]+$/.test(u.pathname)||u.search||u.hash||u.username||u.password||e.attachment.size>1300000)return {error:'format'};
  msg=await body(u.href,1300000)
 }
 return {patch:ShortProtocol.open(key,code,msg)}
}

