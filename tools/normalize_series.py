"""Vereinheitlicht Seriennamen (gleiche Serie aus Goodreads/Audible, deutscher Name bevorzugt)."""
import json, re, sys
P = sys.argv[1] if len(sys.argv) > 1 else 'data/books.json'
RENAME = {
    'Belgariad Saga': 'Belgariad-Saga',
    'The Inheritance Cycle': 'Eragon',
    'The Iron Druid Chronicles': 'Die Chronik des eisernen Druiden',
    'Monster Hunter': 'Monster Hunter International',
    'The Dresden Files': 'Die dunklen Fälle des Harry Dresden',
    'The End of All Things': 'Krieg der Klone',
    'The Human Division': 'Krieg der Klone',
    'Legends of the First Empire': 'Die Legenden des ersten Imperiums',
    'The Legends of the First Empire': 'Die Legenden des ersten Imperiums',
    'The First Empire': 'Die Legenden des ersten Imperiums',
    'The Riyria Chronicles': 'Riyria',
    'The Demon Cycle': 'Demon Zyklus',
    'Eisraben-Chroniken': 'Die Eisraben-Chroniken',
    'Das Rad der Zeit (gekürzt)': 'Das Rad der Zeit',
    'Discworld': 'Scheibenwelt',
    'Discworld, #29; City Watch': 'Scheibenwelt',
    'Die Streitenden Götter (book ), Sturmfels-Akademie': 'Sturmfels-Akademie',
    'Sturmfels-Akademie (book ), Die Streitenden Götter': 'Sturmfels-Akademie',
    'The 13th Paladin': 'Der dreizehnte Paladin',
    'The Iron Covenant, #1; World of Kate Daniels': 'The Iron Covenant',
}
# Einzelne Titel: (Titelanfang) -> vollständiger Serienwert
BY_TITLE = {
    'The B-Team': 'Krieg der Klone #5',
    'The Life of the Mind': 'Krieg der Klone #6',
    'Night Watch': 'Scheibenwelt #29',
    'Iron and Magic': 'The Iron Covenant #1',
    'Der Prinz der Wüste': 'Nightfall Saga #1',
}
ED = re.compile(r'\s*[(\[](German|Deutsche) Edition[)\]]', re.I)
NO = re.compile(r'\s*(#[\d.]+(\s*[-–]\s*[\d.]+)?)\s*$')
data = json.load(open(P, encoding='utf-8'))
n = 0
for b in data['books']:
    s = b.get('series')
    if not s: continue
    new = None
    for t, v in BY_TITLE.items():
        if b['title'].startswith(t): new = v
    if not new:
        m = NO.search(s)
        name = ED.sub('', NO.sub('', s)).strip()
        name = RENAME.get(name, name)
        new = name + (' ' + m.group(1) if m else '')
    if new != s: b['series'] = new; n += 1
data['books'].sort(key=lambda b: b['id'])
open(P, 'w', encoding='utf-8').write(json.dumps(data, ensure_ascii=False, indent=2) + '\n')
print(n, 'Serienwerte geändert')
