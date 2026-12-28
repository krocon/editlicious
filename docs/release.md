**English** · [Deutsch](de/release.md) · [Français](fr/release.md) · [Español](es/release.md) · [Polski](pl/release.md) · [Русский](ru/release.md)

# Release and Distribution

> Status: prompt 012, adapted from comic-commander-tauri (prompt 012) and files-and-folders-tauri (design 017). **Tags,
> publishing and code signing require Marc's explicit approval.** Licence: **MIT** ([`LICENSE`](../LICENSE), `license`
> in `Cargo.toml`/`package.json`, `bundle.license` in `tauri.conf.json`).

## Version – single source of truth

| File | Version |
|---|---|
| `package.json` | **Source** (`"version"`) |
| `src-tauri/tauri.conf.json` | `"version": "../package.json"` – Tauri reads it from there (app, packages, About) |
| `src-tauri/Cargo.toml`, `Cargo.lock` | Copy, updated by `scripts/version.mjs` |

```bash
pnpm version:set 0.2.0      # writes package.json, Cargo.toml, Cargo.lock (no commit, no tag)
pnpm version:check          # part of `pnpm check` and both workflows
```

## The pipeline (`.github/workflows/release.yml`, prompt 014)

| Job | What | Runs |
|---|---|---|
| **Pre-flight** | Verifies matching versions (and = tag), runs all `scripts/*.test.mjs`, generates release notes since the last tag (into the run summary and the draft); for drafts: creates **the single** draft release (or reuses one from an earlier run) and passes its ID to the package jobs – letting them create it themselves produced two drafts on v1.3.0 | always |
| **Packages (macos / linux / windows)** | `pnpm notices:check`, optional signing, build with `tauri-action`; then `scripts/collect-packages.mjs`: verifies all expected packages exist (dmg + app / msi + setup.exe / deb + rpm + AppImage), writes sizes and SHA-256 to the summary. Linux: `.deb` contains binary, licence notices and `.desktop` with `%F`/`MimeType`. macOS: universal app (x86_64 + arm64), licence notices included, document types ranked `Alternate`. Artifact `packages-<os>` (14 days) | always |
| **npm package** | Builds engine and element from the commit, `pnpm element:pack`, `npm publish --dry-run`; publishes only with npm = `publish` (see “npm package”) | always (dry run) |
| **SHA256SUMS.txt** | One checksum file covering all packages, verified with `sha256sum -c`; uploaded as artifact and – for drafts – attached to the release. For drafts it is computed from the files **on the release** (`scripts/release-sums.mjs`): `tauri-action` repacks the macOS `.app` itself (`editlicious_universal.app.tar.gz`, different bytes than our archive); all other packages on the release must match the build byte-for-byte | always |

| Trigger | Result |
|---|---|
| Actions → **Release** → Run workflow, mode **`dry-run`** (default) | Packages + checksums as artifacts only – **no tag, no release**. Safe to test the pipeline at any time |
| Run workflow, mode **`draft`** | Additionally creates **draft** release `vX.Y.Z` (tag is only created upon publishing) |
| Push tag `vX.Y.Z` | Draft release for that tag (tag must match `package.json`) |

Nothing is ever published automatically. `0.x` versions are marked as pre-releases.

## Release checklist

1. `main` is green (workflow **CI**: frontend + Rust on Linux, macOS, Windows) and a **dry run** (`dry-run`) succeeded.
2. `pnpm version:set X.Y.Z`, `pnpm check`, commit `chore: release X.Y.Z`, push.
3. Review release notes: `pnpm release:notes` (Conventional Commits since the last tag, grouped by Breaking, Features,
   Fixes, Performance, Docs; `chore`/`test`/`ci` omitted). The workflow inserts them into the draft automatically.
4. Push tag – `git tag vX.Y.Z && git push origin vX.Y.Z` – **or** run the workflow in `draft` mode.
5. Install and launch the packages from the draft (see “Verification”), edit the text if needed, publish the draft.
6. Website: update the download table (“planned” → links to the release page) in `site/index.html` and upload.

Duration: approx. 15–25 min (macOS universal is the slowest runner). A failed runner does not cancel the others
(`fail-fast: false`); re-run via “Re-run failed jobs”.

## Packages per OS (`tauri.conf.json` → `bundle`)

| OS | Packages | Settings |
|---|---|---|
| macOS | `.app`, `.dmg` (universal: Apple Silicon + Intel) | `minimumSystemVersion` **12.0**, `hardenedRuntime`, DMG window 660×400 |
| Windows | `.msi` (WiX), `-setup.exe` (NSIS) | NSIS `installMode: currentUser` (no admin privileges), English/German; WebView2 via bootstrapper; fixed WiX `upgradeCode` `0caa1787-…` (**never change** – otherwise upgrades will not replace the previous version) |
| Linux | `.deb`, `.rpm`, `.AppImage` | Dependencies (`libwebkit2gtk-4.1-0`, `libgtk-3-0`) added by Tauri; deb section `editors`; AppImage without GStreamer. Built on `ubuntu-22.04` (older glibc) |

Locally: `pnpm tauri:build:mac` (universal, requires `rustup target add aarch64-apple-darwin x86_64-apple-darwin`),
`pnpm tauri:build:mac:local` (current architecture only), `pnpm tauri:build:linux`, `pnpm tauri:build:windows`.

## MCP sidecar (prompt 016)

The AI helper `editlicious-mcp` (crate `ed-mcp`) ships in every package alongside the app binary. Before `tauri-action`,
the workflow builds it with `node scripts/mcp-sidecar.mjs` (macOS: `universal-apple-darwin` via `lipo`) into
`src-tauri/binaries/editlicious-mcp-<triple>` and builds using `--config src-tauri/tauri.sidecar.conf.json`
(`bundle.externalBin`). Locally: `pnpm mcp:build` followed by
`pnpm tauri build --config src-tauri/tauri.sidecar.conf.json`. It is signed together with the app (macOS: inside the
bundle).

## File associations (“Open with editlicious”)

| OS | How | Effect |
|---|---|---|
| macOS | `bundle.fileAssociations` (rank `Alternate`) → `CFBundleDocumentTypes` | Appears under “Open With”, does **not** become the default. Finder delivers files as `RunEvent::Opened` – including to a running app |
| Windows | Tauri associations **off** (`tauri.windows.conf.json`), instead NSIS hook `src-tauri/windows/open-with.nsh` | Registers the app under `HKCU\Software\Classes\Applications\editlicious.exe` and in each extension's `OpenWithList` – “Open with”, without displacing Notepad etc. as default; uninstall cleans up. The MSI does not register associations |
| Linux | `fileAssociations` → `MimeType=text/plain` in the `.desktop` file | Appears under “Open With” in the file manager |

A second launch (Windows/Linux, “Open with” while already running) forwards its files via
`tauri-plugin-single-instance` to the running app (event `open-files`) and brings the window to the front. Files
arriving before the UI finishes starting wait in Rust and are retrieved via `startup_paths`.

## Licence notices and licence report

**[`docs/licenses.md`](licenses.md)** (`pnpm licenses:report`, from files-and-folders `scripts/licenses.mjs`): overview
of licences across all crates and npm packages. `pnpm licenses:check` (part of `pnpm check`) fails if the report is
stale or any shipped dependency is not purely permissively licensed and not listed in `REVIEWED` (with rationale;
currently: MPL-2.0 crates from Tauri, used unmodified).

**[`THIRD-PARTY-NOTICES.txt`](../THIRD-PARTY-NOTICES.txt)** at the repository root, generated with `pnpm notices`
(`scripts/notices.mjs`): full licence texts of all shipped components – Rust crates across normal dependencies of all
target platforms (`cargo metadata`), npm runtime packages, plus the **Yellowtail** font (Astigmatic, Apache-2.0) whose
outlines form the wordmark (`scripts/notices/yellowtail.txt`).

This file is bundled in every package (`bundle.resources`). `pnpm check` and the release workflow verify with
`pnpm notices:check` that it is up to date – **run `pnpm notices` after any dependency change** and commit the updated
file.

## Signing and notarisation (prepared, not configured yet)

Without secrets, `release.yml` builds **unsigned** packages: macOS – right-click → Open (or System Settings → Privacy &
Security → “Open Anyway”); Windows – SmartScreen “More info” → “Run anyway”.
Secrets live under GitHub → Settings → Secrets and variables → Actions. The same certificates used for Files and
Folders and Comic Commander work here too (step-by-step guide: files-and-folders-tauri `docs/macos-signing.md`).

### macOS – Developer ID + notarisation

| Secret | Contents |
|---|---|
| `APPLE_CERTIFICATE` | `.p12` of the Developer ID Application certificate, base64 (`base64 -i cert.p12`) |
| `APPLE_CERTIFICATE_PASSWORD` | Password of the `.p12` |
| `APPLE_SIGNING_IDENTITY` | e.g. `Developer ID Application: … (TEAMID)` |
| `APPLE_API_ISSUER`, `APPLE_API_KEY`, `APPLE_API_PRIVATE_KEY` | recommended: App Store Connect API key – Issuer ID, Key ID, contents of the `.p8` |
| `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID` | alternative: Apple ID, app-specific password, Team ID |

Only configured secrets are passed to the bundler; Tauri signs with Hardened Runtime and notarises. The app needs no
entitlements (no App Sandbox).

### Windows – Code Signing

| Secret | Contents |
|---|---|
| `WINDOWS_CERTIFICATE` | `.pfx`, base64 |
| `WINDOWS_CERTIFICATE_PASSWORD` | Password of the `.pfx` |

The workflow imports it and sets `bundle.windows.certificateThumbprint`; Tauri signs `.exe`, `.msi` and the NSIS
installer (SHA-256, DigiCert timestamp). Keys on hardware/HSM (common today): use `bundle.windows.signCommand` instead
(e.g. Azure Trusted Signing) – open.

### Linux

No signature required.

## npm package `editlicious-editor` (prompt 034)

The web component is published to npm separately from the app – **only on Marc's word**, never by a tag.

- **Is npm behind?** `pnpm npm:status` compares the version on npm with `package.json`. The release workflow runs it
  in the pre-flight job and writes the answer into the run summary – a hint, never an error.
- **Every release run** has a job **npm package**: it builds the engine and the element from the commit, checks the
  package (`pnpm element:pack`: file list, version, size) and runs `npm publish --dry-run` – what would go out is in
  the log.
- **Publishing:** Actions → **Release** → Run workflow with **npm = `publish`**. The job publishes with
  `--provenance`: npm shows the package as built by this repository's workflow. A version that is already on npm is
  refused by npm.
- **No token** (since 1.5.0): npm knows the workflow as *trusted publisher* – npmjs.com → `editlicious-editor` →
  Settings → Trusted Publisher → GitHub Actions: `krocon` / `editlicious` / `release.yml`, no environment, allowed
  action `npm publish`. Renaming the repository or the file breaks it until the entry there is changed. Access tokens
  are no way out: npm ends direct publishing with a token in January 2027.
- **By hand** (the same result without provenance): `pnpm build:element && pnpm element:pack`, then
  `npm publish --access public` in `dist/element/editlicious-editor/`.
- After publishing: `pnpm npm:status` says “up to date”; the first example of the package README (script from a CDN)
  works from the first version published after 1.4.1 – 1.3.0 cannot start its engine from another origin.

## Dependencies and pinned actions (prompt 041)

- **Actions are pinned to commits** (`uses: owner/action@<40 hex> # version`); a tag can be moved, a commit cannot.
  `scripts/workflows.test.mjs` (in `pnpm check`) refuses anything else, and also a checkout that keeps credentials
  where nothing is pushed, or `contents: write` above a job.
- **Renewing a pin:** Dependabot (`.github/dependabot.yml`) opens a pull request every Monday – actions, cargo (app
  and WebAssembly engine), npm, grouped. The CI checks it, Marc merges it; everything else still goes straight to
  `main`. By hand: `gh api repos/<owner>/<action>/commits/<tag> --jq .sha`, write commit and version into the
  workflow. `dtolnay/rust-toolchain` is pinned on its `stable` branch and told `toolchain: stable`.
- **Pinned tools:** `scripts/install-wasm-opt.sh` holds the version and the SHA-256 of binaryen's Linux archive
  (both from its release page); `wasm-bindgen` follows `src-tauri/wasm/Cargo.lock`.
- **Known vulnerabilities:** the job **Weekly (known vulnerabilities)** of the CI runs `cargo audit` on both lock
  files and `pnpm audit --prod` every Monday and when the CI is started by hand – an error annotation, never on a
  push. An advisory that does not apply gets an entry with its reason in `src-tauri/.cargo/audit.toml`
  (`[advisories] ignore = [...]`). After changing dependencies: `pnpm notices` and `pnpm licenses:report`.
- **Signing secrets** reach only the bundler: they are exported right before it (after `pnpm install` and the
  sidecar build) and emptied right after it.

## Open items

- **Auto-update** (`tauri-plugin-updater`) only after code signing and the first public release
  (`TAURI_SIGNING_PRIVATE_KEY` is commented out in the workflow).
- Windows MSI without “Open with” (NSIS only) – add a WiX fragment if needed.

## Verification (acceptance)

| OS | What | Status |
|---|---|---|
| Linux | Install `.deb` (`apt install ./…deb`), launch, About shows version; `.desktop` includes `MimeType` | built and installed in container (prompt 012) |
| macOS | Open `.dmg`, drag app to Applications, launch (unsigned: right-click → Open) | open – first workflow run |
| Windows | Install `-setup.exe` without admin, launch; install/uninstall `.msi` | open – first workflow run |
