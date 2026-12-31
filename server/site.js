// acheBook na internet: as mesmas telas do tablet, abertas no navegador com uma senha.
// Só começa depois que existe uma senha, e quem está de fora vê a apresentação e a tela de entrada, nenhum livro.
// Escuta em 127.0.0.1: quem põe no ar é um túnel com HTTPS. Num servidor, ACHEBOOK_SITE_HOST=0.0.0.0.
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { STATIC, bearer, libraryRoutes, sha, tabletHtml } from './tablet.js';

export const SITE_PORT = +(process.env.ACHEBOOK_SITE_PORT || 4323);
const SITE_HOST = process.env.ACHEBOOK_SITE_HOST || '127.0.0.1';
export const MIN_PASSWORD = 10;
const TRIES = 10; // senhas erradas somando todo mundo: o endereço de quem tenta pode ser falsificado
const WAIT_MINUTES = 15;
const MAX_DEVICES = 30;
const scrypt = promisify(crypto.scrypt);
const fail = (msg, status) => Object.assign(new Error(msg), { status });

export function createSite({ app, lib, sources, publicDir, ai, port = SITE_PORT, host = SITE_HOST }) {
  let server = null;
  let wrong = [];

  const devices = () => { try { return JSON.parse(lib.getSetting('site_devices') || '[]'); } catch { return []; } };
  const saveDevices = (list) => lib.setSetting('site_devices', JSON.stringify(list));
  const siteId = () => {
    let id = lib.getSetting('site_id');
    if (!id) { id = crypto.randomUUID(); lib.setSetting('site_id', id); }
    return id;
  };
  const hello = () => ({ app: 'acheBook', id: siteId(), nome: 'acheBook' }); // sem o nome do computador
  const ready = () => Boolean(lib.getSetting('site_password'));

  // Trocar a senha tira todos os aparelhos que já tinham entrado
  async function setPassword(password) {
    const p = String(password || '').normalize('NFC');
    if (p.length < MIN_PASSWORD) throw fail(`A senha precisa ter pelo menos ${MIN_PASSWORD} letras ou números.`, 400);
    const salt = crypto.randomBytes(16);
    const key = await scrypt(p, salt, 32);
    lib.setSetting('site_password', `${salt.toString('base64url')}.${key.toString('base64url')}`);
    saveDevices([]);
    wrong = [];
  }
  async function matches(password) {
    const [salt, key] = (lib.getSetting('site_password') || '').split('.').map((x) => Buffer.from(x, 'base64url'));
    if (!key?.length) return false;
    return crypto.timingSafeEqual(await scrypt(String(password || '').slice(0, 200).normalize('NFC'), salt, 32), key);
  }
  async function enter(password, name) {
    wrong = wrong.filter((t) => Date.now() - t < WAIT_MINUTES * 60e3);
    if (wrong.length >= TRIES) throw fail(`Muitas tentativas. Espere ${WAIT_MINUTES} minutos e tente de novo.`, 429);
    const attempt = Date.now() + Math.random();
    wrong.push(attempt); // conta antes de conferir, para pedidos ao mesmo tempo não passarem do limite
    if (!(await matches(password))) throw fail('A senha não confere. Tente de novo.', 403);
    wrong = wrong.filter((t) => t !== attempt);
    const token = crypto.randomBytes(32).toString('base64url');
    const device = { id: crypto.randomUUID(), name: String(name || '').trim().slice(0, 60) || 'Navegador', hash: sha(token), at: new Date().toISOString() };
    saveDevices([...devices(), device].slice(-MAX_DEVICES));
    return { token, ...hello() };
  }

  const net = express();
  net.disable('x-powered-by');
  net.use((req, res, next) => {
    res.set({ 'X-Robots-Tag': 'noindex, nofollow', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "frame-ancestors 'self'" });
    if (req.path.startsWith('/api/') || req.path.startsWith('/covers/')) res.set('Cache-Control', 'no-store');
    next();
  });
  const page = (file) => fs.readFileSync(path.join(publicDir, file), 'utf8');
  net.get('/', (req, res) => res.type('html').send(page('index.html')));
  net.get('/app', (req, res) => res.type('html').send(tabletHtml(page('app.html')).replace(' data-tablet', ' data-tablet data-site')));
  net.get('/robots.txt', (req, res) => res.type('text').send('User-agent: *\nDisallow: /\n'));
  net.post('/api/tablet/entrar', express.json({ limit: '4kb' }), async (req, res) => {
    try { res.json(await enter(req.body?.senha, req.body?.nome)); } catch (e) { res.status(e.status || 500).json({ error: e.status ? e.message : 'Algo deu errado.' }); }
  });
  net.use((req, res, next) => {
    if (req.method === 'GET' && (STATIC.test(req.path) || req.path.startsWith('/video/')) && !/\.\.|%2e/i.test(req.path)) return app(req, res, next);
    const token = bearer(req);
    const device = token && devices().find((d) => d.hash === sha(token));
    if (!device) return res.status(401).json({ error: 'Entre de novo com a senha.' });
    req.device = device;
    next();
  });
  net.post('/api/tablet/sair', (req, res) => { saveDevices(devices().filter((d) => d.id !== req.device.id)); res.json({ ok: true }); });
  libraryRoutes(net, { app, lib, sources, ai, hello });

  async function start() {
    if (server) return;
    if (process.env.ACHEBOOK_SENHA && !(await matches(process.env.ACHEBOOK_SENHA))) await setPassword(process.env.ACHEBOOK_SENHA);
    if (!ready()) throw fail('Primeiro crie uma senha.', 409);
    await new Promise((ok, no) => {
      const s = net.listen(port, host);
      s.once('listening', () => { server = s; ok(); });
      s.once('error', no);
    });
  }
  async function stop() {
    const s = server; server = null;
    if (s) { s.closeAllConnections?.(); await new Promise((r) => s.close(r)); }
  }
  return { net, start, stop, setPassword, ready, wanted: () => ready() || Boolean(process.env.ACHEBOOK_SENHA), address: () => server?.address() || null };
}
