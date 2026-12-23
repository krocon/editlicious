# Design 039: JSON und XML formatieren und verdichten

> Prompt: [039-json-xml-formatieren.md](039-json-xml-formatieren.md) (Durchsicht vom 23.12.2026, Punkt 9). Stand 23.12.2026.

## Gemessen

Eine Zeile JSON mit 100 MB (Liste gleichartiger Objekte, mit Umlauten und Emoji).

| | Engine, Release-Build (`measure_039`) | echte App, Debug-Build (`E2E_BIG_MB=100 … app-e2e.mjs 039`) |
|---|---|---|
| Formatieren | 0,71 s → 12,8 Mio. Zeilen, 272 MB | 5,3 s → 10,4 Mio. Zeilen |
| erster Frame danach | 0,2 ms | – |
| Undo (die eine Zeile, Zeichen für Zeichen) / Redo | 0,10 s / 0,11 s | geprüft: Zeilen, Zeichenzahl, „ungeändert“ |
| Verdichten zurück | 1,0 s | 3,9 s; die gespeicherte Datei ist bytegleich mit dem Original |
| Speicher | 150 MB vorher → 1 100 MB danach, Spitze 1 640 MB über alle Schritte | 801 MB am Ende |
| Undo-Schritt | 372 MB (alter Text 100 MB + neuer 272 MB, als Text) | – |

Der Speicher ist der Preis des einfachen Wegs (siehe E7): rund das Vierfache des Ergebnisses, solange der Schritt
im Verlauf liegt. Die Dauer wächst linear; die Grenze (E6) hält den Bedarf unter etwa 2 GB.

## Entscheidungen

- **E1 Zwei Aktionen:** `edit.format` „Formatieren (JSON/XML)“ und `edit.minify` „Verdichten (JSON/XML)“, beide
  Engine-Aktionen (`Command::Reformat { minify }`) – damit ohne weiteres Zutun auch in der Web Component. Menü
  „Bearbeiten → Zeilen“, Palette. **Kürzel:** <kbd>Alt</kbd>+<kbd>Umschalt</kbd>+<kbd>F</kbd> für Formatieren (in
  allen drei Keymaps frei, von VS Code bekannt); Verdichten ohne Kürzel.
- **E2 Worauf:** jede nicht leere Auswahl für sich (überlappende zusammengefasst), ohne Auswahl das ganze Dokument.
  Ist eine Auswahl kaputt, ändert sich nirgends etwas. Eine Auswahl in einer eingerückten Zeile: Die Folgezeilen
  bekommen die Einrückung dieser Zeile davor (`Style::base`). Ein Zeilenende am Schluss des Bereichs bleibt, sonst
  kommt keines dazu.
- **E3 Was vorliegt, sagt das erste Zeichen**, das kein Leerraum ist: `<` XML, `{` oder `[` JSON; sonst die Sprache
  des Dokuments (JSON/XML). Weder noch: Hinweis `format_unknown`. So geht JSON in einer Auswahl mitten in einer
  JavaScript-Datei und XML in einer Textdatei.
- **E4 JSON über den Bytestrom** (`editor/format.rs`): ein Zustandsautomat über die Stücke des Ropes, kein Baum,
  keine Rekursion; ein Stapel nur für die offenen Klammern (Art und Stelle). Geschrieben wird nur Leerraum –
  Zeichenketten, Zahlen, Literale und Kommentare werden Byte für Byte kopiert. **Nachsichtig:** `//`- und
  `/* */`-Kommentare (ein Kommentar bleibt auf der Zeile, auf der er stand), abschließende Kommas, mehrere Werte
  hintereinander (JSON Lines: je Wert eine Zeile, auch verdichtet), Werte ohne Komma (ein Leerzeichen bleibt),
  beliebige nackte Tokens (`NaN`, `0x1F`). Einfache Anführungszeichen sind keine Zeichenketten. **Fehler** nur:
  Zeichenkette oder Blockkommentar nicht geschlossen (Stelle des Anfangs), Klammer nicht geschlossen (Stelle der
  innersten offenen), Klammer schließt die falsche Art oder ist zu viel (ihre Stelle).
  Leere Behälter bleiben `{}`/`[]`; nach `:` ein Leerzeichen.
- **E5 XML:** Markup wird erkannt (Tags mit Anführungszeichen, Kommentare, CDATA, Verarbeitungsanweisungen,
  DOCTYPE mit interner Teilmenge); umbrochen und eingerückt wird nur dort, wo zwischen zwei Markup-Stücken **nur
  Leerraum** steht. Steht Text dazwischen, bleibt alles bis zum nächsten Tag samt Leerraum, wie es ist – Elemente
  mit gemischtem Inhalt bleiben also auf ihrer Zeile. CDATA zählt als Text. `xml:space="preserve"` hält alles
  bis zum schließenden Tag. **Abweichung vom Prompt (vorsichtiger):** Leerraum, der der ganze Inhalt eines Elements
  ist (`<sep> </sep>`), bleibt – er könnte gemeint sein; verdichten entfernt ihn nicht. Tag-Namen werden nicht
  gegeneinander geprüft (kein Namensstapel): Fehler ist nur ein Markup-Stück, das nicht endet.
- **E6 Größe:** eine Grenze von 512 MB für den Text **und** für das Ergebnis (`MAX_FORMAT_BYTES`, Hinweis
  `format_too_large`) – eine Zahl für beides, damit sich alles, was formatiert wurde, auch wieder verdichten lässt.
  Tiefe: Mehr als 64 Ebenen werden wie Ebene 64 eingerückt (`MAX_INDENT_LEVELS`) – eine Million Ebenen ergäben sonst
  eine Million Zeilen mit im Mittel einer halben Million Einrückungen. Getestet mit einer Million Ebenen.
- **E7 Undo: ein Schritt über den normalen Weg** (`apply_one`, eine Änderung je Bereich). *Verworfen:* ein eigener
  Verlaufseintrag, der den alten Rope hält (wie bei den Zeilenenden). Er sparte bei 100 MB rund 370 MB, bräuchte
  aber einen dritten Weg, auf dem sich der Text ändert – mit eigenem Eintrag im Journal der Wiederherstellung (036),
  eigener Nachführung der Marker (029) und eigenem Undo/Redo. Der normale Weg hat das alles geprüft; die Messung
  (0,7 s, 1,1 GB bei 100 MB) trägt ihn. Der Schritt ist größer als das Undo-Budget von 256 MB – ein einzelner
  größerer Schritt bleibt erhalten (013), ältere Schritte fallen dann heraus.
- **E8 Cursor:** am Anfang des (ersten) Bereichs, die Auswahl ist danach aufgehoben.
- **E9 Hinweise** als Statusmeldung in sechs Sprachen: `invalid_json:Zeile:Spalte`, `invalid_xml:Zeile:Spalte`
  (1-basiert, Stelle im Dokument), `format_unknown`, `format_too_large`. Schreibschutz: der Befehl ist eine
  Bearbeitung und wird wie jede abgelehnt (`read_only`), der Text bleibt.
- **E10 Ein Byte-Order-Mark** als Zeichen am Anfang bleibt stehen; leeres Dokument und reiner Leerraum: nichts
  geschieht, kein Undo-Schritt. Ist der Text schon so, wie er würde: ebenfalls kein Schritt.

## Tests

- `core/testdata/format.cases.json`: 36 Fälle (JSON und XML) mit Eingang, formatiert, verdichtet; je Fall auch
  `verdichten(formatieren(x)) == verdichten(x)`, `formatieren(formatieren(x)) == formatieren(x)` und zurück. Jeder
  Fall läuft zusätzlich in Drei-Byte-Stücken (jeder Zustand über eine Stückgrenze). `UPDATE_FORMAT_CASES=1` schreibt
  die Erwartungen neu – das Diff ist dann zu lesen.
- Zufallstest (`random_json_and_xml_survive_format_and_minify`, 300 Fälle, im Wochenlauf 20 000): erzeugtes JSON und
  XML mit zufälligem Leerraum und Kommentaren; die beiden Eigenschaften; jede Zeichenkette, Zahl, jeder Text und
  Attributwert steht unverändert und in seiner Reihenfolge im Ergebnis; beliebiger Müll wirft nichts um.
  `formatieren(verdichten(x)) == formatieren(x)` gilt nur ohne Kommentare (ein Kommentar bleibt auf seiner Zeile,
  und Verdichten nimmt die Zeilen weg) – der Zufallstest hat das gezeigt, die Eigenschaft ist dort gestrichen.
- Sitzung: Undo/Redo, Einrückung und Zeilenende des Dokuments, mehrere Auswahlen, kaputte Eingaben mit Stelle,
  Schreibschutz, BOM. `Reformat` ist in `random_command`.
- Frontend: Hinweistexte; die Aktionen im Element. `scripts/embed-e2e.mjs`: `edit.format`/`reformat` im echten
  Custom Element in Chromium, Firefox, WebKit. `scripts/app-e2e.mjs 039` in der echten App.

## Offen / nicht gebaut

- Kein Fortschritt und kein Abbruch: Der Befehl läuft als ein Engine-Befehl (0,7 s je 100 MB im Release-Build);
  bei mehreren hundert MB sieht man so lange nichts.
- XML: keine Prüfung, ob Tags zueinander passen; HTML ist nicht gemeint (dort stimmen die Regeln für Leerraum
  nicht).
- Die Web Component bekommt die Engine erst mit dem nächsten Bau des Pakets (auf npm veröffentlichen bleibt Marc
  vorbehalten).
