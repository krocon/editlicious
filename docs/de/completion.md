[English](../completion.md) · **Deutsch** · [Français](../fr/completion.md) · [Español](../es/completion.md) · [Polski](../pl/completion.md) · [Русский](../ru/completion.md)

# Wortvervollständigung

**Strg+Leertaste** (auf dem Mac auch **⌥Esc**) vervollständigt das Wort links vom Cursor (Prompt 023):

1. Ein Rechenausdruck am Cursor hat Vorrang (`255/8=` → `31.875`, Prompt 020).
2. Andernfalls bietet die Liste Wörter aus dem Dokument an – die nächstgelegenen Zeilen zuerst – und danach typische
   Wörter der Sprache: Schlüsselwörter, eingebaute Typen und gebräuchliche Bibliotheksnamen.
3. Ein einzelner Treffer wird sofort eingesetzt; bei einer Liste schränkt Weitertippen die Auswahl ein,
   **Enter**/**Tab** übernimmt den Eintrag, **Esc** schließt die Liste. Das Übernehmen eines Worts ist ein
   Rückgängig-Schritt.

Einstellungen → *Vervollständigung*: „Wörter beim Tippen vorschlagen“ öffnet die Liste ab zwei Buchstaben von selbst
(standardmäßig aus), „Typische Wörter der Sprache einbeziehen“ schaltet die eingebauten und deine eigenen Listen ein
oder aus.

## Eingebaute Listen

| Dateityp | Liste |
|---|---|
| Java | Java + Spring Boot (Annotationen nach `@`, `ResponseEntity`, `JpaRepository` …) |
| Kotlin (`.kt`, `.kts`) | Kotlin + Spring Boot |
| TypeScript (`.ts`, `.tsx`, `.mts`, `.cts`) | JavaScript/TypeScript + Angular (Dekoratoren, Signals, Lifecycle, Router, Forms, RxJS) |
| JavaScript | JavaScript/TypeScript |
| Python, SQL, Rust, C, C++, C#, Go, PHP, Ruby, Shell, CSS, HTML | jeweils eine eigene Liste |

SQL ignoriert die Groß-/Kleinschreibung: `sel` wird zu `select`, `SEL` wird zu `SELECT` – es sei denn, das Wort steht
bereits in der Datei, dann gewinnt deren Schreibweise. In CSS gehört `-` zum Wort (`background-co` →
`background-color`).

Die Liste folgt der Sprache der Hervorhebung; wählst du in der Statusleiste eine andere Sprache, wechseln die Wörter
mit. Große Dateien kosten genauso wenig wie kleine: Es werden nur die Zeilen rund um den Cursor gelesen.

## Eigene Listen

Lege Textdateien in den Ordner `words` im Konfigurationsordner – ein Wort pro Zeile:

| System | Ordner |
|---|---|
| macOS | `~/Library/Application Support/io.github.krocon.editlicious/words/` |
| Windows | `%APPDATA%\io.github.krocon.editlicious\words\` |
| Linux | `~/.config/io.github.krocon.editlicious/words/` |

Der Dateiname bestimmt, wo die Wörter gelten: `java.txt`, `kotlin.txt`, `typescript.txt`, `javascript.txt`,
`python.txt`, `sql.txt`, `rust.txt`, `c.txt`, `cpp.txt`, `csharp.txt`, `go.txt`, `php.txt`, `ruby.txt`, `shell.txt`,
`css.txt`, `html.txt` – jede andere Sprache über ihren Namen in Kleinbuchstaben ohne Leerzeichen (`markdown.txt`,
`groovy.txt`, `yaml.txt`), reiner Text als `text.txt` und `all.txt` für jede Datei.

```text
# Zeilen, die mit # beginnen, sind Kommentare
# case-insensitive      ← die Schreibweise folgt deiner Eingabe (wie bei SQL)
# word-chars: -         ← Zeichen, die neben Buchstaben, Ziffern und _ zu Wörtern gehören
myProjectService
CustomerRepository
```

Deine Wörter erscheinen nach den eingebauten; höchstens 5 000 Wörter pro Datei, 64 Dateien mit je bis zu 256 KB. Die
Listen werden bei jedem Öffnen einer Datei neu eingelesen.

## Eingebetteter Editor: Vorschläge der Seite

In `<editlicious-editor>` kann eine Webseite eigene Vorschläge (`completionProvider`) und Snippets (`snippets`,
`insertSnippet()`) bereitstellen; sie erscheinen in derselben Liste. Siehe die README des npm-Pakets
`editlicious-editor` („Suggestions from your page“, „Snippets“) sowie die Designs 028 und 030.
