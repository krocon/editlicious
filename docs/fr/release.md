[English](../release.md) · [Deutsch](../de/release.md) · **Français** · [Español](../es/release.md) · [Polski](../pl/release.md) · [Русский](../ru/release.md)

# Publication et distribution

> État : prompt 012, repris de comic-commander-tauri (prompt 012) et files-and-folders-tauri (design 017). **Les tags,
> la publication et la signature ne se font qu'avec l'accord explicite de Marc.** Licence : **MIT**
> ([`LICENSE`](../../LICENSE), `license` dans `Cargo.toml`/`package.json`, `bundle.license` dans `tauri.conf.json`).

## Version – source unique

| Fichier | Version |
|---|---|
| `package.json` | **Source** (`"version"`) |
| `src-tauri/tauri.conf.json` | `"version": "../package.json"` – Tauri la lit directement là (app, paquets, À propos) |
| `src-tauri/Cargo.toml`, `Cargo.lock` | Copie, mise à jour par `scripts/version.mjs` |

```bash
pnpm version:set 0.2.0      # met à jour package.json, Cargo.toml, Cargo.lock (aucun commit, aucun tag)
pnpm version:check          # exécuté dans `pnpm check` et dans les deux workflows
```

## Le pipeline (`.github/workflows/release.yml`, prompt 014)

| Job | Rôle | Exécution |
|---|---|---|
| **Pre-flight** | Vérifie la cohérence des versions (et = tag), lance tous les `scripts/*.test.mjs`, génère les notes de version depuis le dernier tag (dans le résumé du run et dans le brouillon) ; en mode brouillon : crée **l'unique** brouillon de release (ou réutilise celui d'un run précédent) et passe son ID aux jobs de paquets – les laisser le créer eux-mêmes avait produit deux brouillons pour la v1.3.0 | toujours |
| **Packages (macos / linux / windows)** | `pnpm notices:check`, signature optionnelle, compilation avec `tauri-action` ; puis `scripts/collect-packages.mjs` : vérifie la présence de tous les paquets attendus (dmg + app / msi + setup.exe / deb + rpm + AppImage), inscrit tailles et SHA-256 dans le résumé. Linux : `.deb` contient le binaire, les notices de licence et `.desktop` avec `%F`/`MimeType`. macOS : app universelle (x86_64 + arm64), notices incluses, types de documents au rang `Alternate`. Artefact `packages-<os>` (14 jours) | toujours |
| **SHA256SUMS.txt** | Un seul fichier de sommes de contrôle pour tous les paquets, vérifié via `sha256sum -c` ; publié comme artefact et – en mode brouillon – joint à la release. Pour un brouillon, calculé sur les fichiers **de la release** (`scripts/release-sums.mjs`) : `tauri-action` réarchive lui-même le `.app` macOS (`editlicious_universal.app.tar.gz`, octets différents de notre archive) ; tous les autres paquets doivent correspondre octet par octet au build | toujours |

| Déclencheur | Résultat |
|---|---|
| Actions → **Release** → Run workflow, mode **`dry-run`** (par défaut) | Uniquement paquets + sommes de contrôle en artefacts – **aucun tag, aucune release**. Permet de tester le pipeline à tout moment |
| Run workflow, mode **`draft`** | Crée en plus un **brouillon** de release `vX.Y.Z` (le tag n'est créé qu'à la publication) |
| Pousser le tag `vX.Y.Z` | Brouillon associé à ce tag (le tag doit correspondre à `package.json`) |

Rien n'est jamais publié automatiquement. Les versions `0.x` sont marquées comme préversions (*pre-release*).

## Déroulement d'une release (liste de contrôle)

1. `main` est vert (workflow **CI** : frontend + Rust sur Linux, macOS, Windows) et un **test à blanc** (`dry-run`)
   a réussi.
2. `pnpm version:set X.Y.Z`, `pnpm check`, commit `chore: release X.Y.Z`, push.
3. Consulter les notes de version : `pnpm release:notes` (Conventional Commits depuis le dernier tag, regroupés :
   Breaking, Features, Fixes, Performance, Docs ; `chore`/`test`/`ci` masqués). Le workflow les place lui-même dans le
   brouillon.
4. Pousser le tag – `git tag vX.Y.Z && git push origin vX.Y.Z` – **ou** lancer le workflow en mode `draft`.
5. Installer et lancer les paquets du brouillon (voir « Vérification »), ajuster le texte si nécessaire, publier le
   brouillon.
6. Site web : mettre à jour le tableau de téléchargement (« planned » → liens vers la page de release) dans
   `site/index.html` et mettre en ligne.

Durée : env. 15–25 min (macOS universal est le runner le plus lent). Un runner en échec ne coupe pas les autres
(`fail-fast: false`) ; relancer via « Re-run failed jobs ».

## Paquets par OS (`tauri.conf.json` → `bundle`)

| OS | Paquets | Paramètres |
|---|---|---|
| macOS | `.app`, `.dmg` (universel : Apple Silicon + Intel) | `minimumSystemVersion` **12.0**, `hardenedRuntime`, fenêtre DMG 660×400 |
| Windows | `.msi` (WiX), `-setup.exe` (NSIS) | NSIS `installMode: currentUser` (sans droits administrateur), anglais/allemand ; WebView2 par bootstrapper ; `upgradeCode` WiX fixe `0caa1787-…` (**ne jamais modifier**, sinon une mise à jour ne remplace pas l'ancienne version) |
| Linux | `.deb`, `.rpm`, `.AppImage` | Dépendances (`libwebkit2gtk-4.1-0`, `libgtk-3-0`) ajoutées par Tauri ; section deb `editors` ; AppImage sans GStreamer. Compilé sur `ubuntu-22.04` (glibc plus ancienne) |

En local : `pnpm tauri:build:mac` (universel, nécessite `rustup target add aarch64-apple-darwin x86_64-apple-darwin`),
`pnpm tauri:build:mac:local` (architecture courante uniquement), `pnpm tauri:build:linux`, `pnpm tauri:build:windows`.

## Sidecar MCP (prompt 016)

Le binaire IA `editlicious-mcp` (crate `ed-mcp`) est inclus dans chaque paquet aux côtés de l'application. Avant
`tauri-action`, le workflow le compile avec `node scripts/mcp-sidecar.mjs` (macOS : `universal-apple-darwin` via `lipo`)
dans `src-tauri/binaries/editlicious-mcp-<triple>` puis compile avec `--config src-tauri/tauri.sidecar.conf.json`
(`bundle.externalBin`). En local : `pnpm mcp:build` puis `pnpm tauri build --config src-tauri/tauri.sidecar.conf.json`.
Il est signé avec l'application (macOS : dans le bundle).

## Association de fichiers (« Ouvrir avec editlicious »)

| OS | Mécanisme | Effet |
|---|---|---|
| macOS | `bundle.fileAssociations` (rang `Alternate`) → `CFBundleDocumentTypes` | Apparaît dans « Ouvrir avec », ne devient **pas** l'application par défaut. Le Finder envoie les fichiers via `RunEvent::Opened` – y compris à l'app déjà ouverte |
| Windows | Associations Tauri **désactivées** (`tauri.windows.conf.json`), remplacées par le hook NSIS `src-tauri/windows/open-with.nsh` | Enregistre l'app sous `HKCU\Software\Classes\Applications\editlicious.exe` et dans l'`OpenWithList` des extensions – « Ouvrir avec », sans évincer le Bloc-notes par défaut ; la désinstallation nettoie le registre. Le MSI n'inscrit rien |
| Linux | `fileAssociations` → `MimeType=text/plain` dans le fichier `.desktop` | Apparaît dans « Ouvrir avec » du gestionnaire de fichiers |

Un second lancement (Windows/Linux, « Ouvrir avec » alors que l'app tourne) transmet ses fichiers à l'instance en cours
via `tauri-plugin-single-instance` (événement `open-files`) et ramène la fenêtre au premier plan. Les fichiers reçus
avant le démarrage de l'interface patientent côté Rust et arrivent via `startup_paths`.

## Notices de licence et rapport de licences

**[`docs/licenses.md`](../licenses.md)** (`pnpm licenses:report`, issu de files-and-folders `scripts/licenses.mjs`) :
aperçu des licences de tous les crates et paquets npm. `pnpm licenses:check` (dans `pnpm check`) échoue si le rapport
n'est pas à jour ou si une dépendance livrée n'a pas une licence purement permissive et ne figure pas dans `REVIEWED`
(avec justification ; aujourd'hui : les crates MPL-2.0 de Tauri, utilisés sans modification).

**[`THIRD-PARTY-NOTICES.txt`](../../THIRD-PARTY-NOTICES.txt)** à la racine du dépôt, généré par `pnpm notices`
(`scripts/notices.mjs`) : textes complets des licences de tous les composants livrés – crates Rust des dépendances
normales de toutes les plateformes cibles (`cargo metadata`), paquets npm d'exécution, plus la police **Yellowtail**
(Astigmatic, Apache-2.0) dont les contours composent le logotype (`scripts/notices/yellowtail.txt`).

Ce fichier est inclus dans chaque paquet (`bundle.resources`). `pnpm check` et le workflow de release vérifient via
`pnpm notices:check` qu'il est à jour – **exécuter `pnpm notices` après chaque modification de dépendances** et
commiter le fichier.

## Signature et notarisation (préparées, non configurées)

Sans secrets, `release.yml` produit des paquets **non signés** : macOS – clic droit → Ouvrir (ou Réglages Système →
Confidentialité et sécurité → « Ouvrir quand même ») ; Windows – SmartScreen « Informations complémentaires » →
« Exécuter quand même ».
Secrets dans GitHub → Settings → Secrets and variables → Actions. Les mêmes certificats que pour Files and Folders et
Comic Commander fonctionnent ici aussi (guide pas à pas : files-and-folders-tauri `docs/macos-signing.md`).

### macOS – Developer ID + notarisation

| Secret | Contenu |
|---|---|
| `APPLE_CERTIFICATE` | `.p12` du certificat Developer ID Application, en base64 (`base64 -i cert.p12`) |
| `APPLE_CERTIFICATE_PASSWORD` | Mot de passe du `.p12` |
| `APPLE_SIGNING_IDENTITY` | ex. `Developer ID Application: … (TEAMID)` |
| `APPLE_API_ISSUER`, `APPLE_API_KEY`, `APPLE_API_PRIVATE_KEY` | recommandé : clé API App Store Connect – Issuer ID, Key ID, contenu du `.p8` |
| `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID` | alternative : identifiant Apple, mot de passe d'application, Team ID |

Seuls les secrets définis sont transmis au bundler ; Tauri signe avec Hardened Runtime et notarise. L'application n'a
pas besoin d'entitlements (pas de sandbox).

### Windows – signature de code

| Secret | Contenu |
|---|---|
| `WINDOWS_CERTIFICATE` | `.pfx`, en base64 |
| `WINDOWS_CERTIFICATE_PASSWORD` | Mot de passe du `.pfx` |

Le workflow l'importe et définit `bundle.windows.certificateThumbprint` ; Tauri signe `.exe`, `.msi` et l'installateur
NSIS (SHA-256, horodatage DigiCert). Clés sur matériel/HSM (usage courant aujourd'hui) : utiliser à la place
`bundle.windows.signCommand` (p. ex. Azure Trusted Signing) – en attente.

### Linux

Aucune signature requise.

## Dépendances et actions figées (prompt 041)

- **Les actions sont figées sur des commits** (`uses: owner/action@<40 hex> # version`) ; `scripts/workflows.test.mjs`
  (dans `pnpm check`) refuse tout le reste, ainsi qu’un checkout qui garde ses identifiants sans pousser et un
  `contents: write` au-dessus d’un job.
- **Renouveler :** Dependabot (`.github/dependabot.yml`) ouvre chaque lundi des pull requests (actions, cargo, npm,
  groupées) ; la CI les vérifie, Marc les fusionne. À la main : `gh api repos/<owner>/<action>/commits/<tag> --jq .sha`.
- **Outils figés :** `scripts/install-wasm-opt.sh` (version et SHA-256 de binaryen) ; `wasm-bindgen` suit
  `src-tauri/wasm/Cargo.lock`.
- **Vulnérabilités connues :** le job **Weekly (known vulnerabilities)** lance `cargo audit` (deux fichiers lock) et
  `pnpm audit --prod` chaque lundi et à la demande – jamais sur un push. Exceptions motivées :
  `src-tauri/.cargo/audit.toml`.
- **Secrets de signature :** exportés juste avant le bundler, vidés juste après.

## En suspens

- **Mise à jour automatique** (`tauri-plugin-updater`) uniquement après la signature et la première publication publique
  (`TAURI_SIGNING_PRIVATE_KEY` est commenté dans le workflow).
- MSI Windows sans « Ouvrir avec » (NSIS uniquement) – ajouter un fragment WiX si besoin.

## Vérification (recette)

| OS | Quoi | État |
|---|---|---|
| Linux | Installer `.deb` (`apt install ./…deb`), lancer, « À propos » affiche la version ; `.desktop` avec `MimeType` | compilé et installé en conteneur (prompt 012) |
| macOS | Ouvrir `.dmg`, glisser l'app dans Applications, lancer (non signée : clic droit → Ouvrir) | ouvert – premier passage du workflow |
| Windows | Installer `-setup.exe` sans droits admin, lancer ; installer/désinstaller `.msi` | ouvert – premier passage du workflow |
