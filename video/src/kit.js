// Ferramentas de desenho do vídeo do acheBook: curvas, tipografia, faixa de passagem e acabamento.

export const W = 1920;
export const H = 1080;
export const FPS = 30;
// Paleta "Tinta e marca-página"
export const C = {
  ink: '#1B1F3B', deep: '#12152B', night: '#0C0E1F', paper: '#F6F1E7', paper2: '#EDE5D3',
  coral: '#FF6B4A', coralInk: '#C73E1F', mint: '#2EC4A0', sun: '#FFC857', wood: '#0A0B19',
};

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const seg = (t, a, b) => clamp((t - a) / (b - a));
export const mix = (a, b, k) => a + (b - a) * k;
export const eo = (x) => 1 - (1 - x) ** 4;
export const eio = (x) => (x < 0.5 ? 8 * x ** 4 : 1 - (-2 * x + 2) ** 4 / 2);
export const back = (x) => 1 + 2.4 * (x - 1) ** 3 + 1.4 * (x - 1) ** 2;
export const hash = (x) => {
  const s = Math.sin(x * 127.1) * 43758.5453;
  return s - Math.floor(s);
};

// family: 'ui' (Bricolage) ou 'book' (Literata); italic só existe na Literata
export function font(ctx, size, weight = 700, family = 'ui', italic = false, tracking = 0) {
  const fam = family === 'book' ? '"Literata"' : '"Bricolage"';
  ctx.font = `${italic ? 'italic ' : ''}${weight} ${size}px ${fam}`;
  ctx.letterSpacing = `${tracking * size}px`;
  ctx.textBaseline = 'alphabetic';
}

export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

// Imagem dentro de um retângulo arredondado, cobrindo (como object-fit: cover)
export function imageIn(ctx, img, x, y, w, h, r = 0, fx = 0.5, fy = 0.5) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  const s = Math.max(w / iw, h / ih);
  ctx.save();
  roundRect(ctx, x, y, w, h, r);
  ctx.clip();
  ctx.drawImage(img, x + (w - iw * s) * fx, y + (h - ih * s) * fy, iw * s, ih * s);
  ctx.restore();
}

// Uma tela do app, com zoom e ponto de foco (fx, fy em 0..1 da imagem) no centro do quadro
export function screen(ctx, img, zoom = 1, fx = 0.5, fy = 0.5, alpha = 1) {
  const iw = img.naturalWidth;
  const ih = img.naturalHeight;
  const s = Math.max(W / iw, H / ih) * zoom;
  let x = W / 2 - fx * iw * s;
  let y = H / 2 - fy * ih * s;
  x = Math.min(0, Math.max(W - iw * s, x));
  y = Math.min(0, Math.max(H - ih * s, y));
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.drawImage(img, x, y, iw * s, ih * s);
  ctx.restore();
}

// Palavras que entram uma a uma, no tempo da locução. lines: [[{w, t}]], já quebradas em linhas.
export function words(ctx, lines, t, x, y, size, opts = {}) {
  const { color = C.paper, weight = 600, family = 'book', italic = false, align = 'left', lead = 1.18, out = 0, accent = {}, shadow = null } = opts;
  ctx.save();
  font(ctx, size, weight, family, italic, -0.015);
  const space = ctx.measureText(' ').width;
  lines.forEach((ln, i) => {
    const widths = ln.map((w) => ctx.measureText(w.w).width);
    const total = widths.reduce((a, b) => a + b, 0) + space * (ln.length - 1);
    let cx = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x;
    ln.forEach((w, k) => {
      const p = eo(seg(t, w.t - 0.06, w.t + 0.3));
      if (p > 0) {
        ctx.globalAlpha = p * (1 - eio(out));
        ctx.fillStyle = accent[w.w] || color;
        if (shadow) {
          ctx.shadowColor = shadow;
          ctx.shadowBlur = size * 0.5;
          ctx.shadowOffsetY = size * 0.06;
        }
        ctx.fillText(w.w, cx, y + i * size * lead + (1 - p) * size * 0.4 - eio(out) * size * 0.3);
      }
      cx += widths[k] + space;
    });
  });
  ctx.restore();
}

// Quebra as palavras de uma fala em linhas que cabem em maxW
export function wrap(ctx, ws, size, maxW, opts = {}) {
  const { weight = 600, family = 'book', italic = false } = opts;
  ctx.save();
  font(ctx, size, weight, family, italic, -0.015);
  const space = ctx.measureText(' ').width;
  const lines = [[]];
  let width = 0;
  for (const w of ws) {
    const ww = ctx.measureText(w.w).width;
    if (lines.at(-1).length && width + space + ww > maxW) {
      lines.push([]);
      width = 0;
    }
    width += (lines.at(-1).length ? space : 0) + ww;
    lines.at(-1).push(w);
  }
  ctx.restore();
  return lines;
}

// Faixa diagonal de passagem entre cenas: entra pela esquerda, cobre o quadro em 0.5, sai pela direita
export function band(ctx, p) {
  if (p <= 0 || p >= 1) return;
  const e = eio(p);
  const skew = 260;
  const span = W + skew * 2 + 700;
  const x = -span - 100 + e * (span + W + 500);
  const shape = (x0, x1, color) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x0 + skew, -20);
    ctx.lineTo(x1 + skew, -20);
    ctx.lineTo(x1 - skew, H + 20);
    ctx.lineTo(x0 - skew, H + 20);
    ctx.closePath();
    ctx.fill();
  };
  shape(x - 70, x + span + 70, C.sun);
  shape(x - 36, x + span + 36, C.coral);
  shape(x, x + span, C.ink);
}

// O marca-página coral do logo
export function bookmark(ctx, x, y, w, h, color = C.coral) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x + w / 2, y + h * 0.8);
  ctx.lineTo(x, y + h);
  ctx.closePath();
  ctx.fill();
}

// Logo: "ache" em Bricolage, "Book" em Literata itálica, marca-página coral sobre o "k"
export function logo(ctx, cx, baseline, size, p = 1, color = C.paper) {
  ctx.save();
  font(ctx, size, 750, 'ui', false, -0.04);
  const a = ctx.measureText('ache').width;
  font(ctx, size, 500, 'book', true, -0.02);
  const b = ctx.measureText('Book').width;
  const x = cx - (a + b) / 2;
  ctx.fillStyle = color;
  ctx.globalAlpha = clamp(p * 2);
  font(ctx, size, 750, 'ui', false, -0.04);
  ctx.fillText('ache', x, baseline);
  font(ctx, size, 500, 'book', true, -0.02);
  ctx.fillText('Book', x + a, baseline);
  ctx.globalAlpha = 1;
  const drop = back(seg(p, 0.35, 1));
  if (drop > 0) {
    const bw = size * 0.13;
    const bh = size * 0.42 * drop;
    bookmark(ctx, x + a + b - bw * 0.2, baseline - size * 0.98, bw, bh);
  }
  ctx.restore();
  return { x, w: a + b };
}

// Acabamento: vinheta e grão de papel
const grainTiles = [];
export function buildFinish() {
  for (let k = 0; k < 6; k++) {
    const c = document.createElement('canvas');
    c.width = c.height = 512;
    const g = c.getContext('2d');
    const im = g.createImageData(512, 512);
    for (let i = 0; i < im.data.length; i += 4) {
      const v = (Math.random() * 255) | 0;
      im.data[i] = im.data[i + 1] = im.data[i + 2] = v;
      im.data[i + 3] = 255;
    }
    g.putImageData(im, 0, 0);
    grainTiles.push(c);
  }
}

export function finish(ctx, frame, dark = 0.5) {
  ctx.save();
  if (dark > 0) {
    const v = ctx.createRadialGradient(W / 2, H * 0.5, H * 0.42, W / 2, H * 0.5, W * 0.72);
    v.addColorStop(0, 'rgba(12,14,31,0)');
    v.addColorStop(1, `rgba(12,14,31,${0.55 * dark})`);
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, W, H);
  }
  ctx.globalCompositeOperation = 'overlay';
  ctx.globalAlpha = 0.05;
  const tile = grainTiles[frame % grainTiles.length];
  const ox = (frame * 137) % 512;
  const oy = (frame * 311) % 512;
  for (let y = -oy; y < H; y += 512) for (let x = -ox; x < W; x += 512) ctx.drawImage(tile, x, y);
  ctx.restore();
}

// Escurecimento inferior para a legenda ficar legível sobre as telas
export function scrim(ctx, alpha = 1, top = 0.55) {
  const g = ctx.createLinearGradient(0, H * top, 0, H);
  g.addColorStop(0, 'rgba(12,14,31,0)');
  g.addColorStop(1, `rgba(12,14,31,${0.92 * alpha})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, H * top, W, H * (1 - top));
}
