import { translatable } from '../i18n/i18n';

/**
 * Errors from the backend: `FsError { code, message, path }` (Rust `error.rs`). New codes go
 * into both files and into `describeFsError()`. The UI never shows Rust's `message`.
 */
export type FsErrorCode =
  | 'not_found'
  | 'permission_denied'
  | 'not_a_directory'
  | 'is_a_directory'
  | 'invalid_path'
  | 'io'
  | 'unknown_document'
  | 'binary_file'
  | 'file_too_large'
  | 'unsupported_encoding'
  | 'unmappable_character'
  | 'selection_too_large'
  | 'invalid_edit'
  | 'cancelled'
  | 'invalid_menu'
  | 'invalid_search'
  | 'not_a_file'
  | 'changed_on_disk'
  | 'document_edited'
  | 'recording_invalid'
  | 'recording_unsupported'
  | 'playback_running'
  | 'no_recording'
  | 'revision_conflict'
  | 'invalid_request'
  | 'ffmpeg_missing'
  /** The session refuses edits (design 025 E1). */
  | 'read_only'
  /** Writing in place broke off; `path` is the complete copy beside the file (design 033 E4). */
  | 'write_interrupted'
  /** A recovery journal that cannot be read, or whose file changed since (design 036). */
  | 'recovery_damaged'
  | 'recovery_base_changed'
  /** Frontend only: no Tauri backend (e.g. `pnpm start` in a browser). */
  | 'backend_unavailable'
  /** Frontend only: something that is no `FsError` was thrown. */
  | 'unknown';

export interface FsError {
  code: FsErrorCode;
  message: string;
  path?: string | null;
}

const KNOWN: readonly FsErrorCode[] = [
  'not_found',
  'permission_denied',
  'not_a_directory',
  'is_a_directory',
  'invalid_path',
  'io',
  'unknown_document',
  'binary_file',
  'file_too_large',
  'unsupported_encoding',
  'unmappable_character',
  'selection_too_large',
  'invalid_edit',
  'cancelled',
  'invalid_menu',
  'invalid_search',
  'not_a_file',
  'changed_on_disk',
  'document_edited',
  'recording_invalid',
  'recording_unsupported',
  'playback_running',
  'no_recording',
  'revision_conflict',
  'invalid_request',
  'ffmpeg_missing',
  'read_only',
  'write_interrupted',
  'recovery_damaged',
  'recovery_base_changed',
  'backend_unavailable',
  'unknown',
];

export function isFsError(value: unknown): value is FsError {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Partial<FsError>;
  return typeof v.code === 'string' && typeof v.message === 'string';
}

/** Whatever was thrown → an `FsError` (unknown codes become `unknown`). */
export function toFsError(value: unknown): FsError {
  if (isFsError(value)) {
    return KNOWN.includes(value.code) ? value : { ...value, code: 'unknown' };
  }
  const message = value instanceof Error ? value.message : String(value);
  return { code: 'unknown', message };
}

const EN: Record<FsErrorCode, string> = {
  not_found: 'The file does not exist.',
  permission_denied: 'Access denied.',
  not_a_directory: 'This is not a folder.',
  is_a_directory: 'This is a folder, not a file.',
  invalid_path: 'The path is not valid.',
  io: 'The file could not be read or written.',
  unknown_document: 'This file is no longer open.',
  binary_file: 'This is not a text file.',
  file_too_large: 'The file is too large (more than 4 GB).',
  unsupported_encoding: 'This encoding is not supported.',
  unmappable_character: 'A character cannot be stored in this encoding.',
  selection_too_large: 'The selection is too large for this operation.',
  invalid_edit: 'The change could not be applied.',
  cancelled: 'Cancelled.',
  invalid_menu: 'The menu could not be built.',
  invalid_search: 'The search pattern is not valid.',
  not_a_file: 'This is a device or pipe, not a file.',
  changed_on_disk: 'The file was changed by another program.',
  document_edited: 'The file was edited meanwhile.',
  recording_invalid: 'This recording or script cannot be read.',
  recording_unsupported: 'This recording contains a step that cannot be played back.',
  playback_running: 'A playback is running – press Escape to stop it.',
  no_recording: 'There is no recording yet.',
  revision_conflict: 'The document changed meanwhile.',
  invalid_request: 'The request is not valid.',
  ffmpeg_missing: 'ffmpeg was not found – install it or set its path in the settings.',
  read_only: 'The text is read-only.',
  write_interrupted: 'Writing broke off – the file is incomplete.',
  recovery_damaged: 'The backup of the unsaved changes cannot be read.',
  recovery_base_changed:
    'The file changed since the backup was made – the unsaved changes cannot be applied to it.',
  backend_unavailable: 'The desktop backend is not available (running in a browser?).',
  unknown: 'Something went wrong.',
};

const TEXTS = translatable('fsErrors', EN, {
  de: {
    not_found: 'Die Datei gibt es nicht.',
    permission_denied: 'Zugriff verweigert.',
    not_a_directory: 'Das ist kein Ordner.',
    is_a_directory: 'Das ist ein Ordner, keine Datei.',
    invalid_path: 'Der Pfad ist ungültig.',
    io: 'Die Datei konnte nicht gelesen oder geschrieben werden.',
    unknown_document: 'Diese Datei ist nicht mehr geöffnet.',
    binary_file: 'Das ist keine Textdatei.',
    file_too_large: 'Die Datei ist zu groß (mehr als 4 GB).',
    unsupported_encoding: 'Diese Kodierung wird nicht unterstützt.',
    unmappable_character: 'Ein Zeichen lässt sich in dieser Kodierung nicht speichern.',
    selection_too_large: 'Die Auswahl ist für diese Aktion zu groß.',
    invalid_edit: 'Die Änderung konnte nicht ausgeführt werden.',
    cancelled: 'Abgebrochen.',
    invalid_menu: 'Das Menü konnte nicht aufgebaut werden.',
    invalid_search: 'Das Suchmuster ist ungültig.',
    not_a_file: 'Das ist ein Gerät oder eine Pipe, keine Datei.',
    changed_on_disk: 'Die Datei wurde von einem anderen Programm geändert.',
    document_edited: 'Die Datei wurde inzwischen bearbeitet.',
    recording_invalid: 'Diese Aufnahme oder dieses Skript lässt sich nicht lesen.',
    recording_unsupported: 'Diese Aufnahme enthält einen Schritt, der sich nicht abspielen lässt.',
    playback_running: 'Eine Wiedergabe läuft – Esc beendet sie.',
    no_recording: 'Es gibt noch keine Aufnahme.',
    revision_conflict: 'Das Dokument hat sich inzwischen geändert.',
    invalid_request: 'Die Anfrage ist ungültig.',
    ffmpeg_missing:
      'ffmpeg wurde nicht gefunden – bitte installieren oder den Pfad in den Einstellungen angeben.',
    read_only: 'Der Text ist schreibgeschützt.',
    write_interrupted: 'Das Schreiben brach ab – die Datei ist unvollständig.',
    recovery_damaged: 'Die Sicherung der ungespeicherten Änderungen lässt sich nicht lesen.',
    recovery_base_changed:
      'Die Datei hat sich seit der Sicherung geändert – die ungespeicherten Änderungen lassen sich nicht anwenden.',
    backend_unavailable: 'Das Desktop-Backend ist nicht verfügbar (läuft im Browser?).',
    unknown: 'Etwas ist schiefgegangen.',
  },
  fr: {
    not_found: 'Le fichier n’existe pas.',
    permission_denied: 'Accès refusé.',
    not_a_directory: 'Ce n’est pas un dossier.',
    is_a_directory: 'C’est un dossier, pas un fichier.',
    invalid_path: 'Le chemin n’est pas valide.',
    io: 'Impossible de lire ou d’écrire le fichier.',
    unknown_document: 'Ce fichier n’est plus ouvert.',
    binary_file: 'Ce n’est pas un fichier texte.',
    file_too_large: 'Le fichier est trop volumineux (plus de 4 Go).',
    unsupported_encoding: 'Cet encodage n’est pas pris en charge.',
    unmappable_character: 'Un caractère ne peut pas être enregistré dans cet encodage.',
    selection_too_large: 'La sélection est trop grande pour cette opération.',
    invalid_edit: 'La modification n’a pas pu être appliquée.',
    cancelled: 'Annulé.',
    invalid_menu: 'Le menu n’a pas pu être construit.',
    invalid_search: 'Le motif de recherche n’est pas valide.',
    not_a_file: 'C’est un périphérique ou un tube, pas un fichier.',
    changed_on_disk: 'Le fichier a été modifié par un autre programme.',
    document_edited: 'Le fichier a été modifié entre-temps.',
    recording_invalid: 'Impossible de lire cet enregistrement ou ce script.',
    recording_unsupported: 'Cet enregistrement contient une étape qui ne peut pas être rejouée.',
    playback_running: 'Une lecture est en cours – appuyez sur Échap pour l’arrêter.',
    no_recording: 'Il n’y a pas encore d’enregistrement.',
    revision_conflict: 'Le document a changé entre-temps.',
    invalid_request: 'La requête n’est pas valide.',
    ffmpeg_missing:
      'ffmpeg est introuvable – installez-le ou indiquez son chemin dans les paramètres.',
    read_only: 'Le texte est en lecture seule.',
    write_interrupted: 'L’écriture a été interrompue – le fichier est incomplet.',
    recovery_damaged: 'La sauvegarde des modifications non enregistrées est illisible.',
    recovery_base_changed:
      'Le fichier a changé depuis la sauvegarde – les modifications non enregistrées ne peuvent pas lui être appliquées.',
    backend_unavailable:
      'Le backend de bureau n’est pas disponible (exécuté dans un navigateur ?).',
    unknown: 'Une erreur est survenue.',
  },
  es: {
    not_found: 'El archivo no existe.',
    permission_denied: 'Acceso denegado.',
    not_a_directory: 'Esto no es una carpeta.',
    is_a_directory: 'Esto es una carpeta, no un archivo.',
    invalid_path: 'La ruta no es válida.',
    io: 'No se pudo leer o escribir el archivo.',
    unknown_document: 'Este archivo ya no está abierto.',
    binary_file: 'Esto no es un archivo de texto.',
    file_too_large: 'El archivo es demasiado grande (más de 4 GB).',
    unsupported_encoding: 'Esta codificación no es compatible.',
    unmappable_character: 'Hay un carácter que no se puede guardar con esta codificación.',
    selection_too_large: 'La selección es demasiado grande para esta operación.',
    invalid_edit: 'No se pudo aplicar el cambio.',
    cancelled: 'Cancelado.',
    invalid_menu: 'No se pudo construir el menú.',
    invalid_search: 'El patrón de búsqueda no es válido.',
    not_a_file: 'Esto es un dispositivo o una tubería, no un archivo.',
    changed_on_disk: 'Otro programa modificó el archivo.',
    document_edited: 'El archivo se editó mientras tanto.',
    recording_invalid: 'No se puede leer esta grabación o este guion.',
    recording_unsupported: 'Esta grabación contiene un paso que no se puede reproducir.',
    playback_running: 'Hay una reproducción en curso – pulsa Esc para detenerla.',
    no_recording: 'Todavía no hay ninguna grabación.',
    revision_conflict: 'El documento cambió mientras tanto.',
    invalid_request: 'La solicitud no es válida.',
    ffmpeg_missing: 'No se encontró ffmpeg – instálalo o indica su ruta en los ajustes.',
    read_only: 'El texto es de solo lectura.',
    write_interrupted: 'La escritura se interrumpió: el archivo está incompleto.',
    recovery_damaged: 'No se puede leer la copia de los cambios sin guardar.',
    recovery_base_changed:
      'El archivo cambió desde que se hizo la copia: los cambios sin guardar no se le pueden aplicar.',
    backend_unavailable:
      'El backend de escritorio no está disponible (¿se ejecuta en el navegador?).',
    unknown: 'Algo salió mal.',
  },
  pl: {
    not_found: 'Plik nie istnieje.',
    permission_denied: 'Brak dostępu.',
    not_a_directory: 'To nie jest folder.',
    is_a_directory: 'To jest folder, a nie plik.',
    invalid_path: 'Ścieżka jest nieprawidłowa.',
    io: 'Nie udało się odczytać ani zapisać pliku.',
    unknown_document: 'Ten plik nie jest już otwarty.',
    binary_file: 'To nie jest plik tekstowy.',
    file_too_large: 'Plik jest za duży (ponad 4 GB).',
    unsupported_encoding: 'To kodowanie nie jest obsługiwane.',
    unmappable_character: 'Jednego ze znaków nie można zapisać w tym kodowaniu.',
    selection_too_large: 'Zaznaczenie jest za duże dla tej operacji.',
    invalid_edit: 'Nie udało się wprowadzić zmiany.',
    cancelled: 'Anulowano.',
    invalid_menu: 'Nie udało się zbudować menu.',
    invalid_search: 'Wzorzec wyszukiwania jest nieprawidłowy.',
    not_a_file: 'To urządzenie lub potok, a nie plik.',
    changed_on_disk: 'Plik został zmieniony przez inny program.',
    document_edited: 'Plik został w międzyczasie zmieniony.',
    recording_invalid: 'Nie można odczytać tego nagrania ani skryptu.',
    recording_unsupported: 'To nagranie zawiera krok, którego nie można odtworzyć.',
    playback_running: 'Trwa odtwarzanie – naciśnij Esc, aby je zatrzymać.',
    no_recording: 'Nie ma jeszcze żadnego nagrania.',
    revision_conflict: 'Dokument zmienił się w międzyczasie.',
    invalid_request: 'Żądanie jest nieprawidłowe.',
    ffmpeg_missing: 'Nie znaleziono ffmpeg – zainstaluj go lub wskaż ścieżkę w ustawieniach.',
    read_only: 'Tekst jest tylko do odczytu.',
    write_interrupted: 'Zapis został przerwany – plik jest niekompletny.',
    recovery_damaged: 'Nie można odczytać kopii niezapisanych zmian.',
    recovery_base_changed:
      'Plik zmienił się od czasu utworzenia kopii – niezapisanych zmian nie da się do niego zastosować.',
    backend_unavailable:
      'Backend aplikacji desktopowej jest niedostępny (uruchomiono w przeglądarce?).',
    unknown: 'Coś poszło nie tak.',
  },
  ru: {
    not_found: 'Файл не существует.',
    permission_denied: 'Доступ запрещён.',
    not_a_directory: 'Это не папка.',
    is_a_directory: 'Это папка, а не файл.',
    invalid_path: 'Недопустимый путь.',
    io: 'Не удалось прочитать или записать файл.',
    unknown_document: 'Этот файл больше не открыт.',
    binary_file: 'Это не текстовый файл.',
    file_too_large: 'Файл слишком большой (более 4 ГБ).',
    unsupported_encoding: 'Эта кодировка не поддерживается.',
    unmappable_character: 'Символ нельзя сохранить в этой кодировке.',
    selection_too_large: 'Выделение слишком велико для этой операции.',
    invalid_edit: 'Не удалось применить изменение.',
    cancelled: 'Отменено.',
    invalid_menu: 'Не удалось построить меню.',
    invalid_search: 'Недопустимый шаблон поиска.',
    not_a_file: 'Это устройство или канал, а не файл.',
    changed_on_disk: 'Файл был изменён другой программой.',
    document_edited: 'Тем временем файл был изменён.',
    recording_invalid: 'Не удалось прочитать эту запись или сценарий.',
    recording_unsupported: 'Эта запись содержит шаг, который невозможно воспроизвести.',
    playback_running: 'Идёт воспроизведение — нажмите Esc для остановки.',
    no_recording: 'Записи ещё нет.',
    revision_conflict: 'Тем временем документ изменился.',
    invalid_request: 'Недопустимый запрос.',
    ffmpeg_missing: 'ffmpeg не найден — установите его или укажите путь в настройках.',
    read_only: 'Текст доступен только для чтения.',
    write_interrupted: 'Запись прервалась – файл неполон.',
    recovery_damaged: 'Не удаётся прочитать копию несохранённых изменений.',
    recovery_base_changed:
      'Файл изменился с момента создания копии – несохранённые изменения к нему применить нельзя.',
    backend_unavailable: 'Бэкенд настольного приложения недоступен (запущено в браузере?).',
    unknown: 'Что-то пошло не так.',
  },
});

/** User-facing text for an error, in the UI language (design 009). */
export function describeFsError(error: FsError): string {
  return TEXTS[error.code] ?? TEXTS.unknown;
}
