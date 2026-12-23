# CLAUDE.md – editlicious (Tauri)

> Leitfaden für Claude (und Menschen) zur Arbeit an **editlicious**: einem ruhigen, tastaturgesteuerten Texteditor
> für macOS, Windows und Linux, der **sehr große Dateien** (Millionen Zeilen, Zeilen mit Millionen Zeichen) öffnet
> und bearbeitet.
> Autor: Marc Kronberg · Repo: https://github.com/krocon/editlicious · MIT
>
> Neuauflage des Java/Swing-Editors **editlicious** (`~/IdeaProjects/java-k-editor/Editor`, fachliche Vorlage,
> `docs/legacy-analysis.md`) als Tauri 2 + Angular 22 (zoneless, Signals) + Rust. Architektur wie
> **comic-commander-tauri** und **files-and-folders-tauri** (gleicher Autor, MIT, öffentlich auf GitHub).

---

## 1. Stand

- Prompt-Liste und Status: `prompts/README.md`; Auftrag: `prompts/000-start.md`; Regeln: `prompts/000-arbeitsweise.md`.
- 026–030 sind die Erweiterungen der Web Component für Schema Commander (dort `prompts/editlicious/` E1–E5).
- Wachsende Dateien (038): `refresh_document` statt `disk_state` beim Fensterfokus; „folgen“ hält die Engine
  (`SetFollow`, `Frame.follow`, schreibgeschützt), die Uhr läuft in Rust (`follow.rs`, Ereignis `file-refreshed`) –
  **keine Timer in der WebView für etwas, das auch bei verdecktem Fenster laufen muss** (macOS drosselt sie).
- 032–041 stammen aus der Durchsicht vom 23.12.2026 (belegte Fehler, Datensicherheit, große Dateien,
  Barrierefreiheit, Tests, Pipeline) und sind **alle erledigt** (23.12.2026). Offen für Marc: auf npm veröffentlichen
  (034), mit VoiceOver/NVDA prüfen (`docs/screenreader-check.md`, 040), Dependabot-Pull-Requests zusammenführen (041).
- Erledigte Prompts samt Design-Dokument liegen in `prompts/done/`; Kürzel wie „002 E4“ in Code und Doku verweisen auf
  Entscheidungen dort.
- **Arbeitsweise (Marc, 26.10.2026):** Prompts selbständig nacheinander, nach jedem Prompt Commit + Push auf `main`.

## 2. Befehle (Root, pnpm 10 via `packageManager`, Node ≥ 22.22.3, Rust stable ≥ 1.93)

| Zweck | Befehl |
|---|---|
| Install | `pnpm install` |
| App starten (Dev) | `pnpm tauri dev` (Angular-Dev-Server auf **Port 1440** + Fenster) |
| Nur Frontend im Browser | `pnpm start` (kein Backend → Browser-Modus mit In-Memory-Dokumenten ab 002) |
| Frontend-Tests | `pnpm test` (Vitest + jsdom über `ng test`), `pnpm test:watch` |
| Lint / Format | `pnpm lint`, `pnpm format`, `pnpm format:check` |
| Frontend-Build | `pnpm build` |
| Einbettbare Komponente | `pnpm build:element` (→ `dist/element/editlicious-editor/`, `site/embed/lib/`), danach `pnpm element:e2e` (Playwright: Start von eigener/fremder Origin und mit strenger CSP in Chromium, Firefox, WebKit, dann die Demo-Seite; Browser einmalig mit `pnpm exec playwright install chromium firefox webkit`) und `pnpm element:pack` (npm-Paket prüfen); `pnpm npm:status` vergleicht npm mit `package.json`; `pnpm host-theme` nach Änderungen an `src/styles.css` |
| Rust | `pnpm rust:fmt`, `pnpm rust:lint` (clippy `-D warnings`), `pnpm rust:test` (ganzer Workspace inkl. `ed-core`) |
| Messungen | `cd src-tauri && cargo test -p ed-core --release -- --ignored --nocapture measure_` (`ED_MEASURE_MB=100` für einen kurzen Lauf, `ED_MEASURE_LIMITS=1` mit Grenzen) |
| Vertrag Rust ↔ TS | `pnpm contract:update` nach jeder DTO-Änderung (schreibt die Beispiele neu), dann `pnpm check` |
| Zufallstests, viele Fälle | `cd src-tauri && cargo test -p ed-core --release -- --ignored random_many random_journals_many` |
| Alles prüfen | `pnpm check` |
| Release | `pnpm version:set X.Y.Z`, `pnpm release:notes`, `pnpm notices` + `pnpm licenses:report` (nach Abhängigkeitsänderungen!); Pipeline testen: Workflow „Release“ Modus `dry-run` (kein Release) – Ablauf `docs/release.md` |
| Webseite | `pnpm site:test`; Demo-Engine `pnpm site:demo` (braucht wasm32-Ziel; `wasm-opt` lokal freiwillig, in der CI Pflicht – `scripts/install-wasm-opt.sh`) bzw. Workflow „Site demo“ |
| Pipeline | Fremde Actions nur auf einen Commit festgelegt (`uses: …@<40 Hex> # Version`), Rechte am Job, `persist-credentials: false` – `scripts/workflows.test.mjs` prüft es; Schwachstellen: Job „Weekly (known vulnerabilities)“ (`cargo audit`, `pnpm audit --prod`), Ausnahmen in `src-tauri/.cargo/audit.toml`; Dependabot öffnet montags Pull Requests (`docs/release.md`) |
| Video rendern | `editlicious render <skript> -o out.mp4 …` bzw. `cargo run -p ed-video --release -- …`; Golden-Images neu: `UPDATE_GOLDEN=1 cargo test -p ed-video` |
| MCP-Sidecar | `pnpm mcp:dev` (Debug neben der Debug-App), `pnpm mcp:build [triple]` (Release nach `src-tauri/binaries/`) |
| Debug-App ohne Bundle | `pnpm tauri build --debug --no-bundle` → `src-tauri/target/debug/editlicious` |
| Ende-zu-Ende in der echten App | nach Debug-Build und `pnpm mcp:dev`: `node scripts/app-e2e.mjs [NNN]` – eigener leerer Home-Ordner, steuert die App über den MCP-Sidecar; läuft neben einem geöffneten editlicious (`EDITLICIOUS_E2E`, nur Debug-Builds) |
| Icons neu erzeugen | `pnpm tauri icon src-tauri/icons/source/app-icon.svg -o src-tauri/icons` (danach `android/`, `ios/` löschen) |

## 3. Layout

```
src/                          Angular 22 (zoneless, Signals, OnPush, Standalone)
  styles.css                  Design-Tokens light/dark (einzige Stelle für Farben/Größen), Editor-Tokens --ed-*;
                              Farb-Tokens = öffentlicher Vertrag der Web Component (026): neue in die
                              README-Tabelle des Pakets und ggf. in den `scheme="none"`-Block
  app/app.ts, app.config.ts   Root + Fassaden-Bindung
  app/core/backend/call.ts    einzige Stelle mit invoke() (+ isTauri-Prüfung, Fehler → FsError)
  app/core/errors/            FsError, toFsError, describeFsError (Codes = Rust error.rs)
  app/core/about/             AppInfo, AboutApi
  app/core/backend/desktop.ts DESKTOP-Token (Tauri da?)
  app/core/editor/            EditorApi (open, editor_command → Frame, save …), DTOs = Rust editor/model.rs
  app/core/actions/           Aktionen (aus comic-commander 008): action-catalog (Ids, Kontexte global/editor,
                              Editor-Aktionen mit Engine-Befehl), keymap.{base,mac,other}.json, ActionService,
                              KeyboardDispatcher (der eine keydown-Listener), shortcut, platform (OS-Token)
  app/core/workspace/         WorkspaceApi: Dateidialoge, session.json, Titel, Schließen, Drag & Drop
  app/features/editor/        EditorView (zeichnet Frames, Scrollleisten, Maus, IME-Textfeld, registriert die
                              Editor-Aktionen)
  app/features/documents/     DocumentsStore (offene Dateien, Öffnen/Speichern/Schließen, Sitzung, Änderungen von
                              außen, Beenden, Angebot nach einem Absturz – 036; „Dem Dateiende folgen“ und
                              Zeilen in ein neues Dokument – 038), TabBar. Ein Tab ist `LoadedDoc`
                              oder `PendingDoc` (Datei der Sitzung, noch nicht geladen – 037): vor `d.info` immer
                              `d.loaded` fragen oder `docName`/`docPath`/`docDirty` nehmen; `activeId` zeigt nur
                              auf geladene
  app/features/find/          FindStore (Muster, Optionen, Verlauf), FindBar, GotoBar
  app/shared/ask/             AskService + AskDialog (Fragen als Promise)
  app/shared/pick/            PickService + PickDialog (filterbare Auswahl: Sprache, später Encoding)
  app/core/menu/              MenuApi (set_app_menu, menu-action), KeymapApi (keymap.json)
  app/features/menus/         menu-model (rein), MenuService (nativ/HTML), MenuBar (APG, versteckt bis Alt),
                              CommandPalette, ShortcutsDialog, ChromeStore (F1, Menüleiste, Vollbild)
  app/core/recording/         RecordingApi (Aufnahme starten/stoppen/speichern, prüfen, abspielen, steuern)
  app/features/recording/     RecordingStore (record.*-Aktionen, Wiedergabe-Zustand, gepushte Frames), Texte
  app/core/mcp/               McpApi (KI-Steuerung an/aus, Aktionen/aktives Dokument melden, Ereignisse)
  app/features/mcp/           McpStore (führt aus, was die KI verlangt: Tabs, Aktionen, Wiedergabe, Status)
  app/features/about/         About-Dialog
  app/embed/                  einbettbare Komponente (025): EditliciousEditor (`<ed-editor>`, Shadow DOM),
                              WasmEditorApi + Engine-Worker, EmbeddedSettings, BrowserClipboard,
                              ProviderCompletion (Vorschläge der Seite, 028), positions (1-basierte Positionen),
                              host-theme.css (generiert aus styles.css – nie von Hand ändern)
  element.ts                  Custom Element `<editlicious-editor>` (@angular/elements), Ziel `element`
  app/core/i18n/              translatable(), Sprache (Signal), System-Sprache, catalogs.spec (Vollständigkeit)
  app/core/settings/          Settings-DTO (= Rust settings.rs), SettingsApi
  app/features/settings/      SettingsStore (laden, sofort anwenden, gebündelt speichern, Zoom), SettingsDialog
  app/shared/dialog/          Modal (Fokusfalle, Esc), DialogService (aus comic-commander/files-and-folders)
  testing/                    Fakes – nie im Produktivcode importieren; contract/ = Vertragstests (035):
                              *.samples.ts von Rust erzeugt (nie von Hand ändern), requests.samples.ts von Hand
public/                       favicon.png, logo.svg (Schriftzug, Yellowtail-Pfade), icon.svg (App-Icon)
src-tauri/                    Rust (Tauri 2), Crate `editlicious`, Lib `ed_lib`
  src/lib.rs                  Modulübersicht, Builder, Commands
  src/commands.rs             dünne Command-Schicht, Test command_rules
  src/app_menu.rs             natives macOS-Menü aus dem Frontend-Modell (ohne vordefiniertes Edit-Menü)
  src/keymap_file.rs          keymap.json laden
  src/session_file.rs         session.json (offene Dateien, zuletzt benutzt, Tab-Modus)
  src/recovery.rs             Wiederherstellung nach einem Absturz (036): Journal-Datei je geändertem Dokument im
                              Datenordner der App (`recovery/`), Sperrdatei je Instanz, Angebot beim Start
  src/settings.rs             settings.json (Einstellungen, nachsichtig laden, Werte begrenzen)
  src/user_words.rs           eigene Wortlisten words/*.txt für die Vervollständigung (023)
  src/export.rs               „Als Video exportieren …“ (Thread, Fortschritt, Abbruch)
  src/follow.rs               Uhr von „Dem Dateiende folgen“ (038): je Sekunde ein Blick auf jede Sitzung, die folgt
  src/mcp.rs                  KI-Steuerung: Brücken-Server (127.0.0.1 + Token) und Werkzeuge auf den Sitzungen
  src/playback.rs             Aufnahmen/Skripte lesen und speichern, Wiedergabe-Thread (Frames über Channel)
  src/model.rs                DTOs der App (serde camelCase); `document`, `error` kommen aus ed-core
  core/                       Crate `ed-core` (Workspace-Mitglied): Editor-Engine ohne Tauri
    src/error.rs              FsError { code, message, path }
    src/contract.rs           Hilfen der Vertragstests Rust ↔ TypeScript (035); contract_tests.rs, random_tests.rs
                              und measure.rs sind Tests (`cfg(test)`)
    src/document/             journal (Journal ungespeicherter Änderungen: Format, Schreiben, Dokument daraus
                              neu bauen – 036), tail (das neue Ende einer gewachsenen Datei anhängen, ohne sie
                              neu zu lesen – 038),
                              Rope, load (Encoding/BOM/Zeilenenden, UTF-16 ohne BOM, NUL-Bytes, Raten an der
                              ersten Nicht-UTF-8-Stelle – 032), save (atomar, kurzer Temp-Name, bei Hardlinks an
                              Ort und Stelle – 033), meta (was an einer Datei hängt: Attribute, ACL, Erstelldatum,
                              `ReplaceFileW`; je Plattform hinter `cfg`), history (Undo), registry, model
    src/highlight.rs          Syntax-Hervorhebung (syntect, Checkpoints, Hintergrund-Aufholen, Stilklassen)
    src/search.rs             Suchen/Ersetzen in Zeilenblöcken (regex), Zählen auf Schnappschuss, Zeilen mit/ohne
                              Treffer als neuer Text (038)
    src/editor/               Sitzung (Cursor, Befehle, Scroll, Frames), layout (Zellen, Grapheme), words,
                              ops (Sortieren, Groß/klein, Zeilen, Blockauswahl, mehrere Cursor, Marker),
                              recording (*.edrec.jsonl), script (*.edscript), playback (Zeitachse, Tempo),
                              colors (Farbwerte erkennen/umrechnen), expand (Doppelklick-Auswahl wächst),
                              hints (Rechenausdruck am Caret, Hinweis und Vorschläge),
                              complete (Wort-Vervollständigung: Präfix, Kandidaten, Lexikon),
                              snippet (Textbausteine: Parser, Platzhalter-Modus – 030), deco (Markierungen
                              von außen – 029), track (Positionen wandern über das Änderungsprotokoll),
                              comment (Zeilenkommentar umschalten, Zeichen je Sprache – 031),
                              format (JSON/XML formatieren und verdichten: reine Funktionen über die Stücke
                              des Ropes, ohne Baum und Rekursion – 039; Fälle in testdata/format.cases.json,
                              `UPDATE_FORMAT_CASES=1` schreibt sie neu)
    lexicon/*.txt             Wortlisten je Sprache für die Vervollständigung (023)
    src/math.rs               Rechen-Parser (Vorlage MathParser): Rangfolge, Funktionen, Zahlenformate
    testdata/document.cases.json  datengetriebene Bearbeitungsfälle; math.cases.json Rechenfälle
  mcp/                        Crate `ed-mcp` (Workspace): MCP-Sidecar `editlicious-mcp` (stdio), Tools, Brücke
  video/                      Crate `ed-video` (Workspace): Video-Export (Zeitachse, Rasterizer, Farben aus
                              src/styles.css, ffmpeg/PNG, CLI `editlicious render`), fonts/, testdata/ (Golden-Images)
  tauri.sidecar.conf.json     nur im Release: Sidecar als `bundle.externalBin` (`pnpm mcp:build` vorher)
  src/fs_atomic.rs, config_file.rs  atomar schreiben / Konfig laden (aus files-and-folders)
  icons/source/app-icon.svg   Quelle des App-Icons
  tauri.windows.conf.json, windows/open-with.nsh   Windows: „Öffnen mit“ per NSIS-Hook statt Standard-Zuordnung
  linux/editlicious.desktop   .desktop-Vorlage (Exec mit %F, MimeType text/plain)
docs/                         architecture.md (Entscheidungen, Commands, Abhängigkeiten), legacy-analysis.md,
                              screenreader-check.md (Prüfliste für VoiceOver/NVDA und Eingabemethoden – 040),
                              scripts.md (Aufnahmen und Tipp-Skripte), mcp.md (KI-Steuerung),
                              completion.md (Vervollständigung, eigene Wortlisten) – für Nutzer
packages/editlicious-editor/  npm-Paket des Elements: package.json-Vorlage, Typen (.d.ts), README (025 E14)
prompts/                      Feature-Prompts (Index README.md), done/
site/                         Werbe-Webseite (index.html, funktioniert ohne JS; i18n.js schaltet nur die Sprache)
                              + demo/ (Engine als WebAssembly, pkg/ vom Workflow)
                              + embed/ (Beispielseite mit zwei `<editlicious-editor>`, lib/ von `pnpm build:element`)
  src-tauri/wasm/             Crate `ed-wasm` (wasm-bindgen-Bindung von ed-core, außerhalb des Workspaces)
```

## 4. Architekturregeln (verbindlich)

- **Rust ist die Editor-Engine, die UI rendert nur** (Marc, 26.10.2026; Design 002 E13): Text (Rope), Carets,
  Auswahl, Navigation, Bearbeitungsbefehle, Scrollstand und Layout in Zellen leben im Crate `ed-core`
  (`src-tauri/core`, ohne Tauri, WASM-fähig). Die UI übersetzt Eingaben in Befehle und zeichnet Frames (sichtbare
  Zeilen bzw. Spaltenfenster). Nichts, was proportional zur Dateigröße ist, geht über die IPC-Grenze – auch nicht
  beim Kopieren großer Auswahlen, Suchen oder Sortieren. Ausnahme: IME-Komposition bis zum Abschluss.
- **Angular bleibt die UI** (Entscheidung 26.10.2026): WebAssembly nur für die Webseiten-Demo und die einbettbare
  Komponente (025, A11); die Desktop-App nutzt die Engine nativ (große Dateien, Threads, kein 4-GB-Limit, kein
  Kopieren der Datei über die Brücke). Die Editor-Ansicht bleibt mehrinstanzfähig: Einstellungen über
  `ViewSettings`, Desktop-Teile über `EDITOR_*`-Tokens (`features/editor/editor-host.ts`), nichts auf `document`.
- **Frontend ruft das Backend nur über typisierte Fassaden** (`AboutApi`, `DocumentApi` …, in `app/core/`);
  `invoke()` steht nur in `core/backend/call.ts`. Tests und der Browser-Modus ersetzen die Fassade.
- **DTO-Vertrag**: Rust `model.rs` ↔ TS `*.models.ts` von Hand synchron – und geprüft (035): Rust schreibt je DTO
  ein Beispiel als TypeScript (`src/testing/contract/*.samples.ts`, `satisfies` den Typ), das Frontend schreibt
  alles, was es schicken kann, nach `src-tauri/core/testdata/contract/requests.json`. Ablauf: DTO ändern →
  `pnpm contract:update` → `pnpm check`; ein neuer DTO oder `Command` bekommt ein Beispiel
  (`core/src/contract_tests.rs`, `src/contract_tests.rs`, `src/testing/contract/requests.samples.ts`).
  Fehler immer als `FsError { code: snake_case, message, path }`; neue Codes in `error.rs`, `fs-error.ts` und
  `describeFsError()`. Im UI nie Rusts `message` zeigen.
- **Pfade sind opake Strings** aus dem Backend; kein Split/Join mit `/` oder `\` im Frontend.
- **Zustand**: Signals; Stores je Ansicht ohne `providedIn: 'root'`; Globales in Root-Services. `OnPush` überall,
  kein zone.js. Veraltete Antworten verwerfen (Revision/Sequenz).
- **Commands nie synchron**: `async fn` + `spawn_blocking` für blockierende Arbeit (`command_rules`-Test). Logik in
  reinen Modulen ohne Tauri, Command-Schicht dünn. Lange Arbeit mit Fortschritt über `tauri::ipc::Channel` + Abbruch.
- **Speichern ist heilig**: atomar (Temp-Datei + rename), Rechte erhalten, Symlinks auflösen, nie halb geschriebene
  Dateien; Encoding, BOM und Zeilenende bleiben wie geladen, außer der Nutzer ändert sie. Was sonst an der Datei
  hängt (Eigentümer, erweiterte Attribute, ACL, Erstelldatum, Hardlinks), bleibt ebenfalls – Tabelle je
  Betriebssystem in `docs/architecture.md` („What saving keeps“); wer das Speichern ändert, hält sie aktuell.
- **Wiederherstellung (036)**: Der Text ändert sich nur in `Document::apply_raw` und `rewrite_breaks` – wer einen
  weiteren Weg baut, muss ihn auch ins Journal schreiben (`journal::Record`), sonst passt das Journal nicht mehr zum
  Text (die Zufallstests `random_journals_*` merken es). Einzige Ausnahme: `refresh_from_disk` (038) hängt das neue
  Ende einer gewachsenen Datei an – nur bei unverändertem Dokument, dann ist die Datei selbst die Basis. Die Sicherungen enthalten Text des Nutzers: nie loggen,
  nie über IPC, nur im Ordner `recovery`.
- **Sicherheit**: keine Tauri-Plugins mit breitem Dateisystem- oder Shell-Zugriff für die WebView; Dialoge nur über
  die Rust-API; CSP strikt (`style-src 'unsafe-inline'` wegen Angulars Laufzeit-Styles). Dateiinhalte nie loggen.
- **Tastatur nur über Aktionen** (seit 004): jede Funktion ist eine Aktion in `action-catalog.ts` (Editor-Aktionen
  tragen ihren Engine-Befehl), Kürzel stehen in `keymap.*.json`, der einzige globale `keydown`-Listener ist der
  `KeyboardDispatcher`. Widgets mit eigener Tastatur nach APG (Tabs, Menüs) behalten Element-Handler und rufen
  `preventDefault`.
- **Wenig Ablenkung**: neue sichtbare Bedienelemente nur mit Begründung; Funktionen gehören in Aktionen,
  Befehlspalette und (ausblendbares) Menü.
- **Neue Abhängigkeiten** (npm oder crates) nur mit kurzer Begründung in `docs/architecture.md`. Ändern sich die
  Abhängigkeiten von `ed-core`, auch `src-tauri/wasm/Cargo.lock` nachziehen (eigener Workspace; `pnpm wasm:lock`
  in `pnpm check` meldet den Rückstand, `cargo metadata --manifest-path src-tauri/wasm/Cargo.toml` behebt ihn). Keine
  UI-Frameworks; Styling mit CSS (natives Nesting) + Tokens aus `src/styles.css` – kein SCSS.
- **Texte** nur aus Katalogen (`*-texts.ts` über `translatable()` aus `core/i18n`, Englisch = Quelle, Deutsch
  daneben; Aktionsnamen deutsch in `action-catalog.de.ts`). `catalogs.spec.ts` prüft Vollständigkeit.
- **Barrierefreiheit**: sichtbarer Fokus, alles per Tastatur, Dialoge mit `role="dialog"`/`aria-modal` und
  Fokusfalle, Live-Region für Statusmeldungen, Kontraste in light und dark. Das Eingabefeld der Editor-Ansicht
  hält für Screenreader die Zeile des Cursors (040, `Frame.mirror`, `features/editor/field-input.ts`): Eingaben
  kommen aus dem, was sich im Feld geändert hat – nie wieder `el.value` als „das Getippte“ lesen; geschrieben wird
  das Feld nur, wenn kein Befehl unterwegs und keine Komposition offen ist. Prüfliste: `docs/screenreader-check.md`.

## 5. Tests & Verifikation

- **Rust**: Unit-Tests neben dem Code (`#[cfg(test)]`), Dateisystem mit `tempfile`; Unicode (Emoji, CJK,
  kombinierende Zeichen), alle Zeilenenden, BOMs, Legacy-Encodings, große Dateien (ignored-Tests mit Messung).
  Zufallstests (`core/src/random_tests.rs`, 035) laufen mit: ein Fehlschlag nennt den Startwert
  (`ED_RANDOM_SEED=<n>` wiederholt ihn); ein neuer Engine-Befehl kommt in `random_command`. Wöchentlich in der CI:
  `random_many` und der Messlauf mit Grenzen (`ED_MEASURE_MB=100 ED_MEASURE_LIMITS=1 … measure_013`).
- **Angular**: Vitest (`*.spec.ts` neben dem Code), Stores und Komponenten mit Fakes/In-Memory-Dokumenten.
- **Ende-zu-Ende**: echte App starten und die Akzeptanzkriterien durchspielen; Testdateien per Generator, nie in
  echten Nutzerdaten schreiben. `scripts/app-e2e.mjs` macht das je Prompt als Szenario (über MCP, ohne Klicks);
  Rückfragen und Auswahllisten decken die Frontend-Tests ab.
- Jeder Bugfix bekommt zuerst einen roten Test.

## 6. Git & Zusammenarbeit

- **Commits direkt auf `main`, Pushen erlaubt** (Marc, 26.10.2026) – Conventional Commits (`feat:`, `fix:`,
  `docs:`, `test:`, `chore:`), nach jedem Prompt mit grünem `pnpm check`.
- Kein Force-Push, kein `git reset --hard`, keine Releases ohne ausdrückliche Anweisung.

## 7. Lizenzen & Referenzen

- Eigene Lizenz: **MIT**.
- **comic-commander-tauri**, **files-and-folders-tauri** (MIT, gleicher Autor): Code darf übernommen werden – mit
  Herkunftsvermerk im Modulkopf und den zugehörigen Tests.
- Schriftzug im Logo: Pfade aus *Yellowtail* (Astigmatic, Apache License 2.0 – google/fonts `apache/yellowtail`; Text in THIRD-PARTY-NOTICES.txt).

## 8. Arbeitsumgebung für Claude (Remote-Sitzung)

- Das Repo liegt auf Marcs Mac (`~/dev.nosync/editlicious`). Sitzungen laufen entweder dort (lokal: alles direkt,
  Ende-zu-Ende mit `scripts/app-e2e.mjs`) oder in der **Cloud-Umgebung** (Klon über `add_repo` mit Schreibrecht;
  Push auf `main` funktioniert, Stand 26.10.2026) – die folgenden Punkte gelten für die Cloud.
- Die Vorlage liegt auf dem Mac (`~/IdeaProjects/java-k-editor/Editor`) – per `device_bash` lesen. Die
  Schwesterprojekte sind öffentlich: `git clone --depth 1 https://github.com/krocon/comic-commander-tauri`.
- Container einrichten: `apt-get install -y libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev
  librsvg2-dev librsvg2-bin xdotool imagemagick xvfb`, `pnpm install`, `cd src-tauri && CARGO_INCREMENTAL=0 cargo build --tests`.
- Ende-zu-Ende: `pnpm tauri build --debug --no-bundle`, `Xvfb :99 &`, `DISPLAY=:99 src-tauri/target/debug/editlicious &`,
  Screenshot `DISPLAY=:99 import -window root shot.png`; `GTK_THEME=Adwaita:dark` schaltet dunkel. `xdotool type`
  kann keine Mehrbyte-Zeichen – solche Texte per Datei.

## 9. Promo-Webseite (`site/`) synchronisieren

- Die Promo-Webseite liegt in diesem Repo unter `site/` und wird auf `krocon.de` über das lokale Astro-CV-Projekt unter
  `/Users/marckronberg/dev.nosync/astro-krocon-de/public/products/editlicious/` ausgeliefert.
- **Pflicht bei jeder Änderung an `site/`:** Nach Änderungen an der Webseite in diesem Repo (und ggf. `pnpm site:test`
  bzw. `pnpm site:demo`) den Inhalt von `site/` als Kopie nach
  `/Users/marckronberg/dev.nosync/astro-krocon-de/public/products/editlicious/` synchronisieren (sofern der Zielpfad lokal
  vorhanden ist), z. B. mit
  `rsync -a --delete site/ /Users/marckronberg/dev.nosync/astro-krocon-de/public/products/editlicious/`.
