import { translatable } from '../../core/i18n/i18n';

function plPlural(n: number, one: string, few: string, other: string): string {
  if (n === 1) return one;
  const mod10 = n % 10;
  const mod100 = n % 100;
  return mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14) ? few : other;
}

function ruPlural(n: number, one: string, few: string, other: string): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return other;
}

function countOf(n: string): number {
  const digits = String(n).replace(/\D/g, '');
  return digits ? Number(digits) : Number.NaN;
}

/** Texts of the editor surface (English = source, German below; design 009). */
const EN = {
  label: 'Text editor',
  trimmed: (n: number) => `Removed trailing whitespace on ${n} ${n === 1 ? 'line' : 'lines'}.`,
  clipboardEmpty: 'The clipboard holds no text.',
  clipboardFailed: 'The clipboard could not be used.',
  noMoreMatches: 'No more occurrences.',
  htmlTooLarge: 'Too much for “copy as HTML” – select at most 20,000 lines.',
  copiedHtml: 'Copied as HTML.',
  copyRefused: 'The browser did not allow copying – press the keys again.',
  sortTooLarge: 'Too much to sort at once – select at most 512 MB of lines.',
  encoding: 'Encoding',
  encodingPlaceholder: 'Type to filter encodings',
  lineEndings: 'Line endings',
  lineEndingsPlaceholder: 'Convert every line break to …',
  lf: 'LF – Unix, macOS',
  crlf: 'CRLF – Windows',
  cr: 'CR – classic Mac OS',
  // status bar (design 010 E1)
  status: 'Status',
  position: (line: number, col: number) => `Ln ${line}, Col ${col}`,
  selected: (chars: number, lines: number) =>
    lines > 1 ? `${chars} selected (${lines} lines)` : `${chars} selected`,
  carets: (n: number) => `${n} carets`,
  lines: (n: string) => `${n} lines`,
  overwrite: 'OVR',
  caretAt: (line: number, col: number) => `Line ${line}, column ${col}`,
  cursors: (n: number) => `${n} cursors`,
  oneCursor: 'One cursor',
  follow: 'FOLLOW',
  followTitle: 'Follows the end of the file – read-only',
  wrap: 'Wrap',
  longUnwrapped: 'long lines not wrapped',
  plainText: 'Plain text',
  bom: 'with BOM',
  mixed: 'mixed',
  changeEncoding: 'Change the encoding',
  changeLineEndings: 'Convert the line endings',
  changeLanguage: 'Change the language',
  noColor: 'No colour value at the cursor.',
  noMarker: 'The cursor is on no marked word.',
  markerCount: (word: string, n: string) => `${word} · ${n}×`,
  markerTitle: 'Occurrences of the marked word (F7 / ⇧F7 jump)',
  caretColor: (v: string) => `Colour ${v}`,
  // arithmetic (prompt 020)
  notDefined: 'not defined',
  suggestions: 'Suggestions',
  insertResult: 'insert the result',
  replaceExpression: 'replace the expression',
  rounded: 'rounded',
  hexadecimal: 'hexadecimal',
  wordKind: 'word',
  keywordKind: 'keyword',
  snippetKind: 'snippet',
  noSuggestions: 'No suggestions.',
  noNote: 'No markers.',
  noExpression: 'No arithmetic expression at the cursor.',
  noLineComment: 'This language has no line comment.',
  invalidJson: (line: number, col: number) =>
    `Not formatted: this JSON is not closed at line ${line}, column ${col}. Nothing was changed.`,
  invalidXml: (line: number, col: number) =>
    `Not formatted: this XML is not closed at line ${line}, column ${col}. Nothing was changed.`,
  formatUnknown: 'Neither JSON nor XML: nothing to format here.',
  formatTooLarge: 'Too much to format at once – at most 512 MB, also for the result.',
  resultCopied: 'Result copied.',
};

export const EDITOR_TEXTS = translatable('editor', EN, {
  de: {
    label: 'Texteditor',
    trimmed: (n: number) =>
      `Leerraum am Zeilenende in ${n} ${n === 1 ? 'Zeile' : 'Zeilen'} entfernt.`,
    clipboardEmpty: 'Die Zwischenablage enthält keinen Text.',
    clipboardFailed: 'Die Zwischenablage konnte nicht benutzt werden.',
    noMoreMatches: 'Keine weiteren Vorkommen.',
    htmlTooLarge: 'Zu viel für „Als HTML kopieren“ – höchstens 20.000 Zeilen auswählen.',
    copiedHtml: 'Als HTML kopiert.',
    copyRefused: 'Der Browser hat das Kopieren nicht erlaubt – die Tasten noch einmal drücken.',
    sortTooLarge: 'Zu viel zum Sortieren – höchstens 512 MB an Zeilen auswählen.',
    encoding: 'Zeichenkodierung',
    encodingPlaceholder: 'Tippen, um Kodierungen zu filtern',
    lineEndings: 'Zeilenenden',
    lineEndingsPlaceholder: 'Alle Zeilenumbrüche umwandeln in …',
    lf: 'LF – Unix, macOS',
    crlf: 'CRLF – Windows',
    cr: 'CR – klassisches Mac OS',
    status: 'Status',
    position: (line: number, col: number) => `Z ${line}, Sp ${col}`,
    selected: (chars: number, lines: number) =>
      lines > 1 ? `${chars} ausgewählt (${lines} Zeilen)` : `${chars} ausgewählt`,
    carets: (n: number) => `${n} Cursor`,
    lines: (n: string) => `${n} Zeilen`,
    overwrite: 'ÜB',
    caretAt: (line: number, col: number) => `Zeile ${line}, Spalte ${col}`,
    cursors: (n: number) => `${n} Cursor`,
    oneCursor: 'Ein Cursor',
    follow: 'FOLGT',
    followTitle: 'Folgt dem Dateiende – schreibgeschützt',
    wrap: 'Umbruch',
    longUnwrapped: 'lange Zeilen nicht umbrochen',
    plainText: 'Nur Text',
    bom: 'mit BOM',
    mixed: 'gemischt',
    changeEncoding: 'Zeichenkodierung ändern',
    changeLineEndings: 'Zeilenenden umwandeln',
    noColor: 'Am Cursor steht kein Farbwert.',
    noMarker: 'Der Cursor steht auf keinem markierten Wort.',
    markerCount: (word: string, n: string) => `${word} · ${n}×`,
    markerTitle: 'Vorkommen des markierten Worts (F7 / ⇧F7 springen)',
    caretColor: (v: string) => `Farbe ${v}`,
    changeLanguage: 'Sprache ändern',
    notDefined: 'nicht definiert',
    suggestions: 'Vorschläge',
    insertResult: 'Ergebnis einfügen',
    replaceExpression: 'Ausdruck ersetzen',
    rounded: 'gerundet',
    hexadecimal: 'hexadezimal',
    wordKind: 'Wort',
    keywordKind: 'Schlüsselwort',
    snippetKind: 'Baustein',
    noSuggestions: 'Keine Vorschläge.',
    noNote: 'Keine Markierungen.',
    noExpression: 'Am Cursor steht kein Rechenausdruck.',
    noLineComment: 'Diese Sprache hat keinen Zeilenkommentar.',
    invalidJson: (line: number, col: number) =>
      `Nicht formatiert: Dieses JSON ist in Zeile ${line}, Spalte ${col} nicht geschlossen. Nichts wurde geändert.`,
    invalidXml: (line: number, col: number) =>
      `Nicht formatiert: Dieses XML ist in Zeile ${line}, Spalte ${col} nicht geschlossen. Nichts wurde geändert.`,
    formatUnknown: 'Weder JSON noch XML: Hier gibt es nichts zu formatieren.',
    formatTooLarge: 'Zu viel zum Formatieren – höchstens 512 MB, auch für das Ergebnis.',
    resultCopied: 'Ergebnis kopiert.',
  },
  fr: {
    label: 'Éditeur de texte',
    trimmed: (n: number) =>
      `Espaces en fin de ligne supprimés sur ${n} ${n <= 1 ? 'ligne' : 'lignes'}.`,
    clipboardEmpty: 'Le presse-papiers ne contient aucun texte.',
    clipboardFailed: 'Impossible d’utiliser le presse-papiers.',
    noMoreMatches: 'Plus aucune occurrence.',
    htmlTooLarge:
      'Trop volumineux pour « Copier en HTML » – sélectionnez au maximum 20 000 lignes.',
    copiedHtml: 'Copié en HTML.',
    copyRefused: 'Le navigateur n’a pas autorisé la copie – appuyez de nouveau sur les touches.',
    sortTooLarge:
      'Trop volumineux pour trier en une fois – sélectionnez au maximum 512 Mo de lignes.',
    encoding: 'Encodage',
    encodingPlaceholder: 'Tapez pour filtrer les encodages',
    lineEndings: 'Fins de ligne',
    lineEndingsPlaceholder: 'Convertir tous les sauts de ligne en…',
    lf: 'LF – Unix, macOS',
    crlf: 'CRLF – Windows',
    cr: 'CR – Mac OS classique',
    status: 'État',
    position: (line: number, col: number) => `Lig ${line}, Col ${col}`,
    selected: (chars: number, lines: number) =>
      lines > 1
        ? `${chars} ${chars <= 1 ? 'sélectionné' : 'sélectionnés'} (${lines} lignes)`
        : `${chars} ${chars <= 1 ? 'sélectionné' : 'sélectionnés'}`,
    carets: (n: number) => `${n} ${n <= 1 ? 'curseur' : 'curseurs'}`,
    lines: (n: string) => {
      const c = countOf(n);
      return `${n} ${c === 0 || c === 1 ? 'ligne' : 'lignes'}`;
    },
    overwrite: 'ÉCR',
    caretAt: (line: number, col: number) => `Ligne ${line}, colonne ${col}`,
    cursors: (n: number) => `${n} curseurs`,
    oneCursor: 'Un curseur',
    follow: 'SUIT',
    followTitle: 'Suit la fin du fichier – lecture seule',
    wrap: 'Retour ligne',
    longUnwrapped: 'lignes longues non renvoyées',
    plainText: 'Texte brut',
    bom: 'avec BOM',
    mixed: 'mixte',
    changeEncoding: 'Changer l’encodage',
    changeLineEndings: 'Convertir les fins de ligne',
    changeLanguage: 'Changer de langage',
    noColor: 'Aucune valeur de couleur au curseur.',
    noMarker: 'Le curseur ne se trouve sur aucun mot marqué.',
    markerCount: (word: string, n: string) => `${word} · ${n}×`,
    markerTitle: 'Occurrences du mot marqué (F7 / ⇧F7 pour naviguer)',
    caretColor: (v: string) => `Couleur ${v}`,
    notDefined: 'non défini',
    suggestions: 'Suggestions',
    insertResult: 'insérer le résultat',
    replaceExpression: 'remplacer l’expression',
    rounded: 'arrondi',
    hexadecimal: 'hexadécimal',
    wordKind: 'mot',
    keywordKind: 'mot-clé',
    snippetKind: 'extrait',
    noSuggestions: 'Aucune suggestion.',
    noNote: 'Aucun marqueur.',
    noExpression: 'Aucune expression arithmétique au curseur.',
    noLineComment: 'Ce langage n’a pas de commentaire de ligne.',
    invalidJson: (line: number, col: number) =>
      `Non mis en forme : ce JSON n’est pas fermé à la ligne ${line}, colonne ${col}. Rien n’a été modifié.`,
    invalidXml: (line: number, col: number) =>
      `Non mis en forme : ce XML n’est pas fermé à la ligne ${line}, colonne ${col}. Rien n’a été modifié.`,
    formatUnknown: 'Ni JSON ni XML : rien à mettre en forme ici.',
    formatTooLarge: 'Trop pour une mise en forme – 512 Mo au plus, résultat compris.',
    resultCopied: 'Résultat copié.',
  },
  es: {
    label: 'Editor de texto',
    trimmed: (n: number) =>
      `Espacios al final de línea eliminados en ${n} ${n === 1 ? 'línea' : 'líneas'}.`,
    clipboardEmpty: 'El portapapeles no contiene texto.',
    clipboardFailed: 'No se pudo usar el portapapeles.',
    noMoreMatches: 'No hay más apariciones.',
    htmlTooLarge:
      'Demasiado grande para «Copiar como HTML» – selecciona como máximo 20 000 líneas.',
    copiedHtml: 'Copiado como HTML.',
    copyRefused: 'El navegador no permitió copiar: pulse las teclas otra vez.',
    sortTooLarge: 'Demasiado para ordenar de una vez – selecciona como máximo 512 MB de líneas.',
    encoding: 'Codificación',
    encodingPlaceholder: 'Escribe para filtrar codificaciones',
    lineEndings: 'Finales de línea',
    lineEndingsPlaceholder: 'Convertir cada salto de línea a…',
    lf: 'LF – Unix, macOS',
    crlf: 'CRLF – Windows',
    cr: 'CR – Mac OS clásico',
    status: 'Estado',
    position: (line: number, col: number) => `Lín ${line}, Col ${col}`,
    selected: (chars: number, lines: number) =>
      lines > 1
        ? `${chars} ${chars === 1 ? 'seleccionado' : 'seleccionados'} (${lines} líneas)`
        : `${chars} ${chars === 1 ? 'seleccionado' : 'seleccionados'}`,
    carets: (n: number) => `${n} ${n === 1 ? 'cursor' : 'cursores'}`,
    lines: (n: string) => `${n} ${countOf(n) === 1 ? 'línea' : 'líneas'}`,
    overwrite: 'SOB',
    caretAt: (line: number, col: number) => `Línea ${line}, columna ${col}`,
    cursors: (n: number) => `${n} cursores`,
    oneCursor: 'Un cursor',
    follow: 'SIGUE',
    followTitle: 'Sigue el final del archivo – solo lectura',
    wrap: 'Ajuste',
    longUnwrapped: 'líneas largas sin ajustar',
    plainText: 'Texto plano',
    bom: 'con BOM',
    mixed: 'mixto',
    changeEncoding: 'Cambiar la codificación',
    changeLineEndings: 'Convertir los finales de línea',
    changeLanguage: 'Cambiar el lenguaje',
    noColor: 'No hay ningún valor de color en el cursor.',
    noMarker: 'El cursor no está sobre ninguna palabra marcada.',
    markerCount: (word: string, n: string) => `${word} · ${n}×`,
    markerTitle: 'Apariciones de la palabra marcada (F7 / ⇧F7 para saltar)',
    caretColor: (v: string) => `Color ${v}`,
    notDefined: 'no definido',
    suggestions: 'Sugerencias',
    insertResult: 'insertar el resultado',
    replaceExpression: 'reemplazar la expresión',
    rounded: 'redondeado',
    hexadecimal: 'hexadecimal',
    wordKind: 'palabra',
    keywordKind: 'palabra clave',
    snippetKind: 'fragmento',
    noSuggestions: 'Sin sugerencias.',
    noNote: 'Sin marcadores.',
    noExpression: 'No hay ninguna expresión aritmética en el cursor.',
    noLineComment: 'Este lenguaje no tiene comentario de línea.',
    invalidJson: (line: number, col: number) =>
      `Sin formato: este JSON no está cerrado en la línea ${line}, columna ${col}. No se cambió nada.`,
    invalidXml: (line: number, col: number) =>
      `Sin formato: este XML no está cerrado en la línea ${line}, columna ${col}. No se cambió nada.`,
    formatUnknown: 'Ni JSON ni XML: aquí no hay nada que formatear.',
    formatTooLarge:
      'Demasiado para dar formato de una vez – como máximo 512 MB, también el resultado.',
    resultCopied: 'Resultado copiado.',
  },
  pl: {
    label: 'Edytor tekstu',
    trimmed: (n: number) =>
      `Usunięto końcowe białe znaki (${n} ${plPlural(n, 'wiersz', 'wiersze', 'wierszy')}).`,
    clipboardEmpty: 'Schowek nie zawiera tekstu.',
    clipboardFailed: 'Nie udało się użyć schowka.',
    noMoreMatches: 'Brak kolejnych wystąpień.',
    htmlTooLarge: 'Za dużo dla „Kopiuj jako HTML” – zaznacz najwyżej 20 000 wierszy.',
    copiedHtml: 'Skopiowano jako HTML.',
    copyRefused: 'Przeglądarka nie zezwoliła na kopiowanie – naciśnij klawisze jeszcze raz.',
    sortTooLarge: 'Za dużo do jednorazowego sortowania – zaznacz najwyżej 512 MB wierszy.',
    encoding: 'Kodowanie',
    encodingPlaceholder: 'Wpisz, aby filtrować kodowania',
    lineEndings: 'Końce wierszy',
    lineEndingsPlaceholder: 'Zamień wszystkie końce wierszy na…',
    lf: 'LF – Unix, macOS',
    crlf: 'CRLF – Windows',
    cr: 'CR – klasyczny Mac OS',
    status: 'Stan',
    position: (line: number, col: number) => `Wrs ${line}, Kol ${col}`,
    selected: (chars: number, lines: number) =>
      lines > 1
        ? `zaznaczono ${chars} (${lines} ${plPlural(lines, 'wiersz', 'wiersze', 'wierszy')})`
        : `zaznaczono ${chars}`,
    carets: (n: number) => `${n} ${plPlural(n, 'kursor', 'kursory', 'kursorów')}`,
    lines: (n: string) => `${n} ${plPlural(countOf(n), 'wiersz', 'wiersze', 'wierszy')}`,
    overwrite: 'NAD',
    caretAt: (line: number, col: number) => `Wiersz ${line}, kolumna ${col}`,
    cursors: (n: number) => `Kursory: ${n}`,
    oneCursor: 'Jeden kursor',
    follow: 'ŚLEDZI',
    followTitle: 'Śledzi koniec pliku – tylko do odczytu',
    wrap: 'Zawijanie',
    longUnwrapped: 'długie wiersze bez zawijania',
    plainText: 'Zwykły tekst',
    bom: 'z BOM',
    mixed: 'mieszane',
    changeEncoding: 'Zmień kodowanie',
    changeLineEndings: 'Przekonwertuj końce wierszy',
    changeLanguage: 'Zmień język składni',
    noColor: 'Pod kursorem nie ma wartości koloru.',
    noMarker: 'Kursor nie stoi na oznaczonym słowie.',
    markerCount: (word: string, n: string) => `${word} · ${n}×`,
    markerTitle: 'Wystąpienia oznaczonego słowa (F7 / ⇧F7 przeskakuje)',
    caretColor: (v: string) => `Kolor ${v}`,
    notDefined: 'niezdefiniowane',
    suggestions: 'Podpowiedzi',
    insertResult: 'wstaw wynik',
    replaceExpression: 'zastąp wyrażenie',
    rounded: 'zaokrąglone',
    hexadecimal: 'szesnastkowo',
    wordKind: 'słowo',
    keywordKind: 'słowo kluczowe',
    snippetKind: 'fragment',
    noSuggestions: 'Brak podpowiedzi.',
    noNote: 'Brak znaczników.',
    noExpression: 'Pod kursorem nie ma wyrażenia arytmetycznego.',
    noLineComment: 'Ten język nie ma komentarza wierszowego.',
    invalidJson: (line: number, col: number) =>
      `Nie sformatowano: ten JSON nie jest zamknięty w wierszu ${line}, kolumnie ${col}. Nic nie zmieniono.`,
    invalidXml: (line: number, col: number) =>
      `Nie sformatowano: ten XML nie jest zamknięty w wierszu ${line}, kolumnie ${col}. Nic nie zmieniono.`,
    formatUnknown: 'Ani JSON, ani XML: nie ma tu czego formatować.',
    formatTooLarge: 'Za dużo do jednorazowego formatowania – najwyżej 512 MB, także dla wyniku.',
    resultCopied: 'Wynik skopiowany.',
  },
  ru: {
    label: 'Текстовый редактор',
    trimmed: (n: number) =>
      `Пробелы в конце удалены (${n} ${ruPlural(n, 'строка', 'строки', 'строк')}).`,
    clipboardEmpty: 'Буфер обмена не содержит текста.',
    clipboardFailed: 'Не удалось обратиться к буферу обмена.',
    noMoreMatches: 'Больше вхождений нет.',
    htmlTooLarge: 'Слишком много для «Копировать как HTML» — выделите не более 20 000 строк.',
    copiedHtml: 'Скопировано как HTML.',
    copyRefused: 'Браузер не разрешил копирование – нажмите клавиши ещё раз.',
    sortTooLarge: 'Слишком большой объём для сортировки — выделите не более 512 МБ строк.',
    encoding: 'Кодировка',
    encodingPlaceholder: 'Введите для фильтрации кодировок',
    lineEndings: 'Окончания строк',
    lineEndingsPlaceholder: 'Преобразовать все переводы строк в…',
    lf: 'LF – Unix, macOS',
    crlf: 'CRLF – Windows',
    cr: 'CR – классическая Mac OS',
    status: 'Состояние',
    position: (line: number, col: number) => `Стр ${line}, Стб ${col}`,
    selected: (chars: number, lines: number) =>
      lines > 1
        ? `выделено: ${chars} (${lines} ${ruPlural(lines, 'строка', 'строки', 'строк')})`
        : `выделено: ${chars}`,
    carets: (n: number) => `${n} ${ruPlural(n, 'курсор', 'курсора', 'курсоров')}`,
    lines: (n: string) => `${n} ${ruPlural(countOf(n), 'строка', 'строки', 'строк')}`,
    overwrite: 'ЗАМ',
    caretAt: (line: number, col: number) => `Строка ${line}, столбец ${col}`,
    cursors: (n: number) => `Курсоров: ${n}`,
    oneCursor: 'Один курсор',
    follow: 'СЛЕД',
    followTitle: 'Следит за концом файла – только чтение',
    wrap: 'Перенос',
    longUnwrapped: 'длинные строки без переноса',
    plainText: 'Обычный текст',
    bom: 'с BOM',
    mixed: 'смешанные',
    changeEncoding: 'Сменить кодировку',
    changeLineEndings: 'Преобразовать окончания строк',
    changeLanguage: 'Сменить язык',
    noColor: 'Под курсором нет значения цвета.',
    noMarker: 'Курсор не находится на отмеченном слове.',
    markerCount: (word: string, n: string) => `${word} · ${n}×`,
    markerTitle: 'Вхождения отмеченного слова (переход: F7 / ⇧F7)',
    caretColor: (v: string) => `Цвет ${v}`,
    notDefined: 'не определено',
    suggestions: 'Подсказки',
    insertResult: 'вставить результат',
    replaceExpression: 'заменить выражение',
    rounded: 'округлено',
    hexadecimal: 'шестнадцатеричное',
    wordKind: 'слово',
    keywordKind: 'ключевое слово',
    snippetKind: 'фрагмент',
    noSuggestions: 'Нет подсказок.',
    noNote: 'Нет отметок.',
    noExpression: 'Под курсором нет арифметического выражения.',
    noLineComment: 'В этом языке нет строчного комментария.',
    invalidJson: (line: number, col: number) =>
      `Не отформатировано: этот JSON не закрыт в строке ${line}, столбце ${col}. Ничего не изменено.`,
    invalidXml: (line: number, col: number) =>
      `Не отформатировано: этот XML не закрыт в строке ${line}, столбце ${col}. Ничего не изменено.`,
    formatUnknown: 'Ни JSON, ни XML: здесь нечего форматировать.',
    formatTooLarge: 'Слишком много для форматирования — не более 512 МБ, включая результат.',
    resultCopied: 'Результат скопирован.',
  },
});

/** A notice code of the engine as text (`''` = nothing to say). */
export function noticeText(code: string): string {
  // `invalid_json:line:col`, `invalid_xml:line:col` (design 039)
  const broken = /^invalid_(json|xml):(\d+):(\d+)$/.exec(code);
  if (broken) {
    const [line, col] = [Number(broken[2]), Number(broken[3])];
    return broken[1] === 'json'
      ? EDITOR_TEXTS.invalidJson(line, col)
      : EDITOR_TEXTS.invalidXml(line, col);
  }
  switch (code) {
    case 'format_unknown':
      return EDITOR_TEXTS.formatUnknown;
    case 'format_too_large':
      return EDITOR_TEXTS.formatTooLarge;
    case 'clipboard_empty':
      return EDITOR_TEXTS.clipboardEmpty;
    case 'clipboard_failed':
      return EDITOR_TEXTS.clipboardFailed;
    case 'no_more_matches':
      return EDITOR_TEXTS.noMoreMatches;
    case 'html_too_large':
      return EDITOR_TEXTS.htmlTooLarge;
    case 'sort_too_large':
      return EDITOR_TEXTS.sortTooLarge;
    case 'no_color':
      return EDITOR_TEXTS.noColor;
    case 'no_marker':
      return EDITOR_TEXTS.noMarker;
    case 'no_expression':
      return EDITOR_TEXTS.noExpression;
    case 'no_line_comment':
      return EDITOR_TEXTS.noLineComment;
    case 'no_suggestions':
      return EDITOR_TEXTS.noSuggestions;
    case 'no_note':
      return EDITOR_TEXTS.noNote;
    case 'result_copied':
      return EDITOR_TEXTS.resultCopied;
    default:
      return '';
  }
}
