# acheBook v1 — design

## Por quê
O avô do Natanael tem livros físicos (listados numa planilha) e digitais (uma pasta de PDFs e outros arquivos) e não consegue achar o que tem. O acheBook resolve isso para ele primeiro e nasce com marca, página de apresentação e vídeo, para poder virar plataforma depois.

## Para quem (v1)
Só o avô, no computador dele (resposta do Natanael em 2026-12-05). Sem contas e sem servidor na internet.

## Objetivos
- Importar a planilha de físicos (título: subtítulo, autoria, editora, local, ano, edição, páginas, volume, ISBN) e ler a pasta de digitais.
- Catálogo único com CRUD (adicionar, editar, excluir, consultar), físicos e digitais juntos.
- Capas: pelo ISBN (BrasilAPI → Open Library → Google Books); para PDFs, a primeira página.
- Busca instantânea sem IA (título, autor, assunto, editora, ano, ISBN, tolerante a acento e erro de digitação).
- Busca por IA opcional (Claude) para frases soltas, só se houver chave configurada.
- Abrir o arquivo digital direto da ficha; dizer onde está o físico (campo "localização/estante").
- Página de apresentação da marca + vídeo no padrão do trailer do SimuladorDeVida.
- Visual chamativo, capas em destaque, letras grandes e contraste alto.

## Não objetivos (v1)
Contas, nuvem, celular escaneando código de barras, rede social, recomendações, upload de PDFs para servidor.

## Anti-objetivos
- O avô precisar de ajuda técnica para usar no dia a dia.
- Perder ou alterar os arquivos dele: o acheBook só lê a pasta, nunca move nem apaga arquivos.

## Abordagens consideradas
- A) Nuvem com contas e upload: caro, hospeda PDFs de terceiros. Fica para quando virar produto.
- B) Híbrido (site online + pasta lida no navegador): bom para a plataforma futura, demais para um usuário só.
- C) **Escolhida:** local. Node + Express rodando no PC dele, abre no navegador em localhost, com um atalho na área de trabalho. O código fica separado em camadas (dados, importação, busca, interface) para virar B depois sem reescrever.

## Como (decisões minhas, podem ser corrigidas)
- Node + Express + HTML/CSS/JS sem framework (padrão das outras marcas).
- Banco: SQLite (arquivo único, fácil de fazer backup) com busca de texto FTS5.
- Planilha: .xlsx e .csv, com tela de conferência das colunas antes de importar.
- Digitais: varredura da pasta escolhida (PDF, EPUB, MOBI, DOC/DOCX, TXT); título e autor vêm dos metadados do arquivo ou do nome; capa do PDF gerada com pdf.js.
- Capas e dados baixados ficam guardados localmente (funciona offline depois).
- Marca: ver `marca-rascunho.md`.
- Vídeo: canvas + Edge TTS pt-BR-FranciscaNeural + mp4-muxer, em `video/`.

## Em aberto
- Formato real da planilha e caminho da pasta (pedidos ao Natanael).
- Se a busca por IA entra na v1 (precisa de chave da API da Anthropic).
