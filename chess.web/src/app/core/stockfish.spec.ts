import { TestBed } from '@angular/core/testing';
import { EngineCancelledError, EngineLine, Stockfish } from './stockfish';

// jsdom has no Worker; this fake records commands and lets tests emit engine output.
class FakeWorker extends EventTarget {
  static last: FakeWorker;
  readonly sent: string[] = [];
  constructor() {
    super();
    FakeWorker.last = this;
  }
  postMessage(cmd: string) {
    this.sent.push(cmd);
  }
  terminate() {}
  emit(line: string) {
    this.dispatchEvent(new MessageEvent('message', { data: line }));
  }
}

const flush = () => new Promise((r) => setTimeout(r));

describe('Stockfish', () => {
  let service: Stockfish;
  let worker: FakeWorker;

  beforeEach(async () => {
    (globalThis as any).Worker = FakeWorker;
    TestBed.configureTestingModule({});
    service = TestBed.inject(Stockfish);
    worker = FakeWorker.last;
    worker.emit('readyok');
    await flush();
  });

  it('reports multipv lines from White\'s perspective', async () => {
    let lines: EngineLine[] = [];
    // Black to move.
    service.analyse('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', (l) => (lines = l));
    await flush();

    expect(worker.sent).toContain('setoption name MultiPV value 2');
    worker.emit('info depth 10 seldepth 12 multipv 2 score cp 40 nodes 1 pv d7d5 e4d5');
    worker.emit('info depth 10 seldepth 12 multipv 1 score cp -20 nodes 1 pv e7e5 g1f3');

    expect(lines.map((l) => l.multipv)).toEqual([1, 2]);
    expect(lines[0].cp).toBe(20);
    expect(lines[1].cp).toBe(-40);
    expect(lines[0].pv).toEqual(['e7e5', 'g1f3']);
  });

  it('ignores output from a search that was superseded', async () => {
    const first: EngineLine[][] = [];
    let second: EngineLine[] = [];
    service.analyse('8/8/8/8/8/8/8/K6k w - - 0 1', (l) => first.push(l));
    await flush();
    service.analyse('8/8/8/8/8/8/8/K6k b - - 0 1', (l) => (second = l));

    expect(worker.sent.at(-1)).toBe('stop');
    worker.emit('info depth 5 multipv 1 score cp 0 pv a1a2');
    worker.emit('bestmove a1a2');
    await flush();
    worker.emit('info depth 5 multipv 1 score mate 3 pv h1h2');

    expect(first.length).toBe(0);
    expect(second[0].mate).toBe(-3);
  });

  it('resolves evaluate() with the final lines when the search ends', async () => {
    const result = service.evaluate('8/8/8/8/8/8/8/K6k w - - 0 1', { depth: 5, multiPv: 1 });
    await flush();
    expect(worker.sent).toContain('go depth 5');

    worker.emit('info depth 5 multipv 1 score cp 12 pv a1a2');
    worker.emit('bestmove a1a2');

    const lines = await result;
    expect(lines[0].cp).toBe(12);
    expect(lines[0].pv).toEqual(['a1a2']);
  });

  it('rejects evaluate() when it is superseded or stopped', async () => {
    const first = service.evaluate('8/8/8/8/8/8/8/K6k w - - 0 1');
    await flush();
    service.stop();
    await expect(first).rejects.toBeInstanceOf(EngineCancelledError);

    worker.emit('bestmove a1a2');
    await flush();

    const second = service.evaluate('8/8/8/8/8/8/8/K6k w - - 0 1');
    await flush();
    service.analyse('8/8/8/8/8/8/8/K6k b - - 0 1', () => {});
    await expect(second).rejects.toBeInstanceOf(EngineCancelledError);
  });
});
