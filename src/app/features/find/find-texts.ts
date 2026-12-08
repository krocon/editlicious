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

/** Texts of find/replace and go-to-line (English = source, German below; design 009). */
const EN = {
  find: 'Find',
  replace: 'Replace',
  replaceOne: 'Replace',
  replaceAll: 'Replace all',
  next: 'Next match',
  prev: 'Previous match',
  close: 'Close',
  caseSensitive: 'Match case',
  wholeWord: 'Whole word',
  regex: 'Regular expression',
  toggleReplace: 'Toggle replace',
  noMatch: 'No matches',
  invalid: 'Invalid pattern',
  count: (current: number, total: number) =>
    current > 0 ? `${current} of ${total}` : `${total} ${total === 1 ? 'match' : 'matches'}`,
  replaced: (n: number) => `Replaced ${n} ${n === 1 ? 'match' : 'matches'}.`,
  gotoLabel: 'Go to line',
  gotoPlaceholder: 'line or line:column',
};

export const FIND_TEXTS = translatable('find', EN, {
  de: {
    find: 'Suchen',
    replace: 'Ersetzen',
    replaceOne: 'Ersetzen',
    replaceAll: 'Alle ersetzen',
    next: 'Nächster Treffer',
    prev: 'Vorheriger Treffer',
    close: 'Schließen',
    caseSensitive: 'Groß-/Kleinschreibung',
    wholeWord: 'Ganzes Wort',
    regex: 'Regulärer Ausdruck',
    toggleReplace: 'Ersetzen ein/aus',
    noMatch: 'Keine Treffer',
    invalid: 'Ungültiges Muster',
    count: (current: number, total: number) =>
      current > 0 ? `${current} von ${total}` : `${total} ${total === 1 ? 'Treffer' : 'Treffer'}`,
    replaced: (n: number) => `${n} ${n === 1 ? 'Treffer' : 'Treffer'} ersetzt.`,
    gotoLabel: 'Gehe zu Zeile',
    gotoPlaceholder: 'Zeile oder Zeile:Spalte',
  },
  fr: {
    find: 'Rechercher',
    replace: 'Remplacer',
    replaceOne: 'Remplacer',
    replaceAll: 'Tout remplacer',
    next: 'Occurrence suivante',
    prev: 'Occurrence précédente',
    close: 'Fermer',
    caseSensitive: 'Respecter la casse',
    wholeWord: 'Mot entier',
    regex: 'Expression régulière',
    toggleReplace: 'Afficher/masquer le remplacement',
    noMatch: 'Aucun résultat',
    invalid: 'Motif invalide',
    count: (current: number, total: number) =>
      current > 0 ? `${current} sur ${total}` : `${total} ${total <= 1 ? 'résultat' : 'résultats'}`,
    replaced: (n: number) => `${n} ${n <= 1 ? 'résultat remplacé' : 'résultats remplacés'}.`,
    gotoLabel: 'Aller à la ligne',
    gotoPlaceholder: 'ligne ou ligne:colonne',
  },
  es: {
    find: 'Buscar',
    replace: 'Reemplazar',
    replaceOne: 'Reemplazar',
    replaceAll: 'Reemplazar todo',
    next: 'Siguiente coincidencia',
    prev: 'Coincidencia anterior',
    close: 'Cerrar',
    caseSensitive: 'Distinguir mayúsculas',
    wholeWord: 'Palabra completa',
    regex: 'Expresión regular',
    toggleReplace: 'Mostrar/ocultar reemplazo',
    noMatch: 'Sin coincidencias',
    invalid: 'Patrón no válido',
    count: (current: number, total: number) =>
      current > 0
        ? `${current} de ${total}`
        : `${total} ${total === 1 ? 'coincidencia' : 'coincidencias'}`,
    replaced: (n: number) =>
      `${n} ${n === 1 ? 'coincidencia reemplazada' : 'coincidencias reemplazadas'}.`,
    gotoLabel: 'Ir a la línea',
    gotoPlaceholder: 'línea o línea:columna',
  },
  pl: {
    find: 'Znajdź',
    replace: 'Zamień',
    replaceOne: 'Zamień',
    replaceAll: 'Zamień wszystko',
    next: 'Następny wynik',
    prev: 'Poprzedni wynik',
    close: 'Zamknij',
    caseSensitive: 'Rozróżniaj wielkość liter',
    wholeWord: 'Całe słowo',
    regex: 'Wyrażenie regularne',
    toggleReplace: 'Pokaż/ukryj zamianę',
    noMatch: 'Brak wyników',
    invalid: 'Nieprawidłowy wzorzec',
    count: (current: number, total: number) =>
      current > 0
        ? `${current} z ${total}`
        : `${total} ${plPlural(total, 'wynik', 'wyniki', 'wyników')}`,
    replaced: (n: number) => `Zastąpiono ${n} ${plPlural(n, 'wynik', 'wyniki', 'wyników')}.`,
    gotoLabel: 'Przejdź do wiersza',
    gotoPlaceholder: 'wiersz lub wiersz:kolumna',
  },
  ru: {
    find: 'Найти',
    replace: 'Заменить',
    replaceOne: 'Заменить',
    replaceAll: 'Заменить все',
    next: 'Следующее совпадение',
    prev: 'Предыдущее совпадение',
    close: 'Закрыть',
    caseSensitive: 'Учитывать регистр',
    wholeWord: 'Слово целиком',
    regex: 'Регулярное выражение',
    toggleReplace: 'Показать/скрыть замену',
    noMatch: 'Нет совпадений',
    invalid: 'Недопустимый шаблон',
    count: (current: number, total: number) =>
      current > 0
        ? `${current} из ${total}`
        : `${total} ${ruPlural(total, 'совпадение', 'совпадения', 'совпадений')}`,
    replaced: (n: number) =>
      `Заменено: ${n} ${ruPlural(n, 'совпадение', 'совпадения', 'совпадений')}.`,
    gotoLabel: 'Перейти к строке',
    gotoPlaceholder: 'строка или строка:столбец',
  },
});
