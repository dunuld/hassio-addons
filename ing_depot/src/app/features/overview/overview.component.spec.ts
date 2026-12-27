import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type {
  Overview,
  Position,
  PriceUpdateStatus,
  ValueHistory,
} from '../../../../shared/api-types';
import { depotFixture, flushDepots, flushSettings } from '../../testing';
import OverviewComponent from './overview.component';

const position: Position = {
  isin: 'IE00B4L5Y983',
  name: 'MSCI World',
  quantity: 5,
  costCents: 30250,
  costSource: 'transactions',
  costPrice: null,
  startDepotId: null,
  price: 80,
  priceDate: '2026-06-30',
  priceSource: 'manual',
  priceAgeDays: 1,
  priceStale: false,
  priceCheck: null,
  priceEntity: null,
  onlinePrices: true,
  priceSymbol: null,
  resolvedSymbol: 'IWDA.L',
  valueCents: 40000,
  gainCents: 9750,
  gainPct: 32.23,
  ytdGainCents: -2850,
  ytdGainPct: -2.5,
  ytdBaseCents: 114000,
  realizedCents: 23250,
  dividendsNetCents: 750,
};

function overview(patch: Partial<Overview> = {}): Overview {
  return {
    year: 2026,
    depotId: null,
    startDate: null,
    periodStart: '2026-01-01',
    years: [2026, 2025],
    asOf: '2026-07-01',
    investedGrossCents: 60500,
    investedNetCents: -43500,
    feesCents: 1500,
    realizedCents: 23250,
    dividendsGrossCents: 1000,
    dividendsNetCents: 750,
    taxesCents: 3250,
    valueCents: 40000,
    costCents: 30250,
    gainCents: 9750,
    gainPct: 32.23,
    ytdGainCents: -2850,
    ytdGainPct: -2.5,
    irr: {
      total: { pct: 6.52, annualized: true, from: '2025-03-01', to: '2026-07-01', reason: null },
      year: { pct: -1.2, annualized: false, from: '2025-12-31', to: '2026-07-01', reason: null },
    },
    exemptionCents: 100000,
    exemptionUsedCents: 24250,
    advanceLumpSumCents: 0,
    positions: [position],
    monthly: Array.from({ length: 12 }, (_, i) => ({
      month: i + 1,
      investedCents: i === 1 ? 60500 : 0,
      dividendsNetCents: i === 5 ? 750 : 0,
      realizedCents: 0,
    })),
    warnings: ['Es fehlt ein Startbestand.'],
    ...patch,
  };
}

/** Vergleich ohne Leerraum – Zellen und Elemente grenzen im DOM ohne Abstand aneinander. */
const sq = (text: string): string => text.replace(/\s+/g, '');

describe('OverviewComponent', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [OverviewComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    // Der Verlauf wird nach jeder Übersicht geladen – nur eigene Tests prüfen ihn
    http.match((req) => req.url === 'api/value-history');
    http.verify();
    localStorage.clear();
  });

  const priceStatus = (patch: Partial<PriceUpdateStatus> = {}): PriceUpdateStatus => ({
    mode: 'daily',
    intervalMinutes: 15,
    running: false,
    lastRunAt: '2026-11-27T21:30:00.000Z',
    lastUpdated: 3,
    lastErrors: [],
    ...patch,
  });

  function render(
    data: Overview | null = overview(),
    status: PriceUpdateStatus | null = priceStatus(),
  ) {
    const fixture = TestBed.createComponent(OverviewComponent);
    fixture.detectChanges();
    flushDepots(http);
    flushSettings(http);
    fixture.detectChanges();
    const statusReq = http.expectOne('api/prices/status');
    if (status) statusReq.flush(status);
    else statusReq.flush(null, { status: 500, statusText: 'Server Error' });
    if (data) {
      http.expectOne('api/overview').flush(data);
      fixture.detectChanges();
    }
    const el = fixture.nativeElement as HTMLElement;
    const text = () => {
      fixture.detectChanges();
      return (el.textContent ?? '').replace(/\s+/g, '');
    };
    return { fixture, el, text, component: fixture.componentInstance };
  }

  it('zeigt den internen Zinsfuß im Jahr und darunter seit Beginn', () => {
    const { text } = render();
    expect(text()).toContain(
      sq('Interner Zinsfuß -1,20 % 2026 Gesamt: +6,52 % pro Jahr seit 01.03.2025'),
    );
  });

  it('kennzeichnet kurze Zeiträume und begründet fehlende Werte', () => {
    const { text, component } = render();
    const none = { pct: null, annualized: false, from: null, to: null };
    const short = { ...overview().irr.year, pct: 5, from: '2026-05-01' };
    component.overview.set(
      overview({ irr: { total: short, year: { ...none, reason: 'Kurs fehlt: MSCI World.' } } }),
    );
    expect(text()).toContain(
      sq(
        'Interner Zinsfuß – 2026: Kurs fehlt: MSCI World. ' +
          'Gesamt: +5,00 % seit 01.05.2026, nicht aufs Jahr hochgerechnet',
      ),
    );

    const missing = { ...none, reason: 'Käufe fehlen: MSCI World.' };
    component.overview.set(overview({ irr: { total: missing, year: overview().irr.year } }));
    expect(text()).toContain(
      sq('Interner Zinsfuß -1,20 % 2026 Gesamt: – (Käufe fehlen: MSCI World.)'),
    );

    component.overview.set(overview({ irr: { total: missing, year: missing } }));
    expect(text()).toContain(
      sq('Interner Zinsfuß – 2026: Käufe fehlen: MSCI World. Gesamt: – Depotwert'),
    );
  });

  it('zeigt Kennzahlen, Hinweise, Monatsverlauf und Positionen', () => {
    const { el, text } = render();
    expect(text()).toContain(sq('Investiert 2026 605,00 €'));
    expect(text()).toContain(sq('netto -435,00 € nach Verkäufen'));
    expect(text()).toContain(sq('Realisierte Gewinne +232,50 €'));
    expect(text()).toContain(sq('Dividenden ausgezahlt 7,50 €'));
    expect(text()).toContain(sq('Kursgewinn seit 01.01. -28,50 € -2,50 %'));
    expect(text()).toContain(sq('Kursgewinn seit Kauf +97,50 € +32,23 %'));
    expect(text()).toContain(sq('Freistellungsauftrag: 242,50 € von 1.000,00 €'));
    expect(el.querySelector('.alert.warning')?.textContent).toContain('Startbestand');
    expect(el.querySelectorAll('.bar-group')).toHaveLength(12);
    expect(el.querySelectorAll<HTMLElement>('.bar.invested')[1]!.style.height).toBe('100%');
    expect(el.querySelectorAll<HTMLElement>('.bar.dividends')[5]!.style.height).toBe('1%');
    expect(text()).toContain(sq('MSCI World IE00B4L5Y983'));
    expect(text()).toContain(sq('30.06.2026 · manuell'));
    expect(text()).toContain(sq('Einstand 302,50 € aus Abrechnungen'));
    expect(el.querySelector('.tile-value.neg')).toBeTruthy();
  });

  it('nennt Vorabpauschalen nur, wenn es welche gibt', () => {
    const { text } = render();
    expect(text()).not.toContain('Vorabpauschalen');
  });

  it('zeigt die Vorabpauschalen des Jahres in der Fußzeile', () => {
    const { text } = render(overview({ advanceLumpSumCents: 1234 }));
    expect(text()).toContain(sq('Vorabpauschalen: 12,34 €'));
  });

  it('zeigt einen Hinweis für ein leeres Depot', () => {
    const { el, text } = render(
      overview({ positions: [], years: [2026], investedGrossCents: 0, exemptionCents: 0 }),
    );
    expect(text()).toContain(sq('Noch keine Daten vorhanden'));
    expect(el.querySelector('.tiles')).toBeNull();
  });

  it('blendet Monatsverlauf und Freistellungsauftrag aus, wenn nichts vorliegt', () => {
    const { el, text, component } = render(
      overview({
        positions: [],
        exemptionCents: 0,
        monthly: overview().monthly.map((m) => ({ ...m, investedCents: 0, dividendsNetCents: 0 })),
      }),
    );
    expect(el.querySelector('.bars')).toBeNull();
    expect(text()).not.toContain(sq('Freistellungsauftrag'));
    expect(text()).toContain(sq('Keine Positionen in diesem Jahr'));
    expect(component.sourceLabel({ ...position, priceSource: null })).toBe('');
  });

  it('wechselt das Jahr', () => {
    const { el, text } = render();
    const select = el.querySelector('select')!;
    select.value = '2025';
    select.dispatchEvent(new Event('change'));
    http.expectOne('api/overview?year=2025').flush(overview({ year: 2025, asOf: '2025-12-31' }));
    expect(text()).toContain(sq('Investiert 2025'));
    expect(text()).toContain(sq('Stand 31.12.2025'));
  });

  describe('Zeitraum beim Öffnen', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(2027, 0, 10));
    });
    afterEach(() => vi.useRealTimers());

    it('lädt erst nach den Einstellungen und öffnet bei „Letzter Monat“ im Januar das Vorjahr', () => {
      const fixture = TestBed.createComponent(OverviewComponent);
      fixture.detectChanges();
      flushDepots(http);
      http.expectOne('api/prices/status').flush(priceStatus());
      fixture.detectChanges();
      // Ohne Einstellungen keine Übersicht – sonst sähe man kurz das laufende Jahr
      expect(http.match((req) => req.url === 'api/overview')).toHaveLength(0);

      flushSettings(http, { initialMonth: 'previous' });
      fixture.detectChanges();
      http
        .expectOne('api/overview?year=2026')
        .flush(overview({ year: 2026, years: [2027, 2026, 2025] }));
      fixture.detectChanges();
      const el = fixture.nativeElement as HTMLElement;
      expect(el.querySelector<HTMLSelectElement>('.year-select select')!.value).toBe('2026');
      // Bezugsmonat Dezember 2026 ist im Monatsverlauf markiert
      const groups = [...el.querySelectorAll('.bar-group')];
      expect(groups.map((g) => g.classList.contains('reference'))).toEqual(
        Array.from({ length: 12 }, (_, i) => i === 11),
      );
      expect(groups[11]!.getAttribute('title')).toBe('Bezugsmonat');
    });

    it('lädt bei „Aktueller Monat“ wie bisher ohne Jahr und markiert nur im Bezugsjahr', () => {
      const { el, text } = render(overview({ year: 2027, years: [2027, 2026] }));
      expect(el.querySelectorAll('.bar-group.reference')).toHaveLength(1);
      expect(el.querySelectorAll('.bar-group')[0]!.classList).toContain('reference');

      const select = el.querySelector<HTMLSelectElement>('.year-select select')!;
      select.value = '2026';
      select.dispatchEvent(new Event('change'));
      http.expectOne('api/overview?year=2026').flush(overview({ year: 2026 }));
      expect(text()).toContain(sq('Investiert 2026'));
      expect(el.querySelectorAll('.bar-group.reference')).toHaveLength(0);
    });

    it('bietet ein Jahr ohne Daten trotzdem in der Auswahl an', () => {
      const { el } = render(overview({ year: 2026, years: [2027] }));
      const select = el.querySelector<HTMLSelectElement>('.year-select select')!;
      expect([...select.options].map((o) => o.value)).toEqual(['2027', '2026']);
      expect(select.value).toBe('2026');
    });
  });

  it('zeigt Ladefehler an', () => {
    const { text } = render(null);
    expect(text()).toContain(sq('Lade …'));
    http
      .expectOne('api/overview')
      .flush({ error: 'Kaputt' }, { status: 500, statusText: 'Server Error' });
    expect(text()).toContain(sq('Kaputt'));
  });

  it('speichert einen manuellen Kurs und die Kurs-Entität', () => {
    const { el, component, fixture } = render();
    el.querySelector<HTMLButtonElement>('td.actions button')!.click();
    fixture.detectChanges();
    expect(el.querySelector('.edit-row')).toBeTruthy();

    component.priceInput = 'abc';
    component.save(position);
    fixture.detectChanges();
    expect(el.querySelector('.form-error')?.textContent).toContain('gültigen Kurs');

    component.priceInput = '82,50';
    component.entityInput = ' sensor.msci_world ';
    component.save(position);
    const put = http.expectOne('api/securities/IE00B4L5Y983');
    expect(put.request.body).toEqual({ priceEntity: 'sensor.msci_world' });
    put.flush(null);
    const post = http.expectOne('api/securities/IE00B4L5Y983/prices');
    expect(post.request.body).toEqual({ price: 82.5 });
    post.flush(null);
    http.expectOne('api/overview?year=2026').flush(overview());
    fixture.detectChanges();
    expect(el.querySelector('.edit-row')).toBeNull();
  });

  it('speichert nur den Kurs bzw. nur die Entität und zeigt Serverfehler', () => {
    const { component } = render();

    component.edit(position);
    component.priceInput = '90';
    component.save(position);
    http.expectOne('api/securities/IE00B4L5Y983/prices').flush(null);
    http.expectOne('api/overview?year=2026').flush(overview());

    const withEntity = { ...position, priceEntity: 'sensor.alt' };
    component.edit(withEntity);
    expect(component.entityInput).toBe('sensor.alt');
    component.entityInput = '';
    component.save(withEntity);
    const put = http.expectOne('api/securities/IE00B4L5Y983');
    expect(put.request.body).toEqual({ priceEntity: null });
    put.flush(null);
    http.expectOne('api/overview?year=2026').flush(overview());

    component.edit(position);
    component.priceInput = '90';
    component.save(position);
    http
      .expectOne('api/securities/IE00B4L5Y983/prices')
      .flush({ error: 'Ungültig' }, { status: 400, statusText: 'Bad Request' });
    expect(component.editError()).toBe('Ungültig');
    component.cancelEdit();
    expect(component.editing()).toBeNull();
  });

  it('benennt den Zeitraum nach dem Startpunkt, wenn er im Jahr liegt', () => {
    const { text } = render(
      overview({
        periodStart: '2026-03-31',
        startDate: '2026-03-31',
        positions: [{ ...position, costSource: 'start', startDepotId: 2 }],
      }),
    );
    expect(text()).toContain(sq('Einstand teils Kurswert am Startpunkt 31.03.2026'));
    expect(text()).toContain(sq('Investiert seit 31.03.2026 605,00 €'));
    expect(text()).toContain(sq('Kursgewinn seit 31.03.2026'));
    expect(text()).toContain(sq('Seit 31.03.2026'));
  });

  it('zeigt die Depot-Auswahl bei mehreren Depots und lädt je Depot', () => {
    const fixture = TestBed.createComponent(OverviewComponent);
    fixture.detectChanges();
    flushDepots(http, [
      depotFixture(),
      depotFixture({
        id: 2,
        number: '9876543210',
        label: 'Gemeinschaft',
        displayName: 'Gemeinschaft',
      }),
    ]);
    flushSettings(http);
    fixture.detectChanges();
    http.expectOne('api/prices/status').flush(priceStatus());
    http.expectOne('api/overview').flush(overview());
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const select = el.querySelector<HTMLSelectElement>('app-depot-select select')!;
    expect([...select.options].map((o) => o.textContent?.trim())).toEqual([
      'Alle Depots',
      'Depot 1234567890',
      'Gemeinschaft',
    ]);

    select.value = '2';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    http.expectOne('api/overview?year=2026&depot=2').flush(overview({ depotId: 2 }));
    expect(localStorage.getItem('ing-depot-selected')).toBe('2');

    select.value = '';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    http.expectOne('api/overview?year=2026').flush(overview());
    expect(localStorage.getItem('ing-depot-selected')).toBeNull();
  });

  it('zeigt den Stand der Online-Kurse samt Hinweisen', () => {
    const { el, text } = render(
      overview(),
      priceStatus({ lastErrors: ['Microsoft: Kein Kürzel', 'World: Status 429'] }),
    );
    expect(text()).toContain(sq('Online-Kurse (Yahoo Finance): täglich nach Börsenschluss'));
    expect(text()).toContain(sq('(3 Kurse)'));
    expect(text()).toMatch(/zuletzt27\.11\.2026,\d{2}:\d{2}Uhr/); // Ortszeit des Browsers;
    expect(el.querySelector('.price-errors summary')?.textContent).toContain(
      '2 Hinweise zum letzten Abruf',
    );
    expect(el.querySelectorAll('.price-errors li')).toHaveLength(2);
  });

  it('beschreibt die Zeitpläne und blendet die Statuszeile bei Fehlern aus', () => {
    const { component } = render(overview(), null);
    expect(component.priceStatus()).toBeNull();
    expect(component.scheduleLabel(priceStatus({ mode: 'intraday', intervalMinutes: 30 }))).toBe(
      'alle 30 Minuten während der Handelszeit',
    );
    expect(component.scheduleLabel(priceStatus({ mode: 'off' }))).toBe('nur auf Abruf');
    expect(component.lastRunLabel(priceStatus({ lastRunAt: null }))).toBe('noch nicht abgerufen');
  });

  it('zeigt einen Hinweis und eine einzelne Meldung korrekt an', () => {
    const { el, text } = render(
      overview(),
      priceStatus({ lastRunAt: null, lastUpdated: 1, lastErrors: ['Nur einer'] }),
    );
    expect(text()).toContain(sq('noch nicht abgerufen'));
    expect(text()).not.toContain(sq('(1 Kurs)'));
    expect(el.querySelector('.price-errors summary')?.textContent).toContain('1 Hinweis zum');
  });

  it('aktualisiert die Kurse auf Knopfdruck und lädt die Übersicht neu', () => {
    const { el, fixture, text } = render(overview(), priceStatus({ lastUpdated: 1 }));
    expect(text()).toContain(sq('(1 Kurs)'));
    const button = el.querySelector<HTMLButtonElement>('.price-status button')!;
    button.click();
    fixture.detectChanges();
    expect(button.disabled).toBe(true);
    expect(button.textContent).toContain('Rufe ab');
    http.expectOne('api/prices/refresh').flush(priceStatus({ lastUpdated: 5 }));
    http.expectOne('api/overview?year=2026').flush(overview());
    expect(text()).toContain(sq('(5 Kurse)'));
    expect(button.disabled).toBe(false);

    button.click();
    http
      .expectOne('api/prices/refresh')
      .flush({ error: 'Kaputt' }, { status: 500, statusText: 'Server Error' });
    expect(text()).toContain('Kaputt');
  });

  it('speichert Online-Abruf und Yahoo-Kürzel einer Position', () => {
    const { el, component, fixture } = render();
    component.edit(position);
    fixture.detectChanges();
    const symbol = el.querySelector<HTMLInputElement>('input[name=symbol]')!;
    expect(symbol.placeholder).toBe('IWDA.L');

    component.symbolInput = ' EUNL.DE ';
    component.onlineInput = false;
    component.save(position);
    const put = http.expectOne('api/securities/IE00B4L5Y983');
    expect(put.request.body).toEqual({ priceSymbol: 'EUNL.DE', onlinePrices: false });
    put.flush(null);
    http.expectOne('api/overview?year=2026').flush(overview());

    // Unverändert: keine Anfrage an die Wertpapier-Einstellungen
    component.edit({ ...position, priceSymbol: 'EUNL.DE', resolvedSymbol: null });
    expect(component.symbolInput).toBe('EUNL.DE');
    component.save({ ...position, priceSymbol: 'EUNL.DE' });
    http.expectNone('api/securities/IE00B4L5Y983');
    http.expectOne('api/overview?year=2026').flush(overview());
    fixture.detectChanges();
    expect(el.querySelector('.edit-row')).toBeNull();
  });

  it('hebt veraltete Kurse hervor und nennt die mögliche Ursache', () => {
    const stale = { ...position, priceStale: true, priceAgeDays: 7 };
    const { el, component } = render(
      overview({ positions: [stale, { ...position, isin: 'DE0005190003' }] }),
    );
    const dates = el.querySelectorAll<HTMLElement>('.price-date');
    expect(dates[0]!.classList).toContain('stale');
    expect(dates[0]!.title).toContain('7 Börsentage alt');
    expect(dates[0]!.title).toContain('IWDA.L keinen aktuellen Kurs');
    expect(dates[1]!.classList).not.toContain('stale');
    expect(dates[1]!.title).toBe('');

    expect(component.priceDateTitle({ ...stale, resolvedSymbol: null })).toContain(
      'kein Yahoo-Kürzel gefunden',
    );
    expect(component.priceDateTitle({ ...stale, priceSymbol: 'ABC.SG' })).toContain(
      'ABC.SG (Börse Stuttgart)',
    );
    expect(component.priceDateTitle({ ...stale, onlinePrices: false })).toContain('abgeschaltet');
  });

  it('weist auf ein womöglich falsches Kürzel hin', () => {
    const check = {
      date: '2026-06-30',
      documentPrice: 80,
      onlinePrice: 90,
      deviationPct: 12.5,
    };
    const { el, component } = render(
      overview({ positions: [{ ...position, priceSource: 'yahoo', priceCheck: check }] }),
    );
    const hint = el.querySelector<HTMLElement>('.price-check')!;
    expect(hint.textContent).toContain('Kürzel prüfen');
    expect(hint.title).toContain('Online-Kurs am 30.06.2026');
    expect(sq(hint.title)).toContain(sq('Depotauszug 80,00 € (+12,50 %)'));
    expect(hint.title).toContain('Das Kürzel IWDA.L passt vermutlich nicht');
    expect(
      component.priceCheckTitle({ ...position, resolvedSymbol: null, priceCheck: check }),
    ).toContain('Das Kürzel passt');
    expect(component.priceCheckTitle(position)).toBe('');
  });

  it('kennzeichnet die Herkunft des Einstands', () => {
    const { el, text } = render(
      overview({
        startDate: '2025-12-31',
        positions: [
          { ...position, costSource: 'start', startDepotId: 2 },
          {
            ...position,
            isin: 'US5949181045',
            costSource: 'manual',
            costPrice: 250,
            startDepotId: 2,
          },
        ],
      }),
    );
    expect(text()).toContain(sq('Kurswert Startpunkt'));
    expect(text()).toContain(sq('Einstand 302,50 € manuell'));
    const open = el.querySelector<HTMLElement>('.cost-source.open')!;
    expect(open.title).toContain('ING-App');
    expect(el.querySelectorAll('.cost-source.open')).toHaveLength(1);

    // Ohne offenen Startpunkt-Einstand entfällt der Hinweis in der Kachel
    const { text: done } = render(
      overview({ startDate: '2025-12-31', positions: [{ ...position, costSource: 'manual' }] }),
    );
    expect(done()).not.toContain(sq('Einstand teils Kurswert'));
  });

  it('trägt den Einstandskurs für Positionen aus dem Startpunkt ein und setzt ihn zurück', () => {
    const fromStart: Position = { ...position, costSource: 'start', startDepotId: 2 };
    const { el, component, fixture } = render(overview({ positions: [fromStart] }));
    component.edit(fromStart);
    fixture.detectChanges();
    expect(el.querySelector('input[name=cost]')).toBeTruthy();
    expect(component.costInput).toBe('');

    component.costInput = '0';
    component.save(fromStart);
    expect(component.editError()).toContain('gültigen Einstandskurs');

    component.costInput = '98,765';
    component.save(fromStart);
    const put = http.expectOne('api/depots/2/cost-prices/IE00B4L5Y983');
    expect(put.request.method).toBe('PUT');
    expect(put.request.body).toEqual({ price: 98.765 });
    put.flush(null);
    http.expectOne('api/overview?year=2026').flush(overview());

    // Bestehender Wert wird vorbelegt; leeres Feld setzt ihn zurück
    const manual: Position = { ...fromStart, costSource: 'manual', costPrice: 1234.5 };
    component.edit(manual);
    expect(component.costInput).toBe('1234,5');
    component.save(manual);
    http.expectNone('api/depots/2/cost-prices/IE00B4L5Y983');
    http.expectOne('api/overview?year=2026').flush(overview());

    component.edit(manual);
    component.costInput = ' ';
    component.priceInput = '90';
    component.save(manual);
    http.expectOne('api/securities/IE00B4L5Y983/prices').flush(null);
    const reset = http.expectOne('api/depots/2/cost-prices/IE00B4L5Y983');
    expect(reset.request.body).toEqual({ price: null });
    reset.flush({ error: 'Nicht erlaubt' }, { status: 400, statusText: 'Bad Request' });
    expect(component.editError()).toBe('Nicht erlaubt');
  });

  it('verlangt bei mehrdeutigem Startpunkt die Wahl eines Depots', () => {
    const ambiguous: Position = { ...position, costSource: 'start', startDepotId: null };
    const { el, component, fixture } = render(overview({ positions: [ambiguous] }));
    component.edit(ambiguous);
    fixture.detectChanges();
    expect(el.querySelector('input[name=cost]')).toBeNull();
    expect(el.querySelector('.edit-row')?.textContent).toContain('einzelnes Depot wählen');
  });

  describe('Verlauf des Depotwerts', () => {
    const history = (patch: Partial<ValueHistory> = {}): ValueHistory => ({
      depotId: null,
      range: 'year',
      year: 2026,
      interval: 'day',
      points: [
        { date: '2026-02-02', valueCents: 60000, costCents: 60500 },
        { date: '2026-04-01', valueCents: 45000, costCents: 60500 },
        { date: '2026-07-01', valueCents: 40000, costCents: 30250 },
      ],
      ...patch,
    });

    it('zeigt den Verlauf des Jahres samt investiertem Kapital', () => {
      const { el, text, fixture } = render();
      http.expectOne('api/value-history?year=2026').flush(history());
      fixture.detectChanges();
      expect(text()).toContain(sq('Depotwert 2026'));
      expect(el.querySelector('app-value-chart')).toBeTruthy();
      expect(el.querySelector('path.line.cost')).toBeTruthy();
      expect(text()).toContain(sq('01.07.2026 Depotwert 400,00 € Investiert 302,50 €'));
      expect(text()).toContain(sq('Werte je Börsentag'));

      // Zweite Linie ausblenden
      const toggle = el.querySelector<HTMLInputElement>('.history input[type=checkbox]')!;
      toggle.checked = false;
      toggle.dispatchEvent(new Event('change'));
      fixture.detectChanges();
      expect(el.querySelector('path.line.cost')).toBeNull();
      expect(text()).not.toContain('Investiert302,50');
    });

    it('wechselt zur gesamten Historie und lädt mit dem Depot neu', () => {
      const { el, text, fixture, component } = render();
      http.expectOne('api/value-history?year=2026').flush(history());
      const select = el.querySelector<HTMLSelectElement>('.history select')!;
      select.value = 'all';
      select.dispatchEvent(new Event('change'));
      expect(component.historyRange()).toBe('all');
      http
        .expectOne('api/value-history?range=all')
        .flush(history({ range: 'all', year: null, interval: 'week' }));
      fixture.detectChanges();
      expect(text()).toContain(sq('Depotwert gesamte Historie'));
      expect(text()).toContain(sq('wöchentliche Werte'));

      // Jahreswechsel behält den Zeitraum bei
      component.selectYear('2025');
      http.expectOne('api/overview?year=2025').flush(overview({ year: 2025 }));
      http.expectOne('api/value-history?range=all').flush(history({ range: 'all' }));

      component.selectHistoryRange('year');
      http.expectOne('api/value-history?year=2025').flush(history({ year: 2025 }));
    });

    it('meldet einen fehlenden Verlauf und Ladefehler', () => {
      const { text, fixture, component } = render();
      http.expectOne('api/value-history?year=2026').flush(history({ points: [] }));
      fixture.detectChanges();
      expect(text()).toContain(sq('Für diesen Zeitraum liegt noch kein Verlauf vor.'));

      component.loadHistory();
      http
        .expectOne('api/value-history?year=2026')
        .flush({ error: 'Kaputt' }, { status: 500, statusText: 'Server Error' });
      fixture.detectChanges();
      expect(component.history()).toBeNull();
      expect(text()).toContain('Kaputt');
    });
  });
});
