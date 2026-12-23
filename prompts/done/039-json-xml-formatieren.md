# Prompt 039: JSON und XML formatieren und verdichten

> **Slug:** `json-xml-formatieren` · **Herkunft:** Durchsicht vom 23.12.2026, Punkt 9 · **Braucht:** 003, 005,
> 007, 035 (Zufallstests) · **Umfang:** M
> Lies zuerst [000-arbeitsweise.md](../000-arbeitsweise.md).

## Ziel

editlicious wirbt mit „Zeilen mit Millionen Zeichen“. Solche Zeilen sind fast immer verdichtetes JSON oder XML.
Öffnen und scrollen geht – lesen nicht. Ein Befehl macht sie lesbar, ein zweiter wieder klein.

## Ausgangslage

Aus dem Code gelesen (23.12.2026):

- Zeilen über `FULL_LINE_LIMIT` (10 000 Zeichen) gelten als lang: Sie werden als Fenster gezeigt, eine Zelle je
  Zeichen, und nicht umbrochen (`Session::layout` liefert für sie nichts, `breaks` deshalb keine Umbruchstellen).
  Es bleibt waagerechtes Scrollen.
- Vorbild für einen großen Befehl mit Grenze: Sortieren (`MAX_SORT_BYTES` 512 MB, Hinweis `sort_too_large`,
  `ops.rs`). Der Undo-Verlauf fasst 256 MB, ein einzelner größerer Schritt bleibt erhalten (`history.rs`).
- Einrückung kennt die Sitzung je Dokument (`tab_width`, `insert_spaces`).

## Entscheidungen fürs Design (jeweils mit Empfehlung)

1. **Aktionen:** Empfehlung: zwei – „Formatieren (JSON/XML)“ und „Verdichten (JSON/XML)“ –, die an der Sprache
   und am ersten Zeichen erkennen, was vorliegt. In Palette und Menü „Bearbeiten“; ein Kürzel nur, wenn eines
   in allen drei Keymaps frei ist.
2. **Worauf:** die Auswahl, wenn es eine gibt, sonst das ganze Dokument. Mehrere Auswahlen: jede für sich.
3. **JSON:** ein Formatierer über den Zeichenstrom, ohne Baum im Speicher. Klammern, Kommas und Doppelpunkte
   außerhalb von Zeichenketten bestimmen Umbruch und Einrückung. Zeichenketten, Zahlen und Literale bleiben
   Zeichen für Zeichen, wie sie sind – keine Zahl wird gelesen und neu geschrieben, kein Escape „verschönert“.
   Nachsicht bei Kommentaren, abschließenden Kommas und mehreren Werten hintereinander (JSON Lines): Empfehlung
   ja. Fehler nur bei nicht geschlossenen Zeichenketten oder Klammern: Hinweis mit Zeile und Spalte, der Text
   bleibt unverändert.
4. **XML:** umbrochen und eingerückt wird nur zwischen Tags, zwischen denen kein Text steht. Text, CDATA,
   Kommentare, Verarbeitungsanweisungen und DOCTYPE bleiben unverändert; `xml:space="preserve"` wird geachtet.
   Verdichten entfernt nur Leerraum, der allein zwischen zwei Tags steht. HTML ist nicht gemeint.
5. **Einrückung und Zeilenende:** wie das Dokument (Tabweite, Leerzeichen oder Tabs, LF/CRLF/CR).
6. **Größe:** über die Stücke des Ropes lesen und das Ergebnis neu aufbauen; keine Rekursion (eine Million
   Ebenen tief darf nichts umwerfen). Eine Grenze wie beim Sortieren, wenn die Messung sie verlangt.
7. **Undo:** ein Schritt. Prüfen, was er bei 100 MB kostet; wenn nötig ein eigener Eintrag im Verlauf, der den
   alten Text hält (ein Rope zu kopieren ist billig) – wie der Sonderfall der Zeilenenden.
8. **Cursor:** bleibt am selben Zeichen, wenn das ohne Aufwand geht, sonst am Anfang des Bereichs.

## Aufgaben

1. Design mit den Entscheidungen oben und der Messung (einzeiliges JSON mit 100 MB: Dauer, Spitzenspeicher,
   Größe des Undo-Schritts).
2. Engine: Befehle in `ed-core` (reine Funktionen über Zeichenströme, dazu die Befehle der Sitzung), Hinweise
   (`invalid_json:Zeile:Spalte` o. ä., „zu groß“), Schreibschutz tut nichts.
3. Oberfläche: Aktionen in Katalog, Menü und Keymaps; Texte in sechs Sprachen; die Hinweise als Statusmeldung.
4. Web Component: dieselben Aktionen über `runAction()`; README und Typen ergänzen.
5. Doku: README (Funktionsliste), Webseite (Funktionen, Tastenliste – danach Abgleich nach CLAUDE.md §9),
   `docs/architecture.md`.

## Regeln und Randfälle

- Nichts geht verloren: Verdichten nach Formatieren ergibt dasselbe wie Verdichten allein.
- Unicode: Emoji, kombinierende Zeichen, Surrogatpaare als `\ud83d\ude00` in Zeichenketten – alles bleibt,
  wie es ist.
- Ein leeres Dokument, nur Leerraum, ein einzelner Wert, ein Byte-Order-Mark am Anfang.
- Nichts Dateigroßes über IPC: Der Befehl läuft in der Engine, die Antwort ist ein Frame.

## Tests

- Fälle als Daten (`core/testdata/`, Vorher und Nachher in beide Richtungen), JSON und XML.
- Eigenschaften mit dem Zufallsgenerator aus 035: `verdichten(formatieren(x)) == verdichten(x)`;
  `formatieren(formatieren(x)) == formatieren(x)`; jede Zeichenkette und jede Zahl des Eingangs steht
  unverändert im Ergebnis.
- Kaputte Eingaben bleiben unverändert und nennen die Stelle. Tiefe Schachtelung. Auswahl statt Dokument.
- Messung als ignored-Test: einzeiliges JSON mit 100 MB.

## Akzeptanzkriterien

- Ein einzeiliges JSON mit 100 MB wird formatiert (Dauer steht im Design); danach sind es normale Zeilen mit
  Syntaxfarben, und ein Undo stellt die eine Zeile Zeichen für Zeichen wieder her.
- Zahlen wie `1.0`, `1e400` und `12345678901234567890` und Escapes wie `\u00e9` bleiben, wie sie sind.
- Kaputtes JSON: Nichts ändert sich, der Hinweis nennt Zeile und Spalte.
- XML mit Text zwischen den Tags verliert kein Zeichen Text.
- In der App, in `<ed-editor>` und in `<editlicious-editor>` dieselben Aktionen.
