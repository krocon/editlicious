// Client-side i18n for the editlicious website (en, de, fr, es, pl, ru).
// Safe DOM updates only: uses textContent, setAttribute, createElement,
// createTextNode and replaceChildren with a strict tag and URL allowlist.
(() => {
  'use strict';

  const STORAGE_KEY = 'editlicious-site-lang';
  const LANGUAGES = Object.freeze(['en', 'de', 'fr', 'es', 'pl', 'ru']);
  const ALLOWED_TAGS = new Set(['kbd', 'code', 'em', 'strong', 'a', 'br', 'span']);

  const RELEASES_URL = 'https://github.com/krocon/editlicious/releases/';
  const ARCH_URL = 'https://github.com/krocon/editlicious/blob/main/docs/architecture.md';
  const REPO_URL = 'https://github.com/krocon/editlicious';
  const DEMO_DOWNLOAD_URL = '../#download';

  const kbd = (v) => ({ t: 'kbd', v });
  const code = (v) => ({ t: 'code', v });
  const em = (v) => ({ t: 'em', v });
  const strong = (v) => ({ t: 'strong', v });
  const langSpan = (lang, v) => ({ t: 'span', lang, v });
  const link = (href, v) => ({ t: 'a', href, v });

  function isSafeHref(href) {
    if (typeof href !== 'string' || !href) return false;
    if (/^\/\//.test(href)) return false;
    return /^(https:\/\/[A-Za-z0-9._:/#?=&%-]+|(\.\.\/)?[A-Za-z0-9._/#-]+)$/.test(href);
  }

  function langList(conjunction) {
    return [
      langSpan('en', 'English'),
      ', ',
      langSpan('de', 'Deutsch'),
      ', ',
      langSpan('fr', 'Français'),
      ', ',
      langSpan('es', 'Español'),
      ', ',
      langSpan('pl', 'Polski'),
      conjunction,
      langSpan('ru', 'Русский'),
    ];
  }

  const TRANSLATIONS = {
    en: {
      'common.languageLabel': 'Site language',
      'common.backHomeAria': 'Back to editlicious home page',

      'meta.home.title': 'editlicious – the calm text editor for huge files, for macOS, Windows and Linux',
      'meta.home.description':
        'editlicious opens files with millions of lines and lines with millions of characters in a blink – a quiet, keyboard-first text editor for macOS, Windows and Linux. Free and open source (MIT).',
      'meta.home.ogTitle': 'editlicious – tastier than chocolate',
      'meta.home.ogDescription':
        'The calm text editor for huge files. Millions of lines, lines with millions of characters, keyboard first. macOS, Windows, Linux – free and open source.',
      'meta.demo.title': 'editlicious – try the engine in your browser',
      'meta.demo.description':
        'The editing engine of editlicious, compiled to WebAssembly: type, select, open a file with a million lines or one line with five million characters – right in your browser.',
      'meta.embed.title': 'editlicious – embedded',
      'meta.embed.description':
        'Three independent editlicious-editor web components on one page sharing a single WebAssembly engine in a worker.',

      'home.skip': 'Skip to the features',
      'hero.kicker': 'Text editor · macOS · Windows · Linux',
      'hero.h1': 'The calm editor for huge files.',
      'hero.pitch':
        'Millions of lines, lines with millions of characters – editlicious opens them in a blink and stays quiet while you work. Almost nothing on screen but your text; everything else is one keystroke away. Still tastier than chocolate.',
      'hero.download': 'Download',
      'hero.tryBrowser': 'Try it in your browser',
      'hero.note': [
        'Free and open source (MIT), for macOS, Windows and Linux (',
        link(RELEASES_URL, 'GitHub Releases'),
        ').',
      ],
      'hero.shotAlt':
        'editlicious with a Rust file: syntax colours, indentation guides, the find bar with “6 of 20” matches, marks for every match in the scroll bar and a quiet status bar with line, column, language, encoding and line ending',

      'numbers.aria': 'Measured speed',
      'numbers.open.val': '1.6 s',
      'numbers.open.desc': 'to open a 1 GB file with 10 million lines',
      'numbers.jump.val': '5 ms',
      'numbers.jump.desc': 'to jump from its first to its last line',
      'numbers.long.val': '100\u00a0MB',
      'numbers.long.desc': 'in a single line – opens in 0.1 s, typing at its end stays instant',
      'numbers.replace.val': '0.4 s',
      'numbers.replace.desc': 'to replace 10,000 matches in that 1 GB file',
      'numbers.fine': [
        'Measured with release builds of the engine on a small two-core Linux machine (see ',
        link(ARCH_URL, 'docs/architecture.md'),
        '). Files up to 4 GB.',
      ],

      'big.title': 'Big files are the normal case',
      'big.lead':
        'Log files, data dumps, minified JSON: editlicious never loads more onto the screen than you can see. The text lives in a rope inside a Rust engine; the window only gets the visible lines.',
      'big.million.h3': 'A million lines? Just open it.',
      'big.million.p':
        'The file streams in with a progress bar you can cancel, the encoding is detected on the way (UTF-8, UTF-16 with BOM, the legacy code pages), and you can start reading while big files are still being indexed for colours.',
      'big.million.li1': ['Go to any line instantly – ', kbd('Ctrl/⌘ G'), ' / ', kbd('⌘ L')],
      'big.million.li2':
        'Search runs over blocks of lines; counting a million matches happens in the background',
      'big.million.li3':
        'Copying, sorting and replacing never send the whole file through the user interface',
      'big.million.find': 'Find',
      'big.million.replace': 'Replace',
      'big.million.alt':
        'A log file of 1,000,001 lines and 69.2 MB in a dark colour scheme, scrolled to line 500,000, with log levels INFO, WARN, ERROR and DEBUG in their own colours',
      'big.long.h3': 'Endless lines, wrapped or not',
      'big.long.p1': [
        'A line with ten million characters is shown as a window of what fits – scrolling sideways costs microseconds. Turn on soft wrap with ',
        kbd('Alt Z'),
        ' and normal lines break at word boundaries; the arrow keys, Page Up/Down and the mouse then move through rows.',
      ],
      'big.long.p2':
        'Lines longer than 10,000 characters stay unwrapped on purpose, so a minified file never turns into a wall of rows.',
      'big.long.alt':
        'Soft wrap in the warm “sand” colour scheme: long lines of text break at word boundaries, the line numbers stay with the first row, the status bar says “Wrap”',

      'calm.title': 'Quiet on screen, quick on the keys',
      'calm.lead': [
        'No toolbars, no side panels. The menu bar shows up when you press ',
        kbd('Alt'),
        ', the tabs when you open a second file, and ',
        kbd('F1'),
        ' hides everything but the text.',
      ],
      'calm.cmd.h3': 'Every function is a command',
      'calm.cmd.p': [
        'The command palette (',
        kbd('Ctrl/⌘ ⇧ P'),
        ') finds any of them by name and shows its shortcut. ',
        kbd('Ctrl/⌘ ⇧ K'),
        ' lists all shortcuts; a small ',
        code('keymap.json'),
        ' changes them.',
      ],
      'calm.cmd.li1': [
        'Several carets: ',
        kbd('Ctrl/⌘ D'),
        ' adds the next occurrence, ',
        kbd('Alt'),
        '-click adds a caret',
      ],
      'calm.cmd.li2': [
        'Column selection with ',
        kbd('Alt'),
        '-drag or ',
        kbd('Alt ⇧'),
        ' + arrows (',
        kbd('⌘ ⌥ ⇧'),
        ' on the Mac)',
      ],
      'calm.cmd.li3':
        'Sort, remove duplicates, change case, move, join and duplicate lines, toggle line comments',
      'calm.cmd.li4':
        'Mark up to ten words in ten colours – the marks show up in the scroll bar too',
      'calm.cmd.alt':
        'The command palette over a Rust file: typing “line” lists commands such as Delete lines, Duplicate lines, Go to line, Join lines, Line endings, Move lines and Sort lines, each with its shortcut',
      'calm.lang.h3': 'Your font, your colours, your language',
      'calm.lang.p1': [
        'Pick any monospaced font and size (',
        kbd('Ctrl/⌘ +'),
        ' / ',
        kbd('−'),
        ' / ',
        kbd('0'),
        '), tabs or spaces, absolute or relative line numbers, indentation guides. Thirteen colour schemes from bright paper to an amber terminal – or the system’s – pick them from thumbnails (',
        kbd('⇧F12'),
        ') or step through with ',
        kbd('F12'),
        '.',
      ],
      'calm.lang.p2': [
        'The whole interface speaks ',
        ...langList(' and '),
        ' and follows your system. Settings apply at once; there is no “OK” button to forget.',
      ],
      'calm.lang.alt':
        'The settings dialog: language, line ending of new files, reopen last session, font, font size, tab width, indent with, line numbers, indentation guides, current line, tabs as arrows, wrap and scroll bar marks',

      'cards.syntax.h3': 'Syntax colours',
      'cards.syntax.p':
        'The Sublime/TextMate grammars for more than 70 languages, log files and INI included – computed for the visible part only.',
      'cards.encoding.h3': 'Encodings & line endings',
      'cards.encoding.p':
        'Shown in the status bar; one click reads a file again in another encoding, converts it, or turns every line break into LF, CRLF or CR.',
      'cards.saving.h3': 'Saving is sacred',
      'cards.saving.p':
        'Atomic writes, permissions and symlinks kept, nothing half written. Encoding, BOM and line endings stay as they were.',
      'cards.html.h3': 'Copy as HTML',
      'cards.html.p':
        'Paste code with its colours into mails and slides – with or without line numbers.',
      'cards.disk.h3': 'Changed on disk?',
      'cards.disk.p':
        'editlicious notices and reloads – or asks first when you have unsaved changes.',
      'cards.session.h3': 'Picks up where you left',
      'cards.session.p': 'Open files, caret and scroll position come back on the next start.',

      'demoBanner.title': 'Try the engine right here',
      'demoBanner.p':
        'The editing engine is written in Rust without any user-interface code – so it also runs in the browser as WebAssembly. Type, select, add carets, or load a million lines or a single five-million-character line, all inside this tab.',
      'demoBanner.cta': 'Open the live demo',

      'keys.title': 'Hands on the keyboard',
      'keys.lead': [kbd('Ctrl'), ' on Windows and Linux is ', kbd('⌘'), ' on the Mac.'],
      'keys.files.h3': 'Files & view',
      'keys.files.openSave': 'Open, save, save as',
      'keys.files.nextPrev': 'Next / previous file',
      'keys.files.palette': 'Command palette',
      'keys.files.zen': 'Everything but the text off',
      'keys.files.nextScheme': 'Next colour scheme',
      'keys.files.pickScheme': 'Choose a colour scheme',
      'keys.files.wrap': 'Wrap long lines',
      'keys.files.statusBar': 'Status bar',
      'keys.files.settings': 'Settings',
      'keys.edit.h3': 'Editing',
      'keys.edit.find': 'Find, next, previous',
      'keys.edit.nextOcc': 'Next occurrence as caret',
      'keys.edit.moveLines': 'Move lines',
      'keys.edit.dupLines': 'Duplicate lines',
      'keys.edit.comment': 'Toggle line comment',
      'keys.edit.format': 'Format JSON / XML',
      'calm.cmd.li5':
        'Format and minify JSON and XML – a line of 100 MB becomes lines you can read, and one line again',
      'keys.edit.sort': 'Sort lines ascending',
      'keys.edit.case': 'Upper / lower case',
      'keys.edit.mark': 'Mark word in colour',
      'keys.edit.copyHtml': 'Copy as HTML',

      'download.title': 'Download',
      'download.lead': [
        'Download the latest version from ',
        link(RELEASES_URL, 'GitHub Releases'),
        '; the packages are built by the public release workflow.',
      ],
      'download.th.system': 'System',
      'download.th.package': 'Package on GitHub Releases',
      'download.th.notes': 'Notes',
      'download.mac.arch': 'Apple silicon and Intel',
      'download.mac.notes':
        'Opens text files from Finder (“Open with”). Signed with an Apple Developer ID and notarized by Apple.',
      'download.win.setup': 'setup',
      'download.win.notes':
        'Uses the WebView2 that ships with Windows. Not signed yet: SmartScreen → More info → Run anyway.',
      'download.linux.notes':
        'Needs WebKitGTK 4.1 (present on current distributions); the AppImage brings everything along.',
      'download.fine': [
        'Each release also contains ',
        code('SHA256SUMS.txt'),
        ' to check the download (',
        code('sha256sum -c SHA256SUMS.txt'),
        '). Prefer to build it yourself? Clone the repository and run ',
        code('pnpm install'),
        ' and ',
        code('pnpm tauri build'),
        '.',
      ],

      'faq.title': 'Questions',
      'faq.q1': 'How big can a file be?',
      'faq.a1':
        'Up to 4 GB. The text is kept in memory as a rope, so you need roughly the file’s size in RAM; everything else – drawing, searching, colouring – only looks at what is needed.',
      'faq.q2': 'Is it an IDE?',
      'faq.a2':
        'No. There is no project view, no language server, no plugin store. editlicious is for reading and editing text quickly – logs, data, configuration, notes and code.',
      'faq.q3': 'Why “editlicious”?',
      'faq.a3': [
        em('Editor'),
        ' plus ',
        em('delicious'),
        '. The first editlicious was a Java editor from 2013 that promised to be “tastier than chocolate”. This is its rewrite with Rust and Tauri, built around big files.',
      ],
      'faq.q4': 'Does it send anything anywhere?',
      'faq.a4':
        'No. No telemetry, no accounts, no update pings. The live demo on this site runs entirely in your browser as well.',
      'faq.q5': 'Can I change the shortcuts?',
      'faq.a5': [
        'Yes – put a ',
        code('keymap.json'),
        ' next to the settings. The shortcut list (',
        kbd('Ctrl/⌘ ⇧ K'),
        ') shows what is active.',
      ],
      'faq.q6': 'Which licence?',
      'faq.a6': [
        'MIT. The source is on ',
        link(REPO_URL, 'GitHub'),
        '; issues and ideas are welcome.',
      ],

      'footer.by': 'by Marc Kronberg',
      'footer.navAria': 'More',
      'footer.source': 'Source',
      'footer.demo': 'Live demo',
      'footer.imprint': 'Imprint & privacy',
      'footer.fine':
        'This page sets no cookies, loads nothing from other servers and works without JavaScript (a small local script switches the language). The wordmark uses the Yellowtail typeface by Astigmatic (Apache License 2.0).',

      'demo.h1': 'editlicious – live demo in your browser',
      'demo.sample': 'Example',
      'demo.big': '1,000,000 lines',
      'demo.long': 'One 5,000,000-character line',
      'demo.wrap': 'Wrap',
      'demo.language': 'Language',
      'demo.plainText': 'Plain text',
      'demo.findPlaceholder': 'Find (Enter: next)',
      'demo.findAria': 'Find',
      'demo.suggestAria': 'Suggestions',
      'demo.inputAria': 'Text editor',
      'demo.footer': [
        'The same Rust engine as the desktop app, compiled to WebAssembly – it runs only in this tab, nothing is uploaded. The app adds files, search & replace, sorting, colour schemes and much more: ',
        link(DEMO_DOWNLOAD_URL, 'get editlicious'),
        '.',
      ],

      'embed.h1': '<editlicious-editor> – embedded',
      'embed.intro':
        'Three independent editors on one page, one shared engine (WebAssembly in a worker).',
      'embed.readOnly': 'read-only',
      'embed.millionLines': '1 million lines',
      'embed.longLine': '5 million characters in one line',
      'embed.c.desc': [
        strong('C'),
        ' SQL · ',
        code('scheme="none"'),
        ', colours from the page',
      ],
      'embed.themeDay': 'page theme: day',
      'embed.themeDusk': 'page theme: dusk',
      'embed.slowProvider': 'provider takes 2 s',
      'embed.manyMarkers': '100 000 markers',
      'embed.logAria': 'Event log',
    },

    de: {
      'common.languageLabel': 'Seitensprache',
      'common.backHomeAria': 'Zurück zur editlicious-Startseite',

      'meta.home.title': 'editlicious – der ruhige Texteditor für riesige Dateien, für macOS, Windows und Linux',
      'meta.home.description':
        'editlicious öffnet Dateien mit Millionen Zeilen und Zeilen mit Millionen Zeichen im Handumdrehen – ein ruhiger, tastaturzentrierter Texteditor für macOS, Windows und Linux. Frei und Open Source (MIT).',
      'meta.home.ogTitle': 'editlicious – leckerer als Schokolade',
      'meta.home.ogDescription':
        'Der ruhige Texteditor für riesige Dateien. Millionen Zeilen, Zeilen mit Millionen Zeichen, tastaturzentriert. macOS, Windows, Linux – frei und Open Source.',
      'meta.demo.title': 'editlicious – Engine im Browser ausprobieren',
      'meta.demo.description':
        'Die Editor-Engine von editlicious als WebAssembly: tippen, markieren, eine Datei mit einer Million Zeilen oder eine Zeile mit fünf Millionen Zeichen öffnen – direkt im Browser.',
      'meta.embed.title': 'editlicious – eingebettet',
      'meta.embed.description':
        'Drei unabhängige editlicious-editor-Webkomponenten auf einer Seite mit einer gemeinsamen WebAssembly-Engine im Worker.',

      'home.skip': 'Zu den Funktionen springen',
      'hero.kicker': 'Texteditor · macOS · Windows · Linux',
      'hero.h1': 'Der ruhige Editor für riesige Dateien.',
      'hero.pitch':
        'Millionen Zeilen, Zeilen mit Millionen Zeichen – editlicious öffnet sie im Handumdrehen und bleibt beim Arbeiten angenehm ruhig. Auf dem Bildschirm steht fast nur dein Text; alles andere ist einen Tastendruck entfernt. Immer noch leckerer als Schokolade.',
      'hero.download': 'Herunterladen',
      'hero.tryBrowser': 'Im Browser ausprobieren',
      'hero.note': [
        'Frei und Open Source (MIT), für macOS, Windows und Linux (',
        link(RELEASES_URL, 'GitHub Releases'),
        ').',
      ],
      'hero.shotAlt':
        'editlicious mit einer Rust-Datei: Syntaxfarben, Einrückungslinien, Suchleiste mit „6 von 20“ Treffern, Markierungen für jeden Treffer in der Scrollleiste und eine ruhige Statusleiste mit Zeile, Spalte, Sprache, Kodierung und Zeilenende',

      'numbers.aria': 'Gemessene Geschwindigkeit',
      'numbers.open.val': '1,6 s',
      'numbers.open.desc': 'um eine 1-GB-Datei mit 10 Millionen Zeilen zu öffnen',
      'numbers.jump.val': '5 ms',
      'numbers.jump.desc': 'für den Sprung von der ersten zur letzten Zeile',
      'numbers.long.val': '100\u00a0MB',
      'numbers.long.desc': 'in einer einzigen Zeile – öffnet in 0,1 s, Tippen am Ende bleibt verzögerungsfrei',
      'numbers.replace.val': '0,4 s',
      'numbers.replace.desc': 'um 10.000 Treffer in dieser 1-GB-Datei zu ersetzen',
      'numbers.fine': [
        'Gemessen mit Release-Builds der Engine auf einem kleinen Linux-Rechner mit zwei Kernen (siehe ',
        link(ARCH_URL, 'docs/architecture.md'),
        '). Dateien bis 4 GB.',
      ],

      'big.title': 'Große Dateien sind der Normalfall',
      'big.lead':
        'Logdateien, Datenabzüge, minifiziertes JSON: editlicious lädt nie mehr auf den Bildschirm, als du gerade siehst. Der Text liegt in einem Rope in der Rust-Engine; das Fenster bekommt nur die sichtbaren Zeilen.',
      'big.million.h3': 'Eine Million Zeilen? Einfach öffnen.',
      'big.million.p':
        'Die Datei fließt mit einer abbrechbaren Fortschrittsanzeige ein, die Kodierung wird unterwegs erkannt (UTF-8, UTF-16 mit BOM sowie klassische Codepages), und du kannst schon lesen, während große Dateien noch für Farben indiziert werden.',
      'big.million.li1': ['Sofort zu jeder Zeile springen – ', kbd('Ctrl/⌘ G'), ' / ', kbd('⌘ L')],
      'big.million.li2':
        'Die Suche läuft blockweise über Zeilen; das Zählen einer Million Treffer passiert im Hintergrund',
      'big.million.li3':
        'Kopieren, Sortieren und Ersetzen schicken niemals die ganze Datei durch die Benutzeroberfläche',
      'big.million.find': 'Suchen',
      'big.million.replace': 'Ersetzen',
      'big.million.alt':
        'Eine Logdatei mit 1.000.001 Zeilen und 69,2 MB in einem dunklen Farbschema, zu Zeile 500.000 gescrollt, mit den Logstufen INFO, WARN, ERROR und DEBUG in eigenen Farben',
      'big.long.h3': 'Endlose Zeilen, umgebrochen oder nicht',
      'big.long.p1': [
        'Eine Zeile mit zehn Millionen Zeichen wird als Ausschnitt gezeigt – seitliches Scrollen kostet Mikrosekunden. Mit ',
        kbd('Alt Z'),
        ' schaltest du den Zeilenumbruch ein, sodass normale Zeilen an Wortgrenzen umbrechen; Pfeiltasten, Bild auf/ab und Maus bewegen sich dann zeilenweise.',
      ],
      'big.long.p2':
        'Zeilen mit mehr als 10.000 Zeichen bleiben absichtlich ungebrochen, damit eine minifizierte Datei niemals zu einer Wand aus Umbruchzeilen wird.',
      'big.long.alt':
        'Zeilenumbruch im warmen Farbschema „sand“: lange Textzeilen brechen an Wortgrenzen um, die Zeilennummern bleiben an der ersten Teilzeile, die Statusleiste zeigt „Wrap“',

      'calm.title': 'Ruhig auf dem Bildschirm, schnell auf den Tasten',
      'calm.lead': [
        'Keine Werkzeugleisten, keine Seitenpanels. Die Menüleiste erscheint auf Druck von ',
        kbd('Alt'),
        ', die Tabs beim Öffnen einer zweiten Datei, und ',
        kbd('F1'),
        ' blendet alles außer dem Text aus.',
      ],
      'calm.cmd.h3': 'Jede Funktion ist ein Befehl',
      'calm.cmd.p': [
        'Die Befehlspalette (',
        kbd('Ctrl/⌘ ⇧ P'),
        ') findet jeden Befehl nach Namen und zeigt sein Tastenkürzel. ',
        kbd('Ctrl/⌘ ⇧ K'),
        ' listet alle Kürzel auf; eine kleine ',
        code('keymap.json'),
        ' passt sie an.',
      ],
      'calm.cmd.li1': [
        'Mehrere Cursor: ',
        kbd('Ctrl/⌘ D'),
        ' fügt die nächste Fundstelle hinzu, ',
        kbd('Alt'),
        '-Klick setzt einen weiteren Cursor',
      ],
      'calm.cmd.li2': [
        'Spaltenauswahl per ',
        kbd('Alt'),
        '-Ziehen oder ',
        kbd('Alt ⇧'),
        ' + Pfeiltasten (',
        kbd('⌘ ⌥ ⇧'),
        ' auf dem Mac)',
      ],
      'calm.cmd.li3':
        'Zeilen sortieren, Duplikate entfernen, Groß-/Kleinschreibung ändern, Zeilen verschieben, verbinden, duplizieren und auskommentieren',
      'calm.cmd.li4':
        'Bis zu zehn Wörter in zehn Farben markieren – die Markierungen erscheinen auch in der Scrollleiste',
      'calm.cmd.alt':
        'Die Befehlspalette über einer Rust-Datei: die Eingabe „line“ listet Befehle wie Zeilen löschen, Zeilen duplizieren, Gehe zu Zeile, Zeilen verbinden, Zeilenenden, Zeilen verschieben und Zeilen sortieren samt Tastenkürzeln',
      'calm.lang.h3': 'Deine Schrift, deine Farben, deine Sprache',
      'calm.lang.p1': [
        'Wähle jede Festbreitenschrift und -größe (',
        kbd('Ctrl/⌘ +'),
        ' / ',
        kbd('−'),
        ' / ',
        kbd('0'),
        '), Tabs oder Leerzeichen, absolute oder relative Zeilennummern, Einrückungslinien. Dreizehn Farbschemata von hellem Papier bis zum Bernstein-Terminal – oder dem System folgend – per Vorschau (',
        kbd('⇧F12'),
        ') wählen oder mit ',
        kbd('F12'),
        ' durchschalten.',
      ],
      'calm.lang.p2': [
        'Die gesamte Oberfläche spricht ',
        ...langList(' und '),
        ' und folgt deinem System. Einstellungen greifen sofort; es gibt keinen „OK“-Knopf zum Vergessen.',
      ],
      'calm.lang.alt':
        'Der Einstellungsdialog: Sprache, Zeilenende neuer Dateien, letzte Sitzung wieder öffnen, Schrift, Schriftgröße, Tabweite, Einrücken mit, Zeilennummern, Einrückungslinien, aktuelle Zeile, Tabs als Pfeile, Zeilenumbruch und Scrollleisten-Markierungen',

      'cards.syntax.h3': 'Syntaxfarben',
      'cards.syntax.p':
        'Sublime-/TextMate-Grammatiken für mehr als 70 Sprachen inklusive Logdateien und INI – immer nur für den sichtbaren Ausschnitt berechnet.',
      'cards.encoding.h3': 'Kodierungen & Zeilenenden',
      'cards.encoding.p':
        'Direkt in der Statusleiste sichtbar; ein Klick liest eine Datei in einer anderen Kodierung neu ein, konvertiert sie oder wandelt alle Zeilenumbrüche in LF, CRLF oder CR um.',
      'cards.saving.h3': 'Speichern ist heilig',
      'cards.saving.p':
        'Atomares Schreiben, Dateirechte und Symlinks bleiben erhalten, nichts wird halb geschrieben. Kodierung, BOM und Zeilenenden bleiben wie zuvor.',
      'cards.html.h3': 'Als HTML kopieren',
      'cards.html.p':
        'Code samt Farben in E-Mails und Folien einfügen – mit oder ohne Zeilennummern.',
      'cards.disk.h3': 'Auf Platte geändert?',
      'cards.disk.p':
        'editlicious bemerkt Änderungen und lädt neu – oder fragt zuerst nach, wenn ungespeicherte Änderungen vorliegen.',
      'cards.session.h3': 'Macht weiter, wo du warst',
      'cards.session.p':
        'Geöffnete Dateien, Cursor- und Scrollposition kehren beim nächsten Start zurück.',

      'demoBanner.title': 'Probiere die Engine direkt hier aus',
      'demoBanner.p':
        'Die Editor-Engine ist komplett ohne Oberflächencode in Rust geschrieben – deshalb läuft sie auch als WebAssembly im Browser. Tippe, markiere, setze mehrere Cursor oder lade eine Million Zeilen oder eine einzelne Zeile mit fünf Millionen Zeichen direkt in diesem Tab.',
      'demoBanner.cta': 'Live-Demo öffnen',

      'keys.title': 'Hände an die Tastatur',
      'keys.lead': [kbd('Ctrl'), ' (Strg) unter Windows und Linux entspricht ', kbd('⌘'), ' auf dem Mac.'],
      'keys.files.h3': 'Dateien & Ansicht',
      'keys.files.openSave': 'Öffnen, speichern, speichern unter',
      'keys.files.nextPrev': 'Nächste / vorherige Datei',
      'keys.files.palette': 'Befehlspalette',
      'keys.files.zen': 'Alles außer dem Text ausblenden',
      'keys.files.nextScheme': 'Nächstes Farbschema',
      'keys.files.pickScheme': 'Farbschema auswählen',
      'keys.files.wrap': 'Lange Zeilen umbrechen',
      'keys.files.statusBar': 'Statusleiste',
      'keys.files.settings': 'Einstellungen',
      'keys.edit.h3': 'Bearbeiten',
      'keys.edit.find': 'Suchen, weiter, zurück',
      'keys.edit.nextOcc': 'Nächste Fundstelle als Cursor',
      'keys.edit.moveLines': 'Zeilen verschieben',
      'keys.edit.dupLines': 'Zeilen duplizieren',
      'keys.edit.comment': 'Zeilenkommentar umschalten',
      'keys.edit.format': 'JSON / XML formatieren',
      'calm.cmd.li5':
        'JSON und XML formatieren und verdichten – aus einer Zeile mit 100 MB werden lesbare Zeilen und wieder eine Zeile',
      'keys.edit.sort': 'Zeilen aufsteigend sortieren',
      'keys.edit.case': 'Groß- / Kleinschreibung',
      'keys.edit.mark': 'Wort farbig markieren',
      'keys.edit.copyHtml': 'Als HTML kopieren',

      'download.title': 'Herunterladen',
      'download.lead': [
        'Die aktuelle Version findest du bei ',
        link(RELEASES_URL, 'GitHub Releases'),
        '; die Pakete werden durch den öffentlichen Release-Workflow gebaut.',
      ],
      'download.th.system': 'System',
      'download.th.package': 'Paket bei GitHub Releases',
      'download.th.notes': 'Hinweise',
      'download.mac.arch': 'Apple Silicon und Intel',
      'download.mac.notes':
        'Öffnet Textdateien aus dem Finder („Öffnen mit“). Mit einer Apple Developer ID signiert und von Apple notarisiert.',
      'download.win.setup': 'Setup',
      'download.win.notes':
        'Nutzt die in Windows enthaltene WebView2. Noch nicht signiert: SmartScreen → Weitere Informationen → Trotzdem ausführen.',
      'download.linux.notes':
        'Benötigt WebKitGTK 4.1 (auf aktuellen Distributionen vorhanden); das AppImage bringt alles mit.',
      'download.fine': [
        'Jedes Release enthält außerdem ',
        code('SHA256SUMS.txt'),
        ' zum Prüfen des Downloads (',
        code('sha256sum -c SHA256SUMS.txt'),
        '). Lieber selbst bauen? Repository klonen und ',
        code('pnpm install'),
        ' sowie ',
        code('pnpm tauri build'),
        ' ausführen.',
      ],

      'faq.title': 'Fragen',
      'faq.q1': 'Wie groß darf eine Datei sein?',
      'faq.a1':
        'Bis zu 4 GB. Der Text liegt als Rope im Speicher, du brauchst also grob die Dateigröße im Arbeitsspeicher; alles andere – Zeichnen, Suchen, Färben – schaut nur auf den benötigten Teil.',
      'faq.q2': 'Ist das eine IDE?',
      'faq.a2':
        'Nein. Es gibt keine Projektansicht, keinen Language Server und keinen Plugin-Store. editlicious ist zum schnellen Lesen und Bearbeiten von Text gedacht – Logs, Daten, Konfigurationen, Notizen und Code.',
      'faq.q3': 'Warum „editlicious“?',
      'faq.a3': [
        em('Editor'),
        ' plus ',
        em('delicious'),
        '. Das erste editlicious war ein Java-Editor von 2013 mit dem Versprechen „tastier than chocolate“. Dies ist die Neuauflage in Rust und Tauri, gebaut rund um große Dateien.',
      ],
      'faq.q4': 'Sendet es irgendetwas nach draußen?',
      'faq.a4':
        'Nein. Keine Telemetrie, keine Konten, keine Update-Pings. Auch die Live-Demo auf dieser Seite läuft komplett in deinem Browser.',
      'faq.q5': 'Kann ich die Tastenkürzel ändern?',
      'faq.a5': [
        'Ja – lege einfach eine ',
        code('keymap.json'),
        ' neben die Einstellungen. Die Kürzelliste (',
        kbd('Ctrl/⌘ ⇧ K'),
        ') zeigt an, was aktiv ist.',
      ],
      'faq.q6': 'Welche Lizenz?',
      'faq.a6': [
        'MIT. Der Quelltext liegt auf ',
        link(REPO_URL, 'GitHub'),
        '; Fehlerberichte und Ideen sind willkommen.',
      ],

      'footer.by': 'von Marc Kronberg',
      'footer.navAria': 'Mehr',
      'footer.source': 'Quelltext',
      'footer.demo': 'Live-Demo',
      'footer.imprint': 'Impressum & Datenschutz',
      'footer.fine':
        'Diese Seite setzt keine Cookies, lädt nichts von fremden Servern und funktioniert ohne JavaScript (ein kleines lokales Skript schaltet die Sprache um). Der Schriftzug nutzt die Schriftart Yellowtail von Astigmatic (Apache-Lizenz 2.0).',

      'demo.h1': 'editlicious – Live-Demo im Browser',
      'demo.sample': 'Beispiel',
      'demo.big': '1.000.000 Zeilen',
      'demo.long': 'Eine Zeile mit 5.000.000 Zeichen',
      'demo.wrap': 'Umbruch',
      'demo.language': 'Sprache',
      'demo.plainText': 'Klartext',
      'demo.findPlaceholder': 'Suchen (Enter: weiter)',
      'demo.findAria': 'Suchen',
      'demo.suggestAria': 'Vorschläge',
      'demo.inputAria': 'Texteditor',
      'demo.footer': [
        'Dieselbe Rust-Engine wie in der Desktop-App, kompiliert zu WebAssembly – läuft nur in diesem Tab, nichts wird hochgeladen. Die App ergänzt Dateien, Suchen & Ersetzen, Sortieren, Farbschemata und vieles mehr: ',
        link(DEMO_DOWNLOAD_URL, 'editlicious herunterladen'),
        '.',
      ],

      'embed.h1': '<editlicious-editor> – eingebettet',
      'embed.intro':
        'Drei unabhängige Editoren auf einer Seite, eine gemeinsame Engine (WebAssembly in einem Worker).',
      'embed.readOnly': 'schreibgeschützt',
      'embed.millionLines': '1 Million Zeilen',
      'embed.longLine': '5 Millionen Zeichen in einer Zeile',
      'embed.c.desc': [
        strong('C'),
        ' SQL · ',
        code('scheme="none"'),
        ', Farben von der Seite',
      ],
      'embed.themeDay': 'Seitenthema: Tag',
      'embed.themeDusk': 'Seitenthema: Dämmerung',
      'embed.slowProvider': 'Provider braucht 2 s',
      'embed.manyMarkers': '100 000 Markierungen',
      'embed.logAria': 'Ereignisprotokoll',
    },

    fr: {
      'common.languageLabel': 'Langue du site',
      'common.backHomeAria': 'Retour à la page d’accueil d’editlicious',

      'meta.home.title': 'editlicious – l’éditeur de texte calme pour fichiers gigantesques, sur macOS, Windows et Linux',
      'meta.home.description':
        'editlicious ouvre en un clin d’œil des fichiers de millions de lignes et des lignes de millions de caractères – un éditeur discret centré sur le clavier pour macOS, Windows et Linux. Gratuit et open source (MIT).',
      'meta.home.ogTitle': 'editlicious – plus savoureux que le chocolat',
      'meta.home.ogDescription':
        'L’éditeur de texte calme pour fichiers gigantesques. Millions de lignes, lignes de millions de caractères, pensé pour le clavier. macOS, Windows, Linux – gratuit et open source.',
      'meta.demo.title': 'editlicious – essayer le moteur dans votre navigateur',
      'meta.demo.description':
        'Le moteur d’édition d’editlicious compilé en WebAssembly : saisissez, sélectionnez, ouvrez un fichier d’un million de lignes ou une ligne de cinq millions de caractères directement dans votre navigateur.',
      'meta.embed.title': 'editlicious – intégré',
      'meta.embed.description':
        'Trois composants web editlicious-editor indépendants sur une même page partageant un seul moteur WebAssembly dans un worker.',

      'home.skip': 'Aller aux fonctionnalités',
      'hero.kicker': 'Éditeur de texte · macOS · Windows · Linux',
      'hero.h1': 'L’éditeur calme pour les fichiers gigantesques.',
      'hero.pitch':
        'Des millions de lignes, des lignes de millions de caractères – editlicious les ouvre en un clin d’œil et reste discret pendant que vous travaillez. Presque rien à l’écran sinon votre texte ; tout le reste est à une touche près. Toujours plus savoureux que le chocolat.',
      'hero.download': 'Télécharger',
      'hero.tryBrowser': 'Essayer dans le navigateur',
      'hero.note': [
        'Gratuit et open source (MIT), pour macOS, Windows et Linux (',
        link(RELEASES_URL, 'GitHub Releases'),
        ').',
      ],
      'hero.shotAlt':
        'editlicious avec un fichier Rust : coloration syntaxique, repères d’indentation, barre de recherche avec « 6 sur 20 » correspondances, repères dans la barre de défilement et barre d’état discrète indiquant ligne, colonne, langage, encodage et fin de ligne',

      'numbers.aria': 'Performances mesurées',
      'numbers.open.val': '1,6 s',
      'numbers.open.desc': 'pour ouvrir un fichier de 1 Go comptant 10 millions de lignes',
      'numbers.jump.val': '5 ms',
      'numbers.jump.desc': 'pour sauter de la première à la dernière ligne',
      'numbers.long.val': '100\u00a0Mo',
      'numbers.long.desc': 'sur une seule ligne – ouverture en 0,1 s, la saisie à la fin reste instantanée',
      'numbers.replace.val': '0,4 s',
      'numbers.replace.desc': 'pour remplacer 10 000 occurrences dans ce fichier de 1 Go',
      'numbers.fine': [
        'Mesuré avec des versions release du moteur sur une petite machine Linux bicœur (voir ',
        link(ARCH_URL, 'docs/architecture.md'),
        '). Fichiers jusqu’à 4 Go.',
      ],

      'big.title': 'Les gros fichiers sont le cas normal',
      'big.lead':
        'Journaux, exports de données, JSON minifié : editlicious n’affiche jamais plus que ce que vous voyez. Le texte vit dans une corde (rope) au sein du moteur Rust ; la fenêtre ne reçoit que les lignes visibles.',
      'big.million.h3': 'Un million de lignes ? Ouvrez-le simplement.',
      'big.million.p':
        'Le fichier arrive en continu avec une barre de progression annulable, l’encodage est détecté au vol (UTF-8, UTF-16 avec BOM, anciens jeux de caractères) et vous pouvez lire pendant que les gros fichiers sont encore indexés pour la coloration.',
      'big.million.li1': ['Aller instantanément à n’importe quelle ligne – ', kbd('Ctrl/⌘ G'), ' / ', kbd('⌘ L')],
      'big.million.li2':
        'La recherche parcourt des blocs de lignes ; le comptage d’un million d’occurrences se fait en arrière-plan',
      'big.million.li3':
        'Copier, trier et remplacer ne font jamais transiter tout le fichier par l’interface',
      'big.million.find': 'Rechercher',
      'big.million.replace': 'Remplacer',
      'big.million.alt':
        'Un fichier journal de 1 000 001 lignes et 69,2 Mo dans un thème sombre, défilé jusqu’à la ligne 500 000, avec les niveaux INFO, WARN, ERROR et DEBUG chacun dans sa couleur',
      'big.long.h3': 'Des lignes sans fin, avec ou sans retour à la ligne',
      'big.long.p1': [
        'Une ligne de dix millions de caractères s’affiche comme une fenêtre sur ce qui tient à l’écran – le défilement horizontal ne prend que quelques microsecondes. Activez le retour à la ligne avec ',
        kbd('Alt Z'),
        ' pour couper les lignes normales aux limites des mots ; flèches, Page préc./suiv. et souris suivent alors les rangées.',
      ],
      'big.long.p2':
        'Les lignes dépassant 10 000 caractères restent volontairement sur une seule ligne, pour qu’un fichier minifié ne devienne jamais un mur de texte.',
      'big.long.alt':
        'Retour à la ligne dans le thème chaleureux « sand » : les longues lignes se coupent aux limites des mots, les numéros restent sur la première rangée et la barre d’état indique « Wrap »',

      'calm.title': 'Calme à l’écran, vif au clavier',
      'calm.lead': [
        'Pas de barres d’outils, pas de panneaux latéraux. La barre de menus apparaît quand vous appuyez sur ',
        kbd('Alt'),
        ', les onglets dès qu’un second fichier est ouvert, et ',
        kbd('F1'),
        ' masque tout sauf le texte.',
      ],
      'calm.cmd.h3': 'Chaque fonction est une commande',
      'calm.cmd.p': [
        'La palette de commandes (',
        kbd('Ctrl/⌘ ⇧ P'),
        ') retrouve chaque action par son nom et affiche son raccourci. ',
        kbd('Ctrl/⌘ ⇧ K'),
        ' liste tous les raccourcis ; un petit fichier ',
        code('keymap.json'),
        ' permet de les personnaliser.',
      ],
      'calm.cmd.li1': [
        'Curseurs multiples : ',
        kbd('Ctrl/⌘ D'),
        ' ajoute l’occurrence suivante, ',
        kbd('Alt'),
        '-clic ajoute un curseur',
      ],
      'calm.cmd.li2': [
        'Sélection en colonne par ',
        kbd('Alt'),
        '-glisser ou ',
        kbd('Alt ⇧'),
        ' + flèches (',
        kbd('⌘ ⌥ ⇧'),
        ' sur Mac)',
      ],
      'calm.cmd.li3':
        'Trier, dédoublonner, changer la casse, déplacer, joindre et dupliquer des lignes, commenter ou décommenter',
      'calm.cmd.li4':
        'Marquer jusqu’à dix mots en dix couleurs – les marques apparaissent aussi dans la barre de défilement',
      'calm.cmd.alt':
        'La palette de commandes au-dessus d’un fichier Rust : saisir « line » affiche des commandes telles que supprimer, dupliquer, aller à la ligne, joindre, fins de ligne, déplacer et trier les lignes avec leurs raccourcis',
      'calm.lang.h3': 'Votre police, vos couleurs, votre langue',
      'calm.lang.p1': [
        'Choisissez n’importe quelle police à chasse fixe et sa taille (',
        kbd('Ctrl/⌘ +'),
        ' / ',
        kbd('−'),
        ' / ',
        kbd('0'),
        '), tabulations ou espaces, numéros de ligne absolus ou relatifs, repères d’indentation. Treize thèmes du papier clair au terminal ambre – ou celui du système – choisissez-les par vignettes (',
        kbd('⇧F12'),
        ') ou passez au suivant avec ',
        kbd('F12'),
        '.',
      ],
      'calm.lang.p2': [
        'Toute l’interface parle ',
        ...langList(' et '),
        ' et suit la langue du système. Les réglages s’appliquent aussitôt ; aucun bouton « OK » à oublier.',
      ],
      'calm.lang.alt':
        'Boîte de dialogue des réglages : langue, fin de ligne des nouveaux fichiers, rouvrir la dernière session, police, taille, largeur de tabulation, indentation, numéros de ligne, repères, ligne courante, tabulations en flèches, retour à la ligne et marques de défilement',

      'cards.syntax.h3': 'Coloration syntaxique',
      'cards.syntax.p':
        'Les grammaires Sublime/TextMate pour plus de 70 langages, journaux et INI compris – calculée uniquement pour la partie visible.',
      'cards.encoding.h3': 'Encodages et fins de ligne',
      'cards.encoding.p':
        'Affichés dans la barre d’état ; un clic relit le fichier dans un autre encodage, le convertit ou change tous les sauts de ligne en LF, CRLF ou CR.',
      'cards.saving.h3': 'L’enregistrement est sacré',
      'cards.saving.p':
        'Écriture atomique, permissions et liens symboliques préservés, rien n’est écrit à moitié. Encodage, BOM et fins de ligne restent intacts.',
      'cards.html.h3': 'Copier en HTML',
      'cards.html.p':
        'Collez du code coloré dans vos e-mails et présentations – avec ou sans numéros de ligne.',
      'cards.disk.h3': 'Modifié sur le disque ?',
      'cards.disk.p':
        'editlicious le détecte et recharge – ou demande d’abord si vous avez des modifications non enregistrées.',
      'cards.session.h3': 'Reprend là où vous étiez',
      'cards.session.p':
        'Fichiers ouverts, position du curseur et défilement reviennent au démarrage suivant.',

      'demoBanner.title': 'Essayez le moteur ici même',
      'demoBanner.p':
        'Le moteur d’édition est écrit en Rust sans aucun code d’interface – il tourne donc aussi dans le navigateur en WebAssembly. Saisissez, sélectionnez, ajoutez des curseurs ou chargez un million de lignes ou une ligne de cinq millions de caractères dans cet onglet.',
      'demoBanner.cta': 'Ouvrir la démo en direct',

      'keys.title': 'Les mains sur le clavier',
      'keys.lead': [kbd('Ctrl'), ' sous Windows et Linux correspond à ', kbd('⌘'), ' sur Mac.'],
      'keys.files.h3': 'Fichiers et affichage',
      'keys.files.openSave': 'Ouvrir, enregistrer, enregistrer sous',
      'keys.files.nextPrev': 'Fichier suivant / précédent',
      'keys.files.palette': 'Palette de commandes',
      'keys.files.zen': 'Tout masquer sauf le texte',
      'keys.files.nextScheme': 'Thème de couleurs suivant',
      'keys.files.pickScheme': 'Choisir un thème de couleurs',
      'keys.files.wrap': 'Retour à la ligne automatique',
      'keys.files.statusBar': 'Barre d’état',
      'keys.files.settings': 'Réglages',
      'keys.edit.h3': 'Édition',
      'keys.edit.find': 'Rechercher, suivant, précédent',
      'keys.edit.nextOcc': 'Occurrence suivante comme curseur',
      'keys.edit.moveLines': 'Déplacer les lignes',
      'keys.edit.dupLines': 'Dupliquer les lignes',
      'keys.edit.comment': 'Commenter / décommenter la ligne',
      'keys.edit.format': 'Mettre en forme JSON / XML',
      'calm.cmd.li5':
        'Mettre en forme et compacter JSON et XML – une ligne de 100 Mo devient des lignes lisibles, puis de nouveau une seule',
      'keys.edit.sort': 'Trier les lignes (croissant)',
      'keys.edit.case': 'Majuscules / minuscules',
      'keys.edit.mark': 'Surligner le mot en couleur',
      'keys.edit.copyHtml': 'Copier en HTML',

      'download.title': 'Télécharger',
      'download.lead': [
        'Téléchargez la dernière version sur ',
        link(RELEASES_URL, 'GitHub Releases'),
        ' ; les paquets sont produits par le workflow public de publication.',
      ],
      'download.th.system': 'Système',
      'download.th.package': 'Paquet sur GitHub Releases',
      'download.th.notes': 'Notes',
      'download.mac.arch': 'Apple Silicon et Intel',
      'download.mac.notes':
        'Ouvre les fichiers texte depuis le Finder (« Ouvrir avec »). Signé avec un Apple Developer ID et notarisé par Apple.',
      'download.win.setup': 'installeur',
      'download.win.notes':
        'Utilise le WebView2 livré avec Windows. Pas encore signé : SmartScreen → Informations complémentaires → Exécuter quand même.',
      'download.linux.notes':
        'Requiert WebKitGTK 4.1 (présent sur les distributions récentes) ; l’AppImage inclut tout.',
      'download.fine': [
        'Chaque version contient aussi ',
        code('SHA256SUMS.txt'),
        ' pour vérifier le téléchargement (',
        code('sha256sum -c SHA256SUMS.txt'),
        '). Vous préférez compiler vous-même ? Clonez le dépôt puis lancez ',
        code('pnpm install'),
        ' et ',
        code('pnpm tauri build'),
        '.',
      ],

      'faq.title': 'Questions',
      'faq.q1': 'Quelle taille de fichier est supportée ?',
      'faq.a1':
        'Jusqu’à 4 Go. Le texte est conservé en mémoire sous forme de corde (rope), il faut donc environ la taille du fichier en RAM ; tout le reste – affichage, recherche, coloration – ne parcourt que le nécessaire.',
      'faq.q2': 'Est-ce un IDE ?',
      'faq.a2':
        'Non. Pas d’arborescence de projet, pas de serveur de langage, pas de boutique d’extensions. editlicious sert à lire et éditer du texte rapidement – journaux, données, configuration, notes et code.',
      'faq.q3': 'Pourquoi « editlicious » ?',
      'faq.a3': [
        em('Editor'),
        ' plus ',
        em('delicious'),
        '. Le premier editlicious était un éditeur Java de 2013 qui promettait d’être « tastier than chocolate ». Voici sa réécriture en Rust et Tauri, pensée pour les gros fichiers.',
      ],
      'faq.q4': 'Est-ce qu’il envoie quelque chose quelque part ?',
      'faq.a4':
        'Non. Pas de télémétrie, pas de compte, pas de vérification automatique de mise à jour. La démo sur ce site fonctionne également entièrement dans votre navigateur.',
      'faq.q5': 'Puis-je modifier les raccourcis ?',
      'faq.a5': [
        'Oui – placez un fichier ',
        code('keymap.json'),
        ' à côté des réglages. La liste des raccourcis (',
        kbd('Ctrl/⌘ ⇧ K'),
        ') montre ceux qui sont actifs.',
      ],
      'faq.q6': 'Quelle licence ?',
      'faq.a6': [
        'MIT. Le code source est sur ',
        link(REPO_URL, 'GitHub'),
        ' ; les retours et idées sont les bienvenus.',
      ],

      'footer.by': 'par Marc Kronberg',
      'footer.navAria': 'Plus',
      'footer.source': 'Code source',
      'footer.demo': 'Démo en direct',
      'footer.imprint': 'Mentions légales et confidentialité',
      'footer.fine':
        'Cette page ne dépose aucun cookie, ne charge rien depuis d’autres serveurs et fonctionne sans JavaScript (un petit script local change la langue). Le logotype utilise la police Yellowtail d’Astigmatic (licence Apache 2.0).',

      'demo.h1': 'editlicious – démo en direct dans le navigateur',
      'demo.sample': 'Exemple',
      'demo.big': '1 000 000 de lignes',
      'demo.long': 'Une ligne de 5 000 000 de caractères',
      'demo.wrap': 'Retour à la ligne',
      'demo.language': 'Langage',
      'demo.plainText': 'Texte brut',
      'demo.findPlaceholder': 'Rechercher (Entrée : suivant)',
      'demo.findAria': 'Rechercher',
      'demo.suggestAria': 'Suggestions',
      'demo.inputAria': 'Éditeur de texte',
      'demo.footer': [
        'Le même moteur Rust que l’application de bureau, compilé en WebAssembly – tout tourne dans cet onglet, rien n’est envoyé. L’application ajoute les fichiers, rechercher et remplacer, le tri, les thèmes et bien plus : ',
        link(DEMO_DOWNLOAD_URL, 'obtenir editlicious'),
        '.',
      ],

      'embed.h1': '<editlicious-editor> – intégré',
      'embed.intro':
        'Trois éditeurs indépendants sur une même page, un seul moteur partagé (WebAssembly dans un worker).',
      'embed.readOnly': 'lecture seule',
      'embed.millionLines': '1 million de lignes',
      'embed.longLine': '5 millions de caractères sur une ligne',
      'embed.c.desc': [
        strong('C'),
        ' SQL · ',
        code('scheme="none"'),
        ', couleurs issues de la page',
      ],
      'embed.themeDay': 'thème de la page : jour',
      'embed.themeDusk': 'thème de la page : crépuscule',
      'embed.slowProvider': 'le fournisseur met 2 s',
      'embed.manyMarkers': '100 000 marqueurs',
      'embed.logAria': 'Journal des événements',
    },

    es: {
      'common.languageLabel': 'Idioma del sitio',
      'common.backHomeAria': 'Volver a la página principal de editlicious',

      'meta.home.title': 'editlicious – el editor de texto sereno para archivos enormes, para macOS, Windows y Linux',
      'meta.home.description':
        'editlicious abre archivos con millones de líneas y líneas con millones de caracteres en un instante – un editor tranquilo y pensado para el teclado en macOS, Windows y Linux. Gratis y de código abierto (MIT).',
      'meta.home.ogTitle': 'editlicious – más sabroso que el chocolate',
      'meta.home.ogDescription':
        'El editor de texto sereno para archivos enormes. Millones de líneas, líneas con millones de caracteres, pensado para el teclado. macOS, Windows, Linux – gratis y de código abierto.',
      'meta.demo.title': 'editlicious – prueba el motor en tu navegador',
      'meta.demo.description':
        'El motor de edición de editlicious compilado a WebAssembly: escribe, selecciona, abre un archivo con un millón de líneas o una línea con cinco millones de caracteres directamente en tu navegador.',
      'meta.embed.title': 'editlicious – integrado',
      'meta.embed.description':
        'Tres componentes web editlicious-editor independientes en una misma página compartiendo un único motor WebAssembly en un worker.',

      'home.skip': 'Ir a las funciones',
      'hero.kicker': 'Editor de texto · macOS · Windows · Linux',
      'hero.h1': 'El editor sereno para archivos enormes.',
      'hero.pitch':
        'Millones de líneas, líneas con millones de caracteres – editlicious los abre en un abrir y cerrar de ojos y se mantiene discreto mientras trabajas. Casi nada en pantalla salvo tu texto; todo lo demás está a una pulsación. Sigue siendo más sabroso que el chocolate.',
      'hero.download': 'Descargar',
      'hero.tryBrowser': 'Probar en el navegador',
      'hero.note': [
        'Gratis y de código abierto (MIT), para macOS, Windows y Linux (',
        link(RELEASES_URL, 'GitHub Releases'),
        ').',
      ],
      'hero.shotAlt':
        'editlicious con un archivo Rust: colores de sintaxis, guías de sangría, barra de búsqueda con «6 de 20» coincidencias, marcas para cada coincidencia en la barra de desplazamiento y una barra de estado discreta con línea, columna, lenguaje, codificación y fin de línea',

      'numbers.aria': 'Velocidad medida',
      'numbers.open.val': '1,6 s',
      'numbers.open.desc': 'para abrir un archivo de 1 GB con 10 millones de líneas',
      'numbers.jump.val': '5 ms',
      'numbers.jump.desc': 'para saltar de su primera a su última línea',
      'numbers.long.val': '100\u00a0MB',
      'numbers.long.desc': 'en una sola línea – abre en 0,1 s, escribir al final sigue siendo instantáneo',
      'numbers.replace.val': '0,4 s',
      'numbers.replace.desc': 'para reemplazar 10.000 coincidencias en ese archivo de 1 GB',
      'numbers.fine': [
        'Medido con compilaciones release del motor en un pequeño equipo Linux de dos núcleos (ver ',
        link(ARCH_URL, 'docs/architecture.md'),
        '). Archivos de hasta 4 GB.',
      ],

      'big.title': 'Los archivos grandes son el caso normal',
      'big.lead':
        'Archivos de registro, volcados de datos, JSON minificado: editlicious nunca carga en pantalla más de lo que puedes ver. El texto vive en un rope dentro de un motor en Rust; la ventana solo recibe las líneas visibles.',
      'big.million.h3': '¿Un millón de líneas? Solo ábrelo.',
      'big.million.p':
        'El archivo se carga en flujo con una barra de progreso cancelable, la codificación se detecta sobre la marcha (UTF-8, UTF-16 con BOM y páginas de códigos heredadas) y puedes empezar a leer mientras los archivos grandes aún se indexan para el resaltado.',
      'big.million.li1': ['Ir a cualquier línea al instante – ', kbd('Ctrl/⌘ G'), ' / ', kbd('⌘ L')],
      'big.million.li2':
        'La búsqueda recorre bloques de líneas; contar un millón de coincidencias ocurre en segundo plano',
      'big.million.li3':
        'Copiar, ordenar y reemplazar nunca envían el archivo completo por la interfaz',
      'big.million.find': 'Buscar',
      'big.million.replace': 'Reemplazar',
      'big.million.alt':
        'Un archivo de registro de 1.000.001 líneas y 69,2 MB en un tema oscuro, desplazado a la línea 500.000, con niveles INFO, WARN, ERROR y DEBUG en sus propios colores',
      'big.long.h3': 'Líneas interminables, ajustadas o no',
      'big.long.p1': [
        'Una línea de diez millones de caracteres se muestra como una ventana de lo que cabe – desplazarse horizontalmente cuesta microsegundos. Activa el ajuste de línea con ',
        kbd('Alt Z'),
        ' para que las líneas normales se dividan entre palabras; las flechas, Re/Av Pág y el ratón se mueven entonces por filas visuales.',
      ],
      'big.long.p2':
        'Las líneas de más de 10.000 caracteres quedan sin ajustar a propósito, para que un archivo minificado nunca se convierta en un muro de filas.',
      'big.long.alt':
        'Ajuste de línea en el cálido tema «sand»: las líneas largas se dividen por palabras, los números permanecen en la primera fila y la barra de estado indica «Wrap»',

      'calm.title': 'Tranquilo en pantalla, rápido en el teclado',
      'calm.lead': [
        'Sin barras de herramientas ni paneles laterales. La barra de menú aparece al pulsar ',
        kbd('Alt'),
        ', las pestañas al abrir un segundo archivo y ',
        kbd('F1'),
        ' oculta todo salvo el texto.',
      ],
      'calm.cmd.h3': 'Cada función es un comando',
      'calm.cmd.p': [
        'La paleta de comandos (',
        kbd('Ctrl/⌘ ⇧ P'),
        ') encuentra cualquiera por su nombre y muestra su atajo. ',
        kbd('Ctrl/⌘ ⇧ K'),
        ' lista todos los atajos; un pequeño archivo ',
        code('keymap.json'),
        ' permite cambiarlos.',
      ],
      'calm.cmd.li1': [
        'Varios cursores: ',
        kbd('Ctrl/⌘ D'),
        ' añade la siguiente coincidencia, ',
        kbd('Alt'),
        '-clic añade un cursor',
      ],
      'calm.cmd.li2': [
        'Selección en columna con ',
        kbd('Alt'),
        '-arrastrar o ',
        kbd('Alt ⇧'),
        ' + flechas (',
        kbd('⌘ ⌥ ⇧'),
        ' en Mac)',
      ],
      'calm.cmd.li3':
        'Ordenar, quitar duplicados, cambiar mayúsculas/minúsculas, mover, unir y duplicar líneas, alternar comentarios',
      'calm.cmd.li4':
        'Marcar hasta diez palabras en diez colores – las marcas también aparecen en la barra de desplazamiento',
      'calm.cmd.alt':
        'La paleta de comandos sobre un archivo Rust: escribir «line» lista comandos como eliminar líneas, duplicar líneas, ir a línea, unir líneas, fines de línea, mover líneas y ordenar líneas con su atajo',
      'calm.lang.h3': 'Tu fuente, tus colores, tu idioma',
      'calm.lang.p1': [
        'Elige cualquier fuente monoespaciada y tamaño (',
        kbd('Ctrl/⌘ +'),
        ' / ',
        kbd('−'),
        ' / ',
        kbd('0'),
        '), tabulaciones o espacios, números de línea absolutos o relativos, guías de sangría. Trece esquemas de color desde papel claro hasta terminal ámbar – o el del sistema – elígelos con miniaturas (',
        kbd('⇧F12'),
        ') o recórrelos con ',
        kbd('F12'),
        '.',
      ],
      'calm.lang.p2': [
        'Toda la interfaz habla ',
        ...langList(' y '),
        ' y sigue a tu sistema. Los ajustes se aplican al instante; no hay ningún botón «Aceptar» que olvidar.',
      ],
      'calm.lang.alt':
        'El diálogo de ajustes: idioma, fin de línea de nuevos archivos, reabrir última sesión, fuente, tamaño, ancho de tabulación, sangría, números de línea, guías, línea actual, tabulaciones como flechas, ajuste de línea y marcas en la barra de desplazamiento',

      'cards.syntax.h3': 'Colores de sintaxis',
      'cards.syntax.p':
        'Gramáticas de Sublime/TextMate para más de 70 lenguajes, incluidos archivos de registro e INI – calculadas solo para la parte visible.',
      'cards.encoding.h3': 'Codificaciones y fines de línea',
      'cards.encoding.p':
        'Visibles en la barra de estado; un clic reabre el archivo con otra codificación, lo convierte o cambia cada salto de línea a LF, CRLF o CR.',
      'cards.saving.h3': 'Guardar es sagrado',
      'cards.saving.p':
        'Escritura atómica, permisos y enlaces simbólicos conservados, nada queda a medias. Codificación, BOM y fines de línea se mantienen tal cual.',
      'cards.html.h3': 'Copiar como HTML',
      'cards.html.p':
        'Pega código con sus colores en correos y presentaciones – con o sin números de línea.',
      'cards.disk.h3': '¿Cambió en el disco?',
      'cards.disk.p':
        'editlicious lo detecta y recarga – o pregunta primero si tienes cambios sin guardar.',
      'cards.session.h3': 'Retoma donde lo dejaste',
      'cards.session.p':
        'Los archivos abiertos, el cursor y la posición de desplazamiento vuelven en el próximo inicio.',

      'demoBanner.title': 'Prueba el motor aquí mismo',
      'demoBanner.p':
        'El motor de edición está escrito en Rust sin nada de interfaz – por eso también funciona en el navegador como WebAssembly. Escribe, selecciona, añade cursores o carga un millón de líneas o una sola línea de cinco millones de caracteres en esta pestaña.',
      'demoBanner.cta': 'Abrir la demo interactiva',

      'keys.title': 'Manos al teclado',
      'keys.lead': [kbd('Ctrl'), ' en Windows y Linux equivale a ', kbd('⌘'), ' en Mac.'],
      'keys.files.h3': 'Archivos y vista',
      'keys.files.openSave': 'Abrir, guardar, guardar como',
      'keys.files.nextPrev': 'Archivo siguiente / anterior',
      'keys.files.palette': 'Paleta de comandos',
      'keys.files.zen': 'Ocultar todo salvo el texto',
      'keys.files.nextScheme': 'Siguiente esquema de color',
      'keys.files.pickScheme': 'Elegir esquema de color',
      'keys.files.wrap': 'Ajustar líneas largas',
      'keys.files.statusBar': 'Barra de estado',
      'keys.files.settings': 'Ajustes',
      'keys.edit.h3': 'Edición',
      'keys.edit.find': 'Buscar, siguiente, anterior',
      'keys.edit.nextOcc': 'Siguiente coincidencia como cursor',
      'keys.edit.moveLines': 'Mover líneas',
      'keys.edit.dupLines': 'Duplicar líneas',
      'keys.edit.comment': 'Alternar comentario de línea',
      'keys.edit.format': 'Dar formato a JSON / XML',
      'calm.cmd.li5':
        'Dar formato y compactar JSON y XML – una línea de 100 MB se convierte en líneas legibles y de nuevo en una sola',
      'keys.edit.sort': 'Ordenar líneas ascendente',
      'keys.edit.case': 'Mayúsculas / minúsculas',
      'keys.edit.mark': 'Marcar palabra con color',
      'keys.edit.copyHtml': 'Copiar como HTML',

      'download.title': 'Descargar',
      'download.lead': [
        'Descarga la última versión desde ',
        link(RELEASES_URL, 'GitHub Releases'),
        '; los paquetes los genera el flujo público de publicación.',
      ],
      'download.th.system': 'Sistema',
      'download.th.package': 'Paquete en GitHub Releases',
      'download.th.notes': 'Notas',
      'download.mac.arch': 'Apple Silicon e Intel',
      'download.mac.notes':
        'Abre archivos de texto desde Finder («Abrir con»). Firmada con un Apple Developer ID y notarizada por Apple.',
      'download.win.setup': 'instalador',
      'download.win.notes':
        'Usa el WebView2 incluido en Windows. Aún sin firma: SmartScreen → Más información → Ejecutar de todas formas.',
      'download.linux.notes':
        'Necesita WebKitGTK 4.1 (presente en distribuciones actuales); el AppImage ya lo incluye todo.',
      'download.fine': [
        'Cada versión incluye también ',
        code('SHA256SUMS.txt'),
        ' para verificar la descarga (',
        code('sha256sum -c SHA256SUMS.txt'),
        '). ¿Prefieres compilarlo tú? Clona el repositorio y ejecuta ',
        code('pnpm install'),
        ' y ',
        code('pnpm tauri build'),
        '.',
      ],

      'faq.title': 'Preguntas',
      'faq.q1': '¿Qué tamaño puede tener un archivo?',
      'faq.a1':
        'Hasta 4 GB. El texto se guarda en memoria como un rope, así que necesitas aproximadamente el tamaño del archivo en RAM; todo lo demás – dibujar, buscar, colorear – solo inspecciona lo necesario.',
      'faq.q2': '¿Es un IDE?',
      'faq.a2':
        'No. No hay vista de proyecto, ni servidor de lenguaje, ni tienda de complementos. editlicious sirve para leer y editar texto con rapidez – logs, datos, configuración, notas y código.',
      'faq.q3': '¿Por qué «editlicious»?',
      'faq.a3': [
        em('Editor'),
        ' más ',
        em('delicious'),
        '. El primer editlicious fue un editor en Java de 2013 que prometía ser «tastier than chocolate». Esta es su reescritura en Rust y Tauri, diseñada alrededor de archivos grandes.',
      ],
      'faq.q4': '¿Envía algún dato a algún sitio?',
      'faq.a4':
        'No. Sin telemetría, sin cuentas, sin comprobaciones de actualización. La demo interactiva de este sitio también se ejecuta por completo en tu navegador.',
      'faq.q5': '¿Puedo cambiar los atajos?',
      'faq.a5': [
        'Sí – coloca un archivo ',
        code('keymap.json'),
        ' junto a los ajustes. La lista de atajos (',
        kbd('Ctrl/⌘ ⇧ K'),
        ') muestra los que están activos.',
      ],
      'faq.q6': '¿Con qué licencia?',
      'faq.a6': [
        'MIT. El código fuente está en ',
        link(REPO_URL, 'GitHub'),
        '; los avisos de error y las ideas son bienvenidos.',
      ],

      'footer.by': 'por Marc Kronberg',
      'footer.navAria': 'Más',
      'footer.source': 'Código fuente',
      'footer.demo': 'Demo interactiva',
      'footer.imprint': 'Aviso legal y privacidad',
      'footer.fine':
        'Esta página no usa cookies, no carga nada de otros servidores y funciona sin JavaScript (un pequeño script local cambia el idioma). El logotipo usa la tipografía Yellowtail de Astigmatic (licencia Apache 2.0).',

      'demo.h1': 'editlicious – demo interactiva en tu navegador',
      'demo.sample': 'Ejemplo',
      'demo.big': '1.000.000 de líneas',
      'demo.long': 'Una línea de 5.000.000 de caracteres',
      'demo.wrap': 'Ajuste',
      'demo.language': 'Lenguaje',
      'demo.plainText': 'Texto sin formato',
      'demo.findPlaceholder': 'Buscar (Intro: siguiente)',
      'demo.findAria': 'Buscar',
      'demo.suggestAria': 'Sugerencias',
      'demo.inputAria': 'Editor de texto',
      'demo.footer': [
        'El mismo motor en Rust que la app de escritorio, compilado a WebAssembly – solo corre en esta pestaña, no se sube nada. La app añade archivos, buscar y reemplazar, ordenación, esquemas de color y mucho más: ',
        link(DEMO_DOWNLOAD_URL, 'conseguir editlicious'),
        '.',
      ],

      'embed.h1': '<editlicious-editor> – integrado',
      'embed.intro':
        'Tres editores independientes en una página, un único motor compartido (WebAssembly en un worker).',
      'embed.readOnly': 'solo lectura',
      'embed.millionLines': '1 millón de líneas',
      'embed.longLine': '5 millones de caracteres en una línea',
      'embed.c.desc': [
        strong('C'),
        ' SQL · ',
        code('scheme="none"'),
        ', colores desde la página',
      ],
      'embed.themeDay': 'tema de página: día',
      'embed.themeDusk': 'tema de página: ocaso',
      'embed.slowProvider': 'el proveedor tarda 2 s',
      'embed.manyMarkers': '100 000 marcadores',
      'embed.logAria': 'Registro de eventos',
    },

    pl: {
      'common.languageLabel': 'Język strony',
      'common.backHomeAria': 'Powrót na stronę główną editlicious',

      'meta.home.title': 'editlicious – spokojny edytor tekstu do ogromnych plików, dla macOS, Windows i Linuxa',
      'meta.home.description':
        'editlicious błyskawicznie otwiera pliki z milionami wierszy i wiersze z milionami znaków – cichy edytor stworzony z myślą o klawiaturze dla macOS, Windows i Linuxa. Darmowy i otwarty (MIT).',
      'meta.home.ogTitle': 'editlicious – smaczniejszy niż czekolada',
      'meta.home.ogDescription':
        'Spokojny edytor tekstu do ogromnych plików. Miliony wierszy, wiersze z milionami znaków, obsługa z klawiatury. macOS, Windows, Linux – darmowy i open source.',
      'meta.demo.title': 'editlicious – wypróbuj silnik w przeglądarce',
      'meta.demo.description':
        'Silnik edycji editlicious skompilowany do WebAssembly: pisz, zaznaczaj, otwórz plik z milionem wierszy lub jeden wiersz z pięcioma milionami znaków – prosto w przeglądarce.',
      'meta.embed.title': 'editlicious – osadzony',
      'meta.embed.description':
        'Trzy niezależne komponenty webowe editlicious-editor na jednej stronie współdzielące jeden silnik WebAssembly w workerze.',

      'home.skip': 'Przejdź do funkcji',
      'hero.kicker': 'Edytor tekstu · macOS · Windows · Linux',
      'hero.h1': 'Spokojny edytor do ogromnych plików.',
      'hero.pitch':
        'Miliony wierszy, wiersze z milionami znaków – editlicious otwiera je w mgnieniu oka i nie przeszkadza podczas pracy. Na ekranie nie ma prawie nic poza tekstem; cała reszta jest pod ręką na skrótach klawiszowych. Wciąż smaczniejszy niż czekolada.',
      'hero.download': 'Pobierz',
      'hero.tryBrowser': 'Wypróbuj w przeglądarce',
      'hero.note': [
        'Darmowy i otwarty (MIT), dla macOS, Windows i Linuxa (',
        link(RELEASES_URL, 'GitHub Releases'),
        ').',
      ],
      'hero.shotAlt':
        'editlicious z plikiem Rust: kolorowanie składni, linie wcięć, pasek wyszukiwania z „6 z 20” dopasowaniami, znaczniki każdego trafienia na pasku przewijania oraz spokojny pasek stanu z wierszem, kolumną, językiem, kodowaniem i końcem wiersza',

      'numbers.aria': 'Zmierzona szybkość',
      'numbers.open.val': '1,6 s',
      'numbers.open.desc': 'na otwarcie pliku 1 GB z 10 milionami wierszy',
      'numbers.jump.val': '5 ms',
      'numbers.jump.desc': 'na skok z pierwszego do ostatniego wiersza',
      'numbers.long.val': '100\u00a0MB',
      'numbers.long.desc': 'w jednym wierszu – otwiera się w 0,1 s, pisanie na jego końcu pozostaje natychmiastowe',
      'numbers.replace.val': '0,4 s',
      'numbers.replace.desc': 'na zamianę 10 000 dopasowań w tym pliku 1 GB',
      'numbers.fine': [
        'Zmierzone na kompilacjach release silnika na niewielkiej dwurdzeniowej maszynie z Linuxem (zob. ',
        link(ARCH_URL, 'docs/architecture.md'),
        '). Pliki do 4 GB.',
      ],

      'big.title': 'Duże pliki to tutaj norma',
      'big.lead':
        'Logi, zrzuty danych, zminifikowany JSON: editlicious nigdy nie ładuje na ekran więcej, niż widać. Tekst mieszka w strukturze rope w silniku Rust; okno dostaje wyłącznie widoczne wiersze.',
      'big.million.h3': 'Milion wierszy? Po prostu otwórz.',
      'big.million.p':
        'Plik wczytuje się strumieniowo z paskiem postępu, który można anulować, kodowanie wykrywane jest w locie (UTF-8, UTF-16 z BOM i starsze strony kodowe), a czytać możesz od razu, zanim zakończy się indeksowanie kolorów.',
      'big.million.li1': ['Natychmiastowy skok do dowolnego wiersza – ', kbd('Ctrl/⌘ G'), ' / ', kbd('⌘ L')],
      'big.million.li2':
        'Wyszukiwanie działa blokami wierszy; zliczanie miliona dopasowań odbywa się w tle',
      'big.million.li3':
        'Kopiowanie, sortowanie i zamiana nigdy nie przesyłają całego pliku przez interfejs użytkownika',
      'big.million.find': 'Szukaj',
      'big.million.replace': 'Zamień',
      'big.million.alt':
        'Plik dziennika o 1 000 001 wierszach i rozmiarze 69,2 MB w ciemnym motywie, przewinięty do wiersza 500 000, z poziomami INFO, WARN, ERROR i DEBUG we własnych kolorach',
      'big.long.h3': 'Niekończące się wiersze, zawijane lub nie',
      'big.long.p1': [
        'Wiersz o dziesięciu milionach znaków wyświetlany jest jako okno mieszczące się na ekranie – przewijanie w bok zajmuje mikrosekundy. Włącz zawijanie klawiszami ',
        kbd('Alt Z'),
        ', aby zwykłe wiersze łamały się na granicach słów; strzałki, Page Up/Down i mysz poruszają się wtedy po rzędach.',
      ],
      'big.long.p2':
        'Wiersze dłuższe niż 10 000 znaków celowo pozostają niezawinięte, dzięki czemu zminifikowany plik nigdy nie zamieni się w ścianę wierszy.',
      'big.long.alt':
        'Zawijanie wierszy w ciepłym motywie „sand”: długie wiersze tekstu łamią się na granicach słów, numery pozostają przy pierwszym rzędzie, a pasek stanu pokazuje „Wrap”',

      'calm.title': 'Spokojny na ekranie, szybki pod palcami',
      'calm.lead': [
        'Żadnych pasków narzędzi ani paneli bocznych. Pasek menu pojawia się po naciśnięciu ',
        kbd('Alt'),
        ', karty po otwarciu drugiego pliku, a ',
        kbd('F1'),
        ' ukrywa wszystko oprócz tekstu.',
      ],
      'calm.cmd.h3': 'Każda funkcja jest poleceniem',
      'calm.cmd.p': [
        'Paleta poleceń (',
        kbd('Ctrl/⌘ ⇧ P'),
        ') wyszukuje dowolną akcję po nazwie i pokazuje jej skrót. ',
        kbd('Ctrl/⌘ ⇧ K'),
        ' wyświetla wszystkie skróty; niewielki plik ',
        code('keymap.json'),
        ' pozwala je zmienić.',
      ],
      'calm.cmd.li1': [
        'Wiele kursorów: ',
        kbd('Ctrl/⌘ D'),
        ' dodaje kolejne wystąpienie, ',
        kbd('Alt'),
        '-klik dodaje kursor',
      ],
      'calm.cmd.li2': [
        'Zaznaczanie kolumnowe przez ',
        kbd('Alt'),
        '-przeciąganie lub ',
        kbd('Alt ⇧'),
        ' + strzałki (',
        kbd('⌘ ⌥ ⇧'),
        ' na Macu)',
      ],
      'calm.cmd.li3':
        'Sortowanie, usuwanie duplikatów, zmiana wielkości liter, przenoszenie, łączenie i duplikowanie wierszy, przełączanie komentarzy',
      'calm.cmd.li4':
        'Wyróżnianie do dziesięciu słów w dziesięciu kolorach – znaczniki widać też na pasku przewijania',
      'calm.cmd.alt':
        'Paleta poleceń nad plikiem Rust: wpisanie „line” wyświetla polecenia takie jak usuń wiersze, duplikuj wiersze, przejdź do wiersza, połącz wiersze, końce wierszy, przenieś wiersze i sortuj wiersze wraz ze skrótami',
      'calm.lang.h3': 'Twoja czcionka, twoje kolory, twój język',
      'calm.lang.p1': [
        'Wybierz dowolną czcionkę o stałej szerokości i jej rozmiar (',
        kbd('Ctrl/⌘ +'),
        ' / ',
        kbd('−'),
        ' / ',
        kbd('0'),
        '), tabulatory lub spacje, bezwzględną lub względną numerację wierszy, linie wcięć. Trzynaście motywów od jasnego papieru po bursztynowy terminal – lub zgodnie z systemem – wybieraj z miniatur (',
        kbd('⇧F12'),
        ') albo przełączaj klawiszem ',
        kbd('F12'),
        '.',
      ],
      'calm.lang.p2': [
        'Cały interfejs mówi w językach ',
        ...langList(' oraz '),
        ' i dopasowuje się do systemu. Ustawienia działają od razu; nie ma przycisku „OK”, o którym można zapomnieć.',
      ],
      'calm.lang.alt':
        'Okno ustawień: język, koniec wiersza nowych plików, przywracanie ostatniej sesji, czcionka, rozmiar, szerokość tabulatora, wcięcia, numery wierszy, linie wcięć, bieżący wiersz, tabulatory jako strzałki, zawijanie i znaczniki na pasku przewijania',

      'cards.syntax.h3': 'Kolorowanie składni',
      'cards.syntax.p':
        'Gramatyki Sublime/TextMate dla ponad 70 języków, łącznie z logami i plikami INI – obliczane wyłącznie dla widocznego fragmentu.',
      'cards.encoding.h3': 'Kodowania i końce wierszy',
      'cards.encoding.p':
        'Widoczne na pasku stanu; jednym kliknięciem wczytasz plik w innym kodowaniu, przekonwertujesz go lub zmienisz wszystkie końce wierszy na LF, CRLF albo CR.',
      'cards.saving.h3': 'Zapis jest święty',
      'cards.saving.p':
        'Zapis atomowy, zachowane uprawnienia i dowiązania symboliczne, nic nie zostanie zapisane w połowie. Kodowanie, BOM i końce wierszy pozostają bez zmian.',
      'cards.html.h3': 'Kopiuj jako HTML',
      'cards.html.p':
        'Wklejaj kod z kolorami do wiadomości e-mail i prezentacji – z numerami wierszy lub bez.',
      'cards.disk.h3': 'Zmieniono na dysku?',
      'cards.disk.p':
        'editlicious to zauważa i odświeża plik – lub najpierw pyta, jeśli masz niezapisane zmiany.',
      'cards.session.h3': 'Wraca tam, gdzie skończyłeś',
      'cards.session.p':
        'Otwarte pliki, pozycja kursora i przewinięcia wracają przy następnym uruchomieniu.',

      'demoBanner.title': 'Wypróbuj silnik od razu tutaj',
      'demoBanner.p':
        'Silnik edycji został napisany w języku Rust bez żadnego kodu interfejsu – dzięki temu działa też w przeglądarce jako WebAssembly. Pisz, zaznaczaj, dodawaj kursory albo wczytaj milion wierszy czy jeden wiersz z pięcioma milionami znaków prosto w tej karcie.',
      'demoBanner.cta': 'Otwórz demo na żywo',

      'keys.title': 'Ręce na klawiaturze',
      'keys.lead': [kbd('Ctrl'), ' w Windows i Linuxie odpowiada ', kbd('⌘'), ' na Macu.'],
      'keys.files.h3': 'Pliki i widok',
      'keys.files.openSave': 'Otwórz, zapisz, zapisz jako',
      'keys.files.nextPrev': 'Następny / poprzedni plik',
      'keys.files.palette': 'Paleta poleceń',
      'keys.files.zen': 'Ukryj wszystko poza tekstem',
      'keys.files.nextScheme': 'Następny motyw kolorów',
      'keys.files.pickScheme': 'Wybierz motyw kolorów',
      'keys.files.wrap': 'Zawijaj długie wiersze',
      'keys.files.statusBar': 'Pasek stanu',
      'keys.files.settings': 'Ustawienia',
      'keys.edit.h3': 'Edycja',
      'keys.edit.find': 'Szukaj, następny, poprzedni',
      'keys.edit.nextOcc': 'Następne wystąpienie jako kursor',
      'keys.edit.moveLines': 'Przenieś wiersze',
      'keys.edit.dupLines': 'Duplikuj wiersze',
      'keys.edit.comment': 'Przełącz komentarz wiersza',
      'keys.edit.format': 'Sformatuj JSON / XML',
      'calm.cmd.li5':
        'Formatowanie i minimalizacja JSON i XML – wiersz o rozmiarze 100 MB staje się czytelnymi wierszami i znów jednym',
      'keys.edit.sort': 'Sortuj wiersze rosnąco',
      'keys.edit.case': 'Wielkie / małe litery',
      'keys.edit.mark': 'Oznacz słowo kolorem',
      'keys.edit.copyHtml': 'Kopiuj jako HTML',

      'download.title': 'Pobierz',
      'download.lead': [
        'Pobierz najnowszą wersję z ',
        link(RELEASES_URL, 'GitHub Releases'),
        '; pakiety budowane są przez publiczny workflow wydań.',
      ],
      'download.th.system': 'System',
      'download.th.package': 'Pakiet na GitHub Releases',
      'download.th.notes': 'Uwagi',
      'download.mac.arch': 'Apple Silicon i Intel',
      'download.mac.notes':
        'Otwiera pliki tekstowe z Findera („Otwórz za pomocą”). Podpisana certyfikatem Apple Developer ID i notaryzowana przez Apple.',
      'download.win.setup': 'instalator',
      'download.win.notes':
        'Korzysta z WebView2 wbudowanego w Windows. Jeszcze niepodpisana: SmartScreen → Więcej informacji → Uruchom mimo to.',
      'download.linux.notes':
        'Wymaga WebKitGTK 4.1 (obecnego w aktualnych dystrybucjach); AppImage zawiera wszystko.',
      'download.fine': [
        'Każde wydanie zawiera też plik ',
        code('SHA256SUMS.txt'),
        ' do weryfikacji pobrania (',
        code('sha256sum -c SHA256SUMS.txt'),
        '). Wolisz zbudować samodzielnie? Sklonuj repozytorium i uruchom ',
        code('pnpm install'),
        ' oraz ',
        code('pnpm tauri build'),
        '.',
      ],

      'faq.title': 'Pytania',
      'faq.q1': 'Jak duży może być plik?',
      'faq.a1':
        'Do 4 GB. Tekst przechowywany jest w pamięci jako rope, więc potrzeba mniej więcej tyle RAM-u, ile waży plik; cała reszta – rysowanie, wyszukiwanie, kolorowanie – sięga tylko po to, co potrzebne.',
      'faq.q2': 'Czy to jest IDE?',
      'faq.a2':
        'Nie. Brak widoku projektu, serwera językowego i sklepu z wtyczkami. editlicious służy do szybkiego czytania i edycji tekstu – logów, danych, konfiguracji, notatek i kodu.',
      'faq.q3': 'Skąd nazwa „editlicious”?',
      'faq.a3': [
        em('Editor'),
        ' plus ',
        em('delicious'),
        '. Pierwszy editlicious był edytorem w Javie z 2013 roku z obietnicą „tastier than chocolate”. To jego nowe wcielenie w Rust i Tauri, zaprojektowane z myślą o dużych plikach.',
      ],
      'faq.q4': 'Czy wysyła cokolwiek w świat?',
      'faq.a4':
        'Nie. Zero telemetrii, zero kont, zero zapytań o aktualizacje. Demo na tej stronie również działa w całości w Twojej przeglądarce.',
      'faq.q5': 'Czy mogę zmienić skróty klawiszowe?',
      'faq.a5': [
        'Tak – umieść plik ',
        code('keymap.json'),
        ' obok ustawień. Lista skrótów (',
        kbd('Ctrl/⌘ ⇧ K'),
        ') pokazuje aktywne przypisania.',
      ],
      'faq.q6': 'Na jakiej licencji?',
      'faq.a6': [
        'MIT. Kod źródłowy jest na ',
        link(REPO_URL, 'GitHubie'),
        '; zgłoszenia błędów i pomysły są mile widziane.',
      ],

      'footer.by': 'autor: Marc Kronberg',
      'footer.navAria': 'Więcej',
      'footer.source': 'Kod źródłowy',
      'footer.demo': 'Demo na żywo',
      'footer.imprint': 'Nota prawna i prywatność',
      'footer.fine':
        'Ta strona nie zapisuje ciasteczek, nic nie pobiera z innych serwerów i działa bez JavaScriptu (niewielki lokalny skrypt przełącza język). Znak słowny wykorzystuje krój Yellowtail autorstwa Astigmatic (licencja Apache 2.0).',

      'demo.h1': 'editlicious – demo na żywo w przeglądarce',
      'demo.sample': 'Przykład',
      'demo.big': '1 000 000 wierszy',
      'demo.long': 'Jeden wiersz 5 000 000 znaków',
      'demo.wrap': 'Zawijanie',
      'demo.language': 'Język',
      'demo.plainText': 'Zwykły tekst',
      'demo.findPlaceholder': 'Szukaj (Enter: następny)',
      'demo.findAria': 'Szukaj',
      'demo.suggestAria': 'Podpowiedzi',
      'demo.inputAria': 'Edytor tekstu',
      'demo.footer': [
        'Ten sam silnik Rust co w aplikacji desktopowej, skompilowany do WebAssembly – działa wyłącznie w tej karcie, nic nie jest wysyłane. Aplikacja dodaje pliki, wyszukiwanie i zamianę, sortowanie, motywy kolorów i wiele więcej: ',
        link(DEMO_DOWNLOAD_URL, 'pobierz editlicious'),
        '.',
      ],

      'embed.h1': '<editlicious-editor> – osadzony',
      'embed.intro':
        'Trzy niezależne edytory na jednej stronie, jeden wspólny silnik (WebAssembly w workerze).',
      'embed.readOnly': 'tylko do odczytu',
      'embed.millionLines': '1 milion wierszy',
      'embed.longLine': '5 milionów znaków w jednym wierszu',
      'embed.c.desc': [
        strong('C'),
        ' SQL · ',
        code('scheme="none"'),
        ', kolory ze strony',
      ],
      'embed.themeDay': 'motyw strony: dzień',
      'embed.themeDusk': 'motyw strony: zmierzch',
      'embed.slowProvider': 'dostawca odpowiada w 2 s',
      'embed.manyMarkers': '100 000 znaczników',
      'embed.logAria': 'Dziennik zdarzeń',
    },

    ru: {
      'common.languageLabel': 'Язык сайта',
      'common.backHomeAria': 'На главную страницу editlicious',

      'meta.home.title': 'editlicious – спокойный текстовый редактор для огромных файлов на macOS, Windows и Linux',
      'meta.home.description':
        'editlicious мгновенно открывает файлы с миллионами строк и строки с миллионами символов – тихий редактор с управлением с клавиатуры для macOS, Windows и Linux. Бесплатный и с открытым исходным кодом (MIT).',
      'meta.home.ogTitle': 'editlicious – вкуснее шоколада',
      'meta.home.ogDescription':
        'Спокойный текстовый редактор для огромных файлов. Миллионы строк, строки с миллионами символов, управление с клавиатуры. macOS, Windows, Linux – бесплатно и open source.',
      'meta.demo.title': 'editlicious – попробовать движок в браузере',
      'meta.demo.description':
        'Движок редактирования editlicious, скомпилированный в WebAssembly: печатайте, выделяйте, откройте файл на миллион строк или одну строку на пять миллионов символов прямо в браузере.',
      'meta.embed.title': 'editlicious – встраиваемый редактор',
      'meta.embed.description':
        'Три независимых веб-компонента editlicious-editor на одной странице с общим движком WebAssembly в воркере.',

      'home.skip': 'Перейти к возможностям',
      'hero.kicker': 'Текстовый редактор · macOS · Windows · Linux',
      'hero.h1': 'Спокойный редактор для огромных файлов.',
      'hero.pitch':
        'Миллионы строк, строки из миллионов символов – editlicious открывает их в мгновение ока и не мешает работать. На экране почти ничего, кроме вашего текста; всё остальное вызывается одним нажатием клавиш. Всё ещё вкуснее шоколада.',
      'hero.download': 'Скачать',
      'hero.tryBrowser': 'Попробовать в браузере',
      'hero.note': [
        'Бесплатно и с открытым кодом (MIT), для macOS, Windows и Linux (',
        link(RELEASES_URL, 'GitHub Releases'),
        ').',
      ],
      'hero.shotAlt':
        'editlicious с файлом Rust: подсветка синтаксиса, направляющие отступов, панель поиска с «6 из 20» совпадениями, метки каждого совпадения на полосе прокрутки и спокойная строка состояния со строкой, столбцом, языком, кодировкой и переводом строки',

      'numbers.aria': 'Измеренная скорость',
      'numbers.open.val': '1,6 с',
      'numbers.open.desc': 'на открытие файла 1 ГБ с 10 миллионами строк',
      'numbers.jump.val': '5 мс',
      'numbers.jump.desc': 'на переход от первой строки к последней',
      'numbers.long.val': '100\u00a0МБ',
      'numbers.long.desc': 'в одной строке – открывается за 0,1 с, ввод в конце остаётся мгновенным',
      'numbers.replace.val': '0,4 с',
      'numbers.replace.desc': 'на замену 10 000 совпадений в этом файле на 1 ГБ',
      'numbers.fine': [
        'Измерено на релизных сборках движка на небольшой двухъядерной машине с Linux (см. ',
        link(ARCH_URL, 'docs/architecture.md'),
        '). Файлы до 4 ГБ.',
      ],

      'big.title': 'Большие файлы – обычный случай',
      'big.lead':
        'Логи, дампы данных, минифицированный JSON: editlicious никогда не загружает на экран больше, чем вы видите. Текст хранится в структуре rope внутри движка на Rust; окно получает только видимые строки.',
      'big.million.h3': 'Миллион строк? Просто откройте.',
      'big.million.p':
        'Файл загружается потоком с индикатором прогресса, который можно отменить, кодировка определяется на лету (UTF-8, UTF-16 с BOM и старые кодовые страницы), а читать можно сразу, пока большие файлы ещё индексируются для подсветки.',
      'big.million.li1': ['Мгновенный переход к любой строке – ', kbd('Ctrl/⌘ G'), ' / ', kbd('⌘ L')],
      'big.million.li2':
        'Поиск идёт блоками строк; подсчёт миллиона совпадений выполняется в фоне',
      'big.million.li3':
        'Копирование, сортировка и замена никогда не гоняют весь файл через интерфейс',
      'big.million.find': 'Поиск',
      'big.million.replace': 'Замена',
      'big.million.alt':
        'Лог-файл на 1 000 001 строку и 69,2 МБ в тёмной цветовой схеме, прокрученный к строке 500 000, с уровнями INFO, WARN, ERROR и DEBUG в своих цветах',
      'big.long.h3': 'Бесконечные строки – с переносом или без',
      'big.long.p1': [
        'Строка из десяти миллионов символов отображается окном по ширине экрана – горизонтальная прокрутка занимает микросекунды. Включите перенос клавишами ',
        kbd('Alt Z'),
        ', чтобы обычные строки переносились по словам; стрелки, Page Up/Down и мышь будут двигаться по экранным строкам.',
      ],
      'big.long.p2':
        'Строки длиннее 10 000 символов намеренно остаются без переноса, чтобы минифицированный файл не превращался в стену строк.',
      'big.long.alt':
        'Мягкий перенос строк в тёплой цветовой схеме «sand»: длинные строки переносятся по границам слов, номера строк остаются у первого ряда, а в строке состояния указано «Wrap»',

      'calm.title': 'Спокойно на экране, быстро на клавиатуре',
      'calm.lead': [
        'Никаких панелей инструментов и боковых панелей. Строка меню появляется по нажатию ',
        kbd('Alt'),
        ', вкладки – при открытии второго файла, а ',
        kbd('F1'),
        ' скрывает всё, кроме текста.',
      ],
      'calm.cmd.h3': 'Каждая функция – это команда',
      'calm.cmd.p': [
        'Палитра команд (',
        kbd('Ctrl/⌘ ⇧ P'),
        ') находит любую команду по названию и показывает её сочетание клавиш. ',
        kbd('Ctrl/⌘ ⇧ K'),
        ' выводит весь список сочетаний; небольшой файл ',
        code('keymap.json'),
        ' позволяет их изменить.',
      ],
      'calm.cmd.li1': [
        'Несколько курсоров: ',
        kbd('Ctrl/⌘ D'),
        ' добавляет следующее совпадение, ',
        kbd('Alt'),
        '-клик ставит дополнительный курсор',
      ],
      'calm.cmd.li2': [
        'Блочное выделение с помощью ',
        kbd('Alt'),
        '-перетаскивания или ',
        kbd('Alt ⇧'),
        ' + стрелки (',
        kbd('⌘ ⌥ ⇧'),
        ' на Mac)',
      ],
      'calm.cmd.li3':
        'Сортировка, удаление дубликатов, смена регистра, перемещение, объединение и дублирование строк, переключение комментариев',
      'calm.cmd.li4':
        'Подсветка до десяти слов десятью цветами – метки видны и на полосе прокрутки',
      'calm.cmd.alt':
        'Палитра команд поверх файла Rust: ввод «line» показывает команды вроде удаления, дублирования, перехода к строке, объединения, концов строк, перемещения и сортировки строк с их сочетаниями клавиш',
      'calm.lang.h3': 'Ваш шрифт, ваши цвета, ваш язык',
      'calm.lang.p1': [
        'Выбирайте любой моноширинный шрифт и размер (',
        kbd('Ctrl/⌘ +'),
        ' / ',
        kbd('−'),
        ' / ',
        kbd('0'),
        '), табуляции или пробелы, абсолютную или относительную нумерацию строк, направляющие отступов. Тринадцать цветовых схем от светлой бумаги до янтарного терминала – или как в системе – выбирайте по миниатюрам (',
        kbd('⇧F12'),
        ') или листайте клавишей ',
        kbd('F12'),
        '.',
      ],
      'calm.lang.p2': [
        'Весь интерфейс говорит на языках ',
        ...langList(' и '),
        ' и подстраивается под систему. Настройки применяются сразу – нет кнопки «ОК», о которой можно забыть.',
      ],
      'calm.lang.alt':
        'Окно настроек: язык, перевод строки новых файлов, восстановление сессии, шрифт, размер шрифта, ширина табуляции, отступы, номера строк, направляющие отступов, текущая строка, табуляции стрелками, перенос строк и метки на полосе прокрутки',

      'cards.syntax.h3': 'Подсветка синтаксиса',
      'cards.syntax.p':
        'Грамматики Sublime/TextMate для более чем 70 языков, включая логи и INI – рассчитывается только для видимой части.',
      'cards.encoding.h3': 'Кодировки и концы строк',
      'cards.encoding.p':
        'Показаны в строке состояния; одним кликом можно перечитать файл в другой кодировке, преобразовать её или перевести все переносы в LF, CRLF или CR.',
      'cards.saving.h3': 'Сохранение священно',
      'cards.saving.p':
        'Атомарная запись, сохранение прав доступа и символических ссылок, никаких недописанных файлов. Кодировка, BOM и концы строк остаются прежними.',
      'cards.html.h3': 'Копировать как HTML',
      'cards.html.p':
        'Вставляйте код с цветами в письма и презентации – с номерами строк или без них.',
      'cards.disk.h3': 'Изменился на диске?',
      'cards.disk.p':
        'editlicious замечает изменения и перезагружает файл – или сперва спрашивает, если есть несохранённые правки.',
      'cards.session.h3': 'Продолжает с того же места',
      'cards.session.p':
        'Открытые файлы, положение курсора и прокрутка возвращаются при следующем запуске.',

      'demoBanner.title': 'Попробуйте движок прямо здесь',
      'demoBanner.p':
        'Движок редактора написан на Rust без кода интерфейса – поэтому он работает и в браузере через WebAssembly. Печатайте, выделяйте, добавляйте курсоры или загрузите миллион строк или одну строку на пять миллионов символов прямо в этой вкладке.',
      'demoBanner.cta': 'Открыть живую демо-версию',

      'keys.title': 'Руки на клавиатуре',
      'keys.lead': [kbd('Ctrl'), ' в Windows и Linux соответствует ', kbd('⌘'), ' на Mac.'],
      'keys.files.h3': 'Файлы и вид',
      'keys.files.openSave': 'Открыть, сохранить, сохранить как',
      'keys.files.nextPrev': 'Следующий / предыдущий файл',
      'keys.files.palette': 'Палитра команд',
      'keys.files.zen': 'Скрыть всё, кроме текста',
      'keys.files.nextScheme': 'Следующая цветовая схема',
      'keys.files.pickScheme': 'Выбрать цветовую схему',
      'keys.files.wrap': 'Переносить длинные строки',
      'keys.files.statusBar': 'Строка состояния',
      'keys.files.settings': 'Настройки',
      'keys.edit.h3': 'Редактирование',
      'keys.edit.find': 'Найти, далее, назад',
      'keys.edit.nextOcc': 'Следующее совпадение как курсор',
      'keys.edit.moveLines': 'Переместить строки',
      'keys.edit.dupLines': 'Дублировать строки',
      'keys.edit.comment': 'Переключить комментарий строки',
      'keys.edit.format': 'Форматировать JSON / XML',
      'calm.cmd.li5':
        'Форматирование и сжатие JSON и XML – строка в 100 МБ превращается в читаемые строки и снова в одну',
      'keys.edit.sort': 'Сортировать строки по возрастанию',
      'keys.edit.case': 'Верхний / нижний регистр',
      'keys.edit.mark': 'Выделить слово цветом',
      'keys.edit.copyHtml': 'Копировать как HTML',

      'download.title': 'Скачать',
      'download.lead': [
        'Скачайте последнюю версию на ',
        link(RELEASES_URL, 'GitHub Releases'),
        '; пакеты собираются публичным релизным workflow.',
      ],
      'download.th.system': 'Система',
      'download.th.package': 'Пакет на GitHub Releases',
      'download.th.notes': 'Примечания',
      'download.mac.arch': 'Apple Silicon и Intel',
      'download.mac.notes':
        'Открывает текстовые файлы из Finder («Открыть с помощью»). Подписано сертификатом Apple Developer ID и нотаризовано Apple.',
      'download.win.setup': 'установщик',
      'download.win.notes':
        'Использует встроенный в Windows компонент WebView2. Пока без подписи: SmartScreen → Подробнее → Выполнить в любом случае.',
      'download.linux.notes':
        'Требуется WebKitGTK 4.1 (есть в современных дистрибутивах); AppImage содержит всё необходимое.',
      'download.fine': [
        'Каждый релиз также содержит ',
        code('SHA256SUMS.txt'),
        ' для проверки загрузки (',
        code('sha256sum -c SHA256SUMS.txt'),
        '). Хотите собрать сами? Клонируйте репозиторий и выполните ',
        code('pnpm install'),
        ' и ',
        code('pnpm tauri build'),
        '.',
      ],

      'faq.title': 'Вопросы',
      'faq.q1': 'Какого размера может быть файл?',
      'faq.a1':
        'До 4 ГБ. Текст хранится в памяти в структуре rope, поэтому требуется примерно объём файла в ОЗУ; всё остальное – отрисовка, поиск, подсветка – обращается только к нужным частям.',
      'faq.q2': 'Это IDE?',
      'faq.a2':
        'Нет. Здесь нет дерева проекта, языкового сервера и магазина плагинов. editlicious создан для быстрого чтения и правки текста – логов, данных, конфигураций, заметок и кода.',
      'faq.q3': 'Почему «editlicious»?',
      'faq.a3': [
        em('Editor'),
        ' плюс ',
        em('delicious'),
        '. Первый editlicious был Java-редактором 2013 года с девизом «tastier than chocolate». Это его переосмысление на Rust и Tauri, построенное вокруг больших файлов.',
      ],
      'faq.q4': 'Отправляет ли он какие-то данные?',
      'faq.a4':
        'Нет. Без телеметрии, без учётных записей и без запросов обновлений. Живая демо-версия на этом сайте также полностью работает в вашем браузере.',
      'faq.q5': 'Можно ли изменить сочетания клавиш?',
      'faq.a5': [
        'Да – положите файл ',
        code('keymap.json'),
        ' рядом с настройками. Список сочетаний (',
        kbd('Ctrl/⌘ ⇧ K'),
        ') показывает активные привязки.',
      ],
      'faq.q6': 'Какая лицензия?',
      'faq.a6': [
        'MIT. Исходный код размещён на ',
        link(REPO_URL, 'GitHub'),
        '; сообщения об ошибках и идеи приветствуются.',
      ],

      'footer.by': 'Марк Кронберг',
      'footer.navAria': 'Дополнительно',
      'footer.source': 'Исходный код',
      'footer.demo': 'Живое демо',
      'footer.imprint': 'Выходные данные и конфиденциальность',
      'footer.fine':
        'Эта страница не использует cookie, ничего не загружает со сторонних серверов и работает без JavaScript (небольшой локальный скрипт переключает язык). В логотипе использован шрифт Yellowtail от Astigmatic (лицензия Apache 2.0).',

      'demo.h1': 'editlicious – живое демо в браузере',
      'demo.sample': 'Пример',
      'demo.big': '1 000 000 строк',
      'demo.long': 'Одна строка на 5 000 000 символов',
      'demo.wrap': 'Перенос',
      'demo.language': 'Язык',
      'demo.plainText': 'Обычный текст',
      'demo.findPlaceholder': 'Поиск (Enter: далее)',
      'demo.findAria': 'Поиск',
      'demo.suggestAria': 'Подсказки',
      'demo.inputAria': 'Текстовый редактор',
      'demo.footer': [
        'Тот же движок на Rust, что и в настольном приложении, скомпилированный в WebAssembly – всё работает только в этой вкладке, ничего никуда не отправляется. Настольное приложение добавляет работу с файлами, поиск и замену, сортировку, цветовые схемы и многое другое: ',
        link(DEMO_DOWNLOAD_URL, 'скачать editlicious'),
        '.',
      ],

      'embed.h1': '<editlicious-editor> – встраиваемый',
      'embed.intro':
        'Три независимых редактора на одной странице и один общий движок (WebAssembly в воркере).',
      'embed.readOnly': 'только чтение',
      'embed.millionLines': '1 миллион строк',
      'embed.longLine': '5 миллионов символов в одной строке',
      'embed.c.desc': [
        strong('C'),
        ' SQL · ',
        code('scheme="none"'),
        ', цвета со страницы',
      ],
      'embed.themeDay': 'тема страницы: день',
      'embed.themeDusk': 'тема страницы: сумерки',
      'embed.slowProvider': 'провайдер отвечает 2 с',
      'embed.manyMarkers': '100 000 маркеров',
      'embed.logAria': 'Журнал событий',
    },
  };

  function normalizeExact(value) {
    if (typeof value !== 'string') return null;
    const clean = value.trim().toLowerCase();
    return LANGUAGES.includes(clean) ? clean : null;
  }

  function matchPrefix(tag) {
    if (typeof tag !== 'string') return null;
    const base = tag.trim().toLowerCase().split(/[-_.@]/)[0];
    return LANGUAGES.includes(base) ? base : null;
  }

  function readStoredLanguage() {
    try {
      return normalizeExact(window.localStorage.getItem(STORAGE_KEY));
    } catch {
      return null;
    }
  }

  function persistLanguage(lang) {
    try {
      window.localStorage.setItem(STORAGE_KEY, lang);
    } catch {
      // Storage unavailable (private mode / sandboxed origin).
    }
  }

  function resolveLanguage() {
    try {
      const params = new URLSearchParams(window.location.search);
      const fromQuery = normalizeExact(params.get('lang'));
      if (fromQuery) return fromQuery;
    } catch {
      // Ignore malformed location.
    }

    const fromStorage = readStoredLanguage();
    if (fromStorage) return fromStorage;

    const nav = typeof navigator !== 'undefined' ? navigator : null;
    const candidates =
      nav && Array.isArray(nav.languages) && nav.languages.length
        ? nav.languages
        : nav && nav.language
          ? [nav.language]
          : [];
    for (const tag of candidates) {
      const matched = matchPrefix(tag);
      if (matched) return matched;
    }

    return 'en';
  }

  function detectPage() {
    const declared = document.documentElement.getAttribute('data-i18n-page');
    if (declared === 'home' || declared === 'demo' || declared === 'embed') {
      return declared;
    }
    const path = window.location.pathname || '';
    if (/\/demo(\/|$)/.test(path)) return 'demo';
    if (/\/embed(\/|$)/.test(path)) return 'embed';
    return 'home';
  }

  function renderContent(el, value) {
    if (typeof value === 'string') {
      el.textContent = value;
      return;
    }
    if (!Array.isArray(value)) return;
    const nodes = [];
    for (const part of value) {
      if (typeof part === 'string') {
        nodes.push(document.createTextNode(part));
      } else if (part && typeof part === 'object' && ALLOWED_TAGS.has(part.t)) {
        const node = document.createElement(part.t);
        if (part.t === 'a' && isSafeHref(part.href)) {
          node.setAttribute('href', part.href);
        } else if (
          part.t === 'span' &&
          typeof part.lang === 'string' &&
          /^[a-z]{2}$/.test(part.lang)
        ) {
          node.setAttribute('lang', part.lang);
        }
        if (part.t !== 'br' && typeof part.v === 'string') {
          node.textContent = part.v;
        }
        nodes.push(node);
      }
    }
    el.replaceChildren(...nodes);
  }

  let currentLang = 'en';

  function applyLanguage(lang) {
    const resolved = normalizeExact(lang) || 'en';
    const dict = TRANSLATIONS[resolved] || TRANSLATIONS.en;
    const fallback = TRANSLATIONS.en;
    const page = detectPage();

    currentLang = resolved;
    document.documentElement.setAttribute('lang', resolved);

    const lookup = (key) => (Object.prototype.hasOwnProperty.call(dict, key) ? dict[key] : fallback[key]);

    const titleText = lookup(`meta.${page}.title`);
    if (typeof titleText === 'string') {
      document.title = titleText;
    }

    const descEl = document.querySelector('meta[name="description"]');
    const descText = lookup(`meta.${page}.description`);
    if (descEl && typeof descText === 'string') {
      descEl.setAttribute('content', descText);
    }

    const ogTitleEl = document.querySelector('meta[property="og:title"]');
    const ogTitleText = lookup(`meta.${page}.ogTitle`);
    if (ogTitleEl && typeof ogTitleText === 'string') {
      ogTitleEl.setAttribute('content', ogTitleText);
    }

    const ogDescEl = document.querySelector('meta[property="og:description"]');
    const ogDescText = lookup(`meta.${page}.ogDescription`);
    if (ogDescEl && typeof ogDescText === 'string') {
      ogDescEl.setAttribute('content', ogDescText);
    }

    for (const el of document.querySelectorAll('[data-i18n]')) {
      const key = el.getAttribute('data-i18n');
      const val = key ? lookup(key) : undefined;
      if (val !== undefined) renderContent(el, val);
    }

    for (const el of document.querySelectorAll('[data-i18n-aria]')) {
      const key = el.getAttribute('data-i18n-aria');
      const val = key ? lookup(key) : undefined;
      if (typeof val === 'string') el.setAttribute('aria-label', val);
    }

    for (const el of document.querySelectorAll('[data-i18n-alt]')) {
      const key = el.getAttribute('data-i18n-alt');
      const val = key ? lookup(key) : undefined;
      if (typeof val === 'string') el.setAttribute('alt', val);
    }

    for (const el of document.querySelectorAll('[data-i18n-placeholder]')) {
      const key = el.getAttribute('data-i18n-placeholder');
      const val = key ? lookup(key) : undefined;
      if (typeof val === 'string') el.setAttribute('placeholder', val);
    }

    const select = document.getElementById('site-lang-select');
    if (select && select.tagName === 'SELECT') {
      select.value = resolved;
    }

    for (const editor of document.querySelectorAll('editlicious-editor')) {
      editor.setAttribute('ui-language', resolved);
    }

    return resolved;
  }

  function updateQueryParam(lang) {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('lang', lang);
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    } catch {
      // Ignore on restricted origins.
    }
  }

  function init() {
    const initial = resolveLanguage();
    applyLanguage(initial);

    const select = document.getElementById('site-lang-select');
    if (select && select.tagName === 'SELECT') {
      select.addEventListener('change', () => {
        const next = normalizeExact(select.value) || 'en';
        persistLanguage(next);
        updateQueryParam(next);
        applyLanguage(next);
      });
    }
  }

  window.editliciousI18n = Object.freeze({
    LANGUAGES,
    STORAGE_KEY,
    TRANSLATIONS,
    resolveLanguage,
    applyLanguage,
    getLanguage: () => currentLang,
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
