// Busca por IA: a pessoa escreve do jeito que lembra ("aquele do Jorge Amado que se passa na Bahia")
// e a IA escolhe, no catálogo dela, os livros que mais combinam, com o motivo.
// Funciona com uma chave da Anthropic (Claude, começa com sk-ant-) ou do Google (Gemini, começa com AIza).
// O provedor é reconhecido pela própria chave.
import Anthropic from '@anthropic-ai/sdk';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const MODEL = 'claude-opus-5-5';
let client = null;
let clientKey = null;

const envGemini = () => (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();

// Chaves da Anthropic começam com sk-ant-; qualquer outra é tratada como do Google (AIza…, AQ.…)
export function providerOf(key) {
  if (key) return /^sk-ant-/.test(key.trim()) ? 'claude' : 'gemini';
  if (envGemini() && !process.env.ANTHROPIC_API_KEY) return 'gemini';
  return 'claude';
}

// Chave salva pela tela de Configurações (fica só no banco local) ou credencial do ambiente.
export function aiAvailable(savedKey) {
  if (envGemini()) return true;
  return Boolean(savedKey || process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN
    || fs.existsSync(path.join(os.homedir(), '.config', 'anthropic')));
}

function getClient(savedKey) {
  if (!client || clientKey !== (savedKey || null)) {
    client = savedKey ? new Anthropic({ apiKey: savedKey }) : new Anthropic();
    clientKey = savedKey || null;
  }
  return client;
}

const SCHEMA = {
  type: 'object',
  properties: {
    resposta: { type: 'string', description: 'Uma ou duas frases em português, calorosas e simples, dirigidas à pessoa.' },
    livros: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          motivo: { type: 'string', description: 'Por que este livro combina com o pedido, em até 15 palavras.' },
        },
        required: ['id', 'motivo'],
        additionalProperties: false,
      },
    },
  },
  required: ['resposta', 'livros'],
  additionalProperties: false,
};

const SYSTEM = `Você é o acheBook, o assistente da biblioteca pessoal de uma pessoa idosa.
Ela descreve um livro como lembra dele: por assunto, por um pedaço do título, pelo autor com o nome errado,
pela cor da capa, por onde guardou, ou pede sugestões ("algo leve para ler hoje").
Escolha no CATÁLOGO abaixo os livros que melhor atendem ao pedido, do mais provável ao menos provável (no máximo 12).
Use o que você sabe sobre as obras (enredo, época, temas) além dos dados do catálogo.
Nunca invente livros que não estão no catálogo; use apenas ids que existem.
Se nada combinar, devolva a lista vazia e explique com gentileza o que a pessoa pode tentar.
Cada linha do catálogo: id | tipo | título | autores | ano | editora | assuntos | onde está`;

export function catalogText(books) {
  return books
    .map((b) => [b.id, b.kind === 'digital' ? 'digital' : 'físico', [b.title, b.subtitle].filter(Boolean).join(': '), b.authors || '', b.year || '', b.publisher || '', b.subjects || '', b.kind === 'digital' ? (b.file_type || '') : (b.location || '')].join(' | '))
    .join('\n');
}

export async function aiSearch(books, question, savedKey = null) {
  const known = new Set(books.map((b) => b.id));
  const key = savedKey?.trim() || (!process.env.ANTHROPIC_API_KEY ? envGemini() : null) || null;
  const data = providerOf(key) === 'gemini' ? await askGemini(books, question, key) : await askClaude(books, question, key);
  data.livros = (data.livros || []).filter((l) => known.has(l.id));
  return data;
}

async function askClaude(books, question, savedKey) {
  const response = await getClient(savedKey).beta.messages.create({
    model: MODEL,
    max_tokens: 4000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
    system: [
      { type: 'text', text: SYSTEM },
      // O catálogo muda pouco: fica em cache entre uma busca e outra
      { type: 'text', text: `CATÁLOGO:\n${catalogText(books)}`, cache_control: { type: 'ephemeral' } },
    ],
    messages: [{ role: 'user', content: question }],
  });
  if (response.stop_reason === 'refusal') {
    return { resposta: 'Não consegui ajudar com esse pedido. Tente descrever o livro de outro jeito.', livros: [] };
  }
  const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  let data;
  try { data = JSON.parse(text); } catch { data = { resposta: 'Não entendi bem. Pode tentar de novo com outras palavras?', livros: [] }; }
  return data;
}

// ---------- Gemini (API REST do Google AI Studio) ----------
const GEMINI = 'https://generativelanguage.googleapis.com/v1beta';
let geminiModels = null;
let geminiPreferred = null;

// Lista os modelos Flash que a chave enxerga, do mais novo para o mais antigo (os nomes mudam a cada versão).
// Se um estiver sobrecarregado, a busca tenta o seguinte.
async function geminiCandidates(key) {
  if (geminiModels) return geminiModels;
  try {
    const r = await fetch(`${GEMINI}/models?pageSize=200`, { headers: { 'x-goog-api-key': key }, signal: AbortSignal.timeout(15000) });
    const j = await r.json();
    const names = (j.models || [])
      .filter((m) => (m.supportedGenerationMethods || ['generateContent']).includes('generateContent'))
      .map((m) => m.name.replace(/^models\//, ''));
    const rank = (n) => {
      const m = n.match(/^gemini-(\d+(?:\.\d+)?)-flash(-lite)?$/);
      return m ? parseFloat(m[1]) * 10 - (m[2] ? 1 : 0) : -1;
    };
    const list = names.filter((n) => rank(n) >= 0).sort((a, b) => rank(b) - rank(a)).slice(0, 4);
    geminiModels = list.length ? list : ['gemini-flash-latest'];
  } catch {
    return ['gemini-flash-latest'];
  }
  return geminiModels;
}

// Ao abrir o acheBook, testa os modelos em paralelo e deixa o mais rápido como preferido,
// para a primeira busca da pessoa não esperar um modelo congestionado.
export async function warmUpAI(savedKey) {
  const key = savedKey?.trim() || envGemini();
  if (!key || providerOf(key) !== 'gemini') return;
  const models = await geminiCandidates(key);
  geminiPreferred = await Promise.any(models.map(async (model) => {
    const r = await fetch(`${GEMINI}/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      signal: AbortSignal.timeout(20000),
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'ok' }] }], generationConfig: { maxOutputTokens: 400 } }),
    });
    if (!r.ok) throw new Error(String(r.status));
    return model;
  })).catch(() => null);
}

const GEMINI_SCHEMA = {
  type: 'OBJECT',
  properties: {
    resposta: { type: 'STRING' },
    livros: { type: 'ARRAY', items: { type: 'OBJECT', properties: { id: { type: 'INTEGER' }, motivo: { type: 'STRING' } }, required: ['id', 'motivo'] } },
  },
  required: ['resposta', 'livros'],
};

async function askGemini(books, question, key) {
  const all = await geminiCandidates(key);
  // O último modelo que respondeu bem vai primeiro
  const models = geminiPreferred && all.includes(geminiPreferred) ? [geminiPreferred, ...all.filter((m) => m !== geminiPreferred)] : all;
  let last;
  for (const [i, model] of models.entries()) {
    try {
      const out = await askGeminiModel(model, books, question, key);
      geminiPreferred = model;
      return out;
    } catch (e) {
      if (e.name === 'TimeoutError' || e.name === 'AbortError') e = Object.assign(new Error('O Gemini está demorando demais agora. Tente de novo em alguns instantes.'), { status: 504, retry: true });
      last = e;
      if (!e.retry) throw e;
      await new Promise((r) => setTimeout(r, 800 + i * 700));
    }
  }
  throw last;
}

async function askGeminiModel(model, books, question, key) {
  const r = await fetch(`${GEMINI}/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    signal: AbortSignal.timeout(25000),
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: `${SYSTEM}

CATÁLOGO:
${catalogText(books)}` }] },
      contents: [{ role: 'user', parts: [{ text: question }] }],
      generationConfig: {
        responseMimeType: 'application/json', responseSchema: GEMINI_SCHEMA,
        ...(/gemini-3/.test(model) ? { thinkingConfig: { thinkingLevel: 'low' } } : {}),
      },
    }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = j.error?.message || `erro ${r.status}`;
    const keyProblem = r.status === 400 && /key/i.test(msg) || r.status === 401 || r.status === 403;
    throw Object.assign(new Error(keyProblem ? 'A chave do Gemini não foi aceita. Confira se ela foi colada inteira no arquivo .env ou em Configurações.' : 'O Gemini está ocupado agora. Tente de novo em alguns instantes.'), { status: 502, retry: !keyProblem && (r.status === 429 || r.status >= 500 || r.status === 404) });
  }
  const text = j.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
  try { return JSON.parse(text); } catch { return { resposta: 'Não entendi bem. Pode tentar de novo com outras palavras?', livros: [] }; }
}
