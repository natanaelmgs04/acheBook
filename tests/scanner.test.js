// Pastas de rede (NAS), OneDrive e atalhos: o Windows nem sempre diz que uma subpasta é "pasta comum".
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { scanFolder } from '../server/scanner.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'achebook-scan-'));

test('entra em subpastas que aparecem como atalho, como no NAS', async () => {
  const dir = tmp();
  const real = tmp(); // as pastas de verdade ficam fora; dentro da pasta escolhida só há atalhos
  fs.mkdirSync(path.join(real, 'A'));
  fs.mkdirSync(path.join(real, 'B'));
  fs.writeFileSync(path.join(real, 'A', 'Agostinho - Confissões.pdf'), '%PDF-1.4');
  fs.writeFileSync(path.join(real, 'B', 'John Bunyan - O Peregrino.epub'), 'x');
  // junction: no Windows não precisa de permissão de administrador
  fs.symlinkSync(path.join(real, 'A'), path.join(dir, 'A'), 'junction');
  fs.symlinkSync(path.join(real, 'B'), path.join(dir, 'B'), 'junction');
  let fileLink = true; // atalho de arquivo exige o Modo de Desenvolvedor no Windows; sem ele, testa só as pastas
  try { fs.symlinkSync(path.join(real, 'A', 'Agostinho - Confissões.pdf'), path.join(dir, 'Confissões.pdf'), 'file'); }
  catch (e) { if (e.code !== 'EPERM') throw e; fileLink = false; }

  const { files } = await scanFolder(dir);
  assert.equal(files.length, fileLink ? 3 : 2);
  const pereg = files.find((f) => f.file_type === 'epub');
  assert.equal(pereg.title, 'O Peregrino');
  assert.equal(pereg.subjects, 'B');
  assert.ok(pereg.file_path.startsWith(dir), 'guarda o caminho pela pasta escolhida');
});

test('não anda em círculo quando um atalho aponta para a própria pasta', async () => {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, 'C'));
  fs.writeFileSync(path.join(dir, 'C', 'Chesterton - Ortodoxia.pdf'), '%PDF-1.4');
  fs.symlinkSync(dir, path.join(dir, 'C', 'de volta'), 'junction');
  const { files } = await scanFolder(dir);
  assert.equal(files.length, 1);
});

test('avisa o motivo quando o Windows não deixa abrir a pasta', async (t) => {
  const dir = tmp();
  const orig = fsp.readdir;
  t.after(() => mock.restoreAll());
  mock.method(fsp, 'readdir', async (p, o) => {
    if (path.resolve(p) === path.resolve(dir)) throw Object.assign(new Error('operation not permitted'), { code: 'EPERM' });
    return orig(p, o);
  });
  await assert.rejects(scanFolder(dir), (e) => e.code === 'EPERM' && /não deixou/.test(e.message));
});

test('conta as subpastas que não abriram e as pastas lidas', async (t) => {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, 'A'));
  fs.mkdirSync(path.join(dir, 'B'));
  fs.writeFileSync(path.join(dir, 'B', 'Lewis - Milagres.pdf'), '%PDF-1.4');
  fs.writeFileSync(path.join(dir, 'B', 'capa.jpg'), 'x');
  const orig = fsp.readdir;
  t.after(() => mock.restoreAll());
  mock.method(fsp, 'readdir', async (p, o) => {
    if (path.basename(p) === 'A') throw Object.assign(new Error('access denied'), { code: 'EACCES' });
    return orig(p, o);
  });
  const r = await scanFolder(dir);
  assert.equal(r.files.length, 1);
  assert.deepEqual(r.skipped, [path.join(dir, 'A')]);
  assert.equal(r.dirs, 2); // a pasta escolhida e a B
  assert.equal(r.others, 1); // capa.jpg
});

test('todo arquivo sai com título, mesmo com nome estranho', async () => {
  const { parseFileName } = await import('../server/scanner.js');
  assert.equal(parseFileName('[x].pdf').title, '[x]');
  assert.equal(parseFileName('(2001).pdf').title, '(2001)');
  assert.equal(parseFileName('(2001).pdf').year, 2001);
  assert.equal(parseFileName(': Um subtítulo.pdf').title, 'Um subtítulo');
  assert.equal(parseFileName('Agostinho - Confissões.pdf').title, 'Confissões');
  for (const name of ['[x].pdf', '(2001).epub', 'Autor - [scan].pdf', '_.pdf', ' - .pdf', ':.pdf', '().pdf']) {
    assert.ok(parseFileName(name).title?.trim(), `sem título: ${name}`);
  }
});
