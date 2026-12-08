[English](../completion.md) · [Deutsch](../de/completion.md) · [Français](../fr/completion.md) · **Español** · [Polski](../pl/completion.md) · [Русский](../ru/completion.md)

# Autocompletado de palabras

**Ctrl+Espacio** (en Mac también **⌥Esc**) completa la palabra situada a la izquierda del cursor (prompt 023):

1. Una expresión aritmética en el cursor tiene prioridad (`255/8=` → `31.875`, prompt 020).
2. En caso contrario, la lista ofrece palabras del documento – primero las de las líneas más cercanas – y después
   palabras típicas del lenguaje: palabras clave, tipos integrados y nombres habituales de bibliotecas.
3. Si solo hay un candidato, se inserta de inmediato; con una lista, sigue escribiendo para filtrarla,
   **Intro**/**Tab** acepta la entrada y **Esc** la cierra. Aceptar una palabra es un único paso de deshacer.

Ajustes → *Autocompletado*: «Sugerir palabras al escribir» abre la lista automáticamente a partir de dos letras
(desactivado por defecto); «Incluir palabras propias del lenguaje» activa o desactiva las listas integradas y las
tuyas propias.

## Listas integradas

| Tipo de archivo | Lista |
|---|---|
| Java | Java + Spring Boot (anotaciones tras `@`, `ResponseEntity`, `JpaRepository` …) |
| Kotlin (`.kt`, `.kts`) | Kotlin + Spring Boot |
| TypeScript (`.ts`, `.tsx`, `.mts`, `.cts`) | JavaScript/TypeScript + Angular (decoradores, señales, ciclo de vida, enrutador, formularios, RxJS) |
| JavaScript | JavaScript/TypeScript |
| Python, SQL, Rust, C, C++, C#, Go, PHP, Ruby, Shell, CSS, HTML | una lista para cada uno |

SQL no distingue entre mayúsculas y minúsculas: `sel` pasa a `select` y `SEL` pasa a `SELECT`, salvo que el archivo ya
contenga la palabra, en cuyo caso prevalece su grafía. En CSS, `-` forma parte de la palabra (`background-co` →
`background-color`).

La lista sigue el lenguaje del resaltado; si eliges otro lenguaje en la barra de estado, las palabras cambian con él.
Los archivos grandes cuestan lo mismo que los pequeños: solo se leen las líneas alrededor del cursor.

## Tus propias listas

Coloca archivos de texto en la carpeta `words` dentro de la carpeta de configuración – una palabra por línea:

| Sistema | Carpeta |
|---|---|
| macOS | `~/Library/Application Support/io.github.krocon.editlicious/words/` |
| Windows | `%APPDATA%\io.github.krocon.editlicious\words\` |
| Linux | `~/.config/io.github.krocon.editlicious/words/` |

El nombre del archivo determina dónde aplican las palabras: `java.txt`, `kotlin.txt`, `typescript.txt`,
`javascript.txt`, `python.txt`, `sql.txt`, `rust.txt`, `c.txt`, `cpp.txt`, `csharp.txt`, `go.txt`, `php.txt`,
`ruby.txt`, `shell.txt`, `css.txt`, `html.txt` – cualquier otro lenguaje por su nombre en minúsculas sin espacios
(`markdown.txt`, `groovy.txt`, `yaml.txt`), texto plano como `text.txt` y `all.txt` para todos los archivos.

```text
# las líneas que empiezan por # son comentarios
# case-insensitive      ← la grafía sigue lo que escribes (como en SQL)
# word-chars: -         ← caracteres que pertenecen a las palabras además de letras, dígitos y _
myProjectService
CustomerRepository
```

Tus palabras aparecen después de las integradas; como máximo 5 000 palabras por archivo y 64 archivos de hasta 256 KB
cada uno. Las listas se vuelven a leer cada vez que se abre un archivo.

## Editor incrustado: sugerencias de la página

En `<editlicious-editor>`, una página puede aportar sus propias sugerencias (`completionProvider`) y fragmentos
(`snippets`, `insertSnippet()`); aparecen en la misma lista. Consulta el README del paquete npm `editlicious-editor`
(«Suggestions from your page», «Snippets») y los diseños 028 y 030.
