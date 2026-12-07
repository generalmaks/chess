import { Routes } from '@angular/router';

import { authGuard } from './core/auth-guard';
import { guestGuard } from './core/guest-guard';

export const routes: Routes = [
  {
    path: 'login',
    loadComponent: () => import('./pages/login/login').then((m) => m.Login),
    canActivate: [guestGuard]
  },
  {
    path: 'register',
    loadComponent: () => import('./pages/register/register').then((m) => m.Register),
    canActivate: [guestGuard]
  },
  {
    // Signed-in pages share the shell: top bar plus sidebar.
    path: '',
    loadComponent: () => import('./layout/shell').then((m) => m.Shell),
    canActivate: [authGuard],
    children: [
      {
        path: '',
        loadComponent: () => import('./pages/home/home').then((m) => m.Home)
      },
      {
        path: 'play',
        loadComponent: () => import('./pages/play/play').then((m) => m.Play)
      },
      {
        path: 'history',
        loadComponent: () => import('./pages/history/history').then((m) => m.History)
      },
      {
        path: 'rating',
        loadComponent: () => import('./pages/rating/rating').then((m) => m.Rating)
      },
      {
        path: 'game/:gameId',
        loadComponent: () => import('./pages/game/game').then((m) => m.Game)
      },
      {
        path: 'analysis',
        loadComponent: () => import('./pages/analysis/analysis').then((m) => m.Analysis)
      }
    ]
  },
  {
    path: '**',
    redirectTo: ''
  }
];
