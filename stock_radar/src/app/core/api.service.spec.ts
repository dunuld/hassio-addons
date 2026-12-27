import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ApiService } from './api.service';

describe('ApiService', () => {
  let api: ApiService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    api = TestBed.inject(ApiService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('ruft den Health-Check relativ zum Ingress-Pfad ab', () => {
    let version: string | undefined;
    api.health().subscribe((res) => (version = res.version));

    const req = http.expectOne('api/health');
    expect(req.request.method).toBe('GET');
    req.flush({ status: 'ok', version: '0.1.0' });
    expect(version).toBe('0.1.0');
  });

  it('spricht alle Endpunkte mit relativen Pfaden an', () => {
    const calls: [() => void, string, string][] = [
      [() => api.status().subscribe(), 'GET', 'api/status'],
      [() => api.scan().subscribe(), 'POST', 'api/scan'],
      [() => api.search('SAP SE').subscribe(), 'GET', 'api/search?q=SAP%20SE'],
      [() => api.watchlist().subscribe(), 'GET', 'api/watchlist'],
      [() => api.addSymbols(['SAP.DE']).subscribe(), 'POST', 'api/watchlist'],
      [() => api.detail('^GDAXI').subscribe(), 'GET', 'api/watchlist/%5EGDAXI'],
      [() => api.removeSymbol('SAP.DE').subscribe(), 'DELETE', 'api/watchlist/SAP.DE'],
      [() => api.alerts().subscribe(), 'GET', 'api/alerts'],
      [() => api.clearAlerts().subscribe(), 'DELETE', 'api/alerts'],
    ];
    for (const [call, method, url] of calls) {
      call();
      const req = http.expectOne((r) => r.urlWithParams === url);
      expect(req.request.method).toBe(method);
      req.flush(null);
    }
  });
});
