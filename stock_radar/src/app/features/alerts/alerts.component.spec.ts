import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import AlertsComponent from './alerts.component';

describe('AlertsComponent', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [AlertsComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    vi.restoreAllMocks();
  });

  function render() {
    const fixture = TestBed.createComponent(AlertsComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    return {
      el,
      text: () => {
        fixture.detectChanges();
        return el.textContent ?? '';
      },
    };
  }

  it('listet Meldungen und leert den Verlauf nach Rückfrage', () => {
    const { el, text } = render();
    http.expectOne('api/alerts').flush([
      {
        id: 1,
        symbol: 'SAP.DE',
        name: 'SAP SE',
        date: '2026-12-18',
        createdAt: '2026-12-18T13:00:00Z',
        score: 82,
        price: 185,
        currency: 'EUR',
        signals: ['Golden Cross'],
      },
    ]);
    expect(text()).toContain('Börsentag 18.12.2026');
    expect(text()).toContain('Golden Cross');
    expect(text()).toContain('185,00 EUR');

    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const button = el.querySelector<HTMLButtonElement>('.btn.danger')!;
    button.click();
    http.expectNone('api/alerts');
    confirm.mockReturnValue(true);
    button.click();
    http
      .expectOne({ method: 'DELETE', url: 'api/alerts' })
      .flush({ error: 'Gesperrt' }, { status: 500, statusText: 'x' });
    expect(text()).toContain('Gesperrt');
    button.click();
    http.expectOne({ method: 'DELETE', url: 'api/alerts' }).flush(null);
    expect(text()).toContain('Noch keine Meldungen');
  });

  it('zeigt Ladefehler', () => {
    const { text } = render();
    http.expectOne('api/alerts').flush({ error: 'Kaputt' }, { status: 500, statusText: 'x' });
    expect(text()).toContain('Kaputt');
  });
});
