// Servidor do estúdio do vídeo do acheBook: arquivos estáticos e /__save (grava em out/).
// Sem empacotador: o Smart App Control desta máquina bloqueia os binários do Vite.
import { createServer } from 'node:http';
import { createReadStream, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));
const PORT = 5299;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json',
  '.css': 'text/css', '.jpg': 'image/jpeg', '.png': 'image/png', '.wav': 'audio/wav', '.mp3': 'audio/mpeg',
  '.woff2': 'font/woff2', '.mp4': 'video/mp4',
};

createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/__save') {
    const target = resolve(ROOT, 'out', url.searchParams.get('name') || '');
    if (!target.startsWith(resolve(ROOT, 'out'))) {
      res.statusCode = 400;
      res.end();
      return;
    }
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, Buffer.concat(chunks));
      res.end('ok');
    });
    return;
  }
  const path = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
  // Primeiro public/, depois a raiz do estúdio (src/, node_modules/, out/)
  const file = [join(ROOT, 'public', path), join(ROOT, path)].find((f) => f.startsWith(ROOT) && existsSync(f) && statSync(f).isFile());
  if (!file) {
    res.statusCode = 404;
    res.end('não encontrado');
    return;
  }
  res.setHeader('Content-Type', TYPES[extname(file)] || 'application/octet-stream');
  res.setHeader('Cache-Control', 'no-store');
  createReadStream(file).pipe(res);
}).listen(PORT, '127.0.0.1', () => console.log(`estúdio em http://127.0.0.1:${PORT}`));
