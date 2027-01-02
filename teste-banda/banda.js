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
import { getFirestore, doc, getDoc, setDoc, updateDoc, deleteDoc, getDocs, addDoc, collection, serverTimestamp, writeBatch, onSnapshot, arrayUnion, arrayRemove, query, where, deleteField, runTransaction } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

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
const PUB = ['simples', 'nome', 'data', 'cheg', 'hor', 'hdet', 'form', 'fig', 'spotify'];
const PRIV = ['enc', 'end', 'contato', 'obs', 'wa', 'tec', 'tecwa', 'casa', 'cam', 'rot']; // 09/12: técnico, som da casa e camarim (Meu palco) · rot (01/01/2027): chegada e passagem, que vêm do Roteiro da Central
const CAMPOS = [['nome', 'Nome do show', 'Ex.: Casamento Ana e Pedro'], ['data', 'Data', 'Ex.: qua 16/12'], ['cheg', 'Hora de chegada da banda', ''], ['hor', 'Horários', '', 1], ['hdet', 'Observações do roteiro', 'O que não tem horário certo', 1],
  ['end', 'Endereço do local', 'Rua, número, bairro', 1, 1], ['form', 'Formação (um músico por linha)', 'Ex.:\nBia: baixo e voz\nDavi: bateria', 1],
  ['fig', 'Figurino', 'Ex.: preto'], ['enc', 'Ponto de encontro', 'Endereço e hora', 0, 1], ['contato', 'Contato no local', 'Nome e telefone', 0, 1], ['obs', 'Observações e combinados', '', 1, 1], ['wa', 'Link do grupo do WhatsApp', 'https://chat.whatsapp.com/…', 0, 1],
  ['tec', 'Técnico de som', 'Nome (se não for da equipe)', 0, 1], ['tecwa', 'WhatsApp do técnico', 'DDD e número', 0, 1],
  ['casa', 'Observações gerais do som e da casa', 'Ex.: a casa tem mesa de 16 canais e 2 retornos; nós levamos 2 caixas e a MR18', 1, 1], ['cam', 'Camarim e alimentação', 'Ex.: almoço para a banda às 13h30; camarim no 2º andar', 1, 1]];
const CAMPOV = [['data', 'Data'], ['hor', 'Horários'], ['hdet', 'Observações do roteiro'], ['end', 'Local', 1], ['enc', 'Encontro', 1], ['form', 'Formação'], ['fig', 'Figurino'], ['contato', 'Contato'], ['cam', 'Camarim'], ['tec', 'Técnico'], ['casa', 'Observações gerais'], ['obs', 'Combinados']]; // 31/12 (Gui): tudo o que se preenche em Editar aparece na ficha
const FUNCS = ['Voz', 'Backing vocal', 'Violão', 'Guitarra', 'Baixo', 'Teclado', 'Bateria', 'Percussão', 'Sopro', 'Técnico de som', 'Produtor', 'Outro'];
// 09/12: dá para marcar mais de uma função (ex.: Guitarra + Voz). funcs = lista; func = texto curto (cabe na regra de 30 letras)
const funcsDe = x => x && Array.isArray(x.funcs) && x.funcs.length ? x.funcs : x && x.func ? String(x.func).split(' · ').filter(Boolean) : [];
// 02/01/2027: o que a pessoa faz vem da ficha; sem ficha, do cadastro curto de antes
const temFicha = x => !!(x && x.palco && x.palco.ok), fazDe = x => temFicha(x) && Array.isArray(x.palco.fs) && x.palco.fs.length ? x.palco.fs : funcsDe(x);
const pedeProd = x => funcsDe(x).includes('Produtor');
const PERFIL = 'calisto.banda.perfil', LIGADOS = 'calisto.banda.ligados';
const perfil = () => { const p = ler(PERFIL, null); return p || { nome: ler('calisto.banda.nome', '') || '', wa: '', func: ler('calisto.banda.inst', '') || '' }; };

// 01/01/2027: e-mail e nascimento do cadastro ("Sobre você", sync.js). Ficam no aparelho da própria pessoa: só vão para a produção quando ela confirma o credenciamento
const cadDe = u => u ? Object.assign({}, ler('calisto.cad.' + u.uid, null), { email: u.email || '' }) : {};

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

// data do show ("qua 16/12", "16/12/2026") → para ordenar a aba Eventos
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
    else if (x.b != null) cuts.push(Object.assign({ i, n: String(x.b) }, x.id ? { id: String(x.id).slice(0, 20) } : {}, x.set ? { s: 1 } : {})); // set: divisão de um set do evento (01/01/2027) · 10/12: o bloco leva o id (roteiro)
    else if (x.f != null) cuts.push({ i, n: String(x.f), f: 1 });
    else if (x.r != null) cuts.push({ i, n: String(x.r), r: 1 });
  }
  return { ids, cuts };
}
function plParaSeq(p, temSong) {
  const C = app.pl.cuts(p), seq = [], vistos = new Set();
  const corte = c => seq.push(c.r ? { r: String(c.n) } : c.f ? { f: String(c.n) } : Object.assign({ b: String(c.n) }, c.id ? { id: String(c.id) } : {}, c.s ? { set: 1 } : {}));
  p.items.forEach((id, oi) => { C.forEach(c => { if (c.i === oi) corte(c); }); if (temSong(id) && !vistos.has(id)) { vistos.add(id); seq.push({ s: id }); } });
  C.forEach(c => { if (c.i >= p.items.length) corte(c); });
  return seq;
}
// o que o admin/produtor mudou na playlist local vira o set da nuvem (o capo do show fica como está: capo é de cada um)
// 10/12: bloco sem id (criado antes desta versão ou por quem está na versão velha) ganha um. Devolve true se mudou
function idsBlocos(p) {
  let mudou = false;
  for (const c of p.cuts || []) if (c && c.n != null && !c.f && !c.r && !c.id) { c.id = 'b' + Math.random().toString(36).slice(2, 9); mudou = true; }
  return mudou;
}
function setDaPl(p, d, quem) {
  if (idsBlocos(p)) app.save();
  const so = d.songs || {}, seq = plParaSeq(p, id => !!so[id]), tr = {};
  for (const x of seq) if (x.s) tr[x.s] = app.pl.tr(p, x.s) || 0;
  return { nome: (d.set && d.set.nome) || '', seq, tr, cp: (d.set && d.set.cp) || {}, por: String(quem || 'Admin').slice(0, 60) };
}
const mesmoSet = (a, b) => canon([a.seq || [], a.tr || {}]) === canon([(b || {}).seq || [], (b || {}).tr || {}]);

// ---------- 11/12 (Etapa 3): a tela inteira do Modo Banda ----------
// É a mesma página do protótipo aprovado pelo Gui (palco.html + palco-nucleo.js), aberta por cima do app num quadro de tela inteira.
// O app entrega pela ponte window.calistoPalco: quem sou, a equipe, a setlist do show e o nome/data. A tela grava no aparelho
// (calisto.palco.<cod>); a nuvem entra na Etapa 4. O quadro não mistura o visual da tela com o do app.
const palcoDados = {};
let palcoAc = {}; // o que o app faz quando a tela pede: entrar (Google), tocar (abre a playlist do show), spotify
const palcoVai = k => () => { const f = palcoAc[k]; fecharPalco(); if (f) f(); };
window.calistoPalco = { dados: (cod, quem) => palcoDados[cod + (quem ? '#' + quem : '')] || palcoDados[cod] || null, fechar: palcoVai('volta'), banda: palcoVai('banda'), lista: palcoVai('lista'), entrar: palcoVai('entrar'), tocar: palcoVai('tocar'), info: v => palcoAc.info && palcoAc.info(v), ordem: ids => palcoAc.ordem ? palcoAc.ordem(ids) : null,
  diz: x => app.toast(String(x)), spotify: () => { const u = palcoAc.spotify; if (u) window.open(u, '_blank', 'noopener'); return !!u; } }; // sem link, a própria tela avisa
// setlist do show no formato da tela: blocos (com id), músicas (nome, artista, tom do show, duração), falas e recados
function setPalco(seq, so, tr) {
  let nb = 0;
  return (seq || []).map(x => {
    if (x.s) { const s = (so || {})[x.s]; return s ? { t: 'mus', n: s.title || '', a: s.artist || '', tom: app.key(s.key, (tr || {})[x.s] || 0) || '', d: +s.dur || 0 } : null; }
    if (x.b != null) { nb++; return Object.assign({ id: String(x.id || 'b' + nb), t: 'bloco', n: String(x.b) }, x.set ? { set: 1 } : {}); }
    if (x.f != null) return { t: 'fala', txt: String(x.f) };
    if (x.r != null) return { t: 'rec', txt: String(x.r) };
    return null;
  }).filter(Boolean);
}
// equipe do show (cadastros da nuvem) no formato da tela; o dono sempre entra, mesmo sem cadastro
function equipePalco(EQ, d) {
  const L = (EQ || []).map(x => ({ id: x.uid, nome: x.nome || 'Sem nome', papel: x.uid === d.dono ? 'dono' : funcsDe(x).includes('Técnico de som') ? 'tecnico' : 'musico', wa: x.wa || '', funcs: funcsDe(x) }));
  if (d.dono && !L.some(x => x.id === d.dono)) L.unshift({ id: d.dono, nome: d.donoNome || 'Quem criou o set', papel: 'dono', wa: '' });
  return L.sort((a, b) => (b.papel === 'dono') - (a.papel === 'dono'));
}
function abrirPalco(cod, dados, acoes) {
  fecharPalco();
  palcoDados[cod] = dados; palcoAc = acoes || {}; palcoAtual = cod;
  const fs = document.createElement('div'); fs.id = 'palcoFs'; fs.className = dados.central ? 'cen' : '';
  // Central: ocupa a tela até as 5 abas do app, que continuam à vista e funcionando (e os avisos do app passam por cima)
  fs.style.cssText = dados.central ? 'position:fixed;inset:0;z-index:30;background:var(--bg);padding-top:env(safe-area-inset-top,0px);box-sizing:border-box' : 'position:fixed;inset:0;z-index:2147483000;background:#120a07';
  fs.innerHTML = `<iframe title="Modo Evento" src="${esc((window.calistoPalcoSrc || 'palco.html') + '?cod=' + encodeURIComponent(cod))}" style="border:0;width:100%;height:100%;display:block"></iframe>`;
  document.body.appendChild(fs); document.body.style.overflow = 'hidden'; if (dados.central) { const q = fs.firstChild, ve = () => { q.style.opacity = ''; }; q.style.opacity = '0'; q.addEventListener('load', ve); setTimeout(ve, 1500); /* só aparece pronta, já no tema certo: sem a piscada marrom */ lugarCentral(); addEventListener('resize', lugarCentral); }
}
function lugarCentral() { const f = document.getElementById('palcoFs'), n = document.querySelector('#lib nav.tabs'); if (!f || !f.classList.contains('cen')) { removeEventListener('resize', lugarCentral); return; } const r = n && n.getBoundingClientRect(); f.style.bottom = r && r.height ? Math.max(0, innerHeight - r.top) + 'px' : '0'; }
document.addEventListener('click', e => { if (e.target.closest && e.target.closest('#lib nav.tabs button') && document.querySelector('#palcoFs.cen')) fecharPalco(); }, true); // tocar numa das 5 abas sai da Central
let palcoAtual = null;
// as Informações mudaram (ou a parte protegida chegou) com a tela aberta: quem só vê recebe na hora
function infoNova(cod, I) { const d = palcoDados[cod], f = document.getElementById('palcoFs'); if (palcoAtual !== cod || !d || !f) return; const N = Object.assign({}, I, { nome: I.nome || (d.info || {}).nome || '', data: I.data || '' }); if (canon(N) === canon(d.info || {})) return; try { const w = f.firstChild.contentWindow; if (w.infoMudou) { if (!d.comanda) d.info = N; w.infoMudou(); } else d.info = N; } catch (e) {} }
// 02/01/2027: a setlist mudou com a tela aberta (ordem dos sets, músicas): entra na hora, sem recarregar
function setNovo(cod, N, nome) { const d = palcoDados[cod], f = document.getElementById('palcoFs'); if (palcoAtual !== cod || !d || !f) return; if (canon([N, nome || '']) === canon([d.set || [], d.pl || ''])) return; d.pl = nome || ''; try { const w = f.firstChild.contentWindow; if (w.setMudou) w.setMudou(JSON.stringify(N)); else d.set = N; } catch (e) { d.set = N; } }
// nova ordem dos sets pedida pela Central. Devolve a setlist já na ordem nova, ou nada se não deu
function ordemPl(p, ids) { if (!p || !app.blOrdem(p, ids)) return null; const so = {}, tr = {}; for (const s of app.state().songs) so[s.id] = s; const seq = plParaSeq(p, id => !!so[id]); for (const x of seq) if (x.s) tr[x.s] = app.pl.tr(p, x.s) || 0; return setPalco(seq, so, tr); }
function fecharPalco() {
  const f = document.getElementById('palcoFs'); if (f) { try { f.firstChild.contentWindow.dispatchEvent(new Event('pagehide')); } catch (e) {} f.remove(); document.body.style.overflow = ''; } // pagehide: o que acabou de ser digitado sobe antes de fechar
  const d = palcoAtual && palcoDados[palcoAtual]; if (d && d.nuvem) d.nuvem.parar(); palcoAtual = null; // para de ouvir a nuvem ao fechar
}
// ---------- 11/12 (Etapa 4): a ponte da tela com a nuvem ----------
// F = as funções do Firestore (no teste local, uma nuvem de mentira com as mesmas funções). cad = cadastro de quem está usando.
// Ouve: o doc do show (papéis), priv/prod, priv/marca, equipe (fichas), valores e cred (todos ou só o próprio, pelo papel) e recados
// (quem comanda ouve todos; os outros, os que são para eles e os que eles mandaram). Grava campo a campo; o que a regra recusar volta.
const FS = { getDoc, doc, collection, onSnapshot, updateDoc, setDoc, query, where, arrayUnion, serverTimestamp };
function nuvemPalco(F, db, cod, uid, cad) {
  const ref = (...p) => F.doc(db, 'bandas', cod, ...p), col = (...p) => F.collection(db, 'bandas', cod, ...p);
  let cb = null, d = null, eq = null, rec = {}, papelAnt = '';
  const criada = new Set(); // 12/12: fichas criadas por aqui antes de a equipe da nuvem avisar
  const subs = {};
  const manda = (p, x) => { if (cb) try { cb(p, x); } catch (e) { console.warn('Calisto palco tela', p, e); } };
  const ouve = (k, alvo, fn) => { if (subs[k]) subs[k](); subs[k] = F.onSnapshot(alvo, fn, e => { console.warn('Calisto palco ouvir', k, e && e.code); fn(null); }); };
  const para = k => { if (subs[k]) { subs[k](); delete subs[k]; } };
  const lista = q => { const o = {}; if (q) q.forEach(x => { o[x.id] = x.data(); }); return o; };
  const chefe = () => !!d && (d.dono === uid || (d.produtores || []).includes(uid));
  const cacheOk = () => !!d && (d.dono === uid || (chefe() && (d.prodCache || []).includes(uid)));
  const tec = () => !!d && (d.tecnicos || []).includes(uid);
  const mandaEq = () => { if (!eq || !d) return; const L = Object.keys(eq).map(id => Object.assign({ uid: id }, eq[id])); manda('equipe', { lista: equipePalco(L, d), fichas: eq }); };
  // recados: espera chegar cada consulta ligada antes de mandar (senão um recado some e volta)
  const mandaRec = () => { const L = Object.values(rec); if (L.some(x => x == null)) return; const o = Object.assign({}, ...L); manda('rec', Object.keys(o).map(id => Object.assign({ id }, o[id]))); };
  function porPapel() {
    const pa = [chefe(), cacheOk(), tec()].join(); if (pa === papelAnt) return; papelAnt = pa;
    if (cacheOk()) ouve('valores', col('valores'), q => manda('valores', lista(q)));
    else ouve('valores', ref('valores', uid), x => manda('valores', x && x.exists() ? { [uid]: x.data() } : {}));
    if (chefe()) ouve('cred', col('cred'), q => manda('cred', lista(q)));
    else ouve('cred', ref('cred', uid), x => manda('cred', x && x.exists() ? { [uid]: x.data() } : {}));
    // quem comanda ouve todos; os outros, uma consulta por destinatário (todos, eu, produção se for técnico) + os que mandaram.
    // Consultas com "==" passam na regra sem dúvida (a regra confere o destinatário de cada recado).
    Object.keys(subs).filter(k => k.startsWith('rec.')).forEach(para);
    const Q = chefe() ? { 'rec.todos': col('recados') }
      : Object.assign({ 'rec.t': F.query(col('recados'), F.where('para', '==', 'todos')), 'rec.u': F.query(col('recados'), F.where('para', '==', uid)), 'rec.a': F.query(col('recados'), F.where('autor', '==', uid)) },
        tec() ? { 'rec.p': F.query(col('recados'), F.where('para', '==', 'prod')) } : {});
    rec = {}; Object.keys(Q).forEach(k => { rec[k] = null; });
    Object.keys(Q).forEach(k => ouve(k, Q[k], q => { rec[k] = lista(q); mandaRec(); }));
  }
  function ouvir(f) {
    cb = f;
    ouve('doc', ref(), x => { d = x && x.exists() ? x.data() : {}; manda('doc', d); porPapel(); mandaEq(); });
    ouve('prod', ref('priv', 'prod'), x => manda('prod', x && x.exists() ? x.data() : null));
    ouve('marca', ref('priv', 'marca'), x => manda('marca', x && x.exists() ? x.data() : null));
    ouve('equipe', col('equipe'), q => { eq = lista(q); mandaEq(); });
  }
  const junta = C => { const o = { u: F.serverTimestamp() }; C.forEach(([c, v]) => { o[c] = v; }); return o; };
  const aninha = C => { const n = { u: F.serverTimestamp() }; C.forEach(([c, v]) => { if (c.startsWith('show.')) (n.show = n.show || {})[c.slice(5)] = v; else n[c] = v; }); return n; };
  const semDoc = e => e && (e.code === 'not-found' || /No document/i.test(e.message || ''));
  async function gravar(ops) {
    // 11/12 (teste real): o que vem da tela do Modo Banda (iframe) são listas "de outra janela"; o Firebase recusa. Copia para objetos daqui.
    ops = JSON.parse(JSON.stringify(ops));
    const G = {};
    for (const o of ops) { const i = o.k.indexOf('|'), p = o.k.slice(0, i); (G[p] = G[p] || []).push([o.k.slice(i + 1), o.v]); }
    let falhou = false;
    for (const p in G) {
      const [tipo, id] = p.split(':'), C = G[p];
      try {
        if (tipo === 'prod' || tipo === 'marca') { const r = ref('priv', tipo); await F.updateDoc(r, junta(C)).catch(e => { if (semDoc(e)) return F.setDoc(r, aninha(C), { merge: true }); throw e; }); }
        else if (tipo === 'ficha') {
          if (id !== uid) continue;
          const r = ref('equipe', id), base = () => Object.assign({ nome: String(cad.nome || 'Sem nome').slice(0, 60), wa: String(cad.wa || '').slice(0, 20), func: String(cad.func || '').slice(0, 30) }, junta(C));
          // 12/12 (teste falado): o dono não passa pelo cadastro do link, então a ficha dele não existia na nuvem. O updateDoc num doc que não existe
          // volta "sem permissão" pela regra (falta nome/wa/func), não "não existe", e o setDoc de reserva nunca rodava. Agora cria quando a equipe ainda não tem a pessoa.
          if (eq && !eq[id] && !criada.has(id)) { await F.setDoc(r, base(), { merge: true }); criada.add(id); }
          else await F.updateDoc(r, junta(C)).catch(e => { if (semDoc(e)) return F.setDoc(r, base()); throw e; });
        }
        else if (tipo === 'valores' || tipo === 'cred') await F.setDoc(ref(tipo, id), C[0][1] || {});
        else if (tipo === 'doc') await F.updateDoc(ref(), junta(C));
        else if (tipo === 'rec') {
          const r = ref('recados', id), base = C.find(x => x[0] === '*');
          if (base) { const b = base[1] || {}; await F.setDoc(r, { autor: uid, para: String(b.para || 'todos'), txt: String(b.txt || '').slice(0, 300), h: String(b.h || ''), auto: String(b.auto || ''), fix: false, vistos: [] }); }
          for (const [c, v] of C) {
            if (c === 'fix') await F.updateDoc(r, { fix: !!v });
            else if (c === 'vistos' && (v || []).includes(uid)) await F.updateDoc(r, { vistos: F.arrayUnion(uid) });
          }
        }
      } catch (e) { falhou = true; console.warn('Calisto palco gravar', p, e); manda('erro', { p, code: e && e.code, ks: C.map(x => p + '|' + x[0]) }); } // ks: a tela tenta de novo depois
    }
    if (!falhou) manda('salvo', {}); // 11/12 (v5.21): a tela mostra "Salvo na nuvem"
  }
  // 01/01/2027 (Gui): a ficha do último show, guardada na conta da própria pessoa (users/<eu>/meta/ficha)
  const minha = () => F.doc(db, 'users', uid, 'meta', 'ficha');
  const fichaLe = async () => { try { const s = F.getDoc && await F.getDoc(minha()); return s && s.exists() ? s.data().j || null : null; } catch (e) { console.warn('Calisto ficha', e); return null; } };
  const fichaGuarda = async j => { try { await F.setDoc(minha(), { j: String(j), u: F.serverTimestamp() }); } catch (e) { console.warn('Calisto ficha', e); } };
  // 02/01/2027 (Gui): nome, WhatsApp e função da ficha são o cadastro da pessoa: valem na equipe deste show e nos próximos
  const cadGrava = async j => { const P = JSON.parse(j), novo = { nome: String(P.nome || '').slice(0, 40), wa: String(P.wa || '').slice(0, 20), func: (P.funcs || []).join(' · ').slice(0, 30), funcs: P.funcs || [] };
    Object.assign(cad, novo); por(PERFIL, novo); por('calisto.banda.nome', novo.nome); por('calisto.banda.inst', novo.func);
    try { await F.setDoc(ref('equipe', uid), { nome: novo.nome, wa: novo.wa, func: novo.func, funcs: novo.funcs.slice(0, 8), u: F.serverTimestamp() }, { merge: true }); criada.add(uid); } catch (e) { console.warn('Calisto cadastro', e); toastErro('Não deu para salvar o seu nome agora. Tente de novo.'); } };
  return { ouvir, gravar, cadGrava, fichaLe, fichaGuarda, parar: () => { Object.keys(subs).forEach(para); cb = null; } };
}
// 31/12 (Gui): a Central e o Rider de um evento completo, no lugar da aba Palco (que abria em tela cheia)
const centralBt = `<button class="big" data-a="central" style="margin-bottom:10px"><span>🎯 Central do evento<br><small style="opacity:.75">edite tudo por aqui</small></span><span>›</span></button>`, centralMu = centralBt.replace('🎯 Central do evento', '📝 Minha parte').replace('edite tudo por aqui', 'sua ficha, checklist, equipe e recados'), verBt = `<button class="big" data-a="ver" style="margin-bottom:10px"><span>📄 Rider<br><small style="opacity:.75">ver ou gerar o PDF</small></span><span>›</span></button>`;

// 02/01/2027 (Gui): o roteiro do dia direto da primeira tela do evento, só para ver. Editar é pela Central
const rotBt = `<button class="big" data-a="rotv" style="margin-bottom:10px"><span>🕐 Roteiro do dia<br><small style="opacity:.75">horários, momentos e blocos</small></span><span>›</span></button>`;
// O show em gaveta. Fechada, mostra data, chegada e show
// 02/01/2027 (Gui): os horários em destaque são chegada, passagem de som e início do play (1º set ou bloco). No completo eles vêm do Roteiro da Central; no simples, da lista da ficha
const rotI = I => { const s = I.simples || (!I.rot && (I.hor && !app.horLe(I.hor) || app.crono(I.hdet).L.length)), V = app.rotVer(s ? I : { cheg: I.cheg, rot: I.rot }); V.lista = !!s && V.L.length > 0; return V; };
function showGav(k, I) {
  const c = infoHtml(I, true); if (!c) return '';
  const H = app.horLe(I.hor), V = rotI(I), ch = app.chegDe(I) || V.cheg, pl = V.play;
  return app.gav('show:' + k, '📍 O show', [I.data, ch && 'chegada ' + ch, pl ? 'play ' + pl : H && I.hor].filter(Boolean).join(' · '), c);
}

// ---------- pedaços de tela usados pelas duas portas ----------
const verMu = verBt.replace('ver ou gerar o PDF', 'som, canais e mapa do palco');
// 01/01/2027 (Gui): a ficha do evento tem o visual do cartão "O show": horários em quadrinhos, o resto em linhas
function infoHtml(I, gav) { // gav: dentro da gaveta, sem o título; no completo, o evento e os horários em detalhe ficam no Roteiro
  const H = app.horLe(I.hor), V = rotI(I), T0 = [['Chegada', app.chegDe(I) || V.cheg], ['Passagem de som', V.pass], ['Início do play', V.play]];
  const T = I.simples ? T0.filter(x => x[1]) : T0, hrs = T.some(x => x[1]) ? T : []; // no simples só aparece o que foi preenchido
  const rtv = V.lista ? `<div class="sl"><i>🕐</i><div><small>Roteiro</small><div class="rtv">${V.L.map(x => `<b${x.ev ? ' class="ev"' : ''}>${esc(x.h)}</b><span${x.ev ? ' class="ev"' : ''}>${esc(x.t || '—')}</span>`).join('')}</div>${V.sobra.length ? `<div class="v" style="margin-top:6px">${esc(V.sobra.join('\n'))}</div>` : ''}</div></div>` : '';
  const IC = { data: '📅', hor: '🎉', hdet: '🕐', end: '📌', enc: '🚐', form: '🎶', fig: '👔', contato: '📞', cam: '🍽️', tec: '🎛️', casa: '🏠', obs: '🤝' }, NM = { hor: H ? 'Evento' : 'Horários', hdet: V.L.length || !I.simples ? 'Observações do roteiro' : 'Roteiro', enc: 'Ponto de encontro', contato: 'Contato no local', cam: 'Camarim e alimentação' };
  const L = ['data', 'end', 'enc', 'fig', 'hor', 'hdet', 'form', 'contato', 'obs', 'cam', 'tec', 'casa'].filter(k => k === 'hor' ? rtv || I.hor : I[k] && !(k === 'hdet' && (rtv || gav && !I.simples))).map(k => k === 'hor' && rtv ? rtv : `<div class="sl"><i>${IC[k]}</i><div><small>${NM[k] || CAMPOV.find(c => c[0] === k)[1]}</small><div class="v">${esc(I[k])}${k === 'end' || k === 'enc' ? ` <a class="mp" href="https://maps.google.com/?q=${encodeURIComponent(I[k])}" target="_blank" rel="noopener">Abrir o mapa</a>` : ''}</div></div></div>`).join('');
  return L || hrs.length ? `<div class="osh">${gav ? '' : '<b class="tt">📍 O show</b>'}${hrs.length ? `<div class="h3s n${hrs.length}">${hrs.map(([a, b]) => `<div class="${b ? '' : 'nd'}"><small>${esc(a)}</small><b>${esc(b || 'a definir')}</b></div>`).join('')}</div>` : ''}${L}</div>` : '';
}
const botoesHtml = (I, cls, tec) => { const wa = https(I.wa), sp = https(I.spotify), tw = tec ? waNum(I.tecwa) : ''; return wa || sp || tw ? `<div class="row" style="margin-top:10px;flex-wrap:wrap">${wa ? `<a class="${cls}" href="${esc(wa)}" target="_blank" rel="noopener" style="flex:1;color:#25d366">💬 Grupo da banda</a>` : ''}${tw ? `<a class="${cls}" href="https://wa.me/${tw}" target="_blank" rel="noopener" style="flex:1;color:#25d366">🎛️ Chamar o técnico</a>` : ''}${sp ? `<a class="${cls}" href="${esc(sp)}" target="_blank" rel="noopener" style="flex:1;color:#1ed760">Ouvir no Spotify</a>` : ''}</div>` : ''; };
const travaHtml = btn => `<p class="spnote" style="margin:8px 0 0">🔒 Endereço, ponto de encontro, contato, grupo e combinados ficam só para quem entra com a conta.${btn ? ` <button class="mini" data-bd="entrar">Entrar com Google</button>` : ''}</p>`;
// equipe: quem se cadastrou (com conta). Quem comanda vê os botões de admin; o dono também confirma o produtor
// 02/01/2027 (Gui): quem criou o evento aparece na equipe, em primeiro, mesmo sem ficha
const comDono = (EQ, d) => { const L = (EQ || []).slice(), i = L.findIndex(x => x.uid === d.dono); if (!d.dono) return L; return [i < 0 ? { uid: d.dono, nome: d.donoNome || 'Quem criou o evento' } : L.splice(i, 1)[0]].concat(L); };
function equipeHtml(EQ, d, eu, ctl) {
  const r = papel(d, eu), adm = d.admins || [], prod = d.produtores || [];
  const so = !(EQ || []).some(x => x.uid !== d.dono) ? '<p class="spnote">Mais ninguém se cadastrou ainda. A ficha aparece para quem entra com a conta (no link ou no app).</p>' : '';
  return comDono(EQ, d).map(x => {
    const ehP = prod.includes(x.uid), ehA = adm.includes(x.uid), wa = !editaSet(r) && x.uid !== eu && x.uid !== d.dono && !ehP && funcsDe(x).includes('Técnico de som') ? '' : waNum(x.wa), pede = pedeProd(x) && !ehP && x.uid !== d.dono;
    let b = '';
    if (ctl && x.uid !== d.dono) {
      if (pede && r === 'dono') b = `<button class="mini on" data-prod="${esc(x.uid)}">Confirmar produtor</button>`;
      else if (ehP) b = r === 'dono' ? `<button class="mini on" data-prod="${esc(x.uid)}">✓ produtor</button>` : '<small style="color:var(--muted)">produtor</small>';
      else if (comanda(r)) b = `<button class="mini${ehA ? ' on' : ''}" data-adm="${esc(x.uid)}">${ehA ? '✓ admin' : 'Tornar admin'}</button>`;
    } else if (ehP) b = '<small style="color:var(--muted)">produtor</small>'; else if (ehA) b = '<small style="color:var(--muted)">admin</small>';
    return `<div class="row" style="align-items:center;gap:8px;padding:6px 0;border-top:1px solid var(--line)"><span style="flex:1;min-width:0;color:var(--ink)">${esc(x.nome || 'Sem nome')}${x.uid === eu ? ' <small style="color:var(--muted)">(você)</small>' : ''}<br><small style="color:var(--muted)">${esc(fazDe(x).map(f => f === 'Produtor' && !ehP && x.uid !== d.dono ? 'Produtor (aguardando)' : f).join(' · ') + (x.uid === d.dono ? (fazDe(x).length ? ' · ' : '') + 'criou o evento' : ''))}${wa ? ` · <a href="https://wa.me/${wa}" target="_blank" rel="noopener" style="color:#25d366">${esc(waFmt(x.wa))}</a>` : ''}</small>${ctl ? temFicha(x) ? `<br><button class="mini" data-pes="${esc(x.uid)}" aria-label="Ver a ficha de ${esc(x.nome || 'Sem nome')}">Ver a ficha ›</button>` : '<br><small style="color:var(--accent)">falta a ficha</small>' : ''}</span>${b}</div>`;
  }).join('') + so;
}
// cadastro na equipe (com conta): nome, WhatsApp e função. Sem conta: só nome e função (vai para "Quem abriu")
function cadastro({ titulo, intro, conta, depois, pular }) {
  const P = perfil(); let fs = funcsDe(P).slice();
  const html = () => `${intro ? `<p style="margin:0 0 10px">${intro}</p>` : ''}<input class="f" id="cdN" maxlength="40" placeholder="Seu nome" value="${esc(P.nome)}" autocomplete="name">
    ${conta ? `<input class="f" id="cdW" maxlength="20" inputmode="tel" placeholder="WhatsApp com DDD" value="${esc(P.wa)}" autocomplete="tel" style="margin-top:8px">` : ''}
    <div class="spnote" style="margin:10px 0 4px">O que você faz no show</div><div class="row" style="flex-wrap:wrap;gap:6px">${FUNCS.filter(x => conta || (x !== 'Produtor' && x !== 'Técnico de som')).map(x => `<button class="mini${fs.includes(x) ? ' on' : ''}" data-fn="${x}">${x}</button>`).join('')}</div><p class="spnote" style="margin:4px 0 0">Pode marcar mais de uma (ex.: Guitarra e Voz).</p>
    ${fs.includes('Produtor') ? '<p class="spnote">Produtor mexe no set e nas informações, como quem criou. Quem criou o set confirma antes.</p>' : ''}${fs.some(f => /bateria|percuss/i.test(f)) ? '<p class="spnote">Bateria e percussão abrem as músicas em "Só letra" (dá para trocar no ⋯ de cada música).</p>' : ''}
    <button class="big primary" data-a="ok" style="margin-top:10px">Pronto <span>›</span></button>${conta ? '<p class="spnote">Aparece para a banda. Fica guardado para os próximos shows.</p>' : '<p class="spnote">Sem a conta, isto fica só neste aparelho e a banda não recebe. Para entrar na equipe (e pedir acesso de técnico de som ou de produtor), toque em Entrar com Google.</p>'}`;
  app.modal(titulo || 'Quem é você na banda?', html(), e => {
    const c = e.target.closest('[data-fn]');
    if (c) { P.nome = document.getElementById('cdN').value; const w = document.getElementById('cdW'); if (w) P.wa = w.value; const f = c.dataset.fn; fs = fs.includes(f) ? fs.filter(x => x !== f) : fs.concat(f); fs.sort((a, b) => FUNCS.indexOf(a) - FUNCS.indexOf(b)); document.getElementById('mBody').innerHTML = html(); return; }
    if (!e.target.closest('[data-a="ok"]')) return;
    const nome = (document.getElementById('cdN').value || '').trim().slice(0, 40), w = document.getElementById('cdW'), wa = w ? (w.value || '').trim().slice(0, 20) : P.wa;
    if (!nome) { app.toast('Escreva seu nome'); return; }
    if (conta && w && wa && !waNum(wa)) { app.toast('Confira o WhatsApp: DDD e número'); return; }
    const func = fs.join(' · ').slice(0, 30), novo = { nome, wa: wa || '', func, funcs: fs }; por(PERFIL, novo); por('calisto.banda.nome', nome); por('calisto.banda.inst', func);
    app.close(); depois && depois(novo);
  }, () => pular && pular(), 'Depois');
}
function gravarEquipe(db, cod, uid, P) {
  return setDoc(doc(db, 'bandas', cod, 'equipe', uid), { nome: String(P.nome || '').slice(0, 60), wa: String(P.wa || '').slice(0, 20), func: String(P.func || '').slice(0, 30), funcs: funcsDe(P).slice(0, 8), u: serverTimestamp() }, { merge: true }); // merge: a ficha do Meu palco fica
}
// formulário das Informações (dono, produtor). gravar(k, v) decide para onde vai
// 31/12: a data é um calendário. Na nuvem ela continua escrita ("sáb 16/01/2027"), como o app antigo e o link esperam. null = ainda digitando, não gravar
const valorF = el => { if (el.type === 'time') return el.validity && el.validity.badInput ? null : el.value ? app.horDiz(el.value, '') : ''; if (el.type !== 'date') return el.value; if (el.validity && el.validity.badInput) return null; return el.value ? app.dataBr(el.value) || null : ''; };
function campoData(txt) {
  const q = quandoDe(txt), solta = String(txt || '').trim() && !(q && /^\D{0,15}\d{1,2}\s*\/\s*\d{1,2}(\s*\/\s*\d{2,4})?$/.test(String(txt).trim()));
  return `${app.datX(`<input class="f" type="date" required min="2000-01-01" max="2099-12-31" data-f="data" value="${q ? app.isoDe(q.t) : ''}">`)}${solta ? `<small style="color:var(--muted)">Estava escrito: “${esc(txt)}”. Ao escolher no calendário, esse texto é trocado.</small>` : ''}`;
}
const SIMPLES = ['nome', 'data', 'rot', 'enc', 'end', 'form', 'fig', 'contato', 'obs', 'wa'], MAIS = ['tec', 'tecwa', 'casa', 'cam'];
function formInfo(I, aviso) {
  const campo = ([k, nm, ph, multi, priv]) => k === 'cheg' ? app.chegCampo(app.chegDe(I), 'data-f="cheg"') : k === 'hor' ? `<div class="horv" style="margin-bottom:8px">${app.horCampos(I.hor)}</div>` : `<label class="pf" style="display:block;margin-bottom:8px"><span style="color:var(--muted);font-size:.85rem">${nm}${priv ? ' <small>🔒</small>' : ''}</span>${k === 'data' ? campoData(I.data) : multi
    ? `<textarea class="f" data-f="${k}" rows="${Math.max(k === 'form' ? 3 : 2, String(I[k] || '').split('\n').length + 1)}" placeholder="${esc(ph)}">${esc(I[k] || '')}</textarea>`
    : `<input class="f" data-f="${k}" value="${esc(I[k] || '')}" placeholder="${esc(ph)}">`}</label>`, de = ks => ks.map(k => k === 'rot' ? app.rotCampos(I) : campo(CAMPOS.find(c => c[0] === k))).join('');
  return (I.simples ? de(SIMPLES) + app.gav('mais', '➕ Mais detalhes', MAIS.some(k => I[k]) ? MAIS.filter(k => I[k]).map(k => ({ tec: 'técnico', tecwa: 'WhatsApp do técnico', casa: 'som da casa', cam: 'camarim' })[k]).join(', ') : 'técnico, som da casa e camarim', de(MAIS)) : CAMPOS.map(campo).join(''))
    + `<p class="spnote">🔒 = só quem entrou com a conta vê. O resto fica aberto no link, junto com a setlist.${aviso ? ' ' + aviso : ''}</p>`;
}
// recado para a banda numa música (escolhe a música; o texto vai como anotação "Para a banda toda")
function escolherMusica(ids, porId, cb) {
  app.modal('Recado para a banda', `<p class="spnote" style="margin-top:0">Escolha a música. O recado aparece em cima dela, no celular de todos.</p>${ids.map((id, i) => `<button class="big" data-ms="${esc(id)}"><span>${i + 1}. ${esc((porId(id) || {}).title || '')}</span><span>›</span></button>`).join('') || '<p class="spnote">Set vazio.</p>'}`,
    e => { const b = e.target.closest('[data-ms]'); if (!b) return; const s = porId(b.dataset.ms); if (!s) return; app.close(); setTimeout(() => cb(s), 250); }, null, 'Fechar');
}

// =====================================================================================================
// 🎛️ MEU PALCO (09/12): cada um da equipe preenche a própria ficha (canais, retorno, tomadas, o que leva, camarim).
// Quem criou o set e o produtor juntam com o que a casa tem (Informações › 🔒 Técnico, Som da casa, Camarim) e tiram o rider em PDF.
// A ficha mora no cadastro da equipe (bandas/{cod}/equipe/{uid}.palco): só quem entrou com a conta vê.
// =====================================================================================================
const CANAIS = [['Voz', 1, 'mic'], ['Backing vocal', 1, 'mic'], ['Violão (linha)', 1, 'di'], ['Guitarra (linha)', 1, 'di'], ['Guitarra (mic no ampli)', 1, 'mic'],
  ['Baixo (linha)', 1, 'di'], ['Baixo (mic no ampli)', 1, 'mic'], ['Teclado (estéreo)', 2, 'di'], ['Bateria completa', 7, 'mic'], ['Bateria reduzida', 3, 'mic'],
  ['Percussão', 1, 'mic'], ['Sopro', 1, 'mic'], ['Playback / VS', 2, 'di']];
const PECAS = { 'Bateria completa': ['Bumbo', 'Caixa', 'Tom 1', 'Tom 2', 'Surdo', 'Over L', 'Over R'], 'Bateria reduzida': ['Bumbo', 'Caixa', 'Over'], 'Teclado (estéreo)': ['Teclado L', 'Teclado R'], 'Playback / VS': ['Playback L', 'Playback R'] };
const RETS = ['In-ear (levo o meu)', 'In-ear (preciso)', 'Fone', 'Monitor de chão', 'Não preciso'];
const CAMS = ['Vegetariano', 'Vegano', 'Sem lactose', 'Sem glúten', 'Alergia'];
const PALCO = 'calisto.banda.palco'; // a última ficha fica no aparelho e vem preenchida no próximo show
const limpaPalco = f => ({ ch: (f.ch || []).filter(x => CANAIS.some(c => c[0] === x)).slice(0, 12), ret: RETS.includes(f.ret) ? f.ret : '', tom: Math.max(0, Math.min(9, +f.tom || 0)),
  levo: String(f.levo || '').slice(0, 400), cam: (f.cam || []).filter(x => CAMS.includes(x)), camx: String(f.camx || '').slice(0, 200), obs: String(f.obs || '').slice(0, 300) });

// a ficha (modal). salvar(ficha) grava; o modal fecha sozinho
function fichaPalco(atual, salvar) {
  const F = limpaPalco(atual || {});
  const chips = (L, on, k) => `<div class="row" style="flex-wrap:wrap;gap:6px">${L.map(x => `<button class="mini${on(x) ? ' on' : ''}" data-${k}="${esc(x)}">${esc(x)}</button>`).join('')}</div>`;
  const lab = (t, s) => `<div class="spnote" style="margin:12px 0 4px;color:var(--ink);font-weight:700">${t}${s ? ` <small style="color:var(--muted);font-weight:400">${s}</small>` : ''}</div>`;
  const html = () => lab('Canais que você usa', 'se toca ou canta') + chips(CANAIS.map(c => c[0]), x => F.ch.includes(x), 'pch')
    + lab('Retorno') + chips(RETS, x => F.ret === x, 'pret')
    + lab('Tomadas que você precisa') + `<div class="row" style="align-items:center;gap:10px"><button class="mini" data-ptom="-1" aria-label="Menos">−</button><b style="min-width:1.5em;text-align:center;font-size:1.1rem">${F.tom}</b><button class="mini" data-ptom="1" aria-label="Mais">+</button></div>`
    + lab('O que você leva', 'uma coisa por linha') + `<textarea class="f" data-pf="levo" rows="3" maxlength="400" placeholder="Ex.: 2 caixas de som&#10;Mesa MR18&#10;Pedaleira">${esc(F.levo)}</textarea>`
    + lab('Camarim e alimentação') + chips(CAMS, x => F.cam.includes(x), 'pcam') + `<input class="f" data-pf="camx" maxlength="200" placeholder="Alergia a quê? Algum pedido?" value="${esc(F.camx)}" style="margin-top:6px">`
    + lab('Observação') + `<textarea class="f" data-pf="obs" rows="2" maxlength="300" placeholder="Ex.: chego às 9h30; preciso de um banquinho">${esc(F.obs)}</textarea>`
    + `<button class="big primary" data-a="ok" style="margin-top:12px">Salvar minha ficha <span>›</span></button><p class="spnote">A equipe vê. A ficha fica guardada para os próximos shows: no próximo, é só conferir.</p>`;
  const lerCampos = () => document.querySelectorAll('#mBody [data-pf]').forEach(e => { F[e.dataset.pf] = e.value; });
  app.modal('🎛️ Minha ficha', html(), async e => {
    const t = e.target.closest('[data-pch],[data-pret],[data-pcam],[data-ptom],[data-a]'); if (!t) return;
    lerCampos();
    if (t.dataset.pch) { const x = t.dataset.pch; F.ch = F.ch.includes(x) ? F.ch.filter(y => y !== x) : F.ch.concat(x); }
    else if (t.dataset.pret) F.ret = F.ret === t.dataset.pret ? '' : t.dataset.pret;
    else if (t.dataset.pcam) { const x = t.dataset.pcam; F.cam = F.cam.includes(x) ? F.cam.filter(y => y !== x) : F.cam.concat(x); }
    else if (t.dataset.ptom) F.tom = Math.max(0, Math.min(9, F.tom + +t.dataset.ptom));
    else if (t.dataset.a === 'ok') {
      t.disabled = true; const f = limpaPalco(F);
      try { await salvar(f); por(PALCO, f); app.close(); app.toast('Ficha salva. A equipe já vê.'); }
      catch (x) { console.warn('Calisto palco', x); t.disabled = false; toastErro('Não deu para salvar a ficha agora.'); }
      return;
    }
    const y = document.getElementById('mBody').scrollTop; document.getElementById('mBody').innerHTML = html(); document.getElementById('mBody').scrollTop = y;
  }, null, 'Cancelar');
}

// junta as fichas: canais numerados, totais, o que cada um leva, camarim e o contato do técnico
function juntarPalco(EQ, I) {
  const eq = (EQ || []).slice(), com = eq.filter(x => x.palco), falta = eq.filter(x => !x.palco);
  const ordem = x => { const f = funcsDe(x); const i = Math.min(...f.map(y => { const k = ['Bateria', 'Percussão', 'Baixo', 'Guitarra', 'Violão', 'Teclado', 'Sopro', 'Voz', 'Backing vocal'].indexOf(y); return k < 0 ? 99 : k; }), 99); return i; };
  const can = [], tot = { mic: 0, di: 0, tom: 0 }, ret = {}, cam = {}, levo = [];
  for (const x of com.slice().sort((a, b) => ordem(a) - ordem(b))) {
    const f = x.palco, quem = String(x.nome || 'Sem nome').split(' ')[0];
    for (const c of [...f.ch].sort((a, b) => ['Bateria', 'Percussão', 'Baixo', 'Guitarra', 'Violão', 'Teclado', 'Playback', 'Sopro', 'Voz', 'Backing'].findIndex(k => a.startsWith(k)) - ['Bateria', 'Percussão', 'Baixo', 'Guitarra', 'Violão', 'Teclado', 'Playback', 'Sopro', 'Voz', 'Backing'].findIndex(k => b.startsWith(k)))) {
      const def = CANAIS.find(k => k[0] === c); if (!def) continue;
      (PECAS[c] || [c]).forEach(n => can.push({ n, quem, tipo: def[2] })); tot[def[2]] += def[1];
    }
    if (f.ret && f.ret !== 'Não preciso') ret[f.ret] = (ret[f.ret] || []).concat(quem);
    tot.tom += f.tom || 0;
    for (const c of f.cam || []) cam[c] = (cam[c] || 0) + 1;
    const L = String(f.levo || '').split('\n').map(z => z.trim()).filter(Boolean); if (L.length) levo.push({ quem, L });
  }
  const camx = com.map(x => x.palco.camx).filter(Boolean);
  const tecEq = eq.find(x => funcsDe(x).includes('Técnico de som'));
  const tec = I && (I.tec || I.tecwa) ? { nome: I.tec || 'Técnico de som', wa: waNum(I.tecwa) } : tecEq ? { nome: tecEq.nome, wa: waNum(tecEq.wa), eq: true } : null;
  return { eq, com, falta, can, tot, ret, cam, camx, levo, tec };
}

// o resumo que a equipe vê (link, app do dono e app de quem tem o set ligado)
function palcoHtml(EQ, I, { conta, chefe, eu }) {
  if (!conta) return '<p class="spnote">Entre com a sua conta para ver e preencher o Meu palco.</p>';
  const J = juntarPalco(EQ, I), ja = J.com.some(x => x.uid === eu);
  const sec = (t, c) => c ? `<div style="margin-top:12px"><div class="spnote" style="color:var(--ink);font-weight:700;margin-bottom:2px">${t}</div>${c}</div>` : '';
  const li = L => `<div style="font-size:.95rem;line-height:1.45">${L}</div>`;
  return `${J.tec ? `<div class="row" style="align-items:center;gap:8px;margin:2px 0 8px"><span style="flex:1">🎛️ Técnico: <b>${esc(J.tec.nome)}</b>${J.tec.eq ? ' <small style="color:var(--muted)">(na equipe)</small>' : ''}</span>${J.tec.wa ? `<a class="mini" href="https://wa.me/${J.tec.wa}" target="_blank" rel="noopener" style="color:#25d366;text-decoration:none">Chamar no WhatsApp</a>` : ''}</div>` : chefe ? '<p class="spnote" style="margin-top:0">Técnico de som de fora da equipe? Ponha o nome e o WhatsApp dele em ✏️ Informações.</p>' : ''}
    <button class="big${ja ? '' : ' primary'}" data-pal="ficha">${ja ? '✏️ Minha ficha' : '🎛️ Preencher minha ficha'} <span>›</span></button>
    <p class="spnote">Fichas: <b style="color:var(--ink)">${J.com.length} de ${J.eq.length}</b>${J.falta.length ? ` · falta: ${J.falta.map(x => esc(String(x.nome || '').split(' ')[0])).join(', ')}` : J.eq.length ? ' · todo mundo preencheu ✓' : ''}</p>
    ${sec(`Canais · ${J.can.length}`, J.can.length ? `<ol style="margin:0;padding-left:1.6em;font-size:.95rem;line-height:1.45">${J.can.map(c => `<li>${esc(c.n)} <small style="color:var(--muted)">· ${esc(c.quem)}${c.tipo === 'di' ? ' · DI' : ''}</small></li>`).join('')}</ol>` : '')}
    ${J.can.length ? sec('Totais', li(`${J.tot.mic} microfone${J.tot.mic === 1 ? '' : 's'} · ${J.tot.di} DI${J.tot.di === 1 ? '' : 's'} · ${J.tot.tom} tomada${J.tot.tom === 1 ? '' : 's'}`)) : ''}
    ${sec('Retorno', Object.keys(J.ret).map(k => li(`${esc(k)}: ${esc(J.ret[k].join(', '))}`)).join(''))}
    ${sec('Quem leva o quê', J.levo.map(x => li(`<b>${esc(x.quem)}</b>: ${esc(x.L.join(' · '))}`)).join(''))}
    ${sec('Camarim', [Object.keys(J.cam).map(k => `${J.cam[k]} ${k.toLowerCase()}`).join(' · '), ...J.camx].filter(Boolean).map(z => li(esc(z))).join(''))}
    ${sec('Observações gerais do som e da casa', I && I.casa ? li(`<span style="white-space:pre-wrap">${esc(I.casa)}</span>`) : '')}
    ${sec('Camarim e alimentação (casa)', I && I.cam ? li(`<span style="white-space:pre-wrap">${esc(I.cam)}</span>`) : '')}
    <div class="row" style="margin-top:12px;flex-wrap:wrap">${app.podePdf() ? '<button class="big" data-pal="rider" style="flex:1">🖨️ Rider em PDF</button>' : ''}${chefe && J.falta.length ? '<button class="big" data-pal="lembrar" style="flex:1;color:#25d366">Lembrar quem falta</button>' : ''}</div>
    ${chefe ? '<p class="spnote">Som da casa, camarim e técnico de fora você escreve em ✏️ Informações (🔒). O rider junta tudo.</p>' : ''}`;
}

// o rider em PDF (folha A4, sem emoji, mesmo estilo do roteiro)
function riderHtml(EQ, I, donoNome) {
  const J = juntarPalco(EQ, I), se = t => String(t || '').replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '').trim();
  const resp = J.eq.find(x => funcsDe(x).includes('Produtor')) || J.eq.find(x => x.nome && donoNome && String(x.nome).split(' ')[0] === String(donoNome).split(' ')[0]);
  const bl = (t, c) => c ? `<div class="rb"><h3>${t}</h3>${c}</div>` : '';
  const forma = J.eq.filter(x => funcsDe(x).some(f => !['Produtor', 'Outro'].includes(f)) || x.palco).map(x => `<li><b>${esc(x.nome || '')}</b> · ${esc(funcsDe(x).join(', '))}</li>`).join('');
  return `<section class="rd"><div class="ph"><div class="bn">Rider · ${esc(se(I.nome))}</div><div class="sub">${[I.data, String(I.hor || '').split('\n').join(' · ')].filter(Boolean).map(z => esc(se(z))).join(' · ')}</div></div>
    ${bl('Formação', forma ? `<ul>${forma}</ul>` : '')}
    ${bl(`Canais (${J.can.length})`, J.can.length ? `<table><tr><th>#</th><th>Canal</th><th>Quem</th><th>Liga</th></tr>${J.can.map((c, i) => `<tr><td>${i + 1}</td><td>${esc(c.n)}</td><td>${esc(c.quem)}</td><td>${c.tipo === 'di' ? 'DI / linha' : 'Microfone'}</td></tr>`).join('')}</table>` : '')}
    ${J.can.length ? bl('Totais', `<p>${J.tot.mic} microfones · ${J.tot.di} DIs · ${J.tot.tom} tomadas</p>`) : ''}
    ${bl('Retorno', Object.keys(J.ret).map(k => `<p>${esc(k)}: ${esc(J.ret[k].join(', '))}</p>`).join(''))}
    ${bl('Equipamento que a banda leva', J.levo.map(x => `<p><b>${esc(x.quem)}</b>: ${esc(x.L.join(' · '))}</p>`).join(''))}
    ${bl('Observações gerais do som e da casa', I.casa ? `<p class="pre">${esc(se(I.casa))}</p>` : '')}
    ${bl('Camarim e alimentação', [Object.keys(J.cam).map(k => `${J.cam[k]} ${k.toLowerCase()}`).join(' · '), J.eq.length ? `${J.eq.length} pessoas na equipe` : '', I.cam ? se(I.cam) : ''].filter(Boolean).map(z => `<p class="pre">${esc(z)}</p>`).join(''))}
    ${bl('Contatos', [resp ? `Responsável: ${esc(resp.nome)}${waNum(resp.wa) ? ' · ' + esc(waFmt(resp.wa)) : ''}` : donoNome ? `Responsável: ${esc(donoNome)}` : '', J.tec ? `Técnico de som: ${esc(J.tec.nome)}${J.tec.wa ? ' · ' + esc(waFmt(J.tec.wa)) : ''}` : ''].filter(Boolean).map(z => `<p>${z}</p>`).join(''))}
    <div class="pf"><span>${esc(hora(Date.now()))}</span><span class="cal">COLCHEIA Calisto</span></div></section>`;
}
// abre a ficha: quem ainda não está na equipe faz o cadastro antes
function abrirFicha({ db, cod, uid, EQ, depois }) {
  const salvar = f => setDoc(doc(db, 'bandas', cod, 'equipe', uid), { palco: f, u: serverTimestamp() }, { merge: true }).then(() => depois && depois());
  const me = (EQ || []).find(x => x.uid === uid);
  if (me) return fichaPalco(me.palco || ler(PALCO, null), salvar);
  cadastro({ titulo: 'Antes, quem é você na banda?', conta: true, depois: P => gravarEquipe(db, cod, uid, P).then(() => setTimeout(() => fichaPalco(ler(PALCO, null), salvar), 250)).catch(() => toastErro('Não deu para salvar o cadastro agora.')) });
}
const lembrarMsg = (I, link) => `🎛️ *${I.nome || 'Show'}*: falta a sua ficha do *Meu palco* no Calisto (canais, retorno, tomadas, o que você leva e camarim). Leva 1 minuto:\n${link}`;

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
#bdHome .bddr summary{cursor:pointer;font-weight:700;padding:10px 0;display:flex;justify-content:space-between;gap:10px}#bdHome .bddr summary small{color:var(--muted);font-weight:500;margin-left:auto;text-align:right}#bdHome .bddr summary::-webkit-details-marker{display:none}#bdHome .bddr summary::after{content:'›';color:var(--muted);font-size:1.4rem;line-height:1;transition:.15s}#bdHome .bddr[open] summary::after{transform:rotate(90deg)}#bdHome .bddr .evc{margin:0 0 10px;padding:0;border:0;background:none}#bdHome .bddr .osh .tt{display:none}
#bdHome .btn{flex:1;display:flex;align-items:center;justify-content:center;min-height:48px;border-radius:12px;border:1px solid var(--line);background:var(--panel);color:var(--ink);text-decoration:none;font-weight:700;padding:0 10px;text-align:center}
#bdHome .bdlist{list-style:none;margin:8px 0;padding:0}#bdHome .bdlist li{display:flex;align-items:center;gap:10px;border-bottom:1px solid var(--line)}
#bdHome .bdlist .open{flex:1;padding:12px 2px;cursor:pointer}#bdHome .bdlist .t{font-weight:700}#bdHome .bdlist .a{color:var(--muted);font-size:.85rem}#bdHome .bdlist .k{color:var(--chord);font-weight:700;white-space:nowrap}
#bdHome .bdblk{color:var(--accent);font-weight:800;letter-spacing:.06em;text-transform:uppercase;font-size:.85rem;padding:16px 0 4px;border-bottom:2px solid var(--accent)!important;justify-content:space-between}#bdHome .bdblk small{color:var(--muted);font-weight:600;letter-spacing:0;text-transform:none}
#bdHome .bdfala{font-style:italic;padding:8px 0;color:var(--ink);opacity:.9}#bdHome .bdrec{padding:8px 0 8px 8px;border-left:3px solid #7fb8a4!important}#bdHome .bdfim{margin-top:18px}#bdHome .bdfim a{color:var(--accent)}
#bdHome .btn.pri{background:var(--accent);color:#1a1208;border-color:var(--accent)}#bdHome button.btn{font:inherit;font-weight:700}
#bdHome .bdapp{background:var(--panel);border:1px solid var(--accent);border-radius:12px;padding:10px 12px;margin:10px 0;display:flex;gap:10px;align-items:center}
body.bdEntra #instalar{display:none!important}
#bdHome .bdgo{display:block;width:100%;min-height:52px;font-size:1.05rem;margin:14px 0 8px}
#bdHome .bdfal{background:none;border:1px solid var(--accent);color:var(--ink);min-height:46px;font-size:.95rem}#bdHome .bdfal b{color:var(--accent)}
#bdHome .bdconta{margin-top:14px;border-top:1px solid var(--line);padding-top:10px}`;
  document.head.appendChild(st);
  const home = document.createElement('section'); home.id = 'bdHome';
  document.body.insertBefore(home, document.getElementById('stage'));
  home.innerHTML = '<p class="spnote" style="padding:40px 4px">Abrindo o set da banda…</p>';

  const DK = 'calisto.banda.' + cod + '.set', VK = 'calisto.banda.' + cod + '.cp';
  let D = null, PV = null, EQ = null, u = null, infoAberta = false, showAb = false, palAberto = false, sig = '', pediu = false, subPV = null, subEQ = null, envT = 0;
  const conta = () => !!(u && !u.isAnonymous);
  const meu = () => conta() ? papel(D, u.uid) : 'musico';
  const meuNome = () => perfil().nome || '';
  const nomeConta = () => (u && (u.displayName || (u.email || '').split('@')[0])) || '';
  const quem = () => meuNome() || nomeConta() || 'Sem nome';
  const infoToda = () => Object.assign({}, (D && D.info) || {}, PV || {});
  const notas = notasDe({ db, uid: () => u && u.uid, nome: quem, codDe: () => cod, chefe: () => editaSet(meu()), padrao: () => editaSet(meu()) ? 'band' : 'me' });
  const porId = id => app.state().songs.find(s => s.id === id);
  const comp = () => !(D && D.info && D.info.simples), VERK = 'calisto.banda.' + cod + '.ver'; let pronto = false, indo = false; // comp: evento completo (tem ficha e rider)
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
    const blocos = []; let atual = null, conj = null; // conj: o set do evento (Cerimônia, Festa), que soma os blocos dele
    for (const x of seq) { if (x.b != null) { atual = { n: x.b, ids: [] }; if (x.set) conj = atual; blocos.push(atual); } else if (x.s && so[x.s] && atual) { atual.ids.push(x.s); if (conj && conj !== atual) conj.ids.push(x.s); } }
    let n = 0, bi = 0;
    const linhas = seq.map(x => {
      if (x.s) { const s = so[x.s]; if (!s) return ''; const k = app.key(s.key, tr[x.s] || 0) || ''; return `<li><div class="open" data-bdi="${n++}"><div class="t">${n}. ${esc(s.title)}</div><div class="a">${esc(s.artist)}</div></div><span class="k">${esc(k)}${cp[x.s] ? ' · capo ' + cp[x.s] : ''}</span></li>`; }
      if (x.b != null) { const b = blocos[bi++]; return `<li class="bdblk"${x.set ? ' style="font-size:1.1em;border-top:2px solid var(--accent)"' : ''}><span>${esc(x.b)}</span>${b && b.ids.length ? `<small>${b.ids.length} · ≈ ${esc(app.tempo(b.ids))}</small>` : ''}</li>`; }
      if (x.f != null) return `<li class="bdfala">💬 ${esc(x.f)}</li>`;
      if (x.r != null) return `<li class="bdfala bdrec">📝 Banda: ${esc(x.r)}</li>`;
      return '';
    }).join('');
    const todos = ids(), travado = !!(D.info && D.info.trava) && !PV;
    const temInfo = CAMPOV.some(([k]) => I[k]);
    infoNova(cod, I); setNovo(cod, setPalco(seq, so, tr), D.set.nome); document.body.classList.toggle('bdEntra', !pronto || indo || !conta() && !ler(VERK, 0)); // na entrada, sem o aviso de instalar por cima
    if (!pronto || indo) { home.innerHTML = `<h1>🎸 ${esc(I.nome || D.set.nome || 'Show')}</h1><p class="spnote" style="font-size:1rem">${indo ? 'Abrindo no seu Calisto…' : 'Abrindo…'}</p>`; return; }
    if (!conta() && !ler(VERK, 0)) { // 01/01/2027 (Gui): a primeira coisa é entrar com o Google; a ficha vem em seguida
      home.innerHTML = `<h1>🎸 ${esc(I.nome || D.set.nome || 'Show')}</h1><div class="spnote">${esc(D.donoNome || 'A banda')} chamou você para este show</div>
        <button class="btn pri bdgo" data-bd="entrar">Entrar com Google</button><p class="spnote" style="text-align:center">${comp() ? 'Depois você preenche a sua ficha (1 minuto) e vê endereço, rider e músicas.' : todos.length ? 'Para ver o endereço, os contatos e as músicas.' : 'Para ver o endereço e os contatos.'} Não precisa baixar nada.</p>
        ${temInfo ? `<div class="evc" style="margin:14px 0">${infoHtml(I)}</div>` : ''}
        <p style="text-align:center;margin-top:18px"><button class="mini" data-bd="semconta">${todos.length ? 'Ver só as músicas, sem entrar' : 'Ver sem entrar'}</button></p>`; return; }
    const ev = conta() && comp();
    home.innerHTML = `<h1>🎸 ${esc(I.nome || D.set.nome || 'Set da banda')}</h1>
      ${ev ? '<button class="btn pri bdgo" data-bd="evento">‹ Voltar para o show</button>' : `<div class="spnote">Enviado por ${esc(D.donoNome || '')}</div>${conta() && EQ && D.dono !== u.uid && !temFicha(EQ.find(x => x.uid === u.uid)) ? '<button class="btn bdgo bdfal" data-bd="ficha">📝 Falta a sua ficha · <b>Preencher ›</b></button>' : ''}${!conta() ? '<button class="btn pri bdgo" data-bd="entrar">Entrar com Google para ver tudo</button>' : ''}
      ${temInfo || travado ? `<details class="bddr"${showAb ? ' open' : ''}><summary>📍 O show<small>${esc([I.data, app.chegDe(I) && 'chegada ' + app.chegDe(I)].filter(Boolean).join(' · '))}</small></summary><div class="evc">${infoHtml(I)}</div></details>${travado ? travaHtml(false) : ''}` : ''}${comanda(r) ? '<div class="row" style="margin:8px 0"><button class="btn" data-bd="info">✏️ Editar Informações</button></div>' : ''}
      ${botoesHtml(I, 'btn', editaSet(r))}
      ${conta() && EQ ? `<details class="bddr"><summary>Equipe<small>${comDono(EQ, D).length}</small></summary>${equipeHtml(EQ, D, u.uid, comanda(r))}</details>` : ''}`}
      ${editaSet(r) ? `<div class="row" style="margin-top:12px"><button class="btn pri" data-bd="editar">✏️ Editar setlist</button></div><p class="spnote">${esc(NOME_PAPEL[r])}: ordem, tom, blocos, falas, recados e tirar músicas. Chega para toda a banda.${D.set.por ? ' Última mudança: ' + esc(D.set.por) + '.' : ''}</p>`
        : !todos.length ? '' : `<p class="spnote" style="margin-top:12px">🔒 A ordem é de quem criou o set. Toque numa música para tocar.</p>`}
      ${todos.length && D.set.nome && D.set.nome !== I.nome && blocos.every(b => b.n !== D.set.nome) ? `<h2 class="bdpl" style="font-size:1.1rem;margin:16px 0 4px">🎵 ${esc(D.set.nome)}</h2>` : ''}
      <ul class="bdlist">${linhas || '<li class="bdfala">🎵 Setlist em breve. As músicas aparecem aqui sozinhas.</li>'}</ul>
      ${todos.length ? `<p class="spnote">${todos.length} músicas · ≈ ${esc(app.tempo(todos))}</p>` : ''}
      ${todos.length ? `<div class="row" style="margin-top:10px"><button class="btn" data-bd="recado">📝 Recado para a banda</button></div>
      <div class="row" style="margin-top:8px">${app.podePdf() ? '<button class="btn" data-bd="pdf">🖨️ Imprimir roteiro</button>' : ''}<button class="btn" data-bd="texto">Mandar em texto</button></div>` : ''}
      <div class="row" style="margin-top:8px">${conta() ? '<button class="btn" data-bd="addmeu">➕ Levar para o meu Calisto</button>' : ''}</div>
      <div class="bdconta spnote">${!conta() ? `Entre com a sua conta para ver tudo do show e entrar na equipe. <button class="mini" data-bd="entrar">Entrar com Google</button>`
        : `Você entrou como <b style="color:var(--ink)">${esc(nomeConta())}</b>${r === 'musico' ? '. Para ajudar a montar o set, peça para te marcarem como admin.' : ''} <button class="mini" data-bd="ficha">Minha ficha</button> <button class="mini" data-bd="sair">Sair</button>`}</div>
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
    document.getElementById('mBody').oninput = e => { const k = e.target.dataset.f; if (!k) return; const v = valorF(e.target); if (v === null) return; infoNovo[k] = v; if (k === 'cheg' && !v) app.semCheg(infoNovo); clearTimeout(infoT); infoT = setTimeout(gravarInfo, 900); };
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
    if (!conta() || !D) return;
    let x = null, leu = false; try { const s = await getDoc(doc(db, 'bandas', cod, 'equipe', u.uid)); leu = true; x = s.exists() ? s.data() : null; } catch (e) { console.warn('Calisto banda equipe', e); }
    if (!comp()) {
      if (leu && !x) { gravarEquipe(db, cod, u.uid, Object.assign({}, perfil(), { nome: quem() })).catch(e => console.warn('Calisto banda equipe', e)); abrirEvento('ficha'); }
      else if (agora) app.toast('Pronto. Agora você vê tudo do show.');
      return;
    }
    if (leu && !x) gravarEquipe(db, cod, u.uid, Object.assign({}, perfil(), { nome: quem() })).catch(e => console.warn('Calisto banda equipe', e)); // entra na equipe com o nome do Google; o resto vem da ficha
    abrirEvento(leu && !x ? 'ficha' : ''); // 02/01/2027 (Gui): a ficha abre sozinha só na 1ª entrada; depois, a tela do evento com o aviso
  }
  // 01/01/2027 (Gui): quem já está com a conta aberta no Calisto deste navegador nem passa pelo login: vai direto para o dele, com o show aberto.
  // Só olha o login do app, sem mexer nele. Sem login ali, fica no link (o app abriria vazio)
  async function contaDoApp() {
    try { const ap = getApps().find(x => x.name === '[DEFAULT]') || initializeApp(CFG), x = await new Promise(ok => { const un = onAuthStateChanged(getAuth(ap), v => { setTimeout(() => un(), 0); ok(v); }); setTimeout(() => ok(null), 4000); }); return x && !x.isAnonymous ? x.uid : ''; } catch (e) { console.warn('Calisto banda conta do app', e); return ''; }
  }
  function irCalisto(uid) {
    indo = true; desenhar();
    if (D.dono !== uid && !(ler(LIGADOS, []) || []).includes(cod)) por('calisto.receber', pacote());
    por('calisto.abrir', { cod, em: Date.now() }); location.replace(base());
  }
  // a mesma Central do app, só com o que é da pessoa (quem comanda vê a completa)
  function abrirEvento(aba, pes) {
    if (!D || !conta()) return; const I = infoToda(), L = (EQ || []).slice(), q = quandoDe(I.data);
    if (!L.some(x => x.uid === u.uid)) L.push({ uid: u.uid, nome: quem(), wa: perfil().wa, func: perfil().func, funcs: funcsDe(perfil()) });
    abrirPalco(cod, { central: 1, link: 1, simples: !comp(), pes: pes || '', comanda: comanda(meu()), aba, tema: document.documentElement.dataset.tema || '', eu: u.uid, cad: cadDe(u), nuvem: nuvemPalco(FS, db, cod, u.uid, { nome: quem(), wa: perfil().wa, func: perfil().func }), equipe: equipePalco(L, D), pl: String((D.set && D.set.nome) || ''), set: setPalco(D.set && D.set.seq, D.songs, D.set && D.set.tr),
      info: Object.assign({}, I, { nome: I.nome || (D.set && D.set.nome) || '', data: I.data || '' }), iso: q ? app.isoDe(q.t) : '', hora: { le: app.horLe, diz: app.horDiz, crono: app.crono } },
      { lista: () => scrollTo(0, 0), ordem: ids => { const N = editaSet(meu()) ? ordemPl(app.state().pls.find(x => x.id === 'banda'), ids) : null; if (N) { clearTimeout(envT); enviarSet(); } return N; }, tocar: () => { const l = home.querySelector('[data-bdi="0"]'); if (l) l.click(); }, spotify: https(I.spotify),
        info: v => { if (!comanda(meu()) || !PV) return; infoNovo = Object.assign(infoToda(), v); for (const k in v) { if (PRIV.includes(k)) PV[k] = v[k]; else if (D.info) D.info[k] = v[k]; } clearTimeout(infoT); infoT = setTimeout(gravarInfo, 900); } });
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
  function pacote() {
    const so = D.songs || {}, { ids: L, cuts } = seqParaPl(D.set.seq, id => !!so[id]), prefs = {}, songs = L.map(id => Object.assign({ id }, so[id]));
    for (const id of L) { const t = (D.set.tr || {})[id] || 0, c = (D.set.cp || {})[id] || 0; if (t || c) prefs[id] = Object.assign(t ? { tr: t } : {}, c ? { c } : {}); }
    const nome = '🎸 ' + ((D.info && D.info.nome) || D.set.nome || 'Set da banda');
    return { calisto: 'backup', v: 1, rotulo: nome, songs, pls: [Object.assign({ id: 'bd' + cod, name: nome, items: L, cuts, lig: cod, ligDono: D.donoNome || '' }, https(D.info && D.info.spotify) ? { spotify: { url: https(D.info.spotify), alheia: 1 } } : {})], prefs, singers: [] };
  }
  function addMeu() {
    if (!D) return;
    const P = pacote(), L = P.songs, nome = P.rotulo;
    app.modal('Adicionar ao meu Calisto', `<p style="margin:0 0 10px">O show <b>${esc(nome)}</b> vai para a aba Eventos do seu Calisto, com as ${L.length} músicas, as Informações, o tom e o capo.</p>
      <p class="spnote">Daí em diante você abre por lá, sem precisar deste link: o que a banda mudar chega sozinho, e quem criou o set continua vendo quem abriu. Entre na sua conta do Calisto para o show aparecer.</p>
      <button class="big primary" data-a="ok">Adicionar e abrir meu Calisto <span>›</span></button>`, e => {
      if (!e.target.closest('[data-a="ok"]')) return;
      por('calisto.receber', P); por('calisto.abrir', { cod, em: Date.now() });
      app.close(); window.open(base(), '_blank');
    }, null, 'Cancelar');
  }
  function fim(apagado) {
    const tinha = !!D || !!ler(DK, null); D = null; por(DK, null); if (palcoAtual === cod) fecharPalco(); document.body.classList.remove('bdEd', 'bdAdm');
    if (!tinha) { home.innerHTML = `<h1>🎸 Set da banda</h1><p class="spnote" style="font-size:1rem">Não achei este set. Confira o link com quem mandou.</p>`; return; }
    app.apply({ songs: [], pls: [], prefs: {} }); app.reshow();
    home.innerHTML = `<h1>🎸 Set encerrado</h1><p class="spnote" style="font-size:1rem">${apagado ? 'Quem criou este set apagou o link.' : 'Quem criou este set parou de compartilhar.'} Se precisar, peça o link novo para quem mandou.</p><p class="spnote bdfim">Quer o Calisto completo, com as suas músicas? <a href="${esc(base())}" target="_blank" rel="noopener">Conheça o Calisto</a></p>`;
  }
  const abriu = () => { if (u) setDoc(doc(db, 'bandas', cod, 'abriu', u.uid), Object.assign({ nome: quem().slice(0, 60), func: String(perfil().func || '').slice(0, 30), u: serverTimestamp() }, conta() ? { conta: true, email: (u.email || '').slice(0, 80) } : {})).catch(e => console.warn('Calisto abriu', e)); };

  home.addEventListener('click', e => {
    const pr = e.target.closest('[data-prod],[data-adm]'); if (pr) return mexerPapel(pr);
    const ps = e.target.closest('[data-pes]'); if (ps) return abrirEvento('pes', ps.dataset.pes);
    const pl = e.target.closest('[data-pal]');
    if (pl) {
      const k = pl.dataset.pal;
      if (k === 'rider') return app.imprimir(riderHtml(EQ, infoToda(), D && D.donoNome));
      if (k === 'lembrar') return window.open('https://wa.me/?text=' + encodeURIComponent(lembrarMsg(infoToda(), base() + '?banda=' + cod)), '_blank', 'noopener');
    }
    const b = e.target.closest('[data-bd]'), bd = b && b.dataset.bd;
    if (bd === 'editar') return abrirEd();
    if (bd === 'info') return editarInfo();
    if (bd === 'entrar') return entrarConta();
    if (bd === 'evento') return abrirEvento('');
    if (bd === 'semconta') { por(VERK, 1); abriu(); return desenhar(); }
    if (bd === 'sair') return sairConta();
    if (bd === 'addmeu') return addMeu();
    if (bd === 'pdf') return app.pdf('banda');
    if (bd === 'texto') return app.texto('banda');
    if (bd === 'recado') return escolherMusica(ids(), porId, s => notas.nova(s, 'banda', 'band'));
    if (bd === 'ficha') return abrirEvento('ficha');
    if (bd === 'nome' || bd === 'cad') return cadastro({ conta: false, depois: () => { abriu(); desenhar(); } });
    const o = e.target.closest('[data-bdi]'); if (o && D) { app.tocar(ids(), +o.dataset.bdi, 'banda'); return; }
  });
  home.addEventListener('toggle', e => { if (!e.target.matches('details.bddr')) return; const t = e.target.querySelector('summary').textContent; if (/O show/.test(t)) showAb = e.target.open; else if (/Informações/.test(t)) infoAberta = e.target.open; else if (/Meu palco/.test(t)) palAberto = e.target.open; }, true);
  window.calistoBanda = { visita: true, notas: notas.lista, podeNota: () => true, novaNota: notas.nova, apagarNota: notas.apagar, changed: mudou, fimEd, edita: () => !!D && editaSet(meu()),
    quando: () => quandoDe(D && D.info && D.info.data) };

  // abre na hora com o que já está no aparelho (funciona sem internet depois da 1ª vez)
  const salvo = ler(DK, null);
  if (salvo) { D = Object.assign({}, salvo, { songs: Object.fromEntries(app.state().songs.map(s => [s.id, s])) }); desenhar(); }

  try { const r = await getRedirectResult(auth); if (r && r.user) u = r.user; } catch (e) { console.warn('Calisto banda google', e); } // volta do login do Google pelo redirecionamento
  try { if (!u) u = await new Promise(ok => { const un = onAuthStateChanged(auth, x => { un(); ok(x); }); }); if (!u) u = (await signInAnonymously(auth)).user; }
  catch (e) { console.warn('Calisto banda login', e); if (!D) home.innerHTML = `<h1>🎸 Set da banda</h1><p class="spnote" style="font-size:1rem">${navigator.onLine ? 'Não consegui abrir o set agora. Feche e abra o link de novo.' : 'Sem internet. Conecte uma vez para baixar o set; depois ele fica no celular.'}</p>`; else { pronto = true; por(VERK, 1); desenhar(); } return; }
  const noApp = await contaDoApp(); if (!noApp) { pronto = true; ouvirConta(); }

  onSnapshot(doc(db, 'bandas', cod), snap => {
    if (!snap.exists()) return fim(true);
    const d = snap.data(); if (!d.ativo) return fim(!!d.apagadoEm); // 13/12: na lixeira conta como apagado
    if (snap.metadata.hasPendingWrites && D) { D = d; return; } // o que este aparelho acabou de mandar já está na tela
    D = d; por(DK, { info: d.info, set: d.set, donoNome: d.donoNome, admins: d.admins || [], produtores: d.produtores || [], dono: d.dono });
    if (noApp) { if (!indo) irCalisto(noApp); return; }
    aplicar(); desenhar(); app.avisos();
    if (!pediu) {
      pediu = true;
      if (conta()) depoisDeEntrar(ler('calisto.banda.redir', '') === cod); // voltou do login por redirecionamento ou já tinha entrado antes
      else abriu();
      por('calisto.banda.redir', null);
    }
  }, e => { console.warn('Calisto banda', e); if (!D) home.innerHTML = `<h1>🎸 Set da banda</h1><p class="spnote" style="font-size:1rem">Não achei este set. Confira o link com quem mandou.</p>`; });
  notas.ouvir(cod);
}

// =====================================================================================================
// PORTA 2 · o app. Quem criou o set (p.banda) e quem tem o set ligado (p.lig, veio do "Adicionar ao meu Calisto")
// =====================================================================================================
const LIXO_DIAS = 30; // 13/12: dias que um set apagado fica na lixeira
function dono() {
  const fb = getApps().length ? getApp() : initializeApp(CFG); // o mesmo app da sincronização: o login é o mesmo
  const auth = getAuth(fb), db = getFirestore(fb);
  let user = null;
  // 13/12 (lixeira): set apagado há mais de 30 dias sai de vez (equipe, fichas, notas, quem abriu e o próprio set). Se falhar, tenta na próxima entrada
  async function limparLixo() {
    for (const p of app.state().pls) {
      if (!p.lixo || Date.now() - p.lixo.em < LIXO_DIAS * 864e5) continue;
      const cod = p.lixo.cod;
      try {
        for (const sub of ['notas', 'abriu', 'equipe', 'priv']) { const q = await getDocs(collection(db, 'bandas', cod, sub)).catch(() => null); if (!q) continue; const b = writeBatch(db); q.forEach(x => b.delete(x.ref)); await b.commit(); }
        await deleteDoc(doc(db, 'bandas', cod)); const q = app.state().pls.find(x => x.id === p.id); if (q) delete q.lixo; delete p.lixo; app.save(); // a sincronização pode ter trocado a playlist por uma cópia
      } catch (x) { console.warn('Calisto banda lixeira', x); }
    }
  }
  onAuthStateChanged(auth, u => { user = u && !u.isAnonymous ? u : null; if (user) { agendar(); ligar(); limparLixo(); } });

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
    const eraS = new Set(app.pl.cuts(p).filter(c => c.s).map(c => c.id)); for (const c of cuts) if (eraS.has(c.id)) c.s = 1; // admin com o app antigo manda a divisão do set como bloco comum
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
    if (idsBlocos(p)) app.save();
    const S = app.state(), by = new Map(S.songs.map(s => [s.id, s])), seq = plParaSeq(p, id => by.has(id)), songs = {}, tr = {}, cp = {};
    for (const x of seq) {
      if (!x.s) continue; const s = by.get(x.s);
      songs[x.s] = Object.assign({ title: s.title || '', artist: s.artist || '', key: s.key || '', capo: s.capo || 0, text: s.text || '', dur: s.dur || 0 }, s.afin ? { afin: s.afin } : {});
      tr[x.s] = app.pl.tr(p, x.s) || 0; cp[x.s] = app.pl.capo(p, s) || 0;
    }
    return { set: { nome: p.name, seq, tr, cp }, songs };
  }
  const infoDe = p => Object.assign({ nome: p.name }, sem(p.banda.info, ['simples']), app.evSimples(p) ? { simples: 1 } : {}, p.spotify && p.spotify.url && !p.spotify.alheia ? { spotify: p.spotify.url } : {});

  let timer = 0, enviando = false, deNovo = false; /* 07/12: mudança que chega durante um envio manda de novo no fim */
  function agendar() { clearTimeout(timer); timer = setTimeout(enviarTudo, 2500); }
  // 01/01/2027: o envio que falha tenta de novo sozinho, cada vez mais espaçado. Sem permissão ou link que não existe mais: não adianta insistir
  const ESPERA = [5, 10, 20, 60, 120, 300], semVolta = e => /permission-denied|not-found/.test((e && e.code) || ''), espera = n => ESPERA[Math.min(n, ESPERA.length - 1)] * 1000 * (1 + Math.random() * .2);
  let falhas = 0, deNovoT = 0;
  addEventListener('online', () => { if (user) { falhas = ligFalhas = 0; agendar(); ligEnviar(); } });
  async function enviarTudo() {
    clearTimeout(deNovoT); if (!user) return; if (enviando) { deNovo = true; return; } enviando = true; deNovo = false; let falhou = false;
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
        catch (e) { console.warn('Calisto banda priv (regras antigas?)', e); if (e.code !== 'permission-denied') { falhou = true; continue; } } // 01/01/2027: se foi só uma falha de rede, não manda o endereço e os contatos para a parte aberta; tenta de novo no próximo envio
        // 01/01/2027: só vira "já conheço" depois que a nuvem confirma. Antes marcava na saída: se falhasse, a versão velha de um admin parecia mudança nova e passava por cima da do dono
        const s0 = setsVistos.get()[cod], i0 = infosVistas.get()[cod];
        try { await updateDoc(doc(db, 'bandas', cod), { v: 1, ativo: true, info, set: c.set, songs: c.songs, u: serverTimestamp() }); } // updateDoc troca cada campo inteiro (música tirada do set some da nuvem)
        catch (e) { console.warn('Calisto banda', e); if (!semVolta(e)) falhou = true; continue; } // um link com problema não segura os outros
        if (setsVistos.get()[cod] === s0) setsVistos.set(cod, hashSet(c.set)); if (infosVistas.get()[cod] === i0) infosVistas.set(cod, hashStr(canon(info)));
        h0[cod] = h; enviados.set(cod, h); p.banda.enviado = Date.now();
      }
    } catch (e) { console.warn('Calisto banda', e); falhou = true; }
    finally { enviando = false; if (!falhou) falhas = 0; if (deNovo) agendar(); else if (falhou) { clearTimeout(deNovoT); deNovoT = setTimeout(enviarTudo, espera(falhas++)); } }
    return !falhou;
  }

  async function criar(p) {
    const cod = novoCod(), c = conteudo(p);
    const info = (app.evInfo && app.evInfo(p)) || { nome: p.name }; // 31/12: vem do evento, se a playlist já está num
    p.banda = { cod, info };
    setsVistos.set(cod, hashSet(c.set));
    try { await setDoc(doc(db, 'bandas', cod), { v: 1, dono: user.uid, donoNome: nomeU(), ativo: true, admins: [], produtores: [], info: { nome: info.nome }, set: c.set, songs: c.songs, u: serverTimestamp() }); }
    catch (e) { delete p.banda; throw e; } // 31/12: se não criou, não fica um link que não existe
    enviados.set(cod, null); p.banda.enviado = Date.now(); app.save(); app.redraw(); agendar(); // o envio seguinte já separa o que é protegido
  }

  // ---------- 01/01/2027 (Gui): novo evento a partir de um show. K = o que a pessoa escolheu manter. Cachês, transporte, documentos, recados e papéis nunca são lidos daqui ----------
  const REPK = { local: ['local', 'contato', 'contatoWa'], enc: ['enc', 'encH', 'encObs'], hor: ['cheg', 'pass', 'hor', 'rot', 'momentos'], banda: ['banda', 'fora', 'grupo'], bl: ['blProd', 'blProdL', 'ampGtQ', 'ampBxQ'], log: ['carga', 'alim', 'prodLevar', 'todos'], dress: ['dress'],
    casa: ['volt', 'tomSis', 'tomMin', 'distTom', 'distP', 'palco', 'acesso', 'acessoObs', 'amb', 'chuva', 'publico', 'temCam', 'camDesc', 'camPed', 'casa', 'blCasa', 'ampGt', 'ampBx', 'batLocal', 'batDesc', 'credOn', 'credCampos', 'credWa'], nunca: ['nome', 'data', 'avOk', 'credPrazo', 'mant', 'sis', 'levaQ', 'sub', 'subMod', 'pedCasa', 'entradas', 'vias'] };
  const REPDE = {}; for (const g in REPK) REPK[g].forEach(k => { REPDE[k] = g; }); // o que não está na lista é do técnico
  // tira toda menção a quem não vem (ids): chaves, listas e "quem leva"
  const semGente = (v, U) => typeof v === 'string' ? (U.has(v) ? '' : v) : Array.isArray(v) ? v.filter(x => !(typeof x === 'string' && U.has(x))).map(x => semGente(x, U))
    : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k]) => !U.has(k) && !U.has(k.replace(/^(?:[mfr]-|fone:)/, ''))).map(([k, x]) => [k, semGente(x, U)])) : v;
  function prodNovo(d, K, eq, dono, temSets, antes) { // antes: quem foi convidado para o show antigo e não entrou
    const sh = d.show || {}, o = {}, R = {}, tem = k => K.has(k);
    for (const k in sh) if (tem(REPDE[k] || 'tec')) o[k] = sh[k];
    if (o.rot && !temSets) o.rot = o.rot.filter(x => x.t !== 'bloco'); // os blocos são da playlist
    // equipamento: o que a casa tem é da casa; o que a produção leva é do técnico ou do backline
    const BL = ['mics', 'pedm', 'di'], sis = (sh.sis || []).filter(x => (x.tem === 'sim' || x.tem === 'nsei' || x.q === 'casa') ? tem('casa') : tem(BL.includes(x.k) ? 'bl' : 'tec'));
    if (sis.length) o.sis = sis; const fica = k => sis.some(x => x.k === k) || (!(sh.sis || []).some(x => x.k === k) && tem('casa'));
    for (const [k, s] of [['sub', 'sub'], ['subMod', 'sub'], ['pedCasa', 'pedm'], ['entradas', 'mesa'], ['vias', 'mesa']]) if (sh[k] !== undefined && fica(s)) o[k] = sh[k];
    const LQ = Object.fromEntries(Object.entries(sh.levaQ || {}).filter(([k]) => tem(/^(?:[bt]:|amp)/.test(k) ? 'bl' : 'tec'))); if (Object.keys(LQ).length) o.levaQ = LQ;
    if (tem('tec')) {
      for (const k of ['mapa', 'mapaOculto', 'mapaExtra', 'mapaIc'].concat(tem('banda') ? ['carT'] : [])) if (d[k] !== undefined) R[k] = d[k];
      if (!tem('banda') && o.canEd) o.canEd = { ov: {}, off: {}, ordem: [], extra: o.canEd.extra || [] }; // ajuste de canal é do instrumento de alguém
      if (tem('banda')) { const M = {}; for (const x of eq) if (x.palco && x.palco.ok) M[x.uid] = { fs: x.palco.fs || [], r: x.palco.r || {} }; if (Object.keys(M).length) o.mant = M; }
    }
    R.show = o;
    return JSON.parse(JSON.stringify(tem('banda') ? R : semGente(R, new Set(eq.map(x => x.uid).concat(antes).filter(x => x !== dono)))));
  }
  // lê o show antigo (só leitura) e devolve o que vai para o novo. conv = a banda, para convidar de novo: fica só no evento de quem criou, com o telefone
  async function repLe(cod, K, temSets, comp, antes) {
    if (!user || navigator.onLine === false) throw new Error('sem internet ou sem conta');
    const [s, q, m] = await Promise.all([getDoc(doc(db, 'bandas', cod, 'priv', 'prod')), getDocs(collection(db, 'bandas', cod, 'equipe')), getDoc(doc(db, 'bandas', cod, 'priv', 'marca'))]), eq = [];
    q.forEach(x => eq.push(Object.assign({ uid: x.id }, x.data())));
    const conv = K.includes('banda') ? eq.filter(x => x.uid !== user.uid).map(x => ({ id: x.uid, nome: String(x.nome || '').slice(0, 60), fn: funcsDe(x).join(', ').slice(0, 80), wa: String(x.wa || '').slice(0, 20) })) : [];
    if (!comp) return { conv };
    const prod = prodNovo(s.exists() ? s.data() : {}, new Set(K), eq, user.uid, temSets, antes), marca = m.exists() ? sem(m.data(), ['u']) : null;
    return Object.keys(prod.show).length || Object.keys(prod).length > 1 ? { prod, marca, conv } : { conv };
  }
  // a playlist (ou o espaço vazio) do evento novo ganha o próprio link, já com a Central preenchida. Deu errado no meio: não sobra link
  async function repNasce(p, x) {
    await criar(p); const cod = p.banda.cod;
    try { await setDoc(doc(db, 'bandas', cod, 'priv', 'prod'), Object.assign({}, x.prod, { u: serverTimestamp() })); if (x.marca) await setDoc(doc(db, 'bandas', cod, 'priv', 'marca'), Object.assign({}, x.marca, { u: serverTimestamp() })); }
    catch (e) { const q = app.state().pls.find(y => y.id === p.id); for (const y of [p, q]) if (y) delete y.banda; deleteDoc(doc(db, 'bandas', cod)).catch(() => {}); throw e; }
  }

  async function listas(cod, soEq) { // soEq: a Central só usa a equipe
    const L = async sub => { try { const q = await getDocs(collection(db, 'bandas', cod, sub)); const R = []; q.forEach(d => R.push(Object.assign({ uid: d.id }, d.data()))); return R; } catch (e) { return null; } };
    const [eq, ab] = await Promise.all([L('equipe'), soEq ? null : L('abriu')]);
    return { eq: eq && eq.sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt')), ab: ab && ab.sort((a, b) => (b.u ? b.u.toMillis() : 0) - (a.u ? a.u.toMillis() : 0)) };
  }
  // equipe + quem abriu sem cadastro (os de antes ainda podem virar admin)
  // 01/01/2027 (Gui): no evento completo, a aba Banda só mostra quem entrou e quando. Acesso e ficha ficam na Central
  const quandoAbriu = x => x && x.u ? 'abriu ' + hora(x.u.toMillis()) + (x.app ? ' · pelo app' : '') : 'ainda não abriu';
  // 01/01/2027: convidar a mesma banda. A lista vem do show de onde este nasceu (e.conv); quem entra pelo link sai dela sozinho
  const msgLink = (p, nome) => { const I = infoDe(p), hor = String(I.hor || '').split('\n')[0];
    return `${nome ? `Oi, ${nome}! Vamos repetir a banda?\n\n` : ''}🎸 *${I.nome || p.name}*\n${[I.data, 'chegada ' + app.chegDe(I), hor].filter(Boolean).join(' · ')}\n\n${app.vz(p) ? 'Informações do show (a setlist chega depois, no mesmo link)' : 'Setlist, tons, cifras e informações do show'}:\n${linkDe(p.banda.cod)}\n\n${app.evSimples(p) ? 'Abre direto no celular, sem baixar nada. Entre com a sua conta para ver endereço e combinados e se cadastrar na equipe.' : 'Abre direto no celular, sem baixar nada. Entre com a sua conta Google e preencha a sua ficha: leva 1 minuto.'}`.replace(/\n{3,}/g, '\n\n'); };
  function convites(cod, eq, ab) {
    const el = document.getElementById('bdConv'), p = app.state().pls.find(x => x.banda && x.banda.cod === cod); if (!el || !p || p.banda.parado) return;
    const V = new Set((eq || []).concat((ab || []).filter(x => x.conta)).map(x => x.uid)), L = eq ? app.evConv(p).filter(x => !V.has(x.id)) : [];
    el.innerHTML = L.length ? `<div class="mlab" style="margin:12px 0 4px;color:var(--muted);font-size:.85rem">📨 Convidar a mesma banda</div>${L.map(x => `<div class="row" style="align-items:center;gap:8px;padding:9px 0;border-top:1px solid var(--line)"><span style="flex:1;min-width:0;color:var(--ink)"><b>${esc(x.nome || 'Sem nome')}</b><br><small style="color:var(--muted)">${esc([x.fn, x.em ? 'convite aberto em ' + hora(x.em) : ''].filter(Boolean).join(' · '))}</small></span><button class="mini" data-cv="${esc(x.id)}" style="color:#25d366">${x.em ? 'De novo' : 'Convidar'}</button><button class="mini" data-cvx="${esc(x.id)}" aria-label="Tirar ${esc(x.nome || 'esta pessoa')} da lista">✕</button></div>`).join('')}<p class="spnote">Abre o WhatsApp com a mensagem pronta; você confere e manda. Quem entrar pelo link sai desta lista.</p>` : '';
  }
  async function quemEntrou(cod, d) {
    const { eq, ab } = await listas(cod), alvo = document.getElementById('bdEq'); if (!alvo) return; convites(cod, eq, ab);
    if (eq == null && ab == null) { alvo.innerHTML = '<p class="spnote">Não deu para ver agora (sem internet?).</p>'; return; }
    const A = new Map((ab || []).map(x => [x.uid, x])), E = new Map((eq || []).map(x => [x.uid, x])), L = [...new Set([...A.keys(), ...E.keys()])].filter(id => id !== d.dono).map(id => ({ a: A.get(id), e: E.get(id) })).sort((x, y) => (y.a && y.a.u ? y.a.u.toMillis() : 0) - (x.a && x.a.u ? x.a.u.toMillis() : 0));
    alvo.innerHTML = L.map(({ a, e }) => `<div class="row" style="align-items:center;gap:8px;padding:9px 0;border-top:1px solid var(--line)"><span style="flex:1;min-width:0;color:var(--ink)"><b>${esc((e || a).nome || 'Sem nome')}</b><br><small style="color:var(--muted)">${esc(ab ? quandoAbriu(a) : 'na equipe')}</small></span><small style="color:var(--${e && e.palco && e.palco.ok ? 'muted' : 'accent'})">${!e ? a.conta ? 'sem ficha' : 'sem conta' : e.palco && e.palco.ok ? '✓ ficha' : 'falta a ficha'}</small></div>`).join('') || '<p class="spnote">Ninguém abriu o link ainda.</p>';
  }
  async function preencherEquipe(cod, d, ctl, so) {
    if (so) return quemEntrou(cod, d);
    const el = document.getElementById('bdEq'); if (!el) return;
    const { eq, ab } = await listas(cod), alvo = document.getElementById('bdEq'); if (!alvo) return; convites(cod, eq, ab);
    if (eq == null && ab == null) { alvo.innerHTML = '<p class="spnote">Não deu para ver agora (sem internet?).</p>'; return; }
    const noEq = new Set((eq || []).map(x => x.uid)), resto = (ab || []).filter(x => !noEq.has(x.uid) && x.uid !== d.dono), r = papel(d, user && user.uid);
    alvo.innerHTML = equipeHtml(eq || [], d, user && user.uid, ctl)
      + (resto.length ? `<div class="mlab" style="margin:12px 0 4px;color:var(--muted);font-size:.85rem">Abriram sem se cadastrar</div>` + resto.map(x => { const adm = (d.admins || []).includes(x.uid);
        return `<div class="row" style="align-items:center;gap:8px;padding:5px 0"><span style="flex:1;color:var(--ink)">${esc(x.nome || 'Sem nome')}${x.func ? ` <small style="color:var(--muted)">· ${esc(x.func)}</small>` : ''}<br><small style="color:var(--muted)">${x.u ? esc(hora(x.u.toMillis())) : ''}${x.app ? ' · pelo app' : ''}</small></span>${x.conta && ctl && comanda(r) ? `<button class="mini${adm ? ' on' : ''}" data-adm="${esc(x.uid)}">${adm ? '✓ admin' : 'Tornar admin'}</button>` : `<small style="color:var(--muted)">${x.conta ? '' : 'sem conta'}</small>`}</div>`; }).join('') : '')
      + (ctl ? '<p class="spnote" style="margin-top:8px">Admin mexe na setlist (ordem, tom, blocos, falas, recados). Produtor mexe também nas Informações e marca admins; a pessoa pede na ficha e quem criou o evento confirma.</p>' : '');
  }
  async function mexerPapel(cod, d, t, depois) {
    const r = papel(d, user && user.uid);
    try {
      if (t.dataset.prod != null) { if (r !== 'dono') return; const ja = (d.produtores || []).includes(t.dataset.prod); await updateDoc(doc(db, 'bandas', cod), { produtores: ja ? arrayRemove(t.dataset.prod) : arrayUnion(t.dataset.prod), u: serverTimestamp() }); d.produtores = ja ? d.produtores.filter(x => x !== t.dataset.prod) : (d.produtores || []).concat(t.dataset.prod); app.toast(ja ? 'Não é mais produtor' : 'Produtor confirmado'); }
      else { if (!comanda(r)) return; const ja = (d.admins || []).includes(t.dataset.adm); await updateDoc(doc(db, 'bandas', cod), { admins: ja ? arrayRemove(t.dataset.adm) : arrayUnion(t.dataset.adm), u: serverTimestamp() }); d.admins = ja ? d.admins.filter(x => x !== t.dataset.adm) : (d.admins || []).concat(t.dataset.adm); app.toast(ja ? 'Não é mais admin' : 'Agora é admin: mexe na setlist'); }
      depois();
    } catch (x) { console.warn('Calisto banda papel', x); toastErro('Não deu agora. Tente de novo.'); }
  }

  // tira o link do ar (30 dias na lixeira). Transação: só conclui com a resposta do servidor; sem internet dá erro, em vez de ficar na fila e sair pela metade
  async function tiraLink(cod) {
    if (!user || navigator.onLine === false) throw new Error('sem internet ou sem conta');
    await runTransaction(db, async x => { x.update(doc(db, 'bandas', cod), { ativo: false, apagadoEm: serverTimestamp(), u: serverTimestamp() }); });
    const q = app.state().pls.find(x => x.banda && x.banda.cod === cod); // a sincronização pode ter trocado a playlist por uma cópia
    if (q) { q.lixo = { cod, em: Date.now(), b: q.banda }; delete q.banda; }
    enviados.set(cod, null); setsVistos.set(cod, null); infosVistas.set(cod, null); app.save();
  }
  // 01/01/2027 (Gui): sem nome, data, hora de chegada e endereço o link não sai. Pede aqui mesmo só o que falta. O link já mandado continua funcionando
  const infoLink = p => p.banda ? infoDe(p) : (app.evInfo && app.evInfo(p)) || { nome: p.name };
  function exigeInfo(p, depois, volta) {
    const F = app.faltaLink(infoLink(p)); if (!F.length) return depois();
    const C = { nome: ['Nome do evento', 'maxlength="60"'], data: ['Data', 'type="date" required min="2000-01-01" max="2099-12-31"'], cheg: ['Hora de chegada da banda', 'type="time" required'], end: ['Endereço do local', 'maxlength="140" placeholder="Rua, número, bairro"'] };
    app.modal('Antes do link', `<p style="margin:0 0 12px">A banda precisa saber o básico. ${F.length === 1 ? 'Falta só isto' : 'Falta isto'}:</p>${F.map(([k]) => `<label class="pf" style="display:block;margin-bottom:10px"><span style="color:var(--muted);font-size:.85rem">${C[k][0]}</span><span class="${k === 'data' ? 'dtx' : k === 'cheg' ? 'hrx' : ''}"><input class="f" data-min="${k}" ${C[k][1]}></span></label>`).join('')}<button class="big primary" data-a="minok">Salvar e continuar <span>›</span></button>`, e => {
      if (!e.target.closest('[data-a="minok"]')) return;
      const V = {}; for (const el of document.querySelectorAll('#mBody [data-min]')) { const k = el.dataset.min, v = k === 'data' ? (app.dataBr(el.value) ? el.value : '') : k === 'cheg' ? (el.value ? app.horDiz(el.value, '') : '') : el.value.trim(); if (!v) { el.focus(); app.toast('Falta: ' + F.find(x => x[0] === k)[1]); return; } V[k] = v; }
      const q = app.state().pls.find(x => x.id === p.id) || p;
      if (q.banda) { const I = q.banda.info = q.banda.info || {}; for (const k in V) I[k] = k === 'data' ? app.dataBr(V[k]) : V[k]; app.save(); } else app.evPoeInfo(q, V);
      app.close(); setTimeout(() => depois(), 250);
    }, null, 'Agora não');
  }
  // 31/12 (tela única do evento): cria o link se ainda não existe e abre a aba pedida. Sem conta ou com set apagado há pouco, cai na tela de sempre
  async function mandar(p, aba, falhou) {
    p = app.state().pls.find(x => x.id === p.id) || p;
    if (p.lig || p.banda || !user || (p.lixo && Date.now() - p.lixo.em < LIXO_DIAS * 864e5)) return painel(p, aba);
    if (!navigator.onLine) { falhou(); return toastErro(); }
    if (aba === 'banda' && app.evInfo(p) && app.faltaLink(infoLink(p)).length) { app.close(); return setTimeout(() => exigeInfo(p, () => mandar(p, aba, falhou)), 250); }
    abrindo(true);
    try { await criar(p); painel(p, aba); }
    catch (x) { console.warn('Calisto banda', x); falhou(); abrindo(false); toastErro('Não consegui criar o link agora. Tente de novo daqui a pouco.'); }
  }

  // ---------- painel do set (⋯ › 🎸 Modo Evento e 📋 Infos). Mesmas abas para o dono e para quem tem o set ligado ----------
  async function painel(p, aba) {
    p = app.state().pls.find(x => x.id === p.id) || p; // a sincronização troca a playlist por uma cópia nova; sempre a de agora
    if (p.lig) return ligPainel(p, aba);
    if (!user) {
      app.modal('🎸 Modo Evento', `<p class="spnote" style="font-size:1rem">Para mandar o set para a banda, entre na sua conta do Calisto (é ela que guarda o set na nuvem).</p><button class="big primary" data-a="entrar">Entrar <span>›</span></button>`,
        e => { if (e.target.closest('[data-a="entrar"]')) { app.close(); setTimeout(() => window.calistoSync && calistoSync.entrar(), 250); } }, null, 'Fechar');
      return;
    }
    if (!p.banda) {
      const lx = p.lixo && Date.now() - p.lixo.em < LIXO_DIAS * 864e5 ? p.lixo : null, dm = t => new Date(t).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
      app.modal('🎸 Modo Evento', `${lx ? `<div class="spnote" style="margin:0 0 12px;padding:10px 12px;border:1px solid var(--line);border-radius:12px">🗑️ <b>Você apagou o set desta playlist em ${dm(lx.em)}.</b> Dá para recuperar até ${dm(lx.em + LIXO_DIAS * 864e5)}, com a equipe, as fichas e o link de antes.<button class="big" data-a="recuperar" style="margin-top:8px">↩︎ Recuperar o set <span>›</span></button></div>` : ''}<p style="margin:0 0 10px">Manda <b>${esc(p.name)}</b> para a banda com um link. Os músicos abrem no celular <b>sem baixar nada</b>: setlist na ordem, tom e capo do show, cifras, blocos, falas e recados.</p>
        <p class="spnote">O que você mudar nesta playlist chega sozinho para eles. Quem entra com a conta vê também endereço, contatos e combinados, e se cadastra na equipe.</p>
        <button class="big primary" data-a="criar">Criar o set de banda <span>›</span></button>`,
        async e => { const rc = e.target.closest('[data-a="recuperar"]'); if (rc && lx) { rc.disabled = true; try { await updateDoc(doc(db, 'bandas', lx.cod), { ativo: !lx.b.parado, apagadoEm: deleteField(), u: serverTimestamp() }); p.banda = lx.b; delete p.lixo; enviados.set(lx.cod, null); app.save(); app.redraw(); app.toast('Set recuperado. O link voltou a funcionar.'); painel(p, 'banda'); } catch (x) { console.warn('Calisto banda', x); rc.disabled = false; toastErro('Não deu para recuperar agora. Tente de novo.'); } return; }
          const b = e.target.closest('[data-a="criar"]'); if (!b) return; b.disabled = true; b.firstChild.textContent = 'Criando…';
          try { await criar(p); app.toast('Set de banda criado. Preencha as Informações e mande o link.'); painel(p, 'infoEd'); }
          catch (x) { console.warn('Calisto banda', x); b.disabled = false; b.firstChild.textContent = 'Criar o set de banda '; toastErro('Não consegui criar agora. Tente de novo daqui a pouco.'); } }, null, 'Fechar');
      return;
    }
    aba = aba || 'info';
    const B = p.banda, link = linkDe(B.cod), d = { dono: user.uid, donoNome: nomeU(), admins: B.admins || [], produtores: B.prod || [] };
    if (['palco', 'central', 'ver', 'rotv'].includes(aba)) return central(p, aba);
    const tabs = abas(aba), nomeEv = app.evNome(p); // 31/12: playlist de evento = tela do evento (título, playlist em cima e ⋯)
    let corpo = '';
    if (aba === 'info') {
      const J = infoDe(p);
      const simples = app.evSimples(p); corpo = `${simples ? '' : centralBt}${app.evTopo(p, 'alto')}${nomeEv === J.nome ? '' : `<div style="font-weight:700;font-size:1.1rem;margin-bottom:4px">${esc(J.nome || p.name)}</div>`}${showGav(p.id, simples ? Object.assign({}, J, { simples: 1 }) : J) || `<div class="evc"><p class="spnote">Nada preenchido ainda. ${simples ? 'Toque em ✏️ Editar' : 'Abra a Central'} para escrever data, horário, endereço…</p></div>`}
        ${simples ? '' : rotBt}${app.evTopo(p, 'sets')}${botoesHtml(J, 'big', true)}${simples || navigator.onLine === false ? '<button class="big" data-a="editinfo" style="margin:10px 0">✏️ Editar Informações <span>›</span></button>' : ''}${simples ? '' : verBt}
        <p class="spnote">É assim que a banda vê. Endereço, ponto de encontro, contato, grupo e combinados só aparecem para quem entra com a conta.</p>`;
    } else if (aba === 'infoEd') {
      corpo = formInfo(Object.assign({ nome: p.name }, B.info || {}, app.evSimples(p) ? { simples: 1 } : {}), `Salva sozinho e chega para a banda.${p.spotify && p.spotify.url ? ' O link do Spotify desta playlist vai junto.' : ''}`)
        + `<p class="spnote"${app.vz(p) ? ' hidden' : ''}>A setlist é esta playlist: ordem, tons, blocos, falas e recados você muda aqui, como sempre.</p><button class="big primary" data-a="verinfo">✓ Pronto, ver como a banda vê <span>›</span></button>`;
    } else {
      const F = app.faltaLink(infoDe(p)).map(x => x[1]), falta = F.length > 1 ? F.slice(0, -1).join(', ') + ' e ' + F[F.length - 1] : F[0], cBt = !app.evSimples(p) ? '' : '<button class="big" data-a="ficha" style="margin-top:10px">📝 Minha ficha <span>›</span></button>'; // 01/01/2027 (Gui): no completo, o que a pessoa faz fica só na ficha dela
      corpo = `${falta ? `<p style="margin:0 0 8px">Para mandar o link, falta: <b>${falta}</b>.</p><button class="big primary" data-a="minimo">Completar agora <span>›</span></button>` : `<div style="background:var(--panel);border:1px solid var(--accent);border-radius:12px;padding:10px 12px;font-size:.85rem;overflow-wrap:anywhere;margin-bottom:8px">${esc(link)}</div>
        <div class="row"><button data-a="copiar" style="flex:1">Copiar link</button><button data-a="wa" style="flex:1;color:#25d366">Mandar no WhatsApp</button></div>`}
        <p class="spnote">${B.parado ? '⏸ Compartilhamento parado: quem tem o link vê "set encerrado".' : B.enviado ? 'Atualizado para a banda em ' + esc(hora(B.enviado)) + '.' : ''}</p>
        <div id="bdConv"></div><div class="mlab" style="margin:12px 0 4px;color:var(--muted);font-size:.85rem">${app.evSimples(p) ? 'Equipe' : 'Quem entrou no link'}</div><div id="bdEq" class="spnote">Carregando…</div>
        ${app.evSimples(p) ? '' : '<p class="spnote">Permissões e fichas: Informações › Central do evento › Equipe / Fichas.</p>'}${cBt}
        <button class="big" data-a="parar" style="margin-top:10px">${B.parado ? 'Compartilhar de novo' : 'Parar de compartilhar'} <span>›</span></button>
        <button class="big" data-a="apagar" style="color:var(--danger)">Apagar o set de banda <span>›</span></button>
        <p class="spnote">Apagar tira o link do ar para todos e apaga as anotações e a equipe.${app.vz(p) ? '' : ' A playlist continua no seu Calisto.'}</p>`;
    }
    app.modal(nomeEv || '🎸 ' + p.name, (aba === 'banda' ? voltaEq(p) : '') + tabs + corpo, async e => {
      if (app.evToque(e)) return;
      const t = e.target.closest('[data-tab],[data-a],[data-adm],[data-prod],[data-pal],[data-cv],[data-cvx],[data-pes]'); if (!t) return;
      if (t.dataset.pes) { t.disabled = true; return central(p, 'pes', false, t.dataset.pes); }
      if (t.dataset.cvx) { app.evConvPoe(p, app.evConv(p).filter(x => x.id !== t.dataset.cvx)); t.closest('.row').remove(); return app.toast('Saiu da lista'); }
      if (t.dataset.cv) { if (app.faltaLink(infoDe(p)).length) { app.close(); setTimeout(() => exigeInfo(p, () => painel(p, 'banda')), 250); return; }
        const x = app.evConv(p).find(y => y.id === t.dataset.cv); if (!x) return; window.open('https://wa.me/' + waNum(x.wa) + '?text=' + encodeURIComponent(msgLink(p, String(x.nome || '').split(' ')[0])), '_blank', 'noopener');
        app.evConvPoe(p, app.evConv(p).map(y => y.id === x.id ? Object.assign({}, y, { em: Date.now() }) : y)); t.textContent = 'De novo'; return; }
      if (aba === 'infoEd') app.save(); // o nome e a data novos já valem para o evento ao sair da edição
      if (t.dataset.tab) return painel(p, t.dataset.tab);
      if (t.dataset.a === 'ficha') { t.disabled = true; return central(p, 'ficha', false, '', 'banda'); }
      if (t.dataset.adm != null || t.dataset.prod != null) return mexerPapel(B.cod, d, t, () => { B.admins = d.admins; B.prod = d.produtores; app.save(); preencherEquipe(B.cod, d, true); });
      const a = t.dataset.a;
      if (a === 'central' || a === 'ver' || a === 'rotv') { t.disabled = true; return central(p, a); }
      if (a === 'voltaeq') { t.disabled = true; return central(p, 'banda'); }
      if (a === 'editinfo') return painel(p, 'infoEd');
      if (a === 'verinfo') return painel(p, 'info');
      if (a === 'minimo' || ((a === 'copiar' || a === 'wa') && app.faltaLink(infoDe(p)).length)) { app.close(); setTimeout(() => exigeInfo(p, () => painel(p, 'banda')), 250); return; }
      if (a === 'copiar') { try { await navigator.clipboard.writeText(link); app.toast('Link copiado'); } catch (x) { app.toast('Segure no link acima e copie'); } }
      else if (a === 'wa') {
        window.open('https://wa.me/?text=' + encodeURIComponent(msgLink(p)), '_blank', 'noopener');
      }
      else if (a === 'parar') {
        try {
          if (B.parado) { delete B.parado; enviados.set(B.cod, null); app.save(); const foi = await enviarTudo(); if (foi === false) toastErro('Ainda não voltou ao ar. O Calisto tenta de novo sozinho.'); else app.toast('Link no ar de novo'); }
          else { await updateDoc(doc(db, 'bandas', B.cod), { ativo: false, set: { nome: p.name, seq: [], tr: {}, cp: {} }, songs: {}, u: serverTimestamp() }); B.parado = true; app.save(); app.toast('Link encerrado para todos'); }
          painel(p, 'banda');
        } catch (x) { toastErro('Não deu agora. Tente de novo.'); }
      }
      else if (a === 'apagar') {
        if (!(t.dataset.arm && Date.now() - t.dataset.arm < 3000)) { t.dataset.arm = Date.now(); t.firstChild.textContent = 'Toque de novo para apagar o set '; return; }
        t.disabled = true;
        try {
          // 13/12 (lixeira): o set não some na hora. Fica desligado 30 dias e dá para recuperar no 🎸 desta playlist; depois sai de vez (limparLixo)
          await tiraLink(B.cod); app.close(); app.redraw(); app.toast(`Set apagado. Dá para recuperar por 30 dias ${nomeEv ? 'na aba Banda deste evento' : 'no 🎸 Modo Evento desta playlist'}.`);
        } catch (x) { console.warn('Calisto banda', x); t.disabled = false; toastErro('Não consegui apagar agora. Tente de novo.'); }
      }
    }, () => { deEquipe = ''; if (aba === 'infoEd') app.save(); app.redraw(); }, aba === 'infoEd' ? 'Pronto' : 'Fechar');
    if (nomeEv) app.pagina(aba === 'infoEd' ? () => { app.save(); painel(p); } : null);
    app.evCab(p);
    const body = document.getElementById('mBody');
    if (aba === 'infoEd') {
      let t = 0;
      // 31/12: um ouvinte só. Antes somava um a cada vez que a tela abria, e o texto de um show ia parar também no outro
      body.oninput = e => { const k = e.target.dataset.f; if (!k) return;
        // 06/12: a sincronização troca a playlist no meio do preenchimento; grava sempre na playlist de agora
        const P = app.state().pls.find(x => x.id === p.id) || p, Bv = P.banda || B; Bv.info = Bv.info || {}; const v = valorF(e.target); if (v === null) return; Bv.info[k] = v; if (!v.trim()) delete Bv.info[k]; if (k === 'data' && !v) app.evSemData(P); if (k === 'cheg' && !v) app.semCheg(Bv.info); clearTimeout(t); t = setTimeout(() => app.save(), 600); };
    } else if (aba === 'banda') { vigiar(B.cod).then(() => { d.admins = B.admins || []; d.produtores = B.prod || []; preencherEquipe(B.cod, d, true, !app.evSimples(p)); }); }
  }
  // 31/12: abre a Central (ou só o Rider) por cima da lista, até as 5 abas. soVer = veio da playlist: o ← volta para ela
  let centralN = 0, deEquipe = '';
  const voltaEq = p => deEquipe === p.id ? '<button class="big" data-a="voltaeq" style="margin:0 0 12px"><span>‹ Voltar para Editar equipe</span></button>' : '';
  // 02/01/2027 (Gui: "cliquei duas vezes e não foi"): o botão diz na hora que está abrindo
  const abrindo = on => document.querySelectorAll('#mBody [data-a="central"],#mBody [data-a="ver"],#mBody [data-a="rotv"]').forEach(b => { const s = b.querySelector('small'); if (!s) return; if (on && b.disabled && !s.dataset.t) { s.dataset.t = s.textContent; s.textContent = 'abrindo…'; } else if (!on && s.dataset.t) { s.textContent = s.dataset.t; delete s.dataset.t; } });
  async function central(p, aba, soVer, pes, de) { // pes: de quem é a ficha · de: a aba do evento para onde o ← volta
    const cod = p.lig || (p.banda && p.banda.cod), n = ++centralN; if (!cod || !user) return painel(p, 'info');
    const I = p.lig ? Object.assign({}, (ligD[cod] || {}).info || {}, ligPV[cod] || {}) : infoDe(p); abrindo(true); const { eq } = await listas(cod, true);
    if (n !== centralN) return;
    if (eq == null) { const b = document.querySelector('#mBody [data-a="ficha"][disabled],#mBody [data-pes][disabled],#mBody [data-a="central"][disabled],#mBody [data-a="ver"][disabled],#mBody [data-a="rotv"][disabled]'); if (b) b.disabled = false; abrindo(false); return toastErro('Não deu para abrir agora (sem internet?).'); }
    app.close(); deEquipe = ''; if (p.lig && aba === 'ficha') delete ligFi[p.lig];
    const agora = () => app.state().pls.find(x => x.id === p.id);
    abrirPalco(cod, Object.assign(palcoDoApp(cod, eq, I), { central: 1, comanda: !p.lig || comanda(papel(ligD[cod], user.uid)), aba: aba === 'ver' || aba === 'rotv' || aba === 'banda' || aba === 'ficha' || aba === 'pes' ? aba : '', simples: app.evSimples(p) || !!(p.lig && ((ligD[cod] || {}).info || {}).simples), pes: pes || '', tema: document.documentElement.dataset.tema || '' }), {
      volta: () => { const q = agora(); if (!soVer && q) setTimeout(() => pes || de === 'banda' ? painel(q, 'banda') : app.abreEv(q), 50); }, banda: () => { const q = agora(); if (q) { deEquipe = p.id; painel(q, 'banda'); } }, // 01/01/2027: aberta por Editar equipe, tem volta para lá
      tocar: () => { const q = agora(); if (q && app.vz(q)) { setTimeout(() => app.abreEv(q), 50); app.toast('Este evento ainda está sem playlist'); } else if (q) app.abrirPl(p.id); }, spotify: https(I && I.spotify), info: v => infoDaCentral(p.id, v),
      ordem: ids => { const q = agora(); return q && (!q.lig || editaSet(papel(ligD[cod], user && user.uid))) ? ordemPl(q, ids) : null; } });
  }
  // 01/01/2027 (Gui): o que se escreve na Central já é a informação do evento (um lugar só). v = só os campos que mudaram
  let icT = 0, icGrava = null; const icP = {};
  addEventListener('pagehide', () => { if (icGrava) icGrava(); }); // fechou o app logo depois de digitar: grava antes de sair
  document.addEventListener('visibilitychange', () => { if (document.hidden && icGrava) icGrava(); });
  function infoDaCentral(id, v) {
    const p = app.state().pls.find(x => x.id === id); if (!p || !v) return;
    if (p.banda) { const I = p.banda.info = p.banda.info || {}; for (const k in v) if (String(v[k] || '').trim()) I[k] = v[k]; else delete I[k]; if (v.data === '') app.evSemData(p); clearTimeout(icT); icT = setTimeout(icGrava = () => { icGrava = null; app.save(); }, 400); return; }
    const cod = p.lig; if (!cod || !comanda(papel(ligD[cod], user && user.uid))) return;
    Object.assign(icP[cod] = icP[cod] || {}, v); clearTimeout(icT); icT = setTimeout(() => gravaCentral(cod), 900);
  }
  async function gravaCentral(cod, n = 0) { // produtor: o show é de outra pessoa, então grava direto no link
    const d = ligD[cod], V = icP[cod]; if (!V || !d) return;
    if (!ligPV[cod]) { if (n < 5) icT = setTimeout(() => gravaCentral(cod, n + 1), 1500); else toastErro('Não deu para salvar as Informações agora.'); return; } // sem a parte protegida em mãos, gravar apagaria o que não veio
    delete icP[cod]; const I = Object.assign({}, d.info || {}, ligPV[cod], V);
    const pub = Object.assign(pick(I, PUB.filter(k => k !== 'spotify')), d.info && d.info.spotify ? { spotify: d.info.spotify } : {}, { trava: 1, pv: pvHash(I), por: quemSou().slice(0, 60) });
    try { await setDoc(doc(db, 'bandas', cod, 'priv', 'info'), Object.assign(pick(I, PRIV), { u: serverTimestamp() })); await updateDoc(doc(db, 'bandas', cod), { info: pub, u: serverTimestamp() }); }
    catch (x) { icP[cod] = Object.assign({}, V, icP[cod]); console.warn('Calisto banda info', x); toastErro('Não deu para salvar as Informações agora.'); }
  }
  // 02/01/2027: horário de cada set (mora no Roteiro da Central). O horário de quando o show era um set só passa para o 1º
  async function horSets(p) {
    const cod = p && p.banda && p.banda.cod; if (!cod || !user) return {};
    let R = []; const r = doc(db, 'bandas', cod, 'priv', 'prod');
    try { const s = await getDoc(r); R = ((s.exists() && s.data().show) || {}).rot || []; } catch (e) { console.warn('Calisto horário dos sets', e); return {}; }
    const b0 = (app.blTopo(p)[0] || {}).id, v = R.find(x => x.t === 'bloco' && x.bid === '_set' && x.ini), m = R.find(x => x.t === 'bloco' && x.bid === b0);
    if (b0 && v && !(m && (m.ini || m.fim || m.nota || m.quem || m.txt))) { R = R.filter(x => x !== m).map(x => x === v ? Object.assign({}, x, { bid: b0, id: 'r' + b0 }) : x); updateDoc(r, { 'show.rot': R, u: serverTimestamp() }).catch(e => console.warn('Calisto horário dos sets', e)); }
    return Object.fromEntries(R.filter(x => x.t === 'bloco' && x.ini).map(x => [x.bid, x.ini]));
  }
  // 📄 Rider na barra da playlist. Evento que ainda não tem link: cria (ninguém vê nada até mandar), igual ao botão do evento
  async function rider(p) {
    if (p.lig && !ligD[p.lig]) return ligPainel(p, 'ver');
    if (!p.lig && !p.banda) { if (!navigator.onLine) return toastErro(); try { await criar(p); } catch (x) { console.warn('Calisto banda', x); return toastErro('Não consegui abrir agora. Tente de novo daqui a pouco.'); } }
    return central(app.state().pls.find(x => x.id === p.id) || p, 'ver', true);
  }
  // dono: a setlist é a playlist dele; set ligado: a setlist que veio da nuvem
  function palcoDoApp(cod, EQ, I) {
    const p = app.state().pls.find(x => (x.banda && x.banda.cod === cod) || x.lig === cod), so = {};
    let d, seq, tr = {};
    if (p && p.banda) {
      for (const s of app.state().songs) so[s.id] = s;
      if (idsBlocos(p)) app.save(); // bloco sem id ganha um fixo: o roteiro do show se prende nele
      seq = plParaSeq(p, id => !!so[id]); for (const x of seq) if (x.s) tr[x.s] = app.pl.tr(p, x.s) || 0;
      d = { dono: user && user.uid, donoNome: quemSou() };
    } else { const L = ligD[cod] || {}; d = L; seq = (L.set && L.set.seq) || []; Object.assign(so, L.songs || {}); tr = (L.set && L.set.tr) || {}; }
    return { conv: p && p.banda ? app.evConv(p).map(x => ({ id: x.id, nome: x.nome, fn: x.fn })) : [], eu: user ? user.uid : 'visita', cad: cadDe(user), nuvem: user ? nuvemPalco(FS, db, cod, user.uid, { nome: quemSou(), wa: perfil().wa, func: perfil().func }) : null, equipe: equipePalco(EQ, d || {}), pl: String((p && p.banda ? !app.vz(p) && p.name : ((ligD[cod] || {}).set || {}).nome) || ''), set: setPalco(seq, so, tr), info: Object.assign({}, I || {}, { nome: (I && I.nome) || (p && p.name) || '', data: (I && I.data) || '' }), iso: (q => q ? app.isoDe(q.t) : '')(quandoDe(I && I.data)), hora: { le: app.horLe, diz: app.horDiz, crono: app.crono } };
  }
  const abas = aba => `<div class="row" role="tablist" style="margin-bottom:12px">${[['info', 'Informações'], ['banda', 'Banda']].map(([k, n]) => `<button class="${aba.startsWith(k) ? 'on' : ''}" data-tab="${k}" style="flex:1">${n}</button>`).join('')}</div>`;

  // anotações e recados da banda também aparecem no palco de quem criou o set e de quem tem o set ligado
  const codDe = plId => { const p = plId && app.state().pls.find(x => x.id === plId); return !p ? '' : p.lig ? (p.ligFim ? '' : p.lig) : p.banda && p.banda.cod && !p.banda.parado ? p.banda.cod : ''; };
  const papelDe = plId => { const p = plId && app.state().pls.find(x => x.id === plId); if (!p) return 'musico'; if (p.banda) return 'dono'; return papel(ligD[p.lig], user && user.uid); };
  const notas = notasDe({ db, uid: () => user && user.uid, nome: quemSou, codDe, chefe: cod => { const p = app.state().pls.find(x => x.banda && x.banda.cod === cod); return !!p || editaSet(papel(ligD[cod], user && user.uid)); }, padrao: plId => editaSet(papelDe(plId)) ? 'band' : 'me' });

  // ---------- set ligado (p.lig = código). Acompanha a nuvem: músicas, ordem, blocos, falas, recados, tom e capo do show, Informações ----------
  // 02/01/2027 (Gui): no alto da tela do evento, o aviso de quem ainda não completou a ficha
  const ligFi = {}, faltaBt = '<button class="big" data-a="ficha" style="margin-bottom:10px;border-color:var(--accent)"><span>📝 <b>Falta a sua ficha</b><br><small style="opacity:.75">preencha uma vez e vale para os próximos shows</small></span><span>›</span></button>';
  async function vejaFicha(cod) { try { const s = await getDoc(doc(db, 'bandas', cod, 'equipe', user.uid)); ligFi[cod] = temFicha(s.exists() ? s.data() : null) ? 1 : 0; const el = document.getElementById('bdFal'); if (el) el.innerHTML = ligFi[cod] ? '' : faltaBt; } catch (e) { console.warn('Calisto banda ficha', e); } }
  const ligV = {}, ligD = {}, ligPV = {}, ligPVs = {}, ligAbriu = {}, ligCad = {};
  function ligar() {
    if (!user) return;
    const meuS = app.state().pls.find(p => p.banda && pedeAbrir(p.banda.cod)); if (meuS) { por('calisto.abrir', null); setTimeout(() => { const q = app.state().pls.find(p => p.id === meuS.id); if (q) app.irEv(q); }, 500); } // o dono abriu o próprio link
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
      if (!p.ligFim) { p.ligFim = d && !d.apagadoEm ? 'parado' : 'apagado'; delete p.ligH; app.save(); app.redraw(); app.toast(`O set "${p.name}" ${d && !d.apagadoEm ? 'parou de ser compartilhado' : 'foi apagado'}. A playlist fica como cópia.`, true); }
      return;
    }
    ligD[cod] = d; setNovo(cod, setPalco((d.set || {}).seq, d.songs, (d.set || {}).tr), (d.set || {}).nome); if (ligPV[cod]) infoNova(cod, Object.assign({}, d.info || {}, ligPV[cod]));
    if (pedeAbrir(cod)) { por('calisto.abrir', null); ligCad[cod] = 1; setTimeout(() => chegou(cod), 500); }
    if (!ligPVs[cod] && d.info && d.info.trava) ligPVs[cod] = onSnapshot(doc(db, 'bandas', cod, 'priv', 'info'), s => { ligPV[cod] = s.exists() ? pick(s.data(), PRIV) : {}; if (ligD[cod]) infoNova(cod, Object.assign({}, ligD[cod].info || {}, ligPV[cod])); }, () => { ligPV[cod] = {}; });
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
    p.ligH = h; app.save(); app.redraw();
    if (!primeira) app.toast(`${d.set.por || d.donoNome || 'A banda'} mudou o set "${p.name}"`);
    if (!ligCad[cod]) { ligCad[cod] = 1; boasVindas(p, cod, primeira); }
  }
  // 01/01/2027 (Gui): veio do link. Abre o show aqui; no completo, quem ainda não tem ficha cai direto nela
  const pedeAbrir = cod => { const a = ler('calisto.abrir', null); return !!a && a.cod === cod && Date.now() - a.em < 6e5; };
  const entraEq = async cod => { const s = await getDoc(doc(db, 'bandas', cod, 'equipe', user.uid)); if (!s.exists()) await gravarEquipe(db, cod, user.uid, Object.assign({}, perfil(), { nome: quemSou() })); return s.exists() ? s.data() : { nova: 1 }; };
  async function chegou(cod) {
    const p = app.state().pls.find(x => x.lig === cod), d = ligD[cod]; if (!p || !d || !user) return;
    por('calisto.chegou', Date.now()); // quem acabou de chegar por um link responde a ficha primeiro; o "Sobre você" fica para outro dia
    let x = null; try { x = await entraEq(cod); } catch (e) { console.warn('Calisto banda equipe', e); }
    const q = app.state().pls.find(y => y.lig === cod); if (!q) return;
    app.irEv(q); if (x && x.nova) central(q, 'ficha'); // a ficha abre sozinha só na 1ª entrada
  }
  // 1ª vez do show no app: entra na equipe. A ficha é a da tela do evento (aviso no alto), no simples e no completo
  const boasVindas = (p, cod) => { entraEq(cod).catch(e => console.warn('Calisto banda equipe', e)); };
  // admin e produtor no app: o que mexem na playlist ligada vai para a banda (mesma tela, mesmo jeito do dono)
  let ligT = 0, ligFalhas = 0;
  function ligEnviar(ms) {
    clearTimeout(ligT); ligT = setTimeout(async () => {
      let falhou = false;
      for (const p of app.state().pls) {
        const d = p.lig && !p.ligFim && ligD[p.lig]; if (!d || !editaSet(papel(d, user && user.uid))) continue;
        const set = setDaPl(p, d, quemSou()); if (mesmoSet(set, d.set)) continue;
        try { await updateDoc(doc(db, 'bandas', p.lig), { set, u: serverTimestamp() }); }
        catch (x) { console.warn('Calisto banda admin', x); if (semVolta(x)) toastErro('Não deu para mandar a mudança do set. Confira se você ainda pode editar.'); else { if (!ligFalhas) toastErro('A mudança do set ainda não chegou à banda. O Calisto tenta de novo sozinho.'); falhou = true; } }
      }
      if (falhou) ligEnviar(espera(ligFalhas++)); else ligFalhas = 0;
    }, ms || 1500);
  }
  function ligPainel(p, aba) {
    const d = ligD[p.lig];
    if (!user) { app.modal(p.name, `<p class="spnote" style="font-size:1rem">Para este show acompanhar a banda, entre na sua conta do Calisto.</p><button class="big primary" data-a="entrar">Entrar <span>›</span></button>`, e => { if (e.target.closest('[data-a="entrar"]')) { app.close(); setTimeout(() => window.calistoSync && calistoSync.entrar(), 250); } }, null, 'Fechar'); return; }
    if (p.ligFim || !d) {
      app.modal(p.name, `${app.evTopo(p)}<p class="spnote" style="font-size:1rem">${p.ligFim ? 'Quem criou este set ' + (p.ligFim === 'apagado' ? 'apagou o link' : 'parou de compartilhar') + '. A playlist fica no seu Calisto como cópia.' : 'Buscando o set da banda…'}</p>${p.ligFim ? '<button class="big" data-a="solta">Deixar só como cópia <span>›</span></button>' : ''}`,
        e => { if (app.evToque(e)) return; if (e.target.closest('[data-a="solta"]')) soltar(p, true); }, null, 'Fechar'); app.pagina();
      return;
    }
    aba = aba || 'info'; if (['palco', 'central', 'ver', 'rotv'].includes(aba)) return central(p, aba);
    const r = papel(d, user.uid), I = Object.assign({}, d.info || {}, ligPV[p.lig] || {}), simples = app.evSimples(p) || !!I.simples;
    let corpo;
    if (aba === 'info') {
      corpo = `<div id="bdFal">${ligFi[p.lig] === 0 ? faltaBt : ''}</div>${simples ? '' : comanda(r) ? centralBt : centralMu}${app.evTopo(p, 'alto')}<p class="spnote" style="margin-top:0">Set de ${esc(d.donoNome || 'banda')}${r !== 'musico' ? ' · você é ' + esc(NOME_PAPEL[r].toLowerCase()) : ''} · o que mudar chega sozinho.</p>
        ${showGav(p.id, simples ? Object.assign({}, I, { simples: 1 }) : I) || '<div class="evc"><p class="spnote">Sem informações do show ainda.</p></div>'}${simples ? '' : rotBt}${app.evTopo(p, 'sets')}${botoesHtml(I, 'big', editaSet(r))}
        ${comanda(r) && simples ? '<button class="big primary" data-a="editinfo" style="margin-top:10px">✏️ Editar Informações <span>›</span></button>' : ''}
        ${simples ? '' : editaSet(r) ? verBt : verMu}
        <p class="spnote" style="margin-top:10px">${editaSet(r) ? 'Você mexe na setlist direto nesta playlist: arraste pela ⠿, + Bloco para bloco, fala ou recado, tom no palco. Chega para toda a banda.' : p.items.length ? '🔒 A ordem é de quem criou o evento. Para deixar um recado, abra a playlist: + Bloco › Recado, ou + Anotação no ⋯ da música.' : ''}</p>`;
    } else if (aba === 'infoEd') {
      corpo = formInfo(simples ? Object.assign({}, I, { simples: 1 }) : I, 'Salva sozinho e chega para a banda e para quem criou o set.') + '<button class="big primary" data-a="verinfo">✓ Pronto <span>›</span></button>';
    } else {
      corpo = `<div id="bdEq" class="spnote">Carregando…</div>${simples ? '<button class="big" data-a="ficha" style="margin-top:10px">📝 Minha ficha <span>›</span></button>' : ''}
        <button class="big" data-a="sair" style="margin-top:6px;color:var(--danger)">Sair do show <span>›</span></button><p class="spnote">Sair tira o show do seu Calisto. Você escolhe se as músicas ficam na sua biblioteca.</p>`;
    }
    let infoNovo = aba === 'infoEd' ? Object.assign({}, I) : null, tI = 0;
    const gravar = async () => {
      if (!infoNovo) return;
      const pub = Object.assign(pick(infoNovo, PUB.filter(k => k !== 'spotify')), d.info && d.info.spotify ? { spotify: d.info.spotify } : {}, { trava: 1, pv: pvHash(infoNovo), por: quemSou().slice(0, 60) });
      try { await setDoc(doc(db, 'bandas', p.lig, 'priv', 'info'), Object.assign(pick(infoNovo, PRIV), { u: serverTimestamp() })); await updateDoc(doc(db, 'bandas', p.lig), { info: pub, u: serverTimestamp() }); }
      catch (x) { console.warn('Calisto banda info', x); toastErro('Não deu para salvar as Informações agora.'); }
    };
    app.modal(p.name, (aba === 'banda' ? voltaEq(p) : '') + abas(aba) + corpo, async e => {
      if (app.evToque(e)) return;
      const t = e.target.closest('[data-tab],[data-a],[data-adm],[data-prod],[data-pal],[data-pes]'); if (!t) return;
      if (t.dataset.pes) { t.disabled = true; return central(p, 'pes', false, t.dataset.pes); }
      if (t.dataset.tab) { if (infoNovo) { clearTimeout(tI); await gravar(); } return ligPainel(p, t.dataset.tab); }
      if (t.dataset.adm != null || t.dataset.prod != null) return mexerPapel(p.lig, d, t, () => preencherEquipe(p.lig, d, true));
      const a = t.dataset.a;
      if (a === 'central' || a === 'ver' || a === 'rotv') { t.disabled = true; return central(p, a); }
      if (a === 'voltaeq') { t.disabled = true; return central(p, 'banda'); }
      if (a === 'editinfo') return ligPainel(p, 'infoEd');
      if (a === 'verinfo') { clearTimeout(tI); await gravar(); return ligPainel(p, 'info'); }
      if (a === 'ficha') { t.disabled = true; return central(p, 'ficha', false, '', aba); }
      if (a === 'sair') return sairDoShow(p);
    }, () => { deEquipe = ''; if (infoNovo) { clearTimeout(tI); gravar(); } }, 'Pronto');
    app.pagina(aba === 'infoEd' ? async () => { clearTimeout(tI); await gravar(); ligPainel(p, 'info'); } : null);
    if (aba === 'info') vejaFicha(p.lig);
    const body = document.getElementById('mBody');
    if (aba === 'infoEd') body.oninput = e => { const k = e.target.dataset.f; if (!k) return; const v = valorF(e.target); if (v === null) return; infoNovo[k] = v; if (k === 'cheg' && !v) app.semCheg(infoNovo); clearTimeout(tI); tI = setTimeout(gravar, 900); };
    if (aba === 'banda') preencherEquipe(p.lig, d, simples && comanda(r), !simples && comanda(r));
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

  // ---------- aba Eventos: data do show. 31/12 (Gui): nada é arquivado sozinho, só quando a pessoa escolhe ----------
  const quando = p => quandoDe(p.banda ? (p.banda.info || {}).data : p.ligData);
  window.calistoBanda = { horSets, painel, mandar, tiraLink, repLe, repNasce, logado: () => !!user, infos: p => p.lig ? (ligD[p.lig] ? Object.assign({}, ligD[p.lig].info || {}, ligPV[p.lig] || {}) : null) : p.banda ? infoDe(p) : null, rider, pecas: { central: centralBt, ver: verBt, rot: rotBt, show: (k, I) => showGav(k, I) || '<div class="evc"><p class="spnote">Nada preenchido ainda.</p></div>', pronta: () => !!user && navigator.onLine !== false, info: infoHtml, form: formInfo, botoes: (I, c) => botoesHtml(I, c, true), abas }, changed: () => { if (user) { agendar(); ligar(); ligEnviar(); } }, notas: notas.lista, podeNota: plId => !!(user && codDe(plId)), novaNota: notas.nova, apagarNota: notas.apagar,
    edita: p => !!(user && p && p.lig && !p.ligFim && ligD[p.lig] && editaSet(papel(ligD[p.lig], user.uid))), quando };
  app.redraw(); // as datas da aba Eventos aparecem agora que o módulo está no app
}
