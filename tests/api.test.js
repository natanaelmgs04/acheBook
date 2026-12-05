import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'achebook-api-'));
process.env.ACHEBOOK_DATA = tmp;
const { app } = await import('../server/index.js');
let server, base;

before(() => new Promise((r) => { server = app.listen(0, '127.0.0.1', () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); }));
after(() => server.close());

const api = (p, opts = {}) => fetch(base + p, { ...opts, headers: { 'Content-Type': 'application/json', ...opts.headers } }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));

test('CRUD pela API', async () => {
  const c = await api('/api/books', { method: 'POST', body: JSON.stringify({ title: 'Capitães da Areia', authors: 'Jorge Amado', isbn: '', location: 'Sala' }) });
  assert.equal(c.status, 201);
  const id = c.body.id;
  assert.equal((await api(`/api/books?q=capitaes`)).body.total, 1);
  const u = await api(`/api/books/${id}`, { method: 'PUT', body: JSON.stringify({ year: 1937 }) });
  assert.equal(u.body.year, 1937);
  const bad = await api(`/api/books/${id}`, { method: 'PUT', body: JSON.stringify({ isbn: '123' }) });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /ISBN/);
  assert.equal((await api(`/api/books/${id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await api(`/api/books/${id}`)).status, 404);
});

test('importa planilha csv em duas etapas', async () => {
  const csv = 'Título e subtítulo;Autoria;Dados de publicação;Descrição física;ISBN\nO Quinze: romance;Rachel de Queiroz;José Olympio, Rio de Janeiro, 1930;1. ed., 208 p.;\n';
  const p = await fetch(`${base}/api/import/sheet/preview`, { method: 'POST', headers: { 'x-filename': 'livros.csv' }, body: csv }).then((r) => r.json());
  assert.equal(p.total, 1);
  assert.equal(p.sample[0].subtitle, 'romance');
  assert.equal(p.sample[0].publisher, 'José Olympio');
  assert.equal(p.sample[0].pages, 208);
  const c = await api('/api/import/sheet/commit', { method: 'POST', body: JSON.stringify({ token: p.token }) });
  assert.equal(c.body.created, 1);
});

test('pasta de digitais e arquivo só pelo catálogo', async () => {
  const dir = path.join(tmp, 'digitais');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'Lima Barreto - Triste Fim de Policarpo Quaresma.txt'), 'texto');
  const r = await api('/api/import/folder', { method: 'POST', body: JSON.stringify({ path: dir }) });
  assert.equal(r.body.created, 1);
  const book = (await api('/api/books?kind=digital')).body.items[0];
  assert.equal(book.authors, 'Lima Barreto');
  const f = await fetch(`${base}/api/books/${book.id}/file`);
  assert.equal(await f.text(), 'texto');
  const again = await api('/api/import/folder', { method: 'POST', body: JSON.stringify({ path: dir }) });
  assert.equal(again.body.created, 0);
  assert.equal((await api('/api/import/folder', { method: 'POST', body: JSON.stringify({ path: path.join(dir, 'x') }) })).status, 400);
});

test('IA desligada responde com aviso claro', async () => {
  if (process.env.ANTHROPIC_API_KEY) return;
  const r = await api('/api/config');
  if (r.body.ai) return; // máquina com credencial da Anthropic
  const s = await api('/api/search/ai', { method: 'POST', body: JSON.stringify({ q: 'romance nordestino' }) });
  assert.equal(s.status, 409);
});
