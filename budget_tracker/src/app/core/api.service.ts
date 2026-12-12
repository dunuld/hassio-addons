import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  Account,
  AccountInput,
  AppSettings,
  AppSettingsInput,
  Backup,
  BackupImportRequest,
  BackupImportResult,
  BackupStatus,
  Category,
  CategoryInput,
  ImportResult,
  MonthlyReport,
  ReapplyResult,
  Rule,
  RuleInput,
  RulePreview,
  RulePreviewRequest,
  RuleStats,
  Statement,
  Transaction,
  TransactionPatch,
  TransactionPatchResult,
  TransactionQuery,
  TrendReport,
  YearlyReport,
} from '../../../shared/api-types';

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);

  // Accounts
  listAccounts() {
    return this.http.get<Account[]>('api/accounts');
  }
  updateAccount(id: number, input: AccountInput) {
    return this.http.patch<Account>(`api/accounts/${id}`, input);
  }
  deleteAccount(id: number) {
    return this.http.delete<void>(`api/accounts/${id}`);
  }

  // Statements
  listStatements() {
    return this.http.get<Statement[]>('api/statements');
  }
  importStatement(file: File, replace = false) {
    const body = new FormData();
    body.append('file', file);
    return this.http.post<ImportResult>(`api/statements${replace ? '?replace=true' : ''}`, body);
  }
  deleteStatement(id: number) {
    return this.http.delete<void>(`api/statements/${id}`);
  }

  // Categories
  listCategories() {
    return this.http.get<Category[]>('api/categories');
  }
  createCategory(input: CategoryInput) {
    return this.http.post<Category>('api/categories', input);
  }
  updateCategory(id: number, input: Partial<CategoryInput>) {
    return this.http.patch<Category>(`api/categories/${id}`, input);
  }
  deleteCategory(id: number) {
    return this.http.delete<void>(`api/categories/${id}`);
  }

  // Rules
  listRules() {
    return this.http.get<Rule[]>('api/rules');
  }
  createRule(input: RuleInput) {
    return this.http.post<Rule>('api/rules', input);
  }
  updateRule(id: number, input: Partial<RuleInput>) {
    return this.http.patch<Rule>(`api/rules/${id}`, input);
  }
  /** Regelentwurf probeweise auf alle Buchungen anwenden (speichert nichts). */
  previewRule(request: RulePreviewRequest) {
    return this.http.post<RulePreview>('api/rules/preview', request);
  }
  /** Wirkung jeder Regel auf die vorhandenen Buchungen (z. B. Regeln, die nie greifen). */
  ruleAnalysis() {
    return this.http.get<RuleStats[]>('api/rules/analysis');
  }
  deleteRule(id: number) {
    return this.http.delete<void>(`api/rules/${id}`);
  }
  reapplyRules() {
    return this.http.post<ReapplyResult>('api/rules/reapply', {});
  }

  // Transactions
  listTransactions(query: TransactionQuery) {
    return this.http.get<Transaction[]>('api/transactions', { params: transactionParams(query) });
  }
  /** Gefilterte Transaktionsliste als CSV (Excel: Semikolon, Dezimalkomma, UTF-8 mit BOM). */
  transactionsCsv(query: TransactionQuery) {
    return this.http.get('api/transactions/csv', {
      params: transactionParams(query),
      responseType: 'blob',
    });
  }
  patchTransaction(id: number, patch: TransactionPatch) {
    return this.http.patch<TransactionPatchResult>(`api/transactions/${id}`, patch);
  }

  // Datensicherung
  exportBackup() {
    return this.http.get<Backup>('api/backup');
  }
  importBackup(request: BackupImportRequest) {
    return this.http.post<BackupImportResult>('api/backup/import', request);
  }
  backupStatus() {
    return this.http.get<BackupStatus>('api/backup/status');
  }
  clearPendingAssignments() {
    return this.http.delete<void>('api/backup/pending');
  }

  // Einstellungen
  getSettings() {
    return this.http.get<AppSettings>('api/settings');
  }
  updateSettings(input: AppSettingsInput) {
    return this.http.put<AppSettings>('api/settings', input);
  }

  // Reports
  monthlyReport(year: number, month: number, accountId?: number | null) {
    return this.http.get<MonthlyReport>('api/reports/monthly', {
      params: { year: String(year), month: String(month), ...accountParam(accountId) },
    });
  }
  trendReport(from: string, to: string, accountId?: number | null) {
    return this.http.get<TrendReport>('api/reports/trend', {
      params: { from, to, ...accountParam(accountId) },
    });
  }
  yearlyReport(year: number, accountId?: number | null) {
    return this.http.get<YearlyReport>('api/reports/yearly', {
      params: { year: String(year), ...accountParam(accountId) },
    });
  }
  /** Jahresübersicht als CSV (Excel: Semikolon, Dezimalkomma, UTF-8 mit BOM). */
  yearlyReportCsv(year: number, accountId?: number | null) {
    return this.http.get('api/reports/yearly/csv', {
      params: { year: String(year), ...accountParam(accountId) },
      responseType: 'blob',
    });
  }
}

/** Nur gesetzte Filter als Query-Parameter. */
function transactionParams(query: TransactionQuery): Record<string, string> {
  const params: Record<string, string> = {};
  if (query.accountId) params['accountId'] = String(query.accountId);
  if (query.year) params['year'] = String(query.year);
  if (query.month) params['month'] = String(query.month);
  if (query.categoryId) params['categoryId'] = String(query.categoryId);
  if (query.q) params['q'] = query.q;
  return params;
}

/** Ohne Konto (`null`/`undefined`) = „Alle Konten“ → kein Parameter. */
function accountParam(accountId: number | null | undefined): Record<string, string> {
  return accountId ? { accountId: String(accountId) } : {};
}
