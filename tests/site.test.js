import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'achebook-site-'));
process.env.ACHEBOOK_DATA = tmp;
process.env.ACHEBOOK_SITE_PORT = '0';
const { lib, sources, site } = await import('../server/index.js');
const SENHA = 'uma-senha-de-teste';
let net, token, book;

before(async () => {
  const dir = path.join(tmp, 'livros');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'John Bunyan - O Peregrino (1678).txt'), 'Caminhando pelo deserto deste mundo');
  await sources.setFolder(dir);
  book = lib.all()[0];
});
after(async () => { await site.stop(); sources.stop(); });

const call = async (url, { method = 'GET', body, auth = token } = {}) => {
  const r = await fetch(net + url, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(auth ? { Authorization: `Bearer ${auth}` } : {}) }, body: body && JSON.stringify(body) });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* não é json */ }
  return { status: r.status, text, json, headers: r.headers };
};
const enter = (senha) => call('/api/tablet/entrar', { method: 'POST', body: { senha }, auth: null });

test('sem senha criada, o site não abre; senha curta não vale', async () => {
  assert.equal(site.wanted(), false);
  await assert.rejects(site.start(), /senha/);
  await assert.rejects(site.setPassword('curta'), /pelo menos/);
  await site.setPassword(SENHA);
  assert.ok(!lib.getSetting('site_password').includes(SENHA));
  await site.start();
  assert.equal(site.address().address, '127.0.0.1');
  net = `http://127.0.0.1:${site.address().port}`;
});

test('de fora: apresentação e tela de entrada, nenhum livro nem dado do computador', async () => {
  assert.match((await call('/')).text, /melhor avô que eu poderia ter/);
  const page = await call('/app');
  assert.match(page.text, /data-tablet data-site/);
  assert.match(page.headers.get('x-robots-tag'), /noindex/);
  assert.equal((await call('/js/app.js')).status, 200);
  for (const u of ['/api/tablet/ola', '/api/tablet/catalogo', '/api/tablet/estado', '/api/books', '/api/config', '/api/export.csv', `/api/books/${book.id}/file`, '/covers/1.jpg', '/api/tablet', '/js/%2e%2e/api/config']) assert.equal((await call(u)).status, 401, u);
});

test('com a senha: consulta, lê e muda o favorito, mas não mexe na configuração', async () => {
  assert.equal((await enter('errada-errada')).status, 403);
  const ok = await enter(SENHA);
  assert.equal(ok.status, 200);
  assert.ok(!JSON.stringify(ok.json).includes(os.hostname()));
  token = ok.json.token;
  assert.equal((await call('/api/tablet/catalogo')).json.books[0].file_path, 'John Bunyan - O Peregrino (1678).txt');
  const file = await call(`/api/books/${book.id}/file`);
  assert.match(file.text, /Caminhando/);
  assert.equal((await call(`/api/books/${book.id}`, { method: 'PUT', body: { favorite: 1 } })).json.favorite, 1);
  for (const [m, u] of [['GET', '/api/config'], ['PUT', '/api/config'], ['POST', '/api/pick'], ['POST', '/api/sources/folder'], ['POST', `/api/books/${book.id}/open`], ['POST', '/api/tablet/codigo'], ['GET', '/api/tablet'], ['GET', '/api/export.csv']]) assert.equal((await call(u, { method: m, body: m === 'GET' ? undefined : {} })).status, 403, `${m} ${u}`);
});

test('sair e trocar a senha cortam o acesso', async () => {
  assert.equal((await call('/api/tablet/sair', { method: 'POST' })).status, 200);
  assert.equal((await call('/api/tablet/catalogo')).status, 401);
  token = (await enter(SENHA)).json.token;
  assert.equal((await call('/api/tablet/estado')).status, 200);
  await site.setPassword(`${SENHA}-nova`);
  assert.equal((await call('/api/tablet/estado')).status, 401);
  assert.equal((await enter(SENHA)).status, 403);
});

test('muitas senhas erradas de uma vez travam a entrada, sem derrubar quem já entrou', async () => {
  token = (await enter(`${SENHA}-nova`)).json.token;
  const all = await Promise.all(Array.from({ length: 20 }, () => enter('errada-errada')));
  assert.ok(all.filter((r) => r.status === 403).length <= 10);
  assert.equal((await enter(`${SENHA}-nova`)).status, 429);
  assert.equal((await call('/api/tablet/estado')).status, 200);
});
