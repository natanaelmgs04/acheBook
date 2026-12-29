import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { openDb } from '../server/db.js';
import { readSheet } from '../server/importer.js';
import { createSources } from '../server/sources.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'achebook-edit-'));
async function setup(t, rows, prep) {
  const dir = tmp();
  const file = path.join(dir, 'livros.xlsx');
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Livros');
  ws.addRow(['Título', 'Autor', 'Dados de publicação', 'Descrição física', 'Prateleira']);
  rows.forEach((r) => ws.addRow(r));
  prep?.(ws);
  await wb.xlsx.writeFile(file);
  const lib = openDb(':memory:');
  const src = createSources({ lib, dataDir: dir });
  t.after(() => src.stop());
  await src.setSheet(file);
  const read = async () => (await readSheet(fs.readFileSync(file), file));
  return { dir, file, lib, src, read, find: (x) => lib.all().find((b) => b.title === x) };
}
const ROWS = [['O Peregrino', 'John Bunyan', 'São Paulo: Mundo Cristão, 2005', '320 p.', 'A1'], ['Ortodoxia', 'Chesterton', '', '', 'B2'], ['Confissões', 'Agostinho', '', '', 'C3']];

test('corrigir livro de papel muda só as células dele e mantém o cadastro', async (t) => {
  const { dir, lib, src, read, find } = await setup(t, ROWS);
  const b = find('Ortodoxia');
  lib.update(b.id, { favorite: 1, cover: '/covers/x.jpg' });
  const e = await src.editBook(b.id, { title: 'Ortodoxia', subtitle: 'edição nova', authors: 'G. K. Chesterton', publisher: 'Principis', year: '2019', subjects: 'Apologética' });
  assert.equal(e.id, b.id);
  assert.equal(e.favorite, 1);
  assert.equal(e.cover, '/covers/x.jpg');
  const { headers, rows } = await read();
  assert.deepEqual(rows[0].slice(0, 5), ROWS[0]);
  assert.deepEqual(rows[1].slice(0, 5), ['Ortodoxia: edição nova', 'G. K. Chesterton', 'Principis, 2019', '', 'B2']);
  assert.equal(rows[1][headers.indexOf('Assunto')], 'Apologética');
  assert.equal(lib.stats().total, 3);
  // apagar um campo
  const p = await src.editBook(find('O Peregrino').id, { pages: '' });
  assert.equal(p.pages, null);
  assert.equal((await read()).rows[0][3], '');
  assert.equal(fs.readdirSync(path.join(dir, 'copias-da-planilha')).length >= 1, true);
  await assert.rejects(src.editBook(find('Confissões').id, { title: 'O Peregrino', authors: 'John Bunyan' }), /já tem/);
  await assert.rejects(src.editBook(find('Confissões').id, { title: '' }), /título/);
});

test('excluir livro de papel tira a linha: primeira, do meio e última', async (t) => {
  const { lib, src, read, find } = await setup(t, ROWS);
  await src.removeBook(find('Ortodoxia').id);
  assert.deepEqual((await read()).rows.map((r) => [r[0], r[4]]), [['O Peregrino', 'A1'], ['Confissões', 'C3']]);
  await src.removeBook(find('Confissões').id);
  assert.deepEqual((await read()).rows.map((r) => r[0]), ['O Peregrino']);
  await src.removeBook(find('O Peregrino').id);
  assert.equal(lib.stats().total, 0);
  const again = await src.addToSheet({ title: 'Novo', authors: 'Alguém' });
  assert.equal(again.title, 'Novo');
});

test('planilha com fórmula: esvazia a linha sem mover as outras', async (t) => {
  const { src, find, file } = await setup(t, ROWS, (ws) => { ws.getCell('G4').value = { formula: 'LEN(A4)', result: 10 }; });
  await src.removeBook(find('O Peregrino').id);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  assert.equal(wb.worksheets[0].getCell('A4').text, 'Confissões');
  assert.equal(wb.worksheets[0].getCell('G4').formula, 'LEN(A4)');
});

test('livro repetido na planilha pede confirmação antes de excluir', async (t) => {
  const { src, find, lib } = await setup(t, [...ROWS, ROWS[1]]);
  const id = find('Ortodoxia').id;
  await assert.rejects(src.removeBook(id), (e) => e.rows === 2);
  assert.ok(lib.get(id));
  assert.equal((await src.removeBook(id, { force: true })).rows, 2);
  assert.equal(lib.stats().total, 2);
});

test('csv: corrigir e excluir preservam as outras linhas', async (t) => {
  const dir = tmp();
  const file = path.join(dir, 'livros.csv');
  fs.writeFileSync(file, '﻿Título;Autor;Observações\r\nOrtodoxia;Chesterton;"duas\r\nlinhas; aqui"\r\nConfissões;Agostinho;\r\n"O Peregrino";Bunyan;x\r\n');
  const lib = openDb(':memory:');
  const src = createSources({ lib, dataDir: dir });
  t.after(() => src.stop());
  await src.setSheet(file);
  const id = (x) => lib.all().find((b) => b.title === x).id;
  await src.editBook(id('Confissões'), { authors: 'Agostinho de Hipona', year: '398; aprox' .slice(0, 0) || '1998' });
  await src.removeBook(id('O Peregrino'));
  assert.equal(fs.readFileSync(file, 'utf8'), '﻿Título;Autor;Observações;Ano\r\nOrtodoxia;Chesterton;"duas\r\nlinhas; aqui"\r\nConfissões;Agostinho de Hipona;;1998\r\n');
  assert.equal(lib.stats().total, 2);
});

test('livro digital: corrigir renomeia o arquivo e excluir guarda uma cópia', async (t) => {
  const dir = tmp();
  const folder = path.join(dir, 'digitais');
  fs.mkdirSync(path.join(folder, 'A', 'Santos'), { recursive: true });
  fs.mkdirSync(path.join(folder, 'B'));
  fs.writeFileSync(path.join(folder, 'A', 'Santos', 'scan01.pdf'), '%PDF-1.4');
  const fora = path.join(dir, 'fora.pdf');
  fs.writeFileSync(fora, 'x');
  const lib = openDb(':memory:');
  const src = createSources({ lib, dataDir: dir });
  t.after(() => src.stop());
  await src.setFolder(folder);
  const b = lib.all()[0];
  const e = await src.editBook(b.id, { title: 'Confissões', authors: 'Agostinho', year: '398', subfolder: 'A' }).catch((x) => x);
  assert.match(e.message, /ano/);
  const ok = await src.editBook(b.id, { title: 'Confissões', authors: 'Agostinho', year: '1998', subfolder: 'A' });
  assert.equal(ok.id, b.id);
  assert.equal(ok.file_path, path.join(folder, 'A', 'Santos', 'Agostinho - Confissões (1998).pdf'));
  const moved = await src.editBook(b.id, { title: 'Confissões', authors: 'Agostinho', year: '1998', subfolder: 'B' });
  assert.equal(moved.subjects, 'B');
  assert.equal(lib.stats().total, 1);
  await assert.rejects(src.editBook(b.id, { title: 'X', subfolder: '..' }), /não existe/);
  await assert.rejects(src.editBook(b.id, { title: 'X', authors: 'Um Dois Três Quatro Cinco Seis' }), /comprido/);
  await src.removeBook(b.id);
  assert.equal(lib.stats().total, 0);
  assert.equal(fs.readdirSync(path.join(dir, 'livros-excluidos')).length, 1);
  lib.create({ title: 'Fora', kind: 'digital', file_path: fora });
  await assert.rejects(src.removeBook(lib.all()[0].id), /não está na pasta/);
  assert.ok(fs.existsSync(fora));
});
