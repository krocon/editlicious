[English](../mcp.md) · [Deutsch](../de/mcp.md) · [Français](../fr/mcp.md) · [Español](../es/mcp.md) · **Polski** · [Русский](../ru/mcp.md)

# Sterowanie przez AI (MCP)

editlicious może być sterowany przez asystenta AI, takiego jak Claude Code, za pośrednictwem
[Model Context Protocol](https://modelcontextprotocol.io) (prompt 016). AI korzysta z tych samych poleceń silnika co
klawiatura – otwiera pliki, odczytuje ich fragmenty, pisze (również jak człowiek, do nagrań ekranu), uruchamia akcje i
nagrywa.

## Włączanie

1. Ustawienia → **Sterowanie AI** → *Pozwól AI sterować edytorem (MCP)*. Domyślnie ta opcja jest wyłączona.
2. Skopiuj wyświetlone tam polecenie do terminala, np.:

   ```bash
   claude mcp add editlicious -- "/Applications/editlicious.app/Contents/MacOS/editlicious-mcp"
   ```

Pasek stanu pokazuje **AI**, gdy połączony jest asystent (kliknij ten napis, aby go rozłączyć, lub uruchom akcję
*Rozłącz AI*). Gdy AI pisze, pasek stanu pokazuje **AI pisze ▶ 37 %**, a klawisz Esc przerywa pisanie. Wszystko, co AI
zmieni w jednym wywołaniu, jest jednym krokiem cofania.

## Bezpieczeństwo

- `editlicious-mcp` to niewielki program umieszczony obok aplikacji. Komunikuje się przez MCP na stdio i przekazuje
  wywołania do działającej aplikacji przez **127.0.0.1** z losowym kluczem zmienianym przy każdym uruchomieniu; port i
  klucz znajdują się w pliku `mcp.json` w katalogu konfiguracji, dostępnym do odczytu tylko dla Twojego użytkownika.
- Gdy ustawienie jest wyłączone, nie istnieje ani port, ani ten plik.
- Brak powłoki i brak dostępu do plików wykraczającego poza możliwości samego edytora: `open_document` otwiera tak jak
  okno otwierania pliku, `save_document` zapisuje otwarte dokumenty (lub pod wskazaną ścieżką), a skrypty nie mogą
  odczytywać plików.
- Odczyt ma limity: `read_range` zwraca najwyżej 200 000 znaków, `find` najwyżej 1 000 trafień – plik o rozmiarze 1 GB
  nigdy nie przechodzi w całości przez mostek. Zawartość dokumentów nigdy nie jest zapisywana w logach.

## Narzędzia

Wiersze i kolumny liczone są od 1; bez parametru `id` narzędzie działa na aktywnym dokumencie. Pliki z ostatniej sesji, których karta nie była jeszcze oglądana, nie są wczytane: `list_documents` podaje je z
`"loaded": false` i bez `id` – `open_document(path)` wczytuje taki plik.

| Narzędzie | |
|---|---|
| `list_documents`, `open_document(path, encoding?, as_text?)`, `new_document`, `activate_document(id)`, `save_document(id, path?)` | dokumenty i karty – to, co nie wygląda na tekst, jest odrzucane (`binary_file`), chyba że podano `as_text` lub `encoding` |
| `get_state(id)` | wersja (rewizja), wiersze, kodowanie, znak końca linii, stan niezapisania, `follows` (dokument śledzi koniec swojego pliku i jest tylko do odczytu, dopóki „Śledź koniec pliku” nie zostanie wyłączone: `run_action(id, "view.follow")`), zaznaczenia |
| `read_range(id, from_line, to_line?, max_chars?)`, `find(id, pattern, regex?, case?, word?, max_hits?)` | ograniczony odczyt |
| `extract_lines(id, pattern, regex?, case?, word?, invert?)` | wiersze z trafieniem (`invert`: bez niego) jako nowy, nienazwany dokument we własnej karcie; źródło zostaje bez zmian; `lines: 0` = brak takich wierszy, brak dokumentu |
| `goto(id, line, column?)`, `select(id, from, to)` | kursor i zaznaczenie |
| `type_text(id, text, tempo?, cpm?, seed?, typos?, ms?, expected_revision?)` | pisanie – `tempo: human` pisze jak człowiek i czeka do zakończenia |
| `replace_selection(id, text, expected_revision?)`, `run_command(id, command)` | edycja; `command` = dowolne polecenie silnika, np. `{"type":"sortLines","options":{"unique":true}}` |
| `list_actions`, `run_action(id, action)` | akcje z palety poleceń |
| `play_script(id, script, tempo?)` | skrypt pisania ([`scripts.md`](scripts.md)) |
| `start_recording(id)`, `stop_recording(id, path?)` | nagrania |

Parametr `expected_revision` (z `get_state`) chroni przed nadpisaniem zmian, które wprowadziłeś w międzyczasie:
wywołanie kończy się błędem `revision_conflict` wraz z bieżącym stanem dokumentu.
