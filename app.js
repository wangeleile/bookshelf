// Bücherregal: statische Seite, Daten in data/books.json.
// Bearbeiten speichert über die GitHub-API direkt ins Repo (Token nur im Browser).

const CONFIG = {
  owner: 'wangeleile',
  repo: 'bookshelf',
  branch: 'main',
  path: 'data/books.json',
};

const STATUS = {
  reading: { label: 'Dabei', long: 'Gerade dabei' },
  read: { label: 'Fertig', long: 'Fertig' },
  want: { label: 'Will ich', long: 'Wunschliste' },
  abandoned: { label: 'Abgebrochen', long: 'Abgebrochen' },
};
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

const app = document.getElementById('app');
let allBooks = [];
let books = []; // ohne ausgeblendete Titel (z. B. Kinderhörbücher)
const setBooks = (list) => { allBooks = list; books = list.filter((b) => !b.hidden); };
let authors = {};
let seriesInfo = {};
let newsInfo = null;
let shelfType = 'all';

// ---------- Helpers ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const today = () => new Date().toISOString().slice(0, 10);
const fmtDate = (d) => (d ? new Date(d + 'T12:00:00').toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '');
const yearOf = (b) => (b.finished || '').slice(0, 4);
const link = (b) => `#/b/${encodeURIComponent(b.id)}`;
const isAudio = (b) => b.type === 'audiobook';

function slugify(s) {
  return String(s).toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'eintrag';
}
function uniqueId(base) {
  let id = slugify(base), n = 2;
  while (allBooks.some((b) => b.id === id)) id = `${slugify(base)}-${n++}`;
  return id;
}
function fmtMinutes(m) {
  if (m == null || m === '') return '';
  m = Math.round(Number(m));
  const h = Math.floor(m / 60), r = m % 60;
  return h ? `${h} h ${String(r).padStart(2, '0')} min` : `${r} min`;
}
const hhmm = (m) => (m == null || m === '' ? '' : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`);
function parseDuration(v) {
  v = String(v ?? '').trim().toLowerCase();
  if (!v) return null;
  let m = v.match(/^(\d+):(\d{1,2})$/);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  m = v.match(/^(?:(\d+(?:[.,]\d+)?)\s*(?:h|std|stunden?))?\s*(?:(\d+)\s*(?:m|min|minuten?))?$/);
  if (m && (m[1] || m[2])) return Math.round(parseFloat((m[1] || '0').replace(',', '.')) * 60 + Number(m[2] || 0));
  if (/^\d+$/.test(v)) return Number(v);
  return NaN;
}
const fmtAmount = (b, v) => (isAudio(b) ? fmtMinutes(v) : v != null && v !== '' ? `${v} Seiten` : '');
// Hörbuch-Länge grob in Seiten umrechnen (1 h ≈ 36 Seiten), damit Buchrücken vergleichbar breit sind
const pageEq = (b) => (isAudio(b) ? (Number(b.total) || 0) * 0.6 : Number(b.total) || 0);
function pct(b) {
  if (b.status === 'read') return 100;
  if (!b.total || b.progress == null) return null;
  return Math.max(0, Math.min(100, Math.round((b.progress / b.total) * 100)));
}
function stars(r) {
  r = Number(r) || 0;
  if (!r) return '';
  return `<span class="stars" aria-label="${r} von 5 Sternen">${'★'.repeat(r)}<span class="off">${'★'.repeat(5 - r)}</span></span>`;
}
function hash(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
const PALETTE = ['#8c2f23', '#2e4d6b', '#3f6b4a', '#b5892f', '#6b3b5c', '#1f5f5f', '#a4522b', '#4d4d6b', '#7a6a3a', '#9c3d54', '#33556e', '#c2a45a', '#5b7a3f', '#2a2a2a', '#d9cfb8', '#7d2e2e'];
function spineColor(b) { return b.color || colorCache[b.cover] || PALETTE[hash(b.id) % PALETTE.length]; }
function toast(msg, ms = 2600) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), ms);
}

// Farbe aus dem Cover ermitteln (klappt nur, wenn der Bildserver CORS erlaubt)
let colorCache = {};
try { colorCache = JSON.parse(localStorage.getItem('spine_colors') || '{}'); } catch {}
const pending = new Set();
function coverColor(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const c = document.createElement('canvas'); c.width = 12; c.height = 18;
        const x = c.getContext('2d'); x.drawImage(img, 0, 0, 12, 18);
        const d = x.getImageData(0, 0, 12, 18).data;
        let r = 0, g = 0, bl = 0, n = 0;
        for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; bl += d[i + 2]; n++; }
        const k = 0.85; // etwas dunkler, wirkt wie Leinen
        resolve('#' + [r, g, bl].map((v) => Math.round((v / n) * k).toString(16).padStart(2, '0')).join(''));
      } catch { resolve(null); }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}
function colorizeSpines() {
  document.querySelectorAll('[data-cover]').forEach(async (el) => {
    const url = el.dataset.cover;
    if (colorCache[url] || pending.has(url)) return;
    pending.add(url);
    const c = await coverColor(url);
    if (!c) return;
    colorCache[url] = c;
    try { localStorage.setItem('spine_colors', JSON.stringify(colorCache)); } catch {}
    document.querySelectorAll(`[data-cover="${CSS.escape(url)}"]`).forEach((s) => s.style.setProperty('--spine', c));
  });
}

// ---------- Daten & GitHub ----------
const token = () => { try { return localStorage.getItem('gh_token') || ''; } catch { return ''; } };
const canEdit = () => !!token();
const apiUrl = () => `https://api.github.com/repos/${CONFIG.owner}/${CONFIG.repo}/contents/${CONFIG.path}`;
const ghHeaders = (extra = {}) => ({ Authorization: `Bearer ${token()}`, 'X-GitHub-Api-Version': '2022-11-28', ...extra });

async function fetchRemote() {
  const meta = await fetch(`${apiUrl()}?ref=${CONFIG.branch}&t=${Date.now()}`, { headers: ghHeaders({ Accept: 'application/vnd.github+json' }), cache: 'no-store' });
  if (meta.status === 404) return { books: [], sha: null };
  if (!meta.ok) throw new Error(`GitHub ${meta.status}`);
  const { sha } = await meta.json();
  const raw = await fetch(`${apiUrl()}?ref=${CONFIG.branch}&t=${Date.now()}`, { headers: ghHeaders({ Accept: 'application/vnd.github.raw+json' }), cache: 'no-store' });
  if (!raw.ok) throw new Error(`GitHub ${raw.status}`);
  return { books: (await raw.json()).books || [], sha };
}
function toBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
const serialize = (list) => JSON.stringify({ books: [...list].sort((a, b) => a.id.localeCompare(b.id)) }, null, 2) + '\n';

// Holt den aktuellen Stand, wendet die Änderung an und schreibt zurück (ein Retry bei Konflikt).
async function save(mutate, message) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const remote = await fetchRemote();
    const next = mutate(structuredClone(remote.books));
    const res = await fetch(apiUrl(), {
      method: 'PUT',
      headers: ghHeaders({ Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' }),
      body: JSON.stringify({ message, content: toBase64(serialize(next)), branch: CONFIG.branch, ...(remote.sha ? { sha: remote.sha } : {}) }),
    });
    if (res.ok) { setBooks(next); return; }
    if (res.status !== 409 && res.status !== 422) throw new Error(`Speichern fehlgeschlagen (GitHub ${res.status})`);
  }
  throw new Error('Speichern fehlgeschlagen: Konflikt, bitte neu laden.');
}

async function load() {
  fetch(`data/authors.json?t=${Date.now()}`).then((r) => (r.ok ? r.json() : {})).then((a) => (authors = a)).catch(() => {});
  fetch(`data/series.json?t=${Date.now()}`).then((r) => (r.ok ? r.json() : {})).then((a) => { seriesInfo = a; if (location.hash.startsWith('#/s/')) route(); }).catch(() => {});
  if (canEdit()) {
    try { setBooks((await fetchRemote()).books); return; } catch (e) { console.warn(e); }
  }
  const r = await fetch(`${CONFIG.path}?t=${Date.now()}`, { cache: 'no-store' });
  setBooks(r.ok ? (await r.json()).books || [] : []);
}

// ---------- Bausteine ----------
const STAR_SVG = '<svg class="spine-star" viewBox="0 0 24 24" aria-hidden="true"><path fill="#ED8A19" d="M12 1.5l3.1 6.6 7.2.9-5.3 5 1.4 7.1L12 17.6l-6.4 3.5 1.4-7.1-5.3-5 7.2-.9z"/></svg>';
const AUDIO_SVG = (c = 'rgba(255,255,255,.85)') => `<svg class="spine-audio" viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="${c}" stroke-width="3" d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="2.5" y="14" width="5" height="8" rx="1.5" fill="${c}"/><rect x="16.5" y="14" width="5" height="8" rx="1.5" fill="${c}"/></svg>`;

function spineHtml(b) {
  const h = hash(b.id);
  const width = Math.round(Math.max(8, Math.min(26, (pageEq(b) || 300) / 26)));
  const height = 72 + (h % 34); // 72–105 px
  const tex = (h >> 5) % 4;
  const bands = (h >> 9) % 4; // 0: keine, 1: oben, 2: oben+unten, 3: gold
  const fav = Number(b.rating) === 5 || b.favorite;
  const style = `--spine:${spineColor(b)};background-color:var(--spine);width:${width}px;height:${height}px`;
  return `<a class="spine-wrapper" data-id="${esc(b.id)}" href="${link(b)}" data-title="${esc(b.title)}${b.author ? ' – ' + esc(b.author) : ''}${isAudio(b) ? ' (Hörbuch)' : ''}" aria-label="${esc(b.title)}">
    <div class="spine tex-${tex}" style="${style}" ${b.cover && !b.color ? `data-cover="${esc(b.cover)}"` : ''}>
      ${fav ? STAR_SVG : ''}
      ${bands === 1 || bands === 2 ? '<div class="band"></div>' : bands === 3 ? '<div class="band gold"></div>' : ''}
      ${bands === 2 ? '<div class="band low"></div>' : ''}
      ${isAudio(b) ? AUDIO_SVG() : ''}
    </div>
  </a>`;
}
// Einträge sind Bücher oder fertiges HTML (z. B. Jahres-Trenner)
// fromBottom: Regal füllt sich von unten rechts nach oben, die Lücke bleibt oben links.
// Leserichtung bleibt gleich (oben links = neuestes), daher DOM umdrehen + Flex rückwärts.
function shelfHtml(list, fromBottom = false) {
  if (fromBottom) list = [...list].reverse();
  return `<div class="shelf-unit"><div class="shelf-top"></div><div class="shelf-body"><div class="shelf-side"></div>
    <div class="shelf${fromBottom ? ' from-bottom' : ''}">${list.map((x) => (typeof x === 'string' ? x : spineHtml(x))).join('')}</div><div class="shelf-side"></div></div><div class="shelf-bottom"></div></div>`;
}
function coverHtml(b) {
  const c = spineColor(b);
  return `<div class="cover ${isAudio(b) ? 'audio' : ''}" style="--spine:${c}" ${b.cover && !b.color ? `data-cover="${esc(b.cover)}"` : ''}>
    <div class="c-spine" style="background-color:var(--spine)"></div>
    <div class="c-img"><div class="c-fallback"><span>${esc(b.title)}</span><small>${esc(b.author)}</small></div>
    ${b.cover ? `<img src="${esc(b.cover)}" alt="Cover: ${esc(b.title)}" loading="lazy" onerror="this.remove()">` : ''}</div></div>`;
}
function excerpt(text, n = 170) {
  if (!text) return '';
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n).replace(/\s\S*$/, '') + ' …' : t;
}
// Kauf-/Preislinks: Hörbuch → Audible, Buch → Amazon
function isbn10(isbn) {
  const d = String(isbn || '').replace(/[^0-9X]/gi, '');
  if (d.length === 10) return d.toUpperCase();
  if (d.length !== 13 || !d.startsWith('978')) return '';
  const core = d.slice(3, 12);
  const sum = [...core].reduce((s, c, i) => s + Number(c) * (10 - i), 0);
  const check = (11 - (sum % 11)) % 11;
  return core + (check === 10 ? 'X' : String(check));
}
function shopLink(b) {
  const q = encodeURIComponent(`${b.title} ${b.author || ''}`.trim());
  if (isAudio(b)) {
    return { label: 'Audible', url: b.asin ? `https://www.audible.de/pd/${encodeURIComponent(b.asin)}` : `https://www.audible.de/search?keywords=${q}` };
  }
  const i10 = isbn10(b.isbn);
  return { label: 'Amazon', url: i10 ? `https://www.amazon.de/dp/${i10}` : `https://www.amazon.de/s?k=${q}&i=stripbooks` };
}
const shopHtml = (b, text) => { const s = shopLink(b); return `<a class="shop" href="${esc(s.url)}" target="_blank" rel="noopener">${text || `Bei ${s.label} ansehen`} ↗</a>`; };

function cardHtml(b) {
  const by = [b.author ? `von ${esc(b.author)}` : '', b.narrator ? `gelesen von ${esc(b.narrator)}` : '', b.published ? `erschienen ${esc(b.published)}` : '', b.finished ? `fertig ${fmtDate(b.finished)}` : b.started ? `seit ${fmtDate(b.started)}` : ''].filter(Boolean).join(' · ');
  return `<div class="book-card">
    <a href="${link(b)}">${coverHtml(b)}</a>
    <div>
      <div class="typ">${isAudio(b) ? 'Hörbuch' : 'Buch'}</div>
      <a class="title" href="${link(b)}">${esc(b.title)}</a>
      <div class="byline">${by}</div>
      ${stars(b.rating)}
      ${b.review ? `<p class="excerpt">${esc(excerpt(b.review))}</p>` : ''}
      ${b.status === 'want' ? `<div class="shop-line">${shopHtml(b)}</div>` : ''}
    </div>
  </div>`;
}
function yearsNav(cur) {
  const ys = [...new Set(books.filter((b) => b.status === 'read').map(yearOf).filter(Boolean))].sort().reverse();
  const items = ys.map((y) => (y === cur ? `<span class="cur">${y}</span>` : `<a href="#/log/${y}">${y}</a>`));
  items.push(cur === 'alle' ? '<span class="cur">alle</span>' : '<a href="#/log/alle">alle</a>');
  items.push('<a href="#/stats">Statistik</a>', '<a href="#/ranking">Ranking</a>');
  return `<nav class="years-nav">${items.join('<span class="dot">·</span>')}</nav>`;
}
function readingAlert() {
  const reading = books.filter((b) => b.status === 'reading');
  const noReview = books.filter((b) => b.status === 'read' && !b.review);
  const parts = [];
  reading.sort((x, y) => (y.started || y.added || '').localeCompare(x.started || x.added || ''));
  const shown = reading.slice(0, 4).map((b) => `<a href="${link(b)}">${esc(b.title)}</a>${pct(b) != null ? ` (${pct(b)} %)` : ''}`).join(', ');
  if (reading.length) parts.push(`Gerade dabei: ${shown}${reading.length > 4 ? ` und <a href="#/queue">${reading.length - 4} weitere</a>` : ''}.`);
  if (noReview.length && canEdit()) parts.push(`${noReview.length} ${noReview.length === 1 ? 'Titel wartet' : 'Titel warten'} auf einen Kommentar.`);
  return parts.length ? `<div class="alert">${parts.join(' ')}</div>` : '';
}
const byAuthor = (a, b) => (a.author || '').localeCompare(b.author || '', 'de') || a.title.localeCompare(b.title, 'de');

// ---------- Ansichten ----------
function renderHome() {
  const shown = books.filter((b) => b.status !== 'want' && (shelfType === 'all' || b.type === shelfType));
  const byDate = (a, b) => (b.finished || '').localeCompare(a.finished || '') || byAuthor(a, b);
  const divider = (label, href, cls = '') => `<a class="shelf-divider ${cls}" ${href ? `href="${href}"` : ''} title="${esc(label)}"><span>${esc(label)}</span></a>`;
  const groups = [];
  const reading = shown.filter((b) => b.status === 'reading').sort((a, b) => (b.started || b.added || '').localeCompare(a.started || a.added || ''));
  if (reading.length) groups.push(divider('Dabei', '#/queue', 'now'), ...reading);
  const read = shown.filter((b) => b.status === 'read').sort(byDate);
  for (const y of [...new Set(read.map(yearOf))]) {
    const inYear = read.filter((b) => yearOf(b) === y);
    groups.push(y ? divider(y, `#/log/${y}`) : divider('ohne Jahr', '#/log/alle'), ...inYear);
  }
  const dropped = shown.filter((b) => b.status === 'abandoned').sort(byDate);
  if (dropped.length) groups.push(divider('Abgebrochen', '#/queue', 'dropped'), ...dropped);
  const btn = (v, l) => `<button type="button" data-type="${v}" aria-pressed="${shelfType === v}">${l}</button>`;
  app.innerHTML = `
    ${readingAlert()}
    <h1>Willkommen im Bücherregal!</h1>
    <div class="filters">${btn('all', 'alles')}${btn('book', 'Bücher')}${btn('audiobook', 'Hörbücher')}</div>
    ${books.length ? shelfHtml(groups, true) : `<div class="empty">Das Regal ist noch leer.${canEdit() ? ' <a href="#/add">Ersten Titel eintragen</a>' : ''}</div>`}
    <div class="shelf-legend"><span>${STAR_SVG.replace('class="spine-star"', '')}Lieblingsbuch</span><span>${AUDIO_SVG('#777').replace('class="spine-audio"', '')}Hörbuch</span><span>Breite = Länge</span></div>`;
  app.querySelectorAll('[data-type]').forEach((el) => el.addEventListener('click', () => { shelfType = el.dataset.type; renderHome(); }));
}

function renderLog(year) {
  const ys = [...new Set(books.filter((b) => b.status === 'read').map(yearOf).filter(Boolean))].sort().reverse();
  if (!year) year = ys[0] || String(new Date().getFullYear());
  const all = year === 'alle';
  const list = books.filter((b) => b.status === 'read' && (all || yearOf(b) === year)).sort((a, b) => (b.finished || '').localeCompare(a.finished || ''));
  const nB = list.filter((b) => !isAudio(b)).length, nA = list.length - nB;
  const thisYear = String(new Date().getFullYear()) === year;
  const head = all ? `Alle ${list.length} Titel, die ich fertig habe`
    : `Die ${list.length} Titel, die ich ${thisYear ? 'bisher ' : ''}${year} gelesen und gehört habe`;
  app.innerHTML = `
    ${yearsNav(year)}
    <div class="log-head"><h1>${esc(head)}</h1>${all ? '' : `<a href="#/log/${year}/stats">Jahresrückblick</a>`}</div>
    <p class="muted" style="margin:0">${nB} ${nB === 1 ? 'Buch' : 'Bücher'} · ${nA} ${nA === 1 ? 'Hörbuch' : 'Hörbücher'}</p>
    ${list.length ? shelfHtml([...list].reverse()) + `<div class="cards">${list.map(cardHtml).join('')}</div>` : '<div class="empty">In diesem Jahr ist noch nichts fertig.</div>'}`;
}

function renderQueue() {
  const reading = books.filter((b) => b.status === 'reading').sort((a, b) => (b.started || '').localeCompare(a.started || ''));
  const want = books.filter((b) => b.status === 'want').sort((a, b) => (b.added || '').localeCompare(a.added || ''));
  const dropped = books.filter((b) => b.status === 'abandoned').sort(byAuthor);
  app.innerHTML = `
    ${reading.length ? `<h1>Gerade dabei</h1><div class="cards">${reading.map(cardHtml).join('')}</div>` : ''}
    <h1>Wunschliste</h1>
    ${want.length ? shelfHtml(want) + `<div class="cards">${want.map(cardHtml).join('')}</div>` : '<div class="empty">Die Wunschliste ist leer.</div>'}
    ${dropped.length ? `<h2>Abgebrochen</h2><div class="cards">${dropped.map(cardHtml).join('')}</div>` : ''}`;
}

function renderDetail(id) {
  const b = books.find((x) => x.id === id);
  if (!b) { app.innerHTML = '<div class="empty">Eintrag nicht gefunden. <a href="#/">Zum Regal</a></div>'; return; }
  const p = pct(b);
  const row = (k, v) => (v ? `<tr><th>${k}:</th><td>${v}</td></tr>` : '');
  const log = [...(b.log || [])].sort((x, y) => (y.date || '').localeCompare(x.date || ''));
  const yearLink = (d) => (d ? `<a href="#/log/${d.slice(0, 4)}">${d.slice(0, 4)}</a>${d.slice(4)}` : '');
  const paragraphs = (b.review || '').split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean);
  const sections = [['metadaten', 'Metadaten'], paragraphs.length && ['kommentar', 'Kommentar'], b.quotes?.length && ['zitate', 'Zitate'], log.length && ['verlauf', 'Verlauf']].filter(Boolean);
  app.innerHTML = `
    <div style="--book-color:${spineColor(b)}">
    <div class="book-meta-wrapper" id="metadaten">
      <div>
        <h1>${esc(b.title)}</h1>
        <table class="meta">
          ${row('Typ', isAudio(b) ? 'Hörbuch' : 'Buch')}
          ${row('Autor:in', b.author ? `<a href="#/a/${encodeURIComponent(b.author)}">${esc(b.author)}</a>${b.published ? ` (${esc(b.published)})` : ''}` : '')}
          ${row('Gelesen von', esc(b.narrator))}
          ${row('Serie', seriesRow(b))}
          ${row('Status', STATUS[b.status]?.long)}
          ${row('Hinzugefügt', yearLink(b.added))}
          ${row('Angefangen', yearLink(b.started))}
          ${row(b.status === 'abandoned' ? 'Abgebrochen' : 'Fertig', yearLink(b.finished) + (b.finished && b.dateEstimated ? ' <span class="muted">(geschätzt)</span>' : ''))}
          ${row(isAudio(b) ? 'Länge' : 'Seiten', esc(fmtAmount(b, b.total)))}
          ${b.status === 'reading' && p != null ? row('Fortschritt', `${esc(fmtAmount(b, b.progress))} · ${p} %<div class="bar"><span style="width:${p}%"></span></div>`) : ''}
          ${row('Tags', (b.tags || []).map((t) => `<a href="#/t/${encodeURIComponent(t)}">${esc(t)}</a>`).join(', '))}
          ${row('Seiten (Print)', isAudio(b) && b.pages ? esc(b.pages) : '')}
          ${row('Format', esc(b.format))}
          ${row('Sprache', esc(b.language))}
          ${row('Verlag', esc(b.publisher))}
          ${row('ISBN', esc(b.isbn))}
          ${row('Links', [b.goodreads ? `<a href="https://www.goodreads.com/book/show/${encodeURIComponent(b.goodreads)}" target="_blank" rel="noopener">Goodreads</a>` : '', `<a href="${esc(shopLink(b).url)}" target="_blank" rel="noopener">${shopLink(b).label}</a>`, b.isbn ? `<a href="https://openlibrary.org/isbn/${encodeURIComponent(b.isbn)}" target="_blank" rel="noopener">Open Library</a>` : ''].filter(Boolean).join(' · '))}
          ${row('Bewertung', stars(b.rating) + (b.favorite ? ' · Lieblingsbuch' : ''))}
          ${row('Ø Goodreads', b.avgRating ? String(b.avgRating).replace('.', ',') : '')}
          ${row('Ø Audible', b.audibleRating ? String(b.audibleRating).replace('.', ',') : '')}
        </table>
      </div>
      ${coverHtml(b)}
    </div>
    ${b.status === 'want' ? `<div class="actions">${shopHtml(b, isAudio(b) ? 'Preis bei Audible ansehen' : 'Preis bei Amazon ansehen').replace('class="shop"', 'class="btn shop"')}</div>` : ''}
    ${canEdit() ? quickTrackHtml(b) : ''}
    ${sections.length > 1 ? `<div class="toc"><h3 style="margin-top:0">Inhalt</h3><ul>${sections.map(([a, l]) => `<li><a href="javascript:void(0)" data-jump="${a}">${l}</a></li>`).join('')}</ul></div>` : ''}
    ${b.description ? `<details class="blurb"><summary>Klappentext</summary><p>${esc(b.description)}</p></details>` : ''}
    ${paragraphs.length ? `<h2 id="kommentar">Kommentar</h2><article class="review">${paragraphs.map((x) => `<p>${esc(x)}</p>`).join('')}</article>` : ''}
    ${b.quotes?.length ? `<h2 id="zitate">Zitate</h2>${b.quotes.map((q) => `<blockquote class="quote">${esc(q)}</blockquote>`).join('')}` : ''}
    ${log.length ? `<h2 id="verlauf">Verlauf</h2><ul class="log-list">${log.map((l) => `<li><time>${fmtDate(l.date)}</time><span>${l.progress != null ? `<b>${esc(fmtAmount(b, l.progress))}</b> ` : ''}${esc(l.note || '')}</span></li>`).join('')}</ul>` : ''}
    <div class="actions"><button type="button" class="btn" id="share">Teilen</button><a class="btn wa" href="${esc(waLink(b))}" target="_blank" rel="noopener">WhatsApp</a>${canEdit() ? `<a class="btn" href="#/edit/${encodeURIComponent(b.id)}">Bearbeiten</a>` : ''}</div>
    </div>`;
  document.getElementById('share')?.addEventListener('click', () => shareBook(b));
  app.querySelectorAll('[data-jump]').forEach((a) => a.addEventListener('click', () => document.getElementById(a.dataset.jump)?.scrollIntoView({ behavior: 'smooth' })));
  if (canEdit()) bindQuickTrack(b);
}

// Teilen: auf dem Handy über das System-Teilen-Menü (WhatsApp, Signal, Mail …), sonst Link kopieren
function amazonUrl(b) {
  const i10 = isbn10(b.isbn);
  return i10 ? `https://www.amazon.de/dp/${i10}` : `https://www.amazon.de/s?k=${encodeURIComponent(`${b.title} ${b.author || ''}`.trim())}&i=stripbooks`;
}
function summary2(b) {
  const t = String(b.description || '').replace(/\s*\(Original:[^)]*\)\s*$/, '').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  const parts = t.match(/[^.!?…]+[.!?…]+["“”»«]?/g) || [t];
  return parts.slice(0, 2).map((x) => x.trim()).join(' ');
}
// Reiner Text ohne Link aufs Regal: Empfehlung, Titel, zwei Sätze, Amazon-Link
function shareText(b) {
  return [`Hi, dieses ${isAudio(b) ? 'Hörbuch' : 'Buch'} kann ich dir empfehlen:`, `„${b.title}“${b.author ? ` von ${b.author}` : ''}`, summary2(b), amazonUrl(b)].filter(Boolean).join('\n\n');
}
const waLink = (b) => `https://wa.me/?text=${encodeURIComponent(shareText(b))}`;
async function shareBook(b) {
  if (navigator.share) { try { await navigator.share({ text: shareText(b) }); } catch {} return; }
  try { await navigator.clipboard.writeText(shareText(b)); toast('Text kopiert'); } catch { location.href = waLink(b); }
}

// Ranking: eigene Bewertung zuerst, Goodreads-Schnitt als Vergleich (bei Hörbüchern ohne Goodreads: Audible)
let rankSort = 'mine', rankType = 'all';
function renderRanking() {
  const community = (b) => b.avgRating || b.audibleRating || null;
  const src = (b) => (b.avgRating ? 'Goodreads' : b.audibleRating ? 'Audible' : '');
  let list = books.filter((b) => (b.status === 'read' || b.status === 'abandoned') && (rankType === 'all' || b.type === rankType));
  list = rankSort === 'mine'
    ? list.filter((b) => b.rating).sort((a, b) => b.rating - a.rating || (community(b) || 0) - (community(a) || 0) || a.title.localeCompare(b.title, 'de'))
    : list.filter((b) => b.avgRating).sort((a, b) => b.avgRating - a.avgRating || (b.rating || 0) - (a.rating || 0));
  // Trenner: eigene Sterne je Stufe, Goodreads in 0,5er-Stufen
  const bucket = (b) => (rankSort === 'mine' ? b.rating : Math.floor(b.avgRating * 2) / 2);
  const bucketLabel = (v) => (rankSort === 'mine' ? `${'★'.repeat(v)}${'☆'.repeat(5 - v)} · ${v} ${v === 1 ? 'Stern' : 'Sterne'}` : `Goodreads ${v.toFixed(1).replace('.', ',')} bis ${(v + 0.49).toFixed(2).replace('.', ',')}`);
  const counts = {}; list.forEach((b) => { counts[bucket(b)] = (counts[bucket(b)] || 0) + 1; });
  let lastBucket = null;
  const btn = (k, v, cur, l) => `<button type="button" data-${k}="${v}" aria-pressed="${cur === v}">${l}</button>`;
  let rank = 0, prev = null;
  const rows = list.map((b, i) => {
    const key = rankSort === 'mine' ? b.rating : b.avgRating;
    if (key !== prev) { rank = i + 1; prev = key; }
    const bk = bucket(b);
    const sep = bk !== lastBucket ? `<tr class="rank-sep"><td colspan="5">${bucketLabel(bk)} <span class="muted">(${counts[bk]} Titel)</span></td></tr>` : '';
    lastBucket = bk;
    const c = community(b), diff = b.rating && c ? b.rating - c : null;
    return `${sep}<tr><td class="rk">${rank}</td>
      <td><a href="${link(b)}">${esc(b.title)}</a><div class="muted small">${esc(b.author || '')}${isAudio(b) ? ' · Hörbuch' : ''}</div></td>
      <td class="mine">${b.rating ? stars(b.rating) : '<span class="muted">–</span>'}</td>
      <td class="gr">${c ? `${c.toFixed(2).replace('.', ',')}<div class="muted small">${src(b)}</div>` : '<span class="muted">–</span>'}</td>
      <td class="diff ${diff == null ? '' : diff >= 0.5 ? 'up' : diff <= -0.5 ? 'down' : ''}">${diff == null ? '' : (diff > 0 ? '+' : '') + diff.toFixed(1).replace('.', ',')}</td></tr>`;
  }).join('');
  app.innerHTML = `<h1>Ranking</h1>
    <div class="filters">${btn('sort', 'mine', rankSort, 'nach meiner Bewertung')}${btn('sort', 'gr', rankSort, 'nach Goodreads')}</div>
    <div class="filters">${btn('rt', 'all', rankType, 'alles')}${btn('rt', 'book', rankType, 'Bücher')}${btn('rt', 'audiobook', rankType, 'Hörbücher')}</div>
    <p class="muted" style="margin:4px 0 10px">${list.length} Titel. ${rankSort === 'mine' ? 'Gruppiert nach meinen Sternen, innerhalb einer Stufe nach Goodreads-Schnitt. Wo Goodreads fehlt, steht der Audible-Schnitt.' : 'Nur Titel mit Goodreads-Wert, gruppiert in 0,5er-Stufen.'} „Diff.“ = meine Sterne minus Community-Schnitt.</p>
    <div class="rank-wrap"><table class="rank"><thead><tr><th>#</th><th>Titel</th><th>Ich</th><th>Ø</th><th>Diff.</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  app.querySelectorAll('[data-sort]').forEach((el) => el.addEventListener('click', () => { rankSort = el.dataset.sort; renderRanking(); }));
  app.querySelectorAll('[data-rt]').forEach((el) => el.addEventListener('click', () => { rankType = el.dataset.rt; renderRanking(); }));
}

// Serien: "Name #3" → Name + Bandnummer; Ausgabe-Zusätze ignorieren
function seriesName(b) {
  return String(b.series || '').replace(/\s*#[\d.]+(\s*[-–]\s*[\d.]+)?\s*$/, '').replace(/\s*[([](German|Deutsche) Edition[)\]]/i, '').trim();
}
function seriesNo(b) {
  const m = String(b.series || '').match(/#([\d.]+)/);
  return m ? parseFloat(m[1]) : null;
}
function seriesRow(b) {
  const name = seriesName(b);
  if (!name) return '';
  const n = books.filter((x) => seriesName(x) === name).length;
  const no = seriesNo(b);
  return `<a href="#/s/${encodeURIComponent(name)}">${esc(name)}</a>${no != null ? `, Band ${esc(String(no).replace('.', ','))}` : ''} <span class="muted">· ${n} Titel im Regal</span>`;
}
function renderSeries(name) {
  const list = books.filter((b) => seriesName(b) === name).sort((a, b) => (seriesNo(a) ?? 999) - (seriesNo(b) ?? 999) || (a.finished || a.added || '').localeCompare(b.finished || b.added || '') || a.title.localeCompare(b.title));
  const done = list.filter((b) => b.status === 'read').length;
  app.innerHTML = `<h1>Serie: ${esc(name)}</h1>
    <p class="muted" style="margin:0">${list.length} Titel · ${done} fertig · nach Band sortiert · <a href="#/">Filter aufheben, ganzes Regal</a></p>
    ${list.length ? shelfHtml(list) : '<div class="empty">Keine Titel in dieser Serie.</div>'}<div class="cards">${list.map(cardHtml).join('')}</div>
    ${missingSeriesHtml(name, list)}`;
  bindAddMissing(name, list);
}
// Cover, ISBN, Verlag, Seiten und deutschen Klappentext nachschlagen (Google Books, Ersatz: Open Library).
// Nur deutschsprachige Treffer; was nicht gefunden wird, bleibt leer.
async function lookupDetails(title, author, type, lang = 'de') {
  const out = {};
  const withTimeout = (url) => Promise.race([fetch(url).then((r) => (r.ok ? r.json() : null)), new Promise((r) => setTimeout(() => r(null), 6000))]).catch(() => null);
  const ft = fold(title);
  try {
    const q = `intitle:${title.replace(/\s+[–-]\s+/g, ' ').replace(/[:.]/g, ' ')} inauthor:${author.split(' ').pop()}`;
    const g = await withTimeout(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&langRestrict=${lang}&maxResults=10&printType=books`);
    const items = (g?.items || []).map((i) => i.volumeInfo).filter((vi) => vi.language === lang && fold(`${vi.title} ${vi.subtitle || ''}`).startsWith(ft.slice(0, 12)));
    const best = items.find((vi) => vi.description && vi.imageLinks) || items.find((vi) => vi.description) || items[0];
    if (best) {
      const ids = best.industryIdentifiers || [];
      const isbn = (ids.find((i) => i.type === 'ISBN_13') || ids.find((i) => i.type === 'ISBN_10'))?.identifier;
      if (isbn) out.isbn = isbn;
      const desc = items.map((vi) => vi.description).find(Boolean);
      if (desc && lang === 'de') out.description = desc.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
      const img = (items.find((vi) => vi.imageLinks) || {}).imageLinks;
      if (img?.thumbnail) out.cover = img.thumbnail.replace(/^http:/, 'https:').replace('&edge=curl', '');
      if (best.publisher) out.publisher = best.publisher;
      if (best.pageCount && type === 'book') out.total = best.pageCount;
    }
  } catch (e) { console.warn(e); }
  if (!out.cover || !out.isbn) {
    try {
      const o = await withTimeout(`https://openlibrary.org/search.json?title=${encodeURIComponent(title)}&author=${encodeURIComponent(author)}&language=${lang === 'de' ? 'ger' : 'eng'}&limit=3&fields=cover_i,isbn,publisher`);
      const d = o?.docs?.[0];
      if (d) {
        if (!out.cover && d.cover_i) out.cover = `https://covers.openlibrary.org/b/id/${d.cover_i}-L.jpg`;
        if (!out.isbn && d.isbn?.length) out.isbn = d.isbn.find((i) => i.startsWith('978')) || d.isbn[0];
      }
    } catch (e) { console.warn(e); }
  }
  return out;
}
// Fehlenden Band per Knopf ins Regal aufnehmen (Status: Wunschliste, später unter „Bearbeiten“ änderbar)
let missingShown = [];
function bindAddMissing(name, list) {
  app.querySelectorAll('[data-add-missing]').forEach((btn) => btn.addEventListener('click', async () => {
    const v = missingShown[+btn.dataset.addMissing];
    if (!v) return;
    if (!canEdit()) { try { sessionStorage.setItem('after_login', location.hash); } catch {} toast('Zum Hinzufügen bitte zuerst freischalten.', 4000); location.hash = '#/login'; return; }
    const type = btn.dataset.kind;
    const info = seriesInfo[name] || {};
    const langs = list.map((b) => b.language).filter(Boolean);
    const language = langs.filter((l) => l === 'Englisch').length > langs.length / 2 ? 'Englisch' : 'Deutsch';
    const author = info.author || list[0]?.author || '';
    const id = uniqueId(`${author} ${v.title}`);
    const entry = { id, type, status: 'want', source: 'manuell', language, title: v.title, author,
      series: v.no != null && v.no > 0 ? `${name} #${v.no}` : name, added: today(), ...(v.year ? { published: String(v.year) } : {}) };
    app.querySelectorAll('[data-add-missing]').forEach((x) => (x.disabled = true));
    toast('Suche Cover, ISBN und Klappentext …', 6000);
    Object.assign(entry, await lookupDetails(v.title, author, type, language === 'Englisch' ? 'en' : 'de'));
    try {
      await save((all) => (all.some((b) => b.id === id) ? all : [...all, entry]), `Aufgenommen: ${v.title}`);
      const got = [entry.cover && 'Cover', entry.isbn && 'ISBN', entry.description && 'Klappentext'].filter(Boolean);
      toast(`„${v.title}“ angelegt${got.length ? ` (mit ${got.join(', ')})` : ''}. Jetzt Status und Daten anpassen.`, 5000);
      location.hash = `#/edit/${encodeURIComponent(id)}`;
    } catch (e) { toast(e.message, 5000); app.querySelectorAll('[data-add-missing]').forEach((x) => (x.disabled = false)); }
  }));
}
// Bände der Serie, die (noch) nicht im Regal stehen, aus data/series.json
function missingSeriesHtml(name, list) {
  const info = seriesInfo[name];
  if (!info?.more?.length) return '';
  const own = allBooks.filter((b) => seriesName(b) === name).map((b) => fold(b.title));
  const names = (v) => [v.title, ...(v.alt || [])].map(fold);
  const more = info.more.filter((v) => !own.some((t) => names(v).some((n) => t === n || t.startsWith(n + ':') || t.split(' / ').includes(n))))
    .sort((a, b) => (a.no ?? 999) - (b.no ?? 999));
  if (!more.length) return '';
  missingShown = more;
  const author = info.author || list[0]?.author || '';
  const q = (v) => encodeURIComponent(`${v.title} ${author}`.trim());
  return `<h2 id="fehlend">Weitere Bücher dieser Serie</h2>
    <p class="muted" style="margin:0 0 8px">${more.length} ${more.length === 1 ? 'Band steht' : 'Bände stehen'} nicht in deinem Regal. Mit <b>+ Buch</b> oder <b>+ Hörbuch</b> legst du einen Band an und kannst ihn danach bearbeiten.</p>
    <ul class="more-list">${more.map((v, i) => `<li>
      <span class="more-no">${v.no != null && v.no > 0 ? esc(String(v.no).replace('.', ',')) : '·'}</span>
      <span class="more-title">${esc(v.title)}${v.year ? ` <span class="muted">(${esc(v.year)})</span>` : ''}</span>
      <span class="more-links">${true ? `<button type="button" class="more-add" data-add-missing="${i}" data-kind="book" title="Als Buch ins Regal aufnehmen">+ Buch</button>
      <button type="button" class="more-add" data-add-missing="${i}" data-kind="audiobook" title="Als Hörbuch ins Regal aufnehmen">+ Hörbuch</button>` : ''}<a class="shop" href="https://www.audible.de/search?keywords=${q(v)}" target="_blank" rel="noopener">Audible</a>
      <a class="shop" href="https://www.amazon.de/s?k=${q(v)}&i=stripbooks" target="_blank" rel="noopener">Amazon</a></span></li>`).join('')}</ul>`;
}

// ---------- News: neue und angekündigte Bände zu Serien im Regal (data/news.json) ----------
const NEWS_KIND = { hinweis: 'Hinweis', neu: 'Neuer Band', angekuendigt: 'Angekündigt', nachfolge: 'Nachfolgeserie', spinoff: 'Spin-off', deutsch: 'Deutsche Ausgabe', autor: 'Neues vom Autor' };
function newsDate(n) {
  if (n.dateText) return n.dateText;
  if (!n.date) return 'ohne Termin';
  const [y, m, d] = n.date.split('-');
  return d ? fmtDate(n.date) : m ? `${MONTHS[+m - 1]} ${y}` : y;
}
function newsItemHtml(n) {
  const name = n.series || '';
  const own = name ? books.filter((b) => seriesName(b) === name) : [];
  const read = own.filter((b) => b.status === 'read').length;
  const titles = [n.title, n.titleDe, ...(n.alt || [])].filter(Boolean).map(fold);
  const have = allBooks.find((b) => titles.includes(fold(b.title)));
  const missingOld = (seriesInfo[name]?.more || []).filter((v) => !allBooks.some((b) => fold(b.title) === fold(v.title))).length;
  const shopTitle = n.shopTitle || n.titleDe || n.title;
  const q = encodeURIComponent(`${shopTitle} ${n.author || ''}`.trim());
  const audible = n.audible || `https://www.audible.de/search?keywords=${q}`;
  const amazon = n.amazon || `https://www.amazon.de/s?k=${q}&i=stripbooks`;
  const future = n.date && n.date > today().slice(0, n.date.length);
  return `<li class="news-item${have ? ' have' : ''}">
    <div class="news-head">
      <span class="news-kind ${esc(n.kind)}">${esc(NEWS_KIND[n.kind] || n.kind)}</span>
      <span class="news-date${future ? ' future' : ''}">${future && !n.dateText ? 'erscheint ' : ''}${esc(newsDate(n))}${n.uncertain ? ' <span class="muted">(unsicher)</span>' : ''}</span>
    </div>
    <div class="news-title">${esc(n.titleDe || n.title)}${n.no != null ? ` <span class="muted">· Band ${esc(String(n.no).replace('.', ','))}</span>` : ''}</div>
    ${n.titleDe && n.title !== n.titleDe ? `<div class="muted news-orig">Original: ${esc(n.title)}</div>` : ''}
    <div class="news-by">${esc(n.author || '')}${name ? ` · ${own.length ? `<a href="#/s/${encodeURIComponent(name)}">${esc(n.seriesLabel || name)}</a>` : esc(n.seriesLabel || name)}` : ''}${own.length ? ` <span class="muted">(${read} von ${own.length} im Regal gelesen)</span>` : ''}</div>
    ${n.note ? `<p class="news-note">${esc(n.note)}</p>` : ''}
    ${have ? `<p class="news-note">Steht schon im Regal: <a href="${link(have)}">${esc(have.title)}</a></p>` : ''}
    ${missingOld ? `<p class="news-note muted">Dir fehlen außerdem noch <a href="#/s/${encodeURIComponent(name)}#fehlend">${missingOld} ältere ${missingOld === 1 ? 'Band' : 'Bände'}</a>.</p>` : ''}
    <div class="news-links">
      ${have || n.noShop ? '' : `<a class="shop" href="${esc(audible)}" target="_blank" rel="noopener">Audible</a> <a class="shop" href="${esc(amazon)}" target="_blank" rel="noopener">Amazon</a> · `}
      <span class="muted">Quelle:</span> ${(n.sources || []).map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.label)}</a>`).join(', ')}
    </div>
  </li>`;
}
function renderNews() {
  if (!newsInfo) {
    app.innerHTML = '<div class="empty">Lade News …</div>';
    fetch(`data/news.json?t=${Date.now()}`).then((r) => (r.ok ? r.json() : { items: [] })).then((a) => { newsInfo = a; if (location.hash.startsWith('#/news')) route(); })
      .catch(() => { newsInfo = { items: [] }; route(); });
    return;
  }
  const items = newsInfo.items || [];
  const sort = (a, b) => (b.date || '0000').localeCompare(a.date || '0000');
  const group = (title, intro, list) => (list.length ? `<h2>${title}</h2><p class="muted news-intro">${intro}</p><ul class="news-list">${list.sort(sort).map(newsItemHtml).join('')}</ul>` : '');
  app.innerHTML = `<h1>News</h1>
    <p class="muted" style="margin:0">Neue und angekündigte Bücher zu Serien und Autor:innen aus deinem Regal · Stand ${esc(fmtDate(newsInfo.stand))}</p>
    ${group('Serien, die du komplett gelesen hast', 'Hier gibt es einen neuen Band, eine Fortsetzung oder eine Nachfolgeserie.', items.filter((n) => n.prio === 1))}
    ${group('Weitere Serien und Autor:innen', 'Neuerscheinungen zu Serien, die du angefangen hast, und zu Autor:innen, die du viel liest.', items.filter((n) => n.prio !== 1))}
    ${items.length ? '' : '<div class="empty">Noch keine News.</div>'}
    ${newsInfo._hinweis ? `<p class="muted news-foot">${esc(newsInfo._hinweis)}</p>` : ''}`;
}

// Suche über Titel, Autor:in, Sprecher:in, Serie, Tags, Verlag, ISBN
const fold = (x) => String(x || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss');
const origTitle = (b) => b.originalTitle || ((b.description || '').match(/Original: „([^“]+)“/) || [])[1] || '';
// Andere Sprachausgaben (Deutsch/Englisch) über Open Library: Werk suchen, Ausgaben nach Sprache gruppieren
const editionCache = new Map();
async function findEditions(q) {
  if (editionCache.has(q)) return editionCache.get(q);
  const get = (u) => Promise.race([fetch(u).then((r) => (r.ok ? r.json() : null)), new Promise((r) => setTimeout(() => r(null), 8000))]).catch(() => null);
  const res = await get(`https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&limit=4&fields=key,title,author_name,first_publish_year,language`);
  const works = (res?.docs || []).filter((d) => (d.language || []).includes('ger') && (d.language || []).includes('eng')).slice(0, 3);
  const out = [];
  for (const w of works) {
    const ed = await get(`https://openlibrary.org${w.key}/editions.json?limit=200`);
    const by = { de: new Map(), en: new Map() };
    for (const e of ed?.entries || []) {
      const langs = (e.languages || []).map((l) => l.key);
      const k = langs.includes('/languages/ger') ? 'de' : langs.includes('/languages/eng') ? 'en' : null;
      if (!k || !e.title) continue;
      const t = e.title.trim(), key = fold(t);
      const year = (String(e.publish_date || '').match(/\d{4}/) || [])[0];
      const prev = by[k].get(key);
      if (!prev || (year && (!prev.year || year < prev.year))) by[k].set(key, { title: t, year, publisher: (e.publishers || [])[0] || prev?.publisher || '' });
    }
    if (by.de.size && by.en.size) out.push({ author: (w.author_name || [])[0] || '', year: w.first_publish_year, de: [...by.de.values()].slice(0, 3), en: [...by.en.values()].slice(0, 3) });
  }
  editionCache.set(q, out);
  return out;
}
function editionsHtml(list) {
  if (!list.length) return '';
  const own = (t) => { const f = fold(t); return books.find((b) => [b.title, origTitle(b)].some((x) => { const g = fold(x); return g && (g === f || (f.length >= 6 && (g.startsWith(f + ' ') || g.startsWith(f + ':') || g.includes('(' + f + ')')))); })); };
  const item = (e, author) => {
    const mine = own(e.title);
    const q = encodeURIComponent(`${e.title} ${author}`.trim());
    return `<li><span class="more-title">${mine ? `<a href="${link(mine)}">${esc(e.title)}</a> <span class="muted">(im Regal)</span>` : esc(e.title)}${e.year ? ` <span class="muted">(${esc(e.year)}${e.publisher ? `, ${esc(e.publisher)}` : ''})</span>` : ''}</span>
      ${mine ? '' : `<span class="more-links"><a class="shop" href="https://www.audible.de/search?keywords=${q}" target="_blank" rel="noopener">Audible</a> <a class="shop" href="https://www.amazon.de/s?k=${q}&i=stripbooks" target="_blank" rel="noopener">Amazon</a></span>`}</li>`;
  };
  return `<h2>Ausgaben auf Deutsch und Englisch</h2><p class="muted" style="margin:0 0 8px">Gefunden über Open Library.</p>` + list.map((w) => `
    <div class="editions"><div class="ed-head">${esc(w.author)}${w.year ? ` · Original ${esc(w.year)}` : ''}</div>
    <div class="ed-cols">
      <div class="ed-col de"><div class="ed-lang"><span class="lang-badge de">DE</span> Deutsche Ausgabe</div><ul class="more-list">${w.de.map((e) => item(e, w.author)).join('')}</ul></div>
      <div class="ed-col en"><div class="ed-lang"><span class="lang-badge en">EN</span> Englische Ausgabe</div><ul class="more-list">${w.en.map((e) => item(e, w.author)).join('')}</ul></div>
    </div></div>`).join('');
}
function searchBooks(q) {
  const words = fold(q).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return books.filter((b) => {
    const hay = fold([b.title, origTitle(b), b.author, b.narrator, b.series, (b.tags || []).join(' '), b.publisher, b.isbn, b.asin].join(' '));
    return words.every((w) => hay.includes(w));
  }).sort((a, b) => {
    const ta = fold(a.title).startsWith(fold(q)) ? 0 : 1, tb = fold(b.title).startsWith(fold(q)) ? 0 : 1;
    return ta - tb || (b.finished || b.added || '').localeCompare(a.finished || a.added || '');
  });
}
function renderSearch(q = '') {
  app.innerHTML = `<h1>Suche</h1>
    <form class="search-form" role="search" onsubmit="return false">
      <input id="q" type="search" enterkeyhint="search" autocomplete="off" placeholder="Titel, Autor:in, Serie, Sprecher:in …" value="${esc(q)}" aria-label="Suche">
    </form>
    <div id="search-results"></div><div id="search-editions"></div>`;
  const input = document.getElementById('q');
  const out = document.getElementById('search-results');
  const edOut = document.getElementById('search-editions');
  let te;
  const show = () => {
    const v = input.value.trim();
    const hit = searchBooks(v);
    history.replaceState(null, '', v ? `#/suche/${encodeURIComponent(v)}` : '#/suche');
    route._last = location.hash.slice(1);
    clearTimeout(te); edOut.innerHTML = '';
    if (v.length >= 3) te = setTimeout(async () => {
      edOut.innerHTML = '<p class="muted">Suche Ausgaben auf Deutsch und Englisch …</p>';
      const list = await findEditions(v);
      if (input.value.trim() === v) edOut.innerHTML = editionsHtml(list);
    }, 700);
    if (!v) { out.innerHTML = '<p class="muted">Mindestens ein Suchwort eingeben. Mehrere Wörter müssen alle vorkommen. Gesucht wird auch im Originaltitel, und darunter erscheinen die deutschen und englischen Ausgaben.</p>'; return; }
    if (!hit.length) { out.innerHTML = `<p class="muted">Nichts in deinem Regal gefunden für „${esc(v)}“.</p>`; return; }
    const shown = hit.slice(0, 60);
    out.innerHTML = `<p class="muted" style="margin:0">${hit.length} Treffer${hit.length > shown.length ? `, die ersten ${shown.length} angezeigt` : ''}</p>
      ${shelfHtml(shown)}<div class="cards">${shown.map(cardHtml).join('')}</div>`;
    colorizeSpines();
  };
  let t;
  input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(show, 150); });
  show();
  if (!q || matchMedia('(hover: hover)').matches) input.focus();
}

function renderFiltered(kind, value) {
  const list = books.filter((b) => (kind === 'a' ? b.author === value : (b.tags || []).includes(value))).sort((a, b) => (b.finished || b.added || '').localeCompare(a.finished || a.added || ''));
  const au = kind === 'a' ? authors[value] : null;
  const gr = au?.goodreads ? ` · <a href="https://www.goodreads.com/author/show/${encodeURIComponent(au.goodreads)}" target="_blank" rel="noopener">Goodreads</a>` : '';
  app.innerHTML = `<h1>${kind === 'a' ? esc(value) : `Tag: ${esc(value)}`}</h1><p class="muted" style="margin:0">${list.length} Titel${gr}</p>
    ${shelfHtml(list)}<div class="cards">${list.map(cardHtml).join('')}</div>`;
}

// Schnelles Tracken direkt auf der Detailseite
function quickTrackHtml(b) {
  const audio = isAudio(b);
  return `<form class="panel form" id="track">
    <h3 style="margin:0">Fortschritt eintragen</h3>
    <div class="row">
      <label class="field"><span>${audio ? 'Gehört bis (h:mm)' : 'Seite'}</span>
        <input name="progress" inputmode="${audio ? 'text' : 'numeric'}" placeholder="${audio ? '5:30' : 'Seite'}" value="${b.progress != null ? esc(audio ? hhmm(b.progress) : b.progress) : ''}"></label>
      <label class="field"><span>Datum</span><input name="date" type="date" value="${today()}"></label>
    </div>
    <label class="field"><span>Notiz (optional)</span><input name="note" placeholder="Gedanke, Stelle, Eindruck …"></label>
    <div class="actions" style="margin:0">
      <button class="btn primary" type="submit">Speichern</button>
      ${b.status !== 'read' ? '<button class="btn" type="button" data-finish>✓ Fertig</button>' : ''}
      ${b.status === 'want' ? '<button class="btn" type="button" data-start>Anfangen</button>' : ''}
    </div>
  </form>`;
}
function bindQuickTrack(b) {
  const form = document.getElementById('track');
  const audio = isAudio(b);
  const run = async (fn, msg, okText) => {
    form.querySelectorAll('button').forEach((x) => (x.disabled = true));
    try { await save((list) => { const x = list.find((y) => y.id === b.id); if (x) fn(x); return list; }, msg); toast(okText); route(); }
    catch (e) { toast(e.message, 5000); form.querySelectorAll('button').forEach((x) => (x.disabled = false)); }
  };
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const raw = fd.get('progress');
    const val = raw === '' ? null : audio ? parseDuration(raw) : Number(raw);
    if (Number.isNaN(val)) { toast('Fortschritt nicht erkannt. Beispiel: 5:30'); return; }
    const date = fd.get('date') || today();
    const note = fd.get('note').trim();
    if (val == null && !note) { toast('Bitte Fortschritt oder Notiz eingeben.'); return; }
    run((x) => {
      if (val != null) x.progress = val;
      if (x.status === 'want') { x.status = 'reading'; x.started ||= date; }
      if (x.total && val != null && val >= x.total) { x.status = 'read'; x.finished ||= date; }
      (x.log ||= []).push({ date, ...(val != null ? { progress: val } : {}), ...(note ? { note } : {}) });
    }, `Fortschritt: ${b.title}`, 'Gespeichert');
  });
  form.querySelector('[data-finish]')?.addEventListener('click', () => {
    const date = new FormData(form).get('date') || today();
    run((x) => { x.status = 'read'; x.finished = date; x.started ||= date; if (x.total) x.progress = x.total; (x.log ||= []).push({ date, note: 'Fertig' }); }, `Fertig: ${b.title}`, 'Als fertig markiert. Bewertung und Kommentar unter „Bearbeiten“.');
  });
  form.querySelector('[data-start]')?.addEventListener('click', () => {
    const date = new FormData(form).get('date') || today();
    run((x) => { x.status = 'reading'; x.started = date; (x.log ||= []).push({ date, note: 'Angefangen' }); }, `Angefangen: ${b.title}`, 'Viel Spaß!');
  });
}

// Formular für Neu & Bearbeiten
function renderForm(id) {
  if (!canEdit()) { try { sessionStorage.setItem('after_login', location.hash); } catch {} location.hash = '#/login'; return; }
  const existing = id ? books.find((b) => b.id === id) : null;
  if (id && !existing) { app.innerHTML = '<div class="empty">Eintrag nicht gefunden.</div>'; return; }
  const b = existing || { type: 'book', status: 'reading', rating: 0, tags: [], quotes: [] };
  const audio = isAudio(b);
  const radio = (name, val, label, cur) => `<label><input type="radio" name="${name}" value="${val}" ${cur === val ? 'checked' : ''}>${label}</label>`;
  app.innerHTML = `
    <h1>${existing ? 'Bearbeiten' : 'Neu eintragen'}</h1>
    ${existing ? '' : `<div class="panel form">
      <label class="field"><span>Suchen (Titel, Autor:in oder ISBN), füllt Cover und Daten aus</span>
        <input id="lookup" type="search" placeholder="z. B. Der Schwarm Schätzing" enterkeyhint="search"></label>
      <div class="results" id="results"></div>
    </div>`}
    <form class="form" id="edit">
      <div id="lang-switch"></div>
      <div class="seg">${radio('type', 'book', 'Buch', b.type)}${radio('type', 'audiobook', 'Hörbuch', b.type)}</div>
      <label class="field"><span>Titel *</span><input name="title" required value="${esc(b.title)}"></label>
      <label class="field"><span>Autor:in</span><input name="author" value="${esc(b.author)}"></label>
      <label class="field" data-audio ${audio ? '' : 'hidden'}><span>Gelesen von (Sprecher:in)</span><input name="narrator" value="${esc(b.narrator)}"></label>
      <div class="row">
        <label class="field"><span data-total-label>${audio ? 'Länge (h:mm)' : 'Seiten'}</span><input name="total" value="${esc(audio ? hhmm(b.total) : b.total ?? '')}"></label>
        <label class="field"><span>Serie</span><input name="series" value="${esc(b.series)}"></label>
      </div>
      <div class="field"><span>Status</span><div class="seg status">${Object.entries(STATUS).map(([k, v]) => radio('status', k, v.label, b.status)).join('')}</div></div>
      <div class="row">
        <label class="field"><span>Angefangen</span><input type="date" name="started" value="${esc(b.started)}"></label>
        <label class="field"><span>Fertig</span><input type="date" name="finished" value="${esc(b.finished)}"></label>
      </div>
      <div class="field"><span>Bewertung (5 Sterne = Stern am Buchrücken)</span><div class="rating-input" id="rating">${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-r="${n}" aria-label="${n} Sterne">★</button>`).join('')}</div></div>
      <label class="field"><span>Kommentar (Absätze durch Leerzeile)</span><textarea name="review" placeholder="Was hat dir gefallen, was nicht?">${esc(b.review)}</textarea></label>
      <label class="field"><span>Zitate (durch Leerzeile getrennt)</span><textarea name="quotes">${esc((b.quotes || []).join('\n\n'))}</textarea></label>
      <label class="field"><span>Tags (durch Komma getrennt)</span><input name="tags" value="${esc((b.tags || []).join(', '))}" placeholder="scifi, krimi, sachbuch"></label>
      <div class="row">
        <label class="field"><span>Erschienen</span><input name="published" value="${esc(b.published)}" inputmode="numeric"></label>
        <label class="field"><span>ISBN</span><input name="isbn" value="${esc(b.isbn)}" inputmode="numeric"></label>
      </div>
      <div class="row">
        <label class="field"><span>Verlag</span><input name="publisher" value="${esc(b.publisher)}"></label>
        <label class="field"><span>Sprache</span><select name="language">${['', 'Deutsch', 'Englisch'].map((l) => `<option value="${l}" ${(b.language || '') === l ? 'selected' : ''}>${l || '–'}</option>`).join('')}</select></label>
      </div>
      <label class="field"><span>Cover-URL</span><input name="cover" type="url" value="${esc(b.cover)}"></label>
      <label style="display:flex;gap:8px;align-items:center;min-height:44px"><input type="checkbox" name="hidden" ${b.hidden ? 'checked' : ''} style="width:auto;min-height:0"> Ausblenden (z. B. Kinderhörbuch, erscheint nirgends auf der Seite)</label>
      <label style="display:flex;gap:8px;align-items:center;min-height:44px"><input type="checkbox" name="favorite" ${b.favorite ? 'checked' : ''} style="width:auto;min-height:0"> Lieblingsbuch (Stern am Buchrücken)</label>
      <div class="row">
        <label class="field"><span>Farbe des Buchrückens</span><input name="color" type="color" value="${esc(spineColor(b).length === 7 ? spineColor(b) : '#8c2f23')}"></label>
        <label class="field"><span>&nbsp;</span><label style="display:flex;gap:8px;align-items:center;min-height:44px"><input type="checkbox" name="autocolor" ${b.color ? '' : 'checked'} style="width:auto;min-height:0"> automatisch aus Cover</label></label>
      </div>
      <div class="actions">
        <button class="btn primary" type="submit">Speichern</button>
        ${existing ? '<button class="btn danger" type="button" id="del">Löschen</button>' : ''}
        <a class="btn" href="${existing ? link(b) : '#/'}">Abbrechen</a>
      </div>
    </form>`;

  const form = document.getElementById('edit');
  let rating = Number(b.rating) || 0;
  const paintRating = () => form.querySelectorAll('[data-r]').forEach((x) => x.classList.toggle('on', Number(x.dataset.r) <= rating));
  paintRating();
  form.querySelectorAll('[data-r]').forEach((x) => x.addEventListener('click', () => { const n = Number(x.dataset.r); rating = rating === n ? 0 : n; paintRating(); }));
  form.querySelectorAll('input[name="type"]').forEach((r) => r.addEventListener('change', () => {
    const a = form.type.value === 'audiobook';
    form.querySelector('[data-audio]').hidden = !a;
    form.querySelector('[data-total-label]').textContent = a ? 'Länge (h:mm)' : 'Seiten';
  }));
  form.color.addEventListener('input', () => (form.autocolor.checked = false));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const type = fd.get('type');
    const total = type === 'audiobook' ? parseDuration(fd.get('total')) : fd.get('total') ? Number(fd.get('total')) : null;
    if (Number.isNaN(total)) { toast(type === 'audiobook' ? 'Länge bitte als h:mm, z. B. 12:30' : 'Seitenzahl bitte als Zahl'); return; }
    const data = {
      type, title: fd.get('title').trim(), author: fd.get('author').trim(),
      narrator: type === 'audiobook' ? fd.get('narrator').trim() : '',
      total, series: fd.get('series').trim(), status: fd.get('status'),
      started: fd.get('started'), finished: fd.get('finished'), rating,
      review: fd.get('review').trim(),
      quotes: fd.get('quotes').split(/\n\s*\n/).map((q) => q.trim()).filter(Boolean),
      tags: fd.get('tags').split(',').map((t) => t.trim().toLowerCase()).filter(Boolean),
      published: fd.get('published').trim(), isbn: fd.get('isbn').trim(), cover: fd.get('cover').trim(),
      publisher: fd.get('publisher').trim(), language: fd.get('language'),
      color: fd.get('autocolor') ? '' : fd.get('color'),
      favorite: !!fd.get('favorite'),
      hidden: !!fd.get('hidden'),
    };
    if (data.status === 'read' && !data.finished) data.finished = today();
    if (data.status === 'reading' && !data.started) data.started = today();
    if (!data.color && data.cover) data.color = (await coverColor(data.cover)) || '';
    for (const k of Object.keys(data)) if (data[k] === '' || data[k] == null || (Array.isArray(data[k]) && !data[k].length) || (k === 'rating' && !data[k]) || data[k] === false) delete data[k];
    const newId = existing ? existing.id : uniqueId(`${data.author || ''} ${data.title}`);
    form.querySelector('[type=submit]').disabled = true;
    try {
      await save((list) => {
        const i = list.findIndex((x) => x.id === newId);
        if (i >= 0) {
          // Felder, die das Formular nicht kennt (Goodreads-ID, Klappentext, Verlauf …), bleiben erhalten
          const FORM = ['type', 'title', 'author', 'narrator', 'total', 'series', 'status', 'started', 'finished', 'rating', 'review', 'quotes', 'tags', 'published', 'isbn', 'cover', 'color', 'favorite', 'hidden', 'publisher', 'language'];
          const keep = Object.fromEntries(Object.entries(list[i]).filter(([k]) => !FORM.includes(k)));
          list[i] = { ...keep, ...data };
        } else list.push({ id: newId, added: today(), ...data });
        return list;
      }, `${existing ? 'Aktualisiert' : 'Neu'}: ${data.title}`);
      toast('Gespeichert');
      location.hash = data.hidden ? "#/" : `#/b/${encodeURIComponent(newId)}`;
    } catch (err) { toast(err.message, 5000); form.querySelector('[type=submit]').disabled = false; }
  });

  document.getElementById('del')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    if (btn.dataset.confirm !== '1') { btn.dataset.confirm = '1'; btn.textContent = 'Wirklich löschen?'; return; }
    btn.disabled = true;
    try { await save((list) => list.filter((x) => x.id !== existing.id), `Gelöscht: ${existing.title}`); toast('Gelöscht'); location.hash = '#/'; }
    catch (err) { toast(err.message, 5000); btn.disabled = false; }
  });

  // Suche bei Open Library
  const lookup = document.getElementById('lookup');
  if (lookup) {
    let timer;
    const results = document.getElementById('results');
    lookup.addEventListener('input', () => {
      clearTimeout(timer);
      const q = lookup.value.trim();
      if (q.length < 3) { results.innerHTML = ''; return; }
      timer = setTimeout(async () => {
        results.innerHTML = '<div class="muted">Suche …</div>';
        try {
          const isIsbn = /^[\d-]{10,17}x?$/i.test(q);
          const url = `https://openlibrary.org/search.json?${isIsbn ? 'isbn' : 'q'}=${encodeURIComponent(isIsbn ? q.replace(/-/g, '') : q)}&limit=8&fields=key,title,author_name,first_publish_year,cover_i,isbn,number_of_pages_median,language`;
          const docs = (await (await fetch(url)).json()).docs || [];
          if (!docs.length) { results.innerHTML = '<div class="muted">Nichts gefunden. Du kannst die Felder auch von Hand ausfüllen.</div>'; return; }
          results.innerHTML = docs.map((d, i) => `<button type="button" class="result" data-i="${i}">
            ${d.cover_i ? `<img src="https://covers.openlibrary.org/b/id/${d.cover_i}-S.jpg" alt="" loading="lazy">` : '<img alt="">'}
            <span><b>${esc(d.title)}</b><br><span class="muted">${esc((d.author_name || []).join(', '))}${d.first_publish_year ? ` · ${d.first_publish_year}` : ''}</span></span></button>`).join('');
          results.querySelectorAll('.result').forEach((el) => el.addEventListener('click', () => {
            const d = docs[Number(el.dataset.i)];
            form.title.value = d.title || '';
            form.author.value = (d.author_name || []).join(', ');
            form.published.value = d.first_publish_year || '';
            if (d.cover_i) form.cover.value = `https://covers.openlibrary.org/b/id/${d.cover_i}-L.jpg`;
            const isbn = (d.isbn || []).find((x) => x.length === 13) || (d.isbn || [])[0];
            if (isbn) form.isbn.value = isbn;
            if (form.type.value === 'book' && d.number_of_pages_median) form.total.value = d.number_of_pages_median;
            results.innerHTML = '';
            lookup.value = '';
            toast('Übernommen, bitte prüfen');
            if (d.key) showLangSwitch(form, d.key);
          }));
        } catch { results.innerHTML = '<div class="muted">Suche gerade nicht erreichbar.</div>'; }
      }, 450);
    });
  }
}

// Nach Auswahl eines Suchtreffers: deutsche und englische Ausgabe anbieten, Klick füllt das Formular
async function workEditions(key) {
  const r = await fetch(`https://openlibrary.org${key}/editions.json?limit=300`).then((x) => (x.ok ? x.json() : null)).catch(() => null);
  const pick = { de: [], en: [] };
  for (const e of r?.entries || []) {
    const langs = (e.languages || []).map((l) => l.key);
    const k = langs.includes('/languages/ger') ? 'de' : langs.includes('/languages/eng') ? 'en' : null;
    if (k && e.title) pick[k].push(e);
  }
  const score = (e) => (e.isbn_13 || e.isbn_10 ? 4 : 0) + (e.covers?.length ? 2 : 0) + (e.publishers?.length ? 1 : 0) + (e.number_of_pages ? 1 : 0);
  const best = (list) => {
    if (!list.length) return null;
    const e = [...list].sort((a, b) => score(b) - score(a))[0];
    return { title: e.subtitle && !/^\d/.test(e.subtitle) ? `${e.title}: ${e.subtitle}` : e.title, isbn: (e.isbn_13 || [])[0] || (e.isbn_10 || [])[0] || '',
      publisher: (e.publishers || [])[0] || '', year: (String(e.publish_date || '').match(/\d{4}/) || [])[0] || '',
      cover: e.covers?.find((c) => c > 0) ? `https://covers.openlibrary.org/b/id/${e.covers.find((c) => c > 0)}-L.jpg` : '', pages: e.number_of_pages || '' };
  };
  return { de: best(pick.de), en: best(pick.en) };
}
async function showLangSwitch(form, key) {
  const box = document.getElementById('lang-switch');
  if (!box) return;
  box.innerHTML = '<div class="lang-switch muted">Suche deutsche und englische Ausgabe …</div>';
  const ed = await workEditions(key);
  if (!ed.de && !ed.en) { box.innerHTML = ''; return; }
  const LBL = { de: ['DE', 'Deutsche Ausgabe', 'Deutsch'], en: ['EN', 'Englische Ausgabe', 'Englisch'] };
  const opt = (k) => { const e = ed[k]; if (!e) return `<div class="lang-opt ${k} off"><span class="lang-badge ${k}">${LBL[k][0]}</span> Keine ${LBL[k][1].toLowerCase()} gefunden</div>`;
    return `<button type="button" class="lang-opt ${k}" data-lang="${k}"><span class="lang-badge ${k}">${LBL[k][0]}</span><span><b>${esc(e.title)}</b><br><span class="muted">${[e.publisher, e.year, e.isbn && `ISBN ${e.isbn}`].filter(Boolean).map(esc).join(' · ')}</span></span></button>`; };
  box.innerHTML = `<div class="lang-switch"><div class="lang-switch-head">Diesen Titel gibt es ${ed.de && ed.en ? 'auf Deutsch und auf Englisch' : ed.de ? 'auf Deutsch' : 'auf Englisch'}. Tippen übernimmt die Daten der Ausgabe:</div>${opt('de')}${opt('en')}</div>`;
  box.querySelectorAll('[data-lang]').forEach((btn) => btn.addEventListener('click', () => {
    const e = ed[btn.dataset.lang];
    form.title.value = e.title; form.isbn.value = e.isbn; form.publisher.value = e.publisher; form.published.value = e.year;
    if (e.cover) form.cover.value = e.cover;
    if (e.pages && form.type.value === 'book') form.total.value = e.pages;
    form.language.value = LBL[btn.dataset.lang][2];
    box.querySelectorAll('.lang-opt').forEach((x) => x.classList.toggle('active', x === btn));
    toast(`${LBL[btn.dataset.lang][1]} übernommen`);
  }));
  // Vorauswahl: deutsche Ausgabe, falls vorhanden (Präferenz), sonst englische
  box.querySelector(`[data-lang="${ed.de ? 'de' : 'en'}"]`)?.click();
}

// ---------- Statistik ----------
let statsType = 'all';
function renderStats() {
  const done = books.filter((b) => b.status === 'read' && b.finished && (statsType === 'all' || b.type === statsType));
  const ys = [...new Set(done.map(yearOf))].sort().reverse();
  const grid = {};
  for (const b of done) { const y = yearOf(b), m = Number(b.finished.slice(5, 7)) - 1; (grid[y] ||= Array(12).fill(0))[m]++; }
  const maxCell = Math.max(1, ...Object.values(grid).flat());
  const maxYear = Math.max(1, ...ys.map((y) => grid[y].reduce((s, v) => s + v, 0)));
  const shade = (v) => (v ? `rgba(155, 42, 34, ${0.15 + 0.85 * (v / maxCell)})` : '#f3eded');
  const btn = (v, l) => `<button type="button" data-st="${v}" aria-pressed="${statsType === v}">${l}</button>`;
  const all = books.filter((b) => b.status === 'read');
  const hours = Math.round(all.filter(isAudio).reduce((s, b) => s + (Number(b.total) || 0), 0) / 60);
  const pages = all.filter((b) => !isAudio(b)).reduce((s, b) => s + (Number(b.total) || 0), 0);
  app.innerHTML = `
    <h1>Statistik</h1>
    <div class="big-numbers">
      <div><b>${all.length}</b><span>Titel fertig</span></div>
      <div><b>${pages.toLocaleString('de-DE')}</b><span>Seiten gelesen</span></div>
      <div><b>${hours.toLocaleString('de-DE')}</b><span>Stunden gehört</span></div>
    </div>
    <div class="filters">${btn('all', 'alles')}${btn('book', 'Bücher')}${btn('audiobook', 'Hörbücher')}</div>
    <div class="heat-wrap"><div class="heat">
      <span></span>${MONTHS.map((m) => `<span class="mh">${m[0]}</span>`).join('')}<span></span>
      ${ys.map((y) => { const row = grid[y]; const tot = row.reduce((s, v) => s + v, 0); return `<span class="y"><a href="#/log/${y}/stats">${y}</a></span>${row.map((v, i) => `<span class="cell" style="background:${shade(v)}" title="${MONTHS[i]} ${y}: ${v}"></span>`).join('')}<span class="tot"><span style="width:${(tot / maxYear) * 100}%"></span>${tot}</span>`; }).join('')}
    </div></div>
    ${ys.length ? '' : '<div class="empty">Noch keine fertigen Titel mit Datum.</div>'}
    <p class="center muted" style="font-size:1rem">Ein Kästchen pro Monat, je dunkler, desto mehr. Jahreszahl antippen für den Jahresrückblick.</p>`;
  app.querySelectorAll('[data-st]').forEach((el) => el.addEventListener('click', () => { statsType = el.dataset.st; renderStats(); }));
}

function renderYearStats(year) {
  const list = books.filter((b) => b.status === 'read' && yearOf(b) === year).sort((a, b) => (a.finished || '').localeCompare(b.finished || ''));
  const ys = [...new Set(books.filter((b) => b.status === 'read').map(yearOf).filter(Boolean))].sort();
  const i = ys.indexOf(year);
  const prev = ys[i - 1], next = ys[i + 1];
  const nav = `<div class="year-links"><span>${prev ? `<a href="#/log/${prev}/stats">${prev}</a>` : ''}</span><a href="#/log/${year}">Zum Log ${year}</a><span>${next ? `<a href="#/log/${next}/stats">${next}</a>` : ''}</span></div>`;
  if (!list.length) { app.innerHTML = `${nav}<div class="year-title"><h1>${esc(year)}</h1></div><div class="empty">Keine fertigen Titel.</div>`; return; }
  const rated = list.filter((b) => b.rating);
  const avg = rated.length ? (rated.reduce((s, b) => s + b.rating, 0) / rated.length).toFixed(1).replace('.', ',') : '–';
  const bks = list.filter((b) => !isAudio(b) && b.total), auds = list.filter((b) => isAudio(b) && b.total);
  const pages = bks.reduce((s, b) => s + b.total, 0), mins = auds.reduce((s, b) => s + b.total, 0);
  const months = Array(12).fill(0); list.forEach((b) => months[Number(b.finished.slice(5, 7)) - 1]++);
  const busiest = months.indexOf(Math.max(...months));
  const mini = (b) => `<a href="${link(b)}">${coverHtml(b)}</a>`;
  const pair = (lt, lv, ls, a, c, rt, rv, rs) => (a && c ? `<div class="pair"><div class="l">${lt}<b>${lv}</b><small>${ls}</small></div>${mini(a)}${mini(c)}<div>${rt}<b>${rv}</b><small>${rs}</small></div></div>` : '');
  const byLen = (arr) => [...arr].sort((a, b) => a.total - b.total);
  const reviewed = list.filter((b) => b.review);
  const words = (b) => b.review.trim().split(/\s+/).length;
  const byWords = [...reviewed].sort((a, b) => words(a) - words(b));
  const d = (x) => new Date(x + 'T12:00:00').toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
  app.innerHTML = `
    ${nav}
    <div class="year-title"><h1>${esc(year)}</h1></div>
    <div class="big-numbers">
      <div><b>${list.length}</b><span>Titel</span></div>
      <div><b>${avg}</b><span>Ø Bewertung</span></div>
      <div><b>${pages.toLocaleString('de-DE')}</b><span>Seiten</span></div>
    </div>
    <div class="big-numbers" style="margin-top:0">
      <div><b>${list.length - list.filter(isAudio).length}</b><span>Bücher</span></div>
      <div><b>${list.filter(isAudio).length}</b><span>Hörbücher</span></div>
      <div><b>${Math.round(mins / 60)}</b><span>Stunden gehört</span></div>
    </div>
    ${bks.length > 1 ? pair('Kürzestes Buch', byLen(bks)[0].total, 'Seiten', byLen(bks)[0], byLen(bks).at(-1), 'Längstes Buch', byLen(bks).at(-1).total, 'Seiten') : ''}
    ${auds.length > 1 ? pair('Kürzestes Hörbuch', hhmm(byLen(auds)[0].total), 'Stunden', byLen(auds)[0], byLen(auds).at(-1), 'Längstes Hörbuch', hhmm(byLen(auds).at(-1).total), 'Stunden') : ''}
    ${list.length > 1 ? pair('Erster Titel', d(list[0].finished), '', list[0], list.at(-1), 'Letzter Titel', d(list.at(-1).finished), '') : ''}
    <p class="center">Aktivster Monat: <b>${MONTHS[busiest]}</b> (${months[busiest]})</p>
    ${byWords.length > 1 ? pair('Kürzester Kommentar', words(byWords[0]), 'Wörter', byWords[0], byWords.at(-1), 'Längster Kommentar', words(byWords.at(-1)), 'Wörter') : ''}
    ${shelfHtml(list)}`;
}

// Pflege: fehlende oder kaputte Cover im Browser nachschlagen und in einem Commit speichern
function coverLoads(url) {
  return new Promise((res) => { const i = new Image(); const t = setTimeout(() => res(false), 8000);
    i.onload = () => { clearTimeout(t); res(i.naturalWidth > 1); }; i.onerror = () => { clearTimeout(t); res(false); }; i.src = url; });
}
function bindCoverRepair() {
  const btn = document.getElementById('cover-repair'), out = document.getElementById('cover-log');
  btn?.addEventListener('click', async () => {
    btn.disabled = true;
    const log = (t) => (out.textContent = t);
    const cand = allBooks.filter((b) => !b.cover);
    const withCover = allBooks.filter((b) => b.cover);
    for (let i = 0; i < withCover.length; i += 12) {
      log(`Prüfe vorhandene Cover … ${i}/${withCover.length}`);
      const ok = await Promise.all(withCover.slice(i, i + 12).map((b) => coverLoads(b.cover)));
      withCover.slice(i, i + 12).forEach((b, k) => { if (!ok[k]) cand.push(b); });
    }
    const found = {}, missed = [];
    for (const [n, b] of cand.entries()) {
      log(`Suche ${n + 1}/${cand.length}: ${b.title}`);
      const lang = b.language === 'Englisch' ? 'en' : 'de';
      const r = await lookupDetails(b.title, b.author || '', b.type, lang);
      if (r.cover && !(await coverLoads(r.cover))) delete r.cover;
      if (r.cover) found[b.id] = r; else missed.push(b.title);
      await new Promise((x) => setTimeout(x, 300));
    }
    const ids = Object.keys(found);
    if (!ids.length) { log(`Keine neuen Cover gefunden (${cand.length} Titel geprüft).`); btn.disabled = false; return; }
    log(`Speichere ${ids.length} Cover …`);
    try {
      await save((list) => list.map((b) => {
        const r = found[b.id]; if (!r) return b;
        const x = { ...b, cover: r.cover }; delete x.color;
        if (r.isbn && !b.isbn) x.isbn = r.isbn;
        if (r.publisher && !b.publisher) x.publisher = r.publisher;
        if (r.description && !b.description) x.description = r.description;
        return x;
      }), `Cover nachgetragen (${ids.length})`);
      log(`${ids.length} von ${cand.length} Covern nachgetragen.${missed.length ? `\nNicht gefunden (${missed.length}): ${missed.join(', ')}` : ''}`);
    } catch (e) { log(e.message); }
    btn.disabled = false;
  });
}

// ---------- Anmelden ----------
function renderLogin() {
  app.innerHTML = `
    <h1>Bearbeiten freischalten</h1>
    ${canEdit() ? `<p>Dieses Gerät ist freigeschaltet.</p><button class="btn" id="logout">Abmelden</button>
    <h2>Pflege</h2>
    <div class="panel"><p style="margin-top:0">Sucht für alle Titel ohne Cover oder mit nicht ladendem Cover die passende Ausgabe (deutsch bzw. englisch je nach Eintrag) bei Google Books und Open Library und trägt Cover, ISBN und Verlag nach. Fehlende Klappentexte werden mit ergänzt. Dauert ein paar Minuten.</p>
    <button class="btn" id="cover-repair">Fehlende Cover suchen</button><div id="cover-log" class="muted" style="margin-top:8px;white-space:pre-line"></div></div>` : `
    <form class="form panel" id="login">
      <p style="margin:0">Zum Bearbeiten braucht dieses Gerät einmalig einen GitHub-Token. Er bleibt nur in diesem Browser gespeichert.</p>
      <p style="margin:0" class="muted">iPhone: Die App auf dem Home-Bildschirm hat einen eigenen Speicher, getrennt von Safari. Der Token muss deshalb einmal direkt in der App eingefügt werden, auch wenn Safari schon freigeschaltet ist.</p>
      <ol style="margin:0;padding-left:22px">
        <li><a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">Fine-grained Token erstellen</a></li>
        <li>Repository access: <b>Only select repositories</b> → <b>${esc(CONFIG.repo)}</b></li>
        <li>Permissions → Repository → <b>Contents: Read and write</b></li>
        <li>Token hier einfügen</li>
      </ol>
      <label class="field"><span>Token</span><input name="token" type="password" autocomplete="off" required placeholder="github_pat_…"></label>
      <div><button class="btn primary" type="submit">Freischalten</button></div>
    </form>`}`;
  if (canEdit()) bindCoverRepair();
  document.getElementById('logout')?.addEventListener('click', () => { try { localStorage.removeItem('gh_token'); } catch {} updateChrome(); toast('Abgemeldet'); location.hash = '#/'; });
  document.getElementById('login')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const t = new FormData(e.target).get('token').trim();
    const r = await fetch(`https://api.github.com/repos/${CONFIG.owner}/${CONFIG.repo}`, { headers: { Authorization: `Bearer ${t}` } });
    const perm = r.ok ? (await r.json()).permissions : null;
    if (!perm?.push) { toast('Token funktioniert nicht oder hat keine Schreibrechte.', 5000); return; }
    try { localStorage.setItem('gh_token', t); } catch { toast('Browser erlaubt kein Speichern.'); return; }
    await load(); updateChrome(); toast('Freigeschaltet'); let next = '#/'; try { next = sessionStorage.getItem('after_login') || '#/'; sessionStorage.removeItem('after_login'); } catch {} location.hash = next;
  });
}

// ---------- Cover-Pop-up über den Buchrücken ----------
// Maus: beim Überfahren. Handy: lange drücken (Antippen öffnet weiterhin die Detailseite).
const pop = document.createElement('div');
pop.id = 'cover-pop';
pop.hidden = true;
document.body.appendChild(pop);
let popFor = null, pressTimer = null, suppressClick = false, popOpenedAt = 0;

function showPop(wrapper, touch) {
  const b = books.find((x) => x.id === wrapper.dataset.id);
  if (!b) return;
  popFor = wrapper;
  const c = spineColor(b);
  pop.innerHTML = `
    <div class="pop-cover ${isAudio(b) ? 'audio' : ''}" style="--spine:${c}">
      <div class="c-fallback"><span>${esc(b.title)}</span><small>${esc(b.author)}</small></div>
      ${b.cover ? `<img src="${esc(b.cover)}" alt="" onerror="this.remove()">` : ''}
    </div>
    <div class="pop-cap">
      <b>${esc(b.title)}</b>
      <span>${esc(b.author || '')}${isAudio(b) ? ' · Hörbuch' : ''}</span>
      ${stars(b.rating)}
      ${touch ? '<small>Antippen für Details</small>' : ''}
    </div>`;
  pop.hidden = false;
  popOpenedAt = Date.now();
  pop.classList.toggle('touch', !!touch);
  const r = wrapper.querySelector('.spine').getBoundingClientRect();
  const pw = pop.offsetWidth, ph = pop.offsetHeight, m = 10;
  let left, top;
  if (touch) {
    left = Math.min(Math.max(m, r.left + r.width / 2 - pw / 2), innerWidth - pw - m);
    top = r.top - ph - m;
    if (top < m) top = Math.min(r.bottom + m, innerHeight - ph - m);
  } else {
    left = r.right + m;
    if (left + pw > innerWidth - m) left = r.left - pw - m;
    top = Math.min(Math.max(m, r.bottom - ph), innerHeight - ph - m);
  }
  pop.style.left = `${Math.max(m, left)}px`;
  pop.style.top = `${Math.max(m, top)}px`;
}
function hidePop() { pop.hidden = true; popFor = null; }

app.addEventListener('pointerover', (e) => {
  if (e.pointerType !== 'mouse') return;
  const w = e.target.closest('.spine-wrapper');
  if (w && w !== popFor) showPop(w, false);
});
app.addEventListener('pointerout', (e) => {
  if (e.pointerType !== 'mouse' || !popFor) return;
  if (!popFor.contains(e.relatedTarget)) hidePop();
});
app.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse') return;
  const w = e.target.closest('.spine-wrapper');
  suppressClick = false;
  if (!w) { hidePop(); return; }
  clearTimeout(pressTimer);
  pressTimer = setTimeout(() => { suppressClick = true; showPop(w, true); navigator.vibrate?.(10); }, 420);
});
['pointerup', 'pointercancel', 'pointermove'].forEach((t) => app.addEventListener(t, (e) => {
  if (e.pointerType === 'mouse') return;
  if (t === 'pointermove' && Math.abs(e.movementX) + Math.abs(e.movementY) < 6) return;
  clearTimeout(pressTimer);
}));
app.addEventListener('click', (e) => {
  if (suppressClick && e.target.closest('.spine-wrapper')) { e.preventDefault(); suppressClick = false; }
}, true);
app.addEventListener('contextmenu', (e) => { if (e.target.closest('.spine-wrapper')) e.preventDefault(); });
document.addEventListener('pointerdown', (e) => { if (!pop.hidden && e.pointerType !== 'mouse' && !e.target.closest('.spine-wrapper, #cover-pop')) hidePop(); });
addEventListener('scroll', () => { if (!pop.hidden && !pop.classList.contains('touch')) hidePop(); }, { passive: true });
addEventListener('hashchange', hidePop);
pop.addEventListener('click', () => { if (popFor && Date.now() - popOpenedAt > 600) { const h = popFor.getAttribute('href'); hidePop(); location.hash = h; } });

// ---------- Router ----------
function updateChrome() {
  document.querySelector('.nav-add').hidden = !canEdit();
  document.getElementById('login-btn').textContent = canEdit() ? 'Abmelden' : 'Bearbeiten';
  const done = books.filter((b) => b.status === 'read');
  const nA = done.filter(isAudio).length;
  document.getElementById('foot-count').textContent = `${books.length} Titel · ${done.length - nA} gelesen · ${nA} gehört`;
}
function route() {
  const h = location.hash.slice(1) || '/';
  { const fab = document.getElementById('fab-add'); if (fab) fab.hidden = /^\/(add|edit|login)/.test(h); }
  const parts = h.split('/').filter(Boolean).map(decodeURIComponent);
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === parts[0]));
  updateChrome();
  const [p0, p1, p2] = parts;
  if (!p0) renderHome();
  else if (p0 === 'b') renderDetail(parts.slice(1).join('/'));
  else if (p0 === 'log' && p2 === 'stats') renderYearStats(p1);
  else if (p0 === 'log') renderLog(p1);
  else if (p0 === 'queue') renderQueue();
  else if (p0 === 'a' || p0 === 't') renderFiltered(p0, p1);
  else if (p0 === 's') renderSeries(parts.slice(1).join('/'));
  else if (p0 === 'suche') renderSearch(parts.slice(1).join('/'));
  else if (p0 === 'add') renderForm(null);
  else if (p0 === 'edit') renderForm(parts.slice(1).join('/'));
  else if (p0 === 'stats') renderStats();
  else if (p0 === 'ranking') renderRanking();
  else if (p0 === 'news') renderNews();
  else if (p0 === 'login') renderLogin();
  else renderHome();
  colorizeSpines();
  if (h !== route._last) window.scrollTo(0, 0);
  route._last = h;
}
document.getElementById('login-btn').addEventListener('click', () => (location.hash = '#/login'));
window.addEventListener('hashchange', route);

app.innerHTML = '<div class="empty">Lade …</div>';
load().then(route).catch((e) => { app.innerHTML = `<div class="empty">Konnte Daten nicht laden: ${esc(e.message)}</div>`; });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
