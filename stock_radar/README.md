# Home Assistant Add-on: Aktienradar

_Überwacht eine Watchlist von Aktien und ETFs und meldet technische Kaufsignale._

![Version][version-badge]
![Stage][stage-badge]
![amd64][amd64-badge]
![aarch64][aarch64-badge]
![Ingress][ingress-badge]

## Über

Das Aktienradar beobachtet eine Watchlist aus Aktien, ETFs und Indizes und bewertet sie
regelmäßig mit klassischen technischen Indikatoren. Kommen mehrere als günstig geltende
Einstiegsmuster zusammen, meldet es die Chance in Home Assistant.

- **Chancen-Score 0–100** je Wert aus Trend (50/200-Tage-Linie, Golden Cross), RSI, MACD,
  Bollinger-Bändern, 52-Wochen-Hoch und Volumen – mit Erklärung jedes Signals
- **Automatische Prüfung** im einstellbaren Abstand (Kurse von Yahoo Finance, kein API-Schlüssel)
- **Benachrichtigungen** in Home Assistant, optional aufs Handy, sowie Ereignis und Sensor für
  eigene Automationen
- **Suche** nach Name, ISIN, WKN oder Kürzel; Detailansicht mit Kursverlauf
- **Nahtlose Integration** als Panel über Ingress – übernimmt das aktive Home-Assistant-Theme
- **Lokal & privat**: Watchlist und Meldungen bleiben auf deinem Home-Assistant-System

> **Keine Anlageberatung.** Die Signale beruhen ausschließlich auf vergangenen Kursen und sagen
> die Zukunft nicht voraus.

Alle Details zu Installation, Konfiguration und Nutzung findest du im Tab **Dokumentation**
bzw. in der [DOCS.md](DOCS.md).

[version-badge]: https://img.shields.io/badge/dynamic/yaml?label=Version&query=%24.version&url=https%3A%2F%2Fraw.githubusercontent.com%2Fdunuld%2Fhassio-addons%2Fmain%2Fstock_radar%2Fconfig.yaml
[stage-badge]: https://img.shields.io/badge/stage-experimental-orange
[amd64-badge]: https://img.shields.io/badge/amd64-yes-green
[aarch64-badge]: https://img.shields.io/badge/aarch64-yes-green
[ingress-badge]: https://img.shields.io/badge/ingress-yes-green
