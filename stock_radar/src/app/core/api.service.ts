import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  AddSymbolsResponse,
  Alert,
  HealthResponse,
  ScanStatus,
  SearchResult,
  SymbolDetail,
  WatchlistEntry,
} from '../../../shared/api-types';

/** Zugriff auf die REST-API; Pfade relativ, damit sie unter dem HA-Ingress-Pfad funktionieren. */
@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);

  health() {
    return this.http.get<HealthResponse>('api/health');
  }

  status() {
    return this.http.get<ScanStatus>('api/status');
  }

  scan() {
    return this.http.post<ScanStatus>('api/scan', {});
  }

  search(query: string) {
    return this.http.get<SearchResult[]>('api/search', { params: { q: query } });
  }

  watchlist() {
    return this.http.get<WatchlistEntry[]>('api/watchlist');
  }

  addSymbols(symbols: string[]) {
    return this.http.post<AddSymbolsResponse>('api/watchlist', { symbols });
  }

  detail(symbol: string) {
    return this.http.get<SymbolDetail>(`api/watchlist/${encodeURIComponent(symbol)}`);
  }

  removeSymbol(symbol: string) {
    return this.http.delete<void>(`api/watchlist/${encodeURIComponent(symbol)}`);
  }

  alerts() {
    return this.http.get<Alert[]>('api/alerts');
  }

  clearAlerts() {
    return this.http.delete<void>('api/alerts');
  }
}
