// Gera samples/biblioteca-do-vovo.xlsx: uma planilha de exemplo no formato que o Natanael descreveu
// (título: subtítulo, autoria, dados de publicação, descrição física, ISBN), com edições reais
// encontradas na Open Library / BrasilAPI, para testar o acheBook sem os dados do avô.
// Uso: node scripts/build-sample-sheet.mjs
import ExcelJS from 'exceljs';
import fs from 'node:fs';
import { lookupIsbn } from '../server/covers.js';

const BOOKS = [
  ['Dom Casmurro', 'Machado de Assis', 'Estante da sala, prateleira 1', 'Romance brasileiro'],
  ['Memórias Póstumas de Brás Cubas', 'Machado de Assis', 'Estante da sala, prateleira 1', 'Romance brasileiro'],
  ['Grande Sertão: Veredas', 'João Guimarães Rosa', 'Estante da sala, prateleira 1', 'Romance brasileiro'],
  ['Vidas Secas', 'Graciliano Ramos', 'Estante da sala, prateleira 2', 'Romance regionalista'],
  ['Capitães da Areia', 'Jorge Amado', 'Estante da sala, prateleira 2', 'Romance brasileiro'],
  ['Gabriela, Cravo e Canela', 'Jorge Amado', 'Estante da sala, prateleira 2', 'Romance brasileiro'],
  ['O Quinze', 'Rachel de Queiroz', 'Estante da sala, prateleira 2', 'Romance regionalista'],
  ['A Hora da Estrela', 'Clarice Lispector', 'Escritório, armário de vidro', 'Romance brasileiro'],
  ['O Tempo e o Vento', 'Erico Verissimo', 'Escritório, armário de vidro', 'Romance histórico'],
  ['Os Sertões', 'Euclides da Cunha', 'Escritório, armário de vidro', 'História do Brasil'],
  ['Casa-Grande & Senzala', 'Gilberto Freyre', 'Escritório, prateleira de cima', 'Sociologia'],
  ['Raízes do Brasil', 'Sérgio Buarque de Holanda', 'Escritório, prateleira de cima', 'História do Brasil'],
  ['Cem Anos de Solidão', 'Gabriel García Márquez', 'Quarto, criado-mudo', 'Romance latino-americano'],
  ['Ensaio sobre a Cegueira', 'José Saramago', 'Quarto, criado-mudo', 'Romance português'],
  ['O Pequeno Príncipe', 'Antoine de Saint-Exupéry', 'Quarto dos netos', 'Infantojuvenil'],
  ['1984', 'George Orwell', 'Estante da sala, prateleira 3', 'Ficção científica'],
  ['A Revolução dos Bichos', 'George Orwell', 'Estante da sala, prateleira 3', 'Fábula política'],
  ['Dom Quixote', 'Miguel de Cervantes', 'Estante da sala, prateleira 3', 'Clássico universal'],
  ['O Alquimista', 'Paulo Coelho', 'Quarto, criado-mudo', 'Romance brasileiro'],
  ['Sapiens: Uma Breve História da Humanidade', 'Yuval Noah Harari', 'Escritório, prateleira de cima', 'História'],
  ['O Hobbit', 'J. R. R. Tolkien', 'Quarto dos netos', 'Fantasia'],
  ['Morte e Vida Severina', 'João Cabral de Melo Neto', 'Escritório, armário de vidro', 'Poesia'],
  ['Antologia Poética', 'Carlos Drummond de Andrade', 'Escritório, armário de vidro', 'Poesia'],
  ['Mar Morto', 'Jorge Amado', 'Estante da sala, prateleira 2', 'Romance brasileiro'],
];

async function findBrazilianIsbn(title, author) {
  const p = new URLSearchParams({ title, author, limit: '8', fields: 'isbn,language' });
  const r = await fetch(`https://openlibrary.org/search.json?${p}`, { headers: { 'User-Agent': 'acheBook/1.0' } }).then((x) => x.json()).catch(() => null);
  const isbns = (r?.docs || []).flatMap((d) => d.isbn || []);
  return isbns.filter((i) => /^978(85|65)/.test(i));
}

const rows = [];
for (const [title, author, shelf, subject] of BOOKS) {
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
  rows.push([title, author, pub, fis, row ? row.isbn.replace(/^(\d{3})(\d{2})(\d{4})(\d{3})(\d)$/, '$1-$2-$3-$4-$5') : '', shelf, subject]);
  console.log(row ? '✓' : '·', title, row?.isbn || '(sem ISBN)', pub);
}

const wb = new ExcelJS.Workbook();
const ws = wb.addWorksheet('Livros físicos');
ws.addRow(['Biblioteca do vovô — livros físicos']);
ws.getRow(1).font = { bold: true, size: 14 };
ws.addRow(['Título e subtítulo', 'Autoria', 'Dados de publicação', 'Descrição física', 'ISBN', 'Estante', 'Assunto']);
ws.getRow(2).font = { bold: true };
rows.forEach((r) => ws.addRow(r));
ws.columns.forEach((c, i) => { c.width = [42, 30, 40, 18, 22, 32, 24][i]; });
fs.mkdirSync('samples', { recursive: true });
await wb.xlsx.writeFile('samples/biblioteca-do-vovo.xlsx');
console.log(`\n${rows.length} livros em samples/biblioteca-do-vovo.xlsx`);
