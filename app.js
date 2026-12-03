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
  read: { label: 'Fertig', long: 'Gelesen & gehört' },
  want: { label: 'Will ich', long: 'Wunschliste' },
  abandoned: { label: 'Abgebrochen', long: 'Abgebrochen' },
};
const TYPE = { book: 'Buch', audiobook: 'Hörbuch' };

const app = document.getElementById('app');
let books = [];
let filters = { type: 'all', status: 'all', q: '', sort: 'recent' };

// ---------- Helpers ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const today = () => new Date().toISOString().slice(0, 10);
const fmtDate = (d) => (d ? new Date(d + 'T12:00:00').toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '');
const year = (b) => (b.finished || b.started || b.added || '').slice(0, 4);

function slugify(s) {
  return String(s).toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'eintrag';
}
function uniqueId(base) {
  let id = slugify(base), n = 2;
  while (books.some((b) => b.id === id)) id = `${slugify(base)}-${n++}`;
  return id;
}
// Minuten <-> "12 h 30 min"
function fmtMinutes(m) {
  if (m == null || m === '') return '';
  m = Math.round(Number(m));
  const h = Math.floor(m / 60), r = m % 60;
  return h ? `${h} h ${String(r).padStart(2, '0')} min` : `${r} min`;
}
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
const unitOf = (b) => (b.type === 'audiobook' ? 'min' : 'S.');
const fmtAmount = (b, v) => (b.type === 'audiobook' ? fmtMinutes(v) : v != null && v !== '' ? `${v} S.` : '');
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
function hue(s) { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }
function coverHtml(b, { badge = true } = {}) {
  const p = pct(b);
  const fallback = `<div class="fallback" style="background:hsl(${hue(b.title)} 35% 38%)"><span>${esc(b.title)}</span><small>${esc(b.author)}</small></div>`;
  const img = b.cover ? `<img src="${esc(b.cover)}" alt="" loading="lazy" onerror="this.remove()">` : '';
  return `<div class="cover ${b.type === 'audiobook' ? 'audio' : ''}">${fallback}${img}
    ${badge && b.type === 'audiobook' ? '<span class="badge">🎧 Hörbuch</span>' : ''}
    ${b.status === 'reading' && p != null ? `<div class="progress"><span style="width:${p}%"></span></div>` : ''}</div>`;
}
function toast(msg, ms = 2600) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), ms);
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
    if (res.ok) { books = next; return; }
    if (res.status !== 409 && res.status !== 422) throw new Error(`Speichern fehlgeschlagen (GitHub ${res.status})`);
  }
  throw new Error('Speichern fehlgeschlagen: Konflikt, bitte neu laden.');
}

async function load() {
  if (canEdit()) {
    try { books = (await fetchRemote()).books; return; } catch (e) { console.warn(e); }
  }
  const r = await fetch(`${CONFIG.path}?t=${Date.now()}`, { cache: 'no-store' });
  books = r.ok ? (await r.json()).books || [] : [];
}

// ---------- Ansichten ----------
function filtered() {
  const q = filters.q.trim().toLowerCase();
  return books.filter((b) => {
    if (filters.type !== 'all' && b.type !== filters.type) return false;
    if (filters.status !== 'all' && b.status !== filters.status) return false;
    if (!q) return true;
    if (q.startsWith('tag:')) return (b.tags || []).some((t) => t.toLowerCase() === q.slice(4));
    return [b.title, b.author, b.narrator, b.series, ...(b.tags || [])].join(' ').toLowerCase().includes(q);
  });
}
function sortList(list) {
  const by = {
    recent: (a, b) => (b.finished || b.started || b.added || '').localeCompare(a.finished || a.started || a.added || ''),
    title: (a, b) => a.title.localeCompare(b.title, 'de'),
    author: (a, b) => (a.author || '').localeCompare(b.author || '', 'de') || a.title.localeCompare(b.title, 'de'),
    rating: (a, b) => (b.rating || 0) - (a.rating || 0),
  }[filters.sort];
  return [...list].sort(by);
}
function cardHtml(b) {
  const meta = b.status === 'reading' && pct(b) != null ? `${pct(b)} %` : esc(b.author);
  return `<a class="card" href="#/b/${encodeURIComponent(b.id)}">${coverHtml(b)}
    <div class="card-title">${esc(b.title)}</div>
    <div class="card-meta">${b.rating ? stars(b.rating) : meta}</div></a>`;
}
const gridHtml = (list) => `<div class="grid">${list.map(cardHtml).join('')}</div>`;
const sectionHtml = (title, list) => list.length ? `<div class="section-title"><h2>${esc(title)}</h2><span class="count">${list.length}</span></div>${gridHtml(list)}` : '';

function renderShelf() {
  const chip = (group, val, label) => `<button type="button" class="chip" data-${group}="${val}" aria-pressed="${filters[group] === val}">${label}</button>`;
  const list = sortList(filtered());
  let body;
  if (!books.length) {
    body = `<div class="empty"><h2>Noch leer</h2><p>Hier erscheinen deine Bücher und Hörbücher.</p>${canEdit() ? '<a class="btn primary" href="#/add">Erstes Buch eintragen</a>' : ''}</div>`;
  } else if (!list.length) {
    body = `<div class="empty">Nichts gefunden.</div>`;
  } else if (filters.status === 'all' && !filters.q && filters.sort === 'recent') {
    const reading = list.filter((b) => b.status === 'reading');
    const read = list.filter((b) => b.status === 'read');
    const years = [...new Set(read.map(year))].sort().reverse();
    body = sectionHtml(STATUS.reading.long, reading)
      + years.map((y) => sectionHtml(y ? `Fertig ${y}` : 'Fertig, ohne Datum', read.filter((b) => year(b) === y))).join('')
      + sectionHtml(STATUS.want.long, list.filter((b) => b.status === 'want'))
      + sectionHtml(STATUS.abandoned.long, list.filter((b) => b.status === 'abandoned'));
  } else {
    body = `<div class="section-title"><span class="count">${list.length} Treffer</span></div>${gridHtml(list)}`;
  }
  app.innerHTML = `
    <div class="controls">
      <input class="search" type="search" placeholder="Titel, Autor:in, Sprecher:in, Tag …" value="${esc(filters.q)}" aria-label="Suchen">
      <select class="select" aria-label="Sortierung">
        ${[['recent', 'Neueste'], ['title', 'Titel'], ['author', 'Autor:in'], ['rating', 'Bewertung']].map(([v, l]) => `<option value="${v}" ${filters.sort === v ? 'selected' : ''}>${l}</option>`).join('')}
      </select>
    </div>
    <div class="controls">
      <div class="chips">${chip('type', 'all', 'Alle')}${chip('type', 'book', '📖 Bücher')}${chip('type', 'audiobook', '🎧 Hörbücher')}</div>
      <div class="chips">${chip('status', 'all', 'Jeder Status')}${Object.entries(STATUS).map(([k, v]) => chip('status', k, v.label)).join('')}</div>
    </div>
    ${body}`;
  const search = app.querySelector('.search');
  search.addEventListener('input', () => { filters.q = search.value; const pos = search.selectionStart; renderShelf(); const s = app.querySelector('.search'); s.focus(); s.setSelectionRange(pos, pos); });
  app.querySelector('.select').addEventListener('change', (e) => { filters.sort = e.target.value; renderShelf(); });
  app.querySelectorAll('[data-type]').forEach((el) => el.addEventListener('click', () => { filters.type = el.dataset.type; renderShelf(); }));
  app.querySelectorAll('[data-status]').forEach((el) => el.addEventListener('click', () => { filters.status = el.dataset.status; renderShelf(); }));
}

function renderDetail(id) {
  const b = books.find((x) => x.id === id);
  if (!b) { app.innerHTML = '<div class="empty">Eintrag nicht gefunden. <a href="#/">Zum Regal</a></div>'; return; }
  const p = pct(b);
  const row = (k, v) => (v ? `<dt>${k}</dt><dd>${v}</dd>` : '');
  const log = [...(b.log || [])].sort((x, y) => (y.date || '').localeCompare(x.date || ''));
  app.innerHTML = `
    <a class="back" href="#/">← Regal</a>
    <article class="detail">
      <div>${coverHtml(b, { badge: false })}</div>
      <div>
        <span class="pill ${b.type}">${b.type === 'audiobook' ? '🎧 Hörbuch' : '📖 Buch'}</span>
        <h1 style="margin-top:8px">${esc(b.title)}</h1>
        <p class="byline">von ${esc(b.author || 'unbekannt')}${b.narrator ? ` · gelesen von ${esc(b.narrator)}` : ''}</p>
        ${b.rating ? `<div style="font-size:1.2rem">${stars(b.rating)}</div>` : ''}
        ${b.status === 'reading' && p != null ? `<div class="bar"><span style="width:${p}%"></span></div><div class="muted" style="font-size:.85rem">${fmtAmount(b, b.progress)} von ${fmtAmount(b, b.total)} · ${p} %</div>` : ''}
        <dl class="meta">
          ${row('Status', STATUS[b.status]?.long)}
          ${row('Serie', esc(b.series))}
          ${row(b.type === 'audiobook' ? 'Länge' : 'Seiten', esc(fmtAmount(b, b.total)))}
          ${row('Erschienen', esc(b.published))}
          ${row('Angefangen', fmtDate(b.started))}
          ${row('Fertig', fmtDate(b.finished))}
          ${row('Hinzugefügt', fmtDate(b.added))}
          ${row('ISBN', esc(b.isbn))}
          ${row('Tags', b.tags?.length ? `<span class="tags">${b.tags.map((t) => `<a class="tag" href="#/?q=tag:${encodeURIComponent(t)}">${esc(t)}</a>`).join('')}</span>` : '')}
        </dl>
        ${canEdit() ? quickTrackHtml(b) : ''}
        ${b.review ? `<h2>Kommentar</h2><div class="review">${esc(b.review)}</div>` : ''}
        ${b.quotes?.length ? `<h2 style="margin-top:22px">Zitate</h2>${b.quotes.map((q) => `<blockquote class="quote">${esc(q)}</blockquote>`).join('')}` : ''}
        ${log.length ? `<h2 style="margin-top:22px">Verlauf</h2><ul class="log">${log.map((l) => `<li><time>${fmtDate(l.date)}</time><span>${l.progress != null ? `<b>${esc(fmtAmount(b, l.progress))}</b> ` : ''}${esc(l.note || '')}</span></li>`).join('')}</ul>` : ''}
        ${canEdit() ? `<div class="actions"><a class="btn" href="#/edit/${encodeURIComponent(b.id)}">Bearbeiten</a></div>` : ''}
      </div>
    </article>`;
  if (canEdit()) bindQuickTrack(b);
}

// Schnelles Tracken direkt auf der Detailseite
function quickTrackHtml(b) {
  const isAudio = b.type === 'audiobook';
  return `<form class="panel form" id="track" style="margin:16px 0">
    <h2 style="margin:0">Fortschritt eintragen</h2>
    <div class="row">
      <label class="field"><span>${isAudio ? 'Gehört bis (z. B. 5:30)' : 'Seite'}</span>
        <input name="progress" inputmode="${isAudio ? 'text' : 'numeric'}" placeholder="${isAudio ? 'h:mm' : 'Seite'}" value="${b.progress != null ? esc(isAudio ? `${Math.floor(b.progress / 60)}:${String(b.progress % 60).padStart(2, '0')}` : b.progress) : ''}"></label>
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
  const isAudio = b.type === 'audiobook';
  const run = async (fn, msg, okText) => {
    form.querySelectorAll('button').forEach((x) => (x.disabled = true));
    try { await save((list) => { const x = list.find((y) => y.id === b.id); if (x) fn(x); return list; }, msg); toast(okText); route(); }
    catch (e) { toast(e.message, 5000); form.querySelectorAll('button').forEach((x) => (x.disabled = false)); }
  };
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const raw = fd.get('progress');
    const val = raw === '' ? null : isAudio ? parseDuration(raw) : Number(raw);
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
  if (!canEdit()) { location.hash = '#/login'; return; }
  const existing = id ? books.find((b) => b.id === id) : null;
  if (id && !existing) { app.innerHTML = '<div class="empty">Eintrag nicht gefunden.</div>'; return; }
  const b = existing || { type: 'book', status: 'reading', rating: 0, tags: [], quotes: [] };
  const isAudio = b.type === 'audiobook';
  const radio = (name, val, label, cur) => `<label><input type="radio" name="${name}" value="${val}" ${cur === val ? 'checked' : ''}>${label}</label>`;
  app.innerHTML = `
    <a class="back" href="${existing ? `#/b/${encodeURIComponent(b.id)}` : '#/'}">← Zurück</a>
    <h1>${existing ? 'Bearbeiten' : 'Neu eintragen'}</h1>
    ${existing ? '' : `<div class="panel form" style="margin-bottom:18px">
      <label class="field"><span>Suchen (Titel, Autor:in oder ISBN), füllt Cover & Daten aus</span>
        <input id="lookup" type="search" placeholder="z. B. Der Schwarm Schätzing" enterkeyhint="search"></label>
      <div class="results" id="results"></div>
    </div>`}
    <form class="form" id="edit">
      <div class="seg">${radio('type', 'book', '📖 Buch', b.type)}${radio('type', 'audiobook', '🎧 Hörbuch', b.type)}</div>
      <label class="field"><span>Titel *</span><input name="title" required value="${esc(b.title)}"></label>
      <label class="field"><span>Autor:in</span><input name="author" value="${esc(b.author)}"></label>
      <label class="field" data-audio ${isAudio ? '' : 'hidden'}><span>Gelesen von (Sprecher:in)</span><input name="narrator" value="${esc(b.narrator)}"></label>
      <div class="row">
        <label class="field"><span data-total-label>${isAudio ? 'Länge (h:mm)' : 'Seiten'}</span><input name="total" value="${esc(isAudio ? (b.total ? `${Math.floor(b.total / 60)}:${String(b.total % 60).padStart(2, '0')}` : '') : b.total ?? '')}"></label>
        <label class="field"><span>Serie</span><input name="series" value="${esc(b.series)}"></label>
      </div>
      <div class="field"><span>Status</span><div class="seg status">${Object.entries(STATUS).map(([k, v]) => radio('status', k, v.label, b.status)).join('')}</div></div>
      <div class="row">
        <label class="field"><span>Angefangen</span><input type="date" name="started" value="${esc(b.started)}"></label>
        <label class="field"><span>Fertig</span><input type="date" name="finished" value="${esc(b.finished)}"></label>
      </div>
      <div class="field"><span>Bewertung</span><div class="rating-input" id="rating">${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-r="${n}" aria-label="${n} Sterne">★</button>`).join('')}</div></div>
      <label class="field"><span>Kommentar</span><textarea name="review" placeholder="Was hat dir gefallen, was nicht?">${esc(b.review)}</textarea></label>
      <label class="field"><span>Zitate (durch Leerzeile getrennt)</span><textarea name="quotes">${esc((b.quotes || []).join('\n\n'))}</textarea></label>
      <label class="field"><span>Tags (durch Komma getrennt)</span><input name="tags" value="${esc((b.tags || []).join(', '))}" placeholder="scifi, krimi, sachbuch"></label>
      <div class="row">
        <label class="field"><span>Erschienen</span><input name="published" value="${esc(b.published)}" inputmode="numeric"></label>
        <label class="field"><span>ISBN</span><input name="isbn" value="${esc(b.isbn)}" inputmode="numeric"></label>
      </div>
      <label class="field"><span>Cover-URL</span><input name="cover" type="url" value="${esc(b.cover)}"></label>
      <div class="actions">
        <button class="btn primary" type="submit">Speichern</button>
        ${existing ? '<button class="btn danger" type="button" id="del">Löschen</button>' : ''}
      </div>
    </form>`;

  const form = document.getElementById('edit');
  let rating = Number(b.rating) || 0;
  const paintRating = () => form.querySelectorAll('[data-r]').forEach((x) => x.classList.toggle('on', Number(x.dataset.r) <= rating));
  paintRating();
  form.querySelectorAll('[data-r]').forEach((x) => x.addEventListener('click', () => { const n = Number(x.dataset.r); rating = rating === n ? 0 : n; paintRating(); }));
  form.querySelectorAll('input[name="type"]').forEach((r) => r.addEventListener('change', () => {
    const audio = form.type.value === 'audiobook';
    form.querySelector('[data-audio]').hidden = !audio;
    form.querySelector('[data-total-label]').textContent = audio ? 'Länge (h:mm)' : 'Seiten';
  }));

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
    };
    if (data.status === 'read' && !data.finished) data.finished = today();
    if (data.status === 'reading' && !data.started) data.started = today();
    for (const k of Object.keys(data)) if (data[k] === '' || data[k] == null || (Array.isArray(data[k]) && !data[k].length) || (k === 'rating' && !data[k])) delete data[k];
    const newId = existing ? existing.id : uniqueId(`${data.author || ''} ${data.title}`);
    form.querySelector('[type=submit]').disabled = true;
    try {
      await save((list) => {
        const i = list.findIndex((x) => x.id === newId);
        if (i >= 0) {
          const keep = { id: list[i].id, added: list[i].added, progress: list[i].progress, log: list[i].log, source: list[i].source, asin: list[i].asin };
          for (const k of Object.keys(keep)) if (keep[k] === undefined) delete keep[k];
          list[i] = { ...keep, ...data };
        } else list.push({ id: newId, added: today(), ...data });
        return list;
      }, `${existing ? 'Aktualisiert' : 'Neu'}: ${data.title}`);
      toast('Gespeichert');
      location.hash = `#/b/${encodeURIComponent(newId)}`;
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
          const url = `https://openlibrary.org/search.json?${isIsbn ? 'isbn' : 'q'}=${encodeURIComponent(q.replace(/-/g, isIsbn ? '' : '-'))}&limit=8&fields=title,author_name,first_publish_year,cover_i,isbn,number_of_pages_median,subject`;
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
          }));
        } catch { results.innerHTML = '<div class="muted">Suche gerade nicht erreichbar.</div>'; }
      }, 450);
    });
  }
}

function renderStats() {
  const done = books.filter((b) => b.status === 'read');
  const audio = done.filter((b) => b.type === 'audiobook');
  const pages = done.filter((b) => b.type === 'book').reduce((s, b) => s + (Number(b.total) || 0), 0);
  const minutes = audio.reduce((s, b) => s + (Number(b.total) || 0), 0);
  const rated = done.filter((b) => b.rating);
  const avg = rated.length ? (rated.reduce((s, b) => s + b.rating, 0) / rated.length).toFixed(1).replace('.', ',') : '–';
  const years = {};
  for (const b of done) { const y = year(b) || '?'; years[y] ||= { book: 0, audiobook: 0 }; years[y][b.type]++; }
  const ys = Object.keys(years).sort().reverse();
  const max = Math.max(1, ...ys.map((y) => years[y].book + years[y].audiobook));
  const authors = Object.entries(done.reduce((m, b) => { if (b.author) m[b.author] = (m[b.author] || 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const kpi = (v, l) => `<div class="kpi"><b>${v}</b><span>${l}</span></div>`;
  app.innerHTML = `
    <h1>Statistik</h1>
    <div class="kpis">
      ${kpi(done.length, 'fertig insgesamt')}
      ${kpi(done.length - audio.length, 'Bücher gelesen')}
      ${kpi(audio.length, 'Hörbücher gehört')}
      ${kpi(Math.round(minutes / 60).toLocaleString('de-DE'), 'Stunden gehört')}
      ${kpi(pages.toLocaleString('de-DE'), 'Seiten gelesen')}
      ${kpi(avg, 'Ø Bewertung')}
    </div>
    <h2>Pro Jahr</h2>
    <div class="legend"><span><i style="background:var(--book)"></i>Bücher</span><span><i style="background:var(--audio)"></i>Hörbücher</span></div>
    <div class="years">${ys.length ? ys.map((y) => { const t = years[y]; const n = t.book + t.audiobook; return `<div class="year-row"><span>${esc(y)}</span><div class="year-bar" style="width:${(n / max) * 100}%"><span class="b" style="flex:${t.book}"></span><span class="a" style="flex:${t.audiobook}"></span></div><span class="muted">${t.book} + ${t.audiobook}</span></div>`; }).join('') : '<p class="muted">Noch nichts abgeschlossen.</p>'}</div>
    ${authors.length ? `<h2 style="margin-top:26px">Meiste Titel von</h2><ol>${authors.map(([a, n]) => `<li><a href="#/?q=${encodeURIComponent(a)}">${esc(a)}</a> <span class="muted">(${n})</span></li>`).join('')}</ol>` : ''}`;
}

function renderLogin() {
  app.innerHTML = `
    <a class="back" href="#/">← Regal</a>
    <h1>Bearbeiten freischalten</h1>
    ${canEdit() ? `<p>Dieses Gerät ist freigeschaltet.</p><button class="btn" id="logout">Abmelden</button>` : `
    <form class="form panel" id="login">
      <p style="margin:0">Zum Bearbeiten braucht dieses Gerät einmalig einen GitHub-Token. Er bleibt nur in diesem Browser gespeichert.</p>
      <ol style="margin:0;padding-left:20px">
        <li><a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">Fine-grained Token erstellen</a></li>
        <li>Repository access: <b>Only select repositories</b> → <b>${esc(CONFIG.repo)}</b></li>
        <li>Permissions → Repository → <b>Contents: Read and write</b></li>
        <li>Token hier einfügen</li>
      </ol>
      <label class="field"><span>Token</span><input name="token" type="password" autocomplete="off" required placeholder="github_pat_…"></label>
      <div><button class="btn primary" type="submit">Freischalten</button></div>
    </form>`}`;
  document.getElementById('logout')?.addEventListener('click', () => { try { localStorage.removeItem('gh_token'); } catch {} updateChrome(); toast('Abgemeldet'); location.hash = '#/'; });
  document.getElementById('login')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const t = new FormData(e.target).get('token').trim();
    const r = await fetch(`https://api.github.com/repos/${CONFIG.owner}/${CONFIG.repo}`, { headers: { Authorization: `Bearer ${t}` } });
    const perm = r.ok ? (await r.json()).permissions : null;
    if (!perm?.push) { toast('Token funktioniert nicht oder hat keine Schreibrechte.', 5000); return; }
    try { localStorage.setItem('gh_token', t); } catch { toast('Browser erlaubt kein Speichern.'); return; }
    await load(); updateChrome(); toast('Freigeschaltet'); location.hash = '#/';
  });
}

// ---------- Router ----------
function updateChrome() {
  document.querySelector('.nav-add').hidden = !canEdit();
  document.getElementById('login-btn').textContent = canEdit() ? 'Abmelden' : 'Bearbeiten';
  const done = books.filter((b) => b.status === 'read').length;
  document.getElementById('foot-count').textContent = `${books.length} Titel · ${done} fertig`;
}
function route() {
  const h = decodeURIComponent(location.hash.slice(1) || '/');
  const [path, query] = h.split('?');
  const parts = path.split('/').filter(Boolean);
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', (a.dataset.nav === 'shelf' && !parts.length) || a.dataset.nav === parts[0]));
  updateChrome();
  if (!parts.length) {
    const q = new URLSearchParams(query || '').get('q');
    if (q != null) { filters.q = q; history.replaceState(null, '', '#/'); }
    renderShelf();
  } else if (parts[0] === 'b') renderDetail(parts.slice(1).join('/'));
  else if (parts[0] === 'add') renderForm(null);
  else if (parts[0] === 'edit') renderForm(parts.slice(1).join('/'));
  else if (parts[0] === 'stats') renderStats();
  else if (parts[0] === 'login') renderLogin();
  else renderShelf();
  if (!parts.length || parts[0] !== route._last) window.scrollTo(0, 0);
  route._last = parts[0];
}
document.getElementById('login-btn').addEventListener('click', () => (location.hash = '#/login'));
window.addEventListener('hashchange', route);

app.innerHTML = '<div class="empty">Lade …</div>';
load().then(route).catch((e) => { app.innerHTML = `<div class="empty">Konnte Daten nicht laden: ${esc(e.message)}</div>`; });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
