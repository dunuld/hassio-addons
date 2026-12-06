import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { routes } from '../app.routes';
import { SettingsService, settingsResolver } from './settings.service';

describe('SettingsService', () => {
  let httpMock: HttpTestingController;
  let service: SettingsService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    httpMock = TestBed.inject(HttpTestingController);
    service = TestBed.inject(SettingsService);
  });

  afterEach(() => httpMock.verify());

  it('nutzt bis zum Laden den aktuellen Monat', () => {
    expect(service.initialMonth()).toBe('current');
    expect(service.initialYearMonth(new Date(2026, 0, 15))).toEqual({ year: 2026, month: 1 });
  });

  it('lädt die Einstellungen nur einmal und speichert sie zwischen', async () => {
    const first = service.load();
    const second = service.load();
    httpMock.expectOne('api/settings').flush({ initialMonth: 'previous' });
    expect(await first).toEqual({ initialMonth: 'previous' });
    expect(await second).toEqual({ initialMonth: 'previous' });
    expect(await service.load()).toEqual({ initialMonth: 'previous' });
    httpMock.expectNone('api/settings');
    expect(service.initialYearMonth(new Date(2026, 0, 15))).toEqual({ year: 2025, month: 12 });
  });

  it('fällt bei Fehlern auf die Standardwerte zurück und versucht es später erneut', async () => {
    const failed = service.load();
    httpMock.expectOne('api/settings').error(new ProgressEvent('error'));
    expect(await failed).toEqual({ initialMonth: 'current' });

    const retry = service.load();
    httpMock.expectOne('api/settings').flush({ initialMonth: 'previous' });
    expect(await retry).toEqual({ initialMonth: 'previous' });
  });

  it('speichert Änderungen per PUT und aktualisiert den Zwischenspeicher', async () => {
    const update = service.update({ initialMonth: 'previous' });
    const req = httpMock.expectOne('api/settings');
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({ initialMonth: 'previous' });
    req.flush({ initialMonth: 'previous' });
    await update;
    expect(service.initialMonth()).toBe('previous');
    expect(await service.load()).toEqual({ initialMonth: 'previous' });
    httpMock.expectNone('api/settings');
  });

  it('Übersicht, Transaktionen, Verlauf und Jahr warten per Resolver auf die Einstellungen', () => {
    const withResolver = routes
      .filter((r) => r.resolve?.['settings'] === settingsResolver)
      .map((r) => r.path);
    expect(withResolver).toEqual(['', 'transactions', 'trend', 'year']);
  });
});
