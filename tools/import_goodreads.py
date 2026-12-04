#!/usr/bin/env python3
"""Importiert einen (angereicherten) Goodreads-Export nach data/books.json.

Aufruf:
  python3 tools/import_goodreads.py enriched_books.csv [Meine_Buchliste.csv] [autoren_liste.csv]

- enriched_books.csv: Goodreads-Export mit Zusatzspalten (ImageURL, Categories, Description)
- Meine_Buchliste.csv (optional, ;-getrennt): liefert bereinigte Titel, Serie und Seriennummer
- autoren_liste.csv (optional): Goodreads-Autoren-IDs, landet in data/authors.json
Vorhandene Einträge mit gleicher Goodreads-ID werden aktualisiert, Tracking-Daten (log, progress) bleiben erhalten.
"""
import csv, json, re, sys, unicodedata
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BOOKS = ROOT / 'data' / 'books.json'
AUTHORS = ROOT / 'data' / 'authors.json'

AUDIO_BINDINGS = {'audiobook', 'audio cd', 'audible audio', 'mp3 cd', 'audio'}
STATUS = {'read': 'read', 'to-read': 'want', 'currently-reading': 'reading'}
CATEGORY_TAGS = {
    'juvenile fiction': 'jugendbuch', 'young adult fiction': 'young adult', 'comics & graphic novels': 'comic',
    'self-help': 'ratgeber', 'science': 'sachbuch', 'health & fitness': 'ratgeber', 'history': 'sachbuch',
    'philosophy': 'sachbuch', 'business & economics': 'sachbuch', 'computers': 'sachbuch',
    'technology & engineering': 'sachbuch', 'language arts & disciplines': 'sachbuch',
}


def read(path, sep, enc):
    with open(path, encoding=enc, newline='') as f:
        return [{(k or '').strip(): (v or '').strip() for k, v in r.items() if k} for r in csv.DictReader(f, delimiter=sep)]


def slug(s):
    s = s.lower().replace('ä', 'ae').replace('ö', 'oe').replace('ü', 'ue').replace('ß', 'ss')
    s = unicodedata.normalize('NFKD', s).encode('ascii', 'ignore').decode()
    return re.sub(r'[^a-z0-9]+', '-', s).strip('-')[:60] or 'eintrag'


def gr_date(v):
    v = v.strip()
    m = re.match(r'^(\d{4})/(\d{1,2})/(\d{1,2})$', v) or re.match(r'^(\d{4})-(\d{1,2})-(\d{1,2})$', v)
    if m:
        return f'{m[1]}-{int(m[2]):02d}-{int(m[3]):02d}'
    m = re.match(r'^(\d{1,2})\.(\d{1,2})\.(\d{4})$', v)
    if m:
        return f'{m[3]}-{int(m[2]):02d}-{int(m[1]):02d}'
    return ''


def num(v):
    try:
        n = int(float(v))
        return n if n > 0 else None
    except ValueError:
        return None


def isbn(v):
    v = re.sub(r'[^0-9Xx]', '', v)
    return v if len(v) in (10, 13) else ''


def cover_url(r, isbn13):
    url = r.get('ImageURL', '')
    if url:
        url = url.replace('http://', 'https://').replace('&edge=curl', '')
        url = re.sub(r'zoom=\d', 'zoom=1', url)
        return url
    if isbn13:
        return f'https://covers.openlibrary.org/b/isbn/{isbn13}-L.jpg?default=false'
    return ''


def main(enriched, extra=None, authors=None):
    rows = read(enriched, ',', 'utf-8-sig')
    clean = {r['Book Id']: r for r in read(extra, ';', 'utf-8-sig')} if extra else {}
    data = json.loads(BOOKS.read_text()) if BOOKS.exists() else {'books': []}
    # Demo-Einträge entfernen
    existing = [b for b in data['books'] if 'demo' not in b.get('tags', [])]
    by_gr = {b.get('goodreads'): b for b in existing if b.get('goodreads')}
    ids = {b['id'] for b in existing}

    for r in rows:
        gid = r['Book Id']
        c = clean.get(gid, {})
        title = c.get('Titel') or re.sub(r'\s*\([^()]*#[^()]*\)\s*$', '', r['Title']).strip()
        series = c.get('Serie', '')
        if not series:
            m = re.search(r'\(([^()]*),\s*#([\d.]+)\)\s*$', r['Title'])
            if m:
                series, c = m[1], {**c, 'Serien Nr.': m[2]}
        nr = c.get('Serien Nr.', '')
        isbn13 = isbn(r.get('ISBN13', '')) or isbn(c.get('ISBN13', '')) or isbn(r.get('ISBN', ''))
        audio = r.get('Binding', '').lower() in AUDIO_BINDINGS
        status = STATUS.get(r.get('Exclusive Shelf', ''), 'want')
        rating = num(r.get('My Rating', ''))
        tag = CATEGORY_TAGS.get(r.get('Categories', '').lower())
        book = {
            'type': 'audiobook' if audio else 'book',
            'title': title,
            'author': r['Author'],
            'status': status,
            'goodreads': gid,
            'source': 'goodreads',
        }
        if series:
            book['series'] = f'{series} #{nr}' if nr else series
        pages = None if audio else (num(r.get('Number of Pages', '')) or num(r.get('PageCount', '')))
        if pages:
            book['total'] = pages
        if rating:
            book['rating'] = rating
        if r.get('My Review'):
            book['review'] = r['My Review'].replace('<br/>', '\n').replace('<br />', '\n')
        fin = gr_date(r.get('Date Read', ''))
        if fin and status == 'read':
            book['finished'] = fin
        added = gr_date(r.get('Date Added', ''))
        if added:
            book['added'] = added
        pub = num(r.get('Original Publication Year', '')) or num(r.get('Year Published', ''))
        if pub:
            book['published'] = str(pub)
        if isbn13:
            book['isbn'] = isbn13
        cov = cover_url(r, isbn13)
        if cov:
            book['cover'] = cov
        if r.get('Publisher'):
            book['publisher'] = r['Publisher']
        if r.get('Description'):
            d = r['Description']
            book['description'] = d if len(d) <= 900 else d[:900].rsplit(' ', 1)[0] + ' …'
        if tag:
            book['tags'] = [tag]

        old = by_gr.get(gid)
        if old:
            keep = {k: old[k] for k in ('id', 'log', 'progress', 'started', 'color', 'quotes', 'narrator', 'total') if k in old}
            if old.get('review'):
                keep['review'] = old['review']
            if old.get('rating'):
                keep['rating'] = old['rating']
            old.clear()
            old.update({**book, **keep})
        else:
            base = slug(f"{book['author']} {title}")
            bid, n = base, 2
            while bid in ids:
                bid, n = f'{base}-{n}', n + 1
            ids.add(bid)
            existing.append({'id': bid, **book})

    existing.sort(key=lambda b: b['id'])
    BOOKS.write_text(json.dumps({'books': existing}, ensure_ascii=False, indent=2) + '\n')
    print(f'{len(existing)} Einträge in {BOOKS}')

    if authors:
        names = {b['author'] for b in existing if b.get('author')}
        out = {}
        for a in read(authors, ',', 'utf-8-sig'):
            name = a.get('author_name', '')
            if not a.get('goodreads_author_id'):
                continue
            if name not in names:  # kaputte Umlaute: über den Nachnamen zuordnen
                ascii_only = lambda x: re.sub(r'[^a-z]', '', x.lower())
                last = ascii_only(a.get('LastName', ''))
                first = ascii_only(a.get('FirstName', ''))[:3]
                cand = [n for n in names if ascii_only(n.split()[-1]) == last and ascii_only(n)[:3] == first] if last else []
                if len(cand) != 1:
                    continue
                name = cand[0]
            entry = {'goodreads': a['goodreads_author_id']}
            if a.get('image_url', '').startswith('https://'):
                entry['image'] = a['image_url']
            out[name] = entry
        AUTHORS.write_text(json.dumps(out, ensure_ascii=False, indent=1, sort_keys=True) + '\n')
        print(f'{len(out)} Autor:innen in {AUTHORS}')


if __name__ == '__main__':
    main(*sys.argv[1:4])
