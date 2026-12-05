# acheBook — rascunho da marca (proposta, ainda não aprovada)

Tirada do que as outras marcas do Natanael já têm em comum:

| Traço comum | match.IA | Meus Produtos Galaxy | acheBook (proposta) |
|---|---|---|---|
| Wordmark em minúsculas com um destaque | `match.IA` em Poppins | Poppins | `ache` em Poppins 600 + `Book` em Instrument Serif itálico |
| Serifa itálica para ênfase | Playfair Display | Instrument Serif | Instrument Serif (títulos e palavras-chave) |
| Sans para texto | Inter | Poppins | Inter (texto) e Poppins (logo, botões) |
| Duas curvas de movimento | ease-out .2,.8,.2,1 e spring .34,1.56,.64,1 | ease .16,1,.3,1 | as mesmas duas do match.IA |
| Gradiente da marca | sálvia → terracota | azul → rosa | verde-garrafa → âmbar |
| Modo claro e escuro | sim | escuro | sim: "papel" de dia, "estante à noite" no escuro |

## Paleta proposta

| Token | Claro | Escuro | Uso |
|---|---|---|---|
| `--paper` | #F7F2E8 | #14120F | fundo |
| `--paper-alt` | #ECE3D2 | #1F1C17 | faixas, cartões |
| `--ink` | #23201B | #F2ECE0 | texto |
| `--bottle` | #1E4D3A | #5FA383 | cor principal (estante, ações) |
| `--amber` | #D98A2B | #F0A848 | destaque, "achei!", foco da busca |
| `--spine-red` | #A8432F | #D2664F | detalhe de lombada, alertas |

Gradiente: `linear-gradient(100deg, var(--bottle), var(--amber))`.

## Tom

"Achei!": direto, caloroso, sem jargão de biblioteconomia. Letras grandes e contraste alto (o primeiro usuário é um senhor). Capas dos livros são o elemento visual principal: estantes que deslizam, lombadas, cartões com a capa em destaque.

## Vídeo

Mesmo pipeline do trailer do SimuladorDeVida: cenas em canvas (kit.js, scenes.js, studio.js), locução Edge TTS `pt-BR-FranciscaNeural` gerada por `build_narration.py`, render no navegador com WebCodecs + mp4-muxer.
