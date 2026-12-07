import {
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { Router } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

import { Auth } from '../../core/auth';
import { Game } from '../../core/game';
import { GameHistoryEntry } from '../../core/models/game.models';
import { SPEED_SYMBOLS } from '../../core/time-controls';
import { RatingPoint, eloTicks, ratingPoints, timeTicks } from './rating-points';

// The history endpoint caps pages at 50; fetch that many at a time.
const PAGE_SIZE = 50;
const DAY = 86_400_000;

type RangeKey = '1M' | '3M' | '1Y' | 'All';
const RANGES: { key: RangeKey; label: string; days: number | null }[] = [
  { key: '1M', label: '1 month', days: 30 },
  { key: '3M', label: '3 months', days: 90 },
  { key: '1Y', label: '1 year', days: 365 },
  { key: 'All', label: 'All time', days: null },
];

const CHART_HEIGHT = 320;
const MARGIN = { top: 16, right: 16, bottom: 28, left: 44 };

// Your Elo over time, built from your rated games.
@Component({
  selector: 'app-rating',
  imports: [DatePipe, MatButtonModule, MatButtonToggleModule, MatCardModule, MatIconModule, MatProgressSpinnerModule],
  templateUrl: './rating.html',
  styleUrl: './rating.scss',
})
export class Rating implements OnInit, OnDestroy {
  protected readonly auth = inject(Auth);
  private readonly game = inject(Game);
  private readonly router = inject(Router);

  protected readonly ranges = RANGES;
  protected readonly speedSymbols = SPEED_SYMBOLS;
  protected readonly height = CHART_HEIGHT;
  protected readonly margin = MARGIN;

  protected readonly loading = signal(true);
  protected readonly error = signal(false);
  private readonly allPoints = signal<RatingPoint[]>([]);
  protected readonly range = signal<RangeKey>('All');
  protected readonly showTable = signal(false);
  protected readonly hoverIndex = signal<number | null>(null);

  private readonly chartHost = viewChild<ElementRef<HTMLElement>>('chartHost');
  protected readonly width = signal(640);
  private resizeObserver: ResizeObserver | null = null;

  constructor() {
    afterNextRender(() => this.observeWidth());
  }

  // Points inside the picked range, plus the last game before it so the line starts at the
  // rating you entered the range with instead of floating in from nowhere.
  protected readonly points = computed(() => {
    const all = this.allPoints();
    const days = RANGES.find((r) => r.key === this.range())!.days;
    if (days === null || all.length === 0) return all;
    const from = Date.now() - days * DAY;
    const firstInside = all.findIndex((p) => p.time >= from);
    if (firstInside === -1) return [];
    return all.slice(Math.max(0, firstInside - 1));
  });

  protected readonly summary = computed(() => {
    const points = this.points();
    if (points.length === 0) return null;
    const elos = points.map((p) => p.elo);
    const first = points[0];
    const startElo = first.elo - first.change;
    const current = points[points.length - 1].elo;
    return {
      current,
      peak: Math.max(...elos),
      lowest: Math.min(...elos),
      change: current - startElo,
      games: points.length,
    };
  });

  private readonly scales = computed(() => {
    const points = this.points();
    if (points.length === 0) return null;
    const elos = points.map((p) => p.elo);
    const y = eloTicks(Math.min(...elos), Math.max(...elos));
    const t0 = points[0].time;
    const t1 = points[points.length - 1].time;
    // A single game (or several at one instant) still needs some width to draw across.
    const tFrom = t1 > t0 ? t0 : t0 - DAY;
    const tTo = t1 > t0 ? t1 : t0 + DAY;

    const plotW = Math.max(this.width() - MARGIN.left - MARGIN.right, 50);
    const plotH = CHART_HEIGHT - MARGIN.top - MARGIN.bottom;
    const x = (t: number) => MARGIN.left + ((t - tFrom) / (tTo - tFrom)) * plotW;
    const yScale = (v: number) => MARGIN.top + (1 - (v - y.min) / (y.max - y.min)) * plotH;
    return { x, y: yScale, yTicks: y.ticks, tFrom, tTo, plotW, plotH };
  });

  protected readonly chart = computed(() => {
    const s = this.scales();
    if (!s) return null;
    const pts = this.points().map((p) => ({ px: s.x(p.time), py: s.y(p.elo) }));
    const line = pts.map((p, i) => `${i ? 'L' : 'M'}${p.px.toFixed(1)},${p.py.toFixed(1)}`).join('');
    const baseline = MARGIN.top + s.plotH;
    const area = `${line}L${pts[pts.length - 1].px.toFixed(1)},${baseline}L${pts[0].px.toFixed(1)},${baseline}Z`;
    return {
      line,
      area,
      pts,
      baseline,
      plotRight: MARGIN.left + s.plotW,
      yTicks: s.yTicks.map((v) => ({ value: v, py: s.y(v) })),
      xTicks: timeTicks(s.tFrom, s.tTo, this.width() < 480 ? 3 : 5).map((t) => ({ ...t, px: s.x(t.value) })),
    };
  });

  protected readonly hovered = computed(() => {
    const i = this.hoverIndex();
    const chart = this.chart();
    if (i === null || !chart || i >= chart.pts.length) return null;
    const point = this.points()[i];
    const { px, py } = chart.pts[i];
    // Keep the tooltip inside the chart: flip it to the left of the crosshair near the right edge.
    const flip = px > this.width() * 0.6;
    return { point, px, py, flip };
  });

  ngOnInit(): void {
    this.load();
  }

  ngOnDestroy(): void {
    this.resizeObserver?.disconnect();
  }

  protected setRange(key: RangeKey): void {
    this.range.set(key);
    this.hoverIndex.set(null);
  }

  // Snap the crosshair to the game nearest the pointer's x.
  protected onPointerMove(event: PointerEvent): void {
    const chart = this.chart();
    if (!chart) return;
    const svg = event.currentTarget as SVGSVGElement;
    const x = event.clientX - svg.getBoundingClientRect().left;
    let best = 0;
    for (let i = 1; i < chart.pts.length; i++) {
      if (Math.abs(chart.pts[i].px - x) < Math.abs(chart.pts[best].px - x)) best = i;
    }
    this.hoverIndex.set(best);
  }

  protected onKeydown(event: KeyboardEvent): void {
    const count = this.points().length;
    if (count === 0) return;
    const current = this.hoverIndex() ?? count - 1;
    const next =
      event.key === 'ArrowLeft' ? Math.max(0, current - 1)
      : event.key === 'ArrowRight' ? Math.min(count - 1, current + 1)
      : event.key === 'Home' ? 0
      : event.key === 'End' ? count - 1
      : null;
    if (next !== null) {
      event.preventDefault();
      this.hoverIndex.set(next);
    } else if (event.key === 'Enter' && this.hoverIndex() !== null) {
      this.openGame(this.points()[this.hoverIndex()!]);
    }
  }

  protected openHovered(): void {
    const hovered = this.hovered();
    if (hovered) this.openGame(hovered.point);
  }

  protected openGame(point: RatingPoint): void {
    this.router.navigate(['/game', point.gameId]);
  }

  // Newest first for the table.
  protected readonly tableRows = computed(() => [...this.points()].reverse());

  protected signed(n: number): string {
    return n > 0 ? `+${n}` : String(n);
  }

  private async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(false);
    try {
      const first = await this.game.getHistory(1, PAGE_SIZE, { sort: 'Oldest' });
      const rest = await Promise.all(
        Array.from({ length: Math.max(0, first.totalPages - 1) }, (_, i) =>
          this.game.getHistory(i + 2, PAGE_SIZE, { sort: 'Oldest' }),
        ),
      );
      const entries: GameHistoryEntry[] = [first, ...rest].flatMap((page) => page.items);
      this.allPoints.set(ratingPoints(entries));
    } catch {
      this.error.set(true);
    } finally {
      this.loading.set(false);
    }
  }

  private observeWidth(): void {
    const host = this.chartHost()?.nativeElement;
    if (!host || typeof ResizeObserver === 'undefined') return;
    this.resizeObserver = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0) this.width.set(Math.floor(entry.contentRect.width));
    });
    this.resizeObserver.observe(host);
  }
}
