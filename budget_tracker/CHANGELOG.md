# Changelog

## 1.9.0 (2026-12-29)

### Neu

- **Budgets je Kategorie** (#64): Ausgabenkategorien erhalten unter **Einstellungen → Kategorien**
  ein optionales Monatsbudget. Die Monatsübersicht zeigt je Kategorie mit Budget einen
  Fortschrittsbalken (grün, orange ab 80 %, rot über 100 %) mit Restbetrag bzw. Überschreitung
  sowie die Summe „Budget gesamt vs. ausgegeben“. Im Verlauf lässt sich eine Kategorie für das
  Diagramm auswählen; hat sie ein Budget, erscheint es als gestrichelte Budgetlinie. Budgets sind
  Teil der Datensicherung; bestehende Datenbanken erhalten die neue Spalte `budget_cents` beim
  Start ohne Datenverlust. API: `budgetCents` in `api/categories`, den Kategorien von Monats- und
  Trendbericht sowie `budget` (Budget gesamt vs. ausgegeben) im Monatsbericht.

## 1.8.0 (2026-12-22)

### Neu

- **Home-Assistant-Sensoren** (#66): Das Add-on meldet Ausgaben, Einnahmen und Saldo des jüngsten
  importierten Monats (`sensor.haushaltsbuch_ausgaben_monat`, `…_einnahmen_monat`,
  `…_saldo_monat`, Monat im Attribut `monat`) sowie den Kontostand je Konto
  (`sensor.haushaltsbuch_kontostand_<letzte vier Ziffern der IBAN>`, Stand-Datum im Attribut
  `stand`) an Home Assistant. Aktualisierung beim Start und nach jeder Änderung (Import, Löschen,
  Regeln neu anwenden, Zuordnungen …); Sensoren gelöschter Konten werden entfernt. Abschaltbar
  über die neue Option `publish_sensors` (Standard: an).
- **Sparen & Anlegen** (#65): Neuer Kategorie-Typ **Sparen** neben Ausgabe, Einnahme und
  Umbuchung. Lastschriften für Sparpläne und Überweisungen aufs Depot-Verrechnungskonto zählen
  damit nicht mehr als Ausgabe, verschwinden aber auch nicht wie Umbuchungen aus der Auswertung.
  Neue Standardkategorie „Sparen & Anlegen“ mit Standardregeln für Abbuchungen mit `SPARPLAN`,
  `WERTPAPIER`, `VERRECHNUNGSKONTO` oder `DEPOT`.
- **Sparquote und frei verfügbarer Rest** (#65): Die Monatsübersicht zeigt neben Einnahmen und
  Ausgaben das Sparen samt Sparquote (gespart ÷ Einnahmen) und den frei verfügbaren Rest
  (Einnahmen − Ausgaben − Sparen) sowie die Sparkategorien des Monats.
- **Verlauf** (#65): Sparen erscheint je Monat als eigener Balken neben den Ausgaben und als eigener
  Abschnitt in der Tabelle.
- **Jahresübersicht** (#65): Sparen und Sparquote als eigene Karte und Spalten der Monatstabelle,
  Sparkategorien als eigene Gruppe (mehr gespart als im Vorjahr = grün). Der CSV-Export enthält
  die Spalten „Sparen“ und „Sparquote (%)“, der Buchungsexport den Kategorietyp „Sparen“.

### Geändert

- Der **Saldo** in Übersicht, Jahresübersicht und API zieht das Sparen ab („frei verfügbar“).
  Bisher als Ausgabe gezählte Sparbuchungen ändern ihn nicht, bisher als Umbuchung zugeordnete
  verringern ihn, sobald sie einer Sparkategorie zugeordnet sind.

### Technik

- `homeassistant_api: true` in `config.yaml`; die Sensoren werden über die Core-API des
  Supervisors gesetzt (`SUPERVISOR_TOKEN`). Mehrere Änderungen kurz hintereinander werden zu einer
  Aktualisierung gebündelt.
- Bestehende Datenbanken: Die Tabelle `categories` wird beim ersten Start einmalig mit dem
  erweiterten Typ (`savings`) neu aufgebaut – gleiche IDs und Inhalte, ohne Datenverlust. Die
  Kategorie „Sparen & Anlegen“ samt Regeln wird einmalig ergänzt, sofern es noch keine Kategorie
  dieses Namens gibt; vorhandene Kategorien und Regeln bleiben unverändert, eine gelöschte kommt
  nicht zurück. Bereits importierte Buchungen ordnet **Regeln neu anwenden** zu.
- `MonthlyReport`, `PeriodTotals` (Jahresübersicht) um `savingsCents` und `savingsRate` (Prozent,
  eine Nachkommastelle, `null` ohne Einnahmen) erweitert; `balanceCents` = Einnahmen + Ausgaben +
  Sparen. `api/categories` und Datensicherungen akzeptieren den Typ `savings`.

## 1.7.0 (2026-12-12)

### Neu

- **Standardkonto** (#107): Unter **Einstellungen → Konten** lässt sich ein Konto als
  Standardkonto festlegen. Die Kontoauswahl in Übersicht, Transaktionen, Verlauf und Jahr ist beim
  Öffnen der App damit vorbelegt – auf allen Geräten und Browsern, auch in der
  Home-Assistant-App. Ein Wechsel des Kontos gilt bis zum Neuladen. „Kein Standard“ behält das
  bisherige Verhalten („Alle Konten“ bzw. die im Browser gemerkte Auswahl). Wird das
  Standardkonto gelöscht, gilt wieder „Kein Standard“.

### Technik

- `GET`/`PUT api/settings` um `defaultAccountId` (Konto-ID oder `null`) erweitert; gespeichert in
  der vorhandenen Tabelle `settings`, daher ohne Schema-Änderung. Eine ID ohne Konto wird mit 400
  abgelehnt, ein gelöschtes Standardkonto ergibt `null`.

## 1.6.0 (2026-12-08)

### Neu

- **Regeln nach Richtung und Betrag einschränken** (#68): Jede Regel kann zusätzlich auf
  Gutschriften („Nur Eingang“) oder Abbuchungen („Nur Ausgang“) und auf einen Betragsbereich
  (von/bis) beschränkt werden. Der Bereich gilt für den Betrag ohne Vorzeichen, die Richtung legt
  fest, ob Gutschrift oder Abbuchung – so lassen sich z. B. Gehalt und Kantinenabzug desselben
  Arbeitgebers oder Kleinbeträge beim selben Händler trennen. Ohne Bedingungen gilt eine Regel wie
  bisher immer.
- **Vorschau der Treffer** (#68): Beim Anlegen und Bearbeiten einer Regel zeigt **Vorschau**, wie
  viele vorhandene Buchungen sie trifft und wie viele davon bisher eine andere Kategorie haben
  („trifft 23 Buchungen, davon 5 mit anderer Kategorie“), samt Liste der Treffer. Die Vorschau
  nennt außerdem manuell zugeordnete Buchungen (bleiben unverändert) und Treffer, die eine Regel
  mit höherer Priorität abfängt.
- **Regeln bearbeiten** (#68): Regeln lassen sich unter **Einstellungen → Regeln** jetzt ändern,
  inklusive Priorität; die Tabelle zeigt Bedingungen und die Zahl der Buchungen, bei denen eine
  Regel greift.
- **Hinweis auf Regeln, die nie greifen** (#68): „Greift nie“ markiert Regeln, die eine Regel mit
  höherer Priorität immer verdeckt (z. B. „REWE MARKT“ hinter „REWE“); „Greift nicht“ markiert
  Regeln, deren Treffer bei den vorhandenen Buchungen alle von vorher geprüften Regeln zugeordnet
  werden. Der Tooltip nennt die verdeckende Regel.
- **Regel aus Buchung anlegen** (#68): In der Transaktionsliste öffnet **+ Regel** einen Dialog
  mit dem Muster aus dem Empfänger oder – neu – aus dem Verwendungszweck (vorgeschlagen werden die
  ersten Wörter ohne wechselnde Nummern oder Daten), mit Bedingungen und Vorschau. Die Buchung wird
  der Kategorie zugeordnet, und auf Wunsch werden die Regeln gleich auf alle Buchungen angewendet.

### Technik

- Die Tabelle `rules` erhält die Spalten `direction`, `min_cents` und `max_cents`; bestehende
  Datenbanken werden beim Start ohne Datenverlust ergänzt (vorhandene Regeln: beide Richtungen,
  jeder Betrag). Die Datensicherung enthält die Bedingungen; ältere Sicherungen ohne diese Felder
  lassen sich weiter importieren.
- Neue Endpunkte `POST api/rules/preview` und `GET api/rules/analysis`; `PATCH api/transactions/:id`
  nimmt mit `createRule` optional die Einstellungen der neuen Regel (`rule`) entgegen.

## 1.5.1 (2026-12-08)

### Geändert

- Installation und Updates laden ein fertiges Image (amd64, aarch64) aus GitHub Packages, statt
  das Add-on auf dem Gerät zu bauen – deutlich schneller und ohne `npm ci`/Angular-Build auf dem
  Raspberry Pi (#90)
- Watchdog (#90): Der Supervisor prüft `/api/health` und startet das Add-on neu, wenn der Server
  nicht mehr antwortet

### Technik

- Der Health-Check `/api/health` ist vom Ingress-IP-Filter ausgenommen (nur GET/HEAD), weil der
  Watchdog ihn direkt und nicht über den Ingress-Proxy aufruft (#90)

## 1.5.0 (2026-12-06)

### Neu

- **Einstellungen → Datensicherung**: Kategorien, Regeln, Konten (Name, Farbe, Sortierung,
  „In Alle Konten“) und alle manuellen Zuordnungen als JSON-Datei exportieren und wieder
  importieren – z. B. bevor `/data/budget.db` nach einem Update neu angelegt werden muss.
- **Import zusammenführen oder ersetzen**: „Zusammenführen“ ergänzt fehlende Kategorien und Regeln
  und übernimmt Farbe, Typ und Sortierung gleichnamiger Kategorien; „Ersetzen“ löscht vorher alle
  Regeln und alle Kategorien, die nicht in der Sicherung stehen. Konten werden über die IBAN
  zugeordnet und bei Bedarf schon vor dem ersten Auszug angelegt. Anschließend werden die Regeln
  neu angewendet.
- **Manuelle Zuordnungen überleben einen Neuimport**: Sie werden über einen stabilen Schlüssel
  (IBAN, Buchungsdatum, Betrag, Empfänger, Hash des Verwendungszwecks) gesichert. Ist die Buchung
  beim Import der Sicherung noch nicht vorhanden, wird die Zuordnung vorgemerkt und beim Hochladen
  des passenden Kontoauszugs automatisch angewendet. Das Import-Ergebnis im Upload nennt die Zahl
  wiederhergestellter Zuordnungen.
- **Monat beim Öffnen** (#109): Unter **Einstellungen → Allgemein** legst du fest, ob Übersicht
  und Transaktionen mit dem aktuellen Monat (Standard, wie bisher) oder dem letzten
  abgeschlossenen Monat öffnen – praktisch, weil die Kontoauszüge erst nach Monatsende kommen.
  Der voreingestellte Zeitraum im Verlauf (6 Monate) endet mit demselben Monat. Die Einstellung
  wird serverseitig gespeichert und gilt für alle Geräte.
- **Jahresübersicht** (#69): Die neue Seite **Jahr** zeigt Einnahmen, Ausgaben und Saldo je Monat
  als Tabelle mit Jahressumme, dazu je Kategorie Summe, Monatsdurchschnitt und den Vergleich zum
  Vorjahr. Gezählt wird wie in der Monatsübersicht (Umbuchungen zählen nicht, Erstattungen mindern
  die Ausgaben ihrer Kategorie); die Kontoauswahl gilt auch hier.
- **CSV-Export** (#69): Die Transaktionsliste exportiert über **CSV-Export** genau die aktuell
  gefilterte Liste (Konto, Monat, Kategorie, Suche); die Jahresübersicht exportiert sich selbst und
  alle Buchungen des Jahres. Die Dateien öffnen sich direkt in Excel: Semikolon als Trenner,
  Dezimalkomma, Datum als `TT.MM.JJJJ`, UTF-8 mit BOM.

### Behoben

- **Gutschriften ohne passende Regel zählen als Einnahme** (#62): Sie landen jetzt in der neuen
  Standardkategorie „Sonstige Einnahmen“ (Typ Einnahme) statt in „Sonstiges“. Bisher wurden sie
  mit den Ausgaben verrechnet: Ausgaben zu niedrig, Einnahmen fehlten, und „Sonstiges“ konnte im
  Donut ins Plus gehen. Abbuchungen ohne Treffer bleiben in „Sonstiges“.
- Erstattungen, die per Regel einer Ausgabenkategorie zugeordnet sind (z. B. eine Rückgabe bei
  REWE), mindern weiterhin bewusst die Ausgaben dieser Kategorie.
- Beim Löschen einer Kategorie fallen ihre Buchungen je nach Vorzeichen auf „Sonstiges“ oder
  „Sonstige Einnahmen“ zurück.
- Ein Klick auf eine Kategorie in der Übersicht öffnet die Transaktionen jetzt mit dem angeklickten
  Monat und dieser Kategorie als Filter. Bisher wurden die Link-Parameter ignoriert und die Liste
  zeigte den Startmonat mit allen Kategorien.

### Hinweis zum Update

- Die Datenbank muss **nicht** neu angelegt werden: „Sonstige Einnahmen“ wird beim Start
  automatisch ergänzt. Bereits importierte Gutschriften in „Sonstiges“ korrigiert
  **Einstellungen → Regeln → Regeln neu anwenden** (manuelle Zuordnungen bleiben unverändert).

### Technik

- Je Typ (`expense`, `income`) genau eine Standardkategorie (`isDefault`); Eindeutigkeits-Index
  und Lösch-Trigger werden beim Start ersetzt, das Tabellenschema (v3) bleibt unverändert
- Der Typ einer Standardkategorie kann per API nicht mehr geändert werden (409
  `DEFAULT_CATEGORY`)
- API: `GET api/backup`, `POST api/backup/import`, `GET api/backup/status`,
  `DELETE api/backup/pending`; `ImportResult.restoredCount`
- Neue Tabelle `pending_assignments`. Sie wird bei jedem Start per `CREATE TABLE IF NOT EXISTS`
  ergänzt; das Schema bleibt v3, eine vorhandene `budget.db` aus 1.4.0 läuft ohne Neuimport weiter.
- API: `GET api/settings` und `PUT api/settings` (`AppSettings` mit
  `initialMonth: 'current' | 'previous'`; `PUT` ändert nur übergebene Werte, unbekannte Schlüssel
  oder ungültige Werte → 400). Gespeichert in der neuen Schlüssel/Wert-Tabelle `settings`, die
  ebenso per `CREATE TABLE IF NOT EXISTS` ergänzt wird; fehlende Werte gelten als Standard.
- API: `GET api/reports/yearly?year=…` (`YearlyReport`), `GET api/reports/yearly/csv` und
  `GET api/transactions/csv` (gleiche Filter wie `GET api/transactions`). `api/transactions`
  filtert mit `year` ohne `month` jetzt nach dem ganzen Jahr (bisher wurde `year` allein
  ignoriert). Texte in CSV-Dateien, die mit `=`, `+`, `-` oder `@` beginnen, erhalten ein
  vorangestelltes `'`, damit Excel sie nicht als Formel ausführt.
- Übersicht, Transaktionen und Verlauf öffnen erst, wenn die Einstellungen geladen sind
  (Route-Resolver, Wert wird zwischengespeichert) – kein Laden des falschen Monats mit
  anschließendem Sprung.

## 1.4.0 (2026-11-09)

### Neu

- **Umbuchungen zwischen eigenen Konten werden automatisch erkannt**: Abbuchung und Gutschrift
  über denselben Betrag auf zwei eigenen Konten (höchstens 3 Tage auseinander) oder eine Buchung
  mit der IBAN eines eigenen Kontos landen in „Umbuchungen“ und zählen nicht mehr als Einnahme
  oder Ausgabe. In der Transaktionsliste sind sie mit ⇄ markiert, manuelle Zuordnungen bleiben
  unangetastet.
- **Upload**: Das Import-Ergebnis nennt die Zahl der erkannten Umbuchungen

### Wichtig: Datenbank wird neu angelegt

- Die Datenbank-Migrationen wurden entfernt; das Schema (v3, inkl. Kategorie-Quelle `transfer`)
  wird nur noch bei einer neuen Datenbank angelegt. Eine `budget.db` aus Version 1.3.0 oder älter
  wird beim Start mit einer Fehlermeldung abgelehnt: `/data/budget.db` und `/data/uploads/`
  löschen und Auszüge neu importieren.

### Technik

- `ImportResult.transferCount`; „Regeln neu anwenden“ zählt erkannte Umbuchungen mit

## 1.3.0 (2026-11-09)

### Neu

- **Kontostände in der Monatsübersicht**: Saldo je Konto zum Monatsende und bei mehreren Konten
  die Gesamtsumme. Fehlt der Auszug eines Kontos für den Monat, wird der letzte frühere Saldo mit
  „Stand <Monat>“ angezeigt. Die Kontoauswahl gilt auch hier.

### Technik

- `api/reports/monthly` liefert zusätzlich `accountBalances` und `totalBalanceCents`

## 1.2.0 (2026-11-08)

### Neu

- **Mehrere Konten**: Beim Import wird je IBAN automatisch ein Konto angelegt. Übersicht,
  Transaktionen und Verlauf haben eine Kontoauswahl („Alle Konten“ oder ein einzelnes Konto), die
  im Browser gespeichert bleibt. Unter „Alle Konten“ zeigt die Transaktionsliste das Konto jeder
  Buchung.
- **Einstellungen → Konten**: Name und Farbe ändern, Saldo des jüngsten Auszugs anzeigen, Konto aus
  „Alle Konten“ ausblenden und Konto samt Auszügen löschen
- **Upload**: Das Import-Ergebnis zeigt das Konto und weist darauf hin, wenn es neu angelegt wurde

### Technik

- Datenbank-Schema v2 mit neuer Tabelle `accounts`. Vorhandene Daten werden beim Start automatisch
  migriert: Aus jeder IBAN wird ein Konto.
- API: `GET/PATCH/DELETE api/accounts`, optionaler Parameter `accountId` für `api/transactions`,
  `api/reports/monthly` und `api/reports/trend`; `Statement` und `Transaction` enthalten die
  Konto-ID

## 1.1.1 (2026-11-06)

### Geändert

- **Dokumentation**: README und DOCS nach Home-Assistant-Add-on-Standard strukturiert; Links, Badges und „Repository hinzufügen“-Button zeigen auf das umbenannte Repository `dunuld/hassio-addons`

### Technik

- CI, Code Quality und Releases für mehrere Add-ons im Repository vorbereitet; Release-Tags haben jetzt die Form `budget_tracker-v<version>`

## 1.1.0 (2026-11-06)

### Geändert

- **Home-Assistant-Einbettung**: Im Modus „System“ übernimmt das Panel jetzt Farben, Schrift und Hell/Dunkel des aktiven HA-Themes (auch bei Theme-Wechsel zur Laufzeit); manuelle Auswahl Hell/Dunkel hat weiterhin Vorrang
- **Layout**: Kein weißer Rand/doppelter Scrollbalken mehr im Ingress-iframe; Navigation als fixierte, horizontal scrollbare Tab-Leiste im HA-Stil; Titel wird eingebettet ausgeblendet (steht bereits in HA)
- **Karten-Design**: Diagramme und Tabellen in HA-ähnlichen Karten; Tabellen scrollen horizontal statt die Seite zu verbreitern
- **Mobil / Companion-App**: Transaktionen als kompakte Liste, Formulare und Monatsauswahl auf schmale Breiten angepasst, kein Auto-Zoom bei Eingabefeldern unter iOS

### Behoben

- **Regex-Regeln**: Muster wurden vor dem Abgleich in Großbuchstaben gewandelt (`\b` → `\B`), daher griffen u. a. die Standardregeln für ESSO, ARAL, NETTO, DM und LOHN nie
- **Regeln neu anwenden**: Buchungen ohne Treffer wurden als „Regel“ statt „Standard“ markiert; gemeldet werden jetzt nur tatsächlich geänderte Buchungen
- **Transaktionsfilter nach Monat**: Monat wurde als Text verkettet (`"3" + 1 = "31"`), wodurch z. B. der März auch April–Dezember enthielt
- **Verlauf**: Ungültiger Monat (z. B. `2025-13`) führte zu einer Endlosschleife im Server; Zeitraum ist jetzt auf 120 Monate begrenzt
- **Kategorien/Regeln**: Ungültige Eingaben, doppelte Namen und das Löschen der Standardkategorie liefern verständliche 400/409-Fehler statt 500
- **Suche**: `%` und `_` werden wörtlich gesucht
- **Verlauf**: Der Standardzeitraum begann am 29.–31. eines Monats einen Monat zu spät (Datumsüberlauf bei `setMonth`)
- **Fehlermeldungen im Frontend**: Beim Ersetzen eines Auszugs und beim Ändern einer Kategorie wurde statt der Server-Meldung nur „Ersetzen fehlgeschlagen“ bzw. „Fehler“ angezeigt
- **Kategorie-Auswahl**: Die Auswahlfelder in der Transaktionsliste und im Kategoriefilter zeigten immer die erste Kategorie statt der tatsächlich zugeordneten; unkategorisierte Buchungen zeigen jetzt „— unkategorisiert —“

### Technik

- Neue Tests für Kategorien-, Regel-, Transaktions- und Report-API sowie den Categorizer (Server-Coverage 65 % → 95 % Zeilen)
- Coverage-Schwellen für Server und Angular; CI bricht bei Unterschreitung ab
- ESLint (typescript-eslint, angular-eslint) und Prettier-Prüfung; Templates auf Built-in Control Flow (`@if`/`@for`) migriert
- Neuer Workflow „Code Quality“: Formatierung, Lint, Typprüfung, Dependency-Audit
- Frontend-Tests für Einstellungen, Upload-Duplikate, Theme-Service, API-Service und Verlauf (Funktions-Coverage 50 % → 86 %); Coverage-Schwellen entsprechend angehoben
- Services werden in Komponenten per `inject()` statt `new` bezogen
- Dependabot: wöchentliche Update-PRs für npm (gruppiert: Angular, Lint, Vitest, Minor/Patch), GitHub Actions und das Docker-Basisimage; Node-Majors werden bewusst ausgelassen
- GitHub Actions aktualisiert (`actions/checkout`, `actions/setup-node`, `actions/upload-artifact` auf v7)
- Release-Workflow: Release Notes werden jetzt korrekt aus dem passenden CHANGELOG-Abschnitt übernommen (waren bisher immer leer)

## 1.0.0 (2026-11-05)

### Hinzugefügt

- **PDF-Import**: ING-Girokonto-Kontoauszüge als PDF hochladen, Transaktionen automatisch parsen
- **Kategorisierung**: Regelbasierte Zuordnung mit vordefinierten Kategorien (Lebensmittel, Streaming, Versicherungen, etc.)
- **Monatsübersicht**: Einnahmen, Ausgaben, Saldo mit Donut-Diagramm nach Kategorie
- **Transaktionsliste**: Filterbar nach Monat, Kategorie, Freitext; Kategorie inline änderbar
- **Verlauf**: Gestapeltes Balkendiagramm für mehrere Monate
- **Einstellungen**: Kategorien, Regeln und Auszüge verwalten
- **Duplikaterkennung**: Bereits importierte Auszüge werden erkannt und können ersetzt werden
- **Saldo-Prüfung**: Warnung wenn Summe der Buchungen nicht der Saldo-Differenz entspricht
- **Regeln neu anwenden**: Alle nicht-manuell zugeordneten Buchungen mit aktuellen Regeln aktualisieren
- **Dark Mode**: Umschaltbarer dunkler Modus mit drei Stufen (Hell, Dunkel, System-Einstellung); Wahl wird im localStorage gespeichert; Diagramme passen sich automatisch an

### Technik

- Angular 22 Frontend mit Signal-basierten Komponenten
- Node.js/Express Backend (TypeScript)
- SQLite-Datenbank über `node:sqlite` (Node 24)
- PDF-Parser mit pdfjs-dist
- Chart.js für Diagramme
- Docker-Container für HomeAssistant-Ingress
- Multi-Architektur-Unterstützung (amd64, aarch64)
