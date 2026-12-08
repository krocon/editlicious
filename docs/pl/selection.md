[English](../selection.md) · [Deutsch](../de/selection.md) · [Français](../fr/selection.md) · [Español](../es/selection.md) · **Polski** · [Русский](../ru/selection.md)

# Rozszerzanie zaznaczenia podwójnym kliknięciem

Kliknij dwukrotnie słowo, aby je zaznaczyć. **Kliknij ponownie dwukrotnie wewnątrz zaznaczenia**, a rozszerzy się ono o
jeden krok; kontynuuj, a obejmie cały wiersz, a potem akapit – kolejne podwójne kliknięcie wraca do samego słowa
(prompt 018a). Kliknięcie w innym miejscu, przesunięcie kursora, pisanie lub dowolna edycja rozpoczyna nową sekwencję.
Potrójne kliknięcie nadal zaznacza wiersz.

## Zasada

Separatory mają swoje wagi:

| Granica | Waga |
|---|---:|
| brak separatora (litery, cyfry, znaki diakrytyczne, znaki łączące, emoji) | 0 |
| `_` | 1 |
| `-` | 2 |
| `.` | 3 |
| `/` `\` `:` `@` `?` `#` `&` `=` (ścieżki, adresy URL, klucze) | 3.5 |
| inne znaki interpunkcyjne `, ; + * …` | 3.8 |
| spacja | 4 |
| tabulator | 5 |

Każdy krok przekracza **najlżejszą** granicę przylegającą do zaznaczenia i dołącza fragment za nią – wszystko aż do
kolejnej granicy o co najmniej takiej samej wadze. Przy równych wagach po lewej i prawej stronie najpierw wybierany
jest krótszy fragment, a przy równej długości – lewy. Pary nawiasów i cudzysłowów otaczające zaznaczenie tworzą osobne
kroki (najpierw zawartość, potem wraz z ogranicznikami); grupa w nawiasach obok zaznaczenia jest obejmowana w całości.
Spośród wszystkich kandydatów jako kolejny wybierany jest najmniejszy większy od obecnego zaznaczenia, dzięki czemu
zaznaczenie nigdy się nie kurczy ani nie przeskakuje.

| Podwójne kliknięcie na | Kroki |
|---|---|
| `user_pro`**`file`**`_name` | `profile` → `user_profile` → `user_profile_name` |
| `com.example.ser`**`vice`** | `service` → `example.service` → `com.example.service` |
| `src/components/`**`user`**`-profile.ts` | `user` → `user-profile` → `user-profile.ts` → `components/user-profile.ts` → `src/components/user-profile.ts` |
| `call(`**`user`**`.name)` | `user` → `user.name` → `(user.name)` → `call(user.name)` |
| `[`**`link`**` text](http://x.y)` | `link` → `link text` → `[link text]` → `[link text](http://x.y)` |

… następnie cały wiersz, akapit (wiersze między pustymi wierszami) i ponownie samo słowo.

## Inne wagi

W pliku `settings.json` (obok pozostałych ustawień aplikacji) – znak albo `space`, `tab`, `punctuation`, wartości
0.1–9:

```json
{ "expandWeights": { "_": 3.5, ".": 1 } }
```
