import { HttpErrorResponse } from '@angular/common/http';
import { Component, signal, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AccountService } from '../../core/account.service.js';
import { apiErrorMessage } from '../../core/api-error.js';
import { ApiService } from '../../core/api.service.js';
import { formatBudgetInput, parseBudgetInput } from '../../core/budget.js';
import { downloadBlob } from '../../core/download.js';
import { conditionsLabel, fieldLabel } from '../../core/rule-format.js';
import { SettingsService } from '../../core/settings.service.js';
import RuleEditorComponent, {
  EMPTY_RULE_DRAFT,
  ruleLabel,
  type RuleDraft,
} from '../../shared/rule-editor.component.js';
import {
  formatDate as fmtDate,
  formatEuro as fmtEuro,
  formatMonthYear as fmtMonthYear,
} from '../../core/format.js';
import type {
  Account,
  AccountInput,
  Backup,
  BackupImportMode,
  BackupImportResult,
  Category,
  CategoryInput,
  InitialMonth,
  Rule,
  RuleInput,
  RuleStats,
  Statement,
} from '../../../../shared/api-types';
import type { CategoryKind, RuleField } from '../../../../shared/api-types';

@Component({
  selector: 'app-settings',
  standalone: true,
  imports: [FormsModule, RuleEditorComponent],
  template: `
    <h2>Einstellungen</h2>

    <div class="tabs">
      <button
        class="tab"
        [class.active]="activeTab() === 'categories'"
        (click)="activeTab.set('categories')"
      >
        Kategorien
      </button>
      <button class="tab" [class.active]="activeTab() === 'rules'" (click)="openRules()">
        Regeln
      </button>
      <button class="tab" [class.active]="activeTab() === 'accounts'" (click)="openAccounts()">
        Konten
      </button>
      <button
        class="tab"
        [class.active]="activeTab() === 'statements'"
        (click)="activeTab.set('statements')"
      >
        Auszüge
      </button>
      <button class="tab" [class.active]="activeTab() === 'backup'" (click)="openBackup()">
        Datensicherung
      </button>
      <button class="tab" [class.active]="activeTab() === 'general'" (click)="openGeneral()">
        Allgemein
      </button>
    </div>

    @if (activeTab() === 'categories') {
      <div class="tab-content">
        <div class="form-row">
          <input #name placeholder="Name" [(ngModel)]="newCatName" class="input" />
          <input #color type="color" [(ngModel)]="newCatColor" class="color-input" />
          <select #kind [(ngModel)]="newCatKind" class="input">
            <option value="expense">Ausgabe</option>
            <option value="income">Einnahme</option>
            <option value="savings">Sparen</option>
            <option value="transfer">Umbuchung</option>
          </select>
          <button class="btn-primary" (click)="addCategory(name, color, kind)">Hinzufügen</button>
        </div>

        @if (categories().length > 0) {
          <p class="hint">
            Ausgabenkategorien können ein optionales Monatsbudget in Euro erhalten. Die Übersicht
            zeigt dann, wie viel davon im Monat ausgegeben ist; leer = kein Budget.
          </p>
          <div class="bt-card table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Farbe</th>
                  <th>Typ</th>
                  <th>Monatsbudget</th>
                  <th>Aktionen</th>
                </tr>
              </thead>
              <tbody>
                @for (cat of categories(); track cat.id) {
                  <tr>
                    <td>
                      <span class="color-dot" [style.background]="cat.color"></span>
                      {{ cat.name }}
                      @if (cat.isDefault) {
                        <span class="badge" [title]="defaultHint(cat.kind)">Standard</span>
                      }
                    </td>
                    <td>
                      <code>{{ cat.color }}</code>
                    </td>
                    <td>{{ kindLabel(cat.kind) }}</td>
                    <td>
                      @if (cat.kind === 'expense') {
                        <span class="budget-field">
                          <input
                            class="input budget-input"
                            inputmode="decimal"
                            placeholder="kein Budget"
                            [value]="formatBudgetInput(cat.budgetCents)"
                            (change)="setBudget(cat, $any($event.target))"
                            [attr.aria-label]="'Monatsbudget von ' + cat.name"
                          />
                          €
                        </span>
                      } @else {
                        <span class="muted-inline">—</span>
                      }
                    </td>
                    <td>
                      @if (!cat.isDefault) {
                        <button class="btn-danger" (click)="deleteCategory(cat.id)">Löschen</button>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </div>
    }

    @if (activeTab() === 'rules') {
      <div class="tab-content">
        <button class="btn-secondary" (click)="reapplyRules()" [disabled]="reapplying()">
          {{ reapplying() ? 'Wende an …' : 'Regeln neu anwenden' }}
        </button>
        @if (reapplyMsg()) {
          <span class="success-msg">{{ reapplyMsg() }}</span>
        }

        <section class="bt-card section-card">
          <h3>{{ editingRule() ? 'Regel bearbeiten' : 'Neue Regel' }}</h3>
          <app-rule-editor
            [categories]="categories()"
            [rules]="rules()"
            [draft]="ruleDraft()"
            [ruleId]="editingRule()?.id ?? null"
            [submitLabel]="editingRule() ? 'Speichern' : 'Hinzufügen'"
            [cancelable]="editingRule() !== null"
            [autoPreview]="editingRule() !== null"
            [busy]="ruleBusy()"
            (save)="saveRule($event)"
            (cancelled)="cancelEditRule()"
          />
        </section>

        @if (rules().length > 0) {
          <div class="bt-card table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Kategorie</th>
                  <th>Feld</th>
                  <th>Typ</th>
                  <th>Muster</th>
                  <th>Bedingungen</th>
                  <th>Priorität</th>
                  @if (ruleStats()) {
                    <th class="text-right" title="Buchungen, bei denen die Regel greift">
                      Buchungen
                    </th>
                  }
                  <th>Aktionen</th>
                </tr>
              </thead>
              <tbody>
                @for (rule of rules(); track rule.id) {
                  <tr [class.editing]="editingRule()?.id === rule.id">
                    <td>{{ categoryName(rule.categoryId) }}</td>
                    <td>{{ fieldLabel(rule.field) }}</td>
                    <td>{{ rule.matchType }}</td>
                    <td>
                      <code>{{ rule.pattern }}</code>
                      @if (ruleHint(rule); as hint) {
                        <span class="badge badge-warning" [title]="hint.title">{{
                          hint.label
                        }}</span>
                      }
                    </td>
                    <td>{{ conditionsLabel(rule) || '—' }}</td>
                    <td>{{ rule.priority }}</td>
                    @if (ruleStats(); as stats) {
                      <td class="text-right" [title]="statsTitle(stats.get(rule.id))">
                        {{ stats.get(rule.id)?.effectiveCount ?? '—' }}
                      </td>
                    }
                    <td class="actions">
                      <button class="btn-small" (click)="editRule(rule)">Bearbeiten</button>
                      <button class="btn-danger" (click)="deleteRule(rule.id)">Löschen</button>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </div>
    }

    @if (activeTab() === 'accounts') {
      <div class="tab-content">
        @if (accountList().length > 0) {
          <p class="hint">
            Konten werden beim Import eines Auszugs automatisch anhand der IBAN angelegt. Ist „In
            Alle Konten“ deaktiviert, erscheint das Konto nur, wenn es ausdrücklich ausgewählt ist.
          </p>
          @if (accountList().length > 1) {
            <section class="bt-card section-card">
              <h3>Standardkonto</h3>
              <p class="hint">
                Mit diesem Konto ist die Kontoauswahl in Übersicht, Transaktionen, Verlauf und Jahr
                beim Öffnen der App vorbelegt; ein Wechsel gilt bis zum Neuladen. „Kein Standard“
                öffnet mit „Alle Konten“ bzw. der zuletzt in diesem Browser gewählten Auswahl. Gilt
                für alle Geräte.
              </p>
              <div class="form-row">
                <select
                  class="input"
                  aria-label="Standardkonto"
                  [disabled]="settingsBusy()"
                  (change)="setDefaultAccount($event)"
                >
                  <option value="" [selected]="settingsService.defaultAccountId() === null">
                    Kein Standard
                  </option>
                  @for (a of accountList(); track a.id) {
                    <option [value]="a.id" [selected]="a.id === settingsService.defaultAccountId()">
                      {{ a.name }}
                    </option>
                  }
                </select>
              </div>
            </section>
          }
          <div class="bt-card table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Farbe</th>
                  <th>Name</th>
                  <th>IBAN</th>
                  <th class="text-right">Saldo</th>
                  <th class="text-right">Auszüge</th>
                  <th>In „Alle Konten“</th>
                  <th>Aktionen</th>
                </tr>
              </thead>
              <tbody>
                @for (a of accountList(); track a.id) {
                  <tr>
                    <td>
                      <input
                        type="color"
                        class="color-input"
                        [value]="a.color"
                        (change)="updateAccount(a, { color: $any($event.target).value })"
                        [attr.aria-label]="'Farbe von ' + a.name"
                      />
                    </td>
                    <td>
                      <input
                        class="input account-name"
                        [value]="a.name"
                        maxlength="100"
                        (change)="renameAccount(a, $any($event.target))"
                        [attr.aria-label]="'Name von ' + a.name"
                      />
                    </td>
                    <td>
                      <code>{{ a.iban }}</code>
                    </td>
                    <td class="text-right">
                      @if (a.balanceCents !== null) {
                        {{ formatEuro(a.balanceCents) }}
                        <span class="muted">{{ balanceLabel(a) }}</span>
                      } @else {
                        —
                      }
                    </td>
                    <td class="text-right">{{ a.statementCount }}</td>
                    <td>
                      <input
                        type="checkbox"
                        [checked]="a.includeInReports"
                        (change)="
                          updateAccount(a, { includeInReports: $any($event.target).checked })
                        "
                        [attr.aria-label]="a.name + ' in Alle Konten einbeziehen'"
                      />
                    </td>
                    <td>
                      <button class="btn-danger" (click)="deleteAccount(a)">Löschen</button>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <p class="empty">Noch keine Konten – lade einen Kontoauszug hoch.</p>
        }
      </div>
    }

    @if (activeTab() === 'statements') {
      <div class="tab-content">
        @if (statements().length > 0) {
          <div class="bt-card table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Monat</th>
                  <th>Konto</th>
                  <th>Buchungen</th>
                  <th>Importiert</th>
                  <th>Aktionen</th>
                </tr>
              </thead>
              <tbody>
                @for (s of statements(); track s.id) {
                  <tr>
                    <td>{{ monthYearLabel(s.year, s.month) }}</td>
                    <td>
                      {{ s.accountName }}
                      <code class="iban">{{ s.iban }}</code>
                    </td>
                    <td>{{ s.transactionCount }}</td>
                    <td>{{ formatDate(s.importedAt) }}</td>
                    <td>
                      <button class="btn-danger" (click)="deleteStatement(s.id)">Löschen</button>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <p class="empty">Noch keine Auszüge importiert.</p>
        }
      </div>
    }

    @if (activeTab() === 'backup') {
      <div class="tab-content backup">
        <section class="bt-card backup-card">
          <h3>Exportieren</h3>
          <p class="hint">
            Sichert Kategorien, Regeln, Konten (Name, Farbe, Sortierung, „In Alle Konten“) und alle
            manuellen Zuordnungen als JSON-Datei. Kontoauszüge sind nicht enthalten – nach einer
            Neuanlage der Datenbank werden sie einfach erneut hochgeladen.
          </p>
          <button class="btn-primary" (click)="exportBackup()" [disabled]="backupBusy()">
            Datensicherung herunterladen
          </button>
        </section>

        <section class="bt-card backup-card">
          <h3>Importieren</h3>
          <p class="hint">
            <strong>Zusammenführen</strong> ergänzt fehlende Kategorien und Regeln und übernimmt
            Farben und Typen gleichnamiger Kategorien. <strong>Ersetzen</strong> löscht vorher alle
            Regeln und alle Kategorien, die nicht in der Sicherung stehen. Kontoeinstellungen werden
            über die IBAN zugeordnet. Manuelle Zuordnungen, deren Buchung noch nicht importiert ist,
            werden vorgemerkt und beim Hochladen des passenden Kontoauszugs angewendet.
          </p>
          <div class="form-row">
            <select [(ngModel)]="importMode" class="input" aria-label="Import-Modus">
              <option value="merge">Zusammenführen</option>
              <option value="replace">Ersetzen</option>
            </select>
            <label class="btn-primary file-label" [class.disabled]="backupBusy()">
              {{ backupBusy() ? 'Importiere …' : 'Sicherung auswählen …' }}
              <input
                type="file"
                accept=".json,application/json"
                hidden
                [disabled]="backupBusy()"
                (change)="onBackupFileSelected($event)"
              />
            </label>
          </div>
          @if (backupMsg()) {
            <p class="success-msg backup-msg">{{ backupMsg() }}</p>
          }
          @for (w of backupWarnings(); track w) {
            <p class="warning-msg">⚠️ {{ w }}</p>
          }
        </section>

        @if (pendingAssignments() > 0) {
          <section class="bt-card backup-card">
            <h3>Vorgemerkte Zuordnungen</h3>
            <p class="hint">
              {{ pendingAssignments() }} manuelle Zuordnungen warten auf den Import des passenden
              Kontoauszugs.
            </p>
            <button class="btn-danger" (click)="clearPending()">Vormerkungen verwerfen</button>
          </section>
        }
      </div>
    }

    @if (activeTab() === 'general') {
      <div class="tab-content">
        <section class="bt-card section-card">
          <h3>Monat beim Öffnen</h3>
          <p class="hint">
            Mit welchem Monat Übersicht und Transaktionen öffnen; im Verlauf endet der
            voreingestellte Zeitraum mit diesem Monat. „Letzter Monat“ ist praktisch, weil die
            Kontoauszüge erst nach Monatsende kommen. Gilt für alle Geräte.
          </p>
          <div class="form-row">
            <select
              class="input"
              aria-label="Monat beim Öffnen"
              [value]="settingsService.initialMonth()"
              [disabled]="settingsBusy()"
              (change)="setInitialMonth($event)"
            >
              <option value="current">Aktueller Monat</option>
              <option value="previous">Letzter Monat</option>
            </select>
          </div>
        </section>
      </div>
    }

    @if (errorMsg()) {
      <div class="error-msg">{{ errorMsg() }}</div>
    }
  `,
  styles: `
    .tabs {
      display: flex;
      gap: 0.25rem;
      margin-bottom: 1.5rem;
      border-bottom: 1px solid var(--bt-border);
      overflow-x: auto;
      scrollbar-width: none;
    }
    .tab {
      flex: none;
      background: none;
      border: none;
      padding: 0 1rem;
      height: 40px;
      cursor: pointer;
      font-size: 0.95rem;
      font-weight: 500;
      color: var(--bt-text-secondary);
      border-bottom: 2px solid transparent;
      margin-bottom: -1px;
      white-space: nowrap;
    }
    .tab:hover {
      color: var(--bt-text);
      background: var(--bt-hover);
    }
    .tab.active {
      color: var(--bt-primary);
      border-bottom-color: var(--bt-primary);
    }

    .tab-content {
      padding-top: 0.5rem;
    }

    .form-row {
      display: flex;
      gap: 0.5rem;
      margin-bottom: 1rem;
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
    .color-input {
      width: 44px;
      height: 36px;
      padding: 2px;
      border: 1px solid var(--bt-border-input);
      border-radius: 8px;
      background: var(--bt-surface);
      cursor: pointer;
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
      margin-bottom: 1rem;
    }
    .btn-secondary:disabled {
      opacity: 0.5;
      cursor: default;
    }
    .btn-small {
      background: var(--bt-bg-tertiary);
      color: var(--bt-text);
      border: none;
      border-radius: 6px;
      padding: 0.3rem 0.6rem;
      cursor: pointer;
      font-size: 0.85rem;
    }
    .actions {
      white-space: nowrap;
    }
    .actions button + button {
      margin-left: 0.35rem;
    }
    tr.editing td {
      background: var(--bt-active);
    }
    .badge-warning {
      background: var(--bt-warning-bg);
      color: var(--bt-warning-text);
      cursor: help;
    }
    .btn-danger {
      background: #f44336;
      color: white;
      border: none;
      border-radius: 6px;
      padding: 0.3rem 0.6rem;
      cursor: pointer;
      font-size: 0.85rem;
    }

    table {
      width: 100%;
      border-collapse: collapse;
    }
    td {
      overflow-wrap: anywhere;
    }
    th,
    td {
      padding: 0.6rem 0.8rem;
      text-align: left;
      border-bottom: 1px solid var(--bt-border);
    }
    th {
      font-size: 0.85rem;
      color: var(--bt-text-secondary);
      font-weight: 600;
    }
    code {
      background: var(--bt-code-bg);
      padding: 0.1rem 0.3rem;
      border-radius: 3px;
      font-size: 0.85rem;
      color: var(--bt-text);
    }

    .color-dot {
      display: inline-block;
      width: 12px;
      height: 12px;
      border-radius: 50%;
      margin-right: 0.5rem;
      vertical-align: middle;
    }
    .badge {
      display: inline-block;
      background: var(--bt-badge-bg);
      color: var(--bt-text-secondary);
      font-size: 0.75rem;
      padding: 0.1rem 0.4rem;
      border-radius: 3px;
      margin-left: 0.5rem;
    }

    .text-right {
      text-align: right;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .muted {
      display: block;
      font-size: 0.75rem;
      color: var(--bt-text-muted);
    }
    .hint {
      font-size: 0.85rem;
      color: var(--bt-text-secondary);
      margin: 0 0 1rem;
    }
    .budget-field {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      white-space: nowrap;
    }
    .budget-input {
      width: 7rem;
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .muted-inline {
      color: var(--bt-text-muted);
    }
    .account-name {
      min-width: 140px;
      width: 100%;
    }
    code.iban {
      display: block;
      width: fit-content;
      margin-top: 0.2rem;
      font-size: 0.75rem;
    }

    .backup-card,
    .section-card {
      padding: 1rem 1.25rem;
      margin-bottom: 1rem;
    }
    .backup-card h3,
    .section-card h3 {
      margin: 0 0 0.5rem;
      font-size: 1rem;
    }
    .file-label {
      display: inline-flex;
      align-items: center;
    }
    .file-label.disabled {
      opacity: 0.5;
      cursor: default;
    }
    .backup-msg {
      display: block;
      margin: 0.5rem 0 0;
    }
    .warning-msg {
      color: var(--bt-error-text);
      font-size: 0.9rem;
      margin: 0.25rem 0 0;
    }

    .success-msg {
      color: var(--bt-success-text);
      font-size: 0.9rem;
      margin-left: 0.5rem;
    }
    .error-msg {
      color: var(--bt-error-text);
      font-size: 0.9rem;
      margin-top: 0.5rem;
    }
    .empty {
      color: var(--bt-text-muted);
      text-align: center;
      padding: 2rem;
    }

    @media (max-width: 600px) {
      .tabs {
        margin-bottom: 1rem;
      }
      .tab {
        padding: 0 0.75rem;
      }
      .form-row .input {
        flex: 1 1 140px;
        min-width: 0;
      }
      .form-row .btn-primary {
        flex: 1 1 100%;
      }
      th,
      td {
        padding: 0.5rem 0.6rem;
      }
    }
  `,
})
export default class SettingsComponent {
  private readonly api = inject(ApiService);

  private readonly accountService = inject(AccountService);
  readonly settingsService = inject(SettingsService);

  readonly activeTab = signal<
    'categories' | 'rules' | 'accounts' | 'statements' | 'backup' | 'general'
  >('categories');

  // Accounts
  readonly accountList = this.accountService.accounts;

  // Categories
  readonly categories = signal<Category[]>([]);
  newCatName = '';
  newCatColor = '#4caf50';
  newCatKind: CategoryKind = 'expense';

  // Rules
  readonly rules = signal<Rule[]>([]);
  /** Ausgangswerte des Regelformulars; ein neues Objekt setzt das Formular zurück */
  readonly ruleDraft = signal<RuleDraft>({ ...EMPTY_RULE_DRAFT });
  readonly editingRule = signal<Rule | null>(null);
  readonly ruleBusy = signal(false);
  /** Wirkung je Regel; `null`, solange der Tab „Regeln“ nicht geöffnet wurde */
  readonly ruleStats = signal<Map<number, RuleStats> | null>(null);

  // Statements
  readonly statements = signal<Statement[]>([]);

  // Datensicherung
  importMode: BackupImportMode = 'merge';
  readonly backupBusy = signal(false);
  readonly backupMsg = signal('');
  readonly backupWarnings = signal<string[]>([]);
  readonly pendingAssignments = signal(0);

  // Allgemein
  readonly settingsBusy = signal(false);

  // Feedback
  readonly errorMsg = signal('');
  readonly reapplying = signal(false);
  readonly reapplyMsg = signal('');

  constructor() {
    this.loadCategories();
    this.loadRules();
    this.loadStatements();
    this.loadAccounts();
  }

  loadAccounts() {
    this.accountService
      .refresh()
      .catch(() => this.errorMsg.set('Konten konnten nicht geladen werden'));
  }

  renameAccount(account: Account, input: HTMLInputElement) {
    const name = input.value.trim();
    if (!name) {
      input.value = account.name;
      return;
    }
    if (name !== account.name) this.updateAccount(account, { name });
  }

  updateAccount(account: Account, input: AccountInput) {
    this.api.updateAccount(account.id, input).subscribe({
      next: (updated) => {
        this.accountList.update((list) => list.map((a) => (a.id === updated.id ? updated : a)));
        // Kontonamen in der Auszugsliste aktualisieren
        if (input.name) this.loadStatements();
      },
      error: (err: HttpErrorResponse) =>
        this.errorMsg.set(err.error?.error ?? 'Konto konnte nicht geändert werden'),
    });
  }

  deleteAccount(account: Account) {
    const msg =
      `Konto „${account.name}“ löschen?\n\n` +
      `Alle ${account.statementCount} Auszüge und deren Buchungen werden ebenfalls gelöscht.`;
    if (!confirm(msg)) return;
    this.api.deleteAccount(account.id).subscribe({
      next: () => {
        // Der Server setzt ein gelöschtes Standardkonto zurück
        if (this.settingsService.defaultAccountId() === account.id)
          this.settingsService.settings.update((s) => ({ ...s, defaultAccountId: null }));
        this.loadAccounts();
        this.loadStatements();
      },
      error: (err: HttpErrorResponse) =>
        this.errorMsg.set(err.error?.error ?? 'Fehler beim Löschen'),
    });
  }

  loadCategories() {
    this.api.listCategories().subscribe({
      next: (data) => this.categories.set(data),
      error: () => this.errorMsg.set('Kategorien konnten nicht geladen werden'),
    });
  }

  loadRules() {
    this.api.listRules().subscribe({
      next: (data) => {
        this.rules.set(data);
        this.refreshRuleStats();
      },
      error: () => this.errorMsg.set('Regeln konnten nicht geladen werden'),
    });
  }

  loadStatements() {
    this.api.listStatements().subscribe({
      next: (data) => this.statements.set(data),
      error: () => this.errorMsg.set('Auszüge konnten nicht geladen werden'),
    });
  }

  addCategory(
    nameInput: HTMLInputElement,
    colorInput: HTMLInputElement,
    kindInput: HTMLSelectElement,
  ) {
    const name = nameInput.value.trim();
    if (!name) return;
    const input: CategoryInput = {
      name,
      color: colorInput.value,
      kind: kindInput.value as CategoryKind,
    };
    this.api.createCategory(input).subscribe({
      next: (cat) => {
        this.categories.update((cats) => [...cats, cat]);
        nameInput.value = '';
      },
      error: (err: HttpErrorResponse) =>
        this.errorMsg.set(err.error?.error ?? 'Fehler beim Erstellen'),
    });
  }

  readonly formatBudgetInput = formatBudgetInput;

  /**
   * Übernimmt das Monatsbudget aus dem Eingabefeld (Euro, leer = kein Budget). Ungültige Eingaben
   * setzen das Feld auf den bisherigen Wert zurück.
   */
  setBudget(category: Category, input: HTMLInputElement) {
    const budgetCents = parseBudgetInput(input.value);
    if (budgetCents === undefined) {
      input.value = formatBudgetInput(category.budgetCents);
      this.errorMsg.set(
        'Ungültiges Budget – bitte einen Betrag in Euro eingeben, z. B. 600 oder 149,90',
      );
      return;
    }
    input.value = formatBudgetInput(budgetCents);
    if (budgetCents === category.budgetCents) return;
    this.api.updateCategory(category.id, { budgetCents }).subscribe({
      next: (updated) => {
        this.errorMsg.set('');
        this.categories.update((cats) => cats.map((c) => (c.id === updated.id ? updated : c)));
      },
      error: (err: HttpErrorResponse) => {
        input.value = formatBudgetInput(category.budgetCents);
        this.errorMsg.set(err.error?.error ?? 'Budget konnte nicht gespeichert werden');
      },
    });
  }

  /** Tooltip der Standard-Kennzeichnung: wofür die Fallback-Kategorie dieses Typs gilt. */
  defaultHint(kind: CategoryKind): string {
    return kind === 'income'
      ? 'Fallback für Gutschriften ohne passende Regel'
      : 'Fallback für Abbuchungen ohne passende Regel';
  }

  deleteCategory(id: number) {
    if (
      !confirm(
        'Kategorie löschen? Buchungen werden auf „Sonstiges" bzw. „Sonstige Einnahmen" zurückgesetzt.',
      )
    )
      return;
    this.api.deleteCategory(id).subscribe({
      next: () => {
        this.categories.update((cats) => cats.filter((c) => c.id !== id));
        this.loadRules();
      },
      error: (err: HttpErrorResponse) =>
        this.errorMsg.set(err.error?.error ?? 'Fehler beim Löschen'),
    });
  }

  openRules() {
    this.activeTab.set('rules');
    this.loadRuleStats();
  }

  loadRuleStats() {
    this.api.ruleAnalysis().subscribe({
      next: (stats) => this.ruleStats.set(new Map(stats.map((s) => [s.ruleId, s]))),
      error: () => this.errorMsg.set('Auswertung der Regeln konnte nicht geladen werden'),
    });
  }

  /** Auswertung nach Änderungen aktualisieren – nur, wenn sie schon angezeigt wird. */
  private refreshRuleStats() {
    if (this.ruleStats()) this.loadRuleStats();
  }

  saveRule(input: RuleInput) {
    const editing = this.editingRule();
    const request = editing ? this.api.updateRule(editing.id, input) : this.api.createRule(input);
    this.ruleBusy.set(true);
    this.errorMsg.set('');
    request.subscribe({
      next: (saved) => {
        this.rules.update((rules) => sortRules([...rules.filter((r) => r.id !== saved.id), saved]));
        this.editingRule.set(null);
        // Kategorie für die nächste Regel beibehalten
        this.ruleDraft.set({ ...EMPTY_RULE_DRAFT, categoryId: input.categoryId });
        this.ruleBusy.set(false);
        this.refreshRuleStats();
      },
      error: (err: HttpErrorResponse) => {
        this.errorMsg.set(err.error?.error ?? 'Fehler beim Speichern');
        this.ruleBusy.set(false);
      },
    });
  }

  editRule(rule: Rule) {
    this.editingRule.set(rule);
    this.ruleDraft.set({ ...rule });
  }

  cancelEditRule() {
    this.editingRule.set(null);
    this.ruleDraft.set({ ...EMPTY_RULE_DRAFT });
  }

  deleteRule(id: number) {
    this.api.deleteRule(id).subscribe({
      next: () => {
        this.rules.update((rules) => rules.filter((r) => r.id !== id));
        if (this.editingRule()?.id === id) this.cancelEditRule();
        this.refreshRuleStats();
      },
      error: (err: HttpErrorResponse) =>
        this.errorMsg.set(err.error?.error ?? 'Fehler beim Löschen'),
    });
  }

  /** Hinweis auf Regeln, die nie greifen (verdeckt durch Regeln mit höherer Priorität). */
  ruleHint(rule: Rule): { label: string; title: string } | null {
    const stats = this.ruleStats()?.get(rule.id);
    if (!stats) return null;
    const label = (id: number) => ruleLabel(id, this.rules(), this.categories());
    if (stats.coveredBy !== null) {
      return {
        label: 'Greift nie',
        title:
          `Verdeckt durch ${label(stats.coveredBy)}: Sie wird vorher geprüft und trifft jede ` +
          'Buchung dieser Regel. Kleinere Priorität wählen oder die andere Regel einschränken.',
      };
    }
    if (stats.matchCount > 0 && stats.effectiveCount === 0) {
      return {
        label: 'Greift nicht',
        title:
          `Alle ${stats.matchCount} passenden Buchungen ordnen Regeln mit höherer Priorität zu: ` +
          `${stats.shadowedBy.map(label).join(', ')}.`,
      };
    }
    return null;
  }

  statsTitle(stats: RuleStats | undefined): string {
    if (!stats) return '';
    return `Trifft ${stats.matchCount} Buchungen, greift bei ${stats.effectiveCount}`;
  }

  reapplyRules() {
    this.reapplying.set(true);
    this.reapplyMsg.set('');
    this.api.reapplyRules().subscribe({
      next: (result) => {
        this.reapplyMsg.set(`${result.updated} Buchungen aktualisiert`);
        this.reapplying.set(false);
        this.refreshRuleStats();
      },
      error: () => {
        this.errorMsg.set('Regeln konnten nicht angewendet werden');
        this.reapplying.set(false);
      },
    });
  }

  deleteStatement(id: number) {
    if (!confirm('Auszug und alle zugehörigen Buchungen löschen?')) return;
    this.api.deleteStatement(id).subscribe({
      next: () => {
        this.statements.update((stmts) => stmts.filter((s) => s.id !== id));
        this.loadAccounts();
      },
      error: (err: HttpErrorResponse) =>
        this.errorMsg.set(err.error?.error ?? 'Fehler beim Löschen'),
    });
  }

  openAccounts() {
    this.activeTab.set('accounts');
    void this.settingsService.load();
  }

  async setDefaultAccount(event: Event) {
    const select = event.target as HTMLSelectElement;
    this.settingsBusy.set(true);
    this.errorMsg.set('');
    try {
      await this.settingsService.update({
        defaultAccountId: select.value ? Number(select.value) : null,
      });
    } catch (err: unknown) {
      select.value = String(this.settingsService.defaultAccountId() ?? '');
      this.errorMsg.set(apiErrorMessage(err, 'Standardkonto konnte nicht gespeichert werden'));
    } finally {
      this.settingsBusy.set(false);
    }
  }

  openGeneral() {
    this.activeTab.set('general');
    void this.settingsService.load();
  }

  async setInitialMonth(event: Event) {
    const select = event.target as HTMLSelectElement;
    this.settingsBusy.set(true);
    this.errorMsg.set('');
    try {
      await this.settingsService.update({ initialMonth: select.value as InitialMonth });
    } catch (err: unknown) {
      select.value = this.settingsService.initialMonth();
      this.errorMsg.set(apiErrorMessage(err, 'Einstellung konnte nicht gespeichert werden'));
    } finally {
      this.settingsBusy.set(false);
    }
  }

  openBackup() {
    this.activeTab.set('backup');
    this.loadBackupStatus();
  }

  loadBackupStatus() {
    this.api.backupStatus().subscribe({
      next: (status) => this.pendingAssignments.set(status.pendingAssignments),
      error: () => this.errorMsg.set('Status der Datensicherung konnte nicht geladen werden'),
    });
  }

  exportBackup() {
    this.backupBusy.set(true);
    this.errorMsg.set('');
    this.api.exportBackup().subscribe({
      next: (backup) => {
        this.downloadJson(backup, `haushaltsbuch-datensicherung-${localDate()}.json`);
        this.backupBusy.set(false);
      },
      error: (err: HttpErrorResponse) => {
        this.errorMsg.set(err.error?.error ?? 'Datensicherung konnte nicht erstellt werden');
        this.backupBusy.set(false);
      },
    });
  }

  /** Bietet `data` als JSON-Datei zum Download an. */
  downloadJson(data: unknown, fileName: string) {
    downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), fileName);
  }

  async onBackupFileSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (file) await this.importBackupFile(file);
  }

  async importBackupFile(file: File) {
    this.errorMsg.set('');
    this.backupMsg.set('');
    this.backupWarnings.set([]);

    let backup: Backup;
    try {
      backup = JSON.parse(await file.text()) as Backup;
    } catch {
      this.errorMsg.set('Die Datei ist keine gültige JSON-Datei.');
      return;
    }
    const mode = this.importMode;
    if (
      mode === 'replace' &&
      !confirm(
        'Alle Regeln und alle Kategorien, die nicht in der Sicherung enthalten sind, werden ' +
          'gelöscht. Buchungen gelöschter Kategorien fallen auf die Standardkategorie zurück.\n\n' +
          'Fortfahren?',
      )
    ) {
      return;
    }

    this.backupBusy.set(true);
    this.api.importBackup({ mode, backup }).subscribe({
      next: (result) => {
        this.backupMsg.set(backupSummary(result));
        this.backupWarnings.set(result.warnings);
        this.pendingAssignments.set(0);
        this.backupBusy.set(false);
        this.loadCategories();
        this.loadRules();
        this.loadAccounts();
        this.loadStatements();
        this.loadBackupStatus();
      },
      error: (err: HttpErrorResponse) => {
        this.errorMsg.set(err.error?.error ?? 'Datensicherung konnte nicht importiert werden');
        this.backupBusy.set(false);
      },
    });
  }

  clearPending() {
    if (!confirm('Vorgemerkte manuelle Zuordnungen verwerfen?')) return;
    this.api.clearPendingAssignments().subscribe({
      next: () => this.pendingAssignments.set(0),
      error: (err: HttpErrorResponse) =>
        this.errorMsg.set(err.error?.error ?? 'Vormerkungen konnten nicht verworfen werden'),
    });
  }

  categoryName(categoryId: number): string {
    return this.categories().find((c) => c.id === categoryId)?.name ?? `ID: ${categoryId}`;
  }

  kindLabel(kind: CategoryKind): string {
    switch (kind) {
      case 'expense':
        return 'Ausgabe';
      case 'income':
        return 'Einnahme';
      case 'transfer':
        return 'Umbuchung';
      case 'savings':
        return 'Sparen';
    }
  }

  fieldLabel(field: RuleField): string {
    return fieldLabel(field);
  }

  conditionsLabel = conditionsLabel;

  monthYearLabel(year: number, month: number): string {
    const months = [
      'Jan',
      'Feb',
      'Mär',
      'Apr',
      'Mai',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Okt',
      'Nov',
      'Dez',
    ];
    return `${months[month - 1]} ${year}`;
  }

  formatEuro(cents: number): string {
    return fmtEuro(cents);
  }

  balanceLabel(account: Account): string {
    if (!account.balanceMonth) return '';
    const [year, month] = account.balanceMonth.split('-').map(Number);
    return `Stand ${fmtMonthYear(year!, month!)}`;
  }

  formatDate(iso: string): string {
    return fmtDate(iso);
  }
}

/** Regeln in Prüfreihenfolge (Priorität, dann ID) wie vom Server geliefert. */
function sortRules(rules: Rule[]): Rule[] {
  return rules.sort((a, b) => a.priority - b.priority || a.id - b.id);
}

/** Heutiges Datum (lokal) als `yyyy-mm-dd` für Dateinamen. */
function localDate(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Kurze Zusammenfassung eines Imports der Datensicherung. */
export function backupSummary(r: BackupImportResult): string {
  const parts = [
    `Kategorien: ${r.categoriesCreated} neu, ${r.categoriesUpdated} aktualisiert` +
      (r.categoriesDeleted ? `, ${r.categoriesDeleted} gelöscht` : ''),
    `Regeln: ${r.rulesCreated} neu` + (r.rulesDeleted ? `, ${r.rulesDeleted} gelöscht` : ''),
    `Konten: ${r.accountsCreated} neu, ${r.accountsUpdated} aktualisiert`,
    `Manuelle Zuordnungen: ${r.assignmentsApplied} übernommen, ${r.assignmentsPending} vorgemerkt` +
      (r.assignmentsSkipped ? `, ${r.assignmentsSkipped} übersprungen` : ''),
  ];
  if (r.reapplied) parts.push(`${r.reapplied} Buchungen neu kategorisiert`);
  return `Import abgeschlossen. ${parts.join(' · ')}`;
}
