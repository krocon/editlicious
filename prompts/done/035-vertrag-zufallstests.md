# Prompt 035: Tests – Vertrag zwischen Rust und TypeScript, Zufallstests für Dokument und Speichern

> **Slug:** `vertrag-zufallstests` · **Herkunft:** Durchsicht vom 23.12.2026, Punkt 12 · **Braucht:** 002, 003 ·
> **Umfang:** M
> Lies zuerst [000-arbeitsweise.md](../000-arbeitsweise.md).

## Ziel

Zwei Arten von Fehlern fängt heute kein Test:

1. Ein DTO in Rust und sein Typ in TypeScript laufen auseinander (CLAUDE.md §4: „von Hand synchron“).
2. Folgen von Bearbeitungen, an die beim Schreiben der Tests niemand gedacht hat.

Dieser Prompt kommt vor 036–040, damit deren neue Felder und Befehle von Anfang an geprüft sind.

## Ausgangslage

- DTOs: Rust `src-tauri/core/src/document/model.rs`, `core/src/editor/model.rs`, `src-tauri/src/model.rs`,
  `settings.rs`, `session_file.rs`, `core/src/error.rs` ↔ TypeScript `src/app/core/**/*.models.ts` und
  `core/errors/fs-error.ts`. Keine Datei wird von beiden Seiten gelesen: Die Angular-Tests laufen gegen Fakes,
  die Rust-Tests gegen Rust. Ein umbenanntes Feld fällt erst in der laufenden App auf.
- Dritter Vertragspartner: `ed-wasm` (`src-tauri/wasm/src/lib.rs`) mit `src/app/embed/engine-host.ts`.
- Datengetriebene Fälle gibt es (`core/testdata/document.cases.json`, `math.cases.json`). Zufallstests gibt es
  nur für den Rechen-Parser (`math.rs`, `random_input_never_panics`, mit dem eigenen Zufallsgenerator
  `playback::Rng` – keine neue Abhängigkeit).
- `fs-error.spec.ts` prüft nicht, ob jeder Code aus `error.rs` im Frontend bekannt ist.
- `measure_013` (`core/src/measure.rs`) bricht mit `ED_MEASURE_MB` unter 512 ab: Der Schritt „sort all lines:
  refused above 512 MB“ erwartet fest `sort_too_large`, die Schritte danach laufen nicht mehr. `rss()` liest
  `/proc` und zeigt auf macOS 0.

## Teil A – Vertragstests

1. Beispieldaten als Dateien im Repo (z. B. `src-tauri/core/testdata/contract/`): je DTO, das die IPC-Grenze
   überquert, mindestens ein Beispiel, in dem jedes Feld gefüllt ist – `Frame` (Zeilen, Läufe, Marker,
   Vervollständigung, Hinweis, Markierungen von außen), `DocInfo`, `FsError` je Code, `Settings`, `SessionFile`,
   `LoadEvent`, `DiskState`, `MatchCount`, Aufnahme und Wiedergabe, MCP-Ereignisse.
2. Rust erzeugt und prüft: Ein Test serialisiert die Beispielwerte und vergleicht mit der Datei; ein Schalter
   (wie `UPDATE_GOLDEN=1` in `ed-video`) schreibt sie neu.
3. TypeScript prüft dieselben Dateien – beim Übersetzen (das JSON muss dem Typ genügen) **und** zur Laufzeit in
   beide Richtungen: kein Feld im JSON, das der Typ nicht kennt; kein Pflichtfeld des Typs, das im JSON fehlt.
   Woher die Laufzeitprüfung die Felder kennt, entscheidet das Design. Varianten: eine kleine Beschreibung je Typ
   neben dem Typ, oder die Typen aus Rust erzeugen – das wäre eine neue Abhängigkeit und bricht mit „von Hand
   synchron“. Empfehlung: ohne Generator beginnen.
4. Gegenrichtung: Jeder `Command`, den die Oberfläche schicken kann, lässt sich in Rust lesen. Quelle sind die
   Befehle des Aktionskatalogs (`ACTIONS[].cmd`) und je Variante der Union `Command` ein Beispiel. Ein Spec
   schreibt und prüft die Datei, ein Rust-Test liest jeden Eintrag mit `serde_json::from_str::<Command>`. Ebenso
   `SaveRequest`, `Query`, Einstellungen und Sitzung.
5. Fehlercodes: Jeder Code aus `error.rs` ist im Frontend bekannt und hat einen Text in allen sechs Sprachen.
6. `ed-wasm`: Die Web Component bekommt dieselben Frames – prüfen, ob die Beispiele dort mitlaufen können.
7. CLAUDE.md §4 („DTO-Vertrag“) und `docs/architecture.md` um den Ablauf ergänzen: Feld ändern → Beispiel neu
   schreiben → beide Seiten grün.

## Teil B – Zufallstests

1. Bearbeiten gegen ein einfaches Modell: zufällige Folgen von Einfügen, Löschen, Ersetzen, Undo und Redo (auch
   mehrere Cursor, Blockauswahl, die Zeilenbefehle aus `ops.rs`) auf dem Dokument und daneben auf einem `String`;
   nach jedem Schritt gleich. Am Ende alles rückgängig = Ausgangstext, Zeichen für Zeichen, und „nicht geändert“
   stimmt mit dem gespeicherten Stand überein.
2. Im Vorrat: Emoji mit ZWJ, kombinierende Zeichen, CJK, Tabs, alle drei Zeilenenden gemischt, leere Zeilen,
   eine sehr lange Zeile.
3. Laden und Speichern: zufällige Bytefolgen und zufällige Texte je Kodierung aus `ENCODINGS`, mit und ohne BOM →
   laden → speichern → Bytes identisch, oder Fehler bzw. Rückfrage statt stillem Verlust.
4. Suchen und Ersetzen gegen `regex` auf dem ganzen Text (die Blockgrenzen sind die heikle Stelle), Sortieren
   gegen `sort` auf den Zeilen.
5. Fester Startwert, der bei einem Fehlschlag ausgegeben wird. Im normalen `cargo test` kurz (wenige Sekunden);
   ein ignored-Test mit vielen Folgen für den wöchentlichen CI-Lauf.
6. Jeder gefundene Fehler bekommt einen eigenen roten Test und wird behoben (CLAUDE.md §5). Größere Funde als
   neuen Prompt in `prompts/README.md` vormerken, statt hier auszuufern.

## Teil C – Messlauf

1. `measure_013` läuft mit jeder Größe durch: Die Erwartung „Sortieren abgelehnt“ gilt nur oberhalb der Grenze.
2. `rss()` liefert auch auf macOS einen Wert – oder die Spalte entfällt dort.
3. Ein kleiner Messlauf (z. B. 100 MB) im wöchentlichen CI-Lauf, mit großzügigen Grenzen: nur eine grobe
   Verschlechterung macht ihn rot. Im Design begründen, welche Schritte und Grenzen.

## Akzeptanzkriterien

- Ein Feld in einem DTO umbenennen (nur in Rust oder nur in TypeScript) macht `pnpm check` rot – für Frame,
  Einstellungen, Sitzung und Fehler ausprobiert und im Design festgehalten.
- Ein neuer `Command` im Aktionskatalog, den Rust nicht kennt, macht `pnpm check` rot.
- Die Zufallstests laufen in `pnpm rust:test` mit und nennen bei einem Fehlschlag den Startwert.
- `ED_MEASURE_MB=100 cargo test -p ed-core --release -- --ignored --nocapture measure_013` läuft durch.
