# Prompt 034: Web Component – Start vom CDN, Prüfung in der CI, Gleichstand von npm und Doku

> **Slug:** `web-component-cdn` · **Herkunft:** Durchsicht vom 23.12.2026, Punkte 1 und 11 · **Braucht:** 025 ·
> **Umfang:** M
> Lies zuerst [000-arbeitsweise.md](../000-arbeitsweise.md).

## Ziel

1. Das erste Beispiel im README des Pakets funktioniert: Skript vom CDN, Element auf die Seite, Editor da.
2. Die CI baut und prüft die Web Component bei jedem Push.
3. npm, README und Doku laufen nicht mehr unbemerkt auseinander.

## Befund

Am 23.12.2026 nachgestellt bzw. nachgesehen:

- Im Browser auf `https://example.com`:
  `import('https://cdn.jsdelivr.net/npm/editlicious-editor/editlicious-editor.js')` (Version 1.3.0), dann ein
  `<editlicious-editor>` einhängen. Konsole: `editlicious: the engine did not start SecurityError: Failed to
  construct 'Worker': Script at 'https://cdn.jsdelivr.net/npm/editlicious-editor/worker-SMTTD4CB.js' cannot be
  accessed from origin 'https://example.com'.` Das Element ist definiert, zeigt aber keine Zeile; `ed-ready`
  kommt nie.
- Ursache: `startWorker` in `src/app/embed/engine.ts` –
  `new Worker(new URL('./engine.worker', import.meta.url), { type: 'module' })`. Ein Worker muss von derselben
  Origin kommen wie die Seite. Glue-Code und WASM dürfen von woanders kommen (Import und Fetch mit CORS).
- Genau dieser Weg ist das erste Beispiel im README des Pakets und steht im README des Repos („or straight from a
  CDN“).
- `scripts/embed-e2e.mjs` liefert Seite und Bibliothek von einer Origin aus und endet ohne Playwright mit
  „skipped“ und Code 0. In `.github/workflows/ci.yml` laufen weder `pnpm build:element` noch dieser Test.
- npm: `editlicious-editor` steht auf 1.3.0 (11.11.2026), die App auf 1.4.1 (12.12.2026). 1.3.0 kennt für
  `ui-language` nur `auto`, `en`, `de`; README und Typen im Repo beschreiben schon `system`, `fr`, `es`, `pl`,
  `ru`. Veröffentlicht wird nur auf ausdrückliche Anweisung (`docs/architecture.md`) – aber nichts zeigt den
  Rückstand an.
- Alle sechs READMEs nennen „Current release: 1.2.0“; `scripts/version.mjs` kennt die READMEs nicht.
- Weitere Stellen, an denen die Doku dem Stand hinterherläuft: `docs/parity.md` (5 Farbschemata,
  „Deutsch/Englisch“); README und CLAUDE.md nennen die Webseite „ohne JavaScript“, `site/index.html` lädt
  `i18n.js`; CLAUDE.md §8 nennt `~/WebstormProjects/editlicious`, das Repo liegt unter `~/dev.nosync/editlicious`;
  `prompts/000-arbeitsweise.md` verweist auf CLAUDE.md §8 und §9, gemeint sind heute §7 und §8.

## Teil A – Start von einer fremden Origin

1. Roter Ende-zu-Ende-Test: zwei lokale Server – die Seite auf dem einen Port, die Bibliothek mit
   `Access-Control-Allow-Origin: *` auf dem anderen. Erwartet: `ed-ready`, Text sichtbar, Tippen geht.
2. Beheben. Reihenfolge der Versuche, im Design begründen:
   - a) Worker direkt (gleiche Origin – wie heute);
   - b) sonst ein Worker aus einem Blob, der das Worker-Modul importiert (Module dürfen mit CORS von woanders
     kommen). Dafür muss der Code die Adresse der Worker-Datei kennen: prüfen, was der Angular-Build aus
     `new URL('./engine.worker', import.meta.url)` außerhalb von `new Worker(…)` macht; sonst ein fester
     Dateiname über `scripts/element-bundle.mjs`;
   - c) sonst die Engine auf dem Haupt-Thread (`startInline`), mit einem Hinweis in der Konsole.
3. Ein Fehlschlag führt nie zu einem leeren Editor ohne Zeichen nach außen: ein Ereignis (z. B. `ed-error`) und
   ein abgelehntes `initEditlicious()`. Entscheiden, in README und Typen dokumentieren.
4. Content Security Policy: Weg b) braucht `worker-src blob:`. Den README-Abschnitt ergänzen (welche Direktiven
   für welchen Weg) und je Weg mit strenger CSP testen.
5. In Chromium, Firefox und WebKit prüfen (Playwright kann alle drei).

## Teil B – in die CI

1. Job „Web component“ in `ci.yml`: `pnpm build:element` (die Engine kommt aus dem eingecheckten
   `site/demo/pkg`), Playwright mit Browsern, `node scripts/embed-e2e.mjs`. In der CI ist „Playwright fehlt“ ein
   Fehler; lokal bleibt es beim Überspringen.
2. Browser-Download cachen, Laufzeit des Jobs im Design nennen.
3. Das Paket prüfen: `npm pack --dry-run` auf `dist/element/editlicious-editor/` (Dateiliste, Größe).

## Teil C – npm und Doku im Gleichstand

1. Den Rückstand sichtbar machen: ein Schritt in der Vorabprüfung des Release-Workflows (und ein `pnpm`-Skript)
   vergleicht die Version auf npm mit `package.json` und schreibt das Ergebnis in die Zusammenfassung – als
   Hinweis, nicht als Fehler.
2. Veröffentlichen vorbereiten, **nicht tun**: in `docs/release.md` beschreiben und, wenn das Design es für gut
   befindet, als Job im Release-Workflow anlegen, der nur mit hinterlegten Zugangsdaten läuft, mit
   Herkunftsnachweis (`--provenance`) und im Probelauf als `npm publish --dry-run`. Das Veröffentlichen selbst
   bleibt Marcs Anweisung (CLAUDE.md §6). Im Abschlussbericht: Stand auf npm und was Marc dafür tun muss.
3. „Current release“: entweder ohne Nummer mit Verweis auf die Release-Seite (wie die Webseite seit 1.0.0) oder
   `version.mjs set` pflegt und `version.mjs check` prüft alle sechs READMEs. Entscheiden – danach kann die
   Angabe nicht mehr veralten.
4. Die übrigen Stellen aus dem Befund berichtigen. Nach Änderungen an `site/`: Abgleich nach CLAUDE.md §9.

## Tests

- `embed-e2e.mjs`: fremde Origin (Wege a–c), strenge CSP, drei Browser; die vorhandenen Fälle bleiben.
- Skript-Tests (`scripts/*.test.mjs`) für den npm-Vergleich und, falls gewählt, für die READMEs in `version.mjs`.

## Akzeptanzkriterien

- Das README-Beispiel, von einer anderen Origin geladen, zeigt einen Editor, in dem man tippen kann.
- Die CI wird rot, wenn das Element nicht baut, der Ende-zu-Ende-Test scheitert oder gar nicht läuft.
- Scheitert der Start der Engine, erfährt es die Seite.
- Im Repo steht keine veraltete Versionsnummer mehr; der Stand auf npm ist bei jedem Release sichtbar.
