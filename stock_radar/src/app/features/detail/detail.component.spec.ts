import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import type { SymbolDetail } from '../../../../shared/api-types';
import { analysis, entry } from '../../testing-data';
import DetailComponent from './detail.component';

function detail(overrides: Partial<SymbolDetail> = {}): SymbolDetail {
  return {
    entry: entry(),
    history: [
      { date: '2026-12-16', close: 180, volume: 100 },
      { date: '2026-12-17', close: 183, volume: 100 },
      { date: '2026-12-18', close: 185, volume: 100 },
    ],
    sma50: [null, 181, 182],
    sma200: [null, null, 170],
    ...overrides,
  };
}

describe('DetailComponent', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [DetailComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    vi.restoreAllMocks();
  });

  function render(symbol = 'SAP.DE') {
    const fixture = TestBed.createComponent(DetailComponent);
    fixture.componentRef.setInput('symbol', symbol);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    return {
      el,
      component: fixture.componentInstance,
      text: () => {
        fixture.detectChanges();
        return el.textContent ?? '';
      },
    };
  }

  it('zeigt Score, Signale, Kennzahlen und Diagramm', () => {
    const { el, text } = render();
    expect(text()).toContain('Lade');
    http.expectOne('api/watchlist/SAP.DE').flush(detail());
    const t = text();
    expect(t).toContain('SAP SE');
    expect(t).toContain('Starke Chance');
    expect(t).toContain('+12');
    expect(t).toContain('An der 50-Tage-Linie');
    expect(t).toContain('-10');
    expect(t).toContain('1,20×');
    expect(el.querySelectorAll('app-price-chart path')).toHaveLength(3);
    expect(el.querySelector('path.close')?.getAttribute('d')).toMatch(/^M.*L.*L/);
  });

  it('zeigt Fehler, fehlende Analysen und Werte ohne Signale', () => {
    const missing = render('XX');
    http
      .expectOne('api/watchlist/XX')
      .flush({ error: 'Kürzel nicht in der Watchlist' }, { status: 404, statusText: 'x' });
    expect(missing.text()).toContain('Kürzel nicht in der Watchlist');

    const empty = render();
    http.expectOne('api/watchlist/SAP.DE').flush(
      detail({
        entry: entry({ analysis: null, error: 'Yahoo down', exchange: '' }),
        history: [],
      }),
    );
    expect(empty.text()).toContain('Letzter Abruf fehlgeschlagen: Yahoo down');
    expect(empty.text()).toContain('noch keine Analyse');

    const quiet = render();
    http.expectOne('api/watchlist/SAP.DE').flush(
      detail({
        entry: entry({
          analysis: analysis({
            signals: [],
            indicators: { ...analysis().indicators, volumeRatio: null },
          }),
        }),
        history: [{ date: '2026-12-18', close: 1, volume: null }],
      }),
    );
    expect(quiet.text()).toContain('Derzeit kein Signal');
    expect(quiet.text()).toContain('Noch keine Kursdaten');
  });

  it('entfernt den Wert nach Rückfrage', () => {
    const { el, text } = render();
    http.expectOne('api/watchlist/SAP.DE').flush(detail());
    text();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const button = el.querySelector<HTMLButtonElement>('.btn.danger')!;
    button.click();
    http.expectNone('api/watchlist/SAP.DE');

    confirm.mockReturnValue(true);
    button.click();
    http
      .expectOne({ method: 'DELETE', url: 'api/watchlist/SAP.DE' })
      .flush({ error: 'Nein' }, { status: 500, statusText: 'x' });
    expect(text()).toContain('Nein');

    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    button.click();
    http.expectOne({ method: 'DELETE', url: 'api/watchlist/SAP.DE' }).flush(null);
    expect(navigate).toHaveBeenCalledWith(['/']);
  });
});
