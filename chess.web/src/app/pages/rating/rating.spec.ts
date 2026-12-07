import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Rating } from './rating';
import { Auth } from '../../core/auth';
import { Game } from '../../core/game';
import { GameHistoryEntry, GameHistoryFilter, PagedResult } from '../../core/models/game.models';

function entry(i: number, before: number, after: number): GameHistoryEntry {
  return {
    gameId: `g${i}`,
    createdAtUtc: new Date(Date.UTC(2026, 10, i)).toISOString(),
    endedAtUtc: new Date(Date.UTC(2026, 10, i, 0, 5)).toISOString(),
    result: 'WhiteWon' as GameHistoryEntry['result'],
    playerColor: 'White' as GameHistoryEntry['playerColor'],
    outcome: after > before ? 'Win' : 'Loss',
    opponentName: `opp${i}`,
    playerEloBefore: before,
    playerEloAfter: after,
    moveCount: 30,
    opponentEloBefore: 1200,
    initialSeconds: 180,
    incrementSeconds: 0,
    speed: 'Blitz',
  };
}

describe('Rating', () => {
  const getHistory = vi.fn<(page: number, pageSize?: number, filter?: GameHistoryFilter) => Promise<PagedResult<GameHistoryEntry>>>();

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-30T12:00:00Z'));
    getHistory.mockReset();
    // Two pages: games 1-2 then game 3.
    getHistory.mockImplementation(async (page) => ({
      items: page === 1 ? [entry(1, 1200, 1210), entry(2, 1210, 1225)] : [entry(3, 1225, 1218)],
      page,
      pageSize: 50,
      totalCount: 3,
      totalPages: 2,
    }));
    TestBed.configureTestingModule({
      imports: [Rating],
      providers: [
        provideRouter([]),
        { provide: Game, useValue: { getHistory } },
        { provide: Auth, useValue: { username: () => 'me', eloRating: () => 1218 } },
      ],
    });
  });

  afterEach(() => vi.useRealTimers());

  async function render() {
    const fixture = TestBed.createComponent(Rating);
    fixture.detectChanges();
    await vi.waitFor(() => expect(getHistory).toHaveBeenCalledTimes(2));
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, root: fixture.nativeElement as HTMLElement };
  }

  function stats(root: HTMLElement): Record<string, string> {
    return Object.fromEntries(
      [...root.querySelectorAll('.stat-tile')].map((t) => [t.querySelector('dt')!.textContent!.trim(), t.querySelector('dd')!.textContent!.trim()]),
    );
  }

  it('loads every page of history oldest first', async () => {
    await render();

    expect(getHistory).toHaveBeenCalledWith(1, 50, { sort: 'Oldest' });
    expect(getHistory).toHaveBeenCalledWith(2, 50, { sort: 'Oldest' });
  });

  it('summarizes the rating and draws the line', async () => {
    const { root } = await render();

    expect(stats(root)).toEqual({ Current: '1218', Change: '+18', Peak: '1225', Lowest: '1210' });
    expect(root.querySelector('path.series-line')?.getAttribute('d')?.match(/[ML]/g)).toHaveLength(3);
  });

  it('steps through games with the keyboard and opens one with Enter', async () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const { fixture, root } = await render();
    const svg = root.querySelector('svg')!;

    svg.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    fixture.detectChanges();
    expect(root.querySelector('.tooltip')?.textContent).toContain('opp2');

    svg.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(navigate).toHaveBeenCalledWith(['/game', 'g2']);
  });

  it('shows the games as a table on request', async () => {
    const { fixture, root } = await render();

    [...root.querySelectorAll('button')].find((b) => b.textContent?.includes('Show as table'))!.click();
    fixture.detectChanges();

    const rows = [...root.querySelectorAll('tbody tr')].map((r) => r.textContent ?? '');
    expect(rows).toHaveLength(3);
    expect(rows[0]).toContain('opp3');
  });
});
