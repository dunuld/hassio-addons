# dunuld – Home Assistant Add-on Repository

[![CI – Build & Tests][ci-badge]][ci-workflow]
[![Code Quality][quality-badge]][quality-workflow]
[![License][license-badge]](LICENSE)
![Unterstützte Architekturen][arch-badge]

Home Assistant Add-on Repository mit eigenen Add-ons, direkt in Home Assistant nutzbar:

- **Haushaltsbuch** – ING-Kontoauszüge (PDF) hochladen, Buchungen automatisch kategorisieren und
  Einnahmen und Ausgaben auswerten.
- **Zeiterfassung** – Arbeitszeiten mit Kommen/Gehen, Home Office und Arbeitspaketen erfassen und
  das Überstundenkonto im Blick behalten, getrennt für jeden Home-Assistant-Benutzer.
- **ING Depot** – Depot-PDFs der ING auswerten: investierter Betrag, realisierte Gewinne,
  Dividenden und Kursgewinne je Jahr.
- **Aktienradar** – Überwacht eine Watchlist von Aktien und ETFs und meldet technische
  Kaufsignale.

[![Repository zu Home Assistant hinzufügen][repo-btn]][repo-add]

## Add-ons

Dieses Repository enthält folgende Add-ons:

### [Haushaltsbuch](./budget_tracker)

![Version][budget-tracker-version-badge]
[![GitHub Release][budget-tracker-release-badge]][budget-tracker-releases]
![amd64][amd64-badge]
![aarch64][aarch64-badge]

_Haushaltsbuch für ING-Kontoauszüge (PDF) mit automatischer Kategorisierung._

[Dokumentation](budget_tracker/DOCS.md) · [Changelog](budget_tracker/CHANGELOG.md)

### [Zeiterfassung](./time_tracker)

![Version][time-tracker-version-badge]
[![GitHub Release][time-tracker-release-badge]][time-tracker-releases]
![amd64][amd64-badge]
![aarch64][aarch64-badge]

_Arbeitszeiterfassung mit Kommen/Gehen, Home Office, Arbeitspaketen in 0,25-h-Schritten und
Überstundenkonto – getrennt für jeden Home-Assistant-Benutzer._

[Dokumentation](time_tracker/DOCS.md) · [Changelog](time_tracker/CHANGELOG.md)

### [ING Depot](./ing_depot)

![Version][ing-depot-version-badge]
[![GitHub Release][ing-depot-release-badge]][ing-depot-releases]
![amd64][amd64-badge]
![aarch64][aarch64-badge]

_Depotübersicht aus ING-PDFs: investierter Betrag, realisierte Gewinne, Dividenden und Kursgewinne
je Jahr._

[Dokumentation](ing_depot/DOCS.md) · [Changelog](ing_depot/CHANGELOG.md)

### [Aktienradar](./stock_radar)

![Version][stock-radar-version-badge]
[![GitHub Release][stock-radar-release-badge]][stock-radar-releases]
![amd64][amd64-badge]
![aarch64][aarch64-badge]

_Überwacht eine Watchlist von Aktien und ETFs und meldet technische Kaufsignale._

[Dokumentation](stock_radar/DOCS.md) · [Changelog](stock_radar/CHANGELOG.md)

## Installation

1. Klicke auf den Button **Repository zu Home Assistant hinzufügen** oben – oder füge das
   Repository manuell hinzu:
   1. In Home Assistant **Einstellungen → Add-ons → Add-on Store** öffnen.
   2. Oben rechts über das Menü (⋮) **Repositories** wählen.
   3. Folgende URL eintragen und **Hinzufügen** klicken:

      ```
      https://github.com/dunuld/hassio-addons
      ```

2. Im Add-on Store nach dem gewünschten Add-on (z. B. **Haushaltsbuch**) suchen und es
   **installieren**. Home Assistant lädt dabei ein fertiges Image für die Architektur des
   Geräts (amd64 oder aarch64) – das Add-on wird nicht auf dem Gerät gebaut.
3. Das Add-on **starten** und die Hinweise in seiner Dokumentation befolgen.

## Support

- [GitHub Issues][issues] – Fehler melden oder Verbesserungen vorschlagen
- [GitHub Discussions][discussions] – Fragen stellen und Ideen teilen

## Mitwirken

Beiträge sind willkommen! Hinweise zur lokalen Entwicklung, zu Tests und zur Projektstruktur
findest du in [CONTRIBUTING.md](CONTRIBUTING.md).

Für neue Add-ons gibt es unter [`templates/addon/`](templates/addon) ein lauffähiges Grundgerüst
(Angular + Express, Ingress, HA-Theme, Tests). Es erscheint bewusst nicht im Add-on Store; wie
daraus ein Add-on wird, steht in [CONTRIBUTING.md](CONTRIBUTING.md#neues-add-on-anlegen).

## Lizenz

Dieses Projekt steht unter der [MIT-Lizenz](LICENSE).

[ci-badge]: https://github.com/dunuld/hassio-addons/actions/workflows/ci.yml/badge.svg?branch=main
[ci-workflow]: https://github.com/dunuld/hassio-addons/actions/workflows/ci.yml
[quality-badge]: https://github.com/dunuld/hassio-addons/actions/workflows/code-quality.yml/badge.svg?branch=main
[quality-workflow]: https://github.com/dunuld/hassio-addons/actions/workflows/code-quality.yml
[license-badge]: https://img.shields.io/github/license/dunuld/hassio-addons
[arch-badge]: https://img.shields.io/badge/arch-amd64%20%7C%20aarch64-blue
[budget-tracker-version-badge]: https://img.shields.io/badge/dynamic/yaml?label=Version&query=%24.version&url=https%3A%2F%2Fraw.githubusercontent.com%2Fdunuld%2Fhassio-addons%2Fmain%2Fbudget_tracker%2Fconfig.yaml
[budget-tracker-release-badge]: https://img.shields.io/github/v/release/dunuld/hassio-addons?filter=budget_tracker-v*&label=Release
[budget-tracker-releases]: https://github.com/dunuld/hassio-addons/releases?q=budget_tracker-v&expanded=true
[time-tracker-version-badge]: https://img.shields.io/badge/dynamic/yaml?label=Version&query=%24.version&url=https%3A%2F%2Fraw.githubusercontent.com%2Fdunuld%2Fhassio-addons%2Fmain%2Ftime_tracker%2Fconfig.yaml
[time-tracker-release-badge]: https://img.shields.io/github/v/release/dunuld/hassio-addons?filter=time_tracker-v*&label=Release
[time-tracker-releases]: https://github.com/dunuld/hassio-addons/releases?q=time_tracker-v&expanded=true
[ing-depot-version-badge]: https://img.shields.io/badge/dynamic/yaml?label=Version&query=%24.version&url=https%3A%2F%2Fraw.githubusercontent.com%2Fdunuld%2Fhassio-addons%2Fmain%2Fing_depot%2Fconfig.yaml
[ing-depot-release-badge]: https://img.shields.io/github/v/release/dunuld/hassio-addons?filter=ing_depot-v*&label=Release
[ing-depot-releases]: https://github.com/dunuld/hassio-addons/releases?q=ing_depot-v&expanded=true
[stock-radar-version-badge]: https://img.shields.io/badge/dynamic/yaml?label=Version&query=%24.version&url=https%3A%2F%2Fraw.githubusercontent.com%2Fdunuld%2Fhassio-addons%2Fmain%2Fstock_radar%2Fconfig.yaml
[stock-radar-release-badge]: https://img.shields.io/github/v/release/dunuld/hassio-addons?filter=stock_radar-v*&label=Release
[stock-radar-releases]: https://github.com/dunuld/hassio-addons/releases?q=stock_radar-v&expanded=true
[amd64-badge]: https://img.shields.io/badge/amd64-yes-green
[aarch64-badge]: https://img.shields.io/badge/aarch64-yes-green
[repo-btn]: https://my.home-assistant.io/badges/supervisor_add_addon_repository.svg
[repo-add]: https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2Fdunuld%2Fhassio-addons
[issues]: https://github.com/dunuld/hassio-addons/issues
[discussions]: https://github.com/dunuld/hassio-addons/discussions
