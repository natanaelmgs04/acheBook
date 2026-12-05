// Estúdio do vídeo do acheBook: cada quadro é função do tempo. Prévia com window.still(t), folha de
// quadros com window.sheet([...]) e render com window.render() (WebCodecs, sem FFmpeg).
// Trilha e efeitos são sintetizados aqui mesmo (OfflineAudioContext), sem arquivos de áudio.
import { Muxer, ArrayBufferTarget } from 'mp4-muxer';
import { FPS, buildFinish } from './kit.js';
import { createScenes } from './scenes.js';

const view = document.getElementById('view');
const ctx = view.getContext('2d', { alpha: false });
const status = (s) => { document.getElementById('status').textContent = s; };
const realNow = performance.now.bind(performance);

// Sorteios controlados: o mesmo quadro sai igual em toda renderização
let seed = 1234567;
Math.random = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
  return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
};

const yieldTask = () => new Promise((resolve) => {
  const ch = new MessageChannel();
  ch.port1.onmessage = () => resolve();
  ch.port2.postMessage(0);
});

const loadImage = (src) => new Promise((resolve, reject) => {
  const im = new Image();
  im.onload = () => resolve(im);
  im.onerror = () => reject(new Error(`imagem: ${src}`));
  im.src = src;
});

let timeline;
let scenes;

async function boot() {
  timeline = await (await fetch('/src/timeline.json')).json();
  for (const f of ['750 100px "Bricolage"', '500 100px "Bricolage"', '600 100px "Literata"', 'italic 500 100px "Literata"']) await document.fonts.load(f);
  buildFinish();
  const images = {};
  await Promise.all(['app', 'search', 'book', 'pdf', 'import'].map(async (k) => { images[k] = await loadImage(`/shots/${k}.png`); }));
  const covers = {};
  const ids = [...Array(35)].map((_, i) => i + 1).filter((i) => ![9, 13, 30].includes(i));
  await Promise.all(ids.map(async (id) => { covers[id] = await loadImage(`/covers/${id}.jpg`); }));
  scenes = createScenes({ images, covers, timeline });

  const draw = (frame) => scenes.render(ctx, frame / FPS, frame);

  window.still = async (t) => { draw(Math.round(t * FPS)); return t; };

  // Folha de quadros para revisão: salva em out/<name>
  window.sheet = async (times, name = 'sheet.jpg', cols = 4) => {
    const tw = 640;
    const th = 360;
    const rows = Math.ceil(times.length / cols);
    const c = document.createElement('canvas');
    c.width = tw * cols;
    c.height = th * rows;
    const g = c.getContext('2d');
    for (let i = 0; i < times.length; i++) {
      draw(Math.round(times[i] * FPS));
      g.drawImage(view, (i % cols) * tw, Math.floor(i / cols) * th, tw, th);
      g.fillStyle = '#000';
      g.fillRect((i % cols) * tw, Math.floor(i / cols) * th, 86, 26);
      g.fillStyle = '#fff';
      g.font = '18px system-ui';
      g.fillText(times[i].toFixed(2), (i % cols) * tw + 6, Math.floor(i / cols) * th + 19);
    }
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
    await fetch(`/__save?name=${name}`, { method: 'POST', body: blob });
    return blob.size;
  };

  window.render = async ({ from = 0, to = timeline.duration } = {}) => {
    const started = realNow();
    const fmt = (w, h, bitrate) => {
      const muxer = new Muxer({
        target: new ArrayBufferTarget(), fastStart: 'in-memory',
        video: { codec: 'avc', width: w, height: h, frameRate: FPS },
        audio: { codec: 'aac', numberOfChannels: 2, sampleRate: 48000 },
      });
      const encoder = new VideoEncoder({
        output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
        error: (e) => { window.renderError = String(e); console.error(e); },
      });
      encoder.configure({ codec: 'avc1.640028', width: w, height: h, bitrate, framerate: FPS, bitrateMode: 'variable', latencyMode: 'quality' });
      return { muxer, encoder, w, h };
    };
    const outputs = [fmt(1920, 1080, 9_000_000), fmt(1280, 720, 3_500_000)];
    const small = document.createElement('canvas');
    small.width = 1280;
    small.height = 720;
    const sctx = small.getContext('2d', { alpha: false });
    sctx.imageSmoothingQuality = 'high';

    const first = Math.round(from * FPS);
    const last = Math.round(to * FPS);
    window.renderProgress = 0;
    window.renderDone = null;
    for (let f = first; f < last; f++) {
      draw(f);
      const timestamp = Math.round(((f - first) / FPS) * 1e6);
      const key = (f - first) % (FPS * 2) === 0;
      const big = new VideoFrame(view, { timestamp, duration: 1e6 / FPS });
      outputs[0].encoder.encode(big, { keyFrame: key });
      big.close();
      sctx.drawImage(view, 0, 0, 1280, 720);
      const low = new VideoFrame(small, { timestamp, duration: 1e6 / FPS });
      outputs[1].encoder.encode(low, { keyFrame: key });
      low.close();
      while (outputs.some((o) => o.encoder.encodeQueueSize > 6)) await new Promise((r) => setTimeout(r, 4));
      window.renderProgress = (f - first + 1) / (last - first);
      if (f % 15 === 0) {
        status(`${f}/${last}  ${((f - first + 1) / ((realNow() - started) / 1000)).toFixed(1)} q/s`);
        await yieldTask();
      }
    }

    const audio = await mixAudio(scenes.cues, from, to);
    const names = ['achebook-trailer-1080.mp4', 'achebook-trailer-720.mp4'];
    const sizes = [];
    for (let i = 0; i < outputs.length; i++) {
      const o = outputs[i];
      await o.encoder.flush();
      await encodeAudio(audio, o.muxer);
      o.muxer.finalize();
      const buffer = o.muxer.target.buffer;
      sizes.push(buffer.byteLength);
      await fetch(`/__save?name=${names[i]}`, { method: 'POST', body: buffer });
    }
    window.renderDone = { sizes, seconds: Math.round((realNow() - started) / 1000) };
    status(JSON.stringify(window.renderDone));
    return window.renderDone;
  };

  // Só o áudio, em WAV, para ouvir a mixagem sem renderizar o vídeo
  window.renderAudio = async (from = 0, to = timeline.duration) => {
    const buf = await mixAudio(scenes.cues, from, to);
    const n = buf.length;
    const out = new DataView(new ArrayBuffer(44 + n * 4));
    const str = (o, s) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
    str(0, 'RIFF'); out.setUint32(4, 36 + n * 4, true); str(8, 'WAVE'); str(12, 'fmt ');
    out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 2, true); out.setUint32(24, 48000, true);
    out.setUint32(28, 48000 * 4, true); out.setUint16(32, 4, true); out.setUint16(34, 16, true); str(36, 'data'); out.setUint32(40, n * 4, true);
    const L = buf.getChannelData(0);
    const R = buf.getChannelData(1);
    let peak = 0;
    for (let i = 0; i < n; i++) {
      peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
      out.setInt16(44 + i * 4, Math.max(-1, Math.min(1, L[i])) * 32767, true);
      out.setInt16(46 + i * 4, Math.max(-1, Math.min(1, R[i])) * 32767, true);
    }
    await fetch('/__save?name=mix.wav', { method: 'POST', body: out.buffer });
    return { seconds: n / 48000, peak };
  };

  window.savePoster = async (t, name = 'poster.jpg') => {
    await window.still(t);
    const blob = await new Promise((r) => view.toBlob(r, 'image/jpeg', 0.9));
    await fetch(`/__save?name=${name}`, { method: 'POST', body: blob });
    return blob.size;
  };

  window.timeline = timeline;
  window.ready = true;
  status('pronto');
  await window.still(1.5);
}

// ---------------- trilha sintetizada ----------------
const midi = (m) => 440 * 2 ** ((m - 69) / 12);
const BEAT = 60 / 84;
const BAR = BEAT * 4;
const GRID = 12.35 - 4 * BAR; // o quinto compasso cai na entrada da marca
const CHORDS = [
  { bass: 41, tones: [53, 57, 60, 64] }, // Fmaj7
  { bass: 45, tones: [52, 57, 60, 64] }, // Am7
  { bass: 38, tones: [53, 57, 60, 62] }, // Dm7
  { bass: 46, tones: [50, 53, 57, 62] }, // Bbmaj7
];

function synthMusic(off, out, from, to, noise) {
  const end = to - from;
  // eco para os dedilhados
  const delay = off.createDelay(1);
  delay.delayTime.value = BEAT * 0.75;
  const fb = off.createGain();
  fb.gain.value = 0.32;
  const wet = off.createGain();
  wet.gain.value = 0.28;
  delay.connect(fb).connect(delay);
  delay.connect(wet).connect(out);
  const padBus = off.createBiquadFilter();
  padBus.type = 'lowpass';
  padBus.frequency.value = 950;
  padBus.Q.value = 0.4;
  padBus.connect(out);

  const env = (g, t, a, peak, d) => {
    g.gain.setValueAtTime(0, Math.max(0, t));
    g.gain.linearRampToValueAtTime(peak, Math.max(0, t) + a);
    g.gain.exponentialRampToValueAtTime(0.0001, Math.max(0, t) + a + d);
  };
  const pluck = (t, m, gain) => {
    if (t < 0 || t > end) return;
    const g = off.createGain();
    env(g, t, 0.006, gain, 1.1);
    for (const [type, mul, lv] of [['triangle', 1, 1], ['sine', 2, 0.35]]) {
      const o = off.createOscillator();
      o.type = type;
      o.frequency.value = midi(m) * mul;
      const og = off.createGain();
      og.gain.value = lv;
      o.connect(og).connect(g);
      o.start(t);
      o.stop(t + 1.3);
    }
    g.connect(out);
    g.connect(delay);
  };
  const kick = (t, gain) => {
    if (t < 0 || t > end) return;
    const o = off.createOscillator();
    o.frequency.setValueAtTime(120, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
    const g = off.createGain();
    env(g, t, 0.004, gain, 0.32);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + 0.4);
  };
  const hat = (t, gain) => {
    if (t < 0 || t > end) return;
    const s = off.createBufferSource();
    s.buffer = noise;
    const hp = off.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 7500;
    const g = off.createGain();
    env(g, t, 0.002, gain, 0.05);
    s.connect(hp).connect(g).connect(out);
    s.start(t, Math.random());
    s.stop(t + 0.08);
  };

  const finalBar = Math.floor((38.3 - GRID) / BAR);
  for (let k = -1; GRID + k * BAR < to; k++) {
    const t0 = GRID + k * BAR - from;
    const abs = GRID + k * BAR;
    const ch = k >= finalBar ? CHORDS[0] : CHORDS[((k % 4) + 4) % 4];
    const isLast = k === finalBar;
    const len = isLast ? 5.5 : BAR + 0.6;
    const full = abs >= 12.3 && abs < 35.3;
    const lost = abs >= 8.3 && abs < 12.3;
    // colchão
    if (k <= finalBar) {
      for (const m of ch.tones) {
        for (const det of [-7, 0, 7]) {
          const o = off.createOscillator();
          o.type = 'sawtooth';
          o.frequency.value = midi(m);
          o.detune.value = det;
          const g = off.createGain();
          const peak = (lost ? 0.016 : 0.012) * (k < 0 ? 0.6 : 1);
          g.gain.setValueAtTime(0, Math.max(0, t0));
          g.gain.linearRampToValueAtTime(peak, Math.max(0, t0) + (k <= 0 ? 1.6 : 0.5));
          g.gain.setValueAtTime(peak, Math.max(0, t0) + len - 0.6);
          g.gain.linearRampToValueAtTime(0, Math.max(0, t0) + len);
          o.connect(g).connect(padBus);
          o.start(Math.max(0, t0));
          o.stop(Math.max(0, t0) + len + 0.05);
        }
      }
      // baixo
      if (abs >= 12.3) {
        const o = off.createOscillator();
        o.type = 'sine';
        o.frequency.value = midi(ch.bass);
        const g = off.createGain();
        env(g, t0, 0.02, 0.16, isLast ? 5 : BAR * 0.95);
        o.connect(g).connect(out);
        o.start(t0);
        o.stop(t0 + (isLast ? 5.2 : BAR));
      }
    }
    if (k > finalBar) continue;
    // dedilhado: esparso no começo, cheio depois da marca, some quando o livro some
    const arp = [ch.tones[0] + 12, ch.tones[2] + 12, ch.tones[1] + 12, ch.tones[3] + 12, ch.tones[2] + 12, ch.tones[1] + 12, ch.tones[3] + 12, ch.tones[2] + 24];
    const steps = isLast ? 1 : 8;
    for (let i = 0; i < steps; i++) {
      const t = t0 + (i * BEAT) / 2;
      const a = abs + (i * BEAT) / 2;
      if (lost) continue;
      if (!full && a < 35.3 && i % 2) continue;
      pluck(t, arp[i], full || a >= 35.3 ? 0.075 : 0.05);
    }
    if (isLast) pluck(t0, ch.tones[3] + 24, 0.06);
    if (full && !isLast) {
      for (let b = 0; b < 4; b++) {
        if (b % 2 === 0) kick(t0 + b * BEAT, 0.42);
        hat(t0 + b * BEAT + BEAT / 2, 0.05);
      }
    }
  }
}

// ---------------- efeitos sintetizados ----------------
function sfx(off, out, cue, t, noise) {
  const p = cue.pitch ?? 1;
  const gain = cue.gain ?? 0.5;
  const g = off.createGain();
  g.connect(out);
  const env = (node, a, peak, d) => {
    node.gain.setValueAtTime(0, t);
    node.gain.linearRampToValueAtTime(peak, t + a);
    node.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  };
  const osc = (type, f0, f1, dur, lv = 1) => {
    const o = off.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const og = off.createGain();
    og.gain.value = lv;
    o.connect(og).connect(g);
    o.start(t);
    o.stop(t + dur + 0.05);
  };
  const burst = (type, freq, q, dur, lv = 1) => {
    const s = off.createBufferSource();
    s.buffer = noise;
    const f = off.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const og = off.createGain();
    og.gain.setValueAtTime(lv, t);
    og.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(og).connect(g);
    s.start(t, Math.random());
    s.stop(t + dur + 0.02);
    return f;
  };
  switch (cue.type) {
    case 'tok':
      env(g, 0.003, gain, 0.2);
      osc('sine', 190 * p, 85 * p, 0.18);
      burst('bandpass', 1400 * p, 1.5, 0.04, 0.6);
      break;
    case 'tick':
      env(g, 0.002, gain, 0.06);
      burst('highpass', 3200, 0.7, 0.03);
      osc('sine', 1900, 1900, 0.03, 0.3);
      break;
    case 'key':
      env(g, 0.002, gain, 0.05);
      burst('bandpass', 2600 * p, 2, 0.035);
      osc('sine', 210 * p, 140, 0.03, 0.5);
      break;
    case 'click':
      env(g, 0.002, gain, 0.12);
      burst('highpass', 2500, 0.7, 0.025);
      osc('sine', 900, 600, 0.05, 0.4);
      break;
    case 'pop':
      env(g, 0.004, gain, 0.14);
      osc('sine', 480 * p, 960 * p, 0.07);
      break;
    case 'chime':
      env(g, 0.004, gain, 2.6);
      [[880, 1], [1320, 0.55], [1762, 0.35], [2640, 0.18]].forEach(([f, lv]) => osc('sine', f * p, f * p, 2.6, lv));
      break;
    case 'whoosh': {
      const d = cue.dur ?? 0.8;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(gain, t + d * 0.55);
      g.gain.linearRampToValueAtTime(0, t + d);
      const s = off.createBufferSource();
      s.buffer = noise;
      const f = off.createBiquadFilter();
      f.type = 'bandpass';
      f.Q.value = 1.1;
      f.frequency.setValueAtTime(300, t);
      f.frequency.exponentialRampToValueAtTime(2600, t + d * 0.55);
      f.frequency.exponentialRampToValueAtTime(500, t + d);
      s.connect(f).connect(g);
      s.start(t, 0.3);
      s.stop(t + d + 0.05);
      break;
    }
    case 'swell': {
      const d = cue.dur ?? 1.4;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(gain, t + d * 0.7);
      g.gain.linearRampToValueAtTime(0, t + d);
      osc('sine', 110, 116, d, 0.8);
      osc('sine', 165, 172, d, 0.4);
      break;
    }
    case 'poof':
      env(g, 0.01, gain, 0.6);
      burst('lowpass', 1100, 0.5, 0.55);
      osc('sine', 320, 110, 0.4, 0.6);
      break;
    default:
  }
}

// Trilha, locução e efeitos
async function mixAudio(cues, from, to) {
  const sr = 48000;
  const off = new OfflineAudioContext(2, Math.ceil((to - from) * sr), sr);
  const noise = off.createBuffer(1, sr * 3, sr);
  const nd = noise.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;

  const master = off.createDynamicsCompressor();
  master.threshold.value = -6;
  master.knee.value = 4;
  master.ratio.value = 12;
  master.attack.value = 0.003;
  master.release.value = 0.14;
  const output = off.createGain();
  output.gain.value = 0.85;
  master.connect(output).connect(off.destination);

  // Voz: brilho, corpo, compressão e um pouco de sala
  const shelf = off.createBiquadFilter();
  shelf.type = 'highshelf';
  shelf.frequency.value = 5200;
  shelf.gain.value = 2.5;
  const body = off.createBiquadFilter();
  body.type = 'peaking';
  body.frequency.value = 190;
  body.Q.value = 0.8;
  body.gain.value = 2;
  const comp = off.createDynamicsCompressor();
  comp.threshold.value = -20;
  comp.ratio.value = 3;
  comp.attack.value = 0.008;
  comp.release.value = 0.16;
  const voiceGain = off.createGain();
  voiceGain.gain.value = 2.0;
  shelf.connect(body).connect(comp).connect(voiceGain).connect(master);
  const n = sr * 2;
  const ir = off.createBuffer(2, n, sr);
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.exp((-i / sr) * 5.5) * 0.26;
  }
  const room = off.createConvolver();
  room.buffer = ir;
  const wet = off.createGain();
  wet.gain.value = 0.08;
  comp.connect(room).connect(wet).connect(master);

  // Música: abaixa sob a voz
  const music = off.createGain();
  music.gain.value = 1;
  const musicLevel = off.createGain();
  musicLevel.gain.value = 2.8;
  music.connect(musicLevel).connect(master);
  musicLevel.connect(room);
  const duck = 0.38;
  for (const line of timeline.lines) {
    const a = line.start - from;
    const b = a + line.dur;
    if (b < 0) continue;
    music.gain.setValueAtTime(1, Math.max(0, a - 0.35));
    music.gain.linearRampToValueAtTime(duck, Math.max(0.01, a));
    music.gain.setValueAtTime(duck, Math.max(0.02, b));
    music.gain.linearRampToValueAtTime(1, Math.max(0.03, b + 0.5));
  }
  synthMusic(off, music, from, to, noise);

  for (const line of timeline.lines) {
    if (line.start < from || line.start >= to) continue;
    const src = off.createBufferSource();
    src.buffer = await off.decodeAudioData(await (await fetch(`/voice/${line.id}.mp3`)).arrayBuffer());
    src.connect(shelf);
    src.start(line.start - from);
  }

  const fx = off.createGain();
  fx.gain.value = 0.9;
  fx.connect(master);
  for (const cue of cues) {
    if (cue.t < from || cue.t >= to) continue;
    sfx(off, fx, cue, cue.t - from, noise);
  }

  // fecha em silêncio
  output.gain.setValueAtTime(0.85, Math.max(0, to - from - 1.6));
  output.gain.linearRampToValueAtTime(0, to - from - 0.05);
  return off.startRendering();
}

async function encodeAudio(buffer, muxer) {
  const encoder = new AudioEncoder({
    output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
    error: (e) => { window.renderError = String(e); console.error(e); },
  });
  encoder.configure({ codec: 'mp4a.40.2', sampleRate: 48000, numberOfChannels: 2, bitrate: 160000 });
  const size = 2048;
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);
  for (let i = 0; i < buffer.length; i += size) {
    const n = Math.min(size, buffer.length - i);
    const data = new Float32Array(n * 2);
    data.set(left.subarray(i, i + n), 0);
    data.set(right.subarray(i, i + n), n);
    const frame = new AudioData({ format: 'f32-planar', sampleRate: 48000, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round((i / 48000) * 1e6), data });
    encoder.encode(frame);
    frame.close();
  }
  await encoder.flush();
}

boot().catch((e) => {
  console.error(e);
  window.bootError = String(e);
  status(`erro: ${e.message}`);
});
