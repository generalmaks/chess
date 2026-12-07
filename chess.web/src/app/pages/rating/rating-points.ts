import { GameHistoryEntry, GameOutcome, GameSpeed } from '../../core/models/game.models';

// One rated game's effect on the player's rating.
export interface RatingPoint {
  gameId: string;
  time: number; // ms since epoch, when the game ended (or started, if no end is recorded)
  elo: number;
  change: number;
  opponentName: string | null;
  outcome: GameOutcome;
  speed: GameSpeed;
}

// Rated games only (both ratings known), oldest first.
export function ratingPoints(entries: GameHistoryEntry[]): RatingPoint[] {
  return entries
    .filter((e) => e.playerEloBefore !== null && e.playerEloAfter !== null)
    .map((e) => ({
      gameId: e.gameId,
      time: Date.parse(e.endedAtUtc ?? e.createdAtUtc),
      elo: e.playerEloAfter!,
      change: e.playerEloAfter! - e.playerEloBefore!,
      opponentName: e.opponentName,
      outcome: e.outcome,
      speed: e.speed,
    }))
    .sort((a, b) => a.time - b.time);
}

export interface Tick {
  value: number;
  label: string;
}

// Round-number rating ticks covering [min, max], about `count` of them.
export function eloTicks(min: number, max: number, count = 5): { ticks: number[]; min: number; max: number } {
  const span = Math.max(max - min, 20);
  const rough = span / (count - 1);
  const step = [5, 10, 20, 25, 50, 100, 200, 250, 500].find((s) => s >= rough) ?? 1000;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = lo; v <= hi; v += step) ticks.push(v);
  return { ticks, min: lo, max: hi === lo ? lo + step : hi };
}

// Evenly spaced date ticks between two timestamps.
export function timeTicks(from: number, to: number, count = 5): Tick[] {
  if (to <= from) return [{ value: from, label: formatDate(from, true) }];
  const spanDays = (to - from) / 86_400_000;
  const ticks: Tick[] = [];
  for (let i = 0; i < count; i++) {
    const value = from + ((to - from) * i) / (count - 1);
    ticks.push({ value, label: formatDate(value, spanDays > 300) });
  }
  return ticks;
}

function formatDate(ms: number, withYear: boolean): string {
  return new Date(ms).toLocaleDateString(undefined, withYear ? { month: 'short', year: 'numeric' } : { month: 'short', day: 'numeric' });
}
