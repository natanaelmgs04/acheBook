// acheBook — interface da biblioteca. JavaScript puro, sem framework (mesmo padrão das outras marcas).
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
import { createArc } from './shelf-arc.js';
import { net, tablet } from './net.js';
const reader = tablet ? await import('./reader.js') : null;

const PAGE = 400;

async function api(path, opts = {}) {
  const r = await net(path, { ...opts, headers: { ...(opts.body && !(opts.body instanceof Blob) && typeof opts.body === 'string' ? { 'Content-Type': 'application/json' } : {}), ...opts.headers } });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.error || 'Algo deu errado. Tente de novo.'), data);
  return data;
}
const send = (path, method, body) => api(path, { method, body: JSON.stringify(body) });

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  // como popover, o aviso fica por cima da ficha aberta (reabrir o põe na frente de novo)
  if (t.matches(':popover-open')) t.hidePopover();
  t.showPopover();
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.classList.remove('show'); setTimeout(() => { if (!t.classList.contains('show') && t.matches(':popover-open')) t.hidePopover(); }, 400); }, 3200);
}

// ---------- capas ----------
// Livro sem foto ganha capa de tecido com filete dourado, como as encadernações antigas.
const CLOTHS = [
  ['#2E4A3B', '#EFE4CC', '#D9B871'], ['#5C1E28', '#F1E7D0', '#D9B871'], ['#1F2A4A', '#EFE4CC', '#D9B871'],
  ['#6B4A2B', '#F3E9D2', '#E2C88A'], ['#2F3B45', '#EDE3CC', '#C9B27A'], ['#7A2E2E', '#F3E9D2', '#E2C88A'],
  ['#E6DCC6', '#2A2A35', '#8A6A1F'], ['#3B2F4A', '#EFE4CC', '#D9B871'], ['#2B4F5C', '#EFE4CC', '#D9B871'],
];
function hash(s) { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; }
function coverHTML(b) {
  const src = tablet && b.cover ? tablet.coverNow(b.cover) : b.cover;
  if (b.cover) return `<div class="art"><img ${src ? `src="${esc(src)}"` : `data-cover="${esc(b.cover)}"`} alt="" loading="lazy" decoding="async"></div>`;
  const [cloth, letter, gold] = CLOTHS[hash(b.title + (b.authors || '')) % CLOTHS.length];
  const author = (b.authors || '').split(';')[0].trim();
  return `<div class="art"><div class="gen-cover" style="--cloth:${cloth};--letter:${letter};--gold:${gold}">${author ? `<span class="a">${esc(author)}</span>` : ''}<span class="orn"></span><span class="t">${esc(b.title)}</span><span class="orn"></span></div></div>`;
}
const firstAuthor = (b) => (b.authors || '').split(';').map((s) => s.trim()).filter(Boolean).join(', ');

// ---------- estado ----------
const state = { show: localStorage.getItem('achebook-show') || 'arco', q: '', field: '', exact: [], kind: '', sort: 'recentes', offset: 0, items: [], total: 0, aiMode: false, aiReady: false, aiProvider: null, why: null };

// ---------- navegação ----------
function show(view) {
  $$('.view').forEach((v) => v.classList.toggle('is-on', v.dataset.view === view));
  $$('.nav-btn').forEach((b) => { const on = b.dataset.view === view; b.classList.toggle('is-on', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  if (view === 'importar') loadSources();
  if (view === 'ajustes') loadSettings();
  if (view === 'biblioteca') refresh();
  window.scrollTo({ top: 0 });
}
$$('.nav-btn').forEach((b) => b.addEventListener('click', () => show(b.dataset.view)));

$('#theme').addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
  document.documentElement.dataset.theme = next;
  localStorage.setItem('achebook-theme', next);
});

// ---------- estante ----------
async function stats() {
  const s = await api('/api/stats');
  $('#n-all').textContent = s.total;
  $('#n-fis').textContent = s.fisicos;
  $('#n-dig').textContent = s.digitais;
  $('#n-fav').textContent = s.favoritos;
  if (tablet) $('#n-tab').textContent = s.tablet;
  return s;
}

function marks(b) {
  const here = tablet?.isHere(b.id) ? ', no tablet' : '';
  const tag = b.status === 'sumiu' ? '<span class="tag gone">sumiu da pasta</span>' : b.kind === 'digital' ? `<span class="tag">${esc((b.file_type || 'digital').toUpperCase())}${here}</span>` : '';
  const mark = b.motivo || state.exact.includes(b.id) ? '<span class="ribbon" aria-hidden="true"></span>' : '';
  return `${mark}${b.favorite ? '<span class="fav-dot" aria-hidden="true">★</span>' : ''}${tag}`;
}
function bookCard(b) {
  const why = b.motivo ? `<p class="book-why">${esc(b.motivo)}</p>` : '';
  return `<button class="book" data-id="${b.id}" aria-label="${esc(b.title)}${b.authors ? ', de ' + esc(firstAuthor(b)) : ''}">
    <span class="book-cover">${marks(b)}${coverHTML(b)}</span>
    <span class="book-meta"><span class="book-title">${esc(b.title)}</span><span class="book-author">${esc(firstAuthor(b) || 'Autor desconhecido')}</span>${why}</span>
  </button>`;
}

// Lombada desenhada para a estante curva. A cor vem da capa (quando há foto) ou do tecido sorteado.
const coverTone = new Map();
function spineHTML(b) {
  const [cloth, letter, gold] = CLOTHS[hash(b.title + (b.authors || '')) % CLOTHS.length];
  const tone = coverTone.get(b.id);
  const author = (b.authors || '').split(';')[0].trim().split(/\s+/).pop() || '';
  return `<div class="spine" style="--cloth:${tone?.bg || cloth};--letter:${tone?.fg || letter};--gold:${gold}"><span class="st">${esc(b.title)}</span><span class="sa">${esc(author)}</span></div>`;
}
function arcCoverHTML(b) { return `${marks(b)}${coverHTML(b)}`; }

// lê a cor média da foto da capa (uma vez por livro) para pintar a lombada do mesmo tom
function sampleTone(b) {
  if (!b.cover || coverTone.has(b.id)) return;
  coverTone.set(b.id, null);
  const img = new Image();
  img.onload = () => {
    try {
      const c = Object.assign(document.createElement('canvas'), { width: 8, height: 12 });
      const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(img, 0, 0, 8, 12);
      const d = g.getImageData(0, 0, 8, 12).data;
      let r = 0, gg = 0, bl = 0;
      for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; bl += d[i + 2]; }
      const n = d.length / 4;
      r = Math.round((r / n) * 0.8); gg = Math.round((gg / n) * 0.8); bl = Math.round((bl / n) * 0.8);
      const light = 0.299 * r + 0.587 * gg + 0.114 * bl > 150;
      coverTone.set(b.id, { bg: `rgb(${r},${gg},${bl})`, fg: light ? '#1B1F3B' : '#F3E9D2' });
      const i = state.items.indexOf(b);
      if (i >= 0) arc.refresh(i);
    } catch { /* capa de outro site sem permissão: fica o tecido */ }
  };
  if (tablet) tablet.coverUrl(b.cover).then((u) => { img.src = u; }, () => coverTone.delete(b.id));
  else img.src = b.cover;
}

// ---------- a estante curva ----------
const arc = createArc($('#arc'), {
  renderSpine: spineHTML,
  renderCover: arcCoverHTML,
  onChange: (i, dir) => caption(i, dir),
  onOpen: (b, el) => openBook(b.id, el),
});
$('#arc-prev').addEventListener('click', () => arc.step(-1));
$('#arc-next').addEventListener('click', () => arc.step(1));
$('#cap-open').addEventListener('click', () => { const b = state.items[arc.index]; if (b) openBook(b.id, arc.coverOf(arc.index)); });
$('#ruler').addEventListener('click', (e) => {
  const r = e.currentTarget.getBoundingClientRect();
  arc.go(((e.clientX - r.left) / r.width) * (state.items.length - 1));
});

// a legenda troca deslizando dentro de uma máscara, na direção em que a estante andou
function swap(el, html, dir) {
  const old = [...el.children];
  const span = document.createElement('p');
  span.className = el.dataset.cls;
  span.innerHTML = html;
  el.append(span);
  if (reduceMotion || !dir) { old.forEach((o) => o.remove()); return; }
  const opts = { duration: 650, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'both' };
  span.animate([{ transform: `translateY(${dir * 105}%)` }, { transform: 'none' }], opts);
  old.forEach((o) => o.animate([{ transform: getComputedStyle(o).transform === 'none' ? 'none' : getComputedStyle(o).transform }, { transform: `translateY(${-dir * 105}%)` }], opts).finished.then(() => o.remove()));
}
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
function caption(i, dir) {
  const b = state.items[i];
  if (!b) return;
  const kind = b.kind === 'digital' ? (b.status === 'sumiu' ? 'arquivo sumiu da pasta' : `digital, ${esc((b.file_type || 'arquivo').toUpperCase())}`) : 'de papel';
  const meta = [b.year, (b.subjects || '').split(/[;,]/)[0].trim(), kind].filter(Boolean).map(esc).join(' — ');
  const exact = state.exact.includes(b.id) ? '<b>É este.</b> ' : '';
  swap($('#cap-t'), esc(b.title), dir);
  swap($('#cap-a'), esc(firstAuthor(b) || 'Autor não informado'), dir);
  swap($('#cap-m'), b.motivo ? `<span class="cap-why">${esc(b.motivo)}</span>` : `${exact}${meta}`, dir);
  $('#arc-prev').disabled = i <= 0;
  $('#arc-next').disabled = i >= state.items.length - 1;
  $('#cap-open').setAttribute('aria-label', `Ver a ficha de ${b.title}`);
  for (let k = Math.max(0, i - 6); k <= Math.min(state.items.length - 1, i + 6); k++) sampleTone(state.items[k]);
}

function ruler() {
  const n = state.items.length;
  const step = Math.max(1, Math.ceil(n / 120));
  let html = '';
  for (let i = 0; i < n; i += step) html += `<i class="${i % (step * 5) === 0 ? 'major' : ''}" style="left:${n > 1 ? (i / (n - 1)) * 100 : 0}%"></i>`;
  $('#ruler-ticks').innerHTML = html;
  $('#ruler-a').textContent = n ? '1' : '';
  $('#ruler-b').textContent = n > 1 ? `${n} livros` : '';
}

const FIELD_NAMES = { titulo: 'título', autor: 'autor', assunto: 'assunto', editora: 'editora', isbn: 'ISBN' };
const plain = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const nLivros = (n) => (n === 1 ? '1 livro' : `${n} livros`);

function answer() {
  const { q, field, total, exact, items } = state;
  const box = $('#answer');
  let line = '';
  let sub = '';
  let tone = 'yes';
  if (!q) {
    tone = 'all';
    line = '';
  } else if (!total) {
    tone = 'no';
    line = field === 'isbn' ? 'Esse ISBN não está na sua estante.' : field ? `Você não tem nenhum livro com ${FIELD_NAMES[field] === 'editora' ? 'a editora' : 'o ' + FIELD_NAMES[field]} “${q}”.` : `Você não tem nenhum livro com “${q}”.`;
    sub = field === 'isbn' ? 'Confira os números no verso do livro, perto do código de barras.' : 'Confira a grafia, tente só uma palavra ou procure em Tudo.';
  } else if (field === 'autor' || (!field && !exact.length && total === items.length && items.every((b) => plain(`${b.authors} ${b.contributors || ''}`).includes(plain(q))))) {
    const who = items.flatMap((b) => (b.authors || '').split(';').concat((b.contributors || '').split(';'))).map((a) => a.trim()).find((a) => plain(a).includes(plain(q))) || q;
    line = total === 1 ? `Você tem 1 livro de ${who}.` : `Você tem ${total} livros de ${who}.`;
  } else if (exact.length) {
    const first = items.find((b) => b.id === exact[0]);
    const rest = total - exact.length;
    const kinds = new Set(items.filter((b) => exact.includes(b.id)).map((b) => b.kind));
    line = exact.length === 1 ? `Sim, você tem “${first.title}”.` : kinds.size > 1 ? `Sim, você tem “${first.title}”, de papel e digital.` : `Sim, você tem ${exact.length} exemplares de “${first.title}”.`;
    sub = rest > 0 ? `E mais ${nLivros(rest)} ${rest === 1 ? 'parecido' : 'parecidos'} logo depois.` : '';
  } else if (field === 'assunto') {
    line = `Você tem ${nLivros(total)} sobre “${q}”.`;
  } else if (field === 'editora') {
    line = `Você tem ${nLivros(total)} da editora “${q}”.`;
  } else if (field === 'titulo' || field === 'isbn') {
    tone = 'near';
    line = `Nenhum com esse ${FIELD_NAMES[field]} exato, mas achei ${nLivros(total)} ${total === 1 ? 'parecido' : 'parecidos'}.`;
  } else {
    line = `Achei ${nLivros(total)} com “${q}”.`;
  }
  box.className = `answer ${tone}`;
  document.body.classList.toggle('answer-on', Boolean(line));
  $('#answer-line').textContent = line;
  $('#answer-sub').textContent = sub;
  $('#result-count').textContent = line || (total ? `Sua estante tem ${nLivros(total)}.` : '');
}

function setShow(mode) {
  state.show = mode;
  localStorage.setItem('achebook-show', mode);
  $$('.view-btn').forEach((v) => { const on = v.dataset.show === mode; v.classList.toggle('is-on', on); v.setAttribute('aria-checked', on); });
  renderShelves();
}
$$('.view-btn').forEach((v) => v.addEventListener('click', () => setShow(v.dataset.show)));

function renderShelves(keepId = null) {
  const view = $('.view[data-view=biblioteca]');
  const grid = state.show === 'grade';
  view.classList.toggle('lib-grid', grid);
  view.classList.toggle('lib-empty', !state.items.length);
  $('#shelves').hidden = !grid;
  if (grid) $('#shelves').innerHTML = state.items.map(bookCard).join('');
  else {
    ['#cap-t', '#cap-a', '#cap-m'].forEach((id) => { $(id).innerHTML = ''; });
    const at = keepId ? state.items.findIndex((b) => b.id === keepId) : -1;
    arc.setItems(state.items, at > 0 ? at : 0);
    ruler();
  }
  $('#more').hidden = Boolean(state.why) || state.items.length >= state.total;
  const empty = $('#empty');
  empty.hidden = state.items.length > 0;
  if (!state.items.length) {
    if (state.q || state.kind) {
      empty.innerHTML = state.q
        ? (state.aiReady && !state.why ? '<p>Não lembra o título certo? Escolha <strong>Descrever</strong> e conte do que o livro fala.</p>' : '')
        : '<h2>Nenhum livro neste filtro.</h2><p>Escolha Todos para ver a estante inteira.</p>';
      empty.hidden = !empty.innerHTML;
    } else {
      empty.innerHTML = '<h2>A estante ainda está vazia.</h2><p>Escolha a planilha dos livros de papel e a pasta dos livros digitais. Depois disso, tudo o que mudar nelas aparece aqui sozinho.</p><div class="row"><button class="btn ink" data-go="importar">Escolher planilha e pasta</button></div>';
    }
  }
  if (!state.why) answer();
}

$('#empty').addEventListener('click', (e) => {
  const go = e.target.closest('[data-go]')?.dataset.go;
  if (go === 'importar') show('importar');
  if (go === 'novo') openForm();
});

let reqSeq = 0;
async function refresh({ append = false, keep = false } = {}) {
  const keepId = keep && state.show !== 'grade' ? state.items[arc.index]?.id : null;
  const seq = ++reqSeq;
  if (!append) state.offset = 0;
  const params = new URLSearchParams({ limit: PAGE, offset: state.offset });
  if (state.q) params.set('q', state.q);
  if (state.q && state.field) params.set('field', state.field);
  if (state.kind === 'fav') params.set('favorite', '1');
  else if (state.kind) params.set('kind', state.kind);
  params.set('sort', state.q && state.sort === 'recentes' ? 'relevancia' : state.sort);
  const res = await api(`/api/books?${params}`);
  if (seq !== reqSeq) return; // chegou uma busca mais nova
  state.why = null;
  $('#ai-answer').hidden = true;
  state.total = res.total;
  if (!append) state.exact = res.exact || [];
  state.items = append ? state.items.concat(res.items) : res.items;
  renderShelves(keepId);
  stats();
}

let typing;
$('#q').addEventListener('input', (e) => {
  state.q = e.target.value.trim();
  if (state.aiMode) return; // na IA, só busca ao apertar Enter
  clearTimeout(typing);
  typing = setTimeout(() => refresh(), 160);
});
$('#seek-form').addEventListener('submit', (e) => {
  e.preventDefault();
  if (state.aiMode) askAI();
  else refresh();
});
$('#more').addEventListener('click', () => { state.offset += PAGE; refresh({ append: true }); });
$('#sort').addEventListener('change', (e) => { state.sort = e.target.value; refresh(); });
$$('.kind').forEach((c) => c.addEventListener('click', () => {
  $$('.kind').forEach((x) => { x.classList.toggle('is-on', x === c); x.setAttribute('aria-checked', x === c); });
  state.kind = c.dataset.kind;
  refresh();
}));

// ---------- busca por IA ----------
const AI_NAME = () => (state.aiProvider === 'gemini' ? 'Gemini' : 'Claude');
const PLACEHOLDERS = {
  '': 'Título, autor, assunto, editora ou ISBN',
  titulo: 'O título do livro, como “O Peregrino”',
  autor: 'O nome do autor, como “Lewis” ou “Spurgeon”',
  assunto: 'Um assunto, como “oração” ou “devocional”',
  editora: 'A editora, como “Mundo Cristão”',
  isbn: 'Os números do ISBN, com ou sem traços',
};
const HINTS = {
  '': '',
  titulo: 'Diz se você tem este livro.',
  autor: 'Mostra todos os livros que você tem dele.',
  assunto: 'Mostra todos os livros sobre o assunto.',
  editora: 'Mostra todos os livros da editora.',
  isbn: 'Diz se você tem este livro, pelo código.',
};
const HINT = () => HINTS[state.field] || '';
function pickField(field) {
  const ai = field === 'ia';
  $$('.field').forEach((f) => { const on = f.dataset.field === field; f.classList.toggle('is-on', on); f.setAttribute('aria-selected', on); });
  if (ai !== state.aiMode) setAIMode(ai);
  if (ai) return;
  state.field = field;
  $('#q').placeholder = PLACEHOLDERS[field];
  $('#q').inputMode = field === 'isbn' ? 'numeric' : 'text';
  $('#seek-hint').textContent = HINT();
  $('#q').focus();
  refresh();
}
function setAIMode(on) {
  state.aiMode = on;
  $('.seek-box').classList.toggle('ai-on', on);
  $('#seek-go').hidden = !on;
  $('#q').placeholder = on ? 'Conte do que o livro fala: “aquele livro antigo de um monge sobre seguir Jesus”' : PLACEHOLDERS[state.field];
  $('#seek-hint').textContent = on ? `Escreva do jeito que você lembra e aperte Procurar. Quem procura é a IA (${AI_NAME()}).` : HINT();
  $('#q').focus();
  if (on) { $('#answer-line').textContent = ''; $('#answer-sub').textContent = ''; }
}
$$('.field').forEach((f) => f.addEventListener('click', () => {
  if (f.dataset.field === 'ia' && !state.aiReady) { toast('Para descrever o livro, ligue a busca por IA em Ajustes.'); return; }
  pickField(f.dataset.field);
}));

async function askAI() {
  const q = $('#q').value.trim();
  if (!q) return;
  const box = $('#ai-answer');
  box.hidden = false;
  box.className = 'ai-answer loading';
  box.textContent = 'Procurando na sua biblioteca…';
  try {
    const r = await send('/api/search/ai', 'POST', { q });
    box.className = 'ai-answer';
    box.textContent = r.resposta;
    state.why = true;
    state.exact = [];
    state.items = r.items;
    state.total = r.items.length;
    renderShelves();
    $('#answer').className = `answer ${r.items.length ? 'yes' : 'no'}`;
    $('#answer-line').textContent = r.items.length ? (r.items.length === 1 ? `Deve ser “${r.items[0].title}”.` : `O mais provável é “${r.items[0].title}”.`) : 'A IA não achou esse livro na sua estante.';
    $('#answer-sub').textContent = r.items.length > 1 ? `Separei mais ${nLivros(r.items.length - 1)} que podem ser, do mais ao menos provável.` : '';
  } catch (err) {
    box.className = 'ai-answer';
    box.textContent = err.message;
  }
}

// ---------- ficha do livro ----------

function fact(label, value) { return value ? `<div><dt>${label}</dt><dd>${esc(value)}</dd></div>` : ''; }
function fmtIsbn(i) { return i && i.length === 13 ? `${i.slice(0, 3)}-${i.slice(3, 5)}-${i.slice(5, 9)}-${i.slice(9, 12)}-${i.slice(12)}` : i; }
function fmtSize(n) { return n ? (n > 1048576 ? `${(n / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(n / 1024))} KB`) : ''; }

async function openBook(id, fromEl = null) {
  const b = await api(`/api/books/${id}`);
  const dlg = $('#sheet');
  const where = b.kind === 'digital'
    ? `<div class="where${b.status === 'sumiu' ? ' gone' : ''}"><div><strong>${b.status === 'sumiu' ? 'O arquivo não está mais na pasta' : `Você tem este livro em ${esc((b.file_type || 'arquivo').toUpperCase())}${b.file_size ? ', ' + fmtSize(b.file_size) : ''}`}</strong><span>${esc(b.file_path || 'sem arquivo ligado')}</span></div></div>`
    : '<div class="where"><div><strong>Você tem este livro, de papel.</strong></div></div>';
  const pub = [b.publisher, b.place, b.year].filter(Boolean).join(', ');
  const phys = [b.edition ? `${b.edition} edição` : '', b.pages ? `${b.pages} páginas` : '', b.volume ? `volume ${b.volume}` : ''].filter(Boolean).join(', ');
  const canOpen = b.kind === 'digital' && b.file_path && b.status !== 'sumiu';
  const browserOk = ['pdf', 'txt'].includes(b.file_type);
  const line = (html) => (html ? `<div class="line"><div>${html}</div></div>` : '');
  $('#sheet-body').innerHTML = `
    <button class="close-x" data-close>Fechar</button>
    <span class="sheet-brand">acheBook</span>
    <div class="detail">
      <div class="detail-text">
        ${line(`<h2 id="sheet-title">${esc(b.title)}</h2>`)}
        ${b.subtitle ? line(`<p class="sub">${esc(b.subtitle)}</p>`) : ''}
        ${line(`<p class="by">${b.authors ? `de <strong>${esc(firstAuthor(b))}</strong>` : 'Autor não informado'}${b.contributors ? `, com ${esc(b.contributors)}` : ''}</p>`)}
        ${line(where)}
        ${line(`<dl class="facts">${fact('Publicação', pub)}${fact('Descrição física', phys)}${fact('ISBN', fmtIsbn(b.isbn))}${fact('Assuntos', b.subjects)}</dl>`)}
        ${b.description ? line(`<p class="synopsis">${esc(b.description)}</p>`) : ''}
        ${b.notes ? line(`<p class="notes">${esc(b.notes)}</p>`) : ''}
        ${line(`<div class="detail-actions">
          ${tablet ? tabletActions(b, canOpen) : canOpen ? (browserOk ? `<a class="btn ink" href="/api/books/${b.id}/file" target="_blank" rel="noopener">Abrir o livro</a>` : `<button class="btn ink" data-act="open">Abrir o livro</button>`) : ''}
          ${canOpen && !tablet ? '<button class="btn ghost" data-act="reveal">Mostrar na pasta</button>' : ''}
          <button class="btn ghost" data-act="fav" aria-pressed="${Boolean(b.favorite)}">${b.favorite ? '★ Favorito' : '☆ Favoritar'}</button>
          <button class="btn ghost" data-act="enrich">Completar pela internet</button>
          ${b.kind === 'fisico' || canOpen ? '<button class="btn ghost" data-act="edit">Corrigir</button><button class="btn danger" data-act="remove">Excluir</button>' : ''}
        </div>`)}
        ${line(`<p class="sheet-note">${b.kind === 'digital' ? 'Este livro está na sua pasta. Corrigir muda o nome do arquivo, e excluir tira o arquivo da pasta.' : 'Este livro está na sua planilha. Corrigir e excluir mudam a linha dele na planilha.'}</p>`)}
      </div>
      <div class="detail-cover">
        ${coverHTML(b)}
        <div class="cover-actions">
          <label class="btn ghost small">Trocar capa<input type="file" accept="image/*" ${tablet ? '' : 'capture="environment"'} hidden data-cover-file></label>
        </div>
      </div>
    </div>`;
  dlg.dataset.id = b.id;
  const wasOpen = dlg.open;
  if (!wasOpen) dlg.showModal();
  dlg.scrollTop = 0;
  if (wasOpen || reduceMotion) return;
  // a folha cresce a partir da capa
  const from = fromEl || $(`.book[data-id="${b.id}"] .art`);
  const r = from?.getBoundingClientRect();
  const start = r && r.width ? `inset(${r.top}px ${innerWidth - r.right}px ${innerHeight - r.bottom}px ${r.left}px round 3px)` : 'inset(50% 50% 50% 50% round 3px)';
  dlg._from = from;
  dlg.animate([{ clipPath: start }, { clipPath: 'inset(0 0 0 0 round 0)' }], { duration: 1050, easing: 'cubic-bezier(.76,0,.18,1)' });
  $$('.line > div', dlg).forEach((el, i) => el.animate([{ transform: 'translateY(110%)' }, { transform: 'none' }], { duration: 900, delay: 620 + i * 75, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' }));
  $('.detail-cover', dlg).animate([{ clipPath: 'inset(100% 0 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], { duration: 1100, delay: 520, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' });
}

function closeSheet() {
  const dlg = $('#sheet');
  if (!dlg.open) return;
  const from = dlg._from?.isConnected ? dlg._from : null;
  const r = from?.getBoundingClientRect();
  if (reduceMotion || !r || !r.width) { dlg.close(); return; }
  dlg.animate([{ clipPath: 'inset(0 0 0 0 round 0)' }, { clipPath: `inset(${r.top}px ${innerWidth - r.right}px ${innerHeight - r.bottom}px ${r.left}px round 3px)` }], { duration: 850, easing: 'cubic-bezier(.76,0,.18,1)', fill: 'forwards' })
    .finished.then((a) => { dlg.close(); a.cancel(); });
}
$('#sheet').addEventListener('cancel', (e) => { e.preventDefault(); closeSheet(); });

$('#shelves').addEventListener('click', (e) => {
  const card = e.target.closest('.book');
  if (card) openBook(card.dataset.id);
});

$('#sheet').addEventListener('click', async (e) => {
  const dlg = $('#sheet');
  if (e.target.closest('[data-close]')) return closeSheet();
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (!act) return;
  const id = dlg.dataset.id;
  try {
    if (act === 'open' || act === 'reveal') {
      await api(`/api/books/${id}/open${act === 'reveal' ? '?pasta=1' : ''}`, { method: 'POST' });
      toast(act === 'open' ? 'Abrindo o livro no programa do computador…' : 'Abrindo a pasta…');
    }
    if (act === 'ler') await readBook(id, e.target.closest('[data-act]'));
    if (act === 'soltar') { await tablet.removeFile(id); toast('Tirado do tablet. Continua no computador.'); openBook(id); refresh({ keep: true }); }
    if (act === 'edit') openForm(null, await api(`/api/books/${id}`));
    if (act === 'remove') await removeBook(await api(`/api/books/${id}`));
    if (act === 'fav') {
      const b = await api(`/api/books/${id}`);
      await send(`/api/books/${id}`, 'PUT', { favorite: b.favorite ? 0 : 1 });
      toast(b.favorite ? 'Tirado dos favoritos.' : 'Guardado nos favoritos.');
      openBook(id); refresh({ keep: true });
    }
    if (act === 'enrich') {
      toast('Procurando capa e dados…');
      const r = await api(`/api/books/${id}/enrich`, { method: 'POST' });
      toast(r.found.length ? 'Pronto! Completei o que faltava.' : 'Não achei nada novo para este livro.');
      openBook(id); refresh({ keep: true });
    }
  } catch (err) { toast(err.message); }
});

$('#sheet').addEventListener('change', async (e) => {
  if (!e.target.matches('[data-cover-file]')) return;
  const file = e.target.files[0];
  if (!file) return;
  const id = $('#sheet').dataset.id;
  const blob = await shrinkImage(file);
  await api(`/api/books/${id}/cover`, { method: 'POST', body: blob, headers: { 'Content-Type': 'image/jpeg' } });
  toast('Capa trocada.');
  openBook(id); refresh();
});

// ---------- ler no tablet ----------
function tabletActions(b, canOpen) {
  if (!canOpen) return '';
  const here = tablet.isHere(b.id);
  const label = !reader.CAN_READ.includes(b.file_type) ? 'Abrir em outro aplicativo' : !here ? `Baixar e ler${b.file_size ? ` (${fmtSize(b.file_size)})` : ''}` : reader.placeOf(b.id) ? 'Continuar lendo' : 'Ler';
  return `<button class="btn ink" data-act="ler">${label}</button>${here ? '<button class="btn ghost" data-act="soltar">Tirar do tablet</button>' : ''}`;
}
async function readBook(id, btn) {
  const b = await api(`/api/books/${id}`);
  let blob = await tablet.fileOf(id);
  if (!blob) {
    const label = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Baixando…';
    try { blob = await tablet.download(id, (p) => { btn.textContent = p === null ? 'Baixando…' : `Baixando… ${p}%`; }); } finally { btn.disabled = false; btn.textContent = label; }
    refresh({ keep: true });
    // a pessoa pode ter fechado a ficha enquanto baixava: não abre o livro por cima
    if (!btn.isConnected || !$('#sheet').open) { toast(`“${b.title}” já está no tablet.`); return; }
  }
  if (reader.CAN_READ.includes(b.file_type)) await reader.openReader(b, blob, { onAwake: tablet.keepAwake });
  else await tablet.openOutside(b, blob);
}
addEventListener('ache:leitura', (e) => { if ($('#sheet').open) openBook(e.detail); });

// ---------- excluir ----------
async function removeBook(b) {
  const text = b.kind === 'digital'
    ? `Excluir “${b.title}”? O arquivo sai da pasta dos livros digitais. Uma cópia fica guardada no computador, em livros-excluidos.`
    : `Excluir “${b.title}”? A linha dele sai da planilha. Antes, o acheBook guarda uma cópia da planilha.`;
  if (!(await confirmBox(text))) return;
  let r = null;
  try { r = await api(`/api/books/${b.id}/fonte`, { method: 'DELETE' }); } catch (err) {
    if (!err.rows) throw err;
    if (!(await confirmBox(`“${b.title}” aparece em ${err.rows} linhas da planilha. Excluir todas?`))) return;
    r = await api(`/api/books/${b.id}/fonte?todas=1`, { method: 'DELETE' });
  }
  if (tablet) { await tablet.removeFile(b.id); reader.forgetPlace(b.id); }
  ownChange = Date.now();
  $('#sheet').close();
  toast(`“${b.title}” saiu da estante.`);
  await afterChange();
}

async function shrinkImage(file) {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 800 / img.width);
  const c = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * scale), height: Math.round(img.height * scale) });
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.86));
}

function confirmBox(text, yes = 'Excluir') {
  const d = $('#confirm');
  $('#confirm-text').textContent = text;
  $('#confirm-yes').textContent = yes;
  $('#confirm-yes').className = yes === 'Excluir' ? 'btn danger' : 'btn ink';
  d.showModal();
  return new Promise((r) => d.addEventListener('close', () => r(d.returnValue === 'sim'), { once: true }));
}

// ---------- adicionar livro: vai para a planilha ou para a pasta ----------
const form = $('#book-form');
const FORM_FIELDS = ['isbn', 'title', 'subtitle', 'authors', 'contributors', 'publisher', 'place', 'year', 'edition', 'pages', 'volume', 'subjects', 'notes'];
let sources = { sheet: {}, folder: {} };
let bookFile = null;
const baseName = (p) => String(p || '').split(/[\\/]/).pop();

let editing = null; // livro sendo corrigido, ou null quando é um livro novo
function setKind(kind) {
  form.dataset.kind = kind;
  form.querySelector(`input[name=kind][value=${kind}]`).checked = true;
  const dest = kind === 'fisico' ? sources.sheet.path : sources.folder.path;
  $('#form-dest').innerHTML = kind === 'fisico'
    ? (dest ? `Vai ganhar uma linha nova na planilha <b>${esc(baseName(dest))}</b> e aparecer na estante.` : 'Primeiro escolha a planilha dos livros em Planilha e pasta.')
    : (dest ? `O arquivo vai ser copiado para a pasta <b>${esc(baseName(dest))}</b> e aparecer na estante.` : 'Primeiro escolha a pasta dos livros digitais em Planilha e pasta.');
  $('#form-save').textContent = kind === 'fisico' ? 'Adicionar na planilha' : 'Copiar para a pasta';
  $('#form-save').disabled = !dest;
  if (editing) {
    $('#form-dest').innerHTML = kind === 'fisico' ? `A correção vai para a planilha <b>${esc(baseName(dest))}</b>.` : `O arquivo <b>${esc(baseName(editing.file_path))}</b> vai mudar de nome na pasta.`;
    $('#form-save').textContent = 'Salvar correção';
  }
}

async function openForm(kind = 'fisico', book = null) {
  editing = book;
  if (book) kind = book.kind;
  form.reset();
  form.classList.toggle('is-edit', Boolean(book));
  $('#form-title').textContent = book ? 'Corrigir livro' : 'Adicionar livro';
  bookFile = null;
  showFile();
  $('#form-error').textContent = '';
  $('#isbn-msg').textContent = '';
  sources = await api('/api/sources').catch(() => sources);
  $('#subfolder').innerHTML = `<option value="">Direto na pasta, sem assunto</option>${(sources.folder.subfolders || []).map((f) => `<option>${esc(f)}</option>`).join('')}`;
  if (book) {
    for (const f of FORM_FIELDS) form.elements[f].value = book[f] ?? '';
    // no livro digital, a primeira pasta do assunto é a subpasta onde ele está
    if (kind === 'digital') { const sub = String(book.subjects || '').split(', ')[0]; if ((sources.folder.subfolders || []).includes(sub)) form.elements.subfolder.value = sub; }
  }
  setKind(kind);
  $('#form-dlg').showModal();
  form.elements[kind === 'fisico' && !book ? 'isbn' : 'title'].focus();
}
$('#add-book').addEventListener('click', () => openForm());
form.addEventListener('change', (e) => { if (e.target.name === 'kind') setKind(e.target.value); });
$('#form-dlg').addEventListener('click', (e) => { if (e.target === e.currentTarget || e.target.closest('[data-close]')) $('#form-dlg').close(); });

function showFile() {
  $('#file-drop').classList.toggle('has-file', Boolean(bookFile));
  $('#file-name').textContent = bookFile ? bookFile.name : tablet ? 'Toque para escolher o arquivo do livro' : 'Solte o arquivo do livro aqui';
  $('#file-sub').textContent = bookFile ? `${(bookFile.size / 1048576).toFixed(1).replace('.', ',')} MB. ${tablet ? 'Toque' : 'Clique'} para trocar.` : tablet ? 'PDF, EPUB e outros' : 'ou clique para escolher (PDF, EPUB e outros)';
}
function pickFile(f) {
  if (!f) return;
  bookFile = f;
  showFile();
  // o nome do arquivo costuma dizer título e autor: "Autor - Título (Ano).pdf"
  if (!form.elements.title.value) {
    let base = f.name.replace(/\.[^.]+$/, '').replace(/_+/g, ' ').trim();
    const y = base.match(/[([]\s*(1[4-9]\d\d|20\d\d)\s*[)\]]/);
    if (y) { form.elements.year.value ||= y[1]; base = base.replace(y[0], '').trim(); }
    const parts = base.split(/\s+[-–—]\s+/);
    if (parts.length >= 2 && parts[0].split(' ').length <= 5) { form.elements.authors.value ||= parts[0]; form.elements.title.value = parts.slice(1).join(' - '); } else form.elements.title.value = base;
  }
}
$('#book-file').addEventListener('change', (e) => pickFile(e.target.files[0]));
const fileDrop = $('#file-drop');
['dragenter', 'dragover'].forEach((ev) => fileDrop.addEventListener(ev, (e) => { e.preventDefault(); fileDrop.classList.add('over'); }));
['dragleave', 'drop'].forEach((ev) => fileDrop.addEventListener(ev, (e) => { e.preventDefault(); fileDrop.classList.remove('over'); }));
fileDrop.addEventListener('drop', (e) => pickFile(e.dataTransfer.files[0]));

$('#isbn-fill').addEventListener('click', async () => {
  const isbn = form.elements.isbn.value.trim();
  const msg = $('#isbn-msg');
  if (!isbn) { msg.textContent = 'Digite o ISBN primeiro.'; return; }
  msg.textContent = 'Procurando…';
  try {
    const info = await api(`/api/lookup/isbn/${encodeURIComponent(isbn)}`);
    let n = 0;
    for (const f of ['title', 'subtitle', 'authors', 'publisher', 'place', 'year', 'pages', 'subjects']) {
      if (info[f] && !form.elements[f].value) { form.elements[f].value = info[f]; n++; }
    }
    msg.textContent = n ? `Achei! Preenchi ${n} ${n === 1 ? 'campo' : 'campos'}. Confira e salve.` : 'Achei o livro, mas os campos já estavam preenchidos.';
  } catch (err) { msg.textContent = err.message; }
});

let ownChange = 0;
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const kind = form.dataset.kind;
  const data = {};
  for (const f of FORM_FIELDS) data[f] = form.elements[f].value.trim();
  const err = $('#form-error');
  err.textContent = '';
  if (kind === 'digital' && !bookFile && !editing) { err.textContent = 'Escolha o arquivo do livro.'; return; }
  if (!data.title) { err.textContent = 'Escreva pelo menos o título do livro.'; form.elements.title.focus(); return; }
  const btn = $('#form-save');
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = editing ? 'Salvando…' : kind === 'fisico' ? 'Gravando na planilha…' : 'Copiando o arquivo…';
  try {
    let r;
    if (editing) {
      const id = editing.id;
      const body = kind === 'fisico' ? data : { title: data.title, authors: data.authors, year: data.year, subfolder: form.elements.subfolder.value };
      await send(`/api/books/${id}/fonte`, 'PUT', body);
      ownChange = Date.now();
      $('#form-dlg').close();
      toast(kind === 'fisico' ? 'Correção gravada na planilha.' : 'Correção gravada no nome do arquivo.');
      await afterChange();
      openBook(id);
      return;
    }
    if (kind === 'fisico') {
      r = await net('/api/sheet/add', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }).then(async (x) => ({ status: x.status, ...(await x.json()) }));
      if (r.status === 409 && r.duplicate) {
        if (!(await confirmBox(`${r.error} Quer adicionar outro exemplar mesmo assim?`, 'Adicionar mesmo assim'))) return;
        r = await send('/api/sheet/add', 'POST', { ...data, force: true });
      } else if (r.error) throw new Error(r.error);
    } else {
      const enc = encodeURIComponent;
      r = await api('/api/folder/add', { method: 'POST', body: bookFile, headers: { 'x-filename': enc(bookFile.name), 'x-title': enc(data.title), 'x-authors': enc(data.authors), 'x-year': enc(data.year), 'x-subfolder': enc(form.elements.subfolder.value) } });
    }
    ownChange = Date.now();
    $('#form-dlg').close();
    toast(kind === 'fisico' ? `“${data.title}” entrou na planilha e na estante.` : `“${data.title}” foi para a pasta e para a estante.`);
    await afterChange();
    if (r.book?.id) openBook(r.book.id);
    if (kind === 'digital') pdfCovers();
    setTimeout(() => refresh(), 4000); // a capa costuma chegar logo depois
  } catch (ex) { err.textContent = ex.message; }
  finally { btn.disabled = false; btn.textContent = label; }
});

// ---------- planilha e pasta ----------
const hhmm = (iso) => (iso ? new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '');
async function loadSources() {
  sources = await api('/api/sources').catch(() => sources);
  const line = (src, noun, empty) => {
    if (!src.path) return { cls: '', html: empty };
    if (src.error) return { cls: 'err', html: `<span class="live"></span>${esc(src.error)}` };
    const warn = src.warning ? `<small class="src-warn">${esc(src.warning)}</small>` : '';
    return { cls: src.warning && !src.count ? 'warn' : '', html: `<span class="live"></span><b>${esc(baseName(src.path))}</b>${tablet ? '<br>' : `<small class="src-path">${esc(src.path)}</small>`}${src.count} ${src.count === 1 ? noun[0] : noun[1]} na estante${src.at ? `, conferido às ${hhmm(src.at)}` : ''}. Mudou lá, muda aqui.${warn}` };
  };
  const a = line(sources.sheet, ['livro de papel', 'livros de papel'], 'Nenhuma planilha escolhida ainda. Clique em Escolher a planilha.');
  const b = line(sources.folder, ['livro digital', 'livros digitais'], 'Nenhuma pasta escolhida ainda. Clique em Escolher a pasta.');
  $('#sheet-status').className = `src-status ${a.cls}`; $('#sheet-status').innerHTML = a.html;
  $('#folder-status').className = `src-status ${b.cls}`; $('#folder-status').innerHTML = b.html;
  const none = !sources.sheet.path && !sources.folder.path;
  $('#h-imp').textContent = none ? 'Onde estão seus livros?' : 'Planilha e pasta';
  $('#imp-lead').textContent = none
    ? 'Escolha a planilha dos livros de papel e a pasta dos livros digitais. É só uma vez: depois, o que mudar nelas aparece na estante sozinho.'
    : 'Os livros de papel vêm da sua planilha e os digitais, da sua pasta. O acheBook fica de olho nas duas: o que mudar lá aparece na estante sozinho.';
  $('[data-pick=sheet] .pick-label').textContent = sources.sheet.path ? 'Trocar de planilha' : 'Escolher a planilha';
  $('[data-pick=folder] .pick-label').textContent = sources.folder.path ? 'Trocar de pasta' : 'Escolher a pasta';
}
$('#src-sheet').addEventListener('click', (e) => { if (e.target.closest('[data-add]')) openForm('fisico'); if (e.target.closest('[data-pick]')) openPicker('sheet'); });
$('#src-folder').addEventListener('click', (e) => { if (e.target.closest('[data-add]')) openForm('digital'); if (e.target.closest('[data-pick]')) openPicker('folder'); });

let pickMode = 'sheet';
let picking = false;
async function chosen(mode, path) {
  ownChange = Date.now();
  await loadSources();
  toast(mode === 'sheet' ? `Pronto. A estante agora segue a planilha ${baseName(path)}.` : `Pronto. A estante agora segue a pasta ${baseName(path)}.`);
  afterChange();
  if (mode === 'folder') pdfCovers();
  watchCovers();
}
// Abre a janela normal do Explorador de Arquivos do Windows, que mostra tudo: nuvem, outros discos, rede.
async function openPicker(mode) {
  if (picking) return;
  picking = true;
  pickMode = mode;
  $('#picker').hidden = true;
  const tile = $(`[data-pick=${mode}]`);
  tile.classList.add('over');
  const wait = $('#pick-wait');
  wait.hidden = false;
  wait.textContent = mode === 'sheet'
    ? 'A janela do Windows está abrindo na frente desta. Procure a planilha, clique nela e depois em Usar esta planilha.'
    : 'A janela do Windows está abrindo na frente desta. Entre na pasta dos livros digitais e clique em Usar esta pasta.';
  try {
    const r = await send('/api/pick', 'POST', { kind: mode });
    wait.hidden = true;
    if (!r.cancelled) await chosen(mode, r.path);
  } catch (err) {
    wait.hidden = true;
    if (/janela do Windows/.test(err.message)) showPathBox(mode);
    else toast(err.message);
  } finally { picking = false; tile.classList.remove('over'); }
}
// O navegador não diz de onde veio um arquivo solto aqui, então soltar também abre a janela do Windows
for (const tile of document.querySelectorAll('.pick-tile')) {
  tile.addEventListener('dragover', (e) => { e.preventDefault(); tile.classList.add('over'); });
  tile.addEventListener('dragleave', () => { if (!picking) tile.classList.remove('over'); });
  tile.addEventListener('drop', (e) => { e.preventDefault(); openPicker(tile.dataset.pick); });
}
// Plano B, se a janela do Windows não abrir: colar o caminho.
function showPathBox(mode) {
  $('#picker').hidden = false;
  $('#picker-title').textContent = mode === 'sheet' ? 'Onde está a planilha?' : 'Qual é a pasta dos livros digitais?';
  $('#picker-help').textContent = mode === 'sheet'
    ? 'A janela do Windows não abriu. No Explorador de Arquivos, clique na planilha com o botão direito, escolha Copiar como caminho e cole aqui.'
    : 'A janela do Windows não abriu. No Explorador de Arquivos, clique na pasta com o botão direito, escolha Copiar como caminho e cole aqui.';
  $('#picker-err').textContent = '';
  $('#picker-input').value = (mode === 'sheet' ? sources.sheet.path : sources.folder.path) || '';
  $('#picker-input').focus();
}
$('#picker-close').addEventListener('click', () => { $('#picker').hidden = true; });
$('#picker').addEventListener('submit', async (e) => {
  e.preventDefault();
  const p = $('#picker-input').value.trim().replace(/^"(.*)"$/, '$1');
  if (!p) return;
  const btn = $('#picker-use');
  btn.disabled = true;
  try {
    await send(pickMode === 'sheet' ? '/api/sources/sheet' : '/api/sources/folder', 'POST', { path: p });
    $('#picker').hidden = true;
    await chosen(pickMode, p);
  } catch (err) { $('#picker-err').textContent = err.message; }
  btn.disabled = false;
});

// ---------- a estante se atualiza sozinha ----------
let seenVersion = null;
async function afterChange() {
  stats();
  if ($('.view[data-view=biblioteca]').classList.contains('is-on')) await refresh({ keep: true });
  if ($('.view[data-view=importar]').classList.contains('is-on')) loadSources();
}
async function pollVersion() {
  if (document.hidden) return;
  const r = await api('/api/version').catch(() => null);
  if (!r) return;
  if (seenVersion !== null && r.version !== seenVersion) {
    const before = state.total;
    await afterChange();
    if (Date.now() - ownChange > 6000) {
      const diff = state.total - before;
      toast(diff > 0 ? `Chegou ${diff === 1 ? '1 livro novo' : `${diff} livros novos`} na estante.` : diff < 0 ? 'A estante foi atualizada: saiu livro da planilha ou da pasta.' : 'A estante foi atualizada.');
    }
    pdfCovers();
  }
  seenVersion = r.version;
}
setInterval(pollVersion, 3000);
document.addEventListener('visibilitychange', pollVersion);

// ---------- capas dos PDFs: a primeira página vira a capa (feito aqui no navegador) ----------
let pdfjs = null;
let pdfBusy = false;
async function pdfCovers() {
  if (pdfBusy || tablet) return; // no tablet isso baixaria todos os livros: as capas vêm prontas do computador
  pdfBusy = true;
  try {
    const { items } = await api('/api/books?kind=digital&limit=500&sort=recentes');
    const todo = items.filter((b) => b.file_type === 'pdf' && !b.cover && b.status !== 'sumiu');
    if (!todo.length) return;
    pdfjs ??= await import('/vendor/pdfjs/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.mjs';
    let done = 0;
    for (const b of todo) {
      try {
        const doc = await pdfjs.getDocument({ url: `/api/books/${b.id}/file`, disableAutoFetch: true, disableStream: false }).promise;
        const meta = await doc.getMetadata().catch(() => null);
        const page = await doc.getPage(1);
        const vp0 = page.getViewport({ scale: 1 });
        const vp = page.getViewport({ scale: 600 / vp0.width });
        const c = Object.assign(document.createElement('canvas'), { width: Math.round(vp.width), height: Math.round(vp.height) });
        await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
        const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
        await api(`/api/books/${b.id}/cover`, { method: 'POST', body: blob, headers: { 'Content-Type': 'image/jpeg' } });
        // Metadados do PDF completam autor e páginas quando o nome do arquivo não dizia
        const patch = {};
        const info = meta?.info || {};
        if (!b.authors && info.Author?.trim()) patch.authors = info.Author.trim();
        if (!b.pages && doc.numPages > 4) patch.pages = doc.numPages;
        if (Object.keys(patch).length) await send(`/api/books/${b.id}`, 'PUT', patch);
        doc.destroy();
      } catch { /* PDF protegido ou danificado: fica com a capa gerada */ }
      done++;
      if (done % 6 === 0 && $('.view[data-view=biblioteca]').classList.contains('is-on')) refresh();
    }
    if ($('.view[data-view=biblioteca]').classList.contains('is-on')) refresh();
  } finally { pdfBusy = false; }
}

let coverTimer;
function watchCovers() {
  clearInterval(coverTimer);
  const box = $('#covers-progress');
  coverTimer = setInterval(async () => {
    const s = await api('/api/enrich/status').catch(() => null);
    if (!s) return;
    if (s.total && (s.running || s.done < s.total)) {
      box.hidden = false;
      box.innerHTML = `Buscando capas e dados na internet: ${s.done} de ${s.total} (${s.found} capas encontradas)<div class="bar"><i style="width:${Math.round((s.done / s.total) * 100)}%"></i></div>`;
    } else {
      clearInterval(coverTimer);
      if (s.total) box.innerHTML = `Capas prontas: ${s.found} encontradas na internet. Os livros sem capa ganharam uma capa desenhada.`;
      if ($('.view[data-view=biblioteca]').classList.contains('is-on')) refresh();
    }
  }, 1500);
}

// ---------- configurações ----------
async function loadSettings() {
  if (tablet) await tabletSettings(); else tabletCard(await api('/api/tablet').catch(() => null));
  const c = await api('/api/config');
  state.aiReady = c.ai;
  state.aiProvider = c.aiProvider;
  const st = $('#ai-status');
  st.className = `status${c.ai ? ' on' : ''}`;
  st.textContent = c.ai ? `Ligada, usando ${c.aiProvider === 'gemini' ? 'o Gemini, do Google' : 'o Claude, da Anthropic'}.` : 'Desligada. Cole uma chave do Gemini (Google AI Studio) ou do Claude para ligar.';
  $('#ai-remove').hidden = !c.aiKeySaved;
}
// O desenho que a câmera do tablet lê: leva direto ao endereço, com o código dentro
let qrFor = null;
async function drawQr(link) {
  $('#tab-qr').hidden = !link;
  if (!link || qrFor === link) return;
  const { default: qrcode } = await import('/vendor/qrcode/qrcode.mjs');
  const q = qrcode(0, 'M');
  q.addData(link);
  q.make();
  const n = q.getModuleCount();
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
  $('#tab-qr').innerHTML = `<svg viewBox="-4 -4 ${n + 8} ${n + 8}" shape-rendering="crispEdges" aria-hidden="true"><path fill="#fff" d="M-4-4h${n + 8}v${n + 8}h-${n + 8}z"/><path fill="#000" d="${d}"/></svg>`;
  qrFor = link;
}
// No computador: ligar o tablet com um código
let cardTimer;
function tabletCard(t) {
  clearTimeout(cardTimer);
  if (!t) return;
  $('#tab-status').className = `status${t.on ? ' on' : ''}`;
  $('#tab-status').textContent = t.error || (t.on ? (t.devices.length ? 'Ligado na rede de casa.' : 'Esperando o tablet.') : 'Desligado.');
  const box = $('#tab-code');
  box.hidden = !t.code;
  if (t.code) {
    $('#tab-digits').textContent = `${t.code.value.slice(0, 3)} ${t.code.value.slice(3)}`;
    $('#tab-addr').textContent = t.addresses[0] || 'este computador está sem rede';
    drawQr(t.link).catch(() => {});
  }
  $('#tab-new').textContent = t.devices.length ? 'Ligar outro tablet' : 'Ligar um tablet';
  $('#tab-off').hidden = !t.on;
  $('#tab-list').innerHTML = t.devices.map((d) => `<li><span><b>${esc(d.name)}</b> desde ${new Date(d.since).toLocaleDateString('pt-BR')}</span><button class="btn ghost small" data-forget="${esc(d.id)}">Desligar este</button></li>`).join('');
  // enquanto o código está na tela, confere se o tablet já entrou
  if (t.code) cardTimer = setTimeout(async () => { if ($('.view[data-view=ajustes]').classList.contains('is-on')) tabletCard(await api('/api/tablet').catch(() => null)); }, 2500);
}
$('#tab-new').addEventListener('click', async () => { try { tabletCard(await api('/api/tablet/codigo', { method: 'POST' })); } catch (e) { toast(e.message); } });
$('#tab-off').addEventListener('click', async () => { if (await confirmBox('Desligar todos os tablets? Para usar de novo, será preciso digitar um código novo.', 'Desligar')) tabletCard(await api('/api/tablet/desligar', { method: 'POST' })); });
$('#tab-list').addEventListener('click', async (e) => { const id = e.target.closest('[data-forget]')?.dataset.forget; if (id) tabletCard(await api(`/api/tablet/aparelhos/${id}`, { method: 'DELETE' })); });

// No tablet: como está a ligação e quanto espaço os livros ocupam
async function tabletSettings() {
  const c = tablet.connection();
  const u = await tablet.usage();
  $('#here-status').className = `status${c.online ? ' on' : ''}`;
  $('#here-status').textContent = c.online ? `Ligado ao computador ${c.name}.` : 'O computador não está respondendo. Dá para consultar a estante e ler os livros baixados.';
  $('#here-files').textContent = u.count ? `${nLivros(u.count)} no tablet, ocupando ${fmtSize(u.size)}.` : 'Nenhum livro baixado ainda.';
}
function showConnection() {
  const on = tablet.connection().online;
  $('#conn').className = `conn tablet-only${on ? ' on' : ''}`;
  $('#conn').textContent = on ? 'Computador ligado' : 'Sem o computador';
}
if (tablet) {
  $('.top .logo').addEventListener('click', (e) => { e.preventDefault(); show('biblioteca'); });
  $('#book-file').removeAttribute('accept'); // o Android esconde EPUB e MOBI quando há filtro por extensão
  tablet.on('conexao', () => { showConnection(); if ($('.view[data-view=ajustes]').classList.contains('is-on')) tabletSettings(); });
  tablet.on('catalogo', (changed) => { if (!changed && $('.view[data-view=biblioteca]').classList.contains('is-on') && !state.why) refresh({ keep: true }); });
  $('#here-off').addEventListener('click', async () => { if (await confirmBox('Desligar este tablet do computador? Os livros baixados saem do tablet, mas continuam no computador.', 'Desligar')) tablet.disconnect(); });
  // botão Voltar do Android: fecha o que estiver aberto antes de sair
  window.acheVoltar = () => {
    if (reader.closeReader()) return true;
    const top = [...document.querySelectorAll('dialog[open]')].pop();
    if (top?.id === 'sheet') { closeSheet(); return true; }
    if (top && !top.classList.contains('pair')) { top.close(); return true; }
    if (!top && !$('.view[data-view=biblioteca]').classList.contains('is-on')) { show('biblioteca'); return true; }
    return false;
  };
}
$('#ai-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const key = $('#ai-key').value.trim();
  if (!key) return;
  await send('/api/config', 'PUT', { anthropicKey: key });
  $('#ai-key').value = '';
  toast('Chave salva neste computador.');
  loadSettings();
});
$('#ai-remove').addEventListener('click', async () => {
  await send('/api/config', 'PUT', { anthropicKey: '' });
  toast('Chave removida.');
  loadSettings();
});
$('#enrich-all').addEventListener('click', async () => {
  const r = await api('/api/enrich/all', { method: 'POST' });
  toast(r.queued ? `Procurando capas para ${r.queued} livros…` : 'Todos os livros já têm capa.');
  if (r.queued) watchCovers();
});

// Atalho: "/" vai para a busca
document.addEventListener('keydown', (e) => {
  const el = e.target instanceof Element ? e.target : document.body;
  const typing = el.closest('input, textarea, select, dialog');
  const onShelf = !typing && state.show !== 'grade' && $('.view[data-view=biblioteca]').classList.contains('is-on');
  if (onShelf && e.key === 'ArrowLeft') { e.preventDefault(); arc.step(-1); return; }
  if (onShelf && e.key === 'ArrowRight') { e.preventDefault(); arc.step(1); return; }
  if (onShelf && e.key === 'Enter' && !el.closest('button, a')) { const b = state.items[arc.index]; if (b) openBook(b.id, arc.coverOf(arc.index)); return; }
  if (e.key === '/' && !typing) { e.preventDefault(); $('#q').focus(); }
});

// ---------- início ----------
(async () => {
  if (tablet) { await tablet.ready; showConnection(); }
  await loadSettings().catch(() => {});
  const params = new URLSearchParams(location.search);
  if (params.get('campo')) pickField(params.get('campo'));
  if (params.get('q')) { $('#q').value = params.get('q'); state.q = params.get('q'); }
  await refresh();
  sources = await api('/api/sources').catch(() => sources);
  const firstTime = !sources.sheet.path && !sources.folder.path && !state.total;
  if (params.get('ver') === 'importar' || firstTime) show('importar');
  if (params.get('ver') === 'novo') openForm(params.get('tipo') === 'digital' ? 'digital' : 'fisico');
  pollVersion();
  if (params.get('livro')) openBook(params.get('livro'));
  if (params.get('ia') && state.aiReady) { pickField('ia'); $('#q').value = params.get('ia'); askAI(); }
  pdfCovers();
  const s = await api('/api/enrich/status');
  if (s.running) watchCovers();
})();
