import { Component, OnDestroy, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Params, Router } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';

import { Game } from '../../core/game';
import {
  GameHistoryEntry,
  GameHistoryFilter,
  GameHistorySort,
  GameSpeed,
} from '../../core/models/game.models';

const HISTORY_PAGE_SIZE = 10;
// Typing in the rating and opponent fields waits this long before querying.
const TEXT_FILTER_DEBOUNCE_MS = 350;

interface Option<T> {
  label: string;
  value: T | undefined;
}

const SPEED_OPTIONS: Option<GameSpeed>[] = [
  { label: 'All', value: undefined },
  { label: 'Bullet', value: 'Bullet' },
  { label: 'Blitz', value: 'Blitz' },
  { label: 'Rapid', value: 'Rapid' },
  { label: 'Classical', value: 'Classical' },
  { label: 'Untimed', value: 'Untimed' },
];

const COLOR_OPTIONS: Option<NonNullable<GameHistoryFilter['color']>>[] = [
  { label: 'Any', value: undefined },
  { label: 'White', value: 'White' },
  { label: 'Black', value: 'Black' },
];

const OUTCOME_OPTIONS: Option<NonNullable<GameHistoryFilter['outcome']>>[] = [
  { label: 'Any', value: undefined },
  { label: 'Wins', value: 'Win' },
  { label: 'Draws', value: 'Draw' },
  { label: 'Losses', value: 'Loss' },
];

const SORT_OPTIONS: Option<GameHistorySort>[] = [
  { label: 'Newest first', value: 'Newest' },
  { label: 'Oldest first', value: 'Oldest' },
  { label: 'Strongest opponent', value: 'OpponentEloHighest' },
  { label: 'Weakest opponent', value: 'OpponentEloLowest' },
  { label: 'Longest games', value: 'MostMoves' },
  { label: 'Shortest games', value: 'FewestMoves' },
];

export const SPEED_ICONS: Record<GameSpeed, string> = {
  Bullet: 'bolt',
  Blitz: 'local_fire_department',
  Rapid: 'timer',
  Classical: 'hourglass_top',
  Untimed: 'all_inclusive',
};

@Component({
  selector: 'app-history',
  imports: [
    DatePipe,
    FormsModule,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressSpinnerModule,
    MatSelectModule,
  ],
  templateUrl: './history.html',
  styleUrl: './history.scss',
})
export class History implements OnDestroy {
  private readonly game = inject(Game);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly speedOptions = SPEED_OPTIONS;
  protected readonly colorOptions = COLOR_OPTIONS;
  protected readonly outcomeOptions = OUTCOME_OPTIONS;
  protected readonly sortOptions = SORT_OPTIONS;
  protected readonly speedIcons = SPEED_ICONS;

  // The filters in effect; kept in the URL so reloads, links and Back keep them.
  protected readonly filter = signal<GameHistoryFilter>(filterFromParams(this.route.snapshot.queryParams));
  // What's typed in the text fields, applied to `filter` after a pause.
  protected readonly opponentInput = signal(this.filter().opponent ?? '');
  protected readonly minEloInput = signal<number | null>(this.filter().minElo ?? null);
  protected readonly maxEloInput = signal<number | null>(this.filter().maxElo ?? null);

  protected readonly hasActiveFilters = computed(() => {
    const { sort, ...rest } = this.filter();
    return Object.values(rest).some((value) => value !== undefined);
  });

  protected readonly history = signal<GameHistoryEntry[]>([]);
  protected readonly historyPage = signal(1);
  protected readonly historyTotalPages = signal(0);
  protected readonly historyTotalCount = signal(0);
  protected readonly historyLoading = signal(false);
  protected readonly historyError = signal(false);

  private textFilterTimer: ReturnType<typeof setTimeout> | null = null;
  // Only the latest request may update the list, so a slow earlier response can't overwrite it.
  private requestId = 0;

  constructor() {
    this.loadHistory(1);
  }

  ngOnDestroy(): void {
    this.clearTextFilterTimer();
  }

  protected setFilter<K extends keyof GameHistoryFilter>(key: K, value: GameHistoryFilter[K]): void {
    this.applyFilter({ ...this.filter(), [key]: value });
  }

  protected onTextFilterInput(): void {
    this.clearTextFilterTimer();
    this.textFilterTimer = setTimeout(() => this.commitTextFilters(), TEXT_FILTER_DEBOUNCE_MS);
  }

  // Enter or leaving the field applies it straight away.
  protected commitTextFilters(): void {
    this.clearTextFilterTimer();
    const next: GameHistoryFilter = {
      ...this.filter(),
      opponent: this.opponentInput().trim() || undefined,
      minElo: validElo(this.minEloInput()),
      maxElo: validElo(this.maxEloInput()),
    };
    if (!sameFilter(next, this.filter())) {
      this.applyFilter(next);
    }
  }

  protected clearFilters(): void {
    this.clearTextFilterTimer();
    this.opponentInput.set('');
    this.minEloInput.set(null);
    this.maxEloInput.set(null);
    this.applyFilter({ sort: this.filter().sort });
  }

  protected async loadHistory(page: number): Promise<void> {
    const requestId = ++this.requestId;
    this.historyLoading.set(true);
    this.historyError.set(false);

    try {
      const result = await this.game.getHistory(page, HISTORY_PAGE_SIZE, this.filter());
      if (requestId !== this.requestId) return;
      this.history.set(result.items);
      this.historyPage.set(result.page);
      this.historyTotalPages.set(result.totalPages);
      this.historyTotalCount.set(result.totalCount);
    } catch {
      if (requestId !== this.requestId) return;
      this.historyError.set(true);
    } finally {
      if (requestId === this.requestId) this.historyLoading.set(false);
    }
  }

  protected openGame(entry: GameHistoryEntry): void {
    this.router.navigate(['/game', entry.gameId]);
  }

  protected timeControlLabel(entry: GameHistoryEntry): string {
    if (entry.initialSeconds == null) return 'Untimed';
    const minutes = entry.initialSeconds / 60;
    const initial = Number.isInteger(minutes) ? String(minutes) : minutes.toFixed(1).replace(/\.0$/, '');
    return `${initial}+${entry.incrementSeconds ?? 0}`;
  }

  private applyFilter(next: GameHistoryFilter): void {
    this.filter.set(next);
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: paramsFromFilter(next),
      replaceUrl: true,
    });
    this.loadHistory(1);
  }

  private clearTextFilterTimer(): void {
    if (this.textFilterTimer !== null) {
      clearTimeout(this.textFilterTimer);
      this.textFilterTimer = null;
    }
  }
}

function validElo(value: number | null): number | undefined {
  return value === null || !Number.isFinite(value) || value < 0 ? undefined : Math.round(value);
}

function sameFilter(a: GameHistoryFilter, b: GameHistoryFilter): boolean {
  return JSON.stringify(paramsFromFilter(a)) === JSON.stringify(paramsFromFilter(b));
}

function oneOf<T extends string>(value: unknown, allowed: readonly (T | undefined)[]): T | undefined {
  return typeof value === 'string' && allowed.includes(value as T) ? (value as T) : undefined;
}

function numberParam(value: unknown): number | undefined {
  const parsed = typeof value === 'string' ? Number(value) : NaN;
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function filterFromParams(params: Params): GameHistoryFilter {
  return {
    speed: oneOf(params['speed'], SPEED_OPTIONS.map((o) => o.value)),
    color: oneOf(params['color'], COLOR_OPTIONS.map((o) => o.value)),
    outcome: oneOf(params['outcome'], OUTCOME_OPTIONS.map((o) => o.value)),
    minElo: numberParam(params['minElo']),
    maxElo: numberParam(params['maxElo']),
    opponent: typeof params['opponent'] === 'string' && params['opponent'] ? params['opponent'] : undefined,
    sort: oneOf(params['sort'], SORT_OPTIONS.map((o) => o.value)),
  };
}

// Leaves out unset filters and the default sort, so an unfiltered list has a clean URL.
function paramsFromFilter(filter: GameHistoryFilter): Params {
  const params: Params = {};
  for (const [key, value] of Object.entries(filter)) {
    if (value !== undefined && value !== '' && !(key === 'sort' && value === 'Newest')) {
      params[key] = value;
    }
  }
  return params;
}
