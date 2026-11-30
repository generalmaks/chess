import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { Home } from './home';
import { Game } from '../../core/game';
import { Auth } from '../../core/auth';
import {
  GameHistoryEntry,
  GameHistoryFilter,
  PagedResult,
  TimeControl,
} from '../../core/models/game.models';

function entry(overrides: Partial<GameHistoryEntry> = {}): GameHistoryEntry {
  return {
    gameId: 'g1',
    createdAtUtc: '2026-11-01T10:00:00Z',
    endedAtUtc: '2026-11-01T10:05:00Z',
    result: 'WhiteWon' as GameHistoryEntry['result'],
    playerColor: 'White' as GameHistoryEntry['playerColor'],
    outcome: 'Win',
    opponentName: 'carlsen',
    playerEloBefore: 1200,
    playerEloAfter: 1210,
    moveCount: 42,
    opponentEloBefore: 1250,
    initialSeconds: 180,
    incrementSeconds: 0,
    speed: 'Blitz',
    ...overrides,
  };
}

function page(items: GameHistoryEntry[], totalCount = items.length): PagedResult<GameHistoryEntry> {
  return { items, page: 1, pageSize: 10, totalCount, totalPages: Math.ceil(totalCount / 10) };
}

describe('Home dashboard', () => {
  const searching = signal(false);
  const gameMock = {
    findMatch: vi.fn<(timeControl: TimeControl) => Promise<string | null>>(),
    cancelSearch: vi.fn<() => Promise<void>>(),
    getHistory: vi.fn<(page: number, pageSize?: number, filter?: GameHistoryFilter) => Promise<PagedResult<GameHistoryEntry>>>(),
    searching: searching.asReadonly(),
  };
  const authMock = { username: () => 'magnus', eloRating: () => 1215, logout: vi.fn() };

  beforeEach(() => {
    searching.set(false);
    gameMock.findMatch.mockReset();
    gameMock.cancelSearch.mockReset();
    gameMock.cancelSearch.mockResolvedValue();
    gameMock.getHistory.mockReset();
    gameMock.getHistory.mockImplementation(async (_page, pageSize, filter) => {
      if (pageSize === 1) {
        const totals = { Win: 7, Draw: 2, Loss: 3 } as const;
        return page([], filter?.outcome ? totals[filter.outcome] : 12);
      }
      return page([entry(), entry({ gameId: 'g2', outcome: 'Loss', opponentName: 'hikaru' })]);
    });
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
    fixture.detectChanges();
    await fixture.whenStable();
    await vi.waitFor(() => expect(gameMock.getHistory).toHaveBeenCalledTimes(5));
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, root: fixture.nativeElement as HTMLElement };
  }

  function tile(root: HTMLElement, speed: string): HTMLButtonElement {
    const button = [...root.querySelectorAll<HTMLButtonElement>('button.quick-play')].find((b) =>
      b.textContent?.includes(speed),
    );
    if (!button) throw new Error(`${speed} tile not rendered`);
    return button;
  }

  it('shows the player name, rating and record', async () => {
    const { root } = await render();

    expect(root.querySelector('h1')?.textContent).toContain('magnus');
    expect(root.textContent).toContain('Elo 1215');
    const stats = [...root.querySelectorAll('dl dd')].map((dd) => dd.textContent?.trim());
    expect(stats).toEqual(['12', '7', '2', '3']);
  });

  it('offers bullet, blitz and rapid quick play', async () => {
    const { root } = await render();

    const tiles = [...root.querySelectorAll('button.quick-play')].map((b) =>
      [...b.querySelectorAll('mat-icon, span')].map((el) => el.textContent?.trim()),
    );
    expect(tiles).toEqual([
      ['rocket', '1 min', 'Bullet'],
      ['bolt', '3 min', 'Blitz'],
      ['acute', '10 min', 'Rapid'],
    ]);
  });

  it('queues for the picked speed and opens the matched game', async () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    gameMock.findMatch.mockResolvedValue('matched');
    const { root } = await render();

    tile(root, 'Blitz').click();

    await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith(['/game', 'matched']));
    expect(gameMock.findMatch).toHaveBeenCalledWith({ initialMinutes: 3, incrementSeconds: 0 });
  });

  it('lists recent games without filters', async () => {
    const { root } = await render();

    expect(gameMock.getHistory).toHaveBeenCalledWith(1, 10);
    const rows = [...root.querySelectorAll('ul li')].map((li) => li.textContent ?? '');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain('carlsen');
    expect(rows[0]).toContain('3+0');
    expect(rows[1]).toContain('hikaru');
  });

  it('leaves the queue when the page is destroyed', async () => {
    const { fixture } = await render();

    fixture.destroy();

    expect(gameMock.cancelSearch).toHaveBeenCalled();
  });
});
