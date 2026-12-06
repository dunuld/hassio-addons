import { Routes } from '@angular/router';
import { settingsResolver } from './core/settings.service';

/** Ansichten mit Monatsauswahl öffnen erst nach dem Laden der Einstellungen (Startmonat). */
const resolve = { settings: settingsResolver };

export const routes: Routes = [
  { path: '', loadComponent: () => import('./features/overview/overview.component'), resolve },
  {
    path: 'transactions',
    loadComponent: () => import('./features/transactions/transactions.component'),
    resolve,
  },
  { path: 'trend', loadComponent: () => import('./features/trend/trend.component'), resolve },
  { path: 'year', loadComponent: () => import('./features/year/year.component'), resolve },
  { path: 'upload', loadComponent: () => import('./features/upload/upload.component') },
  { path: 'settings', loadComponent: () => import('./features/settings/settings.component') },
];
