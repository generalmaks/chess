import { Chess, Move } from 'chess.js';

export type MoveClass = 'brilliant' | 'best' | 'excellent' | 'good' | 'inaccuracy' | 'mistake' | 'blunder';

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
  brilliant: { label: 'Brilliant', symbol: '!!', colorClass: 'review-brilliant', phrase: 'is brilliant' },
  best: { label: 'Best move', symbol: '★', colorClass: 'review-best', phrase: 'is the best move' },
  excellent: { label: 'Excellent', symbol: '!', colorClass: 'review-excellent', phrase: 'is excellent' },
  good: { label: 'Good', symbol: '✓', colorClass: 'review-good', phrase: 'is good' },
  inaccuracy: { label: 'Inaccuracy', symbol: '?!', colorClass: 'review-inaccuracy', phrase: 'is an inaccuracy' },
  mistake: { label: 'Mistake', symbol: '?', colorClass: 'review-mistake', phrase: 'is a mistake' },
  blunder: { label: 'Blunder', symbol: '??', colorClass: 'review-blunder', phrase: 'is a blunder' },
};

export const MOVE_CLASS_ORDER: MoveClass[] = ['brilliant', 'best', 'excellent', 'good', 'inaccuracy', 'mistake', 'blunder'];

const EXCELLENT_MAX_LOSS = 2;
const GOOD_MAX_LOSS = 5;
const INACCURACY_MAX_LOSS = 10;
const MISTAKE_MAX_LOSS = 20;

// A brilliant move is a best or excellent move that gives up material on purpose:
const BRILLIANT_MIN_SACRIFICE = 2; // e.g. a minor piece for a pawn (pawn = 1, knight/bishop = 3, rook = 5, queen = 9)
const BRILLIANT_MAX_WIN_WITHOUT = 90; // the mover wasn't completely winning without this move anyway (win %)
const BRILLIANT_MIN_WIN_AFTER = 50; // and is still at least equal afterwards
// How many of the mover's moves in another engine line to check for a sacrifice of its own.
const ALTERNATIVE_LINE_MOVES = 5;
// How many captures deep to follow the exchanges when working out what a move gives up.
const EXCHANGE_LOOKAHEAD = 6;

const PIECE_VALUES: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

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

// Per-move accuracy curve: 100 for no loss, ~50 at a 15-point drop.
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

// Material the mover offers by playing `playedUci` in `fenBefore`: what the opponent can win by
// capturing, once every exchange (including the mover's recaptures) is played out. It looks at
// what can be taken rather than at the engine's reply, because against a sound sacrifice the
// engine's best reply is usually to decline it. A loss no other move avoids isn't an offer,
// so it counts as 0.
export function materialSacrificed(fenBefore: string, playedUci: string): number {
  const chess = new Chess(fenBefore);
  const moverIsWhite = chess.turn() === 'w';
  const start = materialBalance(chess, moverIsWhite);
  const moves = chess.moves({ verbose: true });
  const played = moves.find((m) => m.lan === playedUci);
  if (!played) {
    return 0;
  }

  // The mover's balance once the exchanges after `move` settle; only exact between min and max.
  const settledAfter = (move: Move, min: number, max: number) => {
    chess.move(move);
    const balance = materialBalance(chess, moverIsWhite);
    const settled = -settleExchanges(chess, -balance, -max, -min, EXCHANGE_LOOKAHEAD);
    chess.undo();
    return settled;
  };

  const settled = settledAfter(played, -Infinity, start);
  if (settled >= start) {
    return 0;
  }
  const avoidable = moves.some((m) => m !== played && settledAfter(m, settled, settled + 1) > settled);
  return avoidable ? start - settled : 0;
}

// Material balance for the side to move after both sides make whatever captures pay off.
// Either side may stop capturing at any point. `balance` is the current balance.
function settleExchanges(chess: Chess, balance: number, alpha: number, beta: number, depth: number): number {
  let best = balance;
  if (depth === 0 || best >= beta) {
    return best;
  }
  alpha = Math.max(alpha, best);
  const captures = chess
    .moves({ verbose: true })
    .filter((m) => m.captured)
    .sort((a, b) => PIECE_VALUES[b.captured!] - PIECE_VALUES[a.captured!]);
  for (const move of captures) {
    const gain = PIECE_VALUES[move.captured!] + (move.promotion ? PIECE_VALUES[move.promotion] - PIECE_VALUES['p'] : 0);
    chess.move(move);
    const value = -settleExchanges(chess, -(balance + gain), -beta, -alpha, depth - 1);
    chess.undo();
    best = Math.max(best, value);
    alpha = Math.max(alpha, best);
    if (alpha >= beta) {
      break;
    }
  }
  return best;
}

// The mover's material minus the opponent's.
function materialBalance(chess: Chess, forWhite: boolean): number {
  let balance = 0;
  for (const row of chess.board()) {
    for (const square of row) {
      if (square) {
        const value = PIECE_VALUES[square.type];
        balance += (square.color === 'w') === forWhite ? value : -value;
      }
    }
  }
  return balance;
}

// Whether a move is good enough to be brilliant, if it turns out to be a sacrifice.
export function canBeBrilliant(
  before: PositionEval,
  after: PositionEval,
  playedUci: string,
  moverIsWhite: boolean
): boolean {
  const winAfter = winFor(after, moverIsWhite);
  const winLoss = Math.max(0, winFor(before, moverIsWhite) - winAfter);
  const classification = classifyMove(winLoss, before.bestMove === playedUci);
  return (classification === 'best' || classification === 'excellent') && winAfter >= BRILLIANT_MIN_WIN_AFTER;
}

// Whether a move that can be brilliant also takes the evaluation of the best other move to tell:
// it's a real sacrifice, but the position was already winning, perhaps only thanks to the move.
export function needsAlternative(before: PositionEval, moverIsWhite: boolean, sacrificed: number): boolean {
  return sacrificed >= BRILLIANT_MIN_SACRIFICE && winFor(before, moverIsWhite) >= BRILLIANT_MAX_WIN_WITHOUT;
}

function winFor(ev: PositionEval, white: boolean): number {
  return white ? ev.whiteWin : 100 - ev.whiteWin;
}

// Whether an engine line from `fen` (UCI moves, the side to move first) has that side
// sacrifice somewhere. Another move that wins only by sacrificing later doesn't make a
// sacrifice now any less brilliant.
export function lineHasSacrifice(fen: string, pv: string[]): boolean {
  const chess = new Chess(fen);
  for (let ply = 0; ply < Math.min(pv.length, ALTERNATIVE_LINE_MOVES * 2); ply++) {
    const uci = pv[ply];
    if (ply % 2 === 0 && materialSacrificed(chess.fen(), uci) >= BRILLIANT_MIN_SACRIFICE) {
      return true;
    }
    try {
      chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    } catch {
      return false;
    }
  }
  return false;
}

// `sacrificed` is materialSacrificed() for the move (0 if unknown). `alternative` evaluates the
// best other move that doesn't sacrifice (see lineHasSacrifice), where needsAlternative() asked
// for it: null when there is none.
export function reviewMove(
  before: PositionEval,
  after: PositionEval,
  playedUci: string,
  moverIsWhite: boolean,
  sacrificed = 0,
  alternative: PositionEval | null = before
): MoveReview {
  const winLoss = Math.max(0, winFor(before, moverIsWhite) - winFor(after, moverIsWhite));
  const playedBest = before.bestMove !== null && before.bestMove === playedUci;
  const brilliant =
    sacrificed >= BRILLIANT_MIN_SACRIFICE &&
    canBeBrilliant(before, after, playedUci, moverIsWhite) &&
    (alternative === null || winFor(alternative, moverIsWhite) < BRILLIANT_MAX_WIN_WITHOUT);
  return {
    classification: brilliant ? 'brilliant' : classifyMove(winLoss, playedBest),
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
