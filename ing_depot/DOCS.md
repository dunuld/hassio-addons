# Home Assistant Add-on: ING Depot

Das Add-on liest PDFs aus dem ING-Depot und erstellt daraus eine Jahresübersicht: investierte
Beträge, realisierte Gewinne, ausgezahlte Dividenden und Kursgewinne.

> **Hinweis:** Der PDF-Parser ist an echten Dokumenten des ING Direkt-Depots (Stand 2026) erprobt:
> Depotauszug, Kauf aus Sparplan, Verkauf und Ertragsgutschrift. Dividenden in Fremdwährung und
> Einzelkäufe mit Provision sind nach dem bekannten Aufbau umgesetzt, aber noch nicht an echten
> Dokumenten geprüft. Wird ein Dokument nicht erkannt, melde das bitte als
> [Issue](https://github.com/dunuld/hassio-addons/issues) – ohne persönliche Daten.

## Installation

1. Das Repository `https://github.com/dunuld/hassio-addons` im Add-on Store hinzufügen
   (**Einstellungen → Add-ons → Add-on Store → ⋮ → Repositories**).
2. Im Add-on Store nach **ING Depot** suchen und auf **Installieren** klicken.
3. Das Add-on **starten**. Optional **Watchdog** aktivieren – der Supervisor startet das
   Add-on dann neu, wenn es nicht mehr antwortet.
4. Optional **In Seitenleiste anzeigen** aktivieren.
5. Über **Benutzeroberfläche öffnen** oder das Panel in der Seitenleiste starten.

## Konfiguration

| Option                     | Standard           | Bedeutung                                                                                                                                                                     |
| -------------------------- | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `inbox_folder`             | `/share/ing_depot` | Eingangsordner, aus dem PDFs automatisch importiert werden. Leer lassen, um ihn abzuschalten.                                                                                 |
| `publish_sensors`          | `true`             | Kennzahlen des laufenden Jahres als Sensoren an Home Assistant melden.                                                                                                        |
| `publish_position_sensors` | `false`            | Zusätzlich je gehaltener Position einen Sensor mit dem aktuellen Kurs melden (siehe [Sensoren](#sensoren)).                                                                   |
| `exemption_order`          | `0`                | Freistellungsauftrag in Euro (z. B. `1000`). Bei `0` wird die Nutzung nicht angezeigt.                                                                                        |
| `price_update`             | `daily`            | Online-Kurse von Yahoo Finance: `daily` = einmal täglich nach Börsenschluss (22:30 Uhr), `intraday` = zusätzlich laufend während der Handelszeit, `off` = nur auf Knopfdruck. |
| `price_interval`           | `15`               | Abstand der Abrufe in Minuten bei `intraday` (5–120).                                                                                                                         |

Der Zugriff erfolgt ausschließlich über Home Assistant Ingress; es werden keine Ports nach außen
geöffnet.

## Nutzung

### PDFs importieren

Unterstützt werden diese Dokumente aus der ING-Postbox:

| Dokument                                           | Verwendung                                                                   |
| -------------------------------------------------- | ---------------------------------------------------------------------------- |
| Wertpapierabrechnung Kauf (auch Sparplan)          | Investition, Einstandswert, Kurs                                             |
| Wertpapierabrechnung Verkauf                       | Realisierter Gewinn (laut Bank), Gebühren, Steuern                           |
| Wertpapierabrechnung zum steuerrelevanten Umtausch | Abgang des alten und Zugang des neuen Wertpapiers (z. B. Fondsverschmelzung) |
| Vorabpauschale                                     | Steuern, Nutzung des Freistellungsauftrags                                   |
| Ertragsabrechnung (Dividende, Ausschüttung)        | Dividenden brutto/netto, Steuern                                             |
| Depotauszug / Jahresdepotauszug                    | Kurse zum Stichtag, Kontrolle der Stückzahlen, Startpunkt                    |

Es gibt zwei Wege:

- **Upload**: Auf der Seite **Import** PDFs auswählen oder hineinziehen (mehrere gleichzeitig).
- **Eingangsordner**: PDFs in `/share/ing_depot` legen (z. B. über das Samba-Add-on). Der Ordner
  wird jede Minute geprüft. Importierte Dateien wandern nach `importiert/`, nicht erkannte nach
  `fehler/` und erscheinen auf der Seite **Import** unter „Nicht erkannt“ – dort einzeln oder mit
  „Alle ausblenden“ entfernbar.

Jedes Dokument wird nur einmal importiert – erkannt an der Datei und an der Ordernummer bzw. dem
Inhalt. Löschst du ein Dokument, verschwinden auch seine Buchungen.

### Umtausch und Vorabpauschale

- **Umtausch** (z. B. Fondsverschmelzung): Das alte Wertpapier geht zum Kurswert ab – der
  Veräußerungsgewinn der Bank zählt als realisierter Gewinn –, das neue kommt mit demselben Wert als
  Einstandswert hinzu. Es fließt kein Geld, daher zählt der Umtausch nicht als Investition.
  Nennt die Abrechnung das neue Wertpapier nur mit WKN, erscheint es vorläufig als „WKN …“ und wird
  automatisch zugeordnet, sobald ein Dokument mit dieser WKN importiert wird (z. B. ein
  Depotauszug).
- **Vorabpauschale**: Sie wird bei thesaurierenden Fonds jährlich versteuert, ohne dass etwas
  ausgezahlt wird. Das Add-on zählt sie nicht als Dividende, sondern zu den Steuern und zur Nutzung
  des Freistellungsauftrags; die Übersicht nennt die Summe des Jahres in der Fußzeile.

### Mehrere Depots

Jedes Dokument wird anhand der Depotnummer („Direkt-Depot Nr.“) einem Depot zugeordnet; neue
Depots werden beim Import automatisch angelegt. Auf den Seiten **Übersicht** und **Buchungen**
wählst du ein Depot oder **Alle Depots** – dann werden die Depots einzeln gerechnet und die
Ergebnisse addiert. Auf der Seite **Depots** kannst du jedem Depot eine Bezeichnung geben.

Bei mehreren Depots legst du auf der Seite **Depots** mit **Standarddepot** fest, mit welchem Depot
die Depotauswahl in **Übersicht**, **Buchungen** und **Dividenden** beim Öffnen der App vorbelegt
ist – auch auf einem neuen Gerät, in einem anderen Browser oder in der Home-Assistant-App. Das
Standarddepot gilt bei jedem Aufruf der App; wechselst du danach das Depot, gilt die neue Auswahl
bis zum Neuladen. Ohne Standarddepot (Voreinstellung) öffnet die App wie bisher mit **Alle
Depots** bzw. der zuletzt in diesem Browser gewählten Auswahl. Beim Erfassen eines Startbestands
ist die Depotnummer mit dem gewählten Depot vorbelegt, unter „Alle Depots“ mit dem Standarddepot.
Verschwindet das Standarddepot, weil alle seine Dokumente und Buchungen gelöscht wurden, gibt es
kein Standarddepot mehr.

Schwärzt du Dokumente, ersetze die Depotnummer durch eine erfundene, aber innerhalb eines Depots
gleiche Nummer – sonst landen die Dokumente in „Depot ohne Nummer“.

### Startpunkt und Startbestand

Realisierte Gewinne und Kursgewinne brauchen den Einstandswert. Am genauesten ist es, **alle
Kaufabrechnungen seit Depoteröffnung** zu importieren. Fehlen ältere Abrechnungen, gibt es zwei
Wege:

- **Depotauszug als Startpunkt** (Seite **Depots**): Ab dem Stichtag des gewählten Auszugs wird
  gerechnet. Die Bestände des Auszugs gehen mit ihrem **Kurswert als Einstandswert** ein; ältere
  Buchungen bleiben gespeichert, zählen aber nicht. „Kursgewinn seit Kauf“ bezieht sich dann auf
  den Wert am Startpunkt. Liegt der Startpunkt im gewählten Jahr, gelten alle Jahreswerte ab
  seinem Stichtag (z. B. „Investiert seit 31.03.2026“).
- **Einstandskurs korrigieren** (Übersicht, Positionsliste, **Kurs**): Depotauszüge enthalten
  keine Einstandskurse. Für Wertpapiere aus dem Startpunkt kannst du unter
  „Einstandskurs Startpunkt“ den tatsächlichen Einstandskurs je Stück eintragen, z. B. aus der
  ING-App. Er ersetzt für die Stücke aus dem Startpunkt den Kurswert des Auszugs; „Kursgewinn seit
  Kauf“ stimmt danach mit der App überein. Bei späteren Verkäufen gehen diese Stücke mit dem
  eingetragenen Einstandskurs in die FIFO-Rechnung ein – weist die Verkaufsabrechnung einen
  Veräußerungsgewinn aus, gilt weiterhin der Wert der Bank. „Kursgewinn seit Startpunkt“ rechnet
  unverändert ab dem Kurswert des Auszugs. Ein leeres Feld stellt den Kurswert wieder her. Der
  Einstandskurs gilt je Depot; in der Ansicht aller Depots lässt er sich nur eintragen, wenn das
  Wertpapier im Startpunkt eines einzigen Depots liegt. Hast du nach dem Startpunkt nachgekauft,
  zeigt die App einen Durchschnitt über alle Käufe – trage dann den Einstandskurs der Stücke aus
  dem Startpunkt ein (in der App vor dem Nachkauf bzw. aus der Kaufhistorie).
- **Startbestand** (Seite **Buchungen**): Stückzahl und tatsächlichen Einstandswert einzelner
  Wertpapiere von Hand eintragen.

Die Übersicht weist darauf hin, wenn Käufe fehlen oder der Bestand vom jüngsten Depotauszug
abweicht. Bei Depots mit Startpunkt entfallen diese Hinweise auf Lücken in der Historie; bestehen
bleiben nur Hinweise zum Startpunkt selbst (Position ohne Kurswert) und zu Umtauschzielen, deren
ISIN noch unbekannt ist.

### Kennzahlen

Alle Jahreswerte beziehen sich auf den Zeitraum ab 01.01. des gewählten Jahres (bzw. ab einem
Startpunkt in diesem Jahr).

- **Investiert**: Summe aller Käufe inklusive Gebühren; „netto“ zieht Verkaufserlöse ab.
- **Realisierte Gewinne**: der Veräußerungsgewinn bzw. -verlust, den die ING auf der
  Verkaufsabrechnung ausweist – die Bank kennt die vollständige Kaufhistorie. Fehlt die Angabe,
  rechnet das Add-on selbst: Verkaufserlös nach Gebühren minus Einstandswert der verkauften Stücke,
  zuerst gekaufte Stücke gelten als zuerst verkauft (FIFO). Der Wert ist vor Steuern.
- **Dividenden ausgezahlt**: Gutschriften nach Steuern; zusätzlich der Bruttobetrag.
- **Kursgewinn seit Kauf**: aktueller Wert minus Einstandswert des Bestands. Unter dem
  Einstandswert jeder Position steht seine Herkunft: „aus Abrechnungen“ (Kaufabrechnungen bzw.
  Startbestand), „Kurswert Startpunkt“ (hervorgehoben – noch korrigierbar) oder „manuell“
  (eingetragener Einstandskurs).
- **Kursgewinn seit 01.01.**: aktueller Wert plus Verkaufserlöse, minus Wert am 31.12. des
  Vorjahres und minus Käufe des Jahres. Den Kurs zum 31.12. liefert der Jahresdepotauszug oder der
  Online-Abruf; fehlt beides, wird ersatzweise mit dem Einstandswert gerechnet. Verkäufe von Stücken ohne bekannten Kauf
  zählen hier nicht mit.
- **Interner Zinsfuß**: Rendite, die berücksichtigt, wann wie viel Geld angelegt war (taggenau wie
  `XINTZINSFUSS` in Excel). Es zählen Käufe samt Gebühren, Verkaufserlöse und Dividenden nach
  Steuern, die Steuer auf Vorabpauschalen und der Depotwert zum Stichtag. Steuern auf noch nicht
  realisierte Gewinne sind nicht abgezogen. Groß steht der Wert des **gewählten Jahres**, darunter
  als „Gesamt“ der **seit Beginn** pro Jahr.
  - Zeiträume unter einem Jahr werden nicht auf ein Jahr hochgerechnet.
  - Unter **Alle Depots** werden die Zahlungen aller Depots gemeinsam gerechnet.
  - Mit Startpunkt beginnt die Rechnung an dessen Stichtag mit dem Kurswert des Auszugs; ein
    eingetragener Einstandskurs zählt nicht, da das Kaufdatum fehlt. Ein **Startbestand** zählt
    mit seinem Einstandswert ab dem eingetragenen Datum – trage dort das Kaufdatum ein.
  - Fehlen Käufe oder Kurse, weicht der Bestand vom jüngsten Depotauszug ab oder gibt es keine
    eindeutige Lösung, steht dort „–“ mit dem Grund.
- **Freistellungsauftrag**: rechnerische Nutzung aus Bruttoerträgen plus realisierten Gewinnen –
  eine Näherung, maßgeblich ist die Abrechnung der Bank.

### Verlauf des Depotwerts

Unter dem Monatsverlauf zeigt die Übersicht den Depotwert als Linien-Chart – für das gewählte Jahr
(bis heute bzw. bis zum 31.12.) oder über **Zeitraum → Gesamte Historie** seit der ersten Buchung
bzw. dem Startpunkt. Es gilt die Depotauswahl der Übersicht: ein Depot oder alle zusammen.

- **Depotwert**: Bestand des Tages × letzter bekannter Schlusskurs. Den Bestand rechnet das Add-on
  aus den Buchungen (bzw. dem Startpunkt); als Kurse dienen die täglich abgerufenen Online-Kurse,
  die nachgeladenen Schlusskurse (siehe unten) und alle übrigen Kurse aus Dokumenten, Home
  Assistant oder manueller Eingabe. Ohne bekannten Kurs zählt – wie in der Übersicht – der
  Einstandswert.
- **Investiertes Kapital** (gestrichelt, abschaltbar): Einstandswert des Bestands an diesem Tag
  (FIFO, inklusive Kaufgebühren). Der Abstand der beiden Linien ist der Kursgewinn seit Kauf.
- Das Chart zeigt Werte je Börsentag; Zeiträume über 400 Tage werden auf einen Wert je Woche
  ausgedünnt. Beim Überfahren mit der Maus stehen Datum und Werte des Tages über dem Chart.

Der Verlauf wird bei jedem Aufruf aus Buchungen und gespeicherten Kursen berechnet – nachträglich
importierte Abrechnungen oder ein geänderter Startpunkt sind also sofort berücksichtigt.

**Zurückliegende Zeiträume:** Der Online-Kursabruf lädt für alle gehaltenen und früher gehaltenen
Wertpapiere die Tagesschlusskurse bei Yahoo Finance nach – beim ersten Abruf für den gesamten
Zeitraum im Bestand, danach nur noch fehlende Tage, höchstens einmal täglich je Wertpapier. Bis
dahin (oder ohne Online-Abruf) verbindet das Chart nur die vorhandenen Kurse, etwa aus Abrechnungen
und Depotauszügen.

### Kurse

Der aktuelle Kurs einer Position stammt aus der jeweils jüngsten Quelle:

1. **Dokumente**: Kurs der letzten Abrechnung bzw. des letzten Depotauszugs.
2. **Online (Yahoo Finance)**: siehe unten.
3. **Home-Assistant-Entität**: In der Positionsliste auf **Kurs** klicken und eine Entität
   hinterlegen (z. B. `sensor.msci_world`), deren Zustand der Kurs in Euro ist. Das Add-on liest sie
   alle 15 Minuten.
4. **Manuell**: In der Positionsliste auf **Kurs** klicken und den aktuellen Kurs eintragen.

Liegen für einen Tag mehrere Kurse vor, gilt die Reihenfolge der Liste – ein manueller Kurs
schlägt alle anderen desselben Tages.

In der Positionsliste stehen unter dem Kurs sein Datum und seine Quelle. Hinweise:

- **Hervorgehobenes Kursdatum:** Der Kurs ist älter als 3 Börsentage (bezogen auf heute bzw. den
  31.12. bei vergangenen Jahren; Wochenenden und Xetra-Feiertage zählen nicht mit) und vermutlich
  veraltet – etwa weil kein Yahoo-Kürzel gefunden wurde und der Kurs noch aus dem letzten Dokument
  stammt. Der Tooltip nennt die vermutliche Ursache. Abhilfe: unter **Kurs** ein Kürzel oder den
  aktuellen Kurs eintragen.
- **Kürzel prüfen:** Am Stichtag des letzten Depotauszugs, zu dem auch ein Online-Kurs vorliegt,
  weicht der Online-Kurs um mehr als 5 % vom Kurs des Auszugs ab. Das Kürzel gehört dann
  vermutlich zu einem anderen Wertpapier oder einer anderen Anteilsklasse. Nach dem Eintragen eines
  anderen Kürzels verwirft das Add-on die Online-Kurse des alten; der Hinweis verschwindet, sobald
  ein Depotauszug mit dem neuen Kürzel unauffällig ist.

### Dividendenkalender

Der Reiter **Dividenden** zeigt für ein Jahr alle Dividenden je Monat, mit Depot- und Jahresauswahl:

- **Gezahlt**: aus den importierten Ertragsgutschriften, brutto und netto. Ausschüttungen ohne
  importierte Gutschrift fehlen hier.
- **Ausstehend** (nur laufendes Jahr): Der Ex-Tag lag in den letzten 60 Tagen, die Gutschrift ist
  aber noch nicht importiert.
- **Erwartet** (nur laufendes Jahr, bis Dezember): eine Hochrechnung. Jede Ausschüttung der
  letzten 12 Monate laut Yahoo Finance wird ein Jahr später mit dem aktuellen Bestand erwartet –
  brutto vor Steuern, Fremdwährungen zum aktuellen Devisenkurs. Angekündigte Erhöhungen oder
  Kürzungen sind darin nicht enthalten.

Ausstehende und erwartete Dividenden stehen am **voraussichtlichen Zahltag**. Yahoo Finance kennt
nur den Ex-Tag; den Abstand bis zur Zahlung lernt das Add-on je Wertpapier aus deinen eigenen
Ertragsgutschriften (Ex-Tag und Zahltag stehen darin, maßgeblich ist der Median der letzten vier).
Bei US-Aktien liegen oft drei bis vier Wochen dazwischen – die Dividende landet so im richtigen
Monat. Ohne eigene Gutschrift zu einem Wertpapier bleibt es beim Ex-Tag, gekennzeichnet mit
„Ex-Tag“. Der Tooltip am Datum nennt Ex-Tag und (voraussichtlichen) Zahltag. Bei Gutschriften, die
vor Version 1.4.0 importiert wurden, liest das Add-on den Ex-Tag beim Start einmalig aus der
gespeicherten PDF nach.

Die Dividendenhistorie holt der Online-Kursabruf (siehe unten) höchstens einmal am Tag je
Wertpapier, auch über „Kurse jetzt aktualisieren“. Für Wertpapiere ohne Yahoo-Kürzel oder mit
abgeschaltetem Online-Abruf gibt es keine erwarteten Dividenden.

### Online-Kurse

Das Add-on ruft die Kurse aller gehaltenen Wertpapiere bei **Yahoo Finance** ab – je nach
Einstellung `price_update` einmal täglich nach Börsenschluss oder laufend während der Handelszeit
(Börsentage 08:00–22:30 Uhr). Über **Kurse jetzt aktualisieren** in der Übersicht lässt sich der
Abruf jederzeit anstoßen, auch mit `price_update: off`. Die Statuszeile zeigt den letzten Abruf und
eventuelle Probleme.

- **Kürzel:** Das Yahoo-Kürzel wird beim ersten Abruf über die ISIN gesucht; liquide Börsenplätze
  in Euro werden bevorzugt: Xetra, dann die Heimatbörsen der Euro-Länder (Paris, Amsterdam,
  Mailand …), dann Frankfurt und die Regionalbörsen. Findet Yahoo nur eine Notierung in einer
  anderen Währung (z. B. bei irischen ETFs oder US-Aktien), wird der Kurs mit dem aktuellen
  Devisenkurs in EUR umgerechnet und auf Cent gerundet. Er kann dadurch leicht vom Xetra-Kurs
  abweichen. Die **Börse Stuttgart** (`.SG`) kommt erst nach allen anderen Handelsplätzen infrage:
  Yahoo liefert dort oft keine Schlusskurse vergangener Tage und teils veraltete Kurse. Ein
  automatisch ermitteltes Stuttgarter Kürzel sucht das Add-on nach jedem Start einmal neu.
- **Eigenes Kürzel:** Unter **Kurs** in der Positionsliste kannst du ein Kürzel fest eintragen, z. B.
  `VGWL.DE` für den Vanguard FTSE All-World an Xetra. Das Kürzel findest du auf
  [finance.yahoo.com](https://finance.yahoo.com) über die Suche nach dem Wertpapier.
- **Abschalten:** Dort lässt sich der Online-Abruf je Wertpapier auch abschalten.
- **Schlusskurse für den Verlauf:** Für das Chart „Verlauf des Depotwerts“ holt das Add-on die
  Tagesschlusskurse aller gehaltenen und früher gehaltenen Wertpapiere nach (siehe oben).
  Fremdwährungen rechnet es mit dem Devisenkurs des jeweiligen Tages um. Diese Kurse dienen nur dem
  Verlauf; Bewertung und Kennzahlen der Übersicht ändern sich dadurch nicht.
- **Kurs zum 31.12.:** Fehlt für ein zum Jahresende gehaltenes Wertpapier ein Kurs aus den letzten
  Tagen des Jahres (etwa weil der Jahresdepotauszug fehlt), holt das Add-on den Schlusskurs nach.
  Damit stimmt der „Kursgewinn seit 01.01.“ auch ohne Auszug.

Yahoo Finance ist eine inoffizielle, frei zugängliche Schnittstelle ohne Zugangsschlüssel. Sie kann
sich ohne Ankündigung ändern oder Anfragen zeitweise ablehnen; dann behält das Add-on die zuletzt
bekannten Kurse. Übertragen werden dabei nur ISINs bzw. Kürzel, keine Depotdaten.

### Sensoren

Mit `publish_sensors: true` stellt das Add-on diese Sensoren bereit (Werte des laufenden Jahres):

| Entität                                      | Inhalt                              |
| -------------------------------------------- | ----------------------------------- |
| `sensor.ing_depot_wert`                      | Depotwert                           |
| `sensor.ing_depot_investiert_jahr`           | Investiert (Käufe inkl. Gebühren)   |
| `sensor.ing_depot_investiert_netto_jahr`     | Investiert abzüglich Verkaufserlöse |
| `sensor.ing_depot_realisierte_gewinne_jahr`  | Realisierte Gewinne                 |
| `sensor.ing_depot_dividenden_jahr`           | Ausgezahlte Dividenden (netto)      |
| `sensor.ing_depot_kursgewinn`                | Kursgewinn seit Kauf in €           |
| `sensor.ing_depot_kursgewinn_prozent`        | Kursgewinn seit Kauf in %           |
| `sensor.ing_depot_kursgewinn_jahr`           | Kursgewinn seit Jahresbeginn in €   |
| `sensor.ing_depot_kursgewinn_jahr_prozent`   | Kursgewinn seit Jahresbeginn in %   |
| `sensor.ing_depot_kursgewinn_7_tage`         | Kursgewinn der letzten 7 Tage in €  |
| `sensor.ing_depot_kursgewinn_7_tage_prozent` | Kursgewinn der letzten 7 Tage in %  |
| `sensor.ing_depot_interner_zinsfuss`         | Interner Zinsfuß seit Beginn in %   |
| `sensor.ing_depot_interner_zinsfuss_jahr`    | Interner Zinsfuß im Jahr in %       |

Bei beiden Zinsfuß-Sensoren nennt das Attribut `seit` den Beginn; `pro_jahr` ist `false`, solange der
Zeitraum unter einem Jahr liegt und der Wert daher nicht hochgerechnet ist. Lässt sich ein
Prozentwert nicht berechnen, wird sein Sensor nicht aktualisiert (Ausnahme: 7-Tage-Sensoren).

Die beiden 7-Tage-Sensoren vergleichen den letzten bekannten Kurs mit dem Schlusskurs von vor sieben
Kalendertagen, über alle Depots zusammen. Käufe und Verkäufe in dieser Zeit sind herausgerechnet,
eine Einzahlung zählt also nicht als Gewinn; Dividenden sind wie beim Kursgewinn seit Jahresbeginn
nicht enthalten. Die Prozentangabe bezieht sich auf den Anfangswert plus Käufe. Der €-Sensor enthält
sie zusätzlich als Attribut `prozent`, sodass eine Karte mit einer Entität auskommt. `seit` nennt den
Bezugstag, `ohne_kurs` die Wertpapiere, die mangels Kurs von diesem Tag nicht mitgerechnet sind.
Lässt sich gar kein Wert berechnen, ist der Zustand `unknown`.

#### Sensoren je Position

Mit `publish_position_sensors: true` meldet das Add-on zusätzlich je gehaltener Position einen
Sensor `sensor.ing_depot_kurs_<isin>` (ISIN in Kleinbuchstaben, z. B.
`sensor.ing_depot_kurs_ie00b4l5y983`). Die Option funktioniert unabhängig von `publish_sensors`.

- **Zustand:** letzter bekannter Kurs in Euro (`unknown`, solange kein Kurs bekannt ist)
- **Attribute:** `isin`, `name`, `stueck`, `wert`, `einstand`, `gewinn` (€), `gewinn_prozent`,
  `kursdatum`, `depots` (Depots, in denen die Position liegt) und `stand`

Liegt dieselbe ISIN in mehreren Depots, gibt es dafür **einen** Sensor über alle Depots zusammen –
der Kurs ist ja derselbe; Stück, Wert, Einstand und Gewinn sind die Summen. Sensoren von
Positionen, die nicht mehr im Bestand sind (verkauft, umgetauscht, Abrechnung gelöscht), setzt
das Add-on auf `unavailable`; das gilt auch für Sensoren aus der Zeit vor einem Neustart des
Add-ons. Damit eignen sich die Sensoren z. B. für Kurs-Alarme in Automationen.

Die Sensoren werden nach jedem Import und alle 15 Minuten aktualisiert. Nach einem Neustart von
Home Assistant erscheinen sie erst mit der nächsten Aktualisierung wieder.

### Zeitraum beim Öffnen

Auf der Seite **Einstellungen** legst du fest, mit welchem Zeitraum **Übersicht** und
**Dividenden** öffnen. Die Einstellung wird in der Datenbank gespeichert und gilt für alle Geräte.

| Wert                           | Wirkung                                                                                     |
| ------------------------------ | ------------------------------------------------------------------------------------------- |
| **Aktueller Monat** (Standard) | Beide Seiten öffnen mit dem laufenden Jahr (bisheriges Verhalten).                          |
| **Letzter Monat**              | Beide Seiten öffnen mit dem Jahr des abgeschlossenen Vormonats – im Januar mit dem Vorjahr. |

Abrechnungen und Depotauszüge eines Monats liegen oft erst nach Monatsende vor; mit „Letzter
Monat“ zeigt die App im Januar also noch das vollständige Vorjahr statt eines fast leeren Jahres.
Das Jahr lässt sich wie gewohnt über die Jahresauswahl wechseln. Im Monatsverlauf der Übersicht
ist der Bezugsmonat unterstrichen. Für ein vergangenes Jahr bewertet die Übersicht – wie bei jeder
Auswahl eines Vorjahres – zum 31.12.; das laufende Jahr zeigt den Stand von heute. Die Seite
**Buchungen** zeigt unabhängig davon alle Jahre, die Sensoren melden immer die Werte des laufenden
Jahres.

### Darstellung

Über den Theme-Umschalter in der Navigation wählst du zwischen Hell, Dunkel und System. Im Modus
„System“ übernimmt das Panel Farben, Schrift und Hell/Dunkel des aktiven Home-Assistant-Themes.

## Grenzen

- Aktiensplits, Spin-offs, Ein- und Auslieferungen werden nicht ausgewertet. Fondsverschmelzungen
  werden nur erkannt, wenn die ING sie als „Wertpapierabrechnung zum steuerrelevanten Umtausch“
  abrechnet.
- Beträge werden in Euro geführt; Fremdwährungsdividenden mit dem umgerechneten Betrag der
  Abrechnung.
- Die Übersicht ersetzt keine Steuerbescheinigung.

## Datenspeicherung

Datenbank (`depot.db`) und Original-PDFs (`documents/`) liegen im persistenten Add-on-Verzeichnis
`/data`, das bei Updates erhalten bleibt und in Home-Assistant-Backups des Add-ons enthalten ist.
Depotdaten werden nicht an Dritte übertragen; der Online-Kursabruf fragt bei Yahoo Finance nur
ISINs bzw. Kürzel der gehaltenen und früher gehaltenen Wertpapiere ab.

## Support

- [GitHub Issues](https://github.com/dunuld/hassio-addons/issues) – Fehler melden oder
  Verbesserungen vorschlagen
- [GitHub Discussions](https://github.com/dunuld/hassio-addons/discussions) – Fragen stellen und
  Ideen teilen

## Lizenz

MIT – siehe [LICENSE](https://github.com/dunuld/hassio-addons/blob/main/LICENSE).
