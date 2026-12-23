[English](README.md) · [Deutsch](README-de.md) · [Français](README-fr.md) · [Español](README-es.md) · **Polski** · [Русский](README-ru.md)

<p align="center"><img src="public/icon.svg" width="128" alt=""></p>

<h1 align="center">editlicious</h1>

<p align="center"><b>Spokojny edytor tekstu sterowany klawiaturą, stworzony dla ogromnych plików.</b><br>
Miliony wierszy. Wiersze o milionach znaków. Niemal zero zbędnego interfejsu.</p>

---

editlicious to powrót edytora Java/Swing z 2012 roku jako nowoczesnej aplikacji desktopowej dla **macOS, Windows i
Linux**, zbudowanej w oparciu o [Tauri 2](https://tauri.app), Angular 22 (zoneless, sygnały) oraz Rust – a z tym samym
silnikiem także jako **Web Component** dla własnych stron
([npm: `editlicious-editor`](https://www.npmjs.com/package/editlicious-editor)).

**[Pobierz](https://github.com/krocon/editlicious/releases/latest)** ·
[Strona produktu](https://krocon.de/products/editlicious/) ·
[Demo na żywo](https://krocon.de/products/editlicious/demo/)

- **Ogromne pliki na pierwszym miejscu** – tekst żyje w strukturze *rope* po stronie backendu w Ruście; okno rysuje
  wyłącznie widoczny fragment, w pionie *i* w poziomie.
- **Bez rozpraszaczy** – menu, karty i pasek stanu można ukryć; wszystko jest dostępne skrótem klawiszowym oraz przez
  paletę poleceń.
- **Twoje kodowania, twoje końce wierszy** – wykrywane przy otwieraniu, zachowywane przy zapisie; zapis jest atomowy.
- **Logi, do których wciąż się pisze** – nowy koniec pliku pojawia się bez ponownego czytania całości; „Śledź koniec
  pliku” pokazuje nowe wiersze, gdy tylko nadejdą; wiersze z trafieniami trafiają do nowego dokumentu.
- **Wyszukiwanie i zamiana** z wyrażeniami regularnymi, znacznikiem każdego trafienia przy pasku przewijania oraz
  przechodzeniem do wiersza.
- **Wielokrotne kursory i zaznaczanie kolumnowe**, sortowanie wierszy, zmiana wielkości liter, przenoszenie,
  duplikowanie i łączenie wierszy, przełączanie komentarzy wierszowych.
- **Formatowanie i minimalizacja JSON i XML** – wiersz o rozmiarze 100 MB staje się czytelnymi wierszami
  (<kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>F</kbd>) i znów jednym; zmieniają się tylko białe znaki, jedno cofnięcie przywraca wiersz.
- **Podświetlanie składni** dla ponad 70 języków oraz **trzynaście motywów kolorystycznych** od jasnych po ciemne.
- **Zaznaczenia rosnące** z każdym dwuklikiem – słowo, część `snake_case`, segment ścieżki, nawiasy, wiersz, akapit
  ([`docs/pl/selection.md`](docs/pl/selection.md)).
- **Podpowiadanie słów** (Ctrl+Spacja) ze słów w pobliżu kursora oraz typowych słów danego języka – Java ze Spring Boot,
  Kotlin, TypeScript z Angularem, Python, SQL i inne, a także własne listy
  ([`docs/pl/completion.md`](docs/pl/completion.md)).
- **Dziesięć znaczników słów**, które pozwalają przeskakiwać między trafieniami (F7), zliczają je i zostają zachowane
  w „Kopiuj jako HTML” – pełne kolory do e-maili.
- **Próbki kolorów na marginesie** (`#hex`, `rgb()`, `hsl()`, `0xAARRGGBB`, `"ffRRGGBB"`), przeliczane jedną akcją.
- **Obliczenia w trakcie pisania** – `255/8=` wyświetla i wstawia `31,875`.
- **Nagrywanie i odtwarzanie** – makra oraz skrypty pisania w ludzkim rytmie, renderowane wprost do wideo w dowolnej
  rozdzielczości (`editlicious render`, [`docs/pl/scripts.md`](docs/pl/scripts.md)).
- **Sterowanie przez AI (MCP)** – opcjonalne (opt-in): Claude Code i inni asystenci mogą otwierać, czytać, pisać i
  nagrywać ([`docs/pl/mcp.md`](docs/pl/mcp.md)).
- **Sześć języków interfejsu** – angielski, niemiecki, francuski, hiszpański, polski i rosyjski
  (`en`, `de`, `fr`, `es`, `pl`, `ru`), z automatycznym wykrywaniem języka systemu lub przeglądarki (`auto`/`system`).

> Bieżące wydanie i informacje o nim: [Releases](https://github.com/krocon/editlicious/releases/latest). Jak powstał
> projekt, prompt po prompcie: [`prompts/README.md`](prompts/README.md).

![editlicious z plikiem Rust, paskiem wyszukiwania i znacznikami na pasku przewijania](site/img/main.png)

## Pobieranie

Pakiety znajdują się na [stronie wydań](https://github.com/krocon/editlicious/releases/latest), wraz z `SHA256SUMS.txt`:

| System | Pakiet | Uwaga |
|---|---|---|
| macOS 12+ | `.dmg` (Apple Silicon i Intel) | podpisany certyfikatem Apple Developer ID i notaryzowany przez Apple |
| Windows 10/11 | instalator `.exe`, `.msi` | jeszcze niepodpisany: SmartScreen → Więcej informacji → Uruchom mimo to |
| Linux | `.deb`, `.rpm`, `.AppImage` | |

Bez telemetrii, bez konta, bez odpytywania o aktualizacje. Jedyne, co editlicious zapisuje sam z siebie: co kilka
sekund niezapisane zmiany otwartych dokumentów trafiają do folderu `recovery` w folderze danych aplikacji (czytelnego
tylko dla ciebie, nigdy obok twoich plików), aby awaria kosztowała sekundy, a nie twoją pracę. Zapis, zamknięcie i
wyjście je usuwają; *Ustawienia → Zachowuj niezapisane zmiany na wypadek awarii* to wyłącza.

## Strona internetowa i demo na żywo

`site/` zawiera stronę produktu (jeden statyczny plik HTML, który działa bez JavaScriptu; mały lokalny skrypt przełącza język), a `site/demo/` – demo na żywo, które
uruchamia prawdziwy silnik edytora (`ed-core`) w przeglądarce jako WebAssembly. Zobacz
[`site/README.md`](site/README.md); `pnpm site:demo` przebudowuje silnik, a `pnpm site:test` sprawdza stronę.

## Osadzanie edytora na stronie internetowej

Ten sam widok i silnik edytora (jako WebAssembly w Web Workerze) są też dostępne jako samodzielny komponent – z npm
(`npm install editlicious-editor`) albo wprost z CDN:

```html
<script type="module" src="https://cdn.jsdelivr.net/npm/editlicious-editor/editlicious-editor.js"></script>
<editlicious-editor language="Rust" scheme="one" word-wrap status-bar></editlicious-editor>
```

Atrybuty / właściwości: `value`, `language` (gramatyka, `TypeScript` lub nazwa pliku np. `app.ts`), `scheme` (`auto`,
jeden z 13 motywów albo `none` – wyłącznie kolory strony, razem z `color-scheme`), `readonly`, `word-wrap`,
`line-numbers`, `status-bar`, `tab-width`, `insert-spaces`, `font-size`, `font-family`, `indent-guides`,
`color-swatches`, `overview`, `math-hints`, `word-suggest`, `completion-sources`, `ui-language`
(`auto`/`system`, `en`, `de`, `fr`, `es`, `pl`, `ru`);
tylko jako właściwości: `completionProvider`, `snippets`. Zdarzenia `ed-change` (rewizja, flaga zmian, liczba wierszy
i znaków – nigdy sama treść), `ed-caret`, `ed-ready`, `ed-marker-click`; metody `getValue()`, `getSlice()`,
`setValue()`, `loadText()`, `focus()`, `runCommand()`, `runAction()`, `find()`, `goTo()`, `playScript()`.

Od wersji 1.2 strona może rozszerzać edytor bez znajomości jej języka przez sam edytor – wszystko jest opcjonalne:

- **Kolory:** każdy kolor to udokumentowana zmienna CSS na elemencie (`--ed-*`, `--syn-*`, `--color-*`).
- **Zaznaczenia i zakresy:** `getSelection()`, `getSelections()`, `getRange()`, `replaceRange()`, `replaceSelection()`.
- **Podpowiedzi:** `completionProvider` – własne pozycje strony na liście podpowiedzi edytora.
- **Znaczniki:** `setMarkers(owner, …)`, `clearMarkers()`, `getMarkers()` – podkreślenia, symbole na marginesie i
  podpowiedzi podążające za tekstem.
- **Snippety:** `insertSnippet()` i `snippets` – pola zastępcze, przechodzenie Tabem od pola do pola.

W Angularze: `<ed-editor [value]="…" language="TypeScript" [readOnly]="true" />`
(`src/app/embed/editlicious-editor.ts`). Budowanie przez `pnpm build:element` (→ `dist/element/editlicious-editor/`,
pakiet npm `editlicious-editor` – pełna dokumentacja w [jego README](packages/editlicious-editor/README.md));
`site/embed/` pokazuje trzy edytory obok siebie.

## Rozwój

```bash
pnpm install
pnpm tauri dev      # aplikacja z hot reloadem (Angular na porcie 1440)
pnpm check          # formatowanie, lint, testy, build, cargo fmt/clippy/test
```

Wymagania: Node ≥ 22.22.3, pnpm 10, Rust stable ≥ 1.93 oraz [wymagania wstępne Tauri](https://tauri.app/start/prerequisites/)
dla danego systemu. Decyzje architektoniczne, kontrakty IPC i wyniki pomiarów:
[`docs/pl/architecture.md`](docs/pl/architecture.md).

## Wydania (Release)

Pakiety dla macOS, Windows i Linux buduje workflow *Release* (tag `v*`) jako szkic wydania – zobacz
[`docs/pl/release.md`](docs/pl/release.md). Pakiet npm to katalog `dist/element/editlicious-editor/` po
`pnpm build:element`. Licencje zewnętrzne: [`THIRD-PARTY-NOTICES.txt`](THIRD-PARTY-NOTICES.txt).

## Licencja

[MIT](LICENSE) © 2026 Marc Kronberg. Znak słowny wykorzystuje obrysy kroju *Yellowtail* autorstwa Astigmatic (licencja Apache 2.0, zobacz [`THIRD-PARTY-NOTICES.txt`](THIRD-PARTY-NOTICES.txt)).
