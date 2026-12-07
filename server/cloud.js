const cloudLabel=$('cloudState');
let dbReady,cloudActive=false,again=false,editEpoch=0,writeChain=Promise.resolve(),queueError=false,closeTimer;
function dbCall(mode,fn){
 return dbReady.then(db=>new Promise((resolve,reject)=>{
  const t=db.transaction(['meta','queue'],mode);let value;
  t.oncomplete=()=>resolve(value);t.onerror=t.onabort=()=>reject(t.error||Error('local database'));
  fn(t,v=>value=v)
 }))
}
dbReady=new Promise((resolve,reject)=>{
 const req=indexedDB.open('vlada-castle-cloud-v1',1);
 req.onupgradeneeded=()=>{req.result.createObjectStore('meta');req.result.createObjectStore('queue',{keyPath:'seq',autoIncrement:true})};
 req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)
});
function deviceId(){
 return dbCall('readwrite',(t,done)=>{const s=t.objectStore('meta');const r=s.get('device');r.onsuccess=()=>{const id=r.result||crypto.randomUUID();if(!r.result)s.put(id,'device');done(id)}})
}
function readQueue(){return dbCall('readonly',(t,done)=>{const r=t.objectStore('queue').getAll();r.onsuccess=()=>done(r.result)})}
function dropAck(n){return dbCall('readwrite',t=>{if(n>0)t.objectStore('queue').delete(IDBKeyRange.upperBound(n))})}
function queueCloud(changes){
 if(!changes.length)return;
 editEpoch++;cloudLabel.textContent='Ожидает синхронизации';
 const ops=changes.map(([i,,v])=>(i+1)*(v?1:-1));
 writeChain=writeChain.then(()=>dbCall('readwrite',t=>t.objectStore('queue').add({ops}))).catch(()=>{queueError=true;cloudLabel.textContent='Не удалось записать очередь. Скачайте резервную копию.'});
 writeChain.then(()=>scheduleSync(80))
}
function scheduleSync(delay=0){clearTimeout(closeTimer);closeTimer=setTimeout(syncCloud,delay)}
async function syncCloud(){
 if(queueError)return;
 if(cloudActive){again=true;return}
 cloudActive=true;
 try{
  await writeChain;const device=await deviceId(),pending=await readQueue(),rows=[];let size=0;
  for(const item of pending){if(rows.length>=40||size+item.ops.length>68000)break;rows.push(item);size+=item.ops.length}
  if(rows.length)cloudLabel.textContent='Сохранение на сервере…';
  const reply=await fetch('/api/sync',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'content-type':'application/json'},body:JSON.stringify({device,rows}),signal:AbortSignal.timeout(22000)});
  if(reply.status===401){cloudLabel.textContent='Для синхронизации снова введите код.';$('signinAgain').hidden=false;return}
  if(!reply.ok)throw Error('server');
  const response=await reply.json(),remote=unpack(response.bits);
  await dropAck(response.ack);await writeChain;const stamp=editEpoch,remaining=await readQueue();
  if(transaction||stamp!==editEpoch){again=true;return}
  for(const row of remaining)for(const v of row.ops)remote[Math.abs(v)-1]=v>0?1:0;
  if(remote.some((v,i)=>v!==marks[i])){
   replaceMarks(remote);try{localStorage.setItem(key,pack(remote))}catch{failSave()}
  }
  $('signinAgain').hidden=true;cloudLabel.textContent=remaining.length?'Ожидает синхронизации':'Синхронизировано с сервером';
  if(remaining.length)again=true;
 }catch{cloudLabel.textContent='Нет связи с сервером. Повторим синхронизацию автоматически.'}
 finally{cloudActive=false;if(again){again=false;scheduleSync(450)}}
}
window.addEventListener('online',()=>scheduleSync());
document.addEventListener('visibilitychange',()=>{if(!document.hidden)scheduleSync()});
setInterval(()=>{if(!document.hidden)syncCloud()},10000);
scheduleSync();

