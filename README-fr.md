[English](README.md) · [Deutsch](README-de.md) · **Français** · [Español](README-es.md) · [Polski](README-pl.md) · [Русский](README-ru.md)

<p align="center"><img src="public/icon.svg" width="128" alt=""></p>

<h1 align="center">editlicious</h1>

<p align="center"><b>Un éditeur de texte calme, pensé pour le clavier et les fichiers immenses.</b><br>
Des millions de lignes. Des lignes de millions de caractères. Presque aucune interface superflue.</p>

---

editlicious est la renaissance d'un éditeur Java/Swing de 2012 sous forme d'application de bureau moderne pour
**macOS, Windows et Linux**, construite avec [Tauri 2](https://tauri.app), Angular 22 (zoneless, signaux) et Rust –
et, avec le même moteur, un **composant Web** pour vos propres pages
([npm : `editlicious-editor`](https://www.npmjs.com/package/editlicious-editor)).

**[Télécharger](https://github.com/krocon/editlicious/releases/latest)** ·
[Page produit](https://krocon.de/products/editlicious/) ·
[Démo en direct](https://krocon.de/products/editlicious/demo/)

- **Conçu pour les très gros fichiers** – le texte vit dans une *rope* côté backend Rust ; la fenêtre ne dessine
  toujours que la zone visible, verticalement *et* horizontalement.
- **Sans distraction** – menu, onglets et barre d'état s'effacent ; tout reste accessible au clavier et via la palette
  de commandes.
- **Vos encodages, vos fins de ligne** – détectés au chargement, préservés à l'enregistrement ; la sauvegarde est
  atomique.
- **Journaux encore en cours d’écriture** – la nouvelle fin d’un fichier arrive sans relire le fichier ; « Suivre la
  fin du fichier » affiche les nouvelles lignes dès leur arrivée ; les lignes avec un résultat vont dans un nouveau
  document.
- **Rechercher et remplacer** avec expressions régulières, repère pour chaque occurrence le long de la barre de
  défilement, aller à la ligne.
- **Curseurs multiples et sélection en colonne**, tri des lignes, changement de casse, déplacer, dupliquer et joindre
  des lignes, basculer les commentaires de ligne.
- **Mettre en forme et compacter JSON et XML** – une ligne de 100 Mo devient des lignes lisibles
  (<kbd>Alt</kbd>+<kbd>Maj</kbd>+<kbd>F</kbd>), puis de nouveau une seule ; seuls les blancs changent, une annulation rétablit la ligne.
- **Coloration syntaxique** pour plus de 70 langages et **treize thèmes de couleurs** du clair au sombre.
- **Sélections qui s'étendent** à chaque double-clic – mot, partie `snake_case`, segment de chemin, parenthèses,
  ligne, paragraphe ([`docs/fr/selection.md`](docs/fr/selection.md)).
- **Complétion de mots** (Ctrl+Espace) à partir des mots autour du curseur et des mots usuels du langage – Java avec
  Spring Boot, Kotlin, TypeScript avec Angular, Python, SQL et plus encore, ainsi que vos propres listes
  ([`docs/fr/completion.md`](docs/fr/completion.md)).
- **Dix marqueurs de mots** qui permettent de sauter d'une occurrence à l'autre (F7), de compter et sont conservés dans
  « Copier en HTML » – couleurs pleines adaptées aux e-mails.
- **Valeurs de couleur en pastilles** dans la marge (`#hex`, `rgb()`, `hsl()`, `0xAARRGGBB`, `"ffRRGGBB"`),
  convertibles en une action.
- **Calcul à la volée** – `255/8=` affiche et insère `31,875`.
- **Enregistrer et rejouer** – macros et scripts de frappe au rythme humain, rendus directement en vidéo à n'importe
  quelle taille (`editlicious render`, [`docs/fr/scripts.md`](docs/fr/scripts.md)).
- **Contrôle par IA (MCP)** – optionnel (opt-in) : Claude Code et d'autres assistants peuvent ouvrir, lire, taper et
  enregistrer ([`docs/fr/mcp.md`](docs/fr/mcp.md)).
- **Six langues d'interface** – anglais, allemand, français, espagnol, polonais et russe
  (`en`, `de`, `fr`, `es`, `pl`, `ru`), avec détection automatique du système ou du navigateur (`auto`/`system`).

> Version actuelle et ses notes de version : [Releases](https://github.com/krocon/editlicious/releases/latest). Comment le projet
> a été construit, prompt par prompt : [`prompts/README.md`](prompts/README.md).

![editlicious affichant un fichier Rust, la barre de recherche et les repères dans la barre de défilement](site/img/main.png)

## Téléchargement

Les paquets se trouvent sur la [page des releases](https://github.com/krocon/editlicious/releases/latest), avec
`SHA256SUMS.txt` :

| OS | Paquet | Remarque |
|---|---|---|
| macOS 12+ | `.dmg` (Apple Silicon et Intel) | signé avec un Apple Developer ID et notarisé par Apple |
| Windows 10/11 | installateur `.exe`, `.msi` | pas encore signé : SmartScreen → Informations complémentaires → Exécuter quand même |
| Linux | `.deb`, `.rpm`, `.AppImage` | |

Aucune télémétrie, aucun compte, aucune vérification de mise à jour. La seule chose qu’editlicious écrit de lui-même :
toutes les quelques secondes, les modifications non enregistrées des documents ouverts vont dans un dossier `recovery`
du dossier de données de l’application (lisible par vous seul, jamais à côté de vos fichiers), afin qu’un plantage
coûte des secondes et non votre travail. Enregistrer, fermer et quitter les suppriment ; *Réglages → Conserver les
modifications non enregistrées en cas de plantage* le désactive.

## Site web et démo en direct

`site/` contient la page produit (un seul fichier HTML statique qui fonctionne sans JavaScript ; un petit script local change la langue) et `site/demo/` une démo en direct
qui exécute le vrai moteur d'édition (`ed-core`) dans le navigateur via WebAssembly. Voir
[`site/README.md`](site/README.md) ; `pnpm site:demo` reconstruit le moteur, `pnpm site:test` vérifie la page.

## Intégrer l'éditeur dans une page web

La même vue d'éditeur et le même moteur (compilé en WebAssembly dans un Web Worker) existent aussi en composant
autonome – depuis npm (`npm install editlicious-editor`) ou directement via un CDN :

```html
<script type="module" src="https://cdn.jsdelivr.net/npm/editlicious-editor/editlicious-editor.js"></script>
<editlicious-editor language="Rust" scheme="one" word-wrap status-bar></editlicious-editor>
```

Attributs / propriétés : `value`, `language` (grammaire, `TypeScript` ou nom de fichier comme `app.ts`), `scheme`
(`auto`, l'un des 13 thèmes ou `none` – uniquement les couleurs de la page, avec `color-scheme`), `readonly`,
`word-wrap`, `line-numbers`, `status-bar`, `tab-width`, `insert-spaces`, `font-size`, `font-family`,
`indent-guides`, `color-swatches`, `overview`, `math-hints`, `word-suggest`, `completion-sources`, `ui-language`
(`auto`/`system`, `en`, `de`, `fr`, `es`, `pl`, `ru`) ;
propriétés uniquement : `completionProvider`, `snippets`. Événements `ed-change` (révision, état modifié, nombre de
lignes et de caractères – jamais le texte), `ed-caret`, `ed-ready`, `ed-marker-click` ; méthodes `getValue()`,
`getSlice()`, `setValue()`, `loadText()`, `focus()`, `runCommand()`, `runAction()`, `find()`, `goTo()`, `playScript()`.

Depuis la version 1.2, une page peut étendre l'éditeur sans que celui-ci connaisse son langage – tout est optionnel :

- **Couleurs :** chaque couleur est une variable CSS documentée sur l'élément (`--ed-*`, `--syn-*`, `--color-*`).
- **Sélections et plages :** `getSelection()`, `getSelections()`, `getRange()`, `replaceRange()`,
  `replaceSelection()`.
- **Suggestions :** `completionProvider` – les entrées de votre page dans la liste de suggestions de l'éditeur.
- **Marqueurs :** `setMarkers(owner, …)`, `clearMarkers()`, `getMarkers()` – soulignements, symboles en marge et
  info-bulles qui suivent le texte.
- **Snippets :** `insertSnippet()` et `snippets` – espaces réservés, touche Tab d'un arrêt à l'autre.

Avec Angular : `<ed-editor [value]="…" language="TypeScript" [readOnly]="true" />`
(`src/app/embed/editlicious-editor.ts`). Compilation via `pnpm build:element` (→ `dist/element/editlicious-editor/`,
le paquet npm `editlicious-editor` – voir [son README](packages/editlicious-editor/README.md) pour la référence
complète) ; `site/embed/` présente trois éditeurs côte à côte.

## Développement

```bash
pnpm install
pnpm tauri dev      # application avec rechargement à chaud (Angular sur le port 1440)
pnpm check          # formatage, lint, tests, build, cargo fmt/clippy/test
```

Prérequis : Node ≥ 22.22.3, pnpm 10, Rust stable ≥ 1.93 et les
[prérequis Tauri](https://tauri.app/start/prerequisites/) de votre système. Décisions d'architecture, contrats IPC et
mesures de performance : [`docs/fr/architecture.md`](docs/fr/architecture.md).

## Publication (Release)

Les paquets pour macOS, Windows et Linux sont construits par le workflow *Release* (tag `v*`) en tant que brouillon –
voir [`docs/fr/release.md`](docs/fr/release.md). Le paquet npm correspond au dossier `dist/element/editlicious-editor/`
après `pnpm build:element`. Licences tierces : [`THIRD-PARTY-NOTICES.txt`](THIRD-PARTY-NOTICES.txt).

## Licence

[MIT](LICENSE) © 2026 Marc Kronberg. Le logotype utilise les contours de *Yellowtail* par Astigmatic (licence Apache 2.0, voir [`THIRD-PARTY-NOTICES.txt`](THIRD-PARTY-NOTICES.txt)).
