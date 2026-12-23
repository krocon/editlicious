[English](README.md) · [Deutsch](README-de.md) · [Français](README-fr.md) · **Español** · [Polski](README-pl.md) · [Русский](README-ru.md)

<p align="center"><img src="public/icon.svg" width="128" alt=""></p>

<h1 align="center">editlicious</h1>

<p align="center"><b>Un editor de texto sereno, orientado al teclado, para archivos enormes.</b><br>
Millones de líneas. Líneas con millones de caracteres. Casi sin interfaz superflua.</p>

---

editlicious es el renacimiento de un editor Java/Swing de 2012 como aplicación de escritorio moderna para
**macOS, Windows y Linux**, construida con [Tauri 2](https://tauri.app), Angular 22 (zoneless, signals) y Rust – y, con
el mismo motor, un **componente web** para tus propias páginas
([npm: `editlicious-editor`](https://www.npmjs.com/package/editlicious-editor)).

**[Descargar](https://github.com/krocon/editlicious/releases/latest)** ·
[Página del producto](https://krocon.de/products/editlicious/) ·
[Demo en vivo](https://krocon.de/products/editlicious/demo/)

- **Archivos enormes primero** – el texto vive en una *rope* en el backend de Rust; la ventana solo dibuja lo que ves,
  tanto en vertical *como* en horizontal.
- **Sin distracciones** – menú, pestañas y barra de estado se ocultan; todo está al alcance con atajos de teclado y la
  paleta de comandos.
- **Tus codificaciones, tus saltos de línea** – detectados al cargar, conservados al guardar; el guardado es atómico.
- **Registros en los que aún se escribe** – el nuevo final de un archivo llega sin volver a leerlo; «Seguir el final
  del archivo» muestra las líneas nuevas en cuanto llegan; las líneas con coincidencias pasan a un documento nuevo.
- **Buscar y reemplazar** con expresiones regulares, una marca por cada coincidencia junto a la barra de desplazamiento,
  ir a línea.
- **Múltiples cursores y selección en columna**, ordenar líneas, cambiar mayúsculas/minúsculas, mover, duplicar y unir
  líneas, alternar comentarios de línea.
- **Dar formato y compactar JSON y XML** – una línea de 100 MB se convierte en líneas legibles
  (<kbd>Alt</kbd>+<kbd>Mayús</kbd>+<kbd>F</kbd>) y de nuevo en una sola; solo cambian los espacios, un deshacer recupera la línea.
- **Resaltado de sintaxis** para más de 70 lenguajes y **trece esquemas de color**, de claros a oscuros.
- **Selecciones que crecen** con cada doble clic – palabra, parte `snake_case`, segmento de ruta, paréntesis, línea,
  párrafo ([`docs/es/selection.md`](docs/es/selection.md)).
- **Autocompletado de palabras** (Ctrl+Espacio) a partir de las palabras cercanas al cursor y palabras típicas del
  lenguaje – Java con Spring Boot, Kotlin, TypeScript con Angular, Python, SQL y más, además de tus propias listas
  ([`docs/es/completion.md`](docs/es/completion.md)).
- **Diez marcadores de palabras** que saltan entre coincidencias (F7), cuentan y se mantienen en «Copiar como HTML» –
  colores sólidos pensados para correo electrónico.
- **Muestras de color** en el margen (`#hex`, `rgb()`, `hsl()`, `0xAARRGGBB`, `"ffRRGGBB"`), convertibles con una sola
  acción.
- **Cálculo mientras escribes** – `255/8=` muestra e inserta `31,875`.
- **Grabar y reproducir** – macros y scripts de escritura con ritmo humano, renderizados directamente a vídeo a
  cualquier tamaño (`editlicious render`, [`docs/es/scripts.md`](docs/es/scripts.md)).
- **Control por IA (MCP)** – opcional (opt-in): Claude Code y otros asistentes pueden abrir, leer, escribir y grabar
  ([`docs/es/mcp.md`](docs/es/mcp.md)).
- **Seis idiomas de interfaz** – inglés, alemán, francés, español, polaco y ruso (`en`, `de`, `fr`, `es`, `pl`, `ru`),
  con detección automática del sistema o del navegador (`auto`/`system`).

> Versión actual y sus notas: [Releases](https://github.com/krocon/editlicious/releases/latest). Cómo se construyó,
> prompt a prompt: [`prompts/README.md`](prompts/README.md).

![editlicious con un archivo Rust, la barra de búsqueda y marcas en la barra de desplazamiento](site/img/main.png)

## Descarga

Los paquetes están en la [página de releases](https://github.com/krocon/editlicious/releases/latest), junto con
`SHA256SUMS.txt`:

| SO | Paquete | Nota |
|---|---|---|
| macOS 12+ | `.dmg` (Apple Silicon e Intel) | firmado con un Apple Developer ID y notarizado por Apple |
| Windows 10/11 | instalador `.exe`, `.msi` | aún sin firma de código: SmartScreen → Más información → Ejecutar de todas formas |
| Linux | `.deb`, `.rpm`, `.AppImage` | |

Sin telemetría, sin cuentas, sin comprobaciones automáticas de actualización. Lo único que editlicious escribe por su
cuenta: cada pocos segundos, los cambios sin guardar de los documentos abiertos van a una carpeta `recovery` dentro de
la carpeta de datos de la aplicación (solo legible por ti, nunca junto a tus archivos), para que un fallo cueste
segundos y no tu trabajo. Guardar, cerrar y salir los eliminan; *Ajustes → Conservar los cambios sin guardar por si la
aplicación falla* lo desactiva.

## Sitio web y demo en vivo

`site/` contiene la página promocional (un único archivo HTML estático que funciona sin JavaScript; un pequeño script local cambia el idioma) y `site/demo/`, una demo en
vivo que ejecuta el motor real de edición (`ed-core`) en el navegador como WebAssembly. Consulta
[`site/README.md`](site/README.md); `pnpm site:demo` recompila el motor y `pnpm site:test` comprueba la página.

## Incrustar el editor en una página web

La misma vista y el mismo motor (en WebAssembly dentro de un Web Worker) también están disponibles como componente
independiente – desde npm (`npm install editlicious-editor`) o directamente desde un CDN:

```html
<script type="module" src="https://cdn.jsdelivr.net/npm/editlicious-editor/editlicious-editor.js"></script>
<editlicious-editor language="Rust" scheme="one" word-wrap status-bar></editlicious-editor>
```

Atributos / propiedades: `value`, `language` (gramática, `TypeScript` o un nombre de archivo como `app.ts`), `scheme`
(`auto`, uno de los 13 esquemas o `none` – solo los colores propios de la página, junto con `color-scheme`), `readonly`,
`word-wrap`, `line-numbers`, `status-bar`, `tab-width`, `insert-spaces`, `font-size`, `font-family`,
`indent-guides`, `color-swatches`, `overview`, `math-hints`, `word-suggest`, `completion-sources`, `ui-language`
(`auto`/`system`, `en`, `de`, `fr`, `es`, `pl`, `ru`);
solo propiedades: `completionProvider`, `snippets`. Eventos `ed-change` (revisión, estado modificado, número de líneas
y caracteres – nunca el texto), `ed-caret`, `ed-ready`, `ed-marker-click`; métodos `getValue()`, `getSlice()`,
`setValue()`, `loadText()`, `focus()`, `runCommand()`, `runAction()`, `find()`, `goTo()`, `playScript()`.

Desde la versión 1.2 una página puede ampliar el editor sin que el editor conozca su lenguaje – todo es opcional:

- **Colores:** cada color es una variable CSS documentada en el elemento (`--ed-*`, `--syn-*`, `--color-*`).
- **Selecciones y rangos:** `getSelection()`, `getSelections()`, `getRange()`, `replaceRange()`, `replaceSelection()`.
- **Sugerencias:** `completionProvider` – las entradas de tu página en la lista de sugerencias del editor.
- **Marcadores:** `setMarkers(owner, …)`, `clearMarkers()`, `getMarkers()` – subrayados, símbolos en el margen y avisos
  que acompañan al texto al editarlo.
- **Snippets:** `insertSnippet()` y `snippets` – marcadores de posición, avanzando con Tab de uno a otro.

En Angular: `<ed-editor [value]="…" language="TypeScript" [readOnly]="true" />`
(`src/app/embed/editlicious-editor.ts`). Compila con `pnpm build:element` (→ `dist/element/editlicious-editor/`, el
paquete npm `editlicious-editor` – consulta [su README](packages/editlicious-editor/README.md) para la referencia
completa); `site/embed/` muestra tres editores lado a lado.

## Desarrollo

```bash
pnpm install
pnpm tauri dev      # aplicación con recarga en caliente (Angular en el puerto 1440)
pnpm check          # formato, lint, pruebas, compilación, cargo fmt/clippy/test
```

Requisitos: Node ≥ 22.22.3, pnpm 10, Rust stable ≥ 1.93 y los
[requisitos previos de Tauri](https://tauri.app/start/prerequisites/) de tu sistema operativo. Decisiones de
arquitectura, contratos IPC y mediciones de rendimiento: [`docs/es/architecture.md`](docs/es/architecture.md).

## Publicación (Release)

Los paquetes para macOS, Windows y Linux los genera el workflow *Release* (etiqueta `v*`) como borrador – consulta
[`docs/es/release.md`](docs/es/release.md). El paquete npm es la carpeta `dist/element/editlicious-editor/` tras
`pnpm build:element`. Licencias de terceros: [`THIRD-PARTY-NOTICES.txt`](THIRD-PARTY-NOTICES.txt).

## Licencia

[MIT](LICENSE) © 2026 Marc Kronberg. El logotipo utiliza contornos de *Yellowtail* de Astigmatic (Licencia Apache 2.0, consulta [`THIRD-PARTY-NOTICES.txt`](THIRD-PARTY-NOTICES.txt)).
