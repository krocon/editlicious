# Design 034: Web Component – Start vom CDN, Prüfung in der CI, Gleichstand von npm und Doku

> Prompt: [034-web-component-cdn.md](034-web-component-cdn.md) (Durchsicht vom 23.12.2026, Punkte 1 und 11).
> Stand 23.12.2026.

## Befund (nachgestellt)

`scripts/embed-e2e.mjs` mit zwei lokalen Servern – die Seite auf dem einen Port, die Bibliothek mit
`Access-Control-Allow-Origin: *` auf dem anderen – gegen den alten Stand: `SecurityError: Failed to construct
'Worker': Script at 'http://127.0.0.1:…/worker-SMTTD4CB.js' cannot be accessed from origin …`, weder `ed-ready` noch
sonst ein Zeichen. Genau der Fehler aus dem Prompt.

Zwei weitere Funde, weil der Test jetzt auf einem schnellen Rechner und in der CI läuft:

1. **Wettlauf in der Vervollständigung von außen (028).** Neun Tasten getippt, die Liste erschien nach der zweiten,
   Enter übernahm einen Eintrag – und die Antworten der Engine auf die übrigen sieben Tasten öffneten die Liste
   über dem fertigen Wort wieder. Vier Prüfungen des Demo-Durchlaufs scheiterten daran, auch mit dem Stand vor
   diesem Prompt (im Worktree nachgestellt). Roter Unit-Test `keys still on their way when an entry is taken do not
   open the list again`, behoben in `ProviderCompletion` (Zähler `taking`: solange ein übernommener Eintrag noch
   auf seine Reihe wartet, reagiert `after()` nicht).
2. **Der Test selbst:** nach dem Klick auf das Kästchen „provider takes 2 s“ lag der Fokus auf dem Kästchen, das
   Getippte ging ins Leere. Der Test setzt den Fokus jetzt zurück.
3. **„Site demo“ war seit 033 rot:** `ed-core` bekam dort `libc`/`windows-sys`, `src-tauri/wasm/Cargo.lock` (eigener
   Workspace) wurde nicht nachgezogen, der Workflow baut mit `--locked`. Behoben; `pnpm wasm:lock` in `pnpm check`
   meldet das künftig vor dem Push.

## Entscheidungen

- **E1 Drei Wege, in dieser Reihenfolge** (`engine.ts`, `start`):
  - a) `new Worker(url, { type: 'module' })` – Bibliothek auf der Origin der Seite; wie bisher.
  - b) Worker aus einem Blob, dessen einzige Zeile das Worker-Modul importiert. Ein Worker-Skript darf nicht von
    einer fremden Origin kommen, ein Modul-Import mit CORS schon.
  - c) Haupt-Thread (`startInline`) mit `console.info` – große Texte können die Seite dort kurz anhalten.

  Zum nächsten Weg führt nur ein Worker, der sich nicht **starten** ließ (der Konstruktor wirft, oder `error` kommt
  vor „ready“). Meldet der Worker dagegen, dass die Engine nicht **geladen** werden konnte (falsche `wasmUrl`),
  ist sofort Schluss: die anderen Wege würden dieselben Dateien laden.
- **E2 Die Adresse der Worker-Datei.** Der Angular-Build erkennt nur `new Worker(new URL('…', import.meta.url))`
  und setzt dort den Namen der gebündelten Datei ein; `new URL(…)` allein bleibt unverändert (geprüft: im Bündel
  steht `new e(new URL("worker-SMTTD4CB.js",import.meta.url),{type:"module"})`). Der Ausdruck steht deshalb einmal
  da – mit einer Stellvertreter-Klasse namens `Worker`, die nur die Adresse aufhebt (`workerUrl()`). Aus ihr
  starten beide Worker-Wege. *Verworfen:* ein fester Dateiname über `element-bundle.mjs` – dafür müsste das
  Skript den gebündelten Code nachträglich umschreiben.
- **E3 Ein Fehlschlag bleibt nie unbemerkt:** `initEditlicious()` wird abgelehnt, und jeder Editor sendet
  `ed-error` mit `{ message }` (Angular: `(engineError)`); die Konsole meldet es wie bisher.
  `initEditlicious()` löst jetzt mit `{ engine: 'worker' | 'blob-worker' | 'main-thread' }` auf (vorher `void` –
  wer das Ergebnis nicht liest, merkt nichts).
- **E4 Content Security Policy**, gemessen mit einer Probe in Chromium, Firefox und WebKit: was ein Modul-Worker
  importiert, fällt unter `worker-src` (WebKit sagt es wörtlich: „does not appear in the worker-src directive“).
  Weg b) braucht deshalb `worker-src blob: <Origin der Bibliothek>` – `blob:` allein reicht nicht –, dazu
  `script-src <Origin> 'wasm-unsafe-eval'` (der Worker lädt den Glue-Code per `import()`) und `connect-src <Origin>`
  (WASM). Tabelle im Paket-README. Eine CSP, die den Worker nicht erlaubt, ist kein Fehler: Weg c).
- **E5 Test** (`embed-e2e.mjs`, Teil „how the engine starts“): sieben Fälle × drei Browser – eigene Origin (mit
  und ohne strenge CSP → `worker`), fremde Origin (README-Beispiel → `blob-worker`; mit CSP für Weg b →
  `blob-worker`; CSP ohne Worker → `main-thread`; `worker: false` → `main-thread`), nicht ladbare Engine →
  `ed-error` und abgelehntes `initEditlicious()`. Je Fall: Text sichtbar, Tippen geht. Der große Demo-Durchlauf
  bleibt in Chromium (er braucht die Zwischenablage-Rechte).
- **E6 Playwright als Dev-Abhängigkeit, Version festgelegt** (1.66.1). Vorher „nicht Teil des Projekts“ – dann
  lief der Test, wo es zufällig da war. Die Browser bleiben ein eigener Download
  (`pnpm exec playwright install chromium firefox webkit`). Fehlt Playwright oder ein Browser: lokal „skipped“,
  mit `CI` gesetzt ein Fehler.
- **E7 CI-Job „Web component“** (`ci.yml`): Engine **dieses Commits** nach WebAssembly (`scripts/site-demo.sh`),
  `pnpm build:element`, `pnpm element:pack`, Browser (Cache nach Playwright-Version), `pnpm element:e2e`.
  *Abweichung vom Prompt:* nicht das eingecheckte `site/demo/pkg` – das committet der „Site demo“-Workflow erst
  nach dem Push (und sein Commit löst keine CI aus); ein Commit, der Engine und Oberfläche zusammen ändert, liefe
  sonst gegen die alte Engine. Laufzeit: lokal 40 s Build + 55 s Test; in der CI geschätzt 5–6 min mit warmen
  Caches (Rust-Cache, Browser-Cache), beim ersten Mal rund 10 min – der erste Lauf zeigt es.
- **E8 Paketprüfung** (`scripts/element-pack.mjs`, `pnpm element:pack`): `npm pack --dry-run --json` auf
  `dist/element/editlicious-editor/`; genau die neun erwarteten Dateien, Version = App, nichts leer, höchstens
  8 MB entpackt, kein `SIZE_TABLE`-Platzhalter im README. Liste und Größen in die Zusammenfassung.
- **E9 npm sichtbar** (`scripts/npm-status.mjs`, `pnpm npm:status`): fragt `registry.npmjs.org/editlicious-editor/
  latest` und vergleicht mit `package.json`; ein Satz auf der Konsole und in der Zusammenfassung des
  Release-Laufs (Vorabprüfung). Nie ein Fehler – auch nicht, wenn npm nicht erreichbar ist.
- **E10 Veröffentlichen vorbereitet, nicht getan:** Job „npm package“ im Release-Workflow – baut, prüft und zeigt
  in jedem Lauf `npm publish --dry-run`. Wirklich veröffentlicht wird nur, wenn der Workflow von Hand mit
  **npm = `publish`** gestartet wird und das Secret `NPM_TOKEN` existiert, dann mit `--provenance`. Ein Tag
  veröffentlicht nie: der GitHub-Release ist dann erst ein Entwurf, eine npm-Version lässt sich nicht zurückholen.
  Beschrieben in `docs/release.md` („npm package“).
- **E11 „Current release“ ohne Nummer:** alle sechs READMEs verweisen auf `…/releases/latest`.
  `scripts/docs.test.mjs` hält fest: keine fett gesetzte Versionsnummer in einem README, kein „ohne JavaScript“
  für die Webseite. *Verworfen:* die Nummer von `version.mjs` pflegen lassen – sie stünde zwischen
  `version:set` und dem veröffentlichten Release falsch.
- **E12 Weitere Doku:** `docs/parity.md` (13 Schemata und „auto“, sechs Sprachen), README ×6 und CLAUDE.md
  (Webseite funktioniert ohne JavaScript, lädt aber `i18n.js`), CLAUDE.md §8 (`~/dev.nosync/editlicious`, lokale
  Sitzungen), `000-arbeitsweise.md` (Verweise auf CLAUDE.md §7 bzw. §5/§8).

## Für Marc

- **npm steht auf 1.3.0, die App auf 1.4.1** (`pnpm npm:status`, 23.12.2026). Das README-Beispiel „Skript vom CDN“
  funktioniert für Besucher erst, wenn eine Version mit diesem Stand auf npm liegt.
- Dafür nötig: ein npm-Token mit Schreibrecht auf `editlicious-editor` als Repository-Secret `NPM_TOKEN`, dann
  Actions → Release → Run workflow mit npm = `publish` (nach `pnpm version:set`); oder von Hand wie in
  `docs/release.md`. *Überholt seit 28.12.2026:* npm schafft solche Token ab – der Workflow veröffentlicht als
  Trusted Publisher ohne Token und ohne Secret (`docs/release.md` „npm package“).
- Der CI-Job und der npm-Job des Release-Workflows sind hier geschrieben und als YAML geprüft; gelaufen sind sie
  erst nach dem Push (CI) bzw. beim nächsten Probelauf (Release).
