import { TestBed } from '@angular/core/testing';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { SettingsService } from '../../core/settings.service';
import TrendComponent from './trend.component';
import type { TrendReport } from '../../../../shared/api-types';

describe('TrendComponent', () => {
  let httpMock: HttpTestingController;

  const createMockTrendReport = (): TrendReport => ({
    from: '2024-01',
    to: '2024-03',
    categories: [
      { id: 1, name: 'Lebensmittel', color: '#4caf50', kind: 'expense', budgetCents: null },
      { id: 2, name: 'Miete', color: '#f44336', kind: 'expense', budgetCents: null },
    ],
    months: [
      {
        month: '2024-01',
        totals: [
          { categoryId: 1, totalCents: -50000 },
          { categoryId: 2, totalCents: -80000 },
        ],
      },
      {
        month: '2024-02',
        totals: [
          { categoryId: 1, totalCents: -45000 },
          { categoryId: 2, totalCents: -80000 },
        ],
      },
      {
        month: '2024-03',
        totals: [
          { categoryId: 1, totalCents: -55000 },
          { categoryId: 2, totalCents: -80000 },
        ],
      },
    ],
  });

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TrendComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('should create the component', () => {
    const fixture = TestBed.createComponent(TrendComponent);
    fixture.detectChanges();
    expect(fixture.componentInstance).toBeTruthy();
    httpMock.expectOne((req) => req.url.includes('api/reports/trend')).flush({} as TrendReport);
  });

  it('should show loading state initially', () => {
    const fixture = TestBed.createComponent(TrendComponent);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.loading')?.textContent).toContain('Lade Daten');
    httpMock.expectOne((req) => req.url.includes('api/reports/trend')).flush({} as TrendReport);
  });

  it('should display trend report with chart and table', async () => {
    const fixture = TestBed.createComponent(TrendComponent);
    fixture.detectChanges();

    const mockReport = createMockTrendReport();
    httpMock.expectOne((req) => req.url.includes('api/reports/trend')).flush(mockReport);
    await fixture.whenStable();
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('app-chart')).toBeTruthy();
    expect(compiled.querySelectorAll('tbody tr').length).toBe(2);
  });

  it('should display month columns in table', async () => {
    const fixture = TestBed.createComponent(TrendComponent);
    fixture.detectChanges();

    const mockReport = createMockTrendReport();
    httpMock.expectOne((req) => req.url.includes('api/reports/trend')).flush(mockReport);
    await fixture.whenStable();
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const headers = compiled.querySelectorAll('thead th');
    expect(headers.length).toBe(4);
  });

  it('should show empty message when API error', async () => {
    const fixture = TestBed.createComponent(TrendComponent);
    fixture.detectChanges();

    httpMock
      .expectOne((req) => req.url.includes('api/reports/trend'))
      .error(new ProgressEvent('error'));
    await fixture.whenStable();
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.empty')?.textContent).toContain('Wählen Sie einen Zeitraum');
  });

  it('should handle from/to month changes', () => {
    const fixture = TestBed.createComponent(TrendComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();

    httpMock.expectOne((req) => req.url.includes('api/reports/trend')).flush({} as TrendReport);

    component.fromMonth.set('2024-01');
    component.toMonth.set('2024-06');
    expect(component.fromMonth()).toBe('2024-01');
    expect(component.toMonth()).toBe('2024-06');
  });

  it('should format month label correctly', () => {
    const fixture = TestBed.createComponent(TrendComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();

    httpMock.expectOne((req) => req.url.includes('api/reports/trend')).flush({} as TrendReport);

    expect(component.formatMonthLabel('2024-01')).toBe('Januar 2024');
    expect(component.formatMonthLabel('2024-12')).toBe('Dezember 2024');
  });

  it('should format euro amounts', () => {
    const fixture = TestBed.createComponent(TrendComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();

    httpMock.expectOne((req) => req.url.includes('api/reports/trend')).flush({} as TrendReport);

    expect(component.formatEuro(100000)).toContain('1.000,00');
    expect(component.formatEuro(-4599)).toContain('-45,99');
  });

  it('should format month category total', () => {
    const fixture = TestBed.createComponent(TrendComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();

    httpMock.expectOne((req) => req.url.includes('api/reports/trend')).flush({} as TrendReport);

    const month = { month: '2024-01', totals: [{ categoryId: 1, totalCents: -50000 }] };
    expect(component.formatMonthCategoryTotal(month, 1)).toContain('-500,00');
    expect(component.formatMonthCategoryTotal(month, 999)).toBe('—');
  });

  it('should handle API error gracefully', async () => {
    const fixture = TestBed.createComponent(TrendComponent);
    fixture.detectChanges();

    httpMock
      .expectOne((req) => req.url.includes('api/reports/trend'))
      .error(new ProgressEvent('error'));
    await fixture.whenStable();
    fixture.detectChanges();

    const component = fixture.componentInstance;
    expect(component.report()).toBeNull();
  });

  it('should build chart datasets from report', async () => {
    const fixture = TestBed.createComponent(TrendComponent);
    fixture.detectChanges();

    const mockReport = createMockTrendReport();
    httpMock.expectOne((req) => req.url.includes('api/reports/trend')).flush(mockReport);
    await fixture.whenStable();
    fixture.detectChanges();

    const component = fixture.componentInstance;
    const datasets = component.chartDatasets();
    expect(datasets.length).toBe(2);
    expect(datasets[0].label).toBe('Lebensmittel');
    expect(datasets[0].data.length).toBe(3);
  });

  it('zeigt Sparen als eigene Reihe neben den Ausgaben (#65)', async () => {
    const fixture = TestBed.createComponent(TrendComponent);
    fixture.detectChanges();

    const report = createMockTrendReport();
    report.categories.push(
      { id: 3, name: 'Sparen & Anlegen', color: '#009688', kind: 'savings', budgetCents: null },
      { id: 4, name: 'Bausparen', color: '#00796b', kind: 'savings', budgetCents: null },
      { id: 5, name: 'Gehalt', color: '#2e7d32', kind: 'income', budgetCents: null },
    );
    report.months[0]!.totals.push({ categoryId: 3, totalCents: -30000 });
    httpMock.expectOne((req) => req.url.includes('api/reports/trend')).flush(report);
    await fixture.whenStable();
    fixture.detectChanges();

    const datasets = fixture.componentInstance.chartDatasets();
    expect(datasets.map((d) => [d.label, d.stack])).toEqual([
      ['Lebensmittel', 'Ausgaben'],
      ['Miete', 'Ausgaben'],
      // Sparkategorien ohne Buchungen im Zeitraum entfallen im Diagramm
      ['Sparen & Anlegen', 'Sparen'],
    ]);
    expect(datasets[2]!.data).toEqual([30000, 0, 0]);

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('tr.group')?.textContent).toContain('Sparen & Anlegen');
    const savingsRows = Array.from(el.querySelectorAll('tr.savings'));
    expect(savingsRows.map((r) => r.querySelector('td')?.textContent?.trim())).toEqual([
      'Sparen & Anlegen',
      'Bausparen',
    ]);
    expect(savingsRows[0]!.textContent).toContain('-300,00');
    expect(el.textContent).not.toContain('Gehalt');
  });

  describe('Zeitraum und Diagramm', () => {
    afterEach(() => vi.useRealTimers());

    const trendRequest = () => httpMock.expectOne((req) => req.url === 'api/reports/trend');

    it.each([
      // 31. Juli: setMonth(-5) wäre auf den 3. März übergelaufen
      ['31.07.2026', new Date(2026, 6, 31), '2026-02', '2026-07'],
      ['15.03.2026', new Date(2026, 2, 15), '2025-10', '2026-03'],
      ['01.01.2026', new Date(2026, 0, 1), '2025-08', '2026-01'],
    ])('wählt am %s die letzten sechs Monate', (_label, now, from, to) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(now);
      const fixture = TestBed.createComponent(TrendComponent);
      // Request zuerst beantworten, damit ein Fehlschlag keine offenen Requests hinterlässt
      const req = trendRequest();
      req.flush(createMockTrendReport());
      expect(fixture.componentInstance.fromMonth()).toBe(from);
      expect(fixture.componentInstance.toMonth()).toBe(to);
      expect(req.request.params.toString()).toBe(`from=${from}&to=${to}`);
    });

    it.each([
      ['31.07.2026', new Date(2026, 6, 31), '2026-01', '2026-06'],
      // Jahreswechsel: im Januar endet der Zeitraum im Dezember des Vorjahres
      ['01.01.2026', new Date(2026, 0, 1), '2025-07', '2025-12'],
    ])('endet bei „Letzter Monat“ am %s mit dem Vormonat', (_label, now, from, to) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(now);
      TestBed.inject(SettingsService).settings.set({
        initialMonth: 'previous',
        defaultAccountId: null,
      });
      const fixture = TestBed.createComponent(TrendComponent);
      const req = trendRequest();
      req.flush(createMockTrendReport());
      expect(fixture.componentInstance.fromMonth()).toBe(from);
      expect(fixture.componentInstance.toMonth()).toBe(to);
      expect(req.request.params.toString()).toBe(`from=${from}&to=${to}`);
    });

    it('lädt den gewählten Zeitraum über den Anzeigen-Button', async () => {
      const fixture = TestBed.createComponent(TrendComponent);
      fixture.detectChanges();
      trendRequest().flush(createMockTrendReport());
      await fixture.whenStable();
      fixture.detectChanges();
      const el = fixture.nativeElement as HTMLElement;

      const [fromInput, toInput] = Array.from(
        el.querySelectorAll<HTMLInputElement>('input[type="month"]'),
      );
      fromInput!.value = '2024-01';
      fromInput!.dispatchEvent(new Event('change'));
      toInput!.value = '2024-03';
      toInput!.dispatchEvent(new Event('change'));
      el.querySelector<HTMLButtonElement>('.btn-primary')!.click();

      const req = trendRequest();
      expect(req.request.params.toString()).toBe('from=2024-01&to=2024-03');
      req.flush(createMockTrendReport());
      expect(fixture.componentInstance.loading()).toBe(false);
    });

    it('lädt nicht bei leerem Zeitraum', () => {
      const fixture = TestBed.createComponent(TrendComponent);
      trendRequest().flush(createMockTrendReport());
      fixture.componentInstance.fromMonth.set('');
      fixture.componentInstance.load();
      httpMock.expectNone((req) => req.url === 'api/reports/trend');
    });

    it('zeigt nur Ausgabekategorien mit Beträgen als positive Werte', () => {
      const fixture = TestBed.createComponent(TrendComponent);
      const report = createMockTrendReport();
      report.categories.push({
        id: 3,
        name: 'Gehalt',
        color: '#03a9f4',
        kind: 'income',
        budgetCents: null,
      });
      report.months[0]!.totals.push({ categoryId: 3, totalCents: 300000 });
      trendRequest().flush(report);

      const datasets = fixture.componentInstance.chartDatasets();
      expect(datasets.map((d) => d.label)).toEqual(['Lebensmittel', 'Miete']);
      expect(datasets[0]!.data).toEqual([50000, 45000, 55000]);
    });

    it('formatiert Achsen-Ticks und Tooltips über die Diagramm-Optionen', () => {
      const fixture = TestBed.createComponent(TrendComponent);
      trendRequest().flush(createMockTrendReport());
      const options = fixture.componentInstance.chartOptions();

      const tick = options.scales.y.ticks.callback;
      expect(tick(0)).toBe('0 €');
      expect(tick(4500)).toBe('45 €');
      expect(tick(250000)).toBe('2.5k €');

      const label = options.plugins.tooltip.callbacks.label;
      const text = label({ parsed: { y: 12345 }, dataset: { label: 'Miete' } } as never);
      expect(text).toMatch(/^Miete: 123,45\s€$/);
      expect(label({ parsed: { y: null }, dataset: { label: 'X' } } as never)).toMatch(
        /^X: 0,00\s€$/,
      );
    });
  });

  describe('Budgetlinie (#64)', () => {
    const trendRequest = () => httpMock.expectOne((req) => req.url === 'api/reports/trend');

    async function setup() {
      const fixture = TestBed.createComponent(TrendComponent);
      fixture.detectChanges();
      const report = createMockTrendReport();
      report.categories[0]!.budgetCents = 50000;
      trendRequest().flush(report);
      await fixture.whenStable();
      fixture.detectChanges();
      return { fixture, el: fixture.nativeElement as HTMLElement };
    }

    const choose = (el: HTMLElement, value: string) => {
      const select = el.querySelector<HTMLSelectElement>('.category-selector select')!;
      select.value = value;
      select.dispatchEvent(new Event('change'));
    };

    it('bietet die Kategorien zur Auswahl an und kennzeichnet Budgets', async () => {
      const { el } = await setup();
      const options = [...el.querySelectorAll('.category-selector option')].map((o) =>
        o.textContent?.trim(),
      );
      expect(options).toEqual(['Alle Kategorien', 'Lebensmittel (Budget)', 'Miete']);
    });

    it('zeigt bei Auswahl einer Kategorie mit Budget deren Balken und die Budgetlinie', async () => {
      const { fixture, el } = await setup();
      choose(el, '1');
      fixture.detectChanges();

      const datasets = fixture.componentInstance.chartDatasets();
      expect(datasets.map((d) => [d.label, d.type ?? 'bar'])).toEqual([
        ['Lebensmittel', 'bar'],
        ['Budget', 'line'],
      ]);
      expect(datasets[0]!.data).toEqual([50000, 45000, 55000]);
      expect(datasets[1]).toMatchObject({ data: [50000, 50000, 50000], stack: 'Budget' });
      expect(datasets[1]!.borderDash).toEqual([6, 4]);
      expect(el.querySelector('.budget-hint')?.textContent).toMatch(/Monatsbudget 500,00\s€/);
    });

    it('zeigt ohne Budget keine Linie und mit „Alle Kategorien“ wieder alle Balken', async () => {
      const { fixture, el } = await setup();
      choose(el, '2');
      fixture.detectChanges();
      expect(fixture.componentInstance.chartDatasets().map((d) => d.label)).toEqual(['Miete']);
      expect(el.querySelector('.budget-hint')).toBeNull();

      choose(el, '');
      expect(fixture.componentInstance.chartDatasets().map((d) => d.label)).toEqual([
        'Lebensmittel',
        'Miete',
      ]);
    });

    it('behält die Auswahl beim Neuladen und ignoriert fehlende Kategorien', async () => {
      const { fixture } = await setup();
      const component = fixture.componentInstance;
      component.selectedCategoryId.set(1);
      component.load();
      const report = createMockTrendReport();
      trendRequest().flush(report);
      expect(component.selectedCategory()?.name).toBe('Lebensmittel');
      // ohne Budget im neuen Bericht: nur Balken
      expect(component.chartDatasets().map((d) => d.label)).toEqual(['Lebensmittel']);

      component.selectedCategoryId.set(99);
      expect(component.selectedCategory()).toBeNull();
      expect(component.chartDatasets()).toHaveLength(2);
    });
  });
});
