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
  btn.title = { out: 'Entrar para sincronizar Mac e celular', sync: 'Sincronizando', ok: 'Sincronizado', off: 'Sem internet: salvo no aparelho, sincroniza depois' }[s];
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

async function sync(manual) {
  if (!user) return;
  if (busy) { again = true; return; }
  busy = true; show('sync');
  try {
    await pull();
    let n = await push(); for (const D of DOCS) n += await docSync(D);
    try { await histSync(); } catch (e) { console.warn('Calisto histórico', e); }
    lastOk = Date.now(); show('ok');
    if (manual) app.toast(n ? `Sincronizado (${n} mudança${n > 1 ? 's' : ''} enviada${n > 1 ? 's' : ''})` : 'Tudo sincronizado');
  } catch (e) {
    console.warn('Calisto sync', e);
    show('off');
    if (manual) app.toast(navigator.onLine ? 'Não deu para sincronizar agora. Tenta de novo daqui a pouco.' : 'Sem internet: está tudo salvo no aparelho.');
  } finally {
    busy = false;
    if (again) { again = false; setTimeout(sync, 300); }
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
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sync(); });
addEventListener('online', () => sync());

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
    <p style="color:var(--muted);margin:0 0 ${temGoogle() ? 12 : 4}px">${{ ok: 'Sincronizado', sync: 'Sincronizando…', off: 'Sem internet: salvo no aparelho' }[status] || ''} · última vez às ${t}</p>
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
    if (a.dataset.a === 'perfil') { app.close(); setTimeout(perfilBox, 300); }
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
// ---------- 20/11: "sobre você", uma vez, logo depois do primeiro login (pulável) ----------
const PK = () => 'calisto.perfil.' + (user && user.uid);
let perfilAtual = null;
async function perfilBox() {
  if (!user) return;
  if (!perfilAtual) { try { const d = await getDoc(doc(db, 'users', user.uid, 'meta', 'perfil')); perfilAtual = d.exists() ? d.data() : {}; } catch (e) { perfilAtual = {}; } }
  const P = Object.assign({ nome: '', faz: ['músico'], instrumento: '', onde: [], indicou: '', spotify: '', novidades: false }, perfilAtual);
  const chips = (k, op) => op.map(o => `<button class="mini${(P[k] || []).includes(o) ? ' on' : ''}" data-ch="${k}:${o}">${o}</button>`).join('');
  const html = () => `<p style="color:var(--muted);margin:0 0 10px">Leva 20 segundos. Tudo opcional.</p>
    <label class="pf">Como quer ser chamado<input class="f" id="pfNome" value="${esc(P.nome)}" maxlength="60"></label>
    <div class="pf">O que você faz<div class="chips">${chips('faz', ['músico', 'professor', 'produtor', 'compositor'])}</div></div>
    <label class="pf">Instrumento<input class="f" id="pfInst" value="${esc(P.instrumento)}" maxlength="60" placeholder="Ex.: violão e voz"></label>
    <div class="pf">Onde vai usar<div class="chips">${chips('onde', ['celular', 'iPad', 'computador'])}</div></div>
    <label class="pf">Quem indicou<input class="f" id="pfInd" value="${esc(P.indicou)}" maxlength="60"></label>
    <label class="pf">E-mail do seu Spotify <small>(para o Gui liberar o Spotify no Calisto)</small><input class="f" id="pfSpo" type="email" value="${esc(P.spotify)}" maxlength="120" placeholder="Opcional"></label>
    <label class="pfchk"><input type="checkbox" id="pfNov" ${P.novidades ? 'checked' : ''}> Quero receber novidades do Calisto por e-mail (dá para sair quando quiser).</label>
    <p style="color:var(--muted);font-size:.8rem;margin:8px 0 12px">Seus dados ficam na sua conta e servem só para melhorar o app. Para apagar, peça em “Mandar sugestão”. Lei Geral de Proteção de Dados (LGPD).</p>
    <div style="display:flex;gap:8px"><button class="primary" data-a="ok" style="flex:1;min-height:46px">Salvar</button><button data-a="pular">Pular</button></div>`;
  const ler = () => { P.nome = document.getElementById('pfNome').value.trim(); P.instrumento = document.getElementById('pfInst').value.trim(); P.indicou = document.getElementById('pfInd').value.trim(); P.spotify = document.getElementById('pfSpo').value.trim(); P.novidades = document.getElementById('pfNov').checked; };
  const grava = async (dados) => { try { localStorage.setItem(PK(), '1'); } catch (e) {} try { await setDoc(doc(db, 'users', user.uid, 'meta', 'perfil'), Object.assign({}, dados, { u: serverTimestamp() })); perfilAtual = dados; } catch (e) { console.warn('Calisto perfil', e); } };
  app.modal('Sobre você', html(), async e => {
    const c = e.target.closest('[data-ch]');
    if (c) { ler(); const [k, v] = c.dataset.ch.split(':'); P[k] = (P[k] || []).includes(v) ? P[k].filter(x => x !== v) : [...(P[k] || []), v]; document.getElementById('mBody').innerHTML = html(); return; }
    const a = e.target.closest('[data-a]'); if (!a) return;
    if (a.dataset.a === 'pular') { app.close(); if (!perfilAtual || !Object.keys(perfilAtual).length) grava({ pulou: true }); return; }
    ler(); app.close(); await grava({ nome: P.nome, faz: P.faz, instrumento: P.instrumento, onde: P.onde, indicou: P.indicou, spotify: P.spotify, novidades: P.novidades }); app.toast('Obrigado!');
  }, null, 'Fechar');
}
async function perfilPrimeiraVez() {
  try { if (localStorage.getItem(PK())) return; } catch (e) {}
  try { const d = await getDoc(doc(db, 'users', user.uid, 'meta', 'perfil')); if (d.exists()) { perfilAtual = d.data(); try { localStorage.setItem(PK(), '1'); } catch (e) {} return; } } catch (e) { return; }
  const tenta = (n) => { if (!user) return; if (document.getElementById('modal').hidden && document.getElementById('editor').hidden && (!document.getElementById('coach') || document.getElementById('coach').hidden)) perfilBox(); else if (n < 20) setTimeout(() => tenta(n + 1), 3000); };
  setTimeout(() => tenta(0), 2500);
}
onAuthStateChanged(auth, u => { user = u && !u.isAnonymous ? u : null; /* 06/12: login invisível (modo banda) nunca vira conta */ perfilAtual = null; listen(); if (user) { sync(); perfilPrimeiraVez(); } else show('out'); });
