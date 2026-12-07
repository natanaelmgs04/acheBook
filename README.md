# acheBook

Sua biblioteca, física e digital, num lugar só. O acheBook junta os livros de papel (vindos de uma planilha) e os livros digitais de uma pasta do computador numa busca só, com capas. A busca diz na hora se você tem o livro, e a busca por IA ajuda quando você não lembra o título.

Esta primeira versão roda no próprio computador, para uma pessoa (feita para o vovô). Nada sai da máquina, a não ser as consultas de capas pelo ISBN e, se estiver ligada, a pergunta à IA.

## Para o vovô: abrir com dois cliques

1. Instale o [Node.js](https://nodejs.org/pt) (versão LTS), uma vez só.
2. Clique duas vezes em **Criar atalho na Área de Trabalho.bat**, uma vez só.
3. Daí em diante, é só clicar no ícone **acheBook** da Área de Trabalho. O navegador abre na biblioteca.

Uma janelinha minimizada chamada "acheBook" fica aberta enquanto o programa está ligado. Fechá-la desliga o acheBook.

## Como a busca responde

Acima da caixa de busca dá para escolher onde procurar: **Tudo**, **Título**, **Autor**, **Assunto**, **Editora** ou **ISBN**.

- **Autor** nunca é uma busca exata: traz todos os livros daquele autor (“Você tem 4 livros de C. S. Lewis.”).
- **Título**, **Assunto**, **Editora** e **ISBN** podem achar o livro exato (“Sim, você tem “O Peregrino”.”) ou só parecidos (“Nenhum com esse título exato, mas achei 2 parecidos.”). Os exatos aparecem primeiro, com um marca-página.
- **Descrever** usa a IA para quando você não lembra o título.

## Primeiros passos dentro do app

- **Trazer livros** traz a planilha (`.xlsx` ou `.csv`). As colunas são reconhecidas pelo nome: título e subtítulo (separados por `:`), autoria, dados de publicação (editora, cidade, ano), descrição física (edição, páginas, volume) e ISBN. A coluna de assunto também entra.
- **Trazer livros** também lê a pasta dos livros digitais (PDF, EPUB, MOBI, DOC e outros). Subpastas viram assuntos e o nome do arquivo vira autor e título. Nada é movido nem apagado.
- As capas chegam sozinhas pelo ISBN; cada PDF ganha a primeira página como capa.
- **Ajustes** liga a busca por IA, completa capas que faltam e exporta tudo para planilha.

Para experimentar sem a planilha de verdade, use `samples/biblioteca-do-vovo.xlsx` (26 livros de literatura cristã) e a pasta `samples/digitais` (11 clássicos cristãos de domínio público).

## Busca por IA (Gemini ou Claude)

Crie um arquivo `.env` na pasta do acheBook (há um modelo em `.env.example`) com uma das chaves:

```
GEMINI_API_KEY=sua-chave
# ou
ANTHROPIC_API_KEY=sua-chave
```

A chave também pode ser colada em Configurações. O `.env` nunca vai para o Git.

## Para quem desenvolve

```
npm install
npm start        # http://localhost:4321
npm test
```

- Node 22.13 ou mais novo (usa o `node:sqlite` embutido, com busca FTS5 sem acentos).
- O catálogo fica em `data/achebook.db` e as capas em `data/covers`. Outra pasta: variável `ACHEBOOK_DATA`. Outra porta: `PORT`.
- `server/` tem a API (Express 5), a importação, as capas e a IA; `public/` tem a página de apresentação (`/`) e o app (`/app`).
- Marca e paleta "Tinta e marca-página" em `public/css/brand.css`; decisões de produto em `docs/`.

## O vídeo de apresentação

O vídeo da página inicial é feito em código, em `video/`, do mesmo jeito do trailer do SimuladorDeVida: cenas em canvas, locução em português (Edge TTS) e trilha sintetizada.

```
cd video
npm install
python build_narration.py   # locução e linha do tempo (precisa de: pip install edge-tts)
npm run studio              # http://127.0.0.1:5299
```

No navegador do estúdio, `await render()` grava `out/achebook-trailer-1080.mp4` e `-720.mp4`, e `await savePoster(38.4, 'achebook-poster.jpg')` grava a capa. Copie os três para `public/video/`. As telas usadas ficam em `video/public/shots/`.
