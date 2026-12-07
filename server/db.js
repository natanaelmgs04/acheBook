// Camada de dados do acheBook: um arquivo SQLite (node:sqlite, embutido no Node) com busca FTS5.
// Tudo o que a interface e a API fazem com livros passa por aqui. Para virar plataforma online,
// basta trocar esta camada (ex.: Postgres) mantendo as mesmas funções.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export const FIELDS = [
  'kind', 'title', 'subtitle', 'authors', 'contributors', 'publisher', 'place', 'year',
  'edition', 'pages', 'volume', 'isbn', 'location', 'subjects', 'description', 'notes',
  'language', 'file_path', 'file_type', 'file_size', 'cover', 'favorite', 'status',
];
const TEXT_SEARCH = ['title', 'subtitle', 'authors', 'contributors', 'publisher', 'place', 'subjects', 'description', 'notes', 'isbn', 'location', 'year'];

export function openDb(file = ':memory:') {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS books (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL DEFAULT 'fisico' CHECK (kind IN ('fisico','digital')),
      title TEXT NOT NULL,
      subtitle TEXT, authors TEXT, contributors TEXT, publisher TEXT, place TEXT,
      year INTEGER, edition TEXT, pages INTEGER, volume TEXT, isbn TEXT,
      location TEXT, subjects TEXT, description TEXT, notes TEXT, language TEXT,
      file_path TEXT, file_type TEXT, file_size INTEGER, cover TEXT,
      favorite INTEGER NOT NULL DEFAULT 0, status TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE UNIQUE INDEX IF NOT EXISTS books_file ON books(file_path) WHERE file_path IS NOT NULL;
    CREATE INDEX IF NOT EXISTS books_isbn ON books(isbn);
    CREATE VIRTUAL TABLE IF NOT EXISTS books_fts USING fts5(
      ${TEXT_SEARCH.join(', ')}, content='books', content_rowid='id',
      tokenize = 'unicode61 remove_diacritics 2', prefix = '2 3 4'
    );
    CREATE TRIGGER IF NOT EXISTS books_ai AFTER INSERT ON books BEGIN
      INSERT INTO books_fts(rowid, ${TEXT_SEARCH.join(', ')}) VALUES (new.id, ${TEXT_SEARCH.map((f) => `new.${f}`).join(', ')});
    END;
    CREATE TRIGGER IF NOT EXISTS books_ad AFTER DELETE ON books BEGIN
      INSERT INTO books_fts(books_fts, rowid, ${TEXT_SEARCH.join(', ')}) VALUES ('delete', old.id, ${TEXT_SEARCH.map((f) => `old.${f}`).join(', ')});
    END;
    CREATE TRIGGER IF NOT EXISTS books_au AFTER UPDATE ON books BEGIN
      INSERT INTO books_fts(books_fts, rowid, ${TEXT_SEARCH.join(', ')}) VALUES ('delete', old.id, ${TEXT_SEARCH.map((f) => `old.${f}`).join(', ')});
      INSERT INTO books_fts(rowid, ${TEXT_SEARCH.join(', ')}) VALUES (new.id, ${TEXT_SEARCH.map((f) => `new.${f}`).join(', ')});
    END;
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
  `);
  return new Library(db);
}

const INT_FIELDS = new Set(['year', 'pages', 'file_size', 'favorite']);

function clean(input) {
  const out = {};
  for (const f of FIELDS) {
    if (!(f in input)) continue;
    let v = input[f];
    if (typeof v === 'string') v = v.trim();
    if (v === '' || v === undefined) v = null;
    if (v !== null && INT_FIELDS.has(f)) {
      const n = parseInt(String(v).replace(/\D+/g, ''), 10);
      v = Number.isFinite(n) ? n : null;
    }
    if (f === 'kind' && v !== null && !['fisico', 'digital'].includes(v)) v = 'fisico';
    out[f] = v;
  }
  return out;
}

const STOP = new Set(['o', 'a', 'os', 'as', 'um', 'uma', 'de', 'do', 'da', 'dos', 'das', 'e', 'em', 'no', 'na']);

// Transforma o que a pessoa digitou numa consulta FTS5 segura: cada palavra vira prefixo.
export function toFtsQuery(q) {
  const words = String(q || '')
    .normalize('NFKC')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 0)
    .slice(0, 12);
  // "o peregrino" acha também "Peregrino Russo": artigos e preposições soltos não precisam bater
  const strong = words.filter((w) => !STOP.has(w.toLowerCase()));
  if (strong.length) words.splice(0, words.length, ...strong);
  return words.map((w) => `"${stem(w.replace(/"/g, ''))}"*`).join(' ');
}

// Singular e plural em -ão/-ões/-ães/-ãos viram o mesmo prefixo: "sertão" acha "Os Sertões".
function stem(w) {
  const m = w.match(/^(.{3,})(ão|ões|ães|ãos|ao|oes|aes|aos)$/iu);
  return m ? m[1] : w;
}

// Busca por campo: cada campo procura nas colunas que fazem sentido para ele.
export const SEARCH_FIELDS = {
  titulo: ['title', 'subtitle'],
  autor: ['authors', 'contributors'],
  assunto: ['subjects', 'description'],
  editora: ['publisher', 'place'],
  isbn: ['isbn'],
};

// Para comparar "é exatamente esse?": sem acento, sem pontuação, minúsculo.
export function plain(s) {
  return String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

// Diz se o livro é exatamente o que a pessoa procurou naquele campo. Autor nunca é exato:
// procurar um autor é pedir todos os livros dele.
export function isExact(book, field, q) {
  const want = plain(q);
  if (!want) return false;
  if (field === 'isbn') {
    const d = String(q).replace(/\D/g, '');
    return d.length >= 10 && String(book.isbn || '').replace(/\D/g, '') === d;
  }
  if (field === 'titulo' || field === '') {
    const t = plain(book.title);
    return t === want || plain(`${book.title} ${book.subtitle || ''}`) === want || t === want.replace(/^(o|a|os|as) /, '') || want === t.replace(/^(o|a|os|as) /, '');
  }
  if (field === 'editora') return plain(book.publisher) === want;
  if (field === 'assunto') return String(book.subjects || '').split(/[;,]/).some((x) => plain(x) === want);
  return false;
}

const SORTS = {
  recentes: 'b.created_at DESC, b.id DESC',
  titulo: 'b.title COLLATE NOCASE ASC',
  autor: 'b.authors COLLATE NOCASE ASC, b.title COLLATE NOCASE ASC',
  ano: 'b.year DESC NULLS LAST, b.title COLLATE NOCASE ASC',
};

export class Library {
  constructor(db) { this.db = db; }

  create(input) {
    const data = clean(input);
    if (!data.title) throw new Error('O título é obrigatório.');
    const keys = Object.keys(data);
    const stmt = this.db.prepare(`INSERT INTO books (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`);
    const { lastInsertRowid } = stmt.run(...keys.map((k) => data[k]));
    return this.get(Number(lastInsertRowid));
  }

  get(id) {
    return this.db.prepare('SELECT * FROM books WHERE id = ?').get(id) ?? null;
  }

  update(id, input) {
    const data = clean(input);
    if ('title' in data && !data.title) throw new Error('O título é obrigatório.');
    const keys = Object.keys(data);
    if (!keys.length) return this.get(id);
    const res = this.db
      .prepare(`UPDATE books SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = datetime('now') WHERE id = ?`)
      .run(...keys.map((k) => data[k]), id);
    return res.changes ? this.get(id) : null;
  }

  delete(id) {
    return this.db.prepare('DELETE FROM books WHERE id = ?').run(id).changes > 0;
  }

  // Procura um livro já cadastrado que seja "o mesmo" (para não duplicar em reimportações).
  findDuplicate({ isbn, title, authors, file_path, kind }) {
    if (file_path) {
      const r = this.db.prepare('SELECT * FROM books WHERE file_path = ?').get(file_path);
      if (r) return r;
    }
    if (isbn) {
      const r = this.db.prepare('SELECT * FROM books WHERE isbn = ? AND kind = ?').get(isbn, kind || 'fisico');
      if (r) return r;
    }
    if (title && !file_path) {
      const r = this.db
        .prepare(`SELECT * FROM books WHERE kind = ? AND lower(title) = lower(?) AND lower(coalesce(authors,'')) = lower(?)`)
        .get(kind || 'fisico', title.trim(), (authors || '').trim());
      if (r) return r;
    }
    return null;
  }

  list({ q = '', field = '', kind = '', sort = 'relevancia', limit = 60, offset = 0, ids = null, favorite = false } = {}) {
    const where = [];
    const params = [];
    let from = 'books b';
    let order = SORTS[sort] || SORTS.recentes;
    if (!SEARCH_FIELDS[field]) field = '';
    let fts = field === 'isbn' ? '' : toFtsQuery(q);
    if (fts && field) fts = `{${SEARCH_FIELDS[field].join(' ')}} : (${fts})`;
    if (field === 'isbn') {
      const d = String(q).replace(/[^0-9xX]/g, '');
      if (d) { where.push("replace(replace(coalesce(b.isbn,''),'-',''),' ','') LIKE ?"); params.push(`%${d}%`); }
    }
    if (fts) {
      from = 'books_fts f JOIN books b ON b.id = f.rowid';
      where.push('books_fts MATCH ?');
      params.push(fts);
      if (!SORTS[sort]) order = 'bm25(books_fts, 10, 6, 8, 3, 3, 1, 4, 2, 1, 5, 2, 2)';
    }
    if (kind === 'fisico' || kind === 'digital') { where.push('b.kind = ?'); params.push(kind); }
    if (favorite) where.push('b.favorite = 1');
    if (Array.isArray(ids)) {
      if (!ids.length) return { total: 0, items: [] };
      where.push(`b.id IN (${ids.map(() => '?').join(',')})`);
      params.push(...ids);
    }
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = this.db.prepare(`SELECT count(*) AS n FROM ${from} ${w}`).get(...params).n;
    const items = this.db
      .prepare(`SELECT b.* FROM ${from} ${w} ORDER BY ${order} LIMIT ? OFFSET ?`)
      .all(...params, Math.min(Math.max(+limit || 60, 1), 500), Math.max(+offset || 0, 0));
    if (!String(q).trim()) return { total, items };
    // os exatos vão para a frente
    const exact = items.filter((b) => isExact(b, field, q)).map((b) => b.id);
    if (exact.length && !SORTS[sort]) items.sort((a, b) => exact.includes(b.id) - exact.includes(a.id));
    return { total, items, field, exact };
  }

  all() {
    return this.db.prepare('SELECT * FROM books ORDER BY id').all();
  }

  stats() {
    const row = this.db.prepare(`
      SELECT count(*) AS total,
        sum(kind = 'fisico') AS fisicos,
        sum(kind = 'digital') AS digitais,
        count(DISTINCT nullif(authors,'')) AS autores,
        sum(coalesce(pages,0)) AS paginas,
        sum(favorite) AS favoritos
      FROM books`).get();
    for (const k of Object.keys(row)) row[k] = row[k] ?? 0;
    return row;
  }

  getSetting(key) {
    return this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key)?.value ?? null;
  }

  setSetting(key, value) {
    this.db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
  }
}
