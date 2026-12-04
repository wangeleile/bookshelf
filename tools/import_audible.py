#!/usr/bin/env python3
"""Importiert die Audible-Bibliothek (Export der Browser-Erweiterung Audible Library Extractor, .xlsx oder .csv).

Aufruf: python3 tools/import_audible.py ALE-spreadsheet-library.xlsx

- Neue Hörbücher werden angelegt (Sprecher, Laufzeit, Cover, Serie, Klappentext, Fortschritt).
- Ist derselbe Titel schon aus Goodreads da, wird er zum Hörbuch: ein Eintrag pro Werk,
  die Seitenzahl der Printausgabe bleibt als "pages" erhalten.
- Eigene Bewertungen, Kommentare, Lesedaten und Verlauf werden nie überschrieben.
"""
import csv, json, re, sys, unicodedata
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BOOKS = ROOT / 'data' / 'books.json'

CATEGORY_TAGS = {
    'Science Fiction & Fantasy': 'fantasy & scifi', 'Kinder-Hörbücher': 'kinder', 'Krimis & Thriller': 'krimi',
    'Jugendliche & Heranwachsende': 'jugendbuch', 'Gesundheit & Wellness': 'ratgeber', 'Wirtschaft & Karriere': 'sachbuch',
    'Geschichte': 'sachbuch', 'Politik & Sozialwissenschaften': 'sachbuch', 'Bildung & Lernen': 'sachbuch',
    'Kunst & Unterhaltung': 'sachbuch',
}


def norm(s):
    s = (s or '').lower().replace('ä', 'ae').replace('ö', 'oe').replace('ü', 'ue').replace('ß', 'ss')
    s = unicodedata.normalize('NFKD', s).encode('ascii', 'ignore').decode()
    return re.sub(r'[^a-z0-9]+', ' ', s).strip()


def slug(s):
    return norm(s).replace(' ', '-')[:60] or 'eintrag'


def rows(path):
    if path.endswith('.xlsx'):
        import openpyxl
        ws = openpyxl.load_workbook(path, read_only=True).worksheets[0]
        it = ws.iter_rows(values_only=True)
        head = [str(h) for h in next(it)]
        return [{k: ('' if v is None else str(v).strip()) for k, v in zip(head, r)} for r in it]
    with open(path, encoding='utf-8-sig', newline='') as f:
        return [{k: (v or '').strip() for k, v in r.items()} for r in csv.DictReader(f)]


def minutes(v):
    h = re.search(r'(\d+)\s*(?:h|Std)', v or '')
    m = re.search(r'(\d+)\s*(?:m\b|Min)', v or '')
    t = (int(h[1]) * 60 if h else 0) + (int(m[1]) if m else 0)
    return t or None


def clean_title(t):
    t = re.sub(r'\s*\([^()]*\d[^()]*\)\s*$', '', t)          # "(Das Reich der blauen Flamme 2)"
    return t.strip()


def key_title(t):
    return norm(re.split(r'[:/]', clean_title(t))[0])


def strip_html(s):
    s = re.sub(r'<br\s*/?>|</p>', '\n', s or '')
    s = re.sub(r'<[^>]+>', '', s)
    return re.sub(r'\n{3,}', '\n\n', s).strip()


def last_name(a):
    parts = norm(a).split()
    return parts[-1] if parts else ''


def main(path):
    data = json.loads(BOOKS.read_text())
    books = data['books']
    ids = {b['id'] for b in books}
    by_asin = {b['asin']: b for b in books if b.get('asin')}
    used = set()
    stats = {'neu': 0, 'zusammengeführt': 0, 'aktualisiert': 0}

    for a in rows(path):
        asin = a.get('ASIN', '')
        title = clean_title(a.get('Title Short') or a.get('Title', ''))
        authors = [x.strip() for x in (a.get('Authors') or '').split(',') if x.strip()]
        author = authors[0] if authors else ''
        total = minutes(a.get('Length'))
        prog = a.get('Progress', '')
        if prog == 'Finished':
            status, progress = 'read', total
        elif 'verbleibend' in prog and total:
            status, progress = 'reading', max(0, total - (minutes(prog) or 0))
        else:
            status, progress = 'want', None

        b = by_asin.get(asin)
        merged = False
        if b is None:
            kt = key_title(title)
            lns = {last_name(x) for x in authors}
            cands = [x for x in books if id(x) not in used and not x.get('asin')
                     and key_title(x['title']) == kt and last_name(x.get('author')) in lns]
            if len(cands) >= 1:
                b, merged = cands[0], True
        if b is None:
            base = slug(f'{author} {title}')
            bid, n = base, 2
            while bid in ids:
                bid, n = f'{base}-{n}', n + 1
            ids.add(bid)
            b = {'id': bid, 'title': title, 'author': author, 'status': status, 'source': 'audible'}
            books.append(b)
            stats['neu'] += 1
        else:
            stats['zusammengeführt' if merged else 'aktualisiert'] += 1
        used.add(id(b))

        # Werk wird Hörbuch; Seitenzahl der Printausgabe aufheben
        if b.get('type') == 'book' and b.get('total'):
            b['pages'] = b['total']
        b['type'] = 'audiobook'
        b['asin'] = asin
        if total:
            b['total'] = total
        elif b.get('pages') == b.get('total'):
            b.pop('total', None)
        narr = a.get('Narrators', '')
        if narr:
            b['narrator'] = narr
        # Status nur "nach vorn" bewegen: want < reading < read
        order = {'want': 0, 'abandoned': 0, 'reading': 1, 'read': 2}
        if order[status] > order.get(b.get('status', 'want'), 0):
            b['status'] = status
            if status == 'reading' and not b.get('started'):
                b['started'] = b.get('added') or date.today().isoformat()
        if b['status'] == 'reading' and progress is not None:
            b['progress'] = progress
        if b['status'] == 'read':
            b.pop('progress', None)
        series = re.sub(r'\s*\(book[^)]*\)\s*$', '', a.get('Series', '')).strip()
        if series and not b.get('series'):
            nr = re.findall(r'(\d+(?:[.,]\d+)?)\s*\)?\s*$', a.get('Subtitle', '')) or re.findall(r'(\d+)\s*$', a.get('Title Short', ''))
            b['series'] = f'{series} #{nr[-1]}' if nr else series
        if a.get('My Rating') and not b.get('rating'):
            b['rating'] = int(float(a['My Rating']))
        if a.get('Favorite') == 'true':
            b['favorite'] = True
        if a.get('Cover'):
            b['cover'] = a['Cover']           # Audible-Cover passt zum Hörbuch
        if a.get('Rating'):
            b['audibleRating'] = float(a['Rating'])
        if a.get('Publishers') and not b.get('publisher'):
            b['publisher'] = a['Publishers']
        if a.get('Release Date') and not b.get('published'):
            b['published'] = a['Release Date'][:4]
        m = re.match(r'(\d{1,2})\.(\d{1,2})\.(\d{4})', a.get('Purchase Date', ''))
        if m and not b.get('added'):
            b['added'] = f'{m[3]}-{int(m[2]):02d}-{int(m[1]):02d}'
        desc = strip_html(a.get('Summary') or a.get('Blurb'))
        if desc and not b.get('description'):
            b['description'] = desc if len(desc) <= 900 else desc[:900].rsplit(' ', 1)[0] + ' …'
        if a.get('Format') and a['Format'] != 'Ungekürztes Hörbuch':
            b['format'] = a['Format']
        if a.get('Language') and a['Language'] != 'Deutsch':
            b['language'] = a['Language']
        tags = set(b.get('tags', []))
        if CATEGORY_TAGS.get(a.get('Child Category')):
            tags.add(CATEGORY_TAGS[a['Child Category']])
        if a.get('Format') == 'Hörspiel':
            tags.add('hörspiel')
        if a.get('Language') == 'Englisch':
            tags.add('englisch')
        if tags:
            b['tags'] = sorted(tags)
        b.pop('color', None) if merged else None  # neue Coverfarbe ermitteln lassen

    books.sort(key=lambda b: b['id'])
    BOOKS.write_text(json.dumps({'books': books}, ensure_ascii=False, indent=2) + '\n')
    print(len(books), 'Einträge;', stats)


if __name__ == '__main__':
    main(sys.argv[1])
