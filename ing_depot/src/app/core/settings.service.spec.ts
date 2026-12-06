import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { referenceMonth, SettingsService, yearOptions } from './settings.service';

describe('referenceMonth', () => {
  it('nimmt beim aktuellen Monat den Monat von heute', () => {
    expect(referenceMonth('current', new Date(2026, 0, 15))).toEqual({ year: 2026, month: 1 });
    expect(referenceMonth('current', new Date(2026, 11, 31))).toEqual({ year: 2026, month: 12 });
  });

  it('nimmt beim letzten Monat den Vormonat – im Januar den Dezember des Vorjahres', () => {
    expect(referenceMonth('previous', new Date(2026, 0, 1))).toEqual({ year: 2025, month: 12 });
    expect(referenceMonth('previous', new Date(2026, 1, 28))).toEqual({ year: 2026, month: 1 });
    expect(referenceMonth('previous', new Date(2026, 2, 31))).toEqual({ year: 2026, month: 2 });
    expect(referenceMonth('previous', new Date(2026, 11, 6))).toEqual({ year: 2026, month: 11 });
  });
});

describe('yearOptions', () => {
  it('ergänzt das angezeigte Jahr, falls es fehlt', () => {
    expect(yearOptions([2026, 2024], 2026)).toEqual([2026, 2024]);
    expect(yearOptions([2026, 2024], 2025)).toEqual([2026, 2025, 2024]);
    expect(yearOptions([2026], 2025)).toEqual([2026, 2025]);
  });
});

describe('SettingsService', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2027, 0, 10));
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    vi.useRealTimers();
  });

  it('lädt die Einstellungen und leitet daraus Bezugsmonat und Startjahr ab', () => {
    const service = TestBed.inject(SettingsService);
    expect(service.settings()).toBeNull();
    expect(service.reference()).toBeNull();
    expect(service.initialYear()).toBeUndefined();

    http.expectOne('api/settings').flush({ initialMonth: 'previous' });
    expect(service.reference()).toEqual({ year: 2026, month: 12 });
    expect(service.initialYear()).toBe(2026);
  });

  it('überlässt beim aktuellen Monat das Jahr dem Server', () => {
    const service = TestBed.inject(SettingsService);
    http.expectOne('api/settings').flush({ initialMonth: 'current' });
    expect(service.reference()).toEqual({ year: 2027, month: 1 });
    expect(service.initialYear()).toBeUndefined();
  });

  it('nimmt bei einem Ladefehler den Standard und meldet den Fehler', () => {
    const service = TestBed.inject(SettingsService);
    http
      .expectOne('api/settings')
      .flush({ error: 'Kaputt' }, { status: 500, statusText: 'Server Error' });
    expect(service.settings()).toEqual({ initialMonth: 'current' });
    expect(service.error()).toBe('Kaputt');
  });

  it('speichert Änderungen und übernimmt die Antwort', () => {
    const service = TestBed.inject(SettingsService);
    http.expectOne('api/settings').flush({ initialMonth: 'current' });

    let result: unknown;
    service.save({ initialMonth: 'previous' }).subscribe((s) => (result = s));
    const req = http.expectOne('api/settings');
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({ initialMonth: 'previous' });
    req.flush({ initialMonth: 'previous' });
    expect(result).toEqual({ initialMonth: 'previous' });
    expect(service.settings()).toEqual({ initialMonth: 'previous' });
    expect(service.initialYear()).toBe(2026);
  });
});
