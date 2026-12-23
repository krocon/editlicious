[English](../release.md) · [Deutsch](../de/release.md) · [Français](../fr/release.md) · [Español](../es/release.md) · **Polski** · [Русский](../ru/release.md)

# Wydania i dystrybucja

> Stan: prompt 012, przejęty z comic-commander-tauri (prompt 012) i files-and-folders-tauri (projekt 017). **Tagi,
> publikacja i podpisywanie wyłącznie za wyraźną zgodą Marca.** Licencja: **MIT** ([`LICENSE`](../../LICENSE), `license`
> w `Cargo.toml`/`package.json`, `bundle.license` w `tauri.conf.json`).

## Wersja – jedno źródło

| Plik | Wersja |
|---|---|
| `package.json` | **Źródło** (`"version"`) |
| `src-tauri/tauri.conf.json` | `"version": "../package.json"` – Tauri czyta ją stamtąd (aplikacja, pakiety, O programie) |
| `src-tauri/Cargo.toml`, `Cargo.lock` | Kopia, ustawiana przez `scripts/version.mjs` |

```bash
pnpm version:set 0.2.0      # zapisuje package.json, Cargo.toml, Cargo.lock (bez commita i bez taga)
pnpm version:check          # część `pnpm check` oraz obu workflowów
```

## Pipeline (`.github/workflows/release.yml`, prompt 014)

| Zadanie (Job) | Co robi | Uruchamiane |
|---|---|---|
| **Pre-flight** | Sprawdza zgodność wersji (i = tag), uruchamia wszystkie `scripts/*.test.mjs`, generuje opis zmian od ostatniego taga (do podsumowania uruchomienia i szkicu); przy szkicu: tworzy **jeden** szkic wydania (lub bierze istniejący z wcześniejszego uruchomienia) i przekazuje jego ID do zadań pakietów – gdy tworzyły go same, przy v1.3.0 powstały dwa szkice | zawsze |
| **Packages (macos / linux / windows)** | `pnpm notices:check`, opcjonalne podpisywanie, budowanie z `tauri-action`; następnie `scripts/collect-packages.mjs`: sprawdza obecność wszystkich oczekiwanych pakietów (dmg + app / msi + setup.exe / deb + rpm + AppImage), wpisuje rozmiary i SHA-256 do podsumowania. Linux: `.deb` zawiera binarkę, informacje licencyjne i `.desktop` z `%F`/`MimeType`. macOS: aplikacja uniwersalna (x86_64 + arm64), informacje licencyjne w środku, typy dokumentów o randze `Alternate`. Artefakt `packages-<os>` (14 dni) | zawsze |
| **SHA256SUMS.txt** | Jeden plik sum kontrolnych dla wszystkich pakietów, sprawdzany przez `sha256sum -c`; artefakt oraz – przy szkicu – załącznik wydania. Przy szkicu liczony z plików **przy wydaniu** (`scripts/release-sums.mjs`): `tauri-action` samo pakuje macOS `.app` (`editlicious_universal.app.tar.gz`, inne bajty niż nasze archiwum); wszystkie pozostałe pakiety muszą zgadzać się co do bajtu z kompilacją | zawsze |

| Wyzwalacz | Wynik |
|---|---|
| Actions → **Release** → Run workflow, tryb **`dry-run`** (domyślny) | Tylko pakiety + sumy kontrolne jako artefakty – **bez taga, bez wydania**. Do testowania pipeline'u w dowolnej chwili |
| Run workflow, tryb **`draft`** | Dodatkowo **szkic** wydania `vX.Y.Z` (tag powstaje dopiero przy publikacji) |
| Wypchnięcie taga `vX.Y.Z` | Szkic dla tego taga (tag musi pasować do `package.json`) |

Publikacja nigdy nie odbywa się automatycznie. Wersje `0.x` tworzone są jako *pre-release*.

## Przebieg wydania (lista kontrolna)

1. `main` jest zielony (workflow **CI**: frontend + Rust na Linux, macOS, Windows) i **próba generalna** (`dry-run`)
   zakończyła się sukcesem.
2. `pnpm version:set X.Y.Z`, `pnpm check`, commit `chore: release X.Y.Z`, push.
3. Sprawdzić opis zmian: `pnpm release:notes` (Conventional Commits od ostatniego taga, pogrupowane: Breaking, Features,
   Fixes, Performance, Docs; `chore`/`test`/`ci` pominięte). Workflow sam wpisuje go do szkicu.
4. Wypchnąć tag – `git tag vX.Y.Z && git push origin vX.Y.Z` – **albo** uruchomić workflow w trybie `draft`.
5. Zainstalować i uruchomić pakiety ze szkicu (zob. „Weryfikacja”), poprawić opis w razie potrzeby, opublikować szkic.
6. Strona internetowa: zaktualizować tabelę pobierania („planned” → linki do strony wydania) w `site/index.html` i
   wgrać na serwer.

Czas trwania: ok. 15–25 min (macOS universal to najwolniejszy runner). Błąd jednego runnera nie przerywa pozostałych
(`fail-fast: false`); ponowne uruchomienie przez „Re-run failed jobs”.

## Pakiety na system (`tauri.conf.json` → `bundle`)

| System | Pakiety | Ustawienia |
|---|---|---|
| macOS | `.app`, `.dmg` (uniwersalny: Apple Silicon + Intel) | `minimumSystemVersion` **12.0**, `hardenedRuntime`, okno DMG 660×400 |
| Windows | `.msi` (WiX), `-setup.exe` (NSIS) | NSIS `installMode: currentUser` (bez praw administratora), angielski/niemiecki; WebView2 przez bootstrapper; stały `upgradeCode` WiX `0caa1787-…` (**nigdy nie zmieniać** – inaczej aktualizacja nie zastąpi starej wersji) |
| Linux | `.deb`, `.rpm`, `.AppImage` | Zależności (`libwebkit2gtk-4.1-0`, `libgtk-3-0`) dodaje Tauri; sekcja deb `editors`; AppImage bez GStreamera. Budowane na `ubuntu-22.04` (starsze glibc) |

Lokalnie: `pnpm tauri:build:mac` (uniwersalny, wymaga `rustup target add aarch64-apple-darwin x86_64-apple-darwin`),
`pnpm tauri:build:mac:local` (tylko własna architektura), `pnpm tauri:build:linux`, `pnpm tauri:build:windows`.

## Sidecar MCP (prompt 016)

Program AI `editlicious-mcp` (crate `ed-mcp`) trafia do każdego pakietu obok pliku wykonywalnego aplikacji. Przed
`tauri-action` workflow buduje go za pomocą `node scripts/mcp-sidecar.mjs` (macOS: `universal-apple-darwin` przez
`lipo`) do `src-tauri/binaries/editlicious-mcp-<triple>` i buduje z `--config src-tauri/tauri.sidecar.conf.json`
(`bundle.externalBin`). Lokalnie: `pnpm mcp:build`, a potem `pnpm tauri build --config src-tauri/tauri.sidecar.conf.json`.
Jest podpisywany razem z aplikacją (macOS: wewnątrz paczki `.app`).

## Skojarzenia plików („Otwórz za pomocą editlicious”)

| System | Jak | Efekt |
|---|---|---|
| macOS | `bundle.fileAssociations` (ranga `Alternate`) → `CFBundleDocumentTypes` | Pojawia się w „Otwórz za pomocą”, **nie** staje się aplikacją domyślną. Finder wysyła pliki jako `RunEvent::Opened` – także do już działającej aplikacji |
| Windows | Skojarzenia Tauri **wyłączone** (`tauri.windows.conf.json`), zamiast nich hook NSIS `src-tauri/windows/open-with.nsh` | Rejestruje aplikację w `HKCU\Software\Classes\Applications\editlicious.exe` i w `OpenWithList` rozszerzeń – „Otwórz za pomocą”, bez wypierania Notatnika jako domyślnego; dezinstalacja sprząta wpisy. MSI niczego nie wpisuje |
| Linux | `fileAssociations` → `MimeType=text/plain` w pliku `.desktop` | W menedżerze plików w „Otwórz za pomocą” |

Drugie uruchomienie (Windows/Linux, „Otwórz za pomocą” przy działającej aplikacji) przekazuje pliki do działającej
instancji przez `tauri-plugin-single-instance` (zdarzenie `open-files`) i wysuwa okno na pierwszy plan. Pliki
otrzymane przed startem interfejsu czekają w Ruście i trafiają przez `startup_paths`.

## Informacje licencyjne i raport licencji

**[`docs/licenses.md`](../licenses.md)** (`pnpm licenses:report`, z files-and-folders `scripts/licenses.mjs`): przegląd
licencji wszystkich crate'ów i pakietów npm. `pnpm licenses:check` (w `pnpm check`) kończy się błędem, jeśli raport
jest nieaktualny albo jakaś dostarczana zależność nie ma wyłącznie permisywnej licencji i nie znajduje się w `REVIEWED`
(z uzasadnieniem; obecnie: crate'y MPL-2.0 z Tauri, używane bez modyfikacji).

**[`THIRD-PARTY-NOTICES.txt`](../../THIRD-PARTY-NOTICES.txt)** w głównym katalogu repozytorium, generowany przez
`pnpm notices` (`scripts/notices.mjs`): pełne teksty licencji wszystkich dostarczanych składników – crate'y Rusta ze
zwykłych zależności wszystkich platform docelowych (`cargo metadata`), pakiety uruchomieniowe npm oraz na stałe czcionka
**Yellowtail** (Astigmatic, Apache-2.0), której obrysy tworzą znak słowny (`scripts/notices/yellowtail.txt`).

Plik znajduje się w każdym pakiecie (`bundle.resources`). `pnpm check` i workflow wydania sprawdzają przez
`pnpm notices:check`, czy jest aktualny – **po każdej zmianie zależności uruchom `pnpm notices`** i zakomituj plik.

## Podpisywanie i notoryzacja (przygotowane, nieskonfigurowane)

Bez sekretów `release.yml` buduje **niepodpisane** pakiety: macOS – kliknij prawym przyciskiem → Otwórz (lub Ustawienia
systemowe → Prywatność i ochrona → „Otwórz mimo to”); Windows – SmartScreen „Więcej informacji” → „Uruchom mimo to”.
Sekrety w GitHub → Settings → Secrets and variables → Actions. Te same certyfikaty co dla Files and Folders i Comic
Commander działają także tutaj (krok po kroku: files-and-folders-tauri `docs/macos-signing.md`).

### macOS – Developer ID + notoryzacja

| Sekret | Zawartość |
|---|---|
| `APPLE_CERTIFICATE` | `.p12` certyfikatu Developer ID Application, base64 (`base64 -i cert.p12`) |
| `APPLE_CERTIFICATE_PASSWORD` | Hasło do `.p12` |
| `APPLE_SIGNING_IDENTITY` | np. `Developer ID Application: … (TEAMID)` |
| `APPLE_API_ISSUER`, `APPLE_API_KEY`, `APPLE_API_PRIVATE_KEY` | zalecane: klucz API App Store Connect – Issuer ID, Key ID, zawartość `.p8` |
| `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID` | alternatywnie: Apple ID, hasło do aplikacji, Team ID |

Do bundlera trafiają tylko ustawione sekrety; Tauri podpisuje z Hardened Runtime i notoryzuje. Aplikacja nie potrzebuje
uprawnień entitlements (brak piaskownicy).

### Windows – podpisywanie kodu

| Sekret | Zawartość |
|---|---|
| `WINDOWS_CERTIFICATE` | `.pfx`, base64 |
| `WINDOWS_CERTIFICATE_PASSWORD` | Hasło do `.pfx` |

Workflow importuje go i ustawia `bundle.windows.certificateThumbprint`; Tauri podpisuje `.exe`, `.msi` oraz instalator
NSIS (SHA-256, znacznik czasu DigiCert). Klucze sprzętowe/HSM (obecnie standard): zamiast tego
`bundle.windows.signCommand` (np. Azure Trusted Signing) – otwarte.

### Linux

Podpis nie jest wymagany.

## Zależności i przypięte akcje (prompt 041)

- **Akcje są przypięte do commitów** (`uses: owner/action@<40 hex> # wersja`); `scripts/workflows.test.mjs`
  (w `pnpm check`) odrzuca wszystko inne, także checkout, który zachowuje poświadczenia bez wypychania, oraz
  `contents: write` ponad jobem.
- **Odnawianie:** Dependabot (`.github/dependabot.yml`) w każdy poniedziałek otwiera pull requesty (akcje, cargo,
  npm, pogrupowane); CI je sprawdza, Marc je scala. Ręcznie: `gh api repos/<owner>/<action>/commits/<tag> --jq .sha`.
- **Przypięte narzędzia:** `scripts/install-wasm-opt.sh` (wersja i SHA-256 binaryen); `wasm-bindgen` podąża za
  `src-tauri/wasm/Cargo.lock`.
- **Znane podatności:** job **Weekly (known vulnerabilities)** uruchamia `cargo audit` (oba pliki lock) i
  `pnpm audit --prod` w każdy poniedziałek i na żądanie – nigdy przy pushu. Wyjątki z uzasadnieniem:
  `src-tauri/.cargo/audit.toml`.
- **Sekrety podpisywania:** eksportowane tuż przed bundlerem i czyszczone tuż po nim.

## Otwarte tematy

- **Auto-aktualizacje** (`tauri-plugin-updater`) dopiero po włączeniu podpisywania i pierwszym publicznym wydaniu
  (`TAURI_SIGNING_PRIVATE_KEY` jest zakomentowany w workflowie).
- Windows MSI bez „Otwórz za pomocą” (tylko NSIS) – w razie potrzeby fragment WiX.

## Weryfikacja (akceptacja)

| System | Co sprawdzić | Stan |
|---|---|---|
| Linux | Zainstalować `.deb` (`apt install ./…deb`), uruchomić, O programie pokazuje wersję; `.desktop` z `MimeType` | zbudowane i zainstalowane w kontenerze (prompt 012) |
| macOS | Otworzyć `.dmg`, przeciągnąć do Aplikacji, uruchomić (niepodpisana: prawy klik → Otwórz) | otwarte – pierwsze uruchomienie workflowu |
| Windows | Zainstalować `-setup.exe` bez admina, uruchomić; zainstalować/odinstalować `.msi` | otwarte – pierwsze uruchomienie workflowu |
