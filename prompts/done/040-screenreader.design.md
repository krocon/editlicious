# Design 040: Der Text wird für Screenreader lesbar

> Prompt: [040-screenreader.md](040-screenreader.md) (Durchsicht vom 23.12.2026, Punkt 10). Stand 23.12.2026.

## Was geprüft ist – und was nicht

Geprüft (automatisch): Das Eingabefeld hält Zeile, Cursor und Auswahl, Tippen kommt richtig an – im echten Custom
Element in **Chromium, Firefox und WebKit** (`scripts/embed-e2e.mjs`: tippen, ↓, Umschalt+←, darüber tippen; der
Zugänglichkeitsbaum; eine IME-Komposition in Chromium über das DevTools-Protokoll).
**Nicht geprüft:** was VoiceOver, NVDA oder Orca daraus sprechen, und echte Eingabemethoden (japanische IME,
Tottasten, Akzentmenü, Emoji-Auswahl, Diktat) in der App. Dafür gibt es `docs/screenreader-check.md` – das bleibt
Marc vorbehalten. Der „Versuch in der echten App“ aus dem Prompt ist damit ein Versuch in den drei Browser-Engines;
die WebView der App auf macOS ist WebKit.

## Der Weg (Entscheidung 1): a) spiegeln, dazu b) ansagen

Was andere Editoren tun (aus der Kenntnis ihres Aufbaus, nicht neu nachgelesen):

- **Monaco** zeichnet selbst und hält ein verstecktes Textfeld. Ist die Unterstützung für Screenreader an, schreibt
  es einen Ausschnitt um den Cursor hinein (seitenweise, einige Zeilen) und setzt die Auswahl; Eingaben leitet es
  aus dem Unterschied zwischen dem alten und dem neuen Zustand des Feldes ab. Das ist Weg a) – und zeigt, dass er
  mit IME vereinbar ist.
- **CodeMirror 6** macht die sichtbaren Zeilen selbst editierbar (`contenteditable`). Das passt nicht hierher: Die
  Ansicht zeichnet Frames der Engine, der Text lebt nicht im DOM.
- **xterm.js** hat einen Modus für Screenreader mit einem zugänglichen Abbild der Zeilen und Ansagen über eine
  Live-Region – Weg c) plus b); kein Textfeld, also kein „Zeichen/Wort/Zeile lesen“ an einem Cursor.

**Gewählt: a).** Nur ein echtes Textfeld gibt dem Screenreader seine eigenen Befehle (Zeile, Wort, Zeichen lesen,
buchstabieren) und der Braillezeile einen Cursor. **b)** für das, was a) nicht hat: mehrere Cursor und
Blockauswahl („3 Cursor“), „Position ansagen“. **c) nicht:** Der gezeichnete Text bleibt `aria-hidden` – er wäre
nur der sichtbare Ausschnitt und im Lesemodus hunderte Schnipsel.

- **E1 Eine Zeile, nicht mehrere.** Gespiegelt wird die Zeile des Cursors. Mehrere Zeilen (wie Monaco) ließen
  „weiterlesen“ über die Zeile hinaus zu, aber jede Pfeiltaste nach unten müsste dann im Feld die Zeile wechseln
  **und** in der Engine – zwei Wahrheiten. Mit einer Zeile ist das Feld nach jedem Frame genau das, was die Engine
  sagt; ↓ bringt die nächste Zeile, der Screenreader liest sie als neuen Inhalt.
- **E2 Grenzen:** höchstens `MIRROR_CHARS` = 1000 Zeichen; bei längeren Zeilen ein Fenster um den Cursor
  (`start`), das mitwandert. Die Zeile muss nicht im Blick sein – sie kommt im Frame mit (`Frame.mirror`: `line`,
  `start`, `text`, `anchor`, `head`; die Auswahl in UTF-16-Einheiten, wie ein Textfeld zählt; eine Auswahl über
  mehrere Zeilen endet am Rand der Zeile). Nichts wächst mit Datei oder Zeile.
- **E3 Eingabe aus dem, was sich im Feld geändert hat** (`features/editor/field-input.ts`, reine Funktionen):
  alter Wert, neuer Wert, Auswahl vorher und nachher → eine Änderung → ein Befehl. Tippen am Cursor oder über die
  Auswahl ist `type` (die Engine weiß, wo ihr Cursor ist – keine Positionen, also auch bei schnellem Tippen
  richtig); ein Zeichen neben dem Cursor weg ist `backspace`/`delete` (Bildschirmtastaturen, Sprachsteuerung);
  alles andere ist `replaceRange` an der Stelle, für die das Feld steht (Diktat korrigiert ein Wort, das
  Akzentmenü ersetzt den Buchstaben davor). Zwischen gleichen Zeichen entscheidet die Lage des Cursors.
  *Verworfen:* `InputEvent.data`/`inputType` wie im Prompt vorgeschlagen – je Browser und Eingabeart verschieden
  belegt (Ersetzungen, Löschen ohne Tastencode); der Vergleich der Werte deckt alle Arten mit einem Weg.
- **E4 Wann das Feld geschrieben wird:** nur, wenn kein Befehl unterwegs ist (ein Frame dazwischen ist älter als
  das seither Getippte – Test mit zwei Tasten vor dem ersten Frame) und keine Komposition offen ist; und nur, was
  sich unterscheidet (im Normalfall hat der Browser das Zeichen schon eingefügt, und der Frame bestätigt es – kein
  Schreiben, nichts, was der Screenreader doppelt sagen könnte). Die Auswahl wird nur im fokussierten Feld gesetzt.
- **E5 Komposition (IME, Tottasten) wie bisher in einem leeren Feld:** Bei `compositionstart` wird das Feld
  geleert (so stand es vorher immer da), es zeigt sich am Cursor mit dem, was entsteht; `compositionend` schickt
  den Text, der nächste Frame spiegelt wieder. *Verworfen:* in der gespiegelten Zeile komponieren – das Feld würde
  während der Komposition die ganze Zeile über den gezeichneten Text legen (andere Breiten bei Tabs und breiten
  Zeichen, kein Umbruch). Risiko: das Leeren **im** Ereignis ist neu; in Chromium geprüft, in WebKit und mit
  echten IMEs nicht (Prüfliste B).
- **E6 Immer an** (Entscheidung 2): 0,26 → 0,27 ms je Tastendruck in der Engine (`measure_013`, 100 Tasten ohne
  Hervorhebung 26,0 → 27,4 ms; mit Hervorhebung 386 → 420 ms bei ±10 % Streuung), 103 ms vorher wie nachher für
  „am Ende von 1 Mio. Zeilen tippen“ im Browser. Kein Schalter.
- **E7 Rollen und Namen:** `aria-multiline`, `aria-readonly` (Schreibschutz, auch beim Folgen aus 038); der Name
  ist „Texteditor“ bzw. das `aria-label` des einbettenden Elements (die Komponente beobachtet das Attribut). Die
  Statusleiste war `role="status"` – eine Live-Region, die mit dem Spiegel bei jedem Tastendruck die Position
  gesprochen hätte; sie ist jetzt eine Gruppe „Status“ (erreichbar, still).
- **E8 Aktion `view.announcePosition`** („Position ansagen“, Alt+Umschalt+P – in allen drei Keymaps frei): „Zeile 12,
  Spalte 4, 3 ausgewählt“, bei mehreren Cursorn deren Zahl. Dieselben Worte noch einmal werden noch einmal gesagt.
- **E9 Texte** in sechs Sprachen: „Zeile N, Spalte M“, „N Cursor“, „Ein Cursor“; „leer“ sagt der Screenreader
  selbst (das Feld ist dann leer).

## Offen

- Auswahl über mehrere Zeilen: Im Feld steht nur ihr Teil in der Cursorzeile.
- Kein Schalter zum Abschalten: Sollte eine Eingabemethode mit dem Spiegel nicht zurechtkommen (Prüfliste B), wäre
  eine Einstellung der schnelle Ausweg – dann als eigener kleiner Prompt.
- Orca (Linux) ist nicht in der Prüfliste.
