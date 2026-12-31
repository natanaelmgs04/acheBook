// Modo tablet: guarda no aparelho o catálogo, as capas e os livros baixados, e fala com o computador
// pela rede de casa. Consultar e ler funcionam sem o computador; mudar algo precisa dele ligado.
import { searchList } from './search.js';

const APP = window.AcheNative || null; // existe só dentro do aplicativo Android
export const SITE = document.documentElement.hasAttribute('data-site'); // aberto pela internet, com senha
const OFFLINE = SITE ? 'O acheBook não respondeu. Confira a internet e tente de novo daqui a pouco.' : 'O computador não respondeu. Veja se ele está ligado, com o acheBook aberto e no mesmo Wi-Fi.';

// ---------- guardado no aparelho ----------
const db = await new Promise((ok, no) => {
  const r = indexedDB.open('achebook-tablet', 1);
  r.onupgradeneeded = () => ['kv', 'covers', 'files'].forEach((s) => r.result.createObjectStore(s));
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
function store(name, mode, fn) {
  return new Promise((ok, no) => {
    const t = db.transaction(name, mode);
    const r = fn(t.objectStore(name));
    t.oncomplete = () => ok(r?.result);
    t.onerror = t.onabort = () => no(t.error || new Error('Não consegui guardar no tablet.'));
  });
}
const get = (s, k) => store(s, 'readonly', (o) => o.get(k));
const put = (s, k, v) => store(s, 'readwrite', (o) => o.put(v, k));
const del = (s, k) => store(s, 'readwrite', (o) => o.delete(k));
const keys = (s) => store(s, 'readonly', (o) => o.getAllKeys());

let conn = await get('kv', 'conn'); // { base, token, id, nome }
const saved = await get('kv', 'catalogo');
let books = saved?.books || [];
let stamp = saved?.stamp || null;
let estado = saved?.estado || { ai: false, aiProvider: null, sources: { sheet: {}, folder: {} } };
let have = new Set(await keys('files')); // livros baixados
let version = 1;
let online = false;
const listeners = { conexao: [], catalogo: [] };
export const on = (ev, fn) => listeners[ev].push(fn);
const tell = (ev, v) => listeners[ev].forEach((fn) => fn(v));
function setOnline(v) { if (online !== v) { online = v; tell('conexao', v); } }

// ---------- conversa com o computador ----------
const json = (v, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json' } });

async function remote(path, { timeout = 120000, signal, ...opts } = {}) {
  if (!conn) throw new Error(SITE ? 'Primeiro entre com a senha.' : 'Primeiro ligue este tablet ao computador.');
  let r;
  try {
    r = await fetch(conn.base + path, { ...opts, headers: { ...opts.headers, Authorization: `Bearer ${conn.token}` }, signal: signal || AbortSignal.timeout(timeout) });
  } catch (e) {
    if (signal?.aborted) throw e;
    setOnline(false);
    throw new Error(OFFLINE);
  }
  setOnline(r.status !== 401);
  if (r.status === 401) askPairing(SITE ? 'Entre de novo com a senha.' : 'Este tablet foi desligado no computador. Para ligar de novo, use um código novo.');
  return r;
}

// Pergunta na rede qual computador tem o acheBook (só o aplicativo consegue)
let findSeq = 0;
const waiting = new Map();
window.__acheAchou = (n, text) => { waiting.get(n)?.(text); waiting.delete(n); };
function find() {
  if (!APP) return Promise.resolve([]);
  return new Promise((ok) => {
    const n = ++findSeq;
    waiting.set(n, (t) => { try { ok(JSON.parse(t)); } catch { ok([]); } });
    setTimeout(() => { if (waiting.delete(n)) ok([]); }, 5000);
    APP.procurar(n);
  });
}

const essence = (list) => list.map((b) => `${b.id}|${b.title}|${b.subtitle}|${b.authors}|${b.year}|${b.publisher}|${b.subjects}|${b.file_path}`).join('\n');
async function sync() {
  const r = await remote('/api/tablet/catalogo', { timeout: 60000 });
  if (!r.ok) throw new Error('Não consegui atualizar a estante.');
  const c = await r.json();
  const changed = essence(c.books) !== essence(books);
  books = c.books;
  stamp = c.stamp;
  if (changed) version++;
  await put('kv', 'catalogo', { books, stamp, estado });
  tell('catalogo', changed);
  tidy().then(fetchCovers).catch(() => {});
}

let checking = null;
let lastCheck = 0;
let lastFind = 0;
function check({ now = false } = {}) {
  if (checking) return checking;
  if (!conn || (!now && Date.now() - lastCheck < (online ? 5000 : 12000))) return Promise.resolve();
  checking = (async () => {
    try {
      let r = await remote('/api/tablet/estado', { timeout: 4000 }).catch(() => null);
      if (!r && APP && Date.now() - lastFind > 30000) {
        lastFind = Date.now(); // o roteador pode ter trocado o endereço do computador
        const pc = (await find()).find((x) => x.id === conn.id);
        if (pc && pc.base !== conn.base) {
          conn = { ...conn, base: pc.base };
          await put('kv', 'conn', conn);
          r = await remote('/api/tablet/estado', { timeout: 4000 }).catch(() => null);
        }
      }
      if (!r?.ok) return;
      const e = await r.json();
      const wasStamp = e.stamp;
      estado = { ai: e.ai, aiProvider: e.aiProvider, sources: e.sources };
      if (wasStamp !== stamp) await sync();
    } catch { /* sem o computador: segue com o que está guardado */ } finally { lastCheck = Date.now(); checking = null; }
  })();
  return checking;
}

// ---------- a mesma API da tela do computador ----------
const local = {
  '/api/books': (p) => {
    const onlyHere = p.get('kind') === 'tablet';
    const list = onlyHere ? books.filter((b) => have.has(b.id)) : books;
    return searchList(list, { q: p.get('q') || '', field: p.get('field') || '', kind: onlyHere ? '' : p.get('kind') || '', sort: p.get('sort') || 'relevancia', limit: +(p.get('limit') || 60), offset: +(p.get('offset') || 0), favorite: p.get('favorite') === '1' });
  },
  '/api/stats': () => ({
    total: books.length,
    fisicos: books.filter((b) => b.kind === 'fisico').length,
    digitais: books.filter((b) => b.kind === 'digital').length,
    favoritos: books.filter((b) => b.favorite).length,
    tablet: books.filter((b) => have.has(b.id)).length,
  }),
  '/api/config': () => ({ ai: estado.ai, aiProvider: estado.aiProvider, aiKeySaved: false }),
  '/api/sources': () => estado.sources,
  '/api/version': async () => { await check(); return { version, build: 'tablet' }; },
};

export async function request(path, opts = {}) {
  const u = new URL(path, 'http://x');
  const method = opts.method || 'GET';
  if (method === 'GET') {
    if (local[u.pathname]) return json(await local[u.pathname](u.searchParams));
    const one = u.pathname.match(/^\/api\/books\/(\d+)$/);
    if (one) { const b = books.find((x) => x.id === +one[1]); return b ? json(b) : json({ error: 'Este livro saiu da estante.' }, 404); }
    if (u.pathname === '/api/enrich/status' && !online) return json({ running: false, done: 0, total: 0, found: 0 });
    return remote(path, opts);
  }
  const r = await remote(path, { timeout: 600000, ...opts });
  // mudou algo no computador: traz o catálogo antes de a tela se redesenhar
  if (r.ok && u.pathname !== '/api/search/ai') await sync().catch(() => {});
  return r;
}

// ---------- capas ----------
const coverUrls = new Map();
const coverJobs = new Map();
export const coverNow = (cover) => coverUrls.get(cover) || null;
export function coverUrl(cover) {
  if (coverUrls.has(cover)) return Promise.resolve(coverUrls.get(cover));
  if (!coverJobs.has(cover)) {
    coverJobs.set(cover, (async () => {
      const blob = (await get('covers', cover)) || (await downloadCover(cover));
      const url = URL.createObjectURL(blob);
      coverUrls.set(cover, url);
      return url;
    })().finally(() => coverJobs.delete(cover)));
  }
  return coverJobs.get(cover);
}
async function downloadCover(cover) {
  const r = await remote(cover.split('?')[0], { timeout: 20000 });
  if (!r.ok) throw new Error('sem capa');
  const blob = await r.blob();
  await put('covers', cover, blob);
  return blob;
}
// As capas entram na tela conforme aparecem
const eye = new IntersectionObserver((list) => {
  for (const { target, isIntersecting } of list) {
    if (!isIntersecting) continue;
    eye.unobserve(target);
    coverUrl(target.dataset.cover).then((u) => { target.src = u; }, () => {});
  }
}, { rootMargin: '400px' });
new MutationObserver((muts) => {
  for (const m of muts) for (const n of m.addedNodes) if (n.nodeType === 1) (n.matches('img[data-cover]') ? [n] : n.querySelectorAll('img[data-cover]')).forEach((i) => { if (!i.src) eye.observe(i); });
}).observe(document.documentElement, { childList: true, subtree: true });

// Traz todas as capas aos poucos, para a estante ficar completa sem o computador
let coversBusy = false;
async function fetchCovers() {
  if (coversBusy) return;
  coversBusy = true;
  try {
    const got = new Set(await keys('covers'));
    const todo = books.map((b) => b.cover).filter((c) => c && !got.has(c));
    const work = async () => { while (todo.length && online) await downloadCover(todo.shift()).catch(() => {}); };
    await Promise.all([work(), work(), work()]);
  } finally { coversBusy = false; }
}
// Tira do aparelho o que não está mais na estante
async function tidy() {
  const ids = new Set(books.map((b) => b.id));
  const used = new Set(books.map((b) => b.cover));
  for (const k of await keys('covers')) if (!used.has(k)) { await del('covers', k); const u = coverUrls.get(k); if (u) { URL.revokeObjectURL(u); coverUrls.delete(k); } }
  for (const id of have) if (!ids.has(id)) await removeFile(id);
}

// ---------- livros baixados ----------
export const isHere = (id) => have.has(+id);
export const fileOf = (id) => get('files', +id);
export async function removeFile(id) { await del('files', +id); have.delete(+id); }
const downloads = new Map();
export function download(id, onProgress) {
  id = +id;
  if (!downloads.has(id)) downloads.set(id, run().finally(() => downloads.delete(id)));
  return downloads.get(id);
  async function run() {
    const r = await remote(`/api/books/${id}/file`, { signal: new AbortController().signal });
    if (!r.ok) throw new Error((await r.json().catch(() => null))?.error || 'Não consegui baixar o livro.');
    const total = +r.headers.get('content-length') || books.find((b) => b.id === id)?.file_size || 0;
    const reader = r.body.getReader();
    let parts = [];
    let chunk = [];
    let size = 0;
    let loose = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunk.push(value); size += value.length; loose += value.length;
        // em blocos de 8 MB, para livro escaneado enorme não encher a memória
        if (loose > 8 << 20) { parts.push(new Blob(chunk)); chunk = []; loose = 0; }
        onProgress?.(total ? Math.min(99, Math.floor((size / total) * 100)) : null);
      }
    } catch { throw new Error('O download parou no meio. Confira a internet e tente de novo.'); }
    const blob = new Blob([...parts, ...chunk]);
    try { await put('files', id, blob); } catch { throw new Error('Não coube neste aparelho. Tire algum livro baixado e tente de novo.'); }
    have.add(id);
    return blob;
  }
}
export async function usage() {
  let size = 0;
  for (const id of have) size += (await get('files', id))?.size || 0;
  return { count: have.size, size };
}

// Formatos que o acheBook não lê vão para outro aplicativo do tablet (ou para os downloads do navegador)
export async function openOutside(book, blob) {
  if (!APP) {
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: book.file_path });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    return;
  }
  const name = book.file_path.replace(/[^\p{L}\p{N}. ()-]+/gu, '_');
  for (let at = 0; at < blob.size || at === 0; at += 3 << 18) {
    const b64 = await new Promise((ok) => { const f = new FileReader(); f.onload = () => ok(f.result.split(',')[1] || ''); f.readAsDataURL(blob.slice(at, at + (3 << 18))); });
    if (!APP.guardarParte(name, b64, at === 0)) throw new Error('Não consegui preparar o arquivo.');
  }
  if (!APP.abrirArquivo(name)) throw new Error(`Este tablet não tem aplicativo que abra ${book.file_type.toUpperCase()}.`);
}
export const keepAwake = (v) => APP?.telaAcesa(v);

// ---------- ligar ao computador ----------
export const connection = () => ({ paired: Boolean(conn), online, name: conn?.nome || '', updated: Boolean(stamp) });
export async function disconnect() {
  if (SITE) await remote('/api/tablet/sair', { method: 'POST', timeout: 5000 }).catch(() => {});
  for (const s of ['kv', 'covers', 'files']) await store(s, 'readwrite', (o) => o.clear());
  localStorage.removeItem('achebook-lendo');
  location.reload();
}

let panel = null;
let pairedDone;
export const ready = new Promise((r) => { pairedDone = r; });
function askPairing(message = '') {
  if (panel) return;
  panel = document.createElement('dialog');
  panel.className = 'pair';
  panel.innerHTML = SITE ? `<form class="pair-in" method="dialog" novalidate>
      <span class="logo" aria-label="acheBook"><b>ache</b><i>Book</i></span>
      <h1>Entrar na estante</h1>
      <label class="f"><span>Senha</span><input name="senha" type="password" autocomplete="current-password" maxlength="200"></label>
      <label class="see"><input type="checkbox" data-see> Mostrar a senha</label>
      <p class="form-error" role="alert"></p>
      <button class="btn ink">Entrar</button>
      ${stamp ? '<button type="button" class="btn ghost" data-later>Agora não, ver a estante guardada</button>' : ''}
    </form>` : `<form class="pair-in" method="dialog" novalidate>
      <span class="logo" aria-label="acheBook"><b>ache</b><i>Book</i></span>
      <h1>Ligar ao computador</h1>
      <ol><li>No computador, abra o acheBook e entre em <b>Ajustes</b>.</li><li>Em “Ler no tablet”, clique em <b>Ligar um tablet</b>.</li><li>Digite aqui os seis números que aparecem lá.</li></ol>
      <label class="f"><span>Código do computador</span><input name="codigo" inputmode="numeric" autocomplete="off" maxlength="7" placeholder="000 000"></label>
      <label class="f" data-manual hidden><span>Endereço que aparece embaixo do código</span><input name="endereco" inputmode="url" autocomplete="off" autocapitalize="off" placeholder="192.168.0.10:4322"></label>
      <p class="form-error" role="alert"></p>
      <button class="btn ink">Ligar</button>
      ${stamp ? '<button type="button" class="btn ghost" data-later>Agora não, ver a estante guardada</button>' : ''}
    </form>`;
  document.body.append(panel);
  const f = panel.querySelector('form');
  const err = panel.querySelector('.form-error');
  const manual = panel.querySelector('[data-manual]');
  err.textContent = message;
  const close = () => { panel?.remove(); panel = null; pairedDone(); };
  panel.querySelector('[data-later]')?.addEventListener('click', close);
  panel.addEventListener('cancel', (e) => e.preventDefault());
  panel.querySelector('[data-see]')?.addEventListener('change', (e) => { f.elements.senha.type = e.target.checked ? 'text' : 'password'; });
  const joined = async (base, d) => {
    // outro computador, outro acervo: o que estava guardado não vale mais
    if (conn && conn.id !== d.id) { for (const s of ['covers', 'files']) await store(s, 'readwrite', (o) => o.clear()); have = new Set(); localStorage.removeItem('achebook-lendo'); }
    conn = { base, token: d.token, id: d.id, nome: d.nome };
    await put('kv', 'conn', conn);
    stamp = null;
    await check({ now: true });
    close();
    tell('conexao', online);
  };
  if (SITE) f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const senha = f.elements.senha.value;
    if (!senha) { err.textContent = 'Digite a senha.'; return; }
    const btn = f.querySelector('.btn.ink');
    btn.disabled = true; btn.textContent = 'Entrando…'; err.textContent = '';
    try {
      const r = await fetch('/api/tablet/entrar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ senha }), signal: AbortSignal.timeout(20000) }).catch(() => { throw new Error(OFFLINE); });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || OFFLINE);
      await joined('', d);
    } catch (ex) { err.textContent = ex.message; } finally { btn.disabled = false; btn.textContent = 'Entrar'; }
  });
  else f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const codigo = f.elements.codigo.value.replace(/\D/g, '');
    if (codigo.length !== 6) { err.textContent = 'O código tem seis números.'; return; }
    const btn = f.querySelector('.btn.ink');
    btn.disabled = true; btn.textContent = 'Ligando…'; err.textContent = '';
    try {
      let bases = [''];
      if (APP) {
        const typed = f.elements.endereco.value.trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
        bases = typed ? [`http://${typed.includes(':') ? typed : `${typed}:4322`}`] : (await find()).map((x) => x.base);
        if (!bases.length) { manual.hidden = false; throw new Error('Não achei o computador sozinho. Confira se os dois estão no mesmo Wi-Fi, ou digite o endereço que aparece embaixo do código.'); }
      }
      let last = new Error(OFFLINE);
      for (const base of bases) {
        const r = await fetch(`${base}/api/tablet/parear`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ codigo, nome: APP?.nomeDoAparelho() || 'Tablet (navegador)' }), signal: AbortSignal.timeout(8000) }).catch(() => null);
        if (!r) { manual.hidden = !APP; continue; }
        const d = await r.json().catch(() => ({}));
        if (!r.ok) { last = new Error(d.error || 'Não consegui ligar.'); continue; }
        await joined(base, d);
        return;
      }
      throw last;
    } catch (ex) { err.textContent = ex.message; } finally { btn.disabled = false; btn.textContent = 'Ligar'; }
  });
  panel.showModal();
  (f.elements.senha || f.elements.codigo).focus();
}
if (conn) { pairedDone(); if (stamp) check({ now: true }); else await check({ now: true }); } else askPairing();
