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
scripts/                     # Repository-Skripte (neues Add-on anlegen, Test dazu)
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
gibt es dafür nicht. Ein neues Add-on legt das Skript [`scripts/new-addon.sh`](scripts/new-addon.sh)
an (nur bash und Standardwerkzeuge, Linux und macOS):

```bash
scripts/new-addon.sh mein_addon "Mein Add-on" mdi:calendar-clock "Kurzbeschreibung"
cd mein_addon && npm ci && npm run check
```

Argumente: `slug` (Verzeichnisname, nur `a-z`, `0-9` und `_`, beginnt mit einem Buchstaben),
Name, Panel-Icon (`mdi:…`, ohne Präfix wird `mdi:` ergänzt) und optional eine Kurzbeschreibung
(sonst bleibt die des Grundgerüsts). Name und Beschreibung dürfen keine Anführungszeichen,
Backticks, `$`, `\`, `<`, `>`, `&` oder `|` enthalten. Existiert das Verzeichnis schon oder ist
eine Eingabe ungültig, bricht das Skript ab, ohne etwas zu ändern. Es automatisiert diese
Schritte:

1. Grundgerüst nach `<slug>/` kopieren – ohne `node_modules`, `dist`, `coverage` und `.angular`.
2. `config.yaml.template` in `config.yaml` umbenennen, den Kommentar am Anfang entfernen und
   `name`, `slug`, `description`, `panel_icon` und `panel_title` setzen. `stage: experimental`
   bleibt, bis das Add-on nutzbar ist (experimentelle Add-ons überspringt das monatliche
   Release); `CHANGELOG.md` beginnt mit Version `0.1.0`.
3. Platzhalter ersetzen: `Neues Add-on` → Name, `new_addon` → slug, `new-addon` → slug mit `-`
   (`package.json`, `package-lock.json`, `STORAGE_KEY` in `src/app/core/theme.service.ts`),
   `NewAddon` → slug in PascalCase (Angular-Projekt in `angular.json`, `staticDir` in
   `server/src/config.ts`) und `mdi:puzzle` → Icon. Betroffen sind u. a. die Labels im
   `Dockerfile`, `src/index.html`, `src/app/app.html`, die Startseite, das Start-Log in
   `server/src/main.ts`, `README.md` (Badges), `DOCS.md` und die Tests. Danach findet
   `grep -rniE "neues add-on|new.?addon" <slug>` nichts mehr.
4. Das Add-on eintragen: in der [README](README.md) (Einleitung, Abschnitt unter „Add-ons“,
   Badges), in den [Issue-Vorlagen](.github/ISSUE_TEMPLATE) (Dropdown „Add-on“, Link zur
   Dokumentation), im Workflow [Issue-Labels](.github/workflows/issue-labels.yml) und in
   [`.github/dependabot.yml`](.github/dependabot.yml) (`directories` bei npm und docker).

[`scripts/test-new-addon.sh`](scripts/test-new-addon.sh) prüft das Skript in einer temporären
Kopie des Repositorys (läuft in CI); mit `--full` baut und testet es zusätzlich das erzeugte
Add-on (`npm ci`, `npm run check`, `npm run build:all`).

CI, Code Quality und Releases erkennen das Add-on automatisch an seiner `config.yaml`.
Verbesserungen am Grundgerüst selbst (z. B. Dependabot-Updates) werden direkt in
`templates/addon/` gemacht; bestehende Add-ons übernehmen sie nicht automatisch.

### Checkliste für das erste Release

- [ ] Funktion umgesetzt, Tests ergänzt; `npm run check` und `npm run build:all` sind grün.
- [ ] `README.md` (Info-Tab) und `DOCS.md` (Installation, Konfiguration, Nutzung) beschreiben das
      Add-on statt des Grundgerüsts; die Beschreibung in `config.yaml`, `Dockerfile` und in der
      README des Repositorys passt.
- [ ] `icon.png` (128 × 128 px) und `logo.png` (z. B. 256 × 256 px) liegen im Add-on-Verzeichnis.
- [ ] Optionen und `schema` in `config.yaml` festgelegt (falls nötig); Docker-Image lokal gebaut
      und in Home Assistant ausprobiert.
- [ ] `stage: experimental` aus `config.yaml` und das Stage-Badge aus `README.md` entfernt –
      sonst überspringt das monatliche Release das Add-on.
- [ ] `CHANGELOG.md`: `## 0.1.0 (unveröffentlicht)` durch `## 0.1.0 (<Datum>)` ersetzt; Version
      in `config.yaml` und `package.json` ist `0.1.0`.
- [ ] Backlog-Project: Option im Feld „Add-on“ und in
      [`backlog-sync.yml`](.github/workflows/backlog-sync.yml) ergänzt; Lizenzen besonderer
      Abhängigkeiten unten in diesem Dokument aufgeführt.
- [ ] Tag `<slug>-v0.1.0` gepusht (siehe [Release](#release)).

## Lizenzen der Abhängigkeiten (Haushaltsbuch)

- Angular: MIT
- Express: MIT
- pdfjs-dist: Apache-2.0
- chart.js: MIT

## Lizenzen der Abhängigkeiten (Zeiterfassung)

- Angular: MIT
- Express: MIT
- date-holidays: ISC (Feiertagsdaten: CC-BY-SA-4.0)
