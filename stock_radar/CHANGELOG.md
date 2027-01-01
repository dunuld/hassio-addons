# Changelog

## 0.1.1 (2027-01-01)

### Technik

- deps: bump the minor-and-patch group across 1 directory with 15 updates

## 0.1.0 (2026-12-18)

### Hinzugefügt

- Watchlist für Aktien, ETFs und Indizes: Suche nach Name, ISIN, WKN oder Kürzel (Yahoo
  Finance), mehrere Kürzel auf einmal übernehmen
- Regelmäßige Prüfung mit Chancen-Score 0–100 aus Trend (50/200-Tage-Linie, Golden/Death Cross,
  Rücksetzer im Aufwärtstrend), RSI, MACD, Bollinger-Bändern, 52-Wochen-Ausbruch und Volumen
- Radar-Übersicht nach Score sortiert, Detailansicht mit Signalen, Kennzahlen und Kursverlauf
- Meldungen ab einstellbarem Score mit Sperrfrist je Wert: Benachrichtigung in Home Assistant,
  optional über einen Notify-Dienst, Ereignis `stock_radar_opportunity` und Sensor
  `sensor.aktienradar_chancen`; Verlauf aller Meldungen
- Theme-Umschalter (übernimmt das Home-Assistant-Theme)
- Zugriff ausschließlich über Home Assistant Ingress (IP-Filter auf den Ingress-Proxy)

### Technik

- Angular 22, Node.js 24/Express (TypeScript), Docker-Image auf Basis von `node:24-alpine`
- Tests mit Vitest inkl. Coverage-Schwellen, ESLint, Prettier und TypeScript-Typprüfung
- Multi-Architektur-Unterstützung (amd64, aarch64)
