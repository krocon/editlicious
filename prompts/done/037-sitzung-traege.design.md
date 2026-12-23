# Design 037: Sitzung wiederherstellen, ohne alles zu laden

> Prompt: [037-sitzung-traege.md](037-sitzung-traege.md) (Durchsicht vom 23.12.2026, Punkt 7). Stand 23.12.2026.

## Vorher gemessen

`node scripts/app-e2e.mjs measure-session 300 1000` – echte App (Debug-Build, M-Mac), drei Dateien in
`session.json`, die dritte aktiv; Zeit vom Start des Prozesses, bis die aktive Datei geladen und aktiv ist, und
der Speicher des Prozesses danach:

| Sitzung | vorher | jetzt |
|---|---|---|
| 3 × 300 MB | 12,7 s · 3 geladen · 1 140 MB | 4,9 s · 1 geladen · 473 MB |
| 3 × 1 GB | 78,0 s · 3 geladen · 3 472 MB | 13,9 s · 1 geladen · 1 251 MB |

Die Zahlen sind die des Debug-Builds (die Engine lädt im Release-Build 1 GB in 0,6 s; der Release-Build lässt sich
neben einer laufenden Instanz nicht starten). Das Verhältnis ist die Aussage: Zeit und Speicher hängen jetzt an
einer Datei, nicht an dreien. Die 78 s vorher enthalten Speicherdruck (3,5 GB im Debug-Build).

## Entscheidungen

- **E1 Ein Tab ist geladen oder nicht – und der Compiler weiß es.** `OpenDoc` ist eine Vereinigung:
  `LoadedDoc { loaded: true, id, info, … }` und `PendingDoc { loaded: false, id, path, name, … }`. Ein Tab ohne
  Text hat kein `info`; wer `d.info` anfasst, ohne `d.loaded` gefragt zu haben, übersetzt nicht. Beim Umbau hat der
  Compiler so jede Stelle gezeigt (Store, Tab-Leiste, Menü, Tests). Für das, was beide haben: `docName`, `docPath`,
  `docDirty`. Die Kennung eines nicht geladenen Tabs ist negativ – nie eine der Engine.
  *Verworfen:* ein `info` mit Platzhalterwerten und einem Kennzeichen – der Zustand ließe sich übersehen.
- **E2 `activeId` zeigt immer auf ein geladenes Dokument.** Ein Tab wird erst geladen und dann aktiv; bis dahin
  bleibt das bisherige Dokument auf dem Schirm, der Ladebalken läuft. Editor, Aufzeichnung und KI-Steuerung, die
  `activeId` als Kennung der Engine benutzen, bleiben unberührt.
- **E3 Namen und „gibt es die Datei noch?“ in einem Aufruf:** `file_names(paths) → [{ name, exists }]` (nur ein
  Blick auf den Verzeichniseintrag, `spawn_blocking`). `session.json` bleibt, wie es ist – ein Name darin könnte
  veralten und wäre abgeleitete Information. Dateien, die es nicht mehr gibt, bekommen beim Start keinen Tab und
  eine Meldung („Seit der letzten Sitzung nicht mehr da: …“) – wie bisher, nur ohne Ladeversuch. Verschwindet eine
  Datei danach, kommt die Meldung beim Aktivieren, und der Tab geht.
- **E4 Laden beim ersten Aktivieren** (`loadPending`/`fill`): Klick, `file.next`/`file.prev`, `file.switch.N`,
  dieselbe Datei noch einmal öffnen (Dialog, Drag & Drop, „Pfad öffnen …“, zuletzt benutzt – derselbe Tab, kein
  zweiter), Öffnen durch die KI. Geladen wird mit dem, was in der Sitzung entschieden war (Kodierung, „als Text“,
  032 E7); danach Cursor, Scrollstand und Marker wie bisher. Sieht die Datei inzwischen nicht mehr nach Text aus,
  kommt die Rückfrage jetzt beim Aktivieren (vorher: stille Meldung beim Start).
  Fortschritt wie beim Öffnen; einen Abbruch in der Oberfläche gibt es beim Öffnen nicht und hier auch nicht.
- **E5 Weiterwechseln während des Ladens:** Der zuletzt gewünschte Tab gewinnt (`wanted`). Das Laden des
  übergangenen läuft zu Ende – er ist da, wenn man zurückkommt –, wird aber nicht mehr aktiviert. Ein zweiter
  Klick auf einen ladenden Tab lädt nicht doppelt. `file.next` zählt vom gewünschten Tab weiter. Wird ein ladender
  Tab geschlossen, schließt das Laden seine Sitzung in der Engine selbst wieder.
- **E6 Scheitert die aktive Datei der Sitzung**, wird der nächste Tab geladen, der sich laden lässt; gibt es
  keinen, ein leeres Dokument.
- **E7 Über alle Dokumente:** `persist()` schreibt einen nie geladenen Tab so zurück, wie er kam (Pfad, Cursor,
  Scrollstand, Marker, Kodierung); `checkDisk()`, `saveAll()` überspringen ihn; `close()` schließt ihn ohne zu
  laden; `closeAll()` lädt keinen Nachbarn, nur um ihn gleich zu schließen; `quit()` fragt nichts; verschieben,
  „zuletzt benutzt“, Fenstertitel und das Menü der offenen Dateien arbeiten mit Namen und Pfad beider Arten.
  Schließt man den aktiven Tab, wird der Nachbar aktiv – und dafür geladen.
- **E8 KI-Steuerung:** `list_documents` nennt nicht geladene Tabs mit `"loaded": false`, Name und Pfad, ohne
  `id`; `open_document(path)` lädt einen – die Oberfläche macht aus dem Tab das Dokument (`adopt`), kein zweiter
  Tab. Das Frontend meldet die Liste mit `mcp_set_pending`.
- **E9 Wiederherstellung (036):** Das Angebot kommt wie bisher beim Start, vor der Sitzung (die Liste der Journale
  ist billig). Ein wiederhergestelltes Dokument ist geladen und aktiv; die Dateien der Sitzung bleiben dann alle
  ungeladen, auch die dort als aktiv vermerkte.
- **E10 Kommandozeile und „Öffnen mit“** laden wie bisher sofort.
- Kein neuer Schalter, kein neues sichtbares Element: ein nicht geladener Tab sieht aus wie jeder andere.

## Tests

- Store (`documents.store.spec.ts`, 11 neue Fälle): genau ein `open` beim Start; Laden bei Klick, Schritt und
  Nummer; Weiterwechseln während des Ladens; fehlende Dateien beim Start und beim Aktivieren; aktive Datei nicht
  lesbar; `session.json` unverändert für nie angesehene Tabs; Beenden, alles speichern, schließen, alles schließen
  ohne Laden und ohne Frage; dieselbe Datei noch einmal öffnen und Öffnen durch die KI; verschieben und Titel;
  Kommandozeile. Zwei ältere Tests (Sitzung mit Cursor; gemerkte Kodierung) beschreiben jetzt das neue Verhalten.
- `mcp.store.spec.ts`: die Liste der nicht geladenen Tabs geht an die KI-Steuerung und schrumpft, wenn die KI
  einen öffnet.
- Rust: `file_name_of` (Unicode, fehlend, Ordner, relativ), `list_documents` mit nicht geladenen Tabs, Vertrag
  (`FileName`).
- Ende-zu-Ende `scripts/app-e2e.mjs 037`: vier Dateien in der Sitzung, Start (eine geladen), `file.next`,
  Öffnen durch die KI, Beenden ohne Frage; `session.json` vorher und nachher verglichen.

## Offen / für Marc

- Die Messung „vorher/jetzt“ im Release-Build und mit dem Fenster im Blick (erster Frame) ist nicht gemacht – die
  Zahlen oben messen, wann die Engine die aktive Datei hat.
- Ein Ladevorgang lässt sich in der Oberfläche weiterhin nicht abbrechen (weder beim Öffnen noch beim
  Aktivieren); `cancel_load` gibt es, kein Bedienelement ruft es.
