#!/usr/bin/env python3
"""Ergänzt data/books.json mit einem Export aus der Lookshelf-App (mybookshelf-*.json).

Aufruf: python3 tools/merge_lookshelf.py mybookshelf-2026-05-10.json

Füllt nur Lücken (Cover, Rückenfarbe, Lesedatum, Seiten, Serie, Klappentext, Ø-Bewertung),
setzt Favoriten, hebt Status auf "fertig" an, wenn der Export das sagt, und fügt neue Titel hinzu.
Nicht übernommen: type/bookType, gender, language, genre, is_english – im Export fast überall Standardwerte.
Eigene Bewertungen werden nicht überschrieben.
"""
import json, re, sys, unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BOOKS = ROOT / 'data' / 'books.json'


def slug(s):
    s = s.lower().replace('ä', 'ae').replace('ö', 'oe').replace('ü', 'ue').replace('ß', 'ss')
    s = unicodedata.normalize('NFKD', s).encode('ascii', 'ignore').decode()
    return re.sub(r'[^a-z0-9]+', '-', s).strip('-')[:60] or 'eintrag'


def day(v):
    if not v:
        return ''
    v = str(v)
    m = re.match(r'^(\d{4})-(\d{2})-(\d{2})', v)
    if m:
        return m[0]
    m = re.match(r'^(\d{1,2})\.(\d{1,2})\.(\d{4})$', v)
    return f'{m[3]}-{int(m[2]):02d}-{int(m[1]):02d}' if m else ''


def minutes(v):
    if not v:
        return None
    h = re.search(r'(\d+)\s*Std', v)
    m = re.search(r'(\d+)\s*Min', v)
    total = (int(h[1]) * 60 if h else 0) + (int(m[1]) if m else 0)
    return total or None


def cover(x):
    url = x.get('coverUrl') or x.get('image_url') or ''
    url = url.replace('http://', 'https://').replace('&edge=curl', '')
    return re.sub(r'zoom=\d', 'zoom=1', url)


def main(path):
    exp = json.load(open(path, encoding='utf-8'))
    data = json.loads(BOOKS.read_text())
    books = data['books']
    by_gr = {b.get('goodreads'): b for b in books if b.get('goodreads')}
    by_key = {(slug(b['author'] or ''), slug(b['title'])): b for b in books}
    ids = {b['id'] for b in books}
    stats = {k: 0 for k in ('cover', 'color', 'finished', 'total', 'series', 'description', 'favorite', 'status', 'avg', 'neu')}

    for x in exp:
        b = by_gr.get(str(x.get('id'))) or by_key.get((slug(x.get('author') or ''), slug(x.get('title') or '')))
        if b is None:
            audio = bool(x.get('narrator') or x.get('duration')) or (x.get('publisher') == 'Audible')
            base = slug(f"{x.get('author', '')} {x.get('title', '')}")
            bid, n = base, 2
            while bid in ids:
                bid, n = f'{base}-{n}', n + 1
            ids.add(bid)
            status = {'read': 'read', 'wishlist': 'want'}.get(x.get('status'), 'want')
            b = {'id': bid, 'type': 'audiobook' if audio else 'book', 'title': x['title'], 'author': x.get('author', ''), 'status': status, 'source': 'lookshelf'}
            if x.get('narrator'):
                b['narrator'] = x['narrator']
            t = minutes(x.get('duration')) if audio else x.get('pages')
            if t:
                b['total'] = t
            if x.get('My Rating'):
                b['rating'] = int(x['My Rating'])
            rev = x.get('My_Review') or x.get('notes')
            if rev:
                b['review'] = rev.replace('<br/>', '\n').strip()
            if status == 'read' and day(x.get('Date Read') or x.get('dateFinished')):
                b['finished'] = day(x.get('Date Read') or x.get('dateFinished'))
            if day(x.get('Date Added') or x.get('dateAdded')):
                b['added'] = day(x.get('Date Added') or x.get('dateAdded'))
            if x.get('year'):
                b['published'] = str(x['year'])
            if x.get('publisher'):
                b['publisher'] = x['publisher']
            books.append(b)
            stats['neu'] += 1
            print('NEU:', b['title'], '|', b['type'], '|', b['status'])

        # Lücken füllen
        c = cover(x)
        if c and (not b.get('cover') or ('books.google' in b['cover'] and 'books.google' not in c)):
            b['cover'] = c; stats['cover'] += 1
        if x.get('spineColor') and not b.get('color'):
            b['color'] = x['spineColor'].lower(); stats['color'] += 1
        if x.get('status') == 'read' and b['status'] in ('want', 'reading'):
            b['status'] = 'read'; stats['status'] += 1
        fin = day(x.get('dateFinished') or x.get('Date Read'))
        if fin and b['status'] == 'read' and not b.get('finished'):
            b['finished'] = fin; stats['finished'] += 1
        if b['type'] == 'book' and not b.get('total') and x.get('pages'):
            b['total'] = int(x['pages']); stats['total'] += 1
        sn = x.get('seriesName') or x.get('Serie')
        nr = x.get('seriesNumber') or x.get('Serien Nr.')
        if sn and not b.get('series'):
            b['series'] = f'{sn} #{nr}' if nr else sn; stats['series'] += 1
        desc = (x.get('description') or x.get('Description') or '').strip("' ")
        if desc and not b.get('description'):
            b['description'] = desc if len(desc) <= 900 else desc[:900].rsplit(' ', 1)[0] + ' …'; stats['description'] += 1
        if (x.get('favorite') or x.get('myFav')) and not b.get('favorite'):
            b['favorite'] = True; stats['favorite'] += 1
        avg = x.get('rating') if isinstance(x.get('rating'), float) else None
        if avg and not b.get('avgRating'):
            b['avgRating'] = round(avg, 2); stats['avg'] += 1

    books.sort(key=lambda b: b['id'])
    BOOKS.write_text(json.dumps({'books': books}, ensure_ascii=False, indent=1) + '\n')
    print(len(books), 'Einträge;', stats)


if __name__ == '__main__':
    main(sys.argv[1])
