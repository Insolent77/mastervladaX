import fs from 'node:fs';
const read=p=>fs.readFileSync(p,'utf8').replace(/^\uFEFF/,'');
let html=read('server/canvas.template.html').replace('__PRIVATE_CHART__',()=>JSON.stringify(JSON.parse(read('private/chart.json'))))
 .replace('<div class="status">','<div class="status"><span id="cloudState" role="status">Подключение к серверу…</span><a id="signinAgain" href="/" hidden>Войти</a>')
 .replace("function persist(changes=[]){","function persist(changes=[]){\n queueCloud(changes);")
 .replace('Колесо меняет масштаб. Отметки сохраняются в этом браузере.','Колесо меняет масштаб. Общий прогресс доступен после ввода кода на другом устройстве.')
 .replace('</script></body>',()=>read('server/cloud.js')+'\n</script></body>');
const shortModule="const nacl=(()=>{const module={exports:{}};"+read('ipad/nacl-fast.min.js')+";return module.exports;})();\n"+read('ipad/short-protocol.js')+"\n"+read('server/receive-short.js');
const worker=read('server/worker-template.mjs').replace('/*__SHORT_MODULE__*/',()=>shortModule).replace('__PAGE__',()=>JSON.stringify(html)).replace('__LOGIN__',()=>JSON.stringify(read('server/login.html')));
fs.mkdirSync('dist/server',{recursive:true});fs.mkdirSync('dist/.openai',{recursive:true});
fs.writeFileSync('dist/server/index.js',worker);fs.copyFileSync('.openai/hosting.json','dist/.openai/hosting.json');

