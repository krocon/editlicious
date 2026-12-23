# Design 036: Wiederherstellung nach einem Absturz

> Prompt: [036-wiederherstellung.md](036-wiederherstellung.md) (Durchsicht vom 23.12.2026, Punkt 5).
> Stand 23.12.2026.

## Entscheidungen

- **E1 Was gesichert wird: ein Journal je geändertem Dokument.** Der Text ändert sich in der Engine an genau zwei
  Stellen – `Document::apply_raw` (sortierte, nicht überlappende Änderungen in Zeichen-Offsets) und
  `rewrite_breaks` (alle Zeilenenden neu). Beide schreiben, wenn die Sicherung an ist, einen Eintrag
  (`journal::Record`): `Changes`, `AllBreaks(le)`, `BreakKinds(Arten, Zeilenende, gemischt)`. Undo, Redo und
  Gruppen (Wiedergabe) sind dort gewöhnliche Änderungen – die Sonderfälle des Verlaufs brauchen keine eigene
  Behandlung. Der Text einer Generation ist ihre Basis plus die Einträge in Reihenfolge:
  - Basis **Datei**: die Datei des Nutzers, wie sie geladen wurde – erkannt an Größe, Änderungszeit und einer
    Prüfsumme über Ausschnitte (Anfang und Ende je 64 KiB, dazwischen 16 Blöcke von 4 KiB: rund 200 KiB gelesen,
    egal wie groß die Datei ist); beim Wiederherstellen in derselben Kodierung neu gelesen. Eine 1-GB-Datei wird
    nie kopiert.
  - Basis **Vollbild**: der Text selbst steht im Journal.
  - Basis **leer**: ein neues Dokument.
- **E2 Kleine und große Dokumente.** Bis 1 MiB Text wird bei jedem Sichern ein Vollbild geschrieben (keine
  Abhängigkeit von der Datei – ändert sie sich, bleibt der Text trotzdem erhalten). Darüber: Journal auf der
  Datei. Unbenannte Dokumente über 1 MiB: Journal ab „leer“.
- **E3 Große Änderungen.** Zwischen zwei Sicherungen hält das Dokument höchstens 32 MiB Einträge (`PENDING_CAP`);
  darüber verwirft es sie und meldet „Überlauf“ – ein „Alle ersetzen“ in 1 GB kostet dann nur einen Zähler.
  Ein Journal wächst höchstens auf 64 MiB (`JOURNAL_CAP`). In beiden Fällen beginnt eine neue Generation mit
  einem Vollbild, geschrieben im Hintergrund aus einem Klon des Ropes (teilt sich den Text, kostet nichts).
  Scheitert das Schreiben (Platz, Rechte), setzt der Schutz für dieses Dokument aus: die Statuszeile sagt es
  einmal, nach 30 s der nächste Versuch, bei Erfolg „wird wieder gesichert“.
- **E4 Wann geschrieben wird:** alle 2 s (`recovery::INTERVAL`, ein Hintergrund-Thread) und wenn das Fenster den
  Fokus verliert. Ein Dokument wird nur gesperrt, um die Einträge abzuholen (und für ein Vollbild den Rope zu
  klonen); geschrieben wird nach der Sperre, mit `sync_data`. Verlust höchstens 2 s plus Schreibzeit.
- **E5 Wo:** `recovery/` im Datenordner der App (`app_data_dir`), Ordner 0700, Dateien 0600. Dateinamen
  `<Instanz>~<Dokument>~<Generation>.edj` – nichts vom Pfad des Nutzers.
- **E6 Wann gelöscht wird:** sofort nach dem Speichern und nach dem Schließen (auch „Nicht speichern“); beim
  nächsten Takt, wenn das Dokument per Undo wieder auf dem gespeicherten Stand ist oder ohne Befehl verschwand;
  beim sauberen Beenden alles samt Marke (`quit_app` und `RunEvent::Exit`).
- **E7 Absturz erkennen: eine Sperrdatei statt Prozess-ID.** Jede laufende Instanz hält `<Instanz>.lock` gesperrt
  (`File::try_lock`); das Betriebssystem gibt die Sperre frei, wenn der Prozess endet – wie auch immer.
  Journale, deren Instanz keine Sperre hält, sind verwaist und werden angeboten. *Verworfen:* „lebt die
  Prozess-ID noch?“ – eine wiederverwendete ID ließe eine Sicherung stillschweigend unangeboten. Der Name der
  Instanz enthält Prozess-ID und Startzeit (wie im Prompt), entscheidend ist die Sperre. Debug- und Release-Build
  und die Testinstanzen stören einander nicht.
- **E8 Das Angebot beim Start** (`DocumentsStore.recover`, vor Kommandozeile und Sitzung – eine wiederhergestellte
  Datei wird aus der Sitzung nicht noch einmal geöffnet): je Dokument eine Frage mit „Später“ (bleibt liegen),
  „Verwerfen“, „Wiederherstellen“. Vier Zustände:
  - `ready`: kommt zurück, wie es war – offen, geändert, nichts auf die Platte geschrieben;
  - `detached`: die Datei hat sich geändert, ein Vollbild ist da → der Text kommt als neues, unbenanntes Dokument;
  - `baseChanged`: die Datei hat sich geändert, das Journal baut auf ihr auf → nicht anwendbar, nur „Verwerfen“
    oder „Später“;
  - `damaged`: nicht lesbar.
  Ein am Ende beschädigtes Journal gilt bis zum letzten ganzen Eintrag; die Statuszeile sagt, dass die letzten
  Änderungen fehlen. Das wiederhergestellte Dokument übernimmt sein Journal (umbenannt auf die neue Instanz) –
  ein zweiter Absturz gleich danach verliert nichts, und eine große Datei wird auch jetzt nicht kopiert.
  Mit ausgeschalteter Einstellung wird nichts geschrieben; was ein früherer Absturz hinterließ, wird trotzdem
  angeboten.
- **E9 Der Undo-Verlauf** wird nicht wiederhergestellt: das Dokument ist geändert, ohne Schritte zurück.
- **E10 Ein Schalter:** `Settings.crashRecovery` (Standard an), in den Einstellungen unter „Sitzung
  wiederherstellen“ mit einem erklärenden Satz. Kein weiteres sichtbares Element.
- **E11 Kein Ersatz fürs Speichern:** beim normalen Beenden wird weiter gefragt. „Beenden ohne Fragen, beim
  nächsten Start ist alles wieder da“ steht als Folge-Idee in `prompts/README.md`.
- **E12 Fassade:** die Befehle hängen an `WorkspaceApi` (Sitzung, Fenster, Beenden – und jetzt die
  Wiederherstellung), nicht an einer neuen Fassade: jeder Test hat das Fake schon.
- **E13 Wer ein Dokument anlegt, meldet es an** (`Recovery::watch`: `open_document`, `new_document`,
  `reload_document`, und über `mcp::Ui::created` die Werkzeuge der KI). Sonst sähe der Takt ein Dokument erst,
  wenn es schon geändert ist, und müsste ein Vollbild schreiben – die Probe in der echten App hat genau das
  gezeigt (306 MB Journal für die über MCP geöffnete Datei), bevor `created` dazukam.

## Dateiformat (`core/src/document/journal.rs`, Version 1)

Rahmen: `[Länge u32 LE][FNV-1a 64 der Nutzlast, LE][Nutzlast]`, die Nutzlast beginnt mit einem Kennbyte.

| Kennung | Inhalt |
|---|---|
| `H` | Kopf, JSON: Version, Basis (`empty`/`file`/`snapshot`), Pfad, Identität der Datei, Kodierung, BOM, Zeilenende, Zeit |
| `T` | ein Stück Vollbild-Text (UTF-8, rund 1 MiB) |
| `E` | Ende des Vollbilds, JSON: Bytes und Prüfsumme über den ganzen Text |
| `R` | ein Eintrag, JSON: `{"c":[[von,bis,"Text"],…]}`, `{"b":"lf"}`, `{"k":[[0,1,…],"lf",false]}` |

Kopf und Vollbild werden unter einem Temp-Namen geschrieben und umbenannt – ein Journal, das es gibt, ist bis
dorthin vollständig. Einträge werden angehängt. Ein abgeschnittener oder beschädigter Rahmen beendet das Journal:
alles davor gilt, ein Eintrag, der nicht zum Text passt, ebenso. Ein unvollständiges Vollbild ist kein Journal
(`recovery_damaged`).

## Zusammenspiel (geprüft)

| Fall | Ergebnis |
|---|---|
| Neu laden von der Platte, „Mit Kodierung neu öffnen“ | neuer Text, `watch` beginnt von vorn |
| Speichern, „Speichern unter“, Kodierung umwandeln | Journal sofort weg; das nächste baut auf der gespeicherten Datei |
| Zeilenenden umwandeln und zurück | eigene Einträge, auch die Einstellung des Dokuments (Test) |
| Wiedergabe (Gruppe), Undo der Gruppe | gewöhnliche Änderungen (Test) |
| Änderungen über MCP | dieselben Wege der Engine (Probe in der echten App) |
| Schreibschutz | keine Änderungen, kein Journal |
| Viele Dokumente | eine Datei je geändertem Dokument (Test mit 31) |
| Voller Datenträger / Ordner nicht schreibbar | einmal gemeldet, Arbeit geht weiter, später wieder gesichert (Test) |
| Datei auf der Platte geändert, ehe das Journal beginnt | Vollbild statt Journal auf der Datei |

## Messung (Release, M-Mac, APFS, 23.12.2026)

- 100 Tastenanschläge in der Mitte einer 1-GB-Datei, ohne Hervorhebung: 26–27 ms ohne, 29–32 ms mit Journal –
  **einschließlich** Schreiben und `sync` des Journals, das in der App im Hintergrund-Takt liegt. Beim Tippen
  selbst bleibt ein Eintrag je Taste im Speicher.
- Journal: 4 600 Bytes je 100 Tasten, hochgerechnet rund 0,8 MB für eine Stunde Tippen mit 5 Tasten je Sekunde.
- Vollbild von 1 GB: 2,3 s (im Hintergrund, aus einem Klon).
- Echte App (Debug-Build): Journale für drei Dokumente 0,6–1,2 s nach dem Tippen auf der Platte.

## Tests

- `ed-core` `document/journal_tests.rs`: Rundläufe (Datei, neues Dokument, Vollbild, 5-MB-Vollbild in Stücken),
  Zeilenenden, Gruppe; an **jeder** Stelle abgeschnittenes Journal; beschädigter Eintrag; Einträge, die nicht zum
  Text passen; geänderte und gelöschte Basisdatei; Stichproben-Prüfsumme; Überlauf; Rechte.
  `random_journals_give_the_text_back`: die Zufallsbefehle aus 035 mit gelegentlichem Sichern – das Journal ergibt
  den Text der letzten Sicherung (40 Fälle im normalen Lauf, 500 wöchentlich; 3 000 einmal lokal grün).
- App `recovery.rs`: Absturz und Angebot, zweiter Absturz nach dem Wiederherstellen, nichts bleibt nach
  Speichern/Schließen/Undo/Beenden, große Datei nicht kopiert, kleine Datei geändert → unbenannt, zu große
  Änderung → Vollbild, Einstellung aus, Ordner nicht schreibbar, Rechte und Namen, nur verwaiste Journale
  erreichbar.
- Frontend `documents.store.spec.ts`: Angebot mit allen drei Antworten, alle vier Zustände, beschädigtes Ende,
  Fehler beim Wiederherstellen, Einstellung, Fokusverlust, Statusmeldungen.
- Ende-zu-Ende `scripts/app-e2e.mjs 036` in der echten App: Datei, unbenanntes Dokument und große Datei
  (300 MB, mit `E2E_BIG_MB=1000` 1 GB) bearbeiten, `kill -9`, neu starten, wiederherstellen, Text vergleichen;
  Dateien des Nutzers unberührt; Speichern und sauberes Beenden hinterlassen nichts; Einstellung aus → nichts
  geschrieben. Das Angebot beantwortet dabei `EDITLICIOUS_E2E_RECOVERY=restore` (nur Debug-Builds); den Dialog
  selbst decken die Frontend-Tests ab.

## Akzeptanz

| Kriterium | Beleg |
|---|---|
| Nach `kill -9` fehlen höchstens die letzten 5 s | Probe: was vor dem Sichern getippt war, kommt zurück; das Wort unmittelbar vor dem Abbruch fehlte in den Läufen (jünger als der Takt von 2 s) |
| Wiederherstellen schreibt nichts in die Datei | Tests und Probe vergleichen die Datei |
| Nach Speichern und sauberem Beenden liegt nichts im Ordner | Tests; Probe: Ordner leer |
| Tippen in 1 GB nicht messbar langsamer | Messung oben |
| Einstellung aus → keine Sicherungen | Test und Probe |

## Offen / für Marc

- Nicht geprüft: Windows und Linux in der echten App (dort laufen die Rust-Tests in der CI; `File::try_lock`
  ist auf allen dreien die Dateisperre des Systems). Netzlaufwerke als Datenordner.
- Der Dialog beim Start fragt je Dokument einzeln; bei sehr vielen verwaisten Dokumenten wäre eine Liste
  angenehmer – nicht gebaut („wenig Ablenkung“, und der Fall ist selten).
