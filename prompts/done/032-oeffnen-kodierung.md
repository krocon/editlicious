# Prompt 032: Öffnen – UTF-16 ohne BOM, NUL-Bytes, Kodierung richtig raten

> **Slug:** `oeffnen-kodierung` · **Herkunft:** Durchsicht vom 23.12.2026, Punkte 3 und 4 · **Braucht:** 002, 004,
> 010 · **Umfang:** S–M
> Lies zuerst [000-arbeitsweise.md](../000-arbeitsweise.md).

## Ziel

Was Text ist, geht auf – und zwar lesbar. Heute scheitern zwei alltägliche Fälle ganz, ein dritter wird falsch
dargestellt:

1. UTF-16 ohne BOM wird als Binärdatei abgelehnt.
2. Ein Log mit ein paar NUL-Bytes (bleiben nach einem Absturz oder Stromausfall oft stehen) wird als Binärdatei
   abgelehnt.
3. Die Kodierung einer Datei, die kein UTF-8 ist, wird nur aus ihrem ersten MiB geraten.

## Befund

Am 23.12.2026 mit einem Prüfprogramm gegen `ed-core` nachgestellt (`load::load_file`):

- `src-tauri/core/src/document/load.rs`: Ohne BOM genügt ein NUL-Byte im ersten Block (`CHUNK`, 4 MiB) für
  `binary_file` („NUL byte found“).
  - `"Hello Wörld\r\nZeile 2\r\n"` als UTF-16LE ohne BOM → `binary_file`; dieselben Bytes mit BOM → UTF-16LE,
    in Ordnung.
  - 2 000 Zeilen Log mit 16 NUL-Bytes in der Mitte → `binary_file`.
- Die Oberfläche zeigt nur „Das ist keine Textdatei.“ (`DocumentsStore.load`). Einen Ausweg gibt es nicht:
  „Kodierung …“ (`file.encoding` → `reload_document`) braucht ein offenes Dokument. Das Werkzeug zum Öffnen in
  `src-tauri/src/mcp.rs` ruft ebenfalls `load_file` – die KI bekommt denselben Fehler.
- `guess_encoding` sieht nur die ersten `SNIFF_BYTES` (1 MiB) des Kopfblocks. Eine Windows-1251-Datei mit 1,5 MiB
  ASCII am Anfang und kyrillischem Text danach wird als `windows-1252` gelesen: „Îøèáêà: ôàéë íå íàéäåí“ statt
  „Ошибка: файл не найден“. Steht der kyrillische Text am Anfang, stimmt `windows-1251`. Verloren geht dabei
  nichts (in Windows-1252 hat jedes Byte ein Zeichen), aber der Text ist unlesbar, bis man „Kodierung …“ bemüht.
- Aus dem Code gelesen, nicht getestet: Die von Hand gewählte Kodierung („Mit Kodierung neu öffnen“) steht nicht
  in `session.json` (`SessionEntry`: Pfad, Cursor, Scrollstand, Marker) – nach dem Neustart rät die App wieder.

## Teil A – UTF-16 ohne BOM erkennen

1. Rote Tests: UTF-16LE und UTF-16BE ohne BOM, ASCII-lastig und CJK-lastig, CRLF und LF, sehr kurze Datei,
   ungerade Dateilänge, die 4-MiB-Grenze mitten in einem Zeichen.
2. Erkennung im Kopfblock, bevor „binär“ entschieden wird: das Muster der NUL-Bytes auf geraden und ungeraden
   Positionen (bei ASCII-lastigem Text ist jedes zweite Byte 0), dazu Zeilenenden und Leerzeichen als Zwei-Byte-
   Folgen. Vorsichtig bleiben – lieber fragen (Teil B) als falsch raten. Schwellen im Design festlegen und mit
   Gegenbeispielen belegen (Binärdateien mit vielen Nullen, UTF-32).
3. Geladen wird mit `bom = false`, gespeichert wieder ohne BOM (Regel „bleibt wie geladen“). Test: Bytes nach
   Laden und Speichern identisch.

## Teil B – Dateien mit NUL-Bytes

1. Im Design entscheiden, wann gefragt wird. Empfehlung: Vereinzelte NUL-Bytes in sonst gültigem Text → öffnen,
   Hinweis in der Statuszeile. Sieht der Kopfblock nicht nach Text aus → Rückfrage „‹Name› sieht nicht nach Text
   aus. Trotzdem öffnen?“ mit „Abbrechen“, „Mit Kodierung öffnen …“ (Auswahl wie bei `file.encoding`) und „Als
   Text öffnen“.
2. `open_document` bekommt, was dafür nötig ist (z. B. `encoding?` und `force?`); `load_file_as` liest schon ohne
   Binärprüfung. Vertrag auf beiden Seiten, Fake, Tests.
3. Ein NUL bleibt ein NUL: Rope, Anzeige (`control_picture` zeigt ␀), Suchen, Kopieren, Speichern – Bytes nach
   Laden und Speichern identisch. Prüfen, was die Zwischenablage je Betriebssystem mit NUL macht; notfalls eine
   dokumentierte Grenze.
4. Gefragt wird überall, wo geöffnet wird: Dialog, Drag & Drop, Kommandozeile und „Öffnen mit“, „Pfad öffnen …“,
   zuletzt benutzte Dateien. Mehrere Dateien auf einmal: eine Rückfrage je Datei, die übrigen öffnen trotzdem.
   MCP: das Werkzeug bekommt dieselben Angaben, sein Fehlertext nennt sie.
5. Echte Binärdateien (2-GB-Video): „Als Text öffnen“ macht nichts kaputt. Speichern ohne Änderung lässt die
   Bytes, wie sie sind; bei Dekodierfehlern greift die vorhandene Rückfrage vor verlustbehaftetem Speichern
   (Design 013, Review #1). Mit Tests belegen.

## Teil C – dort raten, wo die Datei kein UTF-8 mehr ist

1. Rote Tests: der Fall aus dem Befund → `windows-1251`. Dazu Shift_JIS, GBK und Windows-1250 mit spätem erstem
   Nicht-ASCII-Byte; die erste Abweichung jenseits von 4 MiB; ein ignored-Test mit der Abweichung jenseits von
   1 GB (Generator).
2. Die strenge UTF-8-Prüfung kennt die Stelle, an der sie scheitert. Von dort schnüffeln (ab dem Zeilenanfang
   davor, damit kein Mehrbyte-Zeichen angeschnitten wird) statt am Dateianfang, und so viel lesen, dass
   `chardetng` genug Nicht-ASCII sieht. Grenze festlegen – die Kosten dürfen nicht mit der Dateigröße wachsen.
3. Randfall, im Design entscheiden und testen: „fast UTF-8“ – gültige Mehrbyte-Zeichen überwiegen klar, einzelne
   Bytes sind kaputt (typisch für Logs). Heute wird die ganze Datei in einer geratenen Altkodierung gezeigt, alle
   Umlaute sind falsch. Empfehlung: als UTF-8 mit Ersatzzeichen lesen; die Rückfrage vor dem Speichern schützt
   die Bytes.

## Teil D – die gewählte Kodierung merken

1. `session.json` merkt je offener Datei, was der Nutzer entschieden hat (Kodierung, „als Text öffnen“). Beim
   Wiederherstellen wird damit geöffnet, ohne erneut zu fragen. Nachsichtig laden: unbekannte Kodierung → raten
   wie bisher.
2. Für „zuletzt benutzt“ im Design entscheiden (die Liste hält heute nur Pfade).

## Regeln und Randfälle

- Die Erkennung arbeitet auf dem Kopfblock oder einem begrenzten Fenster. Laden bleibt abbrechbar, der
  Fortschritt wie bisher; nichts liegt doppelt im Speicher.
- Speichern ist heilig: für jede neu lesbare Art Datei ein Test „laden → speichern → Bytes identisch“ (UTF-16
  ohne BOM in beiden Byte-Reihenfolgen, NUL-Bytes, gemischte Zeilenenden).
- Texte in allen sechs Sprachen (`catalogs.spec.ts`); neue Fehlercodes in `error.rs`, `fs-error.ts` und
  `describeFsError()`.
- Web Component: bekommt Text, keine Dateien. Nur prüfen, dass `setValue()`/`loadText()` mit NUL im Text
  zurechtkommen.

## Tests

- Rust: die Fälle aus A–C, Rundlauf der Bytes, Sitzung mit gemerkter Kodierung (nachsichtig geladen).
- Frontend: Rückfrage mit allen drei Antworten, mehrere Dateien, Sitzung wiederherstellen ohne Rückfrage.
- Ende-zu-Ende: UTF-16-Datei ohne BOM öffnen, tippen, speichern, Bytes vergleichen; Log mit NUL-Bytes öffnen.

## Akzeptanzkriterien

- UTF-16 ohne BOM öffnet ohne Rückfrage, zeigt „UTF-16LE“ bzw. „UTF-16BE“ in der Statusleiste und wird ohne BOM
  gespeichert.
- Ein Log mit NUL-Bytes öffnet; die NUL-Bytes sind sichtbar und überleben das Speichern.
- Eine Windows-1251-Datei mit ASCII-Anfang ist lesbar, ohne dass man die Kodierung wählen muss.
- Nichts, was heute aufgeht, verhält sich anders (alle Tests aus 002 und 010 grün).
