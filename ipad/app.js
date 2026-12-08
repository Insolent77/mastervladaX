(function () {
'use strict';
var N=216, length=N*N, prefix='vlada.ipad9.v1.', $=function(id){return document.getElementById(id);};
var transferKey,shortBusy=false,lastShort=null;
var card, incoming, cachedCard, state, chart, colors, marks, completed, box, storageOK=true, history=[],activeColor=-1;
var canvas=$('canvas'), ctx=canvas.getContext('2d'), mini=document.createElement('canvas'), mc=mini.getContext('2d');
var width=1,height=1,zoom=1,minimum=1,cx=108,cy=108,quarter=-1,picker=false,dragMode=false,gesture=null,frame=0,dirty=true,last=null;
mini.width=mini.height=N;
function read(k){try{return localStorage.getItem(prefix+k);}catch(e){storageOK=false;return null;}}
function write(k,v){try{localStorage.setItem(prefix+k,v);return true;}catch(e){storageOK=false;return false;}}
function bytes(str){var a=new Uint8Array(str.length),i;for(i=0;i<a.length;i++)a[i]=str.charCodeAt(i);return a;}
function binary(a){var parts=[],i;for(i=0;i<a.length;i+=4096)parts.push(String.fromCharCode.apply(null,a.subarray(i,i+4096)));return parts.join('');}
function parseCard(s){
 s=(s||'').replace(/^.*#V9P\./,'V9P.').replace(/^\s+|\s+$/g,'');
 if(s.slice(0,4)!=='V9P.'||s.length>150000)throw Error('Нужна личная ссылка или файл для iPad.');
 var v=JSON.parse(atob(s.slice(4).replace(/-/g,'+').replace(/_/g,'/')));
 if(!/^[a-f0-9]{48}$/.test(v.s)||atob(v.w).length!==32||atob(v.b).length>Math.ceil(length/8)||typeof v.r!=='number'||v.r<0||!v.a||typeof v.a!=='object')throw Error('Не удалось прочитать личную ссылку.');
 return v;
}
function setCard(v){incoming=v;$('form').hidden=false;$('guide').textContent='Введите код полотна. Отметки сохраняются на этом iPad. Для переноса на другое устройство используйте кнопку «Перенос отметок».';}
function showError(e){$('msg').textContent=e.message||String(e);}
try{cachedCard=JSON.parse(read('card')||'null');if(cachedCard)setCard(cachedCard);if(location.hash.length>1)setCard(parseCard(location.hash.slice(1)));}catch(e){showError(e);}
window.addEventListener('hashchange',function(){if(location.hash)location.reload();});
$('pairFile').onchange=function(){var f=this.files[0];if(!f)return;if(f.size>150000){showError(Error('Файл слишком большой.'));return;}var r=new FileReader();r.onload=function(){try{setCard(parseCard(String(r.result)));$('msg').textContent='';}catch(e){showError(e);}};r.readAsText(f);};
function loadBox(cb){
 if(box){cb(null,box);return;}
 var x=new XMLHttpRequest();x.open('GET','chart.box',true);x.timeout=20000;
 x.onload=function(){if(x.status===200){box=bytes(atob(x.responseText.trim()));cb(null,box);}else cb(Error('Не удалось загрузить схему. Проверьте соединение и повторите.'));};
 x.onerror=x.ontimeout=function(){cb(Error('Для открытия схемы нужна связь с GitHub Pages.'));};x.send();
}
function newState(){
 var a=nacl.randomBytes(16),s='',i;for(i=0;i<a.length;i++)s+=('0'+a[i].toString(16)).slice(-2);
 return {device:'9bad0009-'+s.slice(8,12)+'-'+s.slice(12,16)+'-'+s.slice(16,20)+'-'+s.slice(20),seq:0,edits:{}};
}
function openChart(v,encrypted,pin){
 var wrap=bytes(atob(v.w)),mask=nacl.hash(bytes(unescape(encodeURIComponent('VLADA9.'+v.s+'.'+pin)))),i;
 for(i=0;i<32;i++)wrap[i]^=mask[i];
 var plain=nacl.secretbox.open(encrypted.subarray(24),encrypted.subarray(0,24),wrap);
 if(!plain)throw Error('Код не подошёл. Используйте код, действовавший при создании личной ссылки.');
 transferKey=ShortProtocol.key(wrap);
 var data=JSON.parse(decodeURIComponent(escape(binary(plain))));
 chart=bytes(atob(data.cells));colors=data.palette;if(chart.length!==length||colors.length!==40)throw Error('Неполная схема.');
 state=JSON.parse(read('changes')||'null')||newState();
 card=cachedCard&&cachedCard.r>v.r?cachedCard:v;
 var base=bytes(atob(card.b)),ack=card.a[state.device]||0;
 marks=new Uint8Array(length);completed=0;
 for(i=0;i<length;i++){
  var entry=state.edits[i],val=(base[i>>3]>>(i%8))&1;
  if(entry&&entry[0]>ack)val=entry[1];else if(entry)delete state.edits[i];
  if(chart[i]!==255&&val){marks[i]=1;completed++;}
 }
 // Write the new baseline before pruning acknowledged local edits.
 if(write('card',JSON.stringify(card))){write('changes',JSON.stringify(state));}
 if(storageOK&&location.hash&&historyAPI())window.history.replaceState(null,'',location.pathname+location.search);
 $('pin').value='';$('gate').hidden=true;$('app').hidden=false;
 var ids=[],j;for(i=0;i<colors.length;i++)ids.push(i);
 ids.sort(function(a,b){var x=parseInt(colors[a].code,10),y=parseInt(colors[b].code,10);return (x||10000)-(y||10000);});
 for(j=0;j<ids.length;j++){i=ids[j];var opt=document.createElement('option');opt.value=String(i);opt.text='DMC '+colors[i].code+' · '+colors[i].name+' · '+colors[i].symbol;$('color').appendChild(opt);}
 resize();fit(-1);update();dirty=true;paintSoon();
}
function historyAPI(){return window.history&&typeof window.history.replaceState==='function';}
$('form').onsubmit=function(e){e.preventDefault();if(!incoming)return false;$('msg').textContent='Открываем схему…';loadBox(function(err,data){try{if(err)throw err;openChart(incoming,data,$('pin').value);}catch(ex){showError(ex);}});return false;};
function displayStatus(){var n=Object.keys(state.edits).length;$('status').textContent=storageOK?(n?'На iPad сохранено · к переносу '+n:'Сохранено на iPad'):'Память Safari недоступна. Перед закрытием скопируйте код изменений.';}
function update(){$('count').textContent='Вышито '+completed+' из 36 624';$('undo').disabled=!history.length;displayStatus();}
function save(){write('changes',JSON.stringify(state));update();}
function toggle(i,v){if(marks[i]===v)return;state.seq++;state.edits[i]=[state.seq,v];marks[i]=v;completed+=v?1:-1;dirty=true;}
function clamp(v,a,b){return Math.max(a,Math.min(v,b));}
function area(){var n=quarter<0?216:108;return {x:quarter<0?0:quarter%2*108,y:quarter<0?0:Math.floor(quarter/2)*108,n:n};}
function originX(){return width/2-cx*zoom;}function originY(){return height/2-cy*zoom;}
function constrain(){var b=area(),dx=Math.max(0,(b.n*zoom-width+16)/(2*zoom)),dy=Math.max(0,(b.n*zoom-height+16)/(2*zoom));cx=clamp(cx,b.x+b.n/2-dx,b.x+b.n/2+dx);cy=clamp(cy,b.y+b.n/2-dy,b.y+b.n/2+dy);}
function fit(q){quarter=q;picker=false;$('pick').hidden=true;var b=area();minimum=Math.min(width-16,height-16)/b.n;zoom=minimum;cx=b.x+b.n/2;cy=b.y+b.n/2;last=null;paintSoon();}
function resize(){if(!chart)return;var ratio=zoom/minimum;width=canvas.clientWidth;height=canvas.clientHeight;if(!width||!height)return;canvas.width=width;canvas.height=height;minimum=Math.min(width-16,height-16)/area().n;zoom=clamp(minimum*ratio,minimum,40);constrain();if(picker)showPicker();paintSoon();}
function showPicker(){fit(-1);picker=true;var el=$('pick');el.hidden=false;el.style.left=originX()+'px';el.style.top=originY()+'px';el.style.width=el.style.height=216*zoom+'px';}
$('split').onclick=function(){if(picker)fit(-1);else showPicker();};$('fit').onclick=function(){fit(-1);};
var qs=$('pick').getElementsByTagName('button');for(var qi=0;qi<qs.length;qi++)(function(i){qs[i].onclick=function(){fit(i);};}(qi));
function zoomAt(to,x,y){var gx=(x-originX())/zoom,gy=(y-originY())/zoom;zoom=clamp(to,minimum,40);cx=gx-(x-width/2)/zoom;cy=gy-(y-height/2)/zoom;constrain();paintSoon();}
$('plus').onclick=function(){if(picker)fit(-1);zoomAt(zoom*1.65,width/2,height/2);};$('minus').onclick=function(){if(picker)fit(-1);zoomAt(zoom/1.65,width/2,height/2);};
function setMode(pan){dragMode=pan;$('hand').className=pan?'chosen':'';$('pen').className=pan?'':'chosen';}
$('pen').onclick=function(){setMode(false);};$('hand').onclick=function(){setMode(true);};
$('color').onchange=function(){activeColor=parseInt(this.value,10);dirty=true;paintSoon();};
function at(x,y){var a=area(),ix=Math.floor((x-originX())/zoom),iy=Math.floor((y-originY())/zoom);return ix>=a.x&&ix<a.x+a.n&&iy>=a.y&&iy<a.y+a.n?iy*N+ix:-1;}
function tap(x,y){var i=at(x,y);if(i<0||chart[i]===255)return;
 if(zoom<9){cx=i%N+.5;cy=Math.floor(i/N)+.5;zoom=20;constrain();}
 else if(!dragMode&&(activeColor<0||activeColor===chart[i])){history.push([i,marks[i]]);if(history.length>80)history.shift();toggle(i,1-marks[i]);save();}
 last=i;paintSoon();
}
$('undo').onclick=function(){var v=history.pop();if(v){toggle(v[0],v[1]);save();paintSoon();}};
function rgbMini(){var im=mc.createImageData(N,N),i,c,j,k;for(i=0;i<length;i++){k=chart[i];if(k===255)continue;c=marks[i]?[54,154,112]:colors[k].rgb;for(j=0;j<3;j++)im.data[i*4+j]=activeColor>=0&&activeColor!==k?220+c[j]*.12:c[j];im.data[i*4+3]=255;}mc.putImageData(im,0,0);dirty=false;}
function paintSoon(){if(!frame)frame=window.requestAnimationFrame?window.requestAnimationFrame(draw):setTimeout(draw,20);}
function draw(){
 frame=0;if(!chart||!width)return;if(dirty)rgbMini();
 var a=area(),ox=originX(),oy=originY(),x,y,i,k,px,py,c;
 ctx.fillStyle='#edf0e7';ctx.fillRect(0,0,width,height);ctx.imageSmoothingEnabled=false;ctx.webkitImageSmoothingEnabled=false;
 ctx.drawImage(mini,a.x,a.y,a.n,a.n,ox+a.x*zoom,oy+a.y*zoom,a.n*zoom,a.n*zoom);
 var x0=clamp(Math.floor(-ox/zoom),a.x,a.x+a.n),x1=clamp(Math.ceil((width-ox)/zoom),a.x,a.x+a.n),y0=clamp(Math.floor(-oy/zoom),a.y,a.y+a.n),y1=clamp(Math.ceil((height-oy)/zoom),a.y,a.y+a.n);
 if(zoom>=8){
  for(k=0;k<2;k++){ctx.beginPath();for(x=x0;x<=x1;x++)if(+(x%10===0)===k){ctx.moveTo(ox+x*zoom,oy+y0*zoom);ctx.lineTo(ox+x*zoom,oy+y1*zoom);}for(y=y0;y<=y1;y++)if(+(y%10===0)===k){ctx.moveTo(ox+x0*zoom,oy+y*zoom);ctx.lineTo(ox+x1*zoom,oy+y*zoom);}ctx.lineWidth=k?1.4:.6;ctx.strokeStyle=k?'#52655c':'rgba(80,90,80,.4)';ctx.stroke();}
  ctx.textAlign='center';ctx.textBaseline='middle';ctx.font=Math.max(9,zoom*.66)+'px Arial,sans-serif';
  for(y=y0;y<y1;y++)for(x=x0;x<x1;x++){i=y*N+x;k=chart[i];if(k===255||(activeColor>=0&&activeColor!==k))continue;px=ox+(x+.5)*zoom;py=oy+(y+.51)*zoom;
   if(marks[i]){ctx.beginPath();ctx.moveTo(px-.23*zoom,py);ctx.lineTo(px-.05*zoom,py+.18*zoom);ctx.lineTo(px+.25*zoom,py-.2*zoom);ctx.lineWidth=Math.max(1.3,zoom*.09);ctx.strokeStyle='#123d2e';ctx.stroke();}
   else if(zoom>=11){c=colors[k].rgb;ctx.fillStyle=c[0]*.299+c[1]*.587+c[2]*.114>140?'#10261a':'white';ctx.fillText(colors[k].symbol,px,py);}
  }
 }
 $('coord').textContent=last!==null?'Ряд '+(1+Math.floor(last/N))+' · Столбец '+(last%N+1)+' · DMC '+colors[chart[last]].code:(quarter<0?'Весь круг':['ЛВ','ПВ','ЛН','ПН'][quarter]);
}
function pos(e){var r=canvas.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top};}
function startOne(p){gesture={p:p,old:p,move:false};}
function moveOne(p){if(!gesture||gesture.pinch)return;if(Math.abs(p.x-gesture.p.x)+Math.abs(p.y-gesture.p.y)>6)gesture.move=true;if(gesture.move||dragMode){cx-=(p.x-gesture.old.x)/zoom;cy-=(p.y-gesture.old.y)/zoom;constrain();paintSoon();}gesture.old=p;}
function touchPair(t){var a=pos(t[0]),b=pos(t[1]),dx=a.x-b.x,dy=a.y-b.y;return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:Math.sqrt(dx*dx+dy*dy)};}
canvas.addEventListener('touchstart',function(e){e.preventDefault();if(e.touches.length===1)startOne(pos(e.touches[0]));else if(e.touches.length===2){var a=touchPair(e.touches);gesture={pinch:true,d:a.d,z:zoom,x:(a.x-originX())/zoom,y:(a.y-originY())/zoom};}},false);
canvas.addEventListener('touchmove',function(e){e.preventDefault();if(!gesture)return;if(gesture.pinch&&e.touches.length===2){var a=touchPair(e.touches);zoom=clamp(gesture.z*a.d/Math.max(1,gesture.d),minimum,40);cx=gesture.x-(a.x-width/2)/zoom;cy=gesture.y-(a.y-height/2)/zoom;constrain();paintSoon();}else if(e.touches.length===1)moveOne(pos(e.touches[0]));},false);
canvas.addEventListener('touchend',function(e){e.preventDefault();if(gesture&&!gesture.pinch&&!gesture.move&&!dragMode){var p=pos(e.changedTouches[0]);tap(p.x,p.y);}gesture=null;},false);
canvas.addEventListener('touchcancel',function(){gesture=null;},false);
canvas.onmousedown=function(e){if(e.button===0){startOne(pos(e));e.preventDefault();}};window.addEventListener('mousemove',function(e){if(gesture&&!gesture.pinch)moveOne(pos(e));},false);
window.addEventListener('mouseup',function(e){if(gesture&&!gesture.pinch&&!gesture.move&&!dragMode){var p=pos(e);tap(p.x,p.y);}gesture=null;},false);
function collectChanges(){var edits=[],key,item;for(key in state.edits)if(Object.prototype.hasOwnProperty.call(state.edits,key)){item=state.edits[key];edits.push([item[0],(Number(key)+1)*(item[1]?1:-1)]);}edits.sort(function(a,b){return a[0]-b[0];});return {device:state.device,changes:edits};}
$('handoff').onclick=function(){
 $('manual').hidden=true;$('transfer').hidden=false;$('transfer').scrollIntoView();
 if(lastShort && lastShort.seq===state.seq && Date.now()<lastShort.expires)return;
 requestShort();
};
function requestShort(){
 if(shortBusy)return;var patch=collectChanges(),sentSeq=state.seq,started=Date.now();lastShort=null;
 $('digits').textContent='';if(!patch.changes.length){$('shortInfo').textContent='Новых отметок для передачи нет.';return;}
 shortBusy=true;$('makeShort').disabled=true;$('shortInfo').textContent='Получаем три цифры…';
 publishShort(transferKey,patch,function(err,code){shortBusy=false;$('makeShort').disabled=false;
 if(err){$('shortInfo').textContent=err.message;return;}
 lastShort={seq:sentSeq,expires:started+20*60*1000};
 $('digits').textContent=code;$('shortInfo').textContent='Введите эти три цифры на основном сайте в течение 20 минут.';
 });
}
$('makeShort').onclick=requestShort;
$('showManual').onclick=function(){
 $('manual').hidden=!$('manual').hidden;
 if(!$('manual').hidden)$('code').value='V9D.'+btoa(JSON.stringify(collectChanges()));
};
$('copy').onclick=function(){var t=$('code');t.focus();t.select();t.setSelectionRange(0,t.value.length);try{document.execCommand('copy');}catch(e){}};
$('done').onclick=function(){$('transfer').hidden=true;};
window.addEventListener('resize',resize,false);
}());

