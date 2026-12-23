# Design 041: Pipeline härten – Actions festlegen, Abhängigkeiten prüfen, WASM optimieren

> Prompt: [041-pipeline-haerten.md](041-pipeline-haerten.md) (Durchsicht vom 23.12.2026, Punkt 13). Stand 23.12.2026.

## Teil A – Actions und Rechte

- **A1 Jede fremde Action steht auf einem Commit**, die Version als Kommentar dahinter (46 Stellen in drei
  Workflows). Die Commits kommen von `gh api repos/<owner>/<action>/commits/<tag>` am 23.12.2026:
  `actions/checkout` v5.1.0, `actions/setup-node` v5.0.0, `actions/cache` v4.3.0, `actions/upload-artifact` v4.6.2,
  `actions/download-artifact` v4.3.0, `pnpm/action-setup` v4.3.0, `Swatinem/rust-cache` v2.9.3,
  `taiki-e/install-action` v2.91.7, `tauri-apps/tauri-action` v0.6.2, `dtolnay/rust-toolchain` (Zweig `stable`, mit
  `toolchain: stable` als Eingabe – der Zweig hatte die Toolchain nur gewählt).
- **A2 Test:** `scripts/workflows.test.mjs` (läuft in `pnpm check`): kein `uses:` ohne 40-stelligen Commit und
  Versionskommentar; `toolchain: stable` bei der Toolchain-Action; `persist-credentials: false` bei jedem Checkout
  außer im Job, der pusht; oben im Workflow nur `contents: read`; Reihenfolge der Schritte um die
  Signier-Geheimnisse; `wasm-opt` vor jedem Bau der Engine; Audit und Dependabot vorhanden.
- **A3 Rechte:** alle drei Workflows `contents: read`; schreiben dürfen nur die Jobs, die es brauchen – im Release
  `check` (legt den Entwurf an), `build` (hängt Pakete an) und `checksums` (lädt und hängt an), in „Site demo“ der
  eine Job, der den Bau zurück nach `main` pusht (nur dort behält der Checkout seine Zugangsdaten). `npm` hatte
  schon eigene Rechte (`id-token` für die Herkunftsangabe).
- **A4 Apple-Daten:** Sie gehen weiter über `$GITHUB_ENV` – `env:` am Bundler-Schritt kann eine Variable nicht
  weglassen, und ein leeres `APPLE_CERTIFICATE` lässt den Bundler einen Import versuchen (der Grund der bisherigen
  Lösung; zwei Schritte × „mit/ohne“ wären vier fast gleiche Schritte). Aber: Der Schritt steht jetzt **direkt vor**
  dem Bundler – nach `pnpm install` und nach dem Bau des MCP-Sidecars, also nach allem, was Code von Abhängigkeiten
  ausführt – und ein neuer Schritt **leert** die Variablen direkt danach und löscht die Schlüsseldatei
  (`if: always()`). Sie stehen damit genau den beiden Bundler-Schritten zur Verfügung.

## Teil B – Abhängigkeiten

- **B1 Dependabot** (`.github/dependabot.yml`): `github-actions`, `cargo` in `/src-tauri` und `/src-tauri/wasm`,
  `npm` in `/`; montags; gruppiert (Actions zusammen, Tauri zusammen, Angular mit TypeScript zusammen, der Rest
  nur Minor/Patch als eine Gruppe – große Sprünge kommen einzeln). **Zum Arbeitsstil:** Dependabot kann nur Pull
  Requests; sie sind die eine Ausnahme von „direkt auf `main`“. Die CI prüft sie, **Marc führt sie zusammen**. Nach
  npm- oder cargo-Updates meldet `pnpm check` der Pull Request, wenn `THIRD-PARTY-NOTICES.txt` oder
  `docs/licenses.md` nachgezogen werden müssen (das kann Dependabot nicht selbst).
- **B2 Audit** als eigener Job der CI, **Weekly (known vulnerabilities)**: nur montags und beim Start von Hand,
  nie bei einem Push. `cargo audit` für `src-tauri/Cargo.lock` und `src-tauri/wasm/Cargo.lock`, `pnpm audit
  --prod`; alle drei laufen auch dann, wenn einer etwas findet; das Ergebnis ist eine Fehler-Annotation je Fund und
  ein roter Job. Getrennt vom Job mit Zufallstests und Messlauf, damit man sieht, was rot ist.
- **B3 Was die Prüfungen heute melden:** siehe „Ergebnis der Prüfläufe“.

## Teil C – WebAssembly

- **C1 `wasm-opt` in fester Version** (binaryen `version_130`) über `scripts/install-wasm-opt.sh`: Archiv von der
  Release-Seite von binaryen, SHA-256 im Skript, sonst Abbruch. In allen drei Workflows, die die Engine bauen
  („Site demo“, CI-Job der Web Component, npm-Job des Release). `scripts/site-demo.sh` scheitert in der CI
  (`CI` gesetzt) ohne `wasm-opt`, lokal bleibt es freiwillig. *Version 130*, weil dieselbe lokal vorlag
  (`wasm-pack` bringt sie mit) – gemessen ist, was die CI benutzt. *Verworfen:* `taiki-e/install-action` dafür
  (unklar, ob und in welcher Version es binaryen führt) und `cargo install wasm-opt` (baut Minuten).
- **C2 Gemessen** (derselbe Quellstand, lokal, `wasm-opt -Os`):

  | | ohne | mit `wasm-opt` | |
  |---|---|---|---|
  | roh | 3 936 292 | 2 574 639 Bytes | −35 % |
  | gzip -9 | 1 266 814 | 1 162 035 | −8 % |
  | Brotli 11 | 979 104 | 931 111 | −5 % |
  | Start (instanziieren, Rust-Dokument mit 20 000 Zeilen, erster Frame; Node) | 315–320 ms | 300–306 ms | −5 % |
  | Tippen in der Mitte dieses Dokuments | 80–82 ms je Taste | 76,6–76,7 ms | −5 % |
  | Tippen am Ende von 1 Mio. Zeilen ohne Sprache (Browser, `embed-e2e`) | 103 ms* | 103 ms* | – |

  \* enthält 100 ms feste Wartezeit des Tests. Über die Leitung (Brotli) spart es 48 KB; der Gewinn liegt beim
  Entpacken und Übersetzen (ein Drittel weniger Bytes) und bei rund 5 % Laufzeit.
- **Nebenbefund:** 77 ms je Taste mitten in einem hervorgehobenen Dokument – in WebAssembly gibt es keinen Thread,
  der der Hervorhebung nachläuft; fern vom Anfang liest jede Taste rund 300 Zeilen neu. Nicht Thema von 041; als
  Folge-Idee in `prompts/README.md`.
- **C3** Der Ende-zu-Ende-Lauf der Web Component baut die Engine jetzt mit `wasm-opt` – er prüft die Datei, die
  ausgeliefert wird.
- **C4 Geprüft, nicht gebaut:** `opt-level = "z"` (kleiner, aber langsamer – hier zählt das Tippen);
  Grammatiken nachladen statt einbetten (etwa die Hälfte der Datei; bräuchte eine zweite Anfrage und ein Format
  für einzelne Grammatiken).
- **C5** In `docs/architecture.md` steht auch der Befund vom 23.12.2026 zur nativen Engine: Link-Time-Optimierung
  bringt 2–6 % – kein eigenes Release-Profil.

## Ergebnis der Prüfläufe

- **Audit, erster Lauf** (CI von Hand gestartet, 23.12.2026): `pnpm audit --prod` ohne Fund. `cargo audit` fand
  **fünf Schwachstellen** in `src-tauri/Cargo.lock` – `serde_json` 1.0.154 (RUSTSEC-2026-0650 Stapelüberlauf beim
  Lesen von `Value`, -0649, -0659), `cookie` 0.18.2 (-0594), `url` 2.5.8 (-0592) – und die drei von `serde_json` in
  `src-tauri/wasm/Cargo.lock`. Für alle gab es korrigierte Versionen: `serde_json` 1.0.157, `cookie` 0.18.4, `url`
  2.5.9 (nur die Lockfiles; `THIRD-PARTY-NOTICES.txt` nachgezogen). **Zweiter Lauf: grün.** Übrig sind 15 bzw. 6
  Warnungen „nicht mehr gepflegt“ (u. a. `bincode`, `chrono`, `proc-macro-error`, über Tauri und syntect
  hereingezogen) – Warnungen färben den Job nicht rot; eine Ausnahmeliste (`src-tauri/.cargo/audit.toml`) war nicht
  nötig und ist nicht angelegt.
- **Release im Modus `dry-run`** (von Hand gestartet, nichts veröffentlicht, kein Tag): alle Jobs grün –
  Vorprüfung, Pakete für macOS (9 min), Windows (8 min), Linux (5 min), npm-Probelauf mit `wasm-opt`,
  `SHA256SUMS.txt`. Damit ist auch die neue Reihenfolge um die Signier-Geheimnisse durchgelaufen.
- **„Site demo“** mit `wasm-opt` aus dem Skript: grün; das eingecheckte `site/demo/pkg/ed_wasm_bg.wasm` hat jetzt
  2 572 404 Bytes (vorher 3 924 663).
- **CI:** Frontend, Rust auf Windows und Linux, Zufallstests und Messlauf grün. Der Job der Web Component war im
  ersten Lauf rot: „F8 springt zum Marker“ las den Hinweis nach festen 100 ms – auf dem Runner zu früh (lokal lief
  die Prüfung durch, auch mit der optimierten Engine). Der Test wartet jetzt auf den Hinweis. **Zweiter Lauf: grün** (Chromium, Firefox, WebKit
  auf Linux, mit der optimierten Engine).
  Der macOS-Job der CI bekam an diesem Tag mehrfach keinen Runner zugeteilt („not acquired“) – eine Störung bei
  GitHub, kein Fehler im Code; der macOS-Bau des Release lief.
- **Dependabot** hat sofort nach dem Push Pull Requests geöffnet (Actions, cargo, npm). Die für `serde_json` sind
  durch die Korrektur oben überholt; den Rest führt Marc zusammen oder schließt ihn.
