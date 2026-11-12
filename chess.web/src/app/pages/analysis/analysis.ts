import { Component, HostListener, OnDestroy, OnInit, computed, effect, inject, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { Chess, DEFAULT_POSITION, Square as ChessSquare, validateFen } from 'chess.js';

import { ANALYSIS_IMPORT_KEY, AnalysisImport } from '../../core/analysis-import';
import { Board, squareName } from '../../core/algebraic-notation';
import { diffPieceViews, PieceView } from '../../core/piece-diff';
import { EngineLine, Stockfish } from '../../core/stockfish';
import { PieceSprite } from '../game/piece-sprite';

const ENGINE_DEPTH = 18;
const ENGINE_LINES = 2;
// New lines replace the shown ones only once every line reaches this depth; shallower
// results arrive within milliseconds and bounce around, which reads as flicker.
const MIN_DISPLAY_DEPTH = 10;
const MAX_LINE_MOVES = 12;
const PROMOTION_PIECES = ['q', 'r', 'b', 'n'] as const;

interface Coord {
  x: number;
  y: number;
}

interface PlayedMove {
  san: string;
  uci: string;
  fen: string; // position after the move
  from: Coord;
  to: Coord;
}

interface MoveCell {
  san: string;
  ply: number;
}

interface MovePair {
  number: number;
  white: MoveCell | null; // null when the line starts with Black to move
  black: MoveCell | null;
}

interface Evaluation {
  cp?: number;
  mate?: number;
  // Set for positions where the game is already over, so the engine isn't consulted.
  terminal?: 'white-mated' | 'black-mated' | 'draw';
}

interface DisplayLine {
  label: string;
  favoursWhite: boolean;
  moves: string;
  firstMove: string | null; // UCI, only when the line belongs to the shown position
}

@Component({
  selector: 'app-analysis',
  imports: [RouterLink, MatButtonModule, MatCardModule, PieceSprite],
  templateUrl: './analysis.html',
  styleUrl: './analysis.scss',
})
export class Analysis implements OnInit, OnDestroy {
  private readonly stockfish = inject(Stockfish);

  // The board's state is just a start position plus a single line of moves. Playing a
  // different move from an earlier ply replaces everything after it (no variation tree).
  protected readonly startFen = signal(DEFAULT_POSITION);
  protected readonly moves = signal<PlayedMove[]>([]);
  protected readonly currentPly = signal(0);

  protected readonly whiteName = signal('White');
  protected readonly blackName = signal('Black');
  protected readonly flipped = signal(false);

  protected readonly selected = signal<Coord | null>(null);
  protected readonly pendingPromotion = signal<{ from: Coord; to: Coord } | null>(null);

  protected readonly importText = signal('');
  protected readonly importError = signal<string | null>(null);
  protected readonly copied = signal(false);

  protected readonly lastPly = computed(() => this.moves().length);
  protected readonly canStepBack = computed(() => this.currentPly() > 0);
  protected readonly canStepForward = computed(() => this.currentPly() < this.lastPly());

  protected readonly fen = computed(() => {
    const ply = this.currentPly();
    return ply === 0 ? this.startFen() : this.moves()[ply - 1].fen;
  });

  private readonly chess = computed(() => new Chess(this.fen()));
  private readonly board = computed(() => toBoard(this.chess()));
  protected readonly lastMove = computed(() => this.moves()[this.currentPly() - 1] ?? null);
  protected readonly sideToMove = computed(() => this.chess().turn());

  protected readonly legalTargets = computed<Coord[]>(() => {
    const sel = this.selected();
    if (!sel) {
      return [];
    }
    return this.chess()
      .moves({ square: squareName(sel.x, sel.y) as ChessSquare, verbose: true })
      .map((m) => parseSquare(m.to));
  });

  // Depends only on the position (not on engine output), so the engine effect can read it.
  private readonly terminal = computed<Evaluation['terminal']>(() => {
    const chess = this.chess();
    if (chess.isCheckmate()) return chess.turn() === 'w' ? 'white-mated' : 'black-mated';
    if (chess.isDraw() || chess.isStalemate()) return 'draw';
    return undefined;
  });
  protected readonly gameOverInPosition = computed(() => this.terminal() !== undefined);

  // The last analysis worth showing, tagged with the FEN it belongs to. It's kept on screen
  // while the engine works on a new position, so the lines and eval bar don't blank out.
  private readonly shownAnalysis = signal<{ fen: string; lines: EngineLine[] } | null>(null);
  private readonly engineLines = computed(() => this.shownAnalysis()?.lines ?? []);

  protected readonly evaluation = computed<Evaluation | null>(() => {
    const terminal = this.terminal();
    if (terminal) {
      return { terminal };
    }
    const best = this.engineLines()[0];
    return best ? { cp: best.cp, mate: best.mate } : null;
  });

  protected readonly evalLabel = computed(() => {
    const e = this.evaluation();
    return e ? formatEval(e) : '…';
  });

  // Share of the bar filled by White, 0–100. Uses the same logistic curve as common
  // analysis UIs so a pawn or two moves the bar visibly but it never pins at ±5.
  protected readonly whiteBarPercent = computed(() => {
    const e = this.evaluation();
    if (!e) return 50;
    if (e.terminal === 'black-mated') return 100;
    if (e.terminal === 'white-mated') return 0;
    if (e.terminal === 'draw') return 50;
    if (e.mate !== undefined) return e.mate > 0 ? 100 : e.mate < 0 ? 0 : 50;
    const cp = e.cp ?? 0;
    return 50 + 50 * (2 / (1 + Math.exp(-0.004 * cp)) - 1);
  });

  protected readonly whiteAhead = computed(() => this.whiteBarPercent() >= 50);
  protected readonly engineDepth = computed(() => this.engineLines()[0]?.depth ?? 0);

  protected readonly displayLines = computed<DisplayLine[]>(() => {
    const shown = this.shownAnalysis();
    if (!shown || this.gameOverInPosition()) {
      return [];
    }
    const current = shown.fen === this.fen();
    return shown.lines.map((line) => ({
      label: formatEval(line),
      favoursWhite: line.mate !== undefined ? line.mate > 0 : (line.cp ?? 0) >= 0,
      moves: pvToSan(shown.fen, line.pv),
      firstMove: current ? (line.pv[0] ?? null) : null,
    }));
  });

  protected readonly movePairs = computed<MovePair[]>(() => {
    const moves = this.moves();
    const [, turn, , , , fullmove] = this.startFen().split(' ');
    const pairs: MovePair[] = [];
    let number = +fullmove;
    let i = 0;

    if (turn === 'b' && moves.length > 0) {
      pairs.push({ number, white: null, black: { san: moves[0].san, ply: 1 } });
      number++;
      i = 1;
    }
    for (; i < moves.length; i += 2) {
      pairs.push({
        number: number++,
        white: { san: moves[i].san, ply: i + 1 },
        black: moves[i + 1] ? { san: moves[i + 1].san, ply: i + 2 } : null,
      });
    }
    return pairs;
  });

  protected readonly topName = computed(() => (this.flipped() ? this.whiteName() : this.blackName()));
  protected readonly bottomName = computed(() => (this.flipped() ? this.blackName() : this.whiteName()));

  protected readonly rows = computed<Coord[][]>(() => {
    const flip = this.flipped();
    const ranks = flip ? range(0, 8) : range(0, 8).reverse();
    const files = flip ? range(0, 8).reverse() : range(0, 8);
    return ranks.map((y) => files.map((x) => ({ x, y })));
  });

  protected readonly rankLabels = computed(() => {
    const ranks = this.flipped() ? range(0, 8) : range(0, 8).reverse();
    return ranks.map((y) => y + 1);
  });

  protected readonly fileLabels = computed(() => {
    const files = this.flipped() ? range(0, 8).reverse() : range(0, 8);
    return files.map((x) => String.fromCharCode(65 + x));
  });

  protected readonly promotionChoices = computed(() =>
    PROMOTION_PIECES.map((p) => ({ type: p, piece: `${this.sideToMove()}${p.toUpperCase()}` }))
  );

  private previousPieceViews: PieceView[] = [];
  private readonly pieceViewsSignal = signal<PieceView[]>([]);
  protected readonly pieceViews = this.pieceViewsSignal.asReadonly();

  constructor() {
    effect(() => {
      const next = diffPieceViews(this.previousPieceViews, this.board());
      this.previousPieceViews = next;
      this.pieceViewsSignal.set(next);
    });

    // Re-runs the engine whenever the viewed position changes. The service cancels the
    // previous search, so scrubbing quickly through moves stays responsive.
    effect(() => {
      const fen = this.fen();
      if (this.gameOverInPosition()) {
        this.stockfish.stop();
        return;
      }

      // Positions with a single legal move never produce a second line.
      const expectedLines = Math.min(ENGINE_LINES, untracked(() => this.chess().moves().length));
      this.stockfish.analyse(
        fen,
        (lines) => {
          const settled =
            lines.length >= expectedLines && lines.every((l) => l.depth >= MIN_DISPLAY_DEPTH || l.mate !== undefined);
          if (settled || this.shownAnalysis()?.fen === fen) {
            this.shownAnalysis.set({ fen, lines });
          }
        },
        { depth: ENGINE_DEPTH, multiPv: ENGINE_LINES }
      );
    });
  }

  ngOnInit(): void {
    const imported = (history.state as Record<string, unknown> | null)?.[ANALYSIS_IMPORT_KEY] as
      | AnalysisImport
      | undefined;
    if (imported) {
      this.loadImportedGame(imported);
    }
  }

  ngOnDestroy(): void {
    this.stockfish.stop();
  }

  // ---- board interaction ----

  protected isLight(square: Coord): boolean {
    // Same colouring convention as the live game page.
    return (square.x + square.y) % 2 === 0;
  }

  protected isSelected(square: Coord): boolean {
    const sel = this.selected();
    return !!sel && sel.x === square.x && sel.y === square.y;
  }

  protected isLegalTarget(square: Coord): boolean {
    return this.legalTargets().some((t) => t.x === square.x && t.y === square.y);
  }

  protected hasPiece(square: Coord): boolean {
    return this.board()[square.x][square.y] !== null;
  }

  protected isLastMoveSquare(square: Coord): boolean {
    const m = this.lastMove();
    return !!m && ((m.from.x === square.x && m.from.y === square.y) || (m.to.x === square.x && m.to.y === square.y));
  }

  protected pieceTransform(pv: PieceView): string {
    const flip = this.flipped();
    const col = flip ? 7 - pv.x : pv.x;
    const row = flip ? pv.y : 7 - pv.y;
    return `translate(${col * 100}%, ${row * 100}%)`;
  }

  protected onSquareClick(square: Coord): void {
    if (this.pendingPromotion()) {
      return;
    }

    const sel = this.selected();
    if (sel && this.isLegalTarget(square)) {
      const piece = this.board()[sel.x][sel.y];
      const promotes = piece?.[1] === 'P' && (square.y === 7 || square.y === 0);
      if (promotes) {
        this.pendingPromotion.set({ from: sel, to: square });
      } else {
        this.playMove(sel, square);
      }
      this.selected.set(null);
      return;
    }

    const piece = this.board()[square.x][square.y];
    if (piece && piece[0] === this.sideToMove() && !this.isSelected(square)) {
      this.selected.set(square);
    } else {
      this.selected.set(null);
    }
  }

  protected choosePromotion(type: string | null): void {
    const pending = this.pendingPromotion();
    this.pendingPromotion.set(null);
    if (pending && type) {
      this.playMove(pending.from, pending.to, type);
    }
  }

  protected playEngineMove(uci: string | null): void {
    if (uci) {
      this.playMove(parseSquare(uci.slice(0, 2)), parseSquare(uci.slice(2, 4)), uci[4]);
    }
  }

  private playMove(from: Coord, to: Coord, promotion?: string): void {
    const chess = new Chess(this.fen());
    let move;
    try {
      move = chess.move({
        from: squareName(from.x, from.y) as ChessSquare,
        to: squareName(to.x, to.y) as ChessSquare,
        promotion,
      });
    } catch {
      return;
    }

    const ply = this.currentPly();
    const uci = move.from + move.to + (move.promotion ?? '');
    // Replaying the move that already follows just steps forward and keeps the rest of the line.
    if (this.moves()[ply]?.uci !== uci) {
      const played: PlayedMove = { san: move.san, uci, fen: chess.fen(), from, to };
      this.moves.update((moves) => [...moves.slice(0, ply), played]);
    }
    this.currentPly.set(ply + 1);
  }

  // ---- navigation ----

  protected viewMove(ply: number): void {
    this.selected.set(null);
    this.pendingPromotion.set(null);
    this.currentPly.set(Math.max(0, Math.min(ply, this.lastPly())));
  }

  protected stepBack(): void {
    this.viewMove(this.currentPly() - 1);
  }

  protected stepForward(): void {
    this.viewMove(this.currentPly() + 1);
  }

  protected flip(): void {
    this.flipped.update((f) => !f);
  }

  @HostListener('document:keydown', ['$event'])
  protected onKeydown(event: KeyboardEvent): void {
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) {
      return;
    }
    switch (event.key) {
      case 'ArrowLeft':
        this.stepBack();
        break;
      case 'ArrowRight':
        this.stepForward();
        break;
      case 'Home':
        this.viewMove(0);
        break;
      case 'End':
        this.viewMove(this.lastPly());
        break;
      default:
        return;
    }
    event.preventDefault();
  }

  // ---- loading positions ----

  protected reset(): void {
    this.loadLine(DEFAULT_POSITION, []);
    this.whiteName.set('White');
    this.blackName.set('Black');
  }

  // Accepts either a FEN or a PGN.
  protected importPosition(): void {
    const text = this.importText().trim();
    if (!text) {
      return;
    }

    if (validateFen(text).ok) {
      this.loadLine(text, []);
    } else {
      const chess = new Chess();
      try {
        chess.loadPgn(text);
      } catch {
        this.importError.set('That is not a valid FEN or PGN.');
        return;
      }
      const history = chess.history({ verbose: true });
      const start = history[0]?.before ?? chess.fen();
      this.loadLine(start, history.map((m) => m.lan));
      const headers = chess.getHeaders();
      this.whiteName.set(headers['White'] && headers['White'] !== '?' ? headers['White'] : 'White');
      this.blackName.set(headers['Black'] && headers['Black'] !== '?' ? headers['Black'] : 'Black');
    }

    this.importText.set('');
    this.importError.set(null);
  }

  protected async copyFen(): Promise<void> {
    await navigator.clipboard.writeText(this.fen());
    this.copied.set(true);
    setTimeout(() => this.copied.set(false), 1500);
  }

  private loadImportedGame(imported: AnalysisImport): void {
    this.loadLine(DEFAULT_POSITION, imported.moves);
    this.whiteName.set(imported.whiteName ?? 'White');
    this.blackName.set(imported.blackName ?? 'Black');
    this.flipped.set(imported.orientation === 'Black');
    this.currentPly.set(0);
  }

  // Replaces the board's line with `uciMoves` played from `fen`, showing the final position.
  private loadLine(fen: string, uciMoves: string[]): void {
    const chess = new Chess(fen);
    const played: PlayedMove[] = [];
    for (const uci of uciMoves) {
      try {
        const m = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
        played.push({
          san: m.san,
          uci,
          fen: chess.fen(),
          from: parseSquare(m.from),
          to: parseSquare(m.to),
        });
      } catch {
        break;
      }
    }

    this.selected.set(null);
    this.pendingPromotion.set(null);
    this.startFen.set(new Chess(fen).fen());
    this.moves.set(played);
    this.currentPly.set(played.length);
  }
}

function parseSquare(square: string): Coord {
  return { x: square.charCodeAt(0) - 97, y: +square[1] - 1 };
}

// chess.js boards are [rank 8..1][file a..h]; the app's Board is [file][rank] with
// piece codes like 'wQ'.
function toBoard(chess: Chess): Board {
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

function pvToSan(fen: string, pv: string[]): string {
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

function formatEval(e: Evaluation): string {
  if (e.terminal === 'draw') return '½-½';
  if (e.terminal === 'white-mated') return '0-1';
  if (e.terminal === 'black-mated') return '1-0';
  if (e.mate !== undefined) return e.mate === 0 ? '#' : `${e.mate > 0 ? '' : '-'}M${Math.abs(e.mate)}`;
  const pawns = (e.cp ?? 0) / 100;
  return `${pawns > 0 ? '+' : ''}${pawns.toFixed(2)}`;
}

function range(start: number, end: number): number[] {
  return Array.from({ length: end - start }, (_, i) => start + i);
}
