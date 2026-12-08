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



const ipadInfo=$('ipadInfo');
$('ipadTransfer').onclick=()=>{$('copies').open=false;$('ipadDialog').showModal()};
async function ipadPost(endpoint,payload){
 const r=await fetch(endpoint,{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'content-type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(25000)});
 if(!r.ok)throw Error(r.status===401?'Снова войдите в полотно.':r.status===400?'Не удалось прочитать код с iPad.':'Сервер недоступен. Повторите позже.');
 return r.json()
}
async function waitForLocalQueue(){
 finishStroke();await writeChain;if(queueError)throw Error('Сначала сохраните локальные отметки в резервной копии.');
 for(let n=0;n<40;n++){if(!(await readQueue()).length)return;if(!cloudActive)await syncCloud();await new Promise(r=>setTimeout(r,150))}
 throw Error('Дождитесь сообщения о синхронизации, затем попробуйте ещё раз.')
}
let ipadPackage=null;
$('pairIpad').onclick=async()=>{
 $('pairIpad').disabled=true;ipadInfo.textContent='Подготовка…';
 try{
  await waitForLocalQueue();const card=await ipadPost('/api/ipad-pair',{});
  // Omit trailing zero bytes so a new canvas has a short share link.
  card.b=btoa(atob(card.b).replace(/\x00+$/,''));
  ipadPackage='V9P.'+btoa(JSON.stringify(card)).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
  $('pairUrl').value='https://insolent77.github.io/mastervladaX/ipad/#'+ipadPackage;
  $('pairResult').hidden=false;ipadInfo.textContent='Эта ссылка открывает личную копию схемы. Передайте её Владе вместе с обычным кодом доступа.';
 }catch(e){ipadInfo.textContent=e.message}finally{$('pairIpad').disabled=false}
};
$('copyPair').onclick=async()=>{try{await navigator.clipboard.writeText($('pairUrl').value);ipadInfo.textContent='Ссылка скопирована.'}catch{$('pairUrl').select();ipadInfo.textContent='Скопируйте выделенную ссылку.'}};
$('filePair').onclick=()=>{if(!ipadPackage)return;const u=URL.createObjectURL(new Blob([ipadPackage],{type:'text/plain'})),a=document.createElement('a');a.href=u;a.download='vlada-ipad.txt';a.click();setTimeout(()=>URL.revokeObjectURL(u),2000)};
$('mergeIpad').onclick=async()=>{
 $('mergeIpad').disabled=true;
 try{
  const v=$('ipadChanges').value.trim().replace(/\s+/g,'');if(!v.startsWith('V9D.')||v.length>1500000)throw Error('Скопируйте весь код изменений с iPad.');
  let patch;try{patch=JSON.parse(atob(v.slice(4)))}catch{throw Error('Код скопирован не полностью.')}
  await waitForLocalQueue();await ipadPost('/api/ipad-merge',patch);await syncCloud();
  ipadInfo.textContent='Изменения приняты сервером. Для обновления iPad создайте новую личную ссылку.';$('ipadChanges').value='';
 }catch(e){ipadInfo.textContent=e.message}finally{$('mergeIpad').disabled=false}
};


async function getEnvelope(topic){
 if(!/^vh1-[0-9a-f]{48}$/.test(topic))throw Error('Не удалось подготовить передачу.');
 async function readRelay(url,max){
  const res=await fetch(url,{mode:'cors',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(24000)});
  if(!res.ok)throw Error('Сервис передачи временно недоступен. Попробуйте ещё раз.');
  const reader=res.body.getReader(),dec=new TextDecoder();let size=0,text='';
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max){await reader.cancel();throw Error('Слишком большой пакет.')}text+=dec.decode(value,{stream:true})}
  return text+dec.decode()
 }
 const origin='https://ntfy.sh',lines=(await readRelay(origin+'/'+topic+'/json?poll=1&since=20m',64000)).trim();
 const events=lines?lines.split('\n').map(s=>JSON.parse(s)).filter(e=>e.event==='message'&&e.topic===topic):[];
 if(!events.length)throw Error('Код не найден или истёк. Проверьте цифры или получите новый код на iPad.');
 if(events.length!==1)throw Error('Код совпал с другой передачей. Получите новый код на iPad.');
 const e=events[0];if(!e.attachment)return e.message;
 const u=new URL(e.attachment.url);
 if(u.origin!==origin||!/^\/file\/[a-zA-Z0-9._-]+$/.test(u.pathname)||u.search||u.hash||u.username||u.password||e.attachment.size>1300000)throw Error('Некорректное вложение.');
 return readRelay(u.href,1300000)
}
$('getShort').onclick=async()=>{
 const code=$('shortInput').value.trim();if(!/^[0-9]{3}$/.test(code)){ipadInfo.textContent='Введите все три цифры с экрана iPad.';return}
 $('getShort').disabled=true;ipadInfo.textContent='Получаем отметки…';
 try{
  await waitForLocalQueue();
  const lookup=await ipadPost('/api/ipad-code',{code}),box=await getEnvelope(lookup.topic);
  await ipadPost('/api/ipad-code',{code,box});
  await syncCloud();$('shortInput').value='';ipadInfo.textContent='Отметки с iPad приняты сервером.';
 }catch(e){ipadInfo.textContent=e.name==='TimeoutError'?'Нет ответа от сервиса. Попробуйте ещё раз.':e.message}finally{$('getShort').disabled=false}
};
$('shortInput').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();$('getShort').click()}};
