export type MoveClass = 'best' | 'excellent' | 'good' | 'inaccuracy' | 'mistake' | 'blunder';

export interface PositionEval {
  whiteWin: number;
  label: string;
  bestMove: string | null;
}

export interface MoveReview {
  classification: MoveClass;
  accuracy: number; // 0–100
  winLoss: number;
  moverIsWhite: boolean;
}

export interface MoveClassInfo {
  label: string;
  symbol: string;
  colorClass: string;
  phrase: string; // completes "<move> …"
}

export const MOVE_CLASS_INFO: Record<MoveClass, MoveClassInfo> = {
  best: { label: 'Best move', symbol: '★', colorClass: 'review-best', phrase: 'is the best move' },
  excellent: { label: 'Excellent', symbol: '!', colorClass: 'review-excellent', phrase: 'is excellent' },
  good: { label: 'Good', symbol: '✓', colorClass: 'review-good', phrase: 'is good' },
  inaccuracy: { label: 'Inaccuracy', symbol: '?!', colorClass: 'review-inaccuracy', phrase: 'is an inaccuracy' },
  mistake: { label: 'Mistake', symbol: '?', colorClass: 'review-mistake', phrase: 'is a mistake' },
  blunder: { label: 'Blunder', symbol: '??', colorClass: 'review-blunder', phrase: 'is a blunder' },
};

export const MOVE_CLASS_ORDER: MoveClass[] = ['best', 'excellent', 'good', 'inaccuracy', 'mistake', 'blunder'];

const EXCELLENT_MAX_LOSS = 2;
const GOOD_MAX_LOSS = 5;
const INACCURACY_MAX_LOSS = 10;
const MISTAKE_MAX_LOSS = 20;

export function winPercentFromCp(cp: number): number {
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

// Converts an engine score (White's perspective) to a PositionEval.
export function evalFromScore(score: { cp?: number; mate?: number }, bestMove: string | null): PositionEval {
  if (score.mate !== undefined) {
    // mate 0 shouldn't come from a search (terminal positions are handled separately).
    const whiteWin = score.mate > 0 ? 100 : score.mate < 0 ? 0 : 50;
    const label = `${score.mate < 0 ? '-' : ''}M${Math.abs(score.mate)}`;
    return { whiteWin, label, bestMove };
  }
  const cp = score.cp ?? 0;
  const pawns = cp / 100;
  return { whiteWin: winPercentFromCp(cp), label: `${pawns > 0 ? '+' : ''}${pawns.toFixed(2)}`, bestMove };
}

export function terminalEval(result: 'white-mated' | 'black-mated' | 'draw'): PositionEval {
  if (result === 'white-mated') return { whiteWin: 0, label: '0-1', bestMove: null };
  if (result === 'black-mated') return { whiteWin: 100, label: '1-0', bestMove: null };
  return { whiteWin: 50, label: '½-½', bestMove: null };
}

// Lichess's per-move accuracy curve: 100 for no loss, ~50 at a 15-point drop.
export function moveAccuracy(winLoss: number): number {
  const raw = 103.1668 * Math.exp(-0.04354 * winLoss) - 3.1669;
  return Math.max(0, Math.min(100, raw));
}

export function classifyMove(winLoss: number, playedBest: boolean): MoveClass {
  if (playedBest) return 'best';
  if (winLoss < EXCELLENT_MAX_LOSS) return 'excellent';
  if (winLoss < GOOD_MAX_LOSS) return 'good';
  if (winLoss < INACCURACY_MAX_LOSS) return 'inaccuracy';
  if (winLoss < MISTAKE_MAX_LOSS) return 'mistake';
  return 'blunder';
}

export function reviewMove(before: PositionEval, after: PositionEval, playedUci: string, moverIsWhite: boolean): MoveReview {
  const moverBefore = moverIsWhite ? before.whiteWin : 100 - before.whiteWin;
  const moverAfter = moverIsWhite ? after.whiteWin : 100 - after.whiteWin;
  const winLoss = Math.max(0, moverBefore - moverAfter);
  const playedBest = before.bestMove !== null && before.bestMove === playedUci;
  return {
    classification: classifyMove(winLoss, playedBest),
    accuracy: playedBest ? 100 : moveAccuracy(winLoss),
    winLoss,
    moverIsWhite,
  };
}

// A side's game accuracy: the average of the arithmetic and harmonic means of its move
// accuracies. The harmonic mean drags the score down for a few big blunders, so one
// blunder in an otherwise clean game still shows, without dominating it.
export function gameAccuracy(accuracies: number[]): number | null {
  if (accuracies.length === 0) {
    return null;
  }
  const mean = accuracies.reduce((sum, a) => sum + a, 0) / accuracies.length;
  const harmonic = accuracies.length / accuracies.reduce((sum, a) => sum + 1 / Math.max(a, 1), 0);
  return (mean + harmonic) / 2;
}
