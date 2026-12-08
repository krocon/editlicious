[English](../selection.md) · [Deutsch](../de/selection.md) · **Français** · [Español](../es/selection.md) · [Polski](../pl/selection.md) · [Русский](../ru/selection.md)

# Agrandir la sélection par double-clic

Double-cliquez sur un mot pour le sélectionner. **Double-cliquez à nouveau à l'intérieur de la sélection** et elle
s'agrandit d'une étape ; continuez et elle s'étend à la ligne, puis au paragraphe – un double-clic supplémentaire
repart du mot (prompt 018a). Un clic ailleurs, un déplacement du curseur, une saisie ou toute modification démarre une
nouvelle séquence. Un triple-clic continue de sélectionner la ligne.

## La règle

Les séparateurs ont un poids :

| Frontière | Poids |
|---|---:|
| aucun séparateur (lettres, chiffres, caractères accentués, marques combinantes, émojis) | 0 |
| `_` | 1 |
| `-` | 2 |
| `.` | 3 |
| `/` `\` `:` `@` `?` `#` `&` `=` (chemins, URL, clés) | 3.5 |
| autre ponctuation `, ; + * …` | 3.8 |
| espace | 4 |
| tabulation | 5 |

Chaque étape franchit la frontière la **plus légère** à côté de la sélection et englobe le morceau qui suit – tout ce
qui précède la prochaine frontière au moins aussi lourde. À poids égal à gauche et à droite : le morceau le plus court
d'abord, puis celui de gauche. Les paires de parenthèses, crochets et guillemets autour de la sélection constituent des
étapes propres (d'abord le contenu, puis avec les délimiteurs) ; un groupe entre parenthèses ou crochets à côté de la
sélection est pris en entier. Parmi tous les candidats, le plus petit qui reste plus grand que la sélection passe en
premier, de sorte que la sélection ne rétrécit ni ne saute jamais.

| Double-clic sur | Étapes |
|---|---|
| `user_pro`**`file`**`_name` | `profile` → `user_profile` → `user_profile_name` |
| `com.example.ser`**`vice`** | `service` → `example.service` → `com.example.service` |
| `src/components/`**`user`**`-profile.ts` | `user` → `user-profile` → `user-profile.ts` → `components/user-profile.ts` → `src/components/user-profile.ts` |
| `call(`**`user`**`.name)` | `user` → `user.name` → `(user.name)` → `call(user.name)` |
| `[`**`link`**` text](http://x.y)` | `link` → `link text` → `[link text]` → `[link text](http://x.y)` |

… puis toute la ligne, le paragraphe (les lignes entre lignes vides) et de nouveau le mot.

## Autres poids

Dans `settings.json` (à côté des autres paramètres de l'application) – un caractère ou `space`, `tab`, `punctuation`,
valeurs de 0.1 à 9 :

```json
{ "expandWeights": { "_": 3.5, ".": 1 } }
```
