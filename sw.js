// Calisto · funciona sem internet. Gerado por montar-site.py (não editar à mão).
const CACHE='calisto-e0a21e067c';
const APP=["./", "index.html", "sync.17605b8f.js", "banda.07720134.js", "spotify.e70c24b6.js", "botao.html", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png", "icons/calisto-icone-2.png", "icons/icon-maskable-512.png", "img/G-creme.png", "img/jupiter.jpg", "img/lua-240.png", "img/lua-96.png"];
const FB=['app','auth','firestore'].map(m=>'https://www.gstatic.com/firebasejs/10.12.2/firebase-'+m+'.js').concat(['https://api.fontshare.com/v2/css?f[]=panchang@500,700&display=swap']);
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(APP.map(u=>new Request(u,{cache:'reload'})))) /* 'reload': ignora o cache do navegador, pega a versão nova de verdade */
  .then(()=>caches.open('calisto-libs-v1')).then(c=>Promise.all(FB.map(u=>c.match(u).then(m=>m||c.add(u).catch(()=>{}))))) // tenta guardar o login já na instalação; se falhar, guarda no primeiro uso
  .then(()=>self.skipWaiting()))});
const LIBS='calisto-libs-v1'; // bibliotecas de fora (Firebase): ficam entre as versões, para o login funcionar sem internet logo depois de atualizar
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith('calisto-')&&k!==CACHE&&k!==LIBS).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  const r=e.request; if(r.method!=='GET')return;
  const u=new URL(r.url);
  if(u.origin===location.origin){
    if(u.pathname.includes('/teste-banda/'))return; // 12/12: a versão de teste fica fora do cache do app (senão ficava presa numa cópia velha)
    // app: responde na hora com o que está guardado e busca a versão nova por trás
    const k=u.origin+u.pathname; // 12/12: guarda e procura pelo endereço sem ?cod=/?banda= (antes guardava com e procurava sem, e devolvia sempre a 1ª cópia)
    if(u.searchParams.has('botao')){e.respondWith(fetch(r).catch(()=>caches.open(CACHE).then(c=>c.match(k))));return} // 05/12: a janela do Botão Calisto abre sempre a versão nova (senão roda o app antigo guardado)
    e.respondWith(caches.open(CACHE).then(c=>c.match(k).then(m=>{
      const net=fetch(r).then(res=>{if(res.ok)c.put(k,res.clone());return res}).catch(()=>m||c.match('index.html'));
      return m||net;})));
  } else if(u.hostname==='www.gstatic.com'||u.hostname==='api.fontshare.com'||u.hostname==='cdn.fontshare.com'){
    // bibliotecas do Firebase e a letra da marca (Fontshare): guardadas depois do primeiro uso
    e.respondWith(caches.open(LIBS).then(c=>c.match(r).then(m=>m||fetch(r).then(res=>{if(res.ok)c.put(r,res.clone());return res}))));
  }
});
