import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { Home } from './home';
import { Game } from '../../core/game';
import { Auth } from '../../core/auth';
import { TimeControl } from '../../core/models/game.models';

describe('Home matchmaking', () => {
  const searching = signal(false);
  const gameMock = {
    findMatch: vi.fn<(timeControl: TimeControl) => Promise<string | null>>(),
    cancelSearch: vi.fn<() => Promise<void>>(),
    searching: searching.asReadonly(),
  };
  const authMock = { username: () => 'me', eloRating: () => 1215, logout: vi.fn() };

  type HomeInternals = {
    selectedTimeControlIndex: { set(index: number): void };
    findOpponent(): Promise<void>;
    cancelSearch(): void;
  };

  beforeEach(() => {
    searching.set(false);
    gameMock.findMatch.mockReset();
    gameMock.cancelSearch.mockReset();
    gameMock.cancelSearch.mockResolvedValue();
    TestBed.configureTestingModule({
      imports: [Home],
      providers: [
        provideRouter([]),
        { provide: Game, useValue: gameMock },
        { provide: Auth, useValue: authMock },
      ],
    });
  });

  async function render() {
    const fixture = TestBed.createComponent(Home);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, component: fixture.componentInstance as unknown as HomeInternals };
  }

  function findOpponentButton(root: HTMLElement): HTMLButtonElement {
    const button = [...root.querySelectorAll('button')].find((b) => b.textContent?.includes('Find opponent'));
    if (!button) throw new Error('Find opponent button not rendered');
    return button;
  }

  it('disables Find opponent for untimed games', async () => {
    const { fixture } = await render();

    expect(findOpponentButton(fixture.nativeElement).disabled).toBe(true);
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Pick a time control');
  });

  it('queues with the selected time control and opens the matched game', async () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    gameMock.findMatch.mockResolvedValue('matched-game');
    const { fixture, component } = await render();

    component.selectedTimeControlIndex.set(1);
    fixture.detectChanges();
    expect(findOpponentButton(fixture.nativeElement).disabled).toBe(false);

    await component.findOpponent();

    expect(gameMock.findMatch).toHaveBeenCalledWith({ initialMinutes: 1, incrementSeconds: 0 });
    expect(navigate).toHaveBeenCalledWith(['/game', 'matched-game']);
  });

  it('stays on the page when the search ends without a match', async () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    gameMock.findMatch.mockResolvedValue(null);
    const { component } = await render();

    component.selectedTimeControlIndex.set(1);
    await component.findOpponent();

    expect(navigate).not.toHaveBeenCalled();
  });

  it('shows the searching state with a cancel button', async () => {
    const { fixture, component } = await render();

    searching.set(true);
    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('[role="status"]')?.textContent).toContain('Looking for an opponent near 1215');
    component.cancelSearch();
    expect(gameMock.cancelSearch).toHaveBeenCalled();
  });

  it('shows an error when joining the queue fails', async () => {
    gameMock.findMatch.mockRejectedValue(new Error('Matchmaking is unavailable.'));
    const { fixture, component } = await render();

    component.selectedTimeControlIndex.set(1);
    await component.findOpponent();
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Could not join the queue');
  });

  it('leaves the queue when the page is destroyed', async () => {
    const { fixture } = await render();

    fixture.destroy();

    expect(gameMock.cancelSearch).toHaveBeenCalled();
  });
});
