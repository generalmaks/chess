import { computed, signal } from '@angular/core';
import { Chess, DEFAULT_POSITION, Square, validateFen } from 'chess.js';

import { Board } from '../../core/algebraic-notation';
import { range } from './chess-utils';
import { Coord } from './move-tree';

export type Side = 'w' | 'b';
export type CastlingRight = 'K' | 'Q' | 'k' | 'q';
// A piece code like 'wQ' to place, or 'erase' to clear squares.
export type EditorTool = string;

export const CASTLING_RIGHTS: readonly CastlingRight[] = ['K', 'Q', 'k', 'q'];

// The king and rook squares each castling right needs, as [file][rank] coords.
const CASTLING_SQUARES: Record<CastlingRight, { king: Coord; rook: Coord; piece: 'w' | 'b' }> = {
  K: { king: { x: 4, y: 0 }, rook: { x: 7, y: 0 }, piece: 'w' },
  Q: { king: { x: 4, y: 0 }, rook: { x: 0, y: 0 }, piece: 'w' },
  k: { king: { x: 4, y: 7 }, rook: { x: 7, y: 7 }, piece: 'b' },
  q: { king: { x: 4, y: 7 }, rook: { x: 0, y: 7 }, piece: 'b' },
};

const emptyBoard = (): Board => range(0, 8).map(() => Array<string | null>(8).fill(null));

// Builds an arbitrary position square by square. Lives only while the analysis page is
// in "custom position" mode; `fen()` is what gets loaded once the position is valid.
export class PositionEditor {
  readonly board = signal<Board>(emptyBoard());
  readonly sideToMove = signal<Side>('w');
  private readonly castlingWanted = signal<Set<CastlingRight>>(new Set());

  constructor(fen: string = DEFAULT_POSITION) {
    this.loadFen(fen);
  }

  // A right can only be kept while its king and rook are still on their home squares.
  readonly castlingAvailable = computed<Record<CastlingRight, boolean>>(() => {
    const board = this.board();
    const at = (c: Coord) => board[c.x][c.y];
    const result = {} as Record<CastlingRight, boolean>;
    for (const right of CASTLING_RIGHTS) {
      const { king, rook, piece } = CASTLING_SQUARES[right];
      result[right] = at(king) === `${piece}K` && at(rook) === `${piece}R`;
    }
    return result;
  });

  readonly castling = computed(() => {
    const available = this.castlingAvailable();
    const wanted = this.castlingWanted();
    return CASTLING_RIGHTS.filter((r) => available[r] && wanted.has(r));
  });

  readonly fen = computed(() => {
    const board = this.board();
    const ranks = range(0, 8)
      .reverse()
      .map((y) => {
        let row = '';
        let empty = 0;
        for (let x = 0; x < 8; x++) {
          const piece = board[x][y];
          if (!piece) {
            empty++;
            continue;
          }
          if (empty) row += empty;
          empty = 0;
          row += piece[0] === 'w' ? piece[1] : piece[1].toLowerCase();
        }
        return empty ? row + empty : row;
      });
    const castling = this.castling().join('') || '-';
    return `${ranks.join('/')} ${this.sideToMove()} ${castling} - 0 1`;
  });

  // Why the position can't be analysed, or null when it can.
  readonly error = computed<string | null>(() => {
    const board = this.board();
    const pieces = board.flat();
    const count = (code: string) => pieces.filter((p) => p === code).length;

    if (count('wK') !== 1 || count('bK') !== 1) {
      return 'Each side needs exactly one king.';
    }
    if (range(0, 8).some((x) => board[x][0]?.[1] === 'P' || board[x][7]?.[1] === 'P')) {
      return 'Pawns cannot stand on the first or last rank.';
    }

    const fen = this.fen();
    const check = validateFen(fen);
    if (!check.ok) {
      return check.error ?? 'This is not a legal position.';
    }

    // The side that just moved can't have left its own king in check.
    const chess = new Chess(fen);
    const waiting: Side = this.sideToMove() === 'w' ? 'b' : 'w';
    const kingSquare = chess.findPiece({ type: 'k', color: waiting })[0] as Square;
    if (chess.isAttacked(kingSquare, this.sideToMove())) {
      return `${waiting === 'w' ? 'White' : 'Black'} is in check but it is ${
        waiting === 'w' ? 'Black' : 'White'
      } to move.`;
    }
    return null;
  });

  // Places the tool's piece on the square; clicking a square that already holds it, or
  // using the eraser, empties the square instead.
  apply(tool: EditorTool, square: Coord): void {
    this.board.update((board) => {
      const next = board.map((file) => [...file]);
      const current = next[square.x][square.y];
      next[square.x][square.y] = tool === 'erase' || current === tool ? null : tool;
      return next;
    });
  }

  setCastling(right: CastlingRight, enabled: boolean): void {
    this.castlingWanted.update((set) => {
      const next = new Set(set);
      if (enabled) next.add(right);
      else next.delete(right);
      return next;
    });
  }

  clear(): void {
    this.board.set(emptyBoard());
  }

  // Loads the piece placement, side to move and castling rights of a FEN. Returns false,
  // changing nothing, if the text isn't a FEN at all.
  loadFen(fen: string): boolean {
    const [placement, side, castling] = fen.trim().split(/\s+/);
    const ranks = placement?.split('/') ?? [];
    if (ranks.length !== 8) {
      return false;
    }

    const board = emptyBoard();
    for (let r = 0; r < 8; r++) {
      let x = 0;
      for (const ch of ranks[r]) {
        if (/[1-8]/.test(ch)) {
          x += +ch;
        } else if (/[pnbrqkPNBRQK]/.test(ch) && x < 8) {
          board[x][7 - r] = `${ch === ch.toUpperCase() ? 'w' : 'b'}${ch.toUpperCase()}`;
          x++;
        } else {
          return false;
        }
      }
      if (x !== 8) {
        return false;
      }
    }

    this.board.set(board);
    this.sideToMove.set(side === 'b' ? 'b' : 'w');
    this.castlingWanted.set(new Set(CASTLING_RIGHTS.filter((r) => castling?.includes(r))));
    return true;
  }
}
