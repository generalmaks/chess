import { Component, HostListener, OnDestroy, OnInit, computed, effect, inject, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatSliderModule } from '@angular/material/slider';
import { Chess, DEFAULT_POSITION, Square as ChessSquare, validateFen } from 'chess.js';

import { ANALYSIS_IMPORT_KEY, AnalysisImport } from '../../core/analysis-import';
import { Board, squareName } from '../../core/algebraic-notation';
import { diffPieceViews, PieceView } from '../../core/piece-diff';
import { EngineLine, Stockfish } from '../../core/stockfish';
import { PieceSprite } from '../game/piece-sprite';

const ENGINE_LINES = 2;
export const MIN_ENGINE_DEPTH = 8;
export const MAX_ENGINE_DEPTH = 30;
const SETTINGS_STORAGE_KEY = 'analysisSettings';

interface AnalysisSettings {
  showArrows: boolean;
  arrowCount: 1 | 2;
  engineDepth: number;
}

const DEFAULT_SETTINGS: AnalysisSettings = { showArrows: true, arrowCount: 2, engineDepth: 18 };
// New lines replace the shown ones only once every line reaches this depth; shallower
// results arrive within milliseconds and bounce around, which reads as flicker.
const MIN_DISPLAY_DEPTH = 10;
const MAX_LINE_MOVES = 12;
const PROMOTION_PIECES = ['q', 'r', 'b', 'n'] as const;

interface Coord {
  x: number;
  y: number;
}

// One position in the move tree. The root is the start position (no move); every other
// node is the position after `san`. Main-line nodes come only from what was loaded (the
// start position, a pasted FEN/PGN or a game handed over from review); every move played
// on the board is a variation, even at the end of the game. A main-line node's main
// continuation is always children[0], since loading creates it before any manual move.
// Within a variation, children[0] continues it and children[1..] are sub-variations.
interface MoveNode {
  id: number;
  mainLine: boolean;
  parent: MoveNode | null;
  children: MoveNode[];
  fen: string;
  ply: number;
  san: string;
  uci: string;
  from: Coord | null;
  to: Coord | null;
}

type MoveToken = { kind: 'move'; node: MoveNode; text: string } | { kind: 'text'; text: string };

// The move list: main-line moves in White/Black pairs, with each set of variations shown
// as its own indented row right after the main-line move it is an alternative to.
type MoveRow =
  | { kind: 'pair'; number: number; white: MoveNode | null; black: MoveNode | null }
  | { kind: 'variation'; tokens: MoveToken[] };

interface Evaluation {
  cp?: number;
  mate?: number;
  // Set for positions where the game is already over, so the engine isn't consulted.
  terminal?: 'white-mated' | 'black-mated' | 'draw';
}

interface EngineArrow {
  points: string; // SVG polygon in board units (each square is 1×1)
  best: boolean;
}

interface DisplayLine {
  label: string;
  favoursWhite: boolean;
  moves: string;
  firstMove: string | null; // UCI, only when the line belongs to the shown position
}

let nextNodeId = 0;

@Component({
  selector: 'app-analysis',
  imports: [
    RouterLink,
    MatButtonModule,
    MatButtonToggleModule,
    MatCardModule,
    MatIconModule,
    MatMenuModule,
    MatSlideToggleModule,
    MatSliderModule,
    PieceSprite,
  ],
  templateUrl: './analysis.html',
  styleUrl: './analysis.scss',
})
export class Analysis implements OnInit, OnDestroy {
  private readonly stockfish = inject(Stockfish);

  // The tree is mutated in place; bumping treeVersion tells computeds that read its shape
  // (the move list, navigation) to recompute.
  private readonly root = signal<MoveNode>(createRoot(DEFAULT_POSITION));
  private readonly treeVersion = signal(0);
  protected readonly current = signal<MoveNode>(this.root());

  protected readonly whiteName = signal('White');
  protected readonly blackName = signal('Black');
  protected readonly flipped = signal(false);

  // Viewer preferences, remembered in localStorage between visits.
  protected readonly settings = signal<AnalysisSettings>(loadSettings());
  protected readonly minEngineDepth = MIN_ENGINE_DEPTH;
  protected readonly maxEngineDepth = MAX_ENGINE_DEPTH;

  protected readonly selected = signal<Coord | null>(null);
  protected readonly pendingPromotion = signal<{ from: Coord; to: Coord } | null>(null);

  protected readonly importText = signal('');
  protected readonly importError = signal<string | null>(null);
  protected readonly copied = signal(false);

  protected readonly fen = computed(() => this.current().fen);
  protected readonly currentPly = computed(() => this.current().ply);
  protected readonly canStepBack = computed(() => this.current().parent !== null);
  protected readonly canStepForward = computed(() => {
    this.treeVersion();
    return this.current().children.length > 0;
  });

  // True when the current position is in a manually played variation, so it can be deleted.
  protected readonly inVariation = computed(() => !this.current().mainLine);

  private readonly chess = computed(() => new Chess(this.fen()));
  private readonly board = computed(() => toBoard(this.chess()));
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
  // `depth` is the depth setting the search was started with, so changing it is treated
  // like a new position (old lines stay until the new search is deep enough).
  private readonly shownAnalysis = signal<{ fen: string; depth: number; lines: EngineLine[] } | null>(null);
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

  protected readonly arrows = computed<EngineArrow[]>(() => {
    const { showArrows, arrowCount } = this.settings();
    if (!showArrows) {
      return [];
    }
    const flip = this.flipped();
    return this.displayLines()
      .slice(0, arrowCount)
      .map((line, i) => ({ uci: line.firstMove, best: i === 0 }))
      .filter((a): a is { uci: string; best: boolean } => !!a.uci)
      .reverse() // draw the best arrow last so it sits on top
      .map(({ uci, best }) => ({
        best,
        points: arrowPolygon(
          squareCenter(parseSquare(uci.slice(0, 2)), flip),
          squareCenter(parseSquare(uci.slice(2, 4)), flip),
          best ? 0.18 : 0.12
        ),
      }));
  });

  protected readonly moveRows = computed<MoveRow[]>(() => {
    this.treeVersion();
    return buildMoveRows(this.root());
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
      const depth = this.settings().engineDepth;
      if (this.gameOverInPosition()) {
        this.stockfish.stop();
        return;
      }

      // Positions with a single legal move never produce a second line.
      const expectedLines = Math.min(ENGINE_LINES, untracked(() => this.chess().moves().length));
      const displayDepth = Math.min(MIN_DISPLAY_DEPTH, depth);
      this.stockfish.analyse(
        fen,
        (lines) => {
          const settled =
            lines.length >= expectedLines && lines.every((l) => l.depth >= displayDepth || l.mate !== undefined);
          const shown = this.shownAnalysis();
          if (settled || (shown?.fen === fen && shown.depth === depth)) {
            this.shownAnalysis.set({ fen, depth, lines });
          }
        },
        { depth, multiPv: ENGINE_LINES }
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
    const { from, to } = this.current();
    return (from?.x === square.x && from?.y === square.y) || (to?.x === square.x && to?.y === square.y);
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

  // Plays a move from the current position. If that move was already played here (in any
  // line) it just steps into it; otherwise it starts a new variation, leaving the existing
  // continuation — e.g. the rest of an imported game — untouched.
  private playMove(from: Coord, to: Coord, promotion?: string): void {
    const parent = this.current();
    const chess = new Chess(parent.fen);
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

    const uci = move.from + move.to + (move.promotion ?? '');
    let node = parent.children.find((c) => c.uci === uci);
    if (!node) {
      node = createChild(parent, move.san, uci, chess.fen(), from, to, false);
      this.treeVersion.update((v) => v + 1);
    }
    this.goTo(node);
  }

  // ---- navigation ----

  protected goTo(node: MoveNode): void {
    this.selected.set(null);
    this.pendingPromotion.set(null);
    this.current.set(node);
  }

  protected stepBack(): void {
    const parent = this.current().parent;
    if (parent) this.goTo(parent);
  }

  protected stepForward(): void {
    const next = this.current().children[0];
    if (next) this.goTo(next);
  }

  protected goToStart(): void {
    this.goTo(this.root());
  }

  // Follows the current line (first child at each step) to its last move.
  protected goToEnd(): void {
    let node = this.current();
    while (node.children[0]) node = node.children[0];
    this.goTo(node);
  }

  protected flip(): void {
    this.flipped.update((f) => !f);
  }

  protected updateSettings(patch: Partial<AnalysisSettings>): void {
    this.settings.update((s) => ({ ...s, ...patch }));
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(this.settings()));
    } catch {
      // Storage unavailable (private mode, blocked): settings just won't persist.
    }
  }

  protected setEngineDepth(value: number): void {
    const depth = Math.round(Math.max(MIN_ENGINE_DEPTH, Math.min(MAX_ENGINE_DEPTH, value)));
    if (depth !== this.settings().engineDepth) {
      this.updateSettings({ engineDepth: depth });
    }
  }

  // ---- editing the tree ----

  // Removes the variation containing the current position, from its first move onwards.
  protected deleteVariation(): void {
    const branch = variationRootOf(this.current());
    if (!branch?.parent) return;
    const parent = branch.parent;
    parent.children.splice(parent.children.indexOf(branch), 1);
    this.treeVersion.update((v) => v + 1);
    this.goTo(parent);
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
        this.goToStart();
        break;
      case 'End':
        this.goToEnd();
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
    this.goToStart();
  }

  // Replaces the whole tree with a single main line of `uciMoves` played from `fen`,
  // showing its final position.
  private loadLine(fen: string, uciMoves: string[]): void {
    const chess = new Chess(fen);
    const root = createRoot(chess.fen());
    let node = root;
    for (const uci of uciMoves) {
      try {
        const m = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
        node = createChild(node, m.san, uci, chess.fen(), parseSquare(m.from), parseSquare(m.to), true);
      } catch {
        break;
      }
    }

    this.root.set(root);
    this.treeVersion.update((v) => v + 1);
    this.goTo(node);
  }
}

// ---- move tree helpers ----

function createRoot(fen: string): MoveNode {
  return {
    id: nextNodeId++,
    mainLine: true,
    parent: null,
    children: [],
    fen,
    ply: 0,
    san: '',
    uci: '',
    from: null,
    to: null,
  };
}

function createChild(
  parent: MoveNode,
  san: string,
  uci: string,
  fen: string,
  from: Coord,
  to: Coord,
  mainLine: boolean
): MoveNode {
  const node: MoveNode = {
    id: nextNodeId++,
    mainLine,
    parent,
    children: [],
    fen,
    ply: parent.ply + 1,
    san,
    uci,
    from,
    to,
  };
  parent.children.push(node);
  return node;
}

// The first move of the innermost variation containing `node`: the nearest
// ancestor-or-self that either leaves the main line or is a sub-variation (not its
// parent's first child). Null on the main line.
function variationRootOf(node: MoveNode): MoveNode | null {
  for (let n: MoveNode | null = node; n?.parent && !n.mainLine; n = n.parent) {
    if (n.parent.mainLine || n.parent.children[0] !== n) return n;
  }
  return null;
}

// The move that led to `node` was made by whoever was to move in its parent's position.
function moverIsWhite(node: MoveNode): boolean {
  return node.parent!.fen.split(' ')[1] === 'w';
}

function moveNumberOf(node: MoveNode): number {
  return +node.parent!.fen.split(' ')[5];
}

function moveText(node: MoveNode, forceNumber: boolean): string {
  if (moverIsWhite(node)) return `${moveNumberOf(node)}. ${node.san}`;
  return forceNumber ? `${moveNumberOf(node)}… ${node.san}` : node.san;
}

// PGN-style tokens for the line starting at `start` (following first children), with
// nested alternatives in parentheses right after the move they replace.
function lineTokens(start: MoveNode): MoveToken[] {
  const tokens: MoveToken[] = [];
  let showNumber = true;
  for (let n: MoveNode | undefined = start; n; n = n.children[0]) {
    tokens.push({ kind: 'move', node: n, text: moveText(n, showNumber) });
    showNumber = false;

    const alternatives = n !== start ? n.parent!.children.slice(1) : [];
    for (const alt of alternatives) {
      tokens.push({ kind: 'text', text: '(' }, ...lineTokens(alt), { kind: 'text', text: ')' });
      showNumber = true;
    }
  }
  return tokens;
}

function buildMoveRows(root: MoveNode): MoveRow[] {
  const rows: MoveRow[] = [];
  let parent = root;
  while (true) {
    const main = parent.children.find((c) => c.mainLine);
    if (main) {
      const last = rows[rows.length - 1];
      if (moverIsWhite(main)) {
        rows.push({ kind: 'pair', number: moveNumberOf(main), white: main, black: null });
      } else if (last?.kind === 'pair' && last.black === null && last.white !== null) {
        last.black = main;
      } else {
        rows.push({ kind: 'pair', number: moveNumberOf(main), white: null, black: main });
      }
    }

    // Manual moves from this position: alternatives to `main`, or — past the end of the
    // loaded line — continuations of it.
    for (const alt of parent.children.filter((c) => !c.mainLine)) {
      rows.push({ kind: 'variation', tokens: lineTokens(alt) });
    }

    if (!main) break;
    parent = main;
  }
  return rows;
}

// ---- settings ----

function loadSettings(): AnalysisSettings {
  try {
    const stored = JSON.parse(localStorage.getItem(SETTINGS_STORAGE_KEY) ?? 'null') as Partial<AnalysisSettings> | null;
    if (!stored) return DEFAULT_SETTINGS;
    return {
      showArrows: typeof stored.showArrows === 'boolean' ? stored.showArrows : DEFAULT_SETTINGS.showArrows,
      arrowCount: stored.arrowCount === 1 || stored.arrowCount === 2 ? stored.arrowCount : DEFAULT_SETTINGS.arrowCount,
      engineDepth:
        typeof stored.engineDepth === 'number' &&
        stored.engineDepth >= MIN_ENGINE_DEPTH &&
        stored.engineDepth <= MAX_ENGINE_DEPTH
          ? Math.round(stored.engineDepth)
          : DEFAULT_SETTINGS.engineDepth,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

// ---- arrows ----

// Centre of a square in on-screen board units, matching pieceTransform()'s flip logic.
function squareCenter(square: Coord, flip: boolean): { x: number; y: number } {
  const col = flip ? 7 - square.x : square.x;
  const row = flip ? square.y : 7 - square.y;
  return { x: col + 0.5, y: row + 0.5 };
}

// An arrow from `from` to `to` as a single polygon: a shaft of width `shaft` and a
// triangular head whose tip lands on the target square's centre.
function arrowPolygon(from: { x: number; y: number }, to: { x: number; y: number }, shaft: number): string {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy);
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;

  const headLength = Math.min(0.45, len * 0.6);
  const headWidth = shaft * 2.6;
  const baseX = to.x - ux * headLength;
  const baseY = to.y - uy * headLength;

  const pts: [number, number][] = [
    [from.x + (nx * shaft) / 2, from.y + (ny * shaft) / 2],
    [baseX + (nx * shaft) / 2, baseY + (ny * shaft) / 2],
    [baseX + (nx * headWidth) / 2, baseY + (ny * headWidth) / 2],
    [to.x, to.y],
    [baseX - (nx * headWidth) / 2, baseY - (ny * headWidth) / 2],
    [baseX - (nx * shaft) / 2, baseY - (ny * shaft) / 2],
    [from.x - (nx * shaft) / 2, from.y - (ny * shaft) / 2],
  ];
  return pts.map(([x, y]) => `${x.toFixed(3)},${y.toFixed(3)}`).join(' ');
}

// ---- misc helpers ----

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
