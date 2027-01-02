// Calisto · login e sincronização (Firebase). Só entra na versão oficial (montar-site.py).
// Modelo: users/{uid}/songs/{id} = {j: JSON da música, u: hora do servidor, del?: true}
//         users/{uid}/meta/state  = {j: JSON {pls, prefs, singers}, u}
//         users/{uid}/meta/pastas = {j: JSON [{id, nome, em}], u}   (31/12)
//         users/{uid}/meta/eventos = {j: JSON [{id, nome, data, hor, local, pl}], u}   (31/12)
// O aparelho continua guardando tudo (funciona sem internet); a nuvem só junta Mac e celular.
import { initializeApp, getApps, getApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  sendPasswordResetEmail, signOut, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult,
  linkWithPopup } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { getFirestore, collection, doc, getDoc, getDocs, query, where, writeBatch, serverTimestamp,
  Timestamp, onSnapshot, setDoc, addDoc, deleteField, getDocFromServer, getDocsFromServer, runTransaction } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

const fb = getApps().length ? getApp() : initializeApp({ // 06/12: o banda.js usa o mesmo app (mesmo login)
  apiKey: 'AIzaSyBuAc6ADu1qf5RIIGPdY_oB_jHRGCB5WXs',
  authDomain: 'calisto-15d91.firebaseapp.com',
  projectId: 'calisto-15d91',
  storageBucket: 'calisto-15d91.firebasestorage.app',
  messagingSenderId: '669364392592',
  appId: '1:669364392592:web:d47db6a90f572aa19f3e15'
});
const auth = getAuth(fb), db = getFirestore(fb);
const app = await (window.calistoReady || Promise.resolve(window.calistoApp)); // a biblioteca carrega do IndexedDB antes
const btn = document.getElementById('cloudBtn');
if (!app || !btn) throw new Error('Calisto: app não encontrado');
btn.hidden = false;

// ---------- estado local da sincronização ----------
const KEY = 'calisto.sync';
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } };
if (window.calistoHealed) { try { localStorage.removeItem(KEY); } catch (e) {} } // o app consertou músicas quebradas: puxa tudo de novo da nuvem
let st = load();
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {} };
function hash(str) { let h = 0x811c9dc5; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
const metaOf = ({ pls, prefs, ui }) => ({ pls, prefs, singers: ui.singers || [] });
// 20/11: playlists mexidas em dois aparelhos ao mesmo tempo: junta item por item, usando a última versão sincronizada como base.
// Mudou só de um lado: vale esse lado. Mudou dos dois: vale o aparelho (é o que acabou de ser mexido). Apagada de um lado e intacta do outro: some.
const J = x => JSON.stringify(x);
function merge3(base, loc, rem) {
  const byId = a => new Map((a || []).map(p => [p.id, p]));
  const B = byId(base.pls), L = byId(loc.pls), R = byId(rem.pls), out = [];
  const pick = (b, l, r) => { if (l && r) return J(l) === J(b) ? r : l; if (l) return b && J(l) === J(b) ? null : l; if (r) return b && J(r) === J(b) ? null : r; return null; };
  for (const p of loc.pls || []) { const v = pick(B.get(p.id), p, R.get(p.id)); if (v) out.push(v); }
  (rem.pls || []).forEach((p, i) => { if (L.has(p.id)) return; const v = pick(B.get(p.id), null, p); if (v) out.splice(Math.min(i, out.length), 0, v); });
  const prefs = {}, bp = base.prefs || {}, lp = loc.prefs || {}, rp = rem.prefs || {};
  for (const k of new Set([...Object.keys(lp), ...Object.keys(rp)])) { const v = pick(bp[k], lp[k], rp[k]); if (v) prefs[k] = v; }
  const bs = J(base.singers || []), singers = J(loc.singers || []) === bs ? rem.singers : J(rem.singers || []) === bs ? loc.singers : [...new Set([...(loc.singers || []), ...(rem.singers || [])])];
  return { pls: out, prefs, singers: singers || [] };
}
// cada aparelho tem um nome; quando um sobe mudança, avisa os outros pelo "sinal" (meta/ping) e eles puxam na hora
const DEV = (() => { try { let d = localStorage.getItem('calisto.dev'); if (!d) { d = Math.random().toString(36).slice(2, 10); localStorage.setItem('calisto.dev', d); } return d; } catch (e) { return Math.random().toString(36).slice(2, 10); } })();
const kTA = s => (s.title || '').trim().toLowerCase() + '|' + (s.artist || '').trim().toLowerCase();

let user = null, busy = false, again = false, timer = 0, status = 'out', lastOk = 0;
function show(s) {
  status = s;
  btn.textContent = { out: '☁︎ Entrar', sync: '☁︎ …', ok: '☁︎ ✓', off: '☁︎ sem rede' }[s];
  btn.title = { out: 'Entrar para sincronizar Mac e celular', sync: 'Sincronizando', ok: 'Sincronizado', off: 'Ainda não subiu: está salvo no aparelho, e o Calisto tenta de novo sozinho' }[s];
}

// ---------- puxar da nuvem ----------
async function pull() {
  const first = st.uid !== user.uid;
  if (first) st = { uid: user.uid, last: 0, mlast: 0, h: {}, mh: '' };
  // 20/11: busca tudo da nuvem ANTES de ler o aparelho. Antes lia o aparelho, esperava a rede e aplicava a foto velha:
  // o que a pessoa criava ou editava durante a espera (ex.: "Gravar agora" quando o outro aparelho mandava o sinal) sumia.
  const [snap, m] = await Promise.all([
    getDocsFromServer(query(collection(db, 'users', user.uid, 'songs'), where('u', '>', Timestamp.fromMillis(Math.max(0, st.last - 60000))))),
    getDocFromServer(doc(db, 'users', user.uid, 'meta', 'state'))]);
  // 13/12: só do servidor. Antes, sem rede, a leitura vinha da cópia guardada (velha) e o envio seguinte passava por cima da nuvem
  // daqui até o fim não há mais espera: nada que a pessoa fizer se perde
  const S = app.state();
  let songs = S.songs.slice(), pls = S.pls, prefs = S.prefs, singers = (S.ui.singers || []).slice();
  let changed = false;
  const byId = new Map(songs.map(s => [s.id, s]));
  const remap = {}; // 1º login neste aparelho: a mesma música com outro id vira a da nuvem

  const byTA = first ? new Map(songs.map(s => [kTA(s), s])) : null;
  snap.forEach(d => {
    const v = d.data(), id = d.id, ms = v.u ? v.u.toMillis() : 0;
    if (ms > st.last) st.last = ms;
    const loc = byId.get(id);
    const dirty = loc && st.h[id] !== undefined && hash(JSON.stringify(loc)) !== st.h[id];
    if (dirty) return; // mudou aqui e ainda não subiu: o aparelho ganha
    if (v.del) { if (loc) { songs = songs.filter(s => s.id !== id); byId.delete(id); changed = true; } delete st.h[id]; return; }
    if (!loc && st.h[id] !== undefined) return; // 20/11: apagada aqui e ainda não subiu (a busca repete o último minuto): não volta; o push apaga na nuvem
    if (loc && JSON.stringify(loc) === v.j) { st.h[id] = hash(v.j); return; } // igual: não troca nada
    const song = JSON.parse(v.j);
    if (first && !loc) {
      const twin = byTA.get(kTA(song));
      if (twin && twin.id !== id) { remap[twin.id] = id; songs = songs.filter(s => s !== twin); byId.delete(twin.id); }
    }
    if (loc) songs[songs.indexOf(loc)] = song; else songs.push(song);
    byId.set(id, song); st.h[id] = hash(JSON.stringify(song)); changed = true;
  });

  if (Object.keys(remap).length) {
    const r = x => remap[x] || x;
    pls = pls.map(p => { const tr = {}; for (const k in p.tr || {}) tr[r(k)] = p.tr[k]; return Object.assign({}, p, { items: [...new Set(p.items.map(r))], tr }); });
    const np = {}; for (const k in prefs) { const nk = r(k); np[nk] = Object.assign({}, prefs[k], np[nk] || {}); } prefs = np;
  }

  if (m.exists()) {
    const v = m.data(), ms = v.u ? v.u.toMillis() : 0;
    const localDirty = !first && hash(JSON.stringify(metaOf(S))) !== st.mh;
    if (ms > st.mlast && !localDirty) {
      const rm = JSON.parse(v.j);
      if (first) { // junta: playlists pelo nome (a da nuvem vale), tons, artistas
        const names = new Set(rm.pls.map(p => p.name.trim().toLowerCase()));
        pls = rm.pls.concat(pls.filter(p => !names.has(p.name.trim().toLowerCase())));
        prefs = Object.assign({}, prefs, rm.prefs);
        singers = [...new Set(rm.singers.concat(singers))];
      } else { pls = rm.pls; prefs = rm.prefs; singers = rm.singers; st.mh = hash(JSON.stringify(rm)); st.mb = v.j; }
      changed = true;
    } else if (ms > st.mlast && localDirty) { // mexeu aqui e no outro aparelho: junta (e o push manda o resultado)
      // 13/12: sem a base (aparelho antigo), junta assim mesmo: nada que só existe na nuvem some
      const mg = merge3(st.mb ? JSON.parse(st.mb) : { pls: [], prefs: {}, singers: [] }, metaOf(S), JSON.parse(v.j));
      pls = mg.pls; prefs = mg.prefs; singers = mg.singers; changed = true;
    }
    if (ms > st.mlast) st.mlast = ms;
  }
  if (changed || Object.keys(remap).length) app.apply({ songs, pls, prefs, singers });
  keep();
}

// ---------- subir para a nuvem ----------
async function push() {
  const S = app.state(), ops = [], ids = new Set();
  for (const s of S.songs) {
    if (!s || !s.id || !s.title) continue; // nunca sobe música quebrada
    ids.add(s.id);
    const j = JSON.stringify(s), h = hash(j);
    if (st.h[s.id] !== h) ops.push({ id: s.id, data: { j, u: serverTimestamp() }, h });
  }
  const gone = Object.keys(st.h).filter(id => !ids.has(id));
  // trava de segurança: sumir muita música de uma vez é erro, não decisão; não apaga na nuvem e puxa tudo de novo
  if (gone.length > 20 && gone.length > Object.keys(st.h).length * 0.1) {
    console.warn('Calisto: ' + gone.length + ' músicas sumiram de uma vez; não apaguei na nuvem');
    st = {}; keep(); throw new Error('muitas músicas sumiram');
  }
  for (const id of gone) ops.push({ id, data: { del: true, u: serverTimestamp() }, h: null });
  const mj = JSON.stringify(metaOf(S)), mh = hash(mj);
  const metaDirty = mh !== st.mh;
  if (!ops.length && !metaDirty) return 0;
  for (let i = 0; i < ops.length; i += 400) {
    const part = ops.slice(i, i + 400), b = writeBatch(db);
    for (const o of part) b.set(doc(db, 'users', user.uid, 'songs', o.id), o.data);
    await b.commit();
    for (const o of part) { if (o.h) st.h[o.id] = o.h; else delete st.h[o.id]; }
    keep();
  }
  if (metaDirty) {
    // 13/12: confere e grava junto (transação). Se outro aparelho subiu depois da última puxada, não passa por cima: puxa e junta de novo.
    // E guarda a versão que estava na nuvem (users/<id>/versoes/v0..v47: uma por hora, as últimas 48 horas), para dar para voltar.
    const ref = doc(db, 'users', user.uid, 'meta', 'state'), hora = Math.floor(Date.now() / 3600e3);
    const ok = await runTransaction(db, async tx => {
      const cur = await tx.get(ref), cu = cur.exists() && cur.data().u ? cur.data().u.toMillis() : 0;
      if (cu > st.mlast) return false;
      if (cur.exists() && st.vh !== hora) tx.set(doc(db, 'users', user.uid, 'versoes', 'v' + (hora % 48)), { j: cur.data().j, de: cur.data().u || null, dev: DEV, u: serverTimestamp() });
      tx.set(ref, { j: mj, u: serverTimestamp() });
      return true;
    });
    if (!ok) { again = true; return ops.length; }
    st.vh = hora; st.mh = mh; st.mb = mj;
    keep();
  }
  try { await setDoc(doc(db, 'users', user.uid, 'meta', 'ping'), { dev: DEV, u: serverTimestamp() }); } catch (e) {}
  return ops.length + (metaDirty ? 1 : 0);
}

// ---------- 31/12: pastas das playlists (users/{uid}/meta/pastas) ----------
// Num documento só delas, de propósito: o app antigo regrava o meta/state sem as pastas, e os dois ficariam regravando um por cima do outro.
// Lê e grava na mesma transação e só grava se mudou. O que este aparelho já sincronizou fica numa chave própria: {uid, b: JSON da última versão junta}.
const docLer = k => { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch (e) { return {}; } }; // lida uma vez, junto com os dados desta aba: outra aba do mesmo navegador não troca a base por baixo
const DOCS = [
  { n: 'pastas', k: 'calisto.pastas.sync', junta: (r, l) => app.juntaPastas(r, l) },
  { n: 'eventos', k: 'calisto.eventos.sync', junta: (r, l) => app.juntaEventos(r, l) }   // 31/12 (bloco 3): users/{uid}/meta/eventos = {j: JSON [{id, nome, data, hor, local, pl}], u}
].map(D => Object.assign(D, { P: docLer(D.k) }));
async function docSync(D) {
  if (!app.state()[D.n]) return 0;
  const uid = user.uid, ref = doc(db, 'users', uid, 'meta', D.n), keepP = b => { D.P.b = b; try { localStorage.setItem(D.k, J(D.P)); } catch (e) {} };
  if (D.P.uid !== uid) D.P = { uid };
  const P = D.P, loc = app.state()[D.n], lj = J(loc);
  const r = await runTransaction(db, async tx => {
    const d = await tx.get(ref), rem = d.exists() ? JSON.parse(d.data().j) : null;
    const out = !rem ? loc                                  // conta ainda sem isto na nuvem: sobe o daqui
      : !P.b ? D.junta(rem, loc)                            // 1ª vez neste aparelho: vale a nuvem, e entra o que só existe aqui
      : lj === P.b ? rem                                    // não mexeu aqui: vale a nuvem
      : merge3({ pls: JSON.parse(P.b) }, { pls: loc }, { pls: rem }).pls; // mexeu aqui: junta um por um
    const oj = J(out), grava = rem ? oj !== J(rem) : out.length > 0;
    if (grava) tx.set(ref, { j: oj, u: serverTimestamp() });
    return { oj, grava };
  });
  if (!user || user.uid !== uid) return 0;
  if (r.grava) { try { await setDoc(doc(db, 'users', uid, 'meta', 'ping'), { dev: DEV, u: serverTimestamp() }); } catch (e) {} }
  if (J(app.state()[D.n]) !== lj) { keepP(lj); again = true; return 0; } // mexeu durante a espera: a base vira o que já foi levado em conta, e a próxima volta junta só o que mudou depois
  if (r.oj !== lj) app.apply({ [D.n]: JSON.parse(r.oj) });
  keepP(r.oj);
  return r.grava ? 1 : 0;
}

// 01/01/2027: a sincronização que falha tenta de novo sozinha, cada vez mais espaçada. Antes só tentava quando a pessoa mexia, voltava para o app ou a internet do aparelho caía e voltava
const ESPERA = [5, 10, 20, 60, 120, 300];
let falhas = 0, deNovoT = 0;
function tentaDepois(e) {
  const i = /resource-exhausted|permission-denied/.test((e && e.code) || '') ? ESPERA.length - 1 : Math.min(falhas, ESPERA.length - 1); // limite ou permissão: insistir logo não adianta
  falhas++; clearTimeout(deNovoT); deNovoT = setTimeout(sync, ESPERA[i] * 1000 * (1 + Math.random() * .2)); // o sorteio evita todos os aparelhos juntos
}
async function sync(manual) {
  clearTimeout(deNovoT);
  if (!user) return;
  if (busy) { again = true; return; }
  busy = true; show('sync');
  try {
    await pull();
    let n = await push(); for (const D of DOCS) n += await docSync(D);
    try { await histSync(); } catch (e) { console.warn('Calisto histórico', e); }
    lastOk = Date.now(); falhas = 0; show('ok');
    if (manual) app.toast(n ? `Sincronizado (${n} mudança${n > 1 ? 's' : ''} enviada${n > 1 ? 's' : ''})` : 'Tudo sincronizado');
  } catch (e) {
    console.warn('Calisto sync', e);
    show('off'); if (!again) tentaDepois(e);
    if (manual) app.toast(navigator.onLine ? 'Não deu para sincronizar agora. Está salvo no aparelho, e o Calisto tenta de novo sozinho.' : 'Sem internet: está tudo salvo no aparelho.');
  } finally {
    busy = false;
    if (again) { again = false; setTimeout(sync, status === 'off' ? 2000 : 300); }
  }
}

// 07/12: histórico de tocadas (users/{uid}/hist/{dia} = {d, s: {idDaMúsica: {t, a, k, o, tr, c, pl, pn, n, at}}, u}).
// Sobe o que foi marcado neste aparelho e traz o dos outros (Mac + celular juntos). Base das métricas de repertório.
let histPuxado = 0;
async function histSync() {
  if (!app.hist) return;
  const F = app.hist.fila();
  for (let i = 0; i < F.length; i += 200) {
    const part = F.slice(i, i + 200), b = writeBatch(db);
    for (const o of part) b.set(doc(db, 'users', user.uid, 'hist', o.d), o.off ? { d: o.d, s: { [o.id]: deleteField() }, u: serverTimestamp() } : { d: o.d, s: { [o.id]: o.ev }, u: serverTimestamp() }, { merge: true });
    await b.commit(); app.hist.tira(part.length);
  }
  if (F.length || Date.now() - histPuxado > 10 * 60e3) {
    const q = await getDocs(collection(db, 'users', user.uid, 'hist')), o = {};
    q.forEach(d => { const v = d.data(); if (v && v.s) o[d.id] = v.s; });
    app.hist.junta(o); histPuxado = Date.now();
  }
}

// 20/11: sugestões dos testadores ficam na conta de cada um (users/{uid}/sugestoes); o Gui lê no console do Firebase
async function sugestao(o) {
  if (!user) throw Object.assign(new Error('sem login'), { login: true });
  const ok = x => String(x == null ? '' : x).slice(0, 4000);
  await addDoc(collection(db, 'users', user.uid, 'sugestoes'), { tipo: ok(o.tipo), texto: ok(o.texto), tela: ok(o.tela), aparelho: ok(navigator.userAgent), versao: ok(o.versao), email: user.email || '', u: serverTimestamp() });
}
window.calistoSync = { changed() { if (!user) return; clearTimeout(timer); timer = setTimeout(sync, 2000); }, now: () => sync(true),
  sugestao, logado: () => !!user, entrar: () => loginBox(), perfil: () => perfilBox(),
  async spotifyEmail(m) { if (!user) return; try { await setDoc(doc(db, 'users', user.uid, 'meta', 'perfil'), { spotify: m, u: serverTimestamp() }, { merge: true }); if (perfilAtual) perfilAtual.spotify = m; } catch (e) {} } };
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { falhas = 0; sync(); } });
addEventListener('online', () => { falhas = 0; sync(); });

// ---------- 06/12: entrar com Google (um toque, sem senha nova; os dados continuam na mesma nuvem) ----------
const gProv = () => { const p = new GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' }); return p; };
const gErr = c => ({ 'auth/popup-closed-by-user': '', 'auth/cancelled-popup-request': '', 'auth/user-cancelled': '',
  'auth/network-request-failed': 'Sem internet agora.', 'auth/operation-not-allowed': 'O login com Google ainda não foi ligado.',
  'auth/unauthorized-domain': 'Este endereço ainda não foi liberado para o login com Google.',
  'auth/credential-already-in-use': 'Essa conta Google já tem outro Calisto. Para usar aquele, saia desta conta e entre com o Google.',
  'auth/provider-already-linked': 'Esta conta já está ligada a um Google.' }[c] ?? 'Não deu certo (' + c + ').');
const temGoogle = () => !!(user && user.providerData.some(p => p.providerId === 'google.com'));
async function google(ligar) {
  try { // a janela do Google precisa abrir direto do toque: nada de espera antes
    if (ligar) { await linkWithPopup(user, gProv()); app.toast('Pronto: da próxima vez, é só tocar em Entrar com Google.'); return; }
    await signInWithPopup(auth, gProv()); app.close();
  } catch (x) {
    if (!ligar && /popup-blocked|operation-not-supported/.test(x.code || '')) { try { await signInWithRedirect(auth, gProv()); return; } catch (y) { x = y; } }
    const m = gErr(x.code); if (m) { if (ligar) app.toast(m); else loginBox(m); }
  }
}
getRedirectResult(auth).catch(e => { console.warn('Calisto Google', e); const m = gErr(e.code); if (m) loginBox(m); }); // volta do Google pelo caminho sem janela

// ---------- telas ----------
const esc = s => String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function loginBox(msg) {
  app.modal('Entrar no Calisto', `
    <p style="color:var(--muted);margin:0 0 10px">Com o login, as cifras e playlists ficam iguais no Mac e no celular. Sem login, tudo continua salvo só neste aparelho.</p>
    <button data-a="g" style="width:100%;min-height:50px;margin-bottom:10px;display:flex;align-items:center;justify-content:center;gap:10px;background:#fff;color:#1f1f1f;border:1px solid #dadce0;font-weight:600"><b style="font-size:1.15rem;color:#4285f4">G</b> Entrar com Google</button>
    <p style="text-align:center;color:var(--muted);margin:0 0 8px;font-size:.85rem">ou com e-mail e senha</p>
    <input id="cEmail" type="email" autocomplete="username" placeholder="E-mail" style="width:100%;margin-bottom:8px">
    <input id="cPass" type="password" autocomplete="current-password" placeholder="Senha (6 caracteres ou mais)" style="width:100%;margin-bottom:10px">
    ${msg ? `<p style="color:var(--danger);margin:0 0 10px">${esc(msg)}</p>` : ''}
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      <button class="primary" data-a="in" style="flex:1">Entrar</button>
      <button data-a="new" style="flex:1">Criar conta</button>
    </div>
    <button data-a="reset" style="margin-top:8px;width:100%;background:none;border:none;color:var(--muted)">Esqueci a senha</button>`,
  async e => {
    const a = e.target.closest('[data-a]'); if (!a) return;
    if (a.dataset.a === 'g') return google(false);
    const em = document.getElementById('cEmail').value.trim(), pw = document.getElementById('cPass').value;
    const err = c => ({ 'auth/invalid-credential': 'E-mail ou senha não conferem.', 'auth/wrong-password': 'Senha errada.',
      'auth/user-not-found': 'Não achei conta com esse e-mail. Toque em Criar conta.', 'auth/email-already-in-use': 'Esse e-mail já tem conta. Toque em Entrar.',
      'auth/weak-password': 'A senha precisa de 6 caracteres ou mais.', 'auth/invalid-email': 'Confira o e-mail.',
      'auth/network-request-failed': 'Sem internet agora.', 'auth/too-many-requests': 'Muitas tentativas. Espera um pouco.' }[c] || 'Não deu certo (' + c + ').');
    try {
      if (a.dataset.a === 'reset') { if (!em) return loginBox('Escreva o e-mail primeiro.'); await sendPasswordResetEmail(auth, em); app.toast('Mandei um e-mail para trocar a senha.'); return; }
      if (!em || !pw) return loginBox('Preencha e-mail e senha.');
      a.disabled = true; a.textContent = '…';
      if (a.dataset.a === 'new') await createUserWithEmailAndPassword(auth, em, pw); else await signInWithEmailAndPassword(auth, em, pw);
      app.close();
    } catch (x) { loginBox(err(x.code)); setTimeout(() => { const i = document.getElementById('cEmail'); if (i) i.value = em; }, 0); }
  });
}
function accountBox() {
  const t = lastOk ? new Date(lastOk).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '—';
  app.modal('Conta', `
    <p style="margin:0 0 4px">${esc(user.email)}</p>
    <p style="color:var(--muted);margin:0 0 ${temGoogle() ? 12 : 4}px">${{ ok: 'Sincronizado', sync: 'Sincronizando…', off: 'Ainda não subiu: está salvo no aparelho, e o Calisto tenta de novo sozinho' }[status] || ''} · última vez às ${t}</p>
    ${temGoogle() ? '' : '<button data-a="g" style="background:none;border:none;color:var(--accent);padding:4px 0 10px;font-weight:600">Ligar ao Google (entrar sem senha) ›</button>'}
    <button class="big" data-a="perfil">Sobre você <span>›</span></button>
    <button class="big" data-a="now">Sincronizar agora <span>›</span></button>
    <button class="big" data-a="bkp">Baixar backup <span>›</span></button>
    <button class="big" data-a="out">Sair desta conta <span>›</span></button>
    <p style="color:var(--muted);margin:10px 0 0;font-size:.85rem">Fica salvo nesta conta, na nuvem do Calisto (Firebase, do Google): músicas, playlists, tons, capos e letras. Entrou em outro aparelho, volta tudo. Os áudios das composições ficam só no aparelho em que foram gravados: para guardar, abra a gravação › Compartilhar ou salvar o áudio (Arquivos, Google Drive, WhatsApp).</p>`,
  async e => {
    const a = e.target.closest('[data-a]'); if (!a) return;
    if (a.dataset.a === 'g') { app.close(); google(true); }
    if (a.dataset.a === 'bkp') { app.close(); if (app.backup) app.backup(); }
    if (a.dataset.a === 'now') { app.close(); sync(true); }
    if (a.dataset.a === 'perfil') { app.close(); setTimeout(() => perfilBox(), 300); }
    if (a.dataset.a === 'out') { app.close(); await signOut(auth); app.toast('Saiu. As cifras continuam neste aparelho.'); }
  });
}
btn.addEventListener('click', () => user ? accountBox() : loginBox());

show('out');
let unPing = null;
function listen() {
  if (unPing) { unPing(); unPing = null; }
  if (!user) return;
  // ao vivo: mudou no Mac, o celular puxa em segundos (e vice-versa), sem precisar fechar e abrir
  unPing = onSnapshot(doc(db, 'users', user.uid, 'meta', 'ping'), d => {
    if (d.metadata.hasPendingWrites) return;
    const v = d.data(); if (v && v.dev && v.dev !== DEV) { clearTimeout(timer); timer = setTimeout(sync, 400); }
  }, e => console.warn('Calisto ao vivo', e));
}
// ---------- "sobre você": o cadastro da pessoa (users/{uid}/meta/perfil), uma vez depois do login (dá para pular) ----------
// 01/01/2027 (Gui): nome e e-mail vêm do Google; nascimento, cidade e WhatsApp são opcionais; novidades por e-mail é uma caixa à parte; para salvar, a pessoa aceita o texto de ACEITE.
// Mudou o texto de um jeito que pede novo aceite? Suba ACEITE_V: quem aceitou o anterior vê o cadastro de novo.
const ACEITE_V = 1, UFS = 'AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO'.split(' ');
const ACEITE = [['Para que serve', 'Nome e e-mail identificam a sua conta. O WhatsApp é para a banda falar com você nos shows em que você entrar. O nascimento adianta o credenciamento, e você confere antes de mandar. Ele, a cidade, o instrumento e o resto também servem para conhecer quem usa o Calisto.'],
  ['Quem vê', 'Você e o Estúdio Júpiter, que faz o Calisto. A equipe de um show vê o seu nome, o seu WhatsApp e o que você mandar naquele show. Quem organiza o show vê também o seu e-mail.'],
  ['Onde fica', 'Na sua conta, na nuvem do Google (Firebase). Não vendemos os seus dados.'],
  ['Novidades por e-mail', 'Só se você marcar a caixa. Para parar, é só desmarcar aqui.'],
  ['Mudar ou apagar', 'Mude quando quiser em ☁︎ › Sobre você. Para apagar, peça em “Mandar sugestão”.']];
const PK = () => 'calisto.perfil2.' + (user && user.uid), jaFoi = () => { try { localStorage.setItem(PK(), '1'); } catch (e) {} };
const BP = 'calisto.banda.perfil'; // o cadastro curto da banda, neste aparelho: o que já foi dito num lugar não é perguntado no outro
// nascimento fica à mão para a ficha e o credenciamento dos shows (banda.js lê)
const guardaCad = p => { try { localStorage.setItem('calisto.cad.' + user.uid, J({ nasc: p.nasc || '' })); } catch (e) {} };
let perfilAtual = null;
async function perfilLe() { const d = await getDoc(doc(db, 'users', user.uid, 'meta', 'perfil')); perfilAtual = d.exists() ? d.data() : {}; if (d.exists()) guardaCad(perfilAtual); return perfilAtual; }
async function perfilBox(primeira) {
  if (!user) return;
  const uid = user.uid;
  if (!perfilAtual) { try { await perfilLe(); } catch (e) { app.toast('Não deu para abrir o seu cadastro agora. Tenta de novo daqui a pouco.'); return; } } // sem ler o que já existe, salvar apagaria
  if (!user || user.uid !== uid) return;
  const bp = docLer(BP), P = { nome: bp.nome || user.displayName || '', nasc: '', cidade: '', uf: '', wa: bp.wa || '', faz: ['músico'], instrumento: '', onde: [], indicou: '', spotify: '', novidades: false };
  for (const k in P) if (perfilAtual[k] !== undefined && (perfilAtual[k] !== '' || !['nome', 'wa'].includes(k))) P[k] = perfilAtual[k];
  let aceito = perfilAtual.aceite === ACEITE_V, mais = false, lendo = false, salvo = false;
  const hoje = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
  const chips = (k, op) => op.map(o => `<button class="mini${(P[k] || []).includes(o) ? ' on' : ''}" data-ch="${k}:${o}">${o}</button>`).join('');
  const html = () => `<p style="color:var(--muted);margin:0 0 10px">O seu cadastro no Calisto, uma vez só. A ficha dos shows é outra. Preencha só o que quiser.</p>
    <label class="pf">Como quer ser chamado<input class="f" id="pfNome" value="${esc(P.nome)}" maxlength="40" autocomplete="name"></label>
    <div class="pf">E-mail<span style="color:var(--ink);overflow-wrap:anywhere">${esc(user.email || '')}</span></div>
    <label class="pf">WhatsApp <input class="f" id="pfWa" type="tel" value="${esc(P.wa)}" maxlength="20" autocomplete="tel" placeholder="DDD e número"></label>
    <label class="pf">Data de nascimento<span class="dtx"><input class="f" id="pfNasc" type="date" required min="1900-01-01" max="${hoje}" value="${esc(P.nasc)}"></span></label>
    <div style="display:grid;grid-template-columns:minmax(0,1fr) 92px;gap:8px"><label class="pf">Cidade<input class="f" id="pfCid" value="${esc(P.cidade)}" maxlength="60" autocomplete="address-level2"></label>
      <label class="pf">Estado<select class="f" id="pfUf" style="-webkit-appearance:none;appearance:none;height:100%;min-height:44px;box-sizing:border-box;background:transparent;border:1px solid var(--line);border-radius:12px;color:var(--ink);padding:0 12px"><option value="">–</option>${UFS.map(u => `<option${u === P.uf ? ' selected' : ''}>${u}</option>`).join('')}</select></label></div>
    <details id="pfMais" style="margin:2px 0 12px"${mais ? ' open' : ''}><summary style="cursor:pointer;padding:8px 0;color:var(--accent);font-weight:600">Mais sobre você na música</summary>
      <div class="pf">O que você faz<div class="chips">${chips('faz', ['músico', 'professor', 'produtor', 'compositor'])}</div></div>
      <label class="pf">Instrumento<input class="f" id="pfInst" value="${esc(P.instrumento)}" maxlength="60" placeholder="Ex.: violão e voz"></label>
      <div class="pf">Onde vai usar<div class="chips">${chips('onde', ['celular', 'iPad', 'computador'])}</div></div>
      <label class="pf">Quem indicou<input class="f" id="pfInd" value="${esc(P.indicou)}" maxlength="60"></label>
      <label class="pf">E-mail do seu Spotify <small>(para liberar o Spotify no Calisto)</small><input class="f" id="pfSpo" type="email" value="${esc(P.spotify)}" maxlength="120"></label></details>
    <label class="pfchk"><input type="checkbox" id="pfAce"${aceito ? ' checked' : ''}><span>Li e aceito como o Calisto cuida dos meus dados.</span></label>
    <button data-a="ler" style="display:block;text-align:left;background:none;border:0;color:var(--accent);padding:6px 0 10px 28px;min-height:40px;font-weight:600">${lendo ? 'Fechar o texto' : 'Ler o texto (30 segundos)'}</button>
    ${lendo ? `<div id="pfTxt" style="border:1px solid var(--line);border-radius:12px;padding:10px 12px;margin-bottom:12px;font-size:.9rem">${ACEITE.map(([t, x]) => `<p style="margin:0 0 8px"><b>${t}.</b> ${x}</p>`).join('')}</div>` : ''}
    <label class="pfchk"><input type="checkbox" id="pfNov"${P.novidades ? ' checked' : ''}><span>Quero receber novidades do Calisto por e-mail. <small style="color:var(--muted)">(opcional)</small></span></label>
    <div style="display:flex;gap:8px;margin-top:14px"><button class="primary" data-a="ok" style="flex:1;min-height:46px">Salvar</button>${primeira ? '<button data-a="pular">Agora não</button>' : ''}</div>`;
  const $i = id => document.getElementById(id), v = id => $i(id).value.trim();
  const ler = () => { Object.assign(P, { nome: v('pfNome'), nasc: $i('pfNasc').value, cidade: v('pfCid'), uf: $i('pfUf').value, wa: v('pfWa'), instrumento: v('pfInst'), indicou: v('pfInd'), spotify: v('pfSpo'), novidades: $i('pfNov').checked }); aceito = $i('pfAce').checked; mais = $i('pfMais').open; };
  const pinta = () => { const m = $i('mBody'), y = m.parentNode.scrollTop; m.innerHTML = html(); m.parentNode.scrollTop = y; };
  const grava = async dados => { await Promise.race([setDoc(doc(db, 'users', uid, 'meta', 'perfil'), Object.assign({}, dados, { u: serverTimestamp() }), { merge: true }), new Promise((_, n) => setTimeout(() => n(new Error('demorou')), 12000))]); perfilAtual = Object.assign({}, perfilAtual, dados); };
  app.modal('Sobre você', html(), async e => {
    const c = e.target.closest('[data-ch]');
    if (c) { ler(); const [k, x] = c.dataset.ch.split(':'); P[k] = (P[k] || []).includes(x) ? P[k].filter(y => y !== x) : [...(P[k] || []), x]; pinta(); return; }
    const a = e.target.closest('[data-a]'); if (!a) return;
    if (a.dataset.a === 'ler') { ler(); lendo = !lendo; pinta(); return; }
    if (a.dataset.a === 'pular') { app.close(); return; }
    const ruim = $i('pfNasc').validity; ler();
    if (ruim.badInput || ruim.rangeOverflow || ruim.rangeUnderflow) { app.toast('Confira a data de nascimento'); return; }
    const nd = P.wa.replace(/\D/g, '').length; if (P.wa && (nd < 10 || nd > 13)) { app.toast('Confira o WhatsApp: DDD e número'); return; }
    if (!aceito) { app.toast('Para salvar, marque o aceite'); $i('pfAce').scrollIntoView({ block: 'center' }); return; }
    const antes = perfilAtual, dados = Object.assign({}, P, { email: user.email || '' });
    if (antes.aceite !== ACEITE_V) Object.assign(dados, { aceite: ACEITE_V, aceiteEm: serverTimestamp() });
    if (!!antes.novidades !== P.novidades) dados.novidadesEm = serverTimestamp();
    a.disabled = true; a.textContent = 'Salvando…';
    if (navigator.onLine === false) { a.disabled = false; a.textContent = 'Salvar'; app.toast('Sem internet agora. Tenta de novo quando conectar.'); return; }
    try { await grava(dados); } catch (x) { console.warn('Calisto perfil', x); a.disabled = false; a.textContent = 'Salvar'; app.toast('Não deu para salvar agora. Tenta de novo daqui a pouco.'); return; }
    if (!user || user.uid !== uid) return;
    salvo = true; jaFoi(); guardaCad(P);
    const b = docLer(BP); if ((P.nome && !b.nome) || (P.wa && (!b.wa || P.wa !== antes.wa))) { try { localStorage.setItem(BP, J(Object.assign({ func: '' }, b, { nome: b.nome || P.nome, wa: P.wa || b.wa || '' }))); } catch (x) {} }
    if (a.isConnected) app.close(); app.toast('Cadastro salvo. Obrigado!');
  }, () => { if (!primeira || salvo || !user || user.uid !== uid) return; jaFoi(); grava({ pulou2: ACEITE_V }).catch(x => console.warn('Calisto perfil', x)); }, 'Fechar'); // fechar de qualquer jeito na 1ª vez vale como "Agora não"
}
async function perfilPrimeiraVez() {
  try { if (localStorage.getItem(PK())) return; } catch (e) {}
  try { const p = await perfilLe(); if (p.aceite === ACEITE_V || p.pulou2 === ACEITE_V) { jaFoi(); return; } } catch (e) { return; }
  try { if (Date.now() - (+localStorage.getItem('calisto.chegou') || 0) < 864e5) return; } catch (e) {} // 02/01/2027: chegou por um link hoje e já respondeu a ficha
  const tenta = (n) => { if (!user) return; if (document.getElementById('modal').hidden && document.getElementById('editor').hidden && !document.getElementById('palcoFs') && (!document.getElementById('coach') || document.getElementById('coach').hidden)) perfilBox(true); else if (n < 20) setTimeout(() => tenta(n + 1), 3000); };
  setTimeout(() => tenta(0), 2500);
}
onAuthStateChanged(auth, u => { user = u && !u.isAnonymous ? u : null; /* 06/12: login invisível (modo banda) nunca vira conta */ perfilAtual = null; listen(); if (user) { sync(); perfilPrimeiraVez(); } else show('out'); });
