// Texturas desenhadas em canvas: capas, lombadas, cortes de página, madeira e parede.
// Tudo gerado aqui para não depender de imagens de capas de editoras.
import * as THREE from 'three';

const rnd = (seed) => {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let x = Math.imul(s ^ (s >>> 15), 1 | s);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
};

const canvas = (w, h) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
};

function tex(c, renderer, { srgb = true, repeat = null } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(...repeat);
  }
  return t;
}

const BOOK_FONT = '"Literata Variable", Georgia, serif';
const UI_FONT = '"Bricolage Grotesque Variable", system-ui, sans-serif';

// Quebra o título em linhas que cabem na largura
function lines(g, text, maxW) {
  const out = [];
  let cur = '';
  for (const w of text.split(' ')) {
    const tryLine = cur ? `${cur} ${w}` : w;
    if (g.measureText(tryLine).width > maxW && cur) {
      out.push(cur);
      cur = w;
    } else cur = tryLine;
  }
  out.push(cur);
  return out;
}

// Ruído de papel/tecido por cima de qualquer arte
function grain(g, w, h, amount, seed) {
  const r = rnd(seed);
  const im = g.getImageData(0, 0, w, h);
  const d = im.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (r() - 0.5) * amount;
    d[i] += n;
    d[i + 1] += n;
    d[i + 2] += n;
  }
  g.putImageData(im, 0, 0);
}

// Capa da frente: composição tipográfica com uma forma geométrica, no estilo das coleções clássicas
export function coverTexture(renderer, book) {
  const W = 640;
  const H = 940;
  const [c, g] = canvas(W, H);
  const { bg, ink, accent, title, author, year } = book;
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  const r = rnd(book.seed);
  // forma
  g.fillStyle = accent;
  const kind = book.seed % 3;
  if (kind === 0) {
    g.beginPath();
    g.arc(W * 0.68, H * 0.3, W * 0.2, 0, Math.PI * 2);
    g.fill();
  } else if (kind === 1) {
    g.fillRect(W * 0.1, H * 0.12, W * 0.8, H * 0.012);
    g.fillRect(W * 0.1, H * 0.58, W * 0.8, H * 0.006);
    g.beginPath();
    g.moveTo(W * 0.1, H * 0.5);
    g.lineTo(W * 0.5, H * 0.18);
    g.lineTo(W * 0.9, H * 0.5);
    g.closePath();
    g.globalAlpha = 0.9;
    g.fill();
    g.globalAlpha = 1;
  } else {
    for (let i = 0; i < 7; i++) {
      g.fillRect(W * 0.1, H * (0.14 + i * 0.045), W * (0.25 + r() * 0.55), H * 0.018);
    }
  }
  // título
  g.fillStyle = ink;
  g.textBaseline = 'alphabetic';
  g.font = `italic 600 ${W * 0.105}px ${BOOK_FONT}`;
  const tl = lines(g, title, W * 0.8);
  tl.forEach((ln, i) => g.fillText(ln, W * 0.1, H * 0.7 + i * W * 0.12));
  g.font = `600 ${W * 0.042}px ${UI_FONT}`;
  g.globalAlpha = 0.85;
  g.fillText(author.toUpperCase(), W * 0.1, H * 0.66 - (tl.length > 1 ? 0 : 0) - W * 0.06);
  g.font = `500 ${W * 0.034}px ${UI_FONT}`;
  g.fillText(String(year || ''), W * 0.1, H * 0.94);
  g.globalAlpha = 1;
  grain(g, W, H, 14, book.seed);
  return tex(c, renderer);
}

// Lombada: título em pé, faixas douradas, autor no pé
export function spineTexture(renderer, book) {
  const W = 128;
  const H = 768;
  const [c, g] = canvas(W, H);
  g.fillStyle = book.bg;
  g.fillRect(0, 0, W, H);
  g.fillStyle = book.accent;
  g.fillRect(0, H * 0.06, W, 6);
  g.fillRect(0, H * 0.06 + 12, W, 2);
  g.fillRect(0, H * 0.9, W, 2);
  g.fillRect(0, H * 0.9 + 8, W, 6);
  g.save();
  g.translate(W / 2, H * 0.5);
  g.rotate(Math.PI / 2);
  g.fillStyle = book.ink;
  let size = 46;
  g.font = `italic 600 ${size}px ${BOOK_FONT}`;
  while (g.measureText(book.title).width > H * 0.66 && size > 20) {
    size -= 2;
    g.font = `italic 600 ${size}px ${BOOK_FONT}`;
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(book.title, -H * 0.04, 0);
  g.restore();
  g.fillStyle = book.ink;
  g.globalAlpha = 0.8;
  g.font = `700 18px ${UI_FONT}`;
  g.textAlign = 'center';
  const sur = book.author.split(' ').at(-1).toUpperCase();
  g.fillText(sur.slice(0, 10), W / 2, H * 0.86);
  g.globalAlpha = 1;
  grain(g, W, H, 18, book.seed + 7);
  return tex(c, renderer);
}

// Corte das páginas: creme com linhas finas, um pouco mais escuro nas bordas
export function pageEdgeTexture(renderer, vertical = false) {
  const W = 512;
  const H = 64;
  const [c, g] = canvas(W, H);
  const r = rnd(99);
  g.fillStyle = '#EFE6D2';
  g.fillRect(0, 0, W, H);
  for (let y = 0; y < H; y += 1) {
    const v = 0.82 + r() * 0.2;
    g.fillStyle = `rgba(${Math.round(200 * v)},${Math.round(186 * v)},${Math.round(160 * v)},${0.35 + r() * 0.3})`;
    g.fillRect(0, y, W, 0.6);
  }
  const edge = g.createLinearGradient(0, 0, 0, H);
  edge.addColorStop(0, 'rgba(120,100,70,.25)');
  edge.addColorStop(0.15, 'rgba(120,100,70,0)');
  edge.addColorStop(0.85, 'rgba(120,100,70,0)');
  edge.addColorStop(1, 'rgba(120,100,70,.25)');
  g.fillStyle = edge;
  g.fillRect(0, 0, W, H);
  if (!vertical) return tex(c, renderer);
  // mesma arte girada: linhas em pé, para o corte da frente do livro
  const [c2, g2] = canvas(H, W);
  g2.translate(H, 0);
  g2.rotate(Math.PI / 2);
  g2.drawImage(c, 0, 0);
  return tex(c2, renderer);
}

// Bump de linhas de página (mesmo desenho, em cinza)
export function pageBumpTexture(renderer) {
  const W = 8;
  const H = 256;
  const [c, g] = canvas(W, H);
  const r = rnd(5);
  for (let y = 0; y < H; y++) {
    const v = Math.round(110 + r() * 120);
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.fillRect(0, y, W, 1);
  }
  return tex(c, renderer, { srgb: false });
}

// Trama de tecido para as capas duras sem arte
export function clothBumpTexture(renderer) {
  const S = 256;
  const [c, g] = canvas(S, S);
  const r = rnd(11);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const v = 128 + 50 * Math.sin(x * 1.6) * Math.sin(y * 1.6) + (r() - 0.5) * 60;
      g.fillStyle = `rgb(${v | 0},${v | 0},${v | 0})`;
      g.fillRect(x, y, 1, 1);
    }
  }
  return tex(c, renderer, { srgb: false, repeat: [6, 6] });
}

// Madeira escura da prateleira
export function woodTexture(renderer) {
  const W = 2048;
  const H = 256;
  const [c, g] = canvas(W, H);
  const r = rnd(3);
  g.fillStyle = '#3B2516';
  g.fillRect(0, 0, W, H);
  for (let i = 0; i < 260; i++) {
    const y = r() * H;
    const amp = 2 + r() * 10;
    const fr = 0.002 + r() * 0.006;
    const ph = r() * 10;
    g.strokeStyle = r() > 0.5 ? `rgba(20,10,4,${0.12 + r() * 0.25})` : `rgba(120,78,44,${0.08 + r() * 0.18})`;
    g.lineWidth = 0.6 + r() * 2.4;
    g.beginPath();
    for (let x = 0; x <= W; x += 16) g.lineTo(x, y + Math.sin(x * fr + ph) * amp + Math.sin(x * fr * 3.1 + ph) * amp * 0.3);
    g.stroke();
  }
  grain(g, W, H, 16, 4);
  return tex(c, renderer);
}

// Parede de reboco: só relevo, a cor vem da luz
export function wallBumpTexture(renderer) {
  const S = 512;
  const [c, g] = canvas(S, S);
  const r = rnd(21);
  g.fillStyle = '#808080';
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 9000; i++) {
    const v = 90 + r() * 80;
    g.fillStyle = `rgba(${v | 0},${v | 0},${v | 0},.35)`;
    const s = 1 + r() * 5;
    g.fillRect(r() * S, r() * S, s, s);
  }
  return tex(c, renderer, { srgb: false, repeat: [5, 3] });
}

// Folha de PDF (para os livros digitais que chegam voando)
export function sheetTexture(renderer, seed) {
  const W = 256;
  const H = 360;
  const [c, g] = canvas(W, H);
  const r = rnd(seed);
  g.fillStyle = '#FBF8F1';
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#2EC4A0';
  g.fillRect(0, 0, W, 10);
  g.fillStyle = '#1B1F3B';
  g.globalAlpha = 0.75;
  g.fillRect(24, 34, 120 + r() * 60, 12);
  g.globalAlpha = 0.28;
  for (let y = 66; y < H - 30; y += 14) g.fillRect(24, y, (W - 48) * (0.7 + r() * 0.3), 5);
  g.globalAlpha = 1;
  return tex(c, renderer);
}

// Sprite macio para a poeira na luz
export function dustTexture() {
  const [c, g] = canvas(64, 64);
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,240,215,1)');
  gr.addColorStop(0.35, 'rgba(255,230,200,.35)');
  gr.addColorStop(1, 'rgba(255,220,180,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Página impressa (miolo do livro aberto): margens, mancha de texto e número da página
export function printedPageTexture(renderer, seed, chapter = '') {
  const W = 512;
  const H = 768;
  const [c, g] = canvas(W, H);
  const r = rnd(seed);
  g.fillStyle = '#F4ECDA';
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#2A2620';
  let y = 90;
  if (chapter) {
    g.font = `italic 600 34px ${BOOK_FONT}`;
    g.textAlign = 'center';
    g.fillText(chapter, W / 2, 150);
    g.textAlign = 'left';
    y = 230;
  }
  g.globalAlpha = 0.62;
  for (; y < H - 90; y += 19) {
    let x = 62;
    const end = W - 62 - (r() < 0.12 ? r() * 200 : 0);
    while (x < end) {
      const w = 10 + r() * 46;
      g.fillRect(x, y, Math.min(w, end - x), 7);
      x += w + 7;
    }
  }
  g.globalAlpha = 0.7;
  g.font = `500 18px ${BOOK_FONT}`;
  g.textAlign = 'center';
  g.fillText(String(11 + (seed % 200)), W / 2, H - 46);
  g.globalAlpha = 1;
  grain(g, W, H, 10, seed + 3);
  return tex(c, renderer);
}
