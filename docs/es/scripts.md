[English](../scripts.md) · [Deutsch](../de/scripts.md) · [Français](../fr/scripts.md) · **Español** · [Polski](../pl/scripts.md) · [Русский](../ru/scripts.md)

# Grabaciones y scripts de escritura

editlicious puede grabar lo que haces en un documento y reproducirlo después: a la velocidad original, más rápido, más
despacio o como si escribiera una persona (prompt 015). Úsalo para macros, demostraciones reproducibles y vídeos de
pantalla que se ven igual en cualquier idioma.

| Acción | Atajo | |
|---|---|---|
| Iniciar/detener grabación | <kbd>Ctrl/⌘ ⇧ R</kbd> | la barra de estado muestra **● REC** |
| Volver a reproducir la última grabación | <kbd>Ctrl/⌘ Alt R</kbd> | al instante, como un único paso de deshacer (una macro) |
| Reproducir una grabación o un script… | paleta / menú *Editar → Grabación* | elegir archivo y tempo |
| Pausar/reanudar, detener | paleta / menú, <kbd>Esc</kbd> detiene | la barra de estado muestra **▶ 37 %** |
| Guardar la última grabación (como script)… | paleta / menú | `*.edrec.jsonl` / `*.edscript` |

Una reproducción equivale a **un único paso de deshacer**: <kbd>Ctrl/⌘ Z</kbd> la revierte por completo. Mientras está
en marcha, el documento solo se desplaza; lo que escribas espera su turno. La reproducción nunca toca el portapapeles del
sistema.

## Grabaciones (`*.edrec.jsonl`)

La primera línea describe el documento sobre el que empezó la grabación (nombre, líneas, hash) y la selección; cada
línea siguiente es un comando del motor con su marca de tiempo en milisegundos. Los clics y los saltos de página se
guardan como la selección que produjeron, de modo que una grabación se reproduce igual en cualquier tamaño de ventana.
Si se reproduce sobre otro texto, editlicious pregunta primero.

## Scripts (`*.edscript`)

Un comando por línea; `#` inicia un comentario. Las líneas y columnas empiezan en 1.

```text
# un vídeo de 60 segundos; alemán e inglés comparten la misma coreografía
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

| Comando | Significado |
|---|---|
| `tempo original` / `instant` / `factor 2` / `even 60` / `human cpm=330 seed=1 typos=0` | rapidez con la que se escribe lo siguiente (`seed` = el mismo ritmo cada vez, `typos` = probabilidad de errata corregida por letra) |
| `type "text"` | escribir carácter a carácter (`\n`, `\t`, `\"`, `\\`, `\u{1F642}`); la sangría tras un salto de línea entra de una vez |
| `type <<END` … `END` | escribir un bloque de líneas |
| `type @file` | escribir el contenido de un archivo (relativo al script) |
| `pause 800` | esperar (ms) |
| `keys "Ctrl+D"` | mostrar brevemente teclas o una nota en un vídeo exportado (no ocurre nada en el editor) |
| `goto 12:5`, `select 12:5 12:9` | situar el cursor, seleccionar |
| `move wordRight [select] [n]` | `left right up down wordLeft wordRight lineStart lineEnd pageUp pageDown docStart docEnd` |
| `newline`, `backspace 3`, `delete`, `undo`, `redo`, `indent`, `outdent`, `selectAll`, `copy`, `cut`, `paste`, `duplicateLines`, `deleteLines`, `joinLines`, `toggleComment`, `toggleMarker`, `clearMarkers`, `addNextOccurrence`, `singleCursor` | comandos del editor, opcionalmente repetidos |
| `find "text" [regex] [case] [word] [back]` | buscar y seleccionar la siguiente coincidencia |
| `do {json}` | cualquier comando del motor, p. ej. `do {"type":"sortLines","options":{"unique":true}}` |

## Vídeos

*Exportar como vídeo…* (menú *Editar → Grabación*) o la línea de comandos renderiza una grabación o un script **sin
captura de pantalla**: cada fotograma se dibuja desde el motor sobre un reloj virtual, nítido a cualquier tamaño, con
exactamente el mismo ritmo cada vez y con cualquier combinación de colores de la aplicación. Los vídeos requieren
[ffmpeg](https://ffmpeg.org) (indica su ruta en los ajustes si no está en el `PATH`); sin él, indicar una carpeta
como salida genera fotogramas PNG numerados.

```bash
editlicious render demo.edscript -o demo.mp4 --size 1080x1920 --theme night --chrome mac
editlicious render demo.edscript -o frames/ --hold 0.5,1 --tempo human --seed 7
editlicious render demo.edscript -o demo.de.mp4 --fallback-font /usr/share/fonts/NotoSansCJK.ttc
```

`editlicious render --help` muestra todas las opciones (tamaño, fps, tema, fuente y fuentes de respaldo, aspecto de la
ventana, relleno, números de línea, parpadeo del cursor, imagen fija al inicio/final, texto inicial, lenguaje, tempo,
`--best`, `--ffmpeg`). La fuente integrada es JetBrains Mono; los caracteres que no incluye (CJK, emojis) necesitan
`--fallback-font`, o aparecerán como recuadros – nunca con una fuente aleatoria del sistema. `.mp4` = H.264
(`-preset veryfast`, `--best` = más lento y mejor), `.mov` = ProRes, `.webm` = VP9.

«Guardar la última grabación como guion» convierte una grabación en un script así: un buen punto de partida para
editarlo a mano.

## Scripts en una página web (vídeos hechos desde HTML)

La compilación WebAssembly del motor (`site/demo/pkg`) puede reproducir scripts sobre un reloj virtual dentro de una
página web: ideal para vídeos renderizados fotograma a fotograma desde HTML (p. ej. HyperFrames), donde el editor
aparece junto a otros contenidos animados:

```js
import init, { Player, scriptDuration } from './pkg/ed_wasm.js';
await init();
const p = new Player('.card-title {\n}\n', 'CSS');
p.setup(JSON.stringify({ type: 'resize', lines: 14, cols: 40 })); // se mantiene tras cada salto hacia atrás
const typing = 'tempo human cpm=300 seed=3\ngoto 2:1\ntype "  white-space: nowrap;\\n"';
p.add(typing, 12_000 - scriptDuration(typing));                   // termina exactamente a los 12 s
const frame = JSON.parse(p.seek(11_500));                         // la misma imagen en cada seek
```

`seek(ms)` reproduce los pasos hasta ese instante (reiniciando desde el texto inicial si retrocede), por lo que los
fotogramas pueden pedirse en cualquier orden. `add` nunca deja que un script empiece antes de que termine el anterior.
`events()` enumera los pasos con su instante y tipo (`char`, `space`, `enter`, `delete`, `move`, `keys`) – útil para
sonidos de teclado; `finalText()` devuelve el texto tras todos los scripts. `type @file` no está disponible en la
página.
