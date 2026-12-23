# Prompt 038: Wachsende Dateien – Ende nachladen, folgen, Zeilen herausziehen

> **Slug:** `wachsende-dateien` · **Herkunft:** Durchsicht vom 23.12.2026, Punkt 8; Folge-Idee „Log-Modus“
> (legacy §8) · **Braucht:** 004, 006, 010, 025 (Schreibschutz), 037 · **Umfang:** M–L
> Lies zuerst [000-arbeitsweise.md](../000-arbeitsweise.md).

## Ziel

Ein Log, in das noch geschrieben wird, lässt sich mitlesen: Neues erscheint, ohne dass die ganze Datei neu
gelesen wird, auf Wunsch laufend. Und die Zeilen, auf die es ankommt, lassen sich in ein eigenes Dokument ziehen.
Das ist der günstige Kern des „Log-Modus“ aus den Folge-Ideen; Filter nach Level und Datum bleiben offen.

## Befund

Aus dem Code gelesen (23.12.2026):

- Änderungen von außen prüft nur `DocumentsStore.checkDisk()`, aufgerufen bei Fensterfokus (`app.ts`,
  `onWindowFocus`). Solange das Fenster vorn bleibt, merkt die App nichts.
- `reload_document` (`src-tauri/src/commands.rs`) liest die ganze Datei neu (`load::load_file`), ohne Fortschritt
  und ohne Abbruch; bis das neue Dokument das alte ersetzt, liegen beide im Speicher. Bei einem 1-GB-Log, an das
  drei Zeilen angehängt wurden, heißt das nach den Messwerten aus `docs/architecture.md` 1,6 s und kurzzeitig
  2 GB – bei jedem Wechsel zurück ins Fenster.
- `Document::disk_state` vergleicht Größe und Änderungszeit; das Dokument kennt `file_size` und `disk_mtime`.
- Schreibschutz gibt es seit 025 (`setReadOnly`, `Frame.read_only`); die Statusleiste zeigt ihn nicht.

## Teil A – nur das Ende nachladen

1. Rote Tests: Datei laden, anhängen, neu laden → der Text ist der alte plus das neue Ende, und gelesen wurde
   nur das Ende (zählen, was von der Platte kommt).
2. Angehängt wird nur, wenn alles stimmt: Das Dokument ist unverändert, die Datei ist größer, und der alte Inhalt
   steht noch da – geprüft an begrenzten Ausschnitten (z. B. vor dem alten Ende), nicht an der ganzen Datei.
   Sonst wie heute: ganz neu laden bzw. fragen. Im Design: wie sicher die Prüfung ist und was eine rotierte Datei
   ergibt.
3. Dekodieren ab dem alten Ende in der Kodierung des Dokuments. Randfälle mit Tests: das alte Ende mitten in
   einem Mehrbyte-Zeichen, zwischen CR und LF, bei UTF-16 mit ungerader Länge; Kodierungen mit Zustand → ganz
   neu laden. Zeilenende-Statistik und „gemischt“ stimmen danach.
4. Das Angehängte ist kein Undo-Schritt und macht das Dokument nicht „geändert“; Revision, `file_size` und
   `disk_mtime` ziehen nach; die Syntax-Hervorhebung macht weiter, wo sie war.
5. Das vollständige Neuladen bekommt Fortschritt und Abbruch wie das Öffnen.

## Teil B – Folgen

1. Aktion `view.follow` („Dem Dateiende folgen“) in Palette und Menü „Ansicht“, je Dokument. Kein neues
   sichtbares Element außer einem Wort in der Statusleiste.
2. Während des Folgens ist das Dokument schreibgeschützt (`setReadOnly`) – ein Log, dem man folgt, bearbeitet
   man nicht. Die Aktion noch einmal beendet beides.
3. Die Datei wird regelmäßig geprüft (etwa jede Sekunde, nur für Dokumente, denen gefolgt wird). Ohne neue
   Abhängigkeit, wenn es geht (Größe und Änderungszeit abfragen genügt); im Design: wo die Uhr läuft (Rust oder
   Oberfläche) und was das im Leerlauf kostet.
4. Wächst die Datei, greift Teil A. Die Ansicht bleibt am Ende, wenn sie am Ende war; hat der Nutzer
   hochgescrollt, bleibt sie stehen, bis er wieder ans Ende geht.
5. Datei gekürzt oder ersetzt (Rotation): ganz neu laden, weiter folgen. Datei weg: Meldung, das Folgen ruht,
   bis sie wieder da ist.
6. Die Live-Region sagt nicht jede neue Zeile an.
7. Noch nicht geladene Tabs (037) folgen nicht. Ob „folgen“ in `session.json` steht, entscheidet das Design
   (Empfehlung: nein).

## Teil C – Zeilen mit Treffern in ein neues Dokument

1. Aktionen „Zeilen mit Treffern in ein neues Dokument“ und „Zeilen ohne Treffer in ein neues Dokument“ in
   Palette und Menü „Suchen“. Sie nehmen die aktuelle Suche der Suchleiste mit ihren Optionen (Regex, Groß/klein,
   ganzes Wort). Keine neuen Knöpfe in der Suchleiste.
2. Engine: auf einem Schnappschuss, in Zeilenblöcken wie die Suche (`search.rs`), mit Fortschritt und Abbruch
   über einen Channel. Das Ergebnis ist ein neues, unbenanntes Dokument mit Kodierung, Zeilenende und Sprache
   der Quelle; jede Zeile höchstens einmal.
3. Der neue Tab erscheint wie ein über MCP geöffnetes Dokument (`DocumentsStore.adopt`). Nichts vom Text geht
   über IPC.
4. Web Component: ein Dokument je Element – die Aktionen gibt es dort nicht (`runAction` → `false`); im README
   festhalten.

## Regeln und Randfälle

- Nichts hier wächst mit der Dateigröße außer dem Ergebnis von Teil C. Messen: 1 GB plus 1 KB nachladen;
  folgen, während ein Skript 1 MB/s anhängt (Prozessor, Speicher über 10 Minuten).
- Ein geändertes Dokument wird nie ungefragt überschrieben – die Rückfrage aus 004 bleibt.
- Texte in sechs Sprachen; Aktionen in Katalog, Menü und allen Keymaps (die Tests verlangen es).
- `prompts/README.md`: die Folge-Idee „Log-Modus“ auf das kürzen, was offen bleibt.

## Tests

- Rust: Teil A mit allen Randfällen; Teil C gegen eine einfache Zeilenschleife, Abbruch, leeres Ergebnis.
- Frontend: Folgen an und aus, Statusleiste, Ansicht am Ende oder nicht, Rotation; die beiden Aktionen aus C.
- Ende-zu-Ende: ein Skript hängt Zeilen an, die App folgt; 10 Mio. Zeilen, „ERROR“ in ein neues Dokument.

## Akzeptanzkriterien

- An ein 1-GB-Log werden drei Zeilen angehängt: Nach dem Wechsel ins Fenster sind sie da, ohne spürbare Pause
  und ohne doppelten Speicher.
- Beim Folgen erscheinen neue Zeilen innerhalb von rund einer Sekunde; hochscrollen hält die Ansicht an.
- Zeilen mit Treffern aus 10 Mio. Zeilen: mit Fortschritt, abbrechbar, die Oberfläche bleibt bedienbar.
