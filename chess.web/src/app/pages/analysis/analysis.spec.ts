import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { ANALYSIS_IMPORT_KEY, AnalysisImport } from '../../core/analysis-import';
import { Stockfish } from '../../core/stockfish';
import { Analysis } from './analysis';

class FakeStockfish {
  last: { fen: string; onUpdate: (lines: any[]) => void; options: any } | null = null;
  analyse(fen: string, onUpdate: (lines: any[]) => void, options: any) {
    this.last = { fen, onUpdate, options };
  }
  stop() {}
  // Review searches: White is always +0.30 and the engine's best move is whatever the
  // test puts in `bestMoves` for that FEN (default: the game's next move is not best).
  bestMoves = new Map<string, string>();
  evaluated: string[] = [];
  async evaluate(fen: string) {
    this.evaluated.push(fen);
    return [{ multipv: 1, depth: 18, cp: 30, pv: [this.bestMoves.get(fen) ?? 'a2a3'] }];
  }
}

// Protected members are exercised directly; the component is the unit under test.
type AnalysisInternals = any;

describe('Analysis', () => {
  let component: AnalysisInternals;
  let fixture: any;
  let engine: FakeStockfish;

  beforeEach(() => {
    const imported: AnalysisImport = {
      moves: ['e2e4', 'e7e5', 'g1f3', 'b8c6'],
      whiteName: 'Alice',
      blackName: 'Bob',
      orientation: 'White',
    };
    history.replaceState({ [ANALYSIS_IMPORT_KEY]: imported }, '');
    localStorage.clear();

    TestBed.configureTestingModule({
      imports: [Analysis],
      providers: [provideRouter([]), { provide: Stockfish, useClass: FakeStockfish }],
    });
    fixture = TestBed.createComponent(Analysis);
    fixture.detectChanges();
    component = fixture.componentInstance;
    engine = TestBed.inject(Stockfish) as unknown as FakeStockfish;
  });

  afterEach(() => history.replaceState(null, ''));

  const mainLine = () => {
    const sans: string[] = [];
    let n = component.tree.root();
    while ((n = n.children.find((c: any) => c.mainLine))) sans.push(n.san);
    return sans;
  };

  it('starts at the beginning of the imported game', () => {
    expect(component.tree.currentPly()).toBe(0);
    expect(mainLine()).toEqual(['e4', 'e5', 'Nf3', 'Nc6']);
  });

  it('adds a variation instead of overwriting the game', () => {
    component.tree.stepForward(); // 1. e4
    component.playEngineMove('c7c5'); // 1... c5 instead of e5

    expect(mainLine()).toEqual(['e4', 'e5', 'Nf3', 'Nc6']);
    expect(component.tree.current().san).toBe('c5');
    expect(component.tree.inVariation()).toBe(true);

    const variation = component.tree.moveRows().find((r: any) => r.kind === 'variation');
    expect(variation.tokens.map((t: any) => t.text)).toEqual(['1… c5']);

    // Going back and forward again follows the game, not the variation.
    component.tree.stepBack();
    component.tree.stepForward();
    expect(component.tree.current().san).toBe('e5');
  });

  it('steps into an existing move rather than duplicating it', () => {
    component.playEngineMove('e2e4');
    expect(component.tree.current().san).toBe('e4');
    expect(component.tree.root().children.length).toBe(1);
  });

  it('treats moves played past the end of the game as a variation', () => {
    component.tree.goToEnd();
    component.playEngineMove('f1b5');

    expect(mainLine()).toEqual(['e4', 'e5', 'Nf3', 'Nc6']);
    expect(component.tree.inVariation()).toBe(true);
    const rows = component.tree.moveRows();
    expect(rows[rows.length - 1].tokens.map((t: any) => t.text)).toEqual(['3. Bb5']);
  });

  it('treats every move on a new board as a variation', () => {
    component.reset();
    component.playEngineMove('e2e4');
    component.playEngineMove('e7e5');

    expect(mainLine()).toEqual([]);
    expect(component.tree.moveRows().map((r: any) => r.kind)).toEqual(['variation']);
    expect(component.tree.moveRows()[0].tokens.map((t: any) => t.text)).toEqual(['1. e4', 'e5']);
  });

  describe('custom position', () => {
    it('opens the editor on the current position', () => {
      component.tree.goToEnd();
      component.startCustomPosition();
      expect(component.editor().fen().split(' ')[0]).toBe(component.tree.fen().split(' ')[0]);
      expect(component.canReview()).toBe(false);
    });

    it('edits the board instead of playing moves', () => {
      component.startCustomPosition();
      component.editorTool.set('wQ');
      component.onSquareClick({ x: 3, y: 3 });

      expect(component.editor().board()[3][3]).toBe('wQ');
      expect(component.tree.currentPly()).toBe(0);
    });

    it('analyses the edited position from scratch', () => {
      component.startCustomPosition();
      component.editor().loadFen('4k3/8/8/8/8/8/8/4K2R w K - 0 1');
      component.analyseCustomPosition();

      expect(component.editor()).toBeNull();
      expect(component.tree.fen()).toBe('4k3/8/8/8/8/8/8/4K2R w K - 0 1');
      expect(mainLine()).toEqual([]);
      expect(component.whiteName()).toBe('White');

      component.playEngineMove('e1g1');
      expect(component.tree.current().san).toBe('O-O');
    });

    it('does not analyse an illegal position', () => {
      component.startCustomPosition();
      component.editor().clear();
      component.analyseCustomPosition();

      expect(component.editor()).not.toBeNull();
      expect(mainLine()).toEqual(['e4', 'e5', 'Nf3', 'Nc6']);
    });

    it('leaves the game untouched when cancelled', () => {
      component.startCustomPosition();
      component.editor().clear();
      component.cancelCustomPosition();

      expect(component.editor()).toBeNull();
      expect(mainLine()).toEqual(['e4', 'e5', 'Nf3', 'Nc6']);
    });
  });

  it('deletes a variation but never the loaded game', () => {
    component.tree.stepForward();
    component.playEngineMove('c7c5');
    component.playEngineMove('g1f3');

    component.tree.deleteVariation();
    expect(component.tree.current().san).toBe('e4');
    expect(component.tree.root().children[0].children.map((n: any) => n.san)).toEqual(['e5']);

    component.tree.stepForward(); // the game's 1... e5
    expect(component.tree.inVariation()).toBe(false);
    component.tree.deleteVariation();
    expect(mainLine()).toEqual(['e4', 'e5', 'Nf3', 'Nc6']);
  });

  describe('settings', () => {
    const reportTwoLines = () =>
      engine.last!.onUpdate([
        { multipv: 1, depth: 12, cp: 30, pv: ['e2e4'] },
        { multipv: 2, depth: 12, cp: 20, pv: ['d2d4'] },
      ]);

    it('shows one or two arrows, or none', () => {
      reportTwoLines();
      expect(component.arrows().length).toBe(2);

      component.settingsStore.update({ arrowCount: 1 });
      expect(component.arrows().length).toBe(1);
      expect(component.arrows()[0].best).toBe(true);

      component.settingsStore.update({ showArrows: false });
      expect(component.arrows().length).toBe(0);
    });

    it('restarts the engine with the chosen depth and remembers it', () => {
      expect(engine.last!.options.depth).toBe(18);

      component.settingsStore.setEngineDepth(19);
      fixture.detectChanges();

      expect(engine.last!.options.depth).toBe(19);
      expect(JSON.parse(localStorage.getItem('analysisSettings')!).engineDepth).toBe(19);
    });

    it('clamps the depth to the allowed range', () => {
      component.settingsStore.setEngineDepth(99);
      expect(component.settingsStore.settings().engineDepth).toBe(20);
      component.settingsStore.setEngineDepth(1);
      expect(component.settingsStore.settings().engineDepth).toBe(8);
    });
  });

  describe('game review', () => {
    const flushReview = async () => {
      for (let i = 0; i < 20; i++) await Promise.resolve();
    };

    it('evaluates every position of the game and scores the moves', async () => {
      // 1. e4 is the engine's choice in the start position.
      engine.bestMoves.set(component.tree.root().fen, 'e2e4');

      component.startReview();
      expect(component.review.status()).toBe('running');
      await flushReview();

      expect(component.review.status()).toBe('done');
      expect(engine.evaluated.length).toBe(5); // start + 4 moves
      const e4 = component.tree.root().children[0];
      expect(component.review.moveReviews().get(e4.id).classification).toBe('best');
      expect(component.review.accuracy().white).not.toBeNull();
      expect(component.review.accuracy().black).not.toBeNull();
      expect(component.review.graph().area).not.toBe('');

      component.tree.goTo(e4);
      expect(component.currentFeedback().info.label).toBe('Best move');

      // The board marks the piece that moved to e4 (file 4, rank 3).
      const fb = component.boardFeedback();
      expect(fb.square).toEqual({ x: 4, y: 3 });
      expect(fb.info.symbol).toBe('★');
      expect(component.pieceGlowClass({ id: 0, x: 4, y: 3, piece: 'wP' })).toBe('piece-glow review-best');
      expect(component.pieceGlowClass({ id: 0, x: 3, y: 1, piece: 'wP' })).toBe('');

      component.tree.goToStart();
      expect(component.boardFeedback()).toBeNull();
    });

    it('flags a move that throws away the advantage', async () => {
      const nf3 = component.tree.root().children[0].children[0].children[0];
      // After 2. Nf3 the position is suddenly -5 for White.
      engine.evaluate = async (fen: string) => [
        { multipv: 1, depth: 18, cp: fen === nf3.fen ? -500 : 30, pv: ['a2a3'] },
      ];

      component.startReview();
      await flushReview();

      expect(component.review.moveReviews().get(nf3.id).classification).toBe('blunder');
      expect(component.review.flagFor(nf3).symbol).toBe('??');
      // (Black's 2... Nc6, letting the eval swing back from -5, is flagged too.)
      expect(component.review.graph().markers.map((m: any) => m.label)).toContain('2. Nf3 ??');

      component.tree.goTo(nf3);
      expect(component.currentFeedback().bestSan).toBe('a3');
    });

    it('is discarded when another game is loaded', async () => {
      component.startReview();
      await flushReview();
      component.reset();
      expect(component.review.status()).toBe('idle');
      expect(component.review.moveReviews().size).toBe(0);
      expect(component.canReview()).toBe(false); // empty board, nothing to review
      expect(component.showReviewPanel()).toBe(false);
    });

    it('takes over the side panel, with a switch back to the move list', async () => {
      expect(component.showReviewPanel()).toBe(false);

      component.startReview();
      expect(component.showReviewPanel()).toBe(true);
      await flushReview();

      component.panelView.set('analysis');
      expect(component.showReviewPanel()).toBe(false);
      component.panelView.set('review');
      expect(component.showReviewPanel()).toBe(true);
    });
  });
});
