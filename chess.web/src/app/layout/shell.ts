import { Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { MatIconButton } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { filter, map } from 'rxjs';

import { Auth } from '../core/auth';
import { ThemeToggle } from './theme-toggle';

interface NavItem {
  label: string;
  icon: string;
  path: string;
  // Which URLs count as being in this section, e.g. Play also covers a game in progress.
  matches: (url: string) => boolean;
}

const NAV_ITEMS: NavItem[] = [
  { label: 'Home', icon: 'home', path: '/', matches: (url) => url === '/' },
  { label: 'Play', icon: 'sports_esports', path: '/play', matches: (url) => url === '/play' || url.startsWith('/game/') },
  { label: 'History', icon: 'history', path: '/history', matches: (url) => url.startsWith('/history') },
  { label: 'Rating', icon: 'show_chart', path: '/rating', matches: (url) => url.startsWith('/rating') },
  { label: 'Analysis', icon: 'insights', path: '/analysis', matches: (url) => url.startsWith('/analysis') },
];

// The layout around every signed-in page: a top bar with the logo, and a sidebar to move
// between sections with the account controls at its bottom. Login and register render without it.
@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, MatIconButton, MatIconModule, MatTooltipModule, ThemeToggle],
  templateUrl: './shell.html',
  styleUrl: './shell.scss',
})
export class Shell {
  protected readonly auth = inject(Auth);
  private readonly router = inject(Router);

  protected readonly navItems = NAV_ITEMS;
  protected readonly url = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map(() => this.currentPath()),
    ),
    { initialValue: this.currentPath() },
  );

  protected isActive(item: NavItem): boolean {
    return item.matches(this.url());
  }

  protected logout(): void {
    this.auth.logout();
    this.router.navigateByUrl('/login');
  }

  private currentPath(): string {
    return this.router.url.split(/[?#]/)[0];
  }
}
