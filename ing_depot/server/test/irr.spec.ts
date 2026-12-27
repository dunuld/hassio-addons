import { describe, expect, it } from 'vitest';
import type { Transaction, TransactionType } from '../../shared/api-types.js';
import { computeIrr, solveIrr } from '../src/irr.js';
import type { PortfolioInput, PriceRow } from '../src/portfolio.js';

const WORLD = 'IE00B4L5Y983';
const MSFT = 'US5949181045';

let nextId = 1;
/** Buchung mit Endbetrag nach Gebühren und Steuern (Steuerzahlungen negativ) */
const tx = (
  type: TransactionType,
  date: string,
  isin: string,
  quantity: number,
  totalCents: number,
): Transaction => ({
  id: nextId++,
  documentId: null,
  depotId: 1,
  type,
  date,
  isin,
  name: isin,
  quantity,
  price: 0,
  grossCents: Math.abs(totalCents),
  feeCents: 0,
  taxCents: 0,
  totalCents,
  gainCents: null,
});

const price = (isin: string, date: string, value: number): PriceRow => ({
  isin,
  date,
  price: value,
  source: 'document',
});

const depot = (overrides: Partial<PortfolioInput>): PortfolioInput => ({
  year: 2025,
  today: '2026-07-01',
  transactions: [],
  prices: [],
  securities: [
    { isin: WORLD, name: 'MSCI World', priceEntity: null },
    { isin: MSFT, name: 'Microsoft', priceEntity: null },
  ],
  statement: [],
  exemptionCents: 0,
  ...overrides,
});

const at2025 = { year: 2025, asOf: '2025-12-31' };

describe('solveIrr', () => {
  it('rechnet zwei Käufe im Abstand von einem Jahr (Beispiel aus #148)', () => {
    // 1000·x² + 1000·x = 2200 → x = 1,06525
    expect(
      solveIrr([
        { date: '2025-12-31', cents: 220000 },
        { date: '2024-01-01', cents: -100000 },
        { date: '2024-12-31', cents: -100000 },
      ]),
    ).toEqual({
      pct: 6.52,
      annualized: true,
      from: '2024-01-01',
      to: '2025-12-31',
      reason: null,
    });
  });

  it('stimmt mit dem Beispiel der Excel-Dokumentation zu XINTZINSFUSS überein', () => {
    expect(
      solveIrr([
        { date: '2008-01-01', cents: -1000000 },
        { date: '2008-03-01', cents: 275000 },
        { date: '2008-10-30', cents: 425000 },
        { date: '2009-02-15', cents: 325000 },
        { date: '2009-04-01', cents: 275000 },
      ]).pct,
    ).toBe(37.34);
  });

  it('rechnet Zeiträume unter einem Jahr nicht hoch', () => {
    const flows = (to: string) => [
      { date: '2025-01-01', cents: -100000 },
      { date: to, cents: 105000 },
    ];
    expect(solveIrr(flows('2025-01-31'))).toMatchObject({ pct: 5, annualized: false });
    expect(solveIrr(flows('2025-12-31'))).toMatchObject({ pct: 5, annualized: false });
    expect(solveIrr(flows('2026-01-01'))).toMatchObject({ pct: 5, annualized: true });
  });

  it('liefert negative Renditen und 0', () => {
    const flows = (cents: number) => [
      { date: '2023-01-01', cents: -100000 },
      { date: '2024-12-31', cents },
    ];
    expect(solveIrr(flows(81000)).pct).toBe(-10);
    expect(solveIrr(flows(100000)).pct).toBe(0);
  });

  it('nennt den Grund, wenn es keine eindeutige Lösung gibt', () => {
    expect(solveIrr([])).toMatchObject({ pct: null, reason: expect.stringContaining('Keine') });
    expect(
      solveIrr([
        { date: '2025-01-01', cents: -100 },
        { date: '2025-01-01', cents: 100 },
      ]),
    ).toMatchObject({ pct: null, reason: expect.stringContaining('zu kurz') });
    // Nur Einzahlungen bzw. zwei Lösungen (10 % und 20 %)
    const twoRoots = [
      { date: '2021-01-01', cents: -10000 },
      { date: '2022-01-01', cents: 23000 },
      { date: '2023-01-01', cents: -13200 },
    ];
    for (const flows of [twoRoots.slice(0, 1).concat(twoRoots[2]!), twoRoots]) {
      expect(solveIrr(flows)).toMatchObject({
        pct: null,
        reason: expect.stringContaining('eindeutig'),
      });
    }
  });
});

describe('computeIrr', () => {
  it('rechnet Kauf, Dividende, Vorabpauschale und Verkauf seit Beginn und im Jahr', () => {
    const { total, year } = computeIrr(
      [
        depot({
          transactions: [
            tx('buy', '2024-01-01', WORLD, 10, 100000),
            tx('advance_lump_sum', '2025-01-02', WORLD, 10, -500),
            tx('dividend', '2025-06-30', WORLD, 10, 2000),
            tx('sell', '2025-06-30', WORLD, 5, 60000),
            // nach dem Stichtag – zählt nicht
            tx('buy', '2026-01-05', WORLD, 5, 99999),
          ],
          prices: [price(WORLD, '2024-12-31', 110), price(WORLD, '2025-12-31', 130)],
        }),
      ],
      at2025,
    );
    expect(total).toEqual(
      solveIrr([
        { date: '2024-01-01', cents: -100000 },
        { date: '2025-01-02', cents: -500 },
        { date: '2025-06-30', cents: 62000 },
        { date: '2025-12-31', cents: 65000 },
      ]),
    );
    expect(year).toEqual(
      solveIrr([
        { date: '2024-12-31', cents: -110000 },
        { date: '2025-01-02', cents: -500 },
        { date: '2025-06-30', cents: 62000 },
        { date: '2025-12-31', cents: 65000 },
      ]),
    );
    expect(total.pct).toBeGreaterThan(0);
  });

  it('zählt bei einem Umtausch nur die Steuer', () => {
    const { total } = computeIrr(
      [
        depot({
          transactions: [
            tx('buy', '2024-01-01', WORLD, 10, 100000),
            // Import-Reihenfolge vertauscht: Zugang und Abgang am selben Tag
            tx('exchange_out', '2025-03-01', WORLD, 10, -1000),
            tx('exchange_in', '2025-03-01', MSFT, 4, 120000),
          ],
          prices: [price(WORLD, '2024-12-31', 110), price(MSFT, '2025-12-31', 330)],
        }),
      ],
      at2025,
    );
    expect(total).toEqual(
      solveIrr([
        { date: '2024-01-01', cents: -100000 },
        { date: '2025-03-01', cents: -1000 },
        { date: '2025-12-31', cents: 132000 },
      ]),
    );
  });

  it('beginnt am Startpunkt mit dem Kurswert, nicht mit dem eingetragenen Einstandskurs', () => {
    const { total, year } = computeIrr(
      [
        depot({
          start: {
            date: '2025-03-31',
            positions: [
              { isin: WORLD, quantity: 10, costCents: 100000, costPrice: 50 },
              { isin: MSFT, quantity: 0, costCents: 0 },
            ],
          },
          transactions: [
            tx('buy', '2020-01-01', WORLD, 10, 50000),
            // davor verkauft, Ertrag kam erst danach: bleibt außen vor
            tx('dividend', '2025-04-10', MSFT, 5, 5000),
          ],
          prices: [price(WORLD, '2025-12-31', 110)],
        }),
      ],
      at2025,
    );
    expect(total).toMatchObject({ pct: 10, annualized: false, from: '2025-03-31' });
    expect(year).toEqual(total);
  });

  it('rechnet die Zahlungen mehrerer Depots gemeinsam', () => {
    const prices = [price(WORLD, '2024-12-31', 100), price(WORLD, '2025-12-31', 110)];
    const a = depot({ transactions: [tx('buy', '2024-12-31', WORLD, 1, 10000)], prices });
    const b = depot({ transactions: [tx('buy', '2024-12-31', WORLD, 9, 99000)], prices });
    // 1.090 € eingezahlt, 1.100 € wert
    expect(computeIrr([a, b], at2025).total.pct).toBe(0.92);
    expect(computeIrr([a], at2025).total.pct).toBe(10);
    expect(computeIrr([b], at2025).total.pct).toBe(0);
  });

  it('nennt fehlende Käufe – am selben Tag zählt der Kauf vor dem Verkauf', () => {
    const prices = [price(WORLD, '2024-12-31', 100), price(WORLD, '2025-12-31', 110)];
    const sameDay = [
      tx('sell', '2024-05-01', WORLD, 1, 11000),
      tx('buy', '2024-05-01', WORLD, 2, 20000),
    ];
    expect(computeIrr([depot({ transactions: sameDay, prices })], at2025).total.reason).toBeNull();

    const uncovered = [
      tx('sell', '2024-04-01', WORLD, 1, 11000),
      tx('dividend', '2024-04-02', MSFT, 1, 100),
      tx('buy', '2024-05-01', WORLD, 2, 20000),
    ];
    const irr = computeIrr([depot({ transactions: uncovered, prices })], at2025);
    expect(irr.total).toMatchObject({
      pct: null,
      reason: 'Käufe fehlen: MSCI World und 1 weitere.',
    });
    // Die Lücke liegt vor dem Jahr: 2025 ist trotzdem berechenbar
    expect(irr.year.pct).toBe(10);
  });

  it('nennt fehlende Kurse, Kurswerte und Abweichungen vom Depotauszug', () => {
    const transactions = [tx('buy', '2024-05-01', WORLD, 1, 10000)];
    const late = computeIrr(
      [depot({ transactions, prices: [price(WORLD, '2025-12-31', 110)] })],
      at2025,
    );
    expect(late.total.pct).not.toBeNull();
    expect(late.year.reason).toBe('Kurs zum 31.12.2024 fehlt: MSCI World.');
    expect(computeIrr([depot({ transactions })], at2025).total.reason).toBe(
      'Kurs zum 31.12.2025 fehlt: MSCI World.',
    );

    const prices = [price(WORLD, '2024-05-01', 100)];
    const statement = [{ date: '2025-06-30', isin: WORLD, quantity: 3 }];
    expect(computeIrr([depot({ transactions, prices, statement })], at2025).year.reason).toBe(
      'Bestand weicht vom Depotauszug vom 30.06.2025 ab: MSCI World.',
    );
    const start = { date: '2025-01-31', positions: [{ isin: WORLD, quantity: 1, costCents: 0 }] };
    expect(computeIrr([depot({ start, prices })], at2025).total.reason).toBe(
      'Kurswert am Startpunkt fehlt: MSCI World.',
    );
  });

  it('liefert ohne Bestand im Jahr nur den Wert seit Beginn', () => {
    const transactions = [
      tx('buy', '2022-01-01', WORLD, 1, 10000),
      tx('sell', '2023-01-01', WORLD, 1, 10700),
    ];
    const { total, year } = computeIrr([depot({ transactions })], at2025);
    expect(total).toMatchObject({ pct: 7, annualized: true, to: '2023-01-01' });
    expect(year).toMatchObject({ pct: null, reason: expect.stringContaining('Keine') });
    expect(computeIrr([], at2025).total.pct).toBeNull();
  });
});
