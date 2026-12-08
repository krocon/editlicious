[English](../completion.md) · [Deutsch](../de/completion.md) · [Français](../fr/completion.md) · [Español](../es/completion.md) · **Polski** · [Русский](../ru/completion.md)

# Uzupełnianie słów

**Ctrl+Spacja** (na Macu także **⌥Esc**) uzupełnia słowo na lewo od kursora (prompt 023):

1. Pierwszeństwo ma wyrażenie arytmetyczne przy kursorze (`255/8=` → `31.875`, prompt 020).
2. W przeciwnym razie lista podpowiada słowa z dokumentu – najpierw z najbliższych wierszy – a następnie typowe słowa
   danego języka: słowa kluczowe, wbudowane typy i popularne nazwy z bibliotek.
3. Pojedyncze dopasowanie wstawiane jest od razu; przy liście pisz dalej, aby ją zawęzić, **Enter**/**Tab** wstawia
   wybraną pozycję, **Esc** ją zamyka. Wstawienie słowa jest jednym krokiem cofania.

Ustawienia → *Uzupełnianie*: „Podpowiadaj słowa podczas pisania” otwiera listę automatycznie od dwóch liter (domyślnie
wyłączone), a „Uwzględnij typowe słowa języka” włącza lub wyłącza listy wbudowane i Twoje własne.

## Listy wbudowane

| Typ pliku | Lista |
|---|---|
| Java | Java + Spring Boot (adnotacje po `@`, `ResponseEntity`, `JpaRepository` …) |
| Kotlin (`.kt`, `.kts`) | Kotlin + Spring Boot |
| TypeScript (`.ts`, `.tsx`, `.mts`, `.cts`) | JavaScript/TypeScript + Angular (dekoratory, sygnały, cykl życia, router, formularze, RxJS) |
| JavaScript | JavaScript/TypeScript |
| Python, SQL, Rust, C, C++, C#, Go, PHP, Ruby, Shell, CSS, HTML | osobna lista dla każdego |

SQL nie rozróżnia wielkości liter: `sel` zamienia się w `select`, `SEL` w `SELECT` – chyba że słowo już występuje w
pliku, wtedy wygrywa jego pisownia. W CSS znak `-` należy do słowa (`background-co` → `background-color`).

Lista podąża za językiem podświetlania składni; wybór innego języka na pasku stanu natychmiast zmienia podpowiedzi. Duże
pliki działają równie szybko jak małe: odczytywane są tylko wiersze wokół kursora.

## Własne listy

Umieść pliki tekstowe w katalogu `words` wewnątrz katalogu konfiguracji – po jednym słowie w wierszu:

| System | Katalog |
|---|---|
| macOS | `~/Library/Application Support/io.github.krocon.editlicious/words/` |
| Windows | `%APPDATA%\io.github.krocon.editlicious\words\` |
| Linux | `~/.config/io.github.krocon.editlicious/words/` |

Nazwa pliku określa, gdzie obowiązują słowa: `java.txt`, `kotlin.txt`, `typescript.txt`, `javascript.txt`,
`python.txt`, `sql.txt`, `rust.txt`, `c.txt`, `cpp.txt`, `csharp.txt`, `go.txt`, `php.txt`, `ruby.txt`, `shell.txt`,
`css.txt`, `html.txt` – każdy inny język pod swoją nazwą małymi literami bez spacji (`markdown.txt`, `groovy.txt`,
`yaml.txt`), zwykły tekst jako `text.txt`, a `all.txt` dla każdego pliku.

```text
# wiersze zaczynające się od # to komentarze
# case-insensitive      ← wielkość liter podąża za tym, co wpisujesz (jak w SQL)
# word-chars: -         ← znaki należące do słów oprócz liter, cyfr i _
myProjectService
CustomerRepository
```

Twoje słowa pojawiają się po wbudowanych; maksymalnie 5 000 słów na plik, do 64 plików po maksymalnie 256 KB. Listy są
wczytywane ponownie przy każdym otwarciu pliku.

## Osadzony edytor: podpowiedzi ze strony

W `<editlicious-editor>` strona może dostarczać własne podpowiedzi (`completionProvider`) oraz fragmenty kodu
(`snippets`, `insertSnippet()`); pojawiają się one na tej samej liście. Zobacz plik README pakietu npm
`editlicious-editor` („Suggestions from your page”, „Snippets”) oraz projekty 028 i 030.
