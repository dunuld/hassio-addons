import { Component, effect, inject, input, output, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { apiErrorMessage } from '../core/api-error';
import { ApiService } from '../core/api.service';
import { formatDate, formatEuro } from '../core/format';
import { euroInputValue, parseEuroInput } from '../core/rule-format';
import type {
  Category,
  Rule,
  RuleConditions,
  RuleDirection,
  RuleField,
  RuleInput,
  RuleMatchType,
  RulePreview,
} from '../../../shared/api-types';

/** Ausgangswerte des Formulars (neue Regel, gespeicherte Regel oder Vorschlag aus einer Buchung). */
export interface RuleDraft extends RuleConditions {
  categoryId: number | null;
  field: RuleField;
  matchType: RuleMatchType;
  pattern: string;
  priority: number;
}

/** Schnellauswahl für das Muster, z. B. „Empfänger“ oder „Verwendungszweck“ einer Buchung. */
export interface RuleSuggestion {
  label: string;
  field: RuleField;
  pattern: string;
}

export const EMPTY_RULE_DRAFT: RuleDraft = {
  categoryId: null,
  field: 'any',
  matchType: 'contains',
  pattern: '',
  priority: 100,
  direction: 'any',
  minCents: null,
  maxCents: null,
};

/** Kurzbezeichnung einer Regel für Hinweise, z. B. `„REWE“ → Lebensmittel (Priorität 50)`. */
export function ruleLabel(id: number, rules: Rule[], categories: Category[]): string {
  const rule = rules.find((r) => r.id === id);
  if (!rule) return `Regel ${id}`;
  const category = categories.find((c) => c.id === rule.categoryId)?.name ?? '?';
  return `„${rule.pattern}“ → ${category} (Priorität ${rule.priority})`;
}

/** „Trifft 23 Buchungen, davon 5 mit anderer Kategorie“ */
export function previewSummary(preview: RulePreview): string {
  if (!preview.matchCount) return 'Trifft keine der vorhandenen Buchungen.';
  const count = preview.matchCount === 1 ? '1 Buchung' : `${preview.matchCount} Buchungen`;
  return `Trifft ${count}, davon ${preview.otherCategoryCount} mit anderer Kategorie.`;
}

/**
 * Formular für eine Regel mit Bedingungen (Richtung, Betragsbereich) und Vorschau der Treffer.
 * Wird in den Einstellungen (Anlegen/Bearbeiten) und in den Transaktionen („Regel aus Buchung“)
 * verwendet; gespeichert wird vom Aufrufer über `save`.
 */
@Component({
  selector: 'app-rule-editor',
  imports: [FormsModule],
  template: `
    <div class="rule-form" (input)="markStale()" (change)="markStale()">
      @if (suggestions().length) {
        <div class="suggestions">
          <span class="label">Muster aus:</span>
          @for (s of suggestions(); track s.label) {
            <button
              type="button"
              class="chip"
              [class.active]="field === s.field && pattern === s.pattern"
              (click)="applySuggestion(s)"
              [title]="s.pattern"
            >
              {{ s.label }}
            </button>
          }
        </div>
      }
      <div class="form-row">
        <select [(ngModel)]="categoryId" class="input" aria-label="Kategorie">
          <option disabled value="">Kategorie wählen</option>
          @for (cat of categories(); track cat.id) {
            <option [value]="cat.id">{{ cat.name }}</option>
          }
        </select>
        <select [(ngModel)]="field" class="input" aria-label="Feld">
          <option value="counterparty">Empfänger</option>
          <option value="purpose">Verwendungszweck</option>
          <option value="any">Beides</option>
        </select>
        <select [(ngModel)]="matchType" class="input" aria-label="Vergleich">
          <option value="contains">Enthält</option>
          <option value="regex">Regex</option>
        </select>
        <input
          [(ngModel)]="pattern"
          placeholder="Muster"
          class="input pattern"
          aria-label="Muster"
        />
      </div>
      <div class="form-row">
        <select [(ngModel)]="direction" class="input" aria-label="Richtung">
          <option value="any">Eingang und Ausgang</option>
          <option value="in">Nur Eingang (Gutschrift)</option>
          <option value="out">Nur Ausgang (Abbuchung)</option>
        </select>
        <label class="amount">
          Betrag von
          <input
            [(ngModel)]="minEuro"
            class="input amount-input"
            inputmode="decimal"
            placeholder="0,00"
            aria-label="Betrag von (Euro, ohne Vorzeichen)"
          />
        </label>
        <label class="amount">
          bis
          <input
            [(ngModel)]="maxEuro"
            class="input amount-input"
            inputmode="decimal"
            placeholder="beliebig"
            aria-label="Betrag bis (Euro, ohne Vorzeichen)"
          />
          €
        </label>
        <label class="amount" title="Kleinere Zahl = wird zuerst geprüft">
          Priorität
          <input
            [(ngModel)]="priority"
            type="number"
            step="1"
            class="input priority-input"
            aria-label="Priorität"
          />
        </label>
      </div>
      <div class="form-row">
        <button
          type="button"
          class="btn-secondary"
          (click)="runPreview()"
          [disabled]="previewing()"
        >
          {{ previewing() ? 'Prüfe …' : 'Vorschau' }}
        </button>
        <button type="button" class="btn-primary" (click)="submit()" [disabled]="busy()">
          {{ submitLabel() }}
        </button>
        @if (cancelable()) {
          <button type="button" class="btn-secondary" (click)="cancelled.emit()">Abbrechen</button>
        }
      </div>
      <p class="hint">
        Beträge ohne Vorzeichen; ob Gutschrift oder Abbuchung, legt die Richtung fest. Leere Felder
        = keine Grenze.
      </p>
      @if (error()) {
        <p class="error-msg">{{ error() }}</p>
      }
    </div>

    @if (preview(); as p) {
      <div class="preview" [class.stale]="stale()">
        @if (stale()) {
          <p class="hint">Eingaben geändert – „Vorschau“ zeigt die aktuellen Treffer.</p>
        }
        <p class="summary">{{ summary(p) }}</p>
        @if (p.fixedCount) {
          <p class="hint">
            {{ p.fixedCount }} davon sind manuell zugeordnet oder als Umbuchung erkannt und bleiben
            unverändert.
          </p>
        }
        @if (p.coveredBy !== null) {
          <p class="warning-msg">
            Greift nie: {{ label(p.coveredBy) }} wird vorher geprüft und trifft jede Buchung dieser
            Regel. Wähle eine kleinere Priorität oder schränke die andere Regel ein.
          </p>
        } @else if (p.shadowedCount) {
          <p class="warning-msg">
            {{ p.shadowedCount }} der Treffer ordnet eine Regel mit höherer Priorität zu:
            {{ labels(p.shadowedBy) }}.
          </p>
        }
        @if (p.transactions.length) {
          <div class="table-scroll">
            <table class="preview-table">
              <thead>
                <tr>
                  <th>Datum</th>
                  <th>Empfänger</th>
                  <th>Verwendungszweck</th>
                  <th class="num">Betrag</th>
                  <th>Kategorie bisher</th>
                </tr>
              </thead>
              <tbody>
                @for (tx of p.transactions; track tx.id) {
                  <tr [class.other]="tx.categoryId !== selectedCategoryId()">
                    <td class="nowrap">{{ formatDate(tx.bookingDate) }}</td>
                    <td>{{ tx.counterparty }}</td>
                    <td class="purpose" [title]="tx.purpose">{{ tx.purpose }}</td>
                    <td class="num" [class.positive]="tx.amountCents > 0">
                      {{ formatEuro(tx.amountCents) }}
                    </td>
                    <td>
                      {{ categoryName(tx.categoryId) }}
                      @if (tx.categorySource === 'manual') {
                        <span class="muted">(manuell)</span>
                      } @else if (tx.categorySource === 'transfer') {
                        <span class="muted">(Umbuchung)</span>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          @if (p.matchCount > p.transactions.length) {
            <p class="hint">
              … und {{ p.matchCount - p.transactions.length }} weitere (neueste zuerst angezeigt).
            </p>
          }
        }
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .form-row {
      display: flex;
      gap: 0.5rem;
      margin-bottom: 0.75rem;
      flex-wrap: wrap;
      align-items: center;
    }
    .input {
      height: 36px;
      padding: 0 0.6rem;
      border: 1px solid var(--bt-border-input);
      border-radius: 8px;
      font-size: 0.9rem;
      color: var(--bt-text);
      background: var(--bt-surface);
    }
    .pattern {
      flex: 1 1 180px;
      min-width: 0;
    }
    .amount {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      font-size: 0.85rem;
      color: var(--bt-text-secondary);
    }
    .amount-input {
      width: 90px;
    }
    .priority-input {
      width: 70px;
    }
    .suggestions {
      display: flex;
      gap: 0.4rem;
      flex-wrap: wrap;
      align-items: center;
      margin-bottom: 0.75rem;
    }
    .label {
      font-size: 0.85rem;
      color: var(--bt-text-secondary);
    }
    .chip {
      border: 1px solid var(--bt-border-input);
      background: var(--bt-surface);
      color: var(--bt-text);
      border-radius: 16px;
      padding: 0.25rem 0.75rem;
      font-size: 0.85rem;
      cursor: pointer;
    }
    .chip.active {
      border-color: var(--bt-primary);
      background: var(--bt-active);
    }
    .btn-primary {
      background: var(--bt-primary);
      color: var(--bt-text-on-primary);
      border: none;
      border-radius: 8px;
      height: 36px;
      padding: 0 1rem;
      cursor: pointer;
      font-size: 0.9rem;
      font-weight: 500;
    }
    .btn-secondary {
      background: var(--bt-bg-tertiary);
      color: var(--bt-text);
      border: none;
      border-radius: 8px;
      height: 36px;
      padding: 0 1rem;
      cursor: pointer;
      font-size: 0.9rem;
    }
    .btn-primary:disabled,
    .btn-secondary:disabled {
      opacity: 0.5;
      cursor: default;
    }
    .hint {
      font-size: 0.8rem;
      color: var(--bt-text-secondary);
      margin: 0 0 0.75rem;
    }
    .error-msg,
    .warning-msg {
      color: var(--bt-error-text);
      font-size: 0.9rem;
      margin: 0 0 0.75rem;
    }
    .warning-msg {
      color: var(--bt-warning-text);
    }
    .preview {
      border-top: 1px solid var(--bt-border);
      padding-top: 0.75rem;
    }
    .preview.stale .summary,
    .preview.stale table {
      opacity: 0.6;
    }
    .summary {
      font-weight: 500;
      margin: 0 0 0.5rem;
    }
    .table-scroll {
      overflow-x: auto;
      max-height: 320px;
      overflow-y: auto;
      margin-bottom: 0.5rem;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 0.85rem;
    }
    th,
    td {
      padding: 0.35rem 0.6rem;
      text-align: left;
      border-bottom: 1px solid var(--bt-border);
    }
    th {
      color: var(--bt-text-secondary);
      font-weight: 600;
    }
    tr.other td:last-child {
      color: var(--bt-warning-text);
    }
    .purpose {
      max-width: 260px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .num {
      text-align: right;
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
    }
    .positive {
      color: var(--bt-success-text);
    }
    .nowrap {
      white-space: nowrap;
    }
    .muted {
      color: var(--bt-text-muted);
      font-size: 0.75rem;
    }
    @media (max-width: 600px) {
      .form-row .input {
        flex: 1 1 140px;
        min-width: 0;
      }
      .amount {
        flex: 1 1 140px;
      }
    }
  `,
})
export default class RuleEditorComponent {
  private readonly api = inject(ApiService);

  readonly categories = input<Category[]>([]);
  /** Alle Regeln – für die Namen verdeckender Regeln in der Vorschau */
  readonly rules = input<Rule[]>([]);
  readonly draft = input<RuleDraft>(EMPTY_RULE_DRAFT);
  /** ID der bearbeiteten Regel; die Vorschau ersetzt sie dann durch den Entwurf */
  readonly ruleId = input<number | null>(null);
  readonly suggestions = input<RuleSuggestion[]>([]);
  readonly submitLabel = input('Hinzufügen');
  readonly cancelable = input(false);
  readonly busy = input(false);
  /** Vorschau sofort laden, wenn ein neuer Entwurf übergeben wird */
  readonly autoPreview = input(false);

  readonly save = output<RuleInput>();
  readonly cancelled = output<void>();

  // Formularfelder (ngModel); Kategorie als String wegen <select>
  categoryId = '';
  field: RuleField = 'any';
  matchType: RuleMatchType = 'contains';
  pattern = '';
  direction: RuleDirection = 'any';
  minEuro = '';
  maxEuro = '';
  priority: number | string = 100;

  readonly preview = signal<RulePreview | null>(null);
  readonly previewing = signal(false);
  /** Eingaben seit der letzten Vorschau geändert */
  readonly stale = signal(false);
  readonly error = signal('');

  constructor() {
    effect(() => {
      const draft = this.draft();
      untracked(() => {
        this.load(draft);
        if (this.autoPreview()) this.runPreview();
      });
    });
  }

  /** Übernimmt einen Entwurf ins Formular und verwirft die bisherige Vorschau. */
  load(draft: RuleDraft) {
    this.categoryId = draft.categoryId !== null ? String(draft.categoryId) : '';
    this.field = draft.field;
    this.matchType = draft.matchType;
    this.pattern = draft.pattern;
    this.direction = draft.direction;
    this.minEuro = euroInputValue(draft.minCents);
    this.maxEuro = euroInputValue(draft.maxCents);
    this.priority = draft.priority;
    this.preview.set(null);
    this.stale.set(false);
    this.error.set('');
  }

  applySuggestion(suggestion: RuleSuggestion) {
    this.field = suggestion.field;
    this.matchType = 'contains';
    this.pattern = suggestion.pattern;
    this.markStale();
  }

  markStale() {
    if (this.preview()) this.stale.set(true);
  }

  /** Prüft die Eingaben; bei Fehlern `null` und Meldung in `error`. */
  buildInput(): RuleInput | null {
    const categoryId = Number(this.categoryId);
    const pattern = this.pattern.trim();
    const minCents = parseEuroInput(this.minEuro);
    const maxCents = parseEuroInput(this.maxEuro);
    const priority = Number(this.priority);
    let error = '';
    if (!categoryId) error = 'Bitte eine Kategorie wählen.';
    else if (!pattern) error = 'Bitte ein Muster eingeben.';
    else if (minCents === undefined || maxCents === undefined)
      error = 'Beträge bitte als positive Zahl eingeben, z. B. 12,50.';
    else if (minCents !== null && maxCents !== null && minCents > maxCents)
      error = 'Betrag „von“ darf nicht größer als „bis“ sein.';
    else if (this.priority === '' || !Number.isSafeInteger(priority))
      error = 'Priorität muss eine ganze Zahl sein.';
    this.error.set(error);
    if (error) return null;
    return {
      categoryId,
      field: this.field,
      matchType: this.matchType,
      pattern,
      priority,
      direction: this.direction,
      minCents: minCents ?? null,
      maxCents: maxCents ?? null,
    };
  }

  submit() {
    const input = this.buildInput();
    if (input) this.save.emit(input);
  }

  runPreview() {
    const input = this.buildInput();
    if (!input) return;
    const ruleId = this.ruleId();
    this.previewing.set(true);
    this.api.previewRule(ruleId !== null ? { ...input, ruleId } : input).subscribe({
      next: (preview) => {
        this.preview.set(preview);
        this.stale.set(false);
        this.previewing.set(false);
      },
      error: (err: unknown) => {
        this.error.set(apiErrorMessage(err, 'Vorschau konnte nicht geladen werden'));
        this.previewing.set(false);
      },
    });
  }

  selectedCategoryId(): number {
    return Number(this.categoryId);
  }

  categoryName(id: number | null): string {
    if (id === null) return '—';
    return this.categories().find((c) => c.id === id)?.name ?? '—';
  }

  label(id: number): string {
    return ruleLabel(id, this.rules(), this.categories());
  }

  labels(ids: number[]): string {
    return ids.map((id) => this.label(id)).join(', ');
  }

  summary = previewSummary;
  formatDate = formatDate;
  formatEuro = formatEuro;
}
