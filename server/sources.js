// A planilha e a pasta são a fonte dos livros. O acheBook vigia as duas e atualiza a estante sozinho
// quando alguma muda, e também sabe escrever nelas: uma linha nova na planilha, um arquivo novo na pasta.
import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { readSheet, rowsToBooks, saveBooks, mapColumns, parseCsv } from './importer.js';
import { scanFolder, parseFileName, BOOK_EXT } from './scanner.js';
import { normalizeIsbn } from './isbn.js';

const SHEET_EXT = /\.(xlsx|csv|tsv|txt)$/i;
const busyMsg = 'A planilha está aberta no Excel. Feche a planilha e tente de novo.';
const fail = (msg, status = 400) => Object.assign(new Error(msg), { status });

// Separa um CSV em registros sem mudar o texto de nenhum (uma célula entre aspas pode ter quebra de linha).
export function csvRecords(raw) {
  const out = [];
  let start = 0;
  let q = false;
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === '"') q = !q;
    else if (!q && raw[i] === '\n') { out.push(raw.slice(start, raw[i - 1] === '\r' ? i - 1 : i)); start = i + 1; }
  }
  out.push(raw.slice(start));
  return out;
}

export function createSources({ lib, enricher, dataDir, log = () => {} }) {
  const status = { sheet: { at: null, count: 0, error: null }, folder: { at: null, count: 0, error: null } };
  let version = 0;
  const timers = {};
  const watchers = {};
  const running = { sheet: null, folder: null };
  let lastSheetStamp = '';

  const sheetPath = () => lib.getSetting('sheet_path');
  const folderPath = () => lib.getSetting('digital_folder');

  // ---------- leitura ----------
  async function syncSheet() {
    const file = sheetPath();
    if (!file) return null;
    if (running.sheet) return running.sheet;
    running.sheet = (async () => {
      try {
        const st = await fs.promises.stat(file).catch(() => null);
        if (!st) throw fail('Não achei a planilha. Ela foi movida ou renomeada? Escolha de novo em Planilha e pasta.');
        lastSheetStamp = `${st.mtimeMs}:${st.size}`;
        const { headers, rows } = await readSheet(await fs.promises.readFile(file), file);
        const { books } = rowsToBooks(headers, rows);
        const before = new Set(lib.db.prepare("SELECT id FROM books WHERE kind = 'fisico'").all().map((r) => r.id));
        if (!books.length && before.size) throw fail('A planilha parece vazia agora. Nada foi apagado da estante.');
        const r = saveBooks(lib, books, { overwrite: true });
        const keep = new Set(r.ids);
        let removed = 0;
        for (const id of before) if (!keep.has(id)) { lib.delete(id); removed++; }
        status.sheet = { at: new Date().toISOString(), count: keep.size, error: null, created: r.created, removed };
        if (r.created || r.updated || removed) version++;
        enricher?.add(r.ids.filter((id) => !lib.get(id)?.cover));
        if (r.created || r.updated || removed) log(`planilha: ${r.created} novos, ${r.updated} mudados, ${removed} saíram`);
      } catch (e) {
        // Excel às vezes está no meio de salvar: tenta de novo daqui a pouco
        const msg = e.code === 'EBUSY' || e.code === 'EPERM' ? null : e.message;
        if (status.sheet.error !== msg) version++;
        status.sheet = { ...status.sheet, error: msg };
        if (!msg) schedule('sheet', 2500);
      } finally { running.sheet = null; }
      return status.sheet;
    })();
    return running.sheet;
  }

  async function syncFolder() {
    const dir = folderPath();
    if (!dir) return null;
    if (running.folder) return running.folder;
    running.folder = (async () => {
      try {
        const { files, skipped, dirs, others } = await scanFolder(dir).catch((e) => {
          if (e.code === 'ENOENT' || e.code === 'ENOTDIR') throw fail('Não achei a pasta dos livros digitais. Ela foi movida? Escolha de novo em Planilha e pasta.');
          throw e; // a mensagem já diz o motivo, por exemplo quando o Windows não deixa abrir
        });
        const r = saveBooks(lib, files, { overwrite: true, skipErrors: true });
        const keep = new Set(r.ids);
        let removed = 0;
        // Subpasta que não abriu desta vez (rede caiu, NAS dormindo): os livros dela ficam na estante
        const away = skipped.map((d) => path.resolve(d) + path.sep);
        for (const { id, file_path } of lib.db.prepare("SELECT id, file_path FROM books WHERE kind = 'digital'").all()) {
          if (keep.has(id)) continue;
          if (file_path && away.some((d) => file_path.startsWith(d))) { keep.add(id); continue; }
          lib.delete(id); removed++;
        }
        status.folder = { at: new Date().toISOString(), count: keep.size, error: null, created: r.created, removed, warning: folderWarning({ files, skipped, dirs, others, failed: r.failed }) };
        if (r.created || r.updated || removed) { version++; log(`pasta: ${r.created} novos, ${r.updated} mudados, ${removed} saíram`); }
        enricher?.add(r.ids.filter((id) => { const b = lib.get(id); return b && !b.cover && b.file_type !== 'pdf'; }));
      } catch (e) {
        if (status.folder.error !== e.message) version++;
        status.folder = { ...status.folder, error: e.message };
      } finally { running.folder = null; }
      return status.folder;
    })();
    return running.folder;
  }

  // Conta o que deu errado na leitura, para a tela não mostrar só "0 livros" sem explicar
  function folderWarning({ files, skipped, dirs, others, failed = [] }) {
    const parts = [];
    if (failed.length) {
      const first = failed[0].file_path ? path.basename(failed[0].file_path) : failed[0].title;
      parts.push(failed.length === 1
        ? `O arquivo “${first}” ficou de fora: ${failed[0].error}`
        : `${failed.length} arquivos ficaram de fora, como “${first}”: ${failed[0].error}`);
      log(`pasta: ${failed.length} arquivos com problema: ${failed.slice(0, 5).map((f) => `${f.file_path} (${f.error})`).join('; ')}`);
    }
    if (skipped.length) {
      const first = path.basename(skipped[0]);
      parts.push(skipped.length === 1
        ? `Não consegui abrir a subpasta “${first}”.`
        : `Não consegui abrir ${skipped.length} subpastas, como “${first}”.`);
    }
    if (!files.length) {
      if (dirs <= 1 && !others && !skipped.length) parts.push('Não vi nenhum arquivo nem subpasta dentro dela.');
      else parts.push(`Li ${dirs} ${dirs === 1 ? 'pasta' : 'pastas'} e não achei arquivos de livro (PDF, EPUB e parecidos).`);
    }
    return parts.join(' ') || null;
  }

  function schedule(which, ms) {
    clearTimeout(timers[which]);
    timers[which] = setTimeout(() => (which === 'sheet' ? syncSheet() : syncFolder()), ms);
  }

  // ---------- vigiar ----------
  function watch() {
    for (const w of Object.values(watchers)) w?.close();
    const file = sheetPath();
    if (file) {
      // vigia a pasta da planilha: o Excel salva num arquivo temporário e depois renomeia
      try {
        const base = path.basename(file).toLowerCase();
        watchers.sheet = fs.watch(path.dirname(file), (ev, name) => { if (!name || name.toLowerCase() === base) schedule('sheet', 900); });
        watchers.sheet.on('error', () => {});
      } catch { /* o relógio abaixo cobre */ }
    }
    const dir = folderPath();
    if (dir) {
      try {
        watchers.folder = fs.watch(dir, { recursive: true }, (ev, name) => {
          if (!name || /(^|[\\/])(~\$|\.)/.test(name)) return;
          schedule('folder', 1500);
        });
        watchers.folder.on('error', () => {});
      } catch { /* idem */ }
    }
  }

  // Rede de segurança: OneDrive e pen drives nem sempre avisam. Confere de tempos em tempos.
  const tick = setInterval(async () => {
    const file = sheetPath();
    if (file) {
      const st = await fs.promises.stat(file).catch(() => null);
      if (st && `${st.mtimeMs}:${st.size}` !== lastSheetStamp) syncSheet();
    }
  }, 5000);
  const slow = setInterval(() => syncFolder(), 60000);
  tick.unref?.(); slow.unref?.();

  async function start() {
    watch();
    await syncSheet();
    await syncFolder();
  }

  // ---------- escolher ----------
  async function setSheet(file) {
    file = path.resolve(String(file || ''));
    if (!SHEET_EXT.test(file)) throw fail('Escolha uma planilha .xlsx ou .csv. (Se for .xls antigo, salve como .xlsx no Excel.)');
    if (!fs.existsSync(file)) throw fail('Não achei essa planilha.');
    const { headers } = await readSheet(await fs.promises.readFile(file), file);
    if (!Object.values(mapColumns(headers)).includes('title')) throw fail('Não achei a coluna de título nessa planilha. A primeira linha precisa ter os nomes das colunas, como “Título” e “Autor”.');
    lib.setSetting('sheet_path', file);
    watch();
    return syncSheet();
  }

  async function setFolder(dir) {
    dir = path.resolve(String(dir || ''));
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw fail('Não achei essa pasta.');
    lib.setSetting('digital_folder', dir);
    watch();
    return syncFolder();
  }

  // ---------- escrever na planilha ----------
  function backup(file) {
    const dir = path.join(dataDir, 'copias-da-planilha');
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
    fs.copyFileSync(file, path.join(dir, `${stamp} ${path.basename(file)}`));
    const old = fs.readdirSync(dir).sort();
    for (const f of old.slice(0, Math.max(0, old.length - 20))) fs.rmSync(path.join(dir, f), { force: true });
  }

  // Monta o valor de cada coluna a partir do livro, respeitando as colunas combinadas da planilha
  function cellsFor(book, headers) {
    const mapping = mapColumns(headers);
    const used = new Set(Object.values(mapping));
    const out = {};
    for (const [ci, field] of Object.entries(mapping)) {
      let v;
      if (field === 'title') v = book.subtitle && !used.has('subtitle') ? `${book.title}: ${book.subtitle}` : book.title;
      else if (field === 'authors') v = book.contributors && !used.has('contributors') ? [book.authors, book.contributors].filter(Boolean).join('; ') : book.authors;
      else if (field === 'pub') {
        const tail = [book.publisher, book.year].filter(Boolean).join(', ');
        v = book.place ? `${book.place}${tail ? `: ${tail}` : ''}` : tail;
      } else if (field === 'fisica') {
        v = [book.edition ? `${String(book.edition).replace(/\D/g, '') || book.edition}. ed.` : '', book.pages ? `${book.pages} p.` : '', book.volume ? `v. ${book.volume}` : ''].filter(Boolean).join(', ');
      } else v = book[field];
      if (v !== undefined && v !== null && v !== '') out[ci] = (field === 'year' || field === 'pages') && /^\d+$/.test(String(v)) ? +v : String(v);
    }
    // O que a pessoa preencheu e a planilha não tem coluna ganha uma coluna nova no fim
    const extra = [];
    const has = (f) => used.has(f);
    const want = [
      ['isbn', 'ISBN'], ['subjects', 'Assunto'],
      ...(has('pub') ? [] : [['publisher', 'Editora'], ['place', 'Cidade'], ['year', 'Ano']]),
      ...(has('fisica') ? [] : [['edition', 'Edição'], ['pages', 'Páginas'], ['volume', 'Volume']]),
      ['authors', 'Autor'], ['description', 'Sinopse'], ['notes', 'Observações'],
    ];
    for (const [f, label] of want) if (!has(f) && book[f]) extra.push([label, f === 'year' || f === 'pages' ? +book[f] || book[f] : String(book[f])]);
    return { out, extra };
  }

  async function addToSheet(input, { force = false } = {}) {
    const file = sheetPath();
    if (!file) throw fail('Primeiro escolha a planilha dos livros em Planilha e pasta.', 409);
    const book = {};
    for (const k of ['title', 'subtitle', 'authors', 'contributors', 'publisher', 'place', 'year', 'edition', 'pages', 'volume', 'isbn', 'subjects', 'description', 'notes']) {
      const v = String(input[k] ?? '').trim();
      if (v) book[k] = v;
    }
    if (!book.title) throw fail('Escreva pelo menos o título do livro.');
    if (book.isbn) {
      const n = normalizeIsbn(book.isbn);
      if (!n) throw fail('Esse ISBN não parece válido. Confira os números ou deixe em branco.');
      book.isbn = n;
    }
    const dup = lib.findDuplicate({ ...book, kind: 'fisico' });
    if (dup && !force) throw Object.assign(fail(`Você já tem “${dup.title}” na planilha.`, 409), { duplicate: dup.id });

    backup(file);
    if (/\.xlsx$/i.test(file)) {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.readFile(file);
      const ws = wb.worksheets.find((s) => s.actualRowCount > 1) || wb.worksheets[0];
      let headerRow = null;
      let lastData = 0;
      ws.eachRow({ includeEmpty: false }, (row, n) => {
        const vals = [];
        for (let c = 1; c <= ws.columnCount; c++) vals.push(String(row.getCell(c).text ?? '').trim());
        if (!headerRow && Object.keys(mapColumns(vals)).length >= 2) headerRow = { n, vals };
        if (vals.some(Boolean)) lastData = n;
      });
      if (!headerRow) throw fail('Não achei a linha com os nomes das colunas na planilha.');
      const { out, extra } = cellsFor(book, headerRow.vals);
      const target = ws.getRow(lastData + 1);
      const prev = lastData > headerRow.n ? ws.getRow(lastData) : null;
      for (const [ci, v] of Object.entries(out)) {
        const cell = target.getCell(+ci + 1);
        cell.value = v;
        if (prev) cell.style = { ...prev.getCell(+ci + 1).style };
      }
      let col = headerRow.vals.length;
      while (col > 0 && !headerRow.vals[col - 1]) col--;
      for (const [label, v] of extra) {
        col++;
        ws.getRow(headerRow.n).getCell(col).value = label;
        ws.getRow(headerRow.n).getCell(col).style = { ...ws.getRow(headerRow.n).getCell(1).style };
        target.getCell(col).value = v;
      }
      target.commit();
      try { await wb.xlsx.writeFile(file); } catch (e) { throw fail(e.code === 'EBUSY' || e.code === 'EPERM' ? busyMsg : `Não consegui gravar na planilha: ${e.message}`, 423); }
    } else {
      const raw = await fs.promises.readFile(file, 'utf8');
      const text = raw.replace(/^﻿/, '');
      const lines = text.split(/\r?\n/);
      const hi = lines.findIndex((l) => l.trim());
      const first = lines[hi] || '';
      const delim = [';', '\t', ','].sort((a, b) => first.split(b).length - first.split(a).length)[0];
      const headers = parseCsv(first)[0] || [];
      const { out, extra } = cellsFor(book, headers);
      const q = (v) => { const s = String(v ?? ''); return s.includes(delim) || /["\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
      const cells = headers.map((_, i) => q(out[i]));
      let body = raw;
      if (extra.length) {
        // acrescenta as colunas novas no cabeçalho
        const nl = raw.match(/\r?\n/)?.[0] || '\r\n';
        const all = raw.split(/\r?\n/);
        const at = all.findIndex((l) => l.trim());
        all[at] = [all[at], ...extra.map(([l]) => q(l))].join(delim);
        body = all.join(nl);
        cells.push(...extra.map(([, v]) => q(v)));
      }
      const nl = /\r\n/.test(raw) ? '\r\n' : '\n';
      if (!/\r?\n$/.test(body)) body += nl;
      body += cells.join(delim) + nl;
      try { await fs.promises.writeFile(file, body, 'utf8'); } catch (e) { throw fail(e.code === 'EBUSY' || e.code === 'EPERM' ? busyMsg : `Não consegui gravar na planilha: ${e.message}`, 423); }
    }
    await syncSheet();
    const saved = lib.findDuplicate({ ...book, kind: 'fisico' });
    return saved;
  }

  // ---------- corrigir e excluir, sempre na fonte ----------
  const EDITABLE = ['title', 'subtitle', 'authors', 'contributors', 'publisher', 'place', 'year', 'edition', 'pages', 'volume', 'isbn', 'subjects', 'notes'];
  // Colunas combinadas da planilha: mexer em um campo refaz a célula inteira
  const PARTS = { title: ['title', 'subtitle'], authors: ['authors', 'contributors'], pub: ['publisher', 'place', 'year'], fisica: ['edition', 'pages', 'volume'] };
  const same = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();

  function fisicoOf(id) {
    const b = lib.get(+id);
    if (!b) throw fail('Livro não encontrado.', 404);
    return b;
  }

  // Quais linhas da planilha são este livro (um exemplar repetido tem mais de uma linha)
  function rowsOf(book, headers, rows) {
    const parsed = rows.map((r) => rowsToBooks(headers, [r]).books[0] || null);
    const pick = (fn) => parsed.map((b, i) => (b && fn(b) ? i : -1)).filter((i) => i >= 0);
    let hit = pick((b) => (b.isbn && book.isbn && b.isbn === book.isbn) || (same(b.title, book.title) && same(b.authors, book.authors)));
    // autor que veio da internet e não está na planilha
    if (!hit.length) hit = pick((b) => same(b.title, book.title) && !b.authors);
    if (!hit.length) throw fail('Não achei este livro na planilha. Ela pode ter mudado agora há pouco: espere a estante atualizar e tente de novo.', 409);
    return hit.map((i) => ({ i, book: parsed[i] }));
  }

  // O que muda nas células de uma linha: { coluna: valor } e as colunas novas
  function patchFor(rowBook, changes, headers) {
    const mapping = mapColumns(headers);
    const merged = { ...rowBook, ...changes };
    const { out } = cellsFor(merged, headers);
    const { extra } = cellsFor(changes, headers);
    const cells = {};
    const fields = Object.keys(changes);
    for (const [ci, f] of Object.entries(mapping)) if ((PARTS[f] || [f]).some((x) => fields.includes(x))) cells[ci] = out[ci] ?? '';
    return { cells, extra };
  }

  async function saveSheet(write) {
    try { await write(); } catch (e) { throw fail(e.code === 'EBUSY' || e.code === 'EPERM' ? busyMsg : `Não consegui gravar na planilha: ${e.message}`, 423); }
  }

  // Muda (changes) ou tira (changes = null) as linhas do livro. Devolve quantas linhas eram dele.
  async function rewriteRows(book, changes, { force = false } = {}) {
    const file = sheetPath();
    if (!file) throw fail('Primeiro escolha a planilha dos livros em Planilha e pasta.', 409);
    const many = (n) => { if (!changes && n > 1 && !force) throw Object.assign(fail(`Este livro tem ${n} linhas na planilha.`, 409), { rows: n }); };

    if (/\.xlsx$/i.test(file)) {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.readFile(file).catch((e) => { throw fail(e.code === 'EBUSY' || e.code === 'EPERM' ? busyMsg : `Não consegui ler a planilha: ${e.message}`, 423); });
      const ws = wb.worksheets.find((x) => x.actualRowCount > 1) || wb.worksheets[0];
      let head = null;
      const data = [];
      let formulas = false;
      ws.eachRow({ includeEmpty: false }, (row, n) => {
        const vals = [];
        for (let c = 1; c <= ws.columnCount; c++) { const cell = row.getCell(c); if (cell.formula) formulas = true; vals.push(String(cell.text ?? '').trim()); }
        if (!head && Object.keys(mapColumns(vals)).length >= 2) head = { n, vals };
        else if (head && vals.some(Boolean)) data.push({ n, vals });
      });
      if (!head) throw fail('Não achei a linha com os nomes das colunas na planilha.');
      const hits = rowsOf(book, head.vals, data.map((d) => d.vals));
      many(hits.length);
      backup(file);
      if (changes) {
        let cols = head.vals.length;
        while (cols > 0 && !head.vals[cols - 1]) cols--;
        hits.forEach(({ i, book: rowBook }) => {
          const { cells, extra } = patchFor(rowBook, changes, head.vals);
          const row = ws.getRow(data[i].n);
          for (const [ci, v] of Object.entries(cells)) row.getCell(+ci + 1).value = v === '' ? null : v;
          extra.forEach(([label, v], k) => {
            const h = ws.getRow(head.n).getCell(cols + 1 + k);
            h.value = label;
            h.style = { ...ws.getRow(head.n).getCell(1).style };
            row.getCell(cols + 1 + k).value = v;
          });
        });
      } else {
        // Com fórmulas, células unidas ou tabela do Excel, subir as linhas bagunçaria a planilha: só esvazia a linha
        const fragile = formulas || ws.hasMerges || Object.keys(ws.tables || {}).length > 0;
        for (const { i } of [...hits].reverse()) {
          const n = data[i].n;
          if (fragile || n >= ws.rowCount) { const row = ws.getRow(n); for (let c = 1; c <= ws.columnCount; c++) row.getCell(c).value = null; } else ws.spliceRows(n, 1);
        }
      }
      await saveSheet(() => wb.xlsx.writeFile(file));
      return hits.length;
    }

    const raw = await fs.promises.readFile(file, 'utf8');
    const nl = /\r\n/.test(raw) ? '\r\n' : '\n';
    const first = raw.replace(/^﻿/, '').split(/\r?\n/).find((l) => l.trim()) || '';
    const delim = [';', '\t', ','].sort((a, b) => first.split(b).length - first.split(a).length)[0];
    const q = (v) => { const x = String(v ?? ''); return x.includes(delim) || /["\r\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x; };
    const records = csvRecords(raw).map((text) => ({ text, cells: text.replace(/^﻿/, '').trim() ? parseCsv(`${text.replace(/^﻿/, '')}`, delim)[0] || [] : [] }));
    const hi = records.findIndex((r) => Object.keys(mapColumns(r.cells)).length >= 2);
    if (hi < 0) throw fail('Não achei a linha com os nomes das colunas na planilha.');
    const headers = records[hi].cells;
    const data = records.slice(hi + 1).filter((r) => r.cells.some((c) => c.trim()));
    const hits = rowsOf(book, headers, data.map((r) => r.cells));
    many(hits.length);
    backup(file);
    const extraLabels = [];
    for (const { i, book: rowBook } of hits) {
      const rec = data[i];
      if (!changes) { rec.gone = true; continue; }
      const { cells, extra } = patchFor(rowBook, changes, headers);
      const vals = headers.map((_, c) => rec.cells[c] ?? '');
      for (const [ci, v] of Object.entries(cells)) vals[ci] = v;
      extra.forEach(([label, v], k) => { extraLabels[k] = label; vals[headers.length + k] = v; });
      rec.text = vals.map(q).join(delim);
    }
    if (extraLabels.length) records[hi].text = [records[hi].text, ...extraLabels.map(q)].join(delim);
    const body = records.filter((r) => !r.gone).map((r) => r.text).join(nl);
    await saveSheet(() => fs.promises.writeFile(file, body, 'utf8'));
    return hits.length;
  }

  const cleanName = (s) => String(s || '').replace(/[<>:"/\\|?*\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
  const fileError = (e) => fail(['EBUSY', 'EPERM', 'EACCES'].includes(e.code) ? 'O arquivo está aberto em outro programa ou a pasta não deixa mudar. Feche o livro e tente de novo.' : e.code === 'ENOENT' ? 'O arquivo não está mais nesse lugar.' : `Não consegui mexer no arquivo: ${e.message}`, 423);

  function insideFolder(book) {
    const root = folderPath();
    if (!root || !book.file_path) throw fail('Este livro não está na pasta dos livros digitais.', 409);
    const rel = path.relative(path.resolve(root), path.resolve(book.file_path));
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) throw fail('Este livro não está na pasta dos livros digitais.', 409);
    return { root, rel };
  }

  async function renameFile(book, { title, authors, year, subfolder }) {
    const { root, rel } = insideFolder(book);
    const t = cleanName(title);
    const a = cleanName(authors);
    const y = String(year || '').trim();
    if (!t) throw fail('Escreva pelo menos o título do livro.');
    if (y && !/^(1[4-9]\d\d|20\d\d)$/.test(y)) throw fail('Escreva o ano com quatro números, como 1998, ou deixe em branco.');
    const ext = path.extname(book.file_path);
    const base = `${a ? `${a} - ` : ''}${t}${y ? ` (${y})` : ''}`;
    // O título e o autor saem do nome do arquivo: confere se ele vai ser lido de volta do mesmo jeito
    const back = parseFileName(`${base}${ext}`);
    if (back.title !== t || (back.authors || '') !== a) throw fail(a ? 'Esse autor é comprido demais para o nome do arquivo. Deixe só o autor principal.' : 'Preencha o autor, ou tire o traço e os parênteses do título.');
    let dir = path.dirname(book.file_path);
    const now = rel.includes(path.sep) ? rel.split(path.sep)[0] : '';
    if (subfolder !== undefined && subfolder !== now) {
      if (subfolder && !subfolders().includes(subfolder)) throw fail('Essa subpasta não existe mais. Escolha outra.');
      dir = path.join(root, subfolder);
    }
    let full = path.join(dir, `${base}${ext}`);
    if (path.resolve(full).toLowerCase() !== path.resolve(book.file_path).toLowerCase()) for (let i = 2; fs.existsSync(full); i++) full = path.join(dir, `${base} (${i})${ext}`);
    if (full !== book.file_path) await fs.promises.rename(book.file_path, full).catch((e) => { throw fileError(e); });
    // guarda o mesmo cadastro (capa, favorito, página da leitura) com o endereço novo
    lib.update(book.id, { file_path: path.resolve(full), title: t, authors: a || null, year: y || null });
  }

  async function editBook(id, input) {
    const book = fisicoOf(id);
    if (book.kind === 'digital') {
      await running.folder;
      await renameFile(book, input);
      await syncFolder();
      return lib.get(book.id);
    }
    const changes = {};
    for (const k of EDITABLE) {
      if (!(k in input)) continue;
      const v = String(input[k] ?? '').trim();
      if (v !== String(book[k] ?? '')) changes[k] = v;
    }
    if ('title' in changes && !changes.title) throw fail('Escreva pelo menos o título do livro.');
    if (changes.isbn) {
      const n = normalizeIsbn(changes.isbn);
      if (!n) throw fail('Esse ISBN não parece válido. Confira os números ou deixe em branco.');
      if (n === book.isbn) delete changes.isbn; else changes.isbn = n;
    }
    if (!Object.keys(changes).length) return book;
    const other = lib.findDuplicate({ kind: 'fisico', title: changes.title ?? book.title, authors: changes.authors ?? book.authors, isbn: changes.isbn || undefined });
    if (other && other.id !== book.id) throw fail(`Você já tem “${other.title}” na planilha.`, 409);
    await running.sheet;
    await rewriteRows(book, changes);
    lib.update(book.id, changes); // o mesmo cadastro continua, com capa e favorito
    await syncSheet();
    return lib.get(book.id);
  }

  async function removeBook(id, opts) {
    const book = fisicoOf(id);
    if (book.kind === 'digital') {
      insideFolder(book);
      // Não apaga de vez: o arquivo vai para "livros-excluidos", na pasta de dados deste computador
      const bin = path.join(dataDir, 'livros-excluidos');
      fs.mkdirSync(bin, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
      const dest = path.join(bin, `${stamp} ${path.basename(book.file_path)}`);
      await fs.promises.rename(book.file_path, dest).catch(async (e) => {
        if (e.code !== 'EXDEV') throw fileError(e);
        // a pasta fica em outro disco ou no NAS: copia, confere o tamanho e só então tira de lá
        try {
          await fs.promises.copyFile(book.file_path, dest, fs.constants.COPYFILE_EXCL);
          const [a, b] = await Promise.all([fs.promises.stat(book.file_path), fs.promises.stat(dest)]);
          if (a.size !== b.size) throw new Error('a cópia ficou incompleta');
          await fs.promises.unlink(book.file_path);
        } catch (err) { throw fileError(err); }
      });
      await running.folder;
      await syncFolder();
      if (lib.get(book.id)) lib.delete(book.id);
      return { rows: 0, kept: dest };
    }
    await running.sheet;
    const rows = await rewriteRows(book, null, opts);
    // a última linha da planilha também pode sair (a leitura normal desconfia de planilha vazia)
    lib.delete(book.id);
    version++;
    await syncSheet();
    return { rows };
  }

  // ---------- copiar para a pasta ----------
  function subfolders() {
    const dir = folderPath();
    if (!dir) return [];
    try {
      return fs.readdirSync(dir, { withFileTypes: true })
        .filter((e) => e.isDirectory() && !e.name.startsWith('.') && !e.name.startsWith('$'))
        .map((e) => e.name).sort((a, b) => a.localeCompare(b, 'pt'));
    } catch { return []; }
  }

  async function addToFolder(buffer, { filename, title, authors, year, subfolder }) {
    const dir = folderPath();
    if (!dir) throw fail('Primeiro escolha a pasta dos livros digitais em Planilha e pasta.', 409);
    const ext = path.extname(String(filename || '')).slice(1).toLowerCase();
    if (!BOOK_EXT.includes(ext)) throw fail(`Esse tipo de arquivo não é de livro. Use PDF, EPUB, MOBI, DOCX, TXT e parecidos.`);
    if (!buffer?.length) throw fail('O arquivo veio vazio.');
    let target = dir;
    if (subfolder) {
      if (!subfolders().includes(subfolder)) throw fail('Essa subpasta não existe mais. Escolha outra.');
      target = path.join(dir, subfolder);
    }
    const clean = (s) => String(s || '').replace(/[<>:"/\\|?*\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
    const t = clean(title);
    let base = t ? `${clean(authors) ? `${clean(authors)} - ` : ''}${t}${/^\d{4}$/.test(String(year || '').trim()) ? ` (${String(year).trim()})` : ''}` : clean(path.basename(filename, path.extname(filename)));
    if (!base) base = 'Livro';
    let name = `${base}.${ext}`;
    for (let i = 2; fs.existsSync(path.join(target, name)); i++) name = `${base} (${i}).${ext}`;
    const full = path.join(target, name);
    await fs.promises.writeFile(full, buffer, { flag: 'wx' });
    await syncFolder();
    return lib.findDuplicate({ file_path: path.resolve(full), kind: 'digital' });
  }

  function info() {
    return {
      version,
      sheet: { path: sheetPath(), ...status.sheet },
      folder: { path: folderPath(), ...status.folder, subfolders: subfolders() },
    };
  }

  function stop() { clearInterval(tick); clearInterval(slow); for (const w of Object.values(watchers)) w?.close(); for (const t of Object.values(timers)) clearTimeout(t); }

  return { start, stop, syncSheet, syncFolder, setSheet, setFolder, addToSheet, addToFolder, editBook, removeBook, info, get version() { return version; } };
}

