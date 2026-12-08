[English](../scripts.md) · **Deutsch** · [Français](../fr/scripts.md) · [Español](../es/scripts.md) · [Polski](../pl/scripts.md) · [Русский](../ru/scripts.md)

# Aufnahmen und Tippskripte

editlicious kann aufzeichnen, was du in einem Dokument tust, und es wieder abspielen – im Originaltempo, schneller,
langsamer oder so, als würde ein Mensch tippen (Prompt 015). Das eignet sich für Makros, reproduzierbare Demos und
Bildschirmvideos, die in jeder Sprache identisch aussehen.

| Aktion | Tastenkürzel | |
|---|---|---|
| Aufnahme starten/beenden | <kbd>Strg/⌘ ⇧ R</kbd> | Statusleiste zeigt **● REC** |
| Letzte Aufnahme noch einmal abspielen | <kbd>Strg/⌘ Alt R</kbd> | sofort, als ein Rückgängig-Schritt (Makro) |
| Aufnahme oder Skript abspielen … | Befehlspalette / Menü *Bearbeiten → Aufzeichnung* | Datei und Tempo wählen |
| Wiedergabe anhalten/fortsetzen, beenden | Befehlspalette / Menü, <kbd>Esc</kbd> beendet | Statusleiste zeigt **▶ 37 %** |
| Letzte Aufnahme (als Skript) speichern … | Befehlspalette / Menü | `*.edrec.jsonl` / `*.edscript` |

Eine Wiedergabe ist **ein Rückgängig-Schritt**: <kbd>Strg/⌘ Z</kbd> nimmt alles auf einmal zurück. Während sie läuft,
scrollt das Dokument nur – eigene Eingaben warten. Die Wiedergabe fasst die System-Zwischenablage nie an.

## Aufnahmen (`*.edrec.jsonl`)

Die erste Zeile beschreibt das Dokument, auf dem die Aufnahme begonnen hat (Name, Zeilen, Hash) sowie die Auswahl; jede
weitere Zeile ist ein Engine-Befehl mit seinem Zeitstempel in Millisekunden. Klicks und Seitenbewegungen werden als die
Auswahl gespeichert, die sie erzeugt haben – so läuft eine Aufnahme bei jeder Fenstergröße gleich ab. Wird sie auf
einem anderen Text abgespielt, fragt editlicious vorher nach.

## Skripte (`*.edscript`)

Ein Befehl pro Zeile, `#` leitet einen Kommentar ein. Zeilen und Spalten beginnen bei 1.

```text
# ein 60-Sekunden-Video, Deutsch und Englisch teilen dieselbe Choreografie
tempo human cpm=320 seed=42 typos=0.02
type "// Pattern: Strategy\n"
pause 600
type @snippets/strategy.de.ts
pause 1500
goto 3:5
select 3:5 3:13
type "pricing"
move lineEnd
newline
type <<END
  return price * 0.9;
END
find "price" word
do {"type":"toggleMarker"}
```

| Befehl | Bedeutung |
|---|---|
| `tempo original` / `instant` / `factor 2` / `even 60` / `human cpm=330 seed=1 typos=0` | wie schnell das Folgende getippt wird (`seed` = jedes Mal derselbe Rhythmus, `typos` = Wahrscheinlichkeit eines korrigierten Tippfehlers je Buchstabe) |
| `type "text"` | Zeichen für Zeichen tippen (`\n`, `\t`, `\"`, `\\`, `\u{1F642}`); Einrückung nach einem Zeilenumbruch erscheint in einem Zug |
| `type <<END` … `END` | einen Block aus Zeilen tippen |
| `type @file` | eine Datei tippen (relativ zum Skript) |
| `pause 800` | warten (ms) |
| `keys "Ctrl+D"` | Tasten oder einen Hinweis im exportierten Video kurz einblenden (im Editor passiert nichts) |
| `goto 12:5`, `select 12:5 12:9` | Cursor setzen, auswählen |
| `move wordRight [select] [n]` | `left right up down wordLeft wordRight lineStart lineEnd pageUp pageDown docStart docEnd` |
| `newline`, `backspace 3`, `delete`, `undo`, `redo`, `indent`, `outdent`, `selectAll`, `copy`, `cut`, `paste`, `duplicateLines`, `deleteLines`, `joinLines`, `toggleComment`, `toggleMarker`, `clearMarkers`, `addNextOccurrence`, `singleCursor` | Editorbefehle, optional wiederholt |
| `find "text" [regex] [case] [word] [back]` | nächsten Treffer suchen und auswählen |
| `do {json}` | beliebiger Engine-Befehl, z. B. `do {"type":"sortLines","options":{"unique":true}}` |

## Videos

*Als Video exportieren …* (Menü *Bearbeiten → Aufzeichnung*) oder die Kommandozeile rendert eine Aufnahme oder ein
Skript **ohne Bildschirmaufnahme**: Jedes Einzelbild wird direkt aus der Engine auf einer virtuellen Uhr gezeichnet –
scharf in jeder Größe, jedes Mal mit exakt demselben Timing, in jedem Farbschema der App. Für Videos wird
[ffmpeg](https://ffmpeg.org) benötigt (Pfad in den Einstellungen angeben, falls es nicht im `PATH` liegt); ohne
`ffmpeg` erhält ein Zielordner nummerierte PNG-Einzelbilder.

```bash
editlicious render demo.edscript -o demo.mp4 --size 1080x1920 --theme night --chrome mac
editlicious render demo.edscript -o frames/ --hold 0.5,1 --tempo human --seed 7
editlicious render demo.edscript -o demo.de.mp4 --fallback-font /usr/share/fonts/NotoSansCJK.ttc
```

`editlicious render --help` listet alle Optionen auf (Größe, Bildrate, Farbschema, Schrift und Ersatzschriften,
Fensteroptik, Innenabstand, Zeilennummern, Cursor-Blinken, Standbild am Anfang/Ende, Starttext, Sprache, Tempo,
`--best`, `--ffmpeg`). Die eingebaute Schrift ist JetBrains Mono; Zeichen, die darin fehlen (CJK, Emojis), brauchen
`--fallback-font`, sonst erscheinen sie als Kästchen – niemals in einer zufälligen Systemschrift. `.mp4` = H.264
(`-preset veryfast`, `--best` = langsamer und besser), `.mov` = ProRes, `.webm` = VP9.

„Letzte Aufnahme als Skript speichern“ verwandelt eine Aufnahme in genau so ein Skript – ein guter Ausgangspunkt zum
Weiterbearbeiten von Hand.

## Skripte in einer Webseite (Videos aus HTML)

Der WebAssembly-Build der Engine (`site/demo/pkg`) kann Skripte auf einer virtuellen Uhr innerhalb einer Webseite
abspielen – für Videos, die Bild für Bild aus HTML gerendert werden (z. B. HyperFrames), wenn der Editor neben anderen
animierten Inhalten steht:

```js
import init, { Player, scriptDuration } from './pkg/ed_wasm.js';
await init();
const p = new Player('.card-title {\n}\n', 'CSS');
p.setup(JSON.stringify({ type: 'resize', lines: 14, cols: 40 })); // bleibt nach jedem Zurückspringen erhalten
const typing = 'tempo human cpm=300 seed=3\ngoto 2:1\ntype "  white-space: nowrap;\\n"';
p.add(typing, 12_000 - scriptDuration(typing));                   // endet exakt bei 12 s
const frame = JSON.parse(p.seek(11_500));                         // jedes seek liefert exakt dasselbe Bild
```

`seek(ms)` spielt die Schritte bis zu diesem Zeitpunkt ab (rückwärts ausgehend vom Starttext), sodass Einzelbilder in
beliebiger Reihenfolge abgerufen werden können. `add` lässt ein Skript niemals beginnen, bevor das vorherige endet.
`events()` listet die Schritte mit Zeitstempel und Art (`char`, `space`, `enter`, `delete`, `move`, `keys`) – für
Tastengeräusche; `finalText()` liefert den Text nach allen Skripten. `type @file` steht im Browser nicht zur Verfügung.
