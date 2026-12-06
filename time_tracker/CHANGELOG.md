# Changelog

## 0.1.2 (2026-12-06)

### Behoben

- Arbeit über Mitternacht lässt sich erfassen (#75): **GEHEN** nach 0 Uhr beendet den offenen
  Stempel des Vortags, die Zeit zählt vollständig zum Tag des Kommens. Auch in der Ansicht des
  Vortags wird ein Gehen vor dem Kommen (z. B. 00:30 nach 22:00) als Folgetag verstanden.
- Pausenregeln, 10-Stunden-Warnung und laufende Zeit gelten über die Tagesgrenze hinweg; ein
  offener Stempel von gestern läuft nach Mitternacht live weiter, statt als „Ausstempeln
  vergessen“ zu gelten
- Überschneidungsprüfung berücksichtigt Stempel des Vor- und Folgetags

### Geändert

- Stempel-Enden nach Mitternacht werden als `24:00`–`47:59` gespeichert (ohne Schemaänderung),
  höchstens 24 Stunden nach dem Kommen; in der Tagesansicht erscheinen sie als Uhrzeit mit
  Hinweis „+1 Tag“. Beim Bearbeiten und Nachtragen gilt: Gehen vor Kommen = Folgetag.
- Die Tagesansicht zeigt einen offenen Stempel des Vortags an und bietet dafür **GEHEN** an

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
