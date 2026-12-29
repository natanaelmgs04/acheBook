// Leitor do tablet: PDF, EPUB e TXT, com letra grande, e volta na página onde a pessoa parou.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const CAN_READ = ['pdf', 'epub', 'txt'];

const places = () => { try { return JSON.parse(localStorage.getItem('achebook-lendo')) || {}; } catch { return {}; } };
export const placeOf = (id) => places()[id] || null;
function savePlace(id, p) { localStorage.setItem('achebook-lendo', JSON.stringify({ ...places(), [id]: p })); }
export function forgetPlace(id) { const p = places(); delete p[id]; localStorage.setItem('achebook-lendo', JSON.stringify(p)); }

let current = null;
export const closeReader = () => { if (!current) return false; current(); return true; };

export async function openReader(book, blob, { onAwake } = {}) {
  closeReader();
  const dlg = document.createElement('dialog');
  dlg.className = 'reader';
  dlg.innerHTML = `
    <header class="rd-top">
      <button class="btn ghost" data-r="voltar">Voltar</button>
      <h1>${esc(book.title)}</h1>
      <button class="btn ghost" data-r="sumario" hidden>Capítulos</button>
      <button class="btn ghost" data-r="menor" aria-label="Diminuir">A−</button>
      <button class="btn ghost" data-r="maior" aria-label="Aumentar">A+</button>
    </header>
    <div class="rd-body" tabindex="0"><p class="rd-wait">Abrindo o livro…</p></div>
    <nav class="rd-toc" hidden aria-label="Capítulos"></nav>
    <footer class="rd-foot">
      <button class="btn ghost" data-r="antes" aria-label="Anterior">←</button>
      <input type="range" min="1" max="1" value="1" aria-label="Ir para">
      <span class="rd-where" aria-live="polite"></span>
      <button class="btn ghost" data-r="depois" aria-label="Próxima">→</button>
    </footer>`;
  document.body.append(dlg);
  dlg.showModal();
  onAwake?.(true);
  const body = dlg.querySelector('.rd-body');
  const range = dlg.querySelector('input');
  const where = dlg.querySelector('.rd-where');
  const toc = dlg.querySelector('.rd-toc');
  let view = null;
  let closed = false;
  current = () => {
    closed = true; current = null;
    view?.close();
    onAwake?.(false);
    dlg.close(); dlg.remove();
    dispatchEvent(new CustomEvent('ache:leitura', { detail: book.id }));
  };
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); closeReader(); });
  const ui = {
    body, toc,
    place: placeOf(book.id),
    save: (p) => { if (!closed) savePlace(book.id, p); },
    status(at, total, text) { range.max = total; range.value = at; where.textContent = text; },
    showToc() { dlg.querySelector('[data-r=sumario]').hidden = false; },
  };
  dlg.addEventListener('click', (e) => {
    const r = e.target.closest('[data-r]')?.dataset.r;
    if (r === 'voltar') closeReader();
    if (r === 'sumario') toc.hidden = !toc.hidden;
    if (r === 'menor') view?.zoom(-1);
    if (r === 'maior') view?.zoom(1);
    if (r === 'antes') view?.step(-1);
    if (r === 'depois') view?.step(1);
  });
  range.addEventListener('change', () => view?.go(+range.value));
  try {
    const open = { pdf: openPdf, epub: openEpub, txt: openTxt }[book.file_type];
    const v = await open(blob, ui);
    if (closed) v.close(); else view = v;
  } catch (e) {
    if (!closed) body.innerHTML = `<p class="rd-wait">${esc(e.friendly || 'Não consegui abrir este livro. O arquivo pode estar com defeito.')}</p>`;
    if (!e.friendly) console.error(e);
  }
}
const friendly = (m) => Object.assign(new Error(m), { friendly: m });
const zoomLevels = [0.7, 0.85, 1, 1.2, 1.45, 1.75, 2.1, 2.6];
const nextZoom = (z, d) => zoomLevels[Math.max(0, Math.min(zoomLevels.length - 1, zoomLevels.indexOf(z) + d))];
const soon = (fn, ms) => { let t; const f = () => { clearTimeout(t); t = setTimeout(fn, ms); }; f.stop = () => clearTimeout(t); return f; };

// ---------- PDF: páginas em sequência, desenhadas só perto de onde a pessoa está ----------
async function openPdf(blob, ui) {
  const lib = '/vendor/pdfjs-dist';
  const pdfjs = await import(`${lib}/legacy/build/pdf.min.mjs`);
  pdfjs.GlobalWorkerOptions.workerSrc = `${lib}/legacy/build/pdf.worker.min.mjs`;
  // lê o arquivo aos pedaços, para um livro escaneado de centenas de MB não encher a memória
  const transport = new pdfjs.PDFDataRangeTransport(blob.size, null);
  transport.requestDataRange = (a, b) => blob.slice(a, b).arrayBuffer().then((buf) => transport.onDataRange(a, new Uint8Array(buf)));
  const task = pdfjs.getDocument({ range: transport, length: blob.size, disableAutoFetch: true, disableStream: true, cMapUrl: `${lib}/cmaps/`, cMapPacked: true, standardFontDataUrl: `${lib}/standard_fonts/`, wasmUrl: `${lib}/wasm/`, iccUrl: `${lib}/iccs/`, isEvalSupported: false, useSystemFonts: false });
  const doc = await task.promise.catch((e) => { throw e.name === 'PasswordException' ? friendly('Este PDF é protegido por senha, e o acheBook não consegue abrir.') : e; });
  const n = doc.numPages;
  const first = (await doc.getPage(1)).getViewport({ scale: 1 });
  let zoom = zoomLevels.includes(ui.place?.zoom) ? ui.place.zoom : 1;
  const box = document.createElement('div');
  box.className = 'rd-pages';
  const pages = Array.from({ length: n }, (_, i) => {
    const el = document.createElement('div');
    el.className = 'rd-page';
    el.dataset.n = i + 1;
    el.style.aspectRatio = `${first.width} / ${first.height}`;
    box.append(el);
    return { el, task: null, drawn: 0 };
  });
  ui.body.replaceChildren(box);
  const size = () => { box.style.width = `${Math.round(Math.min(ui.body.clientWidth - 16, 1100) * zoom)}px`; };
  size();

  async function draw(i) {
    const p = pages[i];
    const w = p.el.clientWidth;
    if (p.drawn === w || p.busy) return;
    p.busy = true;
    try {
      const page = await doc.getPage(i + 1);
      const v1 = page.getViewport({ scale: 1 });
      p.el.style.aspectRatio = `${v1.width} / ${v1.height}`;
      const dpr = Math.min(devicePixelRatio || 1, 2);
      const scale = Math.min((w * dpr) / v1.width, Math.sqrt(12e6 / (v1.width * v1.height)));
      const vp = page.getViewport({ scale });
      const canvas = Object.assign(document.createElement('canvas'), { width: Math.floor(vp.width), height: Math.floor(vp.height) });
      p.task = page.render({ canvas, viewport: vp });
      await p.task.promise;
      if (!p.near) return;
      p.el.replaceChildren(canvas);
      p.drawn = w;
    } catch (e) {
      if (e.name !== 'RenderingCancelledException') { p.el.textContent = `Não consegui mostrar a página ${i + 1}.`; p.drawn = w; }
    } finally { p.busy = false; p.task = null; if (p.near && p.drawn !== p.el.clientWidth) draw(i); }
  }
  const eye = new IntersectionObserver((list) => {
    for (const { target, isIntersecting } of list) {
      const i = target.dataset.n - 1;
      const p = pages[i];
      p.near = isIntersecting;
      if (isIntersecting) draw(i);
      else { p.task?.cancel(); if (p.drawn) { p.el.replaceChildren(); p.drawn = 0; } }
    }
  }, { root: ui.body, rootMargin: '120% 0px' });

  const spot = () => {
    const y = ui.body.scrollTop + ui.body.clientHeight * 0.3;
    let a = 0, b = n - 1;
    while (a < b) { const m = (a + b + 1) >> 1; if (pages[m].el.offsetTop <= y) a = m; else b = m - 1; }
    const el = pages[a].el;
    return { page: a + 1, at: Math.max(0, Math.min(1, (ui.body.scrollTop - el.offsetTop) / el.offsetHeight)) };
  };
  const goTo = (page, at = 0) => { const el = pages[Math.max(1, Math.min(n, page)) - 1].el; ui.body.scrollTop = el.offsetTop + at * el.offsetHeight - (at ? 0 : 8); };
  const tell = () => { const s = spot(); ui.status(s.page, n, `Página ${s.page} de ${n}`); return s; };
  const save = soon(() => ui.save({ ...spot(), zoom, total: n }), 300);
  ui.body.addEventListener('scroll', () => { tell(); save(); }, { passive: true });
  const relayout = () => { const s = spot(); size(); goTo(s.page, s.at); pages.forEach((p, i) => { if (p.near) draw(i); }); };
  let width = ui.body.clientWidth;
  const ro = new ResizeObserver(() => { if (ui.body.clientWidth !== width) { width = ui.body.clientWidth; relayout(); } });
  ro.observe(ui.body);
  if (ui.place?.page) goTo(ui.place.page, ui.place.at);
  pages.forEach((p) => eye.observe(p.el));
  tell(); save();
  return {
    go: (p) => goTo(p),
    step: (d) => goTo(spot().page + d),
    zoom: (d) => { const s = spot(); zoom = nextZoom(zoom, d); size(); goTo(s.page, s.at); pages.forEach((p, i) => { if (p.near) draw(i); }); save(); },
    close: () => { ui.save({ ...spot(), zoom, total: n }); save.stop(); eye.disconnect(); ro.disconnect(); task.destroy(); },
  };
}

// ---------- EPUB ----------
const dirOf = (p) => p.replace(/[^/]*$/, '');
function resolve(base, href) {
  const [p, hash = ''] = String(href).split('#');
  if (/^[a-z][a-z0-9+.-]*:/i.test(p)) return null;
  let path = p;
  try { path = decodeURIComponent(p); } catch { /* endereço malformado: usa como está */ }
  const out = [];
  for (const s of (path.startsWith('/') ? path : dirOf(base) + path).split('/')) { if (s === '..') out.pop(); else if (s && s !== '.') out.push(s); }
  return { path: p ? out.join('/') : base, hash };
}
const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp', ttf: 'font/ttf', otf: 'font/otf', woff: 'font/woff', woff2: 'font/woff2' };

async function openEpub(blob, ui) {
  if (!window.JSZip) await import('/vendor/jszip/jszip.min.js');
  const zip = await window.JSZip.loadAsync(blob);
  const names = new Map(Object.keys(zip.files).map((k) => [k.toLowerCase(), k]));
  const file = (p) => zip.file(p) || zip.file(names.get(p.toLowerCase()) || '\0');
  const text = async (p) => file(p)?.async('string') ?? null;
  const xml = (s) => new DOMParser().parseFromString(s, 'application/xml');
  const all = (el, tag) => [...el.getElementsByTagNameNS('*', tag)];
  if (file('META-INF/rights.xml') || /adept|sinf/i.test((await text('META-INF/encryption.xml')) || '')) throw friendly('Este EPUB tem proteção de cópia (DRM) e só abre no aplicativo da loja onde foi comprado.');

  const opfPath = all(xml((await text('META-INF/container.xml')) || ''), 'rootfile')[0]?.getAttribute('full-path');
  const opf = xml((await text(opfPath)) || '');
  const items = new Map(all(opf, 'item').map((i) => [i.getAttribute('id'), { href: resolve(opfPath, i.getAttribute('href') || '')?.path, type: i.getAttribute('media-type') || '', props: i.getAttribute('properties') || '' }]));
  const spine = all(opf, 'itemref').map((r) => items.get(r.getAttribute('idref'))?.href).filter((h) => h && file(h));
  if (!spine.length) throw friendly('Este EPUB está com defeito: não achei os capítulos.');

  // sumário: EPUB 3 (nav) ou EPUB 2 (ncx)
  let chapters = [];
  const nav = [...items.values()].find((i) => i.props.split(' ').includes('nav'));
  const ncx = items.get(all(opf, 'spine')[0]?.getAttribute('toc')) || [...items.values()].find((i) => i.type === 'application/x-dtbncx+xml');
  if (nav) {
    const d = new DOMParser().parseFromString((await text(nav.href)) || '', 'text/html');
    const list = [...d.querySelectorAll('nav')].find((x) => x.getAttribute('epub:type') === 'toc') || d.querySelector('nav');
    chapters = [...(list?.querySelectorAll('a[href]') || [])].map((a) => ({ name: a.textContent.trim(), to: resolve(nav.href, a.getAttribute('href')) }));
  }
  if (!chapters.length && ncx?.href) chapters = all(xml((await text(ncx.href)) || ''), 'navPoint').map((p) => ({ name: all(p, 'text')[0]?.textContent.trim(), to: resolve(ncx.href, all(p, 'content')[0]?.getAttribute('src') || '') }));
  chapters = chapters.filter((c) => c.name && c.to && spine.includes(c.to.path));
  if (chapters.length) {
    ui.showToc();
    ui.toc.innerHTML = chapters.map((c, i) => `<button data-i="${i}">${esc(c.name)}</button>`).join('');
  }

  const urls = new Map();
  async function asset(p) {
    if (urls.has(p)) return urls.get(p);
    const f = file(p);
    if (!f) return '';
    const url = URL.createObjectURL(new Blob([await f.async('uint8array')], { type: MIME[p.split('.').pop().toLowerCase()] || 'application/octet-stream' }));
    urls.set(p, url);
    return url;
  }
  async function css(s, base) {
    const refs = [...s.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g)];
    for (const [whole, , href] of refs) { const r = /^data:/.test(href) ? null : resolve(base, href); if (r) s = s.replace(whole, `url("${await asset(r.path)}")`); }
    return s;
  }

  let zoom = zoomLevels.includes(ui.place?.zoom) ? ui.place.zoom : 1.2;
  const dark = document.documentElement.dataset.theme === 'dark';
  const look = () => `html{background:${dark ? '#15172B' : '#F5F1E8'}!important;color:${dark ? '#EFE6D2' : '#1B1F3B'}!important}
    body{zoom:${zoom};max-width:40em;margin:0 auto!important;padding:1.6em 1.4em 3em!important;line-height:1.65;font-family:Literata,Georgia,serif;overflow-wrap:break-word;background:none!important}
    ${dark ? 'body *{color:inherit!important;background-color:transparent!important}' : ''} img,svg,video{max-width:100%!important;height:auto} img{max-height:90vh;object-fit:contain} pre{white-space:pre-wrap} a{color:${dark ? '#AFC0FF' : '#2A3F9E'}}`;

  async function build(p) {
    const src = (await text(p)) || '';
    let d = new DOMParser().parseFromString(src, 'application/xhtml+xml');
    if (d.querySelector('parsererror')) d = new DOMParser().parseFromString(src, 'text/html');
    const out = document.implementation.createHTMLDocument('');
    const lang = d.documentElement.getAttribute('lang') || d.documentElement.getAttribute('xml:lang');
    if (lang) out.documentElement.lang = lang;
    const inBody = d.querySelector('body');
    for (const c of [...(inBody?.childNodes || [])]) out.body.append(out.importNode(c, true));
    if (inBody?.className) out.body.className = inBody.className;
    out.querySelectorAll('script, iframe, object, embed, base, meta, link, form').forEach((x) => x.remove());
    for (const el of out.querySelectorAll('*')) for (const a of [...el.attributes]) if (/^on/i.test(a.name)) el.removeAttribute(a.name);
    for (const el of out.querySelectorAll('img, image')) {
      for (const at of ['src', 'href', 'xlink:href']) {
        const v = el.getAttribute(at);
        if (!v || v.startsWith('data:')) continue;
        const r = resolve(p, v);
        if (r) el.setAttribute(at, await asset(r.path)); else el.removeAttribute(at);
      }
      el.removeAttribute('srcset');
    }
    let style = '';
    for (const el of d.querySelectorAll('link[rel~=stylesheet], style')) {
      if (el.localName === 'style') style += await css(el.textContent, p);
      else { const r = resolve(p, el.getAttribute('href') || ''); if (r) style += await css((await text(r.path)) || '', r.path); }
    }
    // nada de dentro do livro roda como programa nem busca coisa na internet
    const csp = out.createElement('meta');
    csp.httpEquiv = 'Content-Security-Policy';
    csp.content = "default-src 'none'; img-src blob: data:; font-src blob: data:; style-src 'unsafe-inline'";
    const s1 = out.createElement('style'); s1.textContent = style;
    const s2 = out.createElement('style'); s2.id = 'ache-look'; s2.textContent = look();
    out.head.append(csp, s1, s2);
    return `<!DOCTYPE html>${out.documentElement.outerHTML}`;
  }

  const frame = document.createElement('iframe');
  frame.className = 'rd-frame';
  frame.title = 'Texto do livro';
  frame.sandbox = 'allow-same-origin';
  ui.body.replaceChildren(frame);
  let at = Math.max(0, Math.min(spine.length - 1, ui.place?.chapter ?? 0));
  const scroller = () => frame.contentDocument?.scrollingElement;
  const ratio = () => { const s = scroller(); const room = s ? s.scrollHeight - s.clientHeight : 0; return room > 0 ? s.scrollTop / room : 0; };
  const setRatio = (r) => { const s = scroller(); if (s) s.scrollTop = r * (s.scrollHeight - s.clientHeight); };
  const store = () => ui.save({ chapter: at, at: ratio(), zoom, total: spine.length });
  const save = soon(store, 300);
  let seq = 0;
  async function show(i, { at: r = 0, hash = '' } = {}) {
    const my = ++seq;
    const html = await build(spine[i]);
    if (my !== seq) return;
    await new Promise((ok) => { frame.onload = ok; frame.srcdoc = html; });
    if (my !== seq) return;
    at = i;
    const d = frame.contentDocument;
    await d.fonts?.ready;
    const target = hash && d.getElementById(hash);
    if (target) target.scrollIntoView(); else setRatio(r);
    d.addEventListener('scroll', save, { passive: true });
    d.addEventListener('click', (e) => {
      const a = e.target.closest?.('a[href]');
      if (!a) return;
      e.preventDefault();
      const to = resolve(spine[at], a.getAttribute('href'));
      if (to && spine.includes(to.path)) show(spine.indexOf(to.path), { hash: to.hash });
    });
    const more = d.createElement('p');
    more.style.cssText = 'text-align:center;margin-top:3em;opacity:.65';
    more.textContent = i < spine.length - 1 ? 'Fim desta parte. Toque em → para continuar.' : 'Fim do livro.';
    d.body.append(more);
    ui.status(i + 1, spine.length, `Parte ${i + 1} de ${spine.length}`);
    store();
  }
  ui.toc.addEventListener('click', (e) => {
    const c = chapters[e.target.closest('button')?.dataset.i];
    if (c) { ui.toc.hidden = true; show(spine.indexOf(c.to.path), { hash: c.to.hash }); }
  });
  await show(at, { at: ui.place?.at || 0 });
  // Os botões passam uma tela por vez e, no fim da parte, vão para a próxima
  function step(d) {
    const s = scroller();
    const room = s.scrollHeight - s.clientHeight;
    if (d > 0 && s.scrollTop < room - 4) s.scrollTop += s.clientHeight * 0.9;
    else if (d < 0 && s.scrollTop > 4) s.scrollTop -= s.clientHeight * 0.9;
    else if (spine[at + d]) show(at + d, { at: d < 0 ? 1 : 0 });
  }
  return {
    go: (i) => show(i - 1),
    step,
    zoom: (d) => { const r = ratio(); zoom = nextZoom(zoom, d); frame.contentDocument.getElementById('ache-look').textContent = look(); setRatio(r); save(); },
    close: () => { store(); save.stop(); seq++; urls.forEach((u) => URL.revokeObjectURL(u)); },
  };
}

// ---------- TXT ----------
async function openTxt(blob, ui) {
  const buf = await blob.arrayBuffer();
  let t;
  try { t = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { t = new TextDecoder('windows-1252').decode(buf); }
  let zoom = zoomLevels.includes(ui.place?.zoom) ? ui.place.zoom : 1.2;
  const pre = document.createElement('div');
  pre.className = 'rd-text';
  pre.textContent = t;
  pre.style.fontSize = `${zoom}rem`;
  ui.body.replaceChildren(pre);
  const s = ui.body;
  const ratio = () => { const room = s.scrollHeight - s.clientHeight; return room > 0 ? s.scrollTop / room : 0; };
  const tell = () => { const p = Math.round(ratio() * 100); ui.status(p, 100, `${p}% lido`); };
  const store = () => ui.save({ at: ratio(), zoom });
  const save = soon(store, 300);
  s.scrollTop = (ui.place?.at || 0) * (s.scrollHeight - s.clientHeight);
  s.addEventListener('scroll', () => { tell(); save(); }, { passive: true });
  tell(); store();
  return {
    go: (p) => { s.scrollTop = (p / 100) * (s.scrollHeight - s.clientHeight); },
    step: (d) => { s.scrollTop += d * s.clientHeight * 0.9; },
    zoom: (d) => { const r = ratio(); zoom = nextZoom(zoom, d); pre.style.fontSize = `${zoom}rem`; s.scrollTop = r * (s.scrollHeight - s.clientHeight); save(); },
    close: () => { store(); save.stop(); },
  };
}
