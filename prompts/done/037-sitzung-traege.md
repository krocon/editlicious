# Prompt 037: Sitzung wiederherstellen, ohne alles zu laden

> **Slug:** `sitzung-traege` · **Herkunft:** Durchsicht vom 23.12.2026, Punkt 7 · **Braucht:** 004, 036 ·
> **Umfang:** M
> Lies zuerst [000-arbeitsweise.md](../000-arbeitsweise.md).

## Ziel

Der Start hängt nicht mehr von Zahl und Größe der Dateien der letzten Sitzung ab: Die Tabs sind sofort da,
geladen wird die aktive Datei – jede andere erst, wenn man zu ihr wechselt.

## Befund

- `DocumentsStore.start()` (`src/app/features/documents/documents.store.ts`) lädt alle Dateien der Sitzung
  nacheinander und jede vollständig: `for (const f of session.files) { const doc = await this.load(f.path,
  false); … }` – bis zu 100 (`MAX_FILES`).
- Mit den Messwerten aus `docs/architecture.md` (1 GB: 1,6 s öffnen, 0,95 GB Speicher) heißen drei 1-GB-Logs in
  der Sitzung rund 5 s bis zur ersten Eingabe und 3 GB belegter Speicher – auch wenn man zwei davon nie ansieht.
  Das ist gerechnet, nicht gemessen: **zuerst messen.**

## Aufgaben

1. Vorher messen: Start mit 3 × 300 MB und 3 × 1 GB in der Sitzung – Zeit bis zum ersten Frame der aktiven
   Datei, Speicher des Prozesses.
2. Roter Test im Store: Sitzung mit drei Dateien → genau ein `open` (die aktive); die anderen beim Aktivieren.
3. Dokumente „noch nicht geladen“ im `DocumentsStore`: ein Tab mit Namen, ohne Sitzung in der Engine. Der Name
   kommt vom Backend, denn Pfade sind im Frontend opak (CLAUDE.md §4): `session.json` um den Namen ergänzen oder
   ein Command, das Namen zu Pfaden liefert. Das Design legt fest, wie ein solcher Eintrag aussieht – so, dass
   der Zustand nirgends übersehen werden kann (`OpenDoc` trägt heute immer `id` und `info` der Engine).
4. Laden beim ersten Aktivieren – Klick, `file.next`/`file.prev`, `file.switch.N`, Aktivieren über MCP – mit
   Fortschritt und Abbruch wie beim Öffnen; danach Cursor, Scrollstand und Marker wie bisher (`restore`).
   Entscheiden, was geschieht, wenn man während des Ladens weiterwechselt.
5. Fehlt die Datei oder scheitert das Laden: Meldung, der Tab verschwindet – wie heute, nur erst beim Aktivieren.
   Im Design erwägen: beim Start billig prüfen, ob die Dateien noch da sind (ein Command für alle Pfade, nur
   `stat`).
6. Alles, was über alle Dokumente läuft, kennt den neuen Zustand: `persist()` (der Eintrag bleibt unverändert in
   `session.json`), `checkDisk()`, `saveAll()`, `closeAll()` und `quit()` (nichts zu fragen), Tab schließen ohne
   zu laden, Tabs verschieben, „zuletzt benutzt“, Fenstertitel, das Menü mit den offenen Dateien.
7. MCP (016): Was sieht die KI? Entscheiden und `docs/mcp.md` anpassen. Empfehlung: Nicht geladene Dokumente
   stehen mit Kennzeichen in der Liste und werden beim ersten Zugriff geladen.
8. Wiederherstellung (036): Ein Dokument mit Sicherung wird beim Start geladen, damit das Angebot kommt – oder
   das Angebot kommt beim Aktivieren. Entscheiden.
9. Dateien von der Kommandozeile und aus „Öffnen mit“ werden wie bisher sofort geladen.
10. Nachher messen und in `docs/architecture.md` festhalten.

## Regeln und Randfälle

- Kein neuer Schalter und kein neues sichtbares Element außer dem Ladefortschritt, den es schon gibt.
- Eine Datei, die sich seit der letzten Sitzung geändert hat, wird beim Aktivieren einfach in ihrem neuen Stand
  geladen (der Cursor wird wie heute begrenzt).
- Dieselbe Datei noch einmal öffnen (Dialog, Drag & Drop), während ihr Tab noch nicht geladen ist: derselbe Tab,
  kein zweiter.
- Web Component: nicht betroffen.

## Tests

- Store (`documents.store.spec.ts`, `FakeEditorApi`): die Fälle aus den Aufgaben 2–9.
- Rust: was neu dazukommt (Namen zu Pfaden, Sitzung mit Namen – nachsichtig geladen, alte Dateien ohne Namen
  gehen weiter).
- Ende-zu-Ende: drei erzeugte Dateien in der Sitzung, Start, Wechsel, Beenden; `session.json` vorher und nachher.

## Akzeptanzkriterien

- Start mit drei 1-GB-Dateien in der Sitzung: Die aktive Datei erscheint so schnell, als wäre sie allein
  geöffnet; der Speicher entspricht einer Datei.
- Ein Tab, den man nie anklickt, kostet weder Zeit noch Speicher und steht nach dem Beenden unverändert in
  `session.json`.
- Beenden mit nicht geladenen Tabs fragt nichts.
