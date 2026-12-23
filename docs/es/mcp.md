[English](../mcp.md) · [Deutsch](../de/mcp.md) · [Français](../fr/mcp.md) · **Español** · [Polski](../pl/mcp.md) · [Русский](../ru/mcp.md)

# Control por IA (MCP)

editlicious puede controlarse desde un asistente de IA como Claude Code mediante el
[Model Context Protocol](https://modelcontextprotocol.io) (prompt 016). La IA utiliza los mismos comandos del motor que
el teclado: abre archivos, lee fragmentos, escribe (también como una persona, para vídeos de pantalla), ejecuta
acciones y graba.

## Activarlo

1. Ajustes → **Control por IA** → *Permitir que una IA controle el editor (MCP)*. Está desactivado por defecto.
2. Copia en una terminal la línea que se muestra ahí, p. ej.:

   ```bash
   claude mcp add editlicious -- "/Applications/editlicious.app/Contents/MacOS/editlicious-mcp"
   ```

La barra de estado muestra **IA** mientras haya un asistente conectado (haz clic en ella para desconectarlo o ejecuta
*Desconectar la IA*). Mientras la IA escribe, la barra de estado muestra **La IA escribe ▶ 37 %** y Escape la detiene.
Todo lo que la IA cambie en una llamada es un único paso de deshacer.

## Seguridad

- `editlicious-mcp` es un pequeño programa situado junto a la aplicación. Habla MCP por stdio y reenvía las llamadas a
  la aplicación en ejecución a través de **127.0.0.1** con una clave aleatoria que cambia en cada inicio; el puerto y la
  clave se guardan en `mcp.json`, dentro de la carpeta de configuración, legible solo por tu usuario.
- Con la opción desactivada no existe ni puerto ni archivo.
- Sin shell ni acceso a archivos más allá de lo que hace el propio editor: `open_document` abre igual que el diálogo de
  apertura, `save_document` guarda documentos abiertos (o en una ruta explícita) y los scripts no pueden leer archivos.
- La lectura está acotada: `read_range` devuelve como máximo 200 000 caracteres y `find` como máximo 1 000
  coincidencias; un archivo de 1 GB nunca cruza el puente entero. El contenido de los documentos nunca se registra en
  logs.

## Herramientas

Las líneas y columnas empiezan en 1; sin `id`, la herramienta actúa sobre el documento activo. Los archivos de la última sesión cuya pestaña aún no se ha mirado no están cargados: `list_documents` los nombra con
`"loaded": false` y sin `id`; `open_document(path)` carga uno.

| Herramienta | |
|---|---|
| `list_documents`, `open_document(path, encoding?, as_text?)`, `new_document`, `activate_document(id)`, `save_document(id, path?)` | documentos y pestañas – lo que no parece texto se rechaza (`binary_file`), salvo con `as_text` o una `encoding` |
| `get_state(id)` | revisión, líneas, codificación, fin de línea, sin guardar, `follows` (el documento sigue el final de su archivo y es de solo lectura hasta desactivar «Seguir el final del archivo»: `run_action(id, "view.follow")`), selecciones |
| `read_range(id, from_line, to_line?, max_chars?)`, `find(id, pattern, regex?, case?, word?, max_hits?)` | lectura acotada |
| `extract_lines(id, pattern, regex?, case?, word?, invert?)` | las líneas con una coincidencia (`invert`: sin ella) como documento nuevo sin nombre en su propia pestaña; el origen queda como está; `lines: 0` = ninguna línea, ningún documento |
| `goto(id, line, column?)`, `select(id, from, to)` | cursor y selección |
| `type_text(id, text, tempo?, cpm?, seed?, typos?, ms?, expected_revision?)` | escritura: `tempo: human` escribe como una persona y espera hasta terminar |
| `replace_selection(id, text, expected_revision?)`, `run_command(id, command)` | edición; `command` = cualquier comando del motor, p. ej. `{"type":"sortLines","options":{"unique":true}}` |
| `list_actions`, `run_action(id, action)` | las acciones de la paleta de comandos |
| `play_script(id, script, tempo?)` | un script de escritura ([`scripts.md`](scripts.md)) |
| `start_recording(id)`, `stop_recording(id, path?)` | grabaciones |

`expected_revision` (obtenido con `get_state`) protege frente a sobrescribir cambios que hayas hecho mientras tanto: la
llamada falla con `revision_conflict` y devuelve el estado actual.
