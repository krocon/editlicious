[English](../release.md) · [Deutsch](../de/release.md) · [Français](../fr/release.md) · [Español](../es/release.md) · [Polski](../pl/release.md) · **Русский**

# Релизы и дистрибуция

> Состояние: промпт 012, перенесено из comic-commander-tauri (промпт 012) и files-and-folders-tauri (проект 017).
> **Теги, публикация и цифровая подпись — только с явного одобрения Марка.** Лицензия: **MIT**
> ([`LICENSE`](../../LICENSE), `license` в `Cargo.toml`/`package.json`, `bundle.license` в `tauri.conf.json`).

## Версия — единый источник

| Файл | Версия |
|---|---|
| `package.json` | **Источник** (`"version"`) |
| `src-tauri/tauri.conf.json` | `"version": "../package.json"` — Tauri берёт её оттуда (приложение, пакеты, «О программе») |
| `src-tauri/Cargo.toml`, `Cargo.lock` | Копия, обновляется скриптом `scripts/version.mjs` |

```bash
pnpm version:set 0.2.0      # записывает package.json, Cargo.toml, Cargo.lock (без коммита и тега)
pnpm version:check          # часть `pnpm check` и обоих workflow
```

## Пайплайн (`.github/workflows/release.yml`, промпт 014)

| Задача (Job) | Что делает | Запускается |
|---|---|---|
| **Pre-flight** | Проверяет совпадение версий (и = тег), запускает все `scripts/*.test.mjs`, генерирует примечания к релизу с последнего тега (в сводку запуска и в черновик); при черновике: создаёт **единый** черновик релиза (или берёт существующий от прошлого запуска) и передаёт его ID задачам пакетов — когда они создавали его сами, на v1.3.0 получилось два черновика | всегда |
| **Packages (macos / linux / windows)** | `pnpm notices:check`, опциональная подпись, сборка через `tauri-action`; затем `scripts/collect-packages.mjs`: проверяет наличие всех ожидаемых пакетов (dmg + app / msi + setup.exe / deb + rpm + AppImage), добавляет размеры и SHA-256 в сводку. Linux: `.deb` содержит бинарник, лицензионные уведомления и `.desktop` с `%F`/`MimeType`. macOS: универсальное приложение (x86_64 + arm64), уведомления внутри, типы документов с рангом `Alternate`. Артефакт `packages-<os>` (14 дней) | всегда |
| **SHA256SUMS.txt** | Единый файл контрольных сумм для всех пакетов, проверяется `sha256sum -c`; публикуется как артефакт и — при черновике — прикрепляется к релизу. Для черновика считается по файлам **в самом релизе** (`scripts/release-sums.mjs`): `tauri-action` сам перепаковывает macOS `.app` (`editlicious_universal.app.tar.gz`, байты отличаются от нашего архива); все остальные пакеты должны совпадать со сборкой побайтово | всегда |

| Триггер | Результат |
|---|---|
| Actions → **Release** → Run workflow, режим **`dry-run`** (по умолчанию) | Только пакеты + контрольные суммы как артефакты — **без тега, без релиза**. Можно проверять пайплайн в любой момент |
| Run workflow, режим **`draft`** | Дополнительно создаёт **черновик** релиза `vX.Y.Z` (тег появляется только при публикации) |
| Пуш тега `vX.Y.Z` | Черновик для этого тега (тег должен совпадать с `package.json`) |

Автоматической публикации нет никогда. Версии `0.x` создаются как *pre-release*.

## Порядок выпуска релиза (чек-лист)

1. `main` зелёный (workflow **CI**: фронтенд + Rust на Linux, macOS, Windows), и **пробный прогон** (`dry-run`) прошёл
   успешно.
2. `pnpm version:set X.Y.Z`, `pnpm check`, коммит `chore: release X.Y.Z`, пуш.
3. Просмотреть примечания к релизу: `pnpm release:notes` (Conventional Commits с последнего тега, сгруппировано:
   Breaking, Features, Fixes, Performance, Docs; `chore`/`test`/`ci` скрыты). Workflow сам вставит их в черновик.
4. Запушить тег — `git tag vX.Y.Z && git push origin vX.Y.Z` — **или** запустить workflow в режиме `draft`.
5. Установить и запустить пакеты из черновика (см. «Проверка»), при необходимости поправить текст, опубликовать
   черновик.
6. Сайт: обновить таблицу загрузок («planned» → ссылки на страницу релиза) в `site/index.html` и выложить.

Длительность: около 15–25 мин (самый медленный раннер — macOS universal). Сбой одного раннера не останавливает
остальные (`fail-fast: false`); перезапуск — через «Re-run failed jobs».

## Пакеты по ОС (`tauri.conf.json` → `bundle`)

| ОС | Пакеты | Настройки |
|---|---|---|
| macOS | `.app`, `.dmg` (универсальный: Apple Silicon + Intel) | `minimumSystemVersion` **12.0**, `hardenedRuntime`, окно DMG 660×400 |
| Windows | `.msi` (WiX), `-setup.exe` (NSIS) | NSIS `installMode: currentUser` (без прав администратора), английский/немецкий; WebView2 через bootstrapper; фиксированный WiX `upgradeCode` `0caa1787-…` (**никогда не менять** — иначе обновление не заменит старую версию) |
| Linux | `.deb`, `.rpm`, `.AppImage` | Зависимости (`libwebkit2gtk-4.1-0`, `libgtk-3-0`) добавляет Tauri; раздел deb `editors`; AppImage без GStreamer. Собирается на `ubuntu-22.04` (более старая glibc) |

Локально: `pnpm tauri:build:mac` (универсальная сборка, требуется `rustup target add aarch64-apple-darwin x86_64-apple-darwin`),
`pnpm tauri:build:mac:local` (только текущая архитектура), `pnpm tauri:build:linux`, `pnpm tauri:build:windows`.

## MCP-сайдкар (промпт 016)

ИИ-помощник `editlicious-mcp` (крейт `ed-mcp`) включается в каждый пакет рядом с исполняемым файлом приложения. Перед
`tauri-action` workflow собирает его через `node scripts/mcp-sidecar.mjs` (macOS: `universal-apple-darwin` через `lipo`)
в `src-tauri/binaries/editlicious-mcp-<triple>` и собирает приложение с `--config src-tauri/tauri.sidecar.conf.json`
(`bundle.externalBin`). Локально: `pnpm mcp:build`, затем `pnpm tauri build --config src-tauri/tauri.sidecar.conf.json`.
Подписывается вместе с приложением (macOS: внутри бандла).

## Ассоциации файлов («Открыть с помощью editlicious»)

| ОС | Как | Эффект |
|---|---|---|
| macOS | `bundle.fileAssociations` (ранг `Alternate`) → `CFBundleDocumentTypes` | Появляется в «Открыть в программе», **не** становится программой по умолчанию. Finder передаёт файлы через `RunEvent::Opened` — в том числе уже запущенному приложению |
| Windows | Ассоциации Tauri **отключены** (`tauri.windows.conf.json`), вместо них NSIS-хук `src-tauri/windows/open-with.nsh` | Регистрирует приложение в `HKCU\Software\Classes\Applications\editlicious.exe` и в `OpenWithList` расширений — «Открыть с помощью», не вытесняя «Блокнот» по умолчанию; при удалении очищает реестр. MSI ничего не регистрирует |
| Linux | `fileAssociations` → `MimeType=text/plain` в `.desktop`-файле | В файловом менеджере в меню «Открыть с помощью» |

Повторный запуск (Windows/Linux, «Открыть с помощью» при уже открытом приложении) передаёт файлы работающему экземпляру
через `tauri-plugin-single-instance` (событие `open-files`) и выводит окно на передний план. Файлы, пришедшие до
запуска интерфейса, ждут в Rust и передаются через `startup_paths`.

## Лицензионные уведомления и отчёт о лицензиях

**[`docs/licenses.md`](../licenses.md)** (`pnpm licenses:report`, из files-and-folders `scripts/licenses.mjs`): сводка
лицензий всех крейтов и npm-пакетов. `pnpm licenses:check` (в составе `pnpm check`) падает, если отчёт устарел или
какая-либо поставляемая зависимость не имеет чисто пермиссивной лицензии и не указана в `REVIEWED` (с обоснованием;
сейчас: MPL-2.0-крейты Tauri, используемые без изменений).

**[`THIRD-PARTY-NOTICES.txt`](../../THIRD-PARTY-NOTICES.txt)** в корне репозитория, создаётся командой `pnpm notices`
(`scripts/notices.mjs`): тексты лицензий всех поставляемых компонентов — Rust-крейты обычных зависимостей всех целевых
платформ (`cargo metadata`), рантайм-пакеты npm, а также шрифт **Yellowtail** (Astigmatic, Apache-2.0), контуры
которого использованы в логотипе (`scripts/notices/yellowtail.txt`).

Файл включается в каждый пакет (`bundle.resources`). `pnpm check` и релизный workflow проверяют его актуальность через
`pnpm notices:check` — **после любого изменения зависимостей запускайте `pnpm notices`** и коммитьте файл.

## Подпись и нотаризация (подготовлено, не настроено)

Без секретов `release.yml` собирает **неподписанные** пакеты: macOS — правый клик → Открыть (или «Системные настройки»
→ «Конфиденциальность и безопасность» → «Всё равно открыть»); Windows — SmartScreen «Подробнее» → «Выполнить в любом
случае».
Секреты задаются в GitHub → Settings → Secrets and variables → Actions. Подойдут те же сертификаты, что и для Files
and Folders и Comic Commander (пошагово: files-and-folders-tauri `docs/macos-signing.md`).

### macOS — Developer ID + нотаризация

| Секрет | Содержимое |
|---|---|
| `APPLE_CERTIFICATE` | `.p12` сертификата Developer ID Application в base64 (`base64 -i cert.p12`) |
| `APPLE_CERTIFICATE_PASSWORD` | Пароль к `.p12` |
| `APPLE_SIGNING_IDENTITY` | например, `Developer ID Application: … (TEAMID)` |
| `APPLE_API_ISSUER`, `APPLE_API_KEY`, `APPLE_API_PRIVATE_KEY` | рекомендуется: API-ключ App Store Connect — Issuer ID, Key ID, содержимое `.p8` |
| `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID` | альтернатива: Apple ID, пароль приложения, Team ID |

Бандлеру передаются только заданные секреты; Tauri подписывает с Hardened Runtime и отправляет на нотаризацию.
Entitlements приложению не нужны (песочницы нет).

### Windows — подпись кода

| Секрет | Содержимое |
|---|---|
| `WINDOWS_CERTIFICATE` | `.pfx` в base64 |
| `WINDOWS_CERTIFICATE_PASSWORD` | Пароль к `.pfx` |

Workflow импортирует сертификат и задаёт `bundle.windows.certificateThumbprint`; Tauri подписывает `.exe`, `.msi` и
установщик NSIS (SHA-256, метка времени DigiCert). Для аппаратных ключей/HSM (современный стандарт): вместо этого
использовать `bundle.windows.signCommand` (например, Azure Trusted Signing) — открыто.

### Linux

Подпись не требуется.

## Зависимости и закреплённые действия (prompt 041)

- **Действия закреплены на коммитах** (`uses: owner/action@<40 hex> # версия`); `scripts/workflows.test.mjs`
  (в `pnpm check`) не пропускает ничего другого, а также checkout, сохраняющий учётные данные там, где нет push,
  и `contents: write` выше уровня job.
- **Обновление:** Dependabot (`.github/dependabot.yml`) каждый понедельник открывает pull request’ы (действия,
  cargo, npm, по группам); CI их проверяет, Marc их сливает. Вручную:
  `gh api repos/<owner>/<action>/commits/<tag> --jq .sha`.
- **Закреплённые инструменты:** `scripts/install-wasm-opt.sh` (версия и SHA-256 binaryen); `wasm-bindgen` следует за
  `src-tauri/wasm/Cargo.lock`.
- **Известные уязвимости:** job **Weekly (known vulnerabilities)** запускает `cargo audit` (оба lock-файла) и
  `pnpm audit --prod` каждый понедельник и вручную – никогда при push. Исключения с обоснованием:
  `src-tauri/.cargo/audit.toml`.
- **Секреты подписи:** экспортируются непосредственно перед сборщиком пакетов и очищаются сразу после него.

## Открытые вопросы

- **Автообновление** (`tauri-plugin-updater`) — только после настройки подписи и первого публичного релиза
  (`TAURI_SIGNING_PRIVATE_KEY` закомментирован в workflow).
- Windows MSI без «Открыть с помощью» (только NSIS) — при необходимости добавить фрагмент WiX.

## Проверка (приёмка)

| ОС | Что проверить | Статус |
|---|---|---|
| Linux | Установить `.deb` (`apt install ./…deb`), запустить, «О программе» показывает версию; `.desktop` содержит `MimeType` | собрано и установлено в контейнере (промпт 012) |
| macOS | Открыть `.dmg`, перетащить в «Программы», запустить (без подписи: правый клик → Открыть) | открыто — первый запуск workflow |
| Windows | Установить `-setup.exe` без прав администратора, запустить; установить/удалить `.msi` | открыто — первый запуск workflow |
