import { GameSpeed } from './models/game.models';

// Speed icons from the Material Symbols subset loaded in index.html. Render them with
// <mat-icon fontSet="material-symbols-outlined">. Untimed has none.
export const SPEED_SYMBOLS: Record<GameSpeed, string | null> = {
  Bullet: 'rocket',
  Blitz: 'bolt',
  Rapid: 'acute',
  Classical: 'hourglass',
  Untimed: null,
};

// "3+2" style label for a stored time control, or "Untimed" when there is no clock.
export function timeControlLabel(initialSeconds: number | null, incrementSeconds: number | null): string {
  if (initialSeconds == null) return 'Untimed';
  const minutes = initialSeconds / 60;
  const initial = Number.isInteger(minutes) ? String(minutes) : minutes.toFixed(1).replace(/\.0$/, '');
  return `${initial}+${incrementSeconds ?? 0}`;
}
