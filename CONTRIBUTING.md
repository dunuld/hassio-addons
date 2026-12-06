# Mitwirken

Danke für dein Interesse! Dieses Dokument beschreibt die lokale Entwicklung der Add-ons.
Jedes Add-on liegt in einem eigenen Verzeichnis (z. B. [`budget_tracker/`](budget_tracker)) und
ist ein eigenständiges npm-Projekt; alle Befehle werden im jeweiligen Add-on-Verzeichnis
ausgeführt.

## Repository-Struktur

Das Repository folgt dem Aufbau eines Home Assistant Add-on Repositorys. Der Supervisor erkennt
jedes Verzeichnis mit einer `config.yaml` (bzw. `config.yml`/`config.json`) als eigenes Add-on –
auch in Unterverzeichnissen, er durchsucht das ganze Repository:

```
repository.yaml              # Metadaten des Add-on Repositorys
README.md                    # Übersicht des Repositorys
.github/workflows/           # CI, Code Quality und Releases (für alle Add-ons)
.github/scripts/             # Hilfsskripte der Workflows
templates/addon/             # Grundgerüst für neue Add-ons (kein Add-on, gleicher Aufbau)
  config.yaml.template       # Vorlage der config.yaml – Endung verhindert die Store-Anzeige
time_tracker/                # Add-on „Zeiterfassung“ (gleicher Aufbau)
ing_depot/                   # Add-on „ING Depot“ (gleicher Aufbau)
budget_tracker/              # Add-on „Haushaltsbuch“
  config.yaml                # Add-on-Konfiguration (Version, Architekturen, Ingress)
  Dockerfile                 # Multi-Stage Build (node:24-alpine)
  README.md                  # Kurzbeschreibung (Info-Tab im Add-on Store)
  DOCS.md                    # Benutzer-Dokumentation (Tab „Dokumentation“)
  CHANGELOG.md               # Änderungen pro Version (Tab „Changelog“, Release Notes)
  shared/api-types.ts        # Gemeinsame DTOs
  server/                    # Express-Backend (TypeScript)
    src/main.ts              # Entry Point, Port 8099
    src/db/                  # SQLite-Schema, Seed-Daten
    src/parsing/             # PDF-Textextraktion, ING-Parser
    src/categorization/      # Regelbasierte Kategorisierung
    src/services/            # Import, Reports
    src/routes/              # REST-API-Endpunkte
    test/                    # Server-Tests
  src/                       # Angular-Frontend
    app/core/                # ApiService, Format-Helfer, Theme
    app/features/            # Feature-Komponenten (Upload, Übersicht, …)
    app/shared/              # Chart-Wrapper
```

## Lokale Entwicklung

Voraussetzungen: Node.js ≥ 24, npm.

```bash
cd budget_tracker   # bzw. das Verzeichnis des gewünschten Add-ons
npm install
```

### Frontend + Backend gleichzeitig

```bash
# Terminal 1: Angular Dev-Server (mit API-Proxy zum Backend)
npm start

# Terminal 2: Express-Backend
npm run dev:server
```

Öffne `http://localhost:4200/`. Der Proxy leitet `/api/*` an `http://localhost:8099` weiter.

Die **Zeiterfassung** erkennt Benutzer über die Ingress-Header `X-Remote-User-Id` und
`X-Remote-User-Display-Name`. Lokal (ohne `ADDON_MODE`) verwendet der Server ohne diese Header den
Benutzer aus `DEV_USER` (Standard: `dev`); `DEV_USER= npm run dev:server` schaltet das ab.

### Build

```bash
npm run build:all     # Frontend + Backend
npm run build         # Nur Frontend
npm run build:server  # Nur Backend
```

### Tests & Code-Qualität

```bash
npm run test:server   # Server-Tests (Vitest)
npm test              # Angular-Tests
npm run lint          # ESLint
npm run format:check  # Prettier
npm run typecheck     # TypeScript
npm run check         # Alle Prüfungen auf einmal
```

Die Workflows [CI – Build & Tests](.github/workflows/ci.yml) und
[Code Quality](.github/workflows/code-quality.yml) führen diese Prüfungen bei jedem Push und
Pull Request auf `main` aus – je Add-on als eigener Job und nur für Add-ons, deren Verzeichnis
sich geändert hat. Änderungen unter `.github/` und manuelle Läufe prüfen alle Add-ons. Das
Grundgerüst [`templates/addon/`](templates/addon) wird dabei wie ein Add-on gebaut und getestet.
Voraussetzung: Jedes Add-on stellt dieselben npm-Skripte bereit (`build:all`, `test:coverage`,
`test:server:coverage`, `format:check`, `typecheck`).

### Datenbank-Migrationen (Zeiterfassung)

Die Daten der Zeiterfassung lassen sich nicht neu importieren – Schemaänderungen brauchen daher
immer eine Migration. Bestehende Migrationen in
[`time_tracker/server/src/db/migrations.ts`](time_tracker/server/src/db/migrations.ts) werden nie
geändert; jede Änderung wird als neue Version angehängt (SQL-Datei `migrations/00N_….sql` über
`sqlFile()` oder eine Funktion). Beim Start migriert der Server in je einer Transaktion und legt
vorher `time_tracker.db.bak-v<alt>` an. Neue Migrationen brauchen einen Test „alte Version mit
Beispieldaten → neue Version ohne Verlust“ (Vorlage: `server/test/migrations.spec.ts`).

### Docker-Image bauen

```bash
docker build -t budget-tracker budget_tracker
```

## Architektur (Haushaltsbuch)

```mermaid
graph LR
HA[HA Frontend Ingress] --> EX[Express Server :8099]
EX --> ST[Static Angular Build]
EX --> API[REST /api]
API --> IMP[ImportService]
IMP --> PDF[pdfjs-dist]
PDF --> ING[IngParser]
IMP --> CAT[Categorizer]
API --> REP[ReportService]
IMP --> DB[(SQLite /data/budget.db)]
CAT --> DB
REP --> DB
```

- **Frontend**: Angular 22 mit Signal-basierten Komponenten, Chart.js für Diagramme
- **Backend**: Node.js/Express (TypeScript), SQLite über `node:sqlite`
- **PDF-Parser**: pdfjs-dist mit ING-spezifischem Layout-Parser
- **Container**: Ein Docker-Container liefert das Angular-Frontend statisch aus und stellt die
  REST-API bereit

## Release

Jedes Add-on wird einzeln versioniert. Tags haben die Form `<add-on-verzeichnis>-v<version>`,
z. B. `budget_tracker-v1.2.0`.

1. Version in `<addon>/config.yaml` **und** `<addon>/package.json` erhöhen.
2. Abschnitt `## <Version> (<Datum>)` in `<addon>/CHANGELOG.md` ergänzen.
3. Tag pushen:

   ```bash
   git tag budget_tracker-v1.2.0
   git push origin budget_tracker-v1.2.0
   ```

Der Workflow [Automated Release](.github/workflows/release.yml) prüft, dass Tag, `config.yaml`
und `package.json` dieselbe Version tragen, führt CI und Code Quality für dieses Add-on aus und
erstellt anschließend das GitHub-Release mit den Release Notes aus dem Changelog. Versionen mit
Suffix (z. B. `1.2.0-beta.1`) werden als Pre-Release veröffentlicht.

### Monatliches Release

Der Workflow [Monatliches Release](.github/workflows/monthly-release.yml) läuft am 1. jedes
Monats (manuell über „Run workflow“ jederzeit) und veröffentlicht jedes Add-on mit Änderungen;
Add-ons mit `stage: experimental` werden übersprungen:

- Hat die Version in `config.yaml` noch keinen Tag (z. B. in einem Feature-PR erhöht), wird
  sie direkt über den Release-Workflow veröffentlicht; der Tag landet auf dem aktuellen `main`.
- Gibt es seit dem letzten Tag Änderungen ohne Versionssprung (z. B. Dependabot), öffnet der
  Workflow den PR „Monatliches Release“ (Branch `release/monatlich`), der die Patch-Version
  erhöht und `CHANGELOG.md` um die Commit-Titel ergänzt. Nach dem Merge werden diese Versionen
  sofort veröffentlicht.

Dafür muss unter Settings → Actions → General „Allow GitHub Actions to create and approve pull
requests“ aktiviert sein.

Ältere Releases des Haushaltsbuchs (bis 1.1.0) tragen noch Tags ohne Präfix (`v1.1.0`).

## Neues Add-on anlegen

Das Verzeichnis [`templates/addon/`](templates/addon) ist ein lauffähiges Grundgerüst (Angular +
Express, HA-Theme, Ingress-IP-Filter, Tests). Es ist selbst **kein** Add-on: Statt `config.yaml`
enthält es `config.yaml.template`, damit der Supervisor es nicht im Add-on Store anzeigt.
CI, Code Quality und Dependabot prüfen und aktualisieren es trotzdem wie ein Add-on; Releases
gibt es dafür nicht. Ein neues Add-on entsteht so:

1. Grundgerüst in ein neues Verzeichnis im Repository-Root kopieren; der Verzeichnisname ist der
   `slug` (nur `a-z`, `0-9`, `_`):

   ```bash
   cp -r templates/addon mein_addon
   rm -rf mein_addon/node_modules mein_addon/dist mein_addon/coverage mein_addon/.angular
   mv mein_addon/config.yaml.template mein_addon/config.yaml
   ```

2. In `config.yaml` den Kommentar am Anfang entfernen und `name`, `slug`, `description`,
   `panel_icon` und `panel_title` anpassen; `stage: experimental` entfernen, sobald das Add-on
   nutzbar ist (experimentelle Add-ons überspringt das monatliche Release).
3. Platzhalter `Neues Add-on` bzw. `new_addon`/`new-addon` in `package.json` (`name`),
   `Dockerfile` (Labels), `src/index.html` (`<title>`), `src/app/app.html` (`nav-brand`),
   `src/app/features/home/home.component.ts` (Überschrift), `src/app/core/theme.service.ts`
   (`STORAGE_KEY`), `server/src/main.ts` (Start-Log), `README.md`, `DOCS.md` und den Badge-URLs
   ersetzen (`grep -rniE "neues add-on|new.?addon" mein_addon` findet alle Stellen). Wer das
   Angular-Projekt `NewAddon` umbenennt, passt auch `angular.json` und `staticDir` in
   `server/src/config.ts` an. `CHANGELOG.md` beginnt mit Version `0.1.0`.
4. Das Verzeichnis in [`.github/dependabot.yml`](.github/dependabot.yml) unter `directories`
   (npm und docker) eintragen, das Add-on in der [README](README.md) aufführen und es in den
   [Issue-Vorlagen](.github/ISSUE_TEMPLATE) als Auswahl ergänzen.

CI, Code Quality und Releases erkennen das Add-on automatisch an seiner `config.yaml`.
Verbesserungen am Grundgerüst selbst (z. B. Dependabot-Updates) werden direkt in
`templates/addon/` gemacht; bestehende Add-ons übernehmen sie nicht automatisch.

## Lizenzen der Abhängigkeiten (Haushaltsbuch)

- Angular: MIT
- Express: MIT
- pdfjs-dist: Apache-2.0
- chart.js: MIT

## Lizenzen der Abhängigkeiten (Zeiterfassung)

- Angular: MIT
- Express: MIT
- date-holidays: ISC (Feiertagsdaten: CC-BY-SA-4.0)
