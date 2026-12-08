import { Component, signal, computed, effect, inject } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ActivatedRoute, type ParamMap } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AccountService } from '../../core/account.service';
import { apiErrorMessage } from '../../core/api-error';
import { ApiService } from '../../core/api.service';
import { downloadBlob } from '../../core/download';
import { formatEuro, formatMonthYear } from '../../core/format';
import { SettingsService } from '../../core/settings.service';
import { suggestPurposePattern } from '../../core/rule-format';
import AccountSelectComponent from '../../shared/account-select.component';
import RuleEditorComponent, {
  EMPTY_RULE_DRAFT,
  type RuleDraft,
  type RuleSuggestion,
} from '../../shared/rule-editor.component';
import type {
  Category,
  Rule,
  RuleInput,
  Transaction,
  TransactionQuery,
} from '../../../../shared/api-types';

@Component({
  selector: 'app-transactions',
  imports: [DatePipe, AccountSelectComponent, RuleEditorComponent],
  templateUrl: './transactions.component.html',
  styleUrl: './transactions.component.css',
})
export default class TransactionsComponent {
  private api = inject(ApiService);
  readonly accounts = inject(AccountService);
  /** Startmonat laut Einstellung (beim Öffnen per Route-Resolver bereits geladen) */
  private readonly initial = inject(SettingsService).initialYearMonth();
  /** Vorbelegung aus dem Link, z. B. aus der Übersicht (`?year=…&month=…&categoryId=…`) */
  private readonly linked = parseLinkParams(
    inject(ActivatedRoute, { optional: true })?.snapshot.queryParamMap,
  );

  transactions = signal<Transaction[]>([]);
  categories = signal<Category[]>([]);
  loading = signal(false);
  exporting = signal(false);
  error = signal<string | null>(null);
  /** Rückmeldung nach „Regel aus Buchung anlegen“ */
  notice = signal<string | null>(null);

  // Regel aus Buchung anlegen
  /** Buchung, aus der gerade eine Regel angelegt wird; `null` = Dialog geschlossen */
  ruleTx = signal<Transaction | null>(null);
  ruleDraft = signal<RuleDraft>({ ...EMPTY_RULE_DRAFT });
  ruleSuggestions = signal<RuleSuggestion[]>([]);
  rules = signal<Rule[]>([]);
  ruleBusy = signal(false);
  applyRuleNow = signal(true);

  year = signal(this.linked.month ? this.linked.month.year : this.initial.year);
  month = signal(this.linked.month ? this.linked.month.month : this.initial.month);
  categoryId = signal<number | null>(this.linked.categoryId);
  search = signal('');

  monthLabel = computed(() => formatMonthYear(this.year(), this.month()));

  /** Konto-Spalte nur bei „Alle Konten“ und mehreren Konten */
  showAccount = computed(() => this.accounts.hasMultiple() && this.accounts.selectedId() === null);

  query = computed<TransactionQuery>(() => ({
    accountId: this.accounts.selectedId() ?? undefined,
    year: this.year(),
    month: this.month(),
    categoryId: this.categoryId() ?? undefined,
    q: this.search() || undefined,
  }));

  constructor() {
    effect(() => {
      this.load();
    });
  }

  async load() {
    this.loading.set(true);
    this.error.set(null);
    try {
      const [txs, cats] = await Promise.all([
        firstValueFrom(this.api.listTransactions(this.query())),
        firstValueFrom(this.api.listCategories()),
      ]);
      this.transactions.set(txs);
      this.categories.set(cats);
    } catch (err: unknown) {
      this.error.set(apiErrorMessage(err, 'Fehler beim Laden'));
    } finally {
      this.loading.set(false);
    }
  }

  /** Exportiert die aktuell gefilterte Liste (Konto, Monat, Kategorie, Suche) als CSV. */
  async exportCsv() {
    const query = this.query();
    const fileName = `haushaltsbuch-buchungen-${query.year}-${String(query.month).padStart(2, '0')}.csv`;
    this.exporting.set(true);
    this.error.set(null);
    try {
      downloadBlob(await firstValueFrom(this.api.transactionsCsv(query)), fileName);
    } catch (err: unknown) {
      this.error.set(apiErrorMessage(err, 'CSV-Export fehlgeschlagen'));
    } finally {
      this.exporting.set(false);
    }
  }

  categoryName(id: number | null): string {
    if (id === null) return '—';
    return this.categories().find((c) => c.id === id)?.name ?? '—';
  }

  onCategoryChange(tx: Transaction, event: Event) {
    const value = (event.target as HTMLSelectElement).value;
    if (!value) return;
    const newCategoryId = Number(value);
    this.changeCategory(tx, newCategoryId);
  }

  async changeCategory(tx: Transaction, newCategoryId: number) {
    try {
      await firstValueFrom(this.api.patchTransaction(tx.id, { categoryId: newCategoryId }));
      await this.load();
    } catch (err: unknown) {
      this.error.set(apiErrorMessage(err, 'Kategorie konnte nicht geändert werden'));
    }
  }

  /** Öffnet den Dialog „Regel aus Buchung anlegen“ mit Vorschlägen aus Empfänger und Zweck. */
  openRuleEditor(tx: Transaction) {
    const suggestions = ruleSuggestionsFor(tx);
    const first = suggestions[0];
    this.notice.set(null);
    this.ruleSuggestions.set(suggestions);
    this.ruleDraft.set({
      ...EMPTY_RULE_DRAFT,
      categoryId: tx.categoryId,
      field: first?.field ?? 'counterparty',
      pattern: first?.pattern ?? '',
    });
    this.ruleTx.set(tx);
    // Regelliste für die Namen verdeckender Regeln in der Vorschau
    this.api.listRules().subscribe({
      next: (rules) => this.rules.set(rules),
      error: () => this.rules.set([]),
    });
  }

  closeRuleEditor() {
    this.ruleTx.set(null);
  }

  /**
   * Ordnet die Buchung der Kategorie der Regel zu, legt die Regel an und wendet die Regeln auf
   * Wunsch gleich auf alle Buchungen an.
   */
  async createRuleFromTransaction(tx: Transaction, input: RuleInput) {
    const { categoryId, ...rule } = input;
    this.ruleBusy.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(
        this.api.patchTransaction(tx.id, { categoryId, createRule: true, rule }),
      );
      let message = 'Regel angelegt.';
      if (this.applyRuleNow()) {
        const { updated } = await firstValueFrom(this.api.reapplyRules());
        message += ` ${updated} ${updated === 1 ? 'Buchung' : 'Buchungen'} neu zugeordnet.`;
      }
      this.ruleTx.set(null);
      this.notice.set(message);
      await this.load();
    } catch (err: unknown) {
      this.error.set(apiErrorMessage(err, 'Regel konnte nicht angelegt werden'));
    } finally {
      this.ruleBusy.set(false);
    }
  }

  onFilterCategoryChange(event: Event) {
    const val = (event.target as HTMLSelectElement).value;
    this.categoryId.set(val ? Number(val) : null);
  }

  onSearchChange(event: Event) {
    this.search.set((event.target as HTMLInputElement).value);
  }

  prevMonth() {
    let m = this.month() - 1;
    let y = this.year();
    if (m < 1) {
      m = 12;
      y--;
    }
    this.month.set(m);
    this.year.set(y);
  }

  nextMonth() {
    let m = this.month() + 1;
    let y = this.year();
    if (m > 12) {
      m = 1;
      y++;
    }
    this.month.set(m);
    this.year.set(y);
  }

  formatEuro = formatEuro;
}

/** Muster-Vorschläge für eine Regel aus einer Buchung: Empfänger und Verwendungszweck. */
export function ruleSuggestionsFor(tx: Pick<Transaction, 'counterparty' | 'purpose'>) {
  const suggestions: RuleSuggestion[] = [];
  const counterparty = tx.counterparty.trim();
  if (counterparty) {
    suggestions.push({
      label: 'Empfänger',
      field: 'counterparty',
      pattern: counterparty.toUpperCase(),
    });
  }
  const purpose = suggestPurposePattern(tx.purpose);
  if (purpose) suggestions.push({ label: 'Verwendungszweck', field: 'purpose', pattern: purpose });
  return suggestions;
}

/** Liest Monat und Kategorie aus den Query-Parametern; ungültige Werte werden ignoriert. */
export function parseLinkParams(params: ParamMap | undefined): {
  month: { year: number; month: number } | null;
  categoryId: number | null;
} {
  const int = (name: string): number | null => {
    const raw = params?.get(name);
    return raw && /^\d+$/.test(raw) ? Number(raw) : null;
  };
  const year = int('year');
  const month = int('month');
  const categoryId = int('categoryId');
  return {
    month:
      year !== null && month !== null && year >= 1900 && year <= 9999 && month >= 1 && month <= 12
        ? { year, month }
        : null,
    categoryId: categoryId !== null && categoryId > 0 ? categoryId : null,
  };
}
