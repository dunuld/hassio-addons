# Home Assistant Add-on: Aktienradar

Das Aktienradar beobachtet eine Watchlist und meldet, wenn bei einem Wert mehrere technische
Kaufsignale zusammenkommen.

> **Keine Anlageberatung.** Das Add-on wertet ausschließlich vergangene Kurse mit
> Standardindikatoren aus. Ein hoher Score ist kein Versprechen steigender Kurse – prüfe jede
> Entscheidung selbst (Unternehmenszahlen, Bewertung, Risikostreuung).

## Installation

1. Das Repository `https://github.com/dunuld/hassio-addons` im Add-on Store hinzufügen
   (**Einstellungen → Add-ons → Add-on Store → ⋮ → Repositories**).
2. Im Add-on Store nach **Aktienradar** suchen und auf **Installieren** klicken.
   Da das Add-on als _experimentell_ markiert ist, wird es nur im erweiterten Modus angezeigt.
3. Das Add-on **starten**. Optional **Watchdog** aktivieren – der Supervisor startet das
   Add-on dann neu, wenn es nicht mehr antwortet.
4. Optional **In Seitenleiste anzeigen** aktivieren – das Add-on erscheint dann als Panel mit dem
   Icon `mdi:radar` in der Seitenleiste.
5. Über **Benutzeroberfläche öffnen** oder das Panel in der Seitenleiste starten.

## Konfiguration

| Option                    | Standard | Bedeutung                                                                                                                              |
| ------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `scan_interval`           | `60`     | Abstand der Prüfungen in Minuten (15–1440). Gerechnet wird mit Tageskursen; der laufende Handelstag fließt mit dem aktuellen Kurs ein. |
| `min_score`               | `70`     | Ab diesem Score wird eine Chance gemeldet (50–100).                                                                                    |
| `alert_cooldown_days`     | `7`      | Mindestabstand in Tagen zwischen zwei Meldungen zum selben Wert.                                                                       |
| `persistent_notification` | `true`   | Meldung als Benachrichtigung in der Home-Assistant-Seitenleiste.                                                                       |
| `notify_service`          | leer     | Zusätzlicher Notify-Dienst, z. B. `notify.mobile_app_mein_handy` für Push-Nachrichten aufs Handy.                                      |
| `publish_sensors`         | `true`   | Sensor `sensor.aktienradar_chancen` veröffentlichen.                                                                                   |

Der Zugriff erfolgt ausschließlich über Home Assistant Ingress; es werden keine Ports nach außen
geöffnet. Kurse kommen von Yahoo Finance (frei zugänglich, kein API-Schlüssel nötig).

## Nutzung

### Werte hinzufügen

Auf der Seite **Radar** nach Name, ISIN, WKN oder Kürzel suchen und Treffer mit
**+ Hinzufügen** übernehmen. Kennst du die Yahoo-Kürzel, trägst du sie direkt ein, mehrere mit
Komma getrennt (z. B. `SAP.DE, ALV.DE, AAPL, IWDA.AS, ^GDAXI`) und klickst **Als Kürzel
hinzufügen**. Deutsche Werte auf Xetra enden auf `.DE`. Die Watchlist fasst bis zu 150 Werte.

### Score und Signale

Jeder Wert startet neutral bei 50; jedes erkannte Signal verschiebt den Score:

| Signal                      | Punkte | Bedingung                                                                          |
| --------------------------- | ------ | ---------------------------------------------------------------------------------- |
| Golden Cross                | +15    | 50-Tage-Linie kreuzt in den letzten 10 Börsentagen die 200-Tage-Linie nach oben    |
| Rücksetzer im Aufwärtstrend | +12    | Aufwärtstrend und Kurs zwischen −3 % und +1,5 % an der 50-Tage-Linie, RSI unter 55 |
| RSI überverkauft            | +12    | RSI(14) unter 30                                                                   |
| RSI dreht nach oben         | +10    | RSI(14) überschreitet in den letzten 5 Tagen die 30 von unten                      |
| Ausbruch auf 52-Wochen-Hoch | +10    | Neues Jahreshoch bei mindestens 1,5-fachem Durchschnittsvolumen                    |
| Aufwärtstrend               | +8     | Kurs und 50-Tage-Linie über der 200-Tage-Linie                                     |
| MACD-Kaufsignal             | +8     | MACD kreuzt in den letzten 3 Tagen die Signallinie nach oben                       |
| Unteres Bollinger-Band      | +6     | Kurs auf/unter dem unteren Band (20 Tage, 2σ)                                      |
| Kaufvolumen                 | +5     | Steigender Kurs bei mindestens doppeltem Durchschnittsvolumen                      |
| MACD-Verkaufssignal         | −6     | MACD kreuzt die Signallinie nach unten                                             |
| Starker Einbruch            | −8     | Mehr als 20 % Verlust in einem Monat                                               |
| RSI überkauft               | −10    | RSI(14) über 70                                                                    |
| Abwärtstrend                | −12    | Kurs und 50-Tage-Linie unter der 200-Tage-Linie                                    |
| Death Cross                 | −15    | 50-Tage-Linie fällt unter die 200-Tage-Linie                                       |

Einstufung: ab 75 **Starke Chance**, ab 60 **Chance**, ab 40 **Neutral**, darunter **Schwach**.
Ein Klick auf einen Wert zeigt alle Signale mit Erklärung, die Kennzahlen und den Kursverlauf
des letzten Jahres mit 50- und 200-Tage-Linie.

### Meldungen und Automationen

Erreicht ein Wert `min_score`, meldet das Add-on die Chance – je Wert höchstens einmal innerhalb
von `alert_cooldown_days`. Die Seite **Meldungen** zeigt den Verlauf. Zusätzlich gibt es:

- das Ereignis `stock_radar_opportunity` mit `symbol`, `name`, `score`, `price`, `currency`,
  `date` und `signals`:

  ```yaml
  triggers:
    - trigger: event
      event_type: stock_radar_opportunity
      event_data:
        symbol: SAP.DE
  actions:
    - action: notify.mobile_app_mein_handy
      data:
        message: 'SAP: Score {{ trigger.event.data.score }}'
  ```

- den Sensor `sensor.aktienradar_chancen`: Anzahl der Werte mit Score ab `min_score`, Attribute
  `symbols` (diese Werte) und `top` (die fünf höchsten Scores).

**Jetzt prüfen** startet eine Prüfung außer der Reihe.

### Darstellung

Über den Theme-Umschalter in der Navigation wählst du zwischen Hell, Dunkel und System. Im Modus
„System“ übernimmt das Panel Farben, Schrift und Hell/Dunkel des aktiven Home-Assistant-Themes.

## Datenspeicherung

Watchlist, letzte Analysen und Meldungen liegen in `/data/stock_radar.db` im persistenten
Add-on-Verzeichnis, das vom Supervisor verwaltet
wird, bei Updates erhalten bleibt und in Home-Assistant-Backups des Add-ons enthalten ist.

## Support

Hast du Fragen oder ein Problem gefunden?

- [GitHub Issues](https://github.com/dunuld/hassio-addons/issues) – Fehler melden oder
  Verbesserungen vorschlagen
- [GitHub Discussions](https://github.com/dunuld/hassio-addons/discussions) – Fragen stellen und
  Ideen teilen

## Lizenz

MIT – siehe [LICENSE](https://github.com/dunuld/hassio-addons/blob/main/LICENSE).
