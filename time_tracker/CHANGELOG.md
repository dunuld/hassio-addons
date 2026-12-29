# Changelog

## 0.8.0 (2026-12-29)

### Hinzugefügt

- **Halbe Tage** (#81): Urlaub, Gleittag und Feiertag lassen sich in der Tagesansicht und über
  **Abwesenheit eintragen** auch als halber Tag eintragen – mit halbem Regelsoll (Gleittag: wie
  gewohnt volles Soll), die andere Hälfte wird normal gearbeitet. Halbe Urlaubstage zählen im
  Urlaubskonto 0,5 Tage; Kalender, Monatsbericht und CSV-Export zeigen sie mit „½“. Neue
  Einstellung **24.12. und 31.12. als halbe Feiertage** (Standard aus): An Arbeitstagen gilt dort
  automatisch das halbe Soll, Urlaub an diesen Tagen zählt 0,5 Tage. Datenbank-Schema v5 (neue
  Spalten `half_day` und `half_holidays`, Migration mit Sicherungskopie) und Export-Format 4;
  ältere Datensicherungen lassen sich weiterhin importieren

## 0.7.0 (2026-12-28)

### Hinzugefügt

- **Stempeln aus Automationen** (#78): Das Home-Assistant-Event `zeiterfassung_stempeln` stempelt
  für eine `person` Kommen, Gehen oder schaltet um, optional mit Ort – z. B. für einen Taster am
  Schreibtisch, ein NFC-Tag oder einen Dashboard-Knopf. Beispiele stehen in der Dokumentation

### Geändert

- Die Heute-Ansicht aktualisiert sich jede Minute und beim Zurückkehren zum Panel auch dann, wenn
  du nicht eingestempelt bist – so erscheinen Stempel aus Automationen von selbst

### Technik

- Das Add-on nutzt dafür zusätzlich die Home-Assistant-API (`homeassistant_api`); Ports werden
  weiterhin nicht geöffnet

## 0.6.0 (2026-12-28)

### Hinzugefügt

- **Resturlaub zum Start**: Bei der Einrichtung und unter **Einstellungen → Persönlich** lassen
  sich die noch offenen Urlaubstage angeben. Das Urlaubskonto des Startjahres beginnt mit diesem
  Wert; bereits genommener Urlaub muss nicht nachgetragen werden
- Der **Jahresurlaub** kann direkt bei der Einrichtung angegeben werden
- **Automatischer Urlaubsübertrag**: Nicht genommener Urlaub wird ins Folgejahr übernommen. Unter
  **Einstellungen → Urlaubskonto** lässt sich einstellen, bis wann er dort nutzbar ist (z. B.
  31.03.); ohne Angabe verfällt er nicht

### Geändert

- Von Hand eingetragene Überträge bleiben erhalten und ersetzen für ihr Jahr den automatischen
- Die Einrichtung meldet ungültige Überstunden, statt sie als 0 zu übernehmen

### Technik

- Datenbank-Schema v4 (neue Spalten `opening_vacation_days` und `carryover_expiry`, Migration mit
  Sicherungskopie) und Export-Format 3; ältere Datensicherungen lassen sich weiterhin importieren

## 0.5.0 (2026-12-22)

### Hinzugefügt

- Neue Seite **Export** (#83) mit druckbarem **Monatsbericht**: je Tag Kommen/Gehen, Pause,
  Netto, Soll, Differenz, Ort und Tagesart, dazu Summen, Saldo vor dem Monat und am Monatsende –
  über „Drucken / PDF“ als Stundenzettel drucken oder als PDF speichern (Druckansicht immer hell,
  ohne Navigation)
- **CSV-Export** der Tage und der Buchungen auf Arbeitspakete (Datum, Projekt-/Paketcode,
  Stunden dezimal, Kommentar) – Excel-kompatibel mit BOM, Semikolon und Dezimalkomma
- **Jahresliste Home Office** für die Steuererklärung (Homeoffice-Pauschale): Anzahl und Datum
  der Home-Office-Tage eines Jahres, auch als CSV
- Abwesenheit für einen Zeitraum eintragen (#82): Im Kalender trägt der Dialog **Abwesenheit
  eintragen** Urlaub, Krankheit oder Gleittage von–bis in einem Schritt ein, statt jeden Tag
  einzeln zu öffnen
- Belegt werden nur Arbeitstage laut Arbeitszeitmodell; Wochenenden, arbeitsfreie Tage und
  Feiertage bleiben unverändert. Die Vorschau zeigt vorab, wie viele Arbeitstage belegt werden
- Tage mit vorhandenen Stempeln oder Buchungen werden aufgelistet und nur nach Bestätigung
  überschrieben (deren Stempel und Buchungen werden dabei gelöscht)

### Technik

- Neue Endpunkte `GET /api/export/month`, `/api/export/days.csv`, `/api/export/bookings.csv`,
  `/api/export/home-office` und `/api/export/home-office.csv` (nur Daten des angemeldeten
  Benutzers); keine Änderung am Datenbank-Schema
- CSV-Zellen mit `=`, `+`, `-` oder `@` am Anfang erhalten ein `'` (Schutz vor Formeln in Excel)
- Neue Endpunkte `POST /api/absences/preview` (Vorschau, ändert nichts) und `POST /api/absences`
  (antwortet ohne Bestätigung bei belegten Tagen mit 409 `ABSENCE_CONFLICT`); keine Änderung am
  Datenbank-Schema

## 0.4.0 (2026-12-08)

### Hinzugefügt

- Neue Seite **Auswertung** (#84): gebuchte Zeit je Projekt und Arbeitspaket für Woche, Monat,
  Quartal, Jahr oder einen freien Zeitraum – als Tabelle mit Balken und Anteil an der
  Gesamtzeit
- Budgets je Arbeitspaket mit Budget, verbraucht, Rest und Prognose bei gleichbleibendem Tempo
  (gebuchte Zeit je Kalenderwoche seit der ersten Buchung, fortgeschrieben bis das Budget
  aufgebraucht ist)
- Drill-down: Klick auf ein Projekt oder Arbeitspaket zeigt die einzelnen Buchungen des
  Zeitraums mit Kommentar; ein Klick auf das Datum öffnet den Tag

### Technik

- Neue Endpunkte `GET /api/report` und `GET /api/report/bookings` (nur Daten des angemeldeten
  Benutzers); keine Änderung am Datenbank-Schema

## 0.3.1 (2026-12-08)

### Geändert

- Installation und Updates laden ein fertiges Image (amd64, aarch64) aus GitHub Packages, statt
  das Add-on auf dem Gerät zu bauen – deutlich schneller und ohne `npm ci`/Angular-Build auf dem
  Raspberry Pi (#90)
- Watchdog (#90): Der Supervisor prüft `/api/health` und startet das Add-on neu, wenn der Server
  nicht mehr antwortet

### Technik

- Der Health-Check `/api/health` ist vom Ingress-IP-Filter ausgenommen (nur GET/HEAD), weil der
  Watchdog ihn direkt und nicht über den Ingress-Proxy aufruft (#90)

## 0.3.0 (2026-12-06)

### Hinzugefügt

- Urlaubskonto (#77): Anspruch, genommene und geplante (zukünftige) Urlaubstage sowie der Rest
  des Jahres auf **Heute** und im **Kalender**
- Einstellungen → **Urlaubskonto**: Jahresurlaub in (halben) Tagen mit „Gültig ab“ wie beim
  Arbeitszeitmodell; ändert er sich unterjährig, zählt jeder Monat mit 1/12 des am Monatsende
  gültigen Anspruchs (gerundet auf halbe Tage)
- Optionaler Übertrag aus dem Vorjahr je Jahr mit Verfallsdatum (z. B. 31.03.): Urlaub
  verbraucht zuerst den Übertrag, Urlaub nach dem Verfallsdatum zählt gegen den Jahresanspruch,
  nicht genommener Übertrag verfällt
- Urlaub an arbeitsfreien Tagen (laut Arbeitszeitmodell) und an gesetzlichen Feiertagen zählt
  nicht

### Technik

- Datenbank-Schema v2: neue Tabellen `vacation_entitlement` und `vacation_carryover` (Migration
  `002_urlaubskonto.sql`, bestehende Daten bleiben unverändert)
- Datensicherung im Format 2 enthält Urlaubsansprüche und Überträge; Dateien im Format 1 lassen
  sich weiterhin importieren
- Die Berechnung rechnet bereits mit Bruchteilen von Tagen (Vorbereitung für halbe Urlaubstage,
  #81)

## 0.2.0 (2026-12-06)

### Hinzugefügt

- Datensicherung je Benutzer unter **Einstellungen → Datensicherung**: alle eigenen Daten
  (Einstellungen, Arbeitszeitmodelle, Tage, Stempel, Projekte, Buchungen) als JSON-Datei
  exportieren und wieder importieren – unabhängig von Home-Assistant-Backups

### Behoben

- „Heute“ und „jetzt“ hängen nicht mehr von der Zeitzone des Containers ab (#79): Datum und
  Uhrzeit werden explizit in der Zeitzone aus Home Assistant berechnet. Bisher galt bei einem
  Container in UTC zwischen 0 und 1 bzw. 2 Uhr noch der Vortag als „heute“ (falscher Tag beim
  Stempeln, verschobener Saldo „bis gestern“), und die laufende Zeit war um 1–2 Stunden falsch.

### Technik

- Zeitzone wird beim Start über die Supervisor-API (`/info`, dafür `hassio_api: true`) gelesen,
  Fallback auf `TZ` bzw. die Zeitzone der Laufzeit; Fehler verhindern den Start nicht. Das
  Start-Log nennt Zeitzone, Quelle und aktuelle lokale Zeit.
- Datenbank-Migrationen: vorwärtsgerichtete Migrationen über `PRAGMA user_version`, jede in
  einer eigenen Transaktion; vor der Migration einer bestehenden Datenbank wird automatisch die
  Sicherungskopie `/data/time_tracker.db.bak-v<alte Version>` angelegt
- Eine Datenbank mit neuerer Schema-Version als bekannt (z. B. nach einem Downgrade) wird mit
  einer klaren Fehlermeldung abgelehnt
- Das Schema selbst bleibt bei v1; das Grundschema liegt jetzt als erste Migration unter
  `server/src/db/migrations/001_grundschema.sql`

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
