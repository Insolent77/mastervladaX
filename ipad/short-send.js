function publishShort(k,patch,done){
 var attempts=0,base='https://ntfy.sh/';
 function xhr(method,url,body,cb){
  var req=new XMLHttpRequest();req.open(method,url,true);req.timeout=22000;
  req.onload=function(){if(req.status>=200&&req.status<300)cb(null,req.responseText);else cb(Error(req.status===429?'Слишком много запросов. Попробуйте позже.':'Сервис передачи временно недоступен.'));};
  req.onerror=req.ontimeout=function(){cb(Error('iPad не получил ответ от сервиса. Отметки сохранены.'));};
  if(body!==null)req.setRequestHeader('Content-Type','text/plain;charset=UTF-8');req.send(body);
 }
 function choose(){
  if(++attempts>8){done(Error('Не удалось получить свободный код. Повторите ещё раз.'));return;}
  var r=nacl.randomBytes(2),n=r[0]*256+r[1];while(n>=65000){r=nacl.randomBytes(2);n=r[0]*256+r[1];}
  var code=('00'+(n%1000)).slice(-3),path=base+ShortProtocol.topic(k,code);
  xhr('GET',path+'/json?poll=1&since=22m',null,function(e,body){
   if(e){done(e);return;}if(body.trim()){choose();return;}
   var msg=JSON.stringify({code:code,patch:patch});
   xhr('POST',path+'?firebase=no'+(msg.length>3900?'&filename=transfer.txt':''),msg,function(err,response){
    if(err){done(err);return;}
    try{var receipt=JSON.parse(response);if(receipt.event!=='message'||!(receipt.message===msg||receipt.attachment))throw Error();}catch(ex){done(Error('Сервис не подтвердил передачу.'));return;}
    // The relay can acknowledge a publish before its polling cache is ready.
    function confirm(round){
     xhr('GET',path+'/json?poll=1&since=22m&v='+new Date().getTime(),null,function(readError,lines){
      var list=[];if(!readError){try{list=lines.trim()?lines.trim().split('\n').map(function(line){return JSON.parse(line);}):[];}catch(parseError){}}
      if(list.some(function(item){return item.id===receipt.id;})){
       if(list.length>1){choose();return;}done(null,code);return;
      }
      if(round>=7){done(Error('Сервис пока не подтвердил доступность кода. Отметки сохранены. Повторите ещё раз.'));return;}
      setTimeout(function(){confirm(round+1);},Math.min(3500,550*(round+1)));
     });
    }
    confirm(0);
   });
  });
 }
 choose();
}

