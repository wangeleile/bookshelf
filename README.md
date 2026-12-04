# Bücherregal

Meine Bücher und Hörbücher: was ich lese und höre, mit Bewertung, Kommentar, Zitaten und Verlauf.
Eine statische Seite ohne Build-Schritt, gehostet mit GitHub Pages. Alle Daten liegen in [`data/books.json`](data/books.json).

## Bedienung

- **Regal**: Cover-Raster, gruppiert nach „Gerade dabei“, „Fertig <Jahr>“, „Wunschliste“, „Abgebrochen“. Filter für Bücher/Hörbücher, Status, Suche.
- **Detailseite**: Metadaten, Fortschritt, Kommentar, Zitate, Verlauf.
- **Statistik**: Bücher und Hörbücher pro Jahr, Stunden gehört, Seiten gelesen.

## Bearbeiten (auch am Handy)

1. Unten auf **Bearbeiten** tippen.
2. Einen [Fine-grained Token](https://github.com/settings/personal-access-tokens/new) anlegen: nur Repository `bookshelf`, Berechtigung *Contents: Read and write*.
3. Token einfügen. Er bleibt nur im Browser dieses Geräts.

Danach gibt es **+ Neu** (mit Suche bei Open Library für Cover und Daten) und auf jeder Detailseite das Feld **Fortschritt eintragen**. Jede Änderung ist ein Commit auf `main`; die öffentliche Seite ist nach ca. einer Minute aktuell.

Tipp: Im Handy-Browser „Zum Home-Bildschirm hinzufügen“, dann startet die Seite wie eine App.

## Datenformat

```json
{
  "id": "autor-titel",
  "type": "book | audiobook",
  "title": "", "author": "", "narrator": "",
  "status": "reading | read | want | abandoned",
  "total": 0, "progress": 0,
  "started": "YYYY-MM-DD", "finished": "YYYY-MM-DD", "added": "YYYY-MM-DD",
  "rating": 1,
  "review": "", "quotes": [], "tags": [],
  "series": "", "published": "", "isbn": "", "asin": "", "cover": "https://…",
  "log": [{ "date": "YYYY-MM-DD", "progress": 0, "note": "" }]
}
```

`total` und `progress` sind bei Büchern Seiten, bei Hörbüchern Minuten.

## Import aus Goodreads

```
python3 tools/import_goodreads.py enriched_books.csv [Meine_Buchliste.csv] [autoren_liste.csv]
```

Aktualisiert vorhandene Einträge anhand der Goodreads-ID; Verlauf, Fortschritt und eigene Kommentare bleiben erhalten.

## Ergänzen aus der Lookshelf-App

```
python3 tools/merge_lookshelf.py mybookshelf-YYYY-MM-DD.json
```

Füllt nur Lücken (Cover, Rückenfarbe, Lesedatum, Klappentext, Goodreads-Durchschnitt, Favoriten) und fügt neue Titel hinzu. Eigene Bewertungen werden nicht überschrieben.

## Import aus Audible

Bibliothek mit der Browser-Erweiterung [Audible Library Extractor](https://github.com/joonaspaakko/audible-library-extractor) als Tabelle exportieren, dann:

```
python3 tools/import_audible.py ALE-spreadsheet-library.xlsx
```

Gleiche Werke aus Goodreads werden zum Hörbuch zusammengeführt (Seitenzahl bleibt als „Seiten (Print)“). Status wird nur nach vorn bewegt, eigene Bewertungen und Kommentare bleiben.
