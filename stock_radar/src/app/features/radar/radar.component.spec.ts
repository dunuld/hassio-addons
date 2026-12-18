import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { entry, status } from '../../testing-data';
import RadarComponent, { POLL_MS } from './radar.component';

describe('RadarComponent', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [RadarComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    vi.useRealTimers();
  });

  function render() {
    const fixture = TestBed.createComponent(RadarComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const text = (): string => {
      fixture.detectChanges();
      return el.textContent ?? '';
    };
    return { fixture, el, text, component: fixture.componentInstance };
  }

  const flushLoad = (entries = [entry()], s = status()) => {
    http.expectOne('api/watchlist').flush(entries);
    http.expectOne('api/status').flush(s);
  };

  it('zeigt die Watchlist mit Score, Kennzahlen und Signalen', () => {
    const { el, text } = render();
    expect(text()).toContain('Lade Watchlist');
    flushLoad([
      entry(),
      entry({ symbol: 'NEW.DE', name: 'Neu AG', analysis: null, error: null }),
      entry({ symbol: 'ERR.DE', name: 'Fehler AG', analysis: null, error: 'Kürzel unbekannt' }),
    ]);
    const t = text();
    expect(t).toContain('3 Werte beobachtet · 1 mit Score ab 70');
    expect(t).toContain('SAP SE');
    expect(t).toContain('185,00 EUR');
    expect(t).toContain('+0,90 %');
    expect(t).toContain('Rücksetzer');
    expect(t).toContain('Noch nicht geprüft');
    expect(t).toContain('Kürzel unbekannt');
    expect(el.querySelector('.score.strong')?.textContent?.trim()).toBe('78');
  });

  it('zeigt Hinweise bei leerer Watchlist und Fehlern', () => {
    const { text } = render();
    flushLoad(
      [entry({ analysis: { ...entry().analysis!, signals: [] } })],
      status({ lastError: '1 von 1 Abrufen fehlgeschlagen' }),
    );
    expect(text()).toContain('keine');
    expect(text()).toContain('1 von 1 Abrufen fehlgeschlagen');

    const second = render();
    http.expectOne('api/watchlist').flush([]);
    http.expectOne('api/status').flush(null, { status: 500, statusText: 'Fehler' });
    expect(second.text()).toContain('Die Watchlist ist noch leer');

    const third = render();
    http.expectOne('api/watchlist').flush({ error: 'DB kaputt' }, { status: 500, statusText: 'x' });
    http.expectOne('api/status').flush(status());
    expect(third.text()).toContain('DB kaputt');
  });

  it('sucht Werte und fügt Treffer hinzu', () => {
    const { component, text, el } = render();
    flushLoad();
    component.search();
    http.expectNone('api/search');

    component.query.set('SAP');
    component.search();
    http.expectOne('api/search?q=SAP').flush([
      { symbol: 'SAP.DE', name: 'SAP SE', exchange: 'XETRA', type: 'Aktie' },
      { symbol: 'SAP', name: 'SAP ADR', exchange: 'NYSE', type: 'Aktie' },
    ]);
    expect(text()).toContain('in der Watchlist');
    const button = [...el.querySelectorAll<HTMLButtonElement>('.results button')];
    expect(button).toHaveLength(1);
    button[0]!.click();
    const req = http.expectOne('api/watchlist');
    expect(req.request.body).toEqual({ symbols: ['SAP'] });
    req.flush({
      added: [entry({ symbol: 'SAP' })],
      rejected: [{ symbol: 'X', reason: 'Ungültig' }],
    });
    flushLoad();
    expect(text()).toContain('Hinzugefügt: SAP. Nicht übernommen: X (Ungültig).');
    expect(component.query()).toBe('');
    expect(component.results()).toBeNull();
  });

  it('übernimmt Kürzel direkt und meldet Fehler', () => {
    const { component, text } = render();
    flushLoad();
    component.query.set('  ');
    component.addTyped();
    http.expectNone('api/watchlist');

    component.query.set('SAP.DE, aapl; MSFT');
    component.addTyped();
    const req = http.expectOne('api/watchlist');
    expect(req.request.body).toEqual({ symbols: ['SAP.DE', 'aapl', 'MSFT'] });
    req.flush({ error: 'Zu viele' }, { status: 400, statusText: 'x' });
    expect(text()).toContain('Zu viele');

    component.query.set('xyz');
    component.search();
    http.expectOne('api/search?q=xyz').flush([]);
    expect(text()).toContain('Keine Treffer');
    component.search();
    http
      .expectOne('api/search?q=xyz')
      .flush({ error: 'Yahoo down' }, { status: 502, statusText: 'x' });
    expect(text()).toContain('Yahoo down');
  });

  it('startet eine Prüfung und lädt nach dem Ende neu', () => {
    vi.useFakeTimers();
    const { component, text } = render();
    flushLoad();
    component.scanNow();
    http.expectOne('api/scan').flush(status({ running: true }));
    expect(text()).toContain('Prüfung läuft');

    vi.advanceTimersByTime(POLL_MS);
    http.expectOne('api/status').flush(status({ running: true }));
    vi.advanceTimersByTime(POLL_MS);
    http.expectOne('api/status').flush(status());
    http.expectOne('api/watchlist').flush([entry({ name: 'SAP neu' })]);
    expect(text()).toContain('SAP neu');

    component.scanNow();
    http.expectOne('api/scan').flush({ error: 'Nein' }, { status: 500, statusText: 'x' });
    expect(text()).toContain('Nein');
  });

  it('öffnet die Detailansicht', () => {
    const { el, text } = render();
    flushLoad();
    text();
    const router = TestBed.inject(Router);
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    (el.querySelector('tbody tr') as HTMLElement).click();
    expect(navigate).toHaveBeenCalledWith(['/wert', 'SAP.DE']);
  });
});
