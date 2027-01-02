// Calisto · núcleo do Modo Banda (palco-nucleo.js) · 11/12/2026 (Etapa 2 da migração)
// A lógica pura do Modo Banda: fichas → input list, retornos, energia, backline, roteiro, mapa de palco e rider (HTML e PDF).
// Sem Firebase e sem tela do app. O protótipo e o Calisto carregam ESTE MESMO arquivo: o que foi aprovado no protótipo é o que vai para o app.
// Os dados vêm de fora e são lidos na hora (o app troca o estado a cada mudança na nuvem):
//   PalcoNucleo.usar({ S: () => estado, EQUIPE: () => equipe, SET: () => playlist })
//   estado  = { show, fichas, valores, mapa, mapaOculto, mapaExtra, marcaNome, marcaCont, logo, prodOk, prodCache, wa, ver, eu, ... }
//   equipe  = [{ id, nome, papel: 'dono' | 'musico' | 'tecnico' }]
//   playlist = [{ t: 'bloco', id, n } | { t: 'mus', n, a, tom, d } | { t: 'fala', ... }]
// Regra: nada de nomes, telefones ou cifras aqui (o repositório do site é público). Os exemplos ficam só no protótipo.
(function (G) {
var _S = () => ({}), _E = () => [], _L = () => [];
const S_ = () => _S(), EQ_ = () => _E(), SET_ = () => _L();

const esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const linhas=t=>String(t||'').split('\n').map(x=>x.trim()).filter(Boolean);
const P=id=>EQ_().find(x=>x.id===id)||{nome:'?'};
const primeiro=id=>P(id).nome.split(' ')[0];
const ROT_TIPO={marco:'⏱️',bloco:'🎵',pausa:'☕',mom:'🎉'};
const ROT_SUG=[['marco','Chegada da banda'],['marco','Passagem de som'],['pausa','Pausa'],['mom','Celebrante'],['mom','Discurso'],['mom','Sorteio']];
const ROT_QUEM=['Banda','DJ / som ambiente','Cerimonial','Produção','Contratante'];
const MIC3=['Levo o meu','Não tenho','Prefiro usar o da casa'];
const vozQ=[{k:'mic',l:'Microfone',t:'one',o:MIC3,def:'Prefiro usar o da casa'},
  {k:'tipo',l:'Seu microfone é',t:'one',o:['Com fio','Sem fio'],def:'Com fio',if:a=>a.mic==='Levo o meu'},
  {k:'modelo',l:'Marca e modelo (se souber)',t:'txt',ph:'Ex.: Shure SM58',if:a=>a.mic==='Levo o meu'},
  {k:'pedal',l:'Pedal de voz',t:'one',o:['Não uso','Uso (eu levo)'],def:'Não uso'}];
const GT_SAI=['Pedaleira com saída XLR','Pedaleira, preciso de DI','Amp com saída de linha XLR','Amp com saída de linha P10','Amp microfonado'];
const GT_LIN=GT_SAI.slice(0,2),GT_ASAI=GT_SAI.slice(2);
const ampSim=a=>a.amp==='Levo o meu'||a.amp==='Uso o da casa'; // 11/12 (v5.21): amp do músico ou da casa
const gtLig=a=>{const amp=ampSim(a);return {usaAmp:amp,s:amp?(a.asai||[]):(a.sai||[]).filter(x=>GT_LIN.includes(x)),pedal:!amp&&(a.sai||[]).some(x=>/Pedaleira/.test(x))}};
const BX_ASAI=['Saída de linha XLR','Saída de linha P10','Microfonado'];
const BX_LIN=['Pedal/pré com saída XLR','Preciso de DI'];
const OBS_PH='Ex.: vou de carona · preciso sair às 23h · posso levar um acompanhante? · chego direto do outro show'; // 11/12 (v5.20): recado para a produção, não vai para o rider
const CORDAS=['Violino','Viola','Cello','Baixo acústico','Outro'];
const CORDA_CAP=['Captador com saída P10 (preciso de DI)','Captador ou pré com saída XLR','Microfone de clipe (eu levo)','Sem captação (microfonar)'];
const temCajon=a=>(a.pc||[]).includes('Cajón');
const percOutras=a=>(a.pc||[]).some(x=>x!=='Cajón')||!!String(a.outros||'').trim();
const cajMic=a=>temCajon(a)&&a.cajcap!=='Sim, tem captação';
const percDec=id=>((S_().show.percDec||{})[id])||(S_().show.percMic===false?'sem':'sug');
function percPlano(id,a){const sug=(cajMic(a)?1:0)+(percOutras(a)?(a.n!=null?+a.n:1):0),dc=percDec(id),usar=dc==='sem'?0:dc==='n'?Math.max(0,+((S_().show.percN||{})[id])||0):sug,caj=cajMic(a)&&usar>0;return {sug,usar,caj,k:usar-(caj?1:0)}}
const OBI_PH={'Percussão':'Ex.: congas lado a lado, dá para 1 mic entre as duas; o pandeiro divide o mic com o shaker','Bateria':'Ex.: o bumbo tem furo na pele, dá para microfonar por dentro','Voz':'Ex.: canto com o microfone na mão','Backing vocal':'Ex.: só faço backing em 3 músicas','Guitarra':'Ex.: a pedaleira já sai com o volume da mixagem','Baixo':'Ex.: prefiro o som da linha do amp','Teclado':'Ex.: o teclado 2 só toca em 2 músicas'};
const INST={
  'Voz':{q:vozQ},
  'Backing vocal':{q:vozQ},
  'Guitarra':{q:[{k:'amp',l:'Vai usar amplificador?',t:'one',o:['Não uso','Levo o meu','Uso o da casa'],def:'Não uso'},
    {k:'asai',l:'Como o amp chega na mesa?',sm:'pode marcar mais de um: o técnico escolhe',t:'many',o:GT_ASAI,if:a=>ampSim(a)},
    {k:'sai',l:'Como a guitarra chega na mesa?',sm:'pode marcar mais de um: o técnico escolhe',t:'many',o:GT_LIN,if:a=>!ampSim(a)},
    {k:'st',l:'Mono ou estéreo?',t:'one',o:['Mono','Estéreo (2 canais)'],def:'Mono'}]},
  'Violão':{q:[{k:'sai',l:'Como o violão chega na mesa?',t:'one',o:['Preciso de DI','Levo pré/DI com XLR','Microfonado'],def:'Preciso de DI'}]},
  'Baixo':{q:[{t:'note',prod:1,l:()=>S_().show.sub?'O P.A. deste show tem subwoofer: o baixo em linha soa cheio.':sisComo(sisDe('sub'))==='sem'?'O P.A. deste show não tem subwoofer. Se você tem amp, vale levar.':''},
    {k:'amp',l:'Vai usar amplificador?',t:'one',o:['Não uso','Levo o meu','Uso o da casa'],def:'Não uso'},
    {k:'asai',l:'Como o amp chega na mesa?',t:'one',o:BX_ASAI,def:'Saída de linha XLR',if:a=>ampSim(a)},
    {k:'lin',l:'Como o baixo chega na mesa?',t:'one',o:BX_LIN,def:'Preciso de DI',if:a=>!ampSim(a)}]},
  'Teclado':{q:[{k:'n',l:'Quantos teclados?',t:'num',def:1,min:1,max:3},{k:'st',l:'Saídas de cada teclado',t:'one',o:['Mono (1 canal)','Estéreo (2 canais)'],def:'Estéreo (2 canais)'},{k:'sai',l:'Ligação',t:'one',o:['Preciso de DI','Levo DI/interface com XLR'],def:'Preciso de DI'},
    {t:'note',l:'O suporte do teclado é com você e já entra no seu checklist.'}]},
  'Bateria':{q:[
    {k:'kit',l:'Tamanho do seu kit neste show',t:'one',o:['Reduzido','Completo'],def:'Completo',if:()=>S_().show.batLocal!=='tem'},
    {k:'kobs',l:'Sobre o seu kit',t:'area',ph:'O que você leva, medidas, peças a mais, se precisa de tapete… o que quiser contar.',if:()=>S_().show.batLocal!=='tem'},
    {k:'mod',l:'Módulo ou bateria eletrônica',t:'one',o:['Não uso','Uso'],def:'Não uso'},
    {k:'modelo',l:'Modelo do módulo',t:'txt',ph:'Ex.: Roland SPD-SX',if:a=>a.mod==='Uso'},
    {k:'msai',l:'Saídas do módulo',t:'one',o:['Mono (1)','Estéreo (2)'],def:'Estéreo (2)',if:a=>a.mod==='Uso'},
    {k:'nm',l:'Quantos microfones você sugere para a bateria?',sm:'a produção decide',t:'num',def:2,min:0,max:10},
    {t:'note',l:'Se o módulo também solta o VS ou o click, marque Playback / VS lá em cima e escolha "Módulo de bateria".',if:a=>a.mod==='Uso'}]},
  'Percussão':{q:[{k:'pc',l:'Peças',t:'many',o:['Cajón','Congas','Pandeiro','Timbal','Pequenas (shaker, ganzá)']},
    {k:'cajcap',l:'Seu cajón já tem captação?',t:'one',o:['Não, precisa microfonar','Sim, tem captação'],def:'Não, precisa microfonar',if:temCajon},
    {k:'cajch',l:'Quantos canais o cajón usa?',t:'one',o:['1 canal','2 canais'],def:'1 canal',if:a=>temCajon(a)&&a.cajcap==='Sim, tem captação'},
    {t:'note',l:'Cajón microfonado leva 1 microfone na boca.',if:a=>temCajon(a)&&a.cajcap!=='Sim, tem captação'},
    {k:'outros',l:'Outras peças',sm:'uma por linha',t:'area',ph:'Ex.:\nalfaia\ntriângulo'},
    {k:'n',l:a=>temCajon(a)?'Quantos microfones você sugere para as outras peças?':'Quantos microfones você sugere para o seu kit?',sm:a=>cajMic(a)?'o do cajón já conta':temCajon(a)?'o cajón vai pela captação':'',t:'num',def:1,min:0,max:8,if:percOutras},
    {k:'cabo',l:'Alguma peça vai para a mesa por cabo?',sm:'pad, sampler, captação',t:'one',o:['Não','Sim'],def:'Não'},
    {k:'cabod',l:'Qual peça e que saída?',t:'txt',ph:'Ex.: SPD-SX, saída estéreo P10',if:a=>a.cabo==='Sim'},
    {k:'cabon',l:'Quantos canais ela usa?',t:'num',def:1,min:1,max:4,if:a=>a.cabo==='Sim'},
    {t:'note',l:'É uma sugestão: o técnico decide pelo seu kit e, se precisar, chama você no WhatsApp para combinar.'}]},
  'Cordas':{lab:'Cordas (violino, cello, baixo acústico)',q:[{k:'inst',l:'Qual instrumento?',t:'one',o:CORDAS,def:'Violino'},{k:'instx',l:'Qual?',t:'txt',ph:'Ex.: rabeca',if:a=>a.inst==='Outro'},
    {k:'cap',l:'Captação',t:'one',o:CORDA_CAP,def:CORDA_CAP[0]}]},
  'Sopro':{q:[{k:'inst',l:'Qual instrumento?',t:'txt',ph:'Ex.: sax alto, trompete, flauta'},{k:'capt',l:'Captação',t:'one',o:['Não tenho','Levo o meu (clipe ou microfone)'],def:'Não tenho'},{k:'ped',l:'Pedestal',t:'one',o:['Preciso que tenha','Não preciso / levo o meu'],def:'Preciso que tenha'}]},
  'Playback / VS':{q:[{k:'fonte',l:'De onde sai o playback?',t:'one',o:['Computador','Celular','Módulo de bateria','Outro'],def:'Computador'},{k:'modelo',l:'Modelo do equipamento',t:'txt',ph:'Ex.: MacBook + Ableton, SPD-SX'},{k:'st',l:'Saídas',t:'one',o:['Estéreo (2)','Estéreo + click (3)','Mono (1)'],def:'Estéreo (2)'},{k:'sai',l:'Ligação',t:'one',o:['Preciso de DI','Levo interface com XLR'],def:'Preciso de DI'}]},
  'Técnico de som':{q:[]},
  'Produtor':{q:[]}
};
const FUNCS=Object.keys(INST);
const fnLab=fn=>INST[fn].lab||fn;
const TOCA=FUNCS.filter(x=>x!=='Técnico de som'&&x!=='Produtor');
const CAMS=['Sem restrições','Vegetariano','Vegano','Sem lactose','Sem glúten','Alergia'];
const TEC_SUG=['Testador de tomada','Fita crepe e caneta (etiquetar canais)','Lanterna','Cabos XLR e P10 reserva','Adaptadores (P2, RCA, P10)','Pilhas AA e bateria 9V','iPad e roteador carregados','Fone de monitoração','Cena da mesa salva (backup)','Kit de ferramentas'];
const EV_SUG=[['Microfone de participação',1,'SM58 sem fio'],['Som ambiente',2,'Linha (P2 → 2×P10)'],['Outro',0,'']]; // 11/12 (v5.5): 3 opções; "Outro" abre um item em branco para dar nome
const BATMIC=[['min','Mínima','1 mic: só o bumbo'],['bas','Básica','2 mics: bumbo + caixa ou bumbo + over'],['comp','Completa','pelo kit do baterista: para gravação ou espaço grande'],['sem','Sem microfone','']];
const RETOP=[['inear','In-ear'],['caixa','Caixa no chão'],['nao','Sem retorno']];
const RETN={inear:'In-ear',caixa:'Caixa no chão',nao:'Sem retorno'};
const AMB={interno:'Interno',coberto:'Externo coberto',aberto:'Externo descoberto'};
const ACESSO={terreo:'Térreo ou rampa',elevador:'Elevador',escada:'Só escada'};
const CRED_CAMPOS=['Nome completo','RG','CPF','Data de nascimento','E-mail','Telefone'];
const MESAS=[[/01v\s*96|01v96/i,16,8],[/01v/i,16,6],[/mr18|xr18/i,16,6],[/x32\s*compact|x32c/i,16,8],[/x32|m32/i,32,16],[/ui24/i,20,10],[/qu-?16/i,16,10]];
// contato da marca: e-mail, site e Instagram. Texto antigo (ou mudado no app antigo) é separado na leitura
const igDe=v=>{const t=String(v||'').trim().replace(/^(https?:\/\/)?(www\.)?instagram\.com\//i,'').replace(/[/?].*$/,'').replace(/^@+/,'');return t?'@'+t:''};
function marcaDet(){const S=S_(),d=S.marcaC,ct=String(S.marcaCont||'');if(d&&marcaJunta(d)===ct)return d;const o={m:'',s:'',i:''};ct.split(/\s*[·|,;]\s*|\s+/).filter(Boolean).forEach(x=>{const k=/^@|instagram\.com/i.test(x)?'i':/@/.test(x)?'m':'s';o[k]=o[k]?o[k]+' '+x:x});return o}
const marcaJunta=d=>[String(d.m||'').trim(),String(d.s||'').trim(),igDe(d.i)].filter(Boolean).join(' · ');
function marcaPoe(k,v){const S=S_(),d=Object.assign({},marcaDet(),{[k]:v});S.marcaC=d;S.marcaCont=marcaJunta(d)}
const marcaTxt=()=>marcaJunta(marcaDet());
const verChave=()=>{const t=JSON.stringify([S_().show,S_().fichas,S_().mapa,S_().mapaOculto,S_().mapaExtra,S_().marcaNome,S_().marcaCont,S_().prodOk,S_().wa,String(S_().logo||'').length]);let h=0;for(let i=0;i<t.length;i++)h=(h*31+t.charCodeAt(i))|0;return h};
const fichaDe=id=>S_().fichas[id]||(S_().fichas[id]={fs:[],r:{},tom:0,levo:'',cam:[],camx:'',obs:'',fone:'Tenho',tec:[],ok:false});
const okF=id=>S_().fichas[id]&&S_().fichas[id].ok?S_().fichas[id]:null;
const DONO=()=>EQ_().find(p=>p.papel==='dono')||EQ_()[0];
const tecAprov=id=>(S_().tecOk||{})[id]==='ok'; // 11/12 (v5.21): técnico também é aprovado pelo dono (ou dado direto)
// 12/12 (teste falado): o pedido chega quando a pessoa escolhe a função no cadastro do link, não só depois da ficha inteira
const quer=(id,f)=>(okF(id)?.fs||[]).includes(f)||(P(id).funcs||[]).includes(f);
const tecPed=()=>EQ_().filter(p=>p.papel!=='dono'&&quer(p.id,'Técnico de som')&&!(S_().tecOk||{})[p.id]);
const prodSt=id=>P(id).papel==='dono'?'dono':S_().prodOk[id]||'pend'; // pend · ok · nao
const prodAprov=id=>P(id).papel==='dono'||(S_().prodOk[id]==='ok'&&(quer(id,'Produtor')||!!(S_().prodDado||{})[id])); // 11/12 (v5.13): o dono também pode dar produtor direto, pela tabela da Equipe
const prodCache=id=>P(id).papel==='dono'||(prodAprov(id)&&!!(S_().prodCache||{})[id]); // 11/12 (v5.10): cachês só se o dono liberou na aprovação
// 11/12 (v5.11): admin é dado pelo dono ou por um produtor aprovado (ninguém pede). Mexe na setlist no Calisto
const adminDe=id=>P(id).papel!=='dono'&&!!(S_().admins||{})[id];
// função que vale para as permissões: a mais alta que a pessoa tem agora
const funcDe=id=>{const p=P(id);return p.papel==='dono'?'dono':prodAprov(id)?'produtor':adminDe(id)?'admin':p.papel==='tecnico'?'tecnico':'musico'};
const FUNC_NOME={dono:'Dono do evento',produtor:'Produtor',admin:'Admin',tecnico:'Técnico de som',musico:'Músico'};
// "Suas permissões": a lista que a pessoa vê no botão ?. Muda sozinha quando a função muda
function permsDe(id){const fn=funcDe(id),L=[];
  const base=['Ver o show: horários, endereço, roteiro, setlist e as informações técnicas','Preencher e mudar a própria ficha','Ver o próprio cachê (só você vê o seu)','Mandar recados para a banda, para a produção e para cada pessoa','No Calisto: tocar o set, anotar só para você e guardar as músicas'];
  if(fn==='tecnico')L.push(...base,'Receber os recados para a produção e o técnico','Ver a input list, o mapa de palco e o rider completo');
  else L.push(...base);
  if(fn==='admin'||fn==='produtor')L.push('Mexer na setlist no Calisto: ordem, tom, blocos, falas e recados');
  if(fn==='produtor'){L.push('Editar a Central do evento: evento e local, roteiro, sistema de som, backline, retornos, microfonação e canais, mapa de palco, canais extra, camarim, checklist e credenciamento','Fixar recados no Início','Gerar e mandar o rider','Dar ou tirar admin');
    if(prodCache(id))L.push('Ver e mudar os cachês e o transporte de cada músico')}
  return {fn,nome:FUNC_NOME[fn],itens:L}}
const prodPed=()=>EQ_().filter(p=>p.papel!=='dono'&&quer(p.id,'Produtor')&&!S_().prodOk[p.id]);
const toca=f=>(f.fs||[]).some(x=>TOCA.includes(x));
const waDe=id=>id===S_().eu&&S_().meuWa!=null?S_().meuWa:String(P(id).wa||'').replace(/\D/g,'')?P(id).wa:S_().wa[id]||P(id).wa; // 01/01/2027 (Gui): o número do cadastro da pessoa vale mais que o digitado aqui antes
// 11/12 (teste real): o próprio número fica na ficha da pessoa (equipe/<uid>.wa); S.wa = retoque da produção
const dig=w=>String(w||'').replace(/\D/g,'');
const foneFmt=w=>{const d=dig(w);return d.length===11?`(${d.slice(0,2)}) ${d.slice(2,7)}-${d.slice(7)}`:d.length===10?`(${d.slice(0,2)}) ${d.slice(2,6)}-${d.slice(6)}`:w};
const quemNome=q=>q==='casa'?'Disponível na casa':q?'Produção · '+primeiro(q):'a definir';
const quemRider=q=>q==='casa'?'Disponível na casa':q?'Produção':'A definir';
// 01/01/2027 (Gui): "Não vai ter" retorno vale para todos sem apagar a escolha de cada um (dá para voltar atrás). Caixa ou Fone para todos vale também para quem entrar depois
const retDe=id=>{const sh=S_().show,m=sh.retM;return m==='nada'?'nao':(sh.ret||{})[id]||(m==='caixa'||m==='inear'?m:'')};
const regDe=id=>!!(S_().show.reg||{})[id]; // 11/12 (v5.6): mic de regência (talkback), ouvido só pelos in-ears
const regentes=()=>musicos().filter(p=>regDe(p.id));
const musicos=()=>EQ_().filter(p=>p.papel!=='tecnico');
const temBaterista=()=>EQ_().some(p=>(fichaDe(p.id).fs||[]).includes('Bateria'));
const money=v=>{const n=parseFloat(String(v||'').replace(/[^\d,.]/g,'').replace(/\.(?=\d{3})/g,'').replace(',','.'));return isNaN(n)?null:n};
const brl=n=>'R$ '+n.toLocaleString('pt-BR',{minimumFractionDigits:n%1?2:0});
const plural=(n,s,p)=>n+' '+(n===1?s:p);
const credVal=(id,c)=>{const v=String((S_().cred[id]||{})[c]||'').trim();return v||(c==='Telefone'&&dig(waDe(id))?foneFmt(waDe(id)):'')};
const credFalta=id=>S_().show.credOn&&S_().show.credCampos.some(c=>!credVal(id,c));
const camPed=()=>String(S_().show.camPed||'').split('\n').map(x=>x.replace(/^[\s•\-*·]+/,'').trim()).filter(Boolean); // 11/12 (v5.14): rider de camarim (um pedido por linha). Vazio = nada no rider
const camTxt=()=>{const sh=S_().show;return sh.temCam==='sim'?'Tem camarim'+(sh.camDesc?': '+sh.camDesc:''):sh.temCam==='nao'?'Não tem camarim':'A confirmar'};
// 01/01/2027 (Gui): ambiente, chuva e palco são de cada bloco (cerimônia fora, festa dentro). Bloco sem resposta usa o que estava no show; igual em todos = uma linha só
const lugDe=(r,k)=>String((r[k]!=null?r[k]:S_().show[k])||'');
const porBloco=f=>{const L=rotItens().filter(r=>r.t==='bloco').map(r=>[r.nome,f(r)]),T=L.filter(x=>x[1]);return !T.length?'':T.length===L.length&&T.every(x=>x[1]===T[0][1])?T[0][1]:T.map(x=>x[0]+': '+x[1]).join(' · ')};
const ambTxt=()=>porBloco(r=>{const a=lugDe(r,'amb'),c=lugDe(r,'chuva');return AMB[a]?AMB[a]+(a!=='interno'&&c?' · se chover: '+c:''):''}),palcoTxt=()=>porBloco(r=>lugDe(r,'palco').trim());
// 01/01/2027 (Gui): "A casa tem X?" Sim · Não (a produção leva ou alugar) · Não sei ainda. tem/como ficam no item; o que já estava preenchido é lido daqui, sem trocar nada
const SISN={pa:'P.A.',sub:'Subwoofer',mesa:'Mesa',ped:'Cabeamento do sistema',ret:'Retornos',mics:'Microfones',pedm:'Pedestais',di:'Direct box (DI)',cab:'Cabos dos músicos'};
const SISG={som:['pa','sub','mesa','ped'],ret:[],bl:['mics','pedm','di','cab']};
const sisDe=k=>{const sh=S_().show,x=(sh.sis||[]).find(y=>y.k===k);if(x)return x;const o={k,n:SISN[k],t:'',q:''};if(k==='sub'){o.t=sh.subMod||'';o.ok=!!sh.sub}if(k==='pedm'){o.tem=sh.pedCasa||'';if(sh.pedCasa==='nao')o.como='prod'}return o}; // sub e pedestais moravam em campos soltos
const sisPoe=(k,o)=>{const sh=S_().show;let x=(sh.sis||[]).find(y=>y.k===k);if(!x){x=sisDe(k);sh.sis=(sh.sis||[]).concat(x)}Object.assign(x,o);const T=sisTem(x),C=sisComo(x);
  if(o.tem){if(T==='sim')x.q='casa';else if(x.q==='casa'||T==='nsei'||C!=='prod')x.q='';if(C!=='prod'){delete x.qs;delete x.cada;delete x.qp}}x.ok=sisOk(x);
  if(k==='sub'){sh.sub=x.ok;sh.subMod=x.t||''}if(k==='pedm')sh.pedCasa=T;return x};
const sisTem=x=>x.tem||(x.q==='casa'?'sim':x.q?'nao':''),sisComo=x=>sisTem(x)!=='nao'?'':x.como==='alugar'?'prod':x.como||(!x.tem&&x.q?'prod':''); // "alugar" saiu da tela: lido como "A produção leva", com (alugado)
const sisOk=x=>x.tem?x.tem==='sim'||(x.tem==='nao'&&(x.como==='prod'||x.como==='alugar')):!!(x.ok||x.q||String(x.t||'').trim());
const sisFalta=x=>{const t=sisTem(x);return !t?'falta responder':t==='nsei'?'confirmar com a casa':t==='nao'&&(!sisComo(x)||sisComo(x)==='prod'&&!temQuem(x))?'falta dizer quem leva':''};
// quem leva: várias pessoas (qs), cada um o seu (cada) ou a Produção, que é o dono e os produtores (qp). q = a 1ª pessoa, que é o que o app antigo lê
const quemIds=o=>o.q&&o.q!=='casa'?(Array.isArray(o.qs)&&o.qs[0]===o.q?o.qs:[o.q]).filter(id=>EQ_().some(p=>p.id===id)):[];
const temQuem=o=>quemIds(o).length>0||!!o.cada||!!o.qp||!!o.casa;
const quemTxt=o=>{const L=quemIds(o).map(primeiro);return L.length?L.join(', '):o.casa?casaTxt(o):o.cada?'Cada um leva o seu':o.qp?'Produção':''};
// 01/01/2027 (Gui): "Solicitar à casa" (casa: ped = falta a casa confirmar · ok = confirmou). Só no que não tem a pergunta "A casa tem?"
const podeCasa=c=>/^l:(regua$|[bt]:)/.test(c),casaTxt=o=>o.casa==='ok'?'Disponível na casa':'Solicitado à casa';
const levaCasa=()=>levaItens().filter(i=>podeCasa(i.c)&&levaObj(i.c).casa==='ped');
// 01/01/2027 (Gui): quem não tem fone: a produção leva (vira item de "Quem leva o quê")
const foneProd=id=>!!(S_().show.levaQ||{})['fone:'+id],foneFalta=()=>musicos().filter(p=>retDe(p.id)==='inear'&&(okF(p.id)||{}).fone==='Não tenho');
const levaDet=c=>String(levaObj(c).t||'').trim();
const levaObj=c=>c.startsWith('s:')?sisDe(c.slice(2)):(S_().show.levaQ||{})[c.slice(2)]||(c==='l:regua'?{qp:true}:{});
function levaPoe(c,v){const o=levaObj(c),ids=quemIds(o),N=v==='*s'||v==='*ok'?{qs:[],qp:false,cada:false,casa:v==='*ok'?(o.casa==='ok'?'ped':'ok'):o.casa?'':'ped'}:v==='*p'?{qs:[],qp:!o.qp||ids.length>0,cada:false}:v==='*c'?{qs:[],cada:!o.cada||ids.length>0,qp:false}:{qs:ids.includes(v)?ids.filter(x=>x!==v):ids.concat(v),cada:false,qp:false};N.q=N.qs[0]||'';if(o.t&&!c.startsWith('s:'))N.t=o.t;
  if(c.startsWith('s:'))sisPoe(c.slice(2),Object.assign({tem:'nao',como:o.como==='alugar'?'alugar':'prod'},N));else{const sh=S_().show;sh.levaQ=Object.assign({},sh.levaQ,{[c.slice(2)]:N})}}
// "O que a gente leva": tudo o que a casa não tem e a produção leva, numa lista só, com quem leva cada coisa
const CADA={pedm:['O seu pedestal',['Voz','Backing vocal','Sopro','Cordas','Percussão']],mics:['O seu microfone',['Voz','Backing vocal','Sopro','Cordas','Percussão']],di:['O seu direct box (DI)',['Violão','Baixo','Teclado','Cordas','Playback / VS']],cab:['Os seus cabos',null]};
function levaItens(){const sh=S_().show,R=[{c:'l:regua',n:'Régua e extensões',t:''}],ch=musicos().some(p=>retDe(p.id)==='caixa'),fo=musicos().some(p=>retDe(p.id)==='inear');
  [...SISG.som,'ret',...SISG.bl].forEach(k=>{const x=sisDe(k);if(sisComo(x)!=='prod'||k==='ret'&&(sh.retM==='nada'||!ch&&sh.retDist))return;R.push({c:'s:'+k,k,n:k==='ret'&&ch?'Caixas de retorno':SISN[k],t:String(x.t||'').trim()+(x.como==='alugar'?' (alugado)':'')})});
  if(fo&&sh.retDist==='sim'&&sh.retDistQ==='prod')R.push({c:'l:dist',n:'Distribuidor de fone',t:+sh.retDistN?plural(+sh.retDistN,'via','vias'):''});
  [['Guitarra','ampGt'],['Baixo','ampBx']].forEach(([fn,k])=>{if(ampCasa(fn)&&sh[k]==='nao'&&/prod|alugar/.test(sh[k+'Q']||''))R.push({c:'l:'+k,n:'Amplificador de '+fn.toLowerCase(),t:sh[k+'Q']==='alugar'?'(alugado)':''})});
  foneFalta().filter(p=>foneProd(p.id)).forEach(p=>R.push({c:'l:fone:'+p.id,n:'Fone in-ear para '+primeiro(p.id),t:''}));
  BL_PROD.filter(x=>x!=='Régua e extensões'&&(sh.blProdL||{})[x]).forEach(x=>R.push({c:'l:b:'+x,n:x,t:levaDet('l:b:'+x),bl:x}));
  linhas(sh.blProd).forEach(x=>R.push({c:'l:t:'+x,n:x,t:levaDet('l:t:'+x),tx:x}));
  return R}
const levaFalta=()=>levaItens().filter(i=>!i.k&&!temQuem(levaObj(i.c)));
// o que desta lista vai para o checklist de uma pessoa
function levaDe(id){const f=okF(id);return levaItens().map(i=>{const o=levaObj(i.c),L=quemIds(o),tx=i.n+(i.t?(i.t.startsWith('(')?' ':': ')+i.t:'');
  if(L.length)return L.includes(id)?tx+(L.length>1?' (com '+L.filter(x=>x!==id).map(primeiro).join(', ').replace(/, ([^,]*)$/,' e $1')+')':''):'';if(o.casa)return '';
  if(o.cada){const C=CADA[i.k];if(!C||!f||!toca(f)||C[1]&&!f.fs.some(x=>C[1].includes(x)))return '';
    // o que a ficha já diz pelo nome não se repete ("Cabo P10 do baixo" no lugar de "Os seus cabos")
    const F=itensFicha(id,f),n=C[1]?f.fs.filter(x=>C[1].includes(x)).length:0;
    if(i.k==='cab')return !F.some(x=>/^Cabos? /.test(x))?C[0]:f.fs.some(x=>x==='Voz'||x==='Backing vocal')?'O cabo do seu microfone':'';
    if(i.k==='mics'&&F.filter(x=>/^Microfone|^Clipe/.test(x)).length>=n)return '';
    return C[0]}return o.qp&&(P(id).papel==='dono'||prodAprov(id))?tx:''}).filter(Boolean)}
// distância da tomada: metros (se escritos) mandam; senão perto ou longe
const distTxt=()=>{const sh=S_().show,t=String(sh.distTom||'').trim();return t?'a '+t.replace(/\s*m(etros?)?\.?$/i,'')+' m do palco':sh.distP==='perto'?'perto do palco (até 5 m)':sh.distP==='longe'?'longe do palco (mais de 5 m)':''};
// restrições de comida, por pessoa
const camPes=()=>{const R=[],S=[],F=[];EQ_().forEach(p=>{const f=okF(p.id);if(!f){F.push(primeiro(p.id));return}const L=[...(f.cam||[]).filter(c=>c!=='Sem restrições').map(c=>c.toLowerCase()),String(f.camx||'').trim()].filter(Boolean);L.length?R.push([primeiro(p.id),L.join(', ')]):((f.cam||[]).length?S:F).push(primeiro(p.id))});return {R,S,F}};
const sisQuem=(x,rider)=>{const t=sisTem(x),c=sisComo(x);return t==='sim'?'Disponível na casa':t==='nsei'?'A confirmar com a casa':c==='prod'?(x.cada&&!quemIds(x).length?(rider?'Cada músico leva o seu':'Cada um leva o seu'):(rider?'Produção':quemTxt(x)||'Produção')+(x.como==='alugar'?' (alugado)':'')):''};
// tomadas que vão no rider: o mínimo escrito pela produção; vazio = a soma das fichas e do som, como antes
const tomMin=()=>Math.max(0,+S_().show.tomMin||0),tomRid=()=>tomMin()||tomTotal();
// 01/01/2027 (Gui): microfones da bateria por número. O baterista sugere (nm); a produção decide (batDec: sug, n, sem). Sem decisão nova, vale o que já estava (batMic)
const batKit=a=>S_().show.batLocal!=='tem'&&(a||{}).kit!=='Reduzido'?8:7;
const batN=a=>{const sh=S_().show,d=sh.batDec,m=sh.batMic;if(d==='sem')return 0;if(d==='n')return Math.max(0,Math.min(10,+sh.batN||0));if(d==='sug'&&(a||{}).nm!=null)return +a.nm;return m==='min'?1:m==='bas'?2:m==='comp'?batKit(a):0};
function batSet(n){const sh=S_().show,C='Curto',OV=x=>[x,'Condensador','Girafa',1],BU=['Bumbo','Beta 52 / D112',C],CX=['Caixa','SM57',C];if(n<=0)return [];if(n===1)return [BU];if(n===2)return [BU,sh.batBas==='over'?OV('Over'):CX];if(n===3)return [BU,CX,OV('Over')];
  const L=[BU];if(n>9)L.push(['Bumbo (fora)','Beta 52 / D112',C]);L.push(CX);if(n>8)L.push(['Caixa (esteira)','SM57',C]);if(n>4)L.push(['Chimbal','Condensador pequeno','Reto',1]);if(n===7)L.push(['Tom','SM57 / e604','Garra']);if(n>7)L.push(['Tom 1','SM57 / e604','Garra'],['Tom 2','SM57 / e604','Garra']);if(n>5)L.push(['Surdo','SM57 / e604','Garra']);return L.concat([OV('Over L'),OV('Over R')])}
const acessoTxt=()=>{const sh=S_().show;return [sh.acesso?ACESSO[sh.acesso]:'',sh.acessoObs].filter(Boolean).join(' · ')};
function minTom(f,id){let n=0;const r=f.r||{};
  for(const fn of f.fs||[]){const a=r[fn]||{};
    if(fn==='Guitarra'){const g=gtLig(a);if(g.pedal)n++;if(g.usaAmp)n++}
    if(fn==='Baixo'){const b=bxLig(a);if(b.pedal)n++;if(b.usaAmp)n++}
    if(fn==='Teclado')n+=(+a.n||1);
    if(fn==='Bateria'&&a.mod==='Uso')n++;
    if(fn==='Playback / VS'&&a.fonte==='Computador')n++;
  }
  if((f.fs||[]).some(fn=>(fn==='Voz'||fn==='Backing vocal')&&(r[fn]||{}).pedal==='Uso (eu levo)'))n++;
  return n}
const tomDe=(f,id)=>Math.max(+f.tom||0,minTom(f,id));
const tomTotal=()=>EQ_().reduce((s,p)=>{const f=okF(p.id);return s+(f&&toca(f)?tomDe(f,p.id):0)},0)+(+S_().show.tomSis||0);
const extTxt=()=>`Extensões e réguas: ${tomTotal()} tomadas no palco`+(distTxt()?', tomada '+distTxt():'');
function bxLig(a){const ln=a.lin||'Preciso de DI',as=a.asai||'Saída de linha XLR';
  if(ampSim(a))return {lig:/XLR/.test(as)?'Linha XLR (amp)':/P10/.test(as)?'DI':'Mic no amp',usaAmp:true,pedal:false};
  return {lig:/XLR/.test(ln)?'Linha XLR':'DI',usaAmp:false,pedal:ln==='Pedal/pré com saída XLR'}}
function cordaNome(a){return a.inst==='Outro'?(a.instx||'Instrumento de cordas'):(a.inst||'Violino')}
function itensFicha(id,f){const L=[],r=f.r||{};
  for(const fn of f.fs||[]){const a=r[fn]||{};
    if(fn==='Voz'||fn==='Backing vocal'){if(a.mic==='Levo o meu')L.push('Microfone'+(a.modelo?' '+a.modelo:'')+(a.tipo==='Sem fio'?' (sem fio) + receptor e pilhas':''));if(a.pedal==='Uso (eu levo)')L.push('Pedal de voz + fonte')}
    if(fn==='Guitarra'){const g=gtLig(a);L.push('Guitarra','Cabo P10 da guitarra');if(g.pedal)L.push('Pedaleira + fonte');if(a.amp==='Levo o meu')L.push('Amplificador de guitarra')}
    if(fn==='Violão'){L.push('Violão','Cabo P10 do violão');if(a.sai==='Levo pré/DI com XLR')L.push('Pré/DI do violão')}
    if(fn==='Baixo'){const b=bxLig(a);L.push('Baixo','Cabo P10 do baixo');if(b.pedal)L.push('Pedal/pré + fonte');if(a.amp==='Levo o meu')L.push('Amplificador de baixo')}
    if(fn==='Teclado'){const n=+a.n||1;L.push(n>1?n+' teclados':'Teclado',n>1?'Fontes dos teclados':'Fonte do teclado','Cabos P10 do teclado','Suporte de teclado');if(a.sai==='Levo DI/interface com XLR')L.push('DI/interface do teclado')}
    if(fn==='Bateria'){
      if(S_().show.batLocal==='tem')L.push('Baquetas');
      else L.push(`Bateria (kit ${String(a.kit||'Completo').toLowerCase()})`,'Pratos e ferragens','Pedal de bumbo e máquina de chimbal','Banco','Baquetas');
      if(a.mod==='Uso')L.push('Módulo'+(a.modelo?' '+a.modelo:'')+' + fonte e cabos')}
    if(fn==='Percussão'){(a.pc||[]).forEach(x=>L.push(x));if(temCajon(a)&&a.cajcap==='Sim, tem captação')L.push('Cabo P10 do cajón');linhas(String(a.outros||'').replace(/,/g,'\n')).forEach(x=>L.push(x))}
    if(fn==='Cordas'){const nm=cordaNome(a);L.push(nm);if(/P10/.test(a.cap||CORDA_CAP[0]))L.push('Cabo P10 do '+nm.toLowerCase());if(/XLR/.test(a.cap||''))L.push('Pré com saída XLR + cabo');if(/clipe/.test(a.cap||''))L.push('Microfone de clipe + pilhas/fonte')}
    if(fn==='Sopro'){L.push(a.inst||'Instrumento de sopro');if(a.capt==='Levo o meu (clipe ou microfone)')L.push('Clipe/microfone do instrumento')}
    if(fn==='Playback / VS'){if(a.fonte!=='Módulo de bateria')L.push((a.fonte||'Computador')+(a.modelo?' ('+a.modelo+')':'')+' com o playback'+(a.fonte==='Computador'?' + carregador':''));if(a.sai==='Levo interface com XLR')L.push('Interface de áudio');L.push('Cabos do playback')}
  }
  if(toca(f)&&retDe(id)==='inear'&&f.fone!=='Não tenho')L.push('Fone de retorno (in-ear)');
  if((f.fs||[]).includes('Técnico de som'))L.push(...(levaObj('l:regua').casa?[]:[extTxt()]),...(f.tec||[]));
  return L}
function listaDe(id){const f=S_().fichas[id]||{fs:[]};
  return {sis:levaDe(id).filter(x=>!x.startsWith('Régua e extensões')||!(f.fs||[]).includes('Técnico de som')).concat((S_().show.evItens||[]).filter(x=>x.q===id).map(x=>'Evento: '+x.txt)),auto:itensFicha(id,f),meu:linhas(f.levo),prod:linhas((S_().show.prodLevar||{})[id]),todos:linhas(S_().show.todos)}}
// 11/12 (v5.21): backline guiado. A casa tem? sim · não (quem leva) · não sei (fica a confirmar e vira pendência)
const ampQuem=k=>{const sh=S_().show,v=sh[k];return v==='tem'?'Disponível na casa':v==='nao'?(sh[k+'Q']==='prod'?'Produção':sh[k+'Q']==='alugar'?'Produção (alugado)':'Falta decidir quem leva'):'A confirmar com a casa'};
const ampCasa=fn=>EQ_().some(p=>{const f=okF(p.id);return f&&(f.fs||[]).includes(fn)&&((f.r||{})[fn]||{}).amp==='Uso o da casa'});
const BL_PROD=['Pedestais de microfone','Banquetas','Régua e extensões','Cabos extras','DIs extras','Estante de partitura','Estante de instrumento']; // 12/12: suporte de teclado e tapete de bateria são de cada músico
// o que falta perguntar ou confirmar no backline (vira pendência em "Para fechar o show")
function blAvisos(){const sh=S_().show,A=[];
  if(temBaterista()&&!sh.batLocal)A.push('Backline: falta dizer se o local tem bateria');else if(temBaterista()&&sh.batLocal==='nsei')A.push('Backline: confirmar com a casa se tem bateria');
  [['Guitarra','ampGt','amp de guitarra'],['Baixo','ampBx','amp de baixo']].forEach(([fn,k,n])=>{if(!ampCasa(fn))return;const v=sh[k];
    if(!v)A.push('Backline: falta dizer se a casa tem '+n);else if(v==='nsei')A.push('Backline: confirmar com a casa se tem '+n);else if(v==='nao'&&!sh[k+'Q'])A.push('Backline: falta decidir quem leva o '+n)});
  {const f=sisFalta(sisDe('pedm'));if(f)A.push(f==='falta responder'?'Backline: falta dizer se a casa tem pedestais':f==='confirmar com a casa'?'Backline: confirmar com a casa se tem pedestais':'Backline: falta decidir quem leva os pedestais')}
  return A}
const daProd=(c,t)=>{const o=levaObj(c);return {n:'Da produção',t,d:levaDet(c),q:o.casa?casaTxt(o):'Produção'}};
function backline(){const R=[],sh=S_().show;
  for(const p of EQ_()){const f=okF(p.id);if(!f)continue;const q=primeiro(p.id),r=f.r||{},quem='Músico ('+q+')';
    for(const fn of f.fs){const a=r[fn]||{};
      if(fn==='Bateria'){if(sh.batLocal==='tem'&&sh.batUsa!=='meu')R.push({n:'Bateria',t:sh.batDesc||'Bateria do local',q:'Disponível na casa'});else R.push({n:'Bateria',t:`Kit ${String(a.kit||'Completo').toLowerCase()}, pratos e ferragens`+(a.kobs?` · ${a.kobs}`:''),q:quem});
        if(a.mod==='Uso')R.push({n:'Módulo de bateria',t:a.modelo||'Módulo',q:quem})}
      if(fn==='Guitarra'&&a.amp==='Levo o meu')R.push({n:'Amp de guitarra',t:'Amplificador do músico',q:quem});
      if(fn==='Baixo'&&a.amp==='Levo o meu')R.push({n:'Amp de baixo',t:'Amplificador do músico',q:quem});
      if((fn==='Guitarra'||fn==='Baixo')&&a.amp==='Uso o da casa'){const k=fn==='Guitarra'?'ampGt':'ampBx';if(!(sh[k]==='nao'&&sh[k+'Q']==='sem'))R.push({n:'Amp de '+fn.toLowerCase(),t:'Amplificador (para '+q+')',q:ampQuem(k)})}
      if(fn==='Teclado'){const n=+a.n||1;R.push({n:'Teclado',t:(n>1?n+' teclados':'1 teclado')+' + suporte',q:quem})}
      if(fn==='Percussão'&&(a.pc||[]).length)R.push({n:'Percussão',t:a.pc.concat(linhas(String(a.outros||'').replace(/,/g,'\n'))).join(', '),q:quem});
    }}
  const ORD=['Bateria','Módulo de bateria','Percussão','Amp de baixo','Teclado','Amp de guitarra'];R.sort((a,b)=>ORD.indexOf(a.n)-ORD.indexOf(b.n));
  linhas(sh.blCasa).forEach(t=>R.push({n:'Da casa',t,q:'Disponível na casa'}));
  BL_PROD.filter(x=>x!=='Régua e extensões'&&(sh.blProdL||{})[x]).forEach(t=>R.push(daProd('l:b:'+t,t)));
  linhas(sh.blProd).forEach(t=>R.push(daProd('l:t:'+t,t)));
  return R}
const ehMic=lig=>!/^DI|^Linha|^Click|^A definir/.test(lig);
// ---------- 11/12 (v5.16): a mudança mais recente vale (ficha × ajuste da produção) ----------
// S.carimbo = {sig, t}: assinatura e hora de cada pedaço. A cada salvar, carimbar() compara e põe a hora no que mudou.
//   'f|<pessoa>|<instrumento>' = a parte da ficha daquele instrumento · 'f|<pessoa>|_fs' = a lista de funções (muda o lugar no palco)
//   'c|<canal>' = ajuste ou tirada do canal na input list · 'm|<item>' = posição, tamanho, escondido e ícones do item no mapa
// Vale o ajuste da produção, a não ser que a ficha daquele canal ou item tenha mudado DEPOIS. Hora igual (mesmo salvar): vale a produção.
// Etapa 4: na nuvem, a ficha guarda t:{instrumento:hora} e cada ajuste guarda a própria hora (ver firestore-regras-v5.txt).
let TK=0,SUBC=[],AJC=[];
const agora=()=>TK=Math.max(Date.now(),TK+1);
const viuHora=t=>{if(+t>TK)TK=+t}; // 11/12 (teste real): relógio de outro aparelho adiantado fazia o arraste no mapa "perder" para a ficha e voltar
const deOnde=(c,o)=>{if(o)Object.defineProperty(c,'orig',{value:o,enumerable:false});return c};
const CB=()=>{const S=S_(),c=S.carimbo=S.carimbo||{};c.sig=c.sig||{};c.t=c.t||{};return c};
const tF=(pid,fn)=>{const t=CB().t;return Math.max(t['f|'+pid+'|_fs']||0,fn?t['f|'+pid+'|'+fn]||0:0)};
// 01/01/2027 (Novo evento a partir deste): show.mant = a ficha de cada um no show de onde vieram os ajustes. Chegou a mesma ficha: o ajuste guardado continua valendo, sem perguntar
const fixa=v=>JSON.stringify(v===undefined?null:v,(k,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.keys(x).sort().reduce((o,c)=>(o[c]=x[c],o),{}):x);
const mesmaF=(pid,fn)=>{const m=(S_().show.mant||{})[pid],f=(S_().fichas||{})[pid];if(!m||!f||!f.ok)return false;const L=x=>fixa((x.fs||[]).filter(y=>y!=='Produtor').slice().sort()),R=x=>fixa(Object.assign({},(x.r||{})[fn],{nm:undefined}));return L(m)===L(f)&&(!fn||fn==='_fs'||R(m)===R(f))};
const vale=(k,o)=>!o||!(tF(o.pid,o.fn)>(CB().t[k]||0))||mesmaF(o.pid,o.fn);
const pidItem=id=>{const m=String(id).match(/^[mfr]-(.+)$/);return m?m[1]:null};
const mapaVale=id=>{const pid=pidItem(id);return !pid||vale('m|'+id,{pid})};
const posDe=id=>mapaVale(id)?(S_().mapa||{})[id]:undefined;
const ocu=id=>!!(S_().mapaOculto||{})[id]&&mapaVale(id);
const icDe=id=>mapaVale(id)?((S_().mapaIc||{})[id]||[]):[];
function carimbar(semHora){const S=S_(),C=CB(),N={},E=(S.show||{}).canEd||{}; // semHora: o que chegou da nuvem já vem com a hora de quem mudou
  for(const id in S.fichas||{}){const f=S.fichas[id];if(!f||!f.ok)continue;N['f|'+id+'|_fs']=JSON.stringify((f.fs||[]).filter(x=>x!=='Produtor').slice().sort());for(const fn of f.fs||[])N['f|'+id+'|'+fn]=JSON.stringify(fn==='Bateria'&&((f.r||{})[fn]||{}).nm!=null?Object.assign({},f.r[fn],{nm:undefined}):(f.r||{})[fn]||{})} // a sugestão de microfones da bateria não conta como mudança da ficha: quem decide é a produção
  for(const k in E.ov||{})N['c|'+k]=JSON.stringify(['ov',E.ov[k]]);
  for(const k in E.off||{})if(E.off[k])N['c|'+k]=JSON.stringify(['off',E.ov&&E.ov[k]||0]);
  const mo=S.mapaOculto||{},ids=new Set([...Object.keys(S.mapa||{}),...Object.keys(mo).filter(k=>mo[k]),...Object.keys(S.mapaIc||{})]);
  for(const id of ids)N['m|'+id]=JSON.stringify([(S.mapa||{})[id]||0,!!mo[id],(S.mapaIc||{})[id]||0]);
  const v2=C.v===2,ini=!C.ok||semHora||!v2,h=agora();C.ant=C.ant||{};
  for(const k in N)if(C.sig[k]!==N[k]){if(v2&&C.ok&&k[0]==='f'&&C.sig[k]!=null)C.ant[k]=C.sig[k];C.sig[k]=N[k];if(!ini)C.t[k]=h}
  for(const k in C.sig)if(!(k in N)){delete C.sig[k];delete C.t[k]}
  for(const k in C.ant)if(!(k in C.sig))delete C.ant[k];
  C.ok=1;C.v=2}
// ---------- 11/12 (Etapa 4): a tela ↔ a nuvem ----------
// Cada campo tem uma chave 'pedaço|campo'. Pedaços: prod (priv/prod: cada chave do show, mapa, retoques de WhatsApp, horas dos ajustes)
// · marca (priv/marca) · ficha:<uid> (equipe/<uid>: palco + palcoT) · valores:<uid> · cred:<uid> · doc (papéis no doc do show) · rec:<id> (recados/<id>)
// A tela compara com o que já foi visto na nuvem e manda só o que mudou (2 produtores juntos não se atropelam).
const NV_PROD=['mapa','mapaOculto','mapaExtra','mapaIc','wa'];
const pegaT=(t,f)=>{const o={};for(const k in t)if(f(k))o[k]=t[k];return o};
const ordena=a=>a.slice().sort();
function nuvemCampos(){const S=S_(),C=CB(),O={},dono=DONO().id;
  for(const k in S.show)O['prod|show.'+k]=S.show[k];
  NV_PROD.forEach(k=>{O['prod|'+k]=S[k]||(k==='mapaExtra'?[]:{})});
  O['prod|carT']=pegaT(C.t,k=>/^[cm]\|/.test(k));
  O['marca|logo']=S.logo||'';O['marca|nome']=S.marcaNome||'';O['marca|cont']=S.marcaCont||'';if(S.marcaC)O['marca|det']=S.marcaC;
  if(S.eu&&S.meuWa!=null)O['ficha:'+S.eu+'|wa']=S.meuWa;
  {const f=S.fichas[S.eu];if(S.eu&&f&&f.ok&&(f.fs||[]).length){O['ficha:'+S.eu+'|funcs']=f.fs.slice(0,8);O['ficha:'+S.eu+'|func']=f.fs.join(' · ').slice(0,30)}} // 11/12 (v5.21): a ficha salva acerta as funções da pessoa na equipe (o link e o papel de técnico usam isso)
  for(const id in S.fichas){O['ficha:'+id+'|palco']=S.fichas[id];O['ficha:'+id+'|palcoT']=pegaT(C.t,k=>k.startsWith('f|'+id+'|'))}
  for(const id in S.valores)O['valores:'+id+'|*']=S.valores[id];
  for(const id in S.cred)O['cred:'+id+'|*']=S.cred[id];
  const L=f=>ordena(Object.keys(f).filter(id=>id!==dono&&f[id]));
  O['doc|produtores']=L(Object.fromEntries(Object.entries(S.prodOk||{}).map(([k,v])=>[k,v==='ok'])));
  O['doc|prodNao']=L(Object.fromEntries(Object.entries(S.prodOk||{}).map(([k,v])=>[k,v==='nao'])));
  O['doc|prodCache']=L(S.prodCache||{});O['doc|admins']=L(S.admins||{});
  O['doc|tecnicos']=L(Object.fromEntries(Object.entries(S.tecOk||{}).map(([k,v])=>[k,v==='ok'])));
  O['doc|tecNao']=L(Object.fromEntries(Object.entries(S.tecOk||{}).map(([k,v])=>[k,v==='nao'])));
  for(const r of S.recados||[]){const k='rec:'+r.id;O[k+'|*']={autor:r.de,para:r.para,txt:r.txt,h:r.h||'',auto:r.auto||''};O[k+'|fix']=!!r.fix;O[k+'|vistos']=ordena(Object.keys(r.vi||{}).filter(x=>r.vi[x]))}
  return O}
// o que chegou da nuvem, já no formato de campos (mesmas chaves de nuvemCampos)
function nuvemDe(parte,d){const O={};if(!d)return O;
  if(parte==='prod'){for(const k in d.show||{})O['prod|show.'+k]=d.show[k];NV_PROD.forEach(k=>{if(d[k]!==undefined)O['prod|'+k]=d[k]});if(d.carT)O['prod|carT']=d.carT}
  else if(parte==='marca'){['logo','nome','cont','det'].forEach(k=>{if(d[k]!==undefined)O['marca|'+k]=d[k]})}
  else if(parte==='doc'){['produtores','prodNao','prodCache','admins','tecnicos','tecNao'].forEach(k=>{O['doc|'+k]=ordena(d[k]||[])})}
  else if(parte==='equipe'){for(const id in d){if(id===S_().eu&&d[id].wa!=null)O['ficha:'+id+'|wa']=String(d[id].wa);if(id===S_().eu&&Array.isArray(d[id].funcs)){O['ficha:'+id+'|funcs']=d[id].funcs;O['ficha:'+id+'|func']=String(d[id].func||'')}if(d[id].palco){O['ficha:'+id+'|palco']=d[id].palco;O['ficha:'+id+'|palcoT']=d[id].palcoT||{}}}}
  else if(parte==='valores'||parte==='cred'){for(const id in d)O[parte+':'+id+'|*']=d[id]}
  else if(parte==='rec'){for(const r of d){const k='rec:'+r.id;O[k+'|*']={autor:r.autor,para:r.para,txt:r.txt,h:r.h||'',auto:r.auto||''};O[k+'|fix']=!!r.fix;O[k+'|vistos']=ordena(r.vistos||[])}}
  return O}
// põe no estado da tela um campo que veio da nuvem
function nuvemPoe(k,v){const S=S_(),C=CB(),i=k.indexOf('|'),pt=k.slice(0,i),cp=k.slice(i+1),[tipo,id]=pt.split(':');
  if(tipo==='prod'){if(cp.startsWith('show.'))S.show[cp.slice(5)]=v;else if(cp==='carT'){for(const t in v){C.t[t]=Math.max(C.t[t]||0,v[t]);viuHora(v[t])}}else S[cp]=v}
  else if(tipo==='marca'){S[cp==='logo'?'logo':cp==='nome'?'marcaNome':cp==='det'?'marcaC':'marcaCont']=v}
  else if(tipo==='ficha'){if(cp==='palco')S.fichas[id]=v;else if(cp==='wa')S.meuWa=v;else if(cp==='funcs'||cp==='func'){}else for(const t in v){C.t[t]=v[t];viuHora(v[t])}}
  else if(tipo==='valores')S.valores[id]=v;
  else if(tipo==='cred')S.cred[id]=v;
  else if(tipo==='doc'){const L=new Set(v||[]);
    if(cp==='produtores'){for(const x in S.prodOk)if(S.prodOk[x]==='ok'&&!L.has(x)){delete S.prodOk[x];delete S.prodDado[x]}L.forEach(x=>{S.prodOk[x]='ok';S.prodDado[x]=1})}
    else if(cp==='prodNao'){for(const x in S.prodOk)if(S.prodOk[x]==='nao'&&!L.has(x))delete S.prodOk[x];L.forEach(x=>{if(S.prodOk[x]!=='ok')S.prodOk[x]='nao'})}
    else if(cp==='prodCache'){S.prodCache={};L.forEach(x=>S.prodCache[x]=true)}
    else if(cp==='admins'){S.admins={};L.forEach(x=>S.admins[x]=true)}
    else if(cp==='tecnicos'){S.tecOk=S.tecOk||{};for(const x in S.tecOk)if(S.tecOk[x]==='ok'&&!L.has(x))delete S.tecOk[x];L.forEach(x=>S.tecOk[x]='ok')}
    else if(cp==='tecNao'){S.tecOk=S.tecOk||{};for(const x in S.tecOk)if(S.tecOk[x]==='nao'&&!L.has(x))delete S.tecOk[x];L.forEach(x=>{if(S.tecOk[x]!=='ok')S.tecOk[x]='nao'})}}
  else if(tipo==='rec'){let r=S.recados.find(x=>x.id===id);
    if(!r){if(cp!=='*')return;r={id,vi:{}};S.recados.push(r)}
    if(cp==='*')Object.assign(r,{de:v.autor,para:v.para,txt:v.txt,h:v.h},v.auto?{auto:v.auto}:{});
    else if(cp==='fix')r.fix=!!v;else if(cp==='vistos'){r.vi={};(v||[]).forEach(x=>r.vi[x]=true)}}}
// recado apagado na nuvem sai da tela
function nuvemTiraRec(ids){const S=S_();S.recados=S.recados.filter(r=>!ids.includes(r.id))}
// os ajustes da produção que a ficha passou por cima (para o aviso com Ok · Manter o meu)
function substituidos(){const S=S_(),R=[];juntar();SUBC.forEach(x=>R.push(x));
  const mo=S.mapaOculto||{},ids=new Set([...Object.keys(S.mapa||{}),...Object.keys(mo).filter(k=>mo[k]),...Object.keys(S.mapaIc||{})]);
  for(const id of ids){const pid=pidItem(id);if(pid&&!mapaVale(id)&&EQ_().some(p=>p.id===pid))R.push({k:'m|'+id,pid,fn:'_fs',nome:id[0]==='m'?primeiro(pid):id[0]==='f'?'Fone de '+primeiro(pid):'Retorno de '+primeiro(pid),onde:' no mapa'})}
  return R}
// 11/12 (teste real): o que mudou na ficha (antes → agora) e o que era o seu ajuste, para decidir na hora
const CAN_L={fonte:'Instrumento / voz',lig:'Microfone / ligação',ped:'Pedestal',p48:'Phantom 48V',obs:'Observação'};
const vTxt=v=>v===true?'sim':v===false?'não':Array.isArray(v)?v.join(', '):String(v==null||v===''?'—':v);
function subDetalhe(x){const C=CB(),k='f|'+x.pid+'|'+(x.fn||'_fs'),J=t=>{try{return JSON.parse(t)}catch(e){return null}},a=J((C.ant||{})[k]),b=J((C.sig||{})[k]),ficha=[],meu=[];
  if(x.fn==='_fs'||!x.fn){if(a&&b)ficha.push('Funções: '+vTxt(a)+' → '+vTxt(b))}
  else{const Q=((INST[x.fn]||{}).q||[]).filter(q=>q.k),ks=new Set([...Object.keys(a||{}),...Object.keys(b||{})]);
    for(const kk of ks){const va=(a||{})[kk],vb=(b||{})[kk];if(JSON.stringify(va)===JSON.stringify(vb))continue;const q=Q.find(q=>q.k===kk);ficha.push((q?(typeof q.l==='function'?q.l():q.l):kk)+': '+vTxt(va)+' → '+vTxt(vb))}
    if(!a&&b)ficha.unshift(fnLab(x.fn)+' entrou na ficha')}
  if(x.meu==='off')meu.push('Você tinha tirado este canal. A ficha pede: '+[x.ficha.fonte,x.ficha.lig].filter(Boolean).join(' · '));
  else if(x.meu)for(const c in CAN_L)if(c in x.meu&&JSON.stringify(x.meu[c])!==JSON.stringify(x.ficha[c]))meu.push(CAN_L[c]+': o seu era '+vTxt(x.meu[c])+' · a ficha pede '+vTxt(x.ficha[c]));
  if(x.k[0]==='m'){ // 13/12 (pedido do Gui): dizer exatamente qual foi o ajuste do mapa, não "posição, tamanho ou ícones"
    const S=S_(),id=x.k.slice(2),Q=(S.mapa||{})[id],ic=(S.mapaIc||{})[id]||[],o=mapaItens(juntar()).find(i=>i.id===id);
    if((S.mapaOculto||{})[id])meu.push('Você tinha tirado este item do mapa.');
    if(Q&&Q.w&&o&&(Q.w!==o.w||Q.h!==o.h))meu.push('Você tinha mudado o tamanho.');
    if(Q&&Q.x!=null&&o&&(Q.x!==o.x||Q.y!==o.y))meu.push('Você tinha arrastado para outro lugar do palco.');
    if(ic.length)meu.push('Você tinha posto '+(ic.length>1?'os ícones ':'o ícone ')+ic.map(k=>(MAPIC[k]||[k])[0]).join(', ')+'.');
    if(!meu.length)meu.push('Você tinha mexido neste item do mapa.');
    meu.push('Usando a ficha, ele volta para o lugar e o jeito automáticos.');
    if(!ficha.length)ficha.push('Mudou o que vai no mapa (instrumento, retorno ou fone).')}
  return {ficha,meu}}
// a produção mexeu de novo num ajuste que a ficha tinha passado por cima: o ajuste velho sai antes (não volta escondido)
// 01/01/2027 (Gui): tudo o que a produção ajustou por cima da ficha de uma pessoa (canais dela e itens dela no mapa), com o que muda se o rider voltar a seguir a ficha
function ajustesDe(pid){const S=S_();juntar();const R=AJC.filter(x=>x.pid===pid),mo=S.mapaOculto||{},ids=new Set([...Object.keys(S.mapa||{}),...Object.keys(mo).filter(k=>mo[k]),...Object.keys(S.mapaIc||{})]);
  for(const id of ids)if(pidItem(id)===pid)R.push({k:'m|'+id,pid,fn:'_fs',nome:id[0]==='m'?primeiro(pid):id[0]==='f'?'Fone de '+primeiro(pid):'Retorno de '+primeiro(pid),onde:' no mapa'});
  return R.map(x=>({k:x.k,txt:x.nome+x.onde,muda:subDetalhe(x).meu.filter(t=>!/^Usando a ficha/.test(t)).map(t=>t.replace('o seu era','o seu é').replace('Você tinha tirado','Você tirou'))})).filter(x=>x.muda.length)}
const limpaVelho=k=>{if(substituidos().some(x=>x.k===k))subResolve(k,false)};
// Ok: aceita a ficha (o ajuste sai) · Manter o meu: o ajuste volta e fica sendo o mais recente
function subResolve(k,manter){const S=S_(),C=CB();
  if(manter){C.t[k]=agora();return}
  const [tp,...r]=k.split('|'),id=r.join('|');
  if(tp==='c'){const E=canEd();delete E.ov[id];delete E.off[id]}
  else{delete S.mapa[id];delete S.mapaOculto[id];delete S.mapaIc[id]}
  delete C.sig[k];delete C.t[k]}
const canEd=()=>{const e=S_().show.canEd=S_().show.canEd||{};e.ov=e.ov||{};e.off=e.off||{};e.extra=e.extra||[];e.ordem=e.ordem||[];return e};
function edCanais(auto){const E=canEd(),off=[];let L=[];SUBC=[];AJC=[];
  auto.forEach(c=>{c.key=c.grp+'|'+c.fonte;const tem=E.off[c.key]||E.ov[c.key];if(tem&&c.orig)AJC.push({k:'c|'+c.key,pid:c.orig.pid,fn:c.orig.fn,nome:c.fonte,onde:' na input list',meu:E.off[c.key]?'off':E.ov[c.key],ficha:{fonte:c.fonte,lig:c.lig,ped:c.ped,p48:c.p48,obs:c.obs}});if(tem&&!vale('c|'+c.key,c.orig)){SUBC.push({k:'c|'+c.key,pid:c.orig.pid,fn:c.orig.fn,nome:c.fonte,meu:E.off[c.key]?'off':E.ov[c.key],ficha:{fonte:c.fonte,lig:c.lig,ped:c.ped,p48:c.p48,obs:c.obs}});L.push(c);return} // v5.16: a ficha mudou depois: vale a ficha
    if(E.off[c.key]){off.push(c);return}const o=E.ov[c.key];if(o){Object.assign(c,o);c.mao=true;c.mic=ehMic(c.lig)}L.push(c)});
  E.extra.forEach(x=>L.push(Object.assign({grp:'extra',quem:'',ped:'—',p48:false,obs:''},x,{key:'x|'+x.id,mao:true,novo:true,mic:ehMic(x.lig||'')})));
  if(E.ordem.length){let pv=-1;const v=new Map();L.forEach(c=>{const i=E.ordem.indexOf(c.key);pv=i>=0?i:pv+0.001;v.set(c,pv)});L=L.slice().sort((a,b)=>v.get(a)-v.get(b))}
  return {lista:L,off}}
const GRP={bat:1,perc:2,bx:3,tec:4,gt:5,vl:6,cordas:7,sopro:8,pb:9,voz:10,reg:10.5,extra:11};
function ligDe(e){return !e?'A definir':/DI|P10/.test(e)?'DI':/XLR/.test(e)?'Linha XLR':'SM57 no amp'}
function juntar(){
  const can=[],avisos=[],avP={},sh=S_().show;
  let AT=null; // v5.16: de quem e de qual instrumento vem o canal (não aparece na saída)
  const add=(grp,fonte,quem,lig,ped,p48,obs)=>can.push(deOnde({grp,fonte,quem,lig,ped:ped||'—',p48:!!p48,obs:obs||'',mic:!/^DI|^Linha|^Click|^A definir/.test(lig)},AT));
  for(const p of EQ_()){const f=okF(p.id);if(!f)continue;const q=primeiro(p.id),r=f.r||{};
    for(const fn of f.fs||[]){const a=r[fn]||{};AT={pid:p.id,fn};
      if(fn==='Voz'||fn==='Backing vocal'){const own=a.mic==='Levo o meu';add('voz',(fn==='Voz'?'Voz ':'Backing ')+q,q,own?(a.tipo==='Sem fio'?'Sem fio do músico':'Do músico')+(a.modelo?' ('+a.modelo+')':''):'SM58','Girafa',false,a.pedal==='Uso (eu levo)'?'usa pedal de voz':'')}
      if(fn==='Baixo'){const b=bxLig(a);add('bx','Baixo '+q,q,b.lig,/Mic no amp/.test(b.lig)?'Curto':'',b.lig==='DI')}
      if(fn==='Guitarra'){
        const s=gtLig(a).s,st=a.st==='Estéreo (2 canais)',L=GT_SAI;
        const pri=[L[0],L[2],L[3],L[1],L[4]],e=pri.find(x=>s.includes(x));if(!e)avisos.push(`${q}: falta dizer como a guitarra chega na mesa`);
        const lig=ligDe(e),alt=s.filter(x=>x!==e);
        (st?[' L',' R']:['']).forEach(sx=>add('gt','Guitarra '+q+sx,q,lig,/SM57/.test(lig)?'Curto':'',lig==='DI',alt.length?'alternativa: '+alt.join(', '):''));
        if(s.length>1)avisos.push(`${q} marcou ${s.length} jeitos de ligar a guitarra: o técnico escolhe (hoje: ${lig})`);
      }
      if(fn==='Violão'){const lig=a.sai==='Microfonado'?'Condensador':a.sai==='Levo pré/DI com XLR'?'Linha XLR':'DI';add('vl','Violão '+q,q,lig,lig==='Condensador'?'Reto':'',lig!=='Linha XLR')}
      if(fn==='Teclado'){const k=+a.n||1,st=a.st!=='Mono (1 canal)',lig=a.sai==='Levo DI/interface com XLR'?'Linha XLR':'DI';for(let i=1;i<=k;i++)(st?[' L',' R']:['']).forEach(sx=>add('tec','Teclado'+(k>1?' '+i:'')+' '+q+sx,q,lig,'',lig==='DI'))}
      if(fn==='Bateria'){const set=batSet(batN(a));
        set.forEach(([nm,mic,pd,p])=>add('bat',nm,q,mic,pd,p));
        if(a.mod==='Uso'){(a.msai==='Mono (1)'?['']:[' L',' R']).forEach(sx=>add('bat','Módulo '+q+sx,q,'DI','',true,a.modelo||''))}}
      if(fn==='Percussão'){
        if(temCajon(a)&&a.cajcap==='Sim, tem captação')(a.cajch==='2 canais'?[' L',' R']:['']).forEach(sx=>add('perc','Cajón '+q+sx,q,'DI','',true,'captação do cajón'));
        if(a.cabo==='Sim'){const nc=Math.max(1,+a.cabon||1),nm=(String(a.cabod||'').split(/[,;(]/)[0].trim()||'Linha da percussão').slice(0,24);(nc===2?[' L',' R']:Array.from({length:nc},(_,i)=>nc>1?' '+(i+1):'')).forEach(sx=>add('perc',nm+' '+q+sx,q,'DI','',true,sx===' L'||sx===''||sx===' 1'?String(a.cabod||''):''))}
        const pm=percPlano(p.id,a);if(pm.caj)add('perc','Cajón '+q,q,'SM57 / Beta 91 na boca','Curto');for(let i=1;i<=pm.k;i++)add('perc','Percussão'+(pm.k>1?' '+i:'')+' '+q,q,'SM57','Curto')}
      if(fn==='Cordas'){const nm=cordaNome(a),c=a.cap||CORDA_CAP[0],lig=/P10/.test(c)?'DI':/XLR/.test(c)?'Linha XLR':/clipe/.test(c)?'Clipe do músico':'Condensador';add('cordas',nm+' '+q,q,lig,lig==='Condensador'?(a.inst==='Cello'||a.inst==='Baixo acústico'?'Curto':'Girafa'):'',lig==='DI'||lig==='Clipe do músico'||lig==='Condensador')}
      if(fn==='Sopro'){const own=a.capt==='Levo o meu (clipe ou microfone)';add('sopro',(a.inst||'Sopro')+' '+q,q,own?'Do músico':'SM57',/^Não preciso/.test(a.ped||'')?'':'Girafa')}
      if(fn==='Playback / VS'){const lig=a.sai==='Levo interface com XLR'?'Linha XLR':'DI',ob=[a.fonte,a.modelo].filter(Boolean).join(' · ');
        if(a.st==='Mono (1)')add('pb','Playback '+q,q,lig,'',lig==='DI',ob);else{add('pb','Playback L',q,lig,'',lig==='DI',ob);add('pb','Playback R',q,lig,'',lig==='DI')}
        if(a.st==='Estéreo + click (3)')add('pb','Click (só retorno)',q,'Click · '+lig,'',lig==='DI','não vai para o P.A.')}
    }
  }
  AT=null;
  regentes().forEach(p=>{add('reg','Regência '+primeiro(p.id),primeiro(p.id),'SM58','Girafa',false,'só in-ear, fora do P.A.');can[can.length-1].reg=true});
  (sh.evItens||[]).forEach(it=>{const k=+it.ch||0;if(!k)return;const mic=/micro|celebrante|sorteio|discurso/i.test(it.txt);
    (k>1?[' L',' R']:['']).forEach(sx=>add('extra',(it.txt||'Item do evento')+sx,'Evento',it.lig||'A definir',mic&&!/sem fio/i.test(it.lig||'')?'Girafa':'',false,it.obs||''))});
  can.sort((a,b)=>GRP[a.grp]-GRP[b.grp]);
  {const vi=new Set();can.forEach(c=>{const o=c.orig;if(!o||!o.fn)return;const k=o.pid+'|'+o.fn;if(vi.has(k))return;vi.add(k);let ob=String((((okF(o.pid)||{}).r||{})[o.fn]||{}).ob||'').trim();if(ob&&c.ped&&c.ped!=='—'){const pe=c.ped.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');const sem=ob.replace(new RegExp('(pedestal\\s+)?'+pe,'i'),'');if(sem!==ob)ob=sem.replace(/^[\s·,;.-]+|[\s·,;.-]+$/g,'')} /* 12/12: "girafa" já está na coluna Pedestal, não repete na Obs. */if(ob)c.obs=c.obs?c.obs+' · '+ob:ob})} // 11/12 (v5.21): a obs. curta da ficha vai no canal
  const ED=edCanais(can);can.splice(0,can.length,...ED.lista);
  const mus=musicos(),ine=mus.filter(p=>retDe(p.id)==='inear'),chao=mus.filter(p=>retDe(p.id)==='caixa'),nCx=sh.cxMan?(+sh.caixasRet||0):chao.length; // 11/12 (v5.5): automático = 1 caixa por músico no chão
  const porPessoa=chao.length>0&&nCx>=chao.length;
  const vias=ine.map(p=>({quem:primeiro(p.id),tipo:'In-ear'}));
  if(porPessoa)chao.forEach(p=>vias.push({quem:primeiro(p.id),tipo:'Caixa no chão'}));
  else for(let i=0;i<Math.min(nCx,chao.length?nCx:0);i++)vias.push({quem:chao.map(p=>primeiro(p.id)).join(', '),tipo:'Caixa no chão (dividida)'});
  if(sh.retDist==='sim'&&+sh.retDistN&&ine.length>+sh.retDistN)avisos.push(`São ${ine.length} fones e o distribuidor tem ${plural(+sh.retDistN,'via','vias')}`);
  const rg=regentes();if(rg.length&&!ine.some(p=>!regDe(p.id)))avisos.push(`Mic de regência de ${rg.map(p=>primeiro(p.id)).join(', ')}: ninguém mais está no in-ear para ouvir`);
  avisos.push(...blAvisos());
  if(mus.some(p=>!retDe(p.id)))avisos.push('Falta definir o retorno de '+mus.filter(p=>!retDe(p.id)).map(p=>primeiro(p.id)).join(', '));
  if(chao.length&&!nCx)avisos.push(`${chao.map(p=>primeiro(p.id)).join(', ')} no retorno de chão, mas não há caixa de retorno`);
  if(can.length>(+sh.entradas||0))avisos.push(`São ${can.length} canais e a mesa tem ${sh.entradas} entradas`);
  if(vias.length>(+sh.vias||0))avisos.push(`São ${vias.length} retornos e a mesa tem ${sh.vias} vias`);
  for(const p of ine){const f=okF(p.id);if(f&&toca(f)&&f.fone==='Não tenho'){const t=`${primeiro(p.id)} não tem fone de in-ear`;avP[t]=p.id;if(!foneProd(p.id))avisos.push(t)}}
  if(sh.batLocal==='tem'&&!sh.batDesc&&temBaterista())avisos.push('O local tem bateria: falta dizer o que tem (Backline)');
  const faltam=EQ_().filter(p=>!okF(p.id)).map(p=>p.id);
  const credF=sh.credOn?EQ_().filter(p=>credFalta(p.id)).map(p=>p.id):[];
  const tom=EQ_().filter(p=>okF(p.id)&&toca(okF(p.id))).map(p=>({quem:primeiro(p.id),n:tomDe(okF(p.id),p.id)}));
  const tomTot=tomTotal();
  const cam={},camx=[];EQ_().forEach(p=>{const f=okF(p.id);if(!f)return;(f.cam||[]).forEach(c=>cam[c]=(cam[c]||0)+1);if(f.camx)camx.push(primeiro(p.id)+': '+f.camx)});
  const mics={},ped={},n={di:0,p48:0};
  can.forEach(c=>{if(/^DI|· DI$/.test(c.lig))n.di++;if(c.p48)n.p48++;if(c.ped!=='—')ped[c.ped]=(ped[c.ped]||0)+1;if(c.mic&&!/do músico/i.test(c.lig)){const m=c.lig.replace(/ \(.*$/,'');mics[m]=(mics[m]||0)+1}});
  return {can,canOff:ED.off,vias,chao,nCx,porPessoa,avisos:avisos.filter(t=>!(sh.avOk||[]).includes(t)),avRes:avisos.filter(t=>(sh.avOk||[]).includes(t)),avP,faltam,credF,tom,tomTot,cam,camx,mics,ped,n};
}
const tmin=v=>{const m=String(v||'').trim().match(/^(\d{1,2})\s*(?:h|:)\s*(\d{2})?/i);return m?(+m[1])*60+(+(m[2]||0)):null};
const hhmm=v=>{const m=tmin(v);return m==null?'':String(Math.floor(m/60)%24).padStart(2,'0')+':'+String(m%60).padStart(2,'0')}; // valor do seletor de hora (o roteiro lê os dois jeitos)
const tfmt=m=>m==null?'':Math.floor(m/60)%24+'h'+(m%60?String(m%60).padStart(2,'0'):'');
const dtxt=m=>m<60?m+' min':Math.floor(m/60)+'h'+(m%60?String(m%60).padStart(2,'0'):'');
function blocosPl(){const B=SET_().filter(x=>x.t==='bloco').map(x=>({id:x.id,n:x.n}));return B.length?B:[{id:'_set',n:'Show'}]}
function blocoSet(bid){if(bid==='_set')return SET_().slice();const i=SET_().findIndex(x=>x.id===bid);if(i<0)return[];const R=[];for(let j=i+1;j<SET_().length&&SET_()[j].t!=='bloco';j++)R.push(SET_()[j]);return R}
// 02/01/2027: música sem duração conta pela média das outras, igual à conta da playlist (totalDur no index.html)
const durSoma=L=>{const k=L.filter(x=>x.d),s=k.reduce((t,x)=>t+x.d,0);return s+(L.length-k.length)*(s?s/k.length:240)};
function rotItens(){const sh=S_().show,B=blocosPl();sh.rot=sh.rot||[];
  // 02/01/2027: o horário dado quando o show era um set só passa para o 1º set (antes sumia ao pôr o 2º)
  if(B[0].id!=='_set'){const v=sh.rot.find(r=>r.t==='bloco'&&r.bid==='_set'&&r.ini),m=sh.rot.find(r=>r.t==='bloco'&&r.bid===B[0].id);if(v&&!(m&&(m.ini||m.fim||m.nota||m.quem||m.txt))){if(m)sh.rot.splice(sh.rot.indexOf(m),1);v.bid=B[0].id;v.id='r'+B[0].id}}
  B.forEach(b=>{if(!sh.rot.some(r=>r.t==='bloco'&&r.bid===b.id))sh.rot.push({id:'r'+b.id,t:'bloco',bid:b.id,ini:'',fim:'',aprox:false,nota:'',quem:''})}); // bloco novo na playlist aparece sozinho
  // festa que passa da meia-noite: hora antes das 5h é do dia seguinte quando há algo a partir das 17h
  const vira=sh.rot.some(r=>(tmin(r.ini)||0)>=1020),dia=m=>m!=null&&vira&&m<300?m+1440:m;
  let R0=sh.rot.filter(r=>r.t!=='bloco'||B.some(b=>b.id===r.bid));
  {const O=B.map(b=>R0.find(r=>r.t==='bloco'&&r.bid===b.id));let q=0;if(O.length===R0.filter(r=>r.t==='bloco').length)R0=R0.map(r=>r.t==='bloco'?O[q++]:r)} // 02/01/2027: bloco sem hora segue a ordem da playlist
  let k=-1;const L=R0.map((r,i)=>{const a=dia(tmin(r.ini));if(a!=null)k=a;return {r,i,k:a!=null?a:k}});
  L.sort((x,y)=>x.k-y.k||x.i-y.i); // em ordem de horário; o que não tem horário fica onde foi posto
  return L.map(({r})=>{const b=r.t==='bloco'?B.find(x=>x.id===r.bid):null,a=dia(tmin(r.ini)),f=dia(tmin(r.fim)),ms=b?blocoSet(b.id).filter(x=>x.t==='mus'):[];
    return Object.assign({},r,{nome:b?String(r.txt||'').trim()||b.n:r.txt,nomeB:b?b.n:'',a,f,dur:a!=null&&f!=null&&f>a?f-a:null,nmus:ms.length,mus:Math.round(durSoma(ms)/60)})})}
// horário do evento (Informações). Evento não é show: no rider aparece com o nome dele; "Show" é só a hora dos blocos
let EVH='';const poeHorEv=v=>{EVH=String(v||'')};
function showHor(){const bl=rotItens().filter(r=>r.t==='bloco'&&r.a!=null),R=[];
  bl.forEach(b=>{const l=R[R.length-1];if(l&&l.f!=null&&l.f===b.a)l.f=b.f;else R.push({a:b.a,f:b.f,ap:b.aprox})});
  return R.map(x=>(x.ap?'≈':'')+tfmt(x.a)+(x.f!=null?'–'+tfmt(x.f):'')).join(' e ')}
const marcoH=re=>{const m=rotItens().find(r=>r.t==='marco'&&re.test(r.nome)&&r.a!=null);return m?(m.aprox?'≈':'')+tfmt(m.a):''};
const hCheg=()=>marcoH(/chegada/i),hPass=()=>marcoH(/passagem/i);
function mapaItens(J){
  const W=600,it=[];
  const put=(id,lab,sub,x,y,w,h,cls,ic,fixo)=>{const Q=posDe(id)||{x,y};it.push({id,lab,sub,x:Q.x,y:Q.y,w:Q.w||w,h:Q.h||h,cls,ic,fixo})};
  put('pa-l','P.A. L','',34,354,46,30,'pa',null,1);put('pa-r','P.A. R','',W-80,354,46,30,'pa',null,1);
  const mus=EQ_().filter(p=>okF(p.id)&&toca(okF(p.id)));
  const papel=f=>['Bateria','Percussão','Baixo','Teclado','Cordas'].find(x=>f.fs.includes(x))||'frente';
  const icones=p=>{const f=okF(p.id),r=f.r||{};return {ins:instDe(f.fs),tom:tomDe(f,p.id),mic:J.can.filter(c=>c.quem===primeiro(p.id)&&c.mic).length,reg:J.can.filter(c=>c.quem===primeiro(p.id)&&c.mic&&c.reg).length,ped:(f.fs.includes('Guitarra')&&gtLig(r.Guitarra||{}).pedal)||(f.fs.includes('Baixo')&&bxLig(r.Baixo||{}).pedal)||f.fs.some(fn=>(fn==='Voz'||fn==='Backing vocal')&&(r[fn]||{}).pedal==='Uso (eu levo)')}};
  const sub=f=>[...new Set(f.fs.filter(x=>TOCA.includes(x)).map(x=>x==='Backing vocal'?'voz':x==='Cordas'?cordaNome(f.r.Cordas||{}).toLowerCase():x.toLowerCase()))].join(' · ');
  const frente=mus.filter(p=>papel(okF(p.id))==='frente');
  mus.forEach(p=>{const f=okF(p.id),pp=papel(f),q=primeiro(p.id).toUpperCase(),ic=icones(p);
    if(pp==='Bateria')put('m-'+p.id,q,sub(f),W/2-62,24,124,64,'mus',ic,1);
    else if(pp==='Percussão')put('m-'+p.id,q,sub(f),W-200,34,120,56,'mus',ic,1);
    else if(pp==='Baixo')put('m-'+p.id,q,sub(f),70,110,124,56,'mus',ic,1);
    else if(pp==='Teclado'||pp==='Cordas')put('m-'+p.id,q,sub(f),W-194,110,124,56,'mus',ic,1);
    else{const i=frente.indexOf(p);put('m-'+p.id,q,sub(f),W/2-65+(i-(frente.length-1)/2)*150,190,130,56,'mus',ic,1)}});
  const nomesMus=new Set(mus.map(p=>primeiro(p.id)));let nm=0; // segue a input list: canal tirado some, canal novo com mic aparece
  J.can.filter(c=>c.mic&&!nomesMus.has(c.quem)).forEach(c=>{const lab=c.fonte.replace(/\s*\(.*\)\s*/,'').toUpperCase(),w=Math.max(70,Math.min(190,Math.round(lab.length*6.4+30)));put('cm-'+c.key,lab,'',W-24-w,296-(nm++)*38,w,28,'micx',null,1)});
  // 11/12 (v5.12): o item acrescentado tem formato: ret (pessoa ou equipamento) · circ (bolinha, ex.: retorno) · ic (ícone de aviso, com texto opcional)
  S_().mapaExtra.forEach((x,i)=>{const f=x.f||'ret',L=(x.lab||'').toUpperCase();
    if(f==='circ')put(x.id,L,'',24+i*70,24,40,40,'circ',null,0);
    else if(f==='ic')put(x.id,L,'',24+i*70,24,30,30,'ic',x.ic||'aviso',0);
    else{put(x.id,L,'',24+i*110,24,Math.max(56,Math.min(170,Math.round(L.length*7.2+18))),30,'ext',null,0);it[it.length-1].tp=x.tp}});
  // 11/12 (v5.12): via de fone (in-ear) aparece como o retorno de chão: um símbolo embaixo de quem usa
  EQ_().filter(p=>okF(p.id)&&toca(okF(p.id))&&retDe(p.id)==='inear').forEach(p=>{const m=it.find(o=>o.id==='m-'+p.id);if(m)put('f-'+p.id,okF(p.id).fone==='Não tenho'&&!foneProd(p.id)&&!(S_().show.avOk||[]).includes(primeiro(p.id)+' não tem fone de in-ear')?'FALTA FONE':'','',m.x+m.w/2-14,m.y+m.h+10,28,28,'fone',null,1)});
  if(J.porPessoa)J.chao.forEach(p=>{const m=it.find(o=>o.id==='m-'+p.id);if(m)put('r-'+p.id,'','',m.x+m.w/2-17,m.y+m.h+10,34,34,'mon',null,1)});
  else{const n=J.chao.length?J.nCx:0;for(let i=0;i<n;i++)put('rg-'+i,'','',W/2-17+(i-(n-1)/2)*60,262,34,34,'mon',null,1)}
  return it}
const BOLT='M3.2 0 L0 5.2 H2.4 L1.4 9.4 L5 3.6 H2.6 Z';
const MICPED=(x,y,c,reg)=>`<g transform="translate(${x},${y})"><rect x="3" y="0" width="4" height="6" rx="2" fill="${c}"/><rect x="4.4" y="6" width="1.2" height="8" fill="${c}"/><rect x="1" y="14" width="8" height="1.6" fill="${c}"/>${reg?`<circle cx="5" cy="3" r="5" fill="none" stroke="${c}" stroke-width="1.2"/>`:''}</g>`; // mic + pedestal (reg: anel = mic de regência)
const INSTI={
 Guitarra:c=>`<g transform="rotate(45 7 7)"><rect x="6.2" y="-1.2" width="1.6" height="8" fill="${c}"/><rect x="5.6" y="-2.4" width="2.8" height="2" rx=".5" fill="${c}"/><path d="M4.6 6.4 C3.2 5.4 2 6.6 3 8.2 C1.8 9.6 2.4 13.6 7 13.6 C11.6 13.6 12.2 9.6 11 8.2 C12 6.6 10.8 5.4 9.4 6.4 C8.4 7 5.6 7 4.6 6.4 Z" fill="${c}"/><rect x="5" y="10" width="4" height=".9" fill="#0007"/></g>`,
 Violão:c=>`<g transform="rotate(45 7 7)"><rect x="6.3" y="-2" width="1.4" height="8" fill="${c}"/><rect x="5.7" y="-3.2" width="2.6" height="2" rx=".5" fill="${c}"/><circle cx="7" cy="7.4" r="2.8" fill="${c}"/><circle cx="7" cy="11" r="3.4" fill="${c}"/><circle cx="7" cy="9.2" r="1.1" fill="#0007"/></g>`,
 Baixo:c=>`<g transform="rotate(45 7 7)"><rect x="6.3" y="-3" width="1.4" height="10" fill="${c}"/><rect x="5.5" y="-4.4" width="3" height="2.2" rx=".5" fill="${c}"/><path d="M5 7.2 C3.8 6.4 2.8 7.4 3.6 8.8 C2.6 10 3.2 13.4 7 13.4 C10.8 13.4 11.4 10 10.4 8.8 C11.2 7.4 10.2 6.4 9 7.2 C8.2 7.7 5.8 7.7 5 7.2 Z" fill="${c}"/><rect x="5.4" y="10.4" width="3.2" height=".8" fill="#0007"/></g>`,
 Teclado:c=>`<rect x="0.5" y="3" width="13" height="8" rx="1" fill="${c}"/><g fill="#0007"><rect x="3" y="3" width="1.2" height="4.6"/><rect x="5.6" y="3" width="1.2" height="4.6"/><rect x="9.2" y="3" width="1.2" height="4.6"/><rect x="11.4" y="3" width="1.2" height="4.6"/></g>`,
 Bateria:c=>`<ellipse cx="7" cy="7" rx="5.6" ry="1.8" fill="${c}"/><rect x="1.4" y="7" width="11.2" height="4.4" fill="${c}"/><ellipse cx="7" cy="11.4" rx="5.6" ry="1.8" fill="${c}"/><path d="M2.5 0.8 L6 5.6 M11.5 0.8 L8 5.6" stroke="${c}" stroke-width="1.2" stroke-linecap="round"/>`,
 Percussão:c=>`<rect x="2.6" y="1.4" width="8.8" height="11.6" rx="1" fill="${c}"/><circle cx="7" cy="5" r="1.7" fill="#0007"/>`,
 Cordas:c=>`<path d="M7 0.4 V4" stroke="${c}" stroke-width="1.3"/><path d="M7 3.6 C4.6 3.6 4.4 5.6 5.4 6.6 C3.4 7.4 3.4 12.8 7 13.2 C10.6 12.8 10.6 7.4 8.6 6.6 C9.6 5.6 9.4 3.6 7 3.6 Z" fill="${c}"/><path d="M1 12 L13 2" stroke="${c}" stroke-width=".9"/>`,
 Sopro:c=>`<path d="M0.8 5.6 H8 L12.8 2 V12 L8 8.4 H0.8 Z" fill="${c}"/><g fill="#0007"><rect x="3" y="5.6" width="1" height="2.8"/><rect x="5" y="5.6" width="1" height="2.8"/></g>`,
 'Playback / VS':c=>`<rect x="2" y="2" width="10" height="7" rx="1" fill="${c}"/><rect x="0.6" y="9.6" width="12.8" height="1.6" rx=".6" fill="${c}"/><path d="M6 3.8 L9 5.5 L6 7.2 Z" fill="#0008"/>`};
// 11/12 (v5.12): ícones para avisos no mapa (14×14, uma cor só: imprime bem)
const FONEI=c=>`<path d="M2.4 9 V7.2 A4.6 4.6 0 0 1 11.6 7.2 V9" fill="none" stroke="${c}" stroke-width="1.6"/><rect x="0.8" y="8" width="3.2" height="5.2" rx="1.2" fill="${c}"/><rect x="10" y="8" width="3.2" height="5.2" rx="1.2" fill="${c}"/>`;
const MAPIC={
 aviso:['Atenção',c=>`<path d="M7 0.8 L13.6 12.8 H0.4 Z" fill="${c}"/><rect x="6.25" y="4.6" width="1.5" height="4.6" rx=".6" fill="#0009"/><rect x="6.25" y="10.2" width="1.5" height="1.5" rx=".6" fill="#0009"/>`],
 tomada:['Tomada',c=>`<path d="${BOLT}" transform="translate(2.6,0) scale(1.5)" fill="${c}"/>`],
 mic:['Microfone',c=>MICPED(2,0,c)],
 reg:['Mic de regência',c=>MICPED(2,0,c,1)],
 pedal:['Pedaleira',c=>`<polygon points="7,1 13,7 7,13 1,7" fill="${c}"/>`],
 fone:['Fone',FONEI],
 cadeira:['Cadeira',c=>`<rect x="3" y="0.8" width="1.7" height="12.4" rx=".5" fill="${c}"/><rect x="3" y="6.6" width="8" height="1.8" rx=".5" fill="${c}"/><rect x="9.3" y="6.6" width="1.7" height="6.6" rx=".5" fill="${c}"/>`],
 luz:['Luz',c=>`<circle cx="7" cy="5.6" r="4" fill="${c}"/><rect x="5.2" y="9.8" width="3.6" height="3.4" rx=".6" fill="${c}"/>`],
 agua:['Água',c=>`<rect x="5.5" y="0.6" width="3" height="2" rx=".4" fill="${c}"/><path d="M4.2 4.2 Q4.2 2.8 7 2.8 Q9.8 2.8 9.8 4.2 V13.2 H4.2 Z" fill="${c}"/>`],
 nao:['Proibido',c=>`<circle cx="7" cy="7" r="5.6" fill="none" stroke="${c}" stroke-width="1.7"/><path d="M3 11 L11 3" stroke="${c}" stroke-width="1.7"/>`],
 estrela:['Destaque',c=>`<path d="M7 0.6 L8.9 4.9 L13.5 5.3 L10 8.3 L11.1 12.9 L7 10.5 L2.9 12.9 L4 8.3 L0.5 5.3 L5.1 4.9 Z" fill="${c}"/>`]};
const instDe=fs=>(fs||[]).filter(x=>INSTI[x]).slice(0,2);
// 11/12 (v5.13): ícones acoplados dentro de um retângulo ou de uma bolinha (S.mapaIc[id] = ['fone','reg',...])
const ACOPLA={mus:'r',ext:'r',micx:'r',mon:'c',fone:'c',circ:'c'};
function acop(o,C){const L=icDe(o.id).filter(k=>MAPIC[k]),t=ACOPLA[o.cls];if(!L.length||!t)return '';
  const sz=t==='c'?Math.max(7,Math.min(12,o.w*.28)):Math.max(8,Math.min(12,o.h*.32)),pa=sz+1.5;
  const x0=t==='c'?o.w/2-(L.length*pa-1.5)/2:o.cls==='micx'?o.w-6-L.length*pa:4,y0=t==='c'?Math.max(1.5,o.w*.09):3;
  return L.map((k,i)=>`<g class="aco" transform="translate(${(x0+i*pa).toFixed(1)},${y0.toFixed(1)}) scale(${(sz/14).toFixed(3)})">${MAPIC[k][1](C.tx)}</g>`).join('')}
// ícones de aviso usados no mapa (soltos ou acoplados) entram na legenda
function icUsados(){const S=S_(),u=new Set();(S.mapaExtra||[]).forEach(x=>{if(x.f==='ic'&&!ocu(x.id))u.add(x.ic||'aviso')});Object.keys(S.mapaIc||{}).forEach(id=>{if(!ocu(id))icDe(id).forEach(k=>u.add(k))});return [...u].filter(k=>MAPIC[k])}
function mapaSvg(J,imp,edit){
  const W=600,H=410,it=mapaItens(J).filter(o=>!ocu(o.id));
  const C=imp?{fone:'#fff',micx:'#eee',pa:'#d9d9d9',mon:'#d9d9d9',mus:'#f4e3cf',ext:'#eee',tx:'#000',st:'#555',sub:'#333',dot:'#000',line:'#888'}:{fone:'#4a4f6e',pa:'#6a5644',mon:'#4f6a5f',mus:'#6b4a2b',ext:'#3d4a55',tx:'#fff',st:'none',sub:'#f6e7cb',dot:'#e8b46a',line:'#5a4636'};
  const g=o=>{let s=`<g class="it" data-id="${o.id}" transform="translate(${o.x},${o.y})">`;
    if(o.cls==='pa')s+=`<polygon points="0,0 ${o.w},0 ${o.w/2},${o.h}" fill="${C.pa}" stroke="${C.st}"/><text x="${o.w/2}" y="11" text-anchor="middle" font-size="8.5" font-weight="800" fill="${C.tx}">${esc(o.lab)}</text><path d="${BOLT}" transform="translate(${o.w+3},1) scale(1.3)" fill="${C.dot}"/>`;
    else if(o.cls==='micx')s+=`<rect width="${o.w}" height="${o.h}" rx="${o.h/2}" fill="${C.ext}" stroke="${C.st}"/>${MICPED(10,o.h/2-8,C.tx)}<text x="${o.w/2+8}" y="${o.h/2+3.5}" text-anchor="middle" font-size="${Math.min(10,(o.w-30)/(o.lab.length*.62)).toFixed(1)}" font-weight="800" fill="${C.tx}">${esc(o.lab)}</text>`;
    else if(o.cls==='fone')s+=`<circle cx="${o.w/2}" cy="${o.h/2}" r="${o.w/2}" fill="${C.fone}" stroke="${C.st}"/><g transform="translate(${o.w/2-7*o.w/40},${o.h/2-7*o.w/40}) scale(${(o.w/40).toFixed(2)})">${FONEI(C.tx)}</g>${o.lab?`<text x="${o.w/2}" y="${o.h+9}" text-anchor="middle" font-size="7.5" font-weight="800" fill="${C.dot}">${esc(o.lab)}</text>`:''}`;
    else if(o.cls==='circ')s+=`<circle cx="${o.w/2}" cy="${o.w/2}" r="${o.w/2}" fill="${C.mon}" stroke="${C.st}"/>${o.lab?`<text x="${o.w/2}" y="${o.w/2+3.2}" text-anchor="middle" font-size="${Math.max(6,Math.min(10,(o.w-6)/(o.lab.length*.62))).toFixed(1)}" font-weight="800" fill="${C.tx}">${esc(o.lab)}</text>`:''}`;
    else if(o.cls==='ic'){const k=MAPIC[o.ic]||MAPIC.aviso;s+=`<rect width="${o.w}" height="${o.w}" fill="transparent"/><g transform="scale(${(o.w/14).toFixed(3)})">${k[1](C.dot)}</g>${o.lab?`<text x="${o.w/2}" y="${o.w+10}" text-anchor="middle" font-size="8.5" font-weight="800" fill="${C.dot}">${esc(o.lab)}</text>`:''}`}
    else if(o.cls==='mon')s+=`<circle cx="${o.w/2}" cy="${o.h/2}" r="${o.w/2}" fill="${C.mon}" stroke="${C.st}"/><text x="${o.w/2}" y="${o.h/2+3.5}" text-anchor="middle" font-size="9" font-weight="700" fill="${C.tx}">RET</text><path d="${BOLT}" transform="translate(${o.w-3},-4) scale(1.3)" fill="${C.dot}"/>`;
    else{const fz=Math.max(6.5,Math.min(13,(o.w-10-(((o.ic&&o.ic.ins)||[]).length*16))/(Math.max(1,o.lab.length)*.68),o.h*(o.sub?.34:.5)));
      const ins=(o.ic&&o.ic.ins)||[],isz=Math.min(19,fz*1.55),iw=ins.length?ins.length*(isz+2)+2:0,tw=o.lab.length*fz*.68,x0=o.w/2-(iw+tw)/2,ty=o.sub?o.h/2-2:o.h/2+fz*.36;
      s+=`<rect width="${o.w}" height="${o.h}" rx="${o.tp==='obj'?1.5:Math.min(8,o.h/4)}" fill="${o.tp==='pes'?C.mus:C[o.cls]}" stroke="${C.st}"/>${ins.map((n,i)=>`<g class="ins" transform="translate(${(x0+i*(isz+2)).toFixed(1)},${(ty-fz*.36-isz/2).toFixed(1)}) scale(${(isz/14).toFixed(2)})">${INSTI[n](C.tx)}</g>`).join('')}<text x="${(x0+iw+tw/2).toFixed(1)}" y="${ty}" text-anchor="middle" font-size="${fz.toFixed(1)}" font-weight="800" fill="${C.tx}">${esc(o.lab)}</text>${o.sub?`<text x="${o.w/2}" y="${o.h/2+12}" text-anchor="middle" font-size="${imp?Math.max(8,Math.min(11,(o.w-34)/(o.sub.length*.5))).toFixed(1):9.5}" fill="${C.sub}">${esc(o.sub)}</text>`:''}`;
      if(o.ic){for(let i=0;i<o.ic.tom;i++)s+=`<path d="${BOLT}" transform="translate(${o.w-12-i*10},3) scale(1.4)" fill="${C.dot}"/>`;
        const nr=o.ic.reg||0,nm=o.ic.mic-nr;if(o.ic.mic>3){s+=MICPED(4,o.h-19,C.tx)+`<text x="15" y="${o.h-7}" font-size="10.5" font-weight="800" fill="${C.tx}">×${nm}</text>`;if(nr)s+=MICPED(32,o.h-19,C.tx,1)}else for(let i=0;i<o.ic.mic;i++)s+=MICPED(4+i*12,o.h-19,C.tx,i>=nm);
        if(o.ic.ped)s+=`<polygon points="${o.w-10},${o.h-15} ${o.w-4},${o.h-9} ${o.w-10},${o.h-3} ${o.w-16},${o.h-9}" fill="${C.dot}"/>`}
      if(edit&&!o.fixo&&o.cls==='ext')s+=`<rect class="rz" x="${o.w-9}" y="${o.h-9}" width="12" height="12" rx="2" fill="${C.dot}" stroke="#1a120d"/><path d="M${o.w-5} ${o.h} L${o.w} ${o.h-5}" stroke="#1a120d" stroke-width="1.4"/>`}
    if(edit&&!o.fixo&&(o.cls==='circ'||o.cls==='ic'))s+=`<rect class="rz" x="${o.w-7}" y="${o.w-7}" width="11" height="11" rx="2" fill="${C.dot}" stroke="#1a120d"/>`;
    s+=acop(o,C);
    return s+'</g>'};
  return `<svg class="mapa" viewBox="0 0 ${W} ${H}" data-mapa="${edit?1:0}"><rect x="8" y="8" width="${W-16}" height="340" rx="10" fill="none" stroke="${C.line}" stroke-dasharray="6 5"/>
    <text x="${W/2}" y="${H-12}" text-anchor="middle" font-size="14" font-weight="700" fill="${imp?'#000':'#b89a80'}" letter-spacing="3">PÚBLICO</text>${it.map(g).join('')}</svg>`;
}
function legenda(imp,reg,fone){const c=imp?'#000':'#e8b46a',w=imp?'#000':'#f6e7cb',pa=imp?'#d9d9d9':'#6a5644',mo=imp?'#d9d9d9':'#4f6a5f',st=imp?'#555':'none';
  const I=(svg,t)=>`<span><svg width="14" height="14" viewBox="0 0 14 14">${svg}</svg>${t}</span>`;
  return `<div class="lgd">${I(`<path d="${BOLT}" transform="translate(3,0) scale(1.45)" fill="${c}"/>`,'Tomada')}${I(MICPED(2,0,w),'Mic + pedestal')}${reg?I(MICPED(2,0,w,1),'Mic de regência (só in-ear)'):''}${I(`<polygon points="7,1 13,7 7,13 1,7" fill="${c}"/>`,'Pedaleira')}${I(`<polygon points="1,2 13,2 7,13" fill="${pa}" stroke="${st}"/>`,'P.A. (som do público)')}${I(`<circle cx="7" cy="7" r="6" fill="${mo}" stroke="${st}"/>`,'Retorno de chão')}${icUsados().filter(k=>!['tomada','mic','pedal'].includes(k)&&!(k==='reg'&&reg)&&!(k==='fone'&&fone)).map(k=>I(MAPIC[k][1](c),MAPIC[k][0])).join('')}${fone?I(`<circle cx="7" cy="7" r="6.4" fill="${imp?'#fff':'#4a4f6e'}" stroke="${imp?'#555':'none'}"/><g transform="translate(3,3) scale(.57)">${FONEI(imp?'#000':'#fff')}</g>`,'Via de fone (in-ear)'):''}</div>`}
const temFone=()=>EQ_().some(p=>okF(p.id)&&toca(okF(p.id))&&retDe(p.id)==='inear');
const obsEquipe=()=>EQ_().map(p=>{const f=okF(p.id);return [p.nome,f?String(f.obs||'').trim():'']}).filter(x=>x[1]);
const OBI_G=[['bat','🥁','Bateria',['Bateria']],['perc','🪘','Percussão',['Percussão']],['bx','🎸','Baixo',['Baixo']],['tec','🎹','Teclado',['Teclado']],['gt','🎸','Guitarra',['Guitarra']],['vl','🪕','Violão',['Violão']],['cordas','🎻','Cordas',['Cordas']],['sopro','🎷','Sopro',['Sopro']],['pb','💻','Playback / VS',['Playback / VS']],['voz','🎤','Vozes',['Voz','Backing vocal']]];
function obsInst(){return OBI_G.map(([g,ic,lab,fns])=>{let tem=false;const fi=[];
    EQ_().forEach(p=>{const f=okF(p.id);if(!f)return;fns.forEach(fn=>{if(!(f.fs||[]).includes(fn))return;tem=true;const t=String(((f.r||{})[fn]||{}).ob||'').trim();if(t)fi.push([primeiro(p.id),t])})});
    return {g,ic,lab,tem,fi,prod:String((S_().show.obsInst||{})[g]||'').trim()}}).filter(o=>o.tem)}
function equipTabela(rider){const sh=S_().show,B=backline().map(b=>/^Da (casa|produção)$/.test(b.n)?Object.assign({},b,{n:b.t,t:b.d||''}):b),n=tomRid(),J=juntar(),so=o=>Object.values(o).reduce((a,x)=>a+ +x,0);
  const qt=k=>k==='mics'?(x=>x?plural(x,'microfone','microfones'):'')(so(J.mics)):k==='pedm'?(x=>x?plural(x,'pedestal','pedestais'):'')(so(J.ped)):k==='di'?(J.n.di?plural(J.n.di,'DI','DIs'):''):'';
  const L=ks=>ks.map(sisDe).filter(x=>sisComo(x)!=='sem').map(x=>sisOk(x)||x.tem==='nsei'?`<tr><td>${esc(SISN[x.k])}</td><td>${esc(x.t||qt(x.k))}</td><td>${esc(sisQuem(x,rider))}</td></tr>`:'').join(''),lb=L(SISG.bl),x=sisDe('ret'),J0=musicos(),nC=J0.filter(p=>retDe(p.id)==='caixa').length,nF=J0.filter(p=>retDe(p.id)==='inear').length,cxN=sh.cxMan?(+sh.caixasRet||0):nC,LN=(a,b,c)=>`<tr><td>${a}</td><td>${esc(b)}</td><td>${esc(c)}</td></tr>`;
  const ret=sh.retM==='nada'?'':(nC&&cxN?LN('Caixas de retorno',/^\s*\d+\s*(x\b|caixa)/i.test(x.t||'')?x.t:plural(cxN,'caixa','caixas')+(x.t?' · '+x.t:''),sisQuem(x,rider)||'A confirmar'):'')+(nF&&sh.retDist==='sim'?LN('Amplificador/distribuidor de fone',+sh.retDistN?plural(+sh.retDistN,'via','vias'):'',sh.retDistQ==='casa'?'Disponível na casa':sh.retDistQ==='prod'?(rider?'Produção':quemTxt(levaObj('l:dist'))||'Produção'):'A confirmar'):nF&&sh.retDist==='nsei'?LN('Amplificador/distribuidor de fone','','A confirmar com a casa'):'')+(!nC&&!sh.retDist?L(['ret']):'');
  return `<table><tr><th>Item</th><th>O que vai</th><th>Quem leva</th></tr><tr class="sep"><td colspan="3">Sistema de som</td></tr>${L(SISG.som)}${ret}
    <tr><td>Extensões</td><td>Para ${plural(n,'tomada','tomadas')} no palco${distTxt()?' · tomada '+esc(distTxt()):''}</td><td>${rider&&!levaObj('l:regua').casa?'Produção':esc(quemTxt(levaObj('l:regua'))||'Produção')}</td></tr>
    ${B.length||lb?`<tr class="sep"><td colspan="3">Backline</td></tr>${lb}${B.map(b=>`<tr><td>${esc(b.n)}</td><td>${esc(b.t)}</td><td>${esc(b.q)}</td></tr>`).join('')}`:''}</table>${sh.casa?`<p style="margin-top:4px"><b>Observações gerais:</b> ${esc(sh.casa)}</p>`:''}`}
var COLN=0; // 11/12 (v5.7): a colcheia do Calisto (a mesma do app), com id próprio por cópia
const COLCHEIA=(h=11,c='#000')=>{const id='cm'+(++COLN);return `<svg width="${(h*18.6/27.6).toFixed(2)}" height="${h}" viewBox="-6.6 -23.2 18.6 27.6" aria-hidden="true"><mask id="${id}" maskUnits="userSpaceOnUse" x="-10" y="-10" width="20" height="20"><rect x="-10" y="-10" width="20" height="20" fill="#fff"/><g transform="rotate(-22)" fill="#000"><rect x="-7" y="-1.5" width="14" height=".38"/><rect x="-7" y=".4" width="14" height=".55"/><rect x="-7" y="2.1" width="14" height=".32"/></g></mask><ellipse rx="5.4" ry="3.9" transform="rotate(-22)" fill="${c}" mask="url(#${id})"/><rect x="3.75" y="-22" width="1.6" height="21" fill="${c}"/><path d="M5 -21.4 C 8.8 -20.6, 10.6 -18.4, 10.4 -15.2" stroke="${c}" stroke-width="1.2" stroke-linecap="round" fill="none"/><circle cx="10.1" cy="-14.6" r="1.75" fill="${c}"/></svg>`};
const CALM=()=>`<span class="calm">${COLCHEIA(12)}<span>Calisto</span></span>`;
const verTxt=()=>{const d=new Date(S_().ver||Date.now());return 'versão de '+d.toLocaleDateString('pt-BR')+', '+d.getHours()+'h'+String(d.getMinutes()).padStart(2,'0')};
const localCurto=()=>{const L=String(S_().show.local||''),a=L.split('·')[0].trim(),c=L.includes(',')?L.split(',').pop().trim():'';return c&&L.includes('·')&&c!==a?a+' · '+c:L};
// quem opera o som: o técnico da equipe ou o de fora (a tela avisa quem é). Sem ninguém, o rider diz que falta confirmar
let TECF=null;const poeTecF=v=>{TECF=v&&(v.nome||v.wa)?v:null};
let TECOC=null;const poeTecOc=f=>{TECOC=f}; // a tela diz quando o telefone do técnico não aparece
const tecSom=()=>{const t=EQ_().find(p=>p.papel==='tecnico')||EQ_().find(p=>okF(p.id)&&(okF(p.id).fs||[]).includes('Técnico de som'));return t?{nome:t.nome,fone:TECOC&&TECOC(t.id)?'':foneFmt(waDe(t.id))}:TECF?{nome:TECF.nome||'Técnico',fone:TECF.wa&&!(TECOC&&TECOC(''))?foneFmt(TECF.wa):''}:null};
function contatosRider(){const sh=S_().show,tec=tecSom(),dn=DONO();
  return [`<div><small>Produção${S_().marcaNome?' · '+esc(S_().marcaNome):''}</small><b>${esc(dn.nome)}</b> · ${esc(foneFmt(waDe(dn.id)))}${marcaTxt()?`<br>${esc(marcaTxt())}`:''}</div>`,
    `<div><small>Quem opera o som</small>${tec?`<b>${esc(tec.nome)}</b>${tec.fone?' · '+esc(tec.fone):''}`:'A confirmar'}</div>`].join('')}
const titRid=()=>String(S_().show.banda||'').trim()||String(S_().show.nome||'').trim();
const tamBanda=()=>{const n=titRid().length,lim=S_().logo?9:12;return Math.max(14,Math.min(26,Math.round(26*lim/Math.max(lim,n))))};
function riderCab(){const sh=S_().show; // cabeçalho da folha 1 (também é a prévia em Sua marca)
  return `<div class="rtop"><span class="fo">Folha 1</span><span>local, contatos e equipamento</span><span class="ve">${esc(verTxt())}</span>${CALM()}</div>
    <div class="rh">${S_().logo?`<img class="logo" src="${S_().logo}" alt="">`:''}<div class="rt"><div class="rk">Rider técnico</div><div class="t" style="font-size:${tamBanda()}pt">${esc(titRid())}</div><div class="s">${esc([String(sh.banda||'').trim()?sh.nome:'',sh.data].filter(Boolean).join(' · '))}</div>${localCurto()?`<div class="s2">${esc(localCurto())}</div>`:''}</div><div class="rc">${contatosRider()}</div></div>`}
function riderHtml(J){ // 11/12 (Etapa 2): só o rider (sem botões): vai para o palco-nucleo.js
  J=J||juntar();const sh=S_().show,tec=tecSom();
  const forma=EQ_().filter(p=>okF(p.id)).map(p=>`<li><b>${esc(p.nome)}</b> · ${esc(okF(p.id).fs.filter(fn=>fn!=='Produtor'||prodAprov(p.id)).map(fnLab).join(', ').toLowerCase())}</li>`).join('');
  const micList=Object.keys(J.mics).map(k=>`${esc(k)} ×${J.mics[k]}`).join(' · ');
  const pedList=Object.keys(J.ped).map(k=>`${k.toLowerCase()} ×${J.ped[k]}`).join(' · ');
  const regN=new Set(J.can.filter(c=>c.reg).map(c=>c.quem));let n=0;const H=(t,sm)=>`<h3><i>${String(++n).padStart(2,'0')}</i>${t}${sm?`<small>${sm}</small>`:''}</h3>`;
  const kpi=[...(hPass()?[['Passagem',esc(hPass())]]:[]),[!showHor()&&EVH?'Evento':'Show',esc(showHor()||EVH||'—')],['Canais',`${J.can.length} de ${sh.entradas}`],['Retornos',sh.retM==='nada'?'Sem retorno':`${J.vias.length} de ${sh.vias} vias`],['Tomadas',`${tomRid()} · ${esc(String(sh.volt).replace(/\s*\(.*\)/,''))}`]];
  return `<div class="rider">
    ${riderCab()}
    <div class="kpi" style="grid-template-columns:repeat(${kpi.length},1fr)">${kpi.map(([l,v])=>`<div><small>${l}</small><b>${v}</b></div>`).join('')}</div>
    ${H('Local e formação')}
    <div class="two"><div><div class="lb">Local</div><p>${esc(sh.local)}</p><p>${[hCheg()&&'Chegada '+hCheg(),hPass()&&'Passagem '+hPass(),EVH&&'Evento '+EVH,showHor()&&'Show '+showHor()].filter(Boolean).map(esc).join(' · ')}</p>${sh.publico?`<p><b>Público:</b> ${esc(sh.publico)}</p>`:''}${ambTxt()?`<p><b>Ambiente:</b> ${esc(ambTxt())}</p>`:''}${palcoTxt()?`<p><b>Palco:</b> ${esc(palcoTxt())}</p>`:''}${sh.carga?`<p><b>Carga e descarga:</b> ${esc(sh.carga)}</p>`:''}${acessoTxt()?`<p><b>Acesso ao palco:</b> ${esc(acessoTxt())}</p>`:''}${sh.contato?`<p><b>Contato no local:</b> ${esc(sh.contato)}${sh.contatoWa?' · '+foneFmt(sh.contatoWa):''}</p>`:''}</div>
      <div><div class="lb">Formação</div>${forma?`<ul>${forma}</ul>`:'<p>—</p>'}</div></div>
    <div class="blk">${H('Equipamentos',`mesa com ${sh.entradas} entradas e ${sh.vias} vias de retorno`)}${equipTabela(1)}</div>
    <div class="two blk"><div>${H('Energia')}<p>${tomMin()?`A banda precisa de, no mínimo, ${plural(tomMin(),'tomada','tomadas')} no palco.`:`${J.tomTot} tomadas no palco (${J.tom.map(t=>`${esc(t.quem)} ${t.n}`).join(', ')}${J.tom.length?', ':''}som ${sh.tomSis}).`}</p><p>Voltagem: ${esc(sh.volt)}. Energia estável e aterrada.</p>${distTxt()?`<p>Tomada mais próxima: ${esc(distTxt())}.</p>`:''}</div><div>${H('Camarim e alimentação')}<p>${esc(camTxt())}</p>${sh.alim?`<p>${esc(sh.alim)}</p>`:''}<p>${EQ_().length} pessoas na equipe${(C=>C.S.length?' · '+C.S.length+' sem restrições':'')(camPes())}</p>${camPes().R.map(x=>`<p><b>${esc(x[0])}:</b> ${esc(x[1])}</p>`).join('')}${camPed().length?`<p style="margin-top:1.5mm"><b>Pedidos para o camarim</b></p>${camPed().map(x=>`<p>• ${esc(x)}</p>`).join('')}`:''}</div></div>
    <div class="nova"><div class="rtop r2"><span class="fo">Folha 2</span><b class="bd">${esc(sh.banda)}</b><span>${esc(sh.nome)} · ${esc(sh.data)}</span><span class="ve">${esc(verTxt())}</span>${CALM()}</div>
      <div class="rh2">${tec?`<span>Som: <b>${esc(tec.nome)}</b>${tec.fone?' · '+esc(tec.fone):''}</span>`:''}<span>Produção: <b>${esc(DONO().nome)}</b> · ${esc(foneFmt(waDe(DONO().id)))}</span></div>
      ${H('Input list',`${J.can.length} canais`)}${J.can.length?`<table><thead><tr><th>#</th><th>Instrumento / voz</th><th>Microfone / DI</th><th>Pedestal</th><th>48V</th><th>Obs.</th></tr></thead><tbody>${J.can.map((c,i)=>`<tr><td class="n">${i+1}</td><td><b>${esc(c.fonte)}</b></td><td>${esc(c.lig)}</td><td>${esc(c.ped)}</td><td>${c.p48?'●':''}</td><td>${esc(String(c.obs||'').slice(0,90))}</td></tr>`).join('')}</tbody></table>`:'<p>(preencher as fichas)</p>'}</div>
    <div class="blk mapbox${J.can.length<=16?' mg':J.can.length<=20?' mm':''}">${H('Mapa de palco')}${mapaSvg(J,1)}${legenda(1,J.can.some(c=>c.reg),temFone())}</div>
    <div class="two blk"><div>${H('Monitores / retornos')}${J.vias.map((v,i)=>`<p><b>Via ${i+1}</b> · ${esc(v.quem)}: ${esc(v.tipo)}${regN.has(v.quem)?' + <b>mic de regência</b>':''}</p>`).join('')||(sh.retM==='nada'?'<p>Sem retorno neste show.</p>':'<p>—</p>')}${[...regN].filter(q=>!J.vias.some(v=>v.quem===q)).map(q=>`<p><b>Mic de regência</b> · ${esc(q)}</p>`).join('')}${regN.size?'<p><small>Mic de regência: só nos in-ears, não vai para o P.A.</small></p>':''}</div><div>${H('Para o técnico separar')}<p><b>Microfones:</b> ${micList||'—'}</p><p><b>DIs:</b> ${J.n.di} · <b>Phantom 48V:</b> ${plural(J.n.p48,'canal','canais')}</p><p><b>Pedestais:</b> ${pedList||'—'}</p></div></div>
    ${(sh.evItens||[]).length?`<div class="blk">${H('Exigências do evento','não são da banda')}<table><tr><th>Item</th><th>Mesa</th><th>Ligação</th><th>Detalhe</th><th>Quem fornece</th></tr>${sh.evItens.map(x=>`<tr><td><b>${esc(x.txt||'Item sem nome')}</b></td><td>${+x.ch?plural(+x.ch,'canal','canais'):'—'}</td><td>${esc(+x.ch?x.lig||'A definir':'')}</td><td>${esc(x.obs||'')}</td><td>${esc(x.q==='contratante'?'Contratante':quemRider(x.q))}</td></tr>`).join('')}</table></div>`:''}
  </div>`;
}
const LIBS={h2c:'https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js',pdf:'https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js'};
const carregar=u=>new Promise((ok,er)=>{if(document.querySelector(`script[src="${u}"]`)&&(window.html2canvas&&u===LIBS.h2c||window.jspdf&&u===LIBS.pdf))return ok();const sc=document.createElement('script');sc.src=u;sc.onload=ok;sc.onerror=()=>er(new Error('sem internet'));document.head.appendChild(sc)});
const libsPdf=()=>Promise.all([window.html2canvas?0:carregar(LIBS.h2c),window.jspdf?0:carregar(LIBS.pdf)]);
const pdfNome=()=>{const sh=S_().show;return ('Rider '+(sh.banda||'')+' '+(sh.nome||'')+' '+String(sh.data||'').replace(/\//g,'-')).replace(/[\\/:*?"<>|]+/g,'').replace(/\s+/g,' ').trim()+'.pdf'};
// onde cada folha A4 começa e termina (o PDF e a tela usam o mesmo corte). box = o rider com 186 mm de largura
function riderCortes(box){
    const R0=box.getBoundingClientRect(),mm=R0.width/186,pgH=275*mm; // A4: 210×297 menos as margens (12 dos lados, 10 em cima, 12 embaixo), igual à impressão
    const top=e=>e.getBoundingClientRect().top-R0.top,bot0=e=>e.getBoundingClientRect().bottom-R0.top,bot=e=>Math.max(bot0(e),...[...e.querySelectorAll('*')].map(bot0)); // o fundo é o do elemento mais baixo (a legenda passa um pouco do bloco)
    // pedaços que não se partem: cada filho do rider; na folha 2 cada filho dela; tabela longa linha a linha
    const un=[];const pega=(el,brk)=>{const L=[...el.children];L.forEach((c,i)=>{if(c.classList.contains('nova'))return pega(c,true);
      const tb=c.tagName==='TABLE'?c:null;if(tb&&bot(tb)-top(tb)>pgH*.5){[...tb.querySelectorAll('tr')].forEach((tr,j)=>un.push({t:j?top(tr):top(tb),b:bot(tr),brk:brk&&i===0&&j===0}));return}
      un.push({t:top(c),b:bot(c),brk:brk&&i===0,vt:Math.min(...[c,...c.querySelectorAll('*')].filter(e=>!e.children.length||/^(svg|table|img)$/i.test(e.tagName)).map(top))})})}; // vt = onde começa o que se vê
    pega(box.firstElementChild,false);
    // h3 fica com o que vem depois
    const pags=[];let ini=0;un.forEach((u,i)=>{if(!pags.length){pags.push([ini=0,u.b]);return}const pg=pags[pags.length-1];
      if(u.brk||u.b-ini>pgH*1.04){ // até 4% a mais cabe: a folha encolhe um pouco (como a impressão faz)
      const prev=un[i-1];const h3=prev&&!prev.brk&&prev.b-prev.t<12*mm&&pg[1]===prev.b&&prev.t>ini?prev:null;
        if(h3){pg[1]=h3.t;ini=h3.t}else ini=Math.max(u.t,prev?prev.b:0);pags.push([ini,u.b,h3?h3.vt:u.vt])}else pg[1]=Math.max(pg[1],u.b)});
    return {pags,mm,pgH,R0}}
async function riderPdf(){
  const src=document.querySelector('.rzoom:not(.rprev) .rider');if(!src)return null;await libsPdf();
  const box=document.createElement('div');box.className='pdfbox';box.innerHTML='<div class="rider">'+src.innerHTML.replace(/\bcm(\d+)\b/g,'qcm$1')+'</div>';document.body.appendChild(box);
  try{
    if(document.fonts&&document.fonts.ready)await document.fonts.ready;
    await Promise.all([...box.querySelectorAll('img')].map(im=>im.complete?0:new Promise(r=>{im.onload=im.onerror=r})));
    const {pags,mm,R0}=riderCortes(box);
    const cv=await html2canvas(box,{scale:2.4,backgroundColor:'#fff',logging:false,useCORS:true}),k=cv.width/R0.width;
    const {jsPDF}=window.jspdf,pdf=new jsPDF({unit:'mm',format:'a4',compress:true});
    pags.forEach(([a,b],i)=>{const c=document.createElement('canvas'),h=Math.ceil((b-a)*k);c.width=cv.width;c.height=h;const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,h);g.drawImage(cv,0,Math.max(0,Math.floor(a*k)),cv.width,h,0,0,cv.width,h);const vt=pags[i][2];if(i&&vt>a){g.fillStyle='#fff';g.fillRect(0,0,cv.width,Math.max(0,(vt-a-.4*mm)*k))} // folha que continua: o vão de cima fica limpo (o html2canvas desenha a legenda uns pixels abaixo)
      if(i)pdf.addPage();const hm=h/k/mm,es=Math.min(1,275/hm);pdf.addImage(c.toDataURL('image/jpeg',.9),'JPEG',12+186*(1-es)/2,10,186*es,hm*es);pdf.setFontSize(7);pdf.setTextColor(136);pdf.text('pág. '+(i+1)+' de '+pags.length,198,290,{align:'right'})});
    pdf.setProperties({title:pdfNome().replace(/\.pdf$/,''),creator:'Calisto · Modo Evento'});
    return new File([pdf.output('blob')],pdfNome(),{type:'application/pdf'});
  }finally{box.remove()}
}

G.PalcoNucleo = {
  usar(o) { if (o.S) _S = o.S; if (o.EQUIPE) _E = o.EQUIPE; if (o.SET) _L = o.SET; },
  quemIds, temQuem, quemTxt, levaObj, levaPoe, levaItens, levaFalta, levaDe, distTxt, camPes, igDe, marcaDet, marcaPoe, CADA,
  poeTecF, poeTecOc, tecSom, foneProd, foneFalta, podeCasa, levaCasa, levaDet,
  subDetalhe, viuHora, tecAprov, tecPed, ampSim, ampQuem, ampCasa, blAvisos, BL_PROD, nuvemCampos, nuvemDe, nuvemPoe, nuvemTiraRec,
  carimbar, substituidos, subResolve, limpaVelho, ocu, icDe, posDe, mapaVale,
  ACESSO, ACOPLA, camPed, AMB, BATMIC, FUNC_NOME, MAPIC, FONEI, temFone, adminDe, funcDe, BOLT, BX_ASAI, BX_LIN, CALM, CAMS, COLCHEIA, COLN, CORDAS, CORDA_CAP, CRED_CAMPOS, DONO, EV_SUG, FUNCS, GRP, GT_ASAI, GT_LIN, GT_SAI, INST, INSTI, LIBS, MESAS, MIC3, MICPED, OBI_G, OBI_PH, OBS_PH, P, RETN, RETOP, ROT_QUEM, ROT_SUG, ROT_TIPO, TEC_SUG, TOCA, acessoTxt, ambTxt, palcoTxt, lugDe, ajustesDe, poeHorEv, SISN, SISG, sisDe, sisPoe, sisTem, sisComo, sisFalta, sisQuem, tomMin, tomRid, batKit, batN, batSet, backline, blocoSet, blocosPl, brl, bxLig, cajMic, camTxt, canEd, carregar, contatosRider, cordaNome, credFalta, credVal, dig, dtxt, edCanais, ehMic, equipTabela, esc, extTxt, fichaDe, fnLab, foneFmt, gtLig, hCheg, hPass, hhmm, instDe, itensFicha, juntar, legenda, libsPdf, ligDe, linhas, listaDe, localCurto, mapaItens, mapaSvg, marcoH, minTom, money, musicos, obsEquipe, obsInst, okF, pdfNome, percDec, percOutras, percPlano, permsDe, plural, primeiro, prodAprov, prodCache, prodPed, prodSt, quemNome, quemRider, regDe, regentes, retDe, riderCab, riderCortes, riderHtml, riderPdf, rotItens, showHor, sisOk, tamBanda, temBaterista, temCajon, tfmt, tmin, toca, tomDe, tomTotal, verChave, verTxt, vozQ, waDe
};
})(typeof window !== 'undefined' ? window : globalThis);
