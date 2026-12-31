import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { searchList } from '../public/js/search.js';
import { openDb } from '../server/db.js';
import { answer } from '../server/mdns.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'achebook-tablet-'));
process.env.ACHEBOOK_DATA = tmp;
process.env.TABLET_PORT = '0';
const { app, lib, sources, tablet } = await import('../server/index.js');
let pc, base, net, token, book;
const secret = path.join(tmp, 'segredo.txt');

before(async () => {
  await new Promise((r) => { pc = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${pc.address().port}`;
  const dir = path.join(tmp, 'livros');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'John Bunyan - O Peregrino (1678).txt'), 'Caminhando pelo deserto deste mundo');
  fs.writeFileSync(secret, 'segredo');
  await sources.setFolder(dir);
  book = lib.all()[0];
});
after(async () => { await tablet.stop(); sources.stop(); pc.closeAllConnections(); pc.close(); });

const call = async (url, { method = 'GET', body, auth = token, headers = {} } = {}) => {
  const r = await fetch(net + url, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(auth ? { Authorization: `Bearer ${auth}` } : {}), ...headers }, body: body && JSON.stringify(body) });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* não é json */ }
  return { status: r.status, text, json, headers: r.headers };
};

test('a porta do tablet só abre quando a pessoa pede o código', async () => {
  assert.equal((await fetch(`${base}/api/tablet`).then((r) => r.json())).on, false);
  assert.equal((await fetch(`${base}/api/tablet/codigo`, { method: 'POST', headers: { Origin: 'http://site-qualquer.com' } })).status, 403);
  const i = await fetch(`${base}/api/tablet/codigo`, { method: 'POST' }).then((r) => r.json());
  assert.equal(i.on, true);
  assert.match(i.code.value, /^\d{6}$/);
  net = `http://127.0.0.1:${(await tablet.info()).addresses[0]?.split(':')[1]}`;
});

test('sem parear, só as telas: nenhum livro', async () => {
  const page = await call('/');
  assert.equal(page.status, 200);
  assert.match(page.text, /data-tablet/);
  assert.equal((await call('/js/app.js')).status, 200);
  for (const u of ['/api/tablet/catalogo', '/api/tablet/estado', '/api/books', '/api/config', '/api/export.csv', `/api/books/${book.id}/file`, '/covers/1.jpg', '/api/tablet']) assert.equal((await call(u)).status, 401, u);
  assert.equal((await call('/api/tablet/catalogo', { auth: 'x'.repeat(43) })).status, 401);
});

test('código errado várias vezes deixa de valer; o certo serve uma vez', async () => {
  const right = (await tablet.info()).code.value;
  const wrong = right === '000000' ? '111111' : '000000';
  for (let i = 0; i < 4; i++) assert.equal((await call('/api/tablet/parear', { method: 'POST', body: { codigo: wrong } })).status, 403);
  assert.equal((await call('/api/tablet/parear', { method: 'POST', body: { codigo: wrong } })).status, 429);
  assert.equal((await call('/api/tablet/parear', { method: 'POST', body: { codigo: right } })).status, 410);
  const fresh = tablet.newCode();
  const ok = await call('/api/tablet/parear', { method: 'POST', body: { codigo: fresh, nome: 'Tablet do vovô' } });
  assert.equal(ok.status, 200);
  token = ok.json.token;
  assert.equal((await call('/api/tablet/parear', { method: 'POST', body: { codigo: fresh } })).status, 410);
  assert.equal((await tablet.info()).devices[0].name, 'Tablet do vovô');
  assert.ok(!lib.getSetting('tablet_devices').includes(token), 'a senha do tablet não fica guardada em texto');
});

test('pareado: catálogo, arquivo e favorito', async () => {
  const c = (await call('/api/tablet/catalogo')).json;
  assert.equal(c.books.length, 1);
  assert.equal(c.books[0].file_path, 'John Bunyan - O Peregrino (1678).txt');
  assert.match((await call(`/api/books/${book.id}/file`)).text, /Caminhando/);
  assert.equal((await call('/api/tablet/estado')).json.stamp, c.stamp);
  assert.equal((await call(`/api/books/${book.id}`, { method: 'PUT', body: { favorite: 1 } })).json.favorite, 1);
  assert.notEqual((await call('/api/tablet/estado')).json.stamp, c.stamp);
});

test('o tablet não lê outros arquivos nem mexe na configuração do computador', async () => {
  await call(`/api/books/${book.id}`, { method: 'PUT', body: { favorite: 0, file_path: secret, title: 'x' } });
  assert.equal(lib.get(book.id).file_path, book.file_path);
  assert.equal(lib.get(book.id).title, book.title);
  const tries = [['GET', '/api/config'], ['PUT', '/api/config'], ['POST', '/api/pick'], ['POST', '/api/sources/folder'], ['POST', '/api/sources/sheet'], ['POST', '/api/books'], ['DELETE', `/api/books/${book.id}`], ['POST', `/api/books/${book.id}/open`], ['POST', '/api/import/folder'], ['POST', '/api/tablet/codigo'], ['GET', '/api/tablet'], ['GET', '/API/config'], ['GET', '/js/%2e%2e/api/config']];
  for (const [method, u] of tries) assert.ok([401, 403, 404].includes((await call(u, { method, body: method === 'GET' ? undefined : { path: tmp } })).status), `${method} ${u}`);
  const raw = await new Promise((ok) => http.get({ port: new URL(net).port, path: '/js/../api/config', headers: { Authorization: `Bearer ${token}` } }, (r) => { r.resume(); ok(r.statusCode); }));
  assert.equal(raw, 403);
});

test('só o aplicativo pode chamar de outra origem', async () => {
  const pre = await call(`/api/books/${book.id}`, { method: 'OPTIONS', auth: null, headers: { Origin: 'http://achebook.tablet' } });
  assert.equal(pre.status, 204);
  assert.equal((await call('/api/tablet/ola', { headers: { Origin: 'http://outro.com' } })).headers.get('access-control-allow-origin'), null);
});

test('a câmera leva ao endereço com o código, e o nome fixo responde só por ele', async () => {
  const code = tablet.newCode();
  const i = await tablet.info();
  if (i.addresses.length) assert.equal(i.link, `http://${i.addresses[0]}/ligar#${code}`);
  const page = await call('/ligar', { auth: null });
  assert.equal(page.status, 200);
  assert.ok(!page.text.includes(code));
  const ask = (name, type, cls = 1) => Buffer.concat([Buffer.from([0x12, 0x34, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0]), ...name.split('.').map((p) => Buffer.concat([Buffer.from([p.length]), Buffer.from(p)])), Buffer.from([0, 0, type, cls >> 8, cls & 255])]);
  const a = answer(ask('AcheBook.local', 1), '192.168.0.7', true);
  assert.deepEqual([...a.data.subarray(-4)], [192, 168, 0, 7]);
  assert.equal(a.data.readUInt16BE(0), 0x1234);
  assert.equal(a.unicast, true);
  assert.equal(answer(ask('achebook.local', 1), '192.168.0.7', false).unicast, false);
  assert.equal(answer(ask('achebook.local', 1, 0x8001), '192.168.0.7', false).unicast, true);
  assert.ok(answer(ask('achebook.local', 28), '192.168.0.7', true));
  assert.equal(answer(ask('impressora.local', 1), '192.168.0.7', true), null);
  assert.equal(answer(a.data, '192.168.0.7', true), null, 'não responde a respostas');
  for (const bad of [Buffer.alloc(0), Buffer.alloc(12, 255), Buffer.from('0000000000010000000000c00c00010001', 'hex')]) assert.equal(answer(bad, '192.168.0.7', true), null);
});

test('responde quando o tablet procura na rede', async () => {
  const s = dgram.createSocket('udp4');
  const got = new Promise((ok, no) => { s.once('message', (m) => ok(JSON.parse(m))); setTimeout(() => no(new Error('sem resposta')), 3000).unref(); });
  s.send('acheBook?', +new URL(net).port, '127.0.0.1');
  const r = await got.finally(() => s.close());
  assert.equal(r.app, 'acheBook');
  assert.equal(r.porta, +new URL(net).port);
});

test('tirar o aparelho no computador corta o acesso', async () => {
  const id = (await tablet.info()).devices[0].id;
  await fetch(`${base}/api/tablet/aparelhos/${id}`, { method: 'DELETE' });
  assert.equal((await call('/api/tablet/catalogo')).status, 401);
});

test('a busca do tablet acha os mesmos livros que a do computador', () => {
  const l = openDb(':memory:');
  [['O Peregrino', 'John Bunyan', 'Alegoria', 'Mundo Cristão', '9788573259780'], ['Relatos de um Peregrino Russo', 'Anônimo', 'Oração', 'Paulus', null], ['Cristianismo Puro e Simples', 'C. S. Lewis', 'Apologética; Oração', 'Thomas Nelson', '9788578601577'], ['Orações', 'C. S. Lewis', 'Orações e devoção', 'Ultimato', null], ['Os Sertões', 'Euclides da Cunha', 'História', 'Ubu', null]]
    .forEach(([title, authors, subjects, publisher, isbn]) => l.create({ title, authors, subjects, publisher, isbn, kind: 'fisico' }));
  const ids = (r) => r.items.map((b) => b.id).sort();
  for (const [q, field] of [['peregrino', ''], ['o peregrino', 'titulo'], ['lewis', 'autor'], ['oração', 'assunto'], ['oracao', ''], ['sertão', ''], ['sertão', 'titulo'], ['mundo', 'editora'], ['978-85-7325', 'isbn'], ['lewis simples', ''], ['nada disso', ''], ['', '']]) {
    const a = l.list({ q, field });
    const b = searchList(l.all(), { q, field });
    assert.deepEqual(ids(b), ids(a), `${q} (${field})`);
    assert.deepEqual([...(b.exact || [])].sort(), [...(a.exact || [])].sort(), `exato: ${q}`);
  }
});
