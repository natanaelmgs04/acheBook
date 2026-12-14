// Leitura da pasta de livros digitais. Só LÊ: nunca move, renomeia ou apaga nada.
import fs from 'node:fs/promises';
import path from 'node:path';

export const BOOK_EXT = ['pdf', 'epub', 'mobi', 'azw', 'azw3', 'djvu', 'doc', 'docx', 'odt', 'rtf', 'txt', 'cbz', 'cbr', 'fb2'];
const MAX_FILES = 20000;

// "Machado de Assis - Dom Casmurro (1899).pdf" -> { authors, title, year }
export function parseFileName(file) {
  let base = path.basename(file).replace(/\.[^.]+$/, '');
  base = base.replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  const whole = base;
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
  // Nomes como "[x].pdf", "(2001).pdf" ou ": algo.pdf" ficariam sem título, e o livro não entraria:
  // usa o que sobrou, ou o nome do arquivo como está
  if (!out.title) {
    out.title = out.subtitle || whole || path.basename(file);
    delete out.subtitle;
  }
  if (!out.title.trim()) out.title = 'Sem título';
  return out;
}

const DENIED = new Set(['EACCES', 'EPERM']);
const fail = (msg, code) => Object.assign(new Error(msg), { code });

// Mensagem clara para quando o Windows recusa a pasta escolhida
function rootError(e, root) {
  const name = path.basename(root) || root;
  if (DENIED.has(e?.code)) {
    return fail(`O Windows não deixou o acheBook abrir a pasta “${name}”. Se ela fica no NAS ou em outro computador, abra a pasta uma vez no Explorador de Arquivos, salve o usuário e a senha se ele pedir, e escolha a pasta de novo.`, e.code);
  }
  if (e?.code === 'ENOENT' || e?.code === 'ENOTDIR') return fail('Pasta não encontrada. Confira o caminho.', 'ENOENT');
  return fail(`Não consegui abrir a pasta “${name}”: ${e?.message || e}${e?.code ? ` (${e.code})` : ''}.`, e?.code);
}

// Só LÊ. Devolve os livros achados, as subpastas que não abriram (skipped),
// quantas pastas foram lidas (dirs) e quantos arquivos não eram de livro (others).
export async function scanFolder(root, { onProgress } = {}) {
  const found = [];
  const skipped = [];
  let dirs = 0;
  let others = 0;
  const start = path.resolve(root);
  let stat;
  try { stat = await fs.stat(start); } catch (e) { throw rootError(e, start); }
  if (!stat.isDirectory()) throw fail('Pasta não encontrada. Confira o caminho.', 'ENOTDIR');
  // Atalhos podem apontar para uma pasta já lida (ou para a de cima): cada pasta real entra uma vez só
  const visited = new Set();
  const realOf = async (p) => {
    const r = await fs.realpath(p).catch(() => p);
    return process.platform === 'win32' ? r.toLowerCase() : r;
  };

  async function walk(dir, depth) {
    if (depth > 12 || found.length >= MAX_FILES) return;
    const real = await realOf(dir);
    if (visited.has(real)) return;
    visited.add(real);
    let entries;
    try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch (e) {
      if (depth === 0) throw rootError(e, dir);
      skipped.push(dir);
      return;
    }
    dirs++;
    for (const e of entries) {
      if (e.name.startsWith('.') || e.name.startsWith('~$') || e.name === 'node_modules' || e.name === '$RECYCLE.BIN') continue;
      const full = path.join(dir, e.name);
      let isDir = e.isDirectory();
      let isFile = e.isFile();
      let st = null;
      // NAS, OneDrive e atalhos às vezes chegam como "link" ou sem tipo: pergunta ao Windows o que é de fato
      if (!isDir && !isFile) {
        st = await fs.stat(full).catch(() => null);
        if (!st) continue; // atalho quebrado
        isDir = st.isDirectory();
        isFile = st.isFile();
      }
      if (isDir) await walk(full, depth + 1);
      else if (isFile) {
        const ext = path.extname(e.name).slice(1).toLowerCase();
        if (!BOOK_EXT.includes(ext)) { others++; continue; }
        st ??= await fs.stat(full).catch(() => null);
        found.push({
          kind: 'digital',
          file_path: path.resolve(full),
          file_type: ext,
          file_size: st?.size ?? null,
          // A subpasta vira um assunto (ex.: "Romances/...")
          subjects: path.relative(start, dir).split(path.sep).filter(Boolean).join(', ') || null,
          ...parseFileName(e.name),
        });
        if (onProgress && found.length % 50 === 0) onProgress(found.length);
      }
    }
  }
  await walk(start, 0);
  return { files: found, skipped, dirs, others };
}
