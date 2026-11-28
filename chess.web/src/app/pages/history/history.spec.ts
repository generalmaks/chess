import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { History, filterFromParams } from './history';
import { Game } from '../../core/game';
import { GameHistoryEntry, GameHistoryFilter, PagedResult } from '../../core/models/game.models';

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
    opponentEloBefore: 1310,
    initialSeconds: 180,
    incrementSeconds: 2,
    speed: 'Blitz',
    ...overrides,
  };
}

function page(items: GameHistoryEntry[], pageNumber = 1, totalPages = 1): PagedResult<GameHistoryEntry> {
  return { items, page: pageNumber, pageSize: 10, totalCount: items.length, totalPages };
}

type HistoryInternals = {
  loadHistory(page: number): Promise<void>;
  setFilter<K extends keyof GameHistoryFilter>(key: K, value: GameHistoryFilter[K]): void;
  opponentInput: { set(value: string): void };
  minEloInput: { set(value: number | null): void };
  maxEloInput: { set(value: number | null): void };
  onTextFilterInput(): void;
  commitTextFilters(): void;
  clearFilters(): void;
  timeControlLabel(entry: GameHistoryEntry): string;
};

describe('History', () => {
  const gameMock = {
    getHistory: vi.fn<(page: number, pageSize?: number, filter?: GameHistoryFilter) => Promise<PagedResult<GameHistoryEntry>>>(),
  };

  beforeEach(() => {
    gameMock.getHistory.mockReset();
    gameMock.getHistory.mockResolvedValue(page([]));
    TestBed.configureTestingModule({
      imports: [History],
      providers: [provideRouter([{ path: 'history', component: History }]), { provide: Game, useValue: gameMock }],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  async function render(url = '/history') {
    const router = TestBed.inject(Router);
    await router.navigateByUrl(url);
    const fixture = TestBed.createComponent(History);
    await fixture.whenStable();
    fixture.detectChanges();
    return {
      fixture,
      router,
      root: fixture.nativeElement as HTMLElement,
      component: fixture.componentInstance as unknown as HistoryInternals,
    };
  }

  function lastFilter(): GameHistoryFilter {
    return gameMock.getHistory.mock.lastCall![2]!;
  }

  it('loads the first page on init and renders each game', async () => {
    gameMock.getHistory.mockResolvedValue(
      page([entry({ gameId: 'a', opponentName: 'alice' }), entry({ gameId: 'b', opponentName: 'bob' })]),
    );

    const { root } = await render();

    expect(gameMock.getHistory).toHaveBeenCalledWith(1, 10, expect.any(Object));
    expect(root.textContent).toContain('alice');
    expect(root.textContent).toContain('bob');
  });

  it("shows the opponent's rating and the time control", async () => {
    gameMock.getHistory.mockResolvedValue(page([entry()]));

    const { root } = await render();

    expect(root.textContent).toContain('(1310)');
    expect(root.textContent).toContain('3+2');
  });

  it('shows an empty state when there are no games', async () => {
    const { root } = await render();

    expect(root.textContent).toContain("haven't played any games");
  });

  it('paginates to the next page', async () => {
    gameMock.getHistory
      .mockResolvedValueOnce(page([entry()], 1, 2))
      .mockResolvedValueOnce(page([entry({ gameId: 'p2' })], 2, 2));

    const { component } = await render();
    await component.loadHistory(2);

    expect(gameMock.getHistory).toHaveBeenLastCalledWith(2, 10, expect.any(Object));
  });

  it('reads the initial filters from the URL', async () => {
    await render('/history?speed=Bullet&color=Black&outcome=Loss&minElo=1100&opponent=bob&sort=Oldest');

    expect(lastFilter()).toEqual({
      speed: 'Bullet',
      color: 'Black',
      outcome: 'Loss',
      minElo: 1100,
      maxElo: undefined,
      opponent: 'bob',
      sort: 'Oldest',
    });
  });

  it('changing a filter reloads from page one and updates the URL', async () => {
    const { component, router } = await render();

    component.setFilter('speed', 'Rapid');
    await vi.waitFor(() => expect(router.url).toBe('/history?speed=Rapid'));

    expect(gameMock.getHistory).toHaveBeenLastCalledWith(1, 10, expect.objectContaining({ speed: 'Rapid' }));
  });

  it('waits for a pause in typing before searching by opponent', async () => {
    const { component } = await render();
    vi.useFakeTimers();
    const callsBefore = gameMock.getHistory.mock.calls.length;

    component.opponentInput.set('bo');
    component.onTextFilterInput();
    component.opponentInput.set('bob');
    component.onTextFilterInput();
    expect(gameMock.getHistory.mock.calls.length).toBe(callsBefore);

    vi.advanceTimersByTime(400);

    expect(gameMock.getHistory.mock.calls.length).toBe(callsBefore + 1);
    expect(lastFilter().opponent).toBe('bob');
  });

  it('applies the rating range and ignores invalid values', async () => {
    const { component } = await render();

    component.minEloInput.set(1200);
    component.maxEloInput.set(-5);
    component.commitTextFilters();

    expect(lastFilter()).toEqual(expect.objectContaining({ minElo: 1200, maxElo: undefined }));
  });

  it('does not reload when committing unchanged text filters', async () => {
    const { component } = await render();
    const callsBefore = gameMock.getHistory.mock.calls.length;

    component.commitTextFilters();

    expect(gameMock.getHistory.mock.calls.length).toBe(callsBefore);
  });

  it('clears filters but keeps the sort order', async () => {
    const { component, root, fixture } = await render('/history?speed=Blitz&opponent=bob&sort=MostMoves');
    expect(root.textContent).toContain('Clear filters');
    expect(root.textContent).toContain('No games match these filters');

    component.clearFilters();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(lastFilter()).toEqual({ sort: 'MostMoves' });
    expect(root.textContent).not.toContain('Clear filters');
  });

  it('ignores a slow response that arrives after a newer one', async () => {
    let resolveSlow!: (value: PagedResult<GameHistoryEntry>) => void;
    gameMock.getHistory.mockReturnValueOnce(new Promise((resolve) => (resolveSlow = resolve)));
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/history');
    const fixture = TestBed.createComponent(History);
    const component = fixture.componentInstance as unknown as HistoryInternals;

    gameMock.getHistory.mockResolvedValueOnce(page([entry({ opponentName: 'fresh' })]));
    await component.loadHistory(1);
    resolveSlow(page([entry({ opponentName: 'stale' })]));
    await fixture.whenStable();
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent;
    expect(text).toContain('fresh');
    expect(text).not.toContain('stale');
  });

  it.each([
    [180, 2, '3+2'],
    [60, 0, '1+0'],
    [30, 0, '0.5+0'],
    [null, null, 'Untimed'],
  ])('labels %s s + %s s as %s', async (initial, increment, label) => {
    const { component } = await render();

    expect(component.timeControlLabel(entry({ initialSeconds: initial, incrementSeconds: increment }))).toBe(label);
  });
});

describe('filterFromParams', () => {
  it('drops unknown values', () => {
    expect(filterFromParams({ speed: 'Hyper', color: 'Green', sort: 'Random', minElo: 'abc' })).toEqual({
      speed: undefined,
      color: undefined,
      outcome: undefined,
      minElo: undefined,
      maxElo: undefined,
      opponent: undefined,
      sort: undefined,
    });
  });
});
