import { translatable } from '../../core/i18n/i18n';

/** Texts of the About dialog and the start screen (design 009). */
const EN = {
  title: 'About editlicious',
  tagline: 'A calm text editor for huge files.',
  version: (v: string, os: string, arch: string) => `Version ${v} · ${os} / ${arch}`,
  noBackend: 'Version: desktop backend not available',
  copyright: '© 2026 Marc Kronberg · MIT License',
  close: 'Close',
  about: 'About',
  desktopOnly: 'The editor runs in the desktop app (pnpm tauri dev).',
};

export const ABOUT_TEXTS = translatable('about', EN, {
  de: {
    title: 'Über editlicious',
    tagline: 'Der ruhige Texteditor für riesige Dateien.',
    version: (v: string, os: string, arch: string) => `Version ${v} · ${os} / ${arch}`,
    noBackend: 'Version: Desktop-Backend nicht verfügbar',
    copyright: '© 2026 Marc Kronberg · MIT-Lizenz',
    close: 'Schließen',
    about: 'Über',
    desktopOnly: 'Der Editor läuft in der Desktop-App (pnpm tauri dev).',
  },
  fr: {
    title: 'À propos d’editlicious',
    tagline: 'Un éditeur de texte calme pour les fichiers immenses.',
    version: (v: string, os: string, arch: string) => `Version ${v} · ${os} / ${arch}`,
    noBackend: 'Version : backend de bureau non disponible',
    copyright: '© 2026 Marc Kronberg · Licence MIT',
    close: 'Fermer',
    about: 'À propos',
    desktopOnly: 'L’éditeur s’exécute dans l’application de bureau (pnpm tauri dev).',
  },
  es: {
    title: 'Acerca de editlicious',
    tagline: 'Un editor de texto tranquilo para archivos enormes.',
    version: (v: string, os: string, arch: string) => `Versión ${v} · ${os} / ${arch}`,
    noBackend: 'Versión: backend de escritorio no disponible',
    copyright: '© 2026 Marc Kronberg · Licencia MIT',
    close: 'Cerrar',
    about: 'Acerca de',
    desktopOnly: 'El editor se ejecuta en la aplicación de escritorio (pnpm tauri dev).',
  },
  pl: {
    title: 'O programie editlicious',
    tagline: 'Spokojny edytor tekstu do ogromnych plików.',
    version: (v: string, os: string, arch: string) => `Wersja ${v} · ${os} / ${arch}`,
    noBackend: 'Wersja: backend aplikacji desktopowej niedostępny',
    copyright: '© 2026 Marc Kronberg · Licencja MIT',
    close: 'Zamknij',
    about: 'O programie',
    desktopOnly: 'Edytor działa w aplikacji desktopowej (pnpm tauri dev).',
  },
  ru: {
    title: 'О программе editlicious',
    tagline: 'Спокойный текстовый редактор для огромных файлов.',
    version: (v: string, os: string, arch: string) => `Версия ${v} · ${os} / ${arch}`,
    noBackend: 'Версия: бэкенд настольного приложения недоступен',
    copyright: '© 2026 Marc Kronberg · Лицензия MIT',
    close: 'Закрыть',
    about: 'О программе',
    desktopOnly: 'Редактор работает в настольном приложении (pnpm tauri dev).',
  },
});
