"""Gera samples/digitais/: uma pasta de livros digitais de exemplo (obras em domínio público),
com capa colorida na primeira página e metadados de título/autor, para testar o acheBook.
Uso: python scripts/build_sample_pdfs.py
"""
import os
from reportlab.lib.colors import HexColor
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import A5

OUT = os.path.join(os.path.dirname(__file__), '..', 'samples', 'digitais')

# (subpasta, arquivo, título, autor, ano, cor de fundo, cor de destaque, resumo)
BOOKS = [
    ('Romances', 'Machado de Assis - Quincas Borba (1891)', 'Quincas Borba', 'Machado de Assis', 1891, '#1B1F3B', '#FF6B4A',
     'Rubião herda a fortuna do filósofo Quincas Borba e, com ela, um cão e uma filosofia: ao vencedor, as batatas.'),
    ('Romances', 'José de Alencar - Iracema (1865)', 'Iracema', 'José de Alencar', 1865, '#2EC4A0', '#1B1F3B',
     'A lenda do Ceará: o amor entre a virgem dos lábios de mel e o guerreiro branco Martim.'),
    ('Romances', 'Aluísio Azevedo - O Cortiço (1890)', 'O Cortiço', 'Aluísio Azevedo', 1890, '#FFC857', '#1B1F3B',
     'A vida que fervilha num cortiço do Rio de Janeiro, retratada com a força do naturalismo.'),
    ('Romances', 'Lima Barreto - Triste Fim de Policarpo Quaresma (1915)', 'Triste Fim de Policarpo Quaresma', 'Lima Barreto', 1915, '#FF6B4A', '#F6F1E7',
     'O major Quaresma, patriota sonhador, enfrenta a distância entre o Brasil que ama e o Brasil real.'),
    ('Romances', 'Manuel Antônio de Almeida - Memórias de um Sargento de Milícias (1854)', 'Memórias de um Sargento de Milícias', 'Manuel Antônio de Almeida', 1854, '#3D5A80', '#FFC857',
     'As travessuras de Leonardo no Rio de Janeiro do tempo do rei.'),
    ('Poesia', 'Castro Alves - Os Escravos (1883)', 'Os Escravos', 'Castro Alves', 1883, '#6B2737', '#FFC857',
     'Os poemas abolicionistas do poeta dos escravos, entre eles O Navio Negreiro.'),
    ('Poesia', 'Gonçalves Dias - Primeiros Cantos (1846)', 'Primeiros Cantos', 'Gonçalves Dias', 1846, '#2D6A4F', '#F6F1E7',
     'O livro que traz a Canção do Exílio: minha terra tem palmeiras onde canta o sabiá.'),
    ('Contos', 'Machado de Assis - Papéis Avulsos (1882)', 'Papéis Avulsos', 'Machado de Assis', 1882, '#F6F1E7', '#FF6B4A',
     'Doze contos, entre eles O Alienista, sobre o médico que quis medir a loucura de Itaguaí.'),
    ('Clássicos estrangeiros', 'Eça de Queirós - Os Maias (1888)', 'Os Maias', 'Eça de Queirós', 1888, '#14213D', '#2EC4A0',
     'A saga de três gerações da família Maia na Lisboa do século XIX.'),
    ('Clássicos estrangeiros', 'Camões - Os Lusíadas (1572)', 'Os Lusíadas', 'Luís Vaz de Camões', 1572, '#8C5E2A', '#F6F1E7',
     'A epopeia das navegações portuguesas, em dez cantos de oitava rima.'),
]


def wrap(c, text, font, size, width):
    words, lines, cur = text.split(), [], ''
    for w in words:
        t = (cur + ' ' + w).strip()
        if c.stringWidth(t, font, size) > width:
            lines.append(cur)
            cur = w
        else:
            cur = t
    if cur:
        lines.append(cur)
    return lines


def make(folder, name, title, author, year, bg, accent, blurb):
    os.makedirs(os.path.join(OUT, folder), exist_ok=True)
    path = os.path.join(OUT, folder, name + '.pdf')
    W, H = A5
    c = canvas.Canvas(path, pagesize=A5)
    c.setTitle(title)
    c.setAuthor(author)
    c.setSubject(f'{folder} — obra em domínio público ({year}). Exemplo do acheBook.')
    light = HexColor(bg).red + HexColor(bg).green + HexColor(bg).blue > 2.0
    ink = HexColor('#1B1F3B') if light else HexColor('#F6F1E7')
    # capa
    c.setFillColor(HexColor(bg)); c.rect(0, 0, W, H, stroke=0, fill=1)
    c.setFillColor(HexColor(accent)); c.rect(0, H * 0.62, W, 6, stroke=0, fill=1)
    c.circle(W * 0.82, H * 0.82, 46, stroke=0, fill=1)
    c.setFillColor(ink)
    c.setFont('Helvetica', 11); c.drawString(36, H - 60, author.upper())
    y = H * 0.55
    for line in wrap(c, title, 'Times-BoldItalic', 34, W - 72):
        c.setFont('Times-BoldItalic', 34); c.drawString(36, y, line); y -= 38
    c.setFont('Helvetica', 10)
    for line in wrap(c, blurb, 'Helvetica', 10, W - 72):
        y -= 4; c.drawString(36, y - 14, line); y -= 14
    c.setFont('Helvetica-Bold', 10); c.drawString(36, 40, str(year))
    c.setFont('Helvetica', 9); c.drawRightString(W - 36, 40, 'domínio público')
    c.showPage()
    # página de rosto
    c.setFillColor(HexColor('#1B1F3B'))
    c.setFont('Times-Italic', 22); c.drawCentredString(W / 2, H * 0.6, title[:38])
    c.setFont('Helvetica', 12); c.drawCentredString(W / 2, H * 0.6 - 30, author)
    c.setFont('Helvetica', 9)
    c.drawCentredString(W / 2, 60, 'Arquivo de exemplo gerado para demonstrar o acheBook.')
    c.drawCentredString(W / 2, 46, 'O texto integral desta obra está em domínio público.')
    c.showPage()
    c.save()
    return path


if __name__ == '__main__':
    for b in BOOKS:
        print(make(*b))
    with open(os.path.join(OUT, 'Poesia', 'Olavo Bilac - Via Láctea (1888).txt'), 'w', encoding='utf-8') as f:
        f.write('Via Láctea — Olavo Bilac (1888)\nSonetos. Obra em domínio público. Arquivo de exemplo do acheBook.\n')
    print('ok')
