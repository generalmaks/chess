import { Component, HostListener, OnInit, computed, effect, inject, signal, untracked } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatSliderModule } from '@angular/material/slider';
import { Chess, DEFAULT_POSITION, Square as ChessSquare, validateFen } from 'chess.js';

import { ANALYSIS_IMPORT_KEY, AnalysisImport } from '../../core/analysis-import';
import { squareName } from '../../core/algebraic-notation';
import { diffPieceViews, PieceView } from '../../core/piece-diff';
import { PieceSprite } from '../game/piece-sprite';
import { AnalysisSettingsStore } from './analysis-settings.store';
import { arrowPolygon, squareCenter } from './board-arrows';
import { parseSquare, range, toBoard } from './chess-utils';
import { GameReviewService, MoveFeedback } from './game-review.service';
import { LiveAnalysis } from './live-analysis';
import { Coord } from './move-tree';
import { MoveTreeStore } from './move-tree.store';
import { CASTLING_RIGHTS, CastlingRight, EditorTool, PositionEditor } from './position-editor';

const PROMOTION_PIECES = ['q', 'r', 'b', 'n'] as const;
const EDITOR_PIECE_TYPES = ['K', 'Q', 'R', 'B', 'N', 'P'] as const;
const CASTLING_LABELS: Record<CastlingRight, string> = { K: 'O-O', Q: 'O-O-O', k: 'O-O', q: 'O-O-O' };

interface EngineArrow {
  points: string; // SVG polygon in board units (each square is 1×1)
  best: boolean;
}

@Component({
  selector: 'app-analysis',
  imports: [
    NgTemplateOutlet,
    MatButtonModule,
    MatButtonToggleModule,
    MatCardModule,
    MatCheckboxModule,
    MatIconModule,
    MatMenuModule,
    MatProgressBarModule,
    MatSlideToggleModule,
    MatSliderModule,
    PieceSprite,
  ],
  templateUrl: './analysis.html',
  styleUrl: './analysis.scss',
  providers: [MoveTreeStore, GameReviewService, LiveAnalysis],
})
export class Analysis implements OnInit {
  protected readonly tree = inject(MoveTreeStore);
  protected readonly review = inject(GameReviewService);
  protected readonly engine = inject(LiveAnalysis);
  protected readonly settingsStore = inject(AnalysisSettingsStore);
  protected readonly settings = this.settingsStore.settings;

  protected readonly whiteName = signal('White');
  protected readonly blackName = signal('Black');
  protected readonly flipped = signal(false);

  protected readonly selected = signal<Coord | null>(null);
  protected readonly pendingPromotion = signal<{ from: Coord; to: Coord } | null>(null);

  protected readonly importText = signal('');
  protected readonly importError = signal<string | null>(null);
  protected readonly copied = signal(false);

  // ---- custom position editor ----

  // Set while the user is building a custom position; the board then shows and edits it.
  protected readonly editor = signal<PositionEditor | null>(null);
  protected readonly startingFen = DEFAULT_POSITION;
  protected readonly editorTool = signal<EditorTool>('wP');
  protected readonly editorFenText = signal('');
  protected readonly editorFenError = signal<string | null>(null);
  protected readonly editorPalette = (['w', 'b'] as const).map((color) =>
    EDITOR_PIECE_TYPES.map((type) => `${color}${type}`)
  );
  protected readonly castlingOptions = CASTLING_RIGHTS.map((right) => ({
    right,
    label: CASTLING_LABELS[right],
    side: right === right.toUpperCase() ? 'White' : 'Black',
  }));

  private readonly board = computed(() => this.editor()?.board() ?? toBoard(this.tree.chess()));
  protected readonly sideToMove = computed(() => this.tree.chess().turn());

  protected readonly legalTargets = computed<Coord[]>(() => {
    const sel = this.selected();
    if (!sel || this.editor()) {
      return [];
    }
    return this.tree
      .chess()
      .moves({ square: squareName(sel.x, sel.y) as ChessSquare, verbose: true })
      .map((m) => parseSquare(m.to));
  });

  protected readonly arrows = computed<EngineArrow[]>(() => {
    const { showArrows, arrowCount } = this.settings();
    if (!showArrows || this.editor()) {
      return [];
    }
    const flip = this.flipped();
    return this.engine
      .displayLines()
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

  // ---- game review ----

  // Which view the side panel shows once a review exists: its stats, or the move list.
  protected readonly panelView = signal<'review' | 'analysis'>('analysis');
  protected readonly showReviewPanel = computed(() => this.review.hasResult() && this.panelView() === 'review');

  protected readonly canReview = computed(
    () => !this.editor() && this.tree.mainLineNodes().length > 1 && !this.review.isRunning()
  );
  protected readonly currentFeedback = computed<MoveFeedback | null>(() =>
    this.review.feedbackFor(this.tree.current())
  );
  // Where the reviewed move landed, so the board can mark that piece with its classification.
  protected readonly boardFeedback = computed(() => {
    const feedback = this.currentFeedback();
    const to = this.tree.current().to;
    if (!feedback || !to || this.editor()) {
      return null;
    }
    const flip = this.flipped();
    return {
      square: to,
      info: feedback.info,
      left: (flip ? 7 - to.x : to.x) * 12.5,
      top: (flip ? to.y : 7 - to.y) * 12.5,
    };
  });

  protected readonly graphCursor = computed(() => this.review.graphPositionOf(this.tree.current()));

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

    // A selection or open promotion picker belongs to the position it was made in.
    effect(() => {
      this.tree.current();
      untracked(() => {
        this.selected.set(null);
        this.pendingPromotion.set(null);
      });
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
    if (this.editor()) {
      return false;
    }
    const { from, to } = this.tree.current();
    return (from?.x === square.x && from?.y === square.y) || (to?.x === square.x && to?.y === square.y);
  }

  protected pieceTransform(pv: PieceView): string {
    const flip = this.flipped();
    const col = flip ? 7 - pv.x : pv.x;
    const row = flip ? pv.y : 7 - pv.y;
    return `translate(${col * 100}%, ${row * 100}%)`;
  }

  protected pieceGlowClass(pv: PieceView): string {
    const fb = this.boardFeedback();
    return fb && fb.square.x === pv.x && fb.square.y === pv.y ? `piece-glow ${fb.info.colorClass}` : '';
  }

  protected onSquareClick(square: Coord): void {
    const editor = this.editor();
    if (editor) {
      editor.apply(this.editorTool(), square);
      return;
    }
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
        this.tree.play(sel, square);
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
      this.tree.play(pending.from, pending.to, type);
    }
  }

  protected playEngineMove(uci: string | null): void {
    if (uci) {
      this.tree.play(parseSquare(uci.slice(0, 2)), parseSquare(uci.slice(2, 4)), uci[4]);
    }
  }

  protected flip(): void {
    this.flipped.update((f) => !f);
  }

  @HostListener('document:keydown', ['$event'])
  protected onKeydown(event: KeyboardEvent): void {
    if (this.editor() || event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) {
      return;
    }
    switch (event.key) {
      case 'ArrowLeft':
        this.tree.stepBack();
        break;
      case 'ArrowRight':
        this.tree.stepForward();
        break;
      case 'Home':
        this.tree.goToStart();
        break;
      case 'End':
        this.tree.goToEnd();
        break;
      default:
        return;
    }
    event.preventDefault();
  }

  // ---- game review ----

  protected startReview(): void {
    if (this.canReview()) {
      this.panelView.set('review');
      void this.review.start(this.tree.mainLineNodes(), this.settings().engineDepth);
    }
  }

  protected onGraphClick(event: MouseEvent): void {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const node = this.review.nodeAtGraphPosition((event.clientX - rect.left) / rect.width);
    if (node) this.tree.goTo(node);
  }

  // ---- loading positions ----

  protected reset(): void {
    this.editor.set(null);
    this.loadLine(DEFAULT_POSITION, []);
    this.whiteName.set('White');
    this.blackName.set('Black');
  }

  // Opens the editor on the position currently on the board.
  protected startCustomPosition(): void {
    this.editor.set(new PositionEditor(this.tree.fen()));
    this.editorFenError.set(null);
    this.editorFenText.set('');
    this.selected.set(null);
    this.pendingPromotion.set(null);
  }

  protected cancelCustomPosition(): void {
    this.editor.set(null);
  }

  protected analyseCustomPosition(): void {
    const editor = this.editor();
    if (!editor || editor.error()) {
      return;
    }
    this.editor.set(null);
    this.loadLine(editor.fen(), []);
    this.whiteName.set('White');
    this.blackName.set('Black');
  }

  protected loadEditorFen(): void {
    const text = this.editorFenText().trim();
    if (!text) {
      return;
    }
    if (this.editor()?.loadFen(text)) {
      this.editorFenText.set('');
      this.editorFenError.set(null);
    } else {
      this.editorFenError.set('That is not a valid FEN.');
    }
  }

  protected setEditorCastling(right: CastlingRight, enabled: boolean): void {
    this.editor()?.setCastling(right, enabled);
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
    await navigator.clipboard.writeText(this.tree.fen());
    this.copied.set(true);
    setTimeout(() => this.copied.set(false), 1500);
  }

  private loadImportedGame(imported: AnalysisImport): void {
    this.loadLine(DEFAULT_POSITION, imported.moves);
    this.whiteName.set(imported.whiteName ?? 'White');
    this.blackName.set(imported.blackName ?? 'Black');
    this.flipped.set(imported.orientation === 'Black');
    this.tree.goToStart();
  }

  private loadLine(fen: string, uciMoves: string[]): void {
    this.review.reset();
    this.tree.load(fen, uciMoves);
  }
}
