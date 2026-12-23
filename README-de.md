[English](README.md) · **Deutsch** · [Français](README-fr.md) · [Español](README-es.md) · [Polski](README-pl.md) · [Русский](README-ru.md)

<p align="center"><img src="public/icon.svg" width="128" alt=""></p>

<h1 align="center">editlicious</h1>

<p align="center"><b>Ein ruhiger, tastaturgeführter Texteditor für riesige Dateien.</b><br>
Millionen Zeilen. Zeilen mit Millionen Zeichen. Kaum Chrom.</p>

---

editlicious ist der Neustart eines Java/Swing-Editors von 2012 als moderne Desktop-App für **macOS, Windows und Linux**,
gebaut mit [Tauri 2](https://tauri.app), Angular 22 (zoneless, Signals) und Rust – und mit derselben Engine als
**Web Component** für eigene Seiten ([npm: `editlicious-editor`](https://www.npmjs.com/package/editlicious-editor)).

**[Download](https://github.com/krocon/editlicious/releases/latest)** ·
[Produktseite](https://krocon.de/products/editlicious/) ·
[Live-Demo](https://krocon.de/products/editlicious/demo/)

- **Große Dateien zuerst** – der Text liegt in einer Rope im Rust-Backend; das Fenster zeichnet immer nur das
  Sichtbare, vertikal *und* horizontal.
- **Ablenkungsfrei** – Menü, Tabs und Statusleiste blenden sich aus; alles ist per Tastenkürzel und Befehlspalette
  erreichbar.
- **Deine Kodierungen, deine Zeilenenden** – beim Laden erkannt, beim Speichern erhalten; Speichern ist atomar.
- **Logs, in die noch geschrieben wird** – das neue Ende einer Datei kommt, ohne sie neu zu lesen; „Dem Dateiende
  folgen“ zeigt neue Zeilen, sobald sie da sind; die Zeilen mit Treffern wandern in ein neues Dokument.
- **Suchen und Ersetzen** mit regulären Ausdrücken, Markierung für jeden Treffer neben der Scrollleiste, Gehe zu Zeile.
- **Mehrere Cursor und Spaltenauswahl**, Zeilen sortieren, Groß-/Kleinschreibung ändern, Zeilen verschieben,
  duplizieren und verbinden, Zeilenkommentare umschalten.
- **JSON und XML formatieren und verdichten** – aus einer Zeile mit 100 MB werden lesbare Zeilen
  (<kbd>Alt</kbd>+<kbd>Umschalt</kbd>+<kbd>F</kbd>) und wieder eine; nur Leerraum ändert sich, ein Undo stellt die Zeile wieder her.
- **Syntaxfarben** für mehr als 70 Sprachen und **dreizehn Farbschemata** von hell bis dunkel.
- **Auswahlen, die wachsen** mit jedem Doppelklick – Wort, `snake_case`-Teil, Pfadsegment, Klammern, Zeile,
  Absatz ([`docs/de/selection.md`](docs/de/selection.md)).
- **Wort-Vervollständigung** (Strg+Leertaste) aus den Wörtern rund um den Cursor und typischen Wörtern der Sprache –
  Java mit Spring Boot, Kotlin, TypeScript mit Angular, Python, SQL und mehr, plus eigene Listen
  ([`docs/de/completion.md`](docs/de/completion.md)).
- **Zehn Wort-Marker**, die springen (F7), zählen und bei „Als HTML kopieren“ erhalten bleiben – feste Farben für
  E-Mails.
- **Farbwerte als Farbfelder** im Rand (`#hex`, `rgb()`, `hsl()`, `0xAARRGGBB`, `"ffRRGGBB"`), mit einer Aktion
  umrechenbar.
- **Rechnen direkt beim Tippen** – `255/8=` zeigt und übernimmt `31,875`.
- **Aufnehmen und Abspielen** – Makros und Tipp-Skripte mit menschlichem Rhythmus, direkt in beliebiger Größe als Video
  gerendert (`editlicious render`, [`docs/de/scripts.md`](docs/de/scripts.md)).
- **KI-Steuerung (MCP)** – freiwillig (Opt-in): Claude Code und andere Assistenten können öffnen, lesen, tippen und
  aufnehmen ([`docs/de/mcp.md`](docs/de/mcp.md)).
- **Sechs Oberflächensprachen** – Englisch, Deutsch, Französisch, Spanisch, Polnisch und Russisch
  (`en`, `de`, `fr`, `es`, `pl`, `ru`), mit automatischer System-/Browser-Erkennung (`auto`/`system`).

> Aktuelles Release und seine Release Notes: [Releases](https://github.com/krocon/editlicious/releases/latest). Wie es entstanden ist,
> Prompt für Prompt: [`prompts/README.md`](prompts/README.md).

![editlicious mit einer Rust-Datei, der Suchleiste und Treffermarkierungen in der Scrollleiste](site/img/main.png)

## Download

Pakete gibt es auf der [Releases-Seite](https://github.com/krocon/editlicious/releases/latest), mit `SHA256SUMS.txt`:

| OS | Paket | Hinweis |
|---|---|---|
| macOS 12+ | `.dmg` (Apple Silicon und Intel) | mit einer Apple Developer ID signiert und von Apple notarisiert |
| Windows 10/11 | Setup `.exe`, `.msi` | noch nicht signiert: SmartScreen → Weitere Informationen → Trotzdem ausführen |
| Linux | `.deb`, `.rpm`, `.AppImage` | |

Keine Telemetrie, kein Konto, keine Update-Pings. Das Einzige, was editlicious von sich aus schreibt: alle paar
Sekunden gehen die ungespeicherten Änderungen offener Dokumente in einen Ordner `recovery` im Datenordner der App (nur
für dich lesbar, nie neben deine Dateien), damit ein Absturz Sekunden kostet statt deiner Arbeit. Speichern,
Schließen und Beenden entfernen sie; *Einstellungen → Ungespeicherte Änderungen für den Fall eines Absturzes sichern*
schaltet es ab.

## Webseite und Live-Demo

`site/` enthält die Produktseite (eine statische HTML-Datei, die ohne JavaScript funktioniert; ein kleines lokales Skript schaltet die Sprache um) und `site/demo/` eine Live-Demo, die die
echte Editor-Engine (`ed-core`) als WebAssembly im Browser ausführt. Siehe [`site/README.md`](site/README.md);
`pnpm site:demo` baut die Engine neu, `pnpm site:test` prüft die Seite.

## Editor in eine Webseite einbetten

Dieselbe Editor-Ansicht und Engine (als WebAssembly in einem Web Worker) gibt es auch als eigenständige Komponente –
über npm (`npm install editlicious-editor`) oder direkt von einem CDN:

```html
<script type="module" src="https://cdn.jsdelivr.net/npm/editlicious-editor/editlicious-editor.js"></script>
<editlicious-editor language="Rust" scheme="one" word-wrap status-bar></editlicious-editor>
```

Attribute / Eigenschaften: `value`, `language` (Grammatik, `TypeScript` oder ein Dateiname wie `app.ts`), `scheme`
(`auto`, eines der 13 Schemata oder `none` – nur die eigenen Farben der Seite, zusammen mit `color-scheme`), `readonly`,
`word-wrap`, `line-numbers`, `status-bar`, `tab-width`, `insert-spaces`, `font-size`, `font-family`,
`indent-guides`, `color-swatches`, `overview`, `math-hints`, `word-suggest`, `completion-sources`, `ui-language`
(`auto`/`system`, `en`, `de`, `fr`, `es`, `pl`, `ru`);
nur als Eigenschaften: `completionProvider`, `snippets`. Ereignisse `ed-change` (Revision, Dirty-Status, Zeilen- und
Zeichenzahl – niemals der Text), `ed-caret`, `ed-ready`, `ed-marker-click`; Methoden `getValue()`, `getSlice()`,
`setValue()`, `loadText()`, `focus()`, `runCommand()`, `runAction()`, `find()`, `goTo()`, `playScript()`.

Seit 1.2 kann eine Seite den Editor erweitern, ohne dass der Editor ihre Sprache kennt – alles optional:

- **Farben:** jede Farbe ist eine dokumentierte CSS-Variable am Element (`--ed-*`, `--syn-*`, `--color-*`).
- **Auswahlen und Bereiche:** `getSelection()`, `getSelections()`, `getRange()`, `replaceRange()`,
  `replaceSelection()`.
- **Vorschläge:** `completionProvider` – eigene Einträge der Seite in der Vorschlagsliste des Editors.
- **Markierungen:** `setMarkers(owner, …)`, `clearMarkers()`, `getMarkers()` – Unterstreichungen, Randsymbole und
  Hinweise, die mit dem Text mitwandern.
- **Snippets:** `insertSnippet()` und `snippets` – Platzhalter, mit Tab von Stopp zu Stopp.

In Angular: `<ed-editor [value]="…" language="TypeScript" [readOnly]="true" />`
(`src/app/embed/editlicious-editor.ts`). Bauen mit `pnpm build:element` (→ `dist/element/editlicious-editor/`, das
npm-Paket `editlicious-editor` – siehe [dessen README](packages/editlicious-editor/README.md) für die vollständige
Referenz); `site/embed/` zeigt drei Editoren nebeneinander.

## Entwicklung

```bash
pnpm install
pnpm tauri dev      # App mit Hot Reload (Angular auf Port 1440)
pnpm check          # Format, Lint, Tests, Build, cargo fmt/clippy/test
```

Voraussetzungen: Node ≥ 22.22.3, pnpm 10, Rust stable ≥ 1.93 und die
[Tauri-Voraussetzungen](https://tauri.app/start/prerequisites/) des jeweiligen Betriebssystems. Architekturentscheidungen,
IPC-Verträge und Messwerte: [`docs/de/architecture.md`](docs/de/architecture.md).

## Release

Pakete für macOS, Windows und Linux werden vom Workflow *Release* (Tag `v*`) als Release-Entwurf gebaut – siehe
[`docs/de/release.md`](docs/de/release.md). Das npm-Paket ist der Ordner `dist/element/editlicious-editor/` nach
`pnpm build:element`. Lizenzen von Drittanbietern: [`THIRD-PARTY-NOTICES.txt`](THIRD-PARTY-NOTICES.txt).

## Lizenz

[MIT](LICENSE) © 2026 Marc Kronberg. Der Schriftzug verwendet Umrisse von *Yellowtail* von Astigmatic (Apache License 2.0, siehe [`THIRD-PARTY-NOTICES.txt`](THIRD-PARTY-NOTICES.txt)).
