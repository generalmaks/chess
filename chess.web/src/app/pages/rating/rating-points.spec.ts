import { describe, expect, it } from 'vitest';

import { GameHistoryEntry } from '../../core/models/game.models';
import { eloTicks, ratingPoints } from './rating-points';

function entry(overrides: Partial<GameHistoryEntry>): GameHistoryEntry {
  return {
    gameId: 'g',
    createdAtUtc: '2026-11-01T10:00:00Z',
    endedAtUtc: '2026-11-01T10:05:00Z',
    result: 'WhiteWon' as GameHistoryEntry['result'],
    playerColor: 'White' as GameHistoryEntry['playerColor'],
    outcome: 'Win',
    opponentName: 'opp',
    playerEloBefore: 1200,
    playerEloAfter: 1210,
    moveCount: 30,
    opponentEloBefore: 1200,
    initialSeconds: 180,
    incrementSeconds: 0,
    speed: 'Blitz',
    ...overrides,
  };
}

describe('ratingPoints', () => {
  it('keeps rated games only, oldest first, with the rating change', () => {
    const points = ratingPoints([
      entry({ gameId: 'b', endedAtUtc: '2026-11-03T00:00:00Z', playerEloBefore: 1210, playerEloAfter: 1202 }),
      entry({ gameId: 'unrated', playerEloBefore: null, playerEloAfter: null }),
      entry({ gameId: 'a', endedAtUtc: '2026-11-02T00:00:00Z' }),
    ]);

    expect(points.map((p) => [p.gameId, p.elo, p.change])).toEqual([
      ['a', 1210, 10],
      ['b', 1202, -8],
    ]);
  });

  it('falls back to the start time for games without an end time', () => {
    const [point] = ratingPoints([entry({ endedAtUtc: null, createdAtUtc: '2026-10-01T00:00:00Z' })]);

    expect(point.time).toBe(Date.parse('2026-10-01T00:00:00Z'));
  });
});

describe('eloTicks', () => {
  it('rounds the range out to whole steps', () => {
    expect(eloTicks(1183, 1262)).toEqual({ ticks: [1180, 1200, 1220, 1240, 1260, 1280], min: 1180, max: 1280 });
  });

  it('gives a flat rating some height', () => {
    const { min, max } = eloTicks(1200, 1200);
    expect(max).toBeGreaterThan(min);
  });
});
