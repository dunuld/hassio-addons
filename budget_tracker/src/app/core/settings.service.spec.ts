import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { routes } from '../app.routes';
import { AccountService } from './account.service';
import { SettingsService, settingsResolver } from './settings.service';

describe('SettingsService', () => {
  let httpMock: HttpTestingController;
  let service: SettingsService;

  beforeEach(() => {
    localStorage.clear();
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
    expect(await first).toEqual({ initialMonth: 'previous', defaultAccountId: null });
    expect(await second).toEqual({ initialMonth: 'previous', defaultAccountId: null });
    expect(await service.load()).toEqual({ initialMonth: 'previous', defaultAccountId: null });
    httpMock.expectNone('api/settings');
    expect(service.initialYearMonth(new Date(2026, 0, 15))).toEqual({ year: 2025, month: 12 });
  });

  it('fällt bei Fehlern auf die Standardwerte zurück und versucht es später erneut', async () => {
    const failed = service.load();
    httpMock.expectOne('api/settings').error(new ProgressEvent('error'));
    expect(await failed).toEqual({ initialMonth: 'current', defaultAccountId: null });

    const retry = service.load();
    httpMock.expectOne('api/settings').flush({ initialMonth: 'previous' });
    expect(await retry).toEqual({ initialMonth: 'previous', defaultAccountId: null });
  });

  it('speichert Änderungen per PUT und aktualisiert den Zwischenspeicher', async () => {
    const update = service.update({ initialMonth: 'previous' });
    const req = httpMock.expectOne('api/settings');
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({ initialMonth: 'previous' });
    req.flush({ initialMonth: 'previous', defaultAccountId: null });
    await update;
    expect(service.initialMonth()).toBe('previous');
    expect(await service.load()).toEqual({ initialMonth: 'previous', defaultAccountId: null });
    httpMock.expectNone('api/settings');
  });

  it('belegt die Kontoauswahl beim ersten Laden mit dem Standardkonto vor', async () => {
    const accounts = TestBed.inject(AccountService);
    accounts.select(1); // im Browser gemerkte Auswahl
    const load = service.load();
    httpMock.expectOne('api/settings').flush({ initialMonth: 'current', defaultAccountId: 3 });
    await load;
    expect(service.defaultAccountId()).toBe(3);
    expect(accounts.selectedId()).toBe(3);

    // Wechsel innerhalb der Sitzung bleibt bestehen, auch wenn eine Ansicht erneut lädt
    accounts.select(null);
    await service.load();
    expect(accounts.selectedId()).toBeNull();
  });

  it('lässt die gemerkte Auswahl ohne Standardkonto unverändert', async () => {
    const accounts = TestBed.inject(AccountService);
    accounts.select(2);
    const load = service.load();
    httpMock.expectOne('api/settings').flush({ initialMonth: 'current', defaultAccountId: null });
    await load;
    expect(accounts.selectedId()).toBe(2);
  });

  it('übernimmt ein neu gewähltes Standardkonto sofort, „kein Standard“ nicht', async () => {
    const accounts = TestBed.inject(AccountService);
    const set = service.update({ defaultAccountId: 4 });
    httpMock.expectOne('api/settings').flush({ initialMonth: 'current', defaultAccountId: 4 });
    await set;
    expect(accounts.selectedId()).toBe(4);

    const clear = service.update({ defaultAccountId: null });
    httpMock.expectOne('api/settings').flush({ initialMonth: 'current', defaultAccountId: null });
    await clear;
    expect(accounts.selectedId()).toBe(4);

    // Andere Einstellungen ändern die Auswahl nicht
    accounts.select(null);
    const month = service.update({ initialMonth: 'previous' });
    httpMock.expectOne('api/settings').flush({ initialMonth: 'previous', defaultAccountId: 4 });
    await month;
    expect(accounts.selectedId()).toBeNull();
  });

  it('Übersicht, Transaktionen, Verlauf und Jahr warten per Resolver auf die Einstellungen', () => {
    const withResolver = routes
      .filter((r) => r.resolve?.['settings'] === settingsResolver)
      .map((r) => r.path);
    expect(withResolver).toEqual(['', 'transactions', 'trend', 'year']);
  });
});
