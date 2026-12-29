// Regras da busca que valem no computador e no tablet (que procura sozinho, sem o computador ligado).
const STOP = new Set(['o', 'a', 'os', 'as', 'um', 'uma', 'de', 'do', 'da', 'dos', 'das', 'e', 'em', 'no', 'na']);

// As palavras que contam numa busca, cada uma já reduzida ao começo que precisa bater.
export function searchWords(q) {
  const words = String(q || '')
    .normalize('NFKC')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 0)
    .slice(0, 12);
  // "o peregrino" acha também "Peregrino Russo": artigos e preposições soltos não precisam bater
  const strong = words.filter((w) => !STOP.has(w.toLowerCase()));
  return (strong.length ? strong : words).map(stem);
}

// Singular e plural em -ão/-ões/-ães/-ãos viram o mesmo prefixo: "sertão" acha "Os Sertões".
function stem(w) {
  const m = w.match(/^(.{3,})(ão|ões|ães|ãos|ao|oes|aes|aos)$/iu);
  return m ? m[1] : w;
}

// Busca por campo: cada campo procura nas colunas que fazem sentido para ele.
export const SEARCH_FIELDS = {
  titulo: ['title', 'subtitle'],
  autor: ['authors', 'contributors'],
  assunto: ['subjects', 'description'],
  editora: ['publisher', 'place'],
  isbn: ['isbn'],
};

// Para comparar "é exatamente esse?": sem acento, sem pontuação, minúsculo.
export function plain(s) {
  return String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

// Diz se o livro é exatamente o que a pessoa procurou. Só título e ISBN apontam um livro;
// autor, assunto e editora são buscas que juntam vários livros e nunca são "exatas".
export function isExact(book, field, q) {
  const want = plain(q);
  if (!want) return false;
  if (field === 'isbn') {
    const d = String(q).replace(/\D/g, '');
    return d.length >= 10 && String(book.isbn || '').replace(/\D/g, '') === d;
  }
  if (field === 'titulo' || field === '') {
    const t = plain(book.title);
    return t === want || plain(`${book.title} ${book.subtitle || ''}`) === want || t === want.replace(/^(o|a|os|as) /, '') || want === t.replace(/^(o|a|os|as) /, '');
  }
  return false;
}

// Peso de cada coluna na ordem dos resultados (os mesmos do bm25 no computador)
const WEIGHTS = { title: 10, subtitle: 6, authors: 8, contributors: 3, publisher: 3, place: 1, subjects: 4, description: 2, notes: 1, isbn: 5, year: 2 };
const byText = (f) => (a, b) => (a[f] ? 1 : 0) - (b[f] ? 1 : 0) || plain(a[f]).localeCompare(plain(b[f]), 'pt');
const SORTS = {
  recentes: (a, b) => String(b.created_at).localeCompare(String(a.created_at)) || b.id - a.id,
  titulo: byText('title'),
  autor: (a, b) => byText('authors')(a, b) || byText('title')(a, b),
  ano: (a, b) => (b.year ?? -Infinity) - (a.year ?? -Infinity) || byText('title')(a, b),
};

// A mesma busca do computador, feita sobre uma lista na memória.
export function searchList(books, { q = '', field = '', kind = '', sort = 'relevancia', limit = 60, offset = 0, favorite = false } = {}) {
  if (!SEARCH_FIELDS[field]) field = '';
  const cols = field ? SEARCH_FIELDS[field] : Object.keys(WEIGHTS);
  const words = field === 'isbn' ? [] : searchWords(q).map(plain).filter(Boolean);
  const digits = field === 'isbn' ? String(q).replace(/[^0-9xX]/g, '').toLowerCase() : '';
  const score = new Map();
  const found = books.filter((b) => {
    if (kind && b.kind !== kind) return false;
    if (favorite && !b.favorite) return false;
    if (digits && !String(b.isbn || '').replace(/[- ]/g, '').toLowerCase().includes(digits)) return false;
    if (!words.length) return true;
    const texts = cols.map((c) => [WEIGHTS[c] || 1, plain(b[c]).split(' ')]);
    let total = 0;
    for (const w of words) {
      let best = 0;
      for (const [weight, tokens] of texts) if (tokens.some((t) => t.startsWith(w))) best += weight;
      if (!best) return false;
      total += best;
    }
    score.set(b.id, total);
    return true;
  });
  const order = SORTS[sort] || (words.length ? (a, b) => score.get(b.id) - score.get(a.id) || byText('title')(a, b) : SORTS.recentes);
  found.sort(order);
  const items = found.slice(offset, offset + limit);
  if (!String(q).trim()) return { total: found.length, items };
  const exact = items.filter((b) => isExact(b, field, q)).map((b) => b.id);
  if (exact.length && !SORTS[sort]) items.sort((a, b) => exact.includes(b.id) - exact.includes(a.id));
  return { total: found.length, items, field, exact };
}
