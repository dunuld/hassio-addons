import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import type { HomeOfficeYear, MonthReport, MonthReportDay } from '../../../../shared/api-types';
import { clickButton, summary } from '../../../testing/fixtures';
import { localIsoDate } from '../../core/format';
import ExportComponent, { shiftMonth } from './export.component';

function reportDay(date: string, overrides: Partial<MonthReportDay> = {}): MonthReportDay {
  return {
    ...summary(date),
    firstStart: '08:00',
    lastEnd: '17:00',
    breakMinutes: 30,
    ...overrides,
  };
}

function monthReport(month: string): MonthReport {
  return {
    month,
    from: `${month}-01`,
    to: `${month}-30`,
    displayName: 'Alice',
    asOf: `${month}-11`,
    days: [
      reportDay(`${month}-01`, { weekday: 'sun', untracked: true, firstStart: null }),
      reportDay(`${month}-02`, { weekday: 'mon', location: 'home' }),
      reportDay(`${month}-03`, {
        weekday: 'tue',
        lastEnd: '24:30',
        diffMinutes: -45,
      }),
      reportDay(`${month}-04`, {
        weekday: 'wed',
        dayType: 'holiday',
        halfDay: true,
        holidayName: 'Testfeiertag',
        firstStart: null,
        lastEnd: null,
        breakMinutes: 0,
        targetMinutes: 0,
        diffMinutes: 0,
        calc: { ...summary('x').calc, netMinutes: 0 },
      }),
      reportDay(`${month}-11`, { weekday: 'wed', lastEnd: null, running: true }),
    ],
    totals: {
      targetMinutes: 1440,
      netMinutes: 1530,
      diffMinutes: 90,
      homeDays: 1,
      officeDays: 2,
      breakMinutes: 90,
    },
    balanceBeforeMinutes: 60,
    balanceAfterMinutes: -150,
  };
}

const HOME_OFFICE: HomeOfficeYear = {
  year: 2026,
  homeDays: 2,
  officeDays: 5,
  days: [
    { date: '2026-11-02', netMinutes: 510 },
    { date: '2026-11-05', netMinutes: 240 },
  ],
};

describe('shiftMonth', () => {
  it('blättert über Jahresgrenzen', () => {
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-03', 1)).toBe('2026-04');
  });
});

describe('ExportComponent', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<ExportComponent>;
  const today = localIsoDate(new Date());
  const month = today.slice(0, 7);
  const year = today.slice(0, 4);

  const el = () => fixture.nativeElement as HTMLElement;
  const text = () => {
    fixture.detectChanges();
    return (el().textContent ?? '').replace(/\s+/g, ' ');
  };

  function create() {
    TestBed.configureTestingModule({
      imports: [ExportComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ExportComponent);
    fixture.detectChanges();
    http.expectOne(`api/export/month?month=${month}`).flush(monthReport(month));
    http.expectOne(`api/export/home-office?year=${year}`).flush(HOME_OFFICE);
    fixture.detectChanges();
    return fixture.componentInstance;
  }

  afterEach(() => {
    http.verify();
    vi.restoreAllMocks();
  });

  it('zeigt den Monatsbericht mit Kommen/Gehen, Summen und Saldo', () => {
    create();
    const t = text();
    expect(t).toContain('Monatsbericht');
    expect(t).toContain('nicht erfasst');
    expect(t).toContain('🏠 Home Office');
    expect(t).toContain('08:00 17:00 0:308:308:00 +0:30');
    // Über Mitternacht und laufender Tag
    expect(t).toContain('00:30 (+1)');
    expect(t).toContain('läuft');
    expect(t).toContain('-0:45');
    // Halbe Tage mit „½“ (#81)
    expect(t).toContain('½ Feiertag (Testfeiertag)');
    expect(t).toContain('Summe1:3025:3024:00 +1:30');
    expect(t).toContain('Saldo Vormonat+1:00');
    expect(t).toContain('Saldo Monatsende -2:30');
    expect(t).toContain('Home Office / Office1 / 2 Tage');
    const rows = el().querySelectorAll('tbody tr');
    expect([...rows].map((r) => r.classList.contains('quiet'))).toEqual([
      true,
      false,
      false,
      true,
      false,
    ]);
  });

  it('blättert Monat und Jahr', () => {
    const c = create();
    c.shiftMonth(-1);
    const prev = shiftMonth(month, -1);
    http.expectOne(`api/export/month?month=${prev}`).flush(monthReport(prev));
    expect(c.month()).toBe(prev);

    c.shiftYear(1);
    http.expectOne(`api/export/home-office?year=${Number(year) + 1}`).flush({
      ...HOME_OFFICE,
      year: Number(year) + 1,
      homeDays: 1,
      days: HOME_OFFICE.days.slice(0, 1),
    });
    expect(text()).toContain('1 Tag im Home Office');
  });

  it('zeigt die Home-Office-Tage des Jahres', () => {
    create();
    const t = text();
    expect(t).toContain('2 Tage im Home Office (5 im Office)');
    expect(t).toContain('02.11.2026');
    expect(t).toContain('05.11.2026');
  });

  it('druckt über den Druckdialog des Browsers', () => {
    create();
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    clickButton(el(), 'Drucken / PDF');
    expect(print).toHaveBeenCalled();
  });

  it('lädt Tage, Buchungen und Home-Office-Liste als CSV mit BOM herunter', async () => {
    create();
    const blobs: Blob[] = [];
    Object.assign(URL, {
      createObjectURL: vi.fn((b: Blob) => {
        blobs.push(b);
        return 'blob:csv';
      }),
      revokeObjectURL: vi.fn(),
    });
    const linkClick = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);

    clickButton(el(), 'Tage als CSV');
    http
      .expectOne(`api/export/days.csv?from=${month}-01&to=${month}-30`)
      .flush('Datum;Wochentag\r\n');
    clickButton(el(), 'Buchungen als CSV');
    http
      .expectOne(`api/export/bookings.csv?from=${month}-01&to=${month}-30`)
      .flush('﻿Datum;Projekt\r\n');
    clickButton(el(), 'Liste als CSV');
    http.expectOne(`api/export/home-office.csv?year=${year}`).flush('Datum\r\n');

    const names = linkClick.mock.contexts.map((a) => (a as HTMLAnchorElement).download);
    expect(names).toEqual([
      `zeiterfassung-tage-${month}.csv`,
      `zeiterfassung-buchungen-${month}.csv`,
      `zeiterfassung-home-office-${year}.csv`,
    ]);
    // Genau ein BOM – auch wenn die Antwort es schon enthält
    const contents = await Promise.all(blobs.map((b) => b.text()));
    const bytes = await Promise.all(blobs.map(async (b) => new Uint8Array(await b.arrayBuffer())));
    expect(bytes.map((b) => [...b.slice(0, 3)])).toEqual([
      [0xef, 0xbb, 0xbf],
      [0xef, 0xbb, 0xbf],
      [0xef, 0xbb, 0xbf],
    ]);
    expect(contents[1]).not.toContain('﻿﻿');
    expect(blobs[0]!.type).toBe('text/csv;charset=utf-8');
  });

  it('zeigt Fehler beim Laden und beim Export', () => {
    const c = create();
    c.downloadHomeOffice();
    http
      .expectOne(`api/export/home-office.csv?year=${year}`)
      .flush({ error: 'Kaputt' }, { status: 500, statusText: 'x' });
    expect(c.error()).toBe('Kaputt');

    c.shiftMonth(1);
    http
      .expectOne(`api/export/month?month=${shiftMonth(month, 1)}`)
      .flush({ error: 'Bitte zuerst einrichten' }, { status: 409, statusText: 'x' });
    expect(text()).toContain('Bitte zuerst einrichten');
  });
});
