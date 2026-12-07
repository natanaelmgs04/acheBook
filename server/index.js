// Servidor do acheBook. Roda no computador da pessoa e só aceita conexões dele mesmo (127.0.0.1).
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { openDb, FIELDS } from './db.js';
import { readSheet, mapColumns, rowsToBooks, saveBooks, SYNONYMS } from './importer.js';
import { scanFolder } from './scanner.js';
import { createSources } from './sources.js';
import { createEnricher, enrichBook, lookupIsbn } from './covers.js';
import { aiAvailable, aiSearch, providerOf, warmUpAI } from './ai.js';
import { normalizeIsbn } from './isbn.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.resolve(process.env.ACHEBOOK_DATA || path.join(ROOT, 'data'));
const COVERS = path.join(DATA, 'covers');
const PORT = +(process.env.PORT || 4321);
fs.mkdirSync(COVERS, { recursive: true });

const lib = openDb(path.join(DATA, 'achebook.db'));
const enricher = createEnricher(lib, COVERS);
const sources = createSources({ lib, enricher, dataDir: DATA, log: (m) => console.log(`  ${m}`) });
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '2mb' }));

const pending = new Map(); // planilhas enviadas aguardando confirmação
const savedKey = () => lib.getSetting('anthropic_key');
const wrap = (fn) => (req, res) => Promise.resolve().then(() => fn(req, res)).catch((e) => {
  if (!e.status || e.status >= 500) console.error(e);
  res.status(e.status || 400).json({ error: e.message || 'Algo deu errado.' });
});
const notFound = () => Object.assign(new Error('Livro não encontrado.'), { status: 404 });
const bookId = (req) => {
  const b = lib.get(+req.params.id);
  if (!b) throw notFound();
  return b;
};

// ---------- configuração e números ----------
app.get('/api/config', (req, res) => {
  res.json({
    ai: aiAvailable(savedKey()),
    aiKeySaved: Boolean(savedKey()),
    aiProvider: aiAvailable(savedKey()) ? providerOf(savedKey()) : null,
    digitalFolder: lib.getSetting('digital_folder'),
    sheetPath: lib.getSetting('sheet_path'),
    home: os.homedir(),
    synonyms: Object.keys(SYNONYMS),
    fields: FIELDS,
  });
});

app.put('/api/config', wrap((req, res) => {
  if ('anthropicKey' in req.body) {
    lib.setSetting('anthropic_key', String(req.body.anthropicKey || '').trim() || null);
    warmUpAI(savedKey()).catch(() => {});
  }
  res.json({ ok: true, ai: aiAvailable(savedKey()) });
}));

app.get('/api/stats', (req, res) => res.json({ ...lib.stats(), enrich: enricher.state }));

// ---------- livros (CRUD) ----------
app.get('/api/books', wrap((req, res) => {
  const { q = '', field = '', kind = '', sort, limit, offset, favorite } = req.query;
  res.json(lib.list({ q, field, kind, sort, limit, offset, favorite: favorite === '1' }));
}));

app.get('/api/books/:id', wrap((req, res) => res.json(bookId(req))));

function prepare(body) {
  const b = { ...body };
  if ('isbn' in b && b.isbn) {
    const n = normalizeIsbn(b.isbn);
    if (!n) throw new Error('Esse ISBN não parece válido. Confira os números (10 ou 13 dígitos).');
    b.isbn = n;
  }
  return b;
}

app.post('/api/books', wrap((req, res) => {
  const book = lib.create(prepare(req.body));
  if (!book.cover) enricher.add([book.id]);
  res.status(201).json(book);
}));

app.put('/api/books/:id', wrap((req, res) => {
  bookId(req);
  res.json(lib.update(+req.params.id, prepare(req.body)));
}));

app.delete('/api/books/:id', wrap((req, res) => {
  const b = bookId(req);
  lib.delete(b.id);
  fs.rm(path.join(COVERS, `${b.id}.jpg`), { force: true }, () => {});
  res.json({ ok: true });
}));

// Busca capa e dados na internet agora (botão "Completar dados")
app.post('/api/books/:id/enrich', wrap(async (req, res) => {
  const b = bookId(req);
  const patch = await enrichBook(lib, b, COVERS);
  res.json({ book: lib.get(b.id), found: Object.keys(patch) });
}));

// Capa enviada pela tela: foto tirada pela pessoa ou primeira página do PDF (gerada no navegador)
app.post('/api/books/:id/cover', express.raw({ type: ['image/*'], limit: '12mb' }), wrap(async (req, res) => {
  const b = bookId(req);
  if (!req.body?.length) throw new Error('Imagem vazia.');
  const name = `${b.id}.jpg`;
  await fs.promises.writeFile(path.join(COVERS, name), req.body);
  res.json(lib.update(b.id, { cover: `/covers/${name}?v=${Date.now()}` }));
}));

// Arquivo digital: só os que estão no catálogo (nunca um caminho qualquer)
app.get('/api/books/:id/file', wrap(async (req, res) => {
  const b = bookId(req);
  if (!b.file_path || !fs.existsSync(b.file_path)) throw Object.assign(new Error('O arquivo não está mais nesse lugar. Ele pode ter sido movido ou apagado.'), { status: 404 });
  res.sendFile(b.file_path, { headers: { 'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(path.basename(b.file_path))}` } });
}));

// Abre no programa padrão do computador (para EPUB, MOBI, DOC… que o navegador não mostra)
app.post('/api/books/:id/open', wrap((req, res) => {
  const b = bookId(req);
  if (!b.file_path || !fs.existsSync(b.file_path)) throw Object.assign(new Error('O arquivo não está mais nesse lugar.'), { status: 404 });
  const reveal = req.query.pasta === '1';
  if (process.platform === 'win32') {
    if (reveal) spawn('explorer.exe', [`/select,${b.file_path}`], { detached: true, stdio: 'ignore' }).unref();
    else spawn('cmd.exe', ['/c', 'start', '""', b.file_path], { detached: true, stdio: 'ignore', windowsVerbatimArguments: false }).unref();
  } else {
    spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [reveal ? path.dirname(b.file_path) : b.file_path], { detached: true, stdio: 'ignore' }).unref();
  }
  res.json({ ok: true });
}));

// Dados de um ISBN para preencher o formulário (não grava nada)
app.get('/api/lookup/isbn/:isbn', wrap(async (req, res) => {
  const isbn = normalizeIsbn(req.params.isbn);
  if (!isbn) throw new Error('Esse ISBN não parece válido. Confira os números (10 ou 13 dígitos).');
  const info = await lookupIsbn(isbn);
  if (!info.title) throw Object.assign(new Error('Não achei esse ISBN nas bases de livros. Preencha à mão.'), { status: 404 });
  res.json({ isbn, ...info });
}));

// ---------- importação da planilha ----------
app.post('/api/import/sheet/preview', express.raw({ type: () => true, limit: '40mb' }), wrap(async (req, res) => {
  const filename = decodeURIComponent(req.get('x-filename') || 'planilha.xlsx');
  if (!/\.(xlsx|csv|tsv|txt)$/i.test(filename)) throw new Error('Envie uma planilha .xlsx ou .csv. (Se for .xls antigo, salve como .xlsx no Excel.)');
  const { headers, rows } = await readSheet(req.body, filename);
  if (!headers.length) throw new Error('Não encontrei dados nessa planilha.');
  const mapping = mapColumns(headers);
  const token = crypto.randomUUID();
  pending.set(token, { headers, rows, at: Date.now() });
  for (const [k, v] of pending) if (Date.now() - v.at > 3600e3) pending.delete(k);
  const { books, warnings } = rowsToBooks(headers, rows, mapping);
  res.json({ token, filename, headers, mapping, total: books.length, sample: books.slice(0, 6), warnings: warnings.slice(0, 20), warningCount: warnings.length });
}));

app.post('/api/import/sheet/commit', wrap((req, res) => {
  const p = pending.get(req.body.token);
  if (!p) throw new Error('A planilha expirou. Envie de novo, por favor.');
  const mapping = req.body.mapping || mapColumns(p.headers);
  const { books, warnings } = rowsToBooks(p.headers, p.rows, mapping);
  const result = saveBooks(lib, books);
  pending.delete(req.body.token);
  enricher.add(result.ids.filter((id) => !lib.get(id)?.cover));
  res.json({ ...result, warnings: warnings.length });
}));

// ---------- pasta de digitais ----------
// Lista subpastas para a pessoa escolher (o navegador não informa caminhos de pastas)
app.get('/api/folders', wrap(async (req, res) => {
  let dir = req.query.path ? path.resolve(String(req.query.path)) : null;
  if (!dir) {
    const roots = [os.homedir(), path.join(os.homedir(), 'Documents'), path.join(os.homedir(), 'Downloads'), path.join(os.homedir(), 'OneDrive'), path.join(os.homedir(), 'Desktop')];
    if (process.platform === 'win32') for (const l of 'CDEFGH') if (fs.existsSync(`${l}:\\`)) roots.push(`${l}:\\`);
    return res.json({ path: null, parent: null, dirs: roots.filter((r) => fs.existsSync(r)).map((r) => ({ name: r, path: r })) });
  }
  const entries = await fs.promises.readdir(dir, { withFileTypes: true }).catch(() => { throw new Error('Não consegui abrir essa pasta.'); });
  const dirs = entries.filter((e) => e.isDirectory() && !e.name.startsWith('.') && !e.name.startsWith('$')).map((e) => ({ name: e.name, path: path.join(dir, e.name) })).sort((a, b) => a.name.localeCompare(b.name, 'pt'));
  const books = entries.filter((e) => e.isFile() && /\.(pdf|epub|mobi|azw3?|djvu|docx?|odt|rtf|txt|cbz|cbr|fb2)$/i.test(e.name)).length;
  const parent = path.dirname(dir) === dir ? null : path.dirname(dir);
  const sheets = req.query.planilhas ? entries.filter((e) => e.isFile() && /\.(xlsx|csv)$/i.test(e.name) && !e.name.startsWith('~$')).map((e) => ({ name: e.name, path: path.join(dir, e.name) })).sort((a, b) => a.name.localeCompare(b.name, 'pt')) : undefined;
  res.json({ path: dir, parent, dirs, books, sheets });
}));

app.post('/api/import/folder', wrap(async (req, res) => {
  const dir = String(req.body.path || '').trim();
  if (!dir) throw new Error('Escolha a pasta dos livros digitais.');
  const { files } = await scanFolder(dir);
  const result = saveBooks(lib, files);
  lib.setSetting('digital_folder', path.resolve(dir));
  // Arquivos que sumiram da pasta continuam no catálogo, marcados para a pessoa decidir
  const known = new Set(files.map((f) => f.file_path));
  let missing = 0;
  for (const b of lib.list({ kind: 'digital', limit: 500000, sort: 'titulo' }).items) {
    if (b.file_path?.startsWith(path.resolve(dir)) && !known.has(b.file_path)) {
      missing++;
      if (b.status !== 'sumiu') lib.update(b.id, { status: 'sumiu' });
    } else if (b.status === 'sumiu' && known.has(b.file_path)) lib.update(b.id, { status: null });
  }
  enricher.add(result.ids.filter((id) => { const b = lib.get(id); return !b.cover && b.file_type !== 'pdf'; }));
  res.json({ ...result, found: files.length, missing });
}));

// ---------- planilha e pasta vigiadas ----------
app.get('/api/sources', (req, res) => res.json(sources.info()));
app.get('/api/version', (req, res) => res.json({ version: sources.version }));
app.post('/api/sources/sheet', wrap(async (req, res) => { await sources.setSheet(req.body.path); res.json(sources.info()); }));
app.post('/api/sources/folder', wrap(async (req, res) => { await sources.setFolder(req.body.path); res.json(sources.info()); }));
app.post('/api/sources/sync', wrap(async (req, res) => { await sources.syncSheet(); await sources.syncFolder(); res.json(sources.info()); }));
app.post('/api/sheet/add', wrap(async (req, res) => {
  try {
    const book = await sources.addToSheet(req.body || {}, { force: Boolean(req.body?.force) });
    res.json({ book });
  } catch (e) {
    if (e.duplicate) return res.status(409).json({ error: e.message, duplicate: e.duplicate });
    throw e;
  }
}));
app.post('/api/folder/add', express.raw({ type: () => true, limit: '600mb' }), wrap(async (req, res) => {
  const h = (k) => decodeURIComponent(req.get(k) || '');
  const book = await sources.addToFolder(req.body, { filename: h('x-filename'), title: h('x-title'), authors: h('x-authors'), year: h('x-year'), subfolder: h('x-subfolder') });
  res.json({ book });
}));

app.get('/api/enrich/status', (req, res) => res.json(enricher.state));
app.post('/api/enrich/all', (req, res) => {
  const ids = lib.all().filter((b) => !b.cover && !(b.kind === 'digital' && b.file_type === 'pdf')).map((b) => b.id);
  enricher.add(ids);
  res.json({ queued: ids.length });
});

// ---------- busca por IA ----------
app.post('/api/search/ai', wrap(async (req, res) => {
  const q = String(req.body.q || '').trim();
  if (!q) throw new Error('Escreva o que você procura.');
  if (!aiAvailable(savedKey())) throw Object.assign(new Error('A busca por IA ainda não foi ativada. Peça para configurar a chave em Configurações.'), { status: 409 });
  const books = lib.all();
  if (!books.length) return res.json({ resposta: 'Sua biblioteca ainda está vazia.', livros: [] });
  const result = await aiSearch(books, q, savedKey());
  const byId = new Map(books.map((b) => [b.id, b]));
  res.json({ resposta: result.resposta, items: result.livros.map((l) => ({ ...byId.get(l.id), motivo: l.motivo })) });
}));

// ---------- cópia de segurança ----------
app.get('/api/export.csv', (req, res) => {
  const cols = ['id', ...FIELDS.filter((f) => f !== 'cover')];
  const esc = (v) => (v === null || v === undefined ? '' : /[";\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const lines = [cols.join(';'), ...lib.all().map((b) => cols.map((c) => esc(b[c])).join(';'))];
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="achebook-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send('﻿' + lines.join('\r\n'));
});

// ---------- arquivos estáticos ----------
app.use('/covers', express.static(COVERS, { maxAge: '30d' }));
app.use('/vendor/fonts/literata', express.static(path.join(ROOT, 'node_modules', '@fontsource-variable', 'literata'), { maxAge: '30d' }));
app.use('/vendor/fonts/bricolage', express.static(path.join(ROOT, 'node_modules', '@fontsource-variable', 'bricolage-grotesque'), { maxAge: '30d' }));
app.use('/vendor/pdfjs', express.static(path.join(ROOT, 'node_modules', 'pdfjs-dist', 'build')));
app.use('/vendor/three', express.static(path.join(ROOT, 'node_modules', 'three'), { maxAge: '30d' }));
app.use('/vendor/gsap', express.static(path.join(ROOT, 'node_modules', 'gsap'), { maxAge: '30d' }));
app.use('/vendor/lenis', express.static(path.join(ROOT, 'node_modules', 'lenis', 'dist'), { maxAge: '30d' }));
app.use(express.static(path.join(ROOT, 'public'), { extensions: ['html'] }));
app.use('/api', (req, res) => res.status(404).json({ error: 'Rota não encontrada.' }));

export function start(port = PORT) {
  warmUpAI(savedKey()).catch(() => {});
  sources.start().catch((e) => console.error(e));
  return app.listen(port, '127.0.0.1', () => {
    console.log(`\n  acheBook aberto em http://localhost:${port}\n  (feche esta janela para desligar)\n`);
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) start();
export { app, lib, sources };
