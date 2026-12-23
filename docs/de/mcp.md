[English](../mcp.md) · **Deutsch** · [Français](../fr/mcp.md) · [Español](../es/mcp.md) · [Polski](../pl/mcp.md) · [Русский](../ru/mcp.md)

# KI-Steuerung (MCP)

editlicious lässt sich über das [Model Context Protocol](https://modelcontextprotocol.io) von einem KI-Assistenten wie
Claude Code steuern (Prompt 016). Die KI nutzt dieselben Engine-Befehle wie die Tastatur – sie öffnet Dateien, liest
Abschnitte daraus, tippt (auch wie ein Mensch, für Bildschirmvideos), führt Aktionen aus und nimmt auf.

## Einschalten

1. Einstellungen → **KI-Steuerung** → *Eine KI darf den Editor steuern (MCP)*. Sie ist standardmäßig aus.
2. Die dort angezeigte Zeile in ein Terminal kopieren, z. B.

   ```bash
   claude mcp add editlicious -- "/Applications/editlicious.app/Contents/MacOS/editlicious-mcp"
   ```

Die Statusleiste zeigt **KI**, solange ein Assistent verbunden ist (Klick darauf trennt ihn, oder *KI-Steuerung trennen*
ausführen). Während die KI tippt, zeigt die Statusleiste **KI tippt ▶ 37 %** und Esc bricht ab. Alles, was die KI in
einem Aufruf ändert, ist ein Rückgängig-Schritt.

## Sicherheit

- `editlicious-mcp` ist ein kleines Programm neben der App. Es spricht MCP über stdio und leitet die Aufrufe über
  **127.0.0.1** an die laufende App weiter – mit einem zufälligen Schlüssel, der sich bei jedem Start ändert; Port und
  Schlüssel stehen in `mcp.json` im Konfigurationsordner und sind nur für deinen Benutzer lesbar.
- Ist die Einstellung aus, gibt es weder einen Port noch diese Datei.
- Keine Shell, kein Dateizugriff über das hinaus, was der Editor selbst tut: `open_document` öffnet wie der
  Öffnen-Dialog, `save_document` speichert offene Dokumente (oder an einen expliziten Pfad), Skripte können keine
  Dateien lesen.
- Lesen ist begrenzt: `read_range` höchstens 200 000 Zeichen, `find` höchstens 1 000 Treffer – eine 1-GB-Datei geht
  niemals als Ganzes über die Brücke. Dokumentinhalte werden nie protokolliert.

## Werkzeuge

Zeilen und Spalten beginnen bei 1; ohne `id` arbeitet ein Werkzeug auf dem aktiven Dokument. Dateien der letzten Sitzung, deren Tab noch nicht angesehen wurde, sind nicht geladen: `list_documents` nennt sie mit
`"loaded": false` und ohne `id` – `open_document(path)` lädt eine.

| Werkzeug | |
|---|---|
| `list_documents`, `open_document(path, encoding?, as_text?)`, `new_document`, `activate_document(id)`, `save_document(id, path?)` | Dokumente und Tabs – was nicht nach Text aussieht, wird abgelehnt (`binary_file`), außer mit `as_text` oder einer `encoding` |
| `get_state(id)` | Revision, Zeilen, Zeichenkodierung, Zeilenende, ungespeichert, `follows` (das Dokument folgt dem Dateiende und ist schreibgeschützt, bis „Dem Dateiende folgen“ wieder aus ist: `run_action(id, "view.follow")`), Auswahlen |
| `read_range(id, from_line, to_line?, max_chars?)`, `find(id, pattern, regex?, case?, word?, max_hits?)` | Lesen, begrenzt |
| `extract_lines(id, pattern, regex?, case?, word?, invert?)` | die Zeilen mit einem Treffer (`invert`: ohne) als neues, unbenanntes Dokument in einem eigenen Tab; die Quelle bleibt, wie sie ist; `lines: 0` = keine solche Zeile, kein Dokument |
| `goto(id, line, column?)`, `select(id, from, to)` | Cursor und Auswahl |
| `type_text(id, text, tempo?, cpm?, seed?, typos?, ms?, expected_revision?)` | Tippen – `tempo: human` tippt wie ein Mensch und wartet bis zum Ende |
| `replace_selection(id, text, expected_revision?)`, `run_command(id, command)` | Bearbeiten; `command` = beliebiger Engine-Befehl, z. B. `{"type":"sortLines","options":{"unique":true}}` |
| `list_actions`, `run_action(id, action)` | die Aktionen der Befehlspalette |
| `play_script(id, script, tempo?)` | ein Tippskript ([`scripts.md`](scripts.md)) |
| `start_recording(id)`, `stop_recording(id, path?)` | Aufnahmen |

`expected_revision` (aus `get_state`) schützt davor, Änderungen zu überschreiben, die du inzwischen gemacht hast: Der
Aufruf schlägt dann mit `revision_conflict` und dem aktuellen Stand fehl.
