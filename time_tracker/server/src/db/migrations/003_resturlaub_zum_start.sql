-- Zeiterfassung – Migration 3: Resturlaub zum Start der Zeiterfassung. Nur eine neue Spalte,
-- bestehende Daten bleiben unverändert.

-- Am Tag `tracking_start` noch offene Urlaubstage; NULL = nicht angegeben (Jahresurlaub zählt voll)
ALTER TABLE app_user ADD COLUMN opening_vacation_days REAL
  CHECK (opening_vacation_days IS NULL OR opening_vacation_days BETWEEN 0 AND 366);
