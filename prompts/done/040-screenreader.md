# Prompt 040: Der Text wird für Screenreader lesbar

> **Slug:** `screenreader` · **Herkunft:** Durchsicht vom 23.12.2026, Punkt 10 · **Braucht:** 003, 025, 035
> (Vertragstests) · **Umfang:** M
> Lies zuerst [000-arbeitsweise.md](../000-arbeitsweise.md).

## Ziel

Wer mit VoiceOver, NVDA oder Orca arbeitet, kann in editlicious lesen und schreiben: die Zeile beim
Zeilenwechsel hören, das Zeichen oder Wort beim Bewegen, die Auswahl, das Getippte. Das gilt für die App und für
die Web Component – dort zählt es doppelt, denn wer `<editlicious-editor>` einbettet, übernimmt dessen
Barrierefreiheit in die eigene Seite.

## Ausgangslage

Aus dem Code gelesen, **nicht** mit einem Screenreader geprüft (23.12.2026):

- `src/app/features/editor/editor-view.html`: Rand (`.gutter`), Text (`.text`) und Scrollleisten tragen
  `aria-hidden="true"`.
- Erreichbar ist nur das Eingabefeld (`<textarea data-editor-input>`) mit `aria-label`, `aria-activedescendant`
  (Vorschlagsliste) und `aria-describedby` (Hinweise). Sein Inhalt ist immer leer: `onInput` liest `el.value`
  und leert es; nach einer Komposition kommt der Text aus `CompositionEvent.data`.
- Die Live-Region (`div.sr-only[aria-live="polite"]`) sagt Statusmeldungen an: Hinweise der Engine,
  Suchergebnisse, Texte von Markierungen.
- Dialoge, Menüs, Tabs und die Vorschlagsliste haben ihre Rollen (APG).

Folge: Ein Screenreader findet ein leeres Textfeld. Der Text des Dokuments ist für ihn nicht da.

## Entscheidungen fürs Design (jeweils mit Empfehlung)

1. **Der Weg.** Im Design untersuchen – mit einem kleinen Versuch in der echten App und mit dem, was Editoren
   beschreiben, die das gelöst haben (Monaco, CodeMirror 6, xterm.js):
   - a) Die Zeile des Cursors (bei langen Zeilen ein Fenster um den Cursor) ins Eingabefeld spiegeln; die
     Auswahl des Feldes entspricht Cursor und Auswahl im Text. Der Screenreader liest dann mit seinen eigenen
     Mitteln – Zeile, Wort, Zeichen, Braillezeile. Heikel: Eingabe und IME laufen über dasselbe Feld. `onInput`
     muss das Getippte aus dem Ereignis lesen (`InputEvent.data`, `inputType`) statt aus `value`; während einer
     Komposition wird nicht gespiegelt.
   - b) Ansagen über die Live-Region (Zeile beim Zeilenwechsel, Zeichen oder Wort beim Bewegen): einfach und
     robust, aber kein echtes Textfeld – keine Braillezeile, „aktuelle Zeile lesen“ geht nicht.
   - c) Die gezeichneten Zeilen freigeben (ohne `aria-hidden`): hilft dem Lesemodus, aber nur für den sichtbaren
     Ausschnitt.

   Empfehlung: a), dazu b) für das, was a) nicht abdeckt (mehrere Cursor, Blockauswahl).
2. **Immer an oder Schalter?** Empfehlung: immer an, wenn Tippen und Scrollen dadurch nicht messbar langsamer
   werden; sonst eine Einstellung. Erkennen lässt sich ein Screenreader im Browser nicht.
3. **Grenzen.** Gespiegelt wird höchstens eine feste Zahl Zeichen, nie etwas, das mit der Dateigröße wächst. Die
   Zeile des Cursors muss nicht im Blick sein: Was die Ansicht braucht (Text der Cursorzeile, begrenzt, und die
   Stelle des Cursors darin), kommt im Frame mit.
4. **Was angesagt wird**, steht in den Katalogen (sechs Sprachen): „Zeile 12“, „ausgewählt: …“, „leer“,
   „3 Cursor“.

## Aufgaben

1. Design mit dem Versuch und den Entscheidungen.
2. Engine und Vertrag: die neuen Felder im Frame, begrenzt, mit Beispiel in den Vertragstests (035).
3. Ansicht: spiegeln, Auswahl setzen, Eingabe aus dem Ereignis. Alles, was heute über das Feld läuft, geht
   weiter: IME (Japanisch, Tottasten für Akzente, Emoji-Auswahl), Einfügen aus dem Kontextmenü, Kopieren und
   Ausschneiden, Diktat; Autokorrektur und Rechtschreibprüfung bleiben aus.
4. Rollen und Zustände: mehrzeilig, schreibgeschützt (`aria-readonly`), ein `aria-label` des Gastgebers am
   Element erreicht das Feld; die Statusleiste ist für den Screenreader erreichbar.
5. Aktion „Position ansagen“ (Zeile, Spalte, Auswahl) für Palette und Keymap – nützlich, wenn die Statusleiste
   ausgeblendet ist.
6. Mehrere Cursor und Blockauswahl: Ansage statt Spiegel.
7. Web Component: Abschnitt „Accessibility“ im README des Pakets, Typen.
8. Prüfliste für Marc in `docs/` (VoiceOver auf macOS, NVDA auf Windows): Schritte und erwartete Ansagen. Was
   Claude nicht selbst prüfen kann, steht im Abschlussbericht.

## Regeln und Randfälle

- Kein Text des Dokuments im DOM außer dem gezeichneten Ausschnitt und der begrenzten Spiegelung.
- Lange Zeilen (10 Mio. Zeichen): ein Fenster um den Cursor, das beim Bewegen mitwandert.
- Die Tastatur läuft weiter über das Aktionssystem (CLAUDE.md §4); das Feld behandelt keine Pfeiltasten selbst.
- Mehrere Editoren auf einer Seite (Web Component): jede Instanz mit eigenen Ids.

## Tests

- Spec: Nach einer Cursorbewegung enthält das Feld die Zeile und die richtige Auswahl; nach dem Tippen stimmt
  beides wieder. Schreibschutz, lange Zeile, leere Zeile, Zeile außerhalb des Blicks.
- Die vorhandenen Tests zu Eingabe, IME und Zwischenablage bleiben grün; neue für die Eingabe aus dem Ereignis.
- Ende-zu-Ende (Web Component, Playwright): der Zugänglichkeitsbaum des Elements nach Bewegen und Tippen.
- Messung: Tippen und Scrollen vorher und nachher.

## Akzeptanzkriterien

- VoiceOver (von Marc zu prüfen): Pfeil nach unten liest die neue Zeile, Pfeil nach rechts das Zeichen, ⌥→ das
  Wort; Umschalt+Pfeil sagt die Auswahl an.
- Die Eingabe über eine IME funktioniert wie vorher.
- Tippen und Scrollen sind nicht messbar langsamer.
- In der App und in der Web Component dasselbe Verhalten.
