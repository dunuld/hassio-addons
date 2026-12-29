import { TestBed } from '@angular/core/testing';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { SettingsService } from '../../core/settings.service';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import TransactionsComponent, {
  parseLinkParams,
  ruleSuggestionsFor,
} from './transactions.component';
import { AccountService } from '../../core/account.service';
import type { Account, Transaction, Category } from '../../../../shared/api-types';

const mockAccount = (id: number, overrides: Partial<Account> = {}): Account => ({
  id,
  iban: `DE0000000000000000000${id}`,
  bank: 'ING',
  name: `Konto ${id}`,
  color: '#2196f3',
  sort: id,
  includeInReports: true,
  statementCount: 1,
  balanceCents: 1000,
  balanceMonth: '2026-10',
  ...overrides,
});

describe('TransactionsComponent', () => {
  let httpMock: HttpTestingController;

  const createMockTransactions = (): Transaction[] => [
    {
      id: 1,
      statementId: 1,
      accountId: 1,
      bookingDate: '2024-01-15',
      valueDate: '2024-01-15',
      type: 'UEM',
      counterparty: 'REWE',
      purpose: 'Einkauf',
      amountCents: -4599,
      categoryId: 1,
      categorySource: 'rule',
      ruleId: 1,
    },
    {
      id: 2,
      statementId: 1,
      accountId: 1,
      bookingDate: '2024-01-20',
      valueDate: '2024-01-20',
      type: 'UEM',
      counterparty: 'Gehalt',
      purpose: 'Lohn',
      amountCents: 300000,
      categoryId: 3,
      categorySource: 'rule',
      ruleId: 2,
    },
  ];

  const createMockCategories = (): Category[] => [
    {
      id: 1,
      name: 'Lebensmittel',
      color: '#4caf50',
      kind: 'expense',
      sort: 1,
      isDefault: false,
      budgetCents: null,
    },
    {
      id: 2,
      name: 'Miete',
      color: '#f44336',
      kind: 'expense',
      sort: 2,
      isDefault: false,
      budgetCents: null,
    },
    {
      id: 3,
      name: 'Gehalt',
      color: '#03a9f4',
      kind: 'income',
      sort: 3,
      isDefault: false,
      budgetCents: null,
    },
    {
      id: 4,
      name: 'Sonstiges',
      color: '#9e9e9e',
      kind: 'expense',
      sort: 99,
      isDefault: true,
      budgetCents: null,
    },
  ];

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TransactionsComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('should create the component', () => {
    const fixture = TestBed.createComponent(TransactionsComponent);
    fixture.detectChanges();
    expect(fixture.componentInstance).toBeTruthy();
    httpMock.expectOne((req) => req.url.includes('api/transactions')).flush([]);
    httpMock.expectOne((req) => req.url.includes('api/categories')).flush([]);
  });

  it('should display transactions in table', async () => {
    const fixture = TestBed.createComponent(TransactionsComponent);
    fixture.detectChanges();

    const txs = createMockTransactions();
    const cats = createMockCategories();
    httpMock.expectOne((req) => req.url.includes('api/transactions')).flush(txs);
    httpMock.expectOne((req) => req.url.includes('api/categories')).flush(cats);
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const component = fixture.componentInstance;
    expect(component.transactions().length).toBe(2);
  });

  it('should show loading state initially', () => {
    const fixture = TestBed.createComponent(TransactionsComponent);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.loading')?.textContent).toContain('Laden');
    httpMock.expectOne((req) => req.url.includes('api/transactions')).flush([]);
    httpMock.expectOne((req) => req.url.includes('api/categories')).flush([]);
  });

  it('should show empty message when no transactions', async () => {
    const fixture = TestBed.createComponent(TransactionsComponent);
    fixture.detectChanges();

    httpMock.expectOne((req) => req.url.includes('api/transactions')).flush([]);
    httpMock.expectOne((req) => req.url.includes('api/categories')).flush([]);
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const text = compiled.textContent ?? '';
    expect(text).toContain('Keine Transaktionen');
  });

  it('should navigate months correctly', async () => {
    const fixture = TestBed.createComponent(TransactionsComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();

    httpMock.expectOne((req) => req.url.includes('api/transactions')).flush([]);
    httpMock.expectOne((req) => req.url.includes('api/categories')).flush([]);
    await fixture.whenStable();

    component.month.set(1);
    component.year.set(2024);
    component.prevMonth();
    expect(component.month()).toBe(12);
    expect(component.year()).toBe(2023);

    component.nextMonth();
    expect(component.month()).toBe(1);
    expect(component.year()).toBe(2024);
  });

  describe('Monat beim Öffnen', () => {
    afterEach(() => vi.useRealTimers());

    it.each([
      ['current', new Date(2026, 2, 31), 'year=2026&month=3'],
      ['previous', new Date(2026, 2, 31), 'year=2026&month=2'],
      // Jahreswechsel: im Januar ist der letzte Monat der Dezember des Vorjahres
      ['previous', new Date(2026, 0, 5), 'year=2025&month=12'],
    ] as const)('lädt bei „%s“ am %s den passenden Monat', (initialMonth, now, params) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(now);
      TestBed.inject(SettingsService).settings.set({ initialMonth, defaultAccountId: null });
      const fixture = TestBed.createComponent(TransactionsComponent);
      fixture.detectChanges();
      const req = httpMock.expectOne((r) => r.url === 'api/transactions');
      expect(req.request.params.toString()).toBe(params);
      req.flush([]);
      httpMock.expectOne('api/categories').flush([]);
    });
  });

  describe('Link aus der Übersicht', () => {
    /** Baut das Testmodul mit einer Route neu auf, deren Query-Parameter gesetzt sind */
    const withQuery = (query: Record<string, string>) => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        imports: [TransactionsComponent],
        providers: [
          provideHttpClient(),
          provideHttpClientTesting(),
          {
            provide: ActivatedRoute,
            useValue: { snapshot: { queryParamMap: convertToParamMap(query) } },
          },
        ],
      });
      httpMock = TestBed.inject(HttpTestingController);
    };

    it('öffnet mit Monat und Kategorie aus dem Link statt mit dem Startmonat', () => {
      withQuery({ year: '2025', month: '11', categoryId: '2' });
      TestBed.inject(SettingsService).settings.set({
        initialMonth: 'previous',
        defaultAccountId: null,
      });
      const fixture = TestBed.createComponent(TransactionsComponent);
      fixture.detectChanges();
      const req = httpMock.expectOne((r) => r.url === 'api/transactions');
      expect(req.request.params.toString()).toBe('year=2025&month=11&categoryId=2');
      req.flush([]);
      httpMock.expectOne('api/categories').flush(createMockCategories());
      expect(fixture.componentInstance.categoryId()).toBe(2);
    });

    it('übernimmt nur die Kategorie, wenn der Monat fehlt', () => {
      withQuery({ categoryId: '4' });
      const fixture = TestBed.createComponent(TransactionsComponent);
      fixture.detectChanges();
      const req = httpMock.expectOne((r) => r.url === 'api/transactions');
      expect(req.request.params.get('categoryId')).toBe('4');
      expect(req.request.params.get('month')).toBe(String(new Date().getMonth() + 1));
      req.flush([]);
      httpMock.expectOne('api/categories').flush([]);
    });

    it.each([
      [{ year: '2025', month: '13' }, null, null],
      [{ year: 'abc', month: '3' }, null, null],
      [{ year: '2025' }, null, null],
      [{ categoryId: '0' }, null, null],
      [{ categoryId: '-1' }, null, null],
      [{ year: '2025', month: '3', categoryId: '7' }, { year: 2025, month: 3 }, 7],
    ])('parseLinkParams(%o)', (query, month, categoryId) => {
      expect(parseLinkParams(convertToParamMap(query))).toEqual({ month, categoryId });
    });

    it('parseLinkParams ohne Route', () => {
      expect(parseLinkParams(undefined)).toEqual({ month: null, categoryId: null });
    });
  });

  it('should build query with categoryId', async () => {
    const fixture = TestBed.createComponent(TransactionsComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();

    // Flush initial effect-triggered load
    httpMock.expectOne((req) => req.url.includes('api/transactions')).flush([]);
    httpMock.expectOne((req) => req.url.includes('api/categories')).flush([]);
    await fixture.whenStable();

    component.categoryId.set(5);
    const query = component.query();
    expect(query.categoryId).toBe(5);
  });

  it('should build query with search term', async () => {
    const fixture = TestBed.createComponent(TransactionsComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();

    // Flush initial effect-triggered load
    httpMock.expectOne((req) => req.url.includes('api/transactions')).flush([]);
    httpMock.expectOne((req) => req.url.includes('api/categories')).flush([]);
    await fixture.whenStable();

    component.search.set('REWE');
    const query = component.query();
    expect(query.q).toBe('REWE');
  });

  it('should return category name for given id', () => {
    const fixture = TestBed.createComponent(TransactionsComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();

    const cats = createMockCategories();
    component.categories.set(cats);

    httpMock.expectOne((req) => req.url.includes('api/transactions')).flush([]);
    httpMock.expectOne((req) => req.url.includes('api/categories')).flush(cats);

    expect(component.categoryName(1)).toBe('Lebensmittel');
    expect(component.categoryName(999)).toBe('—');
    expect(component.categoryName(null)).toBe('—');
  });

  it('should display transaction table headers', async () => {
    const fixture = TestBed.createComponent(TransactionsComponent);
    fixture.detectChanges();

    const txs = createMockTransactions();
    const cats = createMockCategories();
    // Initial load triggered by effect
    httpMock.expectOne((req) => req.url.includes('api/transactions')).flush(txs);
    httpMock.expectOne((req) => req.url.includes('api/categories')).flush(cats);
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const headers = compiled.querySelectorAll('thead th');
    expect(headers.length).toBeGreaterThan(0);
    expect(compiled.querySelector('th')?.textContent).toContain('Datum');
  });

  it('should handle API error', async () => {
    const fixture = TestBed.createComponent(TransactionsComponent);
    fixture.detectChanges();

    // Both requests fail - Promise.all catches the first error
    httpMock
      .expectOne((req) => req.url.includes('api/transactions'))
      .error(new ProgressEvent('error'));
    httpMock
      .expectOne((req) => req.url.includes('api/categories'))
      .error(new ProgressEvent('error'));
    await fixture.whenStable();
    await fixture.whenStable();
    fixture.detectChanges();

    const component = fixture.componentInstance;
    // Error may be set after async load completes
    expect(component.loading()).toBe(false);
  });

  it('should format euro amounts', () => {
    const fixture = TestBed.createComponent(TransactionsComponent);
    const component = fixture.componentInstance;
    expect(component.formatEuro(100000)).toContain('1.000,00');
    expect(component.formatEuro(-4599)).toContain('-45,99');
  });

  describe('Kategorie-Auswahlfelder', () => {
    async function render(txs: Transaction[]) {
      const fixture = TestBed.createComponent(TransactionsComponent);
      fixture.detectChanges();
      httpMock.expectOne((req) => req.url === 'api/transactions').flush(txs);
      httpMock.expectOne('api/categories').flush(createMockCategories());
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(fixture.componentInstance.loading()).toBe(false);
      });
      fixture.detectChanges();
      return fixture;
    }

    function rowSelects(fixture: { nativeElement: HTMLElement }) {
      return Array.from(fixture.nativeElement.querySelectorAll<HTMLSelectElement>('tbody select'));
    }

    it('zeigt pro Zeile die Kategorie der Transaktion an', async () => {
      const txs = [
        ...createMockTransactions(),
        { ...createMockTransactions()[0]!, id: 3, categoryId: 4 },
      ];
      const fixture = await render(txs);

      const selects = rowSelects(fixture);
      expect(selects.length).toBe(3);
      selects.forEach((select, i) => {
        expect(select.value).toBe(String(txs[i]!.categoryId));
        expect(select.selectedOptions[0]!.textContent?.trim()).toBe(
          createMockCategories().find((c) => c.id === txs[i]!.categoryId)!.name,
        );
      });
    });

    it('zeigt "unkategorisiert" für Transaktionen ohne Kategorie', async () => {
      const fixture = await render([{ ...createMockTransactions()[0]!, categoryId: null }]);

      const [select] = rowSelects(fixture);
      expect(select!.value).toBe('');
      expect(select!.selectedOptions[0]!.textContent).toContain('unkategorisiert');
    });

    it('ignoriert die Auswahl der leeren Option', async () => {
      const fixture = await render(createMockTransactions());
      const select = document.createElement('select');
      select.append(new Option('', ''));
      select.value = '';
      fixture.componentInstance.onCategoryChange(createMockTransactions()[0]!, {
        target: select,
      } as unknown as Event);
      httpMock.expectNone('api/transactions/1');
    });

    it('zeigt die gewählte Filter-Kategorie im Filterfeld an', async () => {
      const fixture = await render(createMockTransactions());
      const filter = (fixture.nativeElement as HTMLElement).querySelector<HTMLSelectElement>(
        '.filters select',
      )!;
      expect(filter.value).toBe('');

      fixture.componentInstance.categoryId.set(3);
      fixture.detectChanges();
      expect(filter.value).toBe('3');
      httpMock.expectOne((req) => req.url === 'api/transactions').flush([]);
      httpMock.expectOne('api/categories').flush(createMockCategories());
      await fixture.whenStable();
    });
  });

  describe('Kategorie ändern', () => {
    async function setup() {
      const fixture = TestBed.createComponent(TransactionsComponent);
      fixture.detectChanges();
      httpMock.expectOne((req) => req.url === 'api/transactions').flush(createMockTransactions());
      httpMock.expectOne('api/categories').flush(createMockCategories());
      await fixture.whenStable();
      fixture.detectChanges();
      return { fixture, component: fixture.componentInstance };
    }

    it('speichert die neue Kategorie aus dem Auswahlfeld und lädt neu', async () => {
      const { component } = await setup();
      const select = document.createElement('select');
      select.append(new Option('Miete', '2'));
      select.value = '2';

      component.onCategoryChange(createMockTransactions()[0]!, {
        target: select,
      } as unknown as Event);
      const patch = await vi.waitFor(() => httpMock.expectOne('api/transactions/1'));
      expect(patch.request.method).toBe('PATCH');
      expect(patch.request.body).toEqual({ categoryId: 2 });
      patch.flush({
        transaction: { ...createMockTransactions()[0]!, categoryId: 2, categorySource: 'manual' },
      });

      const updated = createMockTransactions().map((t) =>
        t.id === 1 ? { ...t, categoryId: 2 } : t,
      );
      (await vi.waitFor(() => httpMock.expectOne((req) => req.url === 'api/transactions'))).flush(
        updated,
      );
      httpMock.expectOne('api/categories').flush(createMockCategories());
      await vi.waitFor(() => expect(component.transactions()[0]!.categoryId).toBe(2));
      expect(component.error()).toBeNull();
    });

    it('zeigt die Server-Meldung, wenn das Speichern fehlschlägt', async () => {
      const { component } = await setup();
      const done = component.changeCategory(createMockTransactions()[0]!, 99);
      httpMock
        .expectOne('api/transactions/1')
        .flush({ error: 'Kategorie nicht gefunden' }, { status: 404, statusText: 'Not Found' });
      await done;
      expect(component.error()).toBe('Kategorie nicht gefunden');
    });
  });

  describe('Regel aus Buchung anlegen', () => {
    async function setup() {
      const fixture = TestBed.createComponent(TransactionsComponent);
      fixture.detectChanges();
      httpMock.expectOne((req) => req.url === 'api/transactions').flush(createMockTransactions());
      httpMock.expectOne('api/categories').flush(createMockCategories());
      await fixture.whenStable();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      return { fixture, component: fixture.componentInstance };
    }

    const emptyPreview = {
      matchCount: 0,
      otherCategoryCount: 0,
      fixedCount: 0,
      shadowedCount: 0,
      shadowedBy: [],
      coveredBy: null,
      transactions: [],
    };

    /** Dialog über den Button der ersten Buchung öffnen und die Requests beantworten. */
    function open(fixture: ReturnType<typeof TestBed.createComponent<TransactionsComponent>>) {
      const el = fixture.nativeElement as HTMLElement;
      el.querySelector<HTMLButtonElement>('.btn-rule')!.click();
      fixture.detectChanges();
      httpMock.expectOne('api/rules').flush([]);
      const preview = httpMock.expectOne('api/rules/preview');
      preview.flush(emptyPreview);
      fixture.detectChanges();
      return { el, preview };
    }

    it('schlägt Muster aus Empfänger und Verwendungszweck vor', () => {
      expect(ruleSuggestionsFor({ counterparty: ' Rewe ', purpose: 'Einkauf 12.11.' })).toEqual([
        { label: 'Empfänger', field: 'counterparty', pattern: 'REWE' },
        { label: 'Verwendungszweck', field: 'purpose', pattern: 'EINKAUF' },
      ]);
      expect(ruleSuggestionsFor({ counterparty: '', purpose: 'Kantine Nov' })).toEqual([
        { label: 'Verwendungszweck', field: 'purpose', pattern: 'KANTINE NOV' },
      ]);
    });

    it('öffnet den Dialog mit Vorschlägen und sofortiger Vorschau', async () => {
      const { fixture, component } = await setup();
      const { el, preview } = open(fixture);

      expect(component.ruleTx()?.id).toBe(1);
      expect(preview.request.body).toMatchObject({
        categoryId: 1,
        field: 'counterparty',
        pattern: 'REWE',
        direction: 'any',
      });
      expect(el.querySelector('[role="dialog"]')?.textContent).toContain(
        'Regel aus Buchung anlegen',
      );
      expect(Array.from(el.querySelectorAll('.chip')).map((c) => c.textContent?.trim())).toEqual([
        'Empfänger',
        'Verwendungszweck',
      ]);

      // Escape schließt den Dialog
      el.querySelector<HTMLElement>('[role="dialog"]')!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape' }),
      );
      fixture.detectChanges();
      expect(el.querySelector('[role="dialog"]')).toBeNull();
    });

    it('legt die Regel an, wendet die Regeln an und lädt neu', async () => {
      const { fixture, component } = await setup();
      open(fixture);
      const done = component.createRuleFromTransaction(createMockTransactions()[0]!, {
        categoryId: 2,
        field: 'purpose',
        matchType: 'contains',
        pattern: 'EINKAUF',
        priority: 100,
        direction: 'out',
        minCents: null,
        maxCents: 5000,
      });
      const patch = httpMock.expectOne('api/transactions/1');
      expect(patch.request.body).toEqual({
        categoryId: 2,
        createRule: true,
        rule: {
          field: 'purpose',
          matchType: 'contains',
          pattern: 'EINKAUF',
          priority: 100,
          direction: 'out',
          minCents: null,
          maxCents: 5000,
        },
      });
      patch.flush({ transaction: createMockTransactions()[0] });
      (await vi.waitFor(() => httpMock.expectOne('api/rules/reapply'))).flush({ updated: 4 });
      (await vi.waitFor(() => httpMock.expectOne((req) => req.url === 'api/transactions'))).flush(
        createMockTransactions(),
      );
      httpMock.expectOne('api/categories').flush(createMockCategories());
      await done;

      expect(component.ruleTx()).toBeNull();
      expect(component.notice()).toBe('Regel angelegt. 4 Buchungen neu zugeordnet.');
      fixture.detectChanges();
      expect(
        (fixture.nativeElement as HTMLElement).querySelector('.notice')?.textContent,
      ).toContain('Regel angelegt');
    });

    it('wendet die Regeln auf Wunsch nicht an und zeigt Fehler im Dialog', async () => {
      const { fixture, component } = await setup();
      open(fixture);
      component.applyRuleNow.set(false);
      const input = {
        categoryId: 2,
        field: 'counterparty' as const,
        matchType: 'contains' as const,
        pattern: 'REWE',
      };

      const failing = component.createRuleFromTransaction(createMockTransactions()[0]!, input);
      httpMock
        .expectOne('api/transactions/1')
        .flush(
          { error: 'Betrag „von“ darf nicht größer als „bis“ sein' },
          { status: 400, statusText: 'Bad Request' },
        );
      await failing;
      expect(component.error()).toContain('„von“');
      expect(component.ruleTx()?.id).toBe(1);
      expect(component.ruleBusy()).toBe(false);

      const done = component.createRuleFromTransaction(createMockTransactions()[0]!, input);
      httpMock.expectOne('api/transactions/1').flush({ transaction: createMockTransactions()[0] });
      (await vi.waitFor(() => httpMock.expectOne((req) => req.url === 'api/transactions'))).flush(
        createMockTransactions(),
      );
      httpMock.expectOne('api/categories').flush(createMockCategories());
      await done;
      httpMock.expectNone('api/rules/reapply');
      expect(component.notice()).toBe('Regel angelegt.');
    });
  });

  describe('Konten', () => {
    // load() wartet auf Promise.all – Mikrotasks abarbeiten lassen
    const settle = () => new Promise((resolve) => setTimeout(resolve));

    it('filtert nach dem gewählten Konto und blendet die Konto-Spalte dann aus', async () => {
      const accounts = TestBed.inject(AccountService);
      accounts.accounts.set([mockAccount(1, { name: 'Giro' }), mockAccount(2)]);
      const fixture = TestBed.createComponent(TransactionsComponent);
      fixture.detectChanges();
      httpMock
        .expectOne((req) => req.url.includes('api/transactions') && !req.params.has('accountId'))
        .flush(createMockTransactions());
      httpMock.expectOne((req) => req.url.includes('api/categories')).flush(createMockCategories());
      await settle();
      fixture.detectChanges();
      const el = fixture.nativeElement as HTMLElement;
      expect(el.querySelector('.account-select')).toBeTruthy();
      expect(el.querySelector('td.account')?.textContent).toContain('Giro');

      accounts.select(2);
      fixture.detectChanges();
      httpMock
        .expectOne(
          (req) => req.url.includes('api/transactions') && req.params.get('accountId') === '2',
        )
        .flush(createMockTransactions());
      httpMock.expectOne((req) => req.url.includes('api/categories')).flush(createMockCategories());
      await settle();
      fixture.detectChanges();
      expect(el.querySelector('td.account')).toBeNull();
      accounts.select(null);
    });

    it('zeigt ohne mehrere Konten weder Auswahl noch Konto-Spalte', async () => {
      TestBed.inject(AccountService).accounts.set([mockAccount(1)]);
      const fixture = TestBed.createComponent(TransactionsComponent);
      fixture.detectChanges();
      httpMock
        .expectOne((req) => req.url.includes('api/transactions'))
        .flush(createMockTransactions());
      httpMock.expectOne((req) => req.url.includes('api/categories')).flush(createMockCategories());
      await settle();
      fixture.detectChanges();
      const el = fixture.nativeElement as HTMLElement;
      expect(el.querySelector('.account-select')).toBeNull();
      expect(el.querySelector('th.account')).toBeNull();
    });
  });

  it('markiert automatisch erkannte Umbuchungen', async () => {
    const fixture = TestBed.createComponent(TransactionsComponent);
    fixture.detectChanges();
    const [first, second] = createMockTransactions();
    httpMock
      .expectOne((req) => req.url.includes('api/transactions'))
      .flush([{ ...first!, categorySource: 'transfer' }, second!]);
    httpMock.expectOne((req) => req.url.includes('api/categories')).flush(createMockCategories());
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
    const markers = (fixture.nativeElement as HTMLElement).querySelectorAll('.auto-transfer');
    expect(markers.length).toBe(1);
    expect(markers[0]!.getAttribute('title')).toContain('Umbuchung');
  });
  describe('CSV-Export', () => {
    afterEach(() => vi.restoreAllMocks());

    const open = async () => {
      const fixture = TestBed.createComponent(TransactionsComponent);
      const component = fixture.componentInstance;
      component.year.set(2026);
      component.month.set(3);
      component.categoryId.set(4);
      component.search.set('rewe');
      fixture.detectChanges();
      httpMock.expectOne((req) => req.url === 'api/transactions').flush([]);
      httpMock.expectOne((req) => req.url === 'api/categories').flush([]);
      await fixture.whenStable();
      fixture.detectChanges();
      return { fixture, component, el: fixture.nativeElement as HTMLElement };
    };

    it('lädt die gefilterte Liste als CSV herunter', async () => {
      const createUrl = vi.fn(() => 'blob:csv');
      Object.assign(URL, { createObjectURL: createUrl, revokeObjectURL: vi.fn() });
      let fileName = '';
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
        this: HTMLAnchorElement,
      ) {
        fileName = this.download;
      });
      const { component, el } = await open();

      el.querySelector<HTMLButtonElement>('.btn-export')!.click();
      expect(component.exporting()).toBe(true);
      const req = httpMock.expectOne((r) => r.url === 'api/transactions/csv');
      expect(req.request.responseType).toBe('blob');
      expect(req.request.params.toString()).toBe('year=2026&month=3&categoryId=4&q=rewe');
      req.flush(new Blob(['\uFEFFa;b']));
      await vi.waitFor(() => expect(component.exporting()).toBe(false));

      expect(createUrl).toHaveBeenCalledWith(expect.any(Blob));
      expect(fileName).toBe('haushaltsbuch-buchungen-2026-03.csv');
      expect(component.error()).toBeNull();
    });

    it('meldet einen fehlgeschlagenen Export', async () => {
      const { component } = await open();
      const done = component.exportCsv();
      httpMock.expectOne((r) => r.url === 'api/transactions/csv').error(new ProgressEvent('error'));
      await done;
      expect(component.error()).toBe('CSV-Export fehlgeschlagen');
      expect(component.exporting()).toBe(false);
    });
  });
});
