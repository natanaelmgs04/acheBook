// A cena 3D da página de apresentação: uma estante de madeira à noite, iluminada por um abajur.
// Tudo o que se mexe lê o objeto `state`, que a história em scroll (landing.js) anima.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  coverTexture, spineTexture, pageEdgeTexture, pageBumpTexture, clothBumpTexture, woodTexture,
  wallBumpTexture, sheetTexture, dustTexture, printedPageTexture,
} from './textures.js';

export const state = {
  // câmera e alvo
  cx: 0, cy: 1.7, cz: 13, tx: 0.9, ty: 1.45, tz: 0, fov: 30,
  hero: 0, // 0: livro flutuando na frente; 1: no lugar dele na estante
  lamp: 0, // abajur aceso
  digital: 0, // folhas de PDF virando livros
  dim: 0, // os outros livros apagam durante a busca
  pullAuthor: 0, // os livros do C. S. Lewis avançam juntos
  pullA: 0, // "O Peregrino" sai da estante
  found: 0, // fita do marca-página
  sweep: 0, // facho que procura e não acha
  sweepOn: 0,
  pullSubject: 0, // os devocionais avançam juntos
  pullB: 0, // "A Imitação de Cristo" sai da estante
  open: 0, // e abre
  exit: 0, // a cena escurece no fim da história
};

// ---------------- catálogo da estante ----------------
const CLOTH = [
  ['#6E2230', '#EADCC0', '#C8A45A'], ['#1F2A4A', '#E9DFC8', '#C8A45A'], ['#2E4A3B', '#EFE4CC', '#D9B871'],
  ['#B0782C', '#1B1F3B', '#1B1F3B'], ['#E6DCC6', '#1B1F3B', '#C9553C'], ['#1F5C5A', '#F1E7D0', '#FFC857'],
  ['#B9503A', '#F6F1E7', '#1B1F3B'], ['#1C1C22', '#E8DCC2', '#C8A45A'], ['#C9A227', '#1B1F3B', '#6E2230'],
  ['#4B2A44', '#EADCC0', '#D9B871'], ['#CDB48E', '#2A2620', '#6E2230'], ['#33415C', '#F1E7D0', '#2EC4A0'],
];
// [título, autor, ano, grupo] — grupo "L" = livros do C. S. Lewis (busca por autor),
// "D" = devocionais (busca por assunto). Ficam espalhados, como numa estante de verdade.
const TITLES = [
  ['Bíblia Sagrada', 'João Ferreira de Almeida', 1969], ['Institutas da Religião Cristã', 'João Calvino', 1536],
  ['Cristianismo Puro e Simples', 'C. S. Lewis', 1952, 'L'], ['Mananciais no Deserto', 'L. B. Cowman', 1925, 'D'],
  ['O Conhecimento de Deus', 'J. I. Packer', 1973], ['Confissões', 'Agostinho de Hipona', 398],
  ['O Problema do Sofrimento', 'C. S. Lewis', 1940, 'L'], ['Discipulado', 'Dietrich Bonhoeffer', 1937],
  ['Tudo para Ele', 'Oswald Chambers', 1927, 'D'], ['O Peregrino', 'John Bunyan', 1678],
  ['O Conhecimento do Santo', 'A. W. Tozer', 1961], ['Teologia Sistemática', 'Wayne Grudem', 1994],
  ['Cartas de um Diabo a seu Aprendiz', 'C. S. Lewis', 1942, 'L'], ['Celebração da Disciplina', 'Richard Foster', 1978],
  ['Dia a Dia com Spurgeon', 'Charles Spurgeon', 1865, 'D'], ['O Deus Pródigo', 'Timothy Keller', 2008],
  ['A Imitação de Cristo', 'Tomás de Kempis', 1418], ['Maravilhosa Graça', 'Philip Yancey', 1997],
  ['As Crônicas de Nárnia', 'C. S. Lewis', 1950, 'L'], ['O Refúgio Secreto', 'Corrie ten Boom', 1971],
  ['Pão Diário', 'Ministérios RBC', 1956, 'D'], ['Ortodoxia', 'G. K. Chesterton', 1908],
  ['Em Seus Passos', 'Charles Sheldon', 1896], ['Cantor Cristão', 'Salomão Ginsburg', 1891],
  ['Comentário Bíblico Moody', 'Charles Pfeiffer', 1962], ['À Procura de Deus', 'A. W. Tozer', 1948],
];
const DIGITAL = [['Pensamentos', 'Blaise Pascal', 1670], ['Catecismo Menor', 'Martinho Lutero', 1529], ['Sermão da Sexagésima', 'Antônio Vieira', 1655], ['Pecadores nas Mãos de um Deus Irado', 'Jonathan Edwards', 1741]];
const UPPER = [
  ['Bíblia de Estudo de Genebra', 'Cultura Cristã'], ['Harpa Cristã', 'CPAD'], ['Hinário Novo Cântico', 'Cultura Cristã'], ['O Livro dos Mártires', 'John Foxe'],
  ['Hudson Taylor', 'Howard Taylor'], ['O Segredo de uma Vida Feliz', 'Hannah W. Smith'], ['A Cruz de Cristo', 'John Stott'], ['Cristianismo Básico', 'John Stott'],
  ['O Pastor Aprovado', 'Richard Baxter'], ['Graça Abundante', 'John Bunyan'], ['O Evangelho Maltrapilho', 'Brennan Manning'], ['Uma História do Cristianismo', 'Justo González'],
  ['Pregação e Pregadores', 'Martyn Lloyd-Jones'], ['Manual Bíblico', 'Henry Halley'], ['Dicionário Bíblico', 'John Davis'], ['Concordância Bíblica', 'SBB'],
  ['Atlas Bíblico', 'Editora Vida'], ['Lutero', 'Roland Bainton'], ['Spurgeon', 'Arnold Dallimore'], ['A Vida de David Brainerd', 'Jonathan Edwards'],
  ['O Jesus que Eu Nunca Conheci', 'Philip Yancey'], ['Uma Vida com Propósitos', 'Rick Warren'], ['A Oração do Senhor', 'R. C. Sproul'], ['Teologia do Antigo Testamento', 'Walter Kaiser'],
];

const hash = (n) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a, b, k) => a + (b - a) * k;
const smooth = (x) => x * x * (3 - 2 * x);

export function createStage(canvas, { mobile = false } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, mobile ? 1.5 : 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const BG = new THREE.Color('#0D0F1F');
  scene.background = BG;
  scene.fog = new THREE.Fog(BG, 20, 46);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.18;
  pmrem.dispose();

  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 80);

  // ---------------- luz ----------------
  const hemi = new THREE.HemisphereLight('#8E98D8', '#2A1A10', 0.35);
  scene.add(hemi);
  const lamp = new THREE.SpotLight('#FFD3A1', 0, 30, 0.62, 0.75, 1.6);
  lamp.position.set(-5.5, 8.5, 7.5);
  lamp.target.position.set(0.5, 1.2, 0);
  lamp.castShadow = true;
  lamp.shadow.mapSize.set(mobile ? 1024 : 2048, mobile ? 1024 : 2048);
  lamp.shadow.bias = -0.0004;
  lamp.shadow.normalBias = 0.03;
  lamp.shadow.radius = 4;
  scene.add(lamp, lamp.target);
  // luz própria do livro em destaque (o "abajur de mesa" do começo)
  const key = new THREE.SpotLight('#FFE2BD', 0, 16, 0.32, 0.85, 1.4);
  key.position.set(-1.0, 5.0, 12.5);
  key.castShadow = false;
  scene.add(key, key.target);
  // luz larga que acende os livros achados por autor ou assunto
  const groupLight = new THREE.SpotLight('#FFE2BD', 0, 30, 0.42, 0.7, 1.2);
  groupLight.position.set(0, 7, 11);
  groupLight.target.position.set(0, 1.2, 0.8);
  scene.add(groupLight, groupLight.target);
  const rim = new THREE.DirectionalLight('#8AA0FF', 0.55);
  rim.position.set(6, 5, -6);
  scene.add(rim);
  // facho frio que procura um livro que não existe
  const seeker = new THREE.SpotLight('#BFD8FF', 0, 22, 0.14, 0.6, 1.2);
  seeker.position.set(0, 6, 9);
  scene.add(seeker, seeker.target);

  // ---------------- texturas compartilhadas ----------------
  const edgeV = pageEdgeTexture(renderer, true);
  const edgeH = pageEdgeTexture(renderer, false);
  const pageBump = pageBumpTexture(renderer);
  const cloth = clothBumpTexture(renderer);

  // ---------------- parede, estante ----------------
  const wall = new THREE.Mesh(
    new THREE.PlaneGeometry(60, 30),
    new THREE.MeshStandardMaterial({ color: '#2A2C44', roughness: 0.95, bumpMap: wallBumpTexture(renderer), bumpScale: 0.6 }),
  );
  wall.position.set(0, 4, -1.35);
  wall.receiveShadow = true;
  scene.add(wall);

  const wood = woodTexture(renderer);
  const woodMat = new THREE.MeshStandardMaterial({ map: wood, roughness: 0.62, bumpMap: wood, bumpScale: 0.25 });
  const plank = (w, y) => {
    const m = new THREE.Mesh(new RoundedBoxGeometry(w, 0.2, 2.5, 2, 0.03), woodMat);
    m.position.set(0, y - 0.1, 0);
    m.castShadow = true;
    m.receiveShadow = true;
    scene.add(m);
    return m;
  };
  const SHELF_W = 17.6;
  plank(SHELF_W, 0);
  plank(SHELF_W, 3.05);
  plank(SHELF_W, -3.05);
  for (const sx of [-SHELF_W / 2 - 0.12, SHELF_W / 2 + 0.12]) {
    const side = new THREE.Mesh(new RoundedBoxGeometry(0.24, 9.6, 2.5, 2, 0.03), woodMat);
    side.position.set(sx, 0.1, 0);
    side.castShadow = true;
    side.receiveShadow = true;
    scene.add(side);
  }
  const back = new THREE.Mesh(new THREE.PlaneGeometry(SHELF_W, 9.6), new THREE.MeshStandardMaterial({ color: '#21150D', roughness: 0.85, map: wood }));
  back.position.set(0, 0.1, -1.24);
  back.receiveShadow = true;
  scene.add(back);

  // ---------------- livros ----------------
  const books = [];
  const dimmable = [];

  // Livro completo: capa dura arredondada, miolo com corte de páginas, capa da frente que abre
  function fullBook(spec) {
    const { W, H, D } = spec;
    const b = 0.04;
    const group = new THREE.Group();
    const clothMat = new THREE.MeshPhysicalMaterial({ color: spec.bg, roughness: 0.78, sheen: 0.6, sheenRoughness: 0.7, sheenColor: new THREE.Color(spec.bg).lerp(new THREE.Color('#ffffff'), 0.3), bumpMap: cloth, bumpScale: 0.35 });
    const pageMat = new THREE.MeshStandardMaterial({ color: '#F1E8D4', roughness: 0.92 });
    const edgeMatV = new THREE.MeshStandardMaterial({ map: edgeV, roughness: 0.9, bumpMap: pageBump, bumpScale: 0.3 });
    const edgeMatH = new THREE.MeshStandardMaterial({ map: edgeH, roughness: 0.9 });
    if (spec.glow) {
      edgeMatV.emissive = edgeMatH.emissive = new THREE.Color('#2EC4A0');
      edgeMatV.emissiveIntensity = edgeMatH.emissiveIntensity = 0;
    }
    const spine = new THREE.Mesh(new RoundedBoxGeometry(b * 2.2, H, D, 3, b), clothMat);
    spine.position.set(-W / 2 + b * 1.1, H / 2, 0);
    const backBoard = new THREE.Mesh(new RoundedBoxGeometry(W, H, b, 2, b * 0.45), clothMat);
    backBoard.position.set(0, H / 2, -D / 2 + b / 2);
    const pagesW = W - b * 2 - 0.05;
    const pageBlock = new THREE.Mesh(new THREE.BoxGeometry(pagesW, H - 0.09, D - b * 2 - 0.004), [edgeMatV, pageMat, edgeMatH, edgeMatH, spec.pageFront || pageMat, pageMat]);
    pageBlock.position.set(-W / 2 + b * 1.6 + pagesW / 2, H / 2, 0);
    // capa da frente presa na dobradiça da lombada
    const hinge = new THREE.Group();
    hinge.position.set(-W / 2 + b * 0.6, 0, D / 2 - b / 2);
    const front = new THREE.Mesh(new RoundedBoxGeometry(W - b * 0.6, H, b, 2, b * 0.45), clothMat);
    front.position.set((W - b * 0.6) / 2, H / 2, 0);
    hinge.add(front);
    const meshes = [spine, backBoard, pageBlock, front];
    if (spec.coverTex) {
      const art = new THREE.Mesh(new THREE.PlaneGeometry(W - b * 1.4, H - b * 1.2), new THREE.MeshPhysicalMaterial({ map: spec.coverTex, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.4 }));
      art.position.set((W - b * 0.6) / 2 + b * 0.2, H / 2, b / 2 + 0.002);
      hinge.add(art);
      meshes.push(art);
      // verso da capa (aparece quando o livro abre)
      const inside = new THREE.Mesh(new THREE.PlaneGeometry(W - b * 1.4, H - b * 1.2), new THREE.MeshStandardMaterial({ color: '#E9DFC6', roughness: 0.9 }));
      inside.rotation.y = Math.PI;
      inside.position.set((W - b * 0.6) / 2, H / 2, -b / 2 - 0.002);
      hinge.add(inside);
    }
    const spineArt = new THREE.Mesh(new THREE.PlaneGeometry(D - b * 0.6, H - b * 1.2), new THREE.MeshPhysicalMaterial({ map: spec.spineTex, roughness: 0.6, sheen: 0.4, sheenRoughness: 0.8 }));
    spineArt.rotation.y = -Math.PI / 2;
    spineArt.position.set(-W / 2 - 0.003, H / 2, 0);
    group.add(spine, backBoard, pageBlock, hinge, spineArt);
    meshes.push(spineArt);
    meshes.forEach((m) => { m.castShadow = true; m.receiveShadow = true; });
    const mats = [clothMat, pageMat, edgeMatV, edgeMatH, spineArt.material, ...(spec.coverTex ? [meshes[4].material] : [])];
    return { group, hinge, mats, edgeMats: [edgeMatV, edgeMatH] };
  }

  // Livro simples (só a lombada aparece): uma caixa com lombada impressa e corte de páginas em cima
  function liteBook(spec) {
    const { W, H, D } = spec;
    const clothMat = new THREE.MeshPhysicalMaterial({ color: spec.bg, roughness: 0.8, sheen: 0.5, sheenRoughness: 0.75, bumpMap: cloth, bumpScale: 0.3 });
    const spineMat = new THREE.MeshPhysicalMaterial({ map: spec.spineTex, roughness: 0.62, sheen: 0.4, sheenRoughness: 0.8, bumpMap: cloth, bumpScale: 0.15 });
    const topMat = new THREE.MeshStandardMaterial({ map: edgeH, roughness: 0.9 });
    const m = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), [clothMat, spineMat, topMat, clothMat, clothMat, clothMat]);
    m.position.y = H / 2;
    m.castShadow = true;
    m.receiveShadow = true;
    const group = new THREE.Group();
    group.add(m);
    return { group, mats: [clothMat, spineMat, topMat] };
  }

  const remember = (mats) => mats.forEach((m) => { m.userData.base = m.color.clone(); if (m.sheenColor) m.userData.sheen = m.sheenColor.clone(); });

  // estante do meio: a da história
  let x = -SHELF_W / 2 + 0.35;
  const slots = {};
  const groups = { L: [], D: [] };
  TITLES.forEach(([title, author, year, group], i) => {
    const [bg, ink, accent] = CLOTH[(i * 5 + 3) % CLOTH.length];
    const spec = {
      title, author, year, bg, ink, accent, seed: i * 31 + 7,
      W: 1.55 + hash(i) * 0.25, H: 2.05 + hash(i + 40) * 0.5, D: 0.24 + hash(i + 80) * 0.3,
    };
    if (title === 'O Peregrino') Object.assign(spec, { bg: '#2E4A3B', ink: '#EFE4CC', accent: '#D9B871', H: 2.4, D: 0.38 });
    if (title === 'A Imitação de Cristo') Object.assign(spec, { bg: '#5C1E28', ink: '#F1E7D0', accent: '#D9B871', H: 2.35, D: 0.42 });
    if (title === 'Bíblia Sagrada') Object.assign(spec, { bg: '#1C1C22', ink: '#D9B871', accent: '#D9B871', H: 2.2, D: 0.62 });
    spec.spineTex = spineTexture(renderer, spec);
    const featured = title === 'O Peregrino' || title === 'A Imitação de Cristo';
    if (featured) {
      spec.coverTex = coverTexture(renderer, spec);
      if (title === 'A Imitação de Cristo') spec.pageFront = new THREE.MeshStandardMaterial({ map: printedPageTexture(renderer, 41, 'Livro I'), roughness: 0.9 });
    }
    const made = featured ? fullBook(spec) : liteBook(spec);
    const lean = !featured && !group && hash(i + 9) > 0.86 ? -0.06 : 0;
    const slotX = x + spec.D / 2;
    made.group.position.set(slotX, 0, 0.05 + hash(i + 3) * 0.12);
    made.group.rotation.set(0, Math.PI / 2, lean);
    scene.add(made.group);
    remember(made.mats);
    const item = { ...made, spec, slot: made.group.position.clone(), featured };
    books.push(item);
    if (featured) slots[title] = item;
    if (group) { groups[group].push(item); item.glowable = true; }
    dimmable.push(item);
    x += spec.D + 0.035 + (lean ? 0.06 : 0);
  });
  // livros digitais: chegam no fim da fileira, com o corte das páginas em menta
  const digitalBooks = [];
  x += 0.25;
  DIGITAL.forEach(([title, author, year], i) => {
    const spec = { title, author, year, bg: ['#F1EADB', '#14302B', '#E6DCC6', '#1F2A4A'][i], ink: ['#1B1F3B', '#F1E7D0', '#1B1F3B', '#F1E7D0'][i], accent: '#2EC4A0', seed: 400 + i, W: 1.5, H: 2.1 + i * 0.06, D: 0.2 + hash(i + 7) * 0.1, glow: true };
    spec.spineTex = spineTexture(renderer, spec);
    const made = fullBook(spec);
    made.group.position.set(x + spec.D / 2, 0, 0.1);
    made.group.rotation.set(0, Math.PI / 2, 0);
    made.group.scale.setScalar(0.001);
    scene.add(made.group);
    remember(made.mats);
    const item = { ...made, spec, slot: made.group.position.clone() };
    digitalBooks.push(item);
    dimmable.push(item);
    x += spec.D + 0.04;
  });

  // completa a fileira depois dos digitais, para a estante não ficar com buraco
  {
    let k = 0;
    x += 0.2;
    while (x < SHELF_W / 2 - 0.5) {
      const [title, author] = UPPER[(k * 5 + 3) % UPPER.length];
      const [bg, ink, accent] = CLOTH[(k * 3 + 2) % CLOTH.length];
      const spec = { title, author, bg, ink, accent, seed: 700 + k, W: 1.5 + hash(k + 220) * 0.3, H: 2.0 + hash(k + 260) * 0.5, D: 0.22 + hash(k + 300) * 0.3 };
      if (x + spec.D > SHELF_W / 2 - 0.3) break;
      spec.spineTex = spineTexture(renderer, spec);
      const made = liteBook(spec);
      made.group.position.set(x + spec.D / 2, 0, 0.05 + hash(k + 17) * 0.12);
      made.group.rotation.set(0, Math.PI / 2, 0);
      scene.add(made.group);
      remember(made.mats);
      dimmable.push({ ...made });
      x += spec.D + 0.035;
      k++;
    }
  }

  // estantes de cima e de baixo, só para a estante parecer cheia
  for (const [row, y0] of [[0, 3.05], [1, -3.05]]) {
    let ux = -SHELF_W / 2 + 0.3;
    let k = 0;
    while (ux < SHELF_W / 2 - 0.7) {
      const [title, author] = UPPER[(k + row * 9) % UPPER.length];
      const [bg, ink, accent] = CLOTH[(k * 7 + row * 3 + 1) % CLOTH.length];
      const spec = { title, author, bg, ink, accent, seed: 900 + row * 100 + k, W: 1.5 + hash(k + row * 50) * 0.3, H: 2.0 + hash(k + 70 + row) * 0.55, D: 0.22 + hash(k + 120 + row) * 0.3 };
      spec.spineTex = spineTexture(renderer, spec);
      const made = liteBook(spec);
      made.group.position.set(ux + spec.D / 2, y0, 0.05 + hash(k + 5) * 0.15);
      made.group.rotation.set(0, Math.PI / 2, 0);
      scene.add(made.group);
      remember(made.mats);
      dimmable.push({ ...made });
      ux += spec.D + 0.035;
      k++;
      if (row === 0 && k === 14) ux += 1.4; // um vão, como em toda estante de verdade
    }
  }

  // ---------------- folhas de PDF ----------------
  const sheets = [];
  const sheetGeo = new THREE.PlaneGeometry(0.62, 0.86);
  for (let i = 0; i < 26; i++) {
    const mat = new THREE.MeshStandardMaterial({ map: sheetTexture(renderer, i + 3), roughness: 0.85, side: THREE.DoubleSide, transparent: true, opacity: 0 });
    const m = new THREE.Mesh(sheetGeo, mat);
    m.castShadow = true;
    const target = digitalBooks[i % digitalBooks.length];
    sheets.push({
      m, target,
      from: new THREE.Vector3(3.5 + hash(i) * 6, 1.5 + hash(i + 30) * 4.5, 2.5 + hash(i + 60) * 5),
      spin: new THREE.Vector3(hash(i + 1) * 6 - 3, hash(i + 2) * 6 - 3, hash(i + 3) * 6 - 3),
      delay: hash(i + 90) * 0.35,
    });
    scene.add(m);
  }

  // ---------------- marca-página coral ----------------
  const ribbon = new THREE.Mesh(new THREE.BoxGeometry(0.09, 1, 0.012), new THREE.MeshStandardMaterial({ color: '#FF6B4A', roughness: 0.55 }));
  ribbon.geometry.translate(0, -0.5, 0);
  ribbon.castShadow = true;
  scene.add(ribbon);

  // ---------------- páginas que folheiam no livro aberto ----------------
  const leaves = [];
  {
    const qb = slots['A Imitação de Cristo'];
    const { W, H, D } = qb.spec;
    const L = W - 0.14;
    for (let i = 0; i < 9; i++) {
      const geo = new THREE.PlaneGeometry(L, H - 0.1, 18, 1);
      geo.translate(L / 2, (H - 0.1) / 2 + 0.05, 0);
      const mat = new THREE.MeshStandardMaterial({ map: i === 8 ? printedPageTexture(renderer, 7) : null, color: '#F3EAD6', roughness: 0.9, side: THREE.DoubleSide });
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = true;
      m.receiveShadow = true;
      m.visible = false;
      m.position.set(0.02, 0, -0.012 - i * 0.004);
      qb.hinge.add(m);
      const base = Float32Array.from(geo.attributes.position.array);
      leaves.push({ m, base, L, i });
    }
    void D;
  }
  const bendLeaf = (leaf, angle, curl) => {
    const pos = leaf.m.geometry.attributes.position;
    const { base, L } = leaf;
    for (let v = 0; v < pos.count; v++) {
      const s = base[v * 3];
      const t = s / L;
      // a folha sai da dobradiça girando e faz uma curva suave, como papel de verdade
      const phi = angle * (1 - curl * (1 - t) * 0.6);
      pos.array[v * 3] = Math.cos(phi) * s;
      pos.array[v * 3 + 2] = Math.sin(phi) * s * 1 + Math.sin(t * Math.PI) * curl * 0.12;
    }
    pos.needsUpdate = true;
    leaf.m.geometry.computeVertexNormals();
  };

  // ---------------- poeira na luz ----------------
  const DUST = mobile ? 160 : 380;
  const dustGeo = new THREE.BufferGeometry();
  const dustPos = new Float32Array(DUST * 3);
  const dustSeed = new Float32Array(DUST);
  for (let i = 0; i < DUST; i++) {
    dustPos.set([hash(i) * 14 - 7, hash(i + 500) * 7 - 0.5, hash(i + 900) * 10 - 1], i * 3);
    dustSeed[i] = hash(i + 1300);
  }
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dustMat = new THREE.PointsMaterial({ map: dustTexture(), size: 0.06, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, color: '#FFE3C2' });
  const dust = new THREE.Points(dustGeo, dustMat);
  scene.add(dust);

  // ---------------- poses ----------------
  const heroItem = slots['O Peregrino'];
  const qbItem = slots['A Imitação de Cristo'];
  const floatPos = mobile ? new THREE.Vector3(0.05, 2.35, 7.4) : new THREE.Vector3(2.35, 0.45, 7.2);
  const floatRot = new THREE.Euler(-0.05, 0.42, 0.03);
  const slotRot = new THREE.Euler(0, Math.PI / 2, 0);
  const tmpV = new THREE.Vector3();
  const qa = new THREE.Quaternion();
  const qb2 = new THREE.Quaternion();
  const pulledRot = new THREE.Euler(-0.04, 0.32, 0);

  // Livro puxado da estante: vem para a frente, gira e mostra a capa
  const pullPose = (item, k, lift, forward) => {
    const e = smooth(clamp(k));
    const slot = item.slot;
    tmpV.set(slot.x + (mobile ? 0 : 0.15) * e, slot.y + lift * Math.sin(e * Math.PI * 0.5), slot.z + forward * e);
    // primeiro desliza para fora, depois gira
    const turn = smooth(clamp((k - 0.25) / 0.75));
    qa.setFromEuler(slotRot);
    qb2.setFromEuler(pulledRot);
    item.group.position.copy(tmpV);
    item.group.quaternion.copy(qa).slerp(qb2, turn);
  };

  // ---------------- tamanho e laço ----------------
  let w = 1;
  let h = 1;
  const resize = () => {
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  resize();
  addEventListener('resize', resize);

  const mouse = { x: 0, y: 0, sx: 0, sy: 0 };
  addEventListener('pointermove', (e) => {
    mouse.x = (e.clientX / innerWidth) * 2 - 1;
    mouse.y = (e.clientY / innerHeight) * 2 - 1;
  });

  const look = new THREE.Vector3();
  const t0 = performance.now();
  let running = true;

  function frame() {
    if (!running) return;
    const t = (performance.now() - t0) / 1000;
    const S = state;
    mouse.sx += (mouse.x - mouse.sx) * 0.04;
    mouse.sy += (mouse.y - mouse.sy) * 0.04;

    // câmera (com um respiro do mouse)
    camera.fov = S.fov * (mobile ? 1.35 : 1);
    camera.position.set(S.cx + mouse.sx * 0.25, S.cy - mouse.sy * 0.12, S.cz);
    look.set(S.tx, S.ty, S.tz);
    camera.lookAt(look);
    camera.updateProjectionMatrix();

    // luzes
    const grp = Math.max(S.pullAuthor, S.pullSubject);
    lamp.intensity = 380 * S.lamp * (1 - 0.45 * S.dim) * (1 - 0.75 * grp) * (1 - S.exit);
    key.intensity = 140 * (1 - smooth(clamp(S.hero * 1.4))) * (1 - S.exit) + 70 * (S.pullA + S.pullB) * (1 - S.exit);
    groupLight.intensity = 0;
    hemi.intensity = (0.06 + 0.3 * S.lamp) * (1 - 0.6 * grp);
    scene.environmentIntensity = 0.05 + 0.15 * S.lamp;
    seeker.intensity = 260 * S.sweepOn * (1 - S.exit);
    seeker.target.position.set(lerp(-7.5, 7.5, S.sweep), 1.1, 0.2);
    dustMat.opacity = 0.5 * Math.max(S.lamp, 1 - S.hero) * (1 - S.exit);

    // o livro do começo: flutua, depois voa para o lugar dele (e sai de novo na busca)
    if (S.pullA > 0) {
      pullPose(heroItem, S.pullA, 0.35, 2.9);
      key.target.position.copy(heroItem.group.position);
    } else {
      const k = smooth(clamp(S.hero));
      const bob = (1 - k) * Math.sin(t * 0.9) * 0.06;
      tmpV.copy(floatPos).lerp(heroItem.slot, k);
      tmpV.y += bob + Math.sin(k * Math.PI) * 0.9;
      heroItem.group.position.copy(tmpV);
      qa.setFromEuler(floatRot);
      qa.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.sin(t * 0.35) * 0.08 * (1 - k) + mouse.sx * 0.12 * (1 - k), 0)));
      qb2.setFromEuler(slotRot);
      heroItem.group.quaternion.copy(qa).slerp(qb2, k);
      key.target.position.set(floatPos.x, floatPos.y + 1.2, floatPos.z);
    }
    if (S.pullB > 0) {
      pullPose(qbItem, S.pullB, 0.5, 3.4);
      key.target.position.copy(qbItem.group.position);
    } else {
      qbItem.group.position.copy(qbItem.slot);
      qbItem.group.rotation.copy(slotRot);
    }

    // busca por autor ou assunto: vários livros avançam juntos, sem sair da estante
    for (const [key, list] of [['pullAuthor', groups.L], ['pullSubject', groups.D]]) {
      const k = smooth(clamp(S[key]));
      list.forEach((it, j) => {
        const kk = smooth(clamp(S[key] * 1.3 - j * 0.08));
        it.group.position.set(it.slot.x, it.slot.y + 0.22 * kk, it.slot.z + 1.7 * kk);
      });
      void k;
    }
    const gl = S.pullAuthor >= S.pullSubject ? groups.L : groups.D;
    groupLight.target.position.set((gl[0].slot.x + gl.at(-1).slot.x) / 2, 1.2, 1.2);
    groupLight.position.set(groupLight.target.position.x - 1, 7, 11);

    // o livro abre e as folhas passam
    const op = smooth(clamp(S.open));
    qbItem.hinge.rotation.y = -op * 2.75;
    leaves.forEach((leaf) => {
      const k = clamp(S.open * 1.5 - 0.3 - leaf.i * 0.045);
      leaf.m.visible = S.open > 0.02;
      const settle = 2.62 - leaf.i * 0.05;
      const flutter = Math.sin(t * 2.2 + leaf.i) * 0.03 * (k > 0 && k < 1 ? 1 : 0);
      bendLeaf(leaf, smooth(k) * settle + flutter, 0.9 * Math.sin(k * Math.PI) + 0.15);
    });

    // marca-página: desce quando o livro é achado
    const ribbonK = smooth(clamp(S.found));
    ribbon.visible = ribbonK > 0.01;
    if (ribbon.visible) {
      const g = heroItem.group;
      tmpV.set(0.25, heroItem.spec.H + 0.02, heroItem.spec.D / 2 + 0.01).applyMatrix4(g.matrixWorld);
      ribbon.position.copy(tmpV);
      ribbon.quaternion.copy(g.quaternion);
      ribbon.scale.set(1, 0.05 + ribbonK * 0.75, 1);
    }

    // os outros livros apagam durante a busca
    const dimK = 1 - 0.86 * S.dim;
    for (const it of dimmable) {
      const lit = (it === heroItem && S.pullA > 0) || (it === qbItem && S.pullB > 0) || (S.pullAuthor > 0.02 && groups.L.includes(it)) || (S.pullSubject > 0.02 && groups.D.includes(it)) ? 1 : dimK;
      const glow = lit === 1 && it.glowable ? 0.55 * grp : 0;
      for (const m of it.mats) {
        if (m.userData.base) m.color.copy(m.userData.base).multiplyScalar(lit);
        if (m.emissive && it.glowable) { if (m.map) m.emissive.setScalar(glow); else m.emissive.copy(m.userData.base).multiplyScalar(glow); if (m.map && !m.emissiveMap) { m.emissiveMap = m.map; m.needsUpdate = true; } }
        if (m.userData.sheen) m.sheenColor.copy(m.userData.sheen).multiplyScalar(lit);
      }
    }

    // os PDFs voam e viram livros
    sheets.forEach((s) => {
      const k = clamp((S.digital - s.delay) / 0.6);
      const appear = clamp(S.digital * 6);
      const target = s.target;
      tmpV.set(target.slot.x, target.spec.H * 0.5, target.slot.z + 0.3);
      const e = smooth(k);
      s.m.position.copy(s.from).lerp(tmpV, e);
      s.m.position.y += Math.sin(t * 1.3 + s.delay * 20) * 0.12 * (1 - e) + Math.sin(e * Math.PI) * 0.8;
      s.m.rotation.set(s.spin.x * (1 - e) + t * 0.2 * (1 - e), s.spin.y * (1 - e) + Math.PI / 2 * e, s.spin.z * (1 - e));
      s.m.scale.setScalar(1 - e * 0.85);
      s.m.material.opacity = appear * (1 - smooth(clamp((k - 0.75) / 0.25))) * (1 - S.exit);
      s.m.visible = s.m.material.opacity > 0.01;
    });
    digitalBooks.forEach((d, i) => {
      const k = smooth(clamp((S.digital - 0.45 - i * 0.06) / 0.35));
      d.group.scale.set(1, Math.max(0.001, k), 1);
      d.edgeMats.forEach((m) => { m.emissiveIntensity = 0.55 * k * (1 - 0.6 * S.dim); });
    });

    // poeira
    const p = dustGeo.attributes.position.array;
    for (let i = 0; i < DUST; i++) {
      p[i * 3 + 1] += 0.0016 + dustSeed[i] * 0.002;
      p[i * 3] += Math.sin(t * 0.3 + i) * 0.0015;
      if (p[i * 3 + 1] > 6.5) p[i * 3 + 1] = -0.5;
    }
    dustGeo.attributes.position.needsUpdate = true;

    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  return {
    state,
    anchors: {
      hero: heroItem.slot.x,
      qb: qbItem.slot.x,
      digital: (digitalBooks[0].slot.x + digitalBooks[digitalBooks.length - 1].slot.x) / 2,
      author: groups.L.reduce((a, it) => a + it.slot.x, 0) / groups.L.length,
      subject: groups.D.reduce((a, it) => a + it.slot.x, 0) / groups.D.length,
      spanAuthor: groups.L.at(-1).slot.x - groups.L[0].slot.x,
      spanSubject: groups.D.at(-1).slot.x - groups.D[0].slot.x,
    },
    pause() { running = false; },
    resume() { if (!running) { running = true; requestAnimationFrame(frame); } },
    renderer,
  };
}
