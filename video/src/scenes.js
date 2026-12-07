// As cenas do vídeo do acheBook. Cada quadro é função do tempo t (segundos).
// Locução em src/timeline.json; as palavras entram no tempo da voz.
import { W, H, C, clamp, seg, mix, eo, eio, back, hash, font, roundRect, imageIn, screen, words, wrap, band, bookmark, logo, finish } from './kit.js';

export function createScenes({ images, covers, timeline }) {
  // ---------- falas: palavras com a grafia da tela (acheBook, pontuação) ----------
  const LINES = {};
  for (const line of timeline.lines) {
    const ws = [];
    for (let i = 0; i < line.words.length; i++) {
      const w = line.words[i];
      if (w.w === 'átche' && line.words[i + 1]?.w === 'Búk') {
        ws.push({ w: 'acheBook', t: w.t, e: line.words[i + 1].e });
        i++;
      } else ws.push({ ...w });
    }
    const tokens = line.text.split(/\s+/);
    if (tokens.length === ws.length) ws.forEach((w, i) => { w.w = tokens[i]; });
    LINES[line.id] = { ...line, ws, end: line.start + line.dur };
  }
  const at = (id, word) => LINES[id].ws.find((w) => w.w.replace(/[.,?!]/g, '') === word).t;

  // ---------- cores tiradas das próprias telas, para os remendos se confundirem com o fundo ----------
  const probe = document.createElement('canvas');
  probe.width = probe.height = 1;
  const pctx = probe.getContext('2d', { willReadFrequently: true });
  const sample = (img, x, y) => {
    pctx.clearRect(0, 0, 1, 1);
    pctx.drawImage(img, x, y, 1, 1, 0, 0, 1, 1);
    const [r, g, b] = pctx.getImageData(0, 0, 1, 1).data;
    return `rgb(${r},${g},${b})`;
  };
  const APP_BG = sample(images.app, 40, 600);
  const FIELD = sample(images.app, 960, 282);
  const ROW = sample(images.import, 1500, 545);
  const PATHBOX = sample(images.pdf, 1395, 525);

  // Uma tela do app com câmera; devolve a conversão de coordenadas da imagem para o quadro
  const shot = (ctx, img, zoom, fx, fy, alpha = 1) => {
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
    return { s, map: (px, py) => [x + px * s, y + py * s] };
  };

  // ---------- livros ----------
  const book = (ctx, img, x, bottom, w, h, o = {}) => {
    const { rot = 0, alpha = 1, glow = 0 } = o;
    if (alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x + w / 2, bottom);
    ctx.rotate(rot);
    if (glow > 0) {
      ctx.shadowColor = `rgba(255,107,74,${0.75 * glow})`;
      ctx.shadowBlur = 70 * glow;
    } else {
      ctx.shadowColor = 'rgba(0,0,0,.55)';
      ctx.shadowBlur = 26;
      ctx.shadowOffsetY = 12;
    }
    ctx.fillStyle = C.ink;
    roundRect(ctx, -w / 2, -h, w, h, [3, 6, 6, 3]);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    if (img) imageIn(ctx, img, -w / 2, -h, w, h, [3, 6, 6, 3]);
    // lombada e brilho
    const g = ctx.createLinearGradient(-w / 2, 0, -w / 2 + w * 0.14, 0);
    g.addColorStop(0, 'rgba(0,0,0,.42)');
    g.addColorStop(0.55, 'rgba(255,255,255,.10)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(-w / 2, -h, w * 0.14, h);
    ctx.restore();
  };

  const plank = (ctx, x0, x1, y) => {
    ctx.save();
    const sh = ctx.createLinearGradient(0, y, 0, y + 70);
    sh.addColorStop(0, 'rgba(0,0,0,.45)');
    sh.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = sh;
    ctx.fillRect(x0, y + 22, x1 - x0, 70);
    ctx.fillStyle = C.wood;
    roundRect(ctx, x0, y, x1 - x0, 24, 4);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.07)';
    ctx.fillRect(x0 + 4, y, x1 - x0 - 8, 3);
    ctx.restore();
  };

  // As três estantes do começo (coordenadas do "mundo"; a câmera recua por cima delas)
  const heights = (i) => 0.9 + hash(i * 3.7) * 0.14;
  const SHELF1 = [1, 2, 3, 4, 5, 6, 7, 8, 12, 10, 11].map((id, i) => ({ id, i }));
  const SHELF2 = [14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24].map((id, i) => ({ id, i }));
  const BW = 140;
  const BH = 216;
  const GAP = 16;
  const X0 = (W - (11 * BW + 10 * GAP)) / 2;
  const Y1 = 800;
  const Y2 = 1210;

  const drawShelf = (ctx, list, y, t, start, stagger, opts = {}) => {
    plank(ctx, X0 - 40, W - X0 + 40, y);
    for (const b of list) {
      const t0 = start + b.i * stagger;
      const p = seg(t, t0, t0 + 0.55);
      if (p <= 0) continue;
      const h = BH * heights(b.id);
      const drop = (1 - back(p)) * (opts.rise ? 520 : -620);
      const o = opts.each ? opts.each(b) : {};
      book(ctx, covers[b.id], X0 + b.i * (BW + GAP), y + drop + (o.lift || 0), BW, h, { rot: (1 - eo(p)) * (hash(b.id) - 0.5) * 0.5 + (o.rot || 0), alpha: o.alpha ?? 1, glow: o.glow || 0 });
    }
  };

  const bg = (ctx, color = C.deep) => {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, W, H);
  };
  const glowBg = (ctx, x, y, r, color, a) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color.replace('1)', `${a})`));
    g.addColorStop(1, color.replace('1)', '0)'));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  };

  // Texto grande de uma fala no topo do quadro
  const headline = (ctx, id, t, y, size, opts = {}) => {
    const L = LINES[id];
    const lines = wrap(ctx, L.ws, size, opts.maxW || 1640, { weight: 500, family: 'book', italic: true });
    const out = opts.outAt ? seg(t, opts.outAt, opts.outAt + 0.45) : 0;
    words(ctx, lines, t, W / 2, y, size, { weight: 500, family: 'book', italic: true, align: 'center', out, shadow: 'rgba(0,0,0,.5)', ...opts });
  };

  // Legenda numa pílula escura no pé do quadro, para as cenas com telas do app
  const caption = (ctx, id, t) => {
    const L = LINES[id];
    const a = clamp(seg(t, L.ws[0].t - 0.3, L.ws[0].t)) * (1 - seg(t, L.end + 0.35, L.end + 0.75));
    if (a <= 0) return;
    const size = 50;
    const lines = wrap(ctx, L.ws, size, 1500, { weight: 600, family: 'book' });
    ctx.save();
    font(ctx, size, 600, 'book', false, -0.015);
    const space = ctx.measureText(' ').width;
    const widest = Math.max(...lines.map((ln) => ln.reduce((s, w) => s + ctx.measureText(w.w).width, 0) + space * (ln.length - 1)));
    const ph = lines.length * size * 1.22 + 46;
    const pw = widest + 90;
    ctx.globalAlpha = a;
    ctx.fillStyle = 'rgba(12,14,31,.86)';
    ctx.shadowColor = 'rgba(0,0,0,.5)';
    ctx.shadowBlur = 40;
    roundRect(ctx, W / 2 - pw / 2, H - 70 - ph, pw, ph, 30);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    bookmark(ctx, W / 2 - pw / 2 + 34, H - 70 - ph, 18, 38);
    ctx.restore();
    ctx.save();
    ctx.globalAlpha = a;
    words(ctx, lines, t, W / 2, H - 70 - ph + 23 + size * 0.95, size, { weight: 600, family: 'book', align: 'center', color: C.paper });
    ctx.restore();
  };

  const cursor = (ctx, x, y, press = 0) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1.5 - press * 0.15, 1.5 - press * 0.15);
    ctx.shadowColor = 'rgba(0,0,0,.5)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 3;
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#111';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, 26);
    ctx.lineTo(7, 20);
    ctx.lineTo(12, 31);
    ctx.lineTo(16.5, 29);
    ctx.lineTo(11.5, 18.5);
    ctx.lineTo(20, 18.5);
    ctx.closePath();
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.stroke();
    ctx.restore();
  };

  const ring = (ctx, x, y, w, h, r, p, color = C.coral) => {
    if (p <= 0 || p >= 1) return;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.globalAlpha = 1 - p;
    ctx.lineWidth = 6;
    const g = eo(p) * 26;
    roundRect(ctx, x - g, y - g, w + g * 2, h + g * 2, r + g);
    ctx.stroke();
    ctx.restore();
  };

  // ======================= cenas =======================
  const T = {
    spread: 3.9, lost: 8.3, bandA: 11.75, brand: 12.35, import: 15.9, search: 21.25, ai: 26.25, digital: 32.2, end: 35.45,
  };
  const cues = [];
  const cue = (type, t, o = {}) => cues.push({ type, t, ...o });

  // 1 e 2. Estantes, mais estantes e a pasta do computador
  SHELF1.forEach((b) => cue('tok', 0.15 + b.i * 0.11 + 0.32, { gain: 0.5 + hash(b.id) * 0.3, pitch: 0.9 + hash(b.id * 2) * 0.3 }));
  SHELF2.forEach((b) => cue('tok', 4.55 + b.i * 0.06 + 0.32, { gain: 0.32, pitch: 0.8 + hash(b.id * 2) * 0.3 }));
  const FILES = [
    ['Machado de Assis - Quincas Borba (1891).pdf', 'PDF'], ['José de Alencar - Iracema (1865).pdf', 'PDF'],
    ['Aluísio Azevedo - O Cortiço (1890).pdf', 'PDF'], ['Lima Barreto - Policarpo Quaresma.pdf', 'PDF'],
    ['Eça de Queirós - Os Maias (1888).pdf', 'PDF'], ['Camões - Os Lusíadas.pdf', 'PDF'], ['Olavo Bilac - Via Láctea.txt', 'TXT'],
  ];
  const tPasta = at('spread', 'pasta');
  cue('whoosh', tPasta - 0.35, { dur: 0.7, gain: 0.35 });
  FILES.forEach((f, i) => cue('tick', tPasta + 0.25 + i * 0.12, { gain: 0.25 }));

  const shelves = (ctx, t) => {
    bg(ctx);
    glowBg(ctx, W / 2, 420, 1100, 'rgba(46,52,110,1)', 0.55);
    // câmera: aproxima devagar, depois recua para mostrar a segunda estante
    const k = eio(seg(t, T.spread + 0.35, T.spread + 1.6));
    const z = mix(1, 1.05, seg(t, 0, T.spread)) * mix(1, 0.8, k);
    ctx.save();
    ctx.translate(W / 2, mix(640, 600, k));
    ctx.scale(z, z);
    ctx.translate(-W / 2, -mix(640, 900, k));
    const dim = seg(t, tPasta - 0.2, tPasta + 0.5) * 0.55;
    drawShelf(ctx, SHELF1, Y1, t, 0.15, 0.11);
    drawShelf(ctx, SHELF2, Y2, t, 4.55, 0.06, { rise: true });
    ctx.restore();
    if (dim > 0) {
      ctx.fillStyle = `rgba(12,14,31,${dim})`;
      ctx.fillRect(0, 0, W, H);
    }
    // a pasta esquecida no computador
    const wp = eo(seg(t, tPasta - 0.3, tPasta + 0.45));
    if (wp > 0) {
      ctx.save();
      const wx = mix(W + 80, 1010, wp);
      const wy = 330;
      ctx.translate(wx, wy);
      ctx.rotate(mix(0.12, -0.025, wp));
      ctx.shadowColor = 'rgba(0,0,0,.6)';
      ctx.shadowBlur = 60;
      ctx.shadowOffsetY = 24;
      ctx.fillStyle = C.paper;
      roundRect(ctx, 0, 0, 840, 600, 26);
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.fillStyle = C.ink;
      roundRect(ctx, 0, 0, 840, 78, [26, 26, 0, 0]);
      ctx.fill();
      // pasta
      ctx.fillStyle = C.sun;
      roundRect(ctx, 34, 22, 44, 34, 5);
      ctx.fill();
      roundRect(ctx, 34, 16, 20, 10, 3);
      ctx.fill();
      ctx.fillStyle = C.paper;
      font(ctx, 32, 650, 'ui');
      ctx.fillText('Livros digitais', 96, 50);
      ctx.fillStyle = 'rgba(246,241,231,.5)';
      font(ctx, 24, 500, 'ui');
      ctx.fillText('esquecida desde 2019', 560, 49);
      FILES.forEach(([name, ext], i) => {
        const rp = eo(seg(t, tPasta + 0.25 + i * 0.12, tPasta + 0.6 + i * 0.12));
        if (rp <= 0) return;
        const y = 108 + i * 68;
        ctx.globalAlpha = rp;
        ctx.fillStyle = ext === 'PDF' ? C.mint : C.sun;
        roundRect(ctx, 34 + (1 - rp) * 30, y, 40, 50, 6);
        ctx.fill();
        ctx.fillStyle = C.ink;
        font(ctx, 13, 800, 'ui');
        ctx.fillText(ext, 40 + (1 - rp) * 30, y + 33);
        font(ctx, 29, 500, 'ui');
        ctx.fillStyle = C.ink;
        ctx.fillText(name, 96 + (1 - rp) * 30, y + 35);
        ctx.fillStyle = 'rgba(27,31,59,.1)';
        ctx.fillRect(34, y + 60, 772, 2);
        ctx.globalAlpha = 1;
      });
      ctx.restore();
    }
    headline(ctx, 'open', t, 200, 92, { outAt: T.spread - 0.2 });
    headline(ctx, 'spread', t, 150, 76, { maxW: 1500 });
  };

  // 3. O livro some
  const LOST = 5; // Gabriela, Cravo e Canela
  const tPrecisa = at('lost', 'precisa');
  const tSome = at('lost', 'some');
  cue('swell', tPrecisa - 0.1, { dur: 1.4, gain: 0.25 });
  cue('poof', tSome - 0.05, { gain: 0.55 });
  const lost = (ctx, t) => {
    bg(ctx, C.night);
    const z = 1.45;
    const pan = mix(-170, 170, eio(seg(t, T.lost, tSome + 0.4)));
    const focusX = X0 + LOST * (BW + GAP) + BW / 2;
    ctx.save();
    ctx.translate(W / 2, 700);
    ctx.scale(z, z);
    ctx.translate(-focusX + pan * 0.4, -Y1 + 60);
    const lift = eo(seg(t, tPrecisa, tPrecisa + 0.6));
    const gone = seg(t, tSome - 0.05, tSome + 0.5);
    drawShelf(ctx, SHELF1, Y1, t + 100, 0, 0, {
      each: (b) => (b.i === LOST ? { lift: -lift * 26 - gone * 60, glow: lift * (1 - gone), alpha: 1 - eo(gone) } : { alpha: 1 - lift * 0.6 }),
    });
    // o vão que ficou na prateleira
    if (gone > 0.2) {
      const h = BH * heights(SHELF1[LOST].id);
      const x = X0 + LOST * (BW + GAP);
      ctx.save();
      ctx.globalAlpha = seg(gone, 0.2, 0.8) * (0.75 + 0.25 * Math.sin(t * 6));
      ctx.setLineDash([12, 10]);
      ctx.lineWidth = 4;
      ctx.strokeStyle = C.coral;
      roundRect(ctx, x + 4, Y1 - h, BW - 8, h - 4, 6);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = C.coral;
      font(ctx, 110, 600, 'book', true);
      ctx.textAlign = 'center';
      ctx.fillText('?', x + BW / 2, Y1 - h / 2 + 38);
      ctx.restore();
    }
    ctx.restore();
    const v = ctx.createRadialGradient(W / 2, 640, 200, W / 2, 640, 1100);
    v.addColorStop(0, 'rgba(12,14,31,0)');
    v.addColorStop(1, 'rgba(12,14,31,.85)');
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, W, H);
    headline(ctx, 'lost', t, 170, 80, { maxW: 1500, accent: { 'some.': C.coral } });
  };

  // 4. A marca: os livros espalhados se juntam numa fileira só
  const ROWIDS = [4, 34, 8, 16, 32, 21, 1, 27, 15, 10, 26, 5];
  const RW = 118;
  const RH = 177;
  const RX = (W - (12 * RW + 11 * 16)) / 2;
  const tJunta = at('brand', 'junta');
  cue('whoosh', T.bandA, { dur: 1.1, gain: 0.55 });
  cue('chime', at('brand', 'acheBook') + 0.05, { gain: 0.5 });
  ROWIDS.forEach((id, i) => cue('pop', tJunta + 0.1 + i * 0.07 + 0.42, { gain: 0.22, pitch: 1 + i * 0.04 }));
  const brand = (ctx, t) => {
    bg(ctx, C.paper);
    const lp = seg(t, at('brand', 'acheBook') - 0.1, at('brand', 'acheBook') + 0.9);
    ROWIDS.forEach((id, i) => {
      const r = (k) => hash(i * 9.1 + k);
      const ang = r(1) * Math.PI * 2;
      const sx = W / 2 + Math.cos(ang) * (900 + r(2) * 200);
      const sy = 540 + Math.sin(ang) * (520 + r(3) * 120);
      const drift = (t - T.brand) * 30;
      const p = eio(seg(t, tJunta + 0.1 + i * 0.07, tJunta + 0.6 + i * 0.07));
      const x = mix(sx - Math.cos(ang) * drift, RX + i * (RW + 16), p);
      const y = mix(sy - Math.sin(ang) * drift + RH / 2, 975, p);
      const rot = mix((r(4) - 0.5) * 1.2, 0, p);
      book(ctx, covers[id], x, y, RW, RH, { rot });
    });
    plank(ctx, RX - 40, W - RX + 40, 975);
    if (lp > 0) {
      ctx.save();
      ctx.translate(W / 2, 470);
      const s = mix(0.9, 1, eo(lp));
      ctx.scale(s, s);
      logo(ctx, 0, 0, 250, lp, C.ink);
      ctx.restore();
    }
    const L = LINES.brand;
    const rest = [L.ws.slice(2)];
    words(ctx, rest, t, W / 2, 615, 66, { weight: 500, family: 'book', italic: true, align: 'center', color: '#4A4E70' });
  };

  // 5. Importar: planilha, pasta e as capas chegando
  const tTraga = at('import', 'Traga');
  const tPasta2 = at('import', 'pasta');
  const tCapas = at('import', 'capas');
  const SWAP = tCapas - 0.55;
  const SLOTS = [];
  [271, 512, 753, 994, 1235, 1476].forEach((x) => { SLOTS.push([x, 548, 173, 258]); SLOTS.push([x, 954, 173, 258]); });
  SLOTS.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  const slotT = (i) => tCapas - 0.1 + i * 0.09;
  cue('whoosh', tTraga - 0.1, { dur: 0.6, gain: 0.3 });
  cue('pop', tTraga + 0.62, { gain: 0.4, pitch: 0.8 });
  cue('tick', tPasta2 + 0.35, { gain: 0.35 });
  SLOTS.forEach((s, i) => cue('pop', slotT(i) + 0.15, { gain: 0.2, pitch: 1.1 + (i % 6) * 0.06 }));
  const PLACES = ['Meus documentos', 'Downloads', 'OneDrive', 'Livros digitais', 'Disco local (C:)'];
  const importScene = (ctx, t) => {
    bg(ctx, APP_BG);
    const toApp = seg(t, SWAP, SWAP + 0.45);
    if (toApp < 1) {
      const k = eio(seg(t, tPasta2 - 0.4, tPasta2 + 0.5));
      const v = shot(ctx, images.import, mix(1.32, 1.3, k), mix(0.31, 0.69, k), mix(0.46, 0.6, k), 1);
      // caminhos da pasta sem o nome de usuário
      PLACES.forEach((name, i) => {
        const [x, y] = v.map(1050, 526 + i * 55);
        ctx.fillStyle = ROW;
        ctx.fillRect(x, y, 470 * v.s, 34 * v.s);
        ctx.fillStyle = '#F6F1E7';
        font(ctx, 19 * v.s, 500, 'ui');
        ctx.fillText(name, x + 4 * v.s, y + 24 * v.s);
      });
      // a planilha voando até a área de soltar
      const fp = seg(t, tTraga + 0.05, tTraga + 0.65);
      if (fp > 0) {
        const [dx, dy] = v.map(605, 572);
        const x = mix(-200, dx, eo(fp));
        const y = mix(H + 100, dy, eo(fp)) - Math.sin(fp * Math.PI) * 160;
        const land = seg(t, tTraga + 0.62, tTraga + 1.1);
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(mix(-0.5, 0, eo(fp)));
        ctx.scale(1 + Math.sin(land * Math.PI) * 0.08, 1 + Math.sin(land * Math.PI) * 0.08);
        ctx.shadowColor = 'rgba(0,0,0,.5)';
        ctx.shadowBlur = 30;
        ctx.fillStyle = C.paper;
        roundRect(ctx, -250, -46, 500, 92, 18);
        ctx.fill();
        ctx.shadowColor = 'transparent';
        ctx.fillStyle = C.mint;
        roundRect(ctx, -232, -30, 60, 60, 10);
        ctx.fill();
        ctx.fillStyle = C.ink;
        font(ctx, 20, 800, 'ui');
        ctx.fillText('XLSX', -228, 8);
        font(ctx, 30, 650, 'ui');
        ctx.fillText('biblioteca-do-vovo.xlsx', -156, 10);
        ctx.restore();
        if (land > 0) {
          ctx.save();
          ctx.globalAlpha = eo(land);
          ctx.fillStyle = C.coral;
          roundRect(ctx, dx - 190, dy + 70, 380, 64, 32);
          ctx.fill();
          ctx.fillStyle = C.paper;
          font(ctx, 30, 700, 'ui');
          ctx.textAlign = 'center';
          ctx.fillText('24 livros encontrados', dx, dy + 112);
          ctx.restore();
        }
      }
      // a pasta escolhida
      const pk = seg(t, tPasta2 + 0.3, tPasta2 + 0.8);
      if (pk > 0) {
        const [x, y] = v.map(1008, 690);
        ctx.save();
        ctx.globalAlpha = eo(pk) * 0.9;
        ctx.strokeStyle = C.mint;
        ctx.lineWidth = 5;
        roundRect(ctx, x, y, 615 * v.s, 50 * v.s, 8);
        ctx.stroke();
        ctx.restore();
        const [bx, by] = v.map(1030, 805);
        ctx.save();
        ctx.globalAlpha = eo(seg(t, tPasta2 + 0.6, tPasta2 + 1.0));
        ctx.fillStyle = C.mint;
        roundRect(ctx, bx, by, 340, 60, 30);
        ctx.fill();
        ctx.fillStyle = C.ink;
        font(ctx, 28, 700, 'ui');
        ctx.fillText('11 livros digitais', bx + 30, by + 40);
        ctx.restore();
      }
    }
    if (toApp > 0) {
      const v = shot(ctx, images.app, mix(1.1, 1.18, seg(t, SWAP, T.search)), 0.5, 0.66, eo(toApp));
      SLOTS.forEach(([x, y, w, h], i) => {
        const p = seg(t, slotT(i), slotT(i) + 0.35);
        if (p >= 1) return;
        const [sx, sy] = v.map(x, y);
        ctx.save();
        ctx.globalAlpha = eo(toApp) * (1 - eo(p));
        ctx.fillStyle = '#262B52';
        roundRect(ctx, sx - 2, sy - 2, w * v.s + 4, h * v.s + 4, 6);
        ctx.fill();
        ctx.fillStyle = 'rgba(246,241,231,.08)';
        const shimmer = ((t * 1.4 + i * 0.13) % 1) * (h * v.s + 200) - 100;
        ctx.fillRect(sx, sy + shimmer, w * v.s, 60);
        ctx.restore();
      });
    }
  };

  // 6. Busca comum: digita, filtra, abre a ficha e mostra que você tem o livro
  const QUERY = 'graciliano';
  const typeA = T.search + 0.45;
  const typeB = typeA + 0.95;
  const toResult = typeB + 0.35;
  const toBook = at('search', 'mostra') - 0.25;
  const tPrat = at('search', 'tem');
  for (let i = 0; i < QUERY.length; i++) cue('key', mix(typeA, typeB, i / QUERY.length), { gain: 0.3, pitch: 0.9 + hash(i) * 0.3 });
  cue('tick', toBook - 0.1, { gain: 0.35 });
  cue('chime', tPrat, { gain: 0.25, pitch: 1.5 });
  const search = (ctx, t) => {
    bg(ctx, APP_BG);
    if (t < toResult + 0.4) {
      const v = shot(ctx, images.app, 1.3, 0.38, 0.3);
      const [fx, fy] = v.map(326, 283);
      ctx.fillStyle = FIELD;
      ctx.fillRect(fx, fy, 520 * v.s, 44 * v.s);
      const n = Math.round(QUERY.length * seg(t, typeA, typeB));
      if (n > 0 || t < typeA) {
        ctx.fillStyle = C.paper;
        font(ctx, 28 * v.s, 500, 'ui');
        const txt = QUERY.slice(0, n);
        ctx.fillText(txt, fx + 4 * v.s, fy + 31 * v.s);
        if (Math.floor(t * 2.5) % 2 === 0 || t < typeB) {
          const cw = ctx.measureText(txt).width;
          ctx.fillStyle = C.coral;
          ctx.fillRect(fx + 6 * v.s + cw, fy + 6 * v.s, 3 * v.s, 32 * v.s);
        }
      } else {
        ctx.fillStyle = 'rgba(246,241,231,.55)';
        font(ctx, 28 * v.s, 500, 'ui');
        ctx.fillText('Título, autor, assunto ou editora…', fx + 4 * v.s, fy + 31 * v.s);
      }
    }
    const rp = seg(t, toResult, toResult + 0.4);
    if (rp > 0 && t < toBook + 0.5) {
      const k = eio(seg(t, toResult + 0.2, toBook));
      shot(ctx, images.search, mix(1.3, 1.45, k), mix(0.38, 0.22, k), mix(0.3, 0.6, k), eo(rp));
    }
    const bp = seg(t, toBook, toBook + 0.45);
    if (bp > 0) {
      const k = eio(seg(t, toBook, tPrat));
      const v = shot(ctx, images.book, mix(1.05, 1.5, k), mix(0.5, 0.585, k), mix(0.5, 0.44, k), eo(bp));
      const [x, y] = v.map(840, 379);
      ring(ctx, x, y, 567 * v.s, 98 * v.s, 16 * v.s, seg(t, tPrat, tPrat + 0.9));
      ring(ctx, x, y, 567 * v.s, 98 * v.s, 16 * v.s, seg(t, tPrat + 0.35, tPrat + 1.25));
    }
  };

  // 7. Busca por IA: descreve, a IA acha
  const ASK = 'aquele do bruxo com o cachorro';
  const aiA = at('ai', 'título') + 0.2;
  const aiB = aiA + 1.25;
  const tClick = aiB + 0.25;
  const tAnswer = tClick + 0.75;
  for (let i = 0; i < ASK.length; i += 1) if (ASK[i] !== ' ') cue('key', mix(aiA, aiB, i / ASK.length), { gain: 0.22, pitch: 0.9 + hash(i * 3) * 0.3 });
  cue('tick', tClick, { gain: 0.45 });
  cue('chime', tAnswer, { gain: 0.4, pitch: 1.25 });
  cue('pop', tAnswer + 0.35, { gain: 0.3, pitch: 0.9 });
  const REASON = 'Rubião herda a fortuna do filósofo Quincas Borba e, com ela, o cachorro. E “o bruxo do Cosme Velho” é Machado de Assis.';
  const ai = (ctx, t) => {
    bg(ctx, APP_BG);
    glowBg(ctx, 1500, 200, 900, 'rgba(46,196,160,1)', 0.08 + 0.08 * seg(t, tClick, tAnswer));
    const lift = eio(seg(t, tAnswer - 0.2, tAnswer + 0.5));
    const top = mix(330, 140, lift);
    ctx.fillStyle = C.paper;
    font(ctx, 88, 500, 'book', true, -0.025);
    ctx.globalAlpha = 1 - lift;
    ctx.fillText('O que você quer achar hoje?', 265, top - 70);
    ctx.globalAlpha = 1;
    // a barra de busca no modo IA
    ctx.save();
    ctx.shadowColor = `rgba(46,196,160,${0.45})`;
    ctx.shadowBlur = 50;
    ctx.fillStyle = '#23284A';
    roundRect(ctx, 265, top, 1390, 104, 52);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = C.mint;
    ctx.lineWidth = 4;
    roundRect(ctx, 265, top, 1390, 104, 52);
    ctx.stroke();
    // brilho de IA
    ctx.save();
    ctx.translate(325, top + 52);
    ctx.rotate(t * 0.8);
    ctx.fillStyle = C.mint;
    for (let k = 0; k < 4; k++) {
      ctx.rotate(Math.PI / 2);
      ctx.beginPath();
      ctx.moveTo(0, -18);
      ctx.quadraticCurveTo(3, -3, 0, 0);
      ctx.quadraticCurveTo(-3, -3, 0, -18);
      ctx.fill();
    }
    ctx.restore();
    const n = Math.round(ASK.length * seg(t, aiA, aiB));
    font(ctx, 38, 500, 'ui');
    if (n > 0) {
      ctx.fillStyle = C.paper;
      const txt = ASK.slice(0, n);
      ctx.fillText(txt, 372, top + 65);
      if (t < tClick && Math.floor(t * 2.5) % 2 === 0) {
        ctx.fillStyle = C.mint;
        ctx.fillRect(376 + ctx.measureText(txt).width, top + 30, 3, 46);
      }
    } else {
      ctx.fillStyle = 'rgba(246,241,231,.5)';
      ctx.fillText('Descreva o livro do jeito que lembrar…', 372, top + 65);
    }
    // botão
    const press = Math.sin(seg(t, tClick - 0.08, tClick + 0.2) * Math.PI);
    ctx.save();
    ctx.translate(1430, top + 52);
    ctx.scale(1 - press * 0.06, 1 - press * 0.06);
    ctx.fillStyle = C.mint;
    roundRect(ctx, -195, -36, 390 - 20, 72, 36);
    ctx.fill();
    ctx.fillStyle = C.ink;
    font(ctx, 32, 700, 'ui');
    ctx.textAlign = 'center';
    const thinking = t > tClick && t < tAnswer;
    ctx.fillText(thinking ? 'Procurando' + '.'.repeat(1 + (Math.floor(t * 6) % 3)) : 'Perguntar à IA', -10, 11);
    ctx.restore();
    // a resposta
    const ap = seg(t, tAnswer, tAnswer + 0.6);
    if (ap > 0) {
      const y0 = top + 150;
      ctx.save();
      ctx.globalAlpha = eo(ap);
      ctx.translate(0, (1 - eo(ap)) * 60);
      ctx.fillStyle = 'rgba(46,196,160,.14)';
      roundRect(ctx, 265, y0, 1390, 92, 18);
      ctx.fill();
      ctx.fillStyle = C.mint;
      ctx.fillRect(265, y0, 8, 92);
      ctx.fillStyle = C.paper;
      font(ctx, 36, 550, 'ui');
      ctx.fillText('Pela descrição, é Quincas Borba, de Machado de Assis.', 305, y0 + 58);
      ctx.restore();
      const cp = seg(t, tAnswer + 0.25, tAnswer + 0.95);
      if (cp > 0) {
        const y1 = y0 + 132;
        ctx.save();
        ctx.globalAlpha = eo(cp);
        ctx.translate(0, (1 - eo(cp)) * 80);
        ctx.fillStyle = '#1E2246';
        roundRect(ctx, 265, y1, 1390, 420, 26);
        ctx.fill();
        book(ctx, covers[34], 305, y1 + 380, 228, 340, { rot: mix(-0.15, 0, back(cp)) });
        bookmark(ctx, 480, y1 + 38, 30, mix(0, 70, back(seg(t, tAnswer + 0.6, tAnswer + 1.1))));
        ctx.fillStyle = C.paper;
        font(ctx, 70, 600, 'book', false, -0.02);
        ctx.fillText('Quincas Borba', 590, y1 + 110);
        ctx.fillStyle = 'rgba(246,241,231,.7)';
        font(ctx, 34, 500, 'ui');
        ctx.fillText('Machado de Assis · 1891', 592, y1 + 162);
        ctx.fillStyle = C.mint;
        font(ctx, 26, 700, 'ui');
        ctx.fillText('Por que este livro', 592, y1 + 228);
        ctx.fillStyle = C.paper;
        font(ctx, 31, 450, 'ui');
        const lines = [];
        let cur = '';
        for (const w of REASON.split(' ')) {
          if (ctx.measureText(`${cur} ${w}`).width > 980 && cur) {
            lines.push(cur);
            cur = w;
          } else cur = cur ? `${cur} ${w}` : w;
        }
        lines.push(cur);
        lines.forEach((ln, i) => ctx.fillText(ln, 592, y1 + 276 + i * 44));
        ctx.strokeStyle = C.mint;
        ctx.lineWidth = 3;
        roundRect(ctx, 1380, y1 + 44, 240, 56, 28);
        ctx.stroke();
        ctx.fillStyle = C.mint;
        font(ctx, 26, 700, 'ui');
        ctx.fillText('Livro digital', 1420, y1 + 81);
        ctx.restore();
      }
    }
  };

  // 8. O digital abre com um clique
  const tClique = at('open2', 'clique');
  const tOpen = tClique + 0.25;
  cue('click', tClique - 0.05, { gain: 0.6 });
  cue('whoosh', tOpen, { dur: 0.6, gain: 0.3 });
  const digital = (ctx, t) => {
    bg(ctx, APP_BG);
    const k = eio(seg(t, T.digital, tClique - 0.3));
    const v = shot(ctx, images.pdf, mix(1.08, 1.55, k), mix(0.5, 0.56, k), mix(0.5, 0.58, k));
    // caminho do arquivo sem o nome de usuário
    const [px, py] = v.map(906, 462);
    ctx.fillStyle = PATHBOX;
    ctx.fillRect(px, py, 490 * v.s, 58 * v.s);
    ctx.fillStyle = C.paper;
    font(ctx, 17 * v.s, 500, 'ui');
    ctx.fillText('Livros digitais \\ Romances \\', px + 6 * v.s, py + 19 * v.s);
    ctx.fillText('Machado de Assis - Quincas Borba (1891).pdf', px + 6 * v.s, py + 46 * v.s);
    const [bx, by] = v.map(916, 700);
    const mp = eio(seg(t, T.digital + 0.4, tClique - 0.15));
    const press = Math.sin(seg(t, tClique - 0.1, tClique + 0.15) * Math.PI);
    if (press > 0) {
      ctx.fillStyle = `rgba(12,14,31,${press * 0.25})`;
      roundRect(ctx, bx - 76 * v.s, by - 26 * v.s, 152 * v.s, 52 * v.s, 26 * v.s);
      ctx.fill();
    }
    const r1 = seg(t, tClique, tClique + 0.6);
    if (r1 > 0 && r1 < 1) {
      ctx.save();
      ctx.globalAlpha = 1 - r1;
      ctx.strokeStyle = C.mint;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(bx, by, 20 + eo(r1) * 140, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    if (t < tOpen + 0.2) cursor(ctx, mix(bx + 520, bx + 10, mp), mix(by + 300, by + 8, mp), press);
    // o livro abre e ocupa a tela
    const op = seg(t, tOpen, tOpen + 0.7);
    if (op > 0) {
      const [cx, cy] = v.map(513, 291);
      const e = eio(op);
      const tw = 720;
      const th = 1080;
      const w = mix(280 * v.s, tw, e);
      const h = mix(420 * v.s, th, e);
      const x = mix(cx, (W - tw) / 2, e);
      const y = mix(cy, 0, e);
      ctx.fillStyle = `rgba(12,14,31,${e * 0.9})`;
      ctx.fillRect(0, 0, W, H);
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,.6)';
      ctx.shadowBlur = 60;
      ctx.fillStyle = C.ink;
      ctx.fillRect(x, y, w, h);
      ctx.restore();
      imageIn(ctx, covers[34], x, y, w, h, 0);
    }
  };

  // 9. Fecho: a marca, a frase e uma fileira de capas passando
  const ALL = Object.keys(covers).map(Number).sort((a, b) => hash(a) - hash(b));
  const tLogo = at('end', 'acheBook');
  cue('chime', tLogo, { gain: 0.55, pitch: 1 });
  const end = (ctx, t) => {
    bg(ctx, C.ink);
    glowBg(ctx, W / 2, 420, 1000, 'rgba(255,107,74,1)', 0.07);
    // fileira de capas que passa no pé do quadro
    const rowA = eo(seg(t, T.end, T.end + 1.2));
    const cw = 128;
    const total = ALL.length * (cw + 18);
    const off = ((t - T.end) * 55) % total;
    ctx.save();
    ctx.globalAlpha = rowA * 0.95;
    for (let k = -1; k < 2; k++) {
      ALL.forEach((id, i) => {
        const x = i * (cw + 18) - off + k * total;
        if (x < -cw || x > W) return;
        book(ctx, covers[id], x, 1035 + (1 - rowA) * 200, cw, 192);
      });
    }
    ctx.restore();
    plank(ctx, -50, W + 50, 1035 + (1 - rowA) * 200);
    const lp = seg(t, tLogo - 0.15, tLogo + 0.85);
    if (lp > 0) {
      ctx.save();
      ctx.translate(W / 2, 430);
      const s = mix(0.92, 1, eo(lp));
      ctx.scale(s, s);
      logo(ctx, 0, 0, 230, lp, C.paper);
      ctx.restore();
    }
    words(ctx, [LINES.end.ws.slice(1)], t, W / 2, 575, 72, { weight: 500, family: 'book', italic: true, align: 'center', color: C.paper });
    const fp = eo(seg(t, at('end', 'só') + 0.7, at('end', 'só') + 1.4));
    if (fp > 0) {
      ctx.save();
      ctx.globalAlpha = fp;
      ctx.fillStyle = C.sun;
      font(ctx, 38, 600, 'ui');
      ctx.textAlign = 'center';
      ctx.fillText('Feito com carinho para o vovô.', W / 2, 680 + (1 - fp) * 20);
      ctx.restore();
    }
  };

  // ======================= montagem =======================
  const SCENES = [
    { a: 0, b: T.lost + 0.5, draw: shelves, dark: 0.6 },
    { a: T.lost, b: T.brand, draw: lost, fi: 0.5, dark: 0.4 },
    { a: T.brand, b: T.import + 0.5, draw: brand, dark: 0.15 },
    { a: T.import, b: T.search + 0.45, draw: importScene, fi: 0.5, dark: 0.45 },
    { a: T.search, b: T.ai + 0.45, draw: search, fi: 0.45, dark: 0.45 },
    { a: T.ai, b: T.digital + 0.45, draw: ai, fi: 0.45, dark: 0.45 },
    { a: T.digital, b: T.end + 0.6, draw: digital, fi: 0.45, dark: 0.45 },
    { a: T.end, b: timeline.duration + 1, draw: end, fi: 0.6, dark: 0.5 },
  ];
  const buf = document.createElement('canvas');
  buf.width = W;
  buf.height = H;
  const bctx = buf.getContext('2d');

  const render = (ctx, t, frame) => {
    let dark = 0.5;
    let first = true;
    for (const s of SCENES) {
      if (t < s.a || t >= s.b) continue;
      const alpha = s.fi ? eo(seg(t, s.a, s.a + s.fi)) : 1;
      if (first || alpha >= 1) {
        s.draw(ctx, t);
        first = false;
      } else {
        bctx.save();
        s.draw(bctx, t);
        bctx.restore();
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.drawImage(buf, 0, 0);
        ctx.restore();
      }
      dark = mix(dark, s.dark, alpha);
    }
    for (const id of ['import', 'search', 'ai', 'open2']) caption(ctx, id, t);
    band(ctx, seg(t, T.bandA, T.bandA + 1.2));
    // abre do escuro e fecha no escuro
    const fade = Math.max(1 - seg(t, 0, 0.6), seg(t, timeline.duration - 1.1, timeline.duration - 0.1));
    if (fade > 0) {
      ctx.fillStyle = `rgba(12,14,31,${fade})`;
      ctx.fillRect(0, 0, W, H);
    }
    finish(ctx, frame, dark);
  };

  return { render, cues, T };
}
