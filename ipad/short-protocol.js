// Both ends derive a transfer-only key. A topic name alone cannot decrypt a packet.
var ShortProtocol=(function(){
 function ascii(s){var a=new Uint8Array(s.length);for(var i=0;i<s.length;i++)a[i]=s.charCodeAt(i);return a;}
 function combined(label,secret){var a=ascii(label),b=new Uint8Array(a.length+secret.length);b.set(a);b.set(secret,a.length);return nacl.hash(b);}
 function asText(a){var arr=[];for(var i=0;i<a.length;i+=4096)arr.push(String.fromCharCode.apply(null,a.subarray(i,i+4096)));return arr.join('');}
 function key(master){return combined('vlada-handoff-key-v1:',master).subarray(0,32);}
 function topic(k,code){if(!/^[0-9]{3}$/.test(code))throw Error('Введите три цифры.');var hash=combined('vlada-handoff-topic-v1:'+code+':',k),s='';for(var i=0;i<24;i++)s+=('0'+hash[i].toString(16)).slice(-2);return 'vh1-'+s;}
 function seal(k,code,patch){var nonce=nacl.randomBytes(24),plain=ascii(JSON.stringify({version:1,code:code,patch:patch}));return 'V9S.'+btoa(asText(nonce)+asText(nacl.secretbox(plain,nonce,k)));}
 function open(k,code,s){
  if(typeof s!=='string'||s.length>1300000||s.slice(0,4)!=='V9S.')throw Error('Некорректная передача.');
  var b=ascii(atob(s.slice(4))),plain=nacl.secretbox.open(b.subarray(24),b.subarray(0,24),k);
  if(!plain)throw Error('Передача не прошла проверку.');
  var v=JSON.parse(asText(plain));if(v.version!==1||v.code!==code||!v.patch)throw Error('Некорректная передача.');return v.patch;
 }
 return {key:key,topic:topic,seal:seal,open:open};
}());

