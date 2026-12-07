// A estante curva: os livros ficam em pé num arco que some em profundidade dos dois lados.
// O livro do centro vira 90° e mostra a capa. Arrastar, rodinha do mouse, setas do
// teclado e clique em qualquer lombada trazem o livro para o centro.
// Tudo roda num só requestAnimationFrame, com uma mola simples.

const smooth = (x) => x * x * (3 - 2 * x);
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const WINDOW = 22; // quantos livros de cada lado ficam no DOM

export function createArc(root, { renderSpine, renderCover, onChange, onOpen }) {
  const stage = root.querySelector('.arc-stage');
  let items = [];
  let nodes = new Map(); // índice -> elemento
  let s = 0; // posição atual (contínua)
  let T = 0; // alvo
  let lastIdx = -1;
  let dragging = false;
  let moved = false;
  let H = 0, ws = 0, d = 0, gap = 0, U = 0;
  const P = 1400;
  let XS = [];
  const tilt = { x: 0, y: 0, tx: 0, ty: 0 };
  let hoverIdx = -1;

  function measure() {
    const probe = document.createElement('div');
    probe.style.cssText = 'position:absolute;visibility:hidden;height:var(--H)';
    root.append(probe);
    H = probe.getBoundingClientRect().height || 360;
    probe.remove();
    ws = H * 0.16;
    d = H * 0.66;
    gap = H * 0.03;
    U = H * (innerWidth < 768 ? 1.05 : 1.3);
    root.style.setProperty('--ws', `${ws}px`);
    root.style.setProperty('--d', `${d}px`);
    XS = [];
    let acc = 0;
    for (let u = 0; u <= U * 3; u += 2) { XS.push(acc); acc += 2 / (1 + (u / U) ** 1.6); }
  }
  const scl = (u) => 1 / (1 + (Math.abs(u) / U) ** 1.6);
  const xsc = (u) => Math.sign(u) * XS[Math.min(XS.length - 1, Math.round(Math.abs(u) / 2))];
  const B = (r) => (Math.abs(r) < 1 ? (r + Math.sin(Math.PI * r) / Math.PI) / 2 : Math.sign(r) * 0.5);
  const F = (r) => r * (ws + gap) + (d - ws + 1.4 * gap) * B(r);

  function node(i) {
    let el = nodes.get(i);
    if (el) return el;
    const b = items[i];
    el = document.createElement('div');
    el.className = 'arc-book';
    el.dataset.i = i;
    el.innerHTML = `<div class="arc-face arc-spine">${renderSpine(b)}</div><div class="arc-face arc-cover">${renderCover(b)}</div>`;
    stage.append(el);
    nodes.set(i, el);
    return el;
  }

  function sync() {
    const c = Math.round(s);
    for (const [i, el] of nodes) if (Math.abs(i - c) > WINDOW + 2) { el.remove(); nodes.delete(i); }
    for (let i = Math.max(0, c - WINDOW); i <= Math.min(items.length - 1, c + WINDOW); i++) node(i);
  }

  function place(dt) {
    for (const [i, el] of nodes) {
      const r = i - s;
      const o = smooth(Math.max(0, 1 - Math.abs(r)));
      const u = F(r);
      if (Math.abs(u) > U * 1.95) { el.style.visibility = 'hidden'; continue; }
      el.style.visibility = '';
      const sc = scl(u);
      const k = 1 / sc;
      el._lift = (el._lift || 0) + (((i === hoverIdx && Math.abs(r) > 0.5) ? 1 : 0) - (el._lift || 0)) * (1 - Math.exp(-12 * dt));
      const z = P * (1 - k) + o * H * 0.1;
      const x = xsc(u) * k;
      const y = (H * 0.5 * (1 - sc) * 0.42 + o * H * 0.012 - el._lift * H * 0.05) * k;
      const ry = Math.sign(u) * Math.min(1, Math.abs(u) / U) * 26 * (1 - o) - 90 * o + tilt.y * o;
      el.style.transform = `translate3d(${x}px,${y}px,${z}px) rotateX(${tilt.x * o}deg) rotateY(${ry}deg)`;
      el.style.zIndex = Math.round(3000 + z);
      el.style.setProperty('--spine-shade', Math.min(0.6, o * 0.55 + (1 - sc) * 0.32).toFixed(3));
      el.style.setProperty('--cover-shade', ((1 - o) * 0.82).toFixed(3));
      el.classList.toggle('is-center', Math.abs(r) < 0.5);
    }
  }

  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (items.length) {
      const kk = dragging ? 18 : 5.2;
      s = reduce ? T : s + (T - s) * (1 - Math.exp(-kk * dt));
      if (Math.abs(T - s) < 0.0005) s = T;
      tilt.x += (tilt.tx - tilt.x) * (1 - Math.exp(-7 * dt));
      tilt.y += (tilt.ty - tilt.y) * (1 - Math.exp(-7 * dt));
      sync();
      place(dt);
      const idx = Math.max(0, Math.min(items.length - 1, Math.round(s)));
      if (idx !== lastIdx) { const dir = Math.sign(idx - lastIdx); lastIdx = idx; onChange?.(idx, dir); }
      root.style.setProperty('--pos', items.length > 1 ? (s / (items.length - 1)).toFixed(4) : '0');
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  const clampT = (t) => Math.max(0, Math.min(items.length - 1, t));
  function go(i) { T = clampT(Math.round(i)); }
  function step(n) { go(Math.round(T) + n); }

  // clique: o do centro abre a ficha; os outros vêm para o centro
  stage.addEventListener('click', (e) => {
    if (moved) return;
    const el = e.target.closest('.arc-book');
    if (!el) return;
    const i = +el.dataset.i;
    if (i === Math.round(T) && Math.abs(T - s) < 0.3) onOpen?.(items[i], el.querySelector('.arc-cover'));
    else go(i);
  });
  stage.addEventListener('pointerover', (e) => { const el = e.target.closest('.arc-book'); hoverIdx = el ? +el.dataset.i : -1; });
  stage.addEventListener('pointerleave', () => { hoverIdx = -1; });

  // arrastar
  let x0 = 0, T0 = 0;
  root.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('button, a, input')) return;
    dragging = true; moved = false; x0 = e.clientX; T0 = T;
  });
  addEventListener('pointermove', (e) => {
    const r = root.getBoundingClientRect();
    const onCover = Math.abs(e.clientX - innerWidth / 2) < d * 0.55 && Math.abs(e.clientY - (r.top + r.height / 2)) < H * 0.55 && Math.abs(T - s) < 0.3;
    tilt.ty = onCover ? ((e.clientX - innerWidth / 2) / (0.55 * d)) * 8 : 0;
    tilt.tx = onCover ? (-(e.clientY - (r.top + r.height / 2)) / (H / 2)) * 5 : 0;
    root.classList.toggle('over-cover', onCover);
    if (!dragging) return;
    const dx = e.clientX - x0;
    if (Math.abs(dx) > 5) moved = true;
    if (moved) T = clampT(T0 - dx / (ws + gap));
  });
  addEventListener('pointerup', () => {
    if (!dragging) return;
    dragging = false;
    if (moved) { go(T); setTimeout(() => { moved = false; }, 0); }
  });

  // rodinha do mouse
  let wheelTimer;
  root.addEventListener('wheel', (e) => {
    // só o movimento de lado (trackpad ou Shift + rodinha): a rodinha normal continua rolando a página
    const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.shiftKey ? e.deltaY : 0;
    if (!delta) return;
    e.preventDefault();
    T = clampT(T + (delta / (ws + gap)) * 0.5);
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(() => go(T), 160);
  }, { passive: false });

  new ResizeObserver(() => measure()).observe(root);
  measure();

  return {
    setItems(list, start = 0) {
      for (const el of nodes.values()) el.remove();
      nodes = new Map();
      items = list;
      lastIdx = -1;
      T = s = clampT(start);
      sync();
      place(0);
    },
    go, step,
    get index() { return Math.round(T); },
    get settled() { return Math.abs(T - s) < 0.3; },
    coverOf(i) { return nodes.get(i)?.querySelector('.arc-cover'); },
    refresh(i) { const el = nodes.get(i); if (el) { el.remove(); nodes.delete(i); sync(); place(0); } },
  };
}
