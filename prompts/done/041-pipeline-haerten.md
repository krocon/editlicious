# Prompt 041: Pipeline härten – Actions festlegen, Abhängigkeiten prüfen, WASM optimieren

> **Slug:** `pipeline-haerten` · **Herkunft:** Durchsicht vom 23.12.2026, Punkt 13 · **Braucht:** 014, 034
> (Web Component in der CI) · **Umfang:** S
> Lies zuerst [000-arbeitsweise.md](../000-arbeitsweise.md).

## Ziel

Die Pipeline, die signierte Pakete baut, hängt nicht an beweglichen Tags fremder Actions. Bekannte Schwachstellen
in Abhängigkeiten fallen von selbst auf. Die ausgelieferte WebAssembly-Datei ist optimiert.

## Ausgangslage

Stand 23.12.2026:

- Die drei Workflows (`ci.yml`, `release.yml`, `site-demo.yml`) binden fremde Actions per Tag oder Zweig ein:
  `actions/checkout@v5`, `actions/setup-node@v5`, `actions/cache@v4`, `actions/upload-artifact@v4`,
  `actions/download-artifact@v4`, `pnpm/action-setup@v4`, `dtolnay/rust-toolchain@stable`,
  `Swatinem/rust-cache@v2`, `taiki-e/install-action@v2`, `tauri-apps/tauri-action@v0`. Ein Tag lässt sich
  verschieben.
- `release.yml` läuft mit `contents: write` für den ganzen Workflow. Der Schritt „macOS signing secrets“ schreibt
  die Apple-Daten (`APPLE_CERTIFICATE`, `APPLE_PASSWORD`, `APPLE_API_KEY` …) nach `$GITHUB_ENV` – sie stehen
  damit jedem späteren Schritt des Jobs zur Verfügung, nicht nur dem Bundler.
- `site-demo.yml` darf auf `main` pushen (`contents: write`).
- Es gibt weder `.github/dependabot.yml` noch `cargo audit` oder `pnpm audit` in den Workflows. Der wöchentliche
  CI-Lauf (montags) fängt nur, was ein Wechsel der Toolchain bricht.
- `scripts/site-demo.sh` ruft `wasm-opt` nur auf, wenn es installiert ist; der Workflow „Site demo“ installiert
  nur `wasm-bindgen`. Das eingecheckte `site/demo/pkg/ed_wasm_bg.wasm` ist deshalb unoptimiert: 3 854 179 Bytes,
  1,25 MB mit gzip, 0,97 MB mit Brotli. Dieselbe Datei geht ins npm-Paket.

## Teil A – Actions und Rechte

1. Jede fremde Action auf einen Commit festlegen, die Version als Kommentar dahinter. Bei
   `dtolnay/rust-toolchain` wählt der Zweig die Toolchain: Commit festlegen und `toolchain: stable` als Eingabe.
2. Ein Skript-Test (`scripts/*.test.mjs`) prüft, dass in `.github/workflows/` kein `uses:` ohne Commit steht.
3. Rechte je Job so klein wie möglich (`permissions` am Job statt am Workflow, wo es geht);
   `persist-credentials: false` beim Checkout überall, wo nicht gepusht wird.
4. Die Apple-Daten nur dort, wo sie gebraucht werden: prüfen, ob sie statt über `$GITHUB_ENV` als `env` der
   beiden Bundler-Schritte gehen, ohne dass leere Werte den Bundler stören (der Grund für die heutige Lösung
   steht im Kommentar des Workflows). Sonst wenigstens den Bau des MCP-Sidecars davor ziehen.

## Teil B – Abhängigkeiten

1. `dependabot.yml`: `github-actions`, `cargo` (`/src-tauri` und `/src-tauri/wasm`) und `npm` (`/`),
   wöchentlich, gruppiert (Angular zusammen, Tauri zusammen). Im Design: wie die Pull Requests zum Arbeitsstil
   passen (sonst Commits direkt auf `main`) – Empfehlung: Marc führt sie zusammen, die CI prüft sie.
2. `cargo audit` für beide Lockfiles und `pnpm audit --prod` im wöchentlichen Lauf und von Hand, als
   Fehler-Annotation. Nicht bei jedem Push: Eine neue Meldung soll keinen fremden Commit rot färben.
3. Was die Prüfungen heute melden, beheben oder mit Begründung ausnehmen. Nach Änderungen an Abhängigkeiten:
   `pnpm notices` und `pnpm licenses:report` (CLAUDE.md §2).

## Teil C – WebAssembly

1. `wasm-opt` (binaryen, feste Version) im Workflow „Site demo“ installieren. In der CI scheitert
   `site-demo.sh`, wenn es fehlt; lokal bleibt es freiwillig.
2. Vorher und nachher messen – roh, gzip, Brotli, Startzeit der Demo, Tippen in der Demo – und in
   `docs/architecture.md` festhalten (dort steht heute „without `wasm-opt`“).
3. Der Ende-zu-Ende-Test der Web Component (034) läuft gegen die optimierte Datei.
4. Weitere Hebel nur prüfen und festhalten, nicht bauen: `opt-level = "z"`, Grammatiken nachladen statt
   einbetten.
5. In `docs/architecture.md` festhalten, was am 23.12.2026 geprüft und verworfen wurde: Link-Time-Optimierung
   für die native Engine bringt 2–6 % (`measure_013` mit 300 MB, `CARGO_PROFILE_RELEASE_LTO=fat` und
   `CARGO_PROFILE_RELEASE_CODEGEN_UNITS=1` gegen das Standardprofil, je zwei Läufe) – kein eigenes
   Release-Profil.

## Regeln

- Keine Releases, keine Tags (CLAUDE.md §6). Zum Prüfen: der Workflow „Release“ im Modus `dry-run`.
- `docs/release.md` beschreibt, wie eine festgelegte Action erneuert wird (Dependabot, von Hand).

## Akzeptanzkriterien

- In den drei Workflows steht kein `uses:` mit beweglichem Tag oder Zweig; ein Test hält das fest.
- Der wöchentliche Lauf meldet bekannte Schwachstellen in Rust- und npm-Abhängigkeiten.
- Demo und Web Component laufen mit der optimierten WebAssembly-Datei; die neuen Größen stehen in
  `docs/architecture.md`.
- Der Workflow „Release“ läuft im Modus `dry-run` durch.
