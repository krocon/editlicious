# Prompt 036: Wiederherstellung nach einem Absturz

> **Slug:** `wiederherstellung` · **Herkunft:** Durchsicht vom 23.12.2026, Punkt 5 · **Braucht:** 002–004, 009,
> 035 (Zufallstests) · **Umfang:** L
> Lies zuerst [000-arbeitsweise.md](../000-arbeitsweise.md).

## Ziel

Stürzt die App ab, wird der Prozess beendet oder fällt der Strom aus, gehen höchstens die letzten Sekunden
Arbeit verloren: Beim nächsten Start bietet editlicious die ungespeicherten Änderungen an. Das gilt auch für eine
1-GB-Datei – ohne sie laufend zu kopieren.

## Ausgangslage

- Ungespeicherte Änderungen stehen nur im Arbeitsspeicher. `session.json` (`src-tauri/src/session_file.rs`) hält
  Pfade, Cursor, Scrollstand und Marker; unbenannte Dokumente stehen gar nicht darin. Im Code gibt es nichts zu
  Autosave, Sicherung oder Wiederherstellung.
- Bausteine, die es gibt:
  - Undo-Verlauf mit Änderungen in Zeichen-Offsets (`core/src/document/history.rs`: `RawChange`, `Step`, die
    Sonderfälle `breaks` und `group`; Grenzen 10 000 Schritte bzw. 256 MB);
  - Änderungsprotokoll für mitlaufende Positionen (`Document::track_edits`/`take_edits`, `EditBatch::Changes`
    und `Rewrite`);
  - atomares Schreiben (`fs_atomic.rs`), „auf der Platte geändert“ (`Document::disk_state`: Größe und
    Änderungszeit);
  - eine Datei, die nur der Nutzer lesen darf (`mcp.json`, Modus 0600, `ed-mcp` `bridge.rs`).

## Entscheidungen fürs Design (jeweils mit Empfehlung)

1. **Was wird gesichert?** Empfehlung: ein Journal je geändertem Dokument – die Bearbeitungen seit dem Laden oder
   letzten Speichern, bezogen auf die Datei auf der Platte (erkannt an Pfad, Größe, Änderungszeit und einer
   Prüfsumme über begrenzte Ausschnitte). Unbenannte und kleine Dokumente: der ganze Text. Schwelle festlegen.
2. **Große Änderungen** (Alle ersetzen in 1 GB, Sortieren, Zeilenenden umwandeln, Wiedergabe einer Aufnahme):
   Obergrenze fürs Journal, Vorschlag wie beim Undo-Verlauf. Darüber: ein Vollbild des Textes im Hintergrund,
   wenn der Platz reicht; sonst setzt der Schutz für dieses Dokument aus, und die Statuszeile sagt es. Nie
   blockiert das Sichern die Eingabe.
3. **Wann wird geschrieben?** Gebündelt – höchstens alle paar Sekunden und wenn das Fenster den Fokus verliert.
   Ziel: höchstens 5 s Verlust; Tippen wird nicht messbar langsamer.
4. **Wo?** In einem Unterordner des Datenordners der App, nie neben der Datei des Nutzers. Nur für den Nutzer
   lesbar; Dateinamen ohne Bestandteile des Nutzerpfads.
5. **Wann wird gelöscht?** Nach dem Speichern, nach „Nicht speichern“, nach dem Schließen, nach sauberem Beenden.
6. **Woran erkennt die App einen Absturz?** Eine Marke im Ordner (Prozess-ID und Startzeit). Lebt der Prozess
   noch, wird nichts angeboten – Debug- und Release-Build teilen sich die App-Kennung.
7. **Das Angebot beim Start:** je Dokument „Wiederherstellen“, „Verwerfen“, „Später“ (bleibt liegen).
   Wiederhergestellt heißt: Dokument offen und als geändert markiert, nichts auf die Platte geschrieben. Hat sich
   die Datei seit dem Journal geändert, lässt es sich nicht anwenden: das sagen und, wenn ein Vollbild da ist, es
   als neues, unbenanntes Dokument anbieten.
8. **Der Undo-Verlauf** wird nicht wiederhergestellt, nur der Text.
9. **Ein Schalter** in den Einstellungen („Ungespeicherte Änderungen für den Fall eines Absturzes sichern“,
   Standard an). Sonst kein neues sichtbares Element.
10. **Kein Ersatz fürs Speichern:** Beim normalen Beenden wird weiter gefragt. „Beenden ohne Fragen, beim
    nächsten Start ist alles wieder da“ ist eine eigene Idee – als Folge-Idee notieren, nicht bauen.

## Aufgaben

1. Design mit den Entscheidungen oben, dem Dateiformat (versioniert, Prüfsumme je Eintrag: ein abgeschnittener
   letzter Eintrag wird verworfen, der Rest gilt) und der Messung, was das Journal beim Tippen kostet.
2. Engine: Journal schreiben, lesen und anwenden als reines Modul in `ed-core` (ohne Tauri; Dateizugriffe so
   gekapselt, dass der WebAssembly-Build nicht bricht). Die Sonderfälle des Verlaufs (`breaks`, `group`,
   Neuaufbau des Ropes bei sehr vielen Änderungen) abdecken oder auf das Vollbild ausweichen.
3. App: Commands (`async`, `spawn_blocking`), der Ablauf beim Start im `DocumentsStore`, Einstellung in
   `settings.rs` und `settings.models.ts`, Texte in sechs Sprachen, Fehlercodes.
4. Zusammenspiel prüfen: neu laden von der Platte, „Mit Kodierung neu öffnen“, „Speichern unter“ (neuer Pfad),
   Kodierung oder Zeilenenden ändern, Wiedergabe, Änderungen über MCP, Schreibschutz, viele offene Dokumente,
   voller Datenträger (das Sichern scheitert leise, die Statuszeile sagt es; die Arbeit geht weiter).
5. Datenschutz: Die Sicherungen enthalten Text des Nutzers – nie ins Log, nie über IPC, nirgendwohin außer in
   diesen Ordner. README („No telemetry …“) und Doku sagen, wo sie liegen und wie man sie abschaltet.
6. Messen: 100 Tastenanschläge in der Mitte einer 1-GB-Datei mit und ohne Sicherung (`measure_013`), Größe des
   Journals nach einer Stunde Tippen (hochgerechnet), Dauer eines Vollbilds.

## Tests

- Rust: Journal-Rundlauf mit den Zufallsfolgen aus 035 (anwenden ergibt den Text vor dem „Absturz“);
  abgeschnittene und beschädigte Journale; Basisdatei geändert; Obergrenze; Rechte der Dateien; Löschen nach
  Speichern und Schließen.
- Frontend: Start mit Angebot und allen drei Antworten; Einstellung aus; mehrere Dokumente.
- Ende-zu-Ende: echte App, Datei öffnen, tippen, Prozess hart beenden (`kill -9`), neu starten,
  wiederherstellen, Text vergleichen. Dasselbe mit einem unbenannten Dokument und mit einer 1-GB-Datei.

## Akzeptanzkriterien

- Nach `kill -9` mitten im Tippen fehlt nach dem Wiederherstellen höchstens, was in den letzten 5 s getippt
  wurde.
- Wiederherstellen schreibt nichts in die Datei des Nutzers; erst „Speichern“ tut das.
- Nach sauberem Beenden und nach dem Speichern liegt nichts mehr im Sicherungsordner.
- Tippen in einer 1-GB-Datei ist mit eingeschalteter Sicherung nicht messbar langsamer.
- Mit ausgeschalteter Einstellung schreibt die App keine Sicherungen.
