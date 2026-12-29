import { TestBed } from '@angular/core/testing';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { AccountService } from '../../core/account.service';
import { SettingsService } from '../../core/settings.service';
import SettingsComponent, { backupSummary } from './settings.component';
import type {
  Account,
  BackupImportResult,
  Category,
  Rule,
  RuleInput,
  RuleStats,
  Statement,
} from '../../../../shared/api-types';

describe('SettingsComponent', () => {
  let httpMock: HttpTestingController;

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
      id: 4,
      name: 'Sonstiges',
      color: '#9e9e9e',
      kind: 'expense',
      sort: 99,
      isDefault: true,
      budgetCents: null,
    },
  ];

  const createMockRules = (): Rule[] => [
    {
      id: 1,
      categoryId: 1,
      field: 'counterparty',
      matchType: 'contains',
      pattern: 'REWE',
      priority: 1,
      direction: 'any',
      minCents: null,
      maxCents: null,
    },
    {
      id: 2,
      categoryId: 2,
      field: 'purpose',
      matchType: 'contains',
      pattern: 'Miete',
      priority: 2,
      direction: 'out',
      minCents: 50000,
      maxCents: null,
    },
  ];

  const createMockStatements = (): Statement[] => [
    {
      id: 1,
      accountId: 1,
      accountName: 'Girokonto',
      bank: 'TestBank',
      iban: 'DE12345678901234567890',
      year: 2024,
      month: 1,
      openingCents: 500000,
      closingCents: 380000,
      fileName: 'auszug.pdf',
      importedAt: '2024-01-15T10:00:00Z',
      transactionCount: 25,
    },
  ];

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [SettingsComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    // Die Kontenliste (AccountService) wird zusätzlich geladen; in diesen Tests nicht relevant.
    httpMock.match((req) => req.url.includes('api/accounts')).forEach((req) => req.flush([]));
    httpMock.verify();
  });

  it('should create the component', () => {
    const fixture = TestBed.createComponent(SettingsComponent);
    fixture.detectChanges();
    expect(fixture.componentInstance).toBeTruthy();
    httpMock.expectOne((req) => req.url.includes('api/categories')).flush([]);
    httpMock.expectOne((req) => req.url.includes('api/rules')).flush([]);
    httpMock.expectOne((req) => req.url.includes('api/statements')).flush([]);
  });

  it('should display the settings heading', () => {
    const fixture = TestBed.createComponent(SettingsComponent);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('h2')?.textContent).toContain('Einstellungen');
    httpMock.expectOne((req) => req.url.includes('api/categories')).flush([]);
    httpMock.expectOne((req) => req.url.includes('api/rules')).flush([]);
    httpMock.expectOne((req) => req.url.includes('api/statements')).flush([]);
  });

  it('should display all six tabs', () => {
    const fixture = TestBed.createComponent(SettingsComponent);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    const tabs = compiled.querySelectorAll('.tab');
    expect(tabs.length).toBe(6);
    expect(tabs[0]?.textContent).toContain('Kategorien');
    expect(tabs[1]?.textContent).toContain('Regeln');
    expect(tabs[2]?.textContent).toContain('Konten');
    expect(tabs[3]?.textContent).toContain('Auszüge');
    expect(tabs[4]?.textContent).toContain('Datensicherung');
    expect(tabs[5]?.textContent).toContain('Allgemein');
    httpMock.expectOne((req) => req.url.includes('api/categories')).flush([]);
    httpMock.expectOne((req) => req.url.includes('api/rules')).flush([]);
    httpMock.expectOne((req) => req.url.includes('api/statements')).flush([]);
  });

  it('should show categories tab by default', () => {
    const fixture = TestBed.createComponent(SettingsComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();
    expect(component.activeTab()).toBe('categories');
    httpMock.expectOne((req) => req.url.includes('api/categories')).flush([]);
    httpMock.expectOne((req) => req.url.includes('api/rules')).flush([]);
    httpMock.expectOne((req) => req.url.includes('api/statements')).flush([]);
  });

  it('should switch to rules tab', () => {
    const fixture = TestBed.createComponent(SettingsComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();

    httpMock.expectOne((req) => req.url.includes('api/categories')).flush([]);
    httpMock.expectOne((req) => req.url.includes('api/rules')).flush([]);
    httpMock.expectOne((req) => req.url.includes('api/statements')).flush([]);

    component.activeTab.set('rules');
    fixture.detectChanges();
    expect(component.activeTab()).toBe('rules');
  });

  it('should switch to statements tab', () => {
    const fixture = TestBed.createComponent(SettingsComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();

    httpMock.expectOne((req) => req.url.includes('api/categories')).flush([]);
    httpMock.expectOne((req) => req.url.includes('api/rules')).flush([]);
    httpMock.expectOne((req) => req.url.includes('api/statements')).flush([]);

    component.activeTab.set('statements');
    fixture.detectChanges();
    expect(component.activeTab()).toBe('statements');
  });

  it('should display categories in table', async () => {
    const fixture = TestBed.createComponent(SettingsComponent);
    fixture.detectChanges();

    const cats = createMockCategories();
    httpMock.expectOne((req) => req.url.includes('api/categories')).flush(cats);
    httpMock.expectOne((req) => req.url.includes('api/rules')).flush([]);
    httpMock.expectOne((req) => req.url.includes('api/statements')).flush([]);
    await fixture.whenStable();
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const rows = compiled.querySelectorAll('tbody tr');
    expect(rows.length).toBe(3);
  });

  it('should display rules in table', async () => {
    const fixture = TestBed.createComponent(SettingsComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();

    const cats = createMockCategories();
    const rules = createMockRules();
    httpMock.expectOne((req) => req.url.includes('api/categories')).flush(cats);
    httpMock.expectOne((req) => req.url.includes('api/rules')).flush(rules);
    httpMock.expectOne((req) => req.url.includes('api/statements')).flush([]);
    await fixture.whenStable();
    fixture.detectChanges();

    component.activeTab.set('rules');
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const rows = compiled.querySelectorAll('tbody tr');
    expect(rows.length).toBe(2);
  });

  it('should display statements in table', async () => {
    const fixture = TestBed.createComponent(SettingsComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();

    const statements = createMockStatements();
    httpMock.expectOne((req) => req.url.includes('api/categories')).flush([]);
    httpMock.expectOne((req) => req.url.includes('api/rules')).flush([]);
    httpMock.expectOne((req) => req.url.includes('api/statements')).flush(statements);
    await fixture.whenStable();
    fixture.detectChanges();

    component.activeTab.set('statements');
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const rows = compiled.querySelectorAll('tbody tr');
    expect(rows.length).toBe(1);
  });

  it('should show empty message for statements tab', async () => {
    const fixture = TestBed.createComponent(SettingsComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();

    httpMock.expectOne((req) => req.url.includes('api/categories')).flush([]);
    httpMock.expectOne((req) => req.url.includes('api/rules')).flush([]);
    httpMock.expectOne((req) => req.url.includes('api/statements')).flush([]);
    await fixture.whenStable();
    fixture.detectChanges();

    component.activeTab.set('statements');
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.empty')?.textContent).toContain('Noch keine Auszüge');
  });

  it('should return category name for given id', () => {
    const fixture = TestBed.createComponent(SettingsComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();

    const cats = createMockCategories();
    component.categories.set(cats);

    httpMock.expectOne((req) => req.url.includes('api/categories')).flush(cats);
    httpMock.expectOne((req) => req.url.includes('api/rules')).flush([]);
    httpMock.expectOne((req) => req.url.includes('api/statements')).flush([]);

    expect(component.categoryName(1)).toBe('Lebensmittel');
    expect(component.categoryName(999)).toBe('ID: 999');
  });

  it('should return kind label for expense', () => {
    const fixture = TestBed.createComponent(SettingsComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    expect(component.kindLabel('expense')).toBe('Ausgabe');
    httpMock.expectOne((req) => req.url.includes('api/categories')).flush([]);
    httpMock.expectOne((req) => req.url.includes('api/rules')).flush([]);
    httpMock.expectOne((req) => req.url.includes('api/statements')).flush([]);
  });

  it('should return kind label for income', () => {
    const fixture = TestBed.createComponent(SettingsComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    expect(component.kindLabel('income')).toBe('Einnahme');
    httpMock.expectOne((req) => req.url.includes('api/categories')).flush([]);
    httpMock.expectOne((req) => req.url.includes('api/rules')).flush([]);
    httpMock.expectOne((req) => req.url.includes('api/statements')).flush([]);
  });

  it('should return kind label for transfer', () => {
    const fixture = TestBed.createComponent(SettingsComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    expect(component.kindLabel('transfer')).toBe('Umbuchung');
    expect(component.kindLabel('savings')).toBe('Sparen');
    const kinds = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLOptionElement>(
        '.form-row select option',
      ),
    ).map((o) => [o.value, o.textContent?.trim()]);
    expect(kinds).toContainEqual(['savings', 'Sparen']);
    httpMock.expectOne((req) => req.url.includes('api/categories')).flush([]);
    httpMock.expectOne((req) => req.url.includes('api/rules')).flush([]);
    httpMock.expectOne((req) => req.url.includes('api/statements')).flush([]);
  });

  it('should return field label for counterparty', () => {
    const fixture = TestBed.createComponent(SettingsComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    expect(component.fieldLabel('counterparty')).toBe('Empfänger');
    httpMock.expectOne((req) => req.url.includes('api/categories')).flush([]);
    httpMock.expectOne((req) => req.url.includes('api/rules')).flush([]);
    httpMock.expectOne((req) => req.url.includes('api/statements')).flush([]);
  });

  it('should return field label for purpose', () => {
    const fixture = TestBed.createComponent(SettingsComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    expect(component.fieldLabel('purpose')).toBe('Verwendungszweck');
    httpMock.expectOne((req) => req.url.includes('api/categories')).flush([]);
    httpMock.expectOne((req) => req.url.includes('api/rules')).flush([]);
    httpMock.expectOne((req) => req.url.includes('api/statements')).flush([]);
  });

  it('should return field label for any', () => {
    const fixture = TestBed.createComponent(SettingsComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    expect(component.fieldLabel('any')).toBe('Beides');
    httpMock.expectOne((req) => req.url.includes('api/categories')).flush([]);
    httpMock.expectOne((req) => req.url.includes('api/rules')).flush([]);
    httpMock.expectOne((req) => req.url.includes('api/statements')).flush([]);
  });

  it('should format month year label', () => {
    const fixture = TestBed.createComponent(SettingsComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    expect(component.monthYearLabel(2024, 1)).toBe('Jan 2024');
    expect(component.monthYearLabel(2024, 12)).toBe('Dez 2024');
    httpMock.expectOne((req) => req.url.includes('api/categories')).flush([]);
    httpMock.expectOne((req) => req.url.includes('api/rules')).flush([]);
    httpMock.expectOne((req) => req.url.includes('api/statements')).flush([]);
  });

  it('should handle API error', async () => {
    const fixture = TestBed.createComponent(SettingsComponent);
    fixture.detectChanges();

    httpMock
      .expectOne((req) => req.url.includes('api/categories'))
      .error(new ProgressEvent('error'));
    httpMock.expectOne((req) => req.url.includes('api/rules')).flush([]);
    httpMock.expectOne((req) => req.url.includes('api/statements')).flush([]);
    await fixture.whenStable();
    fixture.detectChanges();

    const component = fixture.componentInstance;
    expect(component.errorMsg()).toBeTruthy();
  });

  it('should show default badge for default category', async () => {
    const fixture = TestBed.createComponent(SettingsComponent);
    fixture.detectChanges();

    const cats = createMockCategories();
    httpMock.expectOne((req) => req.url.includes('api/categories')).flush(cats);
    httpMock.expectOne((req) => req.url.includes('api/rules')).flush([]);
    httpMock.expectOne((req) => req.url.includes('api/statements')).flush([]);
    await fixture.whenStable();
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.badge')?.textContent).toContain('Standard');
  });

  it('kennzeichnet die Standardkategorien für Ausgaben und Einnahmen', async () => {
    const fixture = TestBed.createComponent(SettingsComponent);
    fixture.detectChanges();

    const cats: Category[] = [
      ...createMockCategories(),
      {
        id: 5,
        name: 'Sonstige Einnahmen',
        color: '#a5d6a7',
        kind: 'income',
        sort: 98,
        isDefault: true,
        budgetCents: null,
      },
    ];
    httpMock.expectOne((req) => req.url.includes('api/categories')).flush(cats);
    httpMock.expectOne((req) => req.url.includes('api/rules')).flush([]);
    httpMock.expectOne((req) => req.url.includes('api/statements')).flush([]);
    await fixture.whenStable();
    fixture.detectChanges();

    const badges = [...(fixture.nativeElement as HTMLElement).querySelectorAll('.badge')];
    expect(badges.map((b) => b.getAttribute('title'))).toEqual([
      'Fallback für Abbuchungen ohne passende Regel',
      'Fallback für Gutschriften ohne passende Regel',
    ]);
  });

  describe('Aktionen', () => {
    type Fixture = ReturnType<typeof TestBed.createComponent<SettingsComponent>>;

    /** Komponente erzeugen und die drei Initial-Requests beantworten. */
    async function setup(): Promise<{ fixture: Fixture; component: SettingsComponent }> {
      const fixture = TestBed.createComponent(SettingsComponent);
      fixture.detectChanges();
      httpMock.expectOne('api/categories').flush(createMockCategories());
      httpMock.expectOne('api/rules').flush(createMockRules());
      httpMock.expectOne('api/statements').flush(createMockStatements());
      await fixture.whenStable();
      fixture.detectChanges();
      return { fixture, component: fixture.componentInstance };
    }

    const input = (value: string) => Object.assign(document.createElement('input'), { value });
    /** Select mit genau einer Option, damit `value` gesetzt werden kann. */
    const select = (value: string) => {
      const el = document.createElement('select');
      el.append(new Option(value, value));
      el.value = value;
      return el;
    };
    const serverError = (status: number) => ({ status, statusText: 'Error' });

    afterEach(() => vi.restoreAllMocks());

    describe('Kategorien', () => {
      it('legt eine Kategorie an und leert das Namensfeld', async () => {
        const { component } = await setup();
        const name = input('  Hobby ');

        component.addCategory(name, input('#123abc'), select('income'));
        const req = httpMock.expectOne('api/categories');
        expect(req.request.method).toBe('POST');
        expect(req.request.body).toEqual({ name: 'Hobby', color: '#123abc', kind: 'income' });
        req.flush({
          id: 9,
          name: 'Hobby',
          color: '#123abc',
          kind: 'income',
          sort: 0,
          isDefault: false,
        });

        expect(component.categories().map((c) => c.name)).toContain('Hobby');
        expect(name.value).toBe('');
      });

      describe('Monatsbudget (#64)', () => {
        const food = (): Category => createMockCategories()[0]!;

        it('zeigt Budgetfelder nur für Ausgabenkategorien und speichert Änderungen', async () => {
          const { fixture, component } = await setup();
          component.categories.update((cats) => [
            ...cats.map((c) => (c.id === 2 ? { ...c, budgetCents: 65000 } : c)),
            {
              id: 5,
              name: 'Gehalt',
              color: '#03a9f4',
              kind: 'income',
              sort: 5,
              isDefault: false,
              budgetCents: null,
            },
          ]);
          fixture.detectChanges();
          const el = fixture.nativeElement as HTMLElement;
          const fields = [...el.querySelectorAll<HTMLInputElement>('.budget-input')];
          expect(fields.map((f) => f.value)).toEqual(['', '650', '']);
          expect(fields[0]!.getAttribute('aria-label')).toBe('Monatsbudget von Lebensmittel');
          expect(el.querySelector('tbody tr:last-child')?.textContent).toContain('—');

          fields[0]!.value = '600,5';
          fields[0]!.dispatchEvent(new Event('change'));
          const req = httpMock.expectOne('api/categories/1');
          expect(req.request.method).toBe('PATCH');
          expect(req.request.body).toEqual({ budgetCents: 60050 });
          req.flush({ ...food(), budgetCents: 60050 });
          expect(component.categories()[0]!.budgetCents).toBe(60050);
          expect(fields[0]!.value).toBe('600,50');
        });

        it('entfernt das Budget bei leerem Feld', async () => {
          const { component } = await setup();
          const field = input('');
          component.setBudget({ ...food(), budgetCents: 60000 }, field);
          const req = httpMock.expectOne('api/categories/1');
          expect(req.request.body).toEqual({ budgetCents: null });
          req.flush({ ...food(), budgetCents: null });
          expect(component.categories()[0]!.budgetCents).toBeNull();
        });

        it('sendet nichts bei unverändertem Budget', async () => {
          const { component } = await setup();
          const field = input('600,00');
          component.setBudget({ ...food(), budgetCents: 60000 }, field);
          httpMock.expectNone('api/categories/1');
          expect(field.value).toBe('600');
        });

        it('weist ungültige Eingaben ab und setzt das Feld zurück', async () => {
          const { component } = await setup();
          const field = input('viel');
          component.setBudget({ ...food(), budgetCents: 60000 }, field);
          httpMock.expectNone('api/categories/1');
          expect(component.errorMsg()).toContain('Ungültiges Budget');
          expect(field.value).toBe('600');
        });

        it('zeigt Fehler beim Speichern an und setzt das Feld zurück', async () => {
          const { component } = await setup();
          const field = input('700');
          component.setBudget(food(), field);
          httpMock
            .expectOne('api/categories/1')
            .flush({ error: 'Ungültiges Budget (…)' }, serverError(400));
          expect(component.errorMsg()).toBe('Ungültiges Budget (…)');
          expect(field.value).toBe('');
          expect(component.categories()[0]!.budgetCents).toBeNull();
        });
      });

      it('sendet keinen Request bei leerem Namen', async () => {
        const { component } = await setup();
        component.addCategory(input('   '), input('#000000'), select('expense'));
        httpMock.expectNone('api/categories');
      });

      it('zeigt die Server-Meldung bei Fehlern an (z. B. doppelter Name)', async () => {
        const { fixture, component } = await setup();
        component.addCategory(input('Miete'), input('#000000'), select('expense'));
        httpMock
          .expectOne('api/categories')
          .flush(
            { error: 'Eine Kategorie mit diesem Namen existiert bereits', code: 'NAME_EXISTS' },
            serverError(409),
          );

        expect(component.errorMsg()).toBe('Eine Kategorie mit diesem Namen existiert bereits');
        fixture.detectChanges();
        expect(
          (fixture.nativeElement as HTMLElement).querySelector('.error-msg')?.textContent,
        ).toContain('existiert bereits');
        expect(component.categories()).toHaveLength(3);
      });

      it('nutzt eine Standardmeldung, wenn der Server keine liefert', async () => {
        const { component } = await setup();
        component.addCategory(input('X'), input('#000000'), select('expense'));
        httpMock.expectOne('api/categories').error(new ProgressEvent('error'));
        expect(component.errorMsg()).toBe('Fehler beim Erstellen');
      });

      it('löscht nach Bestätigung über den Button und lädt die Regeln neu', async () => {
        const { fixture, component } = await setup();
        const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);

        // Erster Löschen-Button gehört zu "Lebensmittel" (id 1); Standardkategorie hat keinen
        const buttons = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>(
          '.btn-danger',
        );
        expect(buttons).toHaveLength(2);
        buttons[0]!.click();

        expect(confirmSpy).toHaveBeenCalled();
        const req = httpMock.expectOne('api/categories/1');
        expect(req.request.method).toBe('DELETE');
        req.flush(null);
        httpMock.expectOne('api/rules').flush([createMockRules()[1]]);

        expect(component.categories().map((c) => c.id)).toEqual([2, 4]);
        expect(component.rules()).toHaveLength(1);
      });

      it('löscht nicht ohne Bestätigung', async () => {
        const { component } = await setup();
        vi.spyOn(window, 'confirm').mockReturnValue(false);
        component.deleteCategory(1);
        httpMock.expectNone('api/categories/1');
        expect(component.categories()).toHaveLength(3);
      });

      it('zeigt Fehler beim Löschen an', async () => {
        const { component } = await setup();
        vi.spyOn(window, 'confirm').mockReturnValue(true);
        component.deleteCategory(4);
        httpMock
          .expectOne('api/categories/4')
          .flush({ error: 'Die Standardkategorie kann nicht gelöscht werden' }, serverError(409));
        expect(component.errorMsg()).toContain('Standardkategorie');
        expect(component.categories()).toHaveLength(3);
      });
    });

    describe('Regeln', () => {
      const ruleInput: RuleInput = {
        categoryId: 2,
        field: 'purpose',
        matchType: 'regex',
        pattern: 'NETFLIX',
        priority: 100,
        direction: 'out',
        minCents: null,
        maxCents: 2000,
      };

      it('legt eine Regel mit Bedingungen an und behält die Kategorie für die nächste', async () => {
        const { component } = await setup();
        component.saveRule(ruleInput);
        expect(component.ruleBusy()).toBe(true);
        const req = httpMock.expectOne('api/rules');
        expect(req.request.method).toBe('POST');
        expect(req.request.body).toEqual(ruleInput);
        req.flush({ id: 3, ...ruleInput, priority: 0 });

        // nach Priorität sortiert wie vom Server
        expect(component.rules().map((r) => r.id)).toEqual([3, 1, 2]);
        expect(component.ruleBusy()).toBe(false);
        expect(component.ruleDraft()).toMatchObject({ categoryId: 2, pattern: '' });
      });

      it('zeigt Validierungsfehler des Servers an', async () => {
        const { component } = await setup();
        component.saveRule({ ...ruleInput, pattern: '(' });
        httpMock
          .expectOne('api/rules')
          .flush({ error: 'Ungültiges Regex-Muster' }, serverError(400));
        expect(component.errorMsg()).toBe('Ungültiges Regex-Muster');
        expect(component.ruleBusy()).toBe(false);
        expect(component.rules()).toHaveLength(2);
      });

      it('zeigt Bedingungen in der Tabelle und bearbeitet eine Regel mit Vorschau', async () => {
        const { fixture, component } = await setup();
        component.activeTab.set('rules');
        fixture.detectChanges();
        const el = fixture.nativeElement as HTMLElement;
        const rows = el.querySelectorAll('tbody tr');
        expect(rows[0]!.textContent).toContain('—');
        expect(rows[1]!.textContent).toContain('Ausgang · ab 500,00');

        rows[1]!.querySelector<HTMLButtonElement>('.btn-small')!.click();
        fixture.detectChanges();
        expect(component.editingRule()?.id).toBe(2);
        expect(el.querySelector('h3')?.textContent).toContain('Regel bearbeiten');
        // Beim Bearbeiten lädt die Vorschau sofort – mit der ID der Regel
        const preview = httpMock.expectOne('api/rules/preview');
        expect(preview.request.body).toMatchObject({
          ruleId: 2,
          pattern: 'Miete',
          minCents: 50000,
        });
        preview.flush({
          matchCount: 0,
          otherCategoryCount: 0,
          fixedCount: 0,
          shadowedCount: 0,
          shadowedBy: [],
          coveredBy: null,
          transactions: [],
        });

        component.saveRule({ ...ruleInput, categoryId: 2, priority: 0 });
        const req = httpMock.expectOne('api/rules/2');
        expect(req.request.method).toBe('PATCH');
        req.flush({ ...createMockRules()[1], priority: 0, maxCents: 2000 });
        expect(component.rules().map((r) => r.id)).toEqual([2, 1]);
        expect(component.editingRule()).toBeNull();
      });

      it('bricht das Bearbeiten ab und beendet es beim Löschen der Regel', async () => {
        const { component } = await setup();
        component.editRule(createMockRules()[0]!);
        component.cancelEditRule();
        expect(component.editingRule()).toBeNull();
        expect(component.ruleDraft().pattern).toBe('');

        component.editRule(createMockRules()[0]!);
        component.deleteRule(1);
        httpMock.expectOne('api/rules/1').flush(null);
        expect(component.editingRule()).toBeNull();
      });

      it('lädt beim Öffnen des Tabs die Auswertung und weist auf Regeln hin, die nie greifen', async () => {
        const { fixture, component } = await setup();
        const el = fixture.nativeElement as HTMLElement;
        el.querySelectorAll<HTMLButtonElement>('.tab')[1]!.click();
        fixture.detectChanges();
        const stats: RuleStats[] = [
          { ruleId: 1, matchCount: 4, effectiveCount: 4, shadowedBy: [], coveredBy: null },
          { ruleId: 2, matchCount: 2, effectiveCount: 0, shadowedBy: [1], coveredBy: null },
        ];
        httpMock.expectOne('api/rules/analysis').flush(stats);
        fixture.detectChanges();

        const badge = el.querySelector('.badge-warning');
        expect(badge?.textContent).toContain('Greift nicht');
        expect(badge?.getAttribute('title')).toContain('„REWE“ → Lebensmittel (Priorität 1)');
        expect(el.querySelector('thead')?.textContent).toContain('Buchungen');
        expect(component.ruleHint(createMockRules()[0]!)).toBeNull();

        component.ruleStats.set(new Map([[2, { ...stats[1]!, coveredBy: 1 }]]));
        expect(component.ruleHint(createMockRules()[1]!)?.label).toBe('Greift nie');
        expect(component.statsTitle(stats[1])).toBe('Trifft 2 Buchungen, greift bei 0');

        // Nach Änderungen wird die Auswertung aktualisiert.
        component.deleteRule(1);
        httpMock.expectOne('api/rules/1').flush(null);
        httpMock.expectOne('api/rules/analysis').flush([]);
      });

      it('meldet Fehler beim Laden der Auswertung', async () => {
        const { component } = await setup();
        component.openRules();
        httpMock.expectOne('api/rules/analysis').error(new ProgressEvent('error'));
        expect(component.errorMsg()).toContain('Auswertung');
      });

      it('löscht eine Regel über den Button im Regel-Tab', async () => {
        const { fixture, component } = await setup();
        component.activeTab.set('rules');
        fixture.detectChanges();

        (fixture.nativeElement as HTMLElement)
          .querySelector<HTMLButtonElement>('.btn-danger')!
          .click();
        const req = httpMock.expectOne('api/rules/1');
        expect(req.request.method).toBe('DELETE');
        req.flush(null);
        expect(component.rules().map((r) => r.id)).toEqual([2]);
      });

      it('zeigt Fehler beim Löschen einer Regel an', async () => {
        const { component } = await setup();
        component.deleteRule(1);
        httpMock.expectOne('api/rules/1').error(new ProgressEvent('error'));
        expect(component.errorMsg()).toBe('Fehler beim Löschen');
        expect(component.rules()).toHaveLength(2);
      });

      it('wendet Regeln neu an und zeigt Fortschritt und Ergebnis', async () => {
        const { fixture, component } = await setup();
        component.activeTab.set('rules');
        fixture.detectChanges();
        const el = fixture.nativeElement as HTMLElement;
        const button = el.querySelector<HTMLButtonElement>('.btn-secondary')!;

        button.click();
        fixture.detectChanges();
        expect(component.reapplying()).toBe(true);
        expect(button.disabled).toBe(true);
        expect(button.textContent).toContain('Wende an');

        const req = httpMock.expectOne('api/rules/reapply');
        expect(req.request.method).toBe('POST');
        req.flush({ updated: 7 });
        fixture.detectChanges();

        expect(component.reapplying()).toBe(false);
        expect(el.querySelector('.success-msg')?.textContent).toContain('7 Buchungen aktualisiert');
      });

      it('setzt den Fortschritt auch bei Fehlern zurück', async () => {
        const { component } = await setup();
        component.reapplyRules();
        httpMock.expectOne('api/rules/reapply').error(new ProgressEvent('error'));
        expect(component.reapplying()).toBe(false);
        expect(component.reapplyMsg()).toBe('');
        expect(component.errorMsg()).toBe('Regeln konnten nicht angewendet werden');
      });
    });

    describe('Auszüge', () => {
      it('löscht einen Auszug nach Bestätigung', async () => {
        const { fixture, component } = await setup();
        vi.spyOn(window, 'confirm').mockReturnValue(true);
        component.activeTab.set('statements');
        fixture.detectChanges();

        (fixture.nativeElement as HTMLElement)
          .querySelector<HTMLButtonElement>('.btn-danger')!
          .click();
        const req = httpMock.expectOne('api/statements/1');
        expect(req.request.method).toBe('DELETE');
        req.flush(null);
        fixture.detectChanges();

        expect(component.statements()).toEqual([]);
        expect((fixture.nativeElement as HTMLElement).querySelector('.empty')).toBeTruthy();
      });

      it('löscht nicht ohne Bestätigung', async () => {
        const { component } = await setup();
        vi.spyOn(window, 'confirm').mockReturnValue(false);
        component.deleteStatement(1);
        httpMock.expectNone('api/statements/1');
      });

      it('zeigt Fehler beim Löschen an', async () => {
        const { component } = await setup();
        vi.spyOn(window, 'confirm').mockReturnValue(true);
        component.deleteStatement(1);
        httpMock.expectOne('api/statements/1').flush({ error: 'Nicht gefunden' }, serverError(404));
        expect(component.errorMsg()).toBe('Nicht gefunden');
        expect(component.statements()).toHaveLength(1);
      });
    });

    it.each([
      ['api/rules', 'Regeln konnten nicht geladen werden'],
      ['api/statements', 'Auszüge konnten nicht geladen werden'],
    ])('meldet Ladefehler von %s', async (url, message) => {
      const fixture = TestBed.createComponent(SettingsComponent);
      fixture.detectChanges();
      for (const u of ['api/categories', 'api/rules', 'api/statements']) {
        const req = httpMock.expectOne(u);
        if (u === url) req.error(new ProgressEvent('error'));
        else req.flush([]);
      }
      expect(fixture.componentInstance.errorMsg()).toBe(message);
    });
  });

  describe('Konten', () => {
    const accounts = (): Account[] => [
      {
        id: 1,
        iban: 'DE12345678901234567890',
        bank: 'ING',
        name: 'ING ••7890',
        color: '#2196f3',
        sort: 0,
        includeInReports: true,
        statementCount: 2,
        balanceCents: 123456,
        balanceMonth: '2026-10',
      },
    ];

    async function openAccountsTab() {
      const fixture = TestBed.createComponent(SettingsComponent);
      fixture.detectChanges();
      httpMock.expectOne((req) => req.url.includes('api/categories')).flush([]);
      httpMock.expectOne((req) => req.url.includes('api/rules')).flush([]);
      httpMock.expectOne((req) => req.url.includes('api/statements')).flush([]);
      httpMock.expectOne('api/accounts').flush(accounts());
      await fixture.whenStable();
      fixture.componentInstance.activeTab.set('accounts');
      fixture.detectChanges();
      return fixture;
    }

    it('zeigt Konten mit Saldo und Anzahl Auszüge', async () => {
      const fixture = await openAccountsTab();
      // Bei nur einem Konto gibt es keine Kontoauswahl und damit kein Standardkonto
      expect(
        (fixture.nativeElement as HTMLElement).querySelector('select[aria-label="Standardkonto"]'),
      ).toBeNull();
      const row = (fixture.nativeElement as HTMLElement).querySelector('tbody tr')!;
      expect((row.querySelector('.account-name') as HTMLInputElement).value).toBe('ING ••7890');
      expect(row.textContent).toContain('DE12345678901234567890');
      expect(row.textContent).toContain('1.234,56');
      expect(row.textContent).toContain('Stand');
    });

    it('benennt ein Konto um und ignoriert leere Namen', async () => {
      const fixture = await openAccountsTab();
      const input = (fixture.nativeElement as HTMLElement).querySelector(
        '.account-name',
      ) as HTMLInputElement;

      input.value = '  ';
      input.dispatchEvent(new Event('change'));
      expect(input.value).toBe('ING ••7890');

      input.value = 'Girokonto';
      input.dispatchEvent(new Event('change'));
      const req = httpMock.expectOne('api/accounts/1');
      expect(req.request.method).toBe('PATCH');
      expect(req.request.body).toEqual({ name: 'Girokonto' });
      req.flush({ ...accounts()[0], name: 'Girokonto' });
      httpMock.expectOne((r) => r.url.includes('api/statements')).flush([]);
      expect(fixture.componentInstance.accountList()[0]!.name).toBe('Girokonto');
    });

    it('schaltet „In Alle Konten“ um', async () => {
      const fixture = await openAccountsTab();
      const checkbox = (fixture.nativeElement as HTMLElement).querySelector(
        'input[type=checkbox]',
      ) as HTMLInputElement;
      checkbox.checked = false;
      checkbox.dispatchEvent(new Event('change'));
      const req = httpMock.expectOne('api/accounts/1');
      expect(req.request.body).toEqual({ includeInReports: false });
      req.flush({ ...accounts()[0], includeInReports: false });
      expect(fixture.componentInstance.accountList()[0]!.includeInReports).toBe(false);
    });

    it('löscht ein Konto nach Bestätigung und lädt Konten und Auszüge neu', async () => {
      const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
      const fixture = await openAccountsTab();
      (
        (fixture.nativeElement as HTMLElement).querySelector('tbody .btn-danger') as HTMLElement
      ).click();
      expect(confirmSpy.mock.calls[0]![0]).toContain('2 Auszüge');
      const req = httpMock.expectOne('api/accounts/1');
      expect(req.request.method).toBe('DELETE');
      req.flush(null);
      httpMock.expectOne('api/accounts').flush([]);
      httpMock.expectOne((r) => r.url.includes('api/statements')).flush([]);
      confirmSpy.mockRestore();
    });

    it('ändert die Farbe und lässt einen unveränderten Namen unangetastet', async () => {
      const fixture = await openAccountsTab();
      const el = fixture.nativeElement as HTMLElement;
      const name = el.querySelector('.account-name') as HTMLInputElement;
      name.dispatchEvent(new Event('change'));

      const color = el.querySelector('input[type=color]') as HTMLInputElement;
      color.value = '#00ff00';
      color.dispatchEvent(new Event('change'));
      const req = httpMock.expectOne('api/accounts/1');
      expect(req.request.body).toEqual({ color: '#00ff00' });
      req.flush({ ...accounts()[0], color: '#00ff00' });
      expect(fixture.componentInstance.accountList()[0]!.color).toBe('#00ff00');
    });

    it('zeigt Fehler beim Ändern und Löschen an', async () => {
      vi.spyOn(window, 'confirm').mockReturnValue(true);
      const fixture = await openAccountsTab();
      const component = fixture.componentInstance;

      component.updateAccount(accounts()[0]!, { name: 'X' });
      httpMock
        .expectOne('api/accounts/1')
        .flush({ error: 'Name ist erforderlich' }, { status: 400, statusText: 'Bad Request' });
      expect(component.errorMsg()).toBe('Name ist erforderlich');

      component.updateAccount(accounts()[0]!, { color: '#000000' });
      httpMock.expectOne('api/accounts/1').error(new ProgressEvent('error'));
      expect(component.errorMsg()).toBe('Konto konnte nicht geändert werden');

      component.deleteAccount(accounts()[0]!);
      httpMock.expectOne('api/accounts/1').error(new ProgressEvent('error'));
      expect(component.errorMsg()).toBe('Fehler beim Löschen');
      vi.restoreAllMocks();
    });

    it('löscht nichts, wenn das Löschen abgebrochen wird', async () => {
      vi.spyOn(window, 'confirm').mockReturnValue(false);
      const fixture = await openAccountsTab();
      fixture.componentInstance.deleteAccount(accounts()[0]!);
      httpMock.expectNone('api/accounts/1');
      vi.restoreAllMocks();
    });

    it('meldet Ladefehler und zeigt ohne Konten einen Hinweis', async () => {
      const fixture = TestBed.createComponent(SettingsComponent);
      fixture.detectChanges();
      httpMock.expectOne((req) => req.url.includes('api/categories')).flush([]);
      httpMock.expectOne((req) => req.url.includes('api/rules')).flush([]);
      httpMock.expectOne((req) => req.url.includes('api/statements')).flush([]);
      httpMock.expectOne('api/accounts').error(new ProgressEvent('error'));
      await fixture.whenStable();
      fixture.componentInstance.activeTab.set('accounts');
      fixture.detectChanges();
      expect(fixture.componentInstance.errorMsg()).toBe('Konten konnten nicht geladen werden');
      expect((fixture.nativeElement as HTMLElement).textContent).toContain('Noch keine Konten');
    });

    it('zeigt „—“ für Konten ohne Auszug und schaltet über die Tab-Leiste um', async () => {
      const fixture = TestBed.createComponent(SettingsComponent);
      fixture.detectChanges();
      httpMock.expectOne((req) => req.url.includes('api/categories')).flush([]);
      httpMock.expectOne((req) => req.url.includes('api/rules')).flush([]);
      httpMock.expectOne((req) => req.url.includes('api/statements')).flush([]);
      httpMock
        .expectOne('api/accounts')
        .flush([{ ...accounts()[0], statementCount: 0, balanceCents: null, balanceMonth: null }]);
      await fixture.whenStable();
      const el = fixture.nativeElement as HTMLElement;
      (
        [...el.querySelectorAll('.tab')].find((t) =>
          t.textContent?.includes('Konten'),
        ) as HTMLElement
      ).click();
      httpMock.expectOne('api/settings').flush({ initialMonth: 'current', defaultAccountId: null });
      fixture.detectChanges();
      expect(fixture.componentInstance.activeTab()).toBe('accounts');
      expect(el.querySelector('tbody tr')?.textContent).toContain('—');
      expect(
        fixture.componentInstance.balanceLabel(fixture.componentInstance.accountList()[0]!),
      ).toBe('');
    });
  });

  describe('Standardkonto', () => {
    const account = (id: number, name: string): Account => ({
      id,
      iban: `DE0000000000000000000${id}`,
      bank: 'ING',
      name,
      color: '#2196f3',
      sort: id,
      includeInReports: id === 1,
      statementCount: 1,
      balanceCents: null,
      balanceMonth: null,
    });

    async function openTab(defaultAccountId: number | null) {
      const fixture = TestBed.createComponent(SettingsComponent);
      fixture.detectChanges();
      httpMock.expectOne('api/categories').flush([]);
      httpMock.expectOne('api/rules').flush([]);
      httpMock.expectOne('api/statements').flush([]);
      httpMock.expectOne('api/accounts').flush([account(1, 'Giro'), account(2, 'Tagesgeld')]);
      await fixture.whenStable();
      const el = fixture.nativeElement as HTMLElement;
      Array.from(el.querySelectorAll<HTMLButtonElement>('.tab'))
        .find((t) => t.textContent?.includes('Konten'))!
        .click();
      httpMock.expectOne('api/settings').flush({ initialMonth: 'current', defaultAccountId });
      await fixture.whenStable();
      fixture.detectChanges();
      const select = el.querySelector<HTMLSelectElement>('select[aria-label="Standardkonto"]')!;
      return { fixture, select };
    }

    beforeEach(() => localStorage.clear());

    it('zeigt das gespeicherte Standardkonto und „Kein Standard“ zur Wahl', async () => {
      const { select } = await openTab(2);
      expect(select.value).toBe('2');
      expect(Array.from(select.options).map((o) => o.textContent?.trim())).toEqual([
        'Kein Standard',
        'Giro',
        'Tagesgeld',
      ]);
    });

    it('speichert das Standardkonto serverseitig und übernimmt es in die Kontoauswahl', async () => {
      const { fixture, select } = await openTab(null);
      expect(select.value).toBe('');
      select.value = '2';
      select.dispatchEvent(new Event('change'));

      const req = httpMock.expectOne('api/settings');
      expect(req.request.method).toBe('PUT');
      expect(req.request.body).toEqual({ defaultAccountId: 2 });
      req.flush({ initialMonth: 'current', defaultAccountId: 2 });
      await fixture.whenStable();
      expect(TestBed.inject(SettingsService).defaultAccountId()).toBe(2);
      expect(TestBed.inject(AccountService).selectedId()).toBe(2);

      select.value = '';
      select.dispatchEvent(new Event('change'));
      const clear = httpMock.expectOne('api/settings');
      expect(clear.request.body).toEqual({ defaultAccountId: null });
      clear.flush({ initialMonth: 'current', defaultAccountId: null });
      await fixture.whenStable();
      expect(TestBed.inject(SettingsService).defaultAccountId()).toBeNull();
    });

    it('setzt die Auswahl bei Fehlern zurück', async () => {
      const { fixture, select } = await openTab(1);
      select.value = '2';
      select.dispatchEvent(new Event('change'));
      httpMock
        .expectOne('api/settings')
        .flush(
          { error: 'Standardkonto nicht gefunden' },
          { status: 400, statusText: 'Bad Request' },
        );
      await fixture.whenStable();
      expect(select.value).toBe('1');
      expect(fixture.componentInstance.errorMsg()).toBe('Standardkonto nicht gefunden');
    });

    it('fällt nach dem Löschen des Standardkontos auf „Kein Standard“ zurück', async () => {
      vi.spyOn(window, 'confirm').mockReturnValue(true);
      const { fixture } = await openTab(2);
      fixture.componentInstance.deleteAccount(account(2, 'Tagesgeld'));
      httpMock.expectOne('api/accounts/2').flush(null);
      httpMock.expectOne('api/accounts').flush([account(1, 'Giro')]);
      httpMock.expectOne('api/statements').flush([]);
      expect(TestBed.inject(SettingsService).defaultAccountId()).toBeNull();
    });
  });

  describe('Allgemein', () => {
    async function openGeneralTab(initialMonth: 'current' | 'previous' = 'current') {
      const fixture = TestBed.createComponent(SettingsComponent);
      fixture.detectChanges();
      httpMock.expectOne('api/categories').flush([]);
      httpMock.expectOne('api/rules').flush([]);
      httpMock.expectOne('api/statements').flush([]);
      const el = fixture.nativeElement as HTMLElement;
      Array.from(el.querySelectorAll<HTMLButtonElement>('.tab'))
        .find((t) => t.textContent?.includes('Allgemein'))!
        .click();
      httpMock.expectOne('api/settings').flush({ initialMonth, defaultAccountId: null });
      await fixture.whenStable();
      fixture.detectChanges();
      const select = el.querySelector<HTMLSelectElement>('select[aria-label="Monat beim Öffnen"]')!;
      return { fixture, select };
    }

    it('zeigt den gespeicherten Monat beim Öffnen', async () => {
      const { select } = await openGeneralTab('previous');
      expect(select.value).toBe('previous');
      expect(Array.from(select.options).map((o) => o.textContent?.trim())).toEqual([
        'Aktueller Monat',
        'Letzter Monat',
      ]);
    });

    it('speichert die Auswahl serverseitig', async () => {
      const { fixture, select } = await openGeneralTab();
      select.value = 'previous';
      select.dispatchEvent(new Event('change'));

      const req = httpMock.expectOne('api/settings');
      expect(req.request.method).toBe('PUT');
      expect(req.request.body).toEqual({ initialMonth: 'previous' });
      req.flush({ initialMonth: 'previous', defaultAccountId: null });
      await fixture.whenStable();
      expect(TestBed.inject(SettingsService).initialMonth()).toBe('previous');
      expect(fixture.componentInstance.settingsBusy()).toBe(false);
    });

    it('setzt die Auswahl bei Fehlern zurück und zeigt die Server-Meldung', async () => {
      const { fixture, select } = await openGeneralTab();
      select.value = 'previous';
      select.dispatchEvent(new Event('change'));

      httpMock
        .expectOne('api/settings')
        .flush({ error: 'Ungültig' }, { status: 400, statusText: 'Bad Request' });
      await fixture.whenStable();
      expect(select.value).toBe('current');
      expect(fixture.componentInstance.errorMsg()).toBe('Ungültig');
      expect(TestBed.inject(SettingsService).initialMonth()).toBe('current');
    });
  });

  describe('Datensicherung', () => {
    const importResult = (overrides: Partial<BackupImportResult> = {}): BackupImportResult => ({
      categoriesCreated: 2,
      categoriesUpdated: 3,
      categoriesDeleted: 0,
      rulesCreated: 4,
      rulesDeleted: 0,
      accountsCreated: 1,
      accountsUpdated: 0,
      assignmentsApplied: 5,
      assignmentsPending: 6,
      assignmentsSkipped: 0,
      reapplied: 0,
      warnings: [],
      ...overrides,
    });

    async function openBackupTab(pending = 0) {
      const fixture = TestBed.createComponent(SettingsComponent);
      fixture.detectChanges();
      httpMock.expectOne('api/categories').flush([]);
      httpMock.expectOne('api/rules').flush([]);
      httpMock.expectOne('api/statements').flush([]);
      const el = fixture.nativeElement as HTMLElement;
      (
        [...el.querySelectorAll('.tab')].find((t) =>
          t.textContent?.includes('Datensicherung'),
        ) as HTMLElement
      ).click();
      httpMock.expectOne('api/backup/status').flush({ pendingAssignments: pending });
      await fixture.whenStable();
      fixture.detectChanges();
      return { fixture, component: fixture.componentInstance, el };
    }

    const backupFile = (content: string) =>
      new File([content], 'sicherung.json', { type: 'application/json' });

    afterEach(() => vi.restoreAllMocks());

    it('lädt den Status und zeigt vorgemerkte Zuordnungen, die verworfen werden können', async () => {
      const { fixture, component, el } = await openBackupTab(7);
      expect(component.activeTab()).toBe('backup');
      expect(el.textContent).toContain('7 manuelle Zuordnungen warten');

      vi.spyOn(window, 'confirm').mockReturnValue(true);
      (el.querySelector('.backup .btn-danger') as HTMLButtonElement).click();
      const req = httpMock.expectOne('api/backup/pending');
      expect(req.request.method).toBe('DELETE');
      req.flush(null);
      fixture.detectChanges();
      expect(component.pendingAssignments()).toBe(0);
      expect(el.textContent).not.toContain('warten auf den Import');
    });

    it('verwirft nichts ohne Bestätigung und meldet Fehler', async () => {
      const { component } = await openBackupTab(1);
      vi.spyOn(window, 'confirm').mockReturnValue(false);
      component.clearPending();
      httpMock.expectNone('api/backup/pending');

      vi.spyOn(window, 'confirm').mockReturnValue(true);
      component.clearPending();
      httpMock.expectOne('api/backup/pending').error(new ProgressEvent('error'));
      expect(component.errorMsg()).toBe('Vormerkungen konnten nicht verworfen werden');

      component.loadBackupStatus();
      httpMock.expectOne('api/backup/status').error(new ProgressEvent('error'));
      expect(component.errorMsg()).toContain('Status der Datensicherung');
    });

    it('exportiert die Sicherung als JSON-Datei', async () => {
      const { component, el } = await openBackupTab();
      const download = vi.spyOn(component, 'downloadJson').mockImplementation(() => undefined);

      (el.querySelector('.backup .btn-primary') as HTMLButtonElement).click();
      expect(component.backupBusy()).toBe(true);
      httpMock.expectOne('api/backup').flush({ format: 'haushaltsbuch-datensicherung' });

      expect(download).toHaveBeenCalledWith(
        { format: 'haushaltsbuch-datensicherung' },
        expect.stringMatching(/^haushaltsbuch-datensicherung-\d{4}-\d{2}-\d{2}\.json$/),
      );
      expect(component.backupBusy()).toBe(false);
    });

    it('meldet Fehler beim Export', async () => {
      const { component } = await openBackupTab();
      component.exportBackup();
      httpMock.expectOne('api/backup').error(new ProgressEvent('error'));
      expect(component.errorMsg()).toBe('Datensicherung konnte nicht erstellt werden');
      expect(component.backupBusy()).toBe(false);
    });

    it('downloadJson erzeugt einen Download-Link', async () => {
      const { component } = await openBackupTab();
      const createUrl = vi.fn(() => 'blob:test');
      const revokeUrl = vi.fn();
      Object.assign(URL, { createObjectURL: createUrl, revokeObjectURL: revokeUrl });
      const click = vi
        .spyOn(HTMLAnchorElement.prototype, 'click')
        .mockImplementation(() => undefined);

      component.downloadJson({ a: 1 }, 'x.json');
      expect(createUrl).toHaveBeenCalledWith(expect.any(Blob));
      expect(click).toHaveBeenCalled();
      expect(revokeUrl).toHaveBeenCalledWith('blob:test');
    });

    it('importiert zusammenführend, zeigt das Ergebnis und lädt die Daten neu', async () => {
      const { fixture, component, el } = await openBackupTab();
      const backup = { format: 'haushaltsbuch-datensicherung', version: 1 };
      const input = el.querySelector('input[type=file]') as HTMLInputElement;
      Object.defineProperty(input, 'files', { value: [backupFile(JSON.stringify(backup))] });
      input.dispatchEvent(new Event('change'));
      await vi
        .waitFor(() => httpMock.expectOne('api/backup/import'), { timeout: 1000 })
        .then((req) => {
          expect(req.request.body).toEqual({ mode: 'merge', backup });
          req.flush(importResult({ warnings: ['Achtung'] }));
        });

      httpMock.expectOne('api/categories').flush(createMockCategories());
      httpMock.expectOne('api/rules').flush(createMockRules());
      httpMock.expectOne('api/statements').flush([]);
      httpMock.expectOne('api/backup/status').flush({ pendingAssignments: 6 });
      fixture.detectChanges();

      expect(component.backupMsg()).toContain('5 übernommen, 6 vorgemerkt');
      expect(component.categories()).toHaveLength(3);
      expect(el.textContent).toContain('Achtung');
      expect(el.textContent).toContain('6 manuelle Zuordnungen warten');
    });

    it('fragt beim Ersetzen nach und bricht ohne Bestätigung ab', async () => {
      const { component } = await openBackupTab();
      component.importMode = 'replace';
      const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
      await component.importBackupFile(backupFile('{}'));
      expect(confirmSpy).toHaveBeenCalled();
      httpMock.expectNone('api/backup/import');

      confirmSpy.mockReturnValue(true);
      await component.importBackupFile(backupFile('{}'));
      const req = httpMock.expectOne('api/backup/import');
      expect(req.request.body.mode).toBe('replace');
      req.flush(
        { error: 'Die Datei ist keine Datensicherung des Haushaltsbuchs.' },
        { status: 400, statusText: 'Bad Request' },
      );
      expect(component.errorMsg()).toBe('Die Datei ist keine Datensicherung des Haushaltsbuchs.');
      expect(component.backupBusy()).toBe(false);
    });

    it('meldet ungültiges JSON ohne Request', async () => {
      const { component } = await openBackupTab();
      await component.importBackupFile(backupFile('kein json'));
      httpMock.expectNone('api/backup/import');
      expect(component.errorMsg()).toBe('Die Datei ist keine gültige JSON-Datei.');
    });

    it('ignoriert eine leere Dateiauswahl', async () => {
      const { component } = await openBackupTab();
      const input = document.createElement('input');
      await component.onBackupFileSelected({ target: input } as unknown as Event);
      httpMock.expectNone('api/backup/import');
    });

    it('fasst das Import-Ergebnis zusammen', () => {
      expect(backupSummary(importResult())).toBe(
        'Import abgeschlossen. Kategorien: 2 neu, 3 aktualisiert · Regeln: 4 neu · ' +
          'Konten: 1 neu, 0 aktualisiert · Manuelle Zuordnungen: 5 übernommen, 6 vorgemerkt',
      );
      expect(
        backupSummary(
          importResult({
            categoriesDeleted: 1,
            rulesDeleted: 2,
            assignmentsSkipped: 3,
            reapplied: 4,
          }),
        ),
      ).toBe(
        'Import abgeschlossen. Kategorien: 2 neu, 3 aktualisiert, 1 gelöscht · ' +
          'Regeln: 4 neu, 2 gelöscht · Konten: 1 neu, 0 aktualisiert · ' +
          'Manuelle Zuordnungen: 5 übernommen, 6 vorgemerkt, 3 übersprungen · ' +
          '4 Buchungen neu kategorisiert',
      );
    });
  });
});
