// Dá ao computador um nome fixo na rede de casa: http://achebook.local:4322
// O número do computador (IP) muda quando o roteador quer; o nome continua o mesmo, e o tablet já sabe
// perguntar por ele (mDNS, o mesmo que as impressoras usam). Responde só por este nome.
import dgram from 'node:dgram';
import os from 'node:os';

export const HOME_NAME = 'achebook.local';
const GROUP = '224.0.0.251';
const PORT = 5353;
const TTL = 120;
const A = 1;
const AAAA = 28;
const ANY = 255;
const NSEC = 47;

const encode = (name) => Buffer.concat([...name.split('.').map((p) => Buffer.concat([Buffer.from([p.length]), Buffer.from(p)])), Buffer.from([0])]);
const NAME = encode(HOME_NAME);
const u16 = (...n) => { const b = Buffer.alloc(n.length * 2); n.forEach((v, i) => b.writeUInt16BE(v, i * 2)); return b; };
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };

function readName(msg, at) {
  const parts = [];
  let end = null;
  for (let jumps = 0; jumps < 20;) {
    const n = msg[at];
    if (n === undefined) return null;
    if (n === 0) return { name: parts.join('.').toLowerCase(), end: end ?? at + 1 };
    if ((n & 0xc0) === 0xc0) { if (at + 1 >= msg.length) return null; end ??= at + 2; at = msg.readUInt16BE(at) & 0x3fff; jumps++; continue; }
    parts.push(msg.toString('latin1', at + 1, at + 1 + n));
    at += n + 1;
  }
  return null;
}

// Pergunta que chegou da rede -> resposta (ou null, se não é para nós). legacy: quem pergunta por fora da porta 5353.
export function answer(msg, ip, legacy) {
  if (msg.length < 12 || msg.readUInt16BE(2) & 0x8000 || !ip) return null;
  let at = 12;
  let asked = null;
  for (let i = Math.min(msg.readUInt16BE(4), 20); i > 0; i--) {
    const q = readName(msg, at);
    if (!q || q.end + 4 > msg.length) return null;
    const type = msg.readUInt16BE(q.end);
    if (q.name === HOME_NAME && [A, AAAA, ANY].includes(type) && (!asked || type !== AAAA)) asked = { type, unicast: Boolean(msg.readUInt16BE(q.end + 2) & 0x8000) };
    at = q.end + 4;
  }
  if (!asked) return null;
  const cls = legacy ? 1 : 0x8001;
  const ttl = u32(legacy ? 10 : TTL);
  // Para quem pede IPv6, diz logo que só existe IPv4, senão o aparelho fica esperando
  const record = asked.type === AAAA
    ? Buffer.concat([NAME, u16(NSEC, cls), ttl, u16(NAME.length + 3), NAME, Buffer.from([0, 1, 0x40])])
    : Buffer.concat([NAME, u16(A, cls), ttl, u16(4), Buffer.from(ip.split('.').map(Number))]);
  const question = legacy ? Buffer.concat([NAME, u16(asked.type, 1)]) : Buffer.alloc(0);
  return { unicast: legacy || asked.unicast, data: Buffer.concat([u16(legacy ? msg.readUInt16BE(0) : 0, 0x8400, legacy ? 1 : 0, 1, 0, 0), question, record]) };
}

const toInt = (ip) => ip.split('.').reduce((n, p) => ((n << 8) | +p) >>> 0, 0);
const ours = () => Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.'));
// O nosso endereço na mesma rede de quem perguntou
const facing = (from) => ours().find((i) => ((toInt(i.address) ^ toInt(from)) & toInt(i.netmask)) === 0)?.address;

export function openName({ fallback = async () => null } = {}) {
  const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  const joined = new Set();
  let closed = false;
  // Refaz de tempos em tempos: o computador pode ligar antes do Wi-Fi ou trocar de rede
  const join = () => {
    const now = new Set(ours().map((i) => i.address));
    for (const a of joined) if (!now.has(a)) joined.delete(a);
    for (const a of now) if (!joined.has(a)) try { socket.addMembership(GROUP, a); joined.add(a); } catch { /* tenta na próxima */ }
  };
  const timer = setInterval(join, 15000);
  timer.unref();
  const close = () => { if (closed) return; closed = true; clearInterval(timer); try { socket.close(); } catch { /* já fechou */ } };
  socket.on('error', close); // sem o nome, o endereço em números continua funcionando
  socket.on('message', async (msg, from) => {
    try {
      const legacy = from.port !== PORT;
      if (!answer(msg, '0.0.0.0', legacy)) return;
      const ip = facing(from.address) || (await fallback());
      const r = answer(msg, ip, legacy);
      if (!r || closed) return;
      if (!r.unicast) socket.setMulticastInterface(ip);
      socket.send(r.data, from.port, r.unicast ? from.address : GROUP);
    } catch { /* pergunta malformada ou rede caiu: ignora */ }
  });
  socket.bind(PORT, '0.0.0.0', join);
  return { close };
}
