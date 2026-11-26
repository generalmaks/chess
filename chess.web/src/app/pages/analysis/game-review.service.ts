import { Injectable, OnDestroy, computed, inject, signal } from '@angular/core';
import { Chess } from 'chess.js';

import {
  MOVE_CLASS_INFO,
  MOVE_CLASS_ORDER,
  MoveClass,
  MoveClassInfo,
  MoveReview,
  PositionEval,
  canBeBrilliant,
  evalFromScore,
  gameAccuracy,
  lineHasSacrifice,
  materialSacrificed,
  needsAlternative,
  reviewMove,
  terminalEval,
} from '../../core/game-review';
import { Stockfish } from '../../core/stockfish';
import { MoveNode, moveText, moverIsWhite } from './move-tree';

// Classifications worth flagging in the move list and on the graph.
const FLAGGED_CLASSES: MoveClass[] = ['brilliant', 'excellent', 'good', 'inaccuracy', 'mistake', 'blunder'];

// How many of the engine's next best moves to consider when checking that a sacrifice was the
// only way to win.
const ALTERNATIVE_LINES = 3;

export type ReviewStatus = 'idle' | 'running' | 'done';

export interface ReviewGraph {
  width: number; // in plies; the SVG viewBox is width × 100
  area: string; // polygon points for White's share
  markers: { left: number; top: number; colorClass: string; label: string }[];
}

export interface MoveFeedback {
  san: string;
  info: MoveClassInfo;
  accuracy: number;
  bestSan: string | null; // null when the played move was the best one
  evalLabel: string;
}

// Runs a game review over a line of positions and derives the results from it. Provided
// per analysis page, so leaving the page abandons a running review.
@Injectable()
export class GameReviewService implements OnDestroy {
  private readonly stockfish = inject(Stockfish);

  // Evaluations of main-line positions, keyed by node id, filled in as the review runs.
  // Only the main line (the loaded game) is reviewed; manual variations aren't.
  private readonly statusSignal = signal<ReviewStatus>('idle');
  private readonly progressSignal = signal({ done: 0, total: 0 });
  private readonly depthSignal = signal(0);
  private readonly nodes = signal<MoveNode[]>([]);
  private readonly positionEvals = signal<ReadonlyMap<number, PositionEval>>(new Map());
  // Bumped to abandon a running review (cancel, new game loaded, page left).
  private run = 0;
  // What telling brilliant moves apart takes, by node id. Both are set before the node's entry
  // in positionEvals, which is what moveReviews reacts to. Only the few moves
  // needsAlternative() picks out have an alternative.
  private readonly sacrifices = new Map<number, number>();
  private readonly alternatives = new Map<number, PositionEval | null>();

  readonly status = this.statusSignal.asReadonly();
  readonly progress = this.progressSignal.asReadonly();
  readonly depth = this.depthSignal.asReadonly();
  readonly isRunning = computed(() => this.status() === 'running');
  readonly hasResult = computed(() => this.status() !== 'idle');

  readonly moveReviews = computed<ReadonlyMap<number, MoveReview>>(() => {
    const evals = this.positionEvals();
    const reviews = new Map<number, MoveReview>();
    for (const node of this.nodes().slice(1)) {
      const before = evals.get(node.parent!.id);
      const after = evals.get(node.id);
      if (before && after) {
        reviews.set(
          node.id,
          reviewMove(
            before,
            after,
            node.uci,
            moverIsWhite(node),
            this.sacrifices.get(node.id),
            this.alternatives.get(node.id)
          )
        );
      }
    }
    return reviews;
  });

  readonly accuracy = computed(() => {
    const white: number[] = [];
    const black: number[] = [];
    for (const review of this.moveReviews().values()) {
      (review.moverIsWhite ? white : black).push(review.accuracy);
    }
    return { white: gameAccuracy(white), black: gameAccuracy(black) };
  });

  readonly classCounts = computed(() => {
    const counts = new Map<MoveClass, { white: number; black: number }>(
      MOVE_CLASS_ORDER.map((c) => [c, { white: 0, black: 0 }])
    );
    for (const review of this.moveReviews().values()) {
      counts.get(review.classification)![review.moverIsWhite ? 'white' : 'black']++;
    }
    return MOVE_CLASS_ORDER.map((c) => ({ classification: c, info: MOVE_CLASS_INFO[c], ...counts.get(c)! }));
  });

  // Win-percentage graph over the main line: White's share filled from the bottom.
  readonly graph = computed<ReviewGraph>(() => {
    const nodes = this.nodes();
    const evals = this.positionEvals();
    const reviews = this.moveReviews();
    const width = Math.max(1, nodes.length - 1);

    const points: string[] = [];
    let lastPly = 0;
    const markers: ReviewGraph['markers'] = [];
    nodes.forEach((node, ply) => {
      const ev = evals.get(node.id);
      if (!ev) return;
      points.push(`${ply},${(100 - ev.whiteWin).toFixed(2)}`);
      lastPly = ply;
      const review = reviews.get(node.id);
      if (review && FLAGGED_CLASSES.includes(review.classification)) {
        const info = MOVE_CLASS_INFO[review.classification];
        markers.push({
          left: (ply / width) * 100,
          top: 100 - ev.whiteWin,
          colorClass: info.colorClass,
          label: `${moveText(node, true)} ${info.symbol}`,
        });
      }
    });
    const area = points.length ? `0,100 ${points.join(' ')} ${lastPly},100` : '';

    return { width, area, markers };
  });

  // Evaluates every position in `nodes` in order at `depth`. Results appear progressively
  // (graph, accuracy, move flags) as positions are analysed.
  async start(nodes: MoveNode[], depth: number): Promise<void> {
    if (nodes.length < 2 || this.isRunning()) {
      return;
    }

    const run = ++this.run;
    this.nodes.set(nodes);
    this.positionEvals.set(new Map());
    this.sacrifices.clear();
    this.alternatives.clear();
    this.progressSignal.set({ done: 0, total: nodes.length });
    this.depthSignal.set(depth);
    this.statusSignal.set('running');
    this.stockfish.stop();

    try {
      for (const node of nodes) {
        const ev = await this.evaluateNode(node, depth);
        if (run !== this.run) return;
        const before = node.parent && this.positionEvals().get(node.parent.id);
        if (before && canBeBrilliant(before, ev, node.uci, moverIsWhite(node))) {
          const sacrificed = materialSacrificed(node.parent!.fen, node.uci);
          this.sacrifices.set(node.id, sacrificed);
          if (needsAlternative(before, moverIsWhite(node), sacrificed)) {
            const alternative = await this.evaluateAlternative(node, depth);
            if (run !== this.run) return;
            this.alternatives.set(node.id, alternative);
          }
        }
        this.positionEvals.update((evals) => new Map(evals).set(node.id, ev));
        this.progressSignal.update((p) => ({ ...p, done: p.done + 1 }));
      }
      this.statusSignal.set('done');
    } catch {
      // Cancelled — by cancel(), reset(), or leaving the page, all of which already reset
      // the review state.
      if (run === this.run) {
        this.clear();
      }
    }
  }

  cancel(): void {
    this.reset();
  }

  // Discards the review (and stops the engine if it's still running).
  reset(): void {
    const wasRunning = this.isRunning();
    this.clear();
    if (wasRunning) {
      this.stockfish.stop();
    }
  }

  flagFor(node: MoveNode): MoveClassInfo | null {
    const review = this.moveReviews().get(node.id);
    return review && FLAGGED_CLASSES.includes(review.classification) ? MOVE_CLASS_INFO[review.classification] : null;
  }

  feedbackFor(node: MoveNode): MoveFeedback | null {
    const review = this.moveReviews().get(node.id);
    const before = node.parent ? this.positionEvals().get(node.parent.id) : undefined;
    const after = this.positionEvals().get(node.id);
    if (!review || !before || !after) {
      return null;
    }
    const bestSan =
      before.bestMove === node.uci || !before.bestMove ? null : uciToSan(node.parent!.fen, before.bestMove);
    return {
      san: moveText(node, true),
      info: MOVE_CLASS_INFO[review.classification],
      accuracy: review.accuracy,
      bestSan,
      evalLabel: after.label,
    };
  }

  // Position of `node` on the graph, % from the left, or null if it isn't part of the review.
  graphPositionOf(node: MoveNode): number | null {
    const index = this.nodes().indexOf(node);
    return index >= 0 ? (index / this.graph().width) * 100 : null;
  }

  // The reviewed node at a horizontal position on the graph (0 = start, 1 = end).
  nodeAtGraphPosition(ratio: number): MoveNode | null {
    const nodes = this.nodes();
    return nodes[Math.round(Math.max(0, Math.min(1, ratio)) * (nodes.length - 1))] ?? null;
  }

  ngOnDestroy(): void {
    this.run++;
  }

  private async evaluateNode(node: MoveNode, depth: number): Promise<PositionEval> {
    const chess = new Chess(node.fen);
    if (chess.isCheckmate()) return terminalEval(chess.turn() === 'w' ? 'white-mated' : 'black-mated');
    if (chess.isDraw() || chess.isStalemate()) return terminalEval('draw');

    const [best] = await this.stockfish.evaluate(node.fen, { depth, multiPv: 1 });
    return best ? evalFromScore(best, best.pv[0] ?? null) : evalFromScore({ cp: 0 }, null);
  }

  // Evaluates the best move other than the one played to reach `node` that doesn't sacrifice
  // anything itself, or null if the engine's next best lines all do.
  private async evaluateAlternative(node: MoveNode, depth: number): Promise<PositionEval | null> {
    const fen = node.parent!.fen;
    const lines = await this.stockfish.evaluate(fen, { depth, multiPv: ALTERNATIVE_LINES + 1 });
    const other = lines.find((line) => line.pv[0] !== node.uci && !lineHasSacrifice(fen, line.pv));
    return other ? evalFromScore(other, other.pv[0] ?? null) : null;
  }

  private clear(): void {
    this.run++;
    this.sacrifices.clear();
    this.alternatives.clear();
    this.statusSignal.set('idle');
    this.nodes.set([]);
    this.positionEvals.set(new Map());
    this.progressSignal.set({ done: 0, total: 0 });
  }
}

function uciToSan(fen: string, uci: string): string | null {
  try {
    return new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san;
  } catch {
    return null;
  }
}
