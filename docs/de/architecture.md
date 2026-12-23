[English](../architecture.md) · **Deutsch** · [Français](../fr/architecture.md) · [Español](../es/architecture.md) · [Polski](../pl/architecture.md) · [Русский](../ru/architecture.md)

# Architektur – editlicious

> Entscheidungen, Verträge und Abhängigkeiten. Details je Feature in den Design-Dokumenten unter `prompts/done/`.

## Überblick

```
┌──────────── WebView (Angular 22, zoneless) ────────────┐ Befehle ┌──────────── Rust (Tauri 2) ─────────────┐
│ Eingaben → Befehle (Keymap, Maus in Zellen, IME)       │ ──────► │ commands.rs (dünn, async)                │
│ zeichnet Frames: sichtbare Zeilen/Spaltenfenster,      │ ◄────── │ ed-core: Sitzung (Cursor, Auswahl,       │
│ Carets, Auswahl; core/*Api = einzige Brücke (call.ts)  │  Frames │ Scroll), document (Rope, Encoding, Undo) │
└────────────────────────────────────────────────────────┘         └──────────────────────────────────────────┘
```

## Entscheidungen

| Nr. | Entscheidung | Begründung |
|---|---|---|
| A1 | Tauri 2 + Angular 22 (zoneless, Signals, OnPush) + Rust wie comic-commander/files-and-folders | Auftrag (000-start), gemeinsame Bausteine |
| A2 | Rust ist die Editor-Engine (Crate `ed-core`), die UI rendert nur Frames | Marc 26.10.2026; große Dateien: IPC-Last unabhängig von der Dateigröße; eine Quelle der Wahrheit, alles in Rust testbar (002 E13) |
| A3 | Eigene Editor-Ansicht statt CodeMirror/Monaco | beide halten den ganzen Text im JS-Heap und kommen mit Zeilen von Millionen Zeichen nicht zurecht (Prompt 003) |
| A5 | Angular 22 für die UI, Engine nativ – WebAssembly nur für die Webseiten-Demo | WASM im WebView müsste Dateien über die Brücke kopieren, 4-GB-Limit, keine Threads; Rust-UI-Frameworks verlören die Wiederverwendung aus den Schwesterprojekten (26.10.2026) |
| A6 | Aufnahmen speichern Engine-Befehle (Klicks als Auswahl), Abspielen läuft in Rust auf einer deterministischen Zeitachse und schickt Frames über einen Channel | fensterunabhängig, wiederholbar (Seed), dieselbe Zeitachse für MCP (016) und Video (017); eine Abspielung = ein Undo-Schritt (015) |
| A7 | KI-Steuerung über ein eigenes MCP-Sidecar (`ed-mcp`, stdio) mit Brücke zur laufenden App über 127.0.0.1 + Zufalls-Token; eigene MCP-Schicht statt `rmcp` | keine Tokio-/Makro-Abhängigkeit, ~800 KB Programm, auf allen drei Systemen nur Standardbibliothek; die App bleibt die eine Wahrheit (016) |
| A8 | Video-Export kopflos in Rust (`ed-video`: Engine-Frames + eigener Rasterizer) statt Aufnahme der WebView | CLI/CI-fähig, deterministisch (Hash-Test), beliebige Größe ohne Fenster; die Farben kommen aus `src/styles.css` (zur Bauzeit gelesen), das Layout folgt der Editor-Ansicht; Kodieren über ein externes `ffmpeg` (Lizenz/Größe), sonst PNG-Folge (017) |
| A9 | Rechnen am Caret mit eigenem Parser in `ed-core` (`math.rs`, `editor/hints.rs`) statt `meval`/`evalexpr`/`fasteval` | die Crates kennen weder Dezimalkomma, `0x`/`0b`/`_`, implizites Mal, `×÷−`, `fac`/Γ und `convert` der Vorlage noch Längen-/Tiefengrenzen, und sie liefern keinen aufgeräumten Ausdruck für den Hinweis; ~600 Zeilen, WASM-fähig, Fuzz-Test ohne `proptest` (eigener Zufall aus `playback::Rng`) (020) |
| A10 | Wort-Vervollständigung in `ed-core` (`editor/complete.rs`) mit handgepflegten Wortlisten je Sprache (`core/lexicon/*.txt`, `include_str!`) | Wörter aus einem begrenzten Fenster um den Caret (≤ 20 000 Zeilen / 400 000 Zeichen) – konstante Kosten bei jeder Dateigröße, nur ≤ 12 Einträge über die IPC; Schlüsselwörter aus den syntect-Grammatiken zu lesen scheitert an deren Regexen; keine neue Abhängigkeit, läuft auch in der WASM-Demo; eigene Listen des Nutzers liest die App (`user_words.rs`) und reicht sie an die Engine (023) |
| A11 | Zusätzlich (A5 erweitert, 31.10.2026): einbettbare Komponente `<ed-editor>` / `<editlicious-editor>` aus derselben Angular-UI und `ed-wasm` | eine UI-Codebasis; die Desktop-App bleibt nativ. Engine im Web Worker (große Texte blockieren die Seite nie), Shadow DOM je Instanz, Farben aus `src/styles.css` generiert (`host-theme.css`), Tastatur nur am eigenen Shadow Root (025) |
| A4 | Dev-Server-Port 1440 | comic-commander nutzt 1430, files-and-folders 1420 – alle drei parallel startbar |

## Commands

| Command | Zweck | Prompt |
|---|---|---|
| `get_app_info` | Name, Version, OS, Architektur | 001 |
| `open_document(path, loadId, encoding?, asText?, onEvent)` / `cancel_load(loadId)` | Datei laden in eine neue Editor-Sitzung (gestreamt, Fortschritt, Abbruch). UTF-16 ohne BOM wird erkannt, einzelne NUL-Bytes bleiben Text (Ereignis `nulBytes`); was nicht nach Text aussieht, scheitert mit `binary_file`, außer `encoding` (ohne Raten) oder `asText` sagt, dass geöffnet werden soll | 002/003/032 |
| `new_document(lineEnding?)` / `close_document(id)` / `document_info(id)` | Sitzungen verwalten | 002/003 |
| `editor_command(id, cmd) -> Frame` | **jede** Editor-Aktion (Bewegen, Tippen, Maus, Scrollen, Undo, Zwischenablage); Antwort = zu zeichnender Frame | 003 |
| `save_document(id, req)` | atomar speichern, Speichern unter, mit Encoding; erhält, was an der Datei hängt (siehe „Was das Speichern erhält“) | 002/033 |
| `startup_paths` | Dateien der Kommandozeile | 003 |
| `reload_document(id, encoding?, onlyIfClean?, asText?, loadId, onEvent)` / `disk_state(id)` | Änderungen von außen erkennen und neu laden – so, wie die Datei geöffnet wurde, mit Fortschritt und `cancel_load` wie beim Öffnen | 004/032/038 |
| `refresh_document(id) -> { kind, info }` | Nach der Datei sehen: `unchanged` (ein `stat`), `appended` (sie ist nur gewachsen – ihr neues Ende steht jetzt im Dokument, keine Bearbeitung), `rewritten` (ganz neu lesen oder fragen), `missing`. Die Uhr von „Dem Dateiende folgen“ schickt dieselbe Antwort als Ereignis `file-refreshed` | 038 |
| `extract_lines(id, query, invert, loadId, onEvent) -> DocInfo?` | Die Zeilen mit Treffer (oder ohne) als neues, unbenanntes Dokument; auf einem Schnappschuss, Fortschritt über den Channel, `cancel_load`; `null` = keine solche Zeile | 038 |
| `pick_open_files(near)` / `pick_save_path(name, near)` | native Dateidialoge (nur Rust-API) | 004 |
| `open_path_start(near)` / `resolve_open_path(input, near)` / `complete_open_path(input, near)` | „Pfad öffnen …“: Startordner, getippten Pfad prüfen (`~`, Anführungszeichen, `file://`, relativ), Ordnereinträge zur Ergänzung (`path_input.rs`) | 024 |
| `read_clipboard_text()` / `write_clipboard_text(text)` | Zwischenablage für die kleinen Textfelder (Suche, „Pfad öffnen …“), weil das native macOS-Menü ⌘C/⌘X/⌘V vor der WebView abfängt; höchstens 1 MiB | 024 |
| `load_session` / `save_session` | `session.json` | 004 |
| `set_title` / `take_over_close` / `quit_app`, Ereignis `close-requested` | Fenster, Beenden mit Frage | 004 |
| `count_matches(id, query)` | Treffer zählen auf einem Schnappschuss (abbrechbar) | 006 |
| `list_languages` | Sprachen der Hervorhebung | 008 |
| `overview(id, buckets)` | Treffer/Marker je Abschnitt für die Scrollleiste (Schnappschuss, abbrechbar) | 010 |
| `list_encodings` | wählbare Zeichenkodierungen | 010 |
| `toggle_fullscreen` | Vollbild | 005 |
| `set_app_menu(spec)`, Ereignis `menu-action` | natives Menü (macOS) | 005 |
| `load_keymap_overrides` | `keymap.json` | 005 |
| `load_settings` / `save_settings(settings)` | `settings.json` (nachsichtig laden, Werte begrenzen, atomar schreiben) | 009 |
| `start_recording(id)` / `stop_recording(id)` / `save_recording(id, path, script)` | Befehle aufzeichnen, als `*.edrec.jsonl` oder `*.edscript` speichern | 015 |
| `mcp_enable(enabled)` / `mcp_info` / `mcp_set_actions(actions)` / `mcp_set_active(id)` / `mcp_disconnect`, Ereignisse `mcp-opened`, `mcp-activate`, `mcp-changed`, `mcp-action`, `mcp-recording`, `mcp-playback`, `mcp-status` | KI-Steuerung: Brücke an/aus, Werkzeuge kennen Aktionen und aktives Dokument, die UI führt aus, was die KI verlangt | 016 |
| `export_video(id, source, options, onEvent)` / `cancel_export` | Aufnahme/Skript als Video (ffmpeg) oder PNG-Folge rendern, Fortschritt über Channel, abbrechbar; dasselbe ohne App: `editlicious render …` | 017 |
| `count_marker(id)` | wie oft das markierte Wort am Cursor vorkommt (Schnappschuss, abbrechbar) | 019 |
| `check_playback(id, source)` / `play(id, source, tempo, onEvent)` / `playback_control(id, action)` | Aufnahme oder Skript prüfen und abspielen (Frames/Fortschritt über Channel, anhalten, Schritt, Stopp); während der Wiedergabe lehnt `editor_command` Bearbeitungen ab (`playback_running`) | 015 |

## Abhängigkeiten

| Paket | Wofür | Prompt |
|---|---|---|
| `tauri`, `tauri-plugin-dialog` | App-Rahmen; native Datei-Dialoge nur über die Rust-API | 001 |
| `serde`, `serde_json` | DTOs, Konfiguration | 001 |
| `tempfile` (dev) | Dateisystem-Tests | 001 |
| `ropey` 1.6 (`cr_lines`, `simd`) | Rope für den Text, O(log n) für Zeilen/Zeichen | 002 |
| `encoding_rs` | Dekodieren/Kodieren aller Encodings des Encoding Standard | 002 |
| `chardetng` | Encoding-Erkennung für Nicht-UTF-8-Dateien (Nachfolger von universalchardet der alten Version) | 002 |
| `memchr` | schnelles Zählen der Zeilenenden, NUL-Erkennung | 002 |
| `libc` (Unix), `windows-sys` (Windows) – direkte Abhängigkeiten von `ed-core` hinter `cfg(target…)`, beide schon im Baum | Speichern übergibt, was an einer Datei hängt: erweiterte Attribute, macOS-ACL und -Flags (`libc`); `ReplaceFileW` und die Zahl der Namen (`windows-sys`). Kein neues Crate; der WebAssembly-Build braucht keines von beiden | 033 |
| `unicode-width`, `unicode-segmentation` | Zellen je Zeichen (breit/kombinierend), Graphem-Grenzen für Cursor-Schritte | 003 |
| `regex` | Suchen/Ersetzen mit linearer Laufzeit | 006 |
| `syntect` (Oniguruma; `fancy` für WASM) | Syntax-Hervorhebung mit Sublime/TextMate-Grammatiken | 008 |
| `arboard` (nur Text, Wayland) | System-Zwischenablage aus Rust – große Auswahlen gehen nicht über die IPC | 003 |
| `fontdue` 0.9 | Glyphen in reinem Rust rastern – deterministisch, ohne System-Schriftbibliothek (Video-Export) | 017 |
| `png` 0.18 | PNG-Einzelbilder und Golden-Images des Video-Exports | 017 |
| JetBrains Mono 2.304 (OFL-1.1, Schrift im Programm) | feste Schrift des Video-Exports (Ersatzschriften nur ausdrücklich) | 017 |
| `ed-mcp` (eigener Crate, nur `serde`/`serde_json`) | MCP-Sidecar `editlicious-mcp` und Brücken-Nachrichten | 016 |
| `@angular/*`, `@tauri-apps/api`, `rxjs`, `tslib` | Frontend | 001 |
| `playwright` 1.66.1 (dev, Apache-2.0, festgelegt) | steuert die Web Component in Chromium, Firefox und WebKit (`scripts/embed-e2e.mjs`) – die Origin-Regeln eines Workers und eine CSP lassen sich in jsdom nicht prüfen. Die festgelegte Version ist der Schlüssel des Browser-Caches in der CI; die Browser sind ein eigener Download | 034 |
| `@angular/elements` (MIT, gleiche Version wie Angular) | macht die Editor-Komponente zum Custom Element `<editlicious-editor>` (Attribute ↔ Inputs, Events); nur im Bundle `pnpm build:element`, nicht in der App | 025 |

## JSON und XML formatieren und verdichten (039)

`Command::Reformat { minify }` (`edit.format` <kbd>Alt</kbd>+<kbd>Umschalt</kbd>+<kbd>F</kbd>, `edit.minify`)
arbeitet auf jeder Auswahl oder auf dem ganzen Dokument. `editor/format.rs` enthält reine Funktionen über die Stücke
des Ropes, Byte für Byte, ohne Baum und ohne Rekursion: Eine Zeile mit 100 MB oder eine Million Ebenen sind eine
längere Schleife. Neu geschrieben wird nur Leerraum zwischen den Tokens – Zeichenketten, Zahlen, Literale,
Kommentare, Text, CDATA bleiben Byte für Byte (`1.0`, `1e400`, `\u00e9` werden nie gelesen und neu geschrieben).
JSON wird nachsichtig genommen (Kommentare, abschließende Kommas, mehrere Werte hintereinander – JSON Lines bleibt
ein Wert je Zeile); XML wird nur zwischen Tags umbrochen und eingerückt, zwischen denen kein Text steht,
`xml:space="preserve"` und Leerraum, der der ganze Inhalt eines Elements ist, bleiben. Das erste Zeichen
entscheidet, was vorliegt (`<` XML, `{`/`[` JSON), danach die Sprache. Eine nicht geschlossene Zeichenkette,
Klammer, ein Kommentar oder Tag ändert nichts und wird benannt: Hinweis `invalid_json:Zeile:Spalte` /
`invalid_xml:Zeile:Spalte`. Einrückung und Zeilenende sind die des Dokuments; tiefer als 64 Ebenen wird wie Ebene 64
eingerückt. Ein Undo-Schritt über den normalen Bearbeitungsweg. Grenze 512 MB für den Text und für das Ergebnis
(`format_too_large`).
Gemessen (`measure_039`, Release-Build): eine Zeile JSON, 100 MB → 12,8 Mio. Zeilen / 272 MB in 0,7 s, Undo 0,1 s,
Verdichten 1,0 s; etwa 1,1 GB Speicher, solange der Schritt im Undo-Verlauf liegt (alter und neuer Text stehen dort
als Text).

## Wachsende Dateien (038)

Ein Log, in das noch geschrieben wird. **Das neue Ende, ohne die Datei neu zu lesen:** `Document::refresh_from_disk`
(`document/tail.rs`, Command `refresh_document`) sieht auf Größe und Änderungszeit – ein `stat`, wenn nichts
geschehen ist – und hängt das Neue an, wenn das sicher ist: Das Dokument ist unverändert, die Datei länger, die
Kodierung kann an einer Zeichengrenze beginnen (UTF-8, UTF-16, die Ein-Byte-Kodierungen, Shift_JIS, EUC-JP, EUC-KR,
GBK, gb18030, Big5), der Text ergibt beim Schreiben dieselben Bytes, und die ersten 4096 Zeichen sowie die 4096 vor
dem alten Ende stehen noch in der Datei. Ein Zeichen, das am Dateiende erst halb da ist, wartet auf den nächsten
Blick (keine Ersatzzeichen aus einer Datei, die gerade geschrieben wird); CR am alten Ende und LF am neuen Anfang
zählen als ein CRLF. Keine Bearbeitung: kein Undo-Schritt, nicht „geändert“, nichts für das Journal der
Wiederherstellung. Alles andere ist `rewritten` – die Datei wird ganz gelesen (`reload_document`, jetzt mit
Fortschritt und Abbruch), oder es wird gefragt, wenn das Dokument geändert ist. Der Fensterfokus nutzt das statt
`disk_state`.

**Dem Dateiende folgen** (`view.follow`): Die Engine hält den Zustand (`SetFollow`, `Frame.follow`; die Sitzung ist
schreibgeschützt, Ansicht und Cursor bleiben am Ende, solange sie dort sind – Hochscrollen hält die Ansicht an), die
Uhr läuft in Rust (`follow.rs`: einmal je Sekunde ein Blick auf jede Sitzung, die folgt, Ereignis `file-refreshed` an
die Oberfläche) – nicht als Timer der WebView, den das System auf einen Tick in vielen Sekunden drosselt, sobald das
Fenster verdeckt ist. Eine rotierte Datei wird ganz
gelesen und weiter verfolgt; eine verschwundene wird einmal gemeldet und weiter gesucht. Nicht in `session.json`.

**Zeilen in ein neues Dokument** (`find.linesWith`, `find.linesWithout`; MCP `extract_lines`): auf einem
Schnappschuss, blockweise wie die Suche, mit Fortschritt und Abbruch; das Ergebnis ist ein unbenanntes Dokument mit
Kodierung, Zeilenende und Sprache der Quelle. Die Web Component hat keine der drei Aktionen.

Gemessen (`measure_038`, Release-Build, 1 GB / 10 Mio. Zeilen): das neue Ende nach 1 KB Anhang 0,6 ms bei 9 KB von
der Platte (die ganze Datei neu: 0,5 s und kurzzeitig doppelter Speicher) · ein Blick auf die unveränderte Datei
< 0,05 ms · 60 × 1 MB angehängt beim Folgen: höchstens 5,8 ms je Blick und Frame · Zeilen mit Treffer (1 von 1000)
in ein neues Dokument 0,1 s, die übrigen 2,7 s. In der App (Debug-Build, `node scripts/app-e2e.mjs measure-follow
10`): ein Log, das 1 MB je Sekunde bekommt, zehn Minuten verfolgt, das Fenster von anderen verdeckt: neue Zeilen
nach 0,8 s im Dokument (Median), höchstens 4,4 s; Speicher 122 → 850 MB für 600 MB Text; 94 % eines Kerns im
Debug-Build, fast ganz die Syntax-Hervorhebung, die nachläuft – die Release-Engine schafft dabei 127 000 Log-Zeilen
je Sekunde (bei dieser Rate etwa ein Zehntel eines Kerns; in einer Release-App nicht gemessen).

## Sitzung wiederherstellen, ohne alles zu laden (037)

Die Tabs der letzten Sitzung sind sofort da; gelesen wird nur die aktive Datei, jede andere, wenn ihr Tab aktiviert
wird (Klick, nächste/vorige Datei, ihre Nummer, dieselbe Datei noch einmal öffnen, die KI). Der `DocumentsStore` kennt
zwei Arten von Tabs – `LoadedDoc` (eine Sitzung in der Engine, `info`) und `PendingDoc` (Pfad, Name, Cursorstand) – als
Vereinigung, die der Compiler prüft; `activeId` nennt immer ein geladenes Dokument. Namen und „gibt es die Datei noch“
kommen aus einem Aufruf (`file_names`, nur `stat`). Ein Tab, den man nie ansieht, kostet nichts und steht danach
unverändert in `session.json`. Gemessen mit dem Debug-Build (`node scripts/app-e2e.mjs measure-session 300 1000`, drei
Dateien, die letzte aktiv): 3 × 300 MB 12,7 s / 1 140 MB vorher → 4,9 s / 473 MB; 3 × 1 GB 78 s / 3 472 MB → 13,9 s /
1 251 MB.

## Wiederherstellung nach einem Absturz (036)

Ungespeicherte Änderungen werden alle zwei Sekunden und beim Fokusverlust des Fensters in einen Ordner der App
geschrieben; nach einem Absturz bietet der nächste Start sie an. Einstellung *Ungespeicherte Änderungen für den Fall
eines Absturzes sichern* (Standard an).

- **Wo:** `recovery/` im Datenordner der App (macOS `~/Library/Application Support/io.github.krocon.editlicious/`,
  Linux `~/.local/share/…`, Windows `%APPDATA%\…`), Ordner 0700, Dateien 0600. Namen
  `<Instanz>~<Dokument>~<Generation>.edj` – nichts vom Pfad des Nutzers. Nie neben den Dateien des Nutzers, nie im
  Log, nie über IPC.
- **Was** (`ed-core`, `document/journal.rs`): je geändertem Dokument eine Datei – Kopf, wahlweise der ganze Text
  (Vollbild), dann Einträge, die beim Arbeiten angehängt werden. Der Text ändert sich an genau zwei Stellen
  (`Document::apply_raw`, `rewrite_breaks`); beide schreiben einen Eintrag. Undo und Redo sind dort gewöhnliche
  Änderungen. Rahmen mit Länge und Prüfsumme: ein vom Absturz abgeschnittenes Journal gilt bis zum letzten ganzen
  Eintrag.
- **Klein und groß:** Texte bis 1 MiB werden jedes Mal ganz geschrieben. Größere Dateien werden *nicht kopiert*:
  das Journal baut auf der Datei selbst auf, erkannt an Größe, Änderungszeit und einer Prüfsumme über Ausschnitte
  (rund 200 KiB gelesen). Eine Änderung, die zu groß fürs Journal ist (32 MiB zwischen zwei Sicherungen, 64 MiB je
  Journal), beginnt eine neue Generation mit einem Vollbild, im Hintergrund aus einem Klon des Ropes geschrieben.
- **Nie im Weg des Tippens** (`src-tauri/src/recovery.rs`): ein Dokument wird nur gesperrt, um seine Einträge
  abzuholen; geschrieben wird nach der Sperre. Gemessen an 1 GB: 100 Tasten 27 ms ohne und 30 ms mit Journal,
  das Schreiben *eingerechnet*; 4,6 KB Journal je 100 Tasten; ein Vollbild von 1 GB dauert 2,3 s.
- **Absturz oder nicht:** jede laufende Instanz hält eine Sperre auf `<Instanz>.lock`; das Betriebssystem gibt sie
  frei, wenn der Prozess endet – wie auch immer. Journale ohne gehaltene Sperre sind verwaist und werden angeboten:
  je Dokument *Wiederherstellen* (offen und geändert, nichts in die Datei geschrieben), *Verwerfen* oder *Später*.
  Hat sich die Datei geändert: ein Vollbild kommt als neues, unbenanntes Dokument zurück; ein Journal, das auf der
  Datei aufbaut, lässt sich nicht anwenden und sagt das.
- **Weg** nach Speichern, Schließen (auch „Nicht speichern“), Undo bis zum gespeicherten Stand und sauberem Beenden.
  Ein fehlgeschlagenes Schreiben (Datenträger voll) meldet die Statuszeile einmal; die Arbeit geht weiter.
- Nicht wiederhergestellt: der Undo-Verlauf. Nicht gebaut: „Beenden ohne Fragen“.

Commands: `recovery_configure(enabled)`, `recovery_flush`, `recovery_list`, `recovery_restore(key)`,
`recovery_discard(key)`, Ereignis `recovery-status`; `recovery_auto_answer` beantwortet das Angebot in
Ende-zu-Ende-Läufen (nur Debug-Builds).

## Vertrag zwischen Rust und TypeScript (035)

Die DTOs sind auf beiden Seiten von Hand geschrieben (`model.rs` ↔ `*.models.ts`) und werden von Tests geprüft:

- **Rust → TypeScript:** Die Tests `contract_examples_*` (`ed-core/src/contract_tests.rs`,
  `src-tauri/src/contract_tests.rs`) bauen je DTO ein Beispiel mit jedem Feld und schreiben daraus
  TypeScript-Module (`src/testing/contract/engine.samples.ts`, `app.samples.ts`), in denen jedes Beispiel seinen Typ
  erfüllen muss (`satisfies`). Das Übersetzen der Frontend-Tests prüft damit beide Richtungen – ein Feld, das der Typ
  nicht kennt, und ein Pflichtfeld, das fehlt. Die Module sind eingecheckt; die Rust-Tests scheitern, wenn sie
  veraltet sind.
- **TypeScript → Rust:** `src/testing/contract/requests.samples.ts` hält, was die Oberfläche schicken kann – je
  Variante von `Command` ein Beispiel (eine neue Variante übersetzt nicht ohne), die Befehle des Aktionskatalogs,
  `Query`, `SaveRequest`, Einstellungen, Sitzung, Tempo, Export-Optionen. `contract.spec.ts` schreibt sie nach
  `src-tauri/core/testdata/contract/requests.json`; die Rust-Tests lesen jeden Eintrag in seinen Typ und serialisieren
  ihn zurück – ein Feld, das Rust nicht kennt, fiele sonst stillschweigend weg.
- **Fehlercodes:** Jeder `FsErrorCode` ist im Frontend bekannt und hat in allen sechs Sprachen einen eigenen Text.
- **Nach einer DTO-Änderung:** `pnpm contract:update`, dann `pnpm check`. Ein neues DTO oder ein neuer Befehl
  bekommt ein Beispiel.

Zufallstests (`ed-core/src/random_tests.rs`) laufen mit `cargo test`: Bearbeiten gegen einen einfachen String,
zufällige Editor-Befehle, Laden/Speichern zufälliger Bytes und von Texten in jeder Kodierung, Suchen gegen `regex`,
Sortieren gegen `sort`. Ein Fehlschlag nennt seinen Startwert (`ED_RANDOM_SEED=<n>` wiederholt ihn). Wöchentlich in
der CI: `random_many` und ein Messlauf mit großzügigen Grenzen (`ED_MEASURE_LIMITS=1`).

**Exakte Bytes (035):** Bei den Mehrbyte-Altkodierungen (Shift_JIS, EUC-JP, EUC-KR, GBK, gb18030, Big5) kodiert das
Laden jeden dekodierten Block wieder und vergleicht mit der Datei. Eine als GBK geratene Datei, die nur gb18030
wiedergibt, wird als gb18030 geöffnet; gibt keine Kodierung die Bytes wieder (ein Zeichen, das die Kodierung unter
zwei Bytefolgen kennt), ist `DocInfo.inexactEncoding` gesetzt und Speichern fragt vorher.

## Was das Speichern erhält (033)

Speichern schreibt den vollständigen neuen Inhalt in eine Temp-Datei neben dem Ziel
(`.<Anfang des Namens>.editlicious-<pid>-<n>.tmp`, kurz auch bei 255 Bytes langem Dateinamen), synchronisiert sie und
setzt sie an die Stelle des Ziels. Was an der alten Datei hängt, wird vorher übergeben (`ed-core`, `document/meta.rs`):

| | macOS | Linux | Windows |
|---|---|---|---|
| Rechte (Modus) | bleiben | bleiben | – |
| Eigentümer und Gruppe | bleiben (`chown`; geht das nicht, wird an Ort und Stelle geschrieben) | bleiben (ebenso) | bleiben |
| Erweiterte Attribute (Finder-Tags, `user.*`) | bleiben; eines, das das System nicht setzen lässt, wird übersprungen | bleiben (ebenso) | – |
| ACL | bleibt | bleibt (reist als Attribut mit) | bleibt (DACL) |
| SELinux-Kontext | – | bleibt, wenn der Nutzer ihn setzen darf, sonst die Regel des Ordners | – |
| „Versteckt“ | bleibt | – | bleibt, wie die übrigen Attribute |
| Alternative Datenströme | – | – | bleiben |
| Erstelldatum | bleibt | **bleibt nicht** – Linux kann es nicht setzen | bleibt |
| Hardlinks | bleiben: alle Namen sehen den neuen Inhalt | bleiben | bleiben |
| Symlink | bleibt Symlink | bleibt | bleibt |

- macOS/Linux: `rename` nach der Übergabe. Windows: `ReplaceFileW` (die Datei behält ihre Identität); wo das
  scheitert (manche Netzlaufwerke), `rename` wie bisher, ohne die Metadaten.
- Eine Datei mit mehreren Namen, eine, deren Eigentümer eine neue Datei nicht bekäme, und eine, die geschrieben, aber
  nicht ersetzt werden darf (ACL verbietet das Löschen), werden **an Ort und Stelle geschrieben** – aus der
  vollständigen Temp-Datei. Bricht dieses Kopieren ab, bleibt die Temp-Datei als einzige vollständige Kopie liegen,
  und der Fehler `write_interrupted` nennt sie.
- Nicht erhalten: die Inode beim normalen Speichern (wie bei jedem atomaren Speichern). Unveränderliche oder
  schreibgeschützte Dateien lassen sich wie bisher nicht speichern. Ohne Test: Eigentümerwechsel (braucht root),
  POSIX-ACL und SELinux unter Linux, Windows-ACL, Netzlaufwerke.

## Messwerte

Release-Build im Linux-Container (26.10.2026), Details in `prompts/done/002-dokumentmodell.design.md`:
100-MB-Datei mit 1,3 Mio. Zeilen öffnen 191 ms · Ansicht am Ende 0,07 ms · Fenster in 10-Mio.-Zeichen-Zeile
0,007 ms · 100 Tastenanschläge am Ende dieser Zeile 0,37 ms.
Suche (006): Treffer am Ende von 100 MB 30 ms · 1,4 Mio. Treffer zählen 0,44 s.
Hervorhebung (008): Taste mit Hervorhebung ~5 ms in 100 000 Zeilen Rust, weite Sprünge sofort (ungefähr) und
nach dem Hintergrund-Aufholen exakt.

### Große Dateien (013)

`cargo test -p ed-core --release -- --ignored --nocapture --test-threads 1 measure_013` (`src-tauri/core/src/measure.rs`,
Größe über `ED_MEASURE_MB`), Linux-Container mit 2 Kernen, 7 GB RAM, über die Befehle der Sitzung wie in der App:

| Schritt | 1 GB, 10 Mio. Zeilen |
|---|---|
| Öffnen (lesen, dekodieren, Rope) | 1,6 s · Speicher 0,95 GB |
| erster Frame / Sprung ans Ende / Gehe zu Zeile 5 Mio. | 0,3 ms / 5 ms / 6 ms |
| Tippen in der Mitte (mit Log-Hervorhebung / ohne) | 4,5 ms / 0,2 ms je Taste |
| Weitersuchen / 10 000 Treffer zählen | 0,8 ms / 0,3 s |
| Alle ersetzen (10 000) / rückgängig | 0,4 s / 17 ms |
| Speichern (atomar) | 1,5 s |
| Zeilenenden → CRLF / rückgängig | 3,5 s / 2,5 s (Spitze 2× Dateigröße) |
| 2 Mio. Zeilen (200 MB) sortieren / rückgängig | 1,3 s / 0,4 s |

| Schritt | eine 100-MB-Zeile | 1 Mio. Zeilen LF/CRLF/CR gemischt |
|---|---|---|
| Öffnen | 90 ms | 41 ms |
| Ende der Zeile / 100 Tasten dort | < 0,1 ms / 1,2 ms | – |
| Rückwärts suchen über 100 MB | 110 ms | – |
| alle Zeilenenden → LF | – | 105 ms |
| Speichern | 134 ms | 45 ms |

**Grenzen** (013): Dateien bis 4 GB (`MAX_FILE_BYTES`), Speicherbedarf ≈ Dateigröße (Rope) + Undo; keine
Zwangswarnung, die App bleibt bei 1 GB flüssig. Sortieren höchstens 512 MB an Zeilen (`MAX_SORT_BYTES`, braucht
etwa das Vierfache), „Als HTML kopieren“ 20 000 Zeilen, Kopieren/Ausschneiden 64 MB (`MAX_TEXT_BYTES`), Undo
10 000 Schritte bzw. 256 MB (ein einzelner größerer Schritt bleibt). Ansicht höchstens 2 000 Reihen × 4 000 Zellen,
ein Scrollschritt höchstens 100 000 Reihen. Keine Geräte/Pipes. Behobene Engpässe: Zeilenenden-Undo als 1 Byte je
Umbruch statt Millionen Änderungen; Edits ab 50 000 Änderungen bauen die Rope neu, darunter in place (Speicher
flach); Sortieren ohne String je Zeile, natürlicher Vergleich ohne Allokation; Suche mit `find_iter` statt
`find_at` je Zeichen (Muster mit leeren Treffern); Einfügen normalisiert byteweise.

## WebAssembly-Demo (011)

`src-tauri/wasm` (Crate `ed-wasm`, nicht im Workspace, eigene `Cargo.lock`) bindet `ed-core` mit Feature `fancy`
per `wasm-bindgen` an (`Editor.command(json) → frame json`). Abhängigkeiten: `wasm-bindgen` (Bindung),
`web-time` in `ed-core` (`Instant`, das es auf wasm32 sonst nicht gibt; nativ = std). Gebaut vom Workflow
„Site demo“, der `site/demo/pkg` zurück auf `main` committet (im Container fehlt das wasm32-Ziel).

## Einbettbare Komponente (025)

`src/app/embed/`: Fassade `EditliciousEditor` (`<ed-editor>`, Shadow DOM) um `EditorView`/`StatusBar`, je Instanz
eigene `ActionService`, `KeyboardDispatcher` (am Shadow Root, ohne Kontextmenü-Sperre), `FindStore`,
`DialogService`/`PickService` und `EmbeddedSettings` (statt `SettingsStore`, nichts auf `<html>`; die Sprache steuert
`ui-language` über `useLanguage()`).
`WasmEditorApi` spricht den Engine-Worker (`engine.worker.ts` → `engine-host.ts`) an; alle Instanzen teilen ein
WASM-Modul (`initEditlicious`). `src/element.ts` registriert `<editlicious-editor>` (`@angular/elements`, zoneless).
Bauen: `pnpm build:element` → `dist/element/editlicious-editor/` und `site/embed/lib/` (Beispielseite
`site/embed/`). Prüfen: `pnpm element:e2e` (Playwright; in der CI ist ein fehlender Browser ein Fehler) und `pnpm element:pack` (das npm-Paket). Größen 23.12.2026 (nach
041): `editlicious-editor.js` 502 KB, Worker 2 KB, `ed_wasm.js` 25 KB, `ed_wasm_bg.wasm` 2,57 MB (1,16 MB gzip,
0,93 MB Brotli).
**`wasm-opt`** (binaryen `version_130`, `-Os`; `scripts/install-wasm-opt.sh` in jedem Workflow, der die Engine
baut – in der CI scheitert `scripts/site-demo.sh` ohne es, lokal bleibt es freiwillig) – derselbe Quellstand vorher
und nachher: roh 3 936 292 → 2 574 639 Bytes (−35 %), gzip 1 266 814 → 1 162 035 (−8 %), Brotli 979 104 → 931 111
(−5 %); Start (instanziieren, ein Rust-Dokument mit 20 000 Zeilen, erster Frame; Node) 315 → 300 ms; Tippen in der
Mitte dieses Dokuments 80 → 77 ms je Taste (in WebAssembly gibt es keinen Thread, der der Hervorhebung nachläuft –
fern vom Anfang liest jede Taste 300 Zeilen neu; Folge-Idee in `prompts/README.md`). Der Ende-zu-Ende-Lauf der Web
Component prüft die optimierte Datei. Geprüft und nicht gebaut: `opt-level = "z"` für die Engine (kleiner,
langsamer – hier zählt das Tippen), Grammatiken nachladen statt einbetten (sie sind etwa die Hälfte der Datei; es
bräuchte eine zweite Anfrage und ein Format für einzelne Grammatiken). **Native Engine:** Link-Time-Optimierung
bringt 2–6 % (`measure_013` mit 300 MB, `CARGO_PROFILE_RELEASE_LTO=fat` und
`CARGO_PROFILE_RELEASE_CODEGEN_UNITS=1` gegen das Standardprofil, je zwei Läufe, 23.12.2026) – dafür kein eigenes
Release-Profil.
`dist/element/editlicious-editor/` ist zugleich das npm-Paket `editlicious-editor` (Vorlagen für `package.json`,
Typen und [README](../../packages/editlicious-editor/README.md) in `packages/editlicious-editor/`; veröffentlicht
wird nur auf Anweisung). `playScript()` spielt Tipp-Skripte auf der eigenen Sitzung ab (`scriptSteps` aus `ed-wasm`,
025 E13).

**Wie die Engine startet (034):** `engine.ts` versucht drei Wege und meldet den gegangenen
(`initEditlicious()` → `{ engine }`): ein direkt gestarteter Worker (Bibliothek auf der Origin der Seite), ein
Worker aus einem `blob:`, der das Worker-Modul importiert (Bibliothek auf fremder Origin, etwa einem CDN – ein
Worker-Skript darf die Origin nicht wechseln, ein Modul-Import schon), und der Haupt-Thread. Zum nächsten Weg führt
nur ein Worker, der sich nicht *starten* ließ; eine Engine, die sich nicht *laden* lässt, scheitert sofort,
`initEditlicious()` wird abgelehnt und jeder Editor sendet `ed-error`. Die Adresse der gebündelten Worker-Datei
stammt aus dem einen Ausdruck `new Worker(new URL(…, import.meta.url))`, den der Build umschreibt – geschrieben mit
einer Stellvertreter-Klasse, sodass die Adresse auch dort bekannt ist, wo der echte Konstruktor wirft. Unter einer
CSP braucht der Blob-Weg `worker-src blob: <Origin>` (was ein Modul-Worker importiert, fällt unter `worker-src`;
gemessen in Chromium, Firefox, WebKit) – Tabelle im Paket-README. Der CI-Job „Web component“ baut Engine, Element
und Paket aus dem Commit und fährt den Ende-zu-Ende-Test in allen drei Browsern.

**Farben von außen (026):** Der öffentliche Farbvertrag sind die Tokens `--ed-*`, `--syn-*`, `--color-*`,
`--shadow-popup` des ersten Blocks von `src/styles.css` – am Element gesetzt gewinnen sie über das `scheme`
([README des Pakets](../../packages/editlicious-editor/README.md), Tabelle „Colour variables“;
`scripts/theme-vars.test.mjs` hält README, Tokens und Komponenten-CSS zusammen: keine feste Farbe außerhalb von
`styles.css`). `scheme="none"` (nur Fassade, nicht in `SCHEMES`) leitet alle Schema-Tokens aus
`--ed-bg`/`--ed-text` ab (`editlicious-editor.css`), `color-scheme` wählt Hell/Dunkel der Systemfarben.

**Auswahl und Bereiche (027):** `getSelection()/getSelections()/getRange()` lesen über `Session::selections()` und
`range_text()` (Rope-Slice, nichts proportional zur Dateigröße; 64-MB-Grenze). `replaceRange()` ist der
Engine-Befehl `replaceRange` (ein Undo-Schritt, gleicher Text = keine Änderung, Cursor bleiben im Text).
Positionen der Seite: `{ line, ch }` 1-basiert, `ch` in Unicode-Codepunkten (README „Positions“).

**Ansicht nach Änderungen, Zeilenkommentar (031):** `clamp_scroll` bestimmt `max_width` nach jeder Textänderung
(Revision) neu aus den Zeilen im Blick – Kosten folgen der Ansicht, nie dem Dokument; der Cursor hält die Ansicht
nur so weit rechts, wie es braucht, ihn zu zeigen. `editor/comment.rs`: Befehl `toggleComment` (ein Undo-Schritt,
Zeichen in einer Spalte) mit eigener Tabelle der Kommentarzeichen je Grammatik (syntects Metadaten sind nicht im
geladenen Satz); `setLineComment` bzw. die Eigenschaft `lineComment` geben das Zeichen von außen vor. Sprachen ohne
Zeilenkommentar: Notiz `no_line_comment`, keine Änderung.

**Snippets (030):** `ed-core` `editor/snippet.rs` (Parser `$1`, `${1:…}`, `$0`, `$NAME`; Platzhalter-Modus in der
Sitzung: Tab/Shift+Tab springen, gleiche Nummer = Mehrfach-Cursor) und `editor/track.rs`: Positionen wandern über
das Änderungsprotokoll des Dokuments (`track_edits`/`take_edits`, nur aktiv, solange jemand folgt). Befehl
`insertSnippet`, `Frame.snippet`.

**Vervollständigung von außen (028):** `ProviderCompletion` (Fassade, je Instanz) fragt den Anbieter der Seite,
filtert und fügt ein; die Ansicht zeichnet das in ihrer Vorschlagsliste über die Schnittstelle
`ExternalCompletion` (`EDITOR_COMPLETION`, in der App `null`). Die Engine liefert nur den Kontext am Cursor
(`completion_context`) – die Einträge der Seite überqueren die Engine-Grenze nie. Jede Text-/Caret-Änderung macht
laufende Antworten wertlos (`seq` + `AbortSignal`).

**Markierungen von außen (029):** `ed-core` `editor/deco.rs` – Bereiche je Besitzer als sortierte Zeichen-Offsets,
die über das Änderungsprotokoll mitwandern; der Frame trägt nur die sichtbaren (`Frame.decos`, `FrameLine.decos`).
Befehle `setDecorations`/`clearDecorations`/`decorationStep` (die Web Component nennt sie `setMarkers` …; die
Wort-Marker aus 007/019 behalten ihre Befehle). Gezeichnet mit CSS (Wellenlinie über `text-decoration`, Tönung über
`color-mix`), Farben `--ed-mark-*`. 100 000 Markierungen: +0,5 ms je Tastendruck, Scrollen unverändert.

## Screenreader (040)

Der Editor zeichnet seinen Text selbst (für Hilfstechnik verborgen); ein Screenreader bekommt das Eingabefeld. Es
hält **die Zeile des Cursors** mit Cursor und Auswahl: `Frame.mirror` (`line`, `start`, `text`, `anchor`, `head` in
UTF-16-Einheiten) – höchstens 1000 Zeichen, bei einer langen Zeile das Fenster um den Cursor, auch wenn die Zeile
nicht im Blick ist. Zeile, Wort, Zeichen und Braille kommen dann aus den eigenen Mitteln des Screenreaders. Bei
mehreren Cursorn oder einer Blockauswahl gibt es keinen Spiegel; ihre Zahl wird in der Live-Region angesagt.
Das Feld ist kein eigener Editor: Eingaben kommen aus dem, **was sich im Feld geändert hat**
(`features/editor/field-input.ts`: Tippen am Cursor → `type`, ein Zeichen daneben → `backspace`/`delete`, alles
andere – ein vom Diktat korrigiertes Wort, ein Akzent aus dem Menü einer gehaltenen Taste – → `replaceRange` an der
Stelle, für die das Feld steht). Geschrieben wird das Feld nur, wenn kein Befehl unterwegs und keine Komposition
offen ist (ein Frame dazwischen ist älter als das seither Getippte); eine Komposition beginnt wie bisher in einem
leeren Feld. `aria-multiline`, `aria-readonly`, das `aria-label` des einbettenden Elements erreicht das Feld; die
Statusleiste ist eine Gruppe, keine Live-Region; `view.announcePosition`
(<kbd>Alt</kbd>+<kbd>Umschalt</kbd>+<kbd>P</kbd>) sagt Zeile, Spalte und Auswahl. Kosten: 0,26 → 0,27 ms je
Tastendruck in der Engine (`measure_013`), 103 ms vorher wie nachher für Tippen am Ende von 1 Mio. Zeilen im
Browser. Automatisch geprüft: das Feld in Chromium, Firefox und WebKit (`scripts/embed-e2e.mjs`), eine Komposition
in Chromium. **Nicht** geprüft: was VoiceOver und NVDA sprechen –
[`screenreader-check.md`](../screenreader-check.md).

## Internationalisierung (i18n)

Laufzeit-i18n ohne Bibliothek (`src/app/core/i18n/i18n.ts`): Englisch (`en`) ist die Quelle, dazu fünf Übersetzungen –
insgesamt sechs Oberflächensprachen (`en`, `de`, `fr`, `es`, `pl`, `ru`) plus automatische Erkennung über
`auto`/`system` (`systemLanguage()` wertet `navigator.languages` / `navigator.language` aus und fällt auf `en` zurück).

- **Reaktive Kataloge:** `translatable()` liefert einen ES-Proxy über dem englischen Katalog, der bei jedem Zugriff das
  Signal `language` liest – Sprachwechsel wirken ohne Neuladen; `phrasebook()` deckt flache Übersetzungslisten ab.
  `locale` (`localeFor()`) und `plural()` nutzen `Intl` und bewahren nach Möglichkeit die Systemregion.
  Vollständigkeit und Platzhalter aller Kataloge prüfen `catalogs.spec.ts` und `i18n.spec.ts`.
- **Desktop-App:** `SettingsStore` wendet `settings.language` (`auto`, `system`, `en`, `de`, `fr`, `es`, `pl`, `ru`,
  Standard `auto`; bereinigt in `src-tauri/src/settings.rs`) über `setLanguage()` an – setzt das Signal und
  `<html lang>`.
- **Eingebetteter Modus:** `<ed-editor>` / `<editlicious-editor>` akzeptiert `ui-language` / `uiLanguage` (`auto`,
  `system`, `en`, `de`, `fr`, `es`, `pl`, `ru`, Standard `auto`) und ruft `useLanguage()` statt `setLanguage()` auf,
  sodass `<html lang>` der einbettenden Seite unberührt bleibt (gemeinsam für alle Editoren derselben Seite).
