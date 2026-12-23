[English](../release.md) · [Deutsch](../de/release.md) · [Français](../fr/release.md) · **Español** · [Polski](../pl/release.md) · [Русский](../ru/release.md)

# Publicación y distribución

> Estado: prompt 012, tomado de comic-commander-tauri (prompt 012) y files-and-folders-tauri (diseño 017). **Las
> etiquetas, la publicación y la firma requieren la aprobación expresa de Marc.** Licencia: **MIT**
> ([`LICENSE`](../../LICENSE), `license` en `Cargo.toml`/`package.json`, `bundle.license` en `tauri.conf.json`).

## Versión – fuente única

| Archivo | Versión |
|---|---|
| `package.json` | **Fuente** (`"version"`) |
| `src-tauri/tauri.conf.json` | `"version": "../package.json"` – Tauri la lee de ahí (app, paquetes, Acerca de) |
| `src-tauri/Cargo.toml`, `Cargo.lock` | Copia, actualizada por `scripts/version.mjs` |

```bash
pnpm version:set 0.2.0      # actualiza package.json, Cargo.toml, Cargo.lock (sin commit, sin etiqueta)
pnpm version:check          # parte de `pnpm check` y de ambos workflows
```

## El pipeline (`.github/workflows/release.yml`, prompt 014)

| Job | Qué hace | Se ejecuta |
|---|---|---|
| **Pre-flight** | Comprueba que las versiones coincidan (y = etiqueta), ejecuta todos los `scripts/*.test.mjs`, genera las notas de la versión desde la última etiqueta (en el resumen de la ejecución y en el borrador); en borrador: crea **el único** borrador de release (o reutiliza el de una ejecución previa) y pasa su ID a los jobs de paquetes – dejar que lo crearan ellos mismos generó dos borradores en v1.3.0 | siempre |
| **Packages (macos / linux / windows)** | `pnpm notices:check`, firma opcional, compilación con `tauri-action`; luego `scripts/collect-packages.mjs`: comprueba que estén todos los paquetes esperados (dmg + app / msi + setup.exe / deb + rpm + AppImage), anota tamaños y SHA-256 en el resumen. Linux: `.deb` incluye binario, avisos de licencia y `.desktop` con `%F`/`MimeType`. macOS: app universal (x86_64 + arm64), avisos incluidos, tipos de documento con rango `Alternate`. Artefacto `packages-<os>` (14 días) | siempre |
| **SHA256SUMS.txt** | Un archivo de sumas de verificación para todos los paquetes, comprobado con `sha256sum -c`; artefacto y – en borrador – adjunto a la release. En borrador se calcula a partir de los archivos **de la release** (`scripts/release-sums.mjs`): `tauri-action` empaqueta el `.app` de macOS por su cuenta (`editlicious_universal.app.tar.gz`, bytes distintos a nuestro archivo); todos los demás paquetes de la release deben coincidir byte a byte con la compilación | siempre |

| Disparador | Resultado |
|---|---|
| Actions → **Release** → Run workflow, modo **`dry-run`** (predeterminado) | Solo paquetes + sumas como artefactos – **sin etiqueta, sin release**. Para probar el pipeline en cualquier momento |
| Run workflow, modo **`draft`** | Además crea un **borrador** de release `vX.Y.Z` (la etiqueta solo se crea al publicar) |
| Hacer push de la etiqueta `vX.Y.Z` | Borrador para esa etiqueta (la etiqueta debe coincidir con `package.json`) |

Nunca se publica automáticamente. Las versiones `0.x` se crean como *pre-release*.

## Proceso de publicación (lista de comprobación)

1. `main` está en verde (workflow **CI**: frontend + Rust en Linux, macOS, Windows) y un **ensayo** (`dry-run`) salió
   en verde.
2. `pnpm version:set X.Y.Z`, `pnpm check`, commit `chore: release X.Y.Z`, push.
3. Revisar las notas de la versión: `pnpm release:notes` (Conventional Commits desde la última etiqueta, agrupados:
   Breaking, Features, Fixes, Performance, Docs; `chore`/`test`/`ci` omitidos). El workflow las inserta en el borrador.
4. Subir la etiqueta – `git tag vX.Y.Z && git push origin vX.Y.Z` – **o** ejecutar el workflow en modo `draft`.
5. Instalar y arrancar los paquetes del borrador (ver «Verificación»), ajustar el texto si hace falta y publicar el
   borrador.
6. Sitio web: actualizar la tabla de descargas («planned» → enlaces a la página de release) en `site/index.html` y
   subirla.

Duración: aprox. 15–25 min (macOS universal es el runner más lento). Si un runner falla, los demás continúan
(`fail-fast: false`); reintentar con «Re-run failed jobs».

## Paquetes por SO (`tauri.conf.json` → `bundle`)

| SO | Paquetes | Ajustes |
|---|---|---|
| macOS | `.app`, `.dmg` (universal: Apple Silicon + Intel) | `minimumSystemVersion` **12.0**, `hardenedRuntime`, ventana DMG 660×400 |
| Windows | `.msi` (WiX), `-setup.exe` (NSIS) | NSIS `installMode: currentUser` (sin permisos de administrador), inglés/alemán; WebView2 mediante bootstrapper; `upgradeCode` fijo de WiX `0caa1787-…` (**no cambiar nunca** – de lo contrario una actualización no sustituye la versión anterior) |
| Linux | `.deb`, `.rpm`, `.AppImage` | Tauri añade dependencias (`libwebkit2gtk-4.1-0`, `libgtk-3-0`); sección deb `editors`; AppImage sin GStreamer. Compilado en `ubuntu-22.04` (glibc más antigua) |

En local: `pnpm tauri:build:mac` (universal, requiere `rustup target add aarch64-apple-darwin x86_64-apple-darwin`),
`pnpm tauri:build:mac:local` (solo arquitectura local), `pnpm tauri:build:linux`, `pnpm tauri:build:windows`.

## Sidecar MCP (prompt 016)

El binario de IA `editlicious-mcp` (crate `ed-mcp`) va en cada paquete junto al ejecutable de la app. Antes de
`tauri-action`, el workflow lo compila con `node scripts/mcp-sidecar.mjs` (macOS: `universal-apple-darwin` vía `lipo`)
en `src-tauri/binaries/editlicious-mcp-<triple>` y compila con `--config src-tauri/tauri.sidecar.conf.json`
(`bundle.externalBin`). En local: `pnpm mcp:build` y luego `pnpm tauri build --config src-tauri/tauri.sidecar.conf.json`.
Se firma junto con la aplicación (macOS: dentro del bundle).

## Asociación de archivos («Abrir con editlicious»)

| SO | Cómo | Efecto |
|---|---|---|
| macOS | `bundle.fileAssociations` (rango `Alternate`) → `CFBundleDocumentTypes` | Aparece en «Abrir con», **no** se convierte en predeterminada. Finder envía los archivos como `RunEvent::Opened`, incluso a la app ya abierta |
| Windows | Asociaciones de Tauri **desactivadas** (`tauri.windows.conf.json`), en su lugar hook NSIS `src-tauri/windows/open-with.nsh` | Registra la app en `HKCU\Software\Classes\Applications\editlicious.exe` y en la `OpenWithList` de las extensiones – «Abrir con», sin desplazar al Bloc de notas como predeterminado; la desinstalación limpia el registro. El MSI no registra nada |
| Linux | `fileAssociations` → `MimeType=text/plain` en el archivo `.desktop` | En el gestor de archivos bajo «Abrir con» |

Una segunda ejecución (Windows/Linux, «Abrir con» con la app ya en marcha) reenvía sus archivos a la instancia activa
mediante `tauri-plugin-single-instance` (evento `open-files`) y trae la ventana al frente. Los archivos que llegan
antes de arrancar la interfaz esperan en Rust y llegan con `startup_paths`.

## Avisos de licencia e informe de licencias

**[`docs/licenses.md`](../licenses.md)** (`pnpm licenses:report`, de files-and-folders `scripts/licenses.mjs`): resumen
de licencias de todos los crates y paquetes npm. `pnpm licenses:check` (en `pnpm check`) falla si el informe está
desactualizado o si alguna dependencia distribuida no tiene una licencia puramente permisiva ni figura en `REVIEWED`
(con justificación; hoy: crates MPL-2.0 de Tauri, usados sin modificar).

**[`THIRD-PARTY-NOTICES.txt`](../../THIRD-PARTY-NOTICES.txt)** en la raíz del repositorio, generado con `pnpm notices`
(`scripts/notices.mjs`): textos completos de licencia de todos los componentes distribuidos – crates Rust de las
dependencias normales de todas las plataformas destino (`cargo metadata`), paquetes npm en tiempo de ejecución y la
fuente **Yellowtail** (Astigmatic, Apache-2.0), cuyos contornos forman el logotipo (`scripts/notices/yellowtail.txt`).

El archivo va incluido en cada paquete (`bundle.resources`). `pnpm check` y el workflow de release comprueban con
`pnpm notices:check` que esté al día – **ejecutar `pnpm notices` tras cada cambio de dependencias** y hacer commit del
archivo.

## Firma y notarización (preparadas, sin configurar)

Sin secretos, `release.yml` genera paquetes **sin firmar**: macOS – clic derecho → Abrir (o Ajustes del Sistema →
Privacidad y seguridad → «Abrir de todos modos»); Windows – SmartScreen «Más información» → «Ejecutar de todas formas».
Los secretos se configuran en GitHub → Settings → Secrets and variables → Actions. Sirven los mismos certificados que
para Files and Folders y Comic Commander (paso a paso: files-and-folders-tauri `docs/macos-signing.md`).

### macOS – Developer ID + notarización

| Secreto | Contenido |
|---|---|
| `APPLE_CERTIFICATE` | `.p12` del certificado Developer ID Application, en base64 (`base64 -i cert.p12`) |
| `APPLE_CERTIFICATE_PASSWORD` | Contraseña del `.p12` |
| `APPLE_SIGNING_IDENTITY` | p. ej. `Developer ID Application: … (TEAMID)` |
| `APPLE_API_ISSUER`, `APPLE_API_KEY`, `APPLE_API_PRIVATE_KEY` | recomendado: clave API de App Store Connect – Issuer ID, Key ID, contenido del `.p8` |
| `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID` | alternativa: Apple ID, contraseña específica de app, Team ID |

Solo se pasan al empaquetador los secretos definidos; Tauri firma con Hardened Runtime y notariza. La app no necesita
entitlements (sin sandbox).

### Windows – firma de código

| Secreto | Contenido |
|---|---|
| `WINDOWS_CERTIFICATE` | `.pfx`, en base64 |
| `WINDOWS_CERTIFICATE_PASSWORD` | Contraseña del `.pfx` |

El workflow lo importa y configura `bundle.windows.certificateThumbprint`; Tauri firma `.exe`, `.msi` y el instalador
NSIS (SHA-256, sellado de tiempo DigiCert). Claves en hardware/HSM (habitual hoy en día): usar en su lugar
`bundle.windows.signCommand` (p. ej. Azure Trusted Signing) – pendiente.

### Linux

No requiere firma.

## Dependencias y acciones fijadas (prompt 041)

- **Las acciones están fijadas a commits** (`uses: owner/action@<40 hex> # versión`); `scripts/workflows.test.mjs`
  (en `pnpm check`) rechaza lo demás, también un checkout que conserva credenciales sin hacer push y un
  `contents: write` por encima de un job.
- **Renovar:** Dependabot (`.github/dependabot.yml`) abre cada lunes pull requests (acciones, cargo, npm,
  agrupadas); la CI las comprueba, Marc las fusiona. A mano: `gh api repos/<owner>/<action>/commits/<tag> --jq .sha`.
- **Herramientas fijadas:** `scripts/install-wasm-opt.sh` (versión y SHA-256 de binaryen); `wasm-bindgen` sigue a
  `src-tauri/wasm/Cargo.lock`.
- **Vulnerabilidades conocidas:** el job **Weekly (known vulnerabilities)** ejecuta `cargo audit` (dos archivos lock)
  y `pnpm audit --prod` cada lunes y a mano – nunca en un push. Excepciones con su motivo:
  `src-tauri/.cargo/audit.toml`.
- **Secretos de firma:** se exportan justo antes del empaquetador y se vacían justo después.

## Pendiente

- **Actualización automática** (`tauri-plugin-updater`) solo tras la firma y la primera publicación pública
  (`TAURI_SIGNING_PRIVATE_KEY` está comentado en el workflow).
- MSI de Windows sin «Abrir con» (solo NSIS) – añadir fragmento WiX si hace falta.

## Verificación (aceptación)

| SO | Qué comprobar | Estado |
|---|---|---|
| Linux | Instalar `.deb` (`apt install ./…deb`), abrir, Acerca de muestra la versión; `.desktop` con `MimeType` | compilado e instalado en contenedor (prompt 012) |
| macOS | Abrir `.dmg`, arrastrar la app a Aplicaciones, abrir (sin firmar: clic derecho → Abrir) | pendiente – primera ejecución del workflow |
| Windows | Instalar `-setup.exe` sin admin, abrir; instalar/desinstalar `.msi` | pendiente – primera ejecución del workflow |
