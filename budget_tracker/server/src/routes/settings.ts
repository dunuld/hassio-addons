import { Router } from 'express';
import type { AppSettings, InitialMonth } from '../../../shared/api-types.js';
import { transaction, type Database } from '../db/database.js';
import { badRequest } from '../http-error.js';

/** Standardwerte; gelten für jeden Schlüssel, der (noch) nicht in der Tabelle `settings` steht. */
export const DEFAULT_SETTINGS: Readonly<AppSettings> = { initialMonth: 'current' };

const INITIAL_MONTHS: readonly InitialMonth[] = ['current', 'previous'];

/** Prüft den Wert je Schlüssel (Typ-Guard); Fehlermeldungen in `MESSAGES`. */
const VALIDATORS: { [K in keyof AppSettings]: (value: unknown) => value is AppSettings[K] } = {
  initialMonth: (value): value is InitialMonth => INITIAL_MONTHS.includes(value as InitialMonth),
};
const MESSAGES: Record<keyof AppSettings, string> = {
  initialMonth: "initialMonth muss 'current' oder 'previous' sein",
};

const isKey = (key: string): key is keyof AppSettings => Object.hasOwn(VALIDATORS, key);

/** Liest alle Einstellungen; fehlende oder ungültige gespeicherte Werte ergeben den Standardwert. */
export function readSettings(db: Database): AppSettings {
  const settings: AppSettings = { ...DEFAULT_SETTINGS };
  for (const row of db.prepare('SELECT key, value FROM settings').all()) {
    const key = String(row['key']);
    if (!isKey(key)) continue;
    let value: unknown;
    try {
      value = JSON.parse(String(row['value']));
    } catch {
      continue;
    }
    if (VALIDATORS[key](value)) settings[key] = value;
  }
  return settings;
}

/** Prüft eine Teilmenge der Einstellungen (`PUT api/settings`); unbekannte Schlüssel → 400. */
export function parseSettingsInput(input: unknown): Partial<AppSettings> {
  if (typeof input !== 'object' || input === null || Array.isArray(input))
    throw badRequest('Einstellungen müssen ein Objekt sein');
  const result: Partial<AppSettings> = {};
  for (const [key, value] of Object.entries(input)) {
    if (!isKey(key)) throw badRequest(`Unbekannte Einstellung ${key}`);
    if (!VALIDATORS[key](value)) throw badRequest(MESSAGES[key]);
    result[key] = value;
  }
  return result;
}

export function settingsRouter(db: Database): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    res.json(readSettings(db));
  });

  router.put('/', (req, res) => {
    const input = parseSettingsInput(req.body);
    const upsert = db.prepare(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
    );
    transaction(db, () => {
      for (const [key, value] of Object.entries(input)) upsert.run(key, JSON.stringify(value));
    });
    res.json(readSettings(db));
  });

  return router;
}
