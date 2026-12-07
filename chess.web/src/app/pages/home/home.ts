import { Component, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

import { Auth } from '../../core/auth';
import { Game } from '../../core/game';
import { GameHistoryEntry, GameHistoryFilter, GameSpeed, TimeControl } from '../../core/models/game.models';
import { SPEED_SYMBOLS, timeControlLabel } from '../../core/time-controls';

interface QuickPlayOption {
  speed: GameSpeed;
  label: string;
  timeControl: TimeControl;
}

const QUICK_PLAY_OPTIONS: QuickPlayOption[] = [
  { speed: 'Bullet', label: '1 min', timeControl: { initialMinutes: 1, incrementSeconds: 0 } },
  { speed: 'Blitz', label: '3 min', timeControl: { initialMinutes: 3, incrementSeconds: 0 } },
  { speed: 'Rapid', label: '10 min', timeControl: { initialMinutes: 10, incrementSeconds: 0 } },
];

const RECENT_PAGE_SIZE = 10;

interface PlayerStats {
  games: number;
  wins: number;
  draws: number;
  losses: number;
}

@Component({
  selector: 'app-home',
  imports: [DatePipe, RouterLink, MatButtonModule, MatCardModule, MatIconModule, MatProgressSpinnerModule],
  templateUrl: './home.html',
  styleUrl: './home.scss',
})
export class Home implements OnInit, OnDestroy {
  protected readonly auth = inject(Auth);
  private readonly game = inject(Game);
  private readonly router = inject(Router);

  protected readonly quickPlayOptions = QUICK_PLAY_OPTIONS;
  protected readonly speedSymbols = SPEED_SYMBOLS;
  protected readonly timeControlLabel = timeControlLabel;

  protected readonly searching = this.game.searching;
  protected readonly searchingFor = signal<GameSpeed | null>(null);
  protected readonly searchElapsedSeconds = signal(0);
  private searchTimer: ReturnType<typeof setInterval> | null = null;
  protected readonly errorMessage = signal<string | null>(null);

  protected readonly stats = signal<PlayerStats | null>(null);

  protected readonly history = signal<GameHistoryEntry[]>([]);
  protected readonly historyPage = signal(1);
  protected readonly historyTotalPages = signal(0);
  protected readonly historyLoading = signal(false);
  protected readonly historyError = signal(false);

  ngOnInit(): void {
    this.loadHistory(1);
    this.loadStats();
  }

  ngOnDestroy(): void {
    this.stopSearchTimer();
    this.game.cancelSearch();
  }

  protected async quickPlay(option: QuickPlayOption): Promise<void> {
    if (this.searching()) {
      return;
    }

    this.errorMessage.set(null);
    this.searchingFor.set(option.speed);
    this.startSearchTimer();

    try {
      const gameId = await this.game.findMatch(option.timeControl);
      if (gameId) {
        await this.router.navigate(['/game', gameId]);
      }
    } catch {
      this.errorMessage.set('Could not join the queue. Try again in a moment.');
    } finally {
      this.stopSearchTimer();
      this.searchingFor.set(null);
    }
  }

  protected cancelSearch(): void {
    this.game.cancelSearch();
  }

  protected formatElapsed(totalSeconds: number): string {
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${minutes}:${seconds.toString().padStart(2, '0')}`;
  }

  protected async loadHistory(page: number): Promise<void> {
    this.historyLoading.set(true);
    this.historyError.set(false);

    try {
      const result = await this.game.getHistory(page, RECENT_PAGE_SIZE);
      this.history.set(result.items);
      this.historyPage.set(result.page);
      this.historyTotalPages.set(result.totalPages);
    } catch {
      this.historyError.set(true);
    } finally {
      this.historyLoading.set(false);
    }
  }

  protected openGame(entry: GameHistoryEntry): void {
    this.router.navigate(['/game', entry.gameId]);
  }

  private async loadStats(): Promise<void> {
    const count = async (outcome?: GameHistoryFilter['outcome']) =>
      (await this.game.getHistory(1, 1, { outcome })).totalCount;

    try {
      const [games, wins, draws, losses] = await Promise.all([count(), count('Win'), count('Draw'), count('Loss')]);
      this.stats.set({ games, wins, draws, losses });
    } catch {
      this.stats.set(null);
    }
  }

  private startSearchTimer(): void {
    this.stopSearchTimer();
    const startedAt = Date.now();
    this.searchElapsedSeconds.set(0);
    this.searchTimer = setInterval(
      () => this.searchElapsedSeconds.set(Math.floor((Date.now() - startedAt) / 1000)),
      1000,
    );
  }

  private stopSearchTimer(): void {
    if (this.searchTimer !== null) {
      clearInterval(this.searchTimer);
      this.searchTimer = null;
    }
  }
}
