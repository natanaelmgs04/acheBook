// Importação da planilha de livros físicos (.xlsx ou .csv).
// 1) lê as linhas, 2) adivinha qual coluna é qual pelo nome do cabeçalho, 3) converte em livros,
// 4) grava sem duplicar (reimportar a mesma planilha atualiza em vez de repetir).
import ExcelJS from 'exceljs';
import { normalizeIsbn } from './isbn.js';

export const norm = (s) => String(s ?? '')
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// Campo -> nomes de coluna que significam aquele campo. "pub" e "fisica" são colunas combinadas
// ("Dados de publicação" e "Descrição física") que viram vários campos.
export const SYNONYMS = {
  title: ['titulo', 'titulo e subtitulo', 'titulo subtitulo', 'nome da obra', 'obra', 'nome', 'livro', 'title', 'nome completo da obra'],
  subtitle: ['subtitulo', 'subtitle'],
  authors: ['autor', 'autores', 'autoria', 'autor principal', 'escritor', 'escritora', 'author', 'authors'],
  contributors: ['coautor', 'coautores', 'tradutor', 'traducao', 'tradutores', 'ilustrador', 'ilustracao', 'organizador', 'colaboradores'],
  publisher: ['editora', 'publisher', 'casa editorial'],
  place: ['cidade', 'local', 'local de publicacao', 'cidade de publicacao', 'local publicacao'],
  year: ['ano', 'ano da edicao', 'ano de publicacao', 'ano publicacao', 'year', 'data de publicacao'],
  edition: ['edicao', 'numero da edicao', 'n da edicao', 'n edicao', 'edition'],
  pages: ['paginas', 'numero de paginas', 'qtd paginas', 'quantidade de paginas', 'pags', 'pag', 'pages', 'n de paginas'],
  volume: ['volume', 'tomo', 'vol', 'volume ou tomo', 'volume tomo'],
  isbn: ['isbn', 'isbn 13', 'isbn 10', 'codigo de barras', 'isbn13', 'isbn10', 'ean'],
  subjects: ['assunto', 'assuntos', 'genero', 'categoria', 'tema', 'temas', 'generos', 'categorias'],
  description: ['descricao', 'sinopse', 'resumo'],
  notes: ['observacao', 'observacoes', 'obs', 'notas', 'nota', 'comentarios'],
  language: ['idioma', 'lingua', 'language'],
  pub: ['dados de publicacao', 'publicacao', 'imprenta', 'dados da publicacao'],
  fisica: ['descricao fisica', 'dados fisicos', 'colacao'],
};

export function mapColumns(headers) {
  const mapping = {};
  const used = new Set();
  // Primeiro casamentos exatos, depois "o cabeçalho contém o sinônimo" (o sinônimo mais longo vence)
  for (const exact of [true, false]) {
    headers.forEach((h, i) => {
      if (mapping[i] !== undefined) return;
      const n = norm(h);
      if (!n) return;
      let best = null;
      for (const [field, syns] of Object.entries(SYNONYMS)) {
        if (used.has(field)) continue;
        for (const s of syns) {
          const hit = exact ? n === s : (` ${n} `).includes(` ${s} `);
          if (hit && (!best || s.length > best.len)) best = { field, len: s.length };
        }
      }
      if (best) { mapping[i] = best.field; used.add(best.field); }
    });
  }
  return mapping; // índice da coluna -> campo
}

function cellText(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return String(v.getFullYear());
  if (typeof v === 'object') {
    if (Array.isArray(v.richText)) return v.richText.map((r) => r.text).join('');
    if ('text' in v) return String(v.text);
    if ('result' in v) return cellText(v.result);
    return '';
  }
  return String(v);
}

export function parseCsv(text, sep = null) {
  text = text.replace(/^﻿/, '');
  const firstLine = text.split(/\r?\n/, 1)[0];
  const delim = sep || [';', '\t', ','].sort((a, b) => firstLine.split(b).length - firstLine.split(a).length)[0];
  const rows = [];
  let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === delim) { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cur); rows.push(row); row = []; cur = '';
    } else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}

export async function readSheet(buffer, filename = '') {
  let grid;
  if (/\.(csv|txt|tsv)$/i.test(filename)) {
    grid = parseCsv(new TextDecoder('utf-8').decode(buffer));
  } else {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    // Usa a primeira aba que tiver dados
    const ws = wb.worksheets.find((s) => s.actualRowCount > 1) || wb.worksheets[0];
    grid = [];
    ws?.eachRow({ includeEmpty: false }, (r) => {
      const vals = [];
      for (let c = 1; c <= ws.columnCount; c++) vals.push(cellText(r.getCell(c).value).trim());
      if (vals.some(Boolean)) grid.push(vals);
    });
  }
  // Cabeçalho: a primeira linha com pelo menos 2 células e algum nome conhecido
  let hi = grid.findIndex((r) => Object.keys(mapColumns(r)).length >= 2);
  if (hi < 0) hi = 0;
  const headers = (grid[hi] || []).map((h) => String(h).trim());
  return { headers, rows: grid.slice(hi + 1) };
}

// "Ática, São Paulo, 2005" / "São Paulo: Ática, 2005"
export function parsePublication(s) {
  const out = {};
  const year = String(s).match(/\b(1[4-9]\d\d|20\d\d)\b/);
  if (year) out.year = +year[1];
  let rest = String(s).replace(/\b(1[4-9]\d\d|20\d\d)\b/, '').replace(/[\[\]©c]\s*$/, '');
  if (rest.includes(':')) {
    const [place, pub] = rest.split(':');
    out.place = place.replace(/[,;.\s]+$/, '').trim() || undefined;
    out.publisher = pub.replace(/^[,;.\s]+|[,;.\s]+$/g, '').trim() || undefined;
  } else {
    const parts = rest.split(/[,;]/).map((p) => p.trim()).filter(Boolean);
    if (parts[0]) out.publisher = parts[0];
    if (parts[1]) out.place = parts[1];
  }
  return out;
}

// "3. ed., 320 p., v. 2" / "2ª edição; 412 páginas; tomo I"
export function parsePhysical(s) {
  const out = {};
  const t = norm(s);
  const ed = String(s).match(/(\d+)\s*(?:ª|a|\.)?\s*ed/i);
  if (ed) out.edition = `${ed[1]}ª`;
  const pg = t.match(/(\d+)\s*(?:p|pag|pags|paginas|pp)\b/);
  if (pg) out.pages = +pg[1];
  const vol = String(s).match(/\b(?:v|vol|volume|t|tomo)\.?\s*([0-9]+|[IVXLC]+)\b/i);
  if (vol) out.volume = vol[1];
  return out;
}

// "Machado de Assis; trad. Fulano; il. Beltrano" -> autor principal e colaboradores
export function splitAuthors(s) {
  const parts = String(s).split(/\s*[;|]\s*|\s+e\s+(?=(?:trad|il|org)\b)/i).map((p) => p.trim()).filter(Boolean);
  const authors = [], contributors = [];
  for (const p of parts) {
    if (/^(trad|tradu|il\.|ilustr|org|coord|pref|apres)/i.test(p) || /\((trad|il|org)[^)]*\)/i.test(p)) contributors.push(p);
    else authors.push(p);
  }
  return { authors: authors.join('; '), contributors: contributors.join('; ') };
}

export function rowsToBooks(headers, rows, mapping = mapColumns(headers)) {
  const books = [];
  const warnings = [];
  rows.forEach((row, ri) => {
    const b = { kind: 'fisico' };
    for (const [ci, field] of Object.entries(mapping)) {
      const v = String(row[ci] ?? '').trim();
      if (!v) continue;
      if (field === 'pub') Object.assign(b, Object.fromEntries(Object.entries(parsePublication(v)).filter(([k]) => !b[k])));
      else if (field === 'fisica') Object.assign(b, Object.fromEntries(Object.entries(parsePhysical(v)).filter(([k]) => !b[k])));
      else b[field] = v;
    }
    if (b.title && b.title.includes(':') && !b.subtitle) {
      const i = b.title.indexOf(':');
      b.subtitle = b.title.slice(i + 1).trim();
      b.title = b.title.slice(0, i).trim();
    }
    if (b.authors && !b.contributors) Object.assign(b, splitAuthors(b.authors));
    if (b.isbn) {
      const n = normalizeIsbn(b.isbn);
      if (!n) warnings.push(`Linha ${ri + 2}: ISBN "${b.isbn}" não parece válido e foi deixado em branco.`);
      b.isbn = n;
    }
    if (b.year) {
      const y = String(b.year).match(/\d{4}/);
      b.year = y ? +y[0] : null;
    }
    if (b.pages) b.pages = parseInt(String(b.pages).replace(/\D+/g, ''), 10) || null;
    if (!b.title) {
      if (Object.keys(b).length > 1) warnings.push(`Linha ${ri + 2}: sem título, ignorada.`);
      return;
    }
    books.push(b);
  });
  return { books, warnings };
}

// Grava os livros. Se já existir o mesmo livro, só preenche o que estava vazio (nunca apaga dados).
// Com { overwrite: true } (planilha e pasta vigiadas), o que veio da fonte substitui o que está guardado;
// campos vazios na fonte não apagam o que veio da internet (capa, sinopse).
// skipErrors: um livro com problema fica de fora (e vem em "failed") sem desfazer os outros.
export function saveBooks(lib, books, { overwrite = false, skipErrors = false } = {}) {
  let created = 0, updated = 0, unchanged = 0;
  const ids = [];
  const failed = [];
  lib.db.exec('BEGIN');
  try {
    for (const b of books) {
      let dup = null;
      if (skipErrors) lib.db.exec('SAVEPOINT livro');
      try {
        dup = lib.findDuplicate(b);
        if (dup) {
          const patch = {};
          for (const [k, v] of Object.entries(b)) if (v !== null && v !== undefined && v !== '' && (overwrite ? String(dup[k] ?? '') !== String(v) : dup[k] === null || dup[k] === '')) patch[k] = v;
          if (Object.keys(patch).length) { lib.update(dup.id, patch); updated++; } else unchanged++;
          ids.push(dup.id);
        } else {
          ids.push(lib.create(b).id);
          created++;
        }
        if (skipErrors) lib.db.exec('RELEASE livro');
      } catch (e) {
        if (!skipErrors) throw e;
        lib.db.exec('ROLLBACK TO livro');
        lib.db.exec('RELEASE livro');
        if (dup) ids.push(dup.id); // o que já estava na estante continua lá
        failed.push({ file_path: b.file_path ?? null, title: b.title ?? null, error: e.message });
      }
    }
    lib.db.exec('COMMIT');
  } catch (e) {
    lib.db.exec('ROLLBACK');
    throw e;
  }
  return { created, updated, unchanged, ids, failed };
}
