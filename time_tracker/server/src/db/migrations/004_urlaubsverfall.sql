-- Zeiterfassung – Migration 4: Verfall des Urlaubsübertrags. Nur eine neue Spalte,
-- bestehende Daten bleiben unverändert.

-- Letzter Tag im Folgejahr ('MM-DD'), an dem der Übertrag nutzbar ist; NULL = verfällt nicht
ALTER TABLE app_user ADD COLUMN carryover_expiry TEXT;
