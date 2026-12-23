import { translatable } from '../../core/i18n/i18n';

/** Texts of files and tabs (English = source, German below; design 009). */
const EN = {
  untitled: 'Untitled',
  appName: 'editlicious',
  tabs: 'Open files',
  close: 'Close',
  unsavedTitle: 'Unsaved changes',
  unsaved: (name: string) => `Save the changes to “${name}” before closing?`,
  save: 'Save',
  dontSave: 'Don’t save',
  cancel: 'Cancel',
  unmappableTitle: 'Character cannot be saved',
  unmappable: (name: string, encoding: string, where: string) =>
    `“${name}” contains a character (line ${where}) that ${encoding} cannot store. Save as UTF-8 instead?`,
  saveUtf8: 'Save as UTF-8',
  changedTitle: 'File changed on disk',
  changed: (name: string) =>
    `“${name}” was changed by another program. Reload it and lose your unsaved changes?`,
  reload: 'Reload',
  keepMine: 'Keep my version',
  reloaded: (name: string) => `“${name}” was changed on disk and reloaded.`,
  missing: (name: string) => `“${name}” no longer exists on disk.`,
  opening: (name: string) => `Opening ${name}…`,
  openFailed: (name: string, why: string) => `“${name}” could not be opened: ${why}`,
  saveFailed: (name: string, why: string) => `“${name}” could not be saved: ${why}`,
  saved: (name: string) => `Saved ${name}.`,
  writeInterrupted: (name: string, copy: string) =>
    `Writing “${name}” broke off – the file is incomplete. Everything you wanted to save is in “${copy}”.`,
  encodingTitle: (enc: string) => `Encoding ${enc}`,
  encodingQuestion: (name: string, enc: string) =>
    `Read “${name}” again as ${enc} (if it shows wrong characters), or save it in ${enc} (convert)?`,
  encodingDirty: (name: string, enc: string) =>
    `Read “${name}” again as ${enc} – your unsaved changes are lost –, or save it in ${enc} (convert)?`,
  reopenWith: 'Read again',
  convertTo: 'Save converted',
  reopened: (name: string, enc: string) => `“${name}” read again as ${enc}.`,
  overwrite: (name: string) =>
    `“${name}” was changed by another program since you opened it. Overwrite those changes with yours?`,
  overwriteButton: 'Overwrite',
  lossyTitle: 'Unreadable characters',
  lossy: (name: string, enc: string) =>
    `Some bytes of “${name}” are not valid ${enc} and are shown as “�”. Saving writes “�” in their place – the original bytes are lost. Try “Encoding…” to read the file in another encoding first.`,
  saveAnyway: 'Save anyway',
  inexactTitle: 'Bytes would change',
  inexact: (name: string, enc: string) =>
    `“${name}” holds characters that ${enc} writes with other bytes than the file has now. Saving changes those bytes – also where you edited nothing; the text stays the same. Try “Encoding…” to read the file in another encoding first.`,
  notTextTitle: 'Not a text file?',
  notText: (name: string) =>
    `“${name}” does not look like text. Open it anyway? As text every byte is shown as a character; with “Open with encoding…” you choose how the bytes are read.`,
  openAsText: 'Open as text',
  openWithEncoding: 'Open with encoding…',
  pickEncoding: (name: string) => `Encoding of “${name}”`,
  pickEncodingPlaceholder: 'Type to filter encodings',
  nulBytes: (name: string) =>
    `“${name}” contains NUL bytes – they are shown as ␀ and stay in the file.`,
  openPathTitle: 'Open path',
  openPathPlaceholder: 'e.g. ~/Documents/notes.txt',
  openPathHint: 'Tab completes · ↑/↓ choose · Enter opens',
  openPathEntries: 'Matching files and folders',
  openPathMore: 'More entries – keep typing to narrow them down.',
  openPathOpen: 'Open',
};

export const DOC_TEXTS = translatable('documents', EN, {
  de: {
    untitled: 'Unbenannt',
    appName: 'editlicious',
    tabs: 'Offene Dateien',
    close: 'Schließen',
    unsavedTitle: 'Ungespeicherte Änderungen',
    unsaved: (name: string) => `Änderungen an „${name}“ vor dem Schließen speichern?`,
    save: 'Speichern',
    dontSave: 'Nicht speichern',
    cancel: 'Abbrechen',
    unmappableTitle: 'Zeichen kann nicht gespeichert werden',
    unmappable: (name: string, encoding: string, where: string) =>
      `„${name}“ enthält ein Zeichen (Zeile ${where}), das ${encoding} nicht speichern kann. Stattdessen als UTF-8 speichern?`,
    saveUtf8: 'Als UTF-8 speichern',
    changedTitle: 'Datei wurde geändert',
    changed: (name: string) =>
      `„${name}“ wurde von einem anderen Programm geändert. Neu laden und die ungespeicherten Änderungen verwerfen?`,
    reload: 'Neu laden',
    keepMine: 'Meine Fassung behalten',
    reloaded: (name: string) => `„${name}“ wurde geändert und neu geladen.`,
    missing: (name: string) => `„${name}“ gibt es nicht mehr.`,
    opening: (name: string) => `${name} wird geöffnet …`,
    openFailed: (name: string, why: string) => `„${name}“ konnte nicht geöffnet werden: ${why}`,
    saveFailed: (name: string, why: string) => `„${name}“ konnte nicht gespeichert werden: ${why}`,
    saved: (name: string) => `${name} gespeichert.`,
    writeInterrupted: (name: string, copy: string) =>
      `Das Schreiben von „${name}“ brach ab – die Datei ist unvollständig. Alles, was gespeichert werden sollte, liegt in „${copy}“.`,
    encodingTitle: (enc: string) => `Zeichenkodierung ${enc}`,
    encodingQuestion: (name: string, enc: string) =>
      `„${name}“ neu als ${enc} lesen (wenn Zeichen falsch aussehen) oder in ${enc} speichern (umwandeln)?`,
    encodingDirty: (name: string, enc: string) =>
      `„${name}“ neu als ${enc} lesen – die ungespeicherten Änderungen gehen verloren – oder in ${enc} speichern (umwandeln)?`,
    reopenWith: 'Neu lesen',
    convertTo: 'Umgewandelt speichern',
    reopened: (name: string, enc: string) => `„${name}“ neu als ${enc} gelesen.`,
    overwrite: (name: string) =>
      `„${name}“ wurde seit dem Öffnen von einem anderen Programm geändert. Diese Änderungen mit deinen überschreiben?`,
    overwriteButton: 'Überschreiben',
    lossyTitle: 'Unlesbare Zeichen',
    lossy: (name: string, enc: string) =>
      `Einige Bytes von „${name}“ sind kein gültiges ${enc} und werden als „�“ gezeigt. Beim Speichern steht dort „�“ – die ursprünglichen Bytes gehen verloren. Mit „Zeichenkodierung …“ lässt sich die Datei vorher in einer anderen Kodierung lesen.`,
    saveAnyway: 'Trotzdem speichern',
    inexactTitle: 'Bytes würden sich ändern',
    inexact: (name: string, enc: string) =>
      `„${name}“ enthält Zeichen, die ${enc} mit anderen Bytes schreibt, als jetzt in der Datei stehen. Speichern ändert diese Bytes – auch dort, wo du nichts bearbeitet hast; der Text bleibt gleich. Versuche zuerst „Zeichenkodierung …“, um die Datei in einer anderen Kodierung zu lesen.`,
    notTextTitle: 'Keine Textdatei?',
    notText: (name: string) =>
      `„${name}“ sieht nicht nach Text aus. Trotzdem öffnen? Als Text wird jedes Byte als Zeichen gezeigt; mit „Mit Kodierung öffnen …“ wählst du, wie die Bytes gelesen werden.`,
    openAsText: 'Als Text öffnen',
    openWithEncoding: 'Mit Kodierung öffnen …',
    pickEncoding: (name: string) => `Zeichenkodierung von „${name}“`,
    pickEncodingPlaceholder: 'Tippen, um Kodierungen zu filtern',
    nulBytes: (name: string) =>
      `„${name}“ enthält NUL-Bytes – sie werden als ␀ gezeigt und bleiben in der Datei.`,
    openPathTitle: 'Pfad öffnen',
    openPathPlaceholder: 'z. B. ~/Dokumente/notizen.txt',
    openPathHint: 'Tab ergänzt · ↑/↓ wählen · Enter öffnet',
    openPathEntries: 'Passende Dateien und Ordner',
    openPathMore: 'Weitere Einträge – weitertippen grenzt sie ein.',
    openPathOpen: 'Öffnen',
  },
  fr: {
    untitled: 'Sans titre',
    appName: 'editlicious',
    tabs: 'Fichiers ouverts',
    close: 'Fermer',
    unsavedTitle: 'Modifications non enregistrées',
    unsaved: (name: string) =>
      `Enregistrer les modifications apportées à « ${name} » avant de fermer ?`,
    save: 'Enregistrer',
    dontSave: 'Ne pas enregistrer',
    cancel: 'Annuler',
    unmappableTitle: 'Caractère impossible à enregistrer',
    unmappable: (name: string, encoding: string, where: string) =>
      `« ${name} » contient un caractère (ligne ${where}) que ${encoding} ne peut pas enregistrer. Enregistrer plutôt en UTF-8 ?`,
    saveUtf8: 'Enregistrer en UTF-8',
    changedTitle: 'Fichier modifié sur le disque',
    changed: (name: string) =>
      `« ${name} » a été modifié par un autre programme. Le recharger et perdre vos modifications non enregistrées ?`,
    reload: 'Recharger',
    keepMine: 'Garder ma version',
    reloaded: (name: string) => `« ${name} » a été modifié sur le disque et rechargé.`,
    missing: (name: string) => `« ${name} » n’existe plus sur le disque.`,
    opening: (name: string) => `Ouverture de ${name}…`,
    openFailed: (name: string, why: string) => `Impossible d’ouvrir « ${name} » : ${why}`,
    saveFailed: (name: string, why: string) => `Impossible d’enregistrer « ${name} » : ${why}`,
    saved: (name: string) => `${name} enregistré.`,
    writeInterrupted: (name: string, copy: string) =>
      `L’écriture de « ${name} » a été interrompue – le fichier est incomplet. Tout ce qui devait être enregistré se trouve dans « ${copy} ».`,
    encodingTitle: (enc: string) => `Encodage ${enc}`,
    encodingQuestion: (name: string, enc: string) =>
      `Relire « ${name} » en ${enc} (si des caractères s’affichent mal) ou l’enregistrer en ${enc} (convertir) ?`,
    encodingDirty: (name: string, enc: string) =>
      `Relire « ${name} » en ${enc} – vos modifications non enregistrées seront perdues – ou l’enregistrer en ${enc} (convertir) ?`,
    reopenWith: 'Relire',
    convertTo: 'Enregistrer converti',
    reopened: (name: string, enc: string) => `« ${name} » relu en ${enc}.`,
    overwrite: (name: string) =>
      `« ${name} » a été modifié par un autre programme depuis son ouverture. Écraser ces modifications par les vôtres ?`,
    overwriteButton: 'Écraser',
    lossyTitle: 'Caractères illisibles',
    lossy: (name: string, enc: string) =>
      `Certains octets de « ${name} » ne sont pas valides en ${enc} et s’affichent sous forme de « \uFFFD ». L’enregistrement écrira « \uFFFD » à leur place – les octets d’origine seront perdus. Essayez d’abord « Encodage… » pour lire le fichier dans un autre encodage.`,
    saveAnyway: 'Enregistrer quand même',
    inexactTitle: 'Des octets changeraient',
    inexact: (name: string, enc: string) =>
      `« ${name} » contient des caractères que ${enc} écrit avec d’autres octets que ceux du fichier actuel. L’enregistrement modifie ces octets – même là où vous n’avez rien changé ; le texte reste le même. Essayez d’abord « Encodage… » pour lire le fichier dans un autre encodage.`,
    notTextTitle: 'Pas un fichier texte ?',
    notText: (name: string) =>
      `« ${name} » ne ressemble pas à du texte. L’ouvrir quand même ? En texte, chaque octet est affiché comme un caractère ; « Ouvrir avec un encodage… » permet de choisir comment lire les octets.`,
    openAsText: 'Ouvrir comme texte',
    openWithEncoding: 'Ouvrir avec un encodage…',
    pickEncoding: (name: string) => `Encodage de « ${name} »`,
    pickEncodingPlaceholder: 'Tapez pour filtrer les encodages',
    nulBytes: (name: string) =>
      `« ${name} » contient des octets NUL – ils sont affichés comme ␀ et restent dans le fichier.`,
    openPathTitle: 'Ouvrir un chemin',
    openPathPlaceholder: 'p. ex. ~/Documents/notes.txt',
    openPathHint: 'Tab complète · ↑/↓ choisit · Entrée ouvre',
    openPathEntries: 'Fichiers et dossiers correspondants',
    openPathMore: 'Autres entrées – continuez à taper pour affiner.',
    openPathOpen: 'Ouvrir',
  },
  es: {
    untitled: 'Sin título',
    appName: 'editlicious',
    tabs: 'Archivos abiertos',
    close: 'Cerrar',
    unsavedTitle: 'Cambios sin guardar',
    unsaved: (name: string) => `¿Guardar los cambios en «${name}» antes de cerrar?`,
    save: 'Guardar',
    dontSave: 'No guardar',
    cancel: 'Cancelar',
    unmappableTitle: 'No se puede guardar el carácter',
    unmappable: (name: string, encoding: string, where: string) =>
      `«${name}» contiene un carácter (línea ${where}) que ${encoding} no puede guardar. ¿Guardar como UTF-8 en su lugar?`,
    saveUtf8: 'Guardar como UTF-8',
    changedTitle: 'Archivo modificado en el disco',
    changed: (name: string) =>
      `Otro programa modificó «${name}». ¿Recargarlo y perder los cambios sin guardar?`,
    reload: 'Recargar',
    keepMine: 'Conservar mi versión',
    reloaded: (name: string) => `«${name}» cambió en el disco y se volvió a cargar.`,
    missing: (name: string) => `«${name}» ya no existe en el disco.`,
    opening: (name: string) => `Abriendo ${name}…`,
    openFailed: (name: string, why: string) => `No se pudo abrir «${name}»: ${why}`,
    saveFailed: (name: string, why: string) => `No se pudo guardar «${name}»: ${why}`,
    saved: (name: string) => `${name} guardado.`,
    writeInterrupted: (name: string, copy: string) =>
      `La escritura de «${name}» se interrumpió: el archivo está incompleto. Todo lo que se iba a guardar está en «${copy}».`,
    encodingTitle: (enc: string) => `Codificación ${enc}`,
    encodingQuestion: (name: string, enc: string) =>
      `¿Volver a leer «${name}» como ${enc} (si muestra caracteres incorrectos) o guardarlo en ${enc} (convertir)?`,
    encodingDirty: (name: string, enc: string) =>
      `¿Volver a leer «${name}» como ${enc} – se perderán los cambios sin guardar – o guardarlo en ${enc} (convertir)?`,
    reopenWith: 'Volver a leer',
    convertTo: 'Guardar convertido',
    reopened: (name: string, enc: string) => `«${name}» vuelto a leer como ${enc}.`,
    overwrite: (name: string) =>
      `Otro programa modificó «${name}» desde que lo abriste. ¿Sobrescribir esos cambios con los tuyos?`,
    overwriteButton: 'Sobrescribir',
    lossyTitle: 'Caracteres ilegibles',
    lossy: (name: string, enc: string) =>
      `Algunos bytes de «${name}» no son válidos en ${enc} y se muestran como «\uFFFD». Al guardar se escribirá «\uFFFD» en su lugar y se perderán los bytes originales. Prueba primero «Codificación…» para leer el archivo con otra codificación.`,
    saveAnyway: 'Guardar de todos modos',
    inexactTitle: 'Cambiarían bytes',
    inexact: (name: string, enc: string) =>
      `«${name}» contiene caracteres que ${enc} escribe con otros bytes que los que tiene ahora el archivo. Al guardar cambian esos bytes, también donde no editaste nada; el texto sigue igual. Prueba antes «Codificación…» para leer el archivo con otra codificación.`,
    notTextTitle: '¿No es un archivo de texto?',
    notText: (name: string) =>
      `«${name}» no parece texto. ¿Abrirlo de todos modos? Como texto, cada byte se muestra como un carácter; con «Abrir con codificación…» eliges cómo se leen los bytes.`,
    openAsText: 'Abrir como texto',
    openWithEncoding: 'Abrir con codificación…',
    pickEncoding: (name: string) => `Codificación de «${name}»`,
    pickEncodingPlaceholder: 'Escribe para filtrar codificaciones',
    nulBytes: (name: string) =>
      `«${name}» contiene bytes NUL: se muestran como ␀ y permanecen en el archivo.`,
    openPathTitle: 'Abrir ruta',
    openPathPlaceholder: 'p. ej., ~/Documentos/notas.txt',
    openPathHint: 'Tab completa · ↑/↓ elige · Intro abre',
    openPathEntries: 'Archivos y carpetas coincidentes',
    openPathMore: 'Hay más entradas – sigue escribiendo para acotarlas.',
    openPathOpen: 'Abrir',
  },
  pl: {
    untitled: 'Bez tytułu',
    appName: 'editlicious',
    tabs: 'Otwarte pliki',
    close: 'Zamknij',
    unsavedTitle: 'Niezapisane zmiany',
    unsaved: (name: string) => `Zapisać zmiany w pliku „${name}” przed zamknięciem?`,
    save: 'Zapisz',
    dontSave: 'Nie zapisuj',
    cancel: 'Anuluj',
    unmappableTitle: 'Nie można zapisać znaku',
    unmappable: (name: string, encoding: string, where: string) =>
      `Plik „${name}” zawiera znak (wiersz ${where}), którego kodowanie ${encoding} nie może zapisać. Zapisać jako UTF-8?`,
    saveUtf8: 'Zapisz jako UTF-8',
    changedTitle: 'Plik zmienił się na dysku',
    changed: (name: string) =>
      `Plik „${name}” został zmieniony przez inny program. Wczytać go ponownie i odrzucić niezapisane zmiany?`,
    reload: 'Wczytaj ponownie',
    keepMine: 'Zachowaj moją wersję',
    reloaded: (name: string) => `Plik „${name}” zmienił się na dysku i został wczytany ponownie.`,
    missing: (name: string) => `Plik „${name}” nie istnieje już na dysku.`,
    opening: (name: string) => `Otwieranie ${name}…`,
    openFailed: (name: string, why: string) => `Nie udało się otworzyć „${name}”: ${why}`,
    saveFailed: (name: string, why: string) => `Nie udało się zapisać „${name}”: ${why}`,
    saved: (name: string) => `Zapisano ${name}.`,
    writeInterrupted: (name: string, copy: string) =>
      `Zapis pliku „${name}” został przerwany – plik jest niekompletny. Wszystko, co miało zostać zapisane, znajduje się w „${copy}”.`,
    encodingTitle: (enc: string) => `Kodowanie ${enc}`,
    encodingQuestion: (name: string, enc: string) =>
      `Odczytać „${name}” ponownie jako ${enc} (gdy znaki wyglądają błędnie) czy zapisać w ${enc} (przekonwertować)?`,
    encodingDirty: (name: string, enc: string) =>
      `Odczytać „${name}” ponownie jako ${enc} – niezapisane zmiany zostaną utracone – czy zapisać w ${enc} (przekonwertować)?`,
    reopenWith: 'Odczytaj ponownie',
    convertTo: 'Zapisz po konwersji',
    reopened: (name: string, enc: string) => `Plik „${name}” odczytano ponownie jako ${enc}.`,
    overwrite: (name: string) =>
      `Plik „${name}” został zmieniony przez inny program od chwili otwarcia. Nadpisać te zmiany własnymi?`,
    overwriteButton: 'Nadpisz',
    lossyTitle: 'Nieczytelne znaki',
    lossy: (name: string, enc: string) =>
      `Niektóre bajty pliku „${name}” nie są poprawnym kodowaniem ${enc} i są wyświetlane jako „\uFFFD”. Zapisanie wpisze w ich miejsce „\uFFFD” – oryginalne bajty zostaną utracone. Spróbuj najpierw „Kodowanie…”, aby odczytać plik w innym kodowaniu.`,
    saveAnyway: 'Zapisz mimo to',
    inexactTitle: 'Bajty uległyby zmianie',
    inexact: (name: string, enc: string) =>
      `„${name}” zawiera znaki, które ${enc} zapisuje innymi bajtami niż te, które są teraz w pliku. Zapis zmieni te bajty – także tam, gdzie niczego nie edytowano; tekst pozostanie taki sam. Najpierw spróbuj „Kodowanie…”, aby odczytać plik w innym kodowaniu.`,
    notTextTitle: 'To nie plik tekstowy?',
    notText: (name: string) =>
      `„${name}” nie wygląda na tekst. Otworzyć mimo to? Jako tekst każdy bajt jest pokazywany jako znak; „Otwórz z kodowaniem…” pozwala wybrać, jak odczytać bajty.`,
    openAsText: 'Otwórz jako tekst',
    openWithEncoding: 'Otwórz z kodowaniem…',
    pickEncoding: (name: string) => `Kodowanie pliku „${name}”`,
    pickEncodingPlaceholder: 'Wpisz, aby filtrować kodowania',
    nulBytes: (name: string) =>
      `„${name}” zawiera bajty NUL – są pokazywane jako ␀ i pozostają w pliku.`,
    openPathTitle: 'Otwórz ścieżkę',
    openPathPlaceholder: 'np. ~/Dokumenty/notatki.txt',
    openPathHint: 'Tab uzupełnia · ↑/↓ wybiera · Enter otwiera',
    openPathEntries: 'Pasujące pliki i foldery',
    openPathMore: 'Więcej pozycji – pisz dalej, aby zawęzić listę.',
    openPathOpen: 'Otwórz',
  },
  ru: {
    untitled: 'Без названия',
    appName: 'editlicious',
    tabs: 'Открытые файлы',
    close: 'Закрыть',
    unsavedTitle: 'Несохранённые изменения',
    unsaved: (name: string) => `Сохранить изменения в «${name}» перед закрытием?`,
    save: 'Сохранить',
    dontSave: 'Не сохранять',
    cancel: 'Отмена',
    unmappableTitle: 'Символ нельзя сохранить',
    unmappable: (name: string, encoding: string, where: string) =>
      `Файл «${name}» содержит символ (строка ${where}), который нельзя сохранить в ${encoding}. Сохранить в UTF-8?`,
    saveUtf8: 'Сохранить в UTF-8',
    changedTitle: 'Файл изменён на диске',
    changed: (name: string) =>
      `Файл «${name}» был изменён другой программой. Перезагрузить его и потерять несохранённые изменения?`,
    reload: 'Перезагрузить',
    keepMine: 'Оставить мою версию',
    reloaded: (name: string) => `Файл «${name}» изменился на диске и был перезагружен.`,
    missing: (name: string) => `Файл «${name}» больше не существует на диске.`,
    opening: (name: string) => `Открытие ${name}…`,
    openFailed: (name: string, why: string) => `Не удалось открыть «${name}»: ${why}`,
    saveFailed: (name: string, why: string) => `Не удалось сохранить «${name}»: ${why}`,
    saved: (name: string) => `Сохранено: ${name}.`,
    writeInterrupted: (name: string, copy: string) =>
      `Запись «${name}» прервалась – файл неполон. Всё, что должно было быть сохранено, находится в «${copy}».`,
    encodingTitle: (enc: string) => `Кодировка ${enc}`,
    encodingQuestion: (name: string, enc: string) =>
      `Прочитать «${name}» заново как ${enc} (если символы отображаются неверно) или сохранить в ${enc} (преобразовать)?`,
    encodingDirty: (name: string, enc: string) =>
      `Прочитать «${name}» заново как ${enc} — несохранённые изменения будут потеряны — или сохранить в ${enc} (преобразовать)?`,
    reopenWith: 'Прочитать заново',
    convertTo: 'Сохранить с преобразованием',
    reopened: (name: string, enc: string) => `Файл «${name}» перечитан в кодировке ${enc}.`,
    overwrite: (name: string) =>
      `Файл «${name}» был изменён другой программой после открытия. Перезаписать эти изменения вашими?`,
    overwriteButton: 'Перезаписать',
    lossyTitle: 'Нечитаемые символы',
    lossy: (name: string, enc: string) =>
      `Некоторые байты в «${name}» не являются допустимыми для ${enc} и показаны как «\uFFFD». При сохранении вместо них запишется «\uFFFD» — исходные байты будут потеряны. Сначала попробуйте «Кодировка…», чтобы открыть файл в другой кодировке.`,
    saveAnyway: 'Всё равно сохранить',
    inexactTitle: 'Байты изменятся',
    inexact: (name: string, enc: string) =>
      `«${name}» содержит символы, которые ${enc} записывает другими байтами, чем сейчас в файле. При сохранении эти байты изменятся – даже там, где вы ничего не правили; текст останется прежним. Сначала попробуйте «Кодировка…», чтобы прочитать файл в другой кодировке.`,
    notTextTitle: 'Не текстовый файл?',
    notText: (name: string) =>
      `«${name}» не похож на текст. Всё равно открыть? Как текст каждый байт показывается символом; «Открыть в кодировке…» позволяет выбрать, как читать байты.`,
    openAsText: 'Открыть как текст',
    openWithEncoding: 'Открыть в кодировке…',
    pickEncoding: (name: string) => `Кодировка файла «${name}»`,
    pickEncodingPlaceholder: 'Введите для фильтрации кодировок',
    nulBytes: (name: string) =>
      `«${name}» содержит байты NUL – они показаны как ␀ и остаются в файле.`,
    openPathTitle: 'Открыть путь',
    openPathPlaceholder: 'напр. ~/Документы/заметки.txt',
    openPathHint: 'Tab дополняет · ↑/↓ выбор · Enter открывает',
    openPathEntries: 'Подходящие файлы и папки',
    openPathMore: 'Есть ещё совпадения — продолжайте ввод, чтобы сузить список.',
    openPathOpen: 'Открыть',
  },
});
