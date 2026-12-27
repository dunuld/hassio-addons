import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', loadComponent: () => import('./features/radar/radar.component') },
  { path: 'wert/:symbol', loadComponent: () => import('./features/detail/detail.component') },
  { path: 'meldungen', loadComponent: () => import('./features/alerts/alerts.component') },
  { path: '**', redirectTo: '' },
];
