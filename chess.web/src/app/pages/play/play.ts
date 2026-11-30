import { Component, OnDestroy, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

import { Auth } from '../../core/auth';
import { Game } from '../../core/game';
import { TimeControl } from '../../core/models/game.models';

interface TimeControlOption {
  label: string;
  value: TimeControl | null;
}

interface TimeControlGroup {
  label: string;
  icon: string;
  // Positions in TIME_CONTROL_OPTIONS, which is what selectedTimeControlIndex points into.
  optionIndexes: number[];
}

function minutes(initialMinutes: number, incrementSeconds = 0): TimeControlOption {
  return {
    label: incrementSeconds ? `${initialMinutes} | ${incrementSeconds}` : `${initialMinutes} min`,
    value: { initialMinutes, incrementSeconds },
  };
}

const GROUPED_TIME_CONTROLS: { label: string; icon: string; options: TimeControlOption[] }[] = [
  { label: 'Bullet', icon: 'rocket', options: [minutes(1), minutes(1, 1), minutes(2, 1)] },
  { label: 'Blitz', icon: 'bolt', options: [minutes(3), minutes(3, 2), minutes(5)] },
  { label: 'Rapid', icon: 'acute', options: [minutes(10), minutes(15, 10), minutes(20)] },
  { label: 'Classical', icon: 'hourglass', options: [minutes(45, 30), minutes(60, 30), minutes(90, 30)] },
];

// Untimed comes first so the page opens with nothing to queue for until a clock is picked.
const TIME_CONTROL_OPTIONS: TimeControlOption[] = [
  { label: 'Untimed', value: null },
  ...GROUPED_TIME_CONTROLS.flatMap((group) => group.options),
];

const TIME_CONTROL_GROUPS: TimeControlGroup[] = (() => {
  let next = 1;
  return GROUPED_TIME_CONTROLS.map((group) => ({
    label: group.label,
    icon: group.icon,
    optionIndexes: group.options.map(() => next++),
  }));
})();

@Component({
  selector: 'app-play',
  imports: [
    FormsModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressSpinnerModule,
  ],
  templateUrl: './play.html',
  styleUrl: './play.scss',
})
export class Play implements OnDestroy {
  protected readonly auth = inject(Auth);
  private readonly game = inject(Game);
  private readonly router = inject(Router);

  protected readonly searching = this.game.searching;
  protected readonly searchElapsedSeconds = signal(0);
  private searchTimer: ReturnType<typeof setInterval> | null = null;

  protected readonly isCreating = signal(false);
  protected readonly joinGameId = signal('');
  protected readonly errorMessage = signal<string | null>(null);

  protected readonly timeControlOptions = TIME_CONTROL_OPTIONS;
  protected readonly timeControlGroups = TIME_CONTROL_GROUPS;
  protected readonly selectedTimeControlIndex = signal(0);
  protected readonly selectedTimeControl = computed(
    () => this.timeControlOptions[this.selectedTimeControlIndex()].value,
  );

  ngOnDestroy(): void {
    this.stopSearchTimer();
    this.game.cancelSearch();
  }

  protected async findOpponent(): Promise<void> {
    const timeControl = this.selectedTimeControl();
    if (!timeControl || this.searching()) {
      return;
    }

    this.errorMessage.set(null);
    this.startSearchTimer();

    try {
      const gameId = await this.game.findMatch(timeControl);
      if (gameId) {
        await this.router.navigate(['/game', gameId]);
      }
    } catch {
      this.errorMessage.set('Could not join the queue. Try again in a moment.');
    } finally {
      this.stopSearchTimer();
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

  protected async createGame(color?: 'white' | 'black'): Promise<void> {
    if (this.isCreating() || this.searching()) {
      return;
    }

    this.errorMessage.set(null);
    this.isCreating.set(true);

    try {
      const timeControl = this.timeControlOptions[this.selectedTimeControlIndex()].value ?? undefined;
      const response = await this.game.createGame(color, timeControl);
      await this.router.navigate(['/game', response.gameId]);
    } catch {
      this.errorMessage.set('Could not create a game.');
    } finally {
      this.isCreating.set(false);
    }
  }

  protected async joinGame(): Promise<void> {
    const gameId = this.joinGameId().trim();
    if (!gameId) {
      return;
    }

    await this.router.navigate(['/game', gameId]);
  }
}
