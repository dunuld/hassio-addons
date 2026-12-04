# Changelog

## 0.2.0 (2026-12-04)

### Hinzugefügt

- Datensicherung je Benutzer unter **Einstellungen → Datensicherung**: alle eigenen Daten
  (Einstellungen, Arbeitszeitmodelle, Tage, Stempel, Projekte, Buchungen) als JSON-Datei
  exportieren und wieder importieren – unabhängig von Home-Assistant-Backups

### Technik

- Datenbank-Migrationen: vorwärtsgerichtete Migrationen über `PRAGMA user_version`, jede in
  einer eigenen Transaktion; vor der Migration einer bestehenden Datenbank wird automatisch die
  Sicherungskopie `/data/time_tracker.db.bak-v<alte Version>` angelegt
- Eine Datenbank mit neuerer Schema-Version als bekannt (z. B. nach einem Downgrade) wird mit
  einer klaren Fehlermeldung abgelehnt
- Das Schema selbst bleibt bei v1; das Grundschema liegt jetzt als erste Migration unter
  `server/src/db/migrations/001_grundschema.sql`

## 0.1.1 (2026-12-02)

### Technik

- deps: bump the minor-and-patch group across 4 directories with 12 updates
- deps: bump the minor-and-patch group across 3 directories with 5 updates
- deps: bump the minor-and-patch group across 3 directories with 11 updates
- deps(dev): bump the vitest group across 3 directories with 1 update

## 0.1.0 (2026-11-16)

### Hinzugefügt

- Mehrbenutzerfähig: Erkennung des angemeldeten Home-Assistant-Benutzers über Ingress,
  getrennte Daten je Benutzer und Ersteinrichtung beim ersten Öffnen
- Kommen/Gehen mit vorbelegter, änderbarer Uhrzeit; mehrere Stempel pro Tag, Nachtragen,
  Korrigieren und Löschen mit Überschneidungsprüfung
- Arbeitsort pro Tag (Home Office / Office) und Tagesnotiz
- Tagesarten Arbeitstag, Urlaub, Krank, Feiertag und Gleittag; gesetzliche Feiertage automatisch
  nach Bundesland (`date-holidays`), pro Tag manuell überschreibbar
- Pausenregeln nach Arbeitszeitgesetz mit automatischem Abzug oder Hinweis, Warnung über 10 h
- Projekte und Arbeitspakete je Benutzer mit optionalem Code, Budget und Archivierung
- Buchungen in 0,25-Stunden-Schritten mit Schnellwahl, „Rest auffüllen“ und Verteil-Ampel
- Überstundenkonto mit Übertrag und Wochenstunden-Modellen „gültig ab“
- Monatsübersicht mit Wochensummen, Soll/Ist, Home-Office-Quote und Saldo
- Theme-Umschalter, der das Home-Assistant-Theme übernimmt

### Technik

- Angular 22, Node.js 24/Express (TypeScript), SQLite (`node:sqlite`), Docker-Image auf Basis
  von `node:24-alpine`
- Gemeinsame Rechenlogik (`shared/time-calc.ts`) für Backend und Frontend
- Tests mit Vitest inkl. Coverage-Schwellen, ESLint, Prettier und TypeScript-Typprüfung
