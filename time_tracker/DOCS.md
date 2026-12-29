# Home Assistant Add-on: Zeiterfassung

Arbeitszeiterfassung direkt in Home Assistant: ein- und ausstempeln, Home Office oder Office
festhalten, Zeiten in Viertelstunden auf Arbeitspakete buchen und das Überstundenkonto im Blick
behalten.

## Installation

1. Das Repository `https://github.com/dunuld/hassio-addons` im Add-on Store hinzufügen
   (**Einstellungen → Add-ons → Add-on Store → ⋮ → Repositories**).
2. Im Add-on Store nach **Zeiterfassung** suchen und auf **Installieren** klicken.
3. Das Add-on **starten**. Optional **Watchdog** aktivieren – der Supervisor startet das
   Add-on dann neu, wenn es nicht mehr antwortet.
4. Optional **In Seitenleiste anzeigen** aktivieren – das Add-on erscheint dann als Panel mit dem
   Icon `mdi:clock-check-outline` in der Seitenleiste.
5. Über **Benutzeroberfläche öffnen** oder das Panel in der Seitenleiste starten.

## Konfiguration

Im Tab **Konfiguration** gibt es keine Optionen – alle Einstellungen nimmt jeder Benutzer selbst
im Panel unter **Einstellungen** vor. Der Zugriff erfolgt ausschließlich über Home Assistant
Ingress; es werden keine Ports nach außen geöffnet.

### Zeitzone

„Heute“ und die aktuelle Uhrzeit (Stempeln, laufende Zeit, Saldo „bis gestern“) richten sich nach
der Zeitzone aus der Home-Assistant-Konfiguration (**Einstellungen → System → Allgemein**). Das
Add-on liest sie beim Start über die Supervisor-API; ist sie nicht erreichbar, gilt die
Umgebungsvariable `TZ` bzw. die Zeitzone des Containers. Die verwendete Zeitzone samt Quelle und
aktueller lokaler Zeit steht beim Start im Protokoll des Add-ons. Nach einer Änderung der Zeitzone
in Home Assistant das Add-on neu starten.

### Mehrere Benutzer

Das Add-on erkennt den in Home Assistant angemeldeten Benutzer automatisch. Beim ersten Öffnen
führt es durch eine kurze Einrichtung:

- **Wochenstunden** und **Arbeitstage** (daraus ergibt sich das Tagessoll, z. B. 40 h an 5 Tagen
  = 8 h)
- **Bundesland** für die automatischen Feiertage
- **Standard-Ort** (Office oder Home Office) für neue Tage
- **Zeiterfassung ab** – ab diesem Tag zählt das Überstundenkonto
- **Übertrag Überstunden** – dein bisheriges Gleitzeitsaldo in Stunden, auch negativ (z. B. `-2,5`)
- **Jahresurlaub** (optional) – gilt ab dem 01.01. des Startjahres
- **Noch offener Urlaub** (optional) – übrige Urlaubstage am Tag „Zeiterfassung ab“
- **Automatischer Pausenabzug** an/aus

Unter **Einstellungen → Persönlich** lassen sich außerdem der 24.12. und 31.12. als halbe
Feiertage einstellen (siehe [Tagesart und Feiertage](#tagesart-und-feiertage)).

Projekte, Arbeitspakete, Stempel und Buchungen gehören immer genau einem Benutzer; andere
Benutzer sehen sie nicht.

## Nutzung

### Heute

- **KOMMEN / GEHEN** stempelt mit der angezeigten Uhrzeit. Sie ist mit der aktuellen Zeit
  vorbelegt und kann vorher geändert werden (z. B. wenn du vergessen hast zu stempeln).
- Mehrere Stempel pro Tag sind möglich; die Lücken dazwischen zählen als Pause.
- Stempel lassen sich direkt in der Liste korrigieren, löschen oder über **Stempel nachtragen**
  ergänzen. Überschneidungen werden abgelehnt.
- **Home Office / Office** und eine **Notiz** gelten jeweils für den ganzen Tag.
- Mit ◀ ▶ oder dem Datumsfeld wechselst du zu anderen Tagen, um nachzutragen.

### Arbeit über Mitternacht

Ein Stempel darf über Mitternacht reichen (höchstens 24 Stunden); die gesamte Zeit zählt zum Tag
des **Kommens** – üblich bei Schichtarbeit. Pausen und die 10-Stunden-Warnung werden über die
Tagesgrenze hinweg geprüft. Eine automatische Aufteilung um 0 Uhr gibt es nicht.

- Bist du seit gestern eingestempelt, zeigt die Heute-Ansicht den offenen Stempel an und bietet
  **GEHEN** an. Der Stempel wird damit am Vortag beendet; bis dahin läuft die Zeit dort live
  weiter. Neu **KOMMEN** kannst du erst nach dem Ausstempeln.
- Liegt Gehen beim Bearbeiten oder **Stempel nachtragen** vor Kommen (z. B. 22:00 – 00:30), endet
  der Stempel am Folgetag. In der Liste erscheint dann der Hinweis **+1 Tag**.
- Stempel des Folgetags dürfen sich nicht mit der Zeit nach Mitternacht überschneiden.
- Ein offener Stempel, der mehr als 24 Stunden zurückliegt, muss an seinem Tag korrigiert werden
  (Hinweis „Ausstempeln vergessen“).

### Stempeln per Knopf oder Automation

Automationen stempeln über das Home-Assistant-Event `zeiterfassung_stempeln`. Auslösen kann es
alles, was eine Automation startet: ein Zigbee- oder ESPHome-Taster, ein NFC-Tag, ein
Dashboard-Knopf oder das Betreten einer Zone.

```yaml
alias: Stempeln per Taster
triggers:
  - trigger: state
    entity_id: binary_sensor.stempel_knopf # deine Entität
    from: 'off'
    to: 'on'
actions:
  - event: zeiterfassung_stempeln
    event_data:
      benutzer: person.anna
      aktion: umschalten
      ort: office
```

| Feld       | Werte                           | Bedeutung                                              |
| ---------- | ------------------------------- | ------------------------------------------------------ |
| `benutzer` | `person.…`                      | Person, für die gestempelt wird                        |
| `aktion`   | `kommen`, `gehen`, `umschalten` | `umschalten` stempelt je nach Zustand ein oder aus     |
| `ort`      | `office`, `home_office`         | optional; gilt beim Kommen und dann für den ganzen Tag |

**Voraussetzungen:** Der Person ist unter **Einstellungen → Personen** ein Home-Assistant-Benutzer
zugeordnet („Dieser Person die Anmeldung erlauben“), und dieser Benutzer hat die Einrichtung der
Zeiterfassung abgeschlossen.

- Gestempelt wird mit der Uhrzeit, zu der das Event eintrifft. `kommen` und `gehen` ändern nichts,
  wenn du schon ein- bzw. ausgestempelt bist.
- Ein zweites `umschalten` innerhalb von 10 Sekunden wird ignoriert (Doppelklick, Tasterprellen).
- Hast du gestern vergessen auszustempeln, beendet die Automation den offenen Stempel nur bis zu
  einer Dauer von 16 Stunden. Ist er länger, wird das Event abgelehnt, und du korrigierst den
  Stempel im Panel; `kommen` wird abgelehnt, solange ein Stempel vom Vortag offen ist.
- Jeder Stempel und jeder abgelehnte Versuch steht mit Grund im **Protokoll** des Add-ons. Läuft
  das Add-on nicht oder ist es gerade nicht mit Home Assistant verbunden, geht das Event verloren.
- Zum Ausprobieren: **Entwicklerwerkzeuge → Ereignisse → Ereignis auslösen**.

Wer in deinem Home Assistant Automationen anlegen oder Ereignisse auslösen darf, kann so für jeden
eingerichteten Benutzer stempeln.

### Tagesart und Feiertage

Gesetzliche Feiertage werden nach deinem Bundesland automatisch erkannt (Tagesart
„Automatisch (Feiertagsname)“). Über **Tagesart** kannst du jeden Tag manuell überschreiben:

| Tagesart   | Soll      | Wirkung auf das Überstundenkonto                     |
| ---------- | --------- | ---------------------------------------------------- |
| Arbeitstag | Regelsoll | Ist − Soll                                           |
| Urlaub     | 0         | neutral                                              |
| Krank      | 0         | neutral                                              |
| Feiertag   | 0         | neutral; gearbeitete Zeit zählt voll als Überstunden |
| Gleittag   | Regelsoll | baut Überstunden ab                                  |

„Automatisch“ stellt die Erkennung wieder her. Manuell gesetzte Tage sind im Kalender mit ✎
markiert.

**Halbe Tage:** Für **Urlaub**, **Gleittag** und **Feiertag** wählst du in der Tagesansicht
zusätzlich den **Umfang** – ganzer oder halber Tag. Die andere Hälfte wird normal gearbeitet und
gestempelt:

| Halber Tag | Soll             | Wirkung                                                            |
| ---------- | ---------------- | ------------------------------------------------------------------ |
| ½ Urlaub   | halbes Regelsoll | zählt 0,5 Urlaubstage                                              |
| ½ Feiertag | halbes Regelsoll | z. B. ein halber freier Tag vom Arbeitgeber                        |
| ½ Gleittag | Regelsoll        | wie jeder Gleittag: was nicht gearbeitet wird, baut Überstunden ab |

Beispiel bei 8 h Regelsoll: halber Urlaubstag, 4 h gearbeitet → Soll 4 h, Differenz 0. Halbe
Tage erscheinen im Kalender, im Monatsbericht und im CSV-Export mit „½“ (z. B. „½ Urlaub“). Wird
die Tagesart geändert, gilt sie zunächst wieder als ganzer Tag.

**Heiligabend und Silvester:** Unter **Einstellungen → Persönlich** macht **24.12. und 31.12. als
halbe Feiertage** (Standard: aus) diese beiden Tage automatisch zu halben Feiertagen
(„Automatisch (½ Heiligabend)“) – aber nur, wenn sie laut Arbeitszeitmodell Arbeitstage sind. Sie
haben dann das halbe Regelsoll. Für die andere Hälfte kannst du den Tag wie gewohnt ändern:

- **Urlaub** (ganz oder halb) deckt die andere Hälfte ab: Soll 0, zählt **0,5 Urlaubstage**. Das
  gilt auch für Urlaub, der über **Abwesenheit eintragen** auf diese Tage fällt.
- **Gleittag** oder **Arbeitstag**: halbes Regelsoll.
- **Feiertag** (ganzer Tag): Soll 0, z. B. wenn dein Arbeitgeber den ganzen Tag freigibt.

### Abwesenheit für einen Zeitraum

Für Urlaub, Krankheit oder Gleittage über mehrere Tage musst du nicht jeden Tag einzeln öffnen:
Im **Kalender** öffnet **Abwesenheit eintragen** einen Dialog mit **Von**, **Bis** und
**Tagesart** (Urlaub, Krank oder Gleittag). Für Urlaub und Gleittag wählst du außerdem den
**Umfang** (ganze oder halbe Tage). Die Vorschau zeigt, wie viele Arbeitstage der Zeitraum belegt,
z. B. „Urlaub belegt 9 Arbeitstage“:

- Belegt werden nur Arbeitstage laut Arbeitszeitmodell ab „Zeiterfassung ab“. Wochenenden,
  arbeitsfreie Tage laut Modell und gesetzliche Feiertage bleiben unverändert – sie zählen also
  auch nicht als Urlaubstage.
- Tage, an denen schon Stempel oder Buchungen erfasst sind, werden mit ihren Zeiten aufgelistet.
  Eingetragen wird erst, wenn du **Diese Tage überschreiben** bestätigst; ihre Stempel und
  Buchungen werden dabei gelöscht. Bei **halben Tagen** bleiben Stempel und Buchungen erhalten –
  die andere Hälfte wird ja gearbeitet.
- Ort und Notiz der Tage bleiben erhalten. Einzelne Tage lassen sich danach wie gewohnt in der
  Tagesansicht ändern („Automatisch“ stellt die Erkennung wieder her).
- Ein Zeitraum darf höchstens ein Jahr (366 Tage) umfassen.

### Pausen (Arbeitszeitgesetz)

| Arbeitszeit | Mindestpause |
| ----------- | ------------ |
| bis 6 h     | –            |
| über 6 h    | 30 min       |
| über 9 h    | 45 min       |

Ist die genommene Pause kürzer, wird der Rest automatisch abgezogen – höchstens so viel, dass die
jeweilige Schwelle nicht unterschritten wird (6:10 h ohne Pause ergeben 6:00 h). Ist der
automatische Abzug ausgeschaltet, erscheint stattdessen ein Hinweis. Über 10 h Nettoarbeitszeit
warnt das Add-on ebenfalls.

### Buchungen auf Arbeitspakete

Die Nettoarbeitszeit wird auf Viertelstunden gerundet und kann auf Arbeitspakete verteilt werden.
Die Anzeige rechts oben zeigt, ob noch Zeit offen ist (orange), alles verteilt ist (grün) oder
zu viel gebucht wurde (rot).

- Dauer per **−/+** in 0,25-h-Schritten oder Schnellwahl **0,25 · 0,50 · 1,00 · 2,00**
- **Rest** übernimmt die noch offene Zeit
- Mehrfaches Buchen auf dasselbe Paket am selben Tag wird zusammengefasst

### Projekte

Unter **Projekte** legst du deine Projekte mit Arbeitspaketen an – jeweils mit optionalem Code
und für Arbeitspakete optional mit Stundenbudget (Fortschrittsbalken). Elemente mit Buchungen
können nicht gelöscht, aber archiviert werden; archivierte Pakete sind nicht mehr buchbar.

### Auswertung

Unter **Auswertung** siehst du, wie viel Zeit in welches Projekt und Arbeitspaket geflossen ist:

- **Zeitraum**: Woche (Montag bis Sonntag), Monat, Quartal, Jahr oder **Frei** mit Von/Bis-Datum
  (höchstens etwa zehn Jahre). Mit ◀ ▶ blätterst du zum vorherigen bzw. nächsten Zeitraum.
- **Tabelle**: Stunden je Projekt und darunter je Arbeitspaket mit **Anteil** an der gesamten
  gebuchten Zeit des Zeitraums und einem Balken. Projekte und Pakete ohne Buchungen im Zeitraum
  werden ausgeblendet. Grundlage sind die Buchungen auf Arbeitspakete, nicht die gestempelte
  Arbeitszeit.
- **Einzelne Buchungen**: Ein Klick auf ein Projekt oder Arbeitspaket zeigt darunter alle
  Buchungen des Zeitraums mit Datum, Dauer und Kommentar; ein Klick auf das Datum öffnet den Tag.
- **Budgets**: Für alle Arbeitspakete mit Budget (aktive sowie archivierte mit Buchungen im
  Zeitraum) stehen Budget, insgesamt verbraucht, Rest (negativ = überschritten), Tempo und
  Prognose. Diese Werte beziehen sich immer auf alle Buchungen, nicht nur auf den Zeitraum.

**Prognose bei gleichbleibendem Tempo:** Das Tempo ist die bis einschließlich heute gebuchte
Zeit geteilt durch die Kalenderwochen seit der ersten Buchung auf das Paket (mindestens eine
Woche, damit ein einzelner Tag nicht übermäßig hochgerechnet wird). Mit diesem Tempo wird der
Rest ab heute fortgeschrieben; angezeigt wird der Tag, an dem das Budget voraussichtlich
aufgebraucht ist. Bereits eingetragene Buchungen in der Zukunft zählen zum Verbrauch, aber nicht
zum Tempo. Arbeitspakete haben kein Enddatum – die Prognose zeigt daher, wann das Budget endet,
nicht ob es bis zu einem Termin reicht. Ohne Buchung bis heute gibt es keine Prognose.

### Export: Monatsbericht, CSV und Home Office

Unter **Export** bringst du die erfassten Zeiten nach außen – z. B. als Stundenzettel für den
Arbeitgeber, zum Übertrag ins Zeiterfassungssystem der Firma oder als Nachweis für die
Homeoffice-Pauschale:

- **Monatsbericht**: Mit ◀ ▶ wählst du den Monat. Die Tabelle zeigt je Tag Datum, Tagesart (mit
  Feiertagsname), Ort, erstes Kommen, letztes Gehen (nach Mitternacht mit „(+1)“), Pause
  (genommen und automatisch abgezogen), Netto, Soll und Differenz; darunter die Summen, den
  Saldo vor dem Monat und am Monatsende sowie die Home-Office- und Office-Tage. Tage nach heute
  zählen noch nicht zum Saldo.
- **Drucken / PDF** öffnet den Druckdialog des Browsers. Gedruckt wird nur der Monatsbericht mit
  Monat, Name und Stand – immer hell, auch im dunklen Theme. Als PDF speicherst du ihn über
  „Als PDF speichern“ bzw. „Microsoft Print to PDF“ als Drucker.
- **Tage als CSV**: alle erfassten Tage des Monats mit Datum, Wochentag, Tagesart, Ort, Kommen,
  Gehen, Pause, Netto, Soll, Differenz (jeweils Stunden dezimal) und Notiz.
- **Buchungen als CSV**: alle Buchungen des Monats mit Datum, Projektcode, Projekt, Paketcode,
  Arbeitspaket, Stunden (dezimal, z. B. `1,75`) und Kommentar.
- **Home Office für die Steuererklärung**: Anzahl und Liste der Home-Office-Tage eines Jahres
  (◀ ▶ wählt das Jahr), auf Wunsch als CSV. Gezählt werden – wie im Kalender – Arbeitstage mit
  erfasster Arbeitszeit und Ort Home Office; Urlaub, Krankheit und Feiertage zählen nicht, halbe
  Tage mit Arbeitszeit im Home Office dagegen schon.

Die CSV-Dateien öffnen sich in Excel mit deutschen Ländereinstellungen direkt richtig: UTF-8 mit
BOM (Umlaute), Semikolon als Trennzeichen und Dezimalkomma. Texte, die mit `=`, `+`, `-` oder `@`
beginnen (z. B. Kommentare), erhalten ein vorangestelltes `'`, damit Excel sie nicht als Formel
ausführt.

### Kalender

Die Monatsübersicht zeigt pro Tag Nettozeit, Soll, Differenz, Ort und Tagesart, dazu
Wochensummen, die Home-Office-Quote, den Saldo und das Urlaubskonto des Jahres. Tage mit offener Verteilung, Warnungen oder
vergessenem Ausstempeln sind markiert. Ein Klick auf einen Tag öffnet ihn. Über
**Abwesenheit eintragen** trägst du Urlaub, Krankheit oder Gleittage für einen ganzen Zeitraum
ein (siehe [Abwesenheit für einen Zeitraum](#abwesenheit-für-einen-zeitraum)).

### Überstundenkonto

Der Saldo umfasst den Übertrag sowie alle Tage ab „Zeiterfassung ab“ bis gestern; in der
Tagesansicht ist der heutige Tag bereits eingerechnet. Zukünftige Tage zählen nicht.
Wochenstunden lassen sich unter **Einstellungen → Arbeitszeitmodelle** mit einem
„Gültig ab“-Datum ändern – frühere Tage bleiben unverändert.

### Urlaubskonto

Unter **Einstellungen → Urlaubskonto** hinterlegst du deinen **Jahresurlaub** in Tagen (auch
halbe Tage wie 27,5) mit einem „Gültig ab“-Datum – wie beim Arbeitszeitmodell. Ein neuer
Eintrag gilt ab seinem Datum, frühere Jahre bleiben unverändert. Auf **Heute** (unten) und im
**Kalender** siehst du für das jeweilige Jahr:

- **Anspruch** – Jahresurlaub, ggf. zuzüglich Übertrag
- **genommen** – Urlaubstage bis einschließlich heute
- **geplant** – Urlaubstage nach heute
- **übrig** – Anspruch + Übertrag − verfallener Übertrag − genommen − geplant (kann negativ
  werden, wenn mehr Urlaub eingetragen ist als vorhanden)

Gezählt werden Tage mit der Tagesart **Urlaub**. Urlaub an arbeitsfreien Tagen (laut dem dann
gültigen Arbeitszeitmodell, z. B. Samstag) und an gesetzlichen Feiertagen deines Bundeslands
zählt nicht. Ein **halber Urlaubstag** zählt 0,5 – ebenso Urlaub am 24.12. und 31.12., wenn diese
als halbe Feiertage eingestellt sind. Urlaub vor „Zeiterfassung ab“ zählt mit, damit du bereits genommenen Urlaub des
Jahres nachtragen kannst; vor dem ersten Arbeitszeitmodell gelten dessen Arbeitstage.

**Resturlaub zum Start:** Beginnst du mitten im Jahr, gibst du bei der Einrichtung oder unter
**Einstellungen → Persönlich** die noch offenen Urlaubstage an. Im Jahr von „Zeiterfassung ab“
beginnt das Konto dann mit diesem Wert statt mit dem Jahresurlaub, und nur Urlaub ab diesem Tag
zieht davon ab – bereits genommenen Urlaub musst du nicht nachtragen. Ab dem Folgejahr zählt der
normale Jahresurlaub, zuzüglich des nicht genommenen Rests. Verfällt ein Teil des Resturlaubs (z. B. am 31.03.), trägst du diesen Teil
stattdessen als **Abweichenden Übertrag** für das Startjahr ein; er kommt zum Resturlaub hinzu. Bleibt das Feld
leer, zählt der volle Jahresurlaub.

**Änderung im Laufe des Jahres:** Jeder Kalendermonat zählt mit einem Zwölftel des
Jahresurlaubs, der am **Monatsende** gilt; das Ergebnis wird auf halbe Tage gerundet. Beispiel:
30 Tage, ab 01.07. 20 Tage → 6 × 2,5 + 6 × 1,67 = 25 Tage. Gilt ein Anspruch erst ab Juni
(z. B. Beginn der Erfassung), zählen nur Juni bis Dezember (7/12). Soll das volle Jahr zählen,
„Gültig ab“ auf den 01.01. setzen.

**Übertrag aus dem Vorjahr:** Nicht genommener Urlaub wird automatisch ins Folgejahr übernommen,
erstmals aus dem Jahr von „Zeiterfassung ab“. Bereits geplanter Urlaub gilt dabei als genommen;
ist mehr Urlaub eingetragen als vorhanden, wird kein Minus übertragen. Unter **Nutzbar bis**
stellst du Tag und Monat ein (z. B. `31.03.`), an dem der Übertrag zuletzt genommen werden kann;
**ohne Angabe verfällt er nicht**. Die Einstellung gilt für alle Jahre, auch vergangene. Dabei gilt:

- Urlaub verbraucht in zeitlicher Reihenfolge **zuerst den Übertrag**, danach den
  Jahresanspruch.
- Urlaub nach dem Verfallsdatum zieht vom Jahresanspruch ab.
- Was bis zum Verfallsdatum nicht genommen (oder bereits als Urlaub eingetragen) ist,
  **verfällt** am Folgetag. Bis dahin zeigt das Urlaubskonto den Rest als „nur bis … nutzbar“.

Unter **Abweichender Übertrag** ersetzt du den automatischen Übertrag eines Jahres samt Verfall –
z. B. für Resturlaub aus dem Jahr vor dem Start oder wenn der Arbeitgeber anders abrechnet. Nach
dem Löschen gilt wieder der automatische Übertrag.

### Darstellung

Über den Theme-Umschalter in der Navigation wählst du zwischen Hell, Dunkel und System. Im Modus
„System“ übernimmt das Panel Farben, Schrift und Hell/Dunkel des aktiven Home-Assistant-Themes.

## Datenspeicherung

Die Daten liegen in der SQLite-Datenbank `/data/time_tracker.db` im persistenten
Add-on-Verzeichnis. Es wird vom Supervisor verwaltet, bleibt bei Updates erhalten und ist in
Home-Assistant-Backups des Add-ons enthalten.

### Updates und Sicherungskopie

Ändert ein Update den Aufbau der Datenbank, wird sie beim ersten Start automatisch umgestellt
(Migration). Vorher legt das Add-on eine Sicherungskopie `time_tracker.db.bak-v<alte Version>`
neben der Datenbank in `/data` an. Schlägt eine Migration fehl, bleibt die Datenbank unverändert
und das Add-on meldet den Fehler im Protokoll.

Ein Downgrade auf eine ältere Add-on-Version, die den neueren Datenbank-Aufbau noch nicht kennt,
ist nicht möglich: Das Add-on startet dann nicht und meldet „Die Datenbank hat Schema vX, dieses
Add-on kennt nur bis vY“. In diesem Fall die aktuelle Version installieren oder ein
Home-Assistant-Backup von vor dem Update wiederherstellen.

### Datensicherung (Export/Import)

Unter **Einstellungen → Datensicherung** kann jeder Benutzer seine eigenen Daten unabhängig von
Home-Assistant-Backups sichern:

- **Exportieren** lädt eine JSON-Datei `zeiterfassung-<Datum>.json` mit Einstellungen,
  Arbeitszeitmodellen, Urlaubsanspruch und -übertrag, Tagen (Tagesart mit Umfang, Ort, Notiz), Stempeln, Projekten, Arbeitspaketen und
  Buchungen herunter. Daten anderer Benutzer sind nicht enthalten.
- **Importieren** ersetzt nach einer Rückfrage **alle** eigenen Daten durch den Inhalt der Datei.
  Die Datei wird vorher vollständig geprüft; ist sie fehlerhaft, bleibt alles unverändert.

So lassen sich Daten z. B. nach einer Neuinstallation wiederherstellen (zuerst die Einrichtung
durchlaufen, dann importieren) oder auf einen anderen Home-Assistant-Benutzer übertragen.

## Support

Hast du Fragen oder ein Problem gefunden?

- [GitHub Issues](https://github.com/dunuld/hassio-addons/issues) – Fehler melden oder
  Verbesserungen vorschlagen
- [GitHub Discussions](https://github.com/dunuld/hassio-addons/discussions) – Fragen stellen und
  Ideen teilen

## Lizenz

MIT – siehe [LICENSE](https://github.com/dunuld/hassio-addons/blob/main/LICENSE).
