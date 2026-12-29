/** Testdaten für die Frontend-Specs. */
import type {
  DatedBooking,
  DayDetail,
  DaySummary,
  Project,
  ProjectReport,
  SummaryResponse,
  User,
  VacationAccount,
} from '../../shared/api-types';

export const USER: User = {
  id: 'alice',
  displayName: 'Alice',
  region: 'BY',
  trackingStart: '2026-11-02',
  openingBalanceMinutes: 90,
  openingVacationDays: null,
  carryoverExpiry: null,
  autoBreak: true,
  defaultLocation: 'office',
  halfHolidays: false,
};

export function summary(date: string, overrides: Partial<DaySummary> = {}): DaySummary {
  return {
    date,
    weekday: 'tue',
    dayType: 'work',
    dayTypeManual: false,
    halfDay: false,
    holidayName: null,
    halfHoliday: false,
    location: 'office',
    note: null,
    untracked: false,
    running: false,
    calc: {
      grossMinutes: 540,
      breakTakenMinutes: 30,
      breakRequiredMinutes: 30,
      breakDeductedMinutes: 0,
      netMinutes: 510,
      warnings: [],
    },
    targetMinutes: 480,
    diffMinutes: 30,
    distributableQuarters: 34,
    bookedQuarters: 30,
    ...overrides,
  };
}

export function day(date: string, overrides: Partial<DayDetail> = {}): DayDetail {
  return {
    ...summary(date),
    stamps: [
      { id: 1, start: '08:00', end: '12:00' },
      { id: 2, start: '12:30', end: '17:00' },
    ],
    bookings: [
      {
        id: 5,
        workPackageId: 11,
        workPackageName: 'Konzept',
        workPackageCode: 'AP-12',
        projectId: 10,
        projectName: 'Projekt Alpha',
        projectCode: 'P1',
        quarters: 30,
        comment: 'Abstimmung',
      },
    ],
    previousDayOpen: null,
    ...overrides,
  };
}

export const PROJECTS: Project[] = [
  {
    id: 10,
    code: 'P1',
    name: 'Projekt Alpha',
    active: true,
    bookedQuarters: 30,
    packages: [
      {
        id: 11,
        projectId: 10,
        code: 'AP-12',
        name: 'Konzept',
        active: true,
        budgetQuarters: 20,
        bookedQuarters: 30,
      },
      {
        id: 12,
        projectId: 10,
        code: null,
        name: 'Alt',
        active: false,
        budgetQuarters: null,
        bookedQuarters: 0,
      },
    ],
  },
  { id: 20, code: null, name: 'Archiv', active: false, bookedQuarters: 0, packages: [] },
];

export function monthSummary(): SummaryResponse {
  return {
    from: '2026-11-01',
    to: '2026-11-03',
    days: [
      summary('2026-11-01', {
        weekday: 'sun',
        dayType: 'holiday',
        holidayName: 'Allerheiligen',
        targetMinutes: 0,
        diffMinutes: 0,
        calc: { ...summary('x').calc, netMinutes: 0, warnings: [] },
        distributableQuarters: 0,
        bookedQuarters: 0,
        untracked: true,
      }),
      summary('2026-11-02', {
        weekday: 'mon',
        dayType: 'vacation',
        dayTypeManual: true,
        diffMinutes: -60,
        location: 'home',
        bookedQuarters: 40,
        calc: { ...summary('x').calc, warnings: ['OVER_10H', 'MISSING_END'] },
      }),
      summary('2026-11-03', { running: true, bookedQuarters: 34 }),
    ],
    totals: { targetMinutes: 960, netMinutes: 1020, diffMinutes: -30, homeDays: 1, officeDays: 3 },
  };
}

export function vacationAccount(overrides: Partial<VacationAccount> = {}): VacationAccount {
  return {
    year: 2026,
    asOf: '2026-11-10',
    entitlementDays: 30,
    carryoverDays: 2.5,
    carryoverExpiresOn: '2026-03-31',
    carryoverExpiredDays: 0.5,
    openingFrom: null,
    carryoverOpenDays: 0,
    takenDays: 21,
    plannedDays: 3,
    remainingDays: 8,
    ...overrides,
  };
}

/** Setzt einen Wert wie per Tastatur/Auswahl und löst die passenden DOM-Events aus. */
export function enter(el: Element | null | undefined, value: string): void {
  const input = el as HTMLInputElement | HTMLSelectElement;
  input.value = value;
  input.dispatchEvent(new Event('input'));
  input.dispatchEvent(new Event('change'));
  input.dispatchEvent(new Event('blur'));
}

/** Klickt den ersten Button, dessen Text `label` enthält. */
export function clickButton(root: HTMLElement, label: string): void {
  const button = [...root.querySelectorAll('button')].find((b) => b.textContent?.includes(label));
  if (!button) throw new Error(`Button „${label}“ nicht gefunden`);
  button.click();
}

export function projectReport(): ProjectReport {
  return {
    from: '2026-11-01',
    to: '2026-11-30',
    asOf: '2026-11-11',
    totalQuarters: 40,
    projects: [
      {
        id: 10,
        code: 'P1',
        name: 'Projekt Alpha',
        active: true,
        quarters: 30,
        packages: [
          {
            id: 11,
            projectId: 10,
            code: 'AP-12',
            name: 'Konzept',
            active: true,
            quarters: 30,
            budgetQuarters: 80,
            bookedQuarters: 50,
            remainingQuarters: 30,
            forecast: {
              firstBookingDate: '2026-10-01',
              quartersPerWeek: 10,
              exhaustedOn: '2026-12-02',
            },
          },
          {
            id: 12,
            projectId: 10,
            code: null,
            name: 'Alt',
            active: false,
            quarters: 0,
            budgetQuarters: 8,
            bookedQuarters: 12,
            remainingQuarters: -4,
            forecast: { firstBookingDate: '2026-01-05', quartersPerWeek: 0.5, exhaustedOn: null },
          },
          {
            id: 13,
            projectId: 10,
            code: null,
            name: 'Neu',
            active: true,
            quarters: 0,
            budgetQuarters: 20,
            bookedQuarters: 0,
            remainingQuarters: 20,
            forecast: null,
          },
        ],
      },
      {
        id: 20,
        code: null,
        name: 'Betrieb',
        active: true,
        quarters: 10,
        packages: [
          {
            id: 21,
            projectId: 20,
            code: null,
            name: 'Support',
            active: true,
            quarters: 10,
            budgetQuarters: null,
            bookedQuarters: 10,
            remainingQuarters: null,
            forecast: null,
          },
        ],
      },
      { id: 30, code: null, name: 'Leer', active: true, quarters: 0, packages: [] },
    ],
  };
}

export const REPORT_BOOKINGS: DatedBooking[] = [
  { ...day('2026-11-03').bookings[0]!, date: '2026-11-03' },
  { ...day('2026-11-04').bookings[0]!, id: 6, comment: null, quarters: 4, date: '2026-11-04' },
];
