# Design 032: Öffnen – UTF-16 ohne BOM, NUL-Bytes, Kodierung richtig raten

> Prompt: [032-oeffnen-kodierung.md](032-oeffnen-kodierung.md) (Durchsicht vom 23.12.2026, Punkte 3 und 4).
> Stand 23.12.2026.

## Befund (nachgestellt)

Die neuen Tests in `core/src/document/load_tests.rs` liefen gegen den alten `load.rs` (auf die alte Schnittstelle
gekürzt): 8 von 9 rot – UTF-16 ohne BOM und das Log mit NUL-Bytes scheiterten mit `binary_file`, die späte
Windows-1251-, Shift_JIS-, GBK- und Windows-1250-Datei wurde falsch geraten, „fast UTF-8“ kam als Altkodierung.

Beim Schreiben der Frontend-Tests fiel ein zweiter, älterer Fehler auf: Beim Wiederherstellen der Sitzung wurde
jeder Tab **hinter den aktiven** eingefügt. Ab drei Dateien stand die Reihenfolge danach falsch (a, c, b statt
a, b, c), und `session.active` zeigte auf den falschen Tab. Behoben in `DocumentsStore.add` (E8).

## Entscheidungen

- **E1 UTF-16 ohne BOM** (`load::detect_utf16`, nur wenn der Kopfblock ein NUL-Byte hat): die ersten 64 KiB werden
  in beiden Byte-Reihenfolgen als 16-Bit-Einheiten gelesen (`utf16_evidence`).
  - *Ausschluss:* U+0000, andere Steuerzeichen (außer Tab, LF, CR), einzelne Surrogate, U+FFFE/U+FFFF. Daran
    scheitern Binärdateien und UTF-32 (jede zweite Einheit ist U+0000).
  - *Beleg, eine von zwei Formen:* mindestens die Hälfte der Einheiten ist ASCII (jedes zweite Byte 0) – **oder**
    es gibt Leerraum (Tab, LF, CR, Leerzeichen), mindestens ein ASCII-Zeichen je 512 Einheiten, und höchstens 90 %
    der übrigen Einheiten bestehen aus zwei ASCII-Textbytes. Die letzte Bedingung trennt CJK/Kyrillisch/Griechisch
    in UTF-16 von Ein-Byte-Text mit einem verirrten NUL (dort sind fast alle Einheiten zwei ASCII-Bytes).
  - Bestehen beide Reihenfolgen, gewinnt die mit mehr als doppelt so viel Beleg; sonst wird nichts erkannt und
    gefragt (E2/E4). Eine am Stichprobenende angeschnittene Surrogat-Hälfte zählt nicht als Fehler.
  - Gegenbeispiele in `utf16_detection_stays_careful`: UTF-32, ZIP-Kopf, lauter Nullen, Zufallsdaten mit jedem
    dritten Byte 0, 16-Bit-Zahlen ohne Leerraum, ASCII-Log mit einzelnen NUL-Bytes an gerader und ungerader
    Stelle, Shift_JIS mit NUL vor dem Zeilenende in beiden Ausrichtungen.
  - Geladen wird mit `bom = false`, gespeichert ohne BOM (Rundlauf der Bytes getestet, beide Reihenfolgen, CRLF und
    LF, Surrogat-Paar über die 4-MiB-Grenze). Ungerade Dateilänge: bleibt UTF-16, das letzte Byte wird „�“,
    `decodeErrors` ist gesetzt – die Rückfrage vor dem Speichern schützt die Bytes.
- **E2 NUL-Bytes** (`load::looks_like_text`, auf dem ganzen Kopfblock von 4 MiB): Text ist, was höchstens zur
  Hälfte aus NUL besteht und in dem höchstens 1 % der übrigen Bytes Steuerbytes sind (Tab, LF, FF, CR und ESC
  zählen nicht – ANSI-Farben in Logs). Dann wird normal gelesen (strenges UTF-8, sonst raten), `Loaded.nul_bytes`
  ist gesetzt, und `open_document` schickt `LoadEvent::NulBytes` – die Statuszeile sagt „… enthält NUL-Bytes – sie
  werden als ␀ gezeigt und bleiben in der Datei.“ Sonst: Fehler `binary_file` wie bisher (kein neuer Code).
  Komprimierte Daten haben rund 11 % Steuerbytes, ausführbare Dateien mehr – beide werden gefragt.
- **E3 Raten, wo die Datei kein UTF-8 mehr ist** (`load::sniff`): Die strenge Prüfung meldet die Stelle. Von dort
  - zählt `sniff` gültige Mehrbyte-Zeichen in bis zu 1 MiB **davor** und gültige/kaputte Folgen **danach**;
  - liest `chardetng` ab dem Zeilenanfang davor (höchstens 64 KiB zurück), in Schritten von 64 KiB, bis 16 KiB
    Nicht-ASCII-Bytes gesehen sind, höchstens 8 MiB. Die Kosten hängen nicht an der Dateigröße.
  - **„Fast UTF-8“:** gibt es gültige Mehrbyte-Zeichen und mindestens zehnmal so viele wie kaputte Folgen, bleibt
    es UTF-8 mit „�“ (`decodeErrors`); ein am Dateiende angeschnittenes Zeichen zählt nicht als kaputt. Sonst
    Altkodierung nach `chardetng` (UTF-8 als Antwort → Windows-1252, wie bisher).
  - **Kein zweites Lesen im Normalfall:** UTF-8 mit „�“ liest an Ort und Stelle weiter. Eine Altkodierung liest
    ebenfalls weiter, wenn bis dahin alles ASCII war (ASCII ist in allen geratenen Kodierungen gleich); nur wenn
    davor schon gültige Mehrbyte-Folgen standen, wird von vorn dekodiert (die bedeuten in der Altkodierung etwas
    anderes). Der Fortschritt läuft wie bisher, Abbrechen auch.
- **E4 Rückfrage** (`DocumentsStore.load`/`askHow`): bei `binary_file` „‹Name› sieht nicht nach Text aus. Trotzdem
  öffnen?“ mit „Abbrechen“, „Mit Kodierung öffnen …“ (Auswahl wie `file.encoding`) und „Als Text öffnen“. Gefragt
  wird an allen Wegen, weil alle durch `openPaths` laufen (Dialog, Drag & Drop, Kommandozeile, „Öffnen mit“, „Pfad
  öffnen …“, zuletzt benutzt); je Datei eine Frage, die übrigen öffnen trotzdem. Abbrechen hinterlässt keine
  Fehlermeldung. **Nicht** gefragt wird beim Wiederherstellen der Sitzung für Dateien ohne gemerkte Entscheidung
  (kein Dialog beim Start; Meldung wie bisher).
- **E5 Vertrag:** `open_document(path, loadId, encoding?, asText?, onEvent)` und
  `reload_document(id, encoding?, onlyIfClean?, asText?)`; in Rust `load::LoadOptions { encoding, as_text }` und
  `load_file_with` (`load_file`/`load_file_as` rufen es). `encoding`: ohne Raten, ohne Binärprüfung. `as_text`:
  wie sonst (BOM, UTF-16, UTF-8, raten), nur ohne Ablehnung. TypeScript: `OpenHow`, `LoadEvent` als Vereinigung.
  Neu laden (Änderung von außen) liest mit derselben Entscheidung.
- **E6 MCP:** `open_document` kennt `encoding` und `as_text`; der Fehlertext bei `binary_file` nennt beide.
- **E7 Sitzung:** `SessionEntry` bekommt `encoding?` und `asText?` (nur geschrieben, wenn gesetzt). Gemerkt wird,
  was der Nutzer entschieden hat: beim Öffnen (E4), bei „neu lesen als …“, beim Umwandeln und bei „Speichern
  unter“ mit Kodierung. Nachsichtig: eine unbekannte Kodierung fällt weg, es wird geraten.
  **Zuletzt benutzt** bleibt eine Liste von Pfaden: eine Entscheidung je Pfad würde das Format ändern und bis zu
  30 veraltete Entscheidungen mitschleppen; wer eine solche Datei erneut öffnet, wird erneut gefragt.
- **E8 Reihenfolge der Tabs:** `add` fügt nur dann hinter dem aktiven Tab ein, wenn der neue Tab aktiv wird; im
  Hintergrund (Sitzung, von der KI geöffnet) kommt er ans Ende.

## Ein NUL bleibt ein NUL

Rope, Anzeige (␀ über `control_picture`), Suchen (wörtlich und `\x00`), Kopieren, Speichern: Test
`nul_characters_are_shown_found_and_copied` und Rundlauf der Bytes. **Zwischenablage:** macOS und Linux reichen
den Text mit NUL weiter; unter Windows endet `CF_UNICODETEXT` am ersten NUL – kopierter Text ist dort ab dem
ersten NUL abgeschnitten (dokumentierte Grenze, kein Datenverlust in der Datei).

## Echte Binärdateien

„Als Text öffnen“ liest wie jede Datei. Meist wird Windows-1252 geraten – dort hat jedes der 256 Bytes ein
Zeichen, Speichern ohne Änderung schreibt dieselben Bytes (`every_byte_survives_windows_1252`). Rät `chardetng`
eine Kodierung mit Lücken, ist `decodeErrors` gesetzt und die vorhandene Rückfrage vor verlustbehaftetem
Speichern greift (`what_does_not_look_like_text_is_refused_unless_asked_for`). Die Grenze von 4 GiB bleibt.

## Web Component

Bekommt Text, keine Dateien: `setText` baut das Dokument mit `Document::from_text`, ein NUL ist dort ein Zeichen
wie jedes andere (derselbe Engine-Test).

## Tests

- Rust `document/load_tests.rs`: A (beide Byte-Reihenfolgen, ASCII/CJK/Emoji, CRLF/LF, ein Zeichen, ungerade
  Länge, Blockgrenze im Surrogat-Paar, Gegenbeispiele), B (Log mit NUL, Ablehnung, „als Text“, alle 256 Bytes,
  gemischte Zeilenenden), C (vier Kodierungen × zwei Abstände, Altkodierung nach gültigem UTF-8, fast UTF-8,
  Folge über die Blockgrenze, ignored: jenseits von 1 GiB). `session_file.rs`: gemerkte Kodierung, nachsichtig.
  `mcp.rs`: Fehlertext und beide Auswege.
- Frontend `documents.store.spec.ts`: Rückfrage mit allen Antworten, mehrere Dateien, Sitzung ohne Rückfrage,
  gemerkte Kodierung beim Neuladen, Hinweis auf NUL-Bytes.

## Offen / für Marc

- Die Schwellen (E1: 1/512, 90 %; E2: 1 %, 50 %; E3: Faktor 10, 16 KiB, 8 MiB) sind begründet gewählt und mit
  Gegenbeispielen belegt, aber nicht an einer großen Sammlung echter Dateien geeicht.
- Zwischenablage unter Windows mit NUL: nicht auf einem Windows-Rechner geprüft, aus dem Format hergeleitet.
