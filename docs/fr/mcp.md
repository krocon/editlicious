[English](../mcp.md) · [Deutsch](../de/mcp.md) · **Français** · [Español](../es/mcp.md) · [Polski](../pl/mcp.md) · [Русский](../ru/mcp.md)

# Contrôle par IA (MCP)

editlicious peut être piloté par un assistant IA tel que Claude Code via le
[Model Context Protocol](https://modelcontextprotocol.io) (prompt 016). L'IA utilise les mêmes commandes du moteur que
le clavier – elle ouvre des fichiers, en lit des extraits, saisit du texte (y compris comme une personne, pour les
vidéos d'écran), exécute des actions et enregistre.

## Activation

1. Paramètres → **Contrôle IA** → *Autoriser une IA à piloter l'éditeur (MCP)*. Cette option est désactivée par
   défaut.
2. Copiez la ligne affichée dans un terminal, par exemple :

   ```bash
   claude mcp add editlicious -- "/Applications/editlicious.app/Contents/MacOS/editlicious-mcp"
   ```

La barre d'état affiche **IA** tant qu'un assistant est connecté (cliquez dessus pour le déconnecter, ou lancez
*Déconnecter l'IA*). Pendant que l'IA tape, la barre d'état affiche **L'IA saisit ▶ 37 %** et Échap arrête
la saisie. Tout ce que l'IA modifie lors d'un appel constitue une seule étape d'annulation.

## Sécurité

- `editlicious-mcp` est un petit programme placé à côté de l'application. Il parle MCP sur stdio et transmet les appels
  à l'application en cours d'exécution via **127.0.0.1** avec une clé aléatoire qui change à chaque démarrage ; le port
  et la clé se trouvent dans `mcp.json` dans le dossier de configuration, lisible uniquement par votre utilisateur.
- Lorsque le paramètre est désactivé, ni le port ni ce fichier n'existent.
- Aucun shell, aucun accès aux fichiers au-delà de ce que fait l'éditeur lui-même : `open_document` ouvre comme la
  boîte de dialogue d'ouverture, `save_document` enregistre les documents ouverts (ou vers un chemin explicite), les
  scripts ne peuvent pas lire de fichiers.
- La lecture est bornée : `read_range` renvoie au plus 200 000 caractères, `find` au plus 1 000 résultats – un fichier
  de 1 Go ne traverse jamais la passerelle en entier. Le contenu des documents n'est jamais journalisé.

## Outils

Les lignes et les colonnes commencent à 1 ; sans `id`, un outil agit sur le document actif. Les fichiers de la dernière session dont l’onglet n’a pas encore été consulté ne sont pas chargés : `list_documents`
les cite avec `"loaded": false` et sans `id` – `open_document(path)` en charge un.

| Outil | |
|---|---|
| `list_documents`, `open_document(path, encoding?, as_text?)`, `new_document`, `activate_document(id)`, `save_document(id, path?)` | documents et onglets – ce qui ne ressemble pas à du texte est refusé (`binary_file`), sauf avec `as_text` ou un `encoding` |
| `get_state(id)` | révision, lignes, encodage, fin de ligne, non enregistré, `follows` (le document suit la fin de son fichier et reste en lecture seule jusqu’à ce que « Suivre la fin du fichier » soit désactivé : `run_action(id, "view.follow")`), sélections |
| `read_range(id, from_line, to_line?, max_chars?)`, `find(id, pattern, regex?, case?, word?, max_hits?)` | lecture bornée |
| `extract_lines(id, pattern, regex?, case?, word?, invert?)` | les lignes avec un résultat (`invert` : sans) dans un nouveau document sans nom, dans son propre onglet ; la source reste telle quelle ; `lines: 0` = aucune ligne, pas de document |
| `goto(id, line, column?)`, `select(id, from, to)` | curseur et sélection |
| `type_text(id, text, tempo?, cpm?, seed?, typos?, ms?, expected_revision?)` | saisie – `tempo: human` tape comme une personne et attend la fin |
| `replace_selection(id, text, expected_revision?)`, `run_command(id, command)` | modifications ; `command` = n'importe quelle commande du moteur, p. ex. `{"type":"sortLines","options":{"unique":true}}` |
| `list_actions`, `run_action(id, action)` | les actions de la palette de commandes |
| `play_script(id, script, tempo?)` | un script de saisie ([`scripts.md`](scripts.md)) |
| `start_recording(id)`, `stop_recording(id, path?)` | enregistrements |

`expected_revision` (obtenu via `get_state`) protège contre l'écrasement de modifications que vous auriez effectuées
entre-temps : l'appel échoue avec `revision_conflict` et renvoie l'état actuel.
