import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type {
  ImportResult,
  Schedule,
  UserExport,
  VacationCarryover,
  VacationEntitlement,
} from '../../../../shared/api-types';
import { USER, clickButton, enter } from '../../../testing/fixtures';
import { SessionService } from '../../core/session.service';
import SettingsComponent from './settings.component';

const EXPORT = {
  format: 'time-tracker-export',
  formatVersion: 1,
  exportedAt: '2026-11-11T09:00:00.000Z',
  stamps: [],
} as unknown as UserExport;

const RESULT: ImportResult = {
  user: { ...USER, region: 'NW', openingBalanceMinutes: -30, halfHolidays: true },
  counts: {
    schedules: 1,
    days: 2,
    stamps: 3,
    projects: 1,
    packages: 2,
    bookings: 4,
    vacationEntitlements: 2,
    vacationCarryovers: 1,
  },
};

/** Datei-Input mit gewählter Datei (jsdom erlaubt kein Setzen von `files`). */
function fileInput(content: string | null): HTMLInputElement {
  const input = document.createElement('input');
  input.type = 'file';
  const files = content === null ? [] : [new File([content], 'sicherung.json')];
  Object.defineProperty(input, 'files', { value: files });
  return input;
}

const SCHEDULES: Schedule[] = [
  {
    id: 1,
    validFrom: '2026-11-02',
    weeklyMinutes: 2400,
    workdays: ['mon', 'tue', 'wed', 'thu', 'fri'],
  },
  { id: 2, validFrom: '2027-01-01', weeklyMinutes: 1890, workdays: ['mon', 'tue', 'wed', 'thu'] },
];

const ENTITLEMENTS: VacationEntitlement[] = [
  { id: 1, validFrom: '2026-01-01', daysPerYear: 30 },
  { id: 2, validFrom: '2027-07-01', daysPerYear: 27.5 },
];
const CARRYOVERS: VacationCarryover[] = [{ year: 2026, days: 3.5, expiresOn: '2026-03-31' }];

describe('SettingsComponent', () => {
  let http: HttpTestingController;

  function create(schedules = SCHEDULES, user: typeof USER | null = USER) {
    TestBed.configureTestingModule({
      imports: [SettingsComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    TestBed.inject(SessionService).user.set(user);
    const fixture = TestBed.createComponent(SettingsComponent);
    fixture.detectChanges();
    http.expectOne('api/regions').flush([{ code: 'BY', name: 'Bayern' }]);
    http.expectOne('api/me/schedules').flush(schedules);
    http.expectOne('api/me/vacation/entitlements').flush(ENTITLEMENTS);
    http.expectOne('api/me/vacation/carryovers').flush(CARRYOVERS);
    fixture.detectChanges();
    return fixture;
  }

  afterEach(() => {
    http.verify();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('zeigt Einstellungen und Arbeitszeitmodelle', () => {
    const fixture = create();
    const c = fixture.componentInstance;
    const t = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(c.openingHours).toBe('1,5');
    expect(c.weeklyHours).toBe('31,5');
    expect(c.workdays()).toEqual(['mon', 'tue', 'wed', 'thu']);
    expect(t).toContain('01.01.2027');
    expect(t).toContain('31:30 h');
    expect(t).toContain('7:53 h');
    expect(c.dailyMinutes({ ...SCHEDULES[0]!, workdays: [] })).toBe(0);
    expect(c.dayList(SCHEDULES[1]!)).toBe('Mo, Di, Mi, Do');
  });

  it('funktioniert ohne Benutzer und Modelle', () => {
    const fixture = create([], null);
    expect(fixture.componentInstance.weeklyHours).toBe('40');
  });

  it('speichert persönliche Einstellungen', () => {
    vi.useFakeTimers();
    const fixture = create();
    const c = fixture.componentInstance;
    c.openingHours = 'x';
    c.saveSettings();
    expect(c.error()).toContain('Übertrag');

    c.openingHours = '-3';
    c.openingVacation = '1,3';
    c.saveSettings();
    expect(c.error()).toContain('Resturlaub');
    c.openingVacation = '12,5';
    c.autoBreak = false;
    c.saveSettings();
    const req = http.expectOne('api/me');
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual({
      region: 'BY',
      trackingStart: '2026-11-02',
      openingBalanceMinutes: -180,
      openingVacationDays: 12.5,
      autoBreak: false,
      defaultLocation: 'office',
      halfHolidays: false,
    });
    req.flush({ ...USER, autoBreak: false });
    expect(TestBed.inject(SessionService).user()?.autoBreak).toBe(false);
    expect(c.saved()).toBe(true);
    vi.advanceTimersByTime(3000);
    expect(c.saved()).toBe(false);

    c.saveSettings();
    http
      .expectOne('api/me')
      .flush({ error: 'Unbekanntes Bundesland' }, { status: 400, statusText: 'x' });
    expect(c.error()).toBe('Unbekanntes Bundesland');
  });

  it('legt Arbeitszeitmodelle an und löscht sie', () => {
    const fixture = create();
    const c = fixture.componentInstance;
    c.weeklyHours = '';
    c.addSchedule();
    expect(c.error()).toContain('Wochenstunden');

    c.weeklyHours = '32';
    c.validFrom = '2027-03-01';
    c.toggleDay('thu');
    c.toggleDay('fri');
    c.addSchedule();
    const req = http.expectOne('api/me/schedules');
    expect(req.request.body).toEqual({
      validFrom: '2027-03-01',
      weeklyMinutes: 1920,
      workdays: ['mon', 'tue', 'wed', 'fri'],
    });
    req.flush([
      ...SCHEDULES,
      { id: 3, validFrom: '2027-03-01', weeklyMinutes: 1920, workdays: [] },
    ]);
    expect(c.schedules()).toHaveLength(3);

    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    c.deleteSchedule(SCHEDULES[1]!);
    confirm.mockReturnValue(true);
    c.deleteSchedule(SCHEDULES[1]!);
    http.expectOne('api/me/schedules/2').flush(null);
    expect(c.schedules().map((s) => s.id)).toEqual([1, 3]);

    c.deleteSchedule(SCHEDULES[0]!);
    http
      .expectOne('api/me/schedules/1')
      .flush({ error: 'Das letzte Modell' }, { status: 409, statusText: 'x' });
    expect(c.error()).toBe('Das letzte Modell');
  });

  it('lässt sich vollständig über die Formulare bedienen', async () => {
    const fixture = create();
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const [region, location] = el.querySelectorAll('select');
    const inputs = el.querySelectorAll<HTMLInputElement>('input:not([type=checkbox])');
    enter(region, 'BY');
    enter(location, 'home');
    enter(inputs[0], '2026-12-01');
    enter(inputs[1], '2');
    enter(inputs[2], '8');
    const [autoBreak, halfHolidays] = el.querySelectorAll<HTMLInputElement>('.check input');
    autoBreak!.click();
    // 24.12. und 31.12. als halbe Feiertage (#81)
    expect(halfHolidays!.checked).toBe(false);
    halfHolidays!.click();
    clickButton(el, 'Speichern');
    expect(http.expectOne('api/me').request.body).toEqual({
      region: 'BY',
      trackingStart: '2026-12-01',
      openingBalanceMinutes: 120,
      openingVacationDays: 8,
      autoBreak: false,
      defaultLocation: 'home',
      halfHolidays: true,
    });

    enter(inputs[3], '2027-02-01');
    enter(inputs[4], '30');
    el.querySelectorAll<HTMLInputElement>('.days input')[0]!.click();
    clickButton(el, 'Übernehmen');
    expect(http.expectOne('api/me/schedules').request.body).toEqual({
      validFrom: '2027-02-01',
      weeklyMinutes: 1800,
      workdays: ['tue', 'wed', 'thu'],
    });

    vi.spyOn(window, 'confirm').mockReturnValue(false);
    clickButton(el, 'Löschen');
    expect(window.confirm).toHaveBeenCalled();
  });

  it('zeigt und verwaltet den Urlaubsanspruch', () => {
    const fixture = create();
    const c = fixture.componentInstance;
    const t = ((fixture.nativeElement as HTMLElement).textContent ?? '').replace(/\s+/g, ' ');
    expect(t).toContain('Urlaubskonto');
    expect(t).toContain('27,5');
    expect(t).toContain('31.03.2026');
    expect(c.entitlementDays).toBe('27,5');

    c.entitlementDays = '27,3';
    c.addEntitlement();
    expect(c.error()).toContain('Urlaubstage');

    c.entitlementFrom = '2028-01-01';
    c.entitlementDays = '25';
    c.addEntitlement();
    const req = http.expectOne('api/me/vacation/entitlements');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ validFrom: '2028-01-01', daysPerYear: 25 });
    req.flush([...ENTITLEMENTS, { id: 3, validFrom: '2028-01-01', daysPerYear: 25 }]);
    expect(c.entitlements()).toHaveLength(3);
    expect(c.error()).toBeNull();

    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    c.deleteEntitlement(ENTITLEMENTS[0]!);
    confirm.mockReturnValue(true);
    c.deleteEntitlement(ENTITLEMENTS[0]!);
    http.expectOne('api/me/vacation/entitlements/1').flush(null);
    expect(c.entitlements().map((e) => e.id)).toEqual([2, 3]);
    c.deleteEntitlement(ENTITLEMENTS[1]!);
    http
      .expectOne('api/me/vacation/entitlements/2')
      .flush({ error: 'Nicht gefunden' }, { status: 404, statusText: 'x' });
    expect(c.error()).toBe('Nicht gefunden');
  });

  it('speichert und löscht den Übertrag aus dem Vorjahr', () => {
    const fixture = create();
    const c = fixture.componentInstance;
    c.saveCarryover();
    expect(c.error()).toContain('Übertragstage');

    c.carryoverExpiry = '29.02.';
    c.saveCarryoverExpiry();
    expect(c.error()).toContain('31.03.');
    c.carryoverExpiry = '31.3';
    c.saveCarryoverExpiry();
    const patch = http.expectOne('api/me');
    expect(patch.request.body).toEqual({ carryoverExpiry: '03-31' });
    patch.flush({ ...USER, carryoverExpiry: '03-31' });
    expect(c.carryoverExpiry).toBe('31.03.');
    expect(c.expirySaved()).toBe(true);

    c.carryoverYear = 2027;
    c.onCarryoverYearChange();
    expect(c.carryoverExpires).toBe('2027-03-31');
    c.carryoverDays = '4,5';
    c.saveCarryover();
    let req = http.expectOne('api/me/vacation/carryovers/2027');
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({ days: 4.5, expiresOn: '2027-03-31' });
    req.flush([...CARRYOVERS, { year: 2027, days: 4.5, expiresOn: null }]);
    expect(c.carryovers()).toHaveLength(2);

    // Ohne eingestellten Verfall bleibt das Feld leer.
    c.carryoverExpiry = '';
    c.saveCarryoverExpiry();
    const reset = http.expectOne('api/me');
    expect(reset.request.body).toEqual({ carryoverExpiry: null });
    reset.flush(USER);
    c.carryoverYear = 2028;
    c.onCarryoverYearChange();
    expect(c.carryoverExpires).toBe('');
    c.saveCarryover();
    req = http.expectOne('api/me/vacation/carryovers/2028');
    expect(req.request.body).toEqual({ days: 4.5, expiresOn: null });
    req.flush({ error: 'Übertrag ungültig' }, { status: 400, statusText: 'x' });
    expect(c.error()).toBe('Übertrag ungültig');

    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    c.deleteCarryover(CARRYOVERS[0]!);
    confirm.mockReturnValue(true);
    c.deleteCarryover(CARRYOVERS[0]!);
    http.expectOne('api/me/vacation/carryovers/2026').flush(null);
    expect(c.carryovers().map((x) => x.year)).toEqual([2027]);
    c.deleteCarryover(CARRYOVERS[0]!);
    http
      .expectOne('api/me/vacation/carryovers/2026')
      .flush({ error: 'Übertrag nicht gefunden' }, { status: 404, statusText: 'x' });
    expect(c.error()).toBe('Übertrag nicht gefunden');
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('verfällt nicht');
  });

  it('exportiert alle Daten als JSON-Datei', () => {
    const fixture = create();
    const el = fixture.nativeElement as HTMLElement;
    const createUrl = vi.fn(() => 'blob:sicherung');
    const revokeUrl = vi.fn();
    Object.assign(URL, { createObjectURL: createUrl, revokeObjectURL: revokeUrl });
    const linkClick = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);

    clickButton(el, 'Exportieren');
    http.expectOne('api/me/export').flush(EXPORT);
    const link = linkClick.mock.contexts[0] as HTMLAnchorElement | undefined;
    expect(createUrl).toHaveBeenCalledWith(expect.any(Blob));
    expect(link?.download).toBe('zeiterfassung-2026-11-11.json');
    expect(link?.href).toBe('blob:sicherung');
    expect(revokeUrl).toHaveBeenCalledWith('blob:sicherung');

    fixture.componentInstance.exportData();
    http
      .expectOne('api/me/export')
      .flush({ error: 'Bitte zuerst einrichten' }, { status: 409, statusText: 'x' });
    expect(fixture.componentInstance.error()).toBe('Bitte zuerst einrichten');
  });

  it('importiert eine Sicherung nach Rückfrage und übernimmt die Einstellungen', async () => {
    const fixture = create();
    const c = fixture.componentInstance;
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);

    await c.importFile(fileInput(null));
    await c.importFile(fileInput('{kaputt'));
    expect(c.error()).toContain('keine gültige JSON-Datensicherung');

    await c.importFile(fileInput(JSON.stringify(EXPORT)));
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('„sicherung.json“ ersetzen?'));
    http.expectNone('api/me/import');

    confirm.mockReturnValue(true);
    await c.importFile(fileInput(JSON.stringify(EXPORT)));
    expect(c.error()).toBeNull();
    expect(c.busy()).toBe(true);
    const req = http.expectOne('api/me/import');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual(EXPORT);
    req.flush(RESULT);
    http.expectOne('api/me/schedules').flush([SCHEDULES[0]]);
    http.expectOne('api/me/vacation/entitlements').flush([]);
    http.expectOne('api/me/vacation/carryovers').flush([]);
    expect(c.entitlements()).toEqual([]);
    expect(c.busy()).toBe(false);
    expect(TestBed.inject(SessionService).user()?.region).toBe('NW');
    expect(c.region).toBe('NW');
    expect(c.openingHours).toBe('-0,5');
    expect(c.halfHolidays).toBe(true);
    expect(c.schedules()).toHaveLength(1);
    expect(c.restored()).toBe(
      'Wiederhergestellt: 3 Stempel, 4 Buchungen, 2 Tage, 1 Projekte mit 2 Arbeitspaketen, ' +
        '1 Arbeitszeitmodelle, 2 Urlaubsansprüche, 1 Urlaubsüberträge.',
    );
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Wiederhergestellt');

    await c.importFile(fileInput(JSON.stringify(EXPORT)));
    expect(c.restored()).toBeNull();
    http
      .expectOne('api/me/import')
      .flush(
        { error: 'Stempel 1: Gehen muss nach Kommen liegen' },
        { status: 400, statusText: 'x' },
      );
    expect(c.error()).toBe('Stempel 1: Gehen muss nach Kommen liegen');
    expect(c.busy()).toBe(false);
  });

  it('öffnet über „Importieren“ die Dateiauswahl', async () => {
    const fixture = create();
    const el = fixture.nativeElement as HTMLElement;
    const input = el.querySelector<HTMLInputElement>('input[type=file]')!;
    const click = vi.spyOn(input, 'click').mockImplementation(() => undefined);
    clickButton(el, 'Importieren');
    expect(click).toHaveBeenCalled();

    const importFile = vi.spyOn(fixture.componentInstance, 'importFile');
    input.dispatchEvent(new Event('change'));
    expect(importFile).toHaveBeenCalledWith(input);
    await importFile.mock.results[0]!.value;
  });
});
