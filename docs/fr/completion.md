[English](../completion.md) · [Deutsch](../de/completion.md) · **Français** · [Español](../es/completion.md) · [Polski](../pl/completion.md) · [Русский](../ru/completion.md)

# Complétion de mots

**Ctrl+Espace** (sur Mac aussi **⌥Esc**) complète le mot situé à gauche du curseur (prompt 023) :

1. Une expression arithmétique au niveau du curseur est prioritaire (`255/8=` → `31.875`, prompt 020).
2. Sinon, la liste propose d'abord les mots du document – les lignes les plus proches en premier – puis les mots
   typiques du langage : mots-clés, types intégrés et noms courants des bibliothèques.
3. S'il n'y a qu'un seul candidat, il est inséré aussitôt ; avec une liste, continuez à taper pour la filtrer,
   **Entrée**/**Tab** valide l'entrée, **Échap** la ferme. Accepter un mot compte pour une seule étape d'annulation.

Paramètres → *Autocomplétion* : « Suggérer des mots pendant la saisie » ouvre la liste automatiquement à partir de deux
lettres (désactivé par défaut), « Inclure les mots-clés du langage » active ou désactive les listes intégrées ainsi que
les vôtres.

## Listes intégrées

| Type de fichier | Liste |
|---|---|
| Java | Java + Spring Boot (annotations après `@`, `ResponseEntity`, `JpaRepository` …) |
| Kotlin (`.kt`, `.kts`) | Kotlin + Spring Boot |
| TypeScript (`.ts`, `.tsx`, `.mts`, `.cts`) | JavaScript/TypeScript + Angular (décorateurs, signaux, cycle de vie, routeur, formulaires, RxJS) |
| JavaScript | JavaScript/TypeScript |
| Python, SQL, Rust, C, C++, C#, Go, PHP, Ruby, Shell, CSS, HTML | une liste chacun |

SQL ne tient pas compte de la casse : `sel` devient `select`, `SEL` devient `SELECT` – sauf si le fichier contient déjà
ce mot, auquel cas son orthographe l'emporte. En CSS, `-` fait partie du mot (`background-co` → `background-color`).

La liste suit le langage de coloration syntaxique ; choisissez un autre langage dans la barre d'état et les mots
changent avec lui. Les gros fichiers ne coûtent pas plus cher que les petits : seules les lignes autour du curseur sont
lues.

## Vos propres listes

Placez des fichiers texte dans le dossier `words` du dossier de configuration – un mot par ligne :

| Système | Dossier |
|---|---|
| macOS | `~/Library/Application Support/io.github.krocon.editlicious/words/` |
| Windows | `%APPDATA%\io.github.krocon.editlicious\words\` |
| Linux | `~/.config/io.github.krocon.editlicious/words/` |

Le nom du fichier indique où les mots s'appliquent : `java.txt`, `kotlin.txt`, `typescript.txt`, `javascript.txt`,
`python.txt`, `sql.txt`, `rust.txt`, `c.txt`, `cpp.txt`, `csharp.txt`, `go.txt`, `php.txt`, `ruby.txt`, `shell.txt`,
`css.txt`, `html.txt` – tout autre langage par son nom en minuscules sans espaces (`markdown.txt`, `groovy.txt`,
`yaml.txt`), le texte brut dans `text.txt` et `all.txt` pour tous les fichiers.

```text
# les lignes commençant par # sont des commentaires
# case-insensitive      ← la casse suit ce que vous tapez (comme en SQL)
# word-chars: -         ← caractères faisant partie des mots en plus des lettres, chiffres et _
myProjectService
CustomerRepository
```

Vos mots apparaissent après ceux intégrés ; au maximum 5 000 mots par fichier, 64 fichiers de 256 Ko chacun au plus.
Les listes sont relues à chaque ouverture de fichier.

## Éditeur intégré : suggestions de la page

Dans `<editlicious-editor>`, une page peut fournir ses propres suggestions (`completionProvider`) et extraits
(`snippets`, `insertSnippet()`) ; ils s'affichent dans la même liste. Consultez le README du paquet npm
`editlicious-editor` (« Suggestions from your page », « Snippets ») ainsi que les documents de conception 028 et 030.
