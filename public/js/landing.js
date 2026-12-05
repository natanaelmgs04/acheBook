// Demonstração do topo: a busca digita sozinha e o livro certo sai da estante.
const BOOKS = [
  ['Dom Casmurro', 'Machado de Assis'], ['Vidas Secas', 'Graciliano Ramos'], ['Iracema', 'José de Alencar'],
  ['Capitães da Areia', 'Jorge Amado'], ['O Quinze', 'Rachel de Queiroz'], ['Quincas Borba', 'Machado de Assis'],
  ['Os Sertões', 'Euclides da Cunha'], ['A Hora da Estrela', 'Clarice Lispector'], ['O Cortiço', 'Aluísio Azevedo'],
  ['Grande Sertão: Veredas', 'Guimarães Rosa'],
];
const COLORS = [
  ['#FF6B4A', '#1B1F3B', '#FFC857'], ['#2EC4A0', '#1B1F3B', '#F6F1E7'], ['#FFC857', '#1B1F3B', '#FF6B4A'],
  ['#3D5A80', '#F6F1E7', '#FFC857'], ['#6B2737', '#F6F1E7', '#2EC4A0'], ['#F6F1E7', '#1B1F3B', '#FF6B4A'],
  ['#2D6A4F', '#F6F1E7', '#FFC857'], ['#8C5E2A', '#F6F1E7', '#1B1F3B'],
];
const SCRIPT = [
  { q: 'graciliano', hit: [1], found: '<b>Vidas Secas</b> está na estante da sala, prateleira 2.' },
  { q: 'o do bruxo com o cachorro', hit: [5], found: 'A IA achou <b>Quincas Borba</b>, de Machado de Assis. Arquivo PDF, abre com um clique.' },
  { q: 'sertão', hit: [6, 9], found: 'Dois livros: <b>Os Sertões</b> e <b>Grande Sertão: Veredas</b>.' },
];

const shelf = document.getElementById('demo-shelf');
const typed = document.getElementById('demo-typed');
const found = document.getElementById('demo-found');
const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

shelf.innerHTML = BOOKS.map(([t, a], i) => {
  const [c1, c2, c3] = COLORS[i % COLORS.length];
  return `<div class="demo-book" style="height:calc(var(--ch) * ${(0.86 + ((i * 37) % 15) / 100).toFixed(2)})"><div class="gen-cover" style="--c1:${c1};--c2:${c2};--c3:${c3}"><span class="a">${esc(a)}</span><span class="t">${esc(t)}</span></div></div>`;
}).join('');
const books = [...shelf.children];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

async function play() {
  if (still) {
    typed.textContent = SCRIPT[0].q;
    shelf.classList.add('searching');
    books[1].classList.add('hit');
    found.innerHTML = SCRIPT[0].found;
    return;
  }
  for (;;) {
    for (const step of SCRIPT) {
      for (let i = 1; i <= step.q.length; i++) { typed.textContent = step.q.slice(0, i); await wait(70 + Math.random() * 50); }
      await wait(350);
      shelf.classList.add('searching');
      step.hit.forEach((h) => books[h].classList.add('hit'));
      found.innerHTML = step.found;
      await wait(3200);
      shelf.classList.remove('searching');
      books.forEach((b) => b.classList.remove('hit'));
      found.textContent = '';
      for (let i = step.q.length; i >= 0; i--) { typed.textContent = step.q.slice(0, i); await wait(25); }
      await wait(500);
    }
  }
}
play();
