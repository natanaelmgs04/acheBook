import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { openDb } from '../server/db.js';
import { readSheet } from '../server/importer.js';
import { createSources } from '../server/sources.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'achebook-src-'));

async function makeXlsx(file, rows) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Livros');
  ws.addRow(['Título', 'Autor', 'Dados de publicação', 'Descrição física']);
  for (const r of rows) ws.addRow(r);
  await wb.xlsx.writeFile(file);
}

test('planilha é a fonte: lê, grava linha nova, acompanha mudança e remoção', async () => {
  const dir = tmp();
  const file = path.join(dir, 'livros.xlsx');
  await makeXlsx(file, [['O Peregrino', 'John Bunyan', 'São Paulo: Mundo Cristão, 2005', '320 p.'], ['Ortodoxia', 'G. K. Chesterton', '', '']]);
  const lib = openDb(':memory:');
  const src = createSources({ lib, dataDir: dir });
  try {
    await src.setSheet(file);
    assert.equal(lib.stats().fisicos, 2);

    const saved = await src.addToSheet({ title: 'Cristianismo Puro e Simples', authors: 'C. S. Lewis', publisher: 'Thomas Nelson', place: 'Rio de Janeiro', year: '2017', pages: '256', isbn: '978-85-7860-929-0', subjects: 'Apologética' });
    assert.equal(saved.title, 'Cristianismo Puro e Simples');
    assert.equal(saved.publisher, 'Thomas Nelson');
    assert.equal(saved.year, 2017);
    assert.equal(saved.pages, 256);
    assert.equal(lib.stats().fisicos, 3);
    const { headers, rows } = await readSheet(fs.readFileSync(file), file);
    assert.ok(headers.includes('ISBN') && headers.includes('Assunto'), 'colunas novas no fim');
    assert.equal(rows.at(-1)[0], 'Cristianismo Puro e Simples');
    assert.equal(rows.at(-1)[2], 'Rio de Janeiro: Thomas Nelson, 2017');
    assert.ok(fs.readdirSync(path.join(dir, 'copias-da-planilha')).length >= 1, 'guarda cópia antes de mexer');

    await assert.rejects(src.addToSheet({ title: 'Ortodoxia', authors: 'G. K. Chesterton' }), /já tem/);

    // a pessoa muda a planilha por fora: ano corrigido e uma linha apagada
    await makeXlsx(file, [['O Peregrino', 'John Bunyan', 'São Paulo: Mundo Cristão, 2010', '320 p.']]);
    await src.syncSheet();
    const all = lib.all();
    assert.equal(all.length, 1);
    assert.equal(all[0].year, 2010);
  } finally { src.stop(); }
});

test('csv também recebe linha nova', async () => {
  const dir = tmp();
  const file = path.join(dir, 'livros.csv');
  fs.writeFileSync(file, '﻿Título;Autor;Ano\r\nOrtodoxia;Chesterton;1908\r\n');
  const lib = openDb(':memory:');
  const src = createSources({ lib, dataDir: dir });
  try {
    await src.setSheet(file);
    await src.addToSheet({ title: 'Confissões; edição nova', authors: 'Agostinho', year: '398' });
    const text = fs.readFileSync(file, 'utf8');
    assert.match(text, /"Confissões; edição nova";Agostinho;398\r\n$/);
    assert.equal(lib.stats().fisicos, 2);
  } finally { src.stop(); }
});

test('pasta é a fonte: copia arquivo com nome legível e tira o que sumiu', async () => {
  const dir = tmp();
  const folder = path.join(dir, 'digitais');
  fs.mkdirSync(path.join(folder, 'Devocionais'), { recursive: true });
  fs.writeFileSync(path.join(folder, 'Martinho Lutero - Catecismo Menor (1529).pdf'), '%PDF-1.4');
  const lib = openDb(':memory:');
  const src = createSources({ lib, dataDir: dir });
  try {
    await src.setFolder(folder);
    assert.equal(lib.stats().digitais, 1);
    assert.deepEqual(src.info().folder.subfolders, ['Devocionais']);

    const b = await src.addToFolder(Buffer.from('%PDF-1.4 x'), { filename: 'scan001.pdf', title: 'Dia a Dia com Spurgeon', authors: 'Charles Spurgeon', year: '1865', subfolder: 'Devocionais' });
    assert.equal(b.title, 'Dia a Dia com Spurgeon');
    assert.equal(b.authors, 'Charles Spurgeon');
    assert.equal(b.subjects, 'Devocionais');
    assert.ok(fs.existsSync(path.join(folder, 'Devocionais', 'Charles Spurgeon - Dia a Dia com Spurgeon (1865).pdf')));
    await assert.rejects(src.addToFolder(Buffer.from('x'), { filename: 'foto.jpg', title: 'X' }), /não é de livro/);
    await assert.rejects(src.addToFolder(Buffer.from('x'), { filename: 'a.pdf', title: 'X', subfolder: '..' }), /não existe/);

    fs.rmSync(path.join(folder, 'Martinho Lutero - Catecismo Menor (1529).pdf'));
    await src.syncFolder();
    assert.deepEqual(lib.all().map((x) => x.title), ['Dia a Dia com Spurgeon']);
  } finally { src.stop(); }
});

test('pasta: avisa quando não acha livros e mostra o motivo quando não abre', async (t) => {
  const { mock } = await import('node:test');
  const fsp = (await import('node:fs/promises')).default;
  const dir = tmp();
  const folder = path.join(dir, 'vazia');
  fs.mkdirSync(folder);
  const lib = openDb(':memory:');
  const src = createSources({ lib, dataDir: dir });
  t.after(() => { mock.restoreAll(); src.stop(); });
  await src.setFolder(folder);
  assert.equal(src.info().folder.error, null);
  assert.match(src.info().folder.warning, /nenhum arquivo/);

  fs.mkdirSync(path.join(folder, 'A'));
  fs.writeFileSync(path.join(folder, 'A', 'capa.jpg'), 'x');
  await src.syncFolder();
  assert.match(src.info().folder.warning, /Li 2 pastas e não achei arquivos de livro/);

  const orig = fsp.readdir;
  mock.method(fsp, 'readdir', async (p, o) => {
    if (path.resolve(p) === path.resolve(folder)) throw Object.assign(new Error('operation not permitted'), { code: 'EPERM' });
    return orig(p, o);
  });
  await src.syncFolder();
  assert.match(src.info().folder.error, /não deixou o acheBook abrir/);
});

test('pasta: livros de uma subpasta que não abriu desta vez continuam na estante', async (t) => {
  const { mock } = await import('node:test');
  const fsp = (await import('node:fs/promises')).default;
  const dir = tmp();
  const folder = path.join(dir, 'LIVROS');
  fs.mkdirSync(path.join(folder, 'A'), { recursive: true });
  fs.mkdirSync(path.join(folder, 'B'));
  fs.writeFileSync(path.join(folder, 'A', 'Agostinho - Confissões.pdf'), '%PDF-1.4');
  fs.writeFileSync(path.join(folder, 'B', 'John Bunyan - O Peregrino.pdf'), '%PDF-1.4');
  const lib = openDb(':memory:');
  const src = createSources({ lib, dataDir: dir });
  t.after(() => { mock.restoreAll(); src.stop(); });
  await src.setFolder(folder);
  assert.equal(lib.stats().digitais, 2);
  const orig = fsp.readdir;
  mock.method(fsp, 'readdir', async (p, o) => {
    if (path.basename(p) === 'A') throw Object.assign(new Error('network name no longer available'), { code: 'EIO' });
    return orig(p, o);
  });
  await src.syncFolder();
  assert.equal(lib.stats().digitais, 2);
  assert.match(src.info().folder.warning, /subpasta “A”/);
});
