import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import RuleEditorComponent, {
  EMPTY_RULE_DRAFT,
  previewSummary,
  ruleLabel,
  type RuleDraft,
} from './rule-editor.component';
import type {
  Category,
  Rule,
  RuleInput,
  RulePreview,
  Transaction,
} from '../../../shared/api-types';

const categories: Category[] = [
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
    name: 'Gehalt',
    color: '#03a9f4',
    kind: 'income',
    sort: 2,
    isDefault: false,
    budgetCents: null,
  },
];
const rules: Rule[] = [
  {
    id: 7,
    categoryId: 2,
    field: 'counterparty',
    matchType: 'contains',
    pattern: 'ARBEITGEBER',
    priority: 10,
    direction: 'any',
    minCents: null,
    maxCents: null,
  },
];
const tx = (overrides: Partial<Transaction>): Transaction => ({
  id: 1,
  statementId: 1,
  accountId: 1,
  bookingDate: '2026-11-15',
  valueDate: '2026-11-15',
  type: 'Lastschrift',
  counterparty: 'Arbeitgeber AG',
  purpose: 'Kantine November',
  amountCents: -4200,
  categoryId: 2,
  categorySource: 'rule',
  ruleId: 7,
  ...overrides,
});
const preview = (overrides: Partial<RulePreview> = {}): RulePreview => ({
  matchCount: 3,
  otherCategoryCount: 2,
  fixedCount: 1,
  shadowedCount: 2,
  shadowedBy: [7],
  coveredBy: null,
  transactions: [tx({ id: 1 }), tx({ id: 2, categoryId: 1, categorySource: 'manual' })],
  ...overrides,
});

describe('RuleEditorComponent', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [RuleEditorComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });
  afterEach(() => httpMock.verify());

  function create(inputs: Record<string, unknown> = {}) {
    const fixture = TestBed.createComponent(RuleEditorComponent);
    fixture.componentRef.setInput('categories', categories);
    fixture.componentRef.setInput('rules', rules);
    for (const [key, value] of Object.entries(inputs)) fixture.componentRef.setInput(key, value);
    fixture.detectChanges();
    return { fixture, component: fixture.componentInstance };
  }

  const draft: RuleDraft = {
    ...EMPTY_RULE_DRAFT,
    categoryId: 1,
    field: 'counterparty',
    pattern: 'ARBEITGEBER',
    direction: 'out',
    maxCents: 5000,
  };

  it('übernimmt den Entwurf und gibt eine geprüfte Regel aus', () => {
    const { component } = create({ draft });
    expect(component.categoryId).toBe('1');
    expect(component.maxEuro).toBe('50,00');

    const saved: RuleInput[] = [];
    component.save.subscribe((input) => saved.push(input));
    component.minEuro = '1,50';
    component.priority = '40';
    component.submit();
    expect(saved).toEqual([
      {
        categoryId: 1,
        field: 'counterparty',
        matchType: 'contains',
        pattern: 'ARBEITGEBER',
        priority: 40,
        direction: 'out',
        minCents: 150,
        maxCents: 5000,
      },
    ]);
  });

  it.each<[string, Partial<RuleEditorComponent>, string]>([
    ['ohne Kategorie', { categoryId: '' }, 'Kategorie'],
    ['ohne Muster', { pattern: '  ' }, 'Muster'],
    ['mit ungültigem Betrag', { minEuro: '-3' }, 'positive Zahl'],
    ['mit vertauschten Grenzen', { minEuro: '100', maxEuro: '10' }, '„von“'],
    ['mit ungültiger Priorität', { priority: '1.5' }, 'Priorität'],
  ])('meldet Eingabefehler %s', (_label, values, message) => {
    const { component } = create({ draft });
    Object.assign(component, values);
    const saved: RuleInput[] = [];
    component.save.subscribe((input) => saved.push(input));
    component.submit();
    component.runPreview();
    expect(saved).toEqual([]);
    expect(component.error()).toContain(message);
    httpMock.expectNone('api/rules/preview');
  });

  it('zeigt die Vorschau mit Zählern, Hinweisen und Liste', () => {
    const { fixture, component } = create({ draft, ruleId: 3 });
    const el = fixture.nativeElement as HTMLElement;
    el.querySelector<HTMLButtonElement>('.btn-secondary')!.click();
    expect(component.previewing()).toBe(true);
    const req = httpMock.expectOne('api/rules/preview');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toMatchObject({ ruleId: 3, direction: 'out', maxCents: 5000 });
    req.flush(preview());
    fixture.detectChanges();

    expect(component.previewing()).toBe(false);
    expect(el.querySelector('.summary')?.textContent).toContain(
      'Trifft 3 Buchungen, davon 2 mit anderer Kategorie.',
    );
    expect(el.textContent).toContain('1 davon sind manuell zugeordnet');
    expect(el.querySelector('.warning-msg')?.textContent).toContain(
      '„ARBEITGEBER“ → Gehalt (Priorität 10)',
    );
    const rows = el.querySelectorAll('.preview-table tbody tr');
    expect(rows).toHaveLength(2);
    expect(rows[0]!.classList.contains('other')).toBe(true);
    expect(rows[1]!.classList.contains('other')).toBe(false);
    expect(rows[1]!.textContent).toContain('(manuell)');
    expect(el.textContent).toContain('… und 1 weitere');

    // Geänderte Eingaben markieren die Vorschau als veraltet.
    el.querySelector<HTMLInputElement>('.pattern')!.dispatchEvent(
      new Event('input', { bubbles: true }),
    );
    fixture.detectChanges();
    expect(component.stale()).toBe(true);
    expect(el.querySelector('.preview')?.classList.contains('stale')).toBe(true);
  });

  it('weist auf eine Regel hin, die nie greifen würde', () => {
    const { fixture, component } = create({ draft });
    component.runPreview();
    httpMock.expectOne('api/rules/preview').flush(preview({ coveredBy: 7 }));
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Greift nie');
  });

  it('lädt die Vorschau automatisch und übernimmt Vorschläge', () => {
    const { fixture, component } = create({
      draft,
      autoPreview: true,
      suggestions: [
        { label: 'Empfänger', field: 'counterparty', pattern: 'ARBEITGEBER AG' },
        { label: 'Verwendungszweck', field: 'purpose', pattern: 'KANTINE' },
      ],
    });
    const req = httpMock.expectOne('api/rules/preview');
    expect(req.request.body).not.toHaveProperty('ruleId');
    req.flush(preview({ matchCount: 0, transactions: [] }));
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.summary')?.textContent).toContain('keine');

    el.querySelectorAll<HTMLButtonElement>('.chip')[1]!.click();
    fixture.detectChanges();
    expect(component.field).toBe('purpose');
    expect(component.pattern).toBe('KANTINE');
    expect(component.stale()).toBe(true);
    expect(el.querySelectorAll('.chip.active')).toHaveLength(1);
  });

  it('zeigt Fehler der Vorschau an und bietet Abbrechen an', () => {
    const { fixture, component } = create({ draft, cancelable: true });
    let cancelled = 0;
    component.cancelled.subscribe(() => cancelled++);
    component.runPreview();
    httpMock
      .expectOne('api/rules/preview')
      .flush({ error: 'Ungültiges Regex-Muster' }, { status: 400, statusText: 'Bad Request' });
    expect(component.error()).toBe('Ungültiges Regex-Muster');
    expect(component.previewing()).toBe(false);

    const buttons = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>(
      '.btn-secondary',
    );
    buttons[buttons.length - 1]!.click();
    expect(cancelled).toBe(1);
  });

  it('beschreibt Regeln und Treffer', () => {
    expect(ruleLabel(7, rules, categories)).toBe('„ARBEITGEBER“ → Gehalt (Priorität 10)');
    expect(ruleLabel(99, rules, categories)).toBe('Regel 99');
    expect(previewSummary(preview({ matchCount: 1, otherCategoryCount: 0 }))).toBe(
      'Trifft 1 Buchung, davon 0 mit anderer Kategorie.',
    );
  });
});
