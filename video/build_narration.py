"""Gera a locução do vídeo do acheBook e a linha do tempo (public/voice/*.mp3 e src/timeline.json).

Mesmo processo do trailer do SimuladorDeVida: voz neural do Edge TTS em pt-BR.
`say` é o que o sintetizador lê; `text` é o que aparece na tela.
Uso, dentro de video/:  python build_narration.py
"""
import asyncio
import json
import os

import edge_tts

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, 'public', 'voice')
VOICE = {'voice': 'pt-BR-FranciscaNeural', 'rate': '-4%', 'pitch': '+0Hz'}

# id, cena, respiro antes da fala (s), texto, (leitura, se diferente)
LINES = [
    ('open', 'open', 1.4, 'Uma vida inteira cabe numa estante.'),
    ('spread', 'spread', 0.9, 'E em mais uma. E numa pasta esquecida no computador.'),
    ('lost', 'lost', 0.7, 'Até o dia em que você precisa de um livro, e ele some.'),
    ('brand', 'brand', 1.0, 'O acheBook junta tudo num lugar só.', 'O átche Búk junta tudo num lugar só.'),
    ('import', 'import', 0.8, 'Traga a planilha e a pasta dos digitais. As capas chegam sozinhas.'),
    ('search', 'search', 0.9, 'Digite do jeito que lembrar, e ele mostra na hora se você tem o livro.'),
    ('ai', 'ai', 0.9, 'Esqueceu o título? Descreva. A inteligência artificial acha para você.'),
    ('open2', 'digital', 0.8, 'E o livro digital abre com um clique.'),
    ('end', 'end', 1.1, 'acheBook. Sua biblioteca inteira, num lugar só.', 'átche Búk. Sua biblioteca inteira, num lugar só.'),
]
TAIL = 3.6


async def synth(line_id, say):
    path = os.path.join(OUT, f'{line_id}.mp3')
    for attempt in range(8):
        com = edge_tts.Communicate(say, VOICE['voice'], rate=VOICE['rate'], pitch=VOICE['pitch'], boundary='WordBoundary')
        audio, words = bytearray(), []
        try:
            async for chunk in com.stream():
                if chunk['type'] == 'audio':
                    audio += chunk['data']
                elif chunk['type'] == 'WordBoundary':
                    words.append({'w': chunk['text'], 't': round(chunk['offset'] / 1e7, 3), 'e': round((chunk['offset'] + chunk['duration']) / 1e7, 3)})
            if words:
                break
        except edge_tts.exceptions.NoAudioReceived:
            pass
        print('nova tentativa', line_id, attempt + 1)
        await asyncio.sleep(4 + attempt * 3)
    else:
        raise RuntimeError(f'sem áudio para {line_id}')
    with open(path, 'wb') as f:
        f.write(audio)
    return words


async def main():
    os.makedirs(OUT, exist_ok=True)
    t = 0.0
    lines, scenes = [], {}
    for line_id, scene, gap, text, *rest in LINES:
        words = await synth(line_id, rest[0] if rest else text)
        t += gap
        dur = words[-1]['e']
        lines.append({'id': line_id, 'scene': scene, 'start': round(t, 3), 'dur': round(dur, 3), 'text': text,
                      'words': [{**w, 't': round(t + w['t'], 3), 'e': round(t + w['e'], 3)} for w in words]})
        if scene not in scenes:
            scenes[scene] = round(t - gap, 3)
        t += dur
    data = {'duration': round(t + TAIL, 3), 'lines': lines, 'scenes': scenes}
    with open(os.path.join(ROOT, 'src', 'timeline.json'), 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
    print('duração', data['duration'], scenes)
    for line in lines:
        print(f"{line['start']:7.2f} {line['dur']:5.2f} {line['id']:6} {' | '.join(w['w'] for w in line['words'])[:120]}")


asyncio.run(main())
