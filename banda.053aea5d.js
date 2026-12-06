// Calisto · modo banda (06/12/2026). Módulo separado, como o sync.js e o spotify.js. Só entra na versão oficial (montar-site.py).
// Quem criou o set (dono, com login): transforma uma playlist num set de banda, escreve as Informações do show e manda o link.
// O set vai para a nuvem em bandas/{código}: só o necessário para tocar (músicas do set, ordem, blocos/falas, tom e capo do show).
// O que o dono muda na playlist chega sozinho para a banda. A biblioteca do dono nunca sobe inteira.
// Nuvem:  bandas/{cod}            = {v, dono, donoNome, ativo, admins:[uid], info:{...}, set:{nome, seq:[{s}|{b}|{f}], tr:{id}, cp:{id}}, songs:{id:{...}}, u}
//         bandas/{cod}/notas/{id} = anotações para a banda toda (autor, nome, song, txt, u)
//         bandas/{cod}/abriu/{uid}= quem abriu o link e quando (nome, u, conta: entrou com o Google)
// Etapa 4: admin = músico que entrou com a conta do Google pelo link e foi marcado pelo dono. Mexe na setlist (ordem, tom, tirar);
//          grava set.por (nome de quem mexeu). O Calisto do dono vigia o set e puxa essas mudanças para a playlist antes de mandar de novo.
import { initializeApp, getApps, getApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth, onAuthStateChanged, signInAnonymously, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, signOut } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { getFirestore, doc, setDoc, updateDoc, deleteDoc, getDocs, addDoc, collection, serverTimestamp, writeBatch, onSnapshot } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

const CFG = {
  apiKey: 'AIzaSyBuAc6ADu1qf5RIIGPdY_oB_jHRGCB5WXs',
  authDomain: 'calisto-15d91.firebaseapp.com',
  projectId: 'calisto-15d91',
  storageBucket: 'calisto-15d91.firebasestorage.app',
  messagingSenderId: '669364392592',
  appId: '1:669364392592:web:d47db6a90f572aa19f3e15'
};
const app = await (window.calistoReady || Promise.resolve(window.calistoApp));
if (!app) throw new Error('Calisto: app não encontrado');
const VISITA = window.calistoBandaCod || '';

const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const base = () => location.origin + location.pathname.replace(/index\.html$/, '');
const hora = ms => new Date(ms).toLocaleString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const https = u => /^https:\/\//i.test(String(u || '').trim()) ? String(u).trim() : '';
const canon = o => Array.isArray(o) ? '[' + o.map(canon).join(',') + ']' : o && typeof o === 'object' ? '{' + Object.keys(o).sort().map(k => JSON.stringify(k) + ':' + canon(o[k])).join(',') + '}' : JSON.stringify(o);
const hashStr = str => { let h = 0x811c9dc5; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
const hashSet = set => hashStr(canon(set || {}));
// a sequência do set (músicas, blocos, falas) vira itens + cortes, no formato das playlists do Calisto
function seqParaPl(seq, temSong) {
  const ids = [], cuts = []; let i = 0;
  for (const x of seq || []) {
    if (x.s) { if (temSong(x.s) && !ids.includes(x.s)) { ids.push(x.s); i++; } }
    else if (x.b != null) cuts.push({ i, n: String(x.b) });
    else if (x.f != null) cuts.push({ i, n: String(x.f), f: 1 });
  }
  return { ids, cuts };
}

if (!VISITA) dono(); else visita(VISITA);

// ---------- anotações no topo da música: "só para mim" (no aparelho, prefs[id].mn) ou "para a banda toda" (nuvem) ----------
function notasDe({ db, uid, nome, codDe, chefe, padrao }) {
  const mapa = {}, subs = {};
  function ouvir(cod) {
    if (subs[cod]) return;
    subs[cod] = onSnapshot(collection(db, 'bandas', cod, 'notas'), q => {
      const L = []; q.forEach(d => L.push(Object.assign({ id: d.id }, d.data())));
      mapa[cod] = L.sort((a, b) => (a.u ? a.u.toMillis() : Date.now()) - (b.u ? b.u.toMillis() : Date.now())); app.avisos();
    }, e => console.warn('Calisto notas', e));
  }
  function lista(songId, plId) {
    const out = [], mn = ((app.state().prefs[songId] || {}).mn) || [];
    mn.forEach((t, i) => out.push({ id: 'm:' + songId + ':' + i, txt: t, quem: 'Só para mim', meu: true, del: true }));
    const cod = codDe(plId);
    if (cod && mapa[cod]) mapa[cod].filter(n => n.song === songId).forEach(n => out.push({ id: 'b:' + cod + ':' + n.id, txt: n.txt, quem: 'Banda · ' + (n.nome || ''), del: n.autor === uid() || chefe(cod) }));
    return out;
  }
  async function apagar(id) {
    const [t, a, b] = id.split(':');
    if (t === 'm') { const P = app.state().prefs, p = P[a]; if (p && p.mn) { p.mn.splice(+b, 1); if (!p.mn.length) delete p.mn; app.save(); app.avisos(); } return; }
    try { await deleteDoc(doc(db, 'bandas', a, 'notas', b)); } catch (e) { app.toast(navigator.onLine ? 'Não deu para apagar agora.' : 'Sem internet agora.'); }
  }
  function nova(song, plId) {
    const cod = codDe(plId); let para = cod ? padrao : 'me';
    const op = () => cod ? `<div class="row" style="margin:8px 0">${[['me', 'Só para mim', 'ninguém mais vê'], ['band', 'Para a banda toda', 'aparece no celular de todos']].map(([k, n, d]) => `<button class="${para === k ? 'on' : ''}" data-para="${k}" style="flex:1;text-align:left;padding:8px 10px">${n}<br><small style="opacity:.75">${d}</small></button>`).join('')}</div>` : '';
    app.modal('Anotação · ' + song.title, `<textarea class="f" id="bnT" rows="3" maxlength="500" placeholder="Ex.: batera entra no 2º verso"></textarea><div id="bnOp">${op()}</div><button class="big primary" data-a="ok">Salvar <span>›</span></button>`, async e => {
      const c = e.target.closest('[data-para]'); if (c) { para = c.dataset.para; document.getElementById('bnOp').innerHTML = op(); return; }
      if (!e.target.closest('[data-a="ok"]')) return;
      const txt = (document.getElementById('bnT').value || '').trim().slice(0, 500); if (!txt) { app.toast('Escreva a anotação primeiro'); return; }
      if (para === 'me') { const P = app.state().prefs; P[song.id] = P[song.id] || {}; P[song.id].mn = (P[song.id].mn || []).concat(txt); app.save(); app.close(); app.avisos(); return; }
      try { await addDoc(collection(db, 'bandas', cod, 'notas'), { autor: uid(), nome: nome().slice(0, 60), song: song.id, txt, u: serverTimestamp() }); app.close(); app.toast('Anotação mandada para a banda'); }
      catch (x) { app.toast(navigator.onLine ? 'Não deu para mandar agora.' : 'Sem internet agora.'); }
    }, null, 'Cancelar');
    setTimeout(() => { const t = document.getElementById('bnT'); if (t) t.focus(); }, 80);
  }
  return { ouvir, lista, apagar, nova };
}

// ---------- aparelho do músico: abriu o link ?banda=CÓDIGO (sem conta: login invisível só deste link) ----------
async function visita(cod) {
  const fb = initializeApp(CFG, 'banda'), auth = getAuth(fb), db = getFirestore(fb); // app separado: nunca mexe no login do Calisto de quem abriu
  const st = document.createElement('style');
  st.textContent = `#bdHome{padding:14px 14px calc(30px + env(safe-area-inset-bottom,0px));max-width:760px;margin:0 auto}
#bdHome h1{font-size:1.5rem;margin:6px 0 2px;line-height:1.15}#bdHome .bddr{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:4px 14px;margin:12px 0}
#bdHome .bddr summary{cursor:pointer;font-weight:700;padding:10px 0;display:flex;justify-content:space-between;gap:10px}#bdHome .bddr summary small{color:var(--muted);font-weight:500}
#bdHome .bdi{padding:6px 0;border-top:1px solid var(--line)}#bdHome .bdi small{color:var(--muted);font-size:.8rem}#bdHome .bdi div{white-space:pre-wrap}#bdHome .bdi a{color:var(--accent)}
#bdHome .btn{flex:1;display:flex;align-items:center;justify-content:center;min-height:48px;border-radius:12px;border:1px solid var(--line);background:var(--panel);color:var(--ink);text-decoration:none;font-weight:700}#bdHome .btn.sp{color:#1ed760}
#bdHome .bdlist{list-style:none;margin:8px 0;padding:0}#bdHome .bdlist li{display:flex;align-items:center;gap:10px;border-bottom:1px solid var(--line)}
#bdHome .bdlist .open{flex:1;padding:12px 2px;cursor:pointer}#bdHome .bdlist .t{font-weight:700}#bdHome .bdlist .a{color:var(--muted);font-size:.85rem}#bdHome .bdlist .k{color:var(--chord);font-weight:700;white-space:nowrap}
#bdHome .bdblk{color:var(--accent);font-weight:800;letter-spacing:.06em;text-transform:uppercase;font-size:.85rem;padding:16px 0 4px;border-bottom:2px solid var(--accent)!important}
#bdHome .bdfala{font-style:italic;padding:8px 0;color:var(--ink);opacity:.9}#bdHome .bdfim{margin-top:18px}#bdHome .bdfim a{color:var(--accent)}
#bdHome .btn.pri{background:var(--accent);color:#1a1208;border-color:var(--accent)}#bdHome button.btn{font:inherit;font-weight:700}
#bdHome .bded{display:block!important;padding:8px 0}#bdHome .bded .t{font-weight:700}#bdHome .bded .a{color:var(--muted);font-size:.85rem}
#bdHome .bded .ctl{display:flex;gap:6px;align-items:center;margin-top:6px;flex-wrap:wrap}#bdHome .bded .ctl button{min-width:42px;min-height:40px;border-radius:10px;border:1px solid var(--line);background:var(--panel);color:var(--ink);font:inherit;font-weight:700}
#bdHome .bded .ctl .k{min-width:44px;text-align:center}#bdHome .bded .ctl .sp{flex:1}#bdHome .bded .ctl .rm{color:var(--danger)}
#bdHome .bded.blk .t{color:var(--accent);text-transform:uppercase;letter-spacing:.06em}#bdHome .bded.fl .t{font-style:italic;font-weight:500}
#bdHome .bdconta{margin-top:14px;border-top:1px solid var(--line);padding-top:10px}`;
  document.head.appendChild(st);
  const home = document.createElement('section'); home.id = 'bdHome';
  document.body.insertBefore(home, document.getElementById('stage'));
  home.innerHTML = '<p class="spnote" style="padding:40px 4px">Abrindo o set da banda…</p>';

  const NK = 'calisto.banda.nome', IK = 'calisto.banda.inst', DK = 'calisto.banda.' + cod + '.set', VK = 'calisto.banda.' + cod + '.cp';
  const ler = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
  const por = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  const meuNome = () => ler(NK, '') || '';
  let D = null, u = null, infoAberta = false, sig = '', pediu = false, ed = null; // ed = setlist em edição (admin)
  const conta = () => !!(u && !u.isAnonymous);
  const souAdmin = () => !!(conta() && D && (D.dono === u.uid || (D.admins || []).includes(u.uid)));
  const nomeConta = () => (u && (u.displayName || (u.email || '').split('@')[0])) || '';
  const notas = notasDe({ db, uid: () => u && u.uid, nome: () => meuNome() || nomeConta() || 'Sem nome', codDe: () => cod, chefe: () => !!(D && u && (D.admins || []).includes(u.uid)), padrao: 'me' });
  window.calistoBanda = { visita: true, notas: notas.lista, podeNota: () => true, novaNota: notas.nova, apagarNota: notas.apagar, changed() {} };

  // aplica o set no espaço separado do aparelho: músicas, ordem, blocos/falas, tom e capo do show (o capo que o músico mudou fica)
  function aplicar() {
    const S = app.state(), seq = (D.set && D.set.seq) || [], so = D.songs || {}, inst = ler(IK, '');
    const ids = seq.filter(x => x.s && so[x.s]).map(x => x.s), cuts = []; let i = 0;
    for (const x of seq) { if (x.s) { if (so[x.s]) i++; } else if (x.b != null) cuts.push({ i, n: String(x.b) }); else if (x.f != null) cuts.push({ i, n: String(x.f), f: 1 }); }
    const songs = ids.map(id => Object.assign({ id }, so[id])), last = ler(VK, {}), prefs = {};
    for (const id of ids) {
      const p = Object.assign({}, S.prefs[id]), cp = (D.set.cp || {})[id] || 0;
      p.tr = (D.set.tr || {})[id] || 0;
      if (p.c == null || p.c === last[id]) p.c = cp; last[id] = cp;
      if (p.vmd == null) { p.vmd = 1; if (/bateria|percuss/i.test(inst)) p.vm = 'le'; } // bateria abre em "Só letra" (uma vez; depois vale o que ele escolher)
      prefs[id] = p;
    }
    por(VK, last);
    const novo = JSON.stringify([songs, cuts, D.set.tr, D.set.cp]);
    app.apply({ songs, pls: [{ id: 'banda', name: (D.info && D.info.nome) || D.set.nome || 'Set da banda', items: ids, cuts }], prefs });
    if (sig && sig !== novo) app.reshow(); sig = novo;
  }
  function desenhar() {
    if (ed && !souAdmin()) ed = null;
    if (ed) return desenharEd();
    const I = D.info || {}, seq = (D.set && D.set.seq) || [], so = D.songs || {}, tr = D.set.tr || {}, cp = D.set.cp || {};
    let n = 0;
    const linhas = seq.map(x => {
      if (x.s) { const s = so[x.s]; if (!s) return ''; const k = app.key(s.key, tr[x.s] || 0) || ''; return `<li><div class="open" data-bdi="${n++}"><div class="t">${n}. ${esc(s.title)}</div><div class="a">${esc(s.artist)}</div></div><span class="k">${esc(k)}${cp[x.s] ? ' · capo ' + cp[x.s] : ''}</span></li>`; }
      if (x.b != null) return `<li class="bdblk">${esc(x.b)}</li>`;
      if (x.f != null) return `<li class="bdfala">💬 ${esc(x.f)}</li>`;
      return '';
    }).join('');
    const campo = (k, nm) => I[k] ? `<div class="bdi"><small>${nm}</small><div>${esc(I[k])}</div></div>` : '';
    const mapa = (k, nm) => I[k] ? `<div class="bdi"><small>${nm}</small><div><a href="https://maps.google.com/?q=${encodeURIComponent(I[k])}" target="_blank" rel="noopener">${esc(I[k])}</a></div></div>` : ''; /* 07/12: ponto de encontro também abre no Maps */
    const end = mapa('end', 'Endereço');
    const info = ['data', 'hor', 'enc', 'end', 'form', 'fig', 'contato', 'obs'].some(k => I[k]);
    const wa = https(I.wa), sp = https(I.spotify);
    home.innerHTML = `<h1>🎸 ${esc(I.nome || D.set.nome || 'Set da banda')}</h1>
      <div class="spnote">Enviado por ${esc(D.donoNome || '')}${meuNome() ? ` · você: <b style="color:var(--ink)">${esc(meuNome())}</b> <button class="mini" data-bd="nome">trocar</button>` : ''}</div>
      ${info ? `<details class="bddr"${infoAberta ? ' open' : ''}><summary>Informações do show<small>${esc(I.data || '')}</small></summary>${campo('data', 'Data')}${campo('hor', 'Horários')}${mapa('enc', 'Ponto de encontro')}${end}${campo('form', 'Formação')}${campo('fig', 'Figurino')}${campo('contato', 'Contato')}${campo('obs', 'Observações')}</details>` : ''}
      ${wa || sp ? `<div class="row">${wa ? `<a class="btn" href="${esc(wa)}" target="_blank" rel="noopener">💬 Grupo da banda</a>` : ''}${sp ? `<a class="btn sp" href="${esc(sp)}" target="_blank" rel="noopener">Ouvir no Spotify</a>` : ''}</div>` : ''}
      ${souAdmin() ? `<div class="row" style="margin-top:12px"><button class="btn pri" data-bd="editar">✏️ Editar setlist</button></div><p class="spnote">Você é admin: muda a ordem, os tons e tira músicas. Chega para toda a banda.${D.set.por ? ' Última mudança: ' + esc(D.set.por) + '.' : ''}</p>`
        : `<p class="spnote" style="margin-top:12px">🔒 A ordem é de quem criou o set. Toque numa música para tocar.</p>`}
      <ul class="bdlist">${linhas || '<li class="bdfala">Set vazio por enquanto.</li>'}</ul>
      <div class="row" style="margin-top:14px"><button class="btn" data-bd="addmeu">➕ Adicionar ao meu Calisto</button></div>
      <div class="bdconta spnote">${!conta() ? `Vai ajudar a montar o set? <button class="mini" data-bd="entrar">Entrar com Google</button> e peça para quem criou o set te marcar como admin.`
        : souAdmin() ? `Admin · ${esc(nomeConta())} <button class="mini" data-bd="sair">Sair</button>`
        : `Você entrou como <b style="color:var(--ink)">${esc(nomeConta())}</b>. Falta quem criou o set te marcar como admin (em Modo banda › Banda › Quem abriu). <button class="mini" data-bd="sair">Sair</button>`}</div>
      <p class="spnote bdfim">Quer o Calisto completo, com as suas músicas? <a href="${esc(base())}" target="_blank" rel="noopener">Conheça o Calisto</a></p>`;
  }

  // ---------- admin: editar a setlist (ordem, tom, tirar) ----------
  function abrirEd() { ed = { seq: JSON.parse(JSON.stringify(D.set.seq || [])), tr: Object.assign({}, D.set.tr || {}), fora: [] }; desenhar(); scrollTo(0, 0); }
  function desenharEd() {
    const so = D.songs || {}, cp = D.set.cp || {}; let n = 0;
    const linhas = ed.seq.map((x, i) => {
      const mv = `<button data-e="mu:${i}" aria-label="Subir">↑</button><button data-e="md:${i}" aria-label="Descer">↓</button><span class="sp"></span><button class="rm" data-e="rm:${i}" aria-label="Tirar">✕</button>`;
      if (x.s) { const s = so[x.s]; if (!s) return ''; n++; const t = ed.tr[x.s] || 0;
        return `<li class="bded"><div class="t">${n}. ${esc(s.title)}</div><div class="a">${esc(s.artist)}${cp[x.s] ? ' · capo ' + cp[x.s] : ''}</div><div class="ctl"><button data-e="tn:${i}" aria-label="Meio tom abaixo">−</button><b class="k">${esc(app.key(s.key, t) || '—')}</b><button data-e="tp:${i}" aria-label="Meio tom acima">+</button>${mv}</div></li>`; }
      if (x.b != null) return `<li class="bded blk"><div class="t">${esc(x.b)}</div><div class="ctl">${mv}</div></li>`;
      if (x.f != null) return `<li class="bded fl"><div class="t">💬 ${esc(x.f)}</div><div class="ctl">${mv}</div></li>`;
      return '';
    }).join('');
    const fora = ed.fora.map((x, i) => `<li class="bded"><div class="t">${esc(x.s ? (so[x.s] || {}).title || '' : x.b != null ? x.b : '💬 ' + x.f)}</div><div class="ctl"><button data-e="vt:${i}">↺ voltar para o set</button></div></li>`).join('');
    home.innerHTML = `<h1>✏️ Editar setlist</h1><p class="spnote">${esc((D.info && D.info.nome) || D.set.nome || '')}: ordem, tom (− +) e tirar (✕). Só chega para a banda quando você tocar em Salvar.</p>
      <div class="row" style="margin:10px 0"><button class="btn" data-e="cancel">Cancelar</button><button class="btn pri" data-e="save">Salvar para a banda</button></div>
      <ul class="bdlist">${linhas || '<li class="bdfala">Set vazio.</li>'}</ul>
      ${fora ? `<div class="mlab spnote" style="margin-top:14px">Tiradas</div><ul class="bdlist">${fora}</ul>` : ''}
      <div class="row" style="margin:14px 0"><button class="btn" data-e="cancel">Cancelar</button><button class="btn pri" data-e="save">Salvar para a banda</button></div>`;
  }
  async function salvarEd(b) {
    const ids = new Set(ed.seq.filter(x => x.s).map(x => x.s)), tr = {};
    for (const id of ids) tr[id] = ed.tr[id] || 0;
    const set = { nome: D.set.nome || '', seq: ed.seq, tr, cp: D.set.cp || {}, por: (meuNome() || nomeConta() || 'Admin').slice(0, 60) };
    b.disabled = true;
    try { await updateDoc(doc(db, 'bandas', cod), { set, u: serverTimestamp() }); ed = null; app.toast('Setlist salva. Chegou para a banda.'); desenhar(); scrollTo(0, 0); }
    catch (x) { console.warn('Calisto banda admin', x); b.disabled = false; app.toast(navigator.onLine ? 'Não deu para salvar. Confira se você ainda é admin.' : 'Sem internet agora.'); }
  }
  function mexerEd(k, i) {
    const S = ed.seq, x = S[i];
    if (k === 'mu' && i > 0) [S[i - 1], S[i]] = [S[i], S[i - 1]];
    else if (k === 'md' && i < S.length - 1) [S[i + 1], S[i]] = [S[i], S[i + 1]];
    else if (k === 'rm') ed.fora.push(S.splice(i, 1)[0]);
    else if (k === 'vt') S.push(ed.fora.splice(i, 1)[0]);
    else if ((k === 'tp' || k === 'tn') && x && x.s) { let t = (ed.tr[x.s] || 0) + (k === 'tp' ? 1 : -1); t = ((t % 12) + 12) % 12; if (t > 6) t -= 12; ed.tr[x.s] = t; }
    const y = scrollY; desenharEd(); scrollTo(0, y);
  }

  // ---------- entrar com a conta do Google (só para quem vai ser admin; músico comum segue sem conta) ----------
  function entrarConta() {
    const prov = new GoogleAuthProvider(); prov.setCustomParameters({ prompt: 'select_account' });
    const velho = u; if (velho) deleteDoc(doc(db, 'bandas', cod, 'abriu', velho.uid)).catch(() => {}); // a entrada sem conta sai da lista de quem abriu
    signInWithPopup(auth, prov).then(r => { u = r.user; abriu(); desenhar(); app.toast('Pronto. Agora quem criou o set pode te marcar como admin.'); })
      .catch(e => {
        const c = (e && e.code) || '';
        if (/popup-blocked|operation-not-supported/.test(c)) return signInWithRedirect(auth, prov);
        abriu(); if (!/popup-closed|cancelled-popup/.test(c)) app.toast('Não deu para entrar agora. Tente de novo.');
      });
  }
  async function sairConta() {
    ed = null;
    try { await signOut(auth); u = (await signInAnonymously(auth)).user; abriu(); } catch (e) { console.warn('Calisto banda sair', e); }
    desenhar();
  }

  // ---------- Adicionar ao meu Calisto: copia o set (músicas, ordem, blocos, falas, tom e capo do show) para a biblioteca de quem abriu ----------
  function addMeu() {
    if (!D) return;
    const so = D.songs || {}, { ids, cuts } = seqParaPl(D.set.seq, id => !!so[id]), prefs = {};
    const songs = ids.map(id => Object.assign({ id }, so[id]));
    for (const id of ids) { const t = (D.set.tr || {})[id] || 0, c = (D.set.cp || {})[id] || 0; if (t || c) prefs[id] = Object.assign(t ? { tr: t } : {}, c ? { c } : {}); }
    const nome = '🎸 ' + ((D.info && D.info.nome) || D.set.nome || 'Set da banda');
    app.modal('Adicionar ao meu Calisto', `<p style="margin:0 0 10px">O set <b>${esc(nome)}</b> vai para a pasta 🎸 do seu Calisto, com as ${ids.length} músicas, as Informações do show, o tom e o capo. Daí em diante você usa direto do app, sem abrir o link.</p>
      <p class="spnote">Fica <b>ligado</b>: o que a banda mudar chega sozinho, enquanto você estiver na sua conta do Calisto. Se você usa o Calisto instalado na tela de início, entre na sua conta nele para o set aparecer lá também.</p>
      <button class="big primary" data-a="ok">Adicionar e abrir meu Calisto <span>›</span></button>`, e => {
      if (!e.target.closest('[data-a="ok"]')) return;
      por('calisto.receber', { calisto: 'backup', v: 1, rotulo: nome, songs, pls: [Object.assign({ id: 'bd' + Date.now().toString(36), name: nome, items: ids, cuts, lig: cod, ligDono: D.donoNome || '' }, https(D.info && D.info.spotify) ? { spotify: { url: https(D.info.spotify), alheia: 1 } } : {})] /* 07/12: o Spotify do set vem junto, marcado como de outra pessoa */, prefs, singers: [] });
      app.close(); window.open(base(), '_blank');
    }, null, 'Cancelar');
  }
  function fim(apagado) {
    const tinha = !!D || !!ler(DK, null); D = null; por(DK, null);
    if (!tinha) { home.innerHTML = `<h1>🎸 Set da banda</h1><p class="spnote" style="font-size:1rem">Não achei este set. Confira o link com quem mandou.</p>`; return; }
    app.apply({ songs: [], pls: [], prefs: {} }); app.reshow();
    home.innerHTML = `<h1>🎸 Set encerrado</h1><p class="spnote" style="font-size:1rem">${apagado ? 'Quem criou este set apagou o link.' : 'Quem criou este set parou de compartilhar.'} Se precisar, peça o link novo para quem mandou.</p><p class="spnote bdfim">Quer o Calisto completo, com as suas músicas? <a href="${esc(base())}" target="_blank" rel="noopener">Conheça o Calisto</a></p>`;
  }
  const INST = ['Voz', 'Violão', 'Guitarra', 'Baixo', 'Teclado', 'Bateria', 'Percussão', 'Sopro', 'Técnico'];
  function pedirNome(depois) {
    let inst = ler(IK, '');
    const html = () => `<p class="spnote">Só na primeira vez. Aparece para quem mandou o set.</p><input class="f" id="bnN" maxlength="40" placeholder="Seu nome" value="${esc(meuNome())}" autocomplete="name">
      <div class="row" style="margin:10px 0 4px;flex-wrap:wrap">${INST.map(x => `<button class="mini${inst === x ? ' on' : ''}" data-i="${x}">${x}</button>`).join('')}</div>
      <p class="spnote">Bateria e percussão abrem as músicas em "Só letra" (dá para trocar no ⋯ de cada música).</p><button class="big primary" data-a="ok">Abrir o set <span>›</span></button>`;
    app.modal('Quem é você na banda?', html(), e => {
      const c = e.target.closest('[data-i]'); if (c) { const v = document.getElementById('bnN').value; inst = inst === c.dataset.i ? '' : c.dataset.i; document.getElementById('mBody').innerHTML = html(); document.getElementById('bnN').value = v; return; }
      if (!e.target.closest('[data-a="ok"]')) return;
      const v = (document.getElementById('bnN').value || '').trim().slice(0, 40); if (!v) { app.toast('Escreva seu nome'); return; }
      por(NK, v); por(IK, inst); app.close(); depois && depois();
    }, () => depois && depois(), 'Depois');
  }
  const abriu = () => { if (u) setDoc(doc(db, 'bandas', cod, 'abriu', u.uid), Object.assign({ nome: (meuNome() || nomeConta() || 'Sem nome').slice(0, 60), u: serverTimestamp() }, conta() ? { conta: true, email: (u.email || '').slice(0, 80) } : {})).catch(e => console.warn('Calisto abriu', e)); };

  home.addEventListener('click', e => {
    const q = e.target.closest('[data-e]'); if (q && ed) { const [k, i] = q.dataset.e.split(':');
      if (k === 'cancel') { ed = null; desenhar(); } else if (k === 'save') salvarEd(q); else mexerEd(k, +i); return; }
    const b = e.target.closest('[data-bd]'), bd = b && b.dataset.bd;
    if (bd === 'editar') return abrirEd();
    if (bd === 'entrar') return entrarConta();
    if (bd === 'sair') return sairConta();
    if (bd === 'addmeu') return addMeu();
    const o = e.target.closest('[data-bdi]'); if (o && D) { const ids = (D.set.seq || []).filter(x => x.s && (D.songs || {})[x.s]).map(x => x.s); app.tocar(ids, +o.dataset.bdi, 'banda'); return; }
    if (e.target.closest('[data-bd="nome"]')) pedirNome(() => { abriu(); if (D) desenhar(); });
  });
  home.addEventListener('toggle', e => { if (e.target.matches('details.bddr')) infoAberta = e.target.open; }, true);

  // abre na hora com o que já está no aparelho (funciona sem internet depois da 1ª vez)
  const salvo = ler(DK, null);
  if (salvo) { D = Object.assign({}, salvo, { songs: Object.fromEntries(app.state().songs.map(s => [s.id, s])) }); desenhar(); }

  getRedirectResult(auth).catch(e => console.warn('Calisto banda google', e)); // volta do login do Google pelo redirecionamento
  try { u = await new Promise(ok => { const un = onAuthStateChanged(auth, x => { un(); ok(x); }); }); if (!u) u = (await signInAnonymously(auth)).user; }
  catch (e) { console.warn('Calisto banda login', e); if (!D) home.innerHTML = `<h1>🎸 Set da banda</h1><p class="spnote" style="font-size:1rem">${navigator.onLine ? 'Não consegui abrir o set agora. Feche e abra o link de novo.' : 'Sem internet. Conecte uma vez para baixar o set; depois ele fica no celular.'}</p>`; return; }

  onSnapshot(doc(db, 'bandas', cod), snap => {
    if (!snap.exists()) return fim(true);
    const d = snap.data(); if (!d.ativo) return fim(false);
    D = d; por(DK, { info: d.info, set: d.set, donoNome: d.donoNome, admins: d.admins || [] });
    aplicar(); desenhar(); app.avisos();
    if (!pediu) { pediu = true; if (!meuNome()) pedirNome(abriu); else abriu(); } // nome só na 1ª vez, e só se o set existe
  }, e => { console.warn('Calisto banda', e); if (!D) home.innerHTML = `<h1>🎸 Set da banda</h1><p class="spnote" style="font-size:1rem">Não achei este set. Confira o link com quem mandou.</p>`; });
  notas.ouvir(cod);
}

function dono() {
  const fb = getApps().length ? getApp() : initializeApp(CFG); // o mesmo app da sincronização: o login é o mesmo
  const auth = getAuth(fb), db = getFirestore(fb);
  let user = null;
  onAuthStateChanged(auth, u => { user = u && !u.isAnonymous ? u : null; if (user) { agendar(); ligar(); } });

  const linkDe = cod => base() + '?banda=' + cod;
  const novoCod = () => { const A = 'abcdefghijkmnpqrstuvwxyz23456789', r = crypto.getRandomValues(new Uint8Array(10)); return [...r].map(x => A[x % A.length]).join(''); };
  const hash = hashStr;
  const HK = 'calisto.banda.h'; // o que já foi mandado (por código), para só mandar quando mudar
  const lidos = () => { try { return JSON.parse(localStorage.getItem(HK)) || {}; } catch (e) { return {}; } };
  const grava = o => { try { localStorage.setItem(HK, JSON.stringify(o)); } catch (e) {} };
  const SK = 'calisto.banda.s'; // a setlist que está na nuvem e este aparelho já conhece (mandou ou puxou), por código
  const lidosS = () => { try { return JSON.parse(localStorage.getItem(SK)) || {}; } catch (e) { return {}; } };
  const gravaS = (cod, h) => { const o = lidosS(); if (h == null) delete o[cod]; else o[cod] = h; try { localStorage.setItem(SK, JSON.stringify(o)); } catch (e) {} };

  // vigia cada set: quando um admin mexe pela página da banda, a mudança vem para a playlist (ordem, blocos, falas, tons, músicas tiradas)
  const vig = {};
  function vigiar(cod) {
    if (vig[cod]) return vig[cod];
    return vig[cod] = new Promise(ok => {
      let um = false; const pronto = () => { if (!um) { um = true; ok(); } };
      onSnapshot(doc(db, 'bandas', cod), snap => { if (!snap.metadata.hasPendingWrites && snap.exists()) checar(cod, snap.data()); pronto(); }, e => { console.warn('Calisto banda vigiar', e); pronto(); });
      setTimeout(pronto, 5000);
    });
  }
  function checar(cod, d) {
    const p = app.state().pls.find(x => x.banda && x.banda.cod === cod); if (!p || p.banda.parado || !d.ativo || !d.set) return;
    const h = hashSet(d.set), conhecido = lidosS()[cod];
    if (conhecido === undefined || h === conhecido) { gravaS(cod, h); return; }
    gravaS(cod, h);
    if (d.set.por) puxar(p, d.set); // mudou na nuvem e não foi este aparelho: se foi um admin, traz para a playlist
  }
  function puxar(p, set) {
    const S = app.state(), P = S.prefs, tem = new Set(p.items), { ids, cuts } = seqParaPl(set.seq, id => tem.has(id));
    app.snap('mudança do admin no set');
    for (const id of ids) { // o tom da playlist mora no tom da artista da playlist ou no meu tom (o Calisto não tem tom por playlist)
      const t = (set.tr || {})[id] || 0; if (t === (app.pl.tr(p, id) || 0)) continue;
      const pf = P[id] = P[id] || {};
      if (p.singer && pf.v && pf.v[p.singer] != null) pf.v[p.singer] = t; else pf.tr = t;
    }
    p.items = ids; if (cuts.length) p.cuts = cuts; else delete p.cuts;
    app.save(); app.redraw(); app.toast(`${set.por || 'Um admin'} mudou a setlist de "${p.name}"`, true);
  }

  // o set como a banda vai ver: só as músicas desta playlist
  function conteudo(p) {
    const S = app.state(), by = new Map(S.songs.map(s => [s.id, s])), C = app.pl.cuts(p);
    const seq = [], songs = {}, tr = {}, cp = {};
    const corte = c => seq.push(c.f ? { f: String(c.n) } : { b: String(c.n) });
    p.items.forEach((id, oi) => {
      C.forEach(c => { if (c.i === oi) corte(c); });
      const s = by.get(id); if (!s || songs[id]) return;
      seq.push({ s: id });
      songs[id] = Object.assign({ title: s.title || '', artist: s.artist || '', key: s.key || '', capo: s.capo || 0, text: s.text || '', dur: s.dur || 0 }, s.afin ? { afin: s.afin } : {});
      tr[id] = app.pl.tr(p, id) || 0; cp[id] = app.pl.capo(p, s) || 0;
    });
    C.forEach(c => { if (c.i >= p.items.length) corte(c); });
    return { set: { nome: p.name, seq, tr, cp }, songs };
  }
  const infoDe = p => Object.assign({ nome: p.name }, p.banda.info || {}, p.spotify && p.spotify.url ? { spotify: p.spotify.url } : {});

  let timer = 0, enviando = false, deNovo = false; /* 07/12: mudança que chega durante um envio manda de novo no fim (antes se perdia) */
  function agendar() { clearTimeout(timer); timer = setTimeout(enviarTudo, 2500); }
  async function enviarTudo() {
    if (!user) return; if (enviando) { deNovo = true; return; } enviando = true; deNovo = false;
    try {
      const h0 = lidos();
      for (const p of app.state().pls) {
        if (!p.banda || !p.banda.cod || p.banda.parado) continue;
        notas.ouvir(p.banda.cod);
        await vigiar(p.banda.cod); // antes de mandar, puxa o que um admin mudou (senão o envio passaria por cima)
        if (!p.banda || p.banda.parado) continue;
        const c = conteudo(p), info = infoDe(p), h = hash(JSON.stringify([c, info]));
        if (h0[p.banda.cod] === h) continue;
        gravaS(p.banda.cod, hashSet(c.set));
        await updateDoc(doc(db, 'bandas', p.banda.cod), { v: 1, ativo: true, info, set: c.set, songs: c.songs, u: serverTimestamp() }); // updateDoc troca cada campo inteiro (música tirada do set some da nuvem)
        h0[p.banda.cod] = h; grava(h0); p.banda.enviado = Date.now();
      }
    } catch (e) { console.warn('Calisto banda', e); }
    finally { enviando = false; if (deNovo) agendar(); }
  }

  async function criar(p) {
    const cod = novoCod(), c = conteudo(p);
    const nome = (user.displayName || (user.email || '').split('@')[0] || 'Calisto');
    p.banda = { cod, info: { nome: p.name } };
    gravaS(cod, hashSet(c.set));
    await setDoc(doc(db, 'bandas', cod), { v: 1, dono: user.uid, donoNome: nome, ativo: true, admins: [], info: infoDe(p), set: c.set, songs: c.songs, u: serverTimestamp() });
    const h0 = lidos(); h0[cod] = hash(JSON.stringify([c, infoDe(p)])); grava(h0);
    p.banda.enviado = Date.now(); app.save(); app.redraw();
  }

  async function quemAbriu(cod) {
    try { const q = await getDocs(collection(db, 'bandas', cod, 'abriu')); const L = []; q.forEach(d => L.push(Object.assign({ uid: d.id }, d.data()))); return L.sort((a, b) => (b.u ? b.u.toMillis() : 0) - (a.u ? a.u.toMillis() : 0)); } catch (e) { return null; }
  }

  const CAMPOS = [['nome', 'Nome do show', 'Ex.: Casamento Ana e Pedro'], ['data', 'Data', 'Ex.: qua 16/12'], ['hor', 'Horários', 'Ex.: Passagem 17h\nShow 20h–22h', 1],
    ['enc', 'Ponto de encontro', 'Endereço (o horário vai em Horários)'], ['end', 'Endereço', 'Rua, número, bairro', 1], ['form', 'Formação', 'Ex.: trio: voz e violão, baixo, bateria'],
    ['fig', 'Figurino', 'Ex.: preto'], ['contato', 'Contato no local', 'Nome e telefone'], ['obs', 'Observações', '', 1], ['wa', 'Link do grupo do WhatsApp', 'https://chat.whatsapp.com/…']];

  async function painel(p, aba) {
    p = app.state().pls.find(x => x.id === p.id) || p; // 06/12: a sincronização troca a playlist por uma cópia nova; sempre a de agora
    if (p.lig) return ligPainel(p);
    if (!user) {
      app.modal('🎸 Modo banda', `<p class="spnote" style="font-size:1rem">Para mandar o set para a banda, entre na sua conta do Calisto (é ela que guarda o set na nuvem).</p><button class="big primary" data-a="entrar">Entrar <span>›</span></button>`,
        e => { if (e.target.closest('[data-a="entrar"]')) { app.close(); setTimeout(() => window.calistoSync && calistoSync.entrar(), 250); } }, null, 'Fechar');
      return;
    }
    if (!p.banda) {
      app.modal('🎸 Modo banda', `<p style="margin:0 0 10px">Manda <b>${esc(p.name)}</b> para a banda com um link. Os músicos abrem no celular <b>sem baixar nada e sem criar conta</b>: setlist na ordem, tom e capo do show, cifras, blocos e falas.</p>
        <p class="spnote">O que você mudar nesta playlist (ordem, tons, blocos, músicas) chega sozinho para eles. Só as músicas deste set vão para o link.</p>
        <button class="big primary" data-a="criar">Criar o set de banda <span>›</span></button>`,
        async e => { const b = e.target.closest('[data-a="criar"]'); if (!b) return; b.disabled = true; b.firstChild.textContent = 'Criando…';
          try { await criar(p); app.toast('Set de banda criado. Preencha as Informações e mande o link.'); painel(p, 'infoEd'); }
          catch (x) { console.warn('Calisto banda', x); b.disabled = false; b.firstChild.textContent = 'Criar o set de banda '; app.toast(navigator.onLine ? 'Não consegui criar agora. Tente de novo daqui a pouco.' : 'Sem internet agora.'); } }, null, 'Fechar');
      return;
    }
    aba = aba || 'info';
    const B = p.banda, I = B.info || {}, link = linkDe(B.cod);
    const tabs = `<div class="row" role="tablist" style="margin-bottom:12px">${[['info', 'Informações do show'], ['banda', 'Banda']].map(([k, n]) => `<button class="${aba.startsWith(k) ? 'on' : ''}" data-tab="${k}" style="flex:1">${n}</button>`).join('')}</div>`;
    let corpo = '';
    if (aba === 'info') { // 06/12: quem criou o set vê as Informações como o músico vê; ✏️ Editar abre o formulário
      const J = infoDe(p), wa = https(J.wa), sp = https(J.spotify);
      const linha = ([k, nm, mapa]) => J[k] ? `<div style="padding:6px 0;border-top:1px solid var(--line)"><small style="color:var(--muted)">${nm}</small><div style="white-space:pre-wrap">${mapa ? `<a href="https://maps.google.com/?q=${encodeURIComponent(J[k])}" target="_blank" rel="noopener" style="color:var(--accent)">${esc(J[k])}</a>` : esc(J[k])}</div></div>` : '';
      const info = CAMPOV.map(linha).join('');
      corpo = `<div style="font-weight:700;font-size:1.1rem;margin-bottom:4px">${esc(J.nome || p.name)}</div>${info || '<p class="spnote">Nada preenchido ainda. Toque em ✏️ Editar para escrever data, horários, endereço…</p>'}
        ${wa || sp ? `<div class="row" style="margin-top:10px">${wa ? `<a class="big" href="${esc(wa)}" target="_blank" rel="noopener" style="flex:1;color:#25d366">💬 Grupo <span>↗</span></a>` : ''}${sp ? `<a class="big" href="${esc(sp)}" target="_blank" rel="noopener" style="flex:1;color:#1ed760">Spotify <span>↗</span></a>` : ''}</div>` : ''}
        <button class="big primary" data-a="editinfo" style="margin-top:10px">✏️ Editar Informações <span>›</span></button>
        <p class="spnote">É assim que a banda vê. Só você edita.</p>`;
    } else if (aba === 'infoEd') {
      corpo = CAMPOS.map(([k, nm, ph, multi]) => `<label class="pf" style="display:block;margin-bottom:8px"><span style="color:var(--muted);font-size:.85rem">${nm}</span>${multi
        ? `<textarea class="f" data-f="${k}" rows="2" placeholder="${esc(ph)}">${esc(I[k] || (k === 'nome' ? p.name : ''))}</textarea>`
        : `<input class="f" data-f="${k}" value="${esc(I[k] || (k === 'nome' ? p.name : ''))}" placeholder="${esc(ph)}">`}</label>`).join('')
        + `<p class="spnote">Só você mexe nas Informações. Salva sozinho e chega para a banda.${p.spotify && p.spotify.url ? ' O link do Spotify desta playlist vai junto.' : ''}</p>`
        + `<p class="spnote">A setlist é esta playlist: ordem, tons, blocos e falas você muda aqui no Calisto, como sempre. Se você marcar um admin, o que ele mudar pelo link chega aqui sozinho.</p>`
        + `<button class="big primary" data-a="verinfo">✓ Pronto, ver como a banda vê <span>›</span></button>`;
    } else {
      corpo = `<div style="background:var(--panel);border:1px solid var(--accent);border-radius:12px;padding:10px 12px;font-size:.85rem;overflow-wrap:anywhere;margin-bottom:8px">${esc(link)}</div>
        <div class="row"><button data-a="copiar" style="flex:1">Copiar link</button><button data-a="wa" style="flex:1;color:#25d366">Mandar no WhatsApp</button></div>
        <p class="spnote">${B.parado ? '⏸ Compartilhamento parado: quem tem o link vê "set encerrado".' : B.enviado ? 'Atualizado para a banda em ' + esc(hora(B.enviado)) + '.' : ''}</p>
        <div class="mlab" style="margin:12px 0 4px;color:var(--muted);font-size:.85rem">Quem abriu o link</div><div id="bdAbriu" class="spnote">Carregando…</div>
        <button class="big" data-a="parar">${B.parado ? 'Compartilhar de novo' : 'Parar de compartilhar'} <span>›</span></button>
        <button class="big" data-a="apagar" style="color:var(--danger)">Apagar o set de banda <span>›</span></button>
        <p class="spnote">Apagar tira o link do ar para todos e apaga as anotações da banda. A playlist continua no seu Calisto.</p>`;
    }
    app.modal('🎸 ' + p.name, tabs + corpo, async e => {
      const t = e.target.closest('[data-tab],[data-a],[data-adm]'); if (!t) return;
      if (t.dataset.tab) return painel(p, t.dataset.tab);
      if (t.dataset.adm) { // admin: só a setlist (ordem, músicas, tons). Escolhido entre quem abriu o link
        const uid = t.dataset.adm, L = (B.admins || []).slice(), i = L.indexOf(uid); if (i >= 0) L.splice(i, 1); else L.push(uid);
        try { await updateDoc(doc(db, 'bandas', B.cod), { admins: L, u: serverTimestamp() }); B.admins = L; app.save(); app.toast(i >= 0 ? 'Não é mais admin' : 'Agora é admin: mexe só na setlist'); painel(p, 'banda'); }
        catch (x) { app.toast('Não deu agora. Tente de novo.'); }
        return;
      }
      const a = t.dataset.a;
      if (a === 'editinfo') return painel(p, 'infoEd');
      if (a === 'verinfo') return painel(p, 'info');
      if (a === 'copiar') { try { await navigator.clipboard.writeText(link); app.toast('Link copiado'); } catch (x) { app.toast('Segure no link acima e copie'); } }
      else if (a === 'wa') {
        const hor = String(I.hor || '').split('\n')[0];
        const msg = `🎸 *${I.nome || p.name}*\n${[I.data, hor].filter(Boolean).join(' · ')}\n\nSetlist, tons, cifras e informações do show:\n${link}\n\nAbre direto no celular, sem baixar nada.`;
        window.open('https://wa.me/?text=' + encodeURIComponent(msg.replace(/\n{3,}/g, '\n\n')), '_blank', 'noopener');
      }
      else if (a === 'parar') {
        try {
          if (B.parado) { delete B.parado; const h0 = lidos(); delete h0[B.cod]; grava(h0); app.save(); await enviarTudo(); app.toast('Link no ar de novo'); }
          else { await updateDoc(doc(db, 'bandas', B.cod), { ativo: false, set: { nome: p.name, seq: [], tr: {}, cp: {} }, songs: {}, u: serverTimestamp() }); B.parado = true; app.save(); app.toast('Link encerrado para todos'); }
          painel(p, 'banda');
        } catch (x) { app.toast('Não deu agora. Tente de novo.'); }
      }
      else if (a === 'apagar') {
        if (!(t.dataset.arm && Date.now() - t.dataset.arm < 3000)) { t.dataset.arm = Date.now(); t.firstChild.textContent = 'Toque de novo para apagar o set '; return; }
        try {
          for (const sub of ['notas', 'abriu']) { const q = await getDocs(collection(db, 'bandas', B.cod, sub)); const b = writeBatch(db); q.forEach(d => b.delete(d.ref)); await b.commit(); }
          await deleteDoc(doc(db, 'bandas', B.cod));
          const h0 = lidos(); delete h0[B.cod]; grava(h0); gravaS(B.cod, null); delete p.banda; app.save(); app.close(); app.redraw(); app.toast('Set de banda apagado. A playlist continua aqui.');
        } catch (x) { console.warn('Calisto banda', x); app.toast('Não consegui apagar agora. Tente de novo.'); }
      }
    }, null, 'Pronto');
    const body = document.getElementById('mBody');
    if (aba === 'infoEd') {
      let t = 0;
      body.addEventListener('input', e => { const k = e.target.dataset.f; if (!k) return;
        // 06/12 (teste com o primo): a sincronização troca a playlist no meio do preenchimento; os campos de depois iam para a cópia velha e não subiam. Agora grava na playlist de agora
        const P = app.state().pls.find(x => x.id === p.id) || p, Bv = P.banda || B; Bv.info = Bv.info || {}; Bv.info[k] = e.target.value; if (k === 'nome' && !e.target.value.trim()) delete Bv.info[k]; clearTimeout(t); t = setTimeout(() => app.save(), 600); });
    } else {
      const L = await quemAbriu(B.cod), el = document.getElementById('bdAbriu'); if (!el) return;
      el.innerHTML = L == null ? 'Não deu para ver agora (sem internet?).' : !L.length ? 'Ninguém abriu ainda.'
        : L.map(x => { const adm = (B.admins || []).includes(x.uid);
          return `<div class="row" style="align-items:center;margin-bottom:4px"><span style="flex:1;color:var(--ink)">${esc(x.nome || 'Sem nome')}${x.conta ? ' <small style="color:var(--muted)">· conta Google</small>' : ''}<br><small style="color:var(--muted)">${x.u ? esc(hora(x.u.toMillis())) : ''}</small></span>${x.conta || adm ? `<button class="mini${adm ? ' on' : ''}" data-adm="${esc(x.uid)}">${adm ? '✓ admin' : 'Tornar admin'}</button>` : '<small style="color:var(--muted)">sem conta</small>'}</div>`; }).join('')
          + '<p class="spnote" style="margin-top:6px">Admin mexe só na setlist (ordem, tons, tirar músicas). Para virar admin, a pessoa toca em <b>Entrar com Google</b> no fim da página do set. Informações, admins e apagar o set são só seus.</p>';
    }
  }

  // anotações da banda também aparecem no palco de quem criou o set (tocando a playlist do set)
  const codDe = plId => { const p = plId && app.state().pls.find(x => x.id === plId); return !p ? '' : p.lig ? (p.ligFim ? '' : p.lig) : p.banda && p.banda.cod && !p.banda.parado ? p.banda.cod : ''; };
  const notas = notasDe({ db, uid: () => user && user.uid, nome: () => (user && (user.displayName || (user.email || '').split('@')[0])) || 'Calisto', codDe, chefe: () => true, padrao: 'band' });
  // ---------- 07/12: set ligado. Quem já tem o Calisto e tocou em "Adicionar ao meu Calisto" no link: a playlist (p.lig = código)
  // acompanha a nuvem: músicas, ordem, blocos, falas, tom e capo do show, Informações. Músico só toca; admin edita a setlist (como no link).
  const ligV = {}, ligD = {}, ligAbriu = {};
  const nomeU = () => (user && (user.displayName || (user.email || '').split('@')[0])) || 'Calisto';
  const ligAdm = d => !!(user && d && (d.dono === user.uid || (d.admins || []).includes(user.uid)));
  function ligar() {
    if (!user) return;
    for (const p of app.state().pls) {
      const cod = p.lig; if (!cod || ligV[cod]) continue;
      ligV[cod] = onSnapshot(doc(db, 'bandas', cod), snap => ligAplicar(cod, snap.exists() ? snap.data() : null), e => console.warn('Calisto banda ligado', e));
    }
  }
  function ligAplicar(cod, d) {
    const S = app.state(), p = S.pls.find(x => x.lig === cod); if (!p) return;
    if (!d || !d.ativo) {
      ligD[cod] = null;
      if (!p.ligFim) { p.ligFim = d ? 'parado' : 'apagado'; delete p.ligH; app.save(); app.redraw(); app.toast(`O set "${p.name}" ${d ? 'parou de ser compartilhado' : 'foi apagado'}. A playlist fica como cópia.`, true); }
      return;
    }
    ligD[cod] = d;
    if (!ligAbriu[cod]) { ligAbriu[cod] = 1; setDoc(doc(db, 'bandas', cod, 'abriu', user.uid), { nome: nomeU().slice(0, 60), u: serverTimestamp(), conta: true, email: (user.email || '').slice(0, 80), app: true }).catch(() => {}); }
    const h = hashStr(canon([d.set, d.songs, d.info, d.donoNome || '']));
    if (p.ligH === h && !p.ligFim) return;
    const primeira = !p.ligH; delete p.ligFim;
    const so = d.songs || {}, songs = S.songs, P = S.prefs, byId = new Map(songs.map(s => [s.id, s]));
    let novas = 0;
    for (const id in so) { // as músicas do set ficam na biblioteca, marcadas com a banda (bd); o que a banda mudar na cifra chega
      let s = byId.get(id); if (!s) { s = { id, bd: cod }; songs.push(s); byId.set(id, s); novas++; }
      if (s.bd === cod) for (const k of ['title', 'artist', 'key', 'capo', 'text', 'dur', 'afin']) { if (so[id][k] == null) delete s[k]; else s[k] = so[id][k]; }
    }
    if (novas) songs.sort((a, b) => String(a.title || '').localeCompare(String(b.title || ''), 'pt'));
    const { ids, cuts } = seqParaPl(d.set.seq, id => byId.has(id) && !!so[id]);
    const visto = p.ligVisto = p.ligVisto || {};
    for (const id of ids) { // tom e capo do show; se o músico mudou no palco, o dele fica até a banda mudar de novo
      const t = (d.set.tr || {})[id] || 0, c = (d.set.cp || {})[id] || 0, v = visto[id], pf = P[id] = P[id] || {};
      if (!v || (pf.tr || 0) === v.t) pf.tr = t;
      if (!v || pf.c == null || pf.c === v.c) pf.c = c;
      visto[id] = { t, c };
    }
    p.items = ids; if (cuts.length) p.cuts = cuts; else delete p.cuts;
    p.name = '🎸 ' + ((d.info && d.info.nome) || d.set.nome || 'Set da banda'); p.ligDono = d.donoNome || '';
    const sp = https(d.info && d.info.spotify); if (sp) p.spotify = { url: sp, alheia: 1 }; else if (p.spotify && p.spotify.alheia) delete p.spotify;
    p.ligH = h; app.save(); app.redraw();
    if (!primeira) app.toast(`${d.set.por || d.donoNome || 'A banda'} mudou o set "${p.name}"`);
  }
  const CAMPOV = [['data', 'Data'], ['hor', 'Horários'], ['enc', 'Ponto de encontro', 1], ['end', 'Endereço', 1], ['form', 'Formação'], ['fig', 'Figurino'], ['contato', 'Contato'], ['obs', 'Observações']];
  function ligPainel(p) {
    const d = ligD[p.lig];
    if (!user) { app.modal(p.name, `<p class="spnote" style="font-size:1rem">Para este set acompanhar a banda, entre na sua conta do Calisto.</p><button class="big primary" data-a="entrar">Entrar <span>›</span></button>`, e => { if (e.target.closest('[data-a="entrar"]')) { app.close(); setTimeout(() => window.calistoSync && calistoSync.entrar(), 250); } }, null, 'Fechar'); return; }
    if (p.ligFim || !d) {
      app.modal(p.name, `<p class="spnote" style="font-size:1rem">${p.ligFim ? 'Quem criou este set ' + (p.ligFim === 'apagado' ? 'apagou o link' : 'parou de compartilhar') + '. A playlist fica no seu Calisto como cópia.' : 'Buscando o set da banda…'}</p>${p.ligFim ? '<button class="big" data-a="solta">Deixar só como cópia <span>›</span></button>' : ''}`,
        e => { if (e.target.closest('[data-a="solta"]')) soltar(p); }, null, 'Fechar');
      return;
    }
    const I = d.info || {}, adm = ligAdm(d), wa = https(I.wa), sp = https(I.spotify);
    const linha = ([k, nm, mapa]) => I[k] ? `<div style="padding:6px 0;border-top:1px solid var(--line)"><small style="color:var(--muted)">${nm}</small><div style="white-space:pre-wrap">${mapa ? `<a href="https://maps.google.com/?q=${encodeURIComponent(I[k])}" target="_blank" rel="noopener" style="color:var(--accent)">${esc(I[k])}</a>` : esc(I[k])}</div></div>` : '';
    const info = CAMPOV.map(linha).join('');
    app.modal(p.name, `<p class="spnote" style="margin-top:0">Set de ${esc(d.donoNome || 'banda')} · ligado: o que a banda mudar chega sozinho.</p>
      ${info || '<p class="spnote">Sem informações do show ainda.</p>'}
      ${wa || sp ? `<div class="row" style="margin-top:10px">${wa ? `<a class="big" href="${esc(wa)}" target="_blank" rel="noopener" style="flex:1;color:#25d366">💬 Grupo <span>↗</span></a>` : ''}${sp ? `<a class="big" href="${esc(sp)}" target="_blank" rel="noopener" style="flex:1;color:#1ed760">Spotify <span>↗</span></a>` : ''}</div>` : ''}
      ${adm ? `<button class="big primary" data-a="editar" style="margin-top:10px">✏️ Editar setlist <span>›</span></button><p class="spnote">Você é admin: muda a ordem, os tons e tira músicas. Chega para toda a banda.${d.set.por ? ' Última mudança: ' + esc(d.set.por) + '.' : ''}</p>`
        : `<p class="spnote" style="margin-top:10px">🔒 A ordem é de quem criou o set. ${user ? 'Para ajudar a montar, peça para te marcarem como admin (você aparece em Quem abriu).' : ''}</p>`}
      <button class="big" data-a="solta" style="margin-top:6px">Desligar do set <span>›</span></button><p class="spnote">Desligar deixa a playlist como cópia: para de receber as mudanças.</p>`,
      e => { const a = e.target.closest('[data-a]'); if (!a) return; if (a.dataset.a === 'editar') ligEditor(p); else if (a.dataset.a === 'solta') { if (!(a.dataset.arm && Date.now() - a.dataset.arm < 3000)) { a.dataset.arm = Date.now(); a.firstChild.textContent = 'Toque de novo para desligar '; return; } soltar(p); } }, null, 'Pronto');
  }
  function soltar(p) {
    const cod = p.lig; if (ligV[cod]) { ligV[cod](); delete ligV[cod]; }
    for (const k of ['lig', 'ligH', 'ligFim', 'ligVisto', 'ligDono']) delete p[k];
    for (const s of app.state().songs) if (s.bd === cod) delete s.bd;
    if (p.spotify && p.spotify.alheia) { /* o link do Spotify da banda continua, como na cópia */ }
    app.save(); app.close(); app.redraw(); app.toast('Desligado: a playlist ficou como cópia.');
  }
  // editor do admin dentro do app: o mesmo do link (ordem, tom − +, tirar ✕, voltar)
  function ligEditor(p) {
    const d = ligD[p.lig]; if (!d || !ligAdm(d)) return;
    const so = d.songs || {}, cp = d.set.cp || {}, ed = { seq: JSON.parse(JSON.stringify(d.set.seq || [])), tr: Object.assign({}, d.set.tr || {}), fora: [] };
    const html = () => { let n = 0;
      const B = 'style="min-width:40px;min-height:38px"';
      const mv = i => `<button ${B} data-e="mu:${i}" aria-label="Subir">↑</button><button ${B} data-e="md:${i}" aria-label="Descer">↓</button><span style="flex:1"></span><button ${B} data-e="rm:${i}" aria-label="Tirar" style="min-width:40px;min-height:38px;color:var(--danger)">✕</button>`;
      const L = ed.seq.map((x, i) => {
        if (x.s) { const s = so[x.s]; if (!s) return ''; n++; return `<div style="padding:8px 0;border-bottom:1px solid var(--line)"><b>${n}. ${esc(s.title)}</b> <small style="color:var(--muted)">${esc(s.artist)}${cp[x.s] ? ' · capo ' + cp[x.s] : ''}</small><div class="row" style="align-items:center;gap:6px;margin-top:6px"><button ${B} data-e="tn:${i}" aria-label="Meio tom abaixo">−</button><b style="min-width:40px;text-align:center;color:var(--chord)">${esc(app.key(s.key, ed.tr[x.s] || 0) || '—')}</b><button ${B} data-e="tp:${i}" aria-label="Meio tom acima">+</button>${mv(i)}</div></div>`; }
        const t = x.b != null ? `<b style="color:var(--accent);text-transform:uppercase">${esc(x.b)}</b>` : `<i>💬 ${esc(x.f)}</i>`;
        return `<div style="padding:8px 0;border-bottom:1px solid var(--line)">${t}<div class="row" style="align-items:center;gap:6px;margin-top:6px">${mv(i)}</div></div>`;
      }).join('');
      const F = ed.fora.map((x, i) => `<div class="row" style="align-items:center;padding:6px 0"><span style="flex:1">${esc(x.s ? (so[x.s] || {}).title || '' : x.b != null ? x.b : '💬 ' + x.f)}</span><button class="mini" data-e="vt:${i}">↺ voltar</button></div>`).join('');
      return `<p class="spnote" style="margin-top:0">Ordem, tom (− +) e tirar (✕). Só chega para a banda quando você tocar em Salvar.</p>${L || '<p class="spnote">Set vazio.</p>'}${F ? `<div class="spnote" style="margin-top:12px">Tiradas</div>${F}` : ''}<button class="big primary" data-e="save" style="margin-top:12px">Salvar para a banda <span>›</span></button>`;
    };
    const mexe = async e => {
      const q = e.target.closest('[data-e]'); if (!q) return; const [k, si] = q.dataset.e.split(':'), i = +si, S = ed.seq, x = S[i];
      if (k === 'save') {
        const ids = new Set(S.filter(y => y.s).map(y => y.s)), tr = {}; for (const id of ids) tr[id] = ed.tr[id] || 0;
        q.disabled = true;
        try { await updateDoc(doc(db, 'bandas', p.lig), { set: { nome: d.set.nome || '', seq: S, tr, cp, por: nomeU().slice(0, 60) }, u: serverTimestamp() }); app.close(); app.toast('Setlist salva. Chegou para a banda.'); }
        catch (x2) { console.warn('Calisto banda admin', x2); q.disabled = false; app.toast(navigator.onLine ? 'Não deu para salvar. Confira se você ainda é admin.' : 'Sem internet agora.'); }
        return;
      }
      if (k === 'mu' && i > 0) [S[i - 1], S[i]] = [S[i], S[i - 1]];
      else if (k === 'md' && i < S.length - 1) [S[i + 1], S[i]] = [S[i], S[i + 1]];
      else if (k === 'rm') ed.fora.push(S.splice(i, 1)[0]);
      else if (k === 'vt') S.push(ed.fora.splice(i, 1)[0]);
      else if ((k === 'tp' || k === 'tn') && x && x.s) { let t = (ed.tr[x.s] || 0) + (k === 'tp' ? 1 : -1); t = ((t % 12) + 12) % 12; if (t > 6) t -= 12; ed.tr[x.s] = t; }
      const b = document.getElementById('mBody'), y = b.scrollTop; b.innerHTML = html(); b.scrollTop = y;
    };
    app.modal('✏️ Editar setlist', html(), mexe, null, 'Cancelar');
  }
  window.calistoBanda = { painel, changed: () => { if (user) { agendar(); ligar(); } }, notas: notas.lista, podeNota: plId => !!(user && codDe(plId)), novaNota: notas.nova, apagarNota: notas.apagar };
  app.redraw(); // a gaveta 🎸 aparece agora que o módulo está no app
}
