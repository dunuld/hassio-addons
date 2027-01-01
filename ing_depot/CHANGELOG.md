# Changelog

## 1.10.1 (2027-01-01)

### Technik

- deps(dev): bump the lint group across 4 directories with 1 update
- deps(dev): bump the angular group across 4 directories with 1 update

## 1.10.0 (2026-12-28)

### Geändert

- Anzeigenamen der Sensoren ohne vorangestelltes „ING Depot“, z. B. „Depotwert“ statt
  „ING Depot Depotwert“. Die Entitäts-IDs (`sensor.ing_depot_…`) bleiben gleich, Dashboards und
  Automationen laufen unverändert weiter

## 1.9.0 (2026-12-28)

### Hinzugefügt

- Neue Sensoren `sensor.ing_depot_kursgewinn_7_tage` (€, mit Attribut `prozent`) und
  `sensor.ing_depot_kursgewinn_7_tage_prozent` (%): Kursgewinn des Depots in den letzten 7 Tagen.
  Käufe und Verkäufe sind herausgerechnet, Dividenden nicht enthalten

## 1.8.0 (2026-12-27)

### Hinzugefügt

- Neuer Sensor `sensor.ing_depot_interner_zinsfuss_jahr` mit dem internen Zinsfuß des laufenden
  Jahres. Er hat auch dann einen Wert, wenn der Zinsfuß seit Beginn wegen fehlender alter Käufe
  nicht berechenbar ist

### Geändert

- Interner Zinsfuß: Die Übersicht zeigt groß den Wert des gewählten Jahres und darunter als
  „Gesamt“ den Wert seit Beginn. Fehlen nur alte Käufe, steht dort nicht mehr groß „–“. Der Sensor
  `sensor.ing_depot_interner_zinsfuss` meldet unverändert den Wert seit Beginn

## 1.7.0 (2026-12-22)

### Hinzugefügt

- Sensoren je Position (#57): Mit der neuen Option `publish_position_sensors` (Standard: aus)
  meldet das Add-on je gehaltener Position einen Sensor `sensor.ing_depot_kurs_<isin>` mit dem
  Kurs in Euro als Zustand sowie Stück, Wert, Einstand, Gewinn (€ und %), Kursdatum und Depots als
  Attributen – z. B. für Kurs-Alarme in Automationen. Dieselbe ISIN in mehreren Depots ergibt
  einen gemeinsamen Sensor. Sensoren nicht mehr gehaltener Positionen werden auf `unavailable`
  gesetzt, auch nach einem Neustart des Add-ons
- Verlauf des Depotwerts (#53): Die Übersicht zeigt unter dem Monatsverlauf ein Linien-Chart des
  Depotwerts – für das gewählte Jahr oder die gesamte Historie, je Depot oder für alle Depots
  zusammen. Als zweite Linie lässt sich das investierte Kapital (Einstandswert des Bestands)
  einblenden. Beim Überfahren nennt das Chart Datum, Depotwert und investiertes Kapital des Tages.
- Historische Schlusskurse (#53): Der Online-Kursabruf lädt für alle gehaltenen und früher
  gehaltenen Wertpapiere die Tagesschlusskurse bei Yahoo Finance nach – einmal für den gesamten
  Zeitraum im Bestand, danach nur noch fehlende Tage (höchstens einmal täglich je Wertpapier).
  Fremdwährungen werden mit dem Devisenkurs des jeweiligen Tages umgerechnet.
- Interner Zinsfuß (#148): Die Übersicht zeigt die Rendite seit Beginn pro Jahr und die des
  gewählten Jahres. Sie berücksichtigt, wann wie viel Geld angelegt war, samt Dividenden,
  Verkäufen, Gebühren und Steuern. Zeiträume unter einem Jahr werden nicht hochgerechnet; fehlen
  Käufe oder Kurse, steht dort „–“ mit dem Grund
- Neuer Sensor `sensor.ing_depot_interner_zinsfuss` mit dem Wert seit Beginn

### Technik

- `GET /api/value-history?year=…&depot=…` bzw. `?range=all`: Depotwert und investiertes Kapital je
  Börsentag, bei mehr als 400 Tagen wöchentlich. Der Verlauf wird aus Buchungen, Startpunkten und
  gespeicherten Kursen berechnet, nachträglich importierte Abrechnungen sind so sofort enthalten
- Datenbank-Schema v9: neue Tabelle `price_history` für die nachgeladenen Schlusskurse – getrennt
  von den übrigen Kursen, Bewertung und Kürzelprüfung der Übersicht bleiben unverändert. Ein neues
  Yahoo-Kürzel verwirft auch diesen Verlauf
- `GET /api/overview`: neues Feld `irr` (`total`, `year`) – ohne Schema-Änderung

## 1.6.0 (2026-12-12)

### Hinzugefügt

- Standarddepot (#108): Auf der Seite **Depots** lässt sich ein Depot als Standarddepot
  festlegen. Die Depotauswahl in Übersicht, Buchungen und Dividenden ist beim Öffnen der App damit
  vorbelegt – auf allen Geräten und Browsern, auch in der Home-Assistant-App. Ein Wechsel des
  Depots gilt bis zum Neuladen; ohne Standarddepot bleibt alles wie bisher („Alle Depots“ bzw. die
  im Browser gemerkte Auswahl). Beim Erfassen eines Startbestands unter „Alle Depots“ ist die
  Depotnummer des Standarddepots vorbelegt. Verschwindet das Standarddepot, gibt es keins mehr.

### Technik

- `GET /api/depots`: Depots mit `isDefault`; `PUT /api/depots/:id` nimmt `isDefault` (`true`/
  `false`) entgegen. Gespeichert in der vorhandenen Tabelle `settings`, daher ohne
  Schema-Änderung

## 1.5.0 (2026-12-08)

### Hinzugefügt

- Hinweis auf veraltete Kurse: Ist der Kurs einer Position älter als 3 Börsentage (Wochenenden und
  Xetra-Feiertage zählen nicht mit), hebt die Positionsliste das Kursdatum hervor. Der Tooltip
  nennt das Alter und die vermutliche Ursache, z. B. kein Yahoo-Kürzel gefunden oder nur ein
  Kürzel der Börse Stuttgart (#50)
- Plausibilitätsprüfung der Online-Kurse: Weicht der Online-Kurs am Stichtag des letzten
  Depotauszugs um mehr als 5 % vom Kurs des Auszugs ab, zeigt die Positionsliste „Kürzel prüfen“;
  der Tooltip nennt beide Kurse und die Abweichung (#50)

### Geändert

- Kürzelsuche: Die Börse Stuttgart (`.SG`) wird erst nach allen anderen Handelsplätzen gewählt,
  auch nach solchen in Fremdwährung – Yahoo liefert dort oft keine Schlusskurse vergangener Tage
  und teils veraltete Kurse. Bei mehreren Treffern in EUR haben liquide Börsen Vorrang: Xetra,
  dann die Heimatbörsen der Euro-Länder (Paris, Amsterdam, Mailand …), dann Frankfurt und die
  Regionalbörsen. Bereits ermittelte Stuttgarter Kürzel sucht das Add-on nach dem Update einmal
  neu (#50)
- Ein geändertes Yahoo-Kürzel verwirft die mit dem alten Kürzel abgerufenen Online-Kurse; der
  nächste Abruf holt sie mit dem neuen Kürzel (#50)

### Technik

- `GET /api/overview`: Positionen mit `priceAgeDays`, `priceStale` und `priceCheck`

## 1.4.1 (2026-12-08)

### Geändert

- Installation und Updates laden ein fertiges Image (amd64, aarch64) aus GitHub Packages, statt
  das Add-on auf dem Gerät zu bauen – deutlich schneller und ohne `npm ci`/Angular-Build auf dem
  Raspberry Pi (#90)
- Watchdog (#90): Der Supervisor prüft `/api/health` und startet das Add-on neu, wenn der Server
  nicht mehr antwortet

### Technik

- Der Health-Check `/api/health` ist vom Ingress-IP-Filter ausgenommen (nur GET/HEAD), weil der
  Watchdog ihn direkt und nicht über den Ingress-Proxy aufruft (#90)

## 1.4.0 (2026-12-06)

### Geändert

- Dividendenkalender: Ausstehende und erwartete Dividenden stehen am voraussichtlichen Zahltag
  statt am Ex-Tag. Den Abstand zwischen Ex-Tag und Zahltag lernt das Add-on je Wertpapier aus den
  eigenen Ertragsgutschriften (Median der letzten vier) – bei US-Aktien oft drei bis vier Wochen,
  sodass eine Dividende bisher im falschen Monat erscheinen konnte. Ohne eigene Gutschrift bleibt
  es beim Ex-Tag, in der Tabelle als „Ex-Tag“ gekennzeichnet. Der Tooltip am Datum nennt Ex-Tag und
  (voraussichtlichen) Zahltag

### Technik

- Der Ex-Tag einer Ertragsgutschrift wird beim Import gespeichert (Schema v8: Spalte
  `transactions.ex_date`). Bereits importierte Gutschriften erhalten ihn beim Start aus der
  gespeicherten PDF
- `GET /api/dividends`: Einträge mit `dateKind` (`payment`, `estimated_payment`, `ex`) und `exDate`

## 1.3.0 (2026-12-06)

### Hinzugefügt

- Einstandskurs für Positionen aus dem Startpunkt korrigierbar: In der Positionsliste unter „Kurs“
  lässt sich der tatsächliche Einstandskurs je Stück eintragen, z. B. aus der ING-App. Er ersetzt
  den Kurswert des Depotauszugs als Einstandswert, sodass „Kursgewinn seit Kauf“ mit der App
  übereinstimmt. Bei späteren Verkäufen fließt er in die FIFO-Rechnung ein; ein von der Bank
  ausgewiesener Veräußerungsgewinn hat weiterhin Vorrang
- Die Positionsliste zeigt die Herkunft des Einstandswerts: aus Abrechnungen, Kurswert des
  Startpunkts oder manuell
- Neue Seite „Einstellungen“ mit „Zeitraum beim Öffnen“: Mit „Letzter Monat“ öffnen Übersicht
  und Dividenden mit dem Jahr des abgeschlossenen Vormonats – im Januar also mit dem Vorjahr, da
  Abrechnungen und Depotauszüge oft erst nach Monatsende vorliegen. Standard bleibt „Aktueller
  Monat“ (bisheriges Verhalten). Der Monatsverlauf der Übersicht markiert den Bezugsmonat

### Behoben

- Umbenannte Wertpapiere (gleiche ISIN, z. B. „Deutsche Post AG“ → „DHL AG“) zeigen den neuen
  Namen: Maßgeblich ist jetzt der Name aus dem jüngsten Dokument; bei gleichem Datum hat die
  Abrechnung Vorrang vor dem oft gekürzten Namen im Depotauszug. Ein nachträglich importiertes
  älteres Dokument ändert den Namen nicht mehr

### Geändert

- Die Kachel „Kursgewinn seit Kauf“ weist nur noch auf den Startpunkt hin, solange ein
  Einstandswert noch der Kurswert des Depotauszugs ist

### Technik

- Schema v6: Tabelle für eingetragene Einstandskurse je Depot und Wertpapier
- Neuer Endpunkt `PUT /api/depots/:id/cost-prices/:isin`
- Schema v7: Tabelle `settings` für Einstellungen der App (bestehende Datenbanken behalten ohne
  Eintrag das bisherige Verhalten)
- Neue Endpunkte `GET /api/settings` und `PUT /api/settings` (`initialMonth: 'current' | 'previous'`)

## 1.2.1 (2026-12-02)

### Technik

- deps(dev): bump angular-eslint
- deps(dev): bump prettier
- deps: bump the minor-and-patch group across 4 directories with 12 updates
- deps: bump minimatch, eslint, typescript-eslint and @typescript-eslint/utils

## 1.2.0 (2026-11-28)

### Hinzugefügt

- Dividendenkalender als neuer Reiter „Dividenden“: gezahlte Dividenden je Monat laut
  Ertragsgutschriften (brutto und netto), im laufenden Jahr zusätzlich ausstehende (Ex-Tag
  vorbei, Gutschrift fehlt) und bis Dezember erwartete Dividenden – hochgerechnet aus den
  Ausschüttungen der letzten 12 Monate laut Yahoo Finance, brutto vor Steuern
- Der Online-Kursabruf holt dafür einmal täglich die Dividendenhistorie der gehaltenen Wertpapiere
- Import: „Alle ausblenden“ für nicht erkannte Dateien aus dem Eingangsordner

### Geändert

- Depots mit Startpunkt zeigen in der Übersicht keine Hinweise mehr auf Lücken in der Historie
  (fehlende Käufe, fehlende Kurse, Abweichungen zum Depotauszug)

### Technik

- Schema v5: Tabelle für die Dividendenhistorie je Wertpapier

## 1.1.0 (2026-11-28)

### Hinzugefügt

- Import von „Wertpapierabrechnung zum steuerrelevanten Umtausch“ (z. B. Fondsverschmelzung):
  Abgang zum Kurswert mit Veräußerungsgewinn der Bank, Zugang des neuen Wertpapiers zum selben
  Einstandswert, ohne Investition. Ist das neue Wertpapier nur per WKN genannt, wird es später
  automatisch zugeordnet (z. B. über einen Depotauszug)
- Import von Vorabpauschalen: zählen zu Steuern und Freistellungsauftrag, Summe in der Übersicht
- Eigenes Icon und Logo für den Add-on Store

### Behoben

- Umtausch-Abrechnungen und Vorabpauschalen wurden beim Import als unbekannt abgelehnt

### Technik

- Schema v4: Dokument- und Buchungsart ohne CHECK-Einschränkung (Tabellen werden beim Start einmalig
  umgebaut)

## 1.0.0 (2026-11-28)

### Hinzugefügt

- Import von ING-PDFs: Wertpapierabrechnungen (Kauf, Sparplan, Verkauf), Ertragsabrechnungen und
  Depotauszüge – per Upload oder aus einem Eingangsordner, mit Duplikaterkennung
- Jahresübersicht ab 01.01.: investierter Betrag (brutto/netto), realisierte Gewinne (FIFO),
  ausgezahlte Dividenden, Kursgewinn seit Kauf und seit Jahresbeginn in Euro und Prozent
- Positionsliste, Monatsverlauf, Buchungsliste und manueller Startbestand
- Kurse aus Dokumenten, manuell oder aus einer Home-Assistant-Entität
- Kennzahlen als Home-Assistant-Sensoren (`sensor.ing_depot_*`)
- Hinweise bei Datenlücken (fehlende Käufe, fehlende Kurse, Abweichung zum Depotauszug)
- Mehrere Depots: Zuordnung anhand der Depotnummer, Auswahl je Depot oder alle zusammen,
  eigene Bezeichnungen
- Depotauszug als Startpunkt: Rechnung ab dessen Stichtag mit den Kurswerten als Einstandswert
- Realisierter Gewinn aus dem Veräußerungsgewinn der Verkaufsabrechnung
- Parser an echten Dokumenten des ING Direkt-Depots ausgerichtet (Depotauszug, Sparplan, Verkauf,
  Ertragsgutschrift)
- Online-Kurse von Yahoo Finance: Abruf einmal täglich nach Börsenschluss oder laufend während der
  Handelszeit (Option `price_update`, Abstand über `price_interval`), dazu „Kurse jetzt
  aktualisieren“ in der Übersicht
- Kürzel werden per ISIN gefunden (Xetra bevorzugt); Kurse in Fremdwährung werden mit dem
  Devisenkurs in EUR umgerechnet; je Wertpapier lassen sich ein eigenes Kürzel eintragen und der
  Online-Abruf abschalten
- Fehlende Schlusskurse zum 31.12. werden nachgeholt, damit der „Kursgewinn seit 01.01.“ auch ohne
  Jahresdepotauszug stimmt

### Technik

- Angular 22, Node.js 24/Express (TypeScript), SQLite (`node:sqlite`), pdf.js
- Zugriff ausschließlich über Home Assistant Ingress (IP-Filter auf den Ingress-Proxy)
