-- Zeiterfassung – Migration 5: Halbe Tage (#81). Nur neue Spalten, bestehende Daten bleiben
-- unverändert (alle Tage ganz, Einstellung aus).

-- Umfang der Tagesart: 1 = halber Tag (nur Urlaub, Gleittag und Feiertag), 0 = ganzer Tag
ALTER TABLE work_day ADD COLUMN half_day INTEGER NOT NULL DEFAULT 0 CHECK (half_day IN (0, 1));

-- 1 = 24.12. und 31.12. als halbe Feiertage (an Arbeitstagen halbes Soll)
ALTER TABLE app_user ADD COLUMN half_holidays INTEGER NOT NULL DEFAULT 0
  CHECK (half_holidays IN (0, 1));
