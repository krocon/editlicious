[English](../architecture.md) · [Deutsch](../de/architecture.md) · [Français](../fr/architecture.md) · **Español** · [Polski](../pl/architecture.md) · [Русский](../ru/architecture.md)

# Arquitectura – editlicious

> Decisiones, contratos y dependencias. Los detalles por funcionalidad están en los documentos de diseño bajo `prompts/done/`.

## Visión general

```
┌──────────── WebView (Angular 22, zoneless) ────────────┐ Comandos ┌──────────── Rust (Tauri 2) ─────────────┐
│ Entradas → comandos (keymap, ratón a celdas, IME)      │ ───────► │ commands.rs (fino, async)                │
│ dibuja frames: ventana visible de líneas/columnas,     │ ◄─────── │ ed-core: sesión (cursor, selección,      │
│ cursores, selección; core/*Api = único puente (call.ts)│  Frames  │ scroll), document (rope, encoding, undo) │
└────────────────────────────────────────────────────────┘          └──────────────────────────────────────────┘
```

## Decisiones

| N.º | Decisión | Justificación |
|---|---|---|
| A1 | Tauri 2 + Angular 22 (zoneless, Signals, OnPush) + Rust como comic-commander/files-and-folders | Encargo (000-start), piezas comunes |
| A2 | Rust es el motor del editor (crate `ed-core`); la interfaz solo renderiza frames | Marc 26/10/2026; archivos grandes: carga IPC independiente del tamaño del archivo; única fuente de verdad, todo verificable en Rust (002 E13) |
| A3 | Vista de editor propia en lugar de CodeMirror/Monaco | Ambos mantienen todo el texto en el heap de JS y no soportan líneas con millones de caracteres (prompt 003) |
| A5 | Angular 22 para la interfaz, motor nativo – WebAssembly solo para la demo web | WASM en la WebView tendría que copiar archivos por el puente, límite de 4 GB, sin hilos; los frameworks de interfaz en Rust perderían la reutilización de los proyectos hermanos (26/10/2026) |
| A6 | Las grabaciones guardan comandos del motor (clics como selecciones); la reproducción corre en Rust sobre una línea temporal determinista y envía frames por un canal | Independiente de la ventana, repetible (semilla), misma línea temporal para MCP (016) y vídeo (017); una reproducción = un paso de deshacer (015) |
| A7 | Control por IA mediante un sidecar MCP propio (`ed-mcp`, stdio) con puente a la app en ejecución por 127.0.0.1 + token aleatorio; capa MCP propia en lugar de `rmcp` | Sin dependencia de Tokio ni macros, binario de ~800 KB, solo biblioteca estándar en los tres sistemas; la app sigue siendo la única verdad (016) |
| A8 | Exportación de vídeo sin cabeza en Rust (`ed-video`: frames del motor + rasterizador propio) en lugar de capturar la WebView | Apta para CLI/CI, determinista (test de hash), cualquier tamaño sin ventana; los colores salen de `src/styles.css` (leído al compilar), el diseño sigue la vista del editor; codificación con `ffmpeg` externo (licencia/tamaño), o bien secuencia PNG (017) |
| A9 | Cálculo en el cursor con parser propio en `ed-core` (`math.rs`, `editor/hints.rs`) en lugar de `meval`/`evalexpr`/`fasteval` | Esos crates no conocen la coma decimal, `0x`/`0b`/`_`, multiplicación implícita, `×÷−`, `fac`/Γ y `convert` del original ni límites de longitud/profundidad, y no devuelven una expresión limpia para la pista; ~600 líneas, apto para WASM, fuzz-test sin `proptest` (aleatorio propio de `playback::Rng`) (020) |
| A10 | Autocompletado de palabras en `ed-core` (`editor/complete.rs`) con listas de palabras cuidadas a mano por lenguaje (`core/lexicon/*.txt`, `include_str!`) | Palabras de una ventana acotada alrededor del cursor (≤ 20 000 líneas / 400 000 caracteres) – coste constante para cualquier tamaño de archivo, ≤ 12 entradas por IPC; extraer palabras clave de las gramáticas de syntect falla con sus regex; sin nueva dependencia, funciona también en la demo WASM; la app lee las listas propias del usuario (`user_words.rs`) y las pasa al motor (023) |
| A11 | Adición (amplía A5, 31/10/2026): componente incrustable `<ed-editor>` / `<editlicious-editor>` con la misma interfaz Angular y `ed-wasm` | Una sola base de código de interfaz; la app de escritorio sigue siendo nativa. Motor en un Web Worker (textos enormes nunca bloquean la página), Shadow DOM por instancia, colores generados desde `src/styles.css` (`host-theme.css`), teclado solo en el propio Shadow Root (025) |
| A4 | Puerto 1440 para el servidor de desarrollo | comic-commander usa 1430, files-and-folders 1420 – los tres pueden ejecutarse en paralelo |

## Comandos (IPC)

| Comando | Propósito | Prompt |
|---|---|---|
| `get_app_info` | Nombre, versión, SO, arquitectura | 001 |
| `open_document(path, loadId, encoding?, asText?, onEvent)` / `cancel_load(loadId)` | Cargar archivo en una nueva sesión del editor (flujo continuo, progreso, cancelación). UTF-16 sin BOM se reconoce, unos pocos bytes NUL siguen siendo texto (evento `nulBytes`); lo que no parece texto falla con `binary_file`, salvo que `encoding` (sin adivinar) o `asText` indiquen abrirlo | 002/003/032 |
| `new_document(lineEnding?)` / `close_document(id)` / `document_info(id)` | Gestionar sesiones | 002/003 |
| `editor_command(id, cmd) -> Frame` | **Cada** acción del editor (mover, escribir, ratón, scroll, deshacer, portapapeles); respuesta = frame a dibujar | 003 |
| `save_document(id, req)` | Guardar de forma atómica, Guardar como, con codificación; conserva lo que acompaña al archivo (véase «Qué conserva el guardado») | 002/033 |
| `startup_paths` | Archivos recibidos por línea de comandos | 003 |
| `reload_document(id, encoding?, onlyIfClean?, asText?, loadId, onEvent)` / `disk_state(id)` | Detectar cambios externos y recargar – tal como se abrió el archivo, con progreso y `cancel_load` como al abrir | 004/032/038 |
| `refresh_document(id) -> { kind, info }` | Mirar el archivo: `unchanged` (un `stat`), `appended` (solo ha crecido – su nuevo final ya está en el documento, no es una edición), `rewritten` (leerlo entero, o preguntar), `missing`. El reloj de «Seguir el final del archivo» envía la misma respuesta como evento `file-refreshed` | 038 |
| `extract_lines(id, query, invert, loadId, onEvent) -> DocInfo?` | Las líneas con una coincidencia (o sin ella) como documento nuevo sin nombre; sobre una instantánea, progreso por el canal, `cancel_load`; `null` = ninguna línea | 038 |
| `pick_open_files(near)` / `pick_save_path(name, near)` | Diálogos nativos de archivo (solo API Rust) | 004 |
| `open_path_start(near)` / `resolve_open_path(input, near)` / `complete_open_path(input, near)` | «Abrir ruta…»: carpeta inicial, comprobar ruta escrita (`~`, comillas, `file://`, relativa), entradas del directorio para completar (`path_input.rs`) | 024 |
| `read_clipboard_text()` / `write_clipboard_text(text)` | Portapapeles para campos pequeños (búsqueda, «Abrir ruta…»), porque el menú nativo de macOS intercepta ⌘C/⌘X/⌘V antes de la WebView; máximo 1 MiB | 024 |
| `load_session` / `save_session` | `session.json` | 004 |
| `set_title` / `take_over_close` / `quit_app`, evento `close-requested` | Ventana, salir con confirmación | 004 |
| `count_matches(id, query)` | Contar coincidencias sobre una instantánea (cancelable) | 006 |
| `list_languages` | Lenguajes de resaltado sintáctico | 008 |
| `overview(id, buckets)` | Coincidencias/marcadores por tramo para la barra de desplazamiento (instantánea, cancelable) | 010 |
| `list_encodings` | Codificaciones de caracteres seleccionables | 010 |
| `toggle_fullscreen` | Pantalla completa | 005 |
| `set_app_menu(spec)`, evento `menu-action` | Menú nativo (macOS) | 005 |
| `load_keymap_overrides` | `keymap.json` | 005 |
| `load_settings` / `save_settings(settings)` | `settings.json` (carga tolerante, acotar valores, escritura atómica) | 009 |
| `start_recording(id)` / `stop_recording(id)` / `save_recording(id, path, script)` | Grabar comandos, guardar como `*.edrec.jsonl` o `*.edscript` | 015 |
| `mcp_enable(enabled)` / `mcp_info` / `mcp_set_actions(actions)` / `mcp_set_active(id)` / `mcp_disconnect`, eventos `mcp-opened`, `mcp-activate`, `mcp-changed`, `mcp-action`, `mcp-recording`, `mcp-playback`, `mcp-status` | Control por IA: puente activado/desactivado, las herramientas conocen acciones y documento activo, la interfaz ejecuta lo que pide la IA | 016 |
| `export_video(id, source, options, onEvent)` / `cancel_export` | Renderizar grabación/script como vídeo (ffmpeg) o secuencia PNG, progreso por canal, cancelable; lo mismo sin app: `editlicious render …` | 017 |
| `count_marker(id)` | Cuántas veces aparece la palabra marcada bajo el cursor (instantánea, cancelable) | 019 |
| `check_playback(id, source)` / `play(id, source, tempo, onEvent)` / `playback_control(id, action)` | Comprobar y reproducir una grabación o script (frames/progreso por canal, pausar, paso, detener); durante la reproducción `editor_command` rechaza ediciones (`playback_running`) | 015 |

## Dependencias

| Paquete | Para qué | Prompt |
|---|---|---|
| `tauri`, `tauri-plugin-dialog` | Marco de aplicación; diálogos nativos de archivo solo vía API Rust | 001 |
| `serde`, `serde_json` | DTOs, configuración | 001 |
| `tempfile` (dev) | Pruebas de sistema de archivos | 001 |
| `ropey` 1.6 (`cr_lines`, `simd`) | Rope para el texto, O(log n) en líneas/caracteres | 002 |
| `encoding_rs` | Decodificación/codificación de todas las codificaciones del Encoding Standard | 002 |
| `chardetng` | Detección de codificación para archivos no UTF-8 (sucesor de universalchardet de la versión anterior) | 002 |
| `memchr` | Conteo rápido de saltos de línea, detección de NUL | 002 |
| `libc` (Unix), `windows-sys` (Windows) – dependencias directas de `ed-core` tras `cfg(target…)`, ambas ya en el árbol | El guardado traspasa lo que acompaña a un archivo: atributos extendidos, ACL e indicadores de macOS (`libc`); `ReplaceFileW` y el número de nombres (`windows-sys`). Ningún crate nuevo; la compilación WebAssembly no usa ninguno | 033 |
| `unicode-width`, `unicode-segmentation` | Celdas por carácter (anchos/combinantes), límites de grafema para pasos del cursor | 003 |
| `regex` | Buscar/reemplazar en tiempo lineal | 006 |
| `syntect` (Oniguruma; `fancy` para WASM) | Resaltado sintáctico con gramáticas Sublime/TextMate | 008 |
| `arboard` (solo texto, Wayland) | Portapapeles del sistema desde Rust – las selecciones grandes no cruzan el IPC | 003 |
| `fontdue` 0.9 | Rasterizado de glifos en Rust puro – determinista, sin biblioteca de fuentes del sistema (exportación de vídeo) | 017 |
| `png` 0.18 | Fotogramas PNG e imágenes doradas de la exportación de vídeo | 017 |
| JetBrains Mono 2.304 (OFL-1.1, fuente incluida) | Fuente fija de la exportación de vídeo (fuentes de respaldo solo de forma explícita) | 017 |
| `ed-mcp` (crate propio, solo `serde`/`serde_json`) | Sidecar MCP `editlicious-mcp` y mensajes del puente | 016 |
| `@angular/*`, `@tauri-apps/api`, `rxjs`, `tslib` | Frontend | 001 |
| `playwright` 1.66.1 (dev, Apache-2.0, versión fija) | Maneja el componente web en Chromium, Firefox y WebKit (`scripts/embed-e2e.mjs`): las reglas de origen de un worker y una CSP no se pueden probar en jsdom. La versión fija es la clave de la caché de navegadores en CI; los navegadores se descargan aparte | 034 |
| `@angular/elements` (MIT, misma versión que Angular) | Convierte el componente del editor en Custom Element `<editlicious-editor>` (atributos ↔ inputs, eventos); solo en el bundle `pnpm build:element`, no en la app | 025 |

## Dar formato y compactar JSON y XML (039)

`Command::Reformat { minify }` (`edit.format` <kbd>Alt</kbd>+<kbd>Mayús</kbd>+<kbd>F</kbd>, `edit.minify`) trabaja
sobre cada selección, o sobre todo el documento. `editor/format.rs` contiene funciones puras sobre los trozos del
rope, byte a byte, sin árbol y sin recursión: una línea de 100 MB o un millón de niveles son solo un bucle más largo.
Solo se reescribe el espacio en blanco entre los tokens – cadenas, números, literales, comentarios, texto y CDATA
quedan byte a byte (`1.0`, `1e400`, `\u00e9` nunca se leen y se vuelven a escribir). JSON se toma con indulgencia
(comentarios, comas finales, varios valores seguidos – JSON Lines sigue siendo un valor por línea); XML solo se
parte y se sangra entre etiquetas sin texto entre ellas, `xml:space="preserve"` y el espacio que es todo el
contenido de un elemento se conservan. El primer carácter decide qué es el texto (`<` XML, `{`/`[` JSON), después el
lenguaje. Una cadena, un comentario, un corchete o una etiqueta sin cerrar no cambian nada y se nombran: aviso
`invalid_json:línea:columna` / `invalid_xml:línea:columna`. La sangría y el fin de línea son los del documento; a más
de 64 niveles se sangra como el nivel 64. Un paso de deshacer por el camino normal de edición. Límite de 512 MB para
el texto y para el resultado (`format_too_large`).
Medido (`measure_039`, compilación release): una línea de JSON, 100 MB → 12,8 M de líneas / 272 MB en 0,7 s, deshacer
0,1 s, compactar 1,0 s; alrededor de 1,1 GB de memoria mientras el paso está en el historial (el texto antiguo y el
nuevo se guardan allí como texto).

## Archivos que crecen (038)

Un registro en el que aún se escribe. **El nuevo final sin volver a leer el archivo:** `Document::refresh_from_disk`
(`document/tail.rs`, comando `refresh_document`) mira el tamaño y la fecha de modificación – un `stat` cuando no ha
pasado nada – y añade lo nuevo cuando es seguro: el documento no tiene cambios, el archivo es más largo, la
codificación puede empezar en un límite de carácter (UTF-8, UTF-16, las de un byte, Shift_JIS, EUC-JP, EUC-KR, GBK,
gb18030, Big5), el texto se vuelve a escribir con los mismos bytes, y los primeros 4096 caracteres y los 4096
anteriores al final antiguo siguen en el archivo. Un carácter que solo está a medias al final del archivo espera a
la siguiente mirada (sin caracteres de sustitución de un archivo que se está escribiendo); CR en el final antiguo más
LF en el nuevo comienzo cuentan como un CRLF. No es una edición: sin paso de deshacer, sin «modificado», nada para el
diario de recuperación. Todo lo demás es `rewritten` – el archivo se lee entero (`reload_document`, ahora con
progreso y cancelación), o se pregunta cuando el documento tiene cambios. El foco de la ventana usa esto en lugar de
`disk_state`.

**Seguir el final del archivo** (`view.follow`): el motor guarda el estado (`SetFollow`, `Frame.follow`; la sesión es
de solo lectura, la vista y el cursor se quedan al final mientras estén allí – desplazarse hacia arriba detiene la
vista), el reloj corre en Rust (`follow.rs`: una vez por segundo una mirada a cada sesión que sigue, evento
`file-refreshed` para la interfaz) – no como temporizador de la WebView, que el sistema frena hasta un tic cada
muchos segundos en cuanto la ventana queda tapada. Un archivo rotado
se lee entero y se sigue de nuevo; uno desaparecido se avisa una vez y se sigue buscando. No va en `session.json`.

**Líneas a un documento nuevo** (`find.linesWith`, `find.linesWithout`; MCP `extract_lines`): sobre una instantánea,
bloque a bloque como la búsqueda, con progreso y cancelación; el resultado es un documento sin nombre con la
codificación, el fin de línea y el lenguaje de su origen. El componente web no tiene ninguna de las tres acciones.

Medido (`measure_038`, compilación release, 1 GB / 10 M de líneas): el nuevo final tras añadir 1 KB 0,6 ms con 9 KB
leídos del disco (todo el archivo de nuevo: 0,5 s y el doble de memoria un momento) · una mirada a un archivo sin
cambios < 0,05 ms · 60 × 1 MB añadidos mientras sigue: como mucho 5,8 ms por mirada y fotograma · líneas con
coincidencia (1 de 1000) a un documento nuevo 0,1 s, las demás 2,7 s. En la aplicación (compilación debug, `node
scripts/app-e2e.mjs measure-follow 10`): un registro que recibe 1 MB por segundo, seguido durante diez minutos con la ventana tapada por otras:
líneas nuevas en el documento tras 0,8 s (mediana), como mucho 4,4 s; memoria 122 → 850 MB para 600 MB de texto;
94 % de un núcleo en la compilación debug, casi todo el coloreado de sintaxis poniéndose al día – el motor en
release lo hace a 127 000 líneas de registro por segundo (en torno a una décima de núcleo a este ritmo; no medido en
una aplicación release).

## Restaurar una sesión sin cargarlo todo (037)

Las pestañas de la última sesión aparecen de inmediato; solo se lee el archivo activo, cada uno de los demás cuando se
activa su pestaña (clic, archivo siguiente/anterior, su número, abrir de nuevo el mismo archivo, la IA).
`DocumentsStore` conoce dos tipos de pestañas – `LoadedDoc` (una sesión en el motor, `info`) y `PendingDoc` (ruta,
nombre, posición del cursor) – como una unión que el compilador comprueba; `activeId` siempre nombra una cargada. Los
nombres y «¿sigue existiendo el archivo?» salen de una sola llamada (`file_names`, solo `stat`). Una pestaña que nunca
se mira no cuesta nada y vuelve a `session.json` tal como salió. Medido con la compilación de depuración
(`node scripts/app-e2e.mjs measure-session 300 1000`, tres archivos, el último activo): 3 × 300 MB 12,7 s / 1140 MB
antes → 4,9 s / 473 MB; 3 × 1 GB 78 s / 3472 MB → 13,9 s / 1251 MB.

## Recuperación tras un fallo (036)

Los cambios sin guardar se escriben cada dos segundos, y cuando la ventana pierde el foco, en una carpeta de la
aplicación; tras un fallo, el siguiente inicio los ofrece. Ajuste *Conservar los cambios sin guardar por si la
aplicación falla* (activado por defecto).

- **Dónde:** `recovery/` en la carpeta de datos de la aplicación (macOS
  `~/Library/Application Support/io.github.krocon.editlicious/`, Linux `~/.local/share/…`, Windows `%APPDATA%\…`),
  carpeta 0700, archivos 0600. Nombres `<instancia>~<documento>~<generación>.edj`: nada de las rutas del usuario.
  Nunca junto a los archivos del usuario, nunca en un registro, nunca por IPC.
- **Qué** (`ed-core`, `document/journal.rs`): un archivo por documento modificado: cabecera, opcionalmente el texto
  completo (instantánea) y registros que se añaden mientras se trabaja. El texto cambia exactamente en dos lugares
  (`Document::apply_raw`, `rewrite_breaks`); ambos escriben un registro. Deshacer y rehacer son allí cambios
  corrientes. Tramas con longitud y suma: un diario cortado por el fallo vale hasta su último registro completo.
- **Pequeños y grandes:** los textos de hasta 1 MiB se escriben enteros cada vez. Los archivos mayores *no se
  copian*: el diario se apoya en el propio archivo, identificado por tamaño, fecha de modificación y una suma sobre
  muestras (unos 200 KiB leídos). Un cambio demasiado grande para el diario (32 MiB entre dos escrituras, 64 MiB por
  diario) inicia una nueva generación con una instantánea, escrita en segundo plano desde un clon de la rope.
- **Nunca estorba al teclear** (`src-tauri/src/recovery.rs`): un documento solo se bloquea para recoger sus
  registros; los archivos se escriben después. Medido con 1 GB: 100 pulsaciones 27 ms sin diario y 30 ms con él,
  *incluida* su escritura; 4,6 KB de diario por 100 pulsaciones; una instantánea de 1 GB tarda 2,3 s.
- **Fallo o no:** cada instancia en ejecución mantiene bloqueado `<instancia>.lock`; el sistema operativo lo libera
  cuando el proceso termina, sea como sea. Los diarios cuya instancia no tiene bloqueo quedan huérfanos y se
  ofrecen: por documento *Restaurar* (abierto y modificado, sin escribir nada en el archivo), *Descartar* o *Más
  tarde*. Si el archivo cambió: una instantánea vuelve como documento nuevo sin nombre; un diario apoyado en el
  archivo no se puede aplicar y lo indica.
- **Desaparecen** al guardar, cerrar (también «No guardar»), deshacer hasta el estado guardado y salir limpiamente.
  Una escritura fallida (disco lleno) se indica una vez en la barra de estado; el trabajo continúa.
- No se restaura: el historial de deshacer. No construido: «salir sin preguntar».

Comandos: `recovery_configure(enabled)`, `recovery_flush`, `recovery_list`, `recovery_restore(key)`,
`recovery_discard(key)`, evento `recovery-status`; `recovery_auto_answer` responde a la oferta en las pruebas de
extremo a extremo (solo compilaciones de depuración).

## Contrato entre Rust y TypeScript (035)

Los DTO se escriben a mano en ambos lados (`model.rs` ↔ `*.models.ts`) y se comprueban con pruebas:

- **Rust → TypeScript:** las pruebas `contract_examples_*` (`ed-core/src/contract_tests.rs`,
  `src-tauri/src/contract_tests.rs`) construyen un ejemplo de cada DTO con todos los campos y generan módulos
  TypeScript (`src/testing/contract/engine.samples.ts`, `app.samples.ts`) en los que cada ejemplo debe cumplir su
  tipo (`satisfies`). Compilar las pruebas del frontend comprueba así ambos sentidos: un campo que el tipo no conoce y
  un campo obligatorio que falta. Los módulos están en el repositorio; las pruebas de Rust fallan si quedan
  desactualizados.
- **TypeScript → Rust:** `src/testing/contract/requests.samples.ts` contiene lo que la interfaz puede enviar: un
  ejemplo por variante de `Command` (una variante nueva no compila sin él), los comandos del catálogo de acciones,
  `Query`, `SaveRequest`, ajustes, sesión, tempo, opciones de exportación. `contract.spec.ts` los escribe en
  `src-tauri/core/testdata/contract/requests.json`; las pruebas de Rust leen cada entrada en su tipo y la vuelven a
  serializar: un campo que Rust no conoce se perdería en silencio.
- **Códigos de error:** cada `FsErrorCode` es conocido por el frontend y tiene texto propio en los seis idiomas.
- **Tras cambiar un DTO:** `pnpm contract:update` y luego `pnpm check`. Un DTO o comando nuevo recibe un ejemplo.

Las pruebas aleatorias (`ed-core/src/random_tests.rs`) corren con `cargo test`: ediciones contra una cadena simple,
comandos aleatorios del editor, carga y guardado de bytes aleatorios y de textos en cada codificación, búsqueda
contra `regex`, ordenación contra `sort`. Un fallo imprime su semilla (`ED_RANDOM_SEED=<n>` lo repite). Cada semana
en CI: `random_many` y una medición con límites holgados (`ED_MEASURE_LIMITS=1`).

**Bytes exactos (035):** con las codificaciones heredadas multibyte (Shift_JIS, EUC-JP, EUC-KR, GBK, gb18030, Big5) la
carga vuelve a codificar cada bloque decodificado y lo compara con el archivo. Un archivo adivinado como GBK que solo
gb18030 reproduce se abre como gb18030; si ninguna codificación reproduce los bytes (un carácter que la codificación
conoce con dos secuencias de bytes), se activa `DocInfo.inexactEncoding` y al guardar se pregunta antes.

## Qué conserva el guardado (033)

Guardar escribe el contenido nuevo completo en un archivo temporal junto al destino
(`.<inicio del nombre>.editlicious-<pid>-<n>.tmp`, corto incluso con un nombre de 255 bytes), lo sincroniza y lo pone
en el lugar del destino. Antes se le traspasa lo que acompaña al archivo antiguo (`ed-core`, `document/meta.rs`):

| | macOS | Linux | Windows |
|---|---|---|---|
| Permisos (modo) | se conservan | se conservan | – |
| Propietario y grupo | se conservan (`chown`; si no se puede, se escribe en el sitio) | se conservan (igual) | se conservan |
| Atributos extendidos (etiquetas del Finder, `user.*`) | se conservan; el que el sistema no deja fijar se omite | se conservan (igual) | – |
| ACL | se conserva | se conserva (viaja como atributo) | se conserva (DACL) |
| Etiqueta SELinux | – | se conserva si el usuario puede fijarla; si no, la regla de la carpeta | – |
| «Oculto» | se conserva | – | se conserva, como los demás atributos |
| Flujos de datos alternativos | – | – | se conservan |
| Fecha de creación | se conserva | **no se conserva**: Linux no permite fijarla | se conserva |
| Enlaces duros | se conservan: todos los nombres ven el contenido nuevo | se conservan | se conservan |
| Enlace simbólico | sigue siéndolo | sigue | sigue |

- macOS/Linux: `rename` tras el traspaso. Windows: `ReplaceFileW` (el archivo conserva su identidad); donde falla
  (algunas unidades de red), `rename` como antes, sin los metadatos.
- Un archivo con varios nombres, uno cuyo propietario no podría tener un archivo nuevo y uno que se puede escribir
  pero no reemplazar (una ACL prohíbe borrarlo) se **escriben en el sitio**, a partir del temporal completo. Si esa
  copia se interrumpe, el temporal queda como única copia completa y el error `write_interrupted` lo nombra.
- No se conserva: el inodo en un guardado normal (como en todo guardado atómico). Los archivos inmutables o de solo
  lectura no se pueden guardar, como antes. Sin pruebas: cambio de propietario (requiere root), ACL POSIX y SELinux
  en Linux, ACL de Windows, unidades de red.

## Mediciones de rendimiento

Compilación release en contenedor Linux (26/10/2026), detalles en `prompts/done/002-dokumentmodell.design.md`:
abrir archivo de 100 MB con 1,3 M de líneas: 191 ms · vista al final: 0,07 ms · ventana en una línea de 10 M de
caracteres: 0,007 ms · 100 pulsaciones al final de esa línea: 0,37 ms.
Búsqueda (006): coincidencia al final de 100 MB: 30 ms · contar 1,4 M de coincidencias: 0,44 s.
Resaltado (008): pulsación con resaltado ~5 ms en 100 000 líneas de Rust; saltos largos inmediatos (aproximados) y
exactos tras ponerse al día en segundo plano.

### Archivos enormes (013)

`cargo test -p ed-core --release -- --ignored --nocapture --test-threads 1 measure_013` (`src-tauri/core/src/measure.rs`,
tamaño con `ED_MEASURE_MB`), contenedor Linux con 2 núcleos, 7 GB RAM, mediante comandos de sesión como en la app:

| Paso | 1 GB, 10 M de líneas |
|---|---|
| Abrir (leer, decodificar, rope) | 1,6 s · memoria 0,95 GB |
| Primer frame / salto al final / ir a línea 5 M | 0,3 ms / 5 ms / 6 ms |
| Escribir en el medio (con resaltado de log / sin) | 4,5 ms / 0,2 ms por tecla |
| Buscar siguiente / contar 10 000 coincidencias | 0,8 ms / 0,3 s |
| Reemplazar todo (10 000) / deshacer | 0,4 s / 17 ms |
| Guardar (atómico) | 1,5 s |
| Saltos de línea → CRLF / deshacer | 3,5 s / 2,5 s (pico 2× tamaño del archivo) |
| Ordenar 2 M de líneas (200 MB) / deshacer | 1,3 s / 0,4 s |

| Paso | Una línea de 100 MB | 1 M de líneas LF/CRLF/CR mixtas |
|---|---|---|
| Abrir | 90 ms | 41 ms |
| Fin de línea / 100 teclas allí | < 0,1 ms / 1,2 ms | – |
| Buscar hacia atrás en 100 MB | 110 ms | – |
| Todos los saltos de línea → LF | – | 105 ms |
| Guardar | 134 ms | 45 ms |

**Límites** (013): archivos hasta 4 GB (`MAX_FILE_BYTES`), memoria ≈ tamaño del archivo (rope) + deshacer; sin aviso
forzado, la app sigue fluida con 1 GB. Ordenación de máximo 512 MB en líneas (`MAX_SORT_BYTES`, necesita unas 4× durante
el proceso), «Copiar como HTML» 20 000 líneas, copiar/cortar 64 MB (`MAX_TEXT_BYTES`), deshacer 10 000 pasos o 256 MB
(un único paso más grande se conserva). Vista máximo 2 000 filas × 4 000 celdas, un paso de desplazamiento máximo
100 000 filas. Sin dispositivos/tuberías. Cuellos resueltos: deshacer saltos de línea como 1 byte por salto en vez de
millones de cambios; ediciones con ≥ 50 000 cambios reconstruyen la rope y por debajo mutan in situ (memoria plana);
ordenación sin `String` por línea, comparación natural sin asignaciones; búsqueda con `find_iter` en lugar de `find_at`
por carácter (patrones con coincidencias vacías); pegado normalizado byte a byte.

## Demo WebAssembly (011)

`src-tauri/wasm` (crate `ed-wasm`, fuera del workspace, con su propio `Cargo.lock`) enlaza `ed-core` con la feature
`fancy` mediante `wasm-bindgen` (`Editor.command(json) → frame json`). Dependencias: `wasm-bindgen` (enlaces),
`web-time` en `ed-core` (`Instant`, ausente en wasm32; nativo = std). Compilada por el workflow «Site demo», que hace
commit de `site/demo/pkg` de vuelta a `main` (en el contenedor falta el objetivo wasm32).

## Componente incrustable (025)

`src/app/embed/`: fachada `EditliciousEditor` (`<ed-editor>`, Shadow DOM) sobre `EditorView`/`StatusBar`, con
`ActionService`, `KeyboardDispatcher` (en el Shadow Root, sin bloquear el menú contextual), `FindStore`,
`DialogService`/`PickService` y `EmbeddedSettings` por instancia (en lugar de `SettingsStore`, nada en `<html>`; el
idioma lo controla `ui-language` mediante `useLanguage()`).
`WasmEditorApi` se comunica con el worker del motor (`engine.worker.ts` → `engine-host.ts`); todas las instancias
comparten un único módulo WASM (`initEditlicious`). `src/element.ts` registra `<editlicious-editor>`
(`@angular/elements`, zoneless).
Compilación: `pnpm build:element` → `dist/element/editlicious-editor/` y `site/embed/lib/` (página de ejemplo
`site/embed/`). Verificación: `pnpm element:e2e` (Playwright; en CI un navegador ausente es un error) y `pnpm element:pack` (el paquete npm). Tamaños el 10/11/2026
(tras 026–030, con `wasm-opt`): `editlicious-editor.js` 347 KB (105 KB gzip), worker 2 KB, `ed_wasm.js` 25 KB,
`ed_wasm_bg.wasm` 2,57 MB (1,16 MB gzip, 0,93 MB Brotli; 23.12.2026). **`wasm-opt`** (binaryen `version_130`, `-Os`, instalado por `scripts/install-wasm-opt.sh` en cada workflow que compila el motor): en bruto 3 936 292 → 2 574 639 bytes (−35 %), gzip −8 %, Brotli −5 %; arranque 315 → 300 ms, escribir en medio de un documento Rust de 20 000 líneas 80 → 77 ms por tecla (Node). Examinado y no construido: `opt-level = "z"`, cargar gramáticas bajo demanda. Motor nativo: la optimización en tiempo de enlace aporta un 2–6 % (`measure_013`, 300 MB) – sin perfil release propio.
`dist/element/editlicious-editor/` es a la vez el paquete npm `editlicious-editor` (plantillas de `package.json`,
tipos y [README](../../packages/editlicious-editor/README.md) en `packages/editlicious-editor/`; solo se publica bajo
indicación expresa). `playScript()` reproduce scripts de escritura en su propia sesión (`scriptSteps` desde `ed-wasm`,
025 E13).

**Cómo arranca el motor (034):** `engine.ts` prueba tres vías e informa de la tomada
(`initEditlicious()` → `{ engine }`): un worker iniciado directamente (biblioteca en el origen de la página), un
worker iniciado desde un `blob:` que importa el módulo del worker (biblioteca en otro origen, p. ej. un CDN: un
script de worker no puede cruzar orígenes, una importación de módulo sí) y el hilo principal. Solo un worker que no
pudo *iniciarse* lleva a la vía siguiente; un motor que no se puede *cargar* falla de inmediato,
`initEditlicious()` se rechaza y cada editor envía `ed-error`. La dirección del archivo del worker empaquetado sale
de la única expresión `new Worker(new URL(…, import.meta.url))` que la compilación reescribe, escrita con una clase
sustituta para conocerla incluso donde el constructor real lanza. Con una CSP, la vía blob necesita
`worker-src blob: <origen>` (lo que importa un worker de módulo se comprueba contra `worker-src`; medido en
Chromium, Firefox y WebKit): tabla en el README del paquete. El job de CI «Web component» compila el motor, el
elemento y el paquete del commit y ejecuta la prueba de extremo a extremo en los tres navegadores.

**Colores desde fuera (026):** El contrato público de colores son los tokens `--ed-*`, `--syn-*`, `--color-*`,
`--shadow-popup` del primer bloque de `src/styles.css` – definidos en el elemento prevalecen sobre `scheme`
([README del paquete](../../packages/editlicious-editor/README.md), tabla «Colour variables»;
`scripts/theme-vars.test.mjs` mantiene sincronizados README, tokens y CSS de componentes: ningún color fijo fuera de
`styles.css`). `scheme="none"` (solo fachada, fuera de `SCHEMES`) deriva todos los tokens del esquema a partir de
`--ed-bg`/`--ed-text` (`editlicious-editor.css`), y `color-scheme` elige claro/oscuro para los colores del sistema.

**Selecciones y rangos (027):** `getSelection()/getSelections()/getRange()` leen mediante `Session::selections()` y
`range_text()` (slice de rope, nunca proporcional al tamaño del archivo; límite de 64 MB). `replaceRange()` corresponde
al comando del motor `replaceRange` (un paso de deshacer, mismo texto = sin cambio, los cursores permanecen dentro del
texto). Posiciones de la página: `{ line, ch }` en base 1, `ch` en puntos de código Unicode (README «Positions»).

**Vista tras cambios, comentarios de línea (031):** `clamp_scroll` recalcula `max_width` tras cada modificación de
texto (revisión) a partir de las líneas visibles – el coste sigue a la vista, nunca al documento; el cursor solo
desplaza la vista hacia la derecha lo necesario para mostrarse. `editor/comment.rs`: comando `toggleComment` (un paso
de deshacer, marca alineada en una columna) con tabla propia de marcas de comentario por gramática (los metadatos de
syntect no están en el conjunto cargado); `setLineComment` y la propiedad `lineComment` permiten indicar la marca desde
fuera. Lenguajes sin comentario de línea: aviso `no_line_comment`, sin cambios.

**Snippets (030):** `ed-core` `editor/snippet.rs` (parser `$1`, `${1:…}`, `$0`, `$NAME`; modo de marcadores de posición
en la sesión: Tab/Mayús+Tab saltan entre paradas, mismo número = multicursor) y `editor/track.rs`: las posiciones
acompañan al texto mediante el registro de ediciones del documento (`track_edits`/`take_edits`, activo solo mientras
alguien lo sigue). Comando `insertSnippet`, `Frame.snippet`.

**Autocompletado externo (028):** `ProviderCompletion` (fachada, por instancia) consulta al proveedor de la página,
filtra e inserta; la vista dibuja las opciones en su lista de sugerencias mediante la interfaz `ExternalCompletion`
(`EDITOR_COMPLETION`, `null` en la app). El motor solo entrega el contexto en el cursor (`completion_context`) – las
entradas de la página nunca cruzan la frontera del motor. Cualquier cambio de texto o cursor invalida las respuestas en
curso (`seq` + `AbortSignal`).

**Marcadores externos (029):** `ed-core` `editor/deco.rs` – rangos por propietario como desplazamientos de carácter
ordenados que acompañan las ediciones vía registro de cambios; el frame solo transporta los visibles (`Frame.decos`,
`FrameLine.decos`). Comandos `setDecorations`/`clearDecorations`/`decorationStep` (el componente web los llama
`setMarkers` …; los marcadores de palabras de 007/019 conservan sus propios comandos). Dibujados con CSS (subrayado
ondulado con `text-decoration`, matiz con `color-mix`), colores `--ed-mark-*`. 100 000 marcadores: +0,5 ms por
pulsación, el desplazamiento no cambia.

## Lectores de pantalla (040)

El editor dibuja su propio texto (oculto para la tecnología de asistencia); un lector de pantalla recibe el campo
de entrada. Este contiene **la línea del cursor** con el cursor y la selección: `Frame.mirror` (`line`, `start`,
`text`, `anchor`, `head` en unidades UTF-16) – como mucho 1000 caracteres, en una línea larga la ventana alrededor
del cursor, también cuando la línea no está a la vista. Línea, palabra, carácter y braille salen entonces de los
medios propios del lector de pantalla. Con varios cursores o una selección en bloque no hay espejo; su número se
anuncia en la región viva.
El campo no es un editor propio: la entrada se toma de **lo que cambió en el campo**
(`features/editor/field-input.ts`: escribir en el cursor → `type`, un carácter al lado → `backspace`/`delete`, todo
lo demás – una palabra corregida por el dictado, un acento elegido al mantener una tecla – → `replaceRange` en el
lugar que el campo representa). El campo solo se escribe cuando no hay ningún comando en camino ni una composición
abierta; una composición empieza como antes en un campo vacío. `aria-multiline`, `aria-readonly`, el `aria-label`
del elemento anfitrión llega al campo; la barra de estado es un grupo, no una región viva;
`view.announcePosition` (<kbd>Alt</kbd>+<kbd>Mayús</kbd>+<kbd>P</kbd>) dice línea, columna y selección. Coste: 0,26 →
0,27 ms por pulsación en el motor (`measure_013`), 103 ms antes y después al escribir al final de un millón de
líneas en el navegador. Comprobado automáticamente: el campo en Chromium, Firefox y WebKit
(`scripts/embed-e2e.mjs`), una composición en Chromium. **No** comprobado: lo que dicen VoiceOver y NVDA –
[`screenreader-check.md`](../screenreader-check.md) (en alemán).

## Internacionalización (i18n)

Internacionalización en tiempo de ejecución sin biblioteca externa (`src/app/core/i18n/i18n.ts`): inglés (`en`) es la
fuente junto con cinco traducciones – seis idiomas de interfaz en total (`en`, `de`, `fr`, `es`, `pl`, `ru`) más
detección automática mediante `auto`/`system` (`systemLanguage()` evalúa `navigator.languages` / `navigator.language` y
recurre a `en` como respaldo).

- **Catálogos reactivos:** `translatable()` devuelve un Proxy ES sobre el catálogo inglés que lee el signal `language`
  en cada acceso – los cambios de idioma se aplican sin recargar; `phrasebook()` cubre listas planas de etiquetas.
  `locale` (`localeFor()`) y `plural()` usan `Intl` conservando la región del sistema cuando es compatible.
  `catalogs.spec.ts` e `i18n.spec.ts` comprueban la integridad y los marcadores de todos los catálogos.
- **Aplicación de escritorio:** `SettingsStore` aplica `settings.language` (`auto`, `system`, `en`, `de`, `fr`, `es`,
  `pl`, `ru`, por defecto `auto`; saneado en `src-tauri/src/settings.rs`) mediante `setLanguage()` – actualiza el
  signal y `<html lang>`.
- **Modo incrustado:** `<ed-editor>` / `<editlicious-editor>` acepta `ui-language` / `uiLanguage` (`auto`, `system`,
  `en`, `de`, `fr`, `es`, `pl`, `ru`, por defecto `auto`) y llama a `useLanguage()` en lugar de `setLanguage()`, de modo
  que `<html lang>` de la página anfitriona queda intacto (compartido por todos los editores incrustados de una misma
  página).
