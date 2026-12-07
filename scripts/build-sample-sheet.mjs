// Gera samples/biblioteca-do-vovo.xlsx: uma planilha de exemplo de literatura cristã no formato que o Natanael descreveu
// (título: subtítulo, autoria, dados de publicação, descrição física, ISBN), com edições reais
// encontradas na Open Library / BrasilAPI, para testar o acheBook sem os dados do avô.
// Uso: node scripts/build-sample-sheet.mjs
import ExcelJS from 'exceljs';
import fs from 'node:fs';
import { lookupIsbn } from '../server/covers.js';

const BOOKS = [
  ['Bíblia Sagrada: Almeida Revista e Atualizada', 'João Ferreira de Almeida (trad.)', 'Bíblias'],
  ['Cristianismo Puro e Simples', 'C. S. Lewis', 'Apologética'],
  ['Cartas de um Diabo a seu Aprendiz', 'C. S. Lewis', 'Vida cristã'],
  ['O Problema do Sofrimento', 'C. S. Lewis', 'Apologética'],
  ['As Crônicas de Nárnia', 'C. S. Lewis', 'Literatura cristã infantojuvenil'],
  ['O Peregrino', 'John Bunyan', 'Clássicos da fé'],
  ['O Conhecimento de Deus', 'J. I. Packer', 'Teologia'],
  ['O Conhecimento do Santo', 'A. W. Tozer', 'Teologia devocional'],
  ['À Procura de Deus', 'A. W. Tozer', 'Vida cristã'],
  ['Teologia Sistemática', 'Wayne Grudem', 'Teologia'],
  ['Institutas da Religião Cristã', 'João Calvino', 'Teologia'],
  ['Confissões', 'Santo Agostinho', 'Clássicos da fé'],
  ['Discipulado', 'Dietrich Bonhoeffer', 'Vida cristã'],
  ['Celebração da Disciplina', 'Richard J. Foster', 'Espiritualidade'],
  ['O Deus Pródigo', 'Timothy Keller', 'Evangelho'],
  ['A Fé na Era do Ceticismo', 'Timothy Keller', 'Apologética'],
  ['Maravilhosa Graça', 'Philip Yancey', 'Vida cristã'],
  ['O Jesus que Eu Nunca Conheci', 'Philip Yancey', 'Vida de Jesus'],
  ['O Refúgio Secreto', 'Corrie ten Boom', 'Biografia cristã'],
  ['Mananciais no Deserto', 'L. B. Cowman', 'Devocional'],
  ['Em Seus Passos o que Faria Jesus?', 'Charles M. Sheldon', 'Romance cristão'],
  ['Uma Vida com Propósitos', 'Rick Warren', 'Vida cristã'],
  ['A Oração do Senhor', 'R. C. Sproul', 'Oração'],
  ['Ortodoxia', 'G. K. Chesterton', 'Apologética'],
  ['Hudson Taylor: O Segredo Espiritual', 'Howard e Geraldine Taylor', 'Biografia cristã'],
  ['Comentário Bíblico Moody', 'Charles F. Pfeiffer', 'Estudo bíblico'],
];

async function findBrazilianIsbn(title, author) {
  const p = new URLSearchParams({ title, author, limit: '8', fields: 'isbn,language' });
  const r = await fetch(`https://openlibrary.org/search.json?${p}`, { headers: { 'User-Agent': 'acheBook/1.0' } }).then((x) => x.json()).catch(() => null);
  const isbns = (r?.docs || []).flatMap((d) => d.isbn || []);
  return isbns.filter((i) => /^978(85|65)/.test(i));
}

const rows = [];
for (const [title, author, subject] of BOOKS) {
  const candidates = await findBrazilianIsbn(title.split(':')[0], author);
  let row = null;
  for (const isbn of candidates.slice(0, 6)) {
    const info = await lookupIsbn(isbn);
    if (info.title && info.publisher) {
      row = { isbn, info };
      break;
    }
  }
  const info = row?.info || {};
  const pub = [info.publisher, info.place, info.year].filter(Boolean).join(', ');
  const fis = [info.pages ? `${info.pages} p.` : null].filter(Boolean).join(', ');
  rows.push([title, author, pub, fis, row ? row.isbn.replace(/^(\d{3})(\d{2})(\d{4})(\d{3})(\d)$/, '$1-$2-$3-$4-$5') : '', subject]);
  console.log(row ? '✓' : '·', title, row?.isbn || '(sem ISBN)', pub);
}

const wb = new ExcelJS.Workbook();
const ws = wb.addWorksheet('Livros físicos');
ws.addRow(['Biblioteca do vovô — livros físicos']);
ws.getRow(1).font = { bold: true, size: 14 };
ws.addRow(['Título e subtítulo', 'Autoria', 'Dados de publicação', 'Descrição física', 'ISBN', 'Assunto']);
ws.getRow(2).font = { bold: true };
rows.forEach((r) => ws.addRow(r));
ws.columns.forEach((c, i) => { c.width = [42, 30, 40, 18, 22, 32, 24][i]; });
fs.mkdirSync('samples', { recursive: true });
await wb.xlsx.writeFile('samples/biblioteca-do-vovo.xlsx');
console.log(`\n${rows.length} livros em samples/biblioteca-do-vovo.xlsx`);
