import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', loadComponent: () => import('./features/overview/overview.component') },
  {
    path: 'dividenden',
    loadComponent: () => import('./features/dividends/dividends.component'),
  },
  {
    path: 'buchungen',
    loadComponent: () => import('./features/transactions/transactions.component'),
  },
  { path: 'depots', loadComponent: () => import('./features/depots/depots.component') },
  { path: 'import', loadComponent: () => import('./features/import/import.component') },
  {
    path: 'einstellungen',
    loadComponent: () => import('./features/settings/settings.component'),
  },
  { path: '**', redirectTo: '' },
];
