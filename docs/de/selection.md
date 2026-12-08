[English](../selection.md) · **Deutsch** · [Français](../fr/selection.md) · [Español](../es/selection.md) · [Polski](../pl/selection.md) · [Русский](../ru/selection.md)

# Wachsende Auswahl per Doppelklick

Ein Doppelklick auf ein Wort wählt es aus. **Klicke erneut doppelt innerhalb der Auswahl**, und sie wächst um einen
Schritt; mach weiter, und sie wächst bis zur Zeile und dann zum Absatz – ein weiterer Doppelklick beginnt wieder beim
Wort (Prompt 018a). Ein Klick woandershin, eine Cursorbewegung, Tippen oder jede Bearbeitung startet eine neue Folge.
Ein Dreifachklick wählt weiterhin die Zeile aus.

## Die Regel

Trennzeichen haben Gewichte:

| Grenze | Gewicht |
|---|---:|
| kein Trenner (Buchstaben, Ziffern, Umlaute, kombinierende Zeichen, Emojis) | 0 |
| `_` | 1 |
| `-` | 2 |
| `.` | 3 |
| `/` `\` `:` `@` `?` `#` `&` `=` (Pfade, URLs, Schlüssel) | 3.5 |
| sonstige Satzzeichen `, ; + * …` | 3.8 |
| Leerzeichen | 4 |
| Tabulator | 5 |

Jeder Schritt überschreitet die **leichteste** Grenze neben der Auswahl und nimmt das Stück dahinter mit – alles bis
zur nächsten Grenze, die mindestens genauso schwer ist. Bei gleichem Gewicht links und rechts: zuerst das kleinere
Stück, sonst das linke. Klammer- und Anführungszeichenpaare um die Auswahl sind eigene Schritte (zuerst der Inhalt,
dann mit den Begrenzern); eine Klammergruppe neben der Auswahl wird als Ganzes aufgenommen. Von allen Kandidaten kommt
der kleinste, der größer als die Auswahl ist, als Nächstes – so schrumpft oder springt eine Auswahl nie.

| Doppelklick auf | Schritte |
|---|---|
| `user_pro`**`file`**`_name` | `profile` → `user_profile` → `user_profile_name` |
| `com.example.ser`**`vice`** | `service` → `example.service` → `com.example.service` |
| `src/components/`**`user`**`-profile.ts` | `user` → `user-profile` → `user-profile.ts` → `components/user-profile.ts` → `src/components/user-profile.ts` |
| `call(`**`user`**`.name)` | `user` → `user.name` → `(user.name)` → `call(user.name)` |
| `[`**`link`**` text](http://x.y)` | `link` → `link text` → `[link text]` → `[link text](http://x.y)` |

… danach die ganze Zeile, der Absatz (Zeilen zwischen Leerzeilen) und wieder das Wort.

## Andere Gewichte

In `settings.json` (neben den übrigen Einstellungen der App) – ein Zeichen oder `space`, `tab`, `punctuation`, Werte
0.1–9:

```json
{ "expandWeights": { "_": 3.5, ".": 1 } }
```
