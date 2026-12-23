# Design 038: Wachsende Dateien – Ende nachladen, folgen, Zeilen herausziehen

> Prompt: [038-wachsende-dateien.md](038-wachsende-dateien.md) (Durchsicht vom 23.12.2026, Punkt 8). Stand 23.12.2026.

## Gemessen

Engine, Release-Build, M-Mac (`ED_MEASURE_MB=1000 cargo test -p ed-core --release -- --ignored --nocapture
measure_038`), 1 GB / 10 Mio. Zeilen:

| Schritt | Zeit | Speicher |
|---|---|---|
| Nach der unveränderten Datei sehen (ein `stat`) | < 0,05 ms | – |
| 1 KB angehängt: das neue Ende holen | 0,6 ms · 9 KB von der Platte gelesen | unverändert (948 MB) |
| zum Vergleich: die ganze Datei neu lesen (vorher bei jedem Wechsel ins Fenster) | 526 ms | kurzzeitig doppelt (2 000 MB) |
| Folgen: 60 × 1 MB anhängen, je nachsehen + Frame | je höchstens 5,8 ms | + 70 MB für 60 MB Text |
| Zeilen mit „needle“ (1 von 1000) in ein neues Dokument | 98 ms | + ~1 MB |
| Zeilen ohne (999 von 1000) in ein neues Dokument | 2,7 s | + Größe des Ergebnisses |

Echte App (Debug-Build, `E2E_BIG_LINES=10000000 node scripts/app-e2e.mjs 038`): „ERROR“-Zeilen aus 10 Mio. Zeilen in
ein neues Dokument in 0,9 s; drei angehängte Zeilen sind 1,1 s nach dem Einschalten des Folgens da (dieser Lauf war
vor dem Umzug der Uhr nach Rust; danach wiederholt mit 1 Mio. Zeilen: 0,1 s und 0,1 s). Folgen über zehn Minuten bei
1 MB/s (`node scripts/app-e2e.mjs measure-follow 10`): siehe „Folgen über zehn Minuten“ unten.

## Teil A – nur das Ende nachladen

- **A1 Ein Aufruf sieht nach und hängt an:** `Document::refresh_from_disk` (`document/tail.rs`) →
  `Tail::{Unchanged, Appended { bytes, read }, Rewritten, Missing}`; Command `refresh_document(id) → { kind, info }`.
  Unverändert kostet ein `stat`. Der Store ruft ihn beim Fensterfokus (statt `disk_state`) und von der Uhr des
  Folgens. `read` zählt, was von der Platte kam – die Tests prüfen damit, dass der alte Inhalt nicht gelesen wird.
- **A2 Angehängt wird nur, wenn alles stimmt:** Dokument unverändert (`!dirty`), Datei größer (und ≤ 4 GB), keine
  unlesbaren Bytes (`decode_errors`), Kodierung schreibt den Text bytegleich zurück (`!inexact`, 035 E9), Kodierung
  ohne Zustand zwischen Zeichen (UTF-8, UTF-16 LE/BE, die Ein-Byte-Kodierungen, Shift_JIS, EUC-JP, EUC-KR, GBK,
  gb18030, Big5) – und der alte Inhalt steht noch da. **Geprüft an zwei Ausschnitten:** die ersten 4096 Zeichen und
  die 4096 Zeichen vor dem alten Ende, jeweils aus dem Dokument neu kodiert und mit den Bytes der Datei an derselben
  Stelle verglichen (BOM eingerechnet). Alles andere ist `Rewritten`: ganz neu laden – oder fragen, wenn das
  Dokument geändert ist (die Rückfrage aus 004 bleibt).
  *Wie sicher:* Eine rotierte Datei (neu begonnen und schon wieder länger als die alte) fällt auf, sobald sich
  Anfang **oder** die Stelle vor dem alten Ende unterscheidet – bei Logs mit Zeitstempeln praktisch immer. Nicht
  bemerkt würde eine Datei, die genau in der Mitte anders ist und an beiden Stellen gleich; das wäre kein
  Anhängen-Fall eines Logs, und der Preis der sicheren Antwort wäre, die ganze Datei zu lesen – genau das, was der
  Prompt abschafft. *Verworfen:* Prüfsumme über alles (liest alles), Inode vergleichen (auf Windows und
  Netzlaufwerken nicht verlässlich; eine an Ort und Stelle neu geschriebene Datei behält ihn).
- **A3 Dekodieren ab dem alten Ende:** UTF-8 und UTF-16 von Hand mit Zurückhalten: Ein angefangenes Zeichen am
  Dateiende (halbe UTF-8-Folge, ungerade Bytezahl, einzelnes hohes Surrogat) wird **nicht** gelesen – `file_size`
  rückt nur um die verbrauchten Bytes vor, der nächste Blick holt das Zeichen ganz. So entsteht nie ein
  Ersatzzeichen aus einer Datei, die gerade geschrieben wird. Die anderen Mehrbyte-Kodierungen laufen über den
  Decoder von `encoding_rs`; ein Fehler darin → `Rewritten`. Bytes, die in der Kodierung kein Text sind, ebenso:
  Dann entscheidet das vollständige Laden, was die Datei ist. Kodierungen mit Zustand (ISO-2022-JP, UTF-16 ohne
  feste Byte-Reihenfolge gibt es nach dem Laden nicht mehr) → `Rewritten`.
  Eine geratene Ein-Byte-Kodierung (032) wird beim Anhängen beibehalten; nur das vollständige Laden rät neu.
- **A4 CR | LF über die Nahtstelle:** Endet das Dokument auf CR und beginnt das Neue mit LF, ist das **ein** CRLF –
  der Zeilenzähler startet dafür „nach einem CR“ (`LineEndingCounter::after_cr`), und die Statistik zieht das zuvor
  gezählte einzelne CR wieder ab. Die Statistik der Zeilenenden hält das Dokument jetzt fest (`break_stats`, nach
  einer Bearbeitung `None` – dann wird ohnehin nicht angehängt), „gemischt“ und das vorherrschende Zeilenende
  stimmen danach wie nach vollständigem Laden (Test gegen `load_file`).
- **A5 Keine Bearbeitung:** kein Undo-Schritt, nicht „geändert“, kein Journal-Eintrag (036: der Text ändert sich
  hier nur, wenn das Dokument unverändert ist – ein Journal gibt es dann nicht; das steht jetzt als dritter Weg
  neben `apply_raw` und `rewrite_breaks` in CLAUDE.md). Revision, `file_size`, `disk_mtime` ziehen nach;
  `changed_from` zeigt auf die alte letzte Zeile, die Hervorhebung macht dort weiter. Marker von außen (029) und
  Positionen wandern über das Änderungsprotokoll mit.
- **A6 Vollständiges Neuladen mit Fortschritt und Abbruch:** `reload_document` nimmt `loadId` und `onEvent` wie
  `open_document`; `cancel_load(loadId)` bricht ab. Der Ladebalken des Öffnens zeigt es.

## Teil B – Folgen

- **B1 Die Engine hält den Zustand – und die Uhr.** `Command::SetFollow { follow }` (nur Ansicht, nicht in
  Aufnahmen): Die Sitzung wird schreibgeschützt, der Cursor geht ans Ende, die Ansicht ans Ende; `Frame.follow`
  sagt es der Oberfläche. `Session::refresh_from_disk` hält Ansicht und Cursor am Ende, **wenn sie am Ende waren** –
  wer hochgescrollt hat, bleibt stehen, bis er wieder ans Ende geht (kein eigener Zustand „angehalten“: es zählt,
  wo die Ansicht steht). Folgen überlebt ein vollständiges Neuladen (Rotation).
  Die Uhr läuft in Rust (`src-tauri/src/follow.rs`, ein Thread, gestartet mit dem ersten Dokument, das folgt): je
  Sekunde ein Durchgang über die offenen Sitzungen (`try_lock` und ein Flag je Sitzung; eine beschäftigte kommt beim
  nächsten Durchgang dran), je folgender Datei ein `stat`. Was die Oberfläche wissen muss, kommt als Ereignis
  `file-refreshed` (`Refresh`): jedes Anhängen, und **einmal**, dass die Datei ersetzt wurde oder weg ist.
  **Erst anders gebaut und gemessen:** Die Uhr war zuerst ein `setInterval` im `DocumentsStore` (ein Zustand an
  einer Stelle, kein Ereignis nötig). Die 10-Minuten-Messung in der echten App blieb stehen: macOS drosselt die
  Timer einer WebView, deren Fenster verdeckt ist – sechs Blicke in gut zwei Minuten statt einem je Sekunde. Ein
  Log verfolgt man aber gerade dann, wenn das Fenster neben oder hinter dem liegt, in dem man arbeitet; und die
  KI-Steuerung sah so lange den alten Stand. Deshalb die Uhr in Rust: Das Dokument ist immer aktuell, gezeichnet
  wird, sobald die WebView wieder darf. *Verworfen bleibt* ein Dateisystem-Wächter (`notify` – neue Abhängigkeit,
  auf Netzlaufwerken unzuverlässig; Größe und Änderungszeit genügen).
- **B2 Aktion `view.follow`** („Dem Dateiende folgen“), global, in Palette und Menü „Ansicht“, mit Häkchen; aktiv nur
  für ein Dokument mit Datei. **Ohne Standardkürzel** (frei belegbar über `keymap.json`) – die naheliegenden Tasten
  sind vergeben. In der Statusleiste steht dann **FOLLOW** (de: FOLGT), sonst nichts Neues.
- **B3 Ein geändertes Dokument beginnt nicht zu folgen** (Meldung „… erst speichern“): Was angehängt wird, müsste
  sonst die Änderungen überschreiben, oder es müsste jede Sekunde gefragt werden. Aus der Uhr heraus wird nie gefragt; ein geändertes
  Dokument wird nur beim Fensterfokus gefragt (wie seit 004).
- **B4 Rotation:** `rewritten` bei unverändertem Dokument → ganz neu laden (mit Fortschritt), weiter folgen.
  **Datei weg:** eine Meldung (einmal, nicht jede Sekunde), die Uhr sieht weiter nach (ein `stat`), der Text
  bleibt stehen; ist die Datei wieder da, geht es weiter. Beim Einschalten sieht der Store sofort einmal nach
  (`refresh_document`), statt auf den nächsten Tick zu warten.
- **B5 Live-Region:** Beim Folgen wird Angehängtes nicht angesagt. Beim Fensterfokus schon („… ist gewachsen: Das
  neue Ende wurde geladen“) – das passiert einmal je Wechsel, nicht je Zeile.
- **B6 Nicht in `session.json`**, nicht geladene Tabs folgen nicht: Folgen ist ein Zustand des Augenblicks; nach
  einem Neustart wäre ein schreibgeschütztes Dokument eine Überraschung.
- **B7 KI-Steuerung:** `get_state` nennt `follows`; Tippen in ein folgendes Dokument scheitert wie bei jedem
  Schreibschutz mit `read_only`.

## Teil C – Zeilen in ein neues Dokument

- **C1 Engine:** `search::extract_lines(rope, re, invert, le, cancel, progress)` in Zeilenblöcken wie die Suche;
  jede Zeile höchstens einmal, in ihrer Reihenfolge, mit ihrem eigenen Zeilenende (die letzte Zeile ohne Umbruch
  bekommt das des Dokuments, wenn ihr eine folgt). `Session::extraction()` nimmt den Schnappschuss (ein Rope-Klon
  teilt den Text; die Quelle ist nur einen Moment gesperrt), `Extraction::into_session` baut die neue Sitzung:
  unbenannt, Kodierung, BOM, Zeilenende und Sprache der Quelle, „geändert“ (nie gespeichert – Schließen fragt).
  Getestet gegen eine einfache Zeilenschleife, auch über Blockgrenzen, mit Abbruch und leerem Ergebnis.
- **C2 Command `extract_lines(id, query, invert, loadId, onEvent) → DocInfo | null`**: Fortschritt über den Channel,
  `cancel_load`. `null` = keine Zeile → kein Tab, eine Meldung. Der Tab kommt über `DocumentsStore.adopt`; die
  Wiederherstellung (036) beobachtet das neue Dokument.
- **C3 Aktionen `find.linesWith` / `find.linesWithout`**, global, Palette und Menü „Suchen“, ohne Standardkürzel.
  Sie nehmen die Suche der Suchleiste, wie sie gerade ist (auch wenn die Leiste zu ist). Ohne Muster: Meldung.
  **Abbruch:** dieselbe Aktion noch einmal, während sie läuft (kein neuer Knopf).
- **C4 Web Component:** Die drei Aktionen registriert die App, nicht die Editor-Ansicht – im Element gibt es sie
  nicht (`runAction` → `false`, Test, README).
- **C5 MCP-Werkzeug `extract_lines(id, pattern, regex?, case?, word?, invert?)`** (zusätzlich zum Prompt): Die KI
  hat keine Suchleiste; so kommt sie an dieselbe Funktion, und der Ende-zu-Ende-Lauf kann sie prüfen. Antwort:
  Zeilenzahl und das neue Dokument, `lines: 0` ohne Dokument.

## Folgen über zehn Minuten

`node scripts/app-e2e.mjs measure-follow 10` – echte App (Debug-Build, M-Mac), ein Skript hängt jede Sekunde 1 MB
(13 107 Zeilen) an, die App folgt; je Sekunde wird gewartet, bis die Zeilen da sind:

| | Uhr als Timer der WebView (erster Bau) | Uhr in Rust |
|---|---|---|
| gefolgt | nach 7 s bzw. 127 s nur noch alle ~20 s ein Blick (zwei Läufe; ein 4-Minuten-Lauf ging durch) | durchgehend, 600 von 600 Sekunden |
| neue Zeilen im Dokument nach | – | 0,8 s (Median), höchstens 4,4 s (10 von 600 über 3 s) |
| Speicher | – | 122 MB → 850 MB für 600 MB Text |
| Prozessor (Debug-Build) | – | 94 % eines Kerns im Mittel, höchstens 121 % |

Das Fenster war während der Läufe von anderen verdeckt (so entstand der Fund). Die Ausreißer von 3–4 s dürften
dieselbe Ursache haben – das System spart auch an den Threads einer verdeckten App –, das ist nicht nachgewiesen.
**Zur Prozessorlast:** Sie ist die des Debug-Builds und fast ganz die Syntax-Hervorhebung, die dem Angehängten im
Hintergrund nachläuft (Stichprobe mit `sample`: `Highlighter::catch_up`). Die Release-Engine schafft dabei 127 000
Log-Zeilen je Sekunde (`measure_038`), 1 MB/s sind rund 13 000 Zeilen – also etwa ein Zehntel eines Kerns, dazu
~3 % für Anhängen und Frame (60 × 1 MB in 1,9 s). In einer Release-App ist das **nicht gemessen**: Sie lässt sich
neben einer laufenden Instanz nicht starten (`EDITLICIOUS_E2E` gilt nur für Debug-Builds).

## Nicht gebaut / offen

- Filter nach Level und Datum, „nur zeigen/ignorieren“ als Ansicht (statt neuem Dokument) – bleibt Folge-Idee.
- Die Zufallstests kennen `SetFollow` nicht (wie `SetReadOnly`: ein schreibgeschütztes Dokument macht die übrigen
  zufälligen Befehle wirkungslos); die Tests in `editor/tests.rs` und `tail_tests.rs` decken es.
- Die Aktionen von Teil C laufen im Ende-zu-Ende-Lauf über das MCP-Werkzeug (dieselbe Engine-Funktion); den Weg
  Suchleiste → Aktion → neuer Tab prüfen die Frontend-Tests.
- Windows und Linux: nur die Tests (CI), nicht in der echten App gesehen. Auf Windows kann ein Schreiber die Datei
  exklusiv halten – dann bringt der Blick nichts, und der nächste versucht es wieder.
- Wiederherstellung (036) bei großen Dateien stützt sich auf die Datei als Basis: Wächst ein Log weiter, nachdem
  man es **bearbeitet** hat, passt die Basis nach einem Absturz nicht mehr (`recovery_base_changed`) – wie bei
  jeder Änderung von außen, nicht neu; ein Log, dem man folgt, ist schreibgeschützt und hat nichts zu retten.
