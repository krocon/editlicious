# Prompt 033: Speichern – lange Dateinamen, Metadaten und Hardlinks erhalten

> **Slug:** `speichern-metadaten` · **Herkunft:** Durchsicht vom 23.12.2026, Punkte 2 und 6 · **Braucht:** 002 ·
> **Umfang:** M
> Lies zuerst [000-arbeitsweise.md](../000-arbeitsweise.md).

## Ziel

„Speichern ist heilig“ (CLAUDE.md §4) gilt bisher für den Inhalt und die Rechte. Zwei Lücken:

1. Dateien mit sehr langem Namen lassen sich öffnen und bearbeiten, aber nicht speichern.
2. Das atomare Ersetzen legt eine neue Datei an – was an der alten hing, ist danach weg.

## Befund

Am 23.12.2026 auf macOS (APFS) gegen `ed-core` nachgestellt:

- `write_file` (`src-tauri/core/src/document/save.rs`) nennt die Temp-Datei
  `.{name}.editlicious-{pid}-{seq}.tmp` – rund 25 Bytes länger als der Dateiname. Mit 228 Bytes Namenslänge geht
  Speichern, mit 240 und 255 Bytes endet es mit `io` „File name too long (os error 63)“. Nur „Speichern unter“
  mit kürzerem Namen hilft.
- Eine Datei mit Modus 640, zwei erweiterten Attributen (`com.apple.metadata:_kMDItemUserTags` – dort liegen die
  Finder-Tags – und einem eigenen) und einem zweiten Hardlink, danach `write_file`:
  - der Modus bleibt 640;
  - beide Attribute sind weg;
  - neue Inode, `nlink` 2 → 1: der zweite Name zeigt weiter auf den alten Inhalt;
  - das Erstelldatum ist das des Speicherns.
- Nicht geprüft: Windows (ACL, alternative Datenströme, „versteckt“/„schreibgeschützt“, Erstelldatum –
  `fs::rename` ersetzt die Datei samt allem), Linux (erweiterte Attribute, POSIX-ACL, SELinux-Kontext) und
  Dateien, die einem anderen Nutzer oder einer anderen Gruppe gehören.

## Teil A – lange Namen

1. Rote Tests: Datei mit 255 Bytes langem Namen laden und speichern; ein Name mit Mehrbyte-Zeichen an der Grenze.
2. Der Temp-Name hängt nicht mehr von der Länge des Dateinamens ab: kurz, je Aufruf eindeutig (Prozess-ID und
   Zähler bleiben), weiter im Zielordner (dasselbe Dateisystem für `rename`) und weiter als Temp-Datei von
   editlicious erkennbar. Bleibt ein Stück des Namens erhalten, dann an einer Zeichengrenze gekürzt.
3. `fs_atomic::write_atomic` prüfen und festhalten (Konfig-Dateien haben kurze Namen).

## Teil B – was das Ersetzen erhält

1. Tabelle im Design: je Betriebssystem, was eine Datei haben kann (Rechte, Eigentümer/Gruppe, erweiterte
   Attribute, ACL, Erstelldatum, Hardlinks, Windows-Attribute, Datenströme) und was nach dem Speichern davon
   bleibt – heute und nach diesem Prompt. Je Zeile ein roter Test, soweit das Betriebssystem der CI es kann
   (sonst überspringen, mit Grund).
2. Erweiterte Attribute und ACL: von der alten Datei auf die Temp-Datei übertragen, bevor umbenannt wird. Ein
   Attribut, das sich nicht setzen lässt (vom System verwaltete wie `com.apple.provenance`), bricht das Speichern
   nicht ab. Große Attribute (Resource Fork) bedenken.
3. Erstelldatum: auf macOS und Windows erhalten. Linux kann es nicht setzen – dokumentieren.
4. Hardlinks (`nlink > 1`), im Design entscheiden:
   - a) an Ort und Stelle schreiben, nachdem der neue Inhalt vollständig in einer Temp-Datei daneben liegt
     (`fsync`). Bricht das Schreiben ab, liegt der ganze neue Inhalt daneben. Die Inode bleibt, alle Namen sehen
     den neuen Inhalt;
   - b) atomar ersetzen wie heute und den Link brechen – überrascht zum Beispiel bei Dateien, die ein Container
     einzeln einbindet.

   Empfehlung: a). Dasselbe Verfahren, wenn sich sonst Eigentümer oder Gruppe ändern würden und nicht gesetzt
   werden können.
5. Windows: `ReplaceFileW` statt `rename` über die vorhandene Datei (erhält ACL, Attribute, Datenströme,
   Erstelldatum). Prüfen: gesperrte Dateien, Netzlaufwerke, fehlende Zieldatei; Rückfall auf den heutigen Weg.
6. Der Sonderweg „Ordner nicht beschreibbar → an Ort und Stelle“ (`write_in_place`) bleibt.

## Regeln und Randfälle

- Atomar bleibt der Normalfall. Nie liegt eine halb geschriebene Datei ohne vollständige Kopie daneben.
- `ed-core` bleibt frei von Tauri und baut für WebAssembly: Code je Plattform hinter `cfg`. Neue Abhängigkeiten
  nur mit Begründung in `docs/architecture.md`; zuerst prüfen, was schon im Abhängigkeitsbaum liegt.
- Symlinks bleiben Symlinks, `changed_on_disk` greift wie bisher, Rechte bleiben (alle Speichertests aus 002 und
  013 grün).
- 1 GB speichern wird nicht messbar langsamer: `measure_013` vorher und nachher, Ergebnis ins Design.

## Tests

- Rust, je Betriebssystem: langer Name, erweiterte Attribute (überspringen, wenn das Dateisystem keine kann),
  Hardlink, Erstelldatum; Windows in der CI: Datenstrom und „versteckt“ bleiben.
- Abbruch mitten im Schreiben an Ort und Stelle: der neue Inhalt liegt vollständig daneben.

## Akzeptanzkriterien

- Eine Datei mit 255 Bytes langem Namen lässt sich speichern.
- Eine Datei mit Finder-Tag hat das Tag nach dem Speichern noch (mit `xattr` geprüft).
- Nach dem Speichern einer Datei mit zwei Namen zeigen beide den neuen Inhalt.
- `docs/architecture.md` sagt je Betriebssystem, was erhalten bleibt und was nicht.
