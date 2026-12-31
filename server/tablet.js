// Acesso pelo tablet: uma segunda porta, aberta na rede de casa só depois que a pessoa liga em Ajustes.
// Nada passa sem o pareamento (código mostrado no computador), e o tablet só alcança a lista abaixo:
// não escolhe pastas do computador nem troca a chave da IA.
import express from 'express';
import crypto from 'node:crypto';
import dgram from 'node:dgram';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const TABLET_PORT = +(process.env.TABLET_PORT || 4322);
export const APP_ORIGIN = 'http://achebook.tablet'; // endereço interno das telas dentro do aplicativo
const CODE_MINUTES = 10;
const CODE_TRIES = 5;
const HELLO = 'acheBook?';

const ALLOWED = {
  GET: [/^\/api\/books\/\d+\/file$/, /^\/covers\/\d+\.jpg$/, /^\/api\/lookup\/isbn\/[\w-]+$/, /^\/api\/enrich\/status$/],
  POST: [/^\/api\/books\/\d+\/(enrich|cover)$/, /^\/api\/(sheet|folder)\/add$/, /^\/api\/search\/ai$/],
  PUT: [/^\/api\/books\/\d+\/fonte$/],
  DELETE: [/^\/api\/books\/\d+\/fonte$/],
};
export const STATIC = /^\/(css|js|img|vendor)\//;
export const bearer = (req) => /^Bearer ([\w-]{20,})$/.exec(req.get('authorization') || '')?.[1];
export const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const fail = (msg, status) => Object.assign(new Error(msg), { status });
const baseName = (p) => (p ? String(p).split(/[\\/]/).pop() : null);

// As telas do tablet são as mesmas do computador, com esta marca que liga o modo tablet.
export function tabletHtml(html) {
  return html
    .replace('<html lang="pt-BR">', '<html lang="pt-BR" data-tablet>')
    .replace('</head>', '  <link rel="stylesheet" href="/css/tablet.css">\n</head>');
}

export function homeAddresses() {
  const all = Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.'));
  const rank = (a) => (a.startsWith('192.168.') ? 0 : a.startsWith('10.') ? 1 : 2);
  return [...new Set(all.map((i) => i.address))].sort((a, b) => rank(a) - rank(b));
}

// O que um aparelho já liberado pode ver e mudar, igual na rede de casa e na internet
export function libraryRoutes(net, { app, lib, sources, ai, hello }) {
  const boot = crypto.randomUUID().slice(0, 8);
  // Muda sempre que algo no catálogo muda (livro, capa, favorito) ou quando o programa reinicia
  const stamp = () => `${boot}:${lib.db.prepare('SELECT total_changes() AS n').get().n}`;

  net.get('/api/tablet/estado', (req, res) => {
    const s = sources.info();
    const src = (x) => ({ ...x, path: baseName(x.path) });
    res.json({ ...hello(), stamp: stamp(), ...ai(), sources: { version: s.version, sheet: src(s.sheet), folder: src(s.folder) } });
  });
  net.get('/api/tablet/catalogo', (req, res) => {
    const at = stamp(); // antes de ler: se algo mudar no meio, o tablet busca de novo
    res.json({ stamp: at, books: lib.all().map((b) => ({ ...b, file_path: baseName(b.file_path) })) });
  });
  // Por aqui o tablet só muda o favorito. Os outros campos mudam na fonte (/fonte), com cópia guardada.
  net.put('/api/books/:id', express.json({ limit: '4kb' }), (req, res) => {
    const b = /^\d+$/.test(req.params.id) && lib.get(+req.params.id);
    if (!b) return res.status(404).json({ error: 'Livro não encontrado.' });
    const saved = lib.update(b.id, { favorite: req.body?.favorite ? 1 : 0 });
    res.json({ ...saved, file_path: baseName(saved.file_path) });
  });
  net.use((req, res, next) => {
    if (ALLOWED[req.method]?.some((r) => r.test(req.path))) return app(req, res, next);
    res.status(403).json({ error: 'Isso só dá para fazer no computador.' });
  });
}

export function createTablet({ app, lib, sources, publicDir, ai, port = TABLET_PORT }) {
  const seen = new Map(); // aparelho -> última visita (na memória, para não gravar no banco a cada consulta)
  let code = null;
  let server = null;
  let finder = null;
  let error = null;

  const devices = () => { try { return JSON.parse(lib.getSetting('tablet_devices') || '[]'); } catch { return []; } };
  const saveDevices = (list) => lib.setSetting('tablet_devices', JSON.stringify(list));
  const wanted = () => lib.getSetting('tablet_on') === '1';
  const serverId = () => {
    let id = lib.getSetting('tablet_server_id');
    if (!id) { id = crypto.randomUUID(); lib.setSetting('tablet_server_id', id); }
    return id;
  };
  const hello = () => ({ app: 'acheBook', id: serverId(), nome: os.hostname() });

  function newCode() {
    code = { value: String(crypto.randomInt(0, 1e6)).padStart(6, '0'), until: Date.now() + CODE_MINUTES * 60e3, tries: 0 };
    return code.value;
  }
  const codeOk = () => (code && code.until > Date.now() ? code : null);

  function pair(typed, name) {
    const c = codeOk();
    if (!c) throw fail('O código venceu. No computador, peça um código novo em Ajustes.', 410);
    if (String(typed || '').replace(/\D/g, '') !== c.value) {
      if (++c.tries >= CODE_TRIES) { code = null; throw fail('Muitas tentativas. No computador, peça um código novo em Ajustes.', 429); }
      throw fail('Esse código não confere. Olhe os números na tela do computador.', 403);
    }
    code = null; // cada código serve para um aparelho só
    const token = crypto.randomBytes(32).toString('base64url');
    const id = crypto.randomUUID();
    saveDevices([...devices(), { id, name: String(name || 'Tablet').trim().slice(0, 60) || 'Tablet', hash: sha(token), at: new Date().toISOString() }]);
    return { token, ...hello() };
  }

  const net = express();
  net.disable('x-powered-by');
  net.use((req, res, next) => {
    if (req.get('origin') === APP_ORIGIN) {
      res.set({ 'Access-Control-Allow-Origin': APP_ORIGIN, Vary: 'Origin' });
      if (req.method === 'OPTIONS') {
        res.set({
          'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE',
          'Access-Control-Allow-Headers': 'authorization, content-type, x-filename, x-title, x-authors, x-year, x-subfolder',
          'Access-Control-Allow-Private-Network': 'true',
          'Access-Control-Max-Age': '600',
        });
        return res.sendStatus(204);
      }
    }
    next();
  });

  // Sem pareamento: só as telas (que não têm nenhum livro dentro) e o pedido de pareamento
  net.get(['/', '/app'], (req, res) => res.type('html').send(tabletHtml(fs.readFileSync(path.join(publicDir, 'app.html'), 'utf8'))));
  net.get('/api/tablet/ola', (req, res) => res.json(hello()));
  net.post('/api/tablet/parear', express.json({ limit: '4kb' }), (req, res) => {
    try { res.json(pair(req.body?.codigo, req.body?.nome)); } catch (e) { res.status(e.status || 400).json({ error: e.message }); }
  });
  net.use((req, res, next) => {
    if (req.method === 'GET' && STATIC.test(req.path) && !/\.\.|%2e/i.test(req.path)) return app(req, res, next);
    const token = bearer(req);
    const device = token && devices().find((d) => d.hash === sha(token));
    if (!device) return res.status(401).json({ error: 'Este tablet não está mais ligado ao computador. Ligue de novo com um código.' });
    seen.set(device.id, new Date().toISOString());
    next();
  });

  libraryRoutes(net, { app, lib, sources, ai, hello });

  // O tablet pergunta na rede "acheBook?" e o computador responde, então ninguém digita endereço
  // e o tablet se acha de novo quando o roteador troca o número do computador.
  function openFinder(at) {
    finder = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    finder.on('error', () => { finder?.close(); finder = null; });
    finder.on('message', (msg, from) => {
      if (msg.length < 64 && msg.toString() === HELLO) finder?.send(JSON.stringify({ ...hello(), porta: at }), from.port, from.address);
    });
    finder.bind(at);
  }

  async function start() {
    lib.setSetting('tablet_on', '1');
    if (server) return;
    await new Promise((ok, no) => {
      const s = net.listen(port, '0.0.0.0');
      s.once('listening', () => { server = s; error = null; openFinder(s.address().port); ok(); });
      s.once('error', (e) => { error = e.code === 'EADDRINUSE' ? 'Outro programa está usando a porta do tablet. Reinicie o computador e tente de novo.' : e.message; no(fail(error, 500)); });
    });
  }
  async function stop() {
    finder?.close(); finder = null;
    const s = server; server = null;
    if (s) { s.closeAllConnections?.(); await new Promise((r) => s.close(r)); }
  }
  async function turnOff() { code = null; lib.setSetting('tablet_on', '0'); saveDevices([]); await stop(); }

  function info() {
    const c = codeOk();
    const at = server?.address().port ?? port;
    return {
      on: Boolean(server), error,
      code: server && c ? { value: c.value, until: new Date(c.until).toISOString() } : null,
      addresses: homeAddresses().map((a) => `${a}:${at}`),
      devices: devices().map(({ id, name, at: since }) => ({ id, name, since, seen: seen.get(id) || null })),
    };
  }

  return { net, start, stop, turnOff, wanted, newCode, pair, info, forget: (id) => saveDevices(devices().filter((d) => d.id !== id)) };
}
