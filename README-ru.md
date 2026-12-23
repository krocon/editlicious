[English](README.md) · [Deutsch](README-de.md) · [Français](README-fr.md) · [Español](README-es.md) · [Polski](README-pl.md) · **Русский**

<p align="center"><img src="public/icon.svg" width="128" alt=""></p>

<h1 align="center">editlicious</h1>

<p align="center"><b>Спокойный текстовый редактор для работы с клавиатуры и огромных файлов.</b><br>
Миллионы строк. Строки из миллионов символов. Почти никакого лишнего интерфейса.</p>

---

editlicious — это перерождение Java/Swing-редактора 2012 года в виде современного настольного приложения для
**macOS, Windows и Linux**, созданного на [Tauri 2](https://tauri.app), Angular 22 (zoneless, сигналы) и Rust — а на
том же движке ещё и **веб-компонент** для ваших страниц
([npm: `editlicious-editor`](https://www.npmjs.com/package/editlicious-editor)).

**[Скачать](https://github.com/krocon/editlicious/releases/latest)** ·
[Страница продукта](https://krocon.de/products/editlicious/) ·
[Живое демо](https://krocon.de/products/editlicious/demo/)

- **Огромные файлы прежде всего** — текст хранится в структуре *rope* в бэкенде на Rust; окно всегда отрисовывает
  только видимую область, по вертикали *и* по горизонтали.
- **Ничего лишнего** — меню, вкладки и строка состояния скрываются; всё доступно через сочетания клавиш и палитру
  команд.
- **Ваши кодировки и окончания строк** — определяются при загрузке, сохраняются при записи; сохранение атомарное.
- **Журналы, в которые ещё пишут** – новый конец файла появляется без повторного чтения всего файла; «Следить за
  концом файла» показывает новые строки по мере поступления; строки с совпадениями уходят в новый документ.
- **Поиск и замена** с регулярными выражениями, меткой каждого совпадения рядом с полосой прокрутки и переходом к
  строке.
- **Мультикурсор и блочное выделение**, сортировка строк, смена регистра, перемещение, дублирование и объединение
  строк, переключение строчных комментариев.
- **Форматирование и сжатие JSON и XML** – строка в 100 МБ превращается в читаемые строки
  (<kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>F</kbd>) и снова в одну; меняются только пробельные символы, одна отмена возвращает строку.
- **Подсветка синтаксиса** для более чем 70 языков и **тринадцать цветовых схем** от светлых до тёмных.
- **Растущее выделение** по двойному щелчку — слово, часть `snake_case`, сегмент пути, скобки, строка, абзац
  ([`docs/ru/selection.md`](docs/ru/selection.md)).
- **Автодополнение слов** (Ctrl+Пробел) из слов вокруг курсора и характерных слов языка — Java со Spring Boot, Kotlin,
  TypeScript с Angular, Python, SQL и другие, плюс ваши собственные списки
  ([`docs/ru/completion.md`](docs/ru/completion.md)).
- **Десять маркеров слов**, позволяющих переходить между совпадениями (F7), считать их и сохранять при «Копировать как
  HTML» — сплошные цвета для писем.
- **Образцы цветов на полях** (`#hex`, `rgb()`, `hsl()`, `0xAARRGGBB`, `"ffRRGGBB"`), конвертируемые одним действием.
- **Вычисления прямо при наборе** — `255/8=` показывает и подставляет `31,875`.
- **Запись и воспроизведение** — макросы и сценарии набора в человеческом ритме с прямым рендерингом в видео любого
  размера (`editlicious render`, [`docs/ru/scripts.md`](docs/ru/scripts.md)).
- **Управление через ИИ (MCP)** — по желанию (opt-in): Claude Code и другие ассистенты могут открывать, читать,
  печатать и записывать ([`docs/ru/mcp.md`](docs/ru/mcp.md)).
- **Шесть языков интерфейса** — английский, немецкий, французский, испанский, польский и русский
  (`en`, `de`, `fr`, `es`, `pl`, `ru`), с автоматическим определением языка ОС или браузера (`auto`/`system`).

> Текущий релиз и примечания к нему: [Releases](https://github.com/krocon/editlicious/releases/latest). Как создавался
> проект, промпт за промптом: [`prompts/README.md`](prompts/README.md).

![editlicious с файлом Rust, строкой поиска и метками на полосе прокрутки](site/img/main.png)

## Загрузка

Пакеты доступны на [странице релизов](https://github.com/krocon/editlicious/releases/latest) вместе с `SHA256SUMS.txt`:

| ОС | Пакет | Примечание |
|---|---|---|
| macOS 12+ | `.dmg` (Apple Silicon и Intel) | подписано сертификатом Apple Developer ID и нотаризовано Apple |
| Windows 10/11 | установщик `.exe`, `.msi` | пока без цифровой подписи: SmartScreen → Подробнее → Выполнить в любом случае |
| Linux | `.deb`, `.rpm`, `.AppImage` | |

Никакой телеметрии, никаких учётных записей, никаких фоновых проверок обновлений. Единственное, что editlicious
записывает сам: каждые несколько секунд несохранённые изменения открытых документов попадают в папку `recovery`
внутри папки данных приложения (доступна только вам, никогда рядом с вашими файлами), чтобы сбой стоил секунд, а не
вашей работы. Сохранение, закрытие и выход удаляют их; *Настройки → Сохранять несохранённые изменения на случай сбоя*
отключает это.

## Сайт и живое демо

В `site/` лежит промо-страница (один статический HTML-файл, который работает без JavaScript; небольшой локальный скрипт переключает язык), а в `site/demo/` — живое демо, где
настоящий движок редактора (`ed-core`) работает в браузере как WebAssembly. См. [`site/README.md`](site/README.md);
`pnpm site:demo` пересобирает движок, `pnpm site:test` проверяет страницу.

## Встраивание редактора на веб-страницу

Те же представление и движок редактора (как WebAssembly в Web Worker) доступны как самостоятельный компонент — через
npm (`npm install editlicious-editor`) или напрямую с CDN:

```html
<script type="module" src="https://cdn.jsdelivr.net/npm/editlicious-editor/editlicious-editor.js"></script>
<editlicious-editor language="Rust" scheme="one" word-wrap status-bar></editlicious-editor>
```

Атрибуты / свойства: `value`, `language` (грамматика, `TypeScript` или имя файла вроде `app.ts`), `scheme` (`auto`,
одна из 13 схем или `none` — только цвета самой страницы, вместе с `color-scheme`), `readonly`, `word-wrap`,
`line-numbers`, `status-bar`, `tab-width`, `insert-spaces`, `font-size`, `font-family`, `indent-guides`,
`color-swatches`, `overview`, `math-hints`, `word-suggest`, `completion-sources`, `ui-language`
(`auto`/`system`, `en`, `de`, `fr`, `es`, `pl`, `ru`);
только свойства: `completionProvider`, `snippets`. События `ed-change` (ревизия, флаг изменений, число строк и символов
— никогда сам текст), `ed-caret`, `ed-ready`, `ed-marker-click`; методы `getValue()`, `getSlice()`, `setValue()`,
`loadText()`, `focus()`, `runCommand()`, `runAction()`, `find()`, `goTo()`, `playScript()`.

Начиная с версии 1.2 страница может расширять редактор без того, чтобы сам редактор знал её язык — всё опционально:

- **Цвета:** каждый цвет — документированная CSS-переменная на элементе (`--ed-*`, `--syn-*`, `--color-*`).
- **Выделения и диапазоны:** `getSelection()`, `getSelections()`, `getRange()`, `replaceRange()`, `replaceSelection()`.
- **Подсказки:** `completionProvider` — элементы вашей страницы в списке подсказок редактора.
- **Маркеры:** `setMarkers(owner, …)`, `clearMarkers()`, `getMarkers()` — подчёркивания, значки на полях и всплывающие
  подсказки, перемещающиеся вместе с текстом.
- **Сниппеты:** `insertSnippet()` и `snippets` — заполнители, переход по Tab от одного к другому.

В Angular: `<ed-editor [value]="…" language="TypeScript" [readOnly]="true" />`
(`src/app/embed/editlicious-editor.ts`). Сборка через `pnpm build:element` (→ `dist/element/editlicious-editor/`,
npm-пакет `editlicious-editor` — полный справочник см. в [его README](packages/editlicious-editor/README.md));
в `site/embed/` показаны три редактора рядом.

## Разработка

```bash
pnpm install
pnpm tauri dev      # приложение с горячей перезагрузкой (Angular на порту 1440)
pnpm check          # форматирование, линтинг, тесты, сборка, cargo fmt/clippy/test
```

Требования: Node ≥ 22.22.3, pnpm 10, Rust stable ≥ 1.93 и
[предварительные требования Tauri](https://tauri.app/start/prerequisites/) для вашей ОС. Архитектурные решения,
контракты IPC и замеры производительности: [`docs/ru/architecture.md`](docs/ru/architecture.md).

## Релизы

Пакеты для macOS, Windows и Linux собираются workflow *Release* (тег `v*`) как черновик релиза — см.
[`docs/ru/release.md`](docs/ru/release.md). npm-пакет — это каталог `dist/element/editlicious-editor/` после
`pnpm build:element`. Лицензии сторонних компонентов: [`THIRD-PARTY-NOTICES.txt`](THIRD-PARTY-NOTICES.txt).

## Лицензия

[MIT](LICENSE) © 2026 Marc Kronberg. В логотипе использованы контуры шрифта *Yellowtail* от Astigmatic (лицензия Apache 2.0, см. [`THIRD-PARTY-NOTICES.txt`](THIRD-PARTY-NOTICES.txt)).
