import { Injectable, OnDestroy, computed, effect, inject, signal, untracked } from '@angular/core';

import { EngineLine, Stockfish } from '../../core/stockfish';
import { AnalysisSettingsStore } from './analysis-settings.store';
import { Evaluation, formatEval, pvToSan } from './chess-utils';
import { GameReviewService } from './game-review.service';
import { MoveTreeStore } from './move-tree.store';

const ENGINE_LINES = 2;
// New lines replace the shown ones only once every line reaches this depth; shallower
// results arrive within milliseconds and bounce around, which reads as flicker.
const MIN_DISPLAY_DEPTH = 10;

export interface DisplayLine {
  label: string;
  favoursWhite: boolean;
  moves: string;
  firstMove: string | null; // UCI, only when the line belongs to the shown position
}

// Stockfish analysis of the position on the board: engine lines and the evaluation bar.
// Provided per analysis page, alongside MoveTreeStore and GameReviewService.
@Injectable()
export class LiveAnalysis implements OnDestroy {
  private readonly stockfish = inject(Stockfish);
  private readonly tree = inject(MoveTreeStore);
  private readonly settings = inject(AnalysisSettingsStore).settings;
  private readonly review = inject(GameReviewService);

  readonly gameOverInPosition = computed(() => this.tree.terminal() !== undefined);

  // The last analysis worth showing, tagged with the FEN it belongs to. It's kept on screen
  // while the engine works on a new position, so the lines and eval bar don't blank out.
  // `depth` is the depth setting the search was started with, so changing it is treated
  // like a new position (old lines stay until the new search is deep enough).
  private readonly shownAnalysis = signal<{ fen: string; depth: number; lines: EngineLine[] } | null>(null);
  private readonly engineLines = computed(() => this.shownAnalysis()?.lines ?? []);

  readonly evaluation = computed<Evaluation | null>(() => {
    const terminal = this.tree.terminal();
    if (terminal) {
      return { terminal };
    }
    const best = this.engineLines()[0];
    return best ? { cp: best.cp, mate: best.mate } : null;
  });

  readonly evalLabel = computed(() => {
    const e = this.evaluation();
    return e ? formatEval(e) : '…';
  });

  // Share of the bar filled by White, 0–100. Uses the same logistic curve as common
  // analysis UIs so a pawn or two moves the bar visibly but it never pins at ±5.
  readonly whiteBarPercent = computed(() => {
    const e = this.evaluation();
    if (!e) return 50;
    if (e.terminal === 'black-mated') return 100;
    if (e.terminal === 'white-mated') return 0;
    if (e.terminal === 'draw') return 50;
    if (e.mate !== undefined) return e.mate > 0 ? 100 : e.mate < 0 ? 0 : 50;
    const cp = e.cp ?? 0;
    return 50 + 50 * (2 / (1 + Math.exp(-0.004 * cp)) - 1);
  });

  readonly whiteAhead = computed(() => this.whiteBarPercent() >= 50);
  readonly engineDepth = computed(() => this.engineLines()[0]?.depth ?? 0);

  readonly displayLines = computed<DisplayLine[]>(() => {
    const shown = this.shownAnalysis();
    if (!shown || this.gameOverInPosition()) {
      return [];
    }
    const current = shown.fen === this.tree.fen();
    return shown.lines.map((line) => ({
      label: formatEval(line),
      favoursWhite: line.mate !== undefined ? line.mate > 0 : (line.cp ?? 0) >= 0,
      moves: pvToSan(shown.fen, line.pv),
      firstMove: current ? (line.pv[0] ?? null) : null,
    }));
  });

  constructor() {
    // Re-runs the engine whenever the viewed position changes. The service cancels the
    // previous search, so scrubbing quickly through moves stays responsive.
    effect(() => {
      const fen = this.tree.fen();

      const depth = this.settings().engineDepth;
      // A running game review has the (single) engine to itself; live analysis resumes
      // when it finishes, because this effect re-runs on the status change.
      if (this.review.isRunning()) {
        return;
      }
      if (this.gameOverInPosition()) {
        this.stockfish.stop();
        return;
      }

      // Positions with a single legal move never produce a second line.
      const expectedLines = Math.min(ENGINE_LINES, untracked(() => this.tree.chess().moves().length));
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

  ngOnDestroy(): void {
    this.stockfish.stop();
  }
}
