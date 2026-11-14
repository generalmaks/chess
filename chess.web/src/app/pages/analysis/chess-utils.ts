import { Chess } from 'chess.js';

import { Board } from '../../core/algebraic-notation';
import { Coord } from './move-tree';

const MAX_LINE_MOVES = 12;

export interface Evaluation {
  cp?: number;
  mate?: number;
  // Set for positions where the game is already over, so the engine isn't consulted.
  terminal?: 'white-mated' | 'black-mated' | 'draw';
}

export function parseSquare(square: string): Coord {
  return { x: square.charCodeAt(0) - 97, y: +square[1] - 1 };
}

// chess.js boards are [rank 8..1][file a..h]; the app's Board is [file][rank] with
// piece codes like 'wQ'.
export function toBoard(chess: Chess): Board {
  const board: Board = range(0, 8).map(() => Array<string | null>(8).fill(null));
  chess.board().forEach((row, r) => {
    row.forEach((piece, file) => {
      if (piece) {
        board[file][7 - r] = `${piece.color}${piece.type.toUpperCase()}`;
      }
    });
  });
  return board;
}

export function pvToSan(fen: string, pv: string[]): string {
  const chess = new Chess(fen);
  const [, turn, , , , fullmove] = fen.split(' ');
  let moveNumber = +fullmove;
  let whiteToMove = turn === 'w';
  const parts: string[] = [];

  for (const uci of pv.slice(0, MAX_LINE_MOVES)) {
    let san: string;
    try {
      san = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san;
    } catch {
      break;
    }

    if (whiteToMove) {
      parts.push(`${moveNumber}. ${san}`);
    } else {
      parts.push(parts.length === 0 ? `${moveNumber}… ${san}` : san);
      moveNumber++;
    }
    whiteToMove = !whiteToMove;
  }

  return parts.join(' ');
}

export function formatEval(e: Evaluation): string {
  if (e.terminal === 'draw') return '½-½';
  if (e.terminal === 'white-mated') return '0-1';
  if (e.terminal === 'black-mated') return '1-0';
  if (e.mate !== undefined) return e.mate === 0 ? '#' : `${e.mate > 0 ? '' : '-'}M${Math.abs(e.mate)}`;
  const pawns = (e.cp ?? 0) / 100;
  return `${pawns > 0 ? '+' : ''}${pawns.toFixed(2)}`;
}

export function range(start: number, end: number): number[] {
  return Array.from({ length: end - start }, (_, i) => start + i);
}
