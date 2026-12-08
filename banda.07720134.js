// Calisto · modo banda (06/12/2026, refeito em 08/12). Módulo separado, como o sync.js e o spotify.js. Só entra na versão oficial (montar-site.py).
// Um show, duas portas: o link (?banda=CÓDIGO, abre no celular sem instalar) e o app (set ligado, para quem tocou em "Adicionar ao meu Calisto").
// O que cada pessoa vê e pode fazer depende do PAPEL, não da porta:
//   dono     = quem criou o set (a playlist dele é a fonte). Tudo.
//   produtor = a pessoa pede no cadastro e o dono confirma. O mesmo que o dono, menos parar, apagar o set e mexer nos produtores.
//   admin    = marcado pelo dono ou pelo produtor. Mexe na setlist (ordem, tom, blocos, falas, recados, tirar).
//   músico / técnico de som = vê, toca, deixa anotação e recado, guarda as músicas.
// Nuvem:  bandas/{cod}             = {v, dono, donoNome, ativo, admins:[uid], produtores:[uid], info:{nome,data,hor,form,fig,spotify, trava?, por?},
//                                     set:{nome, seq:[{s}|{b}|{f}|{r}], tr:{id}, cp:{id}, por?}, songs:{id:{...}}, u}
//         bandas/{cod}/priv/info   = endereço, ponto de encontro, contato, observações e grupo do WhatsApp: só quem entrou com a conta lê
//         bandas/{cod}/equipe/{uid}= cadastro de quem entrou com a conta (nome, WhatsApp, função)
//         bandas/{cod}/notas/{id}  = anotações e recados para a banda toda (autor, nome, song, txt, u)
//         bandas/{cod}/abriu/{uid} = quem abriu e quando (nome, func, u, conta, app)
// "trava" no info = as informações sensíveis já estão na parte protegida. Sem ela (regras antigas), tudo continua no info, como antes.
import { initializeApp, getApps, getApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth, onAuthStateChanged, signInAnonymously, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, signOut } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { getFirestore, doc, getDoc, setDoc, updateDoc, deleteDoc, getDocs, addDoc, collection, serverTimestamp, writeBatch, onSnapshot, arrayUnion, arrayRemove } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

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

// ---------- utilidades ----------
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const base = () => location.origin + location.pathname.replace(/index\.html$/, '');
const hora = ms => new Date(ms).toLocaleString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const https = u => /^https:\/\//i.test(String(u || '').trim()) ? String(u).trim() : '';
const canon = o => Array.isArray(o) ? '[' + o.map(canon).join(',') + ']' : o && typeof o === 'object' ? '{' + Object.keys(o).sort().map(k => JSON.stringify(k) + ':' + canon(o[k])).join(',') + '}' : JSON.stringify(o);
const hashStr = str => { let h = 0x811c9dc5; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
const hashSet = set => hashStr(canon(set || {}));
const ler = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
const por = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
const pick = (o, ks) => { const r = {}; for (const k of ks) if (o && o[k] != null && String(o[k]).trim() !== '') r[k] = o[k]; return r; };
const sem = (o, ks) => { const r = Object.assign({}, o); for (const k of ks) delete r[k]; return r; };
const pvHash = o => hashStr(canon(pick(o, PRIV))); // vai no info público: qualquer mudança na parte protegida muda o info (quem criou o set percebe)
const toastErro = (msg) => app.toast(navigator.onLine ? msg : 'Sem internet agora.');

// Informações: o que fica aberto no link e o que só quem entrou com a conta vê (decidido pelo Gui em 08/12)
const PUB = ['nome', 'data', 'hor', 'form', 'fig', 'spotify'];
const PRIV = ['enc', 'end', 'contato', 'obs', 'wa'];
const CAMPOS = [['nome', 'Nome do show', 'Ex.: Casamento Ana e Pedro'], ['data', 'Data', 'Ex.: qua 16/12'], ['hor', 'Horários', 'Ex.: Chegada 17h\nShow 20h–22h', 1],
  ['enc', 'Ponto de encontro', 'Endereço (o horário vai em Horários)', 0, 1], ['end', 'Endereço', 'Rua, número, bairro', 1, 1], ['form', 'Formação', 'Ex.: trio: voz e violão, baixo, bateria'],
  ['fig', 'Figurino', 'Ex.: preto'], ['contato', 'Contato no local', 'Nome e telefone', 0, 1], ['obs', 'Observações e combinados', '', 1, 1], ['wa', 'Link do grupo do WhatsApp', 'https://chat.whatsapp.com/…', 0, 1]];
const CAMPOV = [['data', 'Data'], ['hor', 'Horários'], ['enc', 'Ponto de encontro', 1], ['end', 'Endereço', 1], ['form', 'Formação'], ['fig', 'Figurino'], ['contato', 'Contato'], ['obs', 'Observações e combinados']];
const FUNCS = ['Voz', 'Violão', 'Guitarra', 'Baixo', 'Teclado', 'Bateria', 'Percussão', 'Sopro', 'Técnico de som', 'Produtor', 'Outro'];
const PERFIL = 'calisto.banda.perfil', LIGADOS = 'calisto.banda.ligados';
const perfil = () => { const p = ler(PERFIL, null); return p || { nome: ler('calisto.banda.nome', '') || '', wa: '', func: ler('calisto.banda.inst', '') || '' }; };

function papel(d, uid) {
  if (!d || !uid) return 'musico';
  if (d.dono === uid) return 'dono';
  if ((d.produtores || []).includes(uid)) return 'produtor';
  if ((d.admins || []).includes(uid)) return 'admin';
  return 'musico';
}
const editaSet = r => r === 'dono' || r === 'produtor' || r === 'admin';
const comanda = r => r === 'dono' || r === 'produtor';
const NOME_PAPEL = { dono: 'Quem criou o set', produtor: 'Produtor', admin: 'Admin', musico: '' };

// WhatsApp de quem se cadastrou: só números; sem DDI, vale o Brasil
const waNum = t => { let d = String(t || '').replace(/\D/g, ''); if (d.length === 10 || d.length === 11) d = '55' + d; return d.length >= 12 ? d : ''; };
const waFmt = t => { const d = String(t || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, ''); return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : d.length === 10 ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}` : t; };

// data do show ("qua 16/12", "16/12/2026") → para ordenar a pasta 🎸 e arquivar o que já passou
function quandoDe(txt) {
  const m = String(txt || '').match(/(\d{1,2})\s*\/\s*(\d{1,2})(?:\s*\/\s*(\d{2,4}))?/); if (!m) return null;
  const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
  let y = m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : hoje.getFullYear();
  let d = new Date(y, +m[2] - 1, +m[1]); if (isNaN(d) || d.getMonth() !== +m[2] - 1) return null;
  if (!m[3]) { const dia = 864e5; if (d - hoje < -180 * dia) d = new Date(y + 1, +m[2] - 1, +m[1]); else if (d - hoje > 185 * dia) d = new Date(y - 1, +m[2] - 1, +m[1]); }
  return { t: d.getTime(), txt: String(txt).trim().slice(0, 30) };
}

// a sequência do set (músicas, blocos, falas, recados) ↔ itens + cortes, no formato das playlists do Calisto
function seqParaPl(seq, temSong) {
  const ids = [], cuts = []; let i = 0;
  for (const x of seq || []) {
    if (x.s) { if (temSong(x.s) && !ids.includes(x.s)) { ids.push(x.s); i++; } }
    else if (x.b != null) cuts.push({ i, n: String(x.b) });
    else if (x.f != null) cuts.push({ i, n: String(x.f), f: 1 });
    else if (x.r != null) cuts.push({ i, n: String(x.r), r: 1 });
  }
  return { ids, cuts };
}
function plParaSeq(p, temSong) {
  const C = app.pl.cuts(p), seq = [], vistos = new Set();
  const corte = c => seq.push(c.r ? { r: String(c.n) } : c.f ? { f: String(c.n) } : { b: String(c.n) });
  p.items.forEach((id, oi) => { C.forEach(c => { if (c.i === oi) corte(c); }); if (temSong(id) && !vistos.has(id)) { vistos.add(id); seq.push({ s: id }); } });
  C.forEach(c => { if (c.i >= p.items.length) corte(c); });
  return seq;
}
// o que o admin/produtor mudou na playlist local vira o set da nuvem (o capo do show fica como está: capo é de cada um)
function setDaPl(p, d, quem) {
  const so = d.songs || {}, seq = plParaSeq(p, id => !!so[id]), tr = {};
  for (const x of seq) if (x.s) tr[x.s] = app.pl.tr(p, x.s) || 0;
  return { nome: (d.set && d.set.nome) || '', seq, tr, cp: (d.set && d.set.cp) || {}, por: String(quem || 'Admin').slice(0, 60) };
}
const mesmoSet = (a, b) => canon([a.seq || [], a.tr || {}]) === canon([(b || {}).seq || [], (b || {}).tr || {}]);

// ---------- pedaços de tela usados pelas duas portas ----------
const linhaInfo = (I, [k, nm, mapa]) => I[k] ? `<div class="bdi" style="padding:6px 0;border-top:1px solid var(--line)"><small style="color:var(--muted);font-size:.8rem">${nm}</small><div style="white-space:pre-wrap">${mapa ? `<a href="https://maps.google.com/?q=${encodeURIComponent(I[k])}" target="_blank" rel="noopener" style="color:var(--accent)">${esc(I[k])}</a>` : esc(I[k])}</div></div>` : '';
const infoHtml = I => CAMPOV.map(c => linhaInfo(I, c)).join('');
const botoesHtml = (I, cls) => { const wa = https(I.wa), sp = https(I.spotify); return wa || sp ? `<div class="row" style="margin-top:10px">${wa ? `<a class="${cls}" href="${esc(wa)}" target="_blank" rel="noopener" style="flex:1;color:#25d366">💬 Grupo da banda</a>` : ''}${sp ? `<a class="${cls}" href="${esc(sp)}" target="_blank" rel="noopener" style="flex:1;color:#1ed760">Ouvir no Spotify</a>` : ''}</div>` : ''; };
const travaHtml = btn => `<p class="spnote" style="margin:8px 0 0">🔒 Endereço, ponto de encontro, contato, grupo e combinados ficam só para quem entra com a conta.${btn ? ` <button class="mini" data-bd="entrar">Entrar com Google</button>` : ''}</p>`;
// equipe: quem se cadastrou (com conta). Quem comanda vê os botões de admin; o dono também confirma o produtor
function equipeHtml(EQ, d, eu, ctl) {
  const r = papel(d, eu), adm = d.admins || [], prod = d.produtores || [];
  if (!EQ || !EQ.length) return '<p class="spnote">Ninguém se cadastrou ainda. O cadastro aparece para quem entra com a conta (no link ou no app).</p>';
  return EQ.map(x => {
    const ehP = prod.includes(x.uid), ehA = adm.includes(x.uid), wa = waNum(x.wa), pede = x.func === 'Produtor' && !ehP && x.uid !== d.dono;
    let b = '';
    if (ctl && x.uid !== d.dono) {
      if (pede && r === 'dono') b = `<button class="mini on" data-prod="${esc(x.uid)}">Confirmar produtor</button>`;
      else if (ehP) b = r === 'dono' ? `<button class="mini on" data-prod="${esc(x.uid)}">✓ produtor</button>` : '<small style="color:var(--muted)">produtor</small>';
      else if (comanda(r)) b = `<button class="mini${ehA ? ' on' : ''}" data-adm="${esc(x.uid)}">${ehA ? '✓ admin' : 'Tornar admin'}</button>`;
    } else if (ehP) b = '<small style="color:var(--muted)">produtor</small>'; else if (ehA) b = '<small style="color:var(--muted)">admin</small>';
    return `<div class="row" style="align-items:center;gap:8px;padding:6px 0;border-top:1px solid var(--line)"><span style="flex:1;min-width:0;color:var(--ink)">${esc(x.nome || 'Sem nome')}${x.uid === eu ? ' <small style="color:var(--muted)">(você)</small>' : ''}<br><small style="color:var(--muted)">${esc(x.func === 'Produtor' && !ehP ? 'Produtor (aguardando)' : x.func || '')}${wa ? ` · <a href="https://wa.me/${wa}" target="_blank" rel="noopener" style="color:#25d366">${esc(waFmt(x.wa))}</a>` : ''}</small></span>${b}</div>`;
  }).join('');
}
// cadastro na equipe (com conta): nome, WhatsApp e função. Sem conta: só nome e função (vai para "Quem abriu")
function cadastro({ titulo, intro, conta, depois, pular }) {
  const P = perfil(); let func = P.func || '';
  const html = () => `${intro ? `<p style="margin:0 0 10px">${intro}</p>` : ''}<input class="f" id="cdN" maxlength="40" placeholder="Seu nome" value="${esc(P.nome)}" autocomplete="name">
    ${conta ? `<input class="f" id="cdW" maxlength="20" inputmode="tel" placeholder="WhatsApp com DDD" value="${esc(P.wa)}" autocomplete="tel" style="margin-top:8px">` : ''}
    <div class="spnote" style="margin:10px 0 4px">O que você faz no show</div><div class="row" style="flex-wrap:wrap;gap:6px">${FUNCS.filter(x => conta || x !== 'Produtor').map(x => `<button class="mini${func === x ? ' on' : ''}" data-fn="${x}">${x}</button>`).join('')}</div>
    ${func === 'Produtor' ? '<p class="spnote">Produtor mexe no set e nas informações, como quem criou. Quem criou o set confirma antes.</p>' : /bateria|percuss/i.test(func) ? '<p class="spnote">Bateria e percussão abrem as músicas em "Só letra" (dá para trocar no ⋯ de cada música).</p>' : ''}
    <button class="big primary" data-a="ok" style="margin-top:10px">Pronto <span>›</span></button>${conta ? '<p class="spnote">Aparece para a banda. Fica guardado para os próximos shows.</p>' : ''}`;
  app.modal(titulo || 'Quem é você na banda?', html(), e => {
    const c = e.target.closest('[data-fn]');
    if (c) { P.nome = document.getElementById('cdN').value; const w = document.getElementById('cdW'); if (w) P.wa = w.value; func = func === c.dataset.fn ? '' : c.dataset.fn; document.getElementById('mBody').innerHTML = html(); return; }
    if (!e.target.closest('[data-a="ok"]')) return;
    const nome = (document.getElementById('cdN').value || '').trim().slice(0, 40), w = document.getElementById('cdW'), wa = w ? (w.value || '').trim().slice(0, 20) : P.wa;
    if (!nome) { app.toast('Escreva seu nome'); return; }
    if (conta && w && wa && !waNum(wa)) { app.toast('Confira o WhatsApp: DDD e número'); return; }
    const novo = { nome, wa: wa || '', func }; por(PERFIL, novo); por('calisto.banda.nome', nome); por('calisto.banda.inst', func);
    app.close(); depois && depois(novo);
  }, () => pular && pular(), 'Depois');
}
function gravarEquipe(db, cod, uid, P) {
  return setDoc(doc(db, 'bandas', cod, 'equipe', uid), { nome: String(P.nome || '').slice(0, 60), wa: String(P.wa || '').slice(0, 20), func: String(P.func || '').slice(0, 30), u: serverTimestamp() });
}
// formulário das Informações (dono, produtor). gravar(k, v) decide para onde vai
function formInfo(I, aviso) {
  return CAMPOS.map(([k, nm, ph, multi, priv]) => `<label class="pf" style="display:block;margin-bottom:8px"><span style="color:var(--muted);font-size:.85rem">${nm}${priv ? ' <small>🔒</small>' : ''}</span>${multi
    ? `<textarea class="f" data-f="${k}" rows="2" placeholder="${esc(ph)}">${esc(I[k] || '')}</textarea>`
    : `<input class="f" data-f="${k}" value="${esc(I[k] || '')}" placeholder="${esc(ph)}">`}</label>`).join('')
    + `<p class="spnote">🔒 = só quem entrou com a conta vê. O resto fica aberto no link, junto com a setlist.${aviso ? ' ' + aviso : ''}</p>`;
}
// recado para a banda numa música (escolhe a música; o texto vai como anotação "Para a banda toda")
function escolherMusica(ids, porId, cb) {
  app.modal('Recado para a banda', `<p class="spnote" style="margin-top:0">Escolha a música. O recado aparece em cima dela, no celular de todos.</p>${ids.map((id, i) => `<button class="big" data-ms="${esc(id)}"><span>${i + 1}. ${esc((porId(id) || {}).title || '')}</span><span>›</span></button>`).join('') || '<p class="spnote">Set vazio.</p>'}`,
    e => { const b = e.target.closest('[data-ms]'); if (!b) return; const s = porId(b.dataset.ms); if (!s) return; app.close(); setTimeout(() => cb(s), 250); }, null, 'Fechar');
}

if (!VISITA) dono(); else visita(VISITA);

// ---------- anotações e recados sobre a música: "só para mim" (no aparelho, prefs[id].mn) ou "para a banda toda" (nuvem) ----------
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
    try { await deleteDoc(doc(db, 'bandas', a, 'notas', b)); } catch (e) { toastErro('Não deu para apagar agora.'); }
  }
  // forcar = 'band' quando vem do "📝 Recado para a banda" do + Bloco
  function nova(song, plId, forcar) {
    const cod = codDe(plId); let para = cod ? (forcar || padrao(plId)) : 'me';
    const op = () => cod && !forcar ? `<div class="row" style="margin:8px 0">${[['me', 'Só para mim', 'ninguém mais vê'], ['band', 'Para a banda toda', 'aparece no celular de todos']].map(([k, n, d]) => `<button class="${para === k ? 'on' : ''}" data-para="${k}" style="flex:1;text-align:left;padding:8px 10px">${n}<br><small style="opacity:.75">${d}</small></button>`).join('')}</div>` : '';
    app.modal((forcar ? 'Recado · ' : 'Anotação · ') + song.title, `<textarea class="f" id="bnT" rows="3" maxlength="500" placeholder="Ex.: batera entra no 2º verso"></textarea><div id="bnOp">${op()}</div><button class="big primary" data-a="ok">${forcar ? 'Mandar para a banda' : 'Salvar'} <span>›</span></button>`, async e => {
      const c = e.target.closest('[data-para]'); if (c) { para = c.dataset.para; document.getElementById('bnOp').innerHTML = op(); return; }
      const ok = e.target.closest('[data-a="ok"]'); if (!ok) return;
      const txt = (document.getElementById('bnT').value || '').trim().slice(0, 500); if (!txt) { app.toast('Escreva primeiro'); return; }
      if (para === 'me') { const P = app.state().prefs; P[song.id] = P[song.id] || {}; P[song.id].mn = (P[song.id].mn || []).concat(txt); app.save(); app.close(); app.avisos(); return; }
      ok.disabled = true;
      try { await addDoc(collection(db, 'bandas', cod, 'notas'), { autor: uid(), nome: nome().slice(0, 60), song: song.id, txt, u: serverTimestamp() }); app.close(); app.toast('Mandado para a banda'); }
      catch (x) { ok.disabled = false; toastErro('Não deu para mandar agora.'); }
    }, null, 'Cancelar');
    setTimeout(() => { const t = document.getElementById('bnT'); if (t) t.focus(); }, 80);
  }
  return { ouvir, lista, apagar, nova };
}

// =====================================================================================================
// PORTA 1 · o link (?banda=CÓDIGO). Abre sem conta (login invisível só deste link); com a conta do Google vê tudo e entra na equipe
// =====================================================================================================
async function visita(cod) {
  const fb = initializeApp(CFG, 'banda'), auth = getAuth(fb), db = getFirestore(fb); // app separado: nunca mexe no login do Calisto de quem abriu
  const st = document.createElement('style');
  st.textContent = `#bdHome{padding:14px 14px calc(30px + env(safe-area-inset-bottom,0px));max-width:760px;margin:0 auto}
#bdHome h1{font-size:1.5rem;margin:6px 0 2px;line-height:1.15}#bdHome .bddr{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:4px 14px;margin:12px 0}
#bdHome .bddr summary{cursor:pointer;font-weight:700;padding:10px 0;display:flex;justify-content:space-between;gap:10px}#bdHome .bddr summary small{color:var(--muted);font-weight:500}
#bdHome .btn{flex:1;display:flex;align-items:center;justify-content:center;min-height:48px;border-radius:12px;border:1px solid var(--line);background:var(--panel);color:var(--ink);text-decoration:none;font-weight:700;padding:0 10px;text-align:center}
#bdHome .bdlist{list-style:none;margin:8px 0;padding:0}#bdHome .bdlist li{display:flex;align-items:center;gap:10px;border-bottom:1px solid var(--line)}
#bdHome .bdlist .open{flex:1;padding:12px 2px;cursor:pointer}#bdHome .bdlist .t{font-weight:700}#bdHome .bdlist .a{color:var(--muted);font-size:.85rem}#bdHome .bdlist .k{color:var(--chord);font-weight:700;white-space:nowrap}
#bdHome .bdblk{color:var(--accent);font-weight:800;letter-spacing:.06em;text-transform:uppercase;font-size:.85rem;padding:16px 0 4px;border-bottom:2px solid var(--accent)!important;justify-content:space-between}#bdHome .bdblk small{color:var(--muted);font-weight:600;letter-spacing:0;text-transform:none}
#bdHome .bdfala{font-style:italic;padding:8px 0;color:var(--ink);opacity:.9}#bdHome .bdrec{padding:8px 0 8px 8px;border-left:3px solid #7fb8a4!important}#bdHome .bdfim{margin-top:18px}#bdHome .bdfim a{color:var(--accent)}
#bdHome .btn.pri{background:var(--accent);color:#1a1208;border-color:var(--accent)}#bdHome button.btn{font:inherit;font-weight:700}
#bdHome .bdapp{background:var(--panel);border:1px solid var(--accent);border-radius:12px;padding:10px 12px;margin:10px 0;display:flex;gap:10px;align-items:center}
#bdHome .bdconta{margin-top:14px;border-top:1px solid var(--line);padding-top:10px}`;
  document.head.appendChild(st);
  const home = document.createElement('section'); home.id = 'bdHome';
  document.body.insertBefore(home, document.getElementById('stage'));
  home.innerHTML = '<p class="spnote" style="padding:40px 4px">Abrindo o set da banda…</p>';

  const DK = 'calisto.banda.' + cod + '.set', VK = 'calisto.banda.' + cod + '.cp';
  let D = null, PV = null, EQ = null, u = null, infoAberta = false, sig = '', pediu = false, subPV = null, subEQ = null, envT = 0;
  const conta = () => !!(u && !u.isAnonymous);
  const meu = () => conta() ? papel(D, u.uid) : 'musico';
  const meuNome = () => perfil().nome || '';
  const nomeConta = () => (u && (u.displayName || (u.email || '').split('@')[0])) || '';
  const quem = () => meuNome() || nomeConta() || 'Sem nome';
  const infoToda = () => Object.assign({}, (D && D.info) || {}, PV || {});
  const notas = notasDe({ db, uid: () => u && u.uid, nome: quem, codDe: () => cod, chefe: () => editaSet(meu()), padrao: () => editaSet(meu()) ? 'band' : 'me' });
  const porId = id => app.state().songs.find(s => s.id === id);
  const ids = () => ((D && D.set && D.set.seq) || []).filter(x => x.s && (D.songs || {})[x.s]).map(x => x.s);

  // aplica o set no espaço separado do aparelho: músicas, ordem, blocos/falas/recados, tom e capo do show (o capo que o músico mudou fica)
  function aplicar() {
    const S = app.state(), seq = (D.set && D.set.seq) || [], so = D.songs || {}, inst = perfil().func;
    const { ids: L, cuts } = seqParaPl(seq, id => !!so[id]);
    const songs = L.map(id => Object.assign({ id }, so[id])), last = ler(VK, {}), prefs = {};
    for (const id of L) {
      const p = Object.assign({}, S.prefs[id]), cp = (D.set.cp || {})[id] || 0;
      p.tr = (D.set.tr || {})[id] || 0;
      if (p.c == null || p.c === last[id]) p.c = cp; last[id] = cp;
      if (p.vmd == null) { p.vmd = 1; if (/bateria|percuss/i.test(inst)) p.vm = 'le'; } // bateria abre em "Só letra" (uma vez; depois vale o que ele escolher)
      prefs[id] = p;
    }
    por(VK, last);
    const velho = S.pls.find(x => x.id === 'banda'), fora = velho && velho.fora ? velho.fora.filter(id => so[id] && !L.includes(id)) : [];
    const novo = JSON.stringify([songs, cuts, D.set.tr, D.set.cp]);
    app.apply({ songs, pls: [Object.assign({ id: 'banda', name: (D.info && D.info.nome) || D.set.nome || 'Set da banda', items: L, cuts }, fora.length ? { fora } : {})], prefs });
    if (sig && sig !== novo) app.reshow(); sig = novo;
  }

  function desenhar() {
    if (!D) return;
    const r = meu(), I = infoToda(), seq = (D.set && D.set.seq) || [], so = D.songs || {}, tr = D.set.tr || {}, cp = D.set.cp || {};
    document.body.classList.toggle('bdAdm', editaSet(r));
    if (!editaSet(r) && document.body.classList.contains('bdEd')) fimEd();
    // blocos com o tempo de cada um
    const blocos = []; let atual = null;
    for (const x of seq) { if (x.b != null) { atual = { n: x.b, ids: [] }; blocos.push(atual); } else if (x.s && so[x.s] && atual) atual.ids.push(x.s); }
    let n = 0, bi = 0;
    const linhas = seq.map(x => {
      if (x.s) { const s = so[x.s]; if (!s) return ''; const k = app.key(s.key, tr[x.s] || 0) || ''; return `<li><div class="open" data-bdi="${n++}"><div class="t">${n}. ${esc(s.title)}</div><div class="a">${esc(s.artist)}</div></div><span class="k">${esc(k)}${cp[x.s] ? ' · capo ' + cp[x.s] : ''}</span></li>`; }
      if (x.b != null) { const b = blocos[bi++]; return `<li class="bdblk"><span>${esc(x.b)}</span>${b && b.ids.length ? `<small>${b.ids.length} · ≈ ${esc(app.tempo(b.ids))}</small>` : ''}</li>`; }
      if (x.f != null) return `<li class="bdfala">💬 ${esc(x.f)}</li>`;
      if (x.r != null) return `<li class="bdfala bdrec">📝 Banda: ${esc(x.r)}</li>`;
      return '';
    }).join('');
    const todos = ids(), travado = !!(D.info && D.info.trava) && !PV;
    const temInfo = CAMPOV.some(([k]) => I[k]);
    const ligado = (ler(LIGADOS, []) || []).includes(cod);
    home.innerHTML = `<h1>🎸 ${esc(I.nome || D.set.nome || 'Set da banda')}</h1>
      <div class="spnote">Enviado por ${esc(D.donoNome || '')}${meuNome() ? ` · você: <b style="color:var(--ink)">${esc(meuNome())}</b>${NOME_PAPEL[r] && r !== 'dono' ? ' · ' + NOME_PAPEL[r].toLowerCase() : ''} <button class="mini" data-bd="nome">trocar</button>` : ''}</div>
      ${ligado ? `<div class="bdapp"><span style="flex:1">Este show já está no seu Calisto. Pode abrir por lá: o que mudar chega sozinho.</span><a class="btn pri" href="${esc(base())}" target="_blank" rel="noopener" style="flex:none">Abrir no app</a></div>` : ''}
      ${temInfo || travado ? `<details class="bddr"${infoAberta ? ' open' : ''}><summary>Informações do show<small>${esc(I.data || '')}</small></summary>${infoHtml(I)}${travado ? travaHtml(!conta()) : ''}${comanda(r) ? '<div class="row" style="margin:8px 0"><button class="btn" data-bd="info">✏️ Editar Informações</button></div>' : ''}</details>`
        : comanda(r) ? '<div class="row" style="margin:12px 0"><button class="btn" data-bd="info">✏️ Escrever as Informações do show</button></div>' : ''}
      ${botoesHtml(I, 'btn')}
      ${conta() && EQ ? `<details class="bddr"><summary>Equipe<small>${EQ.length}</small></summary>${equipeHtml(EQ, D, u.uid, comanda(r))}${comanda(r) ? '<p class="spnote">Admin mexe na setlist. Quem pediu para ser produtor, quem criou o set confirma.</p>' : ''}</details>` : ''}
      ${editaSet(r) ? `<div class="row" style="margin-top:12px"><button class="btn pri" data-bd="editar">✏️ Editar setlist</button></div><p class="spnote">${esc(NOME_PAPEL[r])}: ordem, tom, blocos, falas, recados e tirar músicas. Chega para toda a banda.${D.set.por ? ' Última mudança: ' + esc(D.set.por) + '.' : ''}</p>`
        : `<p class="spnote" style="margin-top:12px">🔒 A ordem é de quem criou o set. Toque numa música para tocar.</p>`}
      <ul class="bdlist">${linhas || '<li class="bdfala">Set vazio por enquanto.</li>'}</ul>
      ${todos.length ? `<p class="spnote">${todos.length} músicas · ≈ ${esc(app.tempo(todos))}</p>` : ''}
      <div class="row" style="margin-top:10px"><button class="btn" data-bd="recado">📝 Recado para a banda</button></div>
      <div class="row" style="margin-top:8px">${app.podePdf() ? '<button class="btn" data-bd="pdf">🖨️ Imprimir roteiro</button>' : ''}<button class="btn" data-bd="texto">Mandar em texto</button></div>
      <div class="row" style="margin-top:8px"><button class="btn" data-bd="addmeu">➕ Adicionar ao meu Calisto</button></div>
      <div class="bdconta spnote">${!conta() ? `Entre com a sua conta para ver tudo do show e entrar na equipe. <button class="mini" data-bd="entrar">Entrar com Google</button>`
        : `Você entrou como <b style="color:var(--ink)">${esc(nomeConta())}</b>${r === 'musico' ? '. Para ajudar a montar o set, peça para te marcarem como admin.' : ''} <button class="mini" data-bd="cad">Meu cadastro</button> <button class="mini" data-bd="sair">Sair</button>`}</div>
      <p class="spnote bdfim">Quer o Calisto completo, com as suas músicas? <a href="${esc(base())}" target="_blank" rel="noopener">Conheça o Calisto</a></p>`;
  }

  // ---------- admin, produtor e dono: editam o set na MESMA tela de playlist do app (arrastar, + Bloco, tom no palco, tirar) ----------
  function abrirEd() { if (!editaSet(meu())) return; document.body.classList.add('bdEd'); app.abrirPl('banda'); scrollTo(0, 0); app.toast('Arraste pela ⠿, + Bloco para bloco, fala ou recado. O tom muda no palco (♭ ♯).'); }
  function fimEd() { if (!document.body.classList.contains('bdEd')) return; document.body.classList.remove('bdEd'); enviarJa(); desenhar(); scrollTo(0, 0); }
  function enviarJa() { if (envT) { clearTimeout(envT); envT = 0; enviarSet(); } }
  async function enviarSet() {
    envT = 0; if (!D || !editaSet(meu())) return;
    const p = app.state().pls.find(x => x.id === 'banda'); if (!p) return;
    const set = setDaPl(p, D, quem()); if (mesmoSet(set, D.set)) return;
    try { await updateDoc(doc(db, 'bandas', cod), { set, u: serverTimestamp() }); }
    catch (x) { console.warn('Calisto banda admin', x); toastErro('Não deu para mandar a mudança. Confira se você ainda pode editar.'); }
  }
  const mudou = () => { if (D && editaSet(meu())) { clearTimeout(envT); envT = setTimeout(enviarSet, 1200); } };

  // ---------- Informações e equipe (dono e produtor) ----------
  let infoT = 0, infoNovo = null;
  function editarInfo() {
    if (!comanda(meu())) return;
    infoNovo = infoToda();
    app.modal('✏️ Informações do show', formInfo(infoNovo, 'Salva sozinho e chega para a banda.'), null, () => { clearTimeout(infoT); gravarInfo(); }, 'Pronto');
    document.getElementById('mBody').addEventListener('input', e => { const k = e.target.dataset.f; if (!k) return; infoNovo[k] = e.target.value; clearTimeout(infoT); infoT = setTimeout(gravarInfo, 900); });
  }
  async function gravarInfo() {
    if (!infoNovo || !D) return; const I = infoNovo;
    const pub = Object.assign(pick(I, PUB.filter(k => k !== 'spotify')), D.info && D.info.spotify ? { spotify: D.info.spotify } : {}, { trava: 1, pv: pvHash(I), por: quem().slice(0, 60) });
    try { await setDoc(doc(db, 'bandas', cod, 'priv', 'info'), Object.assign(pick(I, PRIV), { u: serverTimestamp() })); await updateDoc(doc(db, 'bandas', cod), { info: pub, u: serverTimestamp() }); }
    catch (x) { console.warn('Calisto banda info', x); toastErro('Não deu para salvar as Informações agora.'); }
  }
  async function mexerPapel(t) {
    if (!D) return; const r = meu();
    try {
      if (t.dataset.prod != null) { if (r !== 'dono') return; const ja = (D.produtores || []).includes(t.dataset.prod); await updateDoc(doc(db, 'bandas', cod), { produtores: ja ? arrayRemove(t.dataset.prod) : arrayUnion(t.dataset.prod), u: serverTimestamp() }); app.toast(ja ? 'Não é mais produtor' : 'Produtor confirmado'); }
      else if (t.dataset.adm != null) { if (!comanda(r)) return; const ja = (D.admins || []).includes(t.dataset.adm); await updateDoc(doc(db, 'bandas', cod), { admins: ja ? arrayRemove(t.dataset.adm) : arrayUnion(t.dataset.adm), u: serverTimestamp() }); app.toast(ja ? 'Não é mais admin' : 'Agora é admin: mexe na setlist'); }
    } catch (x) { console.warn('Calisto banda papel', x); toastErro('Não deu agora. Tente de novo.'); }
  }

  // ---------- conta do Google: ver tudo do show e entrar na equipe ----------
  function entrarConta() {
    const prov = new GoogleAuthProvider(); prov.setCustomParameters({ prompt: 'select_account' });
    const velho = u; if (velho && velho.isAnonymous) deleteDoc(doc(db, 'bandas', cod, 'abriu', velho.uid)).catch(() => {}); // a entrada sem conta sai da lista de quem abriu
    signInWithPopup(auth, prov).then(r => { u = r.user; depoisDeEntrar(true); })
      .catch(e => {
        const c = (e && e.code) || '';
        if (/popup-blocked|operation-not-supported/.test(c)) { por('calisto.banda.redir', cod); return signInWithRedirect(auth, prov); }
        abriu(); if (!/popup-closed|cancelled-popup/.test(c)) app.toast('Não deu para entrar agora. Tente de novo.');
      });
  }
  async function depoisDeEntrar(agora) {
    abriu(); ouvirConta(); desenhar();
    if (!conta()) return;
    let tem = false; try { tem = (await getDoc(doc(db, 'bandas', cod, 'equipe', u.uid))).exists(); } catch (e) {}
    if (!tem) cadastro({ titulo: 'Entrar na equipe do show', intro: 'Assim a banda sabe quem é quem e como falar com você.', conta: true, depois: P => gravarEquipe(db, cod, u.uid, P).then(() => { abriu(); app.toast(P.func === 'Produtor' ? 'Pronto. Quem criou o set vai confirmar você como produtor.' : 'Pronto, você está na equipe.'); }).catch(() => toastErro('Não deu para salvar o cadastro agora.')) });
    else if (agora) app.toast('Pronto. Agora você vê tudo do show.');
  }
  function ouvirConta() {
    if (subPV) { subPV(); subPV = null; } if (subEQ) { subEQ(); subEQ = null; }
    PV = null; EQ = null; if (!conta()) return;
    subPV = onSnapshot(doc(db, 'bandas', cod, 'priv', 'info'), s => { PV = s.exists() ? sem(s.data(), ['u', 'por']) : null; desenhar(); }, () => { PV = null; });
    subEQ = onSnapshot(collection(db, 'bandas', cod, 'equipe'), q => { const L = []; q.forEach(d => L.push(Object.assign({ uid: d.id }, d.data()))); EQ = L.sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt')); desenhar(); }, () => { EQ = null; });
  }
  async function sairConta() {
    fimEd();
    try { await signOut(auth); u = (await signInAnonymously(auth)).user; } catch (e) { console.warn('Calisto banda sair', e); }
    abriu(); ouvirConta(); desenhar();
  }

  // ---------- Adicionar ao meu Calisto: o set fica ligado no app de quem abriu ----------
  function addMeu() {
    if (!D) return;
    const so = D.songs || {}, { ids: L, cuts } = seqParaPl(D.set.seq, id => !!so[id]), prefs = {};
    const songs = L.map(id => Object.assign({ id }, so[id]));
    for (const id of L) { const t = (D.set.tr || {})[id] || 0, c = (D.set.cp || {})[id] || 0; if (t || c) prefs[id] = Object.assign(t ? { tr: t } : {}, c ? { c } : {}); }
    const nome = '🎸 ' + ((D.info && D.info.nome) || D.set.nome || 'Set da banda');
    app.modal('Adicionar ao meu Calisto', `<p style="margin:0 0 10px">O show <b>${esc(nome)}</b> vai para a pasta 🎸 do seu Calisto, com as ${L.length} músicas, as Informações, o tom e o capo.</p>
      <p class="spnote">Daí em diante você abre por lá, sem precisar deste link: o que a banda mudar chega sozinho, e quem criou o set continua vendo quem abriu. Entre na sua conta do Calisto para o show aparecer.</p>
      <button class="big primary" data-a="ok">Adicionar e abrir meu Calisto <span>›</span></button>`, e => {
      if (!e.target.closest('[data-a="ok"]')) return;
      por('calisto.receber', { calisto: 'backup', v: 1, rotulo: nome, songs, pls: [Object.assign({ id: 'bd' + Date.now().toString(36), name: nome, items: L, cuts, lig: cod, ligDono: D.donoNome || '' }, https(D.info && D.info.spotify) ? { spotify: { url: https(D.info.spotify), alheia: 1 } } : {})], prefs, singers: [] });
      app.close(); window.open(base(), '_blank');
    }, null, 'Cancelar');
  }
  function fim(apagado) {
    const tinha = !!D || !!ler(DK, null); D = null; por(DK, null); document.body.classList.remove('bdEd', 'bdAdm');
    if (!tinha) { home.innerHTML = `<h1>🎸 Set da banda</h1><p class="spnote" style="font-size:1rem">Não achei este set. Confira o link com quem mandou.</p>`; return; }
    app.apply({ songs: [], pls: [], prefs: {} }); app.reshow();
    home.innerHTML = `<h1>🎸 Set encerrado</h1><p class="spnote" style="font-size:1rem">${apagado ? 'Quem criou este set apagou o link.' : 'Quem criou este set parou de compartilhar.'} Se precisar, peça o link novo para quem mandou.</p><p class="spnote bdfim">Quer o Calisto completo, com as suas músicas? <a href="${esc(base())}" target="_blank" rel="noopener">Conheça o Calisto</a></p>`;
  }
  const abriu = () => { if (u) setDoc(doc(db, 'bandas', cod, 'abriu', u.uid), Object.assign({ nome: quem().slice(0, 60), func: String(perfil().func || '').slice(0, 30), u: serverTimestamp() }, conta() ? { conta: true, email: (u.email || '').slice(0, 80) } : {})).catch(e => console.warn('Calisto abriu', e)); };

  home.addEventListener('click', e => {
    const pr = e.target.closest('[data-prod],[data-adm]'); if (pr) return mexerPapel(pr);
    const b = e.target.closest('[data-bd]'), bd = b && b.dataset.bd;
    if (bd === 'editar') return abrirEd();
    if (bd === 'info') return editarInfo();
    if (bd === 'entrar') return entrarConta();
    if (bd === 'sair') return sairConta();
    if (bd === 'addmeu') return addMeu();
    if (bd === 'pdf') return app.pdf('banda');
    if (bd === 'texto') return app.texto('banda');
    if (bd === 'recado') return escolherMusica(ids(), porId, s => notas.nova(s, 'banda', 'band'));
    if (bd === 'nome' || bd === 'cad') return cadastro({ conta: conta(), depois: P => { abriu(); if (conta()) gravarEquipe(db, cod, u.uid, P).catch(() => {}); desenhar(); } });
    const o = e.target.closest('[data-bdi]'); if (o && D) { app.tocar(ids(), +o.dataset.bdi, 'banda'); return; }
  });
  home.addEventListener('toggle', e => { if (e.target.matches('details.bddr') && /Informações/.test(e.target.querySelector('summary').textContent)) infoAberta = e.target.open; }, true);
  window.calistoBanda = { visita: true, notas: notas.lista, podeNota: () => true, novaNota: notas.nova, apagarNota: notas.apagar, changed: mudou, fimEd, edita: () => !!D && editaSet(meu()),
    quando: () => quandoDe(D && D.info && D.info.data) };

  // abre na hora com o que já está no aparelho (funciona sem internet depois da 1ª vez)
  const salvo = ler(DK, null);
  if (salvo) { D = Object.assign({}, salvo, { songs: Object.fromEntries(app.state().songs.map(s => [s.id, s])) }); desenhar(); }

  try { const r = await getRedirectResult(auth); if (r && r.user) u = r.user; } catch (e) { console.warn('Calisto banda google', e); } // volta do login do Google pelo redirecionamento
  try { if (!u) u = await new Promise(ok => { const un = onAuthStateChanged(auth, x => { un(); ok(x); }); }); if (!u) u = (await signInAnonymously(auth)).user; }
  catch (e) { console.warn('Calisto banda login', e); if (!D) home.innerHTML = `<h1>🎸 Set da banda</h1><p class="spnote" style="font-size:1rem">${navigator.onLine ? 'Não consegui abrir o set agora. Feche e abra o link de novo.' : 'Sem internet. Conecte uma vez para baixar o set; depois ele fica no celular.'}</p>`; return; }
  ouvirConta();

  onSnapshot(doc(db, 'bandas', cod), snap => {
    if (!snap.exists()) return fim(true);
    const d = snap.data(); if (!d.ativo) return fim(false);
    if (snap.metadata.hasPendingWrites && D) { D = d; return; } // o que este aparelho acabou de mandar já está na tela
    D = d; por(DK, { info: d.info, set: d.set, donoNome: d.donoNome, admins: d.admins || [], produtores: d.produtores || [], dono: d.dono });
    aplicar(); desenhar(); app.avisos();
    if (!pediu) {
      pediu = true;
      if (conta()) depoisDeEntrar(ler('calisto.banda.redir', '') === cod); // voltou do login por redirecionamento ou já tinha entrado antes
      else if (!meuNome()) cadastro({ conta: false, depois: () => { abriu(); desenhar(); }, pular: abriu }); // nome só na 1ª vez, e só se o set existe
      else abriu();
      por('calisto.banda.redir', null);
    }
  }, e => { console.warn('Calisto banda', e); if (!D) home.innerHTML = `<h1>🎸 Set da banda</h1><p class="spnote" style="font-size:1rem">Não achei este set. Confira o link com quem mandou.</p>`; });
  notas.ouvir(cod);
}

// =====================================================================================================
// PORTA 2 · o app. Quem criou o set (p.banda) e quem tem o set ligado (p.lig, veio do "Adicionar ao meu Calisto")
// =====================================================================================================
function dono() {
  const fb = getApps().length ? getApp() : initializeApp(CFG); // o mesmo app da sincronização: o login é o mesmo
  const auth = getAuth(fb), db = getFirestore(fb);
  let user = null;
  onAuthStateChanged(auth, u => { user = u && !u.isAnonymous ? u : null; if (user) { agendar(); ligar(); } });

  const linkDe = cod => base() + '?banda=' + cod;
  const novoCod = () => { const A = 'abcdefghijkmnpqrstuvwxyz23456789', r = crypto.getRandomValues(new Uint8Array(10)); return [...r].map(x => A[x % A.length]).join(''); };
  const nomeU = () => (user && (user.displayName || (user.email || '').split('@')[0])) || 'Calisto';
  const quemSou = () => perfil().nome || nomeU();
  const mapaLocal = k => ({ get: () => ler(k, {}) || {}, set(cod, h) { const o = this.get(); if (h == null) delete o[cod]; else o[cod] = h; por(k, o); } });
  const enviados = mapaLocal('calisto.banda.h');   // o que já foi mandado (por código), para só mandar quando mudar
  const setsVistos = mapaLocal('calisto.banda.s'); // a setlist da nuvem que este aparelho já conhece (mandou ou puxou)
  const infosVistas = mapaLocal('calisto.banda.i'); // as Informações da nuvem que este aparelho já conhece

  // ---------- dono: vigia cada set. Quando um admin ou produtor mexe (pelo link ou pelo app dele), a mudança vem para a playlist ----------
  const vig = {};
  function vigiar(cod) {
    if (vig[cod]) return vig[cod];
    return vig[cod] = new Promise(ok => {
      let um = false; const pronto = () => { if (!um) { um = true; ok(); } };
      onSnapshot(doc(db, 'bandas', cod), snap => { if (snap.metadata.hasPendingWrites || !snap.exists()) return pronto(); checar(cod, snap.data()).catch(e => console.warn('Calisto banda checar', e)).finally(pronto); }, e => { console.warn('Calisto banda vigiar', e); pronto(); });
      setTimeout(pronto, 5000);
    });
  }
  async function checar(cod, d) {
    const p = app.state().pls.find(x => x.banda && x.banda.cod === cod); if (!p || p.banda.parado || !d.ativo) return;
    p.banda.prod = d.produtores || []; p.banda.admins = d.admins || [];
    if (d.set) { const h = hashSet(d.set), k = setsVistos.get()[cod]; setsVistos.set(cod, h); if (k !== undefined && h !== k && d.set.por) puxar(p, d.set); }
    if (d.info) {
      const h = hashStr(canon(d.info)), k = infosVistas.get()[cod]; infosVistas.set(cod, h);
      if (k !== undefined && h !== k && d.info.por) { // um produtor mexeu nas Informações
        let pv = {}; if (d.info.trava) { try { const s = await getDoc(doc(db, 'bandas', cod, 'priv', 'info')); if (s.exists()) pv = pick(s.data(), PRIV); } catch (e) { return; } }
        const q = app.state().pls.find(x => x.banda && x.banda.cod === cod) || p;
        q.banda.info = Object.assign(pick(d.info, PUB.filter(x => x !== 'spotify')), d.info.trava ? pv : pick(d.info, PRIV));
        app.save(); app.redraw(); app.toast(`${d.info.por} mudou as Informações de "${q.name}"`, true);
      }
    }
  }
  function puxar(p, set) {
    const S = app.state(), P = S.prefs, tem = new Set(p.items.concat(p.fora || [])), { ids, cuts } = seqParaPl(set.seq, id => tem.has(id) || S.songs.some(s => s.id === id));
    app.snap('mudança no set da banda');
    for (const id of ids) { // o tom da playlist mora no tom da artista da playlist ou no meu tom (o Calisto não tem tom por playlist)
      const t = (set.tr || {})[id] || 0; if (t === (app.pl.tr(p, id) || 0)) continue;
      const pf = P[id] = P[id] || {};
      if (p.singer && pf.v && pf.v[p.singer] != null) pf.v[p.singer] = t; else pf.tr = t;
    }
    const sai = p.items.filter(id => !ids.includes(id)); if (sai.length) p.fora = (p.fora || []).filter(x => !sai.includes(x) && !ids.includes(x)).concat(sai);
    p.items = ids; if (cuts.length) p.cuts = cuts; else delete p.cuts;
    app.save(); app.redraw(); app.toast(`${set.por || 'Um admin'} mudou a setlist de "${p.name}"`, true);
  }

  // o set como a banda vai ver: só as músicas desta playlist
  function conteudo(p) {
    const S = app.state(), by = new Map(S.songs.map(s => [s.id, s])), seq = plParaSeq(p, id => by.has(id)), songs = {}, tr = {}, cp = {};
    for (const x of seq) {
      if (!x.s) continue; const s = by.get(x.s);
      songs[x.s] = Object.assign({ title: s.title || '', artist: s.artist || '', key: s.key || '', capo: s.capo || 0, text: s.text || '', dur: s.dur || 0 }, s.afin ? { afin: s.afin } : {});
      tr[x.s] = app.pl.tr(p, x.s) || 0; cp[x.s] = app.pl.capo(p, s) || 0;
    }
    return { set: { nome: p.name, seq, tr, cp }, songs };
  }
  const infoDe = p => Object.assign({ nome: p.name }, p.banda.info || {}, p.spotify && p.spotify.url && !p.spotify.alheia ? { spotify: p.spotify.url } : {});

  let timer = 0, enviando = false, deNovo = false; /* 07/12: mudança que chega durante um envio manda de novo no fim */
  function agendar() { clearTimeout(timer); timer = setTimeout(enviarTudo, 2500); }
  async function enviarTudo() {
    if (!user) return; if (enviando) { deNovo = true; return; } enviando = true; deNovo = false;
    try {
      const h0 = enviados.get();
      for (const p0 of app.state().pls) {
        if (!p0.banda || !p0.banda.cod || p0.banda.parado) continue;
        const cod = p0.banda.cod; notas.ouvir(cod);
        await vigiar(cod); // antes de mandar, puxa o que um admin ou produtor mudou (senão o envio passaria por cima)
        const p = app.state().pls.find(x => x.banda && x.banda.cod === cod); if (!p || p.banda.parado) continue;
        const c = conteudo(p), full = infoDe(p), h = hashStr(JSON.stringify([c, full]));
        if (h0[cod] === h) continue;
        // 08/12: o sensível vai para a parte protegida; se as regras ainda não deixam, continua tudo no info (como antes)
        let info = full;
        try { await setDoc(doc(db, 'bandas', cod, 'priv', 'info'), Object.assign(pick(full, PRIV), { u: serverTimestamp() })); info = Object.assign(pick(full, PUB), { trava: 1, pv: pvHash(full) }); }
        catch (e) { console.warn('Calisto banda priv (regras antigas?)', e); }
        setsVistos.set(cod, hashSet(c.set)); infosVistas.set(cod, hashStr(canon(info)));
        await updateDoc(doc(db, 'bandas', cod), { v: 1, ativo: true, info, set: c.set, songs: c.songs, u: serverTimestamp() }); // updateDoc troca cada campo inteiro (música tirada do set some da nuvem)
        h0[cod] = h; enviados.set(cod, h); p.banda.enviado = Date.now();
      }
    } catch (e) { console.warn('Calisto banda', e); }
    finally { enviando = false; if (deNovo) agendar(); }
  }

  async function criar(p) {
    const cod = novoCod(), c = conteudo(p);
    p.banda = { cod, info: { nome: p.name } };
    setsVistos.set(cod, hashSet(c.set));
    await setDoc(doc(db, 'bandas', cod), { v: 1, dono: user.uid, donoNome: nomeU(), ativo: true, admins: [], produtores: [], info: { nome: p.name }, set: c.set, songs: c.songs, u: serverTimestamp() });
    enviados.set(cod, null); p.banda.enviado = Date.now(); app.save(); app.redraw(); agendar(); // o envio seguinte já separa o que é protegido
  }

  async function listas(cod) {
    const L = async sub => { try { const q = await getDocs(collection(db, 'bandas', cod, sub)); const R = []; q.forEach(d => R.push(Object.assign({ uid: d.id }, d.data()))); return R; } catch (e) { return null; } };
    const [eq, ab] = await Promise.all([L('equipe'), L('abriu')]);
    return { eq: eq && eq.sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt')), ab: ab && ab.sort((a, b) => (b.u ? b.u.toMillis() : 0) - (a.u ? a.u.toMillis() : 0)) };
  }
  // equipe + quem abriu sem cadastro (os de antes ainda podem virar admin)
  async function preencherEquipe(cod, d, ctl) {
    const el = document.getElementById('bdEq'); if (!el) return;
    const { eq, ab } = await listas(cod), alvo = document.getElementById('bdEq'); if (!alvo) return;
    if (eq == null && ab == null) { alvo.innerHTML = '<p class="spnote">Não deu para ver agora (sem internet?).</p>'; return; }
    const noEq = new Set((eq || []).map(x => x.uid)), resto = (ab || []).filter(x => !noEq.has(x.uid) && x.uid !== d.dono), r = papel(d, user && user.uid);
    alvo.innerHTML = equipeHtml(eq || [], d, user && user.uid, ctl)
      + (resto.length ? `<div class="mlab" style="margin:12px 0 4px;color:var(--muted);font-size:.85rem">Abriram sem se cadastrar</div>` + resto.map(x => { const adm = (d.admins || []).includes(x.uid);
        return `<div class="row" style="align-items:center;gap:8px;padding:5px 0"><span style="flex:1;color:var(--ink)">${esc(x.nome || 'Sem nome')}${x.func ? ` <small style="color:var(--muted)">· ${esc(x.func)}</small>` : ''}<br><small style="color:var(--muted)">${x.u ? esc(hora(x.u.toMillis())) : ''}${x.app ? ' · pelo app' : ''}</small></span>${x.conta && ctl && comanda(r) ? `<button class="mini${adm ? ' on' : ''}" data-adm="${esc(x.uid)}">${adm ? '✓ admin' : 'Tornar admin'}</button>` : `<small style="color:var(--muted)">${x.conta ? '' : 'sem conta'}</small>`}</div>`; }).join('') : '')
      + (ctl ? '<p class="spnote" style="margin-top:8px">Admin mexe na setlist (ordem, tom, blocos, falas, recados). Produtor mexe também nas Informações e marca admins; a pessoa pede no cadastro e quem criou o set confirma.</p>' : '');
  }
  async function mexerPapel(cod, d, t, depois) {
    const r = papel(d, user && user.uid);
    try {
      if (t.dataset.prod != null) { if (r !== 'dono') return; const ja = (d.produtores || []).includes(t.dataset.prod); await updateDoc(doc(db, 'bandas', cod), { produtores: ja ? arrayRemove(t.dataset.prod) : arrayUnion(t.dataset.prod), u: serverTimestamp() }); d.produtores = ja ? d.produtores.filter(x => x !== t.dataset.prod) : (d.produtores || []).concat(t.dataset.prod); app.toast(ja ? 'Não é mais produtor' : 'Produtor confirmado'); }
      else { if (!comanda(r)) return; const ja = (d.admins || []).includes(t.dataset.adm); await updateDoc(doc(db, 'bandas', cod), { admins: ja ? arrayRemove(t.dataset.adm) : arrayUnion(t.dataset.adm), u: serverTimestamp() }); d.admins = ja ? d.admins.filter(x => x !== t.dataset.adm) : (d.admins || []).concat(t.dataset.adm); app.toast(ja ? 'Não é mais admin' : 'Agora é admin: mexe na setlist'); }
      depois();
    } catch (x) { console.warn('Calisto banda papel', x); toastErro('Não deu agora. Tente de novo.'); }
  }

  // ---------- painel do set (⋯ › 🎸 Modo banda e 📋 Infos). Mesmas abas para o dono e para quem tem o set ligado ----------
  async function painel(p, aba) {
    p = app.state().pls.find(x => x.id === p.id) || p; // a sincronização troca a playlist por uma cópia nova; sempre a de agora
    if (p.lig) return ligPainel(p, aba);
    if (!user) {
      app.modal('🎸 Modo banda', `<p class="spnote" style="font-size:1rem">Para mandar o set para a banda, entre na sua conta do Calisto (é ela que guarda o set na nuvem).</p><button class="big primary" data-a="entrar">Entrar <span>›</span></button>`,
        e => { if (e.target.closest('[data-a="entrar"]')) { app.close(); setTimeout(() => window.calistoSync && calistoSync.entrar(), 250); } }, null, 'Fechar');
      return;
    }
    if (!p.banda) {
      app.modal('🎸 Modo banda', `<p style="margin:0 0 10px">Manda <b>${esc(p.name)}</b> para a banda com um link. Os músicos abrem no celular <b>sem baixar nada</b>: setlist na ordem, tom e capo do show, cifras, blocos, falas e recados.</p>
        <p class="spnote">O que você mudar nesta playlist chega sozinho para eles. Quem entra com a conta vê também endereço, contatos e combinados, e se cadastra na equipe.</p>
        <button class="big primary" data-a="criar">Criar o set de banda <span>›</span></button>`,
        async e => { const b = e.target.closest('[data-a="criar"]'); if (!b) return; b.disabled = true; b.firstChild.textContent = 'Criando…';
          try { await criar(p); app.toast('Set de banda criado. Preencha as Informações e mande o link.'); painel(p, 'infoEd'); }
          catch (x) { console.warn('Calisto banda', x); b.disabled = false; b.firstChild.textContent = 'Criar o set de banda '; toastErro('Não consegui criar agora. Tente de novo daqui a pouco.'); } }, null, 'Fechar');
      return;
    }
    aba = aba || 'info';
    const B = p.banda, link = linkDe(B.cod), d = { dono: user.uid, admins: B.admins || [], produtores: B.prod || [] };
    const tabs = abas(aba);
    let corpo = '';
    if (aba === 'info') {
      const J = infoDe(p);
      corpo = `<div style="font-weight:700;font-size:1.1rem;margin-bottom:4px">${esc(J.nome || p.name)}</div>${infoHtml(J) || '<p class="spnote">Nada preenchido ainda. Toque em ✏️ Editar para escrever data, horários, endereço…</p>'}
        ${botoesHtml(J, 'big')}<button class="big primary" data-a="editinfo" style="margin-top:10px">✏️ Editar Informações <span>›</span></button>
        <p class="spnote">É assim que a banda vê. Endereço, ponto de encontro, contato, grupo e combinados só aparecem para quem entra com a conta.</p>`;
    } else if (aba === 'infoEd') {
      corpo = formInfo(Object.assign({ nome: p.name }, B.info || {}), `Salva sozinho e chega para a banda.${p.spotify && p.spotify.url ? ' O link do Spotify desta playlist vai junto.' : ''}`)
        + `<p class="spnote">A setlist é esta playlist: ordem, tons, blocos, falas e recados você muda aqui, como sempre.</p><button class="big primary" data-a="verinfo">✓ Pronto, ver como a banda vê <span>›</span></button>`;
    } else {
      corpo = `<div style="background:var(--panel);border:1px solid var(--accent);border-radius:12px;padding:10px 12px;font-size:.85rem;overflow-wrap:anywhere;margin-bottom:8px">${esc(link)}</div>
        <div class="row"><button data-a="copiar" style="flex:1">Copiar link</button><button data-a="wa" style="flex:1;color:#25d366">Mandar no WhatsApp</button></div>
        <p class="spnote">${B.parado ? '⏸ Compartilhamento parado: quem tem o link vê "set encerrado".' : B.enviado ? 'Atualizado para a banda em ' + esc(hora(B.enviado)) + '.' : ''}</p>
        <div class="mlab" style="margin:12px 0 4px;color:var(--muted);font-size:.85rem">Equipe</div><div id="bdEq" class="spnote">Carregando…</div>
        <button class="big" data-a="parar" style="margin-top:10px">${B.parado ? 'Compartilhar de novo' : 'Parar de compartilhar'} <span>›</span></button>
        <button class="big" data-a="apagar" style="color:var(--danger)">Apagar o set de banda <span>›</span></button>
        <p class="spnote">Apagar tira o link do ar para todos e apaga as anotações e a equipe. A playlist continua no seu Calisto.</p>`;
    }
    app.modal('🎸 ' + p.name, tabs + corpo, async e => {
      const t = e.target.closest('[data-tab],[data-a],[data-adm],[data-prod]'); if (!t) return;
      if (t.dataset.tab) return painel(p, t.dataset.tab);
      if (t.dataset.adm != null || t.dataset.prod != null) return mexerPapel(B.cod, d, t, () => { B.admins = d.admins; B.prod = d.produtores; app.save(); preencherEquipe(B.cod, d, true); });
      const a = t.dataset.a;
      if (a === 'editinfo') return painel(p, 'infoEd');
      if (a === 'verinfo') return painel(p, 'info');
      if (a === 'copiar') { try { await navigator.clipboard.writeText(link); app.toast('Link copiado'); } catch (x) { app.toast('Segure no link acima e copie'); } }
      else if (a === 'wa') {
        const I = infoDe(p), hor = String(I.hor || '').split('\n')[0];
        const msg = `🎸 *${I.nome || p.name}*\n${[I.data, hor].filter(Boolean).join(' · ')}\n\nSetlist, tons, cifras e informações do show:\n${link}\n\nAbre direto no celular, sem baixar nada. Entre com a sua conta para ver endereço e combinados e se cadastrar na equipe.`;
        window.open('https://wa.me/?text=' + encodeURIComponent(msg.replace(/\n{3,}/g, '\n\n')), '_blank', 'noopener');
      }
      else if (a === 'parar') {
        try {
          if (B.parado) { delete B.parado; enviados.set(B.cod, null); app.save(); await enviarTudo(); app.toast('Link no ar de novo'); }
          else { await updateDoc(doc(db, 'bandas', B.cod), { ativo: false, set: { nome: p.name, seq: [], tr: {}, cp: {} }, songs: {}, u: serverTimestamp() }); B.parado = true; app.save(); app.toast('Link encerrado para todos'); }
          painel(p, 'banda');
        } catch (x) { toastErro('Não deu agora. Tente de novo.'); }
      }
      else if (a === 'apagar') {
        if (!(t.dataset.arm && Date.now() - t.dataset.arm < 3000)) { t.dataset.arm = Date.now(); t.firstChild.textContent = 'Toque de novo para apagar o set '; return; }
        try {
          for (const sub of ['notas', 'abriu', 'equipe', 'priv']) { const q = await getDocs(collection(db, 'bandas', B.cod, sub)).catch(() => null); if (!q) continue; const b = writeBatch(db); q.forEach(x => b.delete(x.ref)); await b.commit(); }
          await deleteDoc(doc(db, 'bandas', B.cod));
          enviados.set(B.cod, null); setsVistos.set(B.cod, null); infosVistas.set(B.cod, null); delete p.banda; app.save(); app.close(); app.redraw(); app.toast('Set de banda apagado. A playlist continua aqui.');
        } catch (x) { console.warn('Calisto banda', x); toastErro('Não consegui apagar agora. Tente de novo.'); }
      }
    }, null, 'Pronto');
    const body = document.getElementById('mBody');
    if (aba === 'infoEd') {
      let t = 0;
      body.addEventListener('input', e => { const k = e.target.dataset.f; if (!k) return;
        // 06/12: a sincronização troca a playlist no meio do preenchimento; grava sempre na playlist de agora
        const P = app.state().pls.find(x => x.id === p.id) || p, Bv = P.banda || B; Bv.info = Bv.info || {}; Bv.info[k] = e.target.value; if (!e.target.value.trim()) delete Bv.info[k]; clearTimeout(t); t = setTimeout(() => app.save(), 600); });
    } else if (aba === 'banda') { vigiar(B.cod).then(() => { d.admins = B.admins || []; d.produtores = B.prod || []; preencherEquipe(B.cod, d, true); }); }
  }
  const abas = aba => `<div class="row" role="tablist" style="margin-bottom:12px">${[['info', 'Informações do show'], ['banda', 'Banda']].map(([k, n]) => `<button class="${aba.startsWith(k) ? 'on' : ''}" data-tab="${k}" style="flex:1">${n}</button>`).join('')}</div>`;

  // anotações e recados da banda também aparecem no palco de quem criou o set e de quem tem o set ligado
  const codDe = plId => { const p = plId && app.state().pls.find(x => x.id === plId); return !p ? '' : p.lig ? (p.ligFim ? '' : p.lig) : p.banda && p.banda.cod && !p.banda.parado ? p.banda.cod : ''; };
  const papelDe = plId => { const p = plId && app.state().pls.find(x => x.id === plId); if (!p) return 'musico'; if (p.banda) return 'dono'; return papel(ligD[p.lig], user && user.uid); };
  const notas = notasDe({ db, uid: () => user && user.uid, nome: quemSou, codDe, chefe: cod => { const p = app.state().pls.find(x => x.banda && x.banda.cod === cod); return !!p || editaSet(papel(ligD[cod], user && user.uid)); }, padrao: plId => editaSet(papelDe(plId)) ? 'band' : 'me' });

  // ---------- set ligado (p.lig = código). Acompanha a nuvem: músicas, ordem, blocos, falas, recados, tom e capo do show, Informações ----------
  const ligV = {}, ligD = {}, ligPV = {}, ligPVs = {}, ligAbriu = {}, ligCad = {};
  function ligar() {
    if (!user) return;
    const cods = [];
    for (const p of app.state().pls) {
      const cod = p.lig; if (!cod) continue; if (!p.ligFim) cods.push(cod); if (ligV[cod]) continue;
      ligV[cod] = onSnapshot(doc(db, 'bandas', cod), snap => ligAplicar(cod, snap.exists() ? snap.data() : null, snap.metadata.hasPendingWrites), e => console.warn('Calisto banda ligado', e));
      notas.ouvir(cod);
    }
    por(LIGADOS, cods); // o link mostra "Abrir no app" para quem já tem o show aqui
  }
  function ligAplicar(cod, d, meu) {
    const S = app.state(), p = S.pls.find(x => x.lig === cod); if (!p) return;
    if (!d || !d.ativo) {
      ligD[cod] = null;
      if (!p.ligFim) { p.ligFim = d ? 'parado' : 'apagado'; delete p.ligH; app.save(); app.redraw(); app.toast(`O set "${p.name}" ${d ? 'parou de ser compartilhado' : 'foi apagado'}. A playlist fica como cópia.`, true); }
      return;
    }
    ligD[cod] = d;
    if (!ligPVs[cod] && d.info && d.info.trava) ligPVs[cod] = onSnapshot(doc(db, 'bandas', cod, 'priv', 'info'), s => { ligPV[cod] = s.exists() ? pick(s.data(), PRIV) : {}; }, () => { ligPV[cod] = {}; });
    if (!ligAbriu[cod]) { ligAbriu[cod] = 1; setDoc(doc(db, 'bandas', cod, 'abriu', user.uid), { nome: quemSou().slice(0, 60), func: String(perfil().func || '').slice(0, 30), u: serverTimestamp(), conta: true, email: (user.email || '').slice(0, 80), app: true }).catch(() => {}); }
    if (meu) return; // o que este aparelho acabou de mandar (admin ou produtor) já está na playlist
    const h = hashStr(canon([d.set, d.songs, d.info, d.donoNome || '', d.admins || [], d.produtores || []]));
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
      if (!v || (pf.tr || 0) === v.t || editaSet(papel(d, user.uid))) pf.tr = t; // quem edita o set toca no tom do set
      if (!v || pf.c == null || pf.c === v.c) pf.c = c;
      visto[id] = { t, c };
    }
    if (p.fora) p.fora = p.fora.filter(id => so[id] && !ids.includes(id));
    const sai = p.items.filter(id => !ids.includes(id) && so[id]); if (sai.length && !primeira) p.fora = (p.fora || []).filter(x => !sai.includes(x)).concat(sai);
    if (p.fora && !p.fora.length) delete p.fora;
    p.items = ids; if (cuts.length) p.cuts = cuts; else delete p.cuts;
    p.name = '🎸 ' + ((d.info && d.info.nome) || d.set.nome || 'Set da banda'); p.ligDono = d.donoNome || ''; p.ligData = (d.info && d.info.data) || '';
    const sp = https(d.info && d.info.spotify); if (sp) p.spotify = { url: sp, alheia: 1 }; else if (p.spotify && p.spotify.alheia) delete p.spotify;
    if (!primeira && !(d.set.por && d.set.por === quemSou())) p.ligNovo = 1;
    p.ligH = h; arquivarPassados(); app.save(); app.redraw();
    if (!primeira) app.toast(`${d.set.por || d.donoNome || 'A banda'} mudou o set "${p.name}"`);
    if (!ligCad[cod]) { ligCad[cod] = 1; boasVindas(p, cod, primeira); }
  }
  // 1ª vez do show no app: avisa que o link não é mais preciso e pede o cadastro na equipe (uma vez por show)
  async function boasVindas(p, cod, primeira) {
    const K = 'calisto.banda.cad.' + cod; if (ler(K, 0)) return; // pergunta uma vez por aparelho; depois fica em 📋 Infos › Banda › Meu cadastro
    let tem = false; try { tem = (await getDoc(doc(db, 'bandas', cod, 'equipe', user.uid))).exists(); } catch (e) { return; }
    por(K, 1); if (tem) return;
    const intro = `<b>${esc(p.name)}</b> já está no seu Calisto, na pasta 🎸. Daqui pra frente, abra por aqui: não precisa mais do link. O que mudar no set chega sozinho.<br><br>Para a banda saber quem é quem:`;
    setTimeout(() => cadastro({ titulo: 'Você está no show', intro, conta: true, depois: P => gravarEquipe(db, cod, user.uid, P).then(() => { ligAbriu[cod] = 0; ligAplicar(cod, ligD[cod]); app.toast(P.func === 'Produtor' ? 'Pronto. Quem criou o set vai confirmar você como produtor.' : 'Pronto, você está na equipe.'); }).catch(() => toastErro('Não deu para salvar o cadastro agora.')) }), primeira ? 600 : 0);
  }
  // admin e produtor no app: o que mexem na playlist ligada vai para a banda (mesma tela, mesmo jeito do dono)
  let ligT = 0;
  function ligEnviar() {
    clearTimeout(ligT); ligT = setTimeout(async () => {
      for (const p of app.state().pls) {
        const d = p.lig && !p.ligFim && ligD[p.lig]; if (!d || !editaSet(papel(d, user && user.uid))) continue;
        const set = setDaPl(p, d, quemSou()); if (mesmoSet(set, d.set)) continue;
        try { await updateDoc(doc(db, 'bandas', p.lig), { set, u: serverTimestamp() }); }
        catch (x) { console.warn('Calisto banda admin', x); toastErro('Não deu para mandar a mudança do set. Confira se você ainda pode editar.'); }
      }
    }, 1500);
  }
  function ligPainel(p, aba) {
    const d = ligD[p.lig];
    if (!user) { app.modal(p.name, `<p class="spnote" style="font-size:1rem">Para este show acompanhar a banda, entre na sua conta do Calisto.</p><button class="big primary" data-a="entrar">Entrar <span>›</span></button>`, e => { if (e.target.closest('[data-a="entrar"]')) { app.close(); setTimeout(() => window.calistoSync && calistoSync.entrar(), 250); } }, null, 'Fechar'); return; }
    if (p.ligFim || !d) {
      app.modal(p.name, `<p class="spnote" style="font-size:1rem">${p.ligFim ? 'Quem criou este set ' + (p.ligFim === 'apagado' ? 'apagou o link' : 'parou de compartilhar') + '. A playlist fica no seu Calisto como cópia.' : 'Buscando o set da banda…'}</p>${p.ligFim ? '<button class="big" data-a="solta">Deixar só como cópia <span>›</span></button>' : ''}`,
        e => { if (e.target.closest('[data-a="solta"]')) soltar(p, true); }, null, 'Fechar');
      return;
    }
    aba = aba || 'info';
    const r = papel(d, user.uid), I = Object.assign({}, d.info || {}, ligPV[p.lig] || {});
    let corpo;
    if (aba === 'info') {
      corpo = `<p class="spnote" style="margin-top:0">Set de ${esc(d.donoNome || 'banda')}${r !== 'musico' ? ' · você é ' + esc(NOME_PAPEL[r].toLowerCase()) : ''} · o que mudar chega sozinho.</p>
        ${infoHtml(I) || '<p class="spnote">Sem informações do show ainda.</p>'}${botoesHtml(I, 'big')}
        ${comanda(r) ? '<button class="big primary" data-a="editinfo" style="margin-top:10px">✏️ Editar Informações <span>›</span></button>' : ''}
        <p class="spnote" style="margin-top:10px">${editaSet(r) ? 'Você mexe na setlist direto nesta playlist: arraste pela ⠿, + Bloco para bloco, fala ou recado, tom no palco. Chega para toda a banda.' : '🔒 A ordem é de quem criou o set. Para deixar um recado, use + Bloco › Recado, ou + Anotação no ⋯ da música.'}</p>`;
    } else if (aba === 'infoEd') {
      corpo = formInfo(I, 'Salva sozinho e chega para a banda e para quem criou o set.') + '<button class="big primary" data-a="verinfo">✓ Pronto <span>›</span></button>';
    } else {
      corpo = `<div id="bdEq" class="spnote">Carregando…</div><button class="big" data-a="cad" style="margin-top:10px">Meu cadastro <span>›</span></button>
        <button class="big" data-a="sair" style="margin-top:6px;color:var(--danger)">Sair do show <span>›</span></button><p class="spnote">Sair tira o show do seu Calisto. Você escolhe se as músicas ficam na sua biblioteca.</p>`;
    }
    let infoNovo = aba === 'infoEd' ? Object.assign({}, I) : null, tI = 0;
    const gravar = async () => {
      if (!infoNovo) return;
      const pub = Object.assign(pick(infoNovo, PUB.filter(k => k !== 'spotify')), d.info && d.info.spotify ? { spotify: d.info.spotify } : {}, { trava: 1, pv: pvHash(infoNovo), por: quemSou().slice(0, 60) });
      try { await setDoc(doc(db, 'bandas', p.lig, 'priv', 'info'), Object.assign(pick(infoNovo, PRIV), { u: serverTimestamp() })); await updateDoc(doc(db, 'bandas', p.lig), { info: pub, u: serverTimestamp() }); }
      catch (x) { console.warn('Calisto banda info', x); toastErro('Não deu para salvar as Informações agora.'); }
    };
    app.modal(p.name, abas(aba) + corpo, async e => {
      const t = e.target.closest('[data-tab],[data-a],[data-adm],[data-prod]'); if (!t) return;
      if (t.dataset.tab) { if (infoNovo) { clearTimeout(tI); await gravar(); } return ligPainel(p, t.dataset.tab); }
      if (t.dataset.adm != null || t.dataset.prod != null) return mexerPapel(p.lig, d, t, () => preencherEquipe(p.lig, d, true));
      const a = t.dataset.a;
      if (a === 'editinfo') return ligPainel(p, 'infoEd');
      if (a === 'verinfo') { clearTimeout(tI); await gravar(); return ligPainel(p, 'info'); }
      if (a === 'cad') return cadastro({ conta: true, depois: P => gravarEquipe(db, p.lig, user.uid, P).then(() => app.toast('Cadastro salvo')).catch(() => toastErro('Não deu para salvar agora.')) });
      if (a === 'sair') return sairDoShow(p);
    }, () => { if (infoNovo) { clearTimeout(tI); gravar(); } }, 'Pronto');
    const body = document.getElementById('mBody');
    if (aba === 'infoEd') body.addEventListener('input', e => { const k = e.target.dataset.f; if (!k) return; infoNovo[k] = e.target.value; clearTimeout(tI); tI = setTimeout(gravar, 900); });
    if (aba === 'banda') preencherEquipe(p.lig, d, comanda(r));
  }
  // Sair do show: a playlist sai do app; a pessoa escolhe se as músicas do set ficam na biblioteca
  function sairDoShow(p) {
    const cod = p.lig, S = app.state(), outras = new Set(S.pls.filter(x => x !== p).flatMap(x => x.items)), minhas = S.songs.filter(s => s.bd === cod && !outras.has(s.id));
    app.modal('Sair do show', `<p style="margin:0 0 10px">${esc(p.name)} sai do seu Calisto e para de receber as mudanças. Você pode voltar pelo link quando quiser.</p>
      <button class="big primary" data-a="fica">Sair e manter as ${minhas.length} músicas <span>›</span></button><button class="big" data-a="tira" style="color:var(--danger)">Sair e tirar as músicas <span>›</span></button>`,
      async e => {
        const a = e.target.closest('[data-a]'); if (!a) return;
        if (ligV[cod]) { ligV[cod](); delete ligV[cod]; } if (ligPVs[cod]) { ligPVs[cod](); delete ligPVs[cod]; } delete ligD[cod];
        deleteDoc(doc(db, 'bandas', cod, 'equipe', user.uid)).catch(() => {});
        const tira = a.dataset.a === 'tira', fora = new Set(minhas.map(s => s.id));
        app.snap('sair do show');
        const songs = tira ? S.songs.filter(s => !fora.has(s.id)) : S.songs.map(s => { if (s.bd === cod) delete s.bd; return s; });
        app.apply({ songs, pls: S.pls.filter(x => x !== p) }); app.save(); app.close(); ligar();
        app.toast(tira ? 'Você saiu do show. As músicas saíram também.' : 'Você saiu do show. As músicas ficaram na sua biblioteca.', true);
      }, null, 'Cancelar');
  }
  // set encerrado por quem criou: vira uma cópia comum
  function soltar(p) {
    const cod = p.lig; if (ligV[cod]) { ligV[cod](); delete ligV[cod]; }
    for (const k of ['lig', 'ligH', 'ligFim', 'ligVisto', 'ligDono', 'ligData', 'ligNovo']) delete p[k];
    for (const s of app.state().songs) if (s.bd === cod) delete s.bd;
    app.save(); app.close(); app.redraw(); app.toast('Pronto: a playlist ficou como cópia.');
  }

  // ---------- pasta 🎸: data do show e arquivo automático do que já passou (uma vez; se a pessoa desarquivar, fica) ----------
  const quando = p => quandoDe(p.banda ? (p.banda.info || {}).data : p.ligData);
  function arquivarPassados() {
    const ontem = Date.now() - 36 * 3600e3; let mudou = false;
    for (const p of app.state().pls) { if (!(p.banda || p.lig) || p.arqAuto || p.arch) continue; const q = quando(p); if (q && q.t < ontem) { p.arch = true; p.arqAuto = 1; mudou = true; } }
    return mudou;
  }
  if (arquivarPassados()) app.save();

  window.calistoBanda = { painel, changed: () => { if (user) { agendar(); ligar(); ligEnviar(); } }, notas: notas.lista, podeNota: plId => !!(user && codDe(plId)), novaNota: notas.nova, apagarNota: notas.apagar,
    edita: p => !!(user && p && p.lig && !p.ligFim && ligD[p.lig] && editaSet(papel(ligD[p.lig], user.uid))), quando };
  app.redraw(); // a gaveta 🎸 aparece agora que o módulo está no app
}
