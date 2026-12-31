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
import { pickNative } from './dialog.js';
import { createEnricher, enrichBook, lookupIsbn } from './covers.js';
import { aiAvailable, aiSearch, providerOf, warmUpAI } from './ai.js';
import { normalizeIsbn } from './isbn.js';
import { createTablet } from './tablet.js';
import { createSite } from './site.js';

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
const shared = { app, lib, sources, publicDir: path.join(ROOT, 'public'), ai: () => ({ ai: aiAvailable(savedKey()), aiProvider: aiAvailable(savedKey()) ? providerOf(savedKey()) : null }) };
const tablet = createTablet(shared);
const site = createSite(shared);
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
app.post('/api/import/folder', wrap(async (req, res) => {
  const dir = String(req.body.path || '').trim();
  if (!dir) throw new Error('Escolha a pasta dos livros digitais.');
  const { files } = await scanFolder(dir);
  const result = saveBooks(lib, files, { skipErrors: true });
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
const BUILD = (() => { try { return fs.readFileSync(path.join(ROOT, 'build.txt'), 'utf8').trim(); } catch { return 'dev'; } })();
app.get('/api/version', (req, res) => res.json({ version: sources.version, build: BUILD }));
app.post('/api/sources/sheet', wrap(async (req, res) => { await sources.setSheet(req.body.path); res.json(sources.info()); }));
app.post('/api/sources/folder', wrap(async (req, res) => { await sources.setFolder(req.body.path); res.json(sources.info()); }));
// Abre a janela normal do Explorador de Arquivos do Windows (o navegador não revela caminhos)
app.post('/api/pick', wrap(async (req, res) => {
  const kind = req.body?.kind === 'folder' ? 'folder' : 'sheet';
  const info = sources.info();
  const cur = kind === 'sheet' ? info.sheet.path : info.folder.path;
  const start = cur ? (kind === 'sheet' ? path.dirname(cur) : cur) : '';
  const chosen = await pickNative(kind, { start: start && fs.existsSync(start) ? start : '' });
  if (!chosen) return res.json({ cancelled: true });
  if (kind === 'sheet') {
    if (!/.(xlsx|csv)$/i.test(chosen)) throw new Error('Escolha uma planilha do Excel (.xlsx) ou um arquivo .csv.');
    await sources.setSheet(chosen);
  } else await sources.setFolder(chosen);
  res.json({ path: chosen, ...sources.info() });
}));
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
// Corrigir e excluir mexem na fonte: a linha da planilha ou o arquivo da pasta
app.put('/api/books/:id/fonte', wrap(async (req, res) => res.json({ book: await sources.editBook(req.params.id, req.body || {}) })));
app.delete('/api/books/:id/fonte', wrap(async (req, res) => {
  try {
    const r = await sources.removeBook(req.params.id, { force: req.query.todas === '1' });
    fs.rm(path.join(COVERS, `${+req.params.id}.jpg`), { force: true }, () => {});
    res.json({ ok: true, rows: r.rows });
  } catch (e) {
    if (e.rows) return res.status(409).json({ error: e.message, rows: e.rows });
    throw e;
  }
}));
app.post('/api/folder/add', express.raw({ type: () => true, limit: '600mb' }), wrap(async (req, res) => {
  const h = (k) => decodeURIComponent(req.get(k) || '');
  const book = await sources.addToFolder(req.body, { filename: h('x-filename'), title: h('x-title'), authors: h('x-authors'), year: h('x-year'), subfolder: h('x-subfolder') });
  res.json({ book });
}));

// ---------- tablet: ligar, código e aparelhos (só neste computador; o tablet entra por outra porta) ----------
const sameSite = (req) => { const o = req.get('origin'); if (o && new URL(o).host !== req.get('host')) throw Object.assign(new Error('Pedido recusado.'), { status: 403 }); };
app.get('/api/tablet', (req, res) => res.json(tablet.info()));
app.post('/api/tablet/codigo', wrap(async (req, res) => { sameSite(req); await tablet.start(); tablet.newCode(); res.json(tablet.info()); }));
app.delete('/api/tablet/aparelhos/:id', wrap((req, res) => { sameSite(req); tablet.forget(req.params.id); res.json(tablet.info()); }));
app.post('/api/tablet/desligar', wrap(async (req, res) => { sameSite(req); await tablet.turnOff(); res.json(tablet.info()); }));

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
app.use('/vendor/pdfjs-dist', express.static(path.join(ROOT, 'node_modules', 'pdfjs-dist')));
app.use('/vendor/jszip', express.static(path.join(ROOT, 'node_modules', 'jszip', 'dist'), { maxAge: '30d' }));
app.use('/vendor/three', express.static(path.join(ROOT, 'node_modules', 'three'), { maxAge: '30d' }));
app.use('/vendor/gsap', express.static(path.join(ROOT, 'node_modules', 'gsap'), { maxAge: '30d' }));
app.use('/vendor/lenis', express.static(path.join(ROOT, 'node_modules', 'lenis', 'dist'), { maxAge: '30d' }));
app.use(express.static(path.join(ROOT, 'public'), { extensions: ['html'] }));
app.use('/api', (req, res) => res.status(404).json({ error: 'Rota não encontrada.' }));

export function start(port = PORT) {
  warmUpAI(savedKey()).catch(() => {});
  sources.start().catch((e) => console.error(e));
  if (tablet.wanted()) tablet.start().catch((e) => console.error(`  tablet: ${e.message}`));
  if (site.wanted()) site.start().catch((e) => console.error(`  site: ${e.message}`));
  return app.listen(port, '127.0.0.1', () => {
    console.log(`\n  acheBook aberto em http://localhost:${port}\n  (feche esta janela para desligar)\n`);
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) start();
export { app, lib, sources, tablet, site };
