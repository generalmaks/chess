import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { Home } from './home';
import { Game } from '../../core/game';
import { Auth } from '../../core/auth';
import { GameHistoryEntry, PagedResult, TimeControl } from '../../core/models/game.models';

function entry(overrides: Partial<GameHistoryEntry> = {}): GameHistoryEntry {
  return {
    gameId: 'g1',
    createdAtUtc: '2026-08-01T12:00:00Z',
    endedAtUtc: '2026-08-01T12:30:00Z',
    result: 'WhiteWonByCheckmate',
    playerColor: 'White',
    outcome: 'Win',
    opponentName: 'rival',
    playerEloBefore: 1200,
    playerEloAfter: 1215,
    moveCount: 30,
    ...overrides,
  };
}

describe('Home game history', () => {
  const gameMock = {
    getHistory: vi.fn<(page: number, pageSize?: number) => Promise<PagedResult<GameHistoryEntry>>>(),
    searching: signal(false),
    cancelSearch: vi.fn(),
  };
  const authMock = { username: () => 'me', eloRating: () => 1215, logout: vi.fn() };

  beforeEach(() => {
    gameMock.getHistory.mockReset();
    TestBed.configureTestingModule({
      imports: [Home],
      providers: [
        provideRouter([]),
        { provide: Game, useValue: gameMock },
        { provide: Auth, useValue: authMock },
      ],
    });
  });

  it('loads the first page on init and renders each game', async () => {
    gameMock.getHistory.mockResolvedValue({
      items: [entry({ gameId: 'a', opponentName: 'alice' }), entry({ gameId: 'b', opponentName: 'bob' })],
      page: 1,
      pageSize: 10,
      totalCount: 2,
      totalPages: 1,
    });

    const fixture = TestBed.createComponent(Home);
    await fixture.whenStable();
    fixture.detectChanges();

    expect(gameMock.getHistory).toHaveBeenCalledWith(1, 10);
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('alice');
    expect(text).toContain('bob');
  });

  it('shows an empty state when there are no games', async () => {
    gameMock.getHistory.mockResolvedValue({ items: [], page: 1, pageSize: 10, totalCount: 0, totalPages: 0 });

    const fixture = TestBed.createComponent(Home);
    await fixture.whenStable();
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).textContent).toContain("haven't played any games");
  });

  it('paginates to the next page', async () => {
    gameMock.getHistory
      .mockResolvedValueOnce({ items: [entry()], page: 1, pageSize: 10, totalCount: 15, totalPages: 2 })
      .mockResolvedValueOnce({ items: [entry({ gameId: 'p2' })], page: 2, pageSize: 10, totalCount: 15, totalPages: 2 });

    const fixture = TestBed.createComponent(Home);
    await fixture.whenStable();
    fixture.detectChanges();

    const component = fixture.componentInstance as unknown as { loadHistory(page: number): Promise<void> };
    await component.loadHistory(2);

    expect(gameMock.getHistory).toHaveBeenLastCalledWith(2, 10);
  });
});

describe('Home matchmaking', () => {
  const searching = signal(false);
  const gameMock = {
    getHistory: vi.fn<(page: number, pageSize?: number) => Promise<PagedResult<GameHistoryEntry>>>(),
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
    gameMock.getHistory.mockReset();
    gameMock.getHistory.mockResolvedValue({ items: [], page: 1, pageSize: 10, totalCount: 0, totalPages: 0 });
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

    expect(gameMock.findMatch).toHaveBeenCalledWith({ initialMinutes: 5, incrementSeconds: 0 });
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
