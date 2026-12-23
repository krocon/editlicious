# Prüfliste: editlicious mit Screenreader (Prompt 040)

Für Marc. Gebaut und mit Tests geprüft ist, **dass** das Eingabefeld die Zeile des Cursors und die Auswahl hält
(Chromium, Firefox, WebKit) – **nicht**, was ein Screenreader daraus spricht. Das zeigt nur diese Liste. Bitte je
Zeile „ok“ oder was stattdessen angesagt wurde notieren.

Vorbereitung: eine Datei mit ein paar Zeilen (auch eine leere, eine mit Umlauten und Emoji, eine sehr lange), dazu
`docs/architecture.md` als normales Beispiel.

## A. VoiceOver auf macOS (⌘F5), App

| # | Schritt | Erwartet |
|---|---|---|
| A1 | Datei öffnen, Fokus im Text | „Texteditor, Textfeld“ (o. ä.) und die Zeile des Cursors |
| A2 | ↓ | die neue Zeile wird gelesen |
| A3 | ↑ auf eine leere Zeile | „leer“ / „neue Zeile“ (VoiceOvers eigene Worte) |
| A4 | → und ← | das Zeichen, über das der Cursor geht |
| A5 | ⌥→ und ⌥← | das Wort |
| A6 | ⇧→ dreimal, ⇧⌥→ | „… ausgewählt“ je Schritt |
| A7 | ⌘→ / ⌘← (Zeilenende/-anfang) | Zeichen an der Stelle bzw. nichts Störendes |
| A8 | Tippen `abc` | jedes Zeichen einmal (nicht doppelt, nicht die ganze Zeile) |
| A9 | ⌫ | das gelöschte Zeichen |
| A10 | VO+L (Zeile lesen), VO+W (Wort) | die Zeile bzw. das Wort unter dem Cursor |
| A11 | ⌥⇧P („Position ansagen“) | „Zeile N, Spalte M“, bei Auswahl „… ausgewählt“ |
| A12 | ⌘D zweimal (mehrere Cursor) | „2 Cursor“, „3 Cursor“; Esc: „Ein Cursor“ |
| A13 | Suchen (⌘F), Treffer weiter | Zahl der Treffer (wie bisher), danach die Zeile des Treffers |
| A14 | Sehr lange Zeile, →/← in der Mitte | Zeichen werden gelesen; VO+L liest höchstens 1000 Zeichen um den Cursor |
| A15 | „Dem Dateiende folgen“ einschalten | Feld gilt als schreibgeschützt („nicht bearbeitbar“ o. ä.) |
| A16 | Statusleiste mit VO-Navigation ansteuern | Gruppe „Status“ mit Position, Sprache, Kodierung; sie spricht **nicht** bei jedem Tastendruck |
| A17 | Braillezeile (falls vorhanden) | zeigt die Zeile des Cursors, Cursor an der richtigen Stelle |

## B. Eingabemethoden (ohne Screenreader – geändert hat sich der Weg der Eingabe)

| # | Schritt | Erwartet |
|---|---|---|
| B1 | Tottaste: `´` dann `e`; `^` dann `o` | `é`, `ô` – einmal |
| B2 | Taste halten (`e` gedrückt halten), Akzent wählen | `é` statt `e` – **vorher** gab es hier vermutlich `eé`; bitte notieren, was jetzt kommt |
| B3 | Japanisch (Hiragana): `nihongo`, Leertaste, Enter | Vorschlag am Cursor sichtbar, danach `日本語` einmal im Text |
| B4 | Emoji-Auswahl (⌃⌘Leertaste) | das Emoji einmal |
| B5 | Diktat (Fn Fn) ein Satz | der Satz; Korrekturen des Diktats landen an der richtigen Stelle |
| B6 | Rechtsklick → Einfügen; ⌘C, ⌘X, ⌘V | wie bisher |
| B7 | Sehr schnell tippen (auch mit gehaltener Taste) | keine verlorenen, keine doppelten Zeichen |
| B8 | macOS-Textersetzung (z. B. `omw` → „Bin unterwegs!“), falls eingerichtet | ersetzt oder nicht – aber kein Durcheinander |

## C. NVDA auf Windows, App und Firefox/Chrome mit der Web Component

| # | Schritt | Erwartet |
|---|---|---|
| C1 | Fokus in den Text | „Texteditor, Eingabefeld, mehrzeilig“ und die Zeile |
| C2 | ↓ / ↑ | die Zeile |
| C3 | → / ←, Strg+→ / Strg+← | Zeichen, Wort |
| C4 | Umschalt+Pfeile | „… ausgewählt“ |
| C5 | Tippen, Rücktaste | Zeichen einmal, gelöschtes Zeichen |
| C6 | NVDA+↑ (aktuelle Zeile) | die Zeile des Cursors |
| C7 | Alt+Umschalt+P | „Zeile N, Spalte M“ |
| C8 | Web Component auf `site/embed/` mit `aria-label` am Element | das Feld heißt wie das `aria-label`; zwei Editoren auf der Seite sind zu unterscheiden |
| C9 | Lesemodus (NVDA+Leertaste) durch die Seite | der Editor erscheint als ein Eingabefeld, nicht als hunderte Textschnipsel |
| C10 | Japanische IME (Microsoft IME) wie B3 | wie B3 |

## Bekannte Grenzen (so gebaut)

- Gespiegelt wird **eine** Zeile (höchstens 1000 Zeichen). „Ganzes Dokument lesen“ des Screenreaders liest nur sie;
  weiterlesen geht mit ↓.
- Eine Auswahl über mehrere Zeilen erscheint im Feld nur mit ihrem Teil in der Cursorzeile; „Position ansagen“
  nennt die ganze Zahl der ausgewählten Zeichen.
- Mehrere Cursor und Blockauswahl: Das Feld ist leer, angesagt wird die Zahl der Cursor.
- Der gezeichnete Text bleibt für den Lesemodus verborgen (`aria-hidden`) – er wäre nur der sichtbare Ausschnitt.
