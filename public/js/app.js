// acheBook — interface da biblioteca. JavaScript puro, sem framework (mesmo padrão das outras marcas).
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PAGE = 48;

async function api(path, opts = {}) {
  const r = await fetch(path, { ...opts, headers: { ...(opts.body && !(opts.body instanceof Blob) && typeof opts.body === 'string' ? { 'Content-Type': 'application/json' } : {}), ...opts.headers } });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || 'Algo deu errado. Tente de novo.');
  return data;
}
const send = (path, method, body) => api(path, { method, body: JSON.stringify(body) });

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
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
  if (b.cover) return `<div class="art"><img src="${esc(b.cover)}" alt="" loading="lazy" decoding="async"></div>`;
  const [cloth, letter, gold] = CLOTHS[hash(b.title + (b.authors || '')) % CLOTHS.length];
  const author = (b.authors || '').split(';')[0].trim();
  return `<div class="art"><div class="gen-cover" style="--cloth:${cloth};--letter:${letter};--gold:${gold}">${author ? `<span class="a">${esc(author)}</span>` : ''}<span class="orn"></span><span class="t">${esc(b.title)}</span><span class="orn"></span></div></div>`;
}
const firstAuthor = (b) => (b.authors || '').split(';').map((s) => s.trim()).filter(Boolean).join(', ');

// ---------- estado ----------
const state = { q: '', field: '', exact: [], kind: '', sort: 'recentes', offset: 0, items: [], total: 0, aiMode: false, aiReady: false, aiProvider: null, why: null };

// ---------- navegação ----------
function show(view) {
  $$('.view').forEach((v) => v.classList.toggle('is-on', v.dataset.view === view));
  $$('.nav-btn').forEach((b) => { const on = b.dataset.view === view; b.classList.toggle('is-on', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  if (view === 'importar') loadFolder(null);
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
  return s;
}

function bookCard(b) {
  const tag = b.status === 'sumiu' ? '<span class="tag gone">sumiu da pasta</span>' : b.kind === 'digital' ? `<span class="tag">${esc((b.file_type || 'digital').toUpperCase())}</span>` : '';
  const why = b.motivo ? `<p class="book-why">${esc(b.motivo)}</p>` : '';
  const exact = state.exact.includes(b.id);
  const mark = b.motivo || exact ? '<span class="ribbon" aria-hidden="true"></span>' : '';
  return `<button class="book${exact ? ' is-exact' : ''}" data-id="${b.id}" aria-label="${esc(b.title)}${b.authors ? ', de ' + esc(firstAuthor(b)) : ''}">
    <span class="book-cover">${mark}${b.favorite ? '<span class="fav-dot" aria-hidden="true">★</span>' : ''}${tag}${coverHTML(b)}</span>
  </button>`;
}
function bookCaption(b) {
  const why = b.motivo ? `<p class="book-why">${esc(b.motivo)}</p>` : '';
  return `<div class="book-meta"><div class="book-title">${esc(b.title)}</div><div class="book-author">${esc(firstAuthor(b) || 'Autor desconhecido')}</div>${why}</div>`;
}

// Quantos livros cabem numa prateleira, para montar as fileiras com a tábua embaixo
function perShelf() {
  const el = $('#shelves');
  const probe = document.createElement('div');
  probe.style.cssText = 'position:absolute;visibility:hidden;width:var(--bw);height:var(--gap)';
  el.append(probe);
  const bw = probe.getBoundingClientRect().width;
  const gap = probe.getBoundingClientRect().height;
  probe.remove();
  const inner = el.clientWidth - 2 * parseFloat(getComputedStyle(document.documentElement).fontSize) * 1.2;
  return Math.max(2, Math.floor((inner + gap) / (bw + gap)));
}

const FIELD_NAMES = { titulo: 'título', autor: 'autor', assunto: 'assunto', editora: 'editora', isbn: 'ISBN' };
const plain = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const nLivros = (n) => (n === 1 ? '1 livro' : `${n} livros`);

// A frase que responde: você tem ou não tem?
function answer() {
  const { q, field, total, exact, items } = state;
  const box = $('#answer');
  let line = '';
  let sub = '';
  let tone = 'yes';
  if (!q) {
    tone = 'all';
    line = state.kind ? '' : total ? `Sua estante tem ${nLivros(total)}.` : '';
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
  $('#answer-line').textContent = line;
  $('#answer-sub').textContent = sub;
  $('#result-count').textContent = line;
}

function renderShelves() {
  const shelves = $('#shelves');
  const n = perShelf();
  state.perShelf = n;
  let html = '';
  for (let i = 0; i < state.items.length; i += n) {
    const row = state.items.slice(i, i + n);
    html += `<div class="shelf${row.length === n ? ' full' : ''}"><div class="shelf-books">${row.map(bookCard).join('')}</div><div class="plank" aria-hidden="true"></div><div class="shelf-caps">${row.map(bookCaption).join('')}</div></div>`;
  }
  shelves.innerHTML = html;
  $('#more').hidden = state.why || state.items.length >= state.total;
  const empty = $('#empty');
  empty.hidden = state.items.length > 0;
  if (!state.items.length) {
    if (state.q || state.kind) {
      empty.innerHTML = state.q
        ? (state.aiReady && !state.why ? '<p>Não lembra o título certo? Escolha <strong>Descrever</strong> e conte do que o livro fala.</p>' : '')
        : '<h2>Nenhum livro neste filtro.</h2><p>Escolha Todos para ver a estante inteira.</p>';
      empty.hidden = !empty.innerHTML;
    } else {
      empty.innerHTML = '<h2>A estante ainda está vazia.</h2><p>Traga a planilha dos livros de papel e a pasta dos digitais, ou cadastre um livro agora.</p><div class="row"><button class="btn brass" data-go="importar">Trazer meus livros</button><button class="btn ghost" data-go="novo">Adicionar um livro</button></div>';
    }
  }
  if (!state.why) answer();
}
new ResizeObserver(() => { if (state.items.length && perShelf() !== state.perShelf) renderShelves(); }).observe($('#shelves'));

$('#empty').addEventListener('click', (e) => {
  const go = e.target.closest('[data-go]')?.dataset.go;
  if (go === 'importar') show('importar');
  if (go === 'novo') openForm();
});

let reqSeq = 0;
async function refresh({ append = false } = {}) {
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
  renderShelves();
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
const HINT = 'Autor, assunto e editora mostram todos os livros que você tem deles. Título e ISBN dizem se você tem aquele livro.';
function pickField(field) {
  const ai = field === 'ia';
  $$('.field').forEach((f) => { const on = f.dataset.field === field; f.classList.toggle('is-on', on); f.setAttribute('aria-selected', on); });
  if (ai !== state.aiMode) setAIMode(ai);
  if (ai) return;
  state.field = field;
  $('#q').placeholder = PLACEHOLDERS[field];
  $('#q').inputMode = field === 'isbn' ? 'numeric' : 'text';
  $('#q').focus();
  refresh();
}
function setAIMode(on) {
  state.aiMode = on;
  $('.seek-box').classList.toggle('ai-on', on);
  $('#seek-go').hidden = !on;
  $('#q').placeholder = on ? 'Conte do que o livro fala: “aquele livro antigo de um monge sobre seguir Jesus”' : PLACEHOLDERS[state.field];
  $('#seek-hint').textContent = on ? `Escreva do jeito que você lembra e aperte Procurar. Quem procura é a IA (${AI_NAME()}).` : HINT;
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

async function openBook(id) {
  const b = await api(`/api/books/${id}`);
  const dlg = $('#sheet');
  const where = b.kind === 'digital'
    ? `<div class="where${b.status === 'sumiu' ? ' gone' : ''}"><div><strong>${b.status === 'sumiu' ? 'O arquivo não está mais na pasta' : `Você tem este livro em ${esc((b.file_type || 'arquivo').toUpperCase())}${b.file_size ? ', ' + fmtSize(b.file_size) : ''}`}</strong><span>${esc(b.file_path || 'sem arquivo ligado')}</span></div></div>`
    : '<div class="where"><div><strong>Você tem este livro, de papel.</strong></div></div>';
  const pub = [b.publisher, b.place, b.year].filter(Boolean).join(', ');
  const phys = [b.edition ? `${b.edition} edição` : '', b.pages ? `${b.pages} páginas` : '', b.volume ? `volume ${b.volume}` : ''].filter(Boolean).join(', ');
  const canOpen = b.kind === 'digital' && b.file_path && b.status !== 'sumiu';
  const browserOk = ['pdf', 'txt'].includes(b.file_type);
  $('#sheet-body').innerHTML = `
    <button class="icon-btn close-x" data-close aria-label="Fechar">✕</button>
    <div class="detail">
      <div class="detail-cover">
        ${coverHTML(b)}
        <div class="cover-actions">
          <label class="btn ghost small">Trocar capa<input type="file" accept="image/*" capture="environment" hidden data-cover-file></label>
        </div>
      </div>
      <div>
        <h2 id="sheet-title">${esc(b.title)}</h2>
        ${b.subtitle ? `<p class="sub">${esc(b.subtitle)}</p>` : ''}
        <p class="by">${b.authors ? `de <strong>${esc(firstAuthor(b))}</strong>` : 'Autor não informado'}${b.contributors ? `, com ${esc(b.contributors)}` : ''}</p>
        ${where}
        <dl class="facts">
          ${fact('Publicação', pub)}${fact('Descrição física', phys)}${fact('ISBN', fmtIsbn(b.isbn))}${fact('Assuntos', b.subjects)}
        </dl>
        ${b.description ? `<p class="synopsis">${esc(b.description)}</p>` : ''}
        ${b.notes ? `<p class="notes">${esc(b.notes)}</p>` : ''}
        <div class="detail-actions">
          ${canOpen ? (browserOk ? `<a class="btn brass" href="/api/books/${b.id}/file" target="_blank" rel="noopener">Abrir o livro</a>` : `<button class="btn brass" data-act="open">Abrir o livro</button>`) : ''}
          ${canOpen ? '<button class="btn ghost" data-act="reveal">Mostrar na pasta</button>' : ''}
          <button class="btn ghost" data-act="fav" aria-pressed="${Boolean(b.favorite)}">${b.favorite ? '★ Favorito' : '☆ Favoritar'}</button>
          <button class="btn ghost" data-act="edit">Editar</button>
          <button class="btn ghost" data-act="enrich">Completar pela internet</button>
          <span class="spacer"></span>
          <button class="btn danger" data-act="delete">Excluir</button>
        </div>
      </div>
    </div>`;
  dlg.dataset.id = b.id;
  if (!dlg.open) dlg.showModal();
}

$('#shelves').addEventListener('click', (e) => {
  const card = e.target.closest('.book');
  if (card) openBook(card.dataset.id);
});

$('#sheet').addEventListener('click', async (e) => {
  const dlg = $('#sheet');
  if (e.target === dlg || e.target.closest('[data-close]')) return dlg.close();
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (!act) return;
  const id = dlg.dataset.id;
  try {
    if (act === 'open' || act === 'reveal') {
      await api(`/api/books/${id}/open${act === 'reveal' ? '?pasta=1' : ''}`, { method: 'POST' });
      toast(act === 'open' ? 'Abrindo o livro no programa do computador…' : 'Abrindo a pasta…');
    }
    if (act === 'fav') {
      const b = await api(`/api/books/${id}`);
      await send(`/api/books/${id}`, 'PUT', { favorite: b.favorite ? 0 : 1 });
      toast(b.favorite ? 'Tirado dos favoritos.' : 'Guardado nos favoritos.');
      openBook(id); refresh();
    }
    if (act === 'edit') { dlg.close(); openForm(await api(`/api/books/${id}`)); }
    if (act === 'enrich') {
      toast('Procurando capa e dados…');
      const r = await api(`/api/books/${id}/enrich`, { method: 'POST' });
      toast(r.found.length ? 'Pronto! Completei o que faltava.' : 'Não achei nada novo para este livro.');
      openBook(id); refresh();
    }
    if (act === 'delete') {
      const b = await api(`/api/books/${id}`);
      if (await confirmBox(`Excluir “${b.title}” da biblioteca?${b.kind === 'digital' ? ' O arquivo continua no computador; só some do catálogo.' : ''}`)) {
        await api(`/api/books/${id}`, { method: 'DELETE' });
        dlg.close();
        toast('Livro excluído.');
        refresh();
      }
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

async function shrinkImage(file) {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 800 / img.width);
  const c = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * scale), height: Math.round(img.height * scale) });
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.86));
}

function confirmBox(text) {
  const d = $('#confirm');
  $('#confirm-text').textContent = text;
  d.showModal();
  return new Promise((r) => d.addEventListener('close', () => r(d.returnValue === 'sim'), { once: true }));
}

// ---------- formulário ----------
const form = $('#book-form');
const FORM_FIELDS = ['isbn', 'title', 'subtitle', 'authors', 'contributors', 'publisher', 'place', 'year', 'edition', 'pages', 'volume', 'file_path', 'subjects', 'description', 'notes'];

async function openForm(book = null) {
  form.reset();
  form.dataset.id = book?.id || '';
  $('#form-title').textContent = book ? 'Editar livro' : 'Adicionar livro';
  $('#form-save').textContent = book ? 'Salvar alterações' : 'Salvar livro';
  $('#form-error').textContent = '';
  $('#isbn-msg').textContent = '';
  for (const f of FORM_FIELDS) form.elements[f].value = book?.[f] ?? '';
  if (book?.isbn) form.elements.isbn.value = fmtIsbn(book.isbn);
  const kind = book?.kind || 'fisico';
  form.querySelector(`input[name=kind][value=${kind}]`).checked = true;
  form.dataset.kind = kind;
  $('#form-dlg').showModal();
  form.elements[book ? 'title' : 'isbn'].focus();
}
$('#add-book').addEventListener('click', () => openForm());
form.addEventListener('change', (e) => { if (e.target.name === 'kind') form.dataset.kind = e.target.value; });
$('#form-dlg').addEventListener('click', (e) => { if (e.target === e.currentTarget || e.target.closest('[data-close]')) $('#form-dlg').close(); });

$('#isbn-fill').addEventListener('click', async () => {
  const isbn = form.elements.isbn.value.trim();
  const msg = $('#isbn-msg');
  if (!isbn) { msg.textContent = 'Digite o ISBN primeiro.'; return; }
  msg.textContent = 'Procurando…';
  try {
    const info = await api(`/api/lookup/isbn/${encodeURIComponent(isbn)}`);
    let n = 0;
    for (const f of ['title', 'subtitle', 'authors', 'publisher', 'place', 'year', 'pages', 'subjects', 'description']) {
      if (info[f] && !form.elements[f].value) { form.elements[f].value = info[f]; n++; }
    }
    msg.textContent = n ? `Achei! Preenchi ${n} ${n === 1 ? 'campo' : 'campos'}. Confira e salve.` : 'Achei o livro, mas os campos já estavam preenchidos.';
  } catch (err) { msg.textContent = err.message; }
});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const data = { kind: form.dataset.kind };
  for (const f of FORM_FIELDS) data[f] = form.elements[f].value.trim();
  if (!data.title) { $('#form-error').textContent = 'Escreva pelo menos o título do livro.'; form.elements.title.focus(); return; }
  try {
    const id = form.dataset.id;
    const saved = id ? await send(`/api/books/${id}`, 'PUT', data) : await send('/api/books', 'POST', data);
    $('#form-dlg').close();
    toast(id ? 'Alterações salvas.' : `“${saved.title}” entrou na biblioteca.`);
    refresh();
    if (!id) setTimeout(() => refresh(), 4000); // a capa costuma chegar logo depois
  } catch (err) { $('#form-error').textContent = err.message; }
});

// ---------- importar planilha ----------
const FIELD_LABELS = {
  '': '— ignorar —', title: 'Título (ou título: subtítulo)', subtitle: 'Subtítulo', authors: 'Autoria', contributors: 'Coautores, tradutores…',
  publisher: 'Editora', place: 'Cidade', year: 'Ano', edition: 'Edição', pages: 'Páginas', volume: 'Volume ou tomo', isbn: 'ISBN',
  subjects: 'Assuntos', description: 'Sinopse', notes: 'Anotações', language: 'Idioma',
  pub: 'Dados de publicação (editora, cidade, ano)', fisica: 'Descrição física (edição, páginas, volume)',
};
let preview = null;

async function uploadSheet(file) {
  const box = $('#sheet-preview');
  box.hidden = false;
  box.innerHTML = '<p>Lendo a planilha…</p>';
  try {
    preview = await api('/api/import/sheet/preview', { method: 'POST', body: file, headers: { 'x-filename': encodeURIComponent(file.name) } });
    renderPreview();
  } catch (err) { box.innerHTML = `<div class="result-box err">${esc(err.message)}</div>`; }
}

function renderPreview() {
  const p = preview;
  const opts = (sel) => Object.entries(FIELD_LABELS).map(([v, l]) => `<option value="${v}" ${sel === v ? 'selected' : ''}>${l}</option>`).join('');
  $('#sheet-preview').innerHTML = `
    <h3>${esc(p.filename)}: ${p.total} ${p.total === 1 ? 'livro' : 'livros'}</h3>
    <p>Confira se cada coluna foi entendida certo. Se não, troque na lista.</p>
    <table class="map-table"><thead><tr><th>Coluna da planilha</th><th>O acheBook entende como</th></tr></thead><tbody>
      ${p.headers.map((h, i) => `<tr><td>${esc(h || `(coluna ${i + 1})`)}</td><td><select data-col="${i}">${opts(p.mapping[i] || '')}</select></td></tr>`).join('')}
    </tbody></table>
    <p><strong>Prévia</strong></p>
    <div class="sample">${p.sample.map((b) => `<div class="sample-card"><b>${esc(b.title)}${b.subtitle ? ': ' + esc(b.subtitle) : ''}</b>${esc(b.authors || '')}<br>${esc([b.publisher, b.place, b.year].filter(Boolean).join(', '))}<br>${b.isbn ? 'ISBN ' + esc(fmtIsbn(b.isbn)) : '<span style="color:var(--ink-faint)">sem ISBN</span>'}</div>`).join('')}</div>
    ${p.warningCount ? `<p class="warn">${p.warningCount} ${p.warningCount === 1 ? 'aviso' : 'avisos'}: ${esc(p.warnings.slice(0, 3).join(' '))}${p.warningCount > 3 ? '…' : ''}</p>` : ''}
    <div class="row"><button class="btn coral" id="sheet-commit">Importar ${p.total} ${p.total === 1 ? 'livro' : 'livros'}</button><button class="btn ghost" id="sheet-cancel">Cancelar</button></div>`;
}

$('#sheet-preview').addEventListener('change', (e) => {
  const sel = e.target.closest('select[data-col]');
  if (!sel) return;
  const col = sel.dataset.col;
  if (sel.value) for (const [k, v] of Object.entries(preview.mapping)) if (v === sel.value && k !== col) delete preview.mapping[k];
  if (sel.value) preview.mapping[col] = sel.value; else delete preview.mapping[col];
  renderPreview();
});
$('#sheet-preview').addEventListener('click', async (e) => {
  if (e.target.id === 'sheet-cancel') { $('#sheet-preview').hidden = true; preview = null; }
  if (e.target.id === 'sheet-commit') {
    e.target.disabled = true;
    e.target.textContent = 'Importando…';
    try {
      const r = await send('/api/import/sheet/commit', 'POST', { token: preview.token, mapping: preview.mapping });
      $('#sheet-preview').innerHTML = `<div class="result-box"><strong>Pronto!</strong> ${r.created} ${r.created === 1 ? 'livro novo' : 'livros novos'}${r.updated ? `, ${r.updated} completados` : ''}${r.unchanged ? `, ${r.unchanged} já estavam iguais` : ''}. As capas estão sendo buscadas na internet.</div>`;
      watchCovers();
      stats();
    } catch (err) { toast(err.message); e.target.disabled = false; }
  }
});
$('#sheet-file').addEventListener('change', (e) => e.target.files[0] && uploadSheet(e.target.files[0]));
const drop = $('#drop');
['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', (e) => e.dataTransfer.files[0] && uploadSheet(e.dataTransfer.files[0]));

// ---------- importar pasta ----------
let currentFolder = null;
async function loadFolder(path) {
  try {
    const r = await api(`/api/folders${path ? `?path=${encodeURIComponent(path)}` : ''}`);
    currentFolder = r.path;
    $('#picker-path').textContent = r.path || 'Comece por um destes lugares';
    const up = r.parent || r.path ? `<li><button data-path="${esc(r.parent || '')}">⬑ Voltar</button></li>` : '';
    $('#picker-list').innerHTML = up + r.dirs.map((d) => `<li><button data-path="${esc(d.path)}">📁 ${esc(d.name)}</button></li>`).join('');
    $('#picker-count').textContent = r.path ? (r.books ? `${r.books} ${r.books === 1 ? 'livro' : 'livros'} nesta pasta (fora as subpastas)` : 'Os livros das subpastas também entram.') : '';
    $('#scan').disabled = !r.path;
  } catch (err) { toast(err.message); }
}
$('#picker-list').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-path]');
  if (b) loadFolder(b.dataset.path || null);
});
$('#scan').addEventListener('click', async () => {
  const btn = $('#scan');
  btn.disabled = true;
  btn.textContent = 'Lendo a pasta…';
  const out = $('#folder-result');
  try {
    const r = await send('/api/import/folder', 'POST', { path: currentFolder });
    out.innerHTML = `<div class="result-box"><strong>${r.found} ${r.found === 1 ? 'arquivo encontrado' : 'arquivos encontrados'}.</strong> ${r.created} ${r.created === 1 ? 'novo' : 'novos'} na biblioteca${r.updated ? `, ${r.updated} atualizados` : ''}${r.missing ? `. ${r.missing} ${r.missing === 1 ? 'arquivo sumiu' : 'arquivos sumiram'} da pasta e ${r.missing === 1 ? 'ficou marcado' : 'ficaram marcados'}` : ''}.</div>`;
    stats();
    pdfCovers();
    watchCovers();
  } catch (err) { out.innerHTML = `<div class="result-box err">${esc(err.message)}</div>`; }
  btn.disabled = false;
  btn.textContent = 'Ler esta pasta';
});

// ---------- capas dos PDFs: a primeira página vira a capa (feito aqui no navegador) ----------
let pdfjs = null;
let pdfBusy = false;
async function pdfCovers() {
  if (pdfBusy) return;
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
  const c = await api('/api/config');
  state.aiReady = c.ai;
  state.aiProvider = c.aiProvider;
  const st = $('#ai-status');
  st.className = `status${c.ai ? ' on' : ''}`;
  st.textContent = c.ai ? `Ligada, usando ${c.aiProvider === 'gemini' ? 'o Gemini, do Google' : 'o Claude, da Anthropic'}.` : 'Desligada. Cole uma chave do Gemini (Google AI Studio) ou do Claude para ligar.';
  $('#ai-remove').hidden = !c.aiKeySaved;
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
  if (r.queued) { show('importar'); watchCovers(); }
});

// Atalho: "/" vai para a busca
document.addEventListener('keydown', (e) => {
  if (e.key === '/' && !e.target.closest('input, textarea, select, dialog')) { e.preventDefault(); $('#q').focus(); }
});

// ---------- início ----------
(async () => {
  await loadSettings().catch(() => {});
  const params = new URLSearchParams(location.search);
  if (params.get('campo')) pickField(params.get('campo'));
  if (params.get('q')) { $('#q').value = params.get('q'); state.q = params.get('q'); }
  await refresh();
  if (params.get('ver') === 'importar') show('importar');
  if (params.get('ver') === 'novo') openForm();
  if (params.get('livro')) openBook(params.get('livro'));
  if (params.get('ia') && state.aiReady) { pickField('ia'); $('#q').value = params.get('ia'); askAI(); }
  pdfCovers();
  const s = await api('/api/enrich/status');
  if (s.running) watchCovers();
})();
