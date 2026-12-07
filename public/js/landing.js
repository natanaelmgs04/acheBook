// Página de apresentação: o scroll conta a história numa estante 3D.
// Lenis deixa a rolagem macia; o GSAP liga cada trecho da rolagem a um momento da cena.
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';

gsap.registerPlugin(ScrollTrigger);

const root = document.body;
const params = new URLSearchParams(location.search);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const hasGL = (() => {
  try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; }
})();
const mobile = matchMedia('(max-width: 760px)').matches;

// Palavras do parágrafo que acendem enquanto a pessoa lê
const reveal = document.getElementById('reveal');
reveal.innerHTML = reveal.textContent.trim().split(/\s+/).map((w) => `<span class="w">${w}</span>`).join(' ');

if (reduced || !hasGL || params.has('estatico')) {
  root.classList.add('static');
  document.querySelectorAll('[data-type]').forEach((el) => { el.textContent = el.dataset.type; });
} else {
  start();
}

async function start() {
  // As capas são desenhadas com as fontes da marca: espera elas chegarem
  await Promise.race([
    Promise.all([
      document.fonts.load('600 40px "Literata Variable"'),
      document.fonts.load('700 40px "Bricolage Grotesque Variable"'),
    ]),
    new Promise((r) => setTimeout(r, 2500)),
  ]);
  const { createStage } = await import('./three/stage.js');
  const stage = createStage(document.getElementById('stage'), { mobile });
  const S = stage.state;
  const A = stage.anchors;

  const lenis = new Lenis({ lerp: 0.085, smoothWheel: true });
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add((t) => lenis.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);

  // Onde a câmera fica em cada momento. No computador o livro fica à direita, longe do texto;
  // no celular ele sobe e o texto fica embaixo.
  const side = mobile ? 0 : 1.55;
  const lift = mobile ? -0.75 : 0;
  const pose = {
    hero: mobile ? { cx: 0, cy: 2.0, cz: 16, tx: 0, ty: 3.2, tz: 0 } : { cx: 0, cy: 1.8, cz: 15, tx: 0.7, ty: 1.5, tz: 0 },
    wide: { cx: mobile ? -1 : -0.6, cy: 1.75, cz: mobile ? 19 : 15.5, tx: mobile ? -1 : -1.6, ty: 1.3 + lift * 0.6, tz: 0 },
    digital: { cx: A.digital + (mobile ? 0 : -0.4), cy: 1.6, cz: 8.6, tx: A.digital - side * 0.9, ty: 1.2 + lift, tz: 0 },
    found: { cx: A.hero - 0.4, cy: 1.75, cz: mobile ? 11.5 : 9.8, tx: A.hero - side, ty: 1.35 + lift, tz: 2.2 },
    author: { cx: A.author - (mobile ? 0 : 1.2), cy: 1.9, cz: mobile ? 24 : 17, tx: A.author - (mobile ? 0 : 3.4), ty: 1.3 + lift * 3, tz: 0.6 },
    subject: { cx: A.subject - (mobile ? 0 : 1.2), cy: 1.9, cz: mobile ? 24 : 17, tx: A.subject - (mobile ? 0 : 3.4), ty: 1.3 + lift * 3, tz: 0.6 },
    open: { cx: A.qb - 0.6, cy: 2.4, cz: mobile ? 13.5 : 11.8, tx: A.qb - side * 0.95, ty: 1.3 + lift, tz: 2.6 },
    out: { cx: A.qb - 0.2, cy: 2.0, cz: 7.4, tx: A.qb - side * 0.5, ty: 1.3 + lift, tz: 2.6 },
  };
  Object.assign(S, pose.hero);

  const beats = [...document.querySelectorAll('.beat')];
  const typeIn = (el) => {
    const full = el.dataset.type;
    const o = { n: 0 };
    return gsap.to(o, { n: full.length, ease: 'none', duration: 0.45, onUpdate: () => { el.textContent = full.slice(0, Math.round(o.n)); } });
  };
  const showBeat = (i, at, dur = 0.35) => tl.fromTo(beats[i], { autoAlpha: 0, y: 24 }, { autoAlpha: 1, y: 0, duration: dur, ease: 'power2.out' }, at);
  const hideBeat = (i, at, dur = 0.3) => tl.to(beats[i], { autoAlpha: 0, y: -24, duration: dur, ease: 'power2.in' }, at);
  const cam = (p, at, dur, ease = 'power2.inOut') => tl.to(S, { ...p, duration: dur, ease }, at);
  const answer = (i, at) => tl.from(beats[i].querySelectorAll('.answer, p'), { autoAlpha: 0, y: 14, duration: 0.3, stagger: 0.08 }, at);

  gsap.set(beats.slice(1), { autoAlpha: 0 });
  beats.forEach((b) => b.querySelectorAll('[data-type]').forEach((el) => { el.textContent = ''; }));

  const tl = gsap.timeline({ defaults: { ease: 'none' } });

  // 0 → 1: o livro flutua; a pessoa começa a rolar e ele volta para a estante
  hideBeat(0, 0.55);
  tl.to(S, { hero: 1, duration: 1.2, ease: 'power2.inOut' }, 0.6);
  tl.to(S, { lamp: 1, duration: 0.9, ease: 'power1.out' }, 0.9);
  cam(pose.wide, 0.6, 1.3);
  showBeat(1, 1.6);
  hideBeat(1, 2.75);

  // 2: os PDFs viram livros
  cam(pose.digital, 2.8, 0.9);
  tl.to(S, { digital: 1, duration: 1.3 }, 3.0);
  showBeat(2, 3.2);
  hideBeat(2, 4.35);

  // 3: autor → vários livros do mesmo autor avançam juntos
  cam(pose.author, 4.4, 0.9);
  tl.to(S, { dim: 1, duration: 0.5 }, 4.6);
  showBeat(3, 4.55);
  tl.add(typeIn(beats[3].querySelector('[data-type]')), 4.75);
  tl.to(S, { pullAuthor: 1, duration: 0.8, ease: 'power2.out' }, 5.1);
  answer(3, 5.6);
  hideBeat(3, 6.3);
  tl.to(S, { pullAuthor: 0, duration: 0.5, ease: 'power2.inOut' }, 6.3);

  // 4: título → um livro só, exato, sai da estante com o marca-página
  cam(pose.found, 6.35, 0.9);
  showBeat(4, 6.5);
  tl.add(typeIn(beats[4].querySelector('[data-type]')), 6.65);
  tl.to(S, { pullA: 1, duration: 0.8, ease: 'power2.inOut' }, 7.0);
  tl.to(S, { found: 1, duration: 0.4 }, 7.6);
  answer(4, 7.5);
  hideBeat(4, 8.2);
  tl.to(S, { pullA: 0, found: 0, duration: 0.5, ease: 'power2.inOut' }, 8.2);

  // 5: assunto → os devocionais avançam
  cam(pose.subject, 8.25, 0.9);
  showBeat(5, 8.4);
  tl.add(typeIn(beats[5].querySelector('[data-type]')), 8.55);
  tl.to(S, { pullSubject: 1, duration: 0.8, ease: 'power2.out' }, 8.9);
  answer(5, 9.4);
  hideBeat(5, 10.1);
  tl.to(S, { pullSubject: 0, duration: 0.5, ease: 'power2.inOut' }, 10.1);

  // 6: ISBN que não está na biblioteca → um facho de luz procura e não acha
  cam(pose.wide, 10.15, 0.9);
  showBeat(6, 10.3);
  tl.add(typeIn(beats[6].querySelector('[data-type]')), 10.45);
  tl.to(S, { sweepOn: 1, duration: 0.2 }, 10.7);
  tl.fromTo(S, { sweep: 0 }, { sweep: 1, duration: 1.0, ease: 'sine.inOut' }, 10.7);
  tl.to(S, { sweepOn: 0, duration: 0.2 }, 11.7);
  answer(6, 11.6);
  hideBeat(6, 12.15);

  // 7: busca por IA → A Imitação de Cristo sai da estante e abre
  cam(pose.open, 12.2, 0.9);
  showBeat(7, 12.3);
  tl.add(typeIn(beats[7].querySelector('[data-type]')), 12.45);
  tl.to(S, { pullB: 1, duration: 0.8, ease: 'power2.inOut' }, 13.0);
  tl.to(S, { open: 1, duration: 1.0, ease: 'power1.inOut' }, 13.6);
  answer(7, 13.5);
  hideBeat(7, 14.7);

  // fim: a câmera entra no livro aberto e a cena apaga
  cam(pose.out, 14.7, 0.8, 'power2.in');
  tl.to(S, { exit: 1, dim: 0, duration: 0.6 }, 14.9);

  const storyST = ScrollTrigger.create({
    trigger: '#story',
    start: 'top top',
    end: 'bottom bottom',
    scrub: 0.6,
    animation: tl,
    onToggle: (self) => (self.isActive ? stage.resume() : stage.pause()),
  });

  // O parágrafo acende palavra por palavra
  const words = [...reveal.querySelectorAll('.w')];
  ScrollTrigger.create({
    trigger: reveal,
    start: 'top 80%',
    end: 'bottom 45%',
    onUpdate: (self) => {
      const n = Math.round(self.progress * words.length);
      words.forEach((w, i) => w.classList.toggle('on', i < n));
    },
  });

  // A tela do programa se endireita enquanto sobe
  gsap.fromTo('#screen', { rotateX: 24, scale: 0.88, y: 40 }, {
    rotateX: 0, scale: 1, y: 0, ease: 'none',
    scrollTrigger: { trigger: '.screen-wrap', start: 'top 95%', end: 'top 25%', scrub: 0.5 },
  });

  document.querySelectorAll('a[href^="#"]').forEach((a) => a.addEventListener('click', (e) => {
    const target = document.querySelector(a.getAttribute('href'));
    if (target) { e.preventDefault(); lenis.scrollTo(target); }
  }));
  addEventListener('resize', () => ScrollTrigger.refresh());

  // ?em=5.2 abre a página já naquele momento da história (útil para conferir cada cena)
  if (params.has('em')) {
    storyST.kill(false, true);
    tl.seek(Number(params.get('em')), false);
    window.__S = S;
    stage.resume();
  }
}
