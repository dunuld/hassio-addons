import { TestBed } from '@angular/core/testing';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { RouterTestingModule } from '@angular/router/testing';
import OverviewComponent from './overview.component';
import { AccountService } from '../../core/account.service';
import { SettingsService } from '../../core/settings.service';
import type { MonthlyReport } from '../../../../shared/api-types';

describe('OverviewComponent', () => {
  let httpMock: HttpTestingController;

  const createMockReport = (): MonthlyReport => ({
    year: 2024,
    month: 1,
    incomeCents: 300000,
    expenseCents: -120000,
    savingsCents: -30000,
    balanceCents: 150000,
    savingsRate: 10,
    categories: [
      {
        categoryId: 1,
        name: 'Lebensmittel',
        color: '#4caf50',
        kind: 'expense',
        totalCents: -50000,
        count: 12,
        budgetCents: null,
      },
      {
        categoryId: 2,
        name: 'Miete',
        color: '#f44336',
        kind: 'expense',
        totalCents: -70000,
        count: 1,
        budgetCents: null,
      },
      {
        categoryId: 3,
        name: 'Gehalt',
        color: '#03a9f4',
        kind: 'income',
        totalCents: 300000,
        count: 1,
        budgetCents: null,
      },
      {
        categoryId: 4,
        name: 'Sparen & Anlegen',
        color: '#009688',
        kind: 'savings',
        totalCents: -30000,
        count: 2,
        budgetCents: null,
      },
      {
        categoryId: 5,
        name: 'Bausparen',
        color: '#00796b',
        kind: 'savings',
        totalCents: 0,
        count: 0,
        budgetCents: null,
      },
    ],
    accountBalances: [],
    totalBalanceCents: null,
    budget: null,
  });

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [RouterTestingModule, OverviewComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('should create the component', () => {
    const fixture = TestBed.createComponent(OverviewComponent);
    fixture.detectChanges();
    expect(fixture.componentInstance).toBeTruthy();
    const req = httpMock.expectOne((req) => req.url.includes('api/reports/monthly'));
    req.flush({} as MonthlyReport);
  });

  it('should show loading state initially', () => {
    const fixture = TestBed.createComponent(OverviewComponent);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.loading')?.textContent).toContain('Lade Daten');
    const req = httpMock.expectOne((req) => req.url.includes('api/reports/monthly'));
    req.flush({} as MonthlyReport);
  });

  it('should display monthly report data', async () => {
    const fixture = TestBed.createComponent(OverviewComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();

    const mockReport = createMockReport();
    const req = httpMock.expectOne((req) => req.url.includes('api/reports/monthly'));
    req.flush(mockReport);
    await fixture.whenStable();
    fixture.detectChanges();

    const report = component.report();
    expect(report).toBeTruthy();
    expect(report!.incomeCents).toBe(300000);
    expect(report!.expenseCents).toBe(-120000);
    expect(report!.balanceCents).toBe(150000);
  });

  it('should display expense categories in table', async () => {
    const fixture = TestBed.createComponent(OverviewComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();

    const mockReport = createMockReport();
    const req = httpMock.expectOne((req) => req.url.includes('api/reports/monthly'));
    req.flush(mockReport);
    await fixture.whenStable();
    fixture.detectChanges();

    const categories = component.expenseCategories();
    expect(categories.length).toBe(2);
  });

  it('zeigt Sparen mit Sparquote und den frei verfügbaren Rest (#65)', async () => {
    const fixture = TestBed.createComponent(OverviewComponent);
    fixture.detectChanges();
    httpMock.expectOne((req) => req.url.includes('api/reports/monthly')).flush(createMockReport());
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const cards = Array.from(el.querySelectorAll('.card')).map((c) =>
      c.textContent?.replace(/\s+/g, ' ').trim(),
    );
    expect(cards).toHaveLength(4);
    expect(cards[2]).toContain('Sparen');
    expect(cards[2]).toContain('-300,00');
    expect(cards[2]).toContain('Sparquote 10 %');
    expect(cards[3]).toContain('Frei verfügbar');
    expect(cards[3]).toContain('1.500,00');

    // Sparen zählt nicht zu den Ausgaben; Sparkategorien ohne Buchungen entfallen
    expect(fixture.componentInstance.expenseCategories().map((c) => c.name)).toEqual([
      'Lebensmittel',
      'Miete',
    ]);
    const rows = Array.from(el.querySelectorAll('.savings-table tbody tr'));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.textContent).toContain('Sparen & Anlegen');
    expect(rows[0]!.textContent).toContain('-300,00');
  });

  it('zeigt ohne Einnahmen keine Sparquote', async () => {
    const fixture = TestBed.createComponent(OverviewComponent);
    fixture.detectChanges();
    httpMock
      .expectOne((req) => req.url.includes('api/reports/monthly'))
      .flush({ ...createMockReport(), incomeCents: 0, savingsRate: null });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(
      (fixture.nativeElement as HTMLElement).querySelector('.card.savings')?.textContent,
    ).toContain('Sparquote –');
  });

  it('should show empty message when API error', async () => {
    const fixture = TestBed.createComponent(OverviewComponent);
    fixture.detectChanges();

    const req = httpMock.expectOne((req) => req.url.includes('api/reports/monthly'));
    req.error(new ProgressEvent('error'));
    await fixture.whenStable();
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.empty')?.textContent).toContain('Keine Daten verfügbar');
  });

  it('should navigate months with prevMonth/nextMonth', () => {
    const fixture = TestBed.createComponent(OverviewComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();

    const req = httpMock.expectOne((req) => req.url.includes('api/reports/monthly'));
    req.flush({} as MonthlyReport);

    component.prevMonth();
    expect(component.currentMonth()).toBeLessThanOrEqual(12);

    const req2 = httpMock.expectOne((req) => req.url.includes('api/reports/monthly'));
    req2.flush({} as MonthlyReport);

    component.nextMonth();
    expect(component.currentMonth()).toBeGreaterThanOrEqual(1);

    const req3 = httpMock.expectOne((req) => req.url.includes('api/reports/monthly'));
    req3.flush({} as MonthlyReport);
  });

  describe('Monat beim Öffnen', () => {
    afterEach(() => vi.useRealTimers());

    it.each([
      ['current', new Date(2026, 2, 31), 'year=2026&month=3'],
      ['previous', new Date(2026, 2, 31), 'year=2026&month=2'],
      // Jahreswechsel: im Januar ist der letzte Monat der Dezember des Vorjahres
      ['previous', new Date(2026, 0, 5), 'year=2025&month=12'],
    ] as const)('lädt bei „%s“ am %s nur den passenden Monat', (initialMonth, now, params) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(now);
      TestBed.inject(SettingsService).settings.set({ initialMonth, defaultAccountId: null });
      const fixture = TestBed.createComponent(OverviewComponent);
      fixture.detectChanges();
      // genau ein Request: kein erstes Laden des aktuellen Monats mit anschließendem Sprung
      const req = httpMock.expectOne((r) => r.url.includes('api/reports/monthly'));
      expect(req.request.params.toString()).toBe(params);
      req.flush({} as MonthlyReport);
    });
  });

  it('should handle prevMonth from January to December', () => {
    const fixture = TestBed.createComponent(OverviewComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();

    const req = httpMock.expectOne((req) => req.url.includes('api/reports/monthly'));
    req.flush({} as MonthlyReport);

    component.currentMonth.set(1);
    component.currentYear.set(2024);
    component.prevMonth();
    expect(component.currentMonth()).toBe(12);
    expect(component.currentYear()).toBe(2023);

    const req2 = httpMock.expectOne((req) => req.url.includes('api/reports/monthly'));
    req2.flush({} as MonthlyReport);
  });

  it('should handle nextMonth from December to January', () => {
    const fixture = TestBed.createComponent(OverviewComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();

    const req = httpMock.expectOne((req) => req.url.includes('api/reports/monthly'));
    req.flush({} as MonthlyReport);

    component.currentMonth.set(12);
    component.currentYear.set(2024);
    component.nextMonth();
    expect(component.currentMonth()).toBe(1);
    expect(component.currentYear()).toBe(2025);

    const req2 = httpMock.expectOne((req) => req.url.includes('api/reports/monthly'));
    req2.flush({} as MonthlyReport);
  });

  it('should show empty message when no expenses', async () => {
    const fixture = TestBed.createComponent(OverviewComponent);
    fixture.detectChanges();

    const mockReport: MonthlyReport = {
      year: 2024,
      month: 1,
      incomeCents: 300000,
      expenseCents: 0,
      savingsCents: 0,
      balanceCents: 300000,
      savingsRate: 0,
      categories: [
        {
          categoryId: 3,
          name: 'Gehalt',
          color: '#03a9f4',
          kind: 'income',
          totalCents: 300000,
          count: 1,
          budgetCents: null,
        },
      ],
      accountBalances: [],
      totalBalanceCents: null,
      budget: null,
    };
    const req = httpMock.expectOne((req) => req.url.includes('api/reports/monthly'));
    req.flush(mockReport);
    await fixture.whenStable();
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.empty')?.textContent).toContain('Keine Ausgaben');
  });

  it('should format euro amounts correctly', () => {
    const fixture = TestBed.createComponent(OverviewComponent);
    const component = fixture.componentInstance;
    expect(component.formatEuro(123456)).toContain('1.234,56');
    expect(component.formatEuro(-5000)).toContain('-50,00');

    const req = httpMock.expectOne((req) => req.url.includes('api/reports/monthly'));
    req.flush({} as MonthlyReport);
  });

  it('should format month year correctly', () => {
    const fixture = TestBed.createComponent(OverviewComponent);
    const component = fixture.componentInstance;
    expect(component.formatMonthYear(2024, 1)).toBe('Januar 2024');
    expect(component.formatMonthYear(2024, 12)).toBe('Dezember 2024');

    const req = httpMock.expectOne((req) => req.url.includes('api/reports/monthly'));
    req.flush({} as MonthlyReport);
  });

  it('lädt die Übersicht neu, wenn ein anderes Konto gewählt wird', async () => {
    const accounts = TestBed.inject(AccountService);
    const fixture = TestBed.createComponent(OverviewComponent);
    fixture.detectChanges();
    httpMock
      .expectOne((req) => req.url.includes('api/reports/monthly') && !req.params.has('accountId'))
      .flush(createMockReport());

    accounts.select(7);
    fixture.detectChanges();
    httpMock
      .expectOne(
        (req) => req.url.includes('api/reports/monthly') && req.params.get('accountId') === '7',
      )
      .flush(createMockReport());
    await fixture.whenStable();
    accounts.select(null);
    fixture.detectChanges();
    httpMock.expectOne((req) => req.url.includes('api/reports/monthly')).flush(createMockReport());
  });

  describe('Kontostände', () => {
    const render = async (report: MonthlyReport) => {
      const fixture = TestBed.createComponent(OverviewComponent);
      fixture.componentInstance.currentYear.set(2026);
      fixture.componentInstance.currentMonth.set(10);
      fixture.detectChanges();
      httpMock
        .match((req) => req.url.includes('api/reports/monthly'))
        .forEach((r) => r.flush(report));
      await fixture.whenStable();
      fixture.detectChanges();
      return fixture.nativeElement as HTMLElement;
    };

    it('zeigt Kontostände mit Stand-Hinweis und Gesamtsumme', async () => {
      const el = await render({
        ...createMockReport(),
        accountBalances: [
          { accountId: 1, name: 'Giro', color: '#2196f3', balanceCents: 123456, asOf: '2026-10' },
          {
            accountId: 2,
            name: 'Tagesgeld',
            color: '#ff9800',
            balanceCents: -5000,
            asOf: '2026-09',
          },
        ],
        totalBalanceCents: 118456,
      });
      const rows = [...el.querySelectorAll('.balances li')].map((li) =>
        li.textContent?.replace(/\s+/g, ' ').trim(),
      );
      expect(rows[0]).toContain('Giro');
      expect(rows[0]).not.toContain('Stand');
      expect(rows[0]).toContain('1.234,56');
      expect(rows[1]).toContain('Stand September 2026');
      expect(el.querySelector('.balances li:nth-child(2) .balance-value')?.classList).toContain(
        'negative',
      );
      expect(rows[2]).toContain('Gesamt');
      expect(rows[2]).toContain('1.184,56');
    });

    it('zeigt bei einem Konto keine Gesamtsumme und ohne Konten keinen Bereich', async () => {
      const el = await render({
        ...createMockReport(),
        accountBalances: [
          { accountId: 1, name: 'Giro', color: '#2196f3', balanceCents: 100, asOf: '2026-10' },
        ],
        totalBalanceCents: 100,
      });
      expect(el.querySelectorAll('.balances li').length).toBe(1);
      expect(el.querySelector('.balances .total')).toBeNull();

      const empty = await render(createMockReport());
      expect(empty.querySelector('.balances')).toBeNull();
    });
  });

  describe('Budgets (#64)', () => {
    const render = async (report: MonthlyReport) => {
      const fixture = TestBed.createComponent(OverviewComponent);
      fixture.detectChanges();
      httpMock
        .match((req) => req.url.includes('api/reports/monthly'))
        .forEach((r) => r.flush(report));
      await fixture.whenStable();
      fixture.detectChanges();
      return { el: fixture.nativeElement as HTMLElement, component: fixture.componentInstance };
    };

    /** Lebensmittel 500 € von 600 € (83 %), Miete 700 € von 650 € (108 %), Freizeit 0 € von 150 € */
    const budgetReport = (): MonthlyReport => {
      const report = createMockReport();
      report.categories[0]!.budgetCents = 60000;
      report.categories[1]!.budgetCents = 65000;
      report.categories.push({
        categoryId: 6,
        name: 'Freizeit',
        color: '#9c27b0',
        kind: 'expense',
        totalCents: 0,
        count: 0,
        budgetCents: 15000,
      });
      report.budget = { budgetCents: 140000, spentCents: 120000 };
      return report;
    };

    it('zeigt Fortschrittsbalken je Kategorie mit Ampelfarbe', async () => {
      const { el, component } = await render(budgetReport());
      expect(component.budgetRows().map((r) => [r.name, r.status])).toEqual([
        ['Lebensmittel', 'warning'],
        ['Miete', 'over'],
        ['Freizeit', 'ok'],
      ]);
      const rows = [...el.querySelectorAll('.budgets li')];
      expect(rows).toHaveLength(3);
      const text = (li: Element) => li.textContent?.replace(/\s+/g, ' ').trim();
      expect(text(rows[0]!)).toContain('500,00 € von 600,00 €');
      expect(text(rows[0]!)).toContain('83 % · noch 100,00 €');
      expect(text(rows[1]!)).toContain('108 % · 50,00 € über Budget');
      expect(text(rows[2]!)).toContain('0 % · noch 150,00 €');

      const fills = [...el.querySelectorAll('.budgets li .budget-fill')] as HTMLElement[];
      expect(fills.map((f) => [...f.classList].filter((c) => c !== 'budget-fill'))).toEqual([
        ['warning'],
        ['over'],
        ['ok'],
      ]);
      // Überschreitung füllt den Balken nur bis 100 %
      expect(fills[1]!.style.width).toBe('100%');
      expect(fills[2]!.style.width).toBe('0%');
      expect(rows[0]!.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe(
        '83',
      );
    });

    it('zeigt Budget gesamt vs. ausgegeben', async () => {
      const { el, component } = await render(budgetReport());
      expect(component.budgetTotal()).toMatchObject({
        budgetCents: 140000,
        spentCents: 120000,
        status: 'warning',
      });
      const total = el.querySelector('.budget-total')?.textContent?.replace(/\s+/g, ' ');
      expect(total).toContain('Budget gesamt vs. ausgegeben');
      expect(total).toContain('1.200,00 € von 1.400,00 €');
      expect(total).toContain('86 % · noch 200,00 €');
    });

    it('zeigt ohne Budgets keinen Bereich', async () => {
      const { el, component } = await render(createMockReport());
      expect(el.querySelector('.budgets')).toBeNull();
      expect(component.budgetRows()).toEqual([]);
    });
  });
});
