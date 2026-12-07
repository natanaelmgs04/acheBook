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
    ('Clássicos da fé', 'Agostinho de Hipona - Confissões (398)', 'Confissões', 'Agostinho de Hipona', 398, '#3B1F2B', '#C8A45A',
     'A história de uma alma inquieta que só encontra descanso em Deus.'),
    ('Clássicos da fé', 'Tomás de Kempis - A Imitação de Cristo (1418)', 'A Imitação de Cristo', 'Tomás de Kempis', 1418, '#1F2A4A', '#C8A45A',
     'Conselhos breves para seguir a Cristo no dia a dia, lidos há seis séculos.'),
    ('Clássicos da fé', 'John Bunyan - O Peregrino (1678)', 'O Peregrino', 'John Bunyan', 1678, '#2E4A3B', '#D9B871',
     'A jornada de Cristão da Cidade da Destruição até a Cidade Celestial.'),
    ('Clássicos da fé', 'Blaise Pascal - Pensamentos (1670)', 'Pensamentos', 'Blaise Pascal', 1670, '#E6DCC6', '#6E2230',
     'Fragmentos de um matemático sobre a grandeza e a miséria do homem diante de Deus.'),
    ('Devocionais', 'Charles Spurgeon - Dia a Dia com Spurgeon, Manhã (1865)', 'Dia a Dia com Spurgeon', 'Charles H. Spurgeon', 1865, '#6E2230', '#E9DFC8',
     'Uma meditação para cada manhã do ano, do príncipe dos pregadores.'),
    ('Devocionais', 'Irmão Lourenço - A Prática da Presença de Deus (1692)', 'A Prática da Presença de Deus', 'Irmão Lourenço', 1692, '#B0782C', '#1B1F3B',
     'As conversas e cartas de um irmão cozinheiro que aprendeu a orar entre as panelas.'),
    ('Teologia', 'G. K. Chesterton - Ortodoxia (1908)', 'Ortodoxia', 'G. K. Chesterton', 1908, '#1C1C22', '#C8A45A',
     'Como um jornalista cético descobriu que a fé cristã explicava o mundo melhor que tudo.'),
    ('Teologia', 'Martinho Lutero - Catecismo Menor (1529)', 'Catecismo Menor', 'Martinho Lutero', 1529, '#33415C', '#E9DFC8',
     'Os Dez Mandamentos, o Credo e o Pai-Nosso explicados para a família.'),
    ('Sermões', 'Padre Antônio Vieira - Sermão da Sexagésima (1655)', 'Sermão da Sexagésima', 'Padre Antônio Vieira', 1655, '#1F5C5A', '#E9DFC8',
     'O sermão sobre a semente e o semeador, e sobre como se deve pregar.'),
    ('Sermões', 'Jonathan Edwards - Pecadores nas Mãos de um Deus Irado (1741)', 'Pecadores nas Mãos de um Deus Irado', 'Jonathan Edwards', 1741, '#4B2A44', '#D9B871',
     'O sermão que marcou o Primeiro Grande Despertamento na Nova Inglaterra.'),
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
    # capa: encadernação de tecido com filetes dourados, como um livro de verdade
    c.setFillColor(HexColor(bg)); c.rect(0, 0, W, H, stroke=0, fill=1)
    c.setFillColor(HexColor('#000000')); c.setFillAlpha(0.18); c.rect(0, 0, 14, H, stroke=0, fill=1); c.setFillAlpha(1)
    c.setStrokeColor(HexColor(accent)); c.setLineWidth(1.2)
    c.rect(30, 30, W - 60, H - 60, stroke=1, fill=0)
    c.setLineWidth(0.5); c.rect(36, 36, W - 72, H - 72, stroke=1, fill=0)
    c.setFillColor(HexColor(accent))
    c.setFont('Helvetica', 9); c.drawCentredString(W / 2, H - 78, author.upper())
    lines = wrap(c, title, 'Times-Bold', 30, W - 110)
    y = H * 0.58 + (len(lines) - 1) * 17
    for line in lines:
        c.setFont('Times-Bold', 30); c.drawCentredString(W / 2, y, line); y -= 36
    c.setLineWidth(0.8); c.line(W / 2 - 30, y + 6, W / 2 + 30, y + 6)
    c.setFillColor(ink)
    y -= 22
    for line in wrap(c, blurb, 'Times-Italic', 11, W - 120):
        c.setFont('Times-Italic', 11); c.drawCentredString(W / 2, y, line); y -= 15
    c.setFillColor(HexColor(accent)); c.setFont('Helvetica', 9); c.drawCentredString(W / 2, 54, str(year))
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
    os.makedirs(os.path.join(OUT, 'Hinos'), exist_ok=True)
    for b in BOOKS:
        print(make(*b))
    with open(os.path.join(OUT, 'Hinos', 'Sarah Poulton Kalley - Salmos e Hinos (1861).txt'), 'w', encoding='utf-8') as f:
        f.write('Salmos e Hinos — Sarah Poulton Kalley (1861)\nO primeiro hinário evangélico em português. Obra em domínio público. Arquivo de exemplo do acheBook.\n')
    print('ok')
