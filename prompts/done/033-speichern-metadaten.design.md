# Design 033: Speichern – lange Dateinamen, Metadaten und Hardlinks erhalten

> Prompt: [033-speichern-metadaten.md](033-speichern-metadaten.md) (Durchsicht vom 23.12.2026, Punkte 2 und 6).
> Stand 23.12.2026.

## Befund (nachgestellt)

`core/src/document/save_tests.rs` gegen das alte `write_file` (macOS, APFS): 9 von 10 Tests rot – lange Namen
(`File name too long`), erweiterte Attribute, Resource Fork, „versteckt“ und ACL, Erstelldatum, Hardlink. Dazu ein
Fund, der im Prompt nicht stand: auch die **Gruppe** ging verloren (die neue Datei bekam die Gruppe des Ordners).
Nur der Modus blieb.

## Entscheidungen

- **E1 Temp-Name** (`save::temp_name`): `.<Anfang des Namens>.editlicious-<pid>-<n>.tmp`. Vom Dateinamen bleiben
  höchstens 40 Bytes, an einer Zeichengrenze gekürzt (führende Punkte fallen weg) – der Name ist damit höchstens
  rund 80 Bytes lang, egal wie lang die Datei heißt, bleibt je Aufruf eindeutig (Prozess-ID und Zähler), liegt
  weiter im Zielordner und sagt weiter, wessen Rest er ist.
  `fs_atomic::write_atomic` bleibt, wie es ist: nur für die eigenen Dateien der App (`settings.json`,
  `session.json`, `mcp.json` …) mit kurzen Namen; im Modulkopf festgehalten.
- **E2 Übergabe vor dem Ersetzen** (`meta::carry_over`, neues Modul `document/meta.rs`, je Plattform hinter
  `cfg`): Die fertige Temp-Datei bekommt, was an der alten hängt – Eigentümer und Gruppe (`chown`, danach die
  Rechte), erweiterte Attribute (alle, die sich lesen und setzen lassen; eines, das sich nicht setzen lässt, wird
  übersprungen), auf macOS dazu die Flags „versteckt“ und „nodump“ und das Erstelldatum. Nichts davon bricht das
  Speichern ab. Die macOS-Resource-Fork wird ab 1 MiB stückweise kopiert (nie ganz im Speicher).
- **E3 ACL auf macOS erst nach dem Umbenennen** (`meta::replace`): Die alte Datei wird vor dem `rename` geöffnet;
  danach kopiert `fcopyfile(…, COPYFILE_ACL)` ihre ACL vom offenen Deskriptor auf die neue. Vorher ginge es nicht:
  eine ACL „deny delete“ auf der Temp-Datei verbietet das Umbenennen und das Aufräumen (im ersten Entwurf
  gesehen). Auf Linux ist die POSIX-ACL ein erweitertes Attribut (`system.posix_acl_access`) und reist mit E2.
- **E4 An Ort und Stelle statt ersetzen** (`save::overwrite_in_place`), in drei Fällen – immer erst, wenn der neue
  Inhalt vollständig und mit `fsync` in der Temp-Datei daneben liegt:
  1. die Datei hat mehrere Namen (`nlink > 1`): alle Namen sehen den neuen Inhalt, die Inode bleibt
     (Empfehlung a des Prompts);
  2. Eigentümer oder Gruppe ließen sich auf einer neuen Datei nicht setzen;
  3. das Ersetzen ist verboten, das Schreiben nicht (`rename` → „permission denied“, z. B. ACL „deny delete“).

  Lässt sich das Ziel nicht zum Schreiben öffnen, ist nichts angefasst (Fehler wie bisher, Temp-Datei weg). Bricht
  das Kopieren danach ab, **bleibt die Temp-Datei liegen** – sie ist die einzige vollständige Kopie – und der
  Fehler ist `write_interrupted` mit ihrem Pfad. Die Statuszeile sagt: „Das Schreiben von ‹Name› brach ab – die
  Datei ist unvollständig. Alles, was gespeichert werden sollte, liegt in ‹Pfad›.“ Das Dokument bleibt geändert.
- **E5 Windows** (`meta::replace` → `ReplaceFileW` mit `REPLACEFILE_IGNORE_MERGE_ERRORS | IGNORE_ACL_ERRORS`): die
  Datei behält ACL (DACL), Attribute, Datenströme und Erstelldatum. Schlägt der Aufruf fehl (Netzlaufwerk, das ihn
  nicht kann; gesperrte Datei), folgt `rename` wie bisher – der meldet dann den Fehler oder ersetzt ohne
  Metadaten. Die Zahl der Namen kommt aus `GetFileInformationByHandle`.
- **E6 Abhängigkeiten:** `libc` (Unix) und `windows-sys` (Windows) als direkte Abhängigkeiten von `ed-core`, je
  hinter `cfg(target…)`; beide liegen schon im Baum, kein neues Crate kommt dazu. Für WebAssembly baut das Modul
  ohne beides (dort wird nichts übergeben). Verworfen: das Crate `xattr` (neu im Baum, kennt weder Resource-Fork
  in Stücken noch ACL).
- **E7 Der Sonderweg** „Ordner nicht beschreibbar → direkt überschreiben“ (`write_in_place`) bleibt unverändert.

## Was nach dem Speichern bleibt

„vorher“ = bis 1.4.1, „jetzt“ = nach diesem Prompt. ✔ bleibt · ✘ geht verloren · – gibt es dort nicht.

| | macOS vorher | macOS jetzt | Linux vorher | Linux jetzt | Windows vorher | Windows jetzt |
|---|---|---|---|---|---|---|
| Rechte (Modus) | ✔ | ✔ | ✔ | ✔ | – | – |
| Eigentümer | ✘ (wird der Schreibende) | ✔ (sonst an Ort und Stelle) | ✘ | ✔ (ebenso) | ✘ | ✔ |
| Gruppe | ✘ (die des Ordners) | ✔ | ✘ | ✔ | – | – |
| Erweiterte Attribute (Finder-Tags, `user.*`) | ✘ | ✔ | ✘ | ✔ | – | – |
| ACL | ✘ | ✔ | ✘ | ✔ (als Attribut) | ✘ (geerbte des Ordners) | ✔ |
| SELinux-Kontext | – | – | ✘ (Regel des Ordners) | ✔, wenn der Nutzer ihn setzen darf | – | – |
| „Versteckt“ | ✘ | ✔ | – (Punkt im Namen) | – | ✘ | ✔ |
| Weitere Attribute (System, Archiv) | – | – | – | – | ✘ | ✔ |
| Datenströme (`datei:strom`) | – | – | – | – | ✘ | ✔ |
| Erstelldatum | ✘ | ✔ | ✘ | ✘ (lässt sich nicht setzen) | ✘ | ✔ |
| Hardlinks (alle Namen sehen den Inhalt) | ✘ | ✔ | ✘ | ✔ | ✘ | ✔ |
| Symlink bleibt Symlink | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |

Nicht erhalten und nicht geplant: die Inode beim normalen Ersetzen (Programme, die eine Datei über ihre Inode
beobachten, sehen eine neue – wie bei jedem atomaren Speichern); unveränderliche Dateien (`uchg`, Windows
„schreibgeschützt“) lassen sich wie bisher nicht speichern.

Tests je Zeile (`save_tests.rs`): Modus, Gruppe (zweite Gruppe des Nutzers), Attribute (macOS: Finder-Tag-Attribut
und ein eigenes von 3000 Bytes; Linux: `user.*`), Resource Fork von 3 MB, „versteckt“ + ACL (macOS, zwei Einträge:
einer erlaubt das Ersetzen, einer verbietet es), Erstelldatum (macOS, Windows), Hardlink (alle), Datenstrom und
„versteckt“ (Windows), Abbruch an Ort und Stelle. Was das Dateisystem nicht kann, wird mit Hinweis übersprungen.
**Ohne Test:** Eigentümerwechsel (braucht root), POSIX-ACL und SELinux unter Linux (nur als Attribut mitkopiert),
Windows-ACL, Netzlaufwerke.

## Messung

`measure_013` (Release, M-Mac, APFS, 23.12.2026), 1 GB / 10 Mio. Zeilen, je mehrere Läufe im Wechsel:

| Schritt | vorher (3 Läufe) | jetzt (4 Läufe) |
|---|---|---|
| „save as (atomic)“ – 1 GB in eine neue Datei | 184 / 231 / 275 ms | 218 / 254 / 257 / 312 ms |
| „save in place“ – 100-MB-Zeile | 29 / 31 / 33 ms | 34 / 34 / 36 / 44 ms |
| „save“ – 1 Mio. Zeilen über die vorhandene Datei (mit Übergabe) | 15 / 19 / 31 ms | 16 / 17 / 19 / 20 ms |

Die Bereiche überlappen; die Übergabe der Metadaten (ein paar Systemaufrufe je Speichern) ist nicht messbar. Der
erste Schritt läuft ohnehin durch denselben Code wie vorher (neue Datei: nichts zu übergeben).

## Offen / für Marc

- Windows- und Linux-Zweig sind hier nur übersetzt und geprüft (`cargo clippy --target …`), gelaufen sind ihre
  Tests erst in der CI.
- Ein Linux-Dateisystem ohne `user.*`-Attribute (tmpfs älterer Kernel) überspringt den Attribut-Test.
