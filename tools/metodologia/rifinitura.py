# Rifinitura del PDF stampato da Chromium:
# 1) segnalibri ricostruiti dall'indice (Chromium attacca il numero al titolo e ne ripete alcuni);
# 2) dati del documento (autore, argomento, parole chiave).
# Struttura accessibile, lingua e pagine restano quelle di Chromium.
import json, os, re, sys
from pypdf import PdfReader, PdfWriter
from pypdf.generic import Fit, NameObject

pdf, indice = sys.argv[1], sys.argv[2]
entries = json.load(open(indice, encoding='utf-8'))
r = PdfReader(pdf)
root = r.trailer['/Root']
prima = {k: (k in root) for k in ('/Lang', '/StructTreeRoot', '/MarkInfo')}

# segnalibri di Chromium, in ordine: (titolo grezzo, pagina, sinistra, alto)
raw = []
def walk(items):
    for it in items:
        if isinstance(it, list):
            walk(it)
        else:
            raw.append((it.title, r.get_destination_page_number(it), it.left, it.top))
walk(r.outline)
key = lambda s: re.sub(r'\s+', '', s)

def trova(start, title, page):
    for i in range(start, len(raw)):
        t, p, _, _ = raw[i]
        if p == page and key(title) in key(t):
            return i
    raise SystemExit(f'segnalibro non trovato: {title} (pagina {page + 1})')

w = PdfWriter(clone_from=r)
if '/Outlines' in w._root_object:
    del w._root_object['/Outlines']
i = trova(0, 'Indice', 1)
w.add_outline_item('Indice', 1, fit=Fit.xyz(raw[i][2], raw[i][3], None))
part = chap = None
pos = i + 1
for e in entries:
    page = e['page'] - 1
    i = trova(pos, e['title'], page)
    pos = i + 1
    fit = Fit.xyz(raw[i][2], raw[i][3], None)
    if e['level'] == 0:
        part = w.add_outline_item(f"{e['num']} · {e['title']}", page, fit=fit, is_open=True)
        chap = None
    elif e['level'] == 1:
        chap = w.add_outline_item(f"{e['num']} {e['title']}", page, parent=part, fit=fit, is_open=False)
    else:
        w.add_outline_item(f"{e['num']} {e['title']}", page, parent=chap, fit=fit)
w._root_object[NameObject('/PageMode')] = NameObject('/UseOutlines')

w.add_metadata({
    '/Title': 'Condizioni della roccia — metodologia',
    '/Author': 'Lorenzo Di Tullio',
    '/Subject': 'Come la guida «Arrampicare nei Monti Martani» calcola le condizioni della roccia: '
                'flusso dei dati, uso delle stazioni meteo, formule e valori di controllo. '
                'Calcolo delle condizioni con il metodo di Grip Conditions.',
    '/Keywords': 'arrampicata; condizioni della roccia; Grip Conditions; Open-Meteo; MeteoHub; '
                 'stazioni meteo; Monti Martani; metodologia',
})
tmp = pdf + '.tmp'
with open(tmp, 'wb') as f:
    w.write(f)
os.replace(tmp, pdf)

r2 = PdfReader(pdf)
root2 = r2.trailer['/Root']
assert {k: (k in root2) for k in prima} == prima
assert len(r2.pages) == len(r.pages)
n = 0
def conta(items):
    global n
    for it in items:
        if isinstance(it, list):
            conta(it)
        else:
            n += 1
conta(r2.outline)
assert n == len(entries) + 1, (n, len(entries))
print(f'rifinitura: {n} segnalibri, lingua {root2.get("/Lang")}, {len(r2.pages)} pagine, dati del documento aggiunti')
