[English](../scripts.md) · [Deutsch](../de/scripts.md) · **Français** · [Español](../es/scripts.md) · [Polski](../pl/scripts.md) · [Русский](../ru/scripts.md)

# Enregistrements et scripts de saisie

editlicious peut enregistrer vos actions dans un document et les rejouer – à la vitesse d'origine, plus vite, plus
lentement ou comme si une personne tapait au clavier (prompt 015). Servez-vous-en pour des macros, des démonstrations
reproductibles et des vidéos d'écran identiques dans chaque langue.

| Action | Raccourci | |
|---|---|---|
| Démarrer/arrêter l'enregistrement | <kbd>Ctrl/⌘ ⇧ R</kbd> | la barre d'état affiche **● REC** |
| Rejouer le dernier enregistrement | <kbd>Ctrl/⌘ Alt R</kbd> | immédiatement, en une seule étape d'annulation (macro) |
| Lire un enregistrement ou un script… | palette / menu *Édition → Enregistrement* | choisir le fichier et le tempo |
| Mettre en pause/reprendre, arrêter | palette / menu, <kbd>Esc</kbd> arrête | la barre d'état affiche **▶ 37 %** |
| Enregistrer le dernier enregistrement (en tant que script)… | palette / menu | `*.edrec.jsonl` / `*.edscript` |

Une lecture compte pour **une seule étape d'annulation** : <kbd>Ctrl/⌘ Z</kbd> annule tout d'un coup. Pendant la
lecture, le document ne fait que défiler – la saisie au clavier attend. La lecture ne touche jamais au presse-papiers du
système.

## Enregistrements (`*.edrec.jsonl`)

La première ligne décrit le document sur lequel l'enregistrement a commencé (nom, nombre de lignes, empreinte) ainsi que
la sélection ; chaque ligne suivante est une commande du moteur avec son horodatage en millisecondes. Les clics et les
déplacements par page sont stockés sous forme de la sélection qu'ils ont produite, de sorte qu'un enregistrement se
rejoue à l'identique quelle que soit la taille de la fenêtre. S'il est rejoué sur un autre texte, editlicious demande
confirmation.

## Scripts (`*.edscript`)

Une commande par ligne, `#` introduit un commentaire. Les lignes et les colonnes commencent à 1.

```text
# une vidéo de 60 secondes, l'allemand et l'anglais partagent la même chorégraphie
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

| Commande | Signification |
|---|---|
| `tempo original` / `instant` / `factor 2` / `even 60` / `human cpm=330 seed=1 typos=0` | vitesse de saisie pour la suite (`seed` = même rythme à chaque fois, `typos` = probabilité d'une faute de frappe corrigée par lettre) |
| `type "text"` | saisir caractère par caractère (`\n`, `\t`, `\"`, `\\`, `\u{1F642}`) ; l'indentation après un saut de ligne apparaît d'un seul coup |
| `type <<END` … `END` | saisir un bloc de lignes |
| `type @file` | saisir le contenu d'un fichier (relatif au script) |
| `pause 800` | attendre (ms) |
| `keys "Ctrl+D"` | afficher brièvement des touches ou une note dans une vidéo exportée (ne fait rien dans l'éditeur) |
| `goto 12:5`, `select 12:5 12:9` | placer le curseur, sélectionner |
| `move wordRight [select] [n]` | `left right up down wordLeft wordRight lineStart lineEnd pageUp pageDown docStart docEnd` |
| `newline`, `backspace 3`, `delete`, `undo`, `redo`, `indent`, `outdent`, `selectAll`, `copy`, `cut`, `paste`, `duplicateLines`, `deleteLines`, `joinLines`, `toggleComment`, `toggleMarker`, `clearMarkers`, `addNextOccurrence`, `singleCursor` | commandes de l'éditeur, répétables en option |
| `find "text" [regex] [case] [word] [back]` | rechercher et sélectionner la correspondance suivante |
| `do {json}` | n'importe quelle commande du moteur, p. ex. `do {"type":"sortLines","options":{"unique":true}}` |

## Vidéos

*Exporter en vidéo…* (menu *Édition → Enregistrement*) ou la ligne de commande effectue le rendu d'un enregistrement ou
d'un script **sans capture d'écran** : chaque image est dessinée directement par le moteur sur une horloge virtuelle –
nette à n'importe quelle taille, avec exactement le même minutage à chaque fois, dans n'importe quel jeu de couleurs de
l'application. Les vidéos nécessitent [ffmpeg](https://ffmpeg.org) (indiquez son chemin dans les paramètres s'il n'est
pas dans le `PATH`) ; sans lui, un dossier en sortie reçoit des images PNG numérotées.

```bash
editlicious render demo.edscript -o demo.mp4 --size 1080x1920 --theme night --chrome mac
editlicious render demo.edscript -o frames/ --hold 0.5,1 --tempo human --seed 7
editlicious render demo.edscript -o demo.de.mp4 --fallback-font /usr/share/fonts/NotoSansCJK.ttc
```

`editlicious render --help` liste toutes les options (taille, images par seconde, thème, police et polices de secours,
apparence de fenêtre, marges internes, numéros de ligne, clignotement du curseur, image fixe au début/à la fin, texte
initial, langage, tempo, `--best`, `--ffmpeg`). La police intégrée est JetBrains Mono ; les caractères qui lui manquent
(CJK, émojis) nécessitent `--fallback-font`, faute de quoi ils s'affichent sous forme de carrés – jamais avec une police
système arbitraire. `.mp4` = H.264 (`-preset veryfast`, `--best` = plus lent et meilleur), `.mov` = ProRes, `.webm` =
VP9.

« Enregistrer le dernier enregistrement en script » convertit un enregistrement en un tel script – un bon point
de départ pour le retoucher à la main.

## Scripts dans une page web (vidéos générées à partir de HTML)

La version WebAssembly du moteur (`site/demo/pkg`) peut exécuter des scripts sur une horloge virtuelle au sein d'une
page web – pour des vidéos rendues image par image depuis du HTML (p. ex. HyperFrames), où l'éditeur côtoie d'autres
contenus animés :

```js
import init, { Player, scriptDuration } from './pkg/ed_wasm.js';
await init();
const p = new Player('.card-title {\n}\n', 'CSS');
p.setup(JSON.stringify({ type: 'resize', lines: 14, cols: 40 })); // conservé après chaque retour en arrière
const typing = 'tempo human cpm=300 seed=3\ngoto 2:1\ntype "  white-space: nowrap;\\n"';
p.add(typing, 12_000 - scriptDuration(typing));                   // se termine exactement à 12 s
const frame = JSON.parse(p.seek(11_500));                         // la même image à chaque seek
```

`seek(ms)` rejoue les étapes jusqu'à cet instant (en repartant du texte initial en cas de retour en arrière), ce qui
permet de demander les images dans n'importe quel ordre. `add` ne laisse jamais un script commencer avant la fin du
précédent. `events()` liste les étapes avec leur instant et leur type (`char`, `space`, `enter`, `delete`, `move`,
`keys`) – utile pour les sons de clavier ; `finalText()` renvoie le texte après tous les scripts. `type @file` n'est pas
disponible dans la page.
