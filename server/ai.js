// Busca por IA: a pessoa escreve do jeito que lembra ("aquele do Jorge Amado que se passa na Bahia")
// e o Claude escolhe, no catálogo dela, os livros que mais combinam, com o motivo.
// Só funciona com credencial da Anthropic (ANTHROPIC_API_KEY ou `ant auth login`).
import Anthropic from '@anthropic-ai/sdk';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const MODEL = 'claude-opus-5-5';
let client = null;
let clientKey = null;

// Chave salva pela tela de Configurações (fica só no banco local) ou credencial do ambiente.
export function aiAvailable(savedKey) {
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
  data.livros = (data.livros || []).filter((l) => known.has(l.id));
  return data;
}
