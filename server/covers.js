// Capas e dados dos livros pela internet. Ordem: BrasilAPI (CBL, Mercado Editorial, Open Library,
// Google Books) pelo ISBN; Open Library por ISBN ou por título/autor para achar a capa.
// Tudo o que é baixado fica guardado em data/covers, então depois funciona sem internet.
// Nunca sobrescreve o que a pessoa digitou: só preenche campos vazios.
import fs from 'node:fs/promises';
import path from 'node:path';

const UA = 'acheBook/1.0 (catalogo pessoal de livros)';
const TIMEOUT = 12000;

async function getJson(url) {
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT) });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
}

const OL_FIELDS = 'key,title,subtitle,author_name,cover_i,isbn,first_publish_year,publisher,publish_place,number_of_pages_median,subject';

function fromOpenLibraryDoc(d) {
  if (!d) return {};
  return {
    title: d.title,
    subtitle: d.subtitle,
    authors: d.author_name?.slice(0, 3).join('; '),
    year: d.first_publish_year,
    publisher: d.publisher?.[0],
    place: d.publish_place?.[0],
    pages: d.number_of_pages_median,
    subjects: d.subject?.slice(0, 4).join(', '),
    coverUrl: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-L.jpg` : null,
    isbn13: d.isbn?.find((i) => i.length === 13 && i.startsWith('97')),
  };
}

export async function lookupIsbn(isbn) {
  const out = {};
  const b = await getJson(`https://brasilapi.com.br/api/isbn/v1/${isbn}`);
  if (b?.title) {
    Object.assign(out, {
      title: b.title,
      subtitle: b.subtitle,
      authors: b.authors?.join('; '),
      publisher: b.publisher,
      place: b.location,
      year: b.year,
      pages: b.page_count || null,
      description: b.synopsis,
      subjects: b.subjects?.slice(0, 4).join(', '),
      coverUrl: b.cover_url,
    });
  }
  // Se a resposta mais rápida veio pobre, pergunta às outras fontes
  if (!out.authors || !out.coverUrl || !out.year) {
    const b2 = await getJson(`https://brasilapi.com.br/api/isbn/v1/${isbn}?providers=mercado-editorial,open-library,google-books`);
    if (b2?.title) {
      for (const [k, v] of Object.entries({
        title: b2.title, subtitle: b2.subtitle, authors: b2.authors?.join('; '), publisher: b2.publisher,
        place: b2.location, year: b2.year, pages: b2.page_count || null, description: b2.synopsis,
        subjects: b2.subjects?.slice(0, 4).join(', '), coverUrl: b2.cover_url,
      })) if (!out[k] && v) out[k] = v;
    }
  }
  if (!out.coverUrl) {
    const ol = await getJson(`https://openlibrary.org/search.json?isbn=${isbn}&limit=1&fields=${OL_FIELDS}`);
    const d = fromOpenLibraryDoc(ol?.docs?.[0]);
    for (const [k, v] of Object.entries(d)) if (!out[k] && v) out[k] = v;
  }
  return out;
}

export async function lookupTitle(title, authors) {
  const params = new URLSearchParams({ title, limit: '5', fields: OL_FIELDS });
  if (authors) params.set('author', authors.split(/[;,]/)[0].trim());
  let res = await getJson(`https://openlibrary.org/search.json?${params}`);
  if (!res?.docs?.length && authors) {
    params.delete('author');
    res = await getJson(`https://openlibrary.org/search.json?${params}`);
  }
  const doc = res?.docs?.find((d) => d.cover_i) || res?.docs?.[0];
  return fromOpenLibraryDoc(doc);
}

export async function downloadCover(url, file) {
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(TIMEOUT) });
    if (!r.ok) return false;
    const buf = Buffer.from(await r.arrayBuffer());
    // Open Library devolve um GIF de 1x1 quando não tem capa
    if (buf.length < 1500) return false;
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, buf);
    return true;
  } catch {
    return false;
  }
}

const FILLABLE = ['subtitle', 'authors', 'publisher', 'place', 'year', 'pages', 'description', 'subjects'];

// Completa um livro (só campos vazios) e baixa a capa. Devolve o patch aplicado.
export async function enrichBook(lib, book, coversDir) {
  let info = {};
  if (book.isbn) info = await lookupIsbn(book.isbn);
  if (!info.coverUrl && book.title) {
    const t = await lookupTitle(book.title, book.authors);
    // Por título, só confia na capa e em dados que faltam se o título bater
    const same = t.title && t.title.toLowerCase().includes(book.title.toLowerCase().slice(0, 12));
    if (same) for (const [k, v] of Object.entries(t)) if (!info[k] && v) info[k] = v;
  }
  const patch = {};
  for (const f of FILLABLE) if ((book[f] === null || book[f] === '') && info[f]) patch[f] = info[f];
  if (!book.isbn && info.isbn13 && book.kind === 'fisico') patch.isbn = info.isbn13;
  if (!book.cover && info.coverUrl) {
    const name = `${book.id}.jpg`;
    if (await downloadCover(info.coverUrl, path.join(coversDir, name))) patch.cover = `/covers/${name}?v=${Date.now()}`;
  }
  if (Object.keys(patch).length) lib.update(book.id, patch);
  return patch;
}

// Fila simples: completa vários livros um de cada vez, com uma pausa para respeitar os limites das APIs.
export function createEnricher(lib, coversDir) {
  const queue = [];
  const state = { running: false, done: 0, total: 0, found: 0 };
  async function run() {
    if (state.running) return;
    state.running = true;
    while (queue.length) {
      const id = queue.shift();
      const book = lib.get(id);
      if (book) {
        try {
          const p = await enrichBook(lib, book, coversDir);
          if (p.cover) state.found++;
        } catch { /* sem internet: segue */ }
      }
      state.done++;
      await new Promise((r) => setTimeout(r, 350));
    }
    state.running = false;
  }
  return {
    state,
    add(ids) {
      const fresh = ids.filter((id) => !queue.includes(id));
      if (!state.running) { state.done = 0; state.total = 0; state.found = 0; }
      queue.push(...fresh);
      state.total += fresh.length;
      run();
    },
  };
}
