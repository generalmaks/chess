import { Injectable, computed, signal } from '@angular/core';
import { Chess, DEFAULT_POSITION, Square as ChessSquare } from 'chess.js';

import { squareName } from '../../core/algebraic-notation';
import { Evaluation, parseSquare } from './chess-utils';
import { Coord, MoveNode, MoveRow, buildMoveRows, createChild, createRoot, variationRootOf } from './move-tree';

// The analysis board's move tree and the position being viewed. Provided per analysis page.
@Injectable()
export class MoveTreeStore {
  // The tree is mutated in place; bumping treeVersion tells computeds that read its shape
  // (the move list, navigation) to recompute.
  private readonly rootSignal = signal<MoveNode>(createRoot(DEFAULT_POSITION));
  private readonly treeVersion = signal(0);
  private readonly currentSignal = signal<MoveNode>(this.rootSignal());

  readonly root = this.rootSignal.asReadonly();
  readonly current = this.currentSignal.asReadonly();

  readonly fen = computed(() => this.current().fen);
  readonly currentPly = computed(() => this.current().ply);
  readonly canStepBack = computed(() => this.current().parent !== null);
  readonly canStepForward = computed(() => {
    this.treeVersion();
    return this.current().children.length > 0;
  });

  // True when the current position is in a manually played variation, so it can be deleted.
  readonly inVariation = computed(() => !this.current().mainLine);

  readonly chess = computed(() => new Chess(this.fen()));

  readonly terminal = computed<Evaluation['terminal']>(() => {
    const chess = this.chess();
    if (chess.isCheckmate()) return chess.turn() === 'w' ? 'white-mated' : 'black-mated';
    if (chess.isDraw() || chess.isStalemate()) return 'draw';
    return undefined;
  });

  readonly mainLineNodes = computed<MoveNode[]>(() => {
    this.treeVersion();
    const nodes = [this.root()];
    let node: MoveNode | undefined = this.root();
    while ((node = node.children.find((c) => c.mainLine))) nodes.push(node);
    return nodes;
  });

  readonly moveRows = computed<MoveRow[]>(() => {
    this.treeVersion();
    return buildMoveRows(this.root());
  });

  // Plays a move from the current position. If that move was already played here (in any
  // line) it just steps into it; otherwise it starts a new variation, leaving the existing
  // continuation — e.g. the rest of an imported game — untouched.
  play(from: Coord, to: Coord, promotion?: string): void {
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

  goTo(node: MoveNode): void {
    this.currentSignal.set(node);
  }

  stepBack(): void {
    const parent = this.current().parent;
    if (parent) this.goTo(parent);
  }

  stepForward(): void {
    const next = this.current().children[0];
    if (next) this.goTo(next);
  }

  goToStart(): void {
    this.goTo(this.root());
  }

  // Follows the current line (first child at each step) to its last move.
  goToEnd(): void {
    let node = this.current();
    while (node.children[0]) node = node.children[0];
    this.goTo(node);
  }

  // Removes the variation containing the current position, from its first move onwards.
  deleteVariation(): void {
    const branch = variationRootOf(this.current());
    if (!branch?.parent) return;
    const parent = branch.parent;
    parent.children.splice(parent.children.indexOf(branch), 1);
    this.treeVersion.update((v) => v + 1);
    this.goTo(parent);
  }

  // Replaces the whole tree with a single main line of `uciMoves` played from `fen`,
  // showing its final position.
  load(fen: string, uciMoves: string[]): void {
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

    this.rootSignal.set(root);
    this.treeVersion.update((v) => v + 1);
    this.goTo(node);
  }
}
