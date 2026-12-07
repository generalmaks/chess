import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { Shell } from './shell';
import { Auth } from '../core/auth';

@Component({ template: '' })
class Blank {}

describe('Shell', () => {
  const authMock = { username: () => 'magnus', eloRating: () => 1450, logout: vi.fn() };

  beforeEach(() => {
    authMock.logout.mockReset();
    TestBed.configureTestingModule({
      imports: [Shell],
      providers: [
        provideRouter([
          { path: '', component: Blank },
          { path: 'play', component: Blank },
          { path: 'history', component: Blank },
          { path: 'rating', component: Blank },
          { path: 'analysis', component: Blank },
          { path: 'game/:gameId', component: Blank },
          { path: 'login', component: Blank },
        ]),
        { provide: Auth, useValue: authMock },
      ],
    });
  });

  async function renderAt(url: string) {
    const router = TestBed.inject(Router);
    await router.navigateByUrl(url);
    const fixture = TestBed.createComponent(Shell);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, root: fixture.nativeElement as HTMLElement, router };
  }

  function navLinks(root: HTMLElement): HTMLAnchorElement[] {
    return [...root.querySelectorAll<HTMLAnchorElement>('nav a')];
  }

  function label(link: HTMLAnchorElement | undefined): string | undefined {
    return link?.querySelector('span')?.textContent?.trim();
  }

  function activeLabel(root: HTMLElement): string | undefined {
    return label(navLinks(root).find((a) => a.getAttribute('aria-current') === 'page'));
  }

  it('shows the sidebar buttons in order', async () => {
    const { root } = await renderAt('/');

    expect(navLinks(root).map(label)).toEqual(['Home', 'Play', 'History', 'Rating', 'Analysis']);
    expect(navLinks(root).map((a) => a.getAttribute('href'))).toEqual(['/', '/play', '/history', '/rating', '/analysis']);
  });

  it('shows the signed-in player at the bottom of the sidebar', async () => {
    const { root } = await renderAt('/');

    expect(root.querySelector('nav')?.textContent).toContain('magnus');
    expect(root.querySelector('nav')?.textContent).toContain('Elo 1450');
    expect(root.querySelector('header')?.textContent).not.toContain('magnus');
  });

  it.each([
    ['/', 'Home'],
    ['/play', 'Play'],
    ['/game/abc', 'Play'],
    ['/history', 'History'],
    ['/rating', 'Rating'],
    ['/analysis?ply=3', 'Analysis'],
  ])('marks the section for %s as current', async (url, label) => {
    const { root } = await renderAt(url);

    expect(activeLabel(root)).toBe(label);
  });

  it('follows navigation', async () => {
    const { fixture, root, router } = await renderAt('/');

    await router.navigateByUrl('/history');
    fixture.detectChanges();

    expect(activeLabel(root)).toBe('History');
  });

  it('logs out and goes to the login page', async () => {
    const { root, router } = await renderAt('/');

    root.querySelector<HTMLButtonElement>('button[aria-label="Log out"]')!.click();

    expect(authMock.logout).toHaveBeenCalled();
    await vi.waitFor(() => expect(router.url).toBe('/login'));
  });
});
