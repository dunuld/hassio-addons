/**
 * CSV für Excel in deutscher Einstellung: Semikolon als Trenner, Dezimalkomma, Zeilenende CRLF,
 * UTF-8 mit BOM (sonst zeigt Excel Umlaute falsch an).
 */

const BOM = '\uFEFF';

/** Betrag in Cent; wird als Dezimalzahl mit Komma ohne Tausenderpunkt geschrieben (`-1234,56`). */
export class CsvAmount {
  constructor(readonly cents: number) {}

  toString(): string {
    const sign = this.cents < 0 ? '-' : '';
    const abs = Math.abs(this.cents);
    return `${sign}${Math.floor(abs / 100)},${String(abs % 100).padStart(2, '0')}`;
  }
}

/** Zelle: Text, Ganzzahl (z. B. Anzahl) oder Betrag; `null` = leer. */
export type CsvCell = string | number | CsvAmount | null;

export const amount = (cents: number) => new CsvAmount(cents);

/** ISO-Datum `yyyy-mm-dd` als `dd.mm.yyyy` (erkennt Excel als Datum). */
export function csvDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;
}

function cell(value: CsvCell): string {
  if (value === null) return '';
  if (value instanceof CsvAmount || typeof value === 'number') return String(value);
  // Formel-Injektion verhindern: Text, der mit = + - @ (oder Tab/CR) beginnt, führt Excel sonst aus.
  const text = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[";\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Baut die CSV-Datei aus Zeilen; eine leere Zeile (`[]`) trennt Abschnitte. */
export function toCsv(rows: CsvCell[][]): string {
  return BOM + rows.map((row) => row.map(cell).join(';')).join('\r\n') + '\r\n';
}

/** `Content-Disposition` für einen Download (Dateiname nur ASCII). */
export function attachment(fileName: string): string {
  return `attachment; filename="${fileName.replace(/[^\w.-]/g, '_')}"`;
}
