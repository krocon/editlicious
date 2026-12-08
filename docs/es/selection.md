[English](../selection.md) · [Deutsch](../de/selection.md) · [Français](../fr/selection.md) · **Español** · [Polski](../pl/selection.md) · [Русский](../ru/selection.md)

# Ampliar selecciones con doble clic

Haz doble clic en una palabra para seleccionarla. **Vuelve a hacer doble clic dentro de la selección** y crecerá un
paso; sigue haciéndolo y crecerá hasta la línea y luego hasta el párrafo – un doble clic más vuelve a empezar por la
palabra (prompt 018a). Un clic en otro sitio, mover el cursor, escribir o cualquier edición inicia una nueva secuencia.
Un triple clic sigue seleccionando la línea.

## La regla

Los separadores tienen pesos:

| Límite | Peso |
|---|---:|
| sin separador (letras, dígitos, letras con diéresis o tilde, marcas combinantes, emojis) | 0 |
| `_` | 1 |
| `-` | 2 |
| `.` | 3 |
| `/` `\` `:` `@` `?` `#` `&` `=` (rutas, URL, claves) | 3.5 |
| otra puntuación `, ; + * …` | 3.8 |
| espacio | 4 |
| tabulación | 5 |

Cada paso cruza el límite **más ligero** junto a la selección y toma el fragmento que hay detrás: todo hasta el
siguiente límite que sea al menos igual de pesado. Con igual peso a izquierda y derecha: primero el fragmento más
pequeño y, en caso de empate, el de la izquierda. Los pares de paréntesis, corchetes y comillas que rodean la selección
son pasos propios (primero el contenido y después con los delimitadores); un grupo entre paréntesis o corchetes junto a
la selección se toma completo. De todos los candidatos, el siguiente es el más pequeño que sea mayor que la selección,
así que una selección nunca encoge ni da saltos.

| Doble clic en | Pasos |
|---|---|
| `user_pro`**`file`**`_name` | `profile` → `user_profile` → `user_profile_name` |
| `com.example.ser`**`vice`** | `service` → `example.service` → `com.example.service` |
| `src/components/`**`user`**`-profile.ts` | `user` → `user-profile` → `user-profile.ts` → `components/user-profile.ts` → `src/components/user-profile.ts` |
| `call(`**`user`**`.name)` | `user` → `user.name` → `(user.name)` → `call(user.name)` |
| `[`**`link`**` text](http://x.y)` | `link` → `link text` → `[link text]` → `[link text](http://x.y)` |

… después la línea completa, el párrafo (líneas entre líneas en blanco) y la palabra de nuevo.

## Otros pesos

En `settings.json` (junto al resto de ajustes de la aplicación): un carácter o `space`, `tab`, `punctuation`, valores
de 0.1 a 9:

```json
{ "expandWeights": { "_": 3.5, ".": 1 } }
```
