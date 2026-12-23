# Feature-Prompts – editlicious (Tauri)

Arbeitsaufträge für den Aufbau von **editlicious**, einem ablenkungsarmen Texteditor für sehr große Dateien
(viele Zeilen, extrem lange Zeilen). Auftrag und Rahmen: [000-start.md](000-start.md). Gemeinsame Regeln:
[000-arbeitsweise.md](000-arbeitsweise.md).

**Architektur-Grundsatz (Marc, 26.10.2026):** alle Aktionen laufen in Rust (`ed-core`), die Angular-UI rendert nur
Frames und übersetzt Eingaben in Befehle. WebAssembly nur für die Demo auf der Webseite.

**Arbeitsweise in diesem Repo (Marc, 26.10.2026):** Claude arbeitet die Prompts **selbständig nacheinander** ab
(keine Freigabe nach dem Design), committet und pusht nach jedem Prompt auf **`main`** und verschiebt den
fertigen Prompt samt Design-Dokument nach [`done/`](done/).

Herkunft: fachliche Vorlage ist der alte Java/Swing-Editor `java-k-editor/Editor` (Analyse in
`docs/legacy-analysis.md`, „legacy §N“); Architektur und übernehmbarer Code aus **comic-commander-tauri** und
**files-and-folders-tauri** (gleicher Autor, MIT).

## Reihenfolge

Kritischer Pfad zum ersten nutzbaren Editor: **001 → 002 → 003 → 004**. Danach 005–010 in dieser Reihenfolge,
011 (Webseite) und 012 (Release) dürfen jederzeit danach kommen, 013 schließt ab.
018 (Farbfelder), 019 (Marker/HTML) und 020 (Rechnen, Tooltips, Vorschläge) sind unabhängig. Aufzeichnen/KI/Video: 015 → 016 → 017 (017 braucht 016 nicht).

**032–041** stammen aus der Durchsicht vom 23.12.2026 (13 Punkte: belegte Fehler, Datensicherheit, große Dateien,
Barrierefreiheit, Tests, Pipeline) und werden **in dieser Reihenfolge** abgearbeitet: 032–034 beheben belegte
Fehler, 035 schafft die Tests, auf die 036–040 bauen; 037 braucht 036, 038 braucht 037, 041 braucht den CI-Job aus
034. Was Marc vorbehalten bleibt, steht in den Prompts: auf npm veröffentlichen (034), mit VoiceOver/NVDA prüfen
(040), Releases und Tags (041).

| Nr. | Prompt | Inhalt | Braucht | Umfang | Status |
|---|---|---|---|---|---|
| 000 | [000-arbeitsweise.md](000-arbeitsweise.md) | gemeinsamer Ablauf, Phasen, Regeln | – | – | – |
| 001 | [001-grundgeruest.md](done/001-grundgeruest.md) | Walking Skeleton: Tauri 2 + Angular 22 zoneless + Rust, Fassade `call.ts`, Fehler, About, Icon, Checks, CI, Doku, Legacy-Analyse | – | M | ✅ 26.10.2026 |
| 002 | [002-dokumentmodell.md](done/002-dokumentmodell.md) | Rust-Crate `ed-core`: Dokument als Rope, Öffnen mit Encoding-/BOM-/Zeilenende-Erkennung, Viewport-Abfrage mit Spaltenfenster, Bearbeiten, Undo/Redo, atomares Speichern | 001 | L | ✅ 26.10.2026 |
| 003 | [003-editor-ansicht.md](done/003-editor-ansicht.md) | Editor-Engine in Rust (Sitzung: Cursor, Auswahl, Befehle, Layout in Zellen, Zwischenablage, Frames) + Angular-Render-Ansicht in beide Richtungen virtualisiert, IME | 002 | L | ✅ 26.10.2026 |
| 004 | [004-dateien-tabs.md](done/004-dateien-tabs.md) | Mehrere Dateien: Tabs (auto/aus), Neu/Öffnen/Speichern/Speichern unter/Schließen, Ungespeichert-Abfrage, Sitzung wiederherstellen, Drag & Drop, Änderungen von außen | 003 | M | ✅ 26.10.2026 |
| 005 | [005-aktionen-menue-tastatur.md](done/005-aktionen-menue-tastatur.md) | Aktionskatalog, Keymaps je OS, natives/HTML-Menü, Befehlspalette, Ablenkungsfrei-Modus (Menü/Tabs/Status ein-/ausblenden), Vollbild, About, Tastenkürzel-Übersicht | 004 | M | ✅ 26.10.2026 |
| 006 | [006-suchen-ersetzen.md](done/006-suchen-ersetzen.md) | Suchleiste, Regex/Groß-klein/Ganzes Wort, Suche in Rust (gestreamt, abbrechbar), Treffer markieren, Ersetzen/Alle ersetzen, Verlauf, Gehe zu Zeile | 003, 005 | M | ✅ 26.10.2026 |
| 007 | [007-bearbeiten-befehle.md](done/007-bearbeiten-befehle.md) | Zeilen sortieren (auf/ab, natürlich/numerisch, Duplikate entfernen), Groß/klein, Zeile duplizieren/verschieben/löschen, Ein-/Ausrücken, Blockauswahl, Markierungen (Marker) | 003, 005 | M | ✅ 26.10.2026 |
| 008 | [008-syntax-farbschemata.md](done/008-syntax-farbschemata.md) | Syntax-Hervorhebung nur für den Viewport (inkrementelle Zustände), Sprachen nach Endung, Farbschemata hell/dunkel umschaltbar (F12 wie legacy) | 003 | M–L | ✅ 26.10.2026 |
| 009 | [009-einstellungen-i18n.md](done/009-einstellungen-i18n.md) | Einstellungen (Schrift, Größe/Zoom, Tabweite, Zeilennummern-Stil, Einrückungslinien, Umbruch, Autosave-Fragen, letzte Dateien) + Dialog, Deutsch/Englisch zur Laufzeit | 005 | M | ✅ 26.10.2026 |
| 010 | [010-statusleiste-extras.md](done/010-statusleiste-extras.md) | Statusleiste (Zeile/Spalte, Auswahl, Encoding, Zeilenende, Größe) mit Umschalten von Encoding/Zeilenende, Kopieren als HTML, Übersichtsleiste (Mini-Map light), Weicher Umbruch für normale Zeilen | 004, 008 | M | ✅ 26.10.2026 |
| 011 | [011-webseite.md](done/011-webseite.md) | Werbe-Webseite `/site` (statisch, light/dark, Screenshots, Features, Tastenkürzel, Download, Live-Demo mit `ed-core` als WebAssembly) | 004 | M | ✅ 26.10.2026 |
| 012 | [012-release-distribution.md](done/012-release-distribution.md) | Version, Release-Notes, Lizenzhinweise, Pakete je OS, CI- und Release-Workflows | 001 | M | ✅ 26.10.2026 |
| 013 | [013-performance-haertung.md](done/013-performance-haertung.md) | Messungen mit 1 GB / 10 Mio. Zeilen / 100-MB-Zeile, Engpässe beheben, Review durch separaten Agenten, Feature-Parität gegen legacy | 002–010 | M | ✅ 26.10.2026 |
| 014 | [014-release-pipeline.md](done/014-release-pipeline.md) | Release-Pipeline wie Comic Commander / Files and Folders: Probelauf ohne Release, Vorabprüfung, automatische Release Notes, Paketprüfung, Prüfsummen, Lizenzbericht | 012 | M | ✅ 26.10.2026 |
| 015 | [015-aufzeichnen-abspielen.md](done/015-aufzeichnen-abspielen.md) | Befehle mit Zeitstempeln aufzeichnen, abspielen (Original/Faktor/menschlich mit Seed), Tipp-Skripte `*.edscript` für Videos, Export Aufnahme → Skript, Makro wiederholen | 005, 007, 013 | M–L | ✅ 26.10.2026 |
| 016 | [016-mcp-server.md](done/016-mcp-server.md) | MCP-Server (Sidecar `editlicious-mcp`, stdio ↔ lokaler Socket): KI öffnet, liest bereichsweise, tippt im Video-Tempo, führt Aktionen aus, nimmt auf; standardmäßig aus, Token, Revisionen | 015 | M–L | ✅ 26.10.2026 |
| 017 | [017-video-export.md](done/017-video-export.md) | Aufzeichnung/Skript ohne Bildschirmaufnahme als Video rendern (virtuelle Uhr, PNG-Sequenz, MP4 über externes ffmpeg), CLI `editlicious render` für die Video-Pipeline | 015 | L | ✅ 26.10.2026 |
| 018 | [018-farbfelder-im-rand.md](done/018-farbfelder-im-rand.md) | Farbwerte (CSS `#…`/`rgb()`/`hsl()`, `0xAARRGGBB`, `"ffRRGGBB"`) als Farbfelder im linken Rand (legacy), Erkennung in Rust nur für den Frame, Farbwert umrechnen | 008, 009, 010 | S–M | ✅ 26.10.2026 |
| 018a | [018a-doppelklick.md](done/018a-doppelklick.md) | Fortschreitende Auswahl per wiederholtem Doppelklick: gewichtete Wortgrenzen (`_` `-` `.` `/` Leerzeichen …), Klammern/Anführungszeichen, Zeile, Absatz, Zyklus | 003, 007 | M | ✅ 26.10.2026 |
| 019 | [019-marker-ausbau-html.md](done/019-marker-ausbau-html.md) | Wort-Marker im „Als HTML kopieren“ (deckende Farben für E-Mail), Auswahl markieren, feste Farbe 1…0, nächstes/voriges Vorkommen, Anzahl in der Statusleiste, Marker in der Sitzung | 007, 010 | S–M | ✅ 26.10.2026 |
| 020 | [020-rechnen-tooltips-autocomplete.md](done/020-rechnen-tooltips-autocomplete.md) | Math-Parser in Rust (Vorlage `java-k-editor/MathParser`), Ergebnis als Hinweis am Caret und als Vorschlag (`255/8=` → `31.875`); allgemeine Bausteine Tooltip- und Vorschlags-Anbieter | 005, 009, 010 | M–L | ✅ 26.10.2026 |
| 021 | [021-more-themes.md](done/021-more-themes.md) | Neun weitere Farbschemata (inspiriert von gruvbox light hard, Liquid Glass light, Chalkdraw paper, One Dark, Moonlight, gruvbox material dark, Cozy Latte dark, Russian Hacker amber, Graphite Pop), Reihenfolge hell → dunkel, Farbschema-Auswahl mit Vorschaubildern | 008, 009 | M | ✅ 26.10.2026 |
| 023 | [023-wort-vervollstaendigung.md](done/023-wort-vervollstaendigung.md) | Wort-Vervollständigung (Strg+Leertaste) aus den Wörtern um den Caret und einem Lexikon typischer Wörter je Sprache (Java, SQL, Python, JS/TS, Rust, C/C++, C#, Go, PHP, Ruby, Shell, CSS, HTML, dazu Kotlin, Spring Boot, Angular); eigene Wortlisten `words/<sprache>.txt`; Filtern beim Tippen, optional automatisch ab 2 Zeichen | 008, 009, 020 | S–M | ✅ 28.10.2026 |
| 024 | [024-pfad-oeffnen.md](done/024-pfad-oeffnen.md) | „Pfad öffnen …“ (Mod+Shift+O): Pfad tippen oder einfügen (`~/…`, in Anführungszeichen, `file://…`, relativ zur aktiven Datei), Tab ergänzt wie in der Shell, passende Einträge als Liste | 004, 005 | S | ✅ 31.10.2026 |
| 025 | [025-web-component.md](done/025-web-component.md) | Einbettbare Editor-Komponente: Angular `<ed-editor>` und Web Component `<editlicious-editor>` (Shadow DOM, mehrere Instanzen, Engine als WebAssembly im Worker, Schreibschutz, 13 Farbschemata je Instanz) | 003, 005, 006, 008–011, 018–021, 023 | L | ✅ 02.11.2026 |
| 026 | [026-farben-von-aussen.md](done/026-farben-von-aussen.md) | Web Component: alle Farben als dokumentierte CSS-Variablen von außen setzbar, `scheme="none"` + `color-scheme`, Vertragstest README ↔ Code (schema-commander E1) | 025 | S–M | ✅ 10.11.2026 |
| 027 | [027-auswahl-abfragen.md](done/027-auswahl-abfragen.md) | Web Component: Auswahl und beliebige Bereiche als Text abfragen, Bereich ersetzen (ein Undo-Schritt), `ed-caret` mit Auswahlgrenzen (schema-commander E2) | 025 | S | ✅ 10.11.2026 |
| 028 | [028-vervollstaendigung-von-aussen.md](done/028-vervollstaendigung-von-aussen.md) | Web Component: Anbieter für Vorschläge, den die Seite liefert (schema-commander E3) | 027, 030 | M–L | ✅ 10.11.2026 |
| 029 | [029-markierungen-von-aussen.md](done/029-markierungen-von-aussen.md) | Web Component: Unterstreichungen, Randmarken und Hinweise von außen, wandern mit dem Text (schema-commander E4) | 026, 027 | M | ✅ 10.11.2026 |
| 030 | [030-snippets.md](done/030-snippets.md) | Textbausteine mit Platzhaltern und Tab-Stopps (schema-commander E5) | 027 | M | ✅ 10.11.2026 |
| 031 | [031-scroll-nach-kuerzen-kommentar-umschalten.md](done/031-scroll-nach-kuerzen-kommentar-umschalten.md) | Ansicht folgt, wenn die längste Zeile kürzer wird (kein Verschieben nach `replaceRange`); Aktion „Zeilenkommentar umschalten“ mit dem Zeichen der Sprache (schema-commander 023) | 025, 027 | S–M | ✅ 11.11.2026 |
| 032 | [032-oeffnen-kodierung.md](done/032-oeffnen-kodierung.md) | Öffnen: UTF-16 ohne BOM erkennen, Dateien mit NUL-Bytes öffnen statt ablehnen („Trotzdem öffnen“, „Mit Kodierung öffnen …“), Kodierung an der ersten Nicht-UTF-8-Stelle raten statt im ersten MiB, gewählte Kodierung in der Sitzung merken (Durchsicht Punkte 3, 4) | 002, 004, 010 | S–M | ✅ 23.12.2026 |
| 033 | [033-speichern-metadaten.md](done/033-speichern-metadaten.md) | Speichern: Dateinamen bis 255 Bytes (kurzer Temp-Name), erweiterte Attribute/Finder-Tags, Erstelldatum und Hardlinks bleiben erhalten, Windows über `ReplaceFileW` (Durchsicht Punkte 2, 6) | 002 | M | ✅ 23.12.2026 |
| 034 | [034-web-component-cdn.md](done/034-web-component-cdn.md) | Web Component: Start von einer fremden Origin (CDN-Beispiel im README scheitert am Worker), Element-Build und Ende-zu-Ende-Test in der CI, Stand von npm sichtbar, „Current release“ und weitere veraltete Doku-Stellen (Durchsicht Punkte 1, 11) | 025 | M | ✅ 23.12.2026 |
| 035 | [035-vertrag-zufallstests.md](done/035-vertrag-zufallstests.md) | Tests: gemeinsame Beispieldaten für Rust-DTOs und TypeScript-Typen (beide Richtungen), Zufallstests für Bearbeiten/Undo, Laden/Speichern, Suchen; `measure_013` läuft mit jeder Größe (Durchsicht Punkt 12) | 002, 003 | M | ✅ 23.12.2026 |
| 036 | [036-wiederherstellung.md](done/036-wiederherstellung.md) | Wiederherstellung nach einem Absturz: Journal der Bearbeitungen je geändertem Dokument (auch bei 1 GB), Angebot beim nächsten Start, Einstellung zum Abschalten (Durchsicht Punkt 5) | 002–004, 009, 035 | L | ✅ 23.12.2026 |
| 037 | [037-sitzung-traege.md](done/037-sitzung-traege.md) | Sitzung wiederherstellen, ohne alles zu laden: Tabs sofort, Inhalt erst beim Aktivieren; Start und Speicher hängen nicht mehr an Zahl und Größe der Dateien (Durchsicht Punkt 7) | 004, 036 | M | ✅ 23.12.2026 |
| 038 | [038-wachsende-dateien.md](done/038-wachsende-dateien.md) | Wachsende Dateien: nur das angehängte Ende nachladen, „Dem Dateiende folgen“ (schreibgeschützt), Zeilen mit/ohne Treffer in ein neues Dokument – Kern des Log-Modus (Durchsicht Punkt 8) | 004, 006, 010, 025, 037 | M–L | ✅ 23.12.2026 |
| 039 | [039-json-xml-formatieren.md](done/039-json-xml-formatieren.md) | JSON und XML formatieren und verdichten als Engine-Befehl über den Zeichenstrom – macht Zeilen mit Millionen Zeichen lesbar (Durchsicht Punkt 9) | 003, 005, 007, 035 | M | ✅ 23.12.2026 |
| 040 | [040-screenreader.md](done/040-screenreader.md) | Text für Screenreader lesbar: Zeile des Cursors im Eingabefeld spiegeln, Ansagen, Rollen; App und Web Component (Durchsicht Punkt 10) | 003, 025, 035 | M | ✅ 23.12.2026 (VoiceOver/NVDA: Prüfliste `docs/screenreader-check.md` offen) |
| 041 | [041-pipeline-haerten.md](done/041-pipeline-haerten.md) | Pipeline härten: fremde Actions auf Commits festlegen, kleinste Rechte, Dependabot, `cargo audit`/`pnpm audit` im Wochenlauf, `wasm-opt` für Demo und npm-Paket (Durchsicht Punkt 13) | 014, 034 | S | ✅ 23.12.2026 |

## Folge-Ideen (noch ohne Prompt)

- Mehrere Cursor, Code-Faltung (legacy: Fold Selection / Unfold All), Zen Coding / Emmet.
- Log-Modus (legacy `Todos.java`), was nach 038 offen bleibt: Filter nach Level und Datum, „nur zeigen/ignorieren“
  mit Regex als Ansicht des Dokuments (statt als neues Dokument).
- Web Component: In WebAssembly läuft der Hervorhebung kein Thread nach – fern vom Dateianfang liest jede Taste
  rund 300 Zeilen neu (gemessen in 041: ~77 ms je Taste in der Mitte eines Rust-Dokuments mit 20 000 Zeilen). Abhilfe:
  Stützpunkte auch im näherungsweisen Fall behalten oder im Leerlauf des Workers nachziehen.
- Textvergleich (Diff) zweier Dateien.
- Hex-Ansicht für Binärdateien.
- Numerische Integration aus der MathParser-Vorlage (`algo/numerical`), Farbwähler und benannte CSS-Farben für die Farbfelder (018).
- Aus 036: „Beenden ohne Fragen, beim nächsten Start ist alles wieder da“ – die Journale der Wiederherstellung
  machen es möglich; bewusst nicht gebaut (beim normalen Beenden wird weiter gefragt).
- Aus 035 (Messlauf): „alles auswählen und sortieren“ ist je Zeile deutlich langsamer als das Sortieren eines
  Bereichs (100 MB: 2,6 s gegenüber 0,5 s für doppelt so viele Zeilen) – untersuchen, was nach dem Sortieren mit
  einer Auswahl über das ganze Dokument teuer ist.
- Aus der Durchsicht vom 23.12.2026, ohne eigenen Prompt: passende Klammer hervorheben und anspringen; Suchen in
  der Auswahl; die Zeit von der Taste bis zum Bild messen (IPC, JSON, DOM – die Messungen decken bisher nur die
  Engine ab: ein Frame ist 25–72 KB JSON bei 0,2–0,5 ms Engine-Zeit).
