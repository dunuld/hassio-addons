-- Zeiterfassung – Migration 2: Urlaubskonto (#77). Nur neue Tabellen, bestehende Daten bleiben unverändert.

-- Jahresurlaub, gültig ab einem Datum (wie das Arbeitszeitmodell)
CREATE TABLE vacation_entitlement (
  id            INTEGER PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  valid_from    TEXT NOT NULL,
  days_per_year REAL NOT NULL CHECK (days_per_year BETWEEN 0 AND 366),
  UNIQUE (user_id, valid_from)
);

-- Resturlaub aus dem Vorjahr, der im Jahr `year` genommen werden kann
CREATE TABLE vacation_carryover (
  user_id    TEXT NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  year       INTEGER NOT NULL,
  days       REAL NOT NULL CHECK (days BETWEEN 0 AND 366),
  expires_on TEXT,                                    -- letzter nutzbarer Tag; NULL = verfällt nicht
  PRIMARY KEY (user_id, year)
);
