# Design 035: Vertrag zwischen Rust und TypeScript, Zufallstests, Messlauf

> Prompt: [035-vertrag-zufallstests.md](035-vertrag-zufallstests.md) (Durchsicht vom 23.12.2026, Punkt 12).
> Stand 23.12.2026.

## Teil A – Vertragstests

- **E1 Rust schreibt die Beispiele als TypeScript, nicht als JSON.** Ein Rust-Test baut je DTO ein Beispiel mit
  jedem Feld (Struct-Literal ohne `..Default` – ein neues Feld übersetzt erst, wenn es im Beispiel steht) und
  schreibt daraus ein Modul, in dem jedes Beispiel `satisfies` seinen von Hand gepflegten Typ:
  `src/testing/contract/engine.samples.ts` (aus `ed-core`) und `app.samples.ts` (aus der App). Die Dateien sind
  eingecheckt; der Test vergleicht und scheitert bei Abweichung („run `pnpm contract:update`“).
  **Warum nicht JSON:** Ein importiertes JSON hat für `"text"` den Typ `string` und genügt keinem
  `'text' | 'tab'` – die Prüfung beim Übersetzen wäre wertlos, und für die Laufzeitprüfung bräuchte jeder Typ
  eine zweite, von Hand gepflegte Beschreibung. Ein Objektliteral mit `satisfies` prüft der Compiler vollständig:
  unbekanntes Feld (TS2353), fehlendes Pflichtfeld (TS2741), falscher Wert einer Vereinigung. Beide Richtungen,
  ohne Generator für die Typen und ohne zweite Beschreibung – „von Hand synchron“ bleibt, wird aber geprüft.
  `ng test` prüft die Typen der Specs (ausprobiert); `contract.spec.ts` importiert die Module.
- **E2 Die Gegenrichtung als JSON:** `src/testing/contract/requests.samples.ts` hält, was die Oberfläche schicken
  kann – je Variante von `Command` ein Beispiel mit allen Feldern (`{ [K in Command['type']]: … }`: eine neue
  Variante übersetzt erst mit Beispiel), dazu die Mindestformen, die Befehle des Aktionskatalogs
  (`ACTIONS[].cmd`), `Query`, `SaveRequest`, `Tempo`, `PlaybackSource`, `ExportOptions`, `Settings`,
  `SessionFile`. Der Spec schreibt bzw. vergleicht `src-tauri/core/testdata/contract/requests.json`
  (Dateizugriff über `node:fs` per dynamischem Import – die Tests laufen in Node, die Typen von Node bleiben aus
  dem Frontend-Build). Rust liest jeden Eintrag in seinen Typ **und serialisiert ihn zurück**
  (`contract::contains`): Was geschickt wurde, muss wieder herauskommen – ein Feld, das Rust nicht kennt, würde
  `serde` sonst stillschweigend fallen lassen. Dafür bekamen `SaveRequest`, `ExportOptions` und
  `playback::Source` zusätzlich `Serialize`.
- **E3 Fehlercodes:** `FsErrorCode::ALL` (mit einem Test, der bei einem neuen Code nicht mehr übersetzt) → je Code
  ein `FsError` im Beispielmodul; der Spec prüft, dass `toFsError` jeden Code kennt und `describeFsError` in allen
  sechs Sprachen einen eigenen Text hat.
- **E4 MCP-Ereignisse:** Die Nutzlasten standen als `json!` an sieben Stellen in `commands.rs`. Jetzt
  `mcp::payload::*` (reine Funktionen), von `TauriUi` und vom Vertragstest benutzt.
- **E5 `ed-wasm`:** Die Web Component bekommt dieselben Strukturen – `Frame`, `DocInfo` und `FsError` kommen aus
  `ed-core` und laufen durch dieselben Beispiele; eigens dazugekommen ist `CompletionContext`
  (`EngineCompletionContext`). Eigene DTOs hat `ed-wasm` nicht.
- **E6 Ablauf** (CLAUDE.md §4, `docs/architecture.md`): DTO ändern → `pnpm contract:update` (Rust schreibt die
  Beispiele, der Spec `requests.json`) → `pnpm check`. Passt der TypeScript-Typ nicht, sagt `pnpm test` wo.
- **Abgedeckt:** `Frame` (Zeilen, Läufe aller vier Arten, Marker, Farben, Markierungen von außen, Hinweis,
  Vervollständigung – einmal voll, einmal mit allen `null`), `DocInfo`, `LoadEvent`, `DiskState`, `MatchCount`,
  `FsError` je Code, `CompletionContext`; `Settings` (mit und ohne Warnung), `SessionFile`, `AppInfo`,
  `PathCompletion`, `RecordingInfo`, `PlaybackCheck`, `PlaybackEvent`, `ExportEvent`, `McpInfo`, `McpEvent`.
  **Nicht abgedeckt:** das Menü (`set_app_menu`), Kleinigkeiten ohne eigenen Typ (Zahlen, Zeichenketten, Listen
  von Namen).

### Ausprobiert (Akzeptanzkriterium)

| Abweichung | Ergebnis |
|---|---|
| `Frame.caret_line` nur in Rust umbenannt | Rust-Test rot („engine.samples.ts is out of date“); nach `contract:update` TS2353 „'caretRow' does not exist in type 'Frame'“ |
| `Frame.caretLine` nur in TypeScript umbenannt | TS2741 „Property 'caretRow' is missing“ im Beispielmodul (und 19 weitere Stellen) |
| `Settings.word_wrap` nur in Rust umbenannt | beide Rust-Tests rot: Beispiel veraltet; „settings[0].wordWrap is unknown to Rust“ |
| `SessionFile.find_history` nur in Rust umbenannt | ebenso: „session[0].findHistory is unknown to Rust“ |
| Fehlercode nur in TypeScript umbenannt | TS2322 „'write_interrupted' is not assignable to type 'FsErrorCode'“ |
| neuer `Command` im Frontend, den Rust nicht kennt | ohne Beispiel: TS2741; mit Beispiel: Spec rot („requests.json is out of date“); nach `contract:update`: „Rust cannot read it – unknown variant `fooBar`“ |

Beim ersten Durchlauf passten alle Beispiele zu den Typen – der von Hand gepflegte Vertrag war in Ordnung.

## Teil B – Zufallstests (`core/src/random_tests.rs`)

Zufallsgenerator `playback::Rng` (keine Abhängigkeit). Jeder Fall hat einen Startwert; ein Fehlschlag gibt ihn mit
dem Befehl zum Wiederholen aus (`ED_RANDOM_SEED=…`), `ED_RANDOM_RUNS` setzt die Zahl der Fälle. Vorrat: ASCII,
Umlaute, kombinierende Zeichen, CJK, Emoji mit ZWJ und Flaggen, Tabs, alle drei Zeilenenden, NUL, U+FEFF, „€“,
gelegentlich eine Zeile mit 12 000 Zeichen.

| Test | Was | gegen |
|---|---|---|
| `random_document_edits_match_a_string` | 1–3 nicht überlappende Ersetzungen, Undo, Redo | `Vec<char>` mit Verlauf: Text, Zeichen- und Zeilenzahl, `canUndo`/`canRedo`/`dirty` nach jedem Schritt; am Ende alles rückgängig = Ausgangstext und „nicht geändert“ |
| `random_commands_keep_the_document_sound` | 46 Arten von Befehlen (Tippen, Löschen, Bewegen, mehrere Cursor, Blockauswahl, Zeilenbefehle, Sortieren, Groß/klein, Kommentar, Suchen/Ersetzen, Zwischenablage, Textbausteine …) | Invarianten: kein Absturz, kein Fehler außer `invalid_search`, Cursor im Text, Zahlen stimmen; Undo/Redo je Schritt; am Ende alles rückgängig = Ausgangstext |
| `random_bytes_and_texts_survive_load_and_save` | Zufallsbytes, fast-ASCII, Text mit kaputten Bytes; Zufallstext in jeder Kodierung aus `ENCODINGS`, mit und ohne BOM | laden → speichern → dieselben Bytes; sonst muss das Dokument es sagen (`decodeErrors`, `inexactEncoding`) oder das Speichern ablehnen |
| `random_search_finds_what_regex_finds` | 13 Muster auf 1 MiB + 64 KiB (eine Blockgrenze) und auf 40 kleinen Texten: alle Treffer, Zählen, nächster/voriger | `regex` auf dem ganzen Text |
| `random_replace_all_matches_str_replace` | „Alle ersetzen“ wörtlich | `str::replace` |
| `random_sorting_matches_sort_on_the_lines` | alle Optionen | `sort`/`dedup` auf den Zeilen (Textordnung exakt; sonst: dieselben Zeilen, Nachbarn in Ordnung, zweimal Sortieren = einmal), auch durch den Editor |
| `random_many` (ignored) | dasselbe mit 5 000 / 3 000 / 2 000 / 20 / 2 000 / 5 000 / 10 000 Fällen | wöchentlich in der CI |

Laufzeit im normalen `cargo test` (Debug): die Tests von `ed-core` brauchen zusammen 7,4 s (vorher 7,1 s).

### Funde – jeder mit eigenem roten Test, alle behoben

1. **Absteigend numerisch sortieren war nicht stabil** (`sorting_descending_twice_is_sorting_once`): „aufsteigend,
   dann umdrehen“ ließ Zeilen mit gleicher Zahl bei jedem erneuten Sortieren die Plätze tauschen. Jetzt wird die
   Ordnung umgedreht, nicht das Ergebnis.
2. **„Duplikate entfernen“ ließ beim numerischen Sortieren Duplikate stehen**
   (`unique_removes_duplicates_that_are_not_neighbours`): es sah nur auf Nachbarn; gleiche Zeilen sind dort keine
   Nachbarn, wenn eine andere mit derselben Zahl dazwischen steht.
3. **Cursor außerhalb des Textes nach Ziehen** (`a_drag_after_the_text_got_shorter_stays_inside_the_text`,
   `a_block_drag_after_lines_were_removed_stays_inside_the_text`): Maus unten, eine Taste kürzt den Text, Maus
   bewegt sich – die Auswahl begann, wo kein Text mehr war (bei der Blockauswahl auf einer Zeile, die es nicht
   mehr gab).
4. **Tasten mit mehreren Cursorn taten nichts** (`overlapping_edits_of_several_cursors_are_one_edit`): ein Caret
   direkt hinter einer Auswahl und Rückschritt, zwei Carets in einem Wort und „Wort löschen“, Überschreiben an
   benachbarten Carets – die Änderungen überlappten, das Dokument lehnte ab (`invalid_edit`). `edit_each` fasst
   überlappende Änderungen jetzt zusammen.
5. **Groß/klein mit zwei Carets in einem Wort** (`change_case_with_two_carets_in_one_word`): derselbe Fehler auf
   eigenem Weg; die Bereiche werden vorher vereinigt.
6. **Geratene Mehrbyte-Kodierung änderte Bytes beim Speichern** (`gb18030_is_not_saved_as_gbk`,
   `bytes_the_encoding_would_write_differently_are_noticed`): siehe E9.

- **E9 Rundlauf beim Laden prüfen** (`load::RoundTrip`). GBK und gb18030 teilen sich einen Decoder, schreiben aber
  „€“ verschieden (ein Byte bzw. zwei) und alles jenseits von GBK nur in gb18030; Shift_JIS, EUC-JP, EUC-KR und
  Big5 kennen manche Zeichen unter zwei Bytefolgen und schreiben nur eine zurück. Eine als GBK geratene
  gb18030-Datei kam deshalb ungeändert gespeichert mit anderen Bytes zurück oder ließ sich gar nicht speichern.
  Jetzt kodiert das Laden bei diesen sechs Kodierungen jeden dekodierten Block gleich wieder und vergleicht mit den
  gelesenen Bytes (ein Block im Speicher, die Arbeit etwa verdoppelt – nur für diese Kodierungen; Ein-Byte-
  Kodierungen und UTF-8/16 sind von der Bauart her exakt). Ergebnis:
  - geraten als GBK, aber nur gb18030 gibt die Bytes wieder → das Dokument **ist** gb18030;
  - sonst, wenn keine Kodierung die Bytes wiedergibt → `Loaded.inexact`, `DocInfo.inexactEncoding`: Speichern
    fragt vorher („Bytes würden sich ändern“ – der Text bleibt gleich; Texte in sechs Sprachen). Nach dem
    Speichern ist die Datei sauber und das Zeichen weg.
  Eine vom Nutzer gewählte Kodierung wird nicht ausgetauscht, nur gemeldet.

## Teil C – Messlauf

- `measure_013` läuft mit jeder Größe: „Sortieren abgelehnt“ wird nur oberhalb von 512 MB erwartet, darunter wird
  sortiert (und der Schritt „2 Mio. Zeilen“ entfällt, er wäre dasselbe).
- Speicher: Linux aus `/proc`, macOS/BSD aus `getrusage` (Spitze) und `ps` (jetzt), Windows ohne Spalte.
- **Grenzen** (`ED_MEASURE_LIMITS=1`, Tabelle `LIMITS` in `measure.rs`): je Schritt rund das Zehnfache dessen,
  was ein CI-Runner mit zwei Kernen braucht (Öffnen 3 s je 100 MB, 100 Tastendrücke mit Hervorhebung 5 s, Suchen
  1 s, Zählen 2 s, Alle ersetzen 3 s, Speichern 10 s, Zeilenenden umwandeln 10 s, Sortieren 20 s; Schritte ohne
  Bezug zur Dateigröße fest, die anderen mit der Größe skaliert). Rot wird der Lauf nur bei grober
  Verschlechterung – ein versehentliches O(n²), eine Kopie des ganzen Textes je Taste. Lauf mit 100 MB auf dem
  M-Mac (23.12.2026): Öffnen 155 ms, 100 Tastendrücke 420 ms / 28 ms ohne Hervorhebung, Zählen 14 ms, Alle
  ersetzen 17 ms, Speichern 31 ms, CRLF 195 ms, Sortieren 2,6 s.
- **Wöchentlich** (`ci.yml`, Job „Weekly“, nur bei `schedule` und von Hand): `random_many` und der Messlauf mit
  100 MB und Grenzen.

- Die Korrektur am Sortieren kostet nichts: „2 Mio. Zeilen sortieren“ im 1-GB-Lauf 542 ms vorher, 528 ms jetzt.
- `random_many` im Release-Build auf dem M-Mac: 286 s für rund 27 000 Fälle, alle grün.

## Offen / für Marc

- Beobachtet, nicht untersucht: „alles auswählen und sortieren“ braucht bei 100 MB / 1 Mio. Zeilen 2,6 s, das
  Sortieren von 2 Mio. Zeilen als Bereich nur 0,5 s. Der alte Messlauf kam an diese Stelle unterhalb von 512 MB
  nie (er brach dort ab – auch mit `ED_MEASURE_MB=600`, weil die Datei dann 510 MB hat). Kandidat für die
  Folge-Ideen: was nach dem Sortieren mit einer Auswahl über das ganze Dokument teuer ist.

- Die Grenzen des Messlaufs sind aus den bekannten Zahlen hergeleitet, nicht auf einem GitHub-Runner gemessen –
  der erste Wochenlauf zeigt, ob sie passen.
- Der Vertrag deckt die genannten DTOs ab; ein neuer Command (Tauri) mit eigenem DTO braucht ein Beispiel in
  einem der beiden `contract_tests.rs`.
