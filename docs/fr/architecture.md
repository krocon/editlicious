[English](../architecture.md) · [Deutsch](../de/architecture.md) · **Français** · [Español](../es/architecture.md) · [Polski](../pl/architecture.md) · [Русский](../ru/architecture.md)

# Architecture – editlicious

> Décisions, contrats et dépendances. Les détails de chaque fonctionnalité se trouvent dans les documents de conception sous `prompts/done/`.

## Vue d'ensemble

```
┌──────────── WebView (Angular 22, zoneless) ────────────┐ Commandes ┌──────────── Rust (Tauri 2) ─────────────┐
│ Entrées → commandes (raccourcis, souris→cellules, IME) │ ────────► │ commands.rs (fin, async)                 │
│ dessine les frames : fenêtre lignes/colonnes visible,  │ ◄──────── │ ed-core : session (curseur, sélection,   │
│ curseurs, sélection ; core/*Api = seul pont (call.ts)  │  Frames   │ défilement), document (rope, encodage)   │
└────────────────────────────────────────────────────────┘           └──────────────────────────────────────────┘
```

## Décisions

| N° | Décision | Justification |
|---|---|---|
| A1 | Tauri 2 + Angular 22 (zoneless, signaux, OnPush) + Rust comme comic-commander/files-and-folders | Cahier des charges (000-start), briques communes |
| A2 | Rust porte le moteur d'édition (crate `ed-core`), l'UI se contente d'afficher des frames | Marc 26/10/2026 ; gros fichiers : coût IPC indépendant de la taille du fichier ; source unique de vérité, tout testable en Rust (002 E13) |
| A3 | Vue d'éditeur maison plutôt que CodeMirror/Monaco | Tous deux conservent tout le texte dans le tas JS et ne supportent pas les lignes de millions de caractères (prompt 003) |
| A5 | Angular 22 pour l'UI, moteur natif – WebAssembly uniquement pour la démo web | WASM dans la WebView devrait copier les fichiers à travers le pont, limite de 4 Go, pas de threads ; un framework UI Rust perdrait la réutilisation des projets frères (26/10/2026) |
| A6 | Les enregistrements stockent des commandes moteur (clics en sélections) ; la lecture tourne en Rust sur une chronologie déterministe et envoie les frames via un canal | Indépendant de la fenêtre, reproductible (graine), même chronologie pour MCP (016) et la vidéo (017) ; une lecture = une étape d'annulation (015) |
| A7 | Contrôle par IA via un sidecar MCP dédié (`ed-mcp`, stdio) relié à l'application via 127.0.0.1 + jeton aléatoire ; couche MCP maison au lieu de `rmcp` | Aucune dépendance Tokio/macros, binaire d'environ 800 Ko, uniquement la bibliothèque standard sur les trois systèmes ; l'application reste l'unique source de vérité (016) |
| A8 | Export vidéo sans tête en Rust (`ed-video` : frames moteur + rastériseur maison) au lieu de capturer la WebView | Utilisable en CLI/CI, déterministe (test de empreinte), résolution arbitraire sans fenêtre ; les couleurs viennent de `src/styles.css` (lu à la compilation), la mise en page suit la vue d'éditeur ; encodage via un `ffmpeg` externe (licence/taille), sinon séquence PNG (017) |
| A9 | Calcul au curseur avec parseur maison dans `ed-core` (`math.rs`, `editor/hints.rs`) au lieu de `meval`/`evalexpr`/`fasteval` | Ces crates ne gèrent ni la virgule décimale, ni `0x`/`0b`/`_`, ni la multiplication implicite, `×÷−`, `fac`/Γ et `convert` de l'original, ni les bornes de longueur/profondeur, et ne renvoient pas d'expression nettoyée pour l'info-bulle ; ~600 lignes, compatible WASM, fuzzing sans `proptest` (propre générateur via `playback::Rng`) (020) |
| A10 | Complétion de mots dans `ed-core` (`editor/complete.rs`) avec listes de mots soignées à la main par langage (`core/lexicon/*.txt`, `include_str!`) | Mots pris dans une fenêtre bornée autour du curseur (≤ 20 000 lignes / 400 000 caractères) – coût constant quelle que soit la taille du fichier, ≤ 12 entrées sur l'IPC ; extraire les mots-clés des grammaires syntect échoue sur leurs regex ; aucune nouvelle dépendance, fonctionne aussi dans la démo WASM ; les listes utilisateur sont lues par l'app (`user_words.rs`) et transmises au moteur (023) |
| A11 | Extension (prolonge A5, 31/10/2026) : composant intégrable `<ed-editor>` / `<editlicious-editor>` basé sur la même UI Angular et `ed-wasm` | Une seule base de code UI ; l'app de bureau reste native. Moteur dans un Web Worker (les gros textes ne bloquent jamais la page), Shadow DOM par instance, couleurs générées depuis `src/styles.css` (`host-theme.css`), clavier lié uniquement au propre Shadow Root (025) |
| A4 | Port du serveur de développement 1440 | comic-commander utilise 1430, files-and-folders 1420 – les trois peuvent tourner en parallèle |

## Commandes (IPC)

| Commande | Rôle | Prompt |
|---|---|---|
| `get_app_info` | Nom, version, OS, architecture | 001 |
| `open_document(path, loadId, encoding?, asText?, onEvent)` / `cancel_load(loadId)` | Charger un fichier dans une nouvelle session (flux continu, progression, annulation). UTF-16 sans BOM est reconnu, quelques octets NUL restent du texte (événement `nulBytes`) ; ce qui ne ressemble pas à du texte échoue avec `binary_file`, sauf si `encoding` (sans deviner) ou `asText` demande de l’ouvrir | 002/003/032 |
| `new_document(lineEnding?)` / `close_document(id)` / `document_info(id)` | Gérer les sessions | 002/003 |
| `editor_command(id, cmd) -> Frame` | **Toute** action d'édition (déplacement, frappe, souris, défilement, annulation, presse-papiers) ; réponse = frame à dessiner | 003 |
| `save_document(id, req)` | Enregistrement atomique, Enregistrer sous, avec encodage ; conserve ce qui est attaché au fichier (voir « Ce que l’enregistrement conserve ») | 002/033 |
| `startup_paths` | Fichiers passés en ligne de commande | 003 |
| `reload_document(id, encoding?, onlyIfClean?, asText?, loadId, onEvent)` / `disk_state(id)` | Détecter les modifications externes et recharger – de la façon dont le fichier a été ouvert, avec progression et `cancel_load` comme à l’ouverture | 004/032/038 |
| `refresh_document(id) -> { kind, info }` | Regarder le fichier : `unchanged` (un `stat`), `appended` (il a seulement grandi – sa nouvelle fin est maintenant dans le document, ce n’est pas une modification), `rewritten` (le relire en entier, ou demander), `missing`. L’horloge de « Suivre la fin du fichier » envoie la même réponse comme événement `file-refreshed` | 038 |
| `extract_lines(id, query, invert, loadId, onEvent) -> DocInfo?` | Les lignes avec un résultat (ou sans) dans un nouveau document sans nom ; sur un instantané, progression par le canal, `cancel_load` ; `null` = aucune ligne | 038 |
| `pick_open_files(near)` / `pick_save_path(name, near)` | Boîtes de dialogue fichiers natives (API Rust uniquement) | 004 |
| `open_path_start(near)` / `resolve_open_path(input, near)` / `complete_open_path(input, near)` | « Ouvrir un chemin… » : dossier de départ, validation du chemin saisi (`~`, guillemets, `file://`, relatif), entrées du dossier pour la complétion (`path_input.rs`) | 024 |
| `read_clipboard_text()` / `write_clipboard_text(text)` | Presse-papiers pour les petits champs texte (recherche, « Ouvrir un chemin… »), car le menu natif macOS intercepte ⌘C/⌘X/⌘V avant la WebView ; 1 Mio max | 024 |
| `load_session` / `save_session` | `session.json` | 004 |
| `set_title` / `take_over_close` / `quit_app`, événement `close-requested` | Fenêtre, fermeture avec confirmation | 004 |
| `count_matches(id, query)` | Compter les occurrences sur un instantané (annulable) | 006 |
| `list_languages` | Langages de coloration syntaxique | 008 |
| `overview(id, buckets)` | Occurrences/marqueurs par tranche pour la barre de défilement (instantané, annulable) | 010 |
| `list_encodings` | Encodages de caractères sélectionnables | 010 |
| `toggle_fullscreen` | Plein écran | 005 |
| `set_app_menu(spec)`, événement `menu-action` | Menu natif (macOS) | 005 |
| `load_keymap_overrides` | `keymap.json` | 005 |
| `load_settings` / `save_settings(settings)` | `settings.json` (chargement tolérant, bornage des valeurs, écriture atomique) | 009 |
| `start_recording(id)` / `stop_recording(id)` / `save_recording(id, path, script)` | Enregistrer les commandes, sauver en `*.edrec.jsonl` ou `*.edscript` | 015 |
| `mcp_enable(enabled)` / `mcp_info` / `mcp_set_actions(actions)` / `mcp_set_active(id)` / `mcp_disconnect`, événements `mcp-opened`, `mcp-activate`, `mcp-changed`, `mcp-action`, `mcp-recording`, `mcp-playback`, `mcp-status` | Contrôle par IA : pont actif/inactif, les outils connaissent les actions et le document actif, l'UI exécute ce que demande l'IA | 016 |
| `export_video(id, source, options, onEvent)` / `cancel_export` | Rendre un enregistrement/script en vidéo (ffmpeg) ou séquence PNG, progression par canal, annulable ; identique hors app : `editlicious render …` | 017 |
| `count_marker(id)` | Nombre d'occurrences du mot marqué sous le curseur (instantané, annulable) | 019 |
| `check_playback(id, source)` / `play(id, source, tempo, onEvent)` / `playback_control(id, action)` | Vérifier et lire un enregistrement ou un script (frames/progression par canal, pause, pas à pas, arrêt) ; pendant la lecture, `editor_command` refuse les modifications (`playback_running`) | 015 |

## Dépendances

| Paquet | Rôle | Prompt |
|---|---|---|
| `tauri`, `tauri-plugin-dialog` | Cadre applicatif ; dialogues fichiers natifs uniquement via l'API Rust | 001 |
| `serde`, `serde_json` | DTO, configuration | 001 |
| `tempfile` (dev) | Tests sur le système de fichiers | 001 |
| `ropey` 1.6 (`cr_lines`, `simd`) | Rope pour le texte, O(log n) pour lignes/caractères | 002 |
| `encoding_rs` | Décodage/encodage de tous les encodages de l'Encoding Standard | 002 |
| `chardetng` | Détection d'encodage pour fichiers non-UTF-8 (successeur d'universalchardet de l'ancienne version) | 002 |
| `memchr` | Comptage rapide des fins de ligne, détection d'octets NUL | 002 |
| `libc` (Unix), `windows-sys` (Windows) – dépendances directes de `ed-core` derrière `cfg(target…)`, déjà présentes dans l’arbre | L’enregistrement transmet ce qui est attaché à un fichier : attributs étendus, ACL et indicateurs macOS (`libc`) ; `ReplaceFileW` et le nombre de noms (`windows-sys`). Aucun nouveau crate ; la version WebAssembly n’utilise ni l’un ni l’autre | 033 |
| `unicode-width`, `unicode-segmentation` | Cellules par caractère (larges/combinants), frontières de graphèmes pour le déplacement du curseur | 003 |
| `regex` | Rechercher/remplacer en temps linéaire | 006 |
| `syntect` (Oniguruma ; `fancy` pour WASM) | Coloration syntaxique avec grammaires Sublime/TextMate | 008 |
| `arboard` (texte seul, Wayland) | Presse-papiers système depuis Rust – les grandes sélections ne transitent pas par l'IPC | 003 |
| `fontdue` 0.9 | Rastérisation de glyphes en Rust pur – déterministe, sans bibliothèque de polices système (export vidéo) | 017 |
| `png` 0.18 | Images PNG unitaires et images de référence de l'export vidéo | 017 |
| JetBrains Mono 2.304 (OFL-1.1, police embarquée) | Police fixe de l'export vidéo (polices de repli uniquement sur demande explicite) | 017 |
| `ed-mcp` (crate interne, uniquement `serde`/`serde_json`) | Sidecar MCP `editlicious-mcp` et messages du pont | 016 |
| `@angular/*`, `@tauri-apps/api`, `rxjs`, `tslib` | Frontend | 001 |
| `playwright` 1.66.1 (dev, Apache-2.0, version figée) | Pilote le composant web dans Chromium, Firefox et WebKit (`scripts/embed-e2e.mjs`) – les règles d’origine d’un worker et une CSP ne se testent pas dans jsdom. La version figée est la clé du cache des navigateurs en CI ; les navigateurs se téléchargent à part | 034 |
| `@angular/elements` (MIT, même version qu'Angular) | Transforme le composant éditeur en Custom Element `<editlicious-editor>` (attributs ↔ entrées, événements) ; uniquement dans le bundle `pnpm build:element`, absent de l'app | 025 |

## Mettre en forme et compacter JSON et XML (039)

`Command::Reformat { minify }` (`edit.format` <kbd>Alt</kbd>+<kbd>Maj</kbd>+<kbd>F</kbd>, `edit.minify`) travaille
sur chaque sélection, ou sur tout le document. `editor/format.rs` contient des fonctions pures sur les morceaux du
rope, octet par octet, sans arbre et sans récursion : une ligne de 100 Mo ou un million de niveaux ne sont qu’une
boucle plus longue. Seuls les blancs entre les jetons sont réécrits – chaînes, nombres, littéraux, commentaires,
texte, CDATA restent octet pour octet (`1.0`, `1e400`, `\u00e9` ne sont jamais lus puis réécrits). JSON est pris
avec indulgence (commentaires, virgules finales, plusieurs valeurs à la suite – JSON Lines reste une valeur par
ligne) ; XML n’est coupé et indenté qu’entre des balises sans texte entre elles, `xml:space="preserve"` et les blancs
qui sont tout le contenu d’un élément restent. Le premier caractère décide de ce qu’est le texte (`<` XML, `{`/`[`
JSON), puis le langage. Une chaîne, un commentaire, un crochet ou une balise non fermés ne changent rien et sont
nommés : avis `invalid_json:ligne:colonne` / `invalid_xml:ligne:colonne`. Indentation et fin de ligne sont celles du
document ; au-delà de 64 niveaux, l’indentation est celle du niveau 64. Une étape d’annulation par le chemin
d’édition normal. Limite de 512 Mo pour le texte et pour le résultat (`format_too_large`).
Mesuré (`measure_039`, build release) : une ligne de JSON, 100 Mo → 12,8 M de lignes / 272 Mo en 0,7 s, annulation
0,1 s, compactage 1,0 s ; environ 1,1 Go de mémoire tant que l’étape est dans l’historique (l’ancien et le nouveau
texte y sont gardés comme texte).

## Fichiers qui grandissent (038)

Un journal dans lequel on écrit encore. **La nouvelle fin sans relire le fichier :** `Document::refresh_from_disk`
(`document/tail.rs`, commande `refresh_document`) regarde la taille et la date de modification – un `stat` quand rien
ne s’est passé – et ajoute ce qui est nouveau quand c’est sûr : le document est inchangé, le fichier est plus long,
l’encodage peut commencer à une limite de caractère (UTF-8, UTF-16, les encodages sur un octet, Shift_JIS, EUC-JP,
EUC-KR, GBK, gb18030, Big5), le texte se réécrit avec les mêmes octets, et les 4096 premiers caractères ainsi que les
4096 avant l’ancienne fin sont toujours dans le fichier. Un caractère qui n’est qu’à moitié là en fin de fichier
attend le prochain regard (pas de caractères de remplacement issus d’un fichier en cours d’écriture) ; CR à
l’ancienne fin plus LF au nouveau début comptent pour un CRLF. Ce n’est pas une modification : pas d’étape
d’annulation, pas « modifié », rien pour le journal de récupération. Tout le reste est `rewritten` – le fichier est
relu en entier (`reload_document`, désormais avec progression et annulation), ou la question est posée quand le
document est modifié. Le focus de la fenêtre utilise cela à la place de `disk_state`.

**Suivre la fin du fichier** (`view.follow`) : le moteur garde l’état (`SetFollow`, `Frame.follow` ; la session est en
lecture seule, la vue et le curseur restent à la fin tant qu’ils y sont – remonter arrête la vue), l’horloge tourne
en Rust (`follow.rs` : une fois par seconde un regard sur chaque session qui suit, événement `file-refreshed` pour
l’interface) – pas comme minuterie de la WebView, que le système ralentit à un battement toutes les nombreuses
secondes dès que la fenêtre est recouverte. Un fichier tourné est relu en
entier et suivi de nouveau ; un fichier disparu est signalé une fois puis recherché. Pas dans `session.json`.

**Lignes dans un nouveau document** (`find.linesWith`, `find.linesWithout` ; MCP `extract_lines`) : sur un
instantané, bloc par bloc comme la recherche, avec progression et annulation ; le résultat est un document sans nom
avec l’encodage, la fin de ligne et le langage de sa source. Le composant web n’a aucune des trois actions.

Mesuré (`measure_038`, build release, 1 Go / 10 M de lignes) : la nouvelle fin après 1 Ko ajouté 0,6 ms avec 9 Ko lus
sur le disque (tout le fichier à nouveau : 0,5 s et deux fois la mémoire un instant) · un regard sur un fichier
inchangé < 0,05 ms · 60 × 1 Mo ajoutés pendant le suivi : au plus 5,8 ms par regard et image · lignes avec résultat
(1 sur 1000) dans un nouveau document 0,1 s, les autres 2,7 s. Dans l’application (build debug, `node
scripts/app-e2e.mjs measure-follow 10`) : un journal qui reçoit 1 Mo par seconde, suivi pendant dix minutes, la fenêtre recouverte par d’autres :
nouvelles lignes dans le document après 0,8 s (médiane), au plus 4,4 s ; mémoire 122 → 850 Mo pour 600 Mo de texte ;
94 % d’un cœur dans le build debug, presque entièrement la coloration syntaxique qui rattrape – le moteur en release
le fait à 127 000 lignes de journal par seconde (environ un dixième de cœur à ce rythme ; non mesuré dans une
application release).

## Restaurer une session sans tout charger (037)

Les onglets de la dernière session sont là immédiatement ; seul le fichier actif est lu, chacun des autres quand son
onglet est activé (clic, fichier suivant/précédent, son numéro, rouvrir le même fichier, l’IA). `DocumentsStore`
connaît deux sortes d’onglets – `LoadedDoc` (une session dans le moteur, `info`) et `PendingDoc` (chemin, nom, position
du curseur) – sous forme d’une union que le compilateur vérifie ; `activeId` désigne toujours un document chargé. Les
noms et « le fichier existe-t-il encore » viennent d’un seul appel (`file_names`, uniquement `stat`). Un onglet jamais
consulté ne coûte rien et retourne dans `session.json` tel qu’il en est sorti. Mesuré avec la version de débogage
(`node scripts/app-e2e.mjs measure-session 300 1000`, trois fichiers, le dernier actif) : 3 × 300 Mo 12,7 s / 1 140 Mo
avant → 4,9 s / 473 Mo ; 3 × 1 Go 78 s / 3 472 Mo → 13,9 s / 1 251 Mo.

## Récupération après un plantage (036)

Les modifications non enregistrées sont écrites toutes les deux secondes, et quand la fenêtre perd le focus, dans un
dossier de l’application ; après un plantage, le démarrage suivant les propose. Réglage *Conserver les modifications
non enregistrées en cas de plantage* (activé par défaut).

- **Où :** `recovery/` dans le dossier de données de l’application (macOS
  `~/Library/Application Support/io.github.krocon.editlicious/`, Linux `~/.local/share/…`, Windows `%APPDATA%\…`),
  dossier 0700, fichiers 0600. Noms `<instance>~<document>~<génération>.edj` – rien des chemins de l’utilisateur.
  Jamais à côté des fichiers de l’utilisateur, jamais dans un journal de logs, jamais par IPC.
- **Quoi** (`ed-core`, `document/journal.rs`) : un fichier par document modifié – un en-tête, éventuellement le texte
  entier (instantané), puis des enregistrements ajoutés au fil du travail. Le texte change en deux endroits
  exactement (`Document::apply_raw`, `rewrite_breaks`) ; tous deux écrivent un enregistrement. Annuler et rétablir y
  sont des modifications ordinaires. Trames avec longueur et somme : un journal coupé par le plantage vaut jusqu’à
  son dernier enregistrement complet.
- **Petits et grands :** les textes jusqu’à 1 Mio sont écrits en entier à chaque fois. Les fichiers plus grands ne
  sont *pas copiés* : le journal s’appuie sur le fichier lui-même, identifié par sa taille, sa date de modification
  et une somme sur des échantillons (environ 200 Kio lus). Une modification trop grande pour le journal (32 Mio entre
  deux écritures, 64 Mio par journal) ouvre une nouvelle génération avec un instantané, écrit en arrière-plan depuis
  un clone de la rope.
- **Jamais sur le chemin de la frappe** (`src-tauri/src/recovery.rs`) : un document n’est verrouillé que pour
  prendre ses enregistrements ; les fichiers sont écrits ensuite. Mesuré sur 1 Go : 100 frappes 27 ms sans journal
  et 30 ms avec, écriture *comprise* ; 4,6 Ko de journal pour 100 frappes ; un instantané de 1 Go prend 2,3 s.
- **Plantage ou non :** chaque instance en cours garde un verrou sur `<instance>.lock` ; le système le libère quand
  le processus se termine, quelle qu’en soit la manière. Les journaux dont l’instance n’a plus de verrou sont
  orphelins et proposés : par document *Restaurer* (ouvert et modifié, rien n’est écrit dans le fichier),
  *Abandonner* ou *Plus tard*. Si le fichier a changé : un instantané revient comme nouveau document sans nom ; un
  journal qui s’appuie sur le fichier ne peut pas être appliqué et le dit.
- **Supprimés** après enregistrement, fermeture (« Ne pas enregistrer » compris), annulation jusqu’à l’état
  enregistré et sortie propre. Une écriture qui échoue (disque plein) est signalée une fois dans la barre d’état ; le
  travail continue.
- Non restauré : l’historique d’annulation. Non réalisé : « quitter sans demander ».

Commandes : `recovery_configure(enabled)`, `recovery_flush`, `recovery_list`, `recovery_restore(key)`,
`recovery_discard(key)`, événement `recovery-status` ; `recovery_auto_answer` répond à la proposition dans les tests
de bout en bout (versions de débogage uniquement).

## Contrat entre Rust et TypeScript (035)

Les DTO sont écrits à la main des deux côtés (`model.rs` ↔ `*.models.ts`) et vérifiés par des tests :

- **Rust → TypeScript :** les tests `contract_examples_*` (`ed-core/src/contract_tests.rs`,
  `src-tauri/src/contract_tests.rs`) construisent un exemple de chaque DTO avec tous ses champs et en tirent des
  modules TypeScript (`src/testing/contract/engine.samples.ts`, `app.samples.ts`) dans lesquels chaque exemple doit
  satisfaire son type (`satisfies`). Compiler les tests du frontend vérifie ainsi les deux sens – un champ que le type
  ne connaît pas, un champ obligatoire manquant. Les modules sont versionnés ; les tests Rust échouent s’ils sont
  périmés.
- **TypeScript → Rust :** `src/testing/contract/requests.samples.ts` contient ce que l’interface peut envoyer – un
  exemple par variante de `Command` (une nouvelle variante ne compile pas sans), les commandes du catalogue d’actions,
  `Query`, `SaveRequest`, réglages, session, tempo, options d’export. `contract.spec.ts` les écrit dans
  `src-tauri/core/testdata/contract/requests.json` ; les tests Rust lisent chaque entrée dans son type et la
  resérialisent – un champ inconnu de Rust serait sinon abandonné en silence.
- **Codes d’erreur :** chaque `FsErrorCode` est connu du frontend et possède son propre texte dans les six langues.
- **Après modification d’un DTO :** `pnpm contract:update`, puis `pnpm check`. Un nouveau DTO ou une nouvelle
  commande reçoit un exemple.

Les tests aléatoires (`ed-core/src/random_tests.rs`) tournent avec `cargo test` : éditions contre une simple chaîne,
commandes d’éditeur aléatoires, chargement et enregistrement d’octets aléatoires et de textes dans chaque encodage,
recherche contre `regex`, tri contre `sort`. Un échec affiche sa graine (`ED_RANDOM_SEED=<n>` le rejoue). Chaque
semaine en CI : `random_many` et une mesure avec des limites larges (`ED_MEASURE_LIMITS=1`).

**Octets exacts (035) :** pour les encodages hérités multi-octets (Shift_JIS, EUC-JP, EUC-KR, GBK, gb18030, Big5), le
chargement réencode chaque bloc décodé et le compare au fichier. Un fichier deviné comme GBK que seul gb18030
reproduit est ouvert en gb18030 ; si aucun encodage ne reproduit les octets (un caractère que l’encodage connaît
sous deux séquences d’octets), `DocInfo.inexactEncoding` est positionné et l’enregistrement demande d’abord.

## Ce que l’enregistrement conserve (033)

Enregistrer écrit le nouveau contenu complet dans un fichier temporaire à côté de la cible
(`.<début du nom>.editlicious-<pid>-<n>.tmp`, court même pour un nom de 255 octets), le synchronise et le met à la
place de la cible. Ce qui est attaché à l’ancien fichier lui est d’abord transmis (`ed-core`, `document/meta.rs`) :

| | macOS | Linux | Windows |
|---|---|---|---|
| Droits (mode) | conservés | conservés | – |
| Propriétaire et groupe | conservés (`chown` ; si ce n’est pas permis, écriture sur place) | conservés (idem) | conservés |
| Attributs étendus (étiquettes du Finder, `user.*`) | conservés ; celui que le système refuse est ignoré | conservés (idem) | – |
| ACL | conservée | conservée (voyage comme attribut) | conservée (DACL) |
| Étiquette SELinux | – | conservée si l’utilisateur peut la définir, sinon la règle du dossier | – |
| « Masqué » | conservé | – | conservé, comme les autres attributs |
| Flux de données alternatifs | – | – | conservés |
| Date de création | conservée | **non conservée** – Linux ne permet pas de la définir | conservée |
| Liens physiques | conservés : tous les noms voient le nouveau contenu | conservés | conservés |
| Lien symbolique | reste un lien | reste | reste |

- macOS/Linux : `rename` après la transmission. Windows : `ReplaceFileW` (le fichier garde son identité) ; là où
  cela échoue (certains lecteurs réseau), `rename` comme avant, sans les métadonnées.
- Un fichier à plusieurs noms, un fichier dont un nouveau fichier ne pourrait pas avoir le propriétaire, et un
  fichier que l’on peut écrire mais pas remplacer (une ACL interdit de le supprimer) sont **écrits sur place** – à
  partir du fichier temporaire complet. Si cette copie s’interrompt, le fichier temporaire reste la seule copie
  complète et l’erreur `write_interrupted` le nomme.
- Non conservé : l’inode lors d’un enregistrement normal (comme pour tout enregistrement atomique). Les fichiers
  immuables ou en lecture seule ne peuvent pas être enregistrés, comme avant. Sans test : changement de
  propriétaire (root requis), ACL POSIX et SELinux sous Linux, ACL Windows, lecteurs réseau.

## Mesures de performance

Build release dans un conteneur Linux (26/10/2026), détails dans `prompts/done/002-dokumentmodell.design.md` :
ouverture d'un fichier de 100 Mo / 1,3 M lignes en 191 ms · vue à la fin en 0,07 ms · fenêtre dans une ligne de
10 M caractères en 0,007 ms · 100 frappes à la fin de cette ligne en 0,37 ms.
Recherche (006) : occurrence à la fin de 100 Mo en 30 ms · comptage de 1,4 M occurrences en 0,44 s.
Coloration (008) : frappe avec coloration ~5 ms dans 100 000 lignes de Rust, grands sauts immédiats (approximatifs)
puis exacts après rattrapage en arrière-plan.

### Très gros fichiers (013)

`cargo test -p ed-core --release -- --ignored --nocapture --test-threads 1 measure_013` (`src-tauri/core/src/measure.rs`,
taille via `ED_MEASURE_MB`), conteneur Linux 2 cœurs, 7 Go RAM, exécuté via les commandes de session comme dans l'app :

| Étape | 1 Go, 10 M lignes |
|---|---|
| Ouverture (lecture, décodage, rope) | 1,6 s · mémoire 0,95 Go |
| Premier frame / saut à la fin / aller à la ligne 5 M | 0,3 ms / 5 ms / 6 ms |
| Frappe au milieu (avec coloration log / sans) | 4,5 ms / 0,2 ms par touche |
| Occurrence suivante / compter 10 000 occurrences | 0,8 ms / 0,3 s |
| Tout remplacer (10 000) / annuler | 0,4 s / 17 ms |
| Enregistrement (atomique) | 1,5 s |
| Fins de ligne → CRLF / annuler | 3,5 s / 2,5 s (pic 2× taille du fichier) |
| Trier 2 M lignes (200 Mo) / annuler | 1,3 s / 0,4 s |

| Étape | Une ligne de 100 Mo | 1 M lignes LF/CRLF/CR mixtes |
|---|---|---|
| Ouverture | 90 ms | 41 ms |
| Fin de ligne / 100 frappes à cet endroit | < 0,1 ms / 1,2 ms | – |
| Recherche arrière sur 100 Mo | 110 ms | – |
| Toutes les fins de ligne → LF | – | 105 ms |
| Enregistrement | 134 ms | 45 ms |

**Limites** (013) : fichiers jusqu'à 4 Go (`MAX_FILE_BYTES`), mémoire ≈ taille du fichier (rope) + annulations ; aucun
avertissement bloquant, l'app reste fluide à 1 Go. Tri limité à 512 Mo de lignes (`MAX_SORT_BYTES`, consomme environ
4× pendant le tri), « Copier en HTML » 20 000 lignes, copier/couper 64 Mo (`MAX_TEXT_BYTES`), annulation 10 000 étapes
ou 256 Mo (une étape unique plus volumineuse est conservée). Vue au plus 2 000 lignes × 4 000 cellules, un pas de
défilement au plus 100 000 lignes. Pas de périphériques/tubes. Goulots résolus : annulation des fins de ligne stockée
sur 1 octet par saut au lieu de millions de modifications ; les éditions ≥ 50 000 changements reconstruisent la rope,
en dessous elles modifient en place (mémoire stable) ; tri sans `String` par ligne, comparaison naturelle sans
allocation ; recherche avec `find_iter` au lieu de `find_at` par caractère (motifs à correspondances vides) ; collage
normalisé octet par octet.

## Démo WebAssembly (011)

`src-tauri/wasm` (crate `ed-wasm`, hors workspace, propre `Cargo.lock`) relie `ed-core` avec la feature `fancy` via
`wasm-bindgen` (`Editor.command(json) → frame json`). Dépendances : `wasm-bindgen` (liaisons), `web-time` dans
`ed-core` (`Instant`, absent autrement sur wasm32 ; natif = std). Compilée par le workflow « Site demo » qui pousse
`site/demo/pkg` sur `main` (la cible wasm32 manque dans le conteneur).

## Composant intégrable (025)

`src/app/embed/` : façade `EditliciousEditor` (`<ed-editor>`, Shadow DOM) autour de `EditorView`/`StatusBar`, avec par
instance ses propres `ActionService`, `KeyboardDispatcher` (sur le Shadow Root, sans bloquer le menu contextuel),
`FindStore`, `DialogService`/`PickService` et `EmbeddedSettings` (à la place de `SettingsStore`, rien sur `<html>` ;
la langue est pilotée par `ui-language` via `useLanguage()`).
`WasmEditorApi` communique avec le worker moteur (`engine.worker.ts` → `engine-host.ts`) ; toutes les instances
partagent un seul module WASM (`initEditlicious`). `src/element.ts` enregistre `<editlicious-editor>`
(`@angular/elements`, zoneless).
Build : `pnpm build:element` → `dist/element/editlicious-editor/` et `site/embed/lib/` (page d'exemple `site/embed/`).
Vérification : `pnpm element:e2e` (Playwright ; en CI, un navigateur manquant est une erreur) et `pnpm element:pack` (le paquet npm). Tailles au 10/11/2026 (après 026–030, avec `wasm-opt`) : `editlicious-editor.js` 347 Ko (105 Ko gzip), worker 2 Ko, `ed_wasm.js` 25 Ko, `ed_wasm_bg.wasm` 2,57 Mo (1,16 Mo gzip, 0,93 Mo Brotli; 23.12.2026). **`wasm-opt`** (binaryen `version_130`, `-Os`, installé par `scripts/install-wasm-opt.sh` dans chaque workflow qui construit le moteur) : brut 3 936 292 → 2 574 639 octets (−35 %), gzip −8 %, Brotli −5 % ; démarrage 315 → 300 ms, frappe au milieu d’un document Rust de 20 000 lignes 80 → 77 ms par touche (Node). Examiné et non construit : `opt-level = "z"`, grammaires chargées à la demande. Moteur natif : l’optimisation à l’édition de liens apporte 2–6 % (`measure_013`, 300 Mo) – pas de profil release particulier.
`dist/element/editlicious-editor/` constitue aussi le paquet npm `editlicious-editor` (modèles pour `package.json`,
types et [README](../../packages/editlicious-editor/README.md) dans `packages/editlicious-editor/` ; publication
uniquement sur instruction). `playScript()` rejoue des scripts de frappe sur sa propre session (`scriptSteps` issu
d'`ed-wasm`, 025 E13).

**Démarrage du moteur (034) :** `engine.ts` essaie trois voies et indique celle qui a été prise
(`initEditlicious()` → `{ engine }`) : un worker démarré directement (bibliothèque sur l’origine de la page), un
worker démarré depuis un `blob:` qui importe le module du worker (bibliothèque sur une autre origine, par exemple
un CDN – un script de worker ne peut pas changer d’origine, un import de module le peut) et le fil principal.
Seul un worker qui n’a pas pu *démarrer* mène à la voie suivante ; un moteur qui ne peut pas être *chargé* échoue
aussitôt, `initEditlicious()` est rejetée et chaque éditeur envoie `ed-error`. L’adresse du fichier worker empaqueté
vient de la seule expression `new Worker(new URL(…, import.meta.url))` que la compilation réécrit – écrite avec une
classe de remplacement, afin de la connaître même là où le vrai constructeur lève une exception. Sous une CSP, la
voie blob exige `worker-src blob: <origine>` (ce qu’importe un worker de module relève de `worker-src` ; mesuré
dans Chromium, Firefox et WebKit) – tableau dans le README du paquet. Le job CI « Web component » compile le
moteur, l’élément et le paquet du commit et exécute le test de bout en bout dans les trois navigateurs.

**Couleurs externes (026) :** Le contrat de couleurs public repose sur les jetons `--ed-*`, `--syn-*`, `--color-*`,
`--shadow-popup` du premier bloc de `src/styles.css` – posés sur l'élément, ils l'emportent sur le `scheme` choisi
([README du paquet](../../packages/editlicious-editor/README.md), tableau « Colour variables » ;
`scripts/theme-vars.test.mjs` maintient README, jetons et CSS des composants en cohérence : aucune couleur en dur hors
de `styles.css`). `scheme="none"` (façade seule, absent de `SCHEMES`) dérive tous les jetons du thème depuis
`--ed-bg`/`--ed-text` (`editlicious-editor.css`), `color-scheme` choisit clair/sombre pour les couleurs système.

**Sélections et plages (027) :** `getSelection()/getSelections()/getRange()` lisent via `Session::selections()` et
`range_text()` (tranche de rope, jamais proportionnel à la taille du fichier ; limite de 64 Mo). `replaceRange()`
correspond à la commande moteur `replaceRange` (une étape d'annulation, texte identique = aucune modification, les
curseurs restent dans le texte). Positions côté page : `{ line, ch }` en base 1, `ch` en points de code Unicode
(README « Positions »).

**Vue après modifications, commentaires de ligne (031) :** `clamp_scroll` recalcule `max_width` après chaque
modification du texte (révision) à partir des lignes visibles – le coût suit la fenêtre, jamais le document ; le curseur
ne décale la vue à droite que du strict nécessaire pour rester visible. `editor/comment.rs` : commande `toggleComment`
(une étape d'annulation, marqueur aligné sur une colonne) avec sa propre table des marqueurs par grammaire (les
métadonnées de syntect ne sont pas dans le jeu chargé) ; `setLineComment` et la propriété `lineComment` permettent
d'imposer le marqueur de l'extérieur. Langages sans commentaire de ligne : avis `no_line_comment`, aucune modification.

**Snippets (030) :** `ed-core` `editor/snippet.rs` (parseur `$1`, `${1:…}`, `$0`, `$NAME` ; mode espaces réservés dans
la session : Tab/Maj+Tab sautent d'un arrêt à l'autre, même numéro = curseurs multiples) et `editor/track.rs` : les
positions suivent le journal des modifications du document (`track_edits`/`take_edits`, actif uniquement tant qu'un
suivi existe). Commande `insertSnippet`, `Frame.snippet`.

**Complétion externe (028) :** `ProviderCompletion` (façade, par instance) interroge le fournisseur de la page, filtre
et insère ; la vue affiche ces entrées dans sa liste de suggestions via l'interface `ExternalCompletion`
(`EDITOR_COMPLETION`, `null` dans l'app). Le moteur fournit uniquement le contexte au curseur (`completion_context`) –
les entrées de la page ne franchissent jamais la frontière du moteur. Tout changement de texte ou de curseur invalide
les réponses en cours (`seq` + `AbortSignal`).

**Marqueurs externes (029) :** `ed-core` `editor/deco.rs` – plages par propriétaire sous forme d'offsets de caractères
triés qui suivent le journal des modifications ; le frame ne transporte que les marqueurs visibles (`Frame.decos`,
`FrameLine.decos`). Commandes `setDecorations`/`clearDecorations`/`decorationStep` (le composant web les expose sous
`setMarkers` … ; les marqueurs de mots de 007/019 conservent leurs propres commandes). Rendu en CSS (soulignement
ondulé via `text-decoration`, teinte via `color-mix`), couleurs `--ed-mark-*`. 100 000 marqueurs : +0,5 ms par frappe,
défilement inchangé.

## Lecteurs d’écran (040)

L’éditeur dessine lui-même son texte (masqué pour les technologies d’assistance) ; un lecteur d’écran reçoit le
champ de saisie. Celui-ci contient **la ligne du curseur** avec le curseur et la sélection : `Frame.mirror` (`line`,
`start`, `text`, `anchor`, `head` en unités UTF-16) – 1000 caractères au plus, pour une longue ligne la fenêtre
autour du curseur, même si la ligne n’est pas visible. Ligne, mot, caractère et braille viennent alors des moyens
propres du lecteur d’écran. Avec plusieurs curseurs ou une sélection en bloc, il n’y a pas de miroir ; leur nombre
est annoncé dans la région live.
Le champ n’est pas un éditeur à part : la saisie est tirée de **ce qui a changé dans le champ**
(`features/editor/field-input.ts` : taper au curseur → `type`, un caractère à côté → `backspace`/`delete`, tout le
reste – un mot corrigé par la dictée, un accent choisi en maintenant une touche – → `replaceRange` à l’endroit que
le champ représente). Le champ n’est écrit que lorsqu’aucune commande n’est en route et qu’aucune composition n’est
ouverte ; une composition commence comme avant dans un champ vide. `aria-multiline`, `aria-readonly`, l’`aria-label`
de l’élément hôte atteint le champ ; la barre d’état est un groupe, pas une région live ; `view.announcePosition`
(<kbd>Alt</kbd>+<kbd>Maj</kbd>+<kbd>P</kbd>) dit ligne, colonne et sélection. Coût : 0,26 → 0,27 ms par frappe dans
le moteur (`measure_013`), 103 ms avant comme après pour la frappe à la fin d’un million de lignes dans le
navigateur. Vérifié automatiquement : le champ dans Chromium, Firefox et WebKit (`scripts/embed-e2e.mjs`), une
composition dans Chromium. **Non** vérifié : ce que disent VoiceOver et NVDA –
[`screenreader-check.md`](../screenreader-check.md) (en allemand).

## Internationalisation (i18n)

Internationalisation à l'exécution sans bibliothèque externe (`src/app/core/i18n/i18n.ts`) : l'anglais (`en`) sert de
source, accompagné de cinq traductions – soit six langues d'interface (`en`, `de`, `fr`, `es`, `pl`, `ru`) plus la
détection automatique via `auto`/`system` (`systemLanguage()` inspecte `navigator.languages` / `navigator.language` et
se replie sur `en`).

- **Catalogues réactifs :** `translatable()` renvoie un Proxy ES sur le catalogue anglais qui lit le signal `language`
  à chaque accès – un changement de langue s'applique sans rechargement ; `phrasebook()` gère les listes plates de
  libellés. `locale` (`localeFor()`) et `plural()` s'appuient sur `Intl` en conservant la région système lorsqu'elle
  est prise en charge. Les tests `catalogs.spec.ts` et `i18n.spec.ts` vérifient l'exhaustivité et les paramètres de
  tous les catalogues.
- **Application de bureau :** `SettingsStore` applique `settings.language` (`auto`, `system`, `en`, `de`, `fr`, `es`,
  `pl`, `ru`, par défaut `auto` ; assaini dans `src-tauri/src/settings.rs`) via `setLanguage()` – met à jour le signal
  et `<html lang>`.
- **Mode intégré :** `<ed-editor>` / `<editlicious-editor>` accepte `ui-language` / `uiLanguage` (`auto`, `system`,
  `en`, `de`, `fr`, `es`, `pl`, `ru`, par défaut `auto`) et appelle `useLanguage()` au lieu de `setLanguage()`, afin de
  ne jamais modifier `<html lang>` de la page hôte (partagé entre tous les éditeurs intégrés d'une même page).
