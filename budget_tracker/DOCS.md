# Home Assistant Add-on: Haushaltsbuch

Das Haushaltsbuch verwaltet dein Haushaltsbudget auf Basis von ING-Kontoauszügen. Monatlich wird
ein Kontoauszug (PDF) hochgeladen, alle Transaktionen werden automatisch kategorisiert und als
Diagramme dargestellt.

## Installation

Die Installation dieses Add-ons ist einfach und unterscheidet sich nicht von anderen
Home Assistant Add-ons:

1. Das Repository `https://github.com/dunuld/hassio-addons` im Add-on Store hinzufügen
   (**Einstellungen → Add-ons → Add-on Store → ⋮ → Repositories**).
2. Im Add-on Store nach **Haushaltsbuch** suchen und auf **Installieren** klicken.
3. Das Add-on **starten**. Optional **Watchdog** aktivieren – der Supervisor startet das
   Add-on dann neu, wenn es nicht mehr antwortet.
4. Optional **In Seitenleiste anzeigen** aktivieren – das Haushaltsbuch erscheint dann als Panel
   mit dem Icon `mdi:cash-multiple` in der Seitenleiste.
5. Über **Benutzeroberfläche öffnen** oder das Panel in der Seitenleiste starten.

## Konfiguration

Im Tab **Konfiguration**:

| Option            | Standard | Beschreibung                                                                                   |
| ----------------- | -------- | ---------------------------------------------------------------------------------------------- |
| `publish_sensors` | `true`   | Ausgaben, Einnahmen, Saldo und Kontostände als [Sensoren](#sensoren) an Home Assistant melden. |

Der Zugriff erfolgt ausschließlich über Home Assistant Ingress; es werden keine Ports nach außen
geöffnet.

## Nutzung

### Kontoauszug hochladen

1. Im Menü auf **Upload** klicken.
2. Den ING-Kontoauszug als PDF auswählen und hochladen.
3. Nach dem Import siehst du Zeitraum, Anzahl der Buchungen, Saldo-Prüfung und die Anzahl der
   automatisch kategorisierten Buchungen.

Wurde ein Auszug bereits importiert, wird dies erkannt und du kannst ihn ersetzen.

### Mehrere Konten

Du kannst Auszüge mehrerer ING-Konten importieren, z. B. Girokonto und Gemeinschaftskonto. Beim
ersten Import eines Auszugs wird das Konto anhand der IBAN automatisch angelegt, zunächst mit dem
Namen `ING ••<letzte 4 Ziffern>`. Unter **Einstellungen → Konten** kannst du Name und Farbe ändern.

Sobald es mehr als ein Konto gibt, erscheint in Übersicht, Transaktionen, Verlauf und Jahr eine
**Kontoauswahl**. Dort wählst du „Alle Konten“ oder ein einzelnes Konto. Die Auswahl gilt für alle
Seiten und bleibt im Browser gespeichert. Unter „Alle Konten“ zeigt die Transaktionsliste
zusätzlich, zu welchem Konto eine Buchung gehört.

Unter **Einstellungen → Konten → Standardkonto** legst du fest, mit welchem Konto die Kontoauswahl
beim Öffnen der App vorbelegt ist – auch auf einem neuen Gerät, in einem anderen Browser oder in
der Home-Assistant-App. Das Standardkonto gilt bei jedem Aufruf der App; wechselst du danach das
Konto, gilt die neue Auswahl bis zum Neuladen. Mit „Kein Standard“ (Voreinstellung) öffnet die App
wie bisher mit „Alle Konten“ bzw. der zuletzt in diesem Browser gewählten Auswahl. Auch ein Konto,
das nicht in „Alle Konten“ einfließt, kann Standardkonto sein. Wird das Standardkonto gelöscht,
gilt wieder „Kein Standard“.

#### Umbuchungen zwischen eigenen Konten

Überweisungen zwischen deinen Konten sind weder Einnahme noch Ausgabe. Das Haushaltsbuch erkennt
sie automatisch und ordnet beide Seiten der Kategorie **Umbuchungen** zu (die erste Kategorie vom
Typ „Umbuchung“). Diese Buchungen zählen dann nicht mehr zu Einnahmen und Ausgaben:

- **Gegenbuchung**: Eine Abbuchung auf einem Konto und eine Gutschrift über genau denselben Betrag
  auf einem anderen deiner Konten, höchstens 3 Tage auseinander. Dafür müssen die Auszüge beider
  Konten importiert sein.
- **IBAN**: Steht die IBAN eines anderen deiner Konten im Empfänger oder Verwendungszweck, gilt
  die Buchung auch ohne importierten Gegenauszug als Umbuchung.

Automatisch erkannte Umbuchungen sind in der Transaktionsliste mit ⇄ markiert. Ist eine Buchung
fälschlich erkannt, ordne sie einfach manuell einer anderen Kategorie zu – manuelle Zuordnungen
werden nie überschrieben. Die Erkennung läuft beim Import, beim Löschen von Auszügen oder Konten
und bei **Regeln neu anwenden**.

#### Sparen & Anlegen

Lastschriften für Sparpläne und Überweisungen aufs Depot-Verrechnungskonto sind kein Konsum,
sondern Vermögensaufbau. Dafür gibt es den Kategorie-Typ **Sparen** mit der Standardkategorie
**Sparen & Anlegen**. Buchungen dieses Typs zählen nicht zu den Ausgaben, verschwinden aber auch
nicht wie Umbuchungen aus der Auswertung: Übersicht, Verlauf und Jahr zeigen sie getrennt, dazu
die **Sparquote** (gespart ÷ Einnahmen in Prozent).

Die Standardregeln ordnen Abbuchungen mit `SPARPLAN`, `WERTPAPIER`, `VERRECHNUNGSKONTO` oder dem
Wort `DEPOT` in Empfänger oder Verwendungszweck zu (Priorität 25, „Nur Ausgang“). Gutschriften aus
dem Depot, z. B. Erträge oder Verkäufe, bleiben davon unberührt; soll eine Entnahme das Sparen
mindern, lege dafür eine eigene Regel mit „Nur Eingang“ an. Weitere Sparkategorien, z. B.
„Bausparen“, legst du unter **Einstellungen → Kategorien** mit dem Typ „Sparen“ an.

Bei einem Update von einer Version vor 1.8.0 wird „Sparen & Anlegen“ samt Regeln einmalig
ergänzt; vorhandene Kategorien und Regeln bleiben unverändert. Gibt es schon eine Kategorie mit
diesem Namen, wird nichts angelegt. Bereits importierte Buchungen ordnet **Einstellungen → Regeln →
Regeln neu anwenden** zu – Buchungen, die du bisher manuell z. B. „Umbuchungen“ zugeordnet hast,
ordnest du von Hand um. Löschst du die Kategorie, bleibt sie gelöscht.

### Monatsübersicht

- Die Startseite zeigt Einnahmen, Ausgaben, **Sparen** samt Sparquote und den **frei verfügbaren
  Rest** (Einnahmen − Ausgaben − Sparen) des gewählten Monats.
- Unter **Kontostände zum Monatsende** steht für jedes Konto der neue Saldo seines Auszugs aus
  diesem Monat, bei mehreren Konten auch die Gesamtsumme. Fehlt der Auszug eines Kontos für den
  Monat, wird der letzte frühere Saldo mit dem Hinweis „Stand <Monat>“ angezeigt. Es zählen die
  Konten der aktuellen Kontoauswahl.
- **Budgets**: Hat mindestens eine Ausgabenkategorie ein [Monatsbudget](#budgets-je-kategorie),
  zeigt ein Fortschrittsbalken je Kategorie, wie viel davon im Monat ausgegeben ist – grün unter
  80 %, orange ab 80 %, rot über 100 % – samt Restbetrag bzw. Überschreitung. Darüber steht die
  Summe **Budget gesamt vs. ausgegeben** über alle Kategorien mit Budget.
- Ein Donut-Diagramm visualisiert die Ausgaben nach Kategorie; darunter stehen die Kategorien
  vom Typ „Sparen“ mit Buchungen in diesem Monat.
- Ein Klick auf eine Kategorie öffnet die gefilterte Transaktionsliste.
- Mit den Pfeilen navigierst du zwischen den Monaten.
- Beim Öffnen zeigt die Übersicht den aktuellen oder den letzten Monat – je nach
  [Monat beim Öffnen](#einstellungen).

### Transaktionen

- Alle Buchungen sind filterbar nach Monat, Kategorie und Freitext.
- Beim Öffnen ist wie in der Übersicht der aktuelle oder der letzte Monat gewählt
  (**Monat beim Öffnen**).
- Die Kategorie einer Buchung kann direkt geändert werden.
- **+ Regel** neben der Kategorie legt aus der Buchung eine Regel an, damit künftige Buchungen
  automatisch zugeordnet werden (siehe [Regeln](#regeln)). Als Muster schlägt der Dialog den
  Empfänger oder den Verwendungszweck vor – beim Verwendungszweck die ersten Wörter bis zum ersten
  Wort mit Ziffern, weil sich Datum, Rechnungs- oder Referenznummer meist von Buchung zu Buchung
  ändern. Muster, Feld, Bedingungen und Priorität lassen sich anpassen, die Vorschau zeigt sofort
  die Treffer. Beim Anlegen wird die Buchung der gewählten Kategorie zugeordnet; ist **Danach
  Regeln auf alle Buchungen anwenden** angehakt (Standard), werden auch die übrigen passenden
  Buchungen neu zugeordnet.
- **CSV-Export** lädt genau die angezeigte, gefilterte Liste (Konto, Monat, Kategorie, Suche) als
  CSV-Datei herunter (siehe [CSV-Export](#csv-export)).

### Verlauf

- Mehrere Monate lassen sich in einem gestapelten Balkendiagramm vergleichen. Neben den Ausgaben
  steht je Monat ein eigener Balken für **Sparen**; die Tabelle führt die Sparkategorien unter
  „Sparen & Anlegen“ getrennt auf.
- Der Zeitraum wird über die Monatsauswahl festgelegt (maximal 120 Monate).
- **Kategorie im Diagramm** zeigt nur die Balken einer Kategorie. Hat sie ein
  [Monatsbudget](#budgets-je-kategorie), erscheint es als gestrichelte **Budgetlinie** – so ist
  sofort sichtbar, in welchen Monaten das Budget überschritten wurde. „Alle Kategorien“ zeigt
  wieder alle Balken; die Tabelle bleibt unverändert.
- Voreingestellt sind die letzten 6 Monate bis zum aktuellen bzw. – bei **Monat beim Öffnen**
  „Letzter Monat“ – bis zum letzten Monat.

### Jahresübersicht

Die Seite **Jahr** fasst ein Kalenderjahr zusammen, z. B. für die Jahresplanung oder die
Steuererklärung. Mit den Pfeilen wechselst du das Jahr; beim Öffnen ist das Jahr des Startmonats
gewählt (**Monat beim Öffnen**).

- **Einnahmen, Ausgaben, Sparen (mit Sparquote) und frei verfügbar** des Jahres, jeweils mit dem
  Wert des Vorjahres und der Veränderung.
- **Monate**: Einnahmen, Ausgaben, Sparen, frei verfügbarer Rest und Sparquote je Monat als
  Tabelle mit Jahressumme und Vorjahr.
- **Kategorien**: getrennt nach Einnahmen, Ausgaben und Sparen je Kategorie die Jahressumme, der
  **Monatsdurchschnitt**, die Summe im Vorjahr und die Veränderung (grün = besser, also mehr
  Einnahmen, weniger Ausgaben oder mehr gespart). Der Durchschnitt teilt durch die Zahl der Monate mit
  Buchungen – im laufenden Jahr oder im ersten Jahr mit Auszügen also nicht durch 12. Kategorien
  ohne Buchungen in beiden Jahren werden ausgeblendet.

Gezählt wird genau wie in der Monatsübersicht: Umbuchungen zwischen eigenen Konten zählen nicht,
Erstattungen mindern die Ausgaben ihrer Kategorie, und es gilt die Kontoauswahl.

### CSV-Export

CSV-Dateien lassen sich in Excel, LibreOffice oder Numbers öffnen und weiter auswerten:

- **Transaktionen → CSV-Export**: die aktuell gefilterte Liste mit Buchungsdatum, Valuta, Konto,
  IBAN, Art, Empfänger, Verwendungszweck, Betrag, Kategorie und Kategorietyp. Für die
  Steuererklärung z. B. Kategorie „Versicherungen“ wählen und Monat für Monat exportieren – oder
  in der Jahresübersicht alle Buchungen des Jahres auf einmal.
- **Jahr → Jahresübersicht als CSV**: die Monatstabelle mit Einnahmen, Ausgaben, Sparen, Saldo
  (frei verfügbar) und Sparquote in Prozent (mit Summe, Vorjahr und Veränderung) und
  darunter je Kategorie die zwölf Monatswerte, Summe, Monatsdurchschnitt, Vorjahr und Veränderung.
- **Jahr → Buchungen <Jahr> als CSV**: alle Buchungen des Jahres im gewählten Konto, Spalten wie
  oben.

Die Dateien sind für ein deutsches Excel eingerichtet: Semikolon als Trennzeichen, Dezimalkomma
ohne Tausenderpunkt (`-1234,56`), Datum als `TT.MM.JJJJ` und UTF-8 mit BOM, damit Umlaute richtig
angezeigt werden. Ausgaben sind negativ. Texte, die mit `=`, `+`, `-` oder `@` beginnen, erhalten
ein vorangestelltes `'`, damit Excel sie nicht als Formel ausführt.

### Einstellungen

- **Kategorien**: Neue Kategorien anlegen (Name, Farbe, Typ: Ausgabe, Einnahme, Sparen oder
  Umbuchung) oder bestehende löschen. Buchungen
  ohne passende Regel landen in einer der beiden Standardkategorien: Abbuchungen in „Sonstiges“,
  Gutschriften in „Sonstige Einnahmen“. Beide sind mit „Standard“ markiert und können nicht
  gelöscht werden; Buchungen einer gelöschten Kategorie fallen ebenso je nach Vorzeichen auf eine
  der beiden zurück. Erstattungen, die per Regel einer Ausgabenkategorie zugeordnet sind, mindern
  deren Ausgaben. Ausgabenkategorien haben zusätzlich ein optionales
  [Monatsbudget](#budgets-je-kategorie).
- **Regeln**: Kategorisierungsregeln anlegen, bearbeiten und löschen (Feld, Match-Typ, Muster,
  Bedingungen, Priorität) – siehe [Regeln](#regeln). **Regeln neu anwenden** aktualisiert alle
  nicht manuell zugeordneten Buchungen.
- **Konten**: Name und Farbe ändern, Saldo des jüngsten Auszugs sehen und festlegen, ob ein Konto
  in „Alle Konten“ einfließt. Ein ausgeblendetes Konto, z. B. ein Tagesgeldkonto, ist nur zu sehen,
  wenn es ausdrücklich ausgewählt ist. Bei mehreren Konten legst du hier auch das
  [Standardkonto](#mehrere-konten) fest (gilt für alle Geräte). Beim Löschen eines Kontos werden auch alle seine Auszüge und
  Buchungen gelöscht.
- **Auszüge**: Importierte Kontoauszüge mit Konto auflisten und löschen.
- **Datensicherung**: Eigene Einstellungen und manuelle Zuordnungen exportieren und importieren
  (siehe unten).
- **Allgemein → Monat beim Öffnen**: „Aktueller Monat“ (Standard) oder „Letzter Monat“. Da die
  Kontoauszüge erst nach Monatsende kommen, ist der aktuelle Monat in den ersten Wochen leer oder
  unvollständig; mit „Letzter Monat“ öffnen Übersicht und Transaktionen mit dem letzten
  abgeschlossenen Monat (im Januar also mit dem Dezember des Vorjahres), und der voreingestellte
  Zeitraum im Verlauf endet dort. Die Pfeile zum Blättern funktionieren unverändert. Die
  Einstellung wird in der Datenbank gespeichert und gilt für alle Geräte und Browser.

### Budgets je Kategorie

Unter **Einstellungen → Kategorien** kann jede Ausgabenkategorie ein optionales **Monatsbudget**
in Euro erhalten, z. B. „Lebensmittel & Einkäufe“ 600 € oder „Freizeit“ 150 €. Eingaben wie
`600`, `149,90` oder `1.200` werden beim Verlassen des Feldes gespeichert; ein leeres Feld (oder 0)
entfernt das Budget. Einnahmen-, Spar- und Umbuchungskategorien haben kein Budget; wechselt eine
Kategorie den Typ, entfällt ihr Budget.

- Das Budget gilt für jeden Monat gleich (keine Historie): Eine Änderung wirkt auch auf die
  Anzeige vergangener Monate in Übersicht und Verlauf.
- Ausgegeben = Ausgaben der Kategorie im Monat abzüglich Erstattungen; es zählen die Konten der
  aktuellen Kontoauswahl.
- Die [Übersicht](#monatsübersicht) zeigt die Fortschrittsbalken, der [Verlauf](#verlauf) die
  Budgetlinie.

### Regeln

Regeln ordnen Buchungen beim Import (und bei **Regeln neu anwenden**) automatisch einer Kategorie
zu. Eine Regel besteht aus:

- **Feld**: Empfänger, Verwendungszweck oder beides.
- **Vergleich und Muster**: „Enthält“ (Text kommt vor) oder „Regex“ (regulärer Ausdruck), immer
  ohne Beachtung der Groß-/Kleinschreibung.
- **Bedingungen** (optional):
  - **Richtung**: „Eingang und Ausgang“ (Standard), „Nur Eingang (Gutschrift)“ oder „Nur Ausgang
    (Abbuchung)“.
  - **Betrag von/bis**: Bereich in Euro, **ohne Vorzeichen** und einschließlich der Grenzen; ein
    leeres Feld bedeutet keine Grenze. Ob Gutschrift oder Abbuchung, legt allein die Richtung
    fest – „bis 10,00 €“ mit „Nur Ausgang“ trifft also Abbuchungen bis 10 €.
- **Priorität**: Kleinere Zahl wird zuerst geprüft; die erste passende Regel gewinnt.

Beispiel: Dein Arbeitgeber überweist das Gehalt und zieht die Kantine ein. Eine Regel
„ARBEITGEBER“ mit „Nur Eingang“ → Einnahmen und eine zweite mit „Nur Ausgang“ → Lebensmittel
trennen beides. Ebenso lassen sich Kleinbeträge beim selben Händler (z. B. „bis 5,00 €“) einer
eigenen Kategorie zuordnen.

**Vorschau**: Beim Anlegen und Bearbeiten wendet **Vorschau** die Regel probeweise auf alle
importierten Buchungen an, ohne etwas zu speichern: „Trifft 23 Buchungen, davon 5 mit anderer
Kategorie“ und darunter die Treffer (neueste zuerst, höchstens 100). Die Vorschau nennt außerdem,
wie viele Treffer manuell zugeordnet oder als Umbuchung erkannt sind – diese ändern Regeln nie –
und welche Treffer eine Regel mit höherer Priorität abfängt.

**Regeln, die nie greifen**: Beim Öffnen des Tabs **Regeln** wertet das Haushaltsbuch alle Regeln
gegen die vorhandenen Buchungen aus. Die Spalte **Buchungen** zeigt, bei wie vielen Buchungen eine
Regel tatsächlich greift. Markiert werden:

- **Greift nie**: Eine vorher geprüfte Regel trifft immer, wenn diese Regel trifft – z. B. steht
  „REWE MARKT“ hinter „REWE“ (beide „Enthält“, gleiches oder umfassenderes Feld, mindestens so
  weite Bedingungen). Regex-Regeln werden dabei nicht verglichen.
- **Greift nicht**: Die Regel passt zwar auf vorhandene Buchungen, die werden aber alle schon von
  Regeln mit höherer Priorität zugeordnet.

Der Tooltip nennt die verdeckende Regel. Abhilfe: der Regel eine kleinere Priorität geben, die
andere Regel einschränken (z. B. per Richtung) oder die überflüssige Regel löschen.

### Datensicherung

Unter **Einstellungen → Datensicherung** lädst du mit **Datensicherung herunterladen** eine
JSON-Datei mit allem herunter, was sich nicht aus den Kontoauszügen ergibt:

- Kategorien (Name, Farbe, Typ, Sortierung, Monatsbudget) und Regeln (inklusive Richtung und
  Betragsbereich; Sicherungen aus älteren Versionen ohne diese Angaben lassen sich weiter
  importieren – ohne Budget-Angabe bleibt ein vorhandenes Budget unverändert)
- Konten (Name, Farbe, Sortierung, „In Alle Konten“), zugeordnet über die IBAN
- alle manuellen Zuordnungen von Buchungen zu Kategorien

Die Kontoauszüge selbst und die Einstellungen unter **Allgemein** sind nicht enthalten. Manuelle Zuordnungen werden nicht über interne IDs
gespeichert, sondern über einen stabilen Schlüssel aus IBAN, Buchungsdatum, Betrag, Empfänger und
einem Hash des Verwendungszwecks (gleiche Buchungen am selben Tag werden durchnummeriert). Dadurch
passen sie auch nach dem Löschen der Datenbank und einem Neuimport der Auszüge wieder.

Beim Import wählst du den Modus:

- **Zusammenführen**: Fehlende Kategorien und Regeln werden ergänzt; gleichnamige Kategorien
  übernehmen Farbe, Typ, Sortierung und Monatsbudget aus der Sicherung. Vorhandene Regeln bleiben erhalten.
- **Ersetzen**: Alle Regeln und alle Kategorien, die nicht in der Sicherung stehen, werden vorher
  gelöscht. Buchungen gelöschter Kategorien fallen auf die Standardkategorie zurück.

In beiden Modi wird die Standardkategorie der Sicherung auf die vorhandene Standardkategorie
abgebildet, Konten werden über die IBAN aktualisiert oder – falls noch kein Auszug importiert ist –
schon angelegt, und anschließend werden die Regeln neu angewendet. Manuelle Zuordnungen, deren
Buchung bereits vorhanden ist, werden sofort übernommen. Alle anderen werden **vorgemerkt** und
automatisch angewendet, sobald du den passenden Kontoauszug hochlädst. Die Zahl der vorgemerkten
Zuordnungen siehst du im Tab Datensicherung; dort lassen sie sich auch verwerfen.

**Empfohlener Ablauf, wenn die Datenbank neu angelegt werden muss:**

1. Vor dem Update **Datensicherung herunterladen**.
2. `/data/budget.db` und `/data/uploads/` löschen und das Add-on neu starten.
3. Die Sicherung unter **Einstellungen → Datensicherung** importieren (Modus „Ersetzen“, damit
   gelöschte Standardkategorien und -regeln nicht zurückkommen).
4. Die Kontoauszüge erneut hochladen – manuelle Zuordnungen werden dabei wiederhergestellt.

### Sensoren

Mit `publish_sensors: true` stellt das Add-on diese Sensoren in Home Assistant bereit (Beträge in €):

| Entität                                   | Inhalt                                                            |
| ----------------------------------------- | ----------------------------------------------------------------- |
| `sensor.haushaltsbuch_ausgaben_monat`     | Ausgaben des jüngsten importierten Monats (positiver Betrag)      |
| `sensor.haushaltsbuch_einnahmen_monat`    | Einnahmen des jüngsten importierten Monats                        |
| `sensor.haushaltsbuch_saldo_monat`        | Saldo (Einnahmen minus Ausgaben) des jüngsten importierten Monats |
| `sensor.haushaltsbuch_kontostand_<konto>` | Kontostand je Konto laut jüngstem Auszug                          |

- Die Monatswerte entsprechen der **Monatsübersicht** mit „Alle Konten“: Umbuchungen zählen nicht,
  Konten mit abgeschaltetem „In ‚Alle Konten‘“ fließen nicht ein. Der Monat steht im Attribut
  `monat` (z. B. `2026-11`); maßgeblich ist der jüngste Auszug dieser Konten.
- `<konto>` sind die letzten vier Ziffern der IBAN (z. B. `sensor.haushaltsbuch_kontostand_3000`),
  bei gleichen Endziffern zweier Konten die ganze IBAN in Kleinbuchstaben. Das Attribut `stand`
  nennt den letzten Tag des Auszugsmonats, `iban` die IBAN; der Anzeigename enthält den Kontonamen.
- Aktualisiert wird beim Start des Add-ons und nach jeder Änderung in der Oberfläche (Import,
  Löschen, **Regeln neu anwenden**, Zuordnungen, Datensicherung einspielen …). Sensoren gelöschter
  Konten werden entfernt.

### Darstellung

Über den Theme-Umschalter in der Navigation wählst du zwischen Hell, Dunkel und System. Im Modus
„System“ übernimmt das Panel Farben, Schrift und Hell/Dunkel des aktiven Home-Assistant-Themes.

## Datenspeicherung

Alle Daten werden lokal im persistenten Add-on-Verzeichnis `/data` gespeichert, das vom
Supervisor verwaltet wird und bei Updates erhalten bleibt:

| Pfad              | Beschreibung                                                                           |
| ----------------- | -------------------------------------------------------------------------------------- |
| `/data/budget.db` | SQLite-Datenbank mit Konten, Kategorien, Regeln, Auszügen, Buchungen und Einstellungen |
| `/data/uploads/`  | Original-PDFs der hochgeladenen Kontoauszüge                                           |

Die Daten verlassen niemals dein Home-Assistant-System und sind in Home-Assistant-Backups des
Add-ons enthalten.

Die Datenbank wird beim ersten Start angelegt; es gibt keine automatischen Migrationen. Passt eine
vorhandene `budget.db` nicht zur installierten Version (z. B. aus einer Vorabversion vor 1.4.0),
startet das Add-on mit einer Fehlermeldung. Lösche dann `/data/budget.db` und `/data/uploads/`
und importiere die Kontoauszüge neu. Eigene Kategorien, Regeln, Kontoeinstellungen und manuelle
Zuordnungen stellst du über eine vorher erstellte [Datensicherung](#datensicherung) wieder her.

## Bekannte Einschränkungen

- Es werden **nur ING-Kontoauszüge** unterstützt. Das Parser-Interface ist für weitere Banken
  vorbereitet, diese sind aber noch nicht implementiert.
- Die [Sensoren](#sensoren) sind reine Anzeige-Entitäten ohne eindeutige ID; sie lassen sich in
  Home Assistant nicht umbenennen oder einem Bereich zuordnen und erscheinen nach einem Neustart
  von Home Assistant erst mit der nächsten Änderung oder dem nächsten Start des Add-ons wieder.
- Die Kategorisierung ist **regelbasiert** (Keyword-/Regex-Abgleich), nicht KI-gestützt.
- Unterstützte Architekturen: `amd64`, `aarch64`.

## Support

Hast du Fragen oder ein Problem gefunden?

- [GitHub Issues](https://github.com/dunuld/hassio-addons/issues) – Fehler melden oder
  Verbesserungen vorschlagen
- [GitHub Discussions](https://github.com/dunuld/hassio-addons/discussions) – Fragen stellen und
  Ideen teilen

## Lizenz

MIT – siehe [LICENSE](https://github.com/dunuld/hassio-addons/blob/main/LICENSE).
