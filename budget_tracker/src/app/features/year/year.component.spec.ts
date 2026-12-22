import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AccountService } from '../../core/account.service';
import { SettingsService } from '../../core/settings.service';
import YearComponent, { formatChange } from './year.component';
import type { Account, YearlyReport } from '../../../../shared/api-types';

const zeroMonths = () =>
  Array.from({ length: 12 }, (_, i) => ({
    month: i + 1,
    incomeCents: 0,
    expenseCents: 0,
    savingsCents: 0,
    balanceCents: 0,
    savingsRate: null as number | null,
  }));

const createReport = (year = 2026): YearlyReport => {
  const months = zeroMonths();
  months[0] = {
    month: 1,
    incomeCents: 300000,
    expenseCents: -2000,
    savingsCents: -30000,
    balanceCents: 268000,
    savingsRate: 10,
  };
  months[2] = {
    month: 3,
    incomeCents: 0,
    expenseCents: -500,
    savingsCents: 0,
    balanceCents: -500,
    savingsRate: null,
  };
  return {
    year,
    incomeCents: 300000,
    expenseCents: -2500,
    savingsCents: -30000,
    balanceCents: 267500,
    savingsRate: 10,
    months,
    monthCount: 2,
    previous: {
      incomeCents: 200000,
      expenseCents: -6000,
      savingsCents: -10000,
      balanceCents: 184000,
      savingsRate: 5,
    },
    categories: [
      {
        categoryId: 1,
        name: 'Gehalt',
        color: '#4caf50',
        kind: 'income',
        months: [300000, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        totalCents: 300000,
        averageCents: 150000,
        previousTotalCents: 200000,
      },
      {
        categoryId: 2,
        name: 'Lebensmittel',
        color: '#f44336',
        kind: 'expense',
        months: [-2000, 0, -500, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        totalCents: -2500,
        averageCents: -1250,
        previousTotalCents: -6000,
      },
      {
        categoryId: 4,
        name: 'Sparen & Anlegen',
        color: '#009688',
        kind: 'savings',
        months: [-30000, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        totalCents: -30000,
        averageCents: -15000,
        previousTotalCents: -10000,
      },
      {
        categoryId: 3,
        name: 'Urlaub',
        color: '#2196f3',
        kind: 'expense',
        months: new Array<number>(12).fill(0),
        totalCents: 0,
        averageCents: 0,
        previousTotalCents: 0,
      },
    ],
  };
};

const mockAccount = (id: number): Account => ({
  id,
  iban: `DE0${id}`,
  bank: 'ING',
  name: `Konto ${id}`,
  color: '#2196f3',
  sort: id,
  includeInReports: true,
  statementCount: 1,
  balanceCents: 0,
  balanceMonth: '2026-10',
});

describe('YearComponent', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [YearComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const yearlyRequest = () => httpMock.expectOne((req) => req.url === 'api/reports/yearly');

  async function render(report: YearlyReport = createReport()) {
    const fixture = TestBed.createComponent(YearComponent);
    fixture.detectChanges();
    const req = yearlyRequest();
    req.flush(report);
    await fixture.whenStable();
    fixture.detectChanges();
    return {
      fixture,
      component: fixture.componentInstance,
      el: fixture.nativeElement as HTMLElement,
      req,
    };
  }

  it('öffnet mit dem Jahr des Startmonats', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 0, 15));
    TestBed.inject(SettingsService).settings.set({
      initialMonth: 'previous',
      defaultAccountId: null,
    });
    const fixture = TestBed.createComponent(YearComponent);
    const req = yearlyRequest();
    req.flush(createReport(2025));
    // Im Januar mit „Letzter Monat“ → Dezember des Vorjahres
    expect(fixture.componentInstance.year()).toBe(2025);
    expect(req.request.params.toString()).toBe('year=2025');
  });

  it('zeigt Summen mit Vorjahr, Monatstabelle und Kategorien', async () => {
    const { el } = await render();
    const cards = el.querySelectorAll('.card');
    expect(cards.length).toBe(4);
    expect(cards[0]!.textContent).toContain('3.000,00');
    expect(cards[0]!.textContent).toContain('Vorjahr 2.000,00');
    expect(cards[0]!.textContent).toContain('+1.000,00');

    const monthRows = el.querySelectorAll('table.months tbody tr');
    expect(monthRows.length).toBe(12);
    expect(monthRows[0]!.textContent).toContain('Januar');
    expect(monthRows[2]!.querySelector('.negative')?.textContent).toContain('-5,00');
    expect(el.querySelector('table.months tfoot')?.textContent).toContain('Vorjahr 2025');

    const groups = Array.from(el.querySelectorAll('table.categories tr.group')).map((g) =>
      g.textContent?.trim(),
    );
    expect(groups).toEqual(['Einnahmen', 'Ausgaben', 'Sparen & Anlegen']);
    const text = el.querySelector('table.categories')!.textContent!;
    expect(text).toContain('Gehalt');
    expect(text).toContain('Lebensmittel');
    // Kategorien ohne Buchungen in beiden Jahren entfallen
    expect(text).not.toContain('Urlaub');
    expect(el.querySelector('.hint')?.textContent).toContain('2 Monate');

    const food = Array.from(el.querySelectorAll('table.categories tbody tr')).find((r) =>
      r.textContent?.includes('Lebensmittel'),
    )!;
    const cells = food.querySelectorAll('td');
    expect(cells[2]!.textContent).toContain('-12,50');
    // Weniger ausgegeben als im Vorjahr → positiv
    expect(cells[4]!.classList).toContain('positive');
    expect(cells[4]!.textContent).toContain('+35,00');
  });

  it('zeigt Sparen mit Sparquote und bewertet mehr Sparen als besser (#65)', async () => {
    const { el } = await render();
    const savingsCard = el.querySelector('.card.savings')!;
    expect(savingsCard.textContent).toContain('Sparquote 10 %');
    expect(savingsCard.textContent).toContain('-300,00');
    expect(savingsCard.textContent).toContain('Vorjahr -100,00');
    expect(el.querySelector('.card.balance')?.textContent).toContain('Frei verfügbar');
    expect(el.querySelector('.card.balance')?.textContent).toContain('2.675,00');

    const headers = Array.from(el.querySelectorAll('table.months thead th')).map((th) =>
      th.textContent?.trim(),
    );
    expect(headers).toEqual([
      'Monat',
      'Einnahmen',
      'Ausgaben',
      'Sparen',
      'Frei verfügbar',
      'Sparquote',
    ]);
    const january = el.querySelectorAll('table.months tbody tr')[0]!.querySelectorAll('td');
    expect(january[3]!.textContent).toContain('-300,00');
    expect(january[5]!.textContent?.trim()).toBe('10 %');
    // Ohne Einnahmen keine Sparquote
    const march = el.querySelectorAll('table.months tbody tr')[2]!.querySelectorAll('td');
    expect(march[5]!.textContent?.trim()).toBe('–');

    const savingsRow = Array.from(
      el.querySelectorAll('table.categories tbody tr:not(.group)'),
    ).find((r) => r.textContent?.includes('Sparen & Anlegen'))!;
    const cells = savingsRow.querySelectorAll('td');
    // 200 € mehr gespart als im Vorjahr → positiv, obwohl der Saldo sinkt
    expect(cells[4]!.classList).toContain('positive');
    expect(cells[4]!.textContent).toContain('-200,00');
  });

  it('zeigt einen Hinweis, wenn beide Jahre leer sind', async () => {
    const empty = createReport();
    empty.categories = empty.categories.map((c) => ({
      ...c,
      totalCents: 0,
      previousTotalCents: 0,
    }));
    const { el } = await render(empty);
    expect(el.querySelector('.empty')?.textContent).toContain('Keine Buchungen in 2026 und 2025');
    expect(el.querySelector('table')).toBeNull();
  });

  it('blättert zwischen Jahren und lädt bei Kontowechsel neu', async () => {
    const accounts = TestBed.inject(AccountService);
    accounts.accounts.set([mockAccount(1), mockAccount(2)]);
    const { fixture, component, el } = await render();
    const year = component.year();

    el.querySelector<HTMLButtonElement>('[aria-label="Vorheriges Jahr"]')!.click();
    const prev = yearlyRequest();
    expect(prev.request.params.get('year')).toBe(String(year - 1));
    prev.flush(createReport(year - 1));

    component.changeYear(1);
    yearlyRequest().flush(createReport(year));

    accounts.select(2);
    fixture.detectChanges();
    const byAccount = yearlyRequest();
    expect(byAccount.request.params.get('accountId')).toBe('2');
    byAccount.flush(createReport());
    accounts.select(null);
    fixture.detectChanges();
    yearlyRequest().flush(createReport());
  });

  it('meldet Ladefehler', async () => {
    const fixture = TestBed.createComponent(YearComponent);
    fixture.detectChanges();
    yearlyRequest().flush({ error: 'kaputt' }, { status: 500, statusText: 'Error' });
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.error')?.textContent).toContain('kaputt');
    expect(el.querySelector('.empty')?.textContent).toContain('Keine Daten');
  });

  describe('CSV-Export', () => {
    let fileName: string;
    beforeEach(() => {
      fileName = '';
      Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:csv'), revokeObjectURL: vi.fn() });
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
        this: HTMLAnchorElement,
      ) {
        fileName = this.download;
      });
    });

    it('exportiert die Jahresübersicht', async () => {
      const { component, el } = await render();
      const year = component.year();
      el.querySelectorAll<HTMLButtonElement>('.export button')[0]!.click();
      expect(component.exporting()).toBe(true);
      const req = httpMock.expectOne((r) => r.url === 'api/reports/yearly/csv');
      expect(req.request.params.toString()).toBe(`year=${year}`);
      expect(req.request.responseType).toBe('blob');
      req.flush(new Blob(['x']));
      await vi.waitFor(() => expect(component.exporting()).toBe(false));
      expect(fileName).toBe(`haushaltsbuch-jahresuebersicht-${year}.csv`);
    });

    it('exportiert alle Buchungen des Jahres im gewählten Konto', async () => {
      const accounts = TestBed.inject(AccountService);
      accounts.selectedId.set(2);
      const { component } = await render();
      const year = component.year();
      const done = component.exportTransactions();
      const req = httpMock.expectOne((r) => r.url === 'api/transactions/csv');
      expect(req.request.params.toString()).toBe(`accountId=2&year=${year}`);
      req.flush(new Blob(['x']));
      await done;
      expect(fileName).toBe(`haushaltsbuch-buchungen-${year}.csv`);
      accounts.selectedId.set(null);
    });

    it('meldet einen fehlgeschlagenen Export', async () => {
      const { component } = await render();
      const done = component.exportYearly();
      httpMock
        .expectOne((r) => r.url === 'api/reports/yearly/csv')
        .error(new ProgressEvent('error'));
      await done;
      expect(component.error()).toBe('CSV-Export fehlgeschlagen');
      expect(component.exporting()).toBe(false);
      expect(fileName).toBe('');
    });
  });

  it('formatiert Veränderungen mit Vorzeichen', () => {
    expect(formatChange(3500)).toMatch(/^\+35,00\s€$/);
    expect(formatChange(-100)).toMatch(/^-1,00\s€$/);
    expect(formatChange(0)).toMatch(/^0,00\s€$/);
  });
});
