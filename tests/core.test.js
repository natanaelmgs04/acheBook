import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { openDb, toFtsQuery } from '../server/db.js';
import { normalizeIsbn } from '../server/isbn.js';
import { mapColumns, rowsToBooks, saveBooks, readSheet, parsePublication, parsePhysical, splitAuthors, parseCsv } from '../server/importer.js';
import { scanFolder, parseFileName } from '../server/scanner.js';

test('CRUD e busca sem acento e por prefixo', () => {
  const lib = openDb();
  const a = lib.create({ title: 'Memórias Póstumas de Brás Cubas', authors: 'Machado de Assis', year: '1881' });
  lib.create({ title: 'Vidas Secas', authors: 'Graciliano Ramos', kind: 'digital', file_path: 'C:/x/vidas.pdf' });
  assert.equal(a.year, 1881);
  assert.equal(lib.list({ q: 'memorias bras' }).total, 1);
  assert.equal(lib.list({ q: 'grac' }).items[0].title, 'Vidas Secas');
  assert.equal(lib.list({ kind: 'digital' }).total, 1);
  lib.update(a.id, { notes: 'Presente de aniversário da Lúcia' });
  assert.equal(lib.list({ q: 'aniversario' }).total, 1);
  assert.throws(() => lib.update(a.id, { title: '' }));
  assert.equal(lib.delete(a.id), true);
  assert.equal(lib.list({ q: 'memorias' }).total, 0);
  assert.deepEqual(lib.stats().total, 1);
});

test('singular acha plural em -ão/-ões', () => {
  const lib = openDb();
  lib.create({ title: 'Os Sertões', authors: 'Euclides da Cunha' });
  lib.create({ title: 'Grande Sertão: Veredas', authors: 'João Guimarães Rosa' });
  assert.equal(lib.list({ q: 'sertão' }).total, 2);
  assert.equal(lib.list({ q: 'sertoes' }).total, 2);
});

test('consulta FTS ignora caracteres especiais', () => {
  assert.equal(toFtsQuery('"dom" OR casmurro*'), '"dom"* "OR"* "casmurro"*');
  assert.equal(toFtsQuery('  '), '');
  const lib = openDb();
  lib.create({ title: 'Dom Casmurro' });
  assert.equal(lib.list({ q: 'dom (casm' }).total, 1);
});

test('ISBN: hífens, ISBN-10 e inválido', () => {
  assert.equal(normalizeIsbn('978-85-359-0277-8'), '9788535902778');
  assert.equal(normalizeIsbn('8535902775'), '9788535902778');
  assert.equal(normalizeIsbn('9788535902778.0'), '9788535902778');
  assert.equal(normalizeIsbn('9788535902771'), null);
  assert.equal(normalizeIsbn(''), null);
});

test('mapeia colunas com nomes variados', () => {
  const m = mapColumns(['Título e subtítulo', 'Autoria', 'Dados de publicação', 'Descrição física', 'ISBN', 'Estante']);
  assert.deepEqual(Object.values(m), ['title', 'authors', 'pub', 'fisica', 'isbn']);
  const m2 = mapColumns(['Ano da edição', 'Edição', 'Nº de páginas', 'Editora', 'Cidade']);
  assert.deepEqual(Object.values(m2), ['year', 'edition', 'pages', 'publisher', 'place']);
});

test('converte colunas combinadas', () => {
  assert.deepEqual(parsePublication('Companhia das Letras, São Paulo, 2008'), { year: 2008, publisher: 'Companhia das Letras', place: 'São Paulo' });
  assert.deepEqual(parsePublication('Rio de Janeiro: Record, 1998'), { year: 1998, place: 'Rio de Janeiro', publisher: 'Record' });
  assert.deepEqual(parsePhysical('3. ed., 320 p., v. 2'), { edition: '3ª', pages: 320, volume: '2' });
  assert.deepEqual(splitAuthors('Liev Tolstói; trad. Rubens Figueiredo'), { authors: 'Liev Tolstói', contributors: 'trad. Rubens Figueiredo' });
});

test('linhas viram livros, título:subtítulo separado, sem duplicar na reimportação', () => {
  const headers = ['Título', 'Autor', 'ISBN'];
  const rows = [['O Cortiço: romance', 'Aluísio Azevedo', '123'], ['', '', ''], ['Iracema', 'José de Alencar', '']];
  const { books, warnings } = rowsToBooks(headers, rows);
  assert.equal(books.length, 2);
  assert.equal(books[0].subtitle, 'romance');
  assert.equal(books[0].isbn, null);
  assert.match(warnings[0], /ISBN/);
  const lib = openDb();
  assert.equal(saveBooks(lib, books).created, 2);
  const again = saveBooks(lib, [{ ...books[1], location: 'Sala' }]);
  assert.equal(again.created, 0);
  assert.equal(again.updated, 1);
  assert.equal(lib.stats().total, 2);
});

test('lê xlsx e csv', async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Livros');
  ws.addRow(['Minha biblioteca']);
  ws.addRow(['Título', 'Autor', 'Ano']);
  ws.addRow(['Grande Sertão: Veredas', 'Guimarães Rosa', 1956]);
  const buf = await wb.xlsx.writeBuffer();
  const { headers, rows } = await readSheet(Buffer.from(buf), 'a.xlsx');
  assert.deepEqual(headers, ['Título', 'Autor', 'Ano']);
  assert.equal(rows[0][0], 'Grande Sertão: Veredas');
  assert.deepEqual(parseCsv('\uFEFFTítulo;Autor\n"A; B";C\n'), [['Título', 'Autor'], ['A; B', 'C']]);
});

test('um livro com problema não derruba os outros da pasta', () => {
  const lib = openDb(':memory:');
  const r = saveBooks(lib, [
    { kind: 'digital', title: 'Ortodoxia', authors: 'G. K. Chesterton', file_path: '/l/a.pdf', file_type: 'pdf' },
    { kind: 'digital', title: '', file_path: '/l/b.pdf', file_type: 'pdf' },
    { kind: 'digital', title: 'Confissões', file_path: '/l/c.pdf', file_type: 'pdf' },
  ], { overwrite: true, skipErrors: true });
  assert.equal(r.created, 2);
  assert.equal(r.failed.length, 1);
  assert.equal(r.failed[0].file_path, '/l/b.pdf');
  assert.match(r.failed[0].error, /título/);
  assert.equal(lib.stats().digitais, 2);
  // sem skipErrors continua como antes: nada entra
  const lib2 = openDb(':memory:');
  assert.throws(() => saveBooks(lib2, [{ kind: 'digital', title: 'A', file_path: '/x.pdf' }, { kind: 'digital', title: '' }]), /título/);
  assert.equal(lib2.stats().digitais, 0);
});

test('lê a pasta de digitais sem alterar nada', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'achebook-'));
  fs.mkdirSync(path.join(dir, 'Romances'));
  fs.writeFileSync(path.join(dir, 'Romances', 'Machado de Assis - Dom Casmurro (1899).pdf'), '%PDF-1.4');
  fs.writeFileSync(path.join(dir, 'foto.jpg'), 'x');
  fs.writeFileSync(path.join(dir, 'Os Sertões.epub'), 'x');
  const before = fs.readdirSync(dir, { recursive: true }).sort();
  const { files } = await scanFolder(dir);
  assert.equal(files.length, 2);
  const dom = files.find((f) => f.file_type === 'pdf');
  assert.equal(dom.title, 'Dom Casmurro');
  assert.equal(dom.authors, 'Machado de Assis');
  assert.equal(dom.year, 1899);
  assert.equal(dom.subjects, 'Romances');
  assert.deepEqual(fs.readdirSync(dir, { recursive: true }).sort(), before);
  assert.deepEqual(parseFileName('Os_Sertoes.pdf'), { title: 'Os Sertoes' });
  await assert.rejects(scanFolder(path.join(dir, 'nao-existe')));
});

test('busca por campo: autor, assunto e editora trazem vários; só título e ISBN podem ser exatos', () => {
  const lib = openDb();
  lib.create({ title: 'Cristianismo Puro e Simples', authors: 'C. S. Lewis', subjects: 'Apologética' });
  lib.create({ title: 'Cartas de um Diabo a seu Aprendiz', authors: 'C. S. Lewis', subjects: 'Ficção' });
  const p = lib.create({ title: 'O Peregrino', authors: 'John Bunyan', subjects: 'Alegoria; Clássicos', isbn: '9788573251984' });
  lib.create({ title: 'Peregrino Russo', authors: 'Anônimo', publisher: 'Paulus' });
  lib.create({ title: 'Livro sobre Lewis', authors: 'Outro Autor', description: 'um estudo de C. S. Lewis' });

  const byAuthor = lib.list({ q: 'lewis', field: 'autor' });
  assert.equal(byAuthor.total, 2);
  assert.deepEqual(byAuthor.exact, []);

  const byTitle = lib.list({ q: 'o peregrino', field: 'titulo' });
  assert.equal(byTitle.total, 2);
  assert.deepEqual(byTitle.exact, [p.id]);
  assert.equal(byTitle.items[0].id, p.id);

  const loose = lib.list({ q: 'peregri', field: 'titulo' });
  assert.equal(loose.total, 2);
  assert.deepEqual(loose.exact, []);

  assert.deepEqual(lib.list({ q: '978-85-7325-198-4', field: 'isbn' }).exact, [p.id]);
  assert.equal(lib.list({ q: '978-00-0000-000-0', field: 'isbn' }).total, 0);
  assert.equal(lib.list({ q: 'paulus', field: 'editora' }).total, 1);
  assert.deepEqual(lib.list({ q: 'paulus', field: 'editora' }).exact, []);
  assert.equal(lib.list({ q: 'classicos', field: 'assunto' }).total, 1);
  assert.equal(lib.list({ q: 'lewis' }).total, 3);
});
