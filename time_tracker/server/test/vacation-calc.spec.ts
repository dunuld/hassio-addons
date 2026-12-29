import { describe, expect, it } from 'vitest';
import {
  formatDays,
  roundHalfDays,
  vacationAccount,
  vacationDayValue,
  yearlyEntitlement,
} from '../../shared/time-calc.js';

const use = (...dates: string[]) => dates.map((date) => ({ date, days: 1 }));

describe('Urlaub: Tageswert', () => {
  it('zählt Urlaub nur an Arbeitstagen ohne Feiertag', () => {
    expect(vacationDayValue('vacation', true, false)).toBe(1);
    expect(vacationDayValue('vacation', false, false)).toBe(0);
    expect(vacationDayValue('vacation', true, true)).toBe(0);
    expect(vacationDayValue('work', true, false)).toBe(0);
    expect(vacationDayValue('flex', true, false)).toBe(0);
  });

  it('zählt halbe Urlaubstage und Urlaub an halben Feiertagen mit 0,5 (#81)', () => {
    expect(vacationDayValue('vacation', true, false, { halfDay: true })).toBe(0.5);
    expect(vacationDayValue('vacation', true, false, { halfHoliday: true })).toBe(0.5);
    expect(vacationDayValue('vacation', true, false, { halfDay: true, halfHoliday: true })).toBe(
      0.5,
    );
    expect(vacationDayValue('vacation', false, false, { halfDay: true })).toBe(0);
    expect(vacationDayValue('vacation', true, true, { halfHoliday: true })).toBe(0);
    expect(vacationDayValue('flex', true, false, { halfDay: true })).toBe(0);
  });

  it('rundet auf halbe Tage und formatiert deutsch', () => {
    expect(roundHalfDays(24.667)).toBe(24.5);
    expect(roundHalfDays(24.75)).toBe(25);
    expect(roundHalfDays(27.4)).toBe(27.5);
    expect(formatDays(27.5)).toBe('27,5');
    expect(formatDays(3)).toBe('3');
    expect(formatDays(-1.5)).toBe('-1,5');
  });
});

describe('Urlaub: Jahresanspruch', () => {
  it('ergibt den vollen Jahresurlaub, wenn er das ganze Jahr gilt', () => {
    expect(yearlyEntitlement([{ validFrom: '2020-01-01', daysPerYear: 30 }], 2026)).toBe(30);
    expect(yearlyEntitlement([{ validFrom: '2026-01-01', daysPerYear: 27.5 }], 2026)).toBe(27.5);
    expect(yearlyEntitlement([], 2026)).toBe(0);
  });

  it('rechnet unterjährige Änderungen anteilig nach Monaten (Stand am Monatsletzten)', () => {
    const list = [
      { validFrom: '2026-01-01', daysPerYear: 30 },
      { validFrom: '2026-07-01', daysPerYear: 20 },
    ];
    // 6 × 30/12 + 6 × 20/12 = 25
    expect(yearlyEntitlement(list, 2026)).toBe(25);
    expect(yearlyEntitlement(list, 2027)).toBe(20);
    expect(yearlyEntitlement(list, 2025)).toBe(0);
    // Gültig ab Monatsmitte zählt für den ganzen Monat: 7 × 27/12 + 5 × 20/12 = 24,08 → 24
    expect(
      yearlyEntitlement(
        [
          { validFrom: '2026-01-01', daysPerYear: 27 },
          { validFrom: '2026-08-15', daysPerYear: 20 },
        ],
        2026,
      ),
    ).toBe(24);
    // 6 × 28/12 + 6 × 25,5/12 = 26,75 → 27
    expect(
      yearlyEntitlement(
        [
          { validFrom: '2026-01-01', daysPerYear: 28 },
          { validFrom: '2026-07-01', daysPerYear: 25.5 },
        ],
        2026,
      ),
    ).toBe(27);
    // Beginn im Laufe des Jahres: nur Monate ab Gültigkeit (Juni–Dezember = 7/12)
    expect(yearlyEntitlement([{ validFrom: '2026-06-10', daysPerYear: 30 }], 2026)).toBe(17.5);
  });
});

describe('Urlaub: Konto', () => {
  const base = { year: 2026, asOf: '2026-05-10', entitlementDays: 30 };

  it('zählt genommen (bis heute) und geplant (danach)', () => {
    const account = vacationAccount({
      ...base,
      carryover: null,
      uses: use('2026-05-11', '2026-02-02', '2026-05-10'),
    });
    expect(account).toEqual({
      year: 2026,
      asOf: '2026-05-10',
      entitlementDays: 30,
      openingFrom: null,
      carryoverDays: 0,
      carryoverExpiresOn: null,
      carryoverExpiredDays: 0,
      carryoverOpenDays: 0,
      takenDays: 2,
      plannedDays: 1,
      remainingDays: 27,
    });
  });

  it('verbraucht zuerst den Übertrag; Rest verfällt nach dem Verfallsdatum', () => {
    const account = vacationAccount({
      ...base,
      carryover: { days: 5, expiresOn: '2026-03-31' },
      uses: use('2026-03-30', '2026-03-31', '2026-04-01', '2026-06-01'),
    });
    expect(account).toMatchObject({
      carryoverDays: 5,
      carryoverExpiresOn: '2026-03-31',
      carryoverExpiredDays: 3,
      carryoverOpenDays: 0,
      takenDays: 3,
      plannedDays: 1,
      // 30 + 5 − 3 verfallen − 3 genommen − 1 geplant
      remainingDays: 28,
    });
  });

  it('zeigt vor dem Verfallsdatum den noch offenen Übertrag', () => {
    const account = vacationAccount({
      ...base,
      asOf: '2026-02-01',
      carryover: { days: 5, expiresOn: '2026-03-31' },
      // geplant: 2 Tage vor dem Verfall, 1 Tag danach (zählt gegen den Jahresanspruch)
      uses: use('2026-03-02', '2026-03-03', '2026-04-07'),
    });
    expect(account).toMatchObject({
      carryoverExpiredDays: 0,
      carryoverOpenDays: 3,
      takenDays: 0,
      plannedDays: 3,
      remainingDays: 32,
    });
  });

  it('lässt Übertrag ohne Verfallsdatum nie verfallen', () => {
    const account = vacationAccount({
      ...base,
      asOf: '2026-12-31',
      carryover: { days: 2, expiresOn: null },
      uses: use('2026-11-02'),
    });
    expect(account).toMatchObject({
      carryoverExpiredDays: 0,
      carryoverOpenDays: 1,
      remainingDays: 31,
    });
  });

  it('rechnet mit halben Tagen (vorbereitet für halbe Urlaubstage)', () => {
    const account = vacationAccount({
      ...base,
      carryover: { days: 1, expiresOn: '2026-03-31' },
      uses: [
        { date: '2026-03-02', days: 0.5 },
        { date: '2026-04-02', days: 0.5 },
      ],
    });
    expect(account).toMatchObject({
      carryoverExpiredDays: 0.5,
      takenDays: 1,
      remainingDays: 29.5,
    });
  });

  it('kann negativ werden, wenn mehr Urlaub geplant ist als vorhanden', () => {
    const uses = Array.from({ length: 3 }, (_, i) => ({ date: `2026-08-0${i + 3}`, days: 1 }));
    expect(
      vacationAccount({ ...base, entitlementDays: 2, carryover: null, uses }).remainingDays,
    ).toBe(-1);
  });
});
