[English](../architecture.md) · [Deutsch](../de/architecture.md) · [Français](../fr/architecture.md) · [Español](../es/architecture.md) · **Polski** · [Русский](../ru/architecture.md)

# Architektura – editlicious

> Decyzje, kontrakty i zależności. Szczegóły dla poszczególnych funkcji znajdują się w dokumentach projektowych w `prompts/done/`.

## Przegląd

```
┌──────────── WebView (Angular 22, zoneless) ────────────┐ Polecenia ┌──────────── Rust (Tauri 2) ─────────────┐
│ Wejście → polecenia (keymap, mysz na komórki, IME)     │ ────────► │ commands.rs (cienka warstwa, async)      │
│ rysuje klatki: widoczne okno wierszy/kolumn,           │ ◄──────── │ ed-core: sesja (kursor, zaznaczenie,     │
│ kursory, zaznaczenie; core/*Api = jedyny most (call.ts)│  Klatki   │ przewijanie), document (rope, kodowanie) │
└────────────────────────────────────────────────────────┘           └──────────────────────────────────────────┘
```

## Decyzje

| Nr | Decyzja | Uzasadnienie |
|---|---|---|
| A1 | Tauri 2 + Angular 22 (zoneless, Signals, OnPush) + Rust tak jak comic-commander/files-and-folders | Założenia (000-start), wspólne komponenty |
| A2 | Rust jest silnikiem edytora (crate `ed-core`), interfejs renderuje wyłącznie klatki (frames) | Marc 26.10.2026; duże pliki: narzut IPC niezależny od rozmiaru pliku; jedno źródło prawdy, wszystko testowalne w Ruście (002 E13) |
| A3 | Własny widok edytora zamiast CodeMirror/Monaco | Oba trzymają cały tekst na stercie JS i nie radzą sobie z wierszami liczącymi miliony znaków (prompt 003) |
| A5 | Angular 22 dla UI, silnik natywny – WebAssembly wyłącznie dla dema na stronie | WASM w WebView wymagałby kopiowania plików przez most, limit 4 GB, brak wątków; frameworki UI w Ruście straciłyby współdzielenie kodu z projektami siostrzanymi (26.10.2026) |
| A6 | Nagrania zapisują polecenia silnika (kliknięcia jako zaznaczenie); odtwarzanie działa w Ruście na deterministycznej osi czasu i przesyła klatki kanałem | Niezależne od rozmiaru okna, powtarzalne (ziarno), ta sama oś czasu dla MCP (016) i wideo (017); jedno odtworzenie = jeden krok cofania (015) |
| A7 | Sterowanie przez AI za pomocą osobnego sidecara MCP (`ed-mcp`, stdio) łączącego się z działającą aplikacją przez 127.0.0.1 + losowy token; własna warstwa MCP zamiast `rmcp` | Brak zależności Tokio/makr, binarka ~800 KB, tylko biblioteka standardowa na wszystkich trzech systemach; aplikacja pozostaje jednym źródłem prawdy (016) |
| A8 | Bezokienkowy eksport wideo w Ruście (`ed-video`: klatki silnika + własny rasteryzer) zamiast nagrywania WebView | Działa w CLI/CI, deterministyczny (test hasha), dowolna rozdzielczość bez okna; kolory pochodzą z `src/styles.css` (wczytywane w czasie kompilacji), układ odpowiada widokowi edytora; kodowanie przez zewnętrzny `ffmpeg` (licencja/rozmiar), inaczej sekwencja PNG (017) |
| A9 | Obliczenia przy kursorze z własnym parserem w `ed-core` (`math.rs`, `editor/hints.rs`) zamiast `meval`/`evalexpr`/`fasteval` | Te crate'y nie obsługują przecinka dziesiętnego, `0x`/`0b`/`_`, niejawnego mnożenia, `×÷−`, `fac`/Γ i `convert` z oryginału ani limitów długości/głębokości i nie zwracają uporządkowanego wyrażenia dla podpowiedzi; ~600 linii, działa w WASM, fuzz-test bez `proptest` (własny generator z `playback::Rng`) (020) |
| A10 | Podpowiadanie słów w `ed-core` (`editor/complete.rs`) z ręcznie utrzymywanymi listami słów na język (`core/lexicon/*.txt`, `include_str!`) | Słowa z ograniczonego okna wokół kursora (≤ 20 000 wierszy / 400 000 znaków) – stały koszt niezależnie od wielkości pliku, maks. 12 pozycji przez IPC; wyciąganie słów kluczowych z gramatyk syntect zawodzi na ich wyrażeniach regularnych; brak nowej zależności, działa też w demie WASM; własne listy użytkownika wczytuje aplikacja (`user_words.rs`) i przekazuje silnikowi (023) |
| A11 | Rozszerzenie (uzupełnia A5, 31.10.2026): osadzalny komponent `<ed-editor>` / `<editlicious-editor>` z tego samego UI Angulara i `ed-wasm` | Jedna baza kodu UI; aplikacja desktopowa pozostaje natywna. Silnik w Web Workerze (duże teksty nigdy nie blokują strony), Shadow DOM na instancję, kolory generowane z `src/styles.css` (`host-theme.css`), klawiatura podpięta wyłącznie do własnego Shadow Root (025) |
| A4 | Port serwera deweloperskiego 1440 | comic-commander używa 1430, files-and-folders 1420 – wszystkie trzy można uruchomić równolegle |

## Polecenia (IPC)

| Polecenie | Przeznaczenie | Prompt |
|---|---|---|
| `get_app_info` | Nazwa, wersja, OS, architektura | 001 |
| `open_document(path, loadId, encoding?, asText?, onEvent)` / `cancel_load(loadId)` | Wczytanie pliku do nowej sesji edytora (strumieniowo, postęp, anulowanie). UTF-16 bez BOM jest rozpoznawane, pojedyncze bajty NUL pozostają tekstem (zdarzenie `nulBytes`); to, co nie wygląda na tekst, kończy się błędem `binary_file`, chyba że `encoding` (bez zgadywania) lub `asText` każe otworzyć | 002/003/032 |
| `new_document(lineEnding?)` / `close_document(id)` / `document_info(id)` | Zarządzanie sesjami | 002/003 |
| `editor_command(id, cmd) -> Frame` | **Każda** akcja edytora (ruch, pisanie, mysz, przewijanie, cofanie, schowek); odpowiedź = klatka do narysowania | 003 |
| `save_document(id, req)` | Atomowy zapis, Zapisz jako, z kodowaniem; zachowuje to, co jest związane z plikiem (zob. „Co zachowuje zapis”) | 002/033 |
| `startup_paths` | Pliki przekazane z wiersza poleceń | 003 |
| `reload_document(id, encoding?, onlyIfClean?, asText?, loadId, onEvent)` / `disk_state(id)` | Wykrywanie zewnętrznych zmian i ponowne wczytanie – tak, jak plik został otwarty, z postępem i `cancel_load` jak przy otwieraniu | 004/032/038 |
| `refresh_document(id) -> { kind, info }` | Spojrzenie na plik: `unchanged` (jedno `stat`), `appended` (tylko urósł – jego nowy koniec jest już w dokumencie, to nie edycja), `rewritten` (wczytać cały albo zapytać), `missing`. Zegar „Śledź koniec pliku” wysyła tę samą odpowiedź jako zdarzenie `file-refreshed` | 038 |
| `extract_lines(id, query, invert, loadId, onEvent) -> DocInfo?` | Wiersze z trafieniem (albo bez) jako nowy, nienazwany dokument; na migawce, postęp przez kanał, `cancel_load`; `null` = brak takich wierszy | 038 |
| `pick_open_files(near)` / `pick_save_path(name, near)` | Natywne okna dialogowe plików (tylko API Rust) | 004 |
| `open_path_start(near)` / `resolve_open_path(input, near)` / `complete_open_path(input, near)` | „Otwórz ścieżkę…”: katalog startowy, sprawdzanie wpisanej ścieżki (`~`, cudzysłowy, `file://`, względna), wpisy katalogu do uzupełniania (`path_input.rs`) | 024 |
| `read_clipboard_text()` / `write_clipboard_text(text)` | Schowek dla małych pól tekstowych (wyszukiwanie, „Otwórz ścieżkę…”), ponieważ natywne menu macOS przechwytuje ⌘C/⌘X/⌘V przed WebView; maks. 1 MiB | 024 |
| `load_session` / `save_session` | `session.json` | 004 |
| `set_title` / `take_over_close` / `quit_app`, zdarzenie `close-requested` | Okno, zamykanie z pytaniem o potwierdzenie | 004 |
| `count_matches(id, query)` | Zliczanie trafień na migawce (przerywalne) | 006 |
| `list_languages` | Języki podświetlania składni | 008 |
| `overview(id, buckets)` | Trafienia/znaczniki na przedział dla paska przewijania (migawka, przerywalne) | 010 |
| `list_encodings` | Dostępne kodowania znaków | 010 |
| `toggle_fullscreen` | Pełny ekran | 005 |
| `set_app_menu(spec)`, zdarzenie `menu-action` | Natywne menu (macOS) | 005 |
| `load_keymap_overrides` | `keymap.json` | 005 |
| `load_settings` / `save_settings(settings)` | `settings.json` (wyrozumiałe wczytywanie, ograniczanie wartości, atomowy zapis) | 009 |
| `start_recording(id)` / `stop_recording(id)` / `save_recording(id, path, script)` | Nagrywanie poleceń, zapis jako `*.edrec.jsonl` lub `*.edscript` | 015 |
| `mcp_enable(enabled)` / `mcp_info` / `mcp_set_actions(actions)` / `mcp_set_active(id)` / `mcp_disconnect`, zdarzenia `mcp-opened`, `mcp-activate`, `mcp-changed`, `mcp-action`, `mcp-recording`, `mcp-playback`, `mcp-status` | Sterowanie przez AI: most wł./wył., narzędzia znają akcje i aktywny dokument, UI wykonuje żądania AI | 016 |
| `export_video(id, source, options, onEvent)` / `cancel_export` | Renderowanie nagrania/skryptu do wideo (ffmpeg) lub sekwencji PNG, postęp kanałem, przerywalne; to samo bez aplikacji: `editlicious render …` | 017 |
| `count_marker(id)` | Ile razy występuje oznaczone słowo pod kursorem (migawka, przerywalne) | 019 |
| `check_playback(id, source)` / `play(id, source, tempo, onEvent)` / `playback_control(id, action)` | Sprawdzanie i odtwarzanie nagrania lub skryptu (klatki/postęp kanałem, pauza, krok, stop); podczas odtwarzania `editor_command` odrzuca edycje (`playback_running`) | 015 |

## Zależności

| Pakiet | Do czego | Prompt |
|---|---|---|
| `tauri`, `tauri-plugin-dialog` | Szkielet aplikacji; natywne okna plików wyłącznie przez API Rust | 001 |
| `serde`, `serde_json` | DTO, konfiguracja | 001 |
| `tempfile` (dev) | Testy systemu plików | 001 |
| `ropey` 1.6 (`cr_lines`, `simd`) | Struktura rope dla tekstu, O(log n) dla wierszy/znaków | 002 |
| `encoding_rs` | Dekodowanie/kodowanie wszystkich kodowań z Encoding Standard | 002 |
| `chardetng` | Wykrywanie kodowania dla plików innych niż UTF-8 (następca universalchardet ze starej wersji) | 002 |
| `memchr` | Szybkie zliczanie końców wierszy, wykrywanie bajtów NUL | 002 |
| `libc` (Unix), `windows-sys` (Windows) – bezpośrednie zależności `ed-core` za `cfg(target…)`, obie już w drzewie | Zapis przekazuje to, co jest związane z plikiem: atrybuty rozszerzone, ACL i flagi macOS (`libc`); `ReplaceFileW` i liczbę nazw (`windows-sys`). Żadnego nowego crate’a; wersja WebAssembly nie używa żadnego z nich | 033 |
| `unicode-width`, `unicode-segmentation` | Liczba komórek na znak (szerokie/łączące), granice grafemów dla kroków kursora | 003 |
| `regex` | Wyszukiwanie/zamiana w czasie liniowym | 006 |
| `syntect` (Oniguruma; `fancy` dla WASM) | Podświetlanie składni gramatykami Sublime/TextMate | 008 |
| `arboard` (tylko tekst, Wayland) | Systemowy schowek z poziomu Rusta – duże zaznaczenia nie przechodzą przez IPC | 003 |
| `fontdue` 0.9 | Rasteryzacja glifów w czystym Ruście – deterministyczna, bez systemowej biblioteki czcionek (eksport wideo) | 017 |
| `png` 0.18 | Pojedyncze klatki PNG i obrazy wzorcowe (golden images) eksportu wideo | 017 |
| JetBrains Mono 2.304 (OFL-1.1, czcionka w programie) | Stała czcionka eksportu wideo (czcionki zapasowe wyłącznie jawnie) | 017 |
| `ed-mcp` (własny crate, tylko `serde`/`serde_json`) | Sidecar MCP `editlicious-mcp` i komunikaty mostu | 016 |
| `@angular/*`, `@tauri-apps/api`, `rxjs`, `tslib` | Frontend | 001 |
| `playwright` 1.66.1 (dev, Apache-2.0, przypięta wersja) | Steruje komponentem webowym w Chromium, Firefoksie i WebKicie (`scripts/embed-e2e.mjs`) – reguł pochodzenia workera i CSP nie da się sprawdzić w jsdom. Przypięta wersja jest kluczem pamięci podręcznej przeglądarek w CI; przeglądarki pobiera się osobno | 034 |
| `@angular/elements` (MIT, ta sama wersja co Angular) | Zamienia komponent edytora w Custom Element `<editlicious-editor>` (atrybuty ↔ wejścia, zdarzenia); tylko w paczce `pnpm build:element`, brak w aplikacji | 025 |

## Formatowanie i minimalizacja JSON i XML (039)

`Command::Reformat { minify }` (`edit.format` <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>F</kbd>, `edit.minify`) działa na
każdym zaznaczeniu albo na całym dokumencie. `editor/format.rs` zawiera czyste funkcje nad kawałkami ropa, bajt po
bajcie, bez drzewa i bez rekurencji: wiersz o rozmiarze 100 MB albo milion poziomów to tylko dłuższa pętla. Na nowo
zapisywane są wyłącznie białe znaki między tokenami – łańcuchy, liczby, literały, komentarze, tekst i CDATA zostają
bajt w bajt (`1.0`, `1e400`, `\u00e9` nigdy nie są czytane i zapisywane od nowa). JSON jest traktowany
pobłażliwie (komentarze, końcowe przecinki, kilka wartości po sobie – JSON Lines pozostaje jedną wartością na
wiersz); XML jest łamany i wcinany tylko między znacznikami, między którymi nie ma tekstu, `xml:space="preserve"`
oraz białe znaki będące całą zawartością elementu zostają. Pierwszy znak decyduje, czym jest tekst (`<` XML, `{`/`[`
JSON), potem język. Niezamknięty łańcuch, komentarz, nawias lub znacznik niczego nie zmienia i jest wskazywany:
komunikat `invalid_json:wiersz:kolumna` / `invalid_xml:wiersz:kolumna`. Wcięcie i koniec wiersza są takie jak w
dokumencie; głębiej niż 64 poziomy wcina się jak poziom 64. Jeden krok cofania zwykłą ścieżką edycji. Limit 512 MB
dla tekstu i dla wyniku (`format_too_large`).
Zmierzone (`measure_039`, kompilacja release): jeden wiersz JSON, 100 MB → 12,8 mln wierszy / 272 MB w 0,7 s,
cofnięcie 0,1 s, minimalizacja 1,0 s; około 1,1 GB pamięci, dopóki krok jest w historii cofania (stary i nowy tekst
są tam trzymane jako tekst).

## Pliki, które rosną (038)

Log, do którego wciąż się pisze. **Nowy koniec bez ponownego czytania pliku:** `Document::refresh_from_disk`
(`document/tail.rs`, polecenie `refresh_document`) patrzy na rozmiar i czas modyfikacji – jedno `stat`, gdy nic się
nie stało – i dopisuje to, co nowe, gdy jest to pewne: dokument jest niezmieniony, plik jest dłuższy, kodowanie może
zacząć się na granicy znaku (UTF-8, UTF-16, kodowania jednobajtowe, Shift_JIS, EUC-JP, EUC-KR, GBK, gb18030, Big5),
tekst zapisuje się tymi samymi bajtami, a pierwsze 4096 znaków i 4096 znaków przed starym końcem nadal są w pliku.
Znak, który na końcu pliku jest dopiero w połowie, czeka na następne spojrzenie (żadnych znaków zastępczych z pliku,
który jest właśnie zapisywany); CR na starym końcu i LF na nowym początku liczą się jako jedno CRLF. To nie edycja:
bez kroku cofania, bez „zmieniony”, nic dla dziennika odzyskiwania. Wszystko inne to `rewritten` – plik jest
czytany w całości (`reload_document`, teraz z postępem i anulowaniem) albo pada pytanie, gdy dokument jest
zmieniony. Fokus okna używa tego zamiast `disk_state`.

**Śledź koniec pliku** (`view.follow`): stan trzyma silnik (`SetFollow`, `Frame.follow`; sesja jest tylko do odczytu,
widok i kursor zostają na końcu, dopóki tam są – przewinięcie w górę zatrzymuje widok), zegar chodzi w
Ruście (`follow.rs`: raz na sekundę spojrzenie na każdą sesję, która śledzi, zdarzenie `file-refreshed` dla
interfejsu) – nie jako timer WebView, który system spowalnia do jednego tyknięcia na wiele sekund, gdy tylko okno
zostanie zasłonięte. Plik po rotacji jest czytany w całości i
śledzony dalej; plik, który zniknął, jest zgłaszany raz i dalej wypatrywany. Nie trafia do `session.json`.

**Wiersze do nowego dokumentu** (`find.linesWith`, `find.linesWithout`; MCP `extract_lines`): na migawce, blok po
bloku jak wyszukiwanie, z postępem i anulowaniem; wynikiem jest nienazwany dokument z kodowaniem, końcem wiersza i
językiem źródła. Komponent webowy nie ma żadnej z tych trzech akcji.

Zmierzone (`measure_038`, kompilacja release, 1 GB / 10 mln wierszy): nowy koniec po dopisaniu 1 KB 0,6 ms przy 9 KB
odczytanych z dysku (cały plik od nowa: 0,5 s i przez chwilę podwójna pamięć) · spojrzenie na niezmieniony plik
< 0,05 ms · 60 × 1 MB dopisane podczas śledzenia: najwyżej 5,8 ms na spojrzenie i klatkę · wiersze z trafieniem
(1 na 1000) do nowego dokumentu 0,1 s, pozostałe 2,7 s. W aplikacji (kompilacja debug, `node scripts/app-e2e.mjs
measure-follow 10`): log, do którego co sekundę trafia 1 MB, śledzony przez dziesięć minut przy oknie zasłoniętym
innymi: nowe wiersze w dokumencie po 0,8 s (mediana), najwyżej 4,4 s; pamięć 122 → 850 MB na 600 MB tekstu; 94 %
jednego rdzenia w kompilacji debug, prawie w całości kolorowanie składni nadrabiające zaległości – silnik w wersji
release robi to z prędkością 127 000 wierszy logu na sekundę (około jednej dziesiątej rdzenia przy tym tempie; nie
zmierzono w aplikacji release).

## Przywracanie sesji bez wczytywania wszystkiego (037)

Karty ostatniej sesji pojawiają się od razu; wczytywany jest tylko aktywny plik, każdy inny – gdy jego karta zostanie
aktywowana (kliknięcie, następny/poprzedni plik, jego numer, ponowne otwarcie tego samego pliku, AI). `DocumentsStore`
zna dwa rodzaje kart – `LoadedDoc` (sesja w silniku, `info`) i `PendingDoc` (ścieżka, nazwa, pozycja kursora) – jako
unię sprawdzaną przez kompilator; `activeId` zawsze wskazuje wczytany dokument. Nazwy i „czy plik jeszcze istnieje”
pochodzą z jednego wywołania (`file_names`, tylko `stat`). Karta, na którą nigdy się nie spojrzy, nic nie kosztuje i
wraca do `session.json` w niezmienionej postaci. Pomiar w kompilacji debugowej
(`node scripts/app-e2e.mjs measure-session 300 1000`, trzy pliki, ostatni aktywny): 3 × 300 MB 12,7 s / 1140 MB
wcześniej → 4,9 s / 473 MB; 3 × 1 GB 78 s / 3472 MB → 13,9 s / 1251 MB.

## Odzyskiwanie po awarii (036)

Niezapisane zmiany są zapisywane co dwie sekundy oraz gdy okno traci fokus, w folderze aplikacji; po awarii następne
uruchomienie je proponuje. Ustawienie *Zachowuj niezapisane zmiany na wypadek awarii* (domyślnie włączone).

- **Gdzie:** `recovery/` w folderze danych aplikacji (macOS
  `~/Library/Application Support/io.github.krocon.editlicious/`, Linux `~/.local/share/…`, Windows `%APPDATA%\…`),
  folder 0700, pliki 0600. Nazwy `<instancja>~<dokument>~<generacja>.edj` – nic ze ścieżek użytkownika. Nigdy obok
  plików użytkownika, nigdy w logu, nigdy przez IPC.
- **Co** (`ed-core`, `document/journal.rs`): jeden plik na zmieniony dokument – nagłówek, opcjonalnie cały tekst
  (migawka), potem wpisy dopisywane w trakcie pracy. Tekst zmienia się dokładnie w dwóch miejscach
  (`Document::apply_raw`, `rewrite_breaks`); oba zapisują wpis. Cofanie i ponawianie są tam zwykłymi zmianami. Ramki
  z długością i sumą: dziennik ucięty przez awarię liczy się do ostatniego pełnego wpisu.
- **Małe i duże:** teksty do 1 MiB są za każdym razem zapisywane w całości. Większe pliki *nie są kopiowane*:
  dziennik opiera się na samym pliku, rozpoznawanym po rozmiarze, czasie modyfikacji i sumie z próbek (około 200 KiB
  odczytu). Zmiana zbyt duża dla dziennika (32 MiB między dwoma zapisami, 64 MiB na dziennik) rozpoczyna nową
  generację z migawką, zapisywaną w tle z klonu rope.
- **Nigdy na drodze pisania** (`src-tauri/src/recovery.rs`): dokument jest blokowany tylko po to, by zabrać jego
  wpisy; pliki są zapisywane potem. Pomiar na 1 GB: 100 naciśnięć 27 ms bez dziennika i 30 ms z nim, *wliczając*
  zapis; 4,6 KB dziennika na 100 naciśnięć; migawka 1 GB trwa 2,3 s.
- **Awaria czy nie:** każda działająca instancja trzyma blokadę na `<instancja>.lock`; system zwalnia ją, gdy proces
  się kończy – jakkolwiek. Dzienniki, których instancja nie trzyma blokady, są osierocone i proponowane: dla każdego
  dokumentu *Przywróć* (otwarty i zmieniony, nic nie trafia do pliku), *Odrzuć* albo *Później*. Jeśli plik się
  zmienił: migawka wraca jako nowy dokument bez nazwy; dziennika opartego na pliku nie da się zastosować i jest to
  komunikowane.
- **Znikają** po zapisie, zamknięciu (także „Nie zapisuj”), cofnięciu do zapisanego stanu i czystym wyjściu.
  Nieudany zapis (pełny dysk) jest zgłaszany raz na pasku stanu; praca trwa dalej.
- Nie jest przywracana: historia cofania. Nie zbudowano: „wyjście bez pytań”.

Polecenia: `recovery_configure(enabled)`, `recovery_flush`, `recovery_list`, `recovery_restore(key)`,
`recovery_discard(key)`, zdarzenie `recovery-status`; `recovery_auto_answer` odpowiada na propozycję w testach
end-to-end (tylko kompilacje debugowe).

## Kontrakt między Rustem a TypeScriptem (035)

DTO są pisane ręcznie po obu stronach (`model.rs` ↔ `*.models.ts`) i sprawdzane testami:

- **Rust → TypeScript:** testy `contract_examples_*` (`ed-core/src/contract_tests.rs`,
  `src-tauri/src/contract_tests.rs`) budują przykład każdego DTO ze wszystkimi polami i zapisują je jako moduły
  TypeScript (`src/testing/contract/engine.samples.ts`, `app.samples.ts`), w których każdy przykład musi spełniać
  swój typ (`satisfies`). Kompilacja testów frontendu sprawdza więc oba kierunki – pole nieznane typowi i brakujące
  pole wymagane. Moduły są w repozytorium; testy Rusta zawodzą, gdy są nieaktualne.
- **TypeScript → Rust:** `src/testing/contract/requests.samples.ts` zawiera to, co interfejs może wysłać – po
  przykładzie na wariant `Command` (nowy wariant nie skompiluje się bez niego), polecenia z katalogu akcji, `Query`,
  `SaveRequest`, ustawienia, sesję, tempo, opcje eksportu. `contract.spec.ts` zapisuje je do
  `src-tauri/core/testdata/contract/requests.json`; testy Rusta wczytują każdy wpis do jego typu i serializują z
  powrotem – pole nieznane Rustowi zostałoby inaczej po cichu pominięte.
- **Kody błędów:** każdy `FsErrorCode` jest znany frontendowi i ma własny tekst we wszystkich sześciu językach.
- **Po zmianie DTO:** `pnpm contract:update`, potem `pnpm check`. Nowe DTO lub polecenie dostaje przykład.

Testy losowe (`ed-core/src/random_tests.rs`) działają z `cargo test`: edycje względem zwykłego łańcucha, losowe
polecenia edytora, wczytywanie i zapis losowych bajtów oraz tekstów w każdym kodowaniu, wyszukiwanie względem `regex`,
sortowanie względem `sort`. Niepowodzenie wypisuje swoje ziarno (`ED_RANDOM_SEED=<n>` je powtarza). Co tydzień w CI:
`random_many` i pomiar z szerokimi limitami (`ED_MEASURE_LIMITS=1`).

**Dokładne bajty (035):** dla wielobajtowych kodowań historycznych (Shift_JIS, EUC-JP, EUC-KR, GBK, gb18030, Big5)
wczytywanie ponownie koduje każdy zdekodowany blok i porównuje go z plikiem. Plik odgadnięty jako GBK, który
odtwarza tylko gb18030, jest otwierany jako gb18030; jeśli żadne kodowanie nie odtwarza bajtów (znak, który kodowanie
zna pod dwiema sekwencjami bajtów), ustawiane jest `DocInfo.inexactEncoding`, a zapis najpierw pyta.

## Co zachowuje zapis (033)

Zapis umieszcza kompletną nową treść w pliku tymczasowym obok celu
(`.<początek nazwy>.editlicious-<pid>-<n>.tmp`, krótkim nawet przy nazwie o długości 255 bajtów), synchronizuje go i
wstawia w miejsce celu. To, co jest związane ze starym plikiem, zostaje wcześniej przekazane (`ed-core`,
`document/meta.rs`):

| | macOS | Linux | Windows |
|---|---|---|---|
| Uprawnienia (tryb) | zachowane | zachowane | – |
| Właściciel i grupa | zachowane (`chown`; gdy to niemożliwe, zapis w miejscu) | zachowane (tak samo) | zachowane |
| Atrybuty rozszerzone (tagi Findera, `user.*`) | zachowane; ten, którego system nie pozwala ustawić, jest pomijany | zachowane (tak samo) | – |
| ACL | zachowana | zachowana (podróżuje jako atrybut) | zachowana (DACL) |
| Etykieta SELinux | – | zachowana, jeśli użytkownik może ją ustawić, inaczej reguła folderu | – |
| „Ukryty” | zachowany | – | zachowany, jak pozostałe atrybuty |
| Alternatywne strumienie danych | – | – | zachowane |
| Data utworzenia | zachowana | **niezachowana** – Linux nie pozwala jej ustawić | zachowana |
| Dowiązania twarde | zachowane: wszystkie nazwy widzą nową treść | zachowane | zachowane |
| Dowiązanie symboliczne | pozostaje | pozostaje | pozostaje |

- macOS/Linux: `rename` po przekazaniu. Windows: `ReplaceFileW` (plik zachowuje tożsamość); gdzie to zawodzi
  (niektóre dyski sieciowe), `rename` jak dotąd, bez metadanych.
- Plik o kilku nazwach, plik, którego właściciela nowy plik nie mógłby otrzymać, oraz plik, który można zapisać,
  ale nie zastąpić (ACL zabrania usunięcia), są **zapisywane w miejscu** – z kompletnego pliku tymczasowego. Jeśli
  to kopiowanie zostanie przerwane, plik tymczasowy pozostaje jedyną kompletną kopią, a błąd `write_interrupted` go
  wskazuje.
- Nie jest zachowany: i-węzeł przy zwykłym zapisie (jak przy każdym zapisie atomowym). Plików niezmiennych lub tylko
  do odczytu nadal nie da się zapisać. Bez testów: zmiana właściciela (wymaga roota), ACL POSIX i SELinux w Linuksie,
  ACL Windows, dyski sieciowe.

## Pomiary wydajności

Kompilacja release w kontenerze Linux (26.10.2026), szczegóły w `prompts/done/002-dokumentmodell.design.md`:
otwarcie pliku 100 MB z 1,3 mln wierszy: 191 ms · widok na końcu: 0,07 ms · okno w wierszu o 10 mln znaków:
0,007 ms · 100 naciśnięć klawiszy na końcu tego wiersza: 0,37 ms.
Wyszukiwanie (006): trafienie na końcu 100 MB: 30 ms · zliczenie 1,4 mln trafień: 0,44 s.
Podświetlanie (008): klawisz z podświetlaniem ~5 ms w 100 000 wierszach Rusta; dalekie skoki natychmiastowe
(przybliżone), a po dogonieniu w tle dokładne.

### Duże pliki (013)

`cargo test -p ed-core --release -- --ignored --nocapture --test-threads 1 measure_013` (`src-tauri/core/src/measure.rs`,
rozmiar przez `ED_MEASURE_MB`), kontener Linux z 2 rdzeniami, 7 GB RAM, przez polecenia sesji jak w aplikacji:

| Krok | 1 GB, 10 mln wierszy |
|---|---|
| Otwieranie (odczyt, dekodowanie, rope) | 1,6 s · pamięć 0,95 GB |
| Pierwsza klatka / skok na koniec / idź do wiersza 5 mln | 0,3 ms / 5 ms / 6 ms |
| Pisanie w środku (z podświetlaniem logów / bez) | 4,5 ms / 0,2 ms na klawisz |
| Szukaj dalej / zlicz 10 000 trafień | 0,8 ms / 0,3 s |
| Zamień wszystko (10 000) / cofnij | 0,4 s / 17 ms |
| Zapis (atomowy) | 1,5 s |
| Końce wierszy → CRLF / cofnij | 3,5 s / 2,5 s (szczyt 2× rozmiar pliku) |
| Sortowanie 2 mln wierszy (200 MB) / cofnij | 1,3 s / 0,4 s |

| Krok | Jeden wiersz 100 MB | 1 mln wierszy mieszanych LF/CRLF/CR |
|---|---|---|
| Otwieranie | 90 ms | 41 ms |
| Koniec wiersza / 100 klawiszy tam | < 0,1 ms / 1,2 ms | – |
| Wyszukiwanie wstecz w 100 MB | 110 ms | – |
| Wszystkie końce wierszy → LF | – | 105 ms |
| Zapis | 134 ms | 45 ms |

**Limity** (013): pliki do 4 GB (`MAX_FILE_BYTES`), pamięć ≈ rozmiar pliku (rope) + cofanie; bez wymuszonych ostrzeżeń,
przy 1 GB aplikacja pozostaje płynna. Sortowanie maks. 512 MB wierszy (`MAX_SORT_BYTES`, wymaga ok. 4× pamięci w trakcie),
„Kopiuj jako HTML” 20 000 wierszy, kopiowanie/wycinanie 64 MB (`MAX_TEXT_BYTES`), cofanie 10 000 kroków lub 256 MB
(pojedynczy większy krok pozostaje). Widok maks. 2 000 wierszy × 4 000 komórek, pojedynczy krok przewijania maks.
100 000 wierszy. Bez urządzeń/potoków. Rozwiązane wąskie gardła: cofanie końców wierszy jako 1 bajt na łamanie zamiast
milionów zmian; edycje od 50 000 zmian odbudowują rope, poniżej działają w miejscu (płaskie zużycie pamięci); sortowanie
bez `String` na każdy wiersz, porównanie naturalne bez alokacji; wyszukiwanie przez `find_iter` zamiast `find_at` na
znak (wzorce z pustymi trafieniami); wklejanie normalizuje bajt po bajcie.

## Demo WebAssembly (011)

`src-tauri/wasm` (crate `ed-wasm`, poza workspace'em, własny `Cargo.lock`) wiąże `ed-core` z feature'em `fancy` przez
`wasm-bindgen` (`Editor.command(json) → frame json`). Zależności: `wasm-bindgen` (wiązania), `web-time` w `ed-core`
(`Instant`, niedostępny inaczej na wasm32; natywnie = std). Budowane przez workflow „Site demo”, który commituje
`site/demo/pkg` z powrotem na `main` (w kontenerze brakuje celu wasm32).

## Komponent osadzalny (025)

`src/app/embed/`: fasada `EditliciousEditor` (`<ed-editor>`, Shadow DOM) wokół `EditorView`/`StatusBar`, dla każdej
instancji osobne `ActionService`, `KeyboardDispatcher` (na Shadow Root, bez blokowania menu kontekstowego), `FindStore`,
`DialogService`/`PickService` i `EmbeddedSettings` (zamiast `SettingsStore`, nic na `<html>`; językiem steruje
`ui-language` przez `useLanguage()`).
`WasmEditorApi` komunikuje się z workerem silnika (`engine.worker.ts` → `engine-host.ts`); wszystkie instancje
współdzielą jeden moduł WASM (`initEditlicious`). `src/element.ts` rejestruje `<editlicious-editor>`
(`@angular/elements`, zoneless).
Budowanie: `pnpm build:element` → `dist/element/editlicious-editor/` i `site/embed/lib/` (strona przykładowa
`site/embed/`). Weryfikacja: `pnpm element:e2e` (Playwright; w CI brak przeglądarki jest błędem) i `pnpm element:pack` (pakiet npm). Rozmiary z 10.11.2026 (po
026–030, z `wasm-opt`): `editlicious-editor.js` 347 KB (105 KB gzip), worker 2 KB, `ed_wasm.js` 25 KB,
`ed_wasm_bg.wasm` 2,57 MB (1,16 MB gzip, 0,93 MB Brotli; 23.12.2026). **`wasm-opt`** (binaryen `version_130`, `-Os`, instalowany przez `scripts/install-wasm-opt.sh` w każdym workflow, który buduje silnik): surowo 3 936 292 → 2 574 639 bajtów (−35 %), gzip −8 %, Brotli −5 %; start 315 → 300 ms, pisanie w środku dokumentu Rust o 20 000 wierszy 80 → 77 ms na klawisz (Node). Sprawdzone i niezbudowane: `opt-level = "z"`, doładowywanie gramatyk. Silnik natywny: optymalizacja na etapie linkowania daje 2–6 % (`measure_013`, 300 MB) – bez osobnego profilu release.
`dist/element/editlicious-editor/` to jednocześnie pakiet npm `editlicious-editor` (szablony `package.json`, typów i
[README](../../packages/editlicious-editor/README.md) w `packages/editlicious-editor/`; publikacja wyłącznie na
polecenie). `playScript()` odtwarza skrypty pisania we własnej sesji (`scriptSteps` z `ed-wasm`, 025 E13).

**Jak startuje silnik (034):** `engine.ts` próbuje trzech dróg i podaje wybraną
(`initEditlicious()` → `{ engine }`): worker uruchomiony bezpośrednio (biblioteka w pochodzeniu strony), worker
uruchomiony z `blob:`, który importuje moduł workera (biblioteka z innego pochodzenia, np. CDN – skrypt workera nie
może przekraczać pochodzeń, import modułu może), oraz wątek główny. Do następnej drogi prowadzi tylko worker,
którego nie udało się *uruchomić*; silnik, którego nie da się *wczytać*, zawodzi od razu, `initEditlicious()`
zostaje odrzucone, a każdy edytor wysyła `ed-error`. Adres spakowanego pliku workera pochodzi z jedynego wyrażenia
`new Worker(new URL(…, import.meta.url))`, które przepisuje kompilacja – zapisanego z klasą zastępczą, dzięki czemu
adres jest znany także tam, gdzie prawdziwy konstruktor rzuca wyjątek. Przy CSP droga blob wymaga
`worker-src blob: <pochodzenie>` (to, co importuje worker modułowy, podlega `worker-src`; zmierzone w Chromium,
Firefoksie i WebKicie) – tabela w README pakietu. Zadanie CI „Web component” buduje silnik, element i pakiet z
commita i uruchamia test end-to-end we wszystkich trzech przeglądarkach.

**Kolory z zewnątrz (026):** Publicznym kontraktem kolorów są tokeny `--ed-*`, `--syn-*`, `--color-*`, `--shadow-popup`
z pierwszego bloku `src/styles.css` – ustawione na elemencie wygrywają z wybranym `scheme`
([README pakietu](../../packages/editlicious-editor/README.md), tabela „Colour variables”;
`scripts/theme-vars.test.mjs` utrzymuje spójność README, tokenów i CSS komponentów: brak stałych kolorów poza
`styles.css`). `scheme="none"` (tylko fasada, poza `SCHEMES`) wylicza wszystkie tokeny motywu z `--ed-bg`/`--ed-text`
(`editlicious-editor.css`), a `color-scheme` wybiera jasny/ciemny wariant kolorów systemowych.

**Zaznaczenia i zakresy (027):** `getSelection()/getSelections()/getRange()` odczytują przez `Session::selections()` i
`range_text()` (wycinek rope, koszt nigdy proporcjonalny do wielkości dokumentu; limit 64 MB). `replaceRange()` to
polecenie silnika `replaceRange` (jeden krok cofania, ten sam tekst = brak zmiany, kursory zostają w tekście). Pozycje
po stronie strony WWW: `{ line, ch }` liczone od 1, `ch` w punktach kodowych Unicode (README „Positions”).

**Widok po zmianach, komentarze wierszowe (031):** `clamp_scroll` po każdej zmianie tekstu (rewizji) wyznacza
`max_width` na nowo z widocznych wierszy – koszt zależy od widoku, nigdy od dokumentu; kursor przesuwa widok w prawo
tylko tyle, ile potrzeba, by go pokazać. `editor/comment.rs`: polecenie `toggleComment` (jeden krok cofania, znaki w
jednej kolumnie) z własną tabelą znaków komentarza na gramatykę (metadane syntecta nie są obecne w ładowanym zestawie);
`setLineComment` i właściwość `lineComment` pozwalają podać znak z zewnątrz. Języki bez komentarza wierszowego:
komunikat `no_line_comment`, brak zmian.

**Snippety (030):** `ed-core` `editor/snippet.rs` (parser `$1`, `${1:…}`, `$0`, `$NAME`; tryb pól zastępczych w sesji:
Tab/Shift+Tab przeskakują między polami, ten sam numer = wiele kursorów) oraz `editor/track.rs`: pozycje przesuwają
się na podstawie dziennika edycji dokumentu (`track_edits`/`take_edits`, aktywnego tylko gdy coś go śledzi). Polecenie
`insertSnippet`, `Frame.snippet`.

**Podpowiadanie z zewnątrz (028):** `ProviderCompletion` (fasada, na instancję) odpytuje dostawcę ze strony, filtruje
i wstawia; widok rysuje pozycje na swojej liście podpowiedzi przez interfejs `ExternalCompletion` (`EDITOR_COMPLETION`,
w aplikacji `null`). Silnik dostarcza jedynie kontekst przy kursorze (`completion_context`) – wpisy strony nigdy nie
przekraczają granicy silnika. Każda zmiana tekstu lub kursora unieważnia bieżące odpowiedzi (`seq` + `AbortSignal`).

**Znaczniki z zewnątrz (029):** `ed-core` `editor/deco.rs` – zakresy per właściciel jako posortowane offsety znakowe
podążające za dziennikiem edycji; klatka zawiera tylko widoczne (`Frame.decos`, `FrameLine.decos`). Polecenia
`setDecorations`/`clearDecorations`/`decorationStep` (Web Component udostępnia je jako `setMarkers` …; znaczniki słów
z 007/019 zachowują własne polecenia). Rysowane w CSS (falowane podkreślenie przez `text-decoration`, barwienie przez
`color-mix`), kolory `--ed-mark-*`. 100 000 znaczników: +0,5 ms na klawisz, przewijanie bez zmian.

## Czytniki ekranu (040)

Edytor sam rysuje swój tekst (ukryty dla technologii wspomagających); czytnik ekranu dostaje pole wprowadzania.
Zawiera ono **wiersz kursora** z kursorem i zaznaczeniem: `Frame.mirror` (`line`, `start`, `text`, `anchor`, `head`
w jednostkach UTF-16) – najwyżej 1000 znaków, w długim wierszu okno wokół kursora, także gdy wiersza nie widać.
Wiersz, słowo, znak i brajl pochodzą wtedy z własnych środków czytnika. Przy kilku kursorach lub zaznaczeniu
blokowym nie ma lustra; ich liczba jest ogłaszana w regionie live.
Pole nie jest osobnym edytorem: wprowadzanie bierze się z tego, **co zmieniło się w polu**
(`features/editor/field-input.ts`: pisanie przy kursorze → `type`, znak obok → `backspace`/`delete`, wszystko inne –
słowo poprawione przez dyktowanie, akcent wybrany z menu przytrzymanego klawisza – → `replaceRange` w miejscu,
które pole reprezentuje). Pole jest zapisywane tylko wtedy, gdy żadne polecenie nie jest w drodze i nie trwa
kompozycja; kompozycja zaczyna się jak dotąd w pustym polu. `aria-multiline`, `aria-readonly`, `aria-label`
elementu osadzającego trafia do pola; pasek stanu jest grupą, nie regionem live; `view.announcePosition`
(<kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>P</kbd>) podaje wiersz, kolumnę i zaznaczenie. Koszt: 0,26 → 0,27 ms na
naciśnięcie klawisza w silniku (`measure_013`), 103 ms przed i po przy pisaniu na końcu miliona wierszy w
przeglądarce. Sprawdzane automatycznie: pole w Chromium, Firefoksie i WebKicie (`scripts/embed-e2e.mjs`),
kompozycja w Chromium. **Nie** sprawdzono: co mówią VoiceOver i NVDA –
[`screenreader-check.md`](../screenreader-check.md) (po niemiecku).

## Internacjonalizacja (i18n)

Internacjonalizacja w czasie działania bez zewnętrznej biblioteki (`src/app/core/i18n/i18n.ts`): źródłem jest język
angielski (`en`), obok pięciu tłumaczeń – łącznie sześć języków interfejsu (`en`, `de`, `fr`, `es`, `pl`, `ru`) oraz
automatyczne wykrywanie przez `auto`/`system` (`systemLanguage()` sprawdza `navigator.languages` / `navigator.language`
i w razie braku dopasowania wybiera `en`).

- **Reaktywne katalogi:** `translatable()` zwraca ES Proxy nad katalogiem angielskim, który przy każdym odczycie
  pobiera sygnał `language` – zmiana języka działa bez przeładowania; `phrasebook()` obsługuje płaskie słowniki etykiet.
  `locale` (`localeFor()`) i `plural()` korzystają z `Intl`, zachowując w miarę możliwości region systemu. Kompletność
  i parametry wszystkich katalogów sprawdzają testy `catalogs.spec.ts` i `i18n.spec.ts`.
- **Aplikacja desktopowa:** `SettingsStore` stosuje `settings.language` (`auto`, `system`, `en`, `de`, `fr`, `es`, `pl`,
  `ru`, domyślnie `auto`; walidowane w `src-tauri/src/settings.rs`) przez `setLanguage()` – ustawia sygnał oraz
  `<html lang>`.
- **Tryb osadzony:** `<ed-editor>` / `<editlicious-editor>` przyjmuje `ui-language` / `uiLanguage` (`auto`, `system`,
  `en`, `de`, `fr`, `es`, `pl`, `ru`, domyślnie `auto`) i wywołuje `useLanguage()` zamiast `setLanguage()`, nie
  modyfikując `<html lang>` strony gospodarza (ustawienie współdzielone przez wszystkie osadzone edytory na stronie).
