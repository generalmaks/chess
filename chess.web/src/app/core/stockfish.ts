import { Injectable, OnDestroy } from '@angular/core';

// Copied from node_modules/stockfish/bin by the assets entry in angular.json. The .wasm
// file must sit next to it; the lite single-threaded build needs no COOP/COEP headers.
const ENGINE_URL = '/stockfish/stockfish-19-lite-single.js';

export interface EngineLine {
  multipv: number;    // 1 = best line
  depth: number;
  cp?: number;        // centipawns, from White's point of view
  mate?: number;      // moves to mate, from White's point of view (+ = White mates)
  pv: string[];       // principal variation in UCI notation
}

export interface AnalysisOptions {
  depth?: number;
  multiPv?: number;
}

// Thrown (as a rejected evaluate() promise) when a search is replaced or stopped before
// it finishes.
export class EngineCancelledError extends Error {
  constructor() {
    super('Engine search was cancelled');
  }
}

interface Job {
  fen: string;
  depth: number;
  multiPv: number;
  onUpdate: (lines: EngineLine[]) => void;
  onDone?: (lines: EngineLine[]) => void;
  onCancel?: () => void;
  cancelled: boolean;
  lines: EngineLine[];
}

@Injectable({ providedIn: 'root' })
export class Stockfish implements OnDestroy {
  private readonly worker = new Worker(ENGINE_URL);
  private readonly ready: Promise<void>;

  // The engine processes one search at a time. A new request while a search is
  // running sends `stop` and waits for that search's `bestmove` before starting,
  // so stale `info` lines never leak into the new position's results.
  private current: Job | null = null;
  private pending: Job | null = null;
  private multiPvSetting = 0;

  constructor() {
    this.ready = new Promise((resolve) => {
      const onReady = (e: MessageEvent<string>) => {
        if (e.data === 'readyok') {
          this.worker.removeEventListener('message', onReady);
          resolve();
        }
      };
      this.worker.addEventListener('message', onReady);
    });

    this.worker.addEventListener('message', (e: MessageEvent<string>) => this.onLine(e.data));
    this.send('uci');
    this.send('setoption name Hash value 32');
    this.send('isready');
  }

  // Starts analysing `fen`, calling onUpdate with the current best lines (sorted by
  // multipv) every time the engine reports progress. Replaces any running analysis.
  analyse(fen: string, onUpdate: (lines: EngineLine[]) => void, options: AnalysisOptions = {}): void {
    this.enqueue(this.createJob(fen, options, onUpdate));
  }

  // Searches `fen` to the requested depth and resolves with the final lines. Rejects with
  // EngineCancelledError if another analyse()/evaluate()/stop() call supersedes it.
  evaluate(fen: string, options: AnalysisOptions = {}): Promise<EngineLine[]> {
    return new Promise((resolve, reject) => {
      const job = this.createJob(fen, options, () => {});
      job.onDone = resolve;
      job.onCancel = () => reject(new EngineCancelledError());
      this.enqueue(job);
    });
  }

  stop(): void {
    this.cancel(this.pending);
    this.pending = null;
    if (this.current) {
      this.cancel(this.current);
      this.send('stop');
    }
  }

  ngOnDestroy(): void {
    this.send('quit');
    this.worker.terminate();
  }

  private createJob(fen: string, options: AnalysisOptions, onUpdate: (lines: EngineLine[]) => void): Job {
    return {
      fen,
      depth: options.depth ?? 18,
      multiPv: options.multiPv ?? 2,
      onUpdate,
      cancelled: false,
      lines: [],
    };
  }

  private enqueue(job: Job): void {
    if (this.current) {
      this.cancel(this.pending);
      this.cancel(this.current);
      this.pending = job;
      this.send('stop');
    } else {
      void this.start(job);
    }
  }

  private cancel(job: Job | null): void {
    if (job && !job.cancelled) {
      job.cancelled = true;
      job.onUpdate = () => {};
      job.onCancel?.();
    }
  }

  private async start(job: Job): Promise<void> {
    this.current = job;
    await this.ready;
    if (this.current !== job) {
      return;
    }

    if (this.multiPvSetting !== job.multiPv) {
      this.send(`setoption name MultiPV value ${job.multiPv}`);
      this.multiPvSetting = job.multiPv;
    }
    this.send(`position fen ${job.fen}`);
    this.send(`go depth ${job.depth}`);
  }

  private onLine(line: string): void {
    const job = this.current;
    if (!job) {
      return;
    }

    if (line.startsWith('bestmove')) {
      this.current = null;
      if (!job.cancelled) {
        job.onDone?.(job.lines);
      }
      const next = this.pending;
      this.pending = null;
      if (next) {
        void this.start(next);
      }
      return;
    }

    if (this.pending || !line.startsWith('info') || !line.includes(' pv ')) {
      return;
    }

    const parsed = parseInfo(line, job.fen.split(' ')[1] === 'w');
    if (!parsed) {
      return;
    }

    job.lines = [...job.lines.filter((l) => l.multipv !== parsed.multipv), parsed].sort(
      (a, b) => a.multipv - b.multipv
    );
    job.onUpdate(job.lines);
  }

  private send(cmd: string): void {
    this.worker.postMessage(cmd);
  }
}

function parseInfo(line: string, whiteToMove: boolean): EngineLine | null {
  // Bounded scores are interim results from an aspiration window, not real evaluations.
  if (/ (lowerbound|upperbound)/.test(line)) {
    return null;
  }

  const depth = /\bdepth (\d+)/.exec(line);
  const multipv = /\bmultipv (\d+)/.exec(line);
  const cp = /\bscore cp (-?\d+)/.exec(line);
  const mate = /\bscore mate (-?\d+)/.exec(line);
  const pv = / pv (.+)$/.exec(line);
  if (!depth || !pv || (!cp && !mate)) {
    return null;
  }

  // UCI scores are relative to the side to move; normalise to White's perspective.
  const sign = whiteToMove ? 1 : -1;
  return {
    multipv: multipv ? +multipv[1] : 1,
    depth: +depth[1],
    cp: cp ? sign * +cp[1] : undefined,
    mate: mate ? sign * +mate[1] : undefined,
    pv: pv[1].trim().split(/\s+/),
  };
}
