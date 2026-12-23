[English](../release.md) · **Deutsch** · [Français](../fr/release.md) · [Español](../es/release.md) · [Polski](../pl/release.md) · [Русский](../ru/release.md)

# Release und Distribution

> Stand: Prompt 012, übernommen aus comic-commander-tauri (Prompt 012) bzw. files-and-folders-tauri (Design 017). **Tags, Veröffentlichung und Signierung nur mit Marcs ausdrücklicher
> Freigabe.** Lizenz: **MIT** ([`LICENSE`](../../LICENSE), `license` in `Cargo.toml`/`package.json`, `bundle.license` in
> `tauri.conf.json`).

## Version – eine Quelle

| Datei | Version |
|---|---|
| `package.json` | **Quelle** (`"version"`) |
| `src-tauri/tauri.conf.json` | `"version": "../package.json"` – Tauri liest sie dort (App, Pakete, About) |
| `src-tauri/Cargo.toml`, `Cargo.lock` | Kopie, gesetzt von `scripts/version.mjs` |

```bash
pnpm version:set 0.2.0      # schreibt package.json, Cargo.toml, Cargo.lock (kein Commit, kein Tag)
pnpm version:check          # Teil von `pnpm check` und beider Workflows
```

## Die Pipeline (`.github/workflows/release.yml`, Prompt 014)

| Job | Was | Läuft |
|---|---|---|
| **Pre-flight** | Versionen gleich (und = Tag), alle `scripts/*.test.mjs`, Release Notes seit dem letzten Tag erzeugt (in die Zusammenfassung des Laufs und in den Entwurf); bei Entwurf: legt **den einen** Release-Entwurf an (oder nimmt den eines früheren Laufs) und gibt seine Id an die Paket-Jobs – legten die ihn selbst an, entstanden bei v1.3.0 zwei Entwürfe | immer |
| **Packages (macos / linux / windows)** | `pnpm notices:check`, optional Signierung, Bauen mit `tauri-action`; dann `scripts/collect-packages.mjs`: alle erwarteten Pakete da (dmg + app / msi + setup.exe / deb + rpm + AppImage), Größen und SHA-256 in der Zusammenfassung. Linux: `.deb` enthält Programm, Lizenzhinweise und `.desktop` mit `%F`/`MimeType`. macOS: App ist universal (x86_64 + arm64), Lizenzhinweise drin, Dokumenttypen mit Rang `Alternate`. Artefakt `packages-<os>` (14 Tage) | immer |
| **SHA256SUMS.txt** | eine Prüfsummendatei über alle Pakete, `sha256sum -c` geprüft; Artefakt und – bei Entwurf – am Release. Beim Entwurf aus den Dateien **am Release** gebildet (`scripts/release-sums.mjs`): `tauri-action` packt die macOS-`.app` selbst (`editlicious_universal.app.tar.gz`, andere Bytes als unser Archiv); alle anderen Pakete müssen am Release byte-gleich mit dem Bau sein | immer |

| Auslöser | Ergebnis |
|---|---|
| Actions → **Release** → Run workflow, Modus **`dry-run`** (Standard) | nur Pakete + Prüfsummen als Artefakte – **kein Tag, kein Release**. Jederzeit zum Testen der Pipeline |
| Run workflow, Modus **`draft`** | zusätzlich Release-**Entwurf** `vX.Y.Z` (Tag entsteht erst beim Veröffentlichen) |
| Tag `vX.Y.Z` pushen | Entwurf zu diesem Tag (Tag muss zu `package.json` passen) |

Veröffentlicht wird nie automatisch. Versionen `0.x` werden als Pre-release angelegt.

## Ablauf eines Releases (Checkliste)

1. `main` ist grün (Workflow **CI**: Frontend + Rust auf Linux, macOS, Windows) und ein **Probelauf**
   (`dry-run`) war grün.
2. `pnpm version:set X.Y.Z`, `pnpm check`, Commit `chore: release X.Y.Z`, pushen.
3. Release Notes ansehen: `pnpm release:notes` (Conventional Commits seit dem letzten Tag, gruppiert: Breaking,
   Features, Fixes, Performance, Doku; `chore`/`test`/`ci` ausgeblendet). Der Workflow setzt sie selbst in den
   Entwurf.
4. Tag pushen – `git tag vX.Y.Z && git push origin vX.Y.Z` – **oder** Run workflow mit Modus `draft`.
5. Pakete aus dem Entwurf installieren und starten (s. „Prüfen“), Text bei Bedarf anpassen, Entwurf veröffentlichen.
6. Webseite: Download-Tabelle („planned“ → Links auf die Release-Seite) in `site/index.html` anpassen, hochladen.

Dauer: ca. 15–25 min (macOS universal ist der langsamste Runner). Ein fehlgeschlagener Runner lässt die anderen
weiterlaufen (`fail-fast: false`); erneut starten über „Re-run failed jobs“.

## Pakete je OS (`tauri.conf.json` → `bundle`)

| OS | Pakete | Einstellungen |
|---|---|---|
| macOS | `.app`, `.dmg` (universal: Apple Silicon + Intel) | `minimumSystemVersion` **12.0**, `hardenedRuntime`, DMG-Fenster 660×400 |
| Windows | `.msi` (WiX), `-setup.exe` (NSIS) | NSIS `installMode: currentUser` (keine Admin-Rechte), Englisch/Deutsch; WebView2 per Bootstrapper; feste WiX-`upgradeCode` `0caa1787-…` (**nie ändern** – sonst ersetzt ein Update die alte Version nicht) |
| Linux | `.deb`, `.rpm`, `.AppImage` | Abhängigkeiten (`libwebkit2gtk-4.1-0`, `libgtk-3-0`) ergänzt Tauri; deb-Abschnitt `editors`; AppImage ohne GStreamer. Gebaut auf `ubuntu-22.04` (ältere glibc) |

Lokal: `pnpm tauri:build:mac` (universal, braucht `rustup target add aarch64-apple-darwin x86_64-apple-darwin`),
`pnpm tauri:build:mac:local` (nur die eigene Architektur), `pnpm tauri:build:linux`, `pnpm tauri:build:windows`.

## MCP-Sidecar (Prompt 016)

Das KI-Programm `editlicious-mcp` (Crate `ed-mcp`) gehört in jedes Paket, neben das App-Programm. Der Workflow baut es
vor `tauri-action` mit `node scripts/mcp-sidecar.mjs` (macOS: `universal-apple-darwin` per `lipo`) nach
`src-tauri/binaries/editlicious-mcp-<triple>` und baut mit `--config src-tauri/tauri.sidecar.conf.json`
(`bundle.externalBin`). Lokal: `pnpm mcp:build` und dann `pnpm tauri build --config src-tauri/tauri.sidecar.conf.json`.
Signiert wird es mit der App (macOS: im Bundle).

## Dateizuordnung („Öffnen mit editlicious“)

| OS | Wie | Wirkung |
|---|---|---|
| macOS | `bundle.fileAssociations` (Rang `Alternate`) → `CFBundleDocumentTypes` | erscheint unter „Öffnen mit“, wird **nicht** Standard. Finder schickt die Dateien als `RunEvent::Opened` – auch an die laufende App |
| Windows | Tauri-Zuordnungen **aus** (`tauri.windows.conf.json`), stattdessen NSIS-Hook `src-tauri/windows/open-with.nsh` | trägt die App unter `HKCU\Software\Classes\Applications\editlicious.exe` und in die `OpenWithList` der Endungen ein – „Öffnen mit“, ohne Notepad & Co. als Standard zu verdrängen; Deinstallation räumt auf. Das MSI trägt nichts ein |
| Linux | `fileAssociations` → `MimeType=text/plain` in der `.desktop`-Datei | im Dateimanager unter „Öffnen mit“ |

Ein zweiter Start (Windows/Linux, „Öffnen mit“ bei laufender App) reicht seine Dateien per
`tauri-plugin-single-instance` an die laufende App weiter (Ereignis `open-files`) und holt das Fenster nach vorn.
Dateien, die vor dem Start der Oberfläche ankommen, warten in Rust und kommen mit `startup_paths`.

## Lizenzhinweise und Lizenzbericht

**[`docs/licenses.md`](../licenses.md)** (`pnpm licenses:report`, aus files-and-folders `scripts/licenses.mjs`): Lizenzen aller
Crates und npm-Pakete als Übersicht. `pnpm licenses:check` (in `pnpm check`) schlägt fehl, wenn der Bericht veraltet
ist oder eine ausgelieferte Abhängigkeit nicht rein permissiv lizenziert und nicht in `REVIEWED` (mit Begründung,
heute: MPL-2.0-Crates von Tauri, unverändert genutzt) steht.

**[`THIRD-PARTY-NOTICES.txt`](../../THIRD-PARTY-NOTICES.txt)** im Repo-Wurzelordner, erzeugt mit `pnpm notices` (`scripts/notices.mjs`): die
Lizenztexte aller ausgelieferten Teile – Rust-Crates über normale Abhängigkeiten aller Zielplattformen
(`cargo metadata`), npm-Laufzeitpakete, dazu fest die Schrift **Yellowtail** (Astigmatic, Apache-2.0), aus deren
Umrissen der Schriftzug besteht (`scripts/notices/yellowtail.txt`).

Die Datei liegt in jedem Paket (`bundle.resources`). `pnpm check` und der Release-Workflow prüfen mit
`pnpm notices:check`, dass sie aktuell ist – **nach jeder Änderung an Abhängigkeiten `pnpm notices` ausführen**
und die Datei mit committen.

## Signierung und Notarisierung (vorbereitet, nicht eingerichtet)

Ohne Secrets baut `release.yml` **unsignierte** Pakete: macOS – Rechtsklick → Öffnen (bzw. Systemeinstellungen →
Datenschutz & Sicherheit → „Trotzdem öffnen“); Windows – SmartScreen „Weitere Informationen“ → „Trotzdem ausführen“.
Secrets unter GitHub → Settings → Secrets and variables → Actions. Dieselben Zertifikate wie bei Files and Folders
und Comic Commander gehen auch hier (Schritt für Schritt: files-and-folders-tauri `docs/macos-signing.md`).

### macOS – Developer ID + Notarisierung

| Secret | Inhalt |
|---|---|
| `APPLE_CERTIFICATE` | `.p12` des Developer-ID-Application-Zertifikats, base64 (`base64 -i cert.p12`) |
| `APPLE_CERTIFICATE_PASSWORD` | Passwort des `.p12` |
| `APPLE_SIGNING_IDENTITY` | z. B. `Developer ID Application: … (TEAMID)` |
| `APPLE_API_ISSUER`, `APPLE_API_KEY`, `APPLE_API_PRIVATE_KEY` | empfohlen: App-Store-Connect-API-Schlüssel – Issuer-ID, Schlüssel-ID, Inhalt der `.p8` |
| `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID` | alternativ: Apple-ID, app-spezifisches Passwort, Team-ID |

Nur gesetzte Secrets werden an den Bundler gegeben; Tauri signiert mit Hardened Runtime und notarisiert.
Entitlements braucht die App nicht (keine Sandbox).

### Windows – Code Signing

| Secret | Inhalt |
|---|---|
| `WINDOWS_CERTIFICATE` | `.pfx`, base64 |
| `WINDOWS_CERTIFICATE_PASSWORD` | Passwort des `.pfx` |

Der Workflow importiert es und setzt `bundle.windows.certificateThumbprint`; Tauri signiert `.exe`, `.msi` und den
NSIS-Installer (SHA-256, Zeitstempel DigiCert). Schlüssel auf Hardware/HSM (heute üblich): stattdessen
`bundle.windows.signCommand` (z. B. Azure Trusted Signing) – offen.

### Linux

Keine Signatur nötig.

## Abhängigkeiten und festgelegte Actions (Prompt 041)

- **Actions sind auf Commits festgelegt** (`uses: owner/action@<40 Hex> # Version`); ein Tag lässt sich verschieben,
  ein Commit nicht. `scripts/workflows.test.mjs` (in `pnpm check`) lässt nichts anderes durch – auch keinen Checkout,
  der Zugangsdaten behält, wo nicht gepusht wird, und kein `contents: write` oberhalb eines Jobs.
- **Eine Festlegung erneuern:** Dependabot (`.github/dependabot.yml`) öffnet montags Pull Requests – Actions, cargo
  (App und WebAssembly-Engine), npm, gruppiert. Die CI prüft sie, Marc führt sie zusammen; alles andere geht weiter
  direkt auf `main`. Von Hand: `gh api repos/<owner>/<action>/commits/<tag> --jq .sha`, Commit und Version in den
  Workflow schreiben. `dtolnay/rust-toolchain` ist auf seinem Zweig `stable` festgelegt und bekommt
  `toolchain: stable`.
- **Festgelegte Werkzeuge:** `scripts/install-wasm-opt.sh` hält Version und SHA-256 des Linux-Archivs von binaryen
  (beides von dessen Release-Seite); `wasm-bindgen` folgt `src-tauri/wasm/Cargo.lock`.
- **Bekannte Schwachstellen:** Der Job **Weekly (known vulnerabilities)** der CI lässt montags und beim Start von
  Hand `cargo audit` über beide Lockfiles und `pnpm audit --prod` laufen – als Fehler-Annotation, nie bei einem
  Push. Eine Meldung, die nicht zutrifft, bekommt einen Eintrag mit Begründung in `src-tauri/.cargo/audit.toml`.
  Nach Änderungen an Abhängigkeiten: `pnpm notices` und `pnpm licenses:report`.
- **Signier-Geheimnisse** erreichen nur den Bundler: Sie werden direkt davor gesetzt (nach `pnpm install` und dem
  Bau des Sidecars) und direkt danach geleert.

## Offen

- **Auto-Update** (`tauri-plugin-updater`) erst nach Signierung und dem ersten öffentlichen Release
  (`TAURI_SIGNING_PRIVATE_KEY` steht auskommentiert im Workflow).
- Windows-MSI ohne „Öffnen mit“ (nur NSIS) – bei Bedarf WiX-Fragment.

## Prüfen (Akzeptanz)

| OS | Was | Stand |
|---|---|---|
| Linux | `.deb` installieren (`apt install ./…deb`), starten, About zeigt die Version; `.desktop` mit `MimeType` | im Container gebaut und installiert (Prompt 012) |
| macOS | `.dmg` öffnen, App nach Programme ziehen, starten (unsigniert: Rechtsklick → Öffnen) | offen – erster Lauf des Workflows |
| Windows | `-setup.exe` ohne Admin installieren, starten; `.msi` installieren/deinstallieren | offen – erster Lauf des Workflows |
