import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { REPORT_BOOKINGS, enter, projectReport } from '../../../testing/fixtures';
import { localIsoDate } from '../../core/format';
import ReportComponent, { periodRange, periodTitle } from './report.component';

describe('periodRange / periodTitle', () => {
  it('bestimmt Woche, Monat, Quartal und Jahr', () => {
    expect(periodRange('week', '2026-11-11')).toEqual({ from: '2026-11-09', to: '2026-11-15' });
    expect(periodRange('month', '2026-02-11')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(periodRange('quarter', '2026-11-11')).toEqual({ from: '2026-10-01', to: '2026-12-31' });
    expect(periodRange('year', '2026-11-11')).toEqual({ from: '2026-01-01', to: '2026-12-31' });
  });

  it('benennt den Zeitraum', () => {
    expect(periodTitle('month', periodRange('month', '2026-11-11'))).toBe('November 2026');
    expect(periodTitle('quarter', periodRange('quarter', '2026-02-01'))).toBe('Q1 2026');
    expect(periodTitle('quarter', periodRange('quarter', '2026-11-11'))).toBe('Q4 2026');
    expect(periodTitle('year', periodRange('year', '2026-11-11'))).toBe('2026');
    expect(periodTitle('week', periodRange('week', '2026-11-11'))).toBe('09.11.2026 – 15.11.2026');
    expect(periodTitle('custom', { from: '2026-01-15', to: '2026-03-01' })).toBe(
      '15.01.2026 – 01.03.2026',
    );
  });
});

describe('ReportComponent', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<ReportComponent>;
  const month = periodRange('month', localIsoDate(new Date()));

  const el = () => fixture.nativeElement as HTMLElement;
  // Tabellenzellen folgen ohne Leerzeichen aufeinander (z. B. „7,50 h75 %“)
  const text = () => {
    fixture.detectChanges();
    return (el().textContent ?? '').replace(/\s+/g, ' ');
  };
  const expectReport = (from: string, to: string) =>
    http.expectOne(`api/report?from=${from}&to=${to}`);

  function create() {
    TestBed.configureTestingModule({
      imports: [ReportComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ReportComponent);
    fixture.detectChanges();
    expectReport(month.from, month.to).flush(projectReport());
    fixture.detectChanges();
    return fixture.componentInstance;
  }

  afterEach(() => http.verify());

  it('zeigt Summen, Anteile und Balken je Projekt und Arbeitspaket', () => {
    const c = create();
    const t = text();
    expect(t).toContain('Projekt Alpha');
    expect(t).toContain('7,50 h75 %');
    expect(t).toContain('Support 2,50 h25 %');
    expect(t).toContain('Gesamt10,00 h100 %');
    // ohne Buchungen im Zeitraum nicht in der Tabelle
    expect(c.rows().map((p) => p.name)).toEqual(['Projekt Alpha', 'Betrieb']);
    expect(c.rows()[0]!.packages.map((p) => p.name)).toEqual(['Konzept']);
    const bars = el().querySelectorAll<HTMLElement>('.bar-col .bar span');
    expect([...bars].map((b) => b.style.width)).toEqual(['75%', '75%', '25%', '25%']);
    expect(c.share(0)).toBe(0);
  });

  it('zeigt Budget, Verbrauch, Rest und Prognose', () => {
    const c = create();
    let t = text();
    expect(c.budgets().map((b) => b.pkg.name)).toEqual(['Konzept', 'Neu']);
    expect(t).toContain('Budgets (gesamt, Stand 11.11.2026)');
    expect(t).toContain('20,00 h12,50 h 7,50 h 2,50 h/Woche aufgebraucht ca. 02.12.2026');
    expect(t).toContain('noch keine Buchungen');
    expect(c.usage(c.budgets()[0]!.pkg)).toBe(63);

    const report = projectReport();
    report.projects[0]!.packages[1]!.quarters = 2;
    c.report.set(report);
    t = text();
    expect(t).toContain('-1,00 h');
    expect(t).toContain('aufgebraucht');
    expect(el().querySelector('.bar span.over')).not.toBeNull();

    c.report.set({ ...report, projects: [] });
    expect(text()).toContain('Keine Buchungen in diesem Zeitraum');
    expect(el().querySelector('.budget-title')).toBeNull();
  });

  it('wechselt Zeitraumart und blättert', () => {
    const c = create();
    c.anchor.set('2026-11-11');
    c.setKind('week');
    expectReport('2026-11-09', '2026-11-15').flush(projectReport());
    c.setKind('week');
    c.shift(1);
    expectReport('2026-11-16', '2026-11-22').flush(projectReport());
    c.setKind('quarter');
    expectReport('2026-10-01', '2026-12-31').flush(projectReport());
    expect(text()).toContain('Q4 2026');
    c.shift(-1);
    expectReport('2026-07-01', '2026-09-30').flush(projectReport());
    c.setKind('year');
    expectReport('2026-01-01', '2026-12-31').flush(projectReport());

    // Schaltflächen und Pfeile der Oberfläche
    const buttons = [...el().querySelectorAll<HTMLButtonElement>('.segmented button')];
    expect(buttons.map((b) => b.textContent?.trim())).toEqual([
      'Woche',
      'Monat',
      'Quartal',
      'Jahr',
      'Frei',
    ]);
    buttons[1]!.click();
    expectReport('2026-09-01', '2026-09-30').flush(projectReport());
    el().querySelector<HTMLButtonElement>('[aria-label="Nächster Zeitraum"]')!.click();
    expectReport('2026-10-01', '2026-10-31').flush(projectReport());
    el().querySelector<HTMLButtonElement>('[aria-label="Vorheriger Zeitraum"]')!.click();
    expectReport('2026-09-01', '2026-09-30').flush(projectReport());
    expect(text()).toContain('September 2026');
  });

  it('wertet einen freien Zeitraum aus', async () => {
    const c = create();
    c.anchor.set('2026-11-11');
    c.setKind('custom');
    expectReport('2026-11-01', '2026-11-30').flush(projectReport());
    fixture.detectChanges();
    await fixture.whenStable();

    enter(el().querySelector('[aria-label="Von"]'), '2026-01-15');
    expectReport('2026-01-15', '2026-11-30').flush(projectReport());
    expect(text()).toContain('Projekt Alpha');

    c.customTo = '2026-01-01';
    c.applyCustom();
    expect(c.error()).toBe('Das Ende muss nach dem Beginn liegen');
    c.customTo = '';
    c.applyCustom();
    c.customTo = '2026-03-01';
    c.applyCustom();
    expectReport('2026-01-15', '2026-03-01').flush(projectReport());
    expect(c.error()).toBeNull();

    // zurück zu einem festen Zeitraum ab dem Beginn des freien Zeitraums
    c.setKind('month');
    expectReport('2026-01-01', '2026-01-31').flush(projectReport());
  });

  it('zeigt die einzelnen Buchungen mit Kommentar', () => {
    const c = create();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const bookingsUrl = `api/report/bookings?from=${month.from}&to=${month.to}`;

    el().querySelector<HTMLElement>('tr.package')!.click();
    expect(text()).toContain('Lade');
    http.expectOne(`${bookingsUrl}&packageId=11`).flush(REPORT_BOOKINGS);
    let t = text();
    expect(t).toContain('Buchungen: P1 Projekt Alpha › AP-12 Konzept');
    expect(t).toContain('AP-12 Konzept7,50 hAbstimmung');
    expect(t).toContain('1,00 h–');
    expect(el().querySelector('tr.package.selected')).not.toBeNull();

    el().querySelector<HTMLButtonElement>('.booking-list .link')!.click();
    expect(navigate).toHaveBeenCalledWith(['day', '2026-11-03']);
    c.openDay(c.today);
    expect(navigate).toHaveBeenCalledWith(['']);

    // erneuter Klick schließt den Drill-down
    el().querySelector<HTMLElement>('tr.package')!.click();
    expect(c.selection()).toBeNull();

    el().querySelector<HTMLElement>('tr.project')!.click();
    http.expectOne(`${bookingsUrl}&projectId=10`).flush([]);
    t = text();
    expect(t).toContain('Keine Buchungen.');
    el().querySelector<HTMLButtonElement>('.details .btn')!.click();
    expect(text()).not.toContain('Buchungen: ');

    c.selectPackage(c.rows()[1]!, c.rows()[1]!.packages[0]!);
    http.expectOne(`${bookingsUrl}&packageId=21`).flush({}, { status: 500, statusText: 'x' });
    expect(c.error()).toBe('Buchungen konnten nicht geladen werden');
  });

  it('zeigt Fehler beim Laden', () => {
    const c = create();
    c.load();
    expectReport(month.from, month.to).flush(
      { error: 'Zeitraum zu lang' },
      { status: 400, statusText: 'x' },
    );
    expect(text()).toContain('Zeitraum zu lang');
    expect(c.selection()).toBeNull();
  });
});
