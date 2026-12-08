[English](../scripts.md) · [Deutsch](../de/scripts.md) · [Français](../fr/scripts.md) · [Español](../es/scripts.md) · **Polski** · [Русский](../ru/scripts.md)

# Nagrania i skrypty pisania

editlicious potrafi nagrać to, co robisz w dokumencie, i odtworzyć to później – w oryginalnym tempie, szybciej, wolniej
lub tak, jak pisze człowiek (prompt 015). Przydaje się to do makr, powtarzalnych pokazów i nagrań ekranu, które wyglądają
identycznie w każdym języku.

| Akcja | Skrót | |
|---|---|---|
| Rozpocznij/zatrzymaj nagrywanie | <kbd>Ctrl/⌘ ⇧ R</kbd> | pasek stanu pokazuje **● REC** |
| Odtwórz ponownie ostatnie nagranie | <kbd>Ctrl/⌘ Alt R</kbd> | od razu, jako jeden krok cofania (makro) |
| Odtwórz nagranie lub skrypt… | paleta / menu *Edycja → Nagrywanie* | wybór pliku i tempa |
| Wstrzymaj/wznów, zatrzymaj | paleta / menu, <kbd>Esc</kbd> zatrzymuje | pasek stanu pokazuje **▶ 37 %** |
| Zapisz ostatnie nagranie (jako skrypt)… | paleta / menu | `*.edrec.jsonl` / `*.edscript` |

Odtworzenie stanowi **jeden krok cofania**: <kbd>Ctrl/⌘ Z</kbd> cofa wszystko naraz. W trakcie odtwarzania dokument można
tylko przewijać – wpisywanie z klawiatury czeka. Odtwarzanie nigdy nie modyfikuje schowka systemowego.

## Nagrania (`*.edrec.jsonl`)

Pierwszy wiersz opisuje dokument, na którym rozpoczęto nagranie (nazwa, liczba wierszy, skrót) oraz zaznaczenie; każdy
kolejny wiersz to jedno polecenie silnika ze znacznikiem czasu w milisekundach. Kliknięcia i przewijanie stron są
zapisywane jako zaznaczenie, które utworzyły, dzięki czemu nagranie odtwarza się tak samo niezależnie od rozmiaru okna.
Przy odtwarzaniu na innym tekście editlicious najpierw pyta o potwierdzenie.

## Skrypty (`*.edscript`)

Jedno polecenie na wiersz, `#` rozpoczyna komentarz. Wiersze i kolumny liczone są od 1.

```text
# 60-sekundowy film, wersja niemiecka i angielska współdzielą tę samą choreografię
tempo human cpm=320 seed=42 typos=0.02
type "// Pattern: Strategy\n"
pause 600
type @snippets/strategy.de.ts
pause 1500
goto 3:5
select 3:5 3:13
type "pricing"
move lineEnd
newline
type <<END
  return price * 0.9;
END
find "price" word
do {"type":"toggleMarker"}
```

| Polecenie | Znaczenie |
|---|---|
| `tempo original` / `instant` / `factor 2` / `even 60` / `human cpm=330 seed=1 typos=0` | jak szybko wpisywane są kolejne instrukcje (`seed` = ten sam rytm za każdym razem, `typos` = prawdopodobieństwo poprawionej literówki na znak) |
| `type "text"` | wpisz znak po znaku (`\n`, `\t`, `\"`, `\\`, `\u{1F642}`); wcięcie po znaku nowej linii pojawia się od razu |
| `type <<END` … `END` | wpisz blok wierszy |
| `type @file` | wpisz zawartość pliku (względem skryptu) |
| `pause 800` | poczekaj (ms) |
| `keys "Ctrl+D"` | pokaż na chwilę skrót lub notatkę w eksportowanym filmie (w edytorze nic się nie dzieje) |
| `goto 12:5`, `select 12:5 12:9` | ustaw kursor, zaznacz |
| `move wordRight [select] [n]` | `left right up down wordLeft wordRight lineStart lineEnd pageUp pageDown docStart docEnd` |
| `newline`, `backspace 3`, `delete`, `undo`, `redo`, `indent`, `outdent`, `selectAll`, `copy`, `cut`, `paste`, `duplicateLines`, `deleteLines`, `joinLines`, `toggleComment`, `toggleMarker`, `clearMarkers`, `addNextOccurrence`, `singleCursor` | polecenia edytora, opcjonalnie powtórzone |
| `find "text" [regex] [case] [word] [back]` | znajdź i zaznacz następne wystąpienie |
| `do {json}` | dowolne polecenie silnika, np. `do {"type":"sortLines","options":{"unique":true}}` |

## Filmy

*Eksportuj jako wideo…* (menu *Edycja → Nagrywanie*) lub wiersz poleceń renderuje nagranie albo skrypt **bez
nagrywania ekranu**: każda klatka jest rysowana bezpośrednio z silnika według wirtualnego zegara – ostro w dowolnej
rozdzielczości, za każdym razem z takim samym czasem trwania, w dowolnym motywie kolorystycznym aplikacji. Do filmów
wymagany jest [ffmpeg](https://ffmpeg.org) (ścieżkę można podać w ustawieniach, jeśli nie ma go w `PATH`); bez niego
wskazanie katalogu wyjściowego zapisze ponumerowane klatki PNG.

```bash
editlicious render demo.edscript -o demo.mp4 --size 1080x1920 --theme night --chrome mac
editlicious render demo.edscript -o frames/ --hold 0.5,1 --tempo human --seed 7
editlicious render demo.edscript -o demo.de.mp4 --fallback-font /usr/share/fonts/NotoSansCJK.ttc
```

`editlicious render --help` wypisuje wszystkie opcje (rozmiar, liczbę klatek na sekundę, motyw, font i fonty zapasowe,
wygląd okna, marginesy, numery wierszy, miganie kursora, stopklatkę na początku/końcu, tekst początkowy, język, tempo,
`--best`, `--ffmpeg`). Wbudowanym fontem jest JetBrains Mono; znaki, których w nim brakuje (CJK, emoji), wymagają
`--fallback-font`, inaczej wyświetlą się jako prostokąty – nigdy w przypadkowym foncie systemowym. `.mp4` = H.264
(`-preset veryfast`, `--best` = wolniej i lepiej), `.mov` = ProRes, `.webm` = VP9.

„Zapisz ostatnie nagranie jako skrypt” zamienia nagranie w taki właśnie skrypt – to dobry punkt wyjścia do ręcznej
edycji.

## Skrypty na stronie internetowej (filmy generowane z HTML)

Wersja WebAssembly silnika (`site/demo/pkg`) może odtwarzać skrypty według wirtualnego zegara wewnątrz strony WWW – do
filmów renderowanych klatka po klatce z HTML (np. HyperFrames), gdzie edytor występuje obok innych animowanych
elementów:

```js
import init, { Player, scriptDuration } from './pkg/ed_wasm.js';
await init();
const p = new Player('.card-title {\n}\n', 'CSS');
p.setup(JSON.stringify({ type: 'resize', lines: 14, cols: 40 })); // zachowane po każdym cofnięciu
const typing = 'tempo human cpm=300 seed=3\ngoto 2:1\ntype "  white-space: nowrap;\\n"';
p.add(typing, 12_000 - scriptDuration(typing));                   // kończy się dokładnie w 12 s
const frame = JSON.parse(p.seek(11_500));                         // identyczny obraz dla każdego seek
```

`seek(ms)` odtwarza kroki aż do podanego momentu (przy cofaniu zaczynając od tekstu początkowego), więc klatki można
pobierać w dowolnej kolejności. `add` nigdy nie uruchamia skryptu przed zakończeniem poprzedniego. `events()` zwraca
listę kroków z ich czasem i rodzajem (`char`, `space`, `enter`, `delete`, `move`, `keys`) – przydatną do dźwięków
klawiatury; `finalText()` zwraca tekst po wykonaniu wszystkich skryptów. Polecenie `type @file` nie jest dostępne na
stronie.
