import { Component, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { Router } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

import { Game } from '../../core/game';
import { GameHistoryEntry } from '../../core/models/game.models';

const HISTORY_PAGE_SIZE = 10;

@Component({
  selector: 'app-history',
  imports: [DatePipe, MatButtonModule, MatCardModule, MatProgressSpinnerModule],
  templateUrl: './history.html',
})
export class History {
  private readonly game = inject(Game);
  private readonly router = inject(Router);

  protected readonly history = signal<GameHistoryEntry[]>([]);
  protected readonly historyPage = signal(1);
  protected readonly historyTotalPages = signal(0);
  protected readonly historyLoading = signal(false);
  protected readonly historyError = signal(false);

  constructor() {
    this.loadHistory(1);
  }

  protected async loadHistory(page: number): Promise<void> {
    this.historyLoading.set(true);
    this.historyError.set(false);

    try {
      const result = await this.game.getHistory(page, HISTORY_PAGE_SIZE);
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
}
