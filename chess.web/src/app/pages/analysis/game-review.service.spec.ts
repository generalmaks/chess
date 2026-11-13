import { TestBed } from '@angular/core/testing';
import { Chess } from 'chess.js';

import { EngineCancelledError, Stockfish } from '../../core/stockfish';
import { GameReviewService } from './game-review.service';
import { MoveNode, createChild, createRoot } from './move-tree';

class FakeStockfish {
  stop = vi.fn();
  evaluate = vi.fn(async (_fen: string, _options?: unknown) => [{ multipv: 1, depth: 12, cp: 30, pv: ['a2a3'] }]);
}

function line(uciMoves: string[]): MoveNode[] {
  const chess = new Chess();
  const nodes = [createRoot(chess.fen())];
  for (const uci of uciMoves) {
    const m = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4) });
    const sq = (s: string) => ({ x: s.charCodeAt(0) - 97, y: +s[1] - 1 });
    nodes.push(createChild(nodes[nodes.length - 1], m.san, uci, chess.fen(), sq(m.from), sq(m.to), true));
  }
  return nodes;
}

const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

describe('GameReviewService', () => {
  let service: GameReviewService;
  let engine: FakeStockfish;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [GameReviewService, { provide: Stockfish, useClass: FakeStockfish }],
    });
    service = TestBed.inject(GameReviewService);
    engine = TestBed.inject(Stockfish) as unknown as FakeStockfish;
  });

  it('evaluates every position at the given depth', async () => {
    const nodes = line(['e2e4', 'e7e5']);
    void service.start(nodes, 14);
    expect(service.isRunning()).toBe(true);
    await flush();

    expect(service.status()).toBe('done');
    expect(service.progress()).toEqual({ done: 3, total: 3 });
    expect(engine.evaluate).toHaveBeenCalledTimes(3);
    expect(engine.evaluate.mock.calls[0][1]).toEqual({ depth: 14, multiPv: 1 });
    expect(service.moveReviews().size).toBe(2);
  });

  it('does nothing for a line without moves', async () => {
    await service.start(line([]), 14);
    expect(service.status()).toBe('idle');
    expect(engine.evaluate).not.toHaveBeenCalled();
  });

  it('maps nodes to graph positions and back', async () => {
    const nodes = line(['e2e4', 'e7e5', 'g1f3', 'b8c6']);
    void service.start(nodes, 14);
    await flush();

    expect(service.graphPositionOf(nodes[0])).toBe(0);
    expect(service.graphPositionOf(nodes[2])).toBe(50);
    expect(service.graphPositionOf(createRoot(nodes[0].fen))).toBeNull();
    expect(service.nodeAtGraphPosition(1)).toBe(nodes[4]);
    expect(service.nodeAtGraphPosition(0.3)).toBe(nodes[1]);
  });

  it('gives feedback with the better move when one was missed', async () => {
    const nodes = line(['e2e4', 'a7a6']);
    engine.evaluate.mockImplementation(async (fen: string) => [
      { multipv: 1, depth: 12, cp: fen === nodes[2].fen ? 400 : 30, pv: ['e7e5'] },
    ]);
    void service.start(nodes, 14);
    await flush();

    const feedback = service.feedbackFor(nodes[2])!;
    expect(feedback.info.label).toBe('Blunder');
    expect(feedback.bestSan).toBe('e5');
    expect(feedback.san).toBe('1… a6');
    expect(service.feedbackFor(nodes[0])).toBeNull();
  });

  it('stops the engine and clears results when cancelled mid-run', async () => {
    let rejectSearch!: (e: unknown) => void;
    engine.evaluate.mockImplementation(() => new Promise((_, reject) => (rejectSearch = reject)));

    void service.start(line(['e2e4']), 14);
    await flush();
    service.cancel();
    rejectSearch(new EngineCancelledError());
    await flush();

    expect(engine.stop).toHaveBeenCalled();
    expect(service.status()).toBe('idle');
    expect(service.hasResult()).toBe(false);
  });
});
