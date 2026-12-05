// ISBN: limpar, validar (dígito verificador) e converter ISBN-10 em ISBN-13.

export function digitsOnly(raw) {
  return String(raw ?? '').toUpperCase().replace(/[^0-9X]/g, '');
}

export function isValidIsbn10(s) {
  if (!/^\d{9}[\dX]$/.test(s)) return false;
  let sum = 0;
  for (let i = 0; i < 10; i++) sum += (s[i] === 'X' ? 10 : +s[i]) * (10 - i);
  return sum % 11 === 0;
}

export function isValidIsbn13(s) {
  if (!/^\d{13}$/.test(s)) return false;
  let sum = 0;
  for (let i = 0; i < 13; i++) sum += +s[i] * (i % 2 ? 3 : 1);
  return sum % 10 === 0;
}

export function isbn10to13(s) {
  const base = '978' + s.slice(0, 9);
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += +base[i] * (i % 2 ? 3 : 1);
  return base + ((10 - (sum % 10)) % 10);
}

// Devolve o ISBN-13 normalizado, ou null se não for um ISBN válido.
export function normalizeIsbn(raw) {
  // Planilhas às vezes guardam o ISBN como número em notação científica ou com ".0" no fim
  let s = String(raw ?? '').trim();
  if (/^\d+\.0+$/.test(s)) s = s.replace(/\.0+$/, '');
  s = digitsOnly(s);
  if (s.length === 10 && isValidIsbn10(s)) return isbn10to13(s);
  if (s.length === 13 && isValidIsbn13(s)) return s;
  return null;
}

export function formatIsbn(isbn13) {
  if (!isbn13 || isbn13.length !== 13) return isbn13 || '';
  return `${isbn13.slice(0, 3)}-${isbn13.slice(3, 5)}-${isbn13.slice(5, 9)}-${isbn13.slice(9, 12)}-${isbn13.slice(12)}`;
}
