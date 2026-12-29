# acheBook

Sua biblioteca, física e digital, num lugar só. O acheBook junta os livros de papel (vindos de uma planilha) e os livros digitais de uma pasta do computador numa busca só, com capas. A busca diz na hora se você tem o livro, e a busca por IA ajuda quando você não lembra o título.

Esta primeira versão roda no próprio computador, para uma pessoa (feita para o vovô). Nada sai da máquina, a não ser as consultas de capas pelo ISBN e, se estiver ligada, a pergunta à IA.

## Para o vovô: um zip, dois cliques

Monte o pacote neste computador (leva o Node.js junto, então o computador do vovô não precisa instalar nada):

```
powershell -ExecutionPolicy Bypass -File scripts\empacotar.ps1 -ComChave
```

Sai `dist\acheBook-para-o-vovo.zip`. Sem `-ComChave`, a chave da IA não vai junto e pode ser colada depois em **Ajustes**. Com ela, quem receber o zip recebe a chave: mande só para o vovô.

No computador dele: extrair o zip e clicar duas vezes em **Instalar acheBook**. Aparece o atalho **acheBook** na Área de Trabalho e a estante abre no navegador, sem janela preta. Na primeira vez, o acheBook pergunta onde estão a planilha e a pasta. Os livros e ajustes ficam em `%APPDATA%\acheBook`; para atualizar o programa, é só instalar um zip novo por cima.

Neste computador, para desenvolver, **Iniciar acheBook.bat** continua funcionando (precisa do Node.js instalado).

## Como a busca responde

Acima da caixa de busca dá para escolher onde procurar: **Tudo**, **Título**, **Autor**, **Assunto**, **Editora** ou **ISBN**.

- **Autor**, **Assunto** e **Editora** juntam vários livros: “Você tem 4 livros de C. S. Lewis.”, “Você tem 3 livros sobre oração.”
- **Título** e **ISBN** podem achar o livro exato (“Sim, você tem “O Peregrino”.”) ou só parecidos (“Nenhum com esse título exato, mas achei 2 parecidos.”). Os exatos aparecem primeiro, com um marca-página.
- **Descrever** usa a IA para quando você não lembra o título.

## A planilha e a pasta são a fonte

- Em **Planilha e pasta**, escolha a planilha dos livros de papel (`.xlsx` ou `.csv`) e a pasta dos livros digitais. A escolha abre a janela normal do Explorador de Arquivos do Windows, então vale qualquer lugar: OneDrive, Google Drive, Dropbox, outra nuvem sincronizada, outro disco, pendrive ou pasta de rede. As colunas são reconhecidas pelo nome: título e subtítulo (separados por `:`), autoria, dados de publicação (editora, cidade, ano), descrição física (edição, páginas, volume), ISBN e assunto. Na pasta, subpastas viram assuntos e o nome do arquivo vira autor e título.
- O acheBook fica de olho nas duas. Mudou a planilha no Excel ou pôs um PDF na pasta? A estante se atualiza sozinha em poucos segundos. Linha apagada ou arquivo tirado da pasta também sai da estante.
- **Adicionar livro** grava pelo próprio acheBook: um livro de papel vira uma linha nova na planilha (antes de mexer, uma cópia da planilha é guardada em `copias-da-planilha`, dentro da pasta de dados); um livro digital é copiado para a pasta com o nome "Autor - Título (Ano)", na subpasta escolhida. Se a planilha estiver aberta no Excel, o acheBook pede para fechá-la antes.
- **Corrigir** e **Excluir**, na ficha do livro, mudam a linha da planilha (com cópia antes) ou o arquivo da pasta. O arquivo excluído vai para `livros-excluidos`, na pasta de dados, e pode ser posto de volta. Mudar direto na planilha ou na pasta também vale. Capas, favoritos e o que veio da internet ficam guardados no acheBook.
- As capas chegam sozinhas pelo ISBN; cada PDF ganha a primeira página como capa.
- **Ajustes** liga a busca por IA, completa capas que faltam e exporta tudo para planilha.

Para experimentar sem a planilha de verdade, use `samples/biblioteca-do-vovo.xlsx` (26 livros de literatura cristã) e a pasta `samples/digitais` (11 clássicos cristãos de domínio público).

## No tablet (Android)

O aplicativo `acheBook-tablet.apk` mostra a mesma estante no tablet, com leitor de PDF, EPUB e TXT, e adiciona, corrige e exclui livros. Ele conversa com o acheBook aberto no computador, pelo Wi-Fi da casa. Com o computador desligado, dá para consultar a estante e ler os livros já baixados.

1. No computador: **Ajustes**, "Ler no tablet", **Ligar um tablet**. Aparece um código de seis números. Se o Windows perguntar, permita o acesso em redes privadas.
2. No tablet: abrir o acheBook e digitar o código. Só é preciso uma vez.

O acesso pela rede (porta 4322) só existe depois de ligado em Ajustes, e só para tablets que usaram um código. A tela do computador continua fechada para a rede.

Para montar o APK (JDK e Android SDK com `build-tools` e `platforms;android-36`): `node scripts/montar-apk.mjs`, que grava `dist/acheBook-tablet.apk`. A chave de assinatura fica fora do projeto, em `~/Android/chave-acheBook`. Guarde uma cópia: sem ela, o Android não aceita uma versão nova por cima da instalada.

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
