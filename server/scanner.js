// Leitura da pasta de livros digitais. Só LÊ: nunca move, renomeia ou apaga nada.
import fs from 'node:fs/promises';
import path from 'node:path';

export const BOOK_EXT = ['pdf', 'epub', 'mobi', 'azw', 'azw3', 'djvu', 'doc', 'docx', 'odt', 'rtf', 'txt', 'cbz', 'cbr', 'fb2'];
const MAX_FILES = 20000;

// "Machado de Assis - Dom Casmurro (1899).pdf" -> { authors, title, year }
export function parseFileName(file) {
  let base = path.basename(file).replace(/\.[^.]+$/, '');
  base = base.replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  const out = {};
  const y = base.match(/[([]\s*(1[4-9]\d\d|20\d\d)\s*[)\]]/);
  if (y) { out.year = +y[1]; base = base.replace(y[0], '').trim(); }
  base = base.replace(/\s*[([][^)\]]*[)\]]\s*$/, '').trim(); // "(z-lib.org)", "[v2]"...
  const parts = base.split(/\s+[-–—]\s+/);
  if (parts.length >= 2 && parts[0].split(' ').length <= 5) {
    out.authors = parts[0].trim();
    out.title = parts.slice(1).join(' - ').trim();
  } else {
    out.title = base;
  }
  if (out.title.includes(':')) {
    const i = out.title.indexOf(':');
    out.subtitle = out.title.slice(i + 1).trim();
    out.title = out.title.slice(0, i).trim();
  }
  return out;
}

export async function scanFolder(root, { onProgress } = {}) {
  const found = [];
  const skipped = [];
  const stat = await fs.stat(root).catch(() => null);
  if (!stat?.isDirectory()) throw new Error('Pasta não encontrada. Confira o caminho.');
  async function walk(dir, depth) {
    if (depth > 12 || found.length >= MAX_FILES) return;
    let entries;
    try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { skipped.push(dir); return; }
    for (const e of entries) {
      if (e.name.startsWith('.') || e.name.startsWith('~$') || e.name === 'node_modules' || e.name === '$RECYCLE.BIN') continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) await walk(full, depth + 1);
      else if (e.isFile()) {
        const ext = path.extname(e.name).slice(1).toLowerCase();
        if (!BOOK_EXT.includes(ext)) continue;
        const st = await fs.stat(full).catch(() => null);
        found.push({
          kind: 'digital',
          file_path: path.resolve(full),
          file_type: ext,
          file_size: st?.size ?? null,
          // A subpasta vira um assunto (ex.: "Romances/...")
          subjects: path.relative(root, dir).split(path.sep).filter(Boolean).join(', ') || null,
          ...parseFileName(e.name),
        });
        if (onProgress && found.length % 50 === 0) onProgress(found.length);
      }
    }
  }
  await walk(path.resolve(root), 0);
  return { files: found, skipped };
}
