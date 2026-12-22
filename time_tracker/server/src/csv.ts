/**
 * CSV für Excel mit deutschen Ländereinstellungen: UTF-8 mit BOM (Umlaute), Semikolon als
 * Trennzeichen, Dezimalkomma und Zeilenende CRLF.
 */

export type CsvCell = string | number | null;

const BOM = '﻿';

/** Zahl mit Dezimalkomma und fester Nachkommastellenzahl, z. B. 7.5 → `7,50` */
export function decimal(value: number, digits = 2): string {
  return value
    .toFixed(digits)
    .replace('.', ',')
    .replace(/^-(0,0*)$/, '$1');
}

/** Minuten als Dezimalstunden, z. B. 450 → `7,50` */
export function hours(minutes: number): string {
  return decimal(minutes / 60);
}

/**
 * Text-Zelle: in Anführungszeichen, wenn nötig. Beginnt freier Text mit `=`, `+`, `-` oder `@`,
 * wird ein `'` vorangestellt, damit Excel ihn nicht als Formel ausführt.
 */
function cell(value: CsvCell, isText: boolean): string {
  if (value === null) return '';
  let text = String(value);
  if (isText && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[";\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/**
 * Baut eine CSV-Datei. `textColumns` markiert Spalten mit freiem Text (Schutz vor
 * Formel-Injection); Zahlen werden vorher mit {@link decimal}/{@link hours} formatiert.
 */
export function toCsv(
  header: readonly string[],
  rows: readonly (readonly CsvCell[])[],
  textColumns: readonly number[] = [],
): string {
  const text = new Set(textColumns);
  const line = (values: readonly CsvCell[], all = false) =>
    values.map((v, i) => cell(v, all || text.has(i))).join(';');
  return BOM + [line(header, true), ...rows.map((r) => line(r))].join('\r\n') + '\r\n';
}
