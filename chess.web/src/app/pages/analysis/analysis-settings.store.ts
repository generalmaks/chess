import { Injectable, signal } from '@angular/core';

export const MIN_ENGINE_DEPTH = 8;
export const MAX_ENGINE_DEPTH = 20;
const SETTINGS_STORAGE_KEY = 'analysisSettings';

export interface AnalysisSettings {
  showArrows: boolean;
  arrowCount: 1 | 2;
  engineDepth: number;
}

const DEFAULT_SETTINGS: AnalysisSettings = { showArrows: true, arrowCount: 2, engineDepth: 18 };

@Injectable({ providedIn: 'root' })
export class AnalysisSettingsStore {
  readonly minEngineDepth = MIN_ENGINE_DEPTH;
  readonly maxEngineDepth = MAX_ENGINE_DEPTH;

  // Viewer preferences, remembered in localStorage between visits.
  private readonly settingsSignal = signal<AnalysisSettings>(loadSettings());
  readonly settings = this.settingsSignal.asReadonly();

  update(patch: Partial<AnalysisSettings>): void {
    this.settingsSignal.update((s) => ({ ...s, ...patch }));
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(this.settings()));
    } catch {
      // Storage unavailable (private mode, blocked): settings just won't persist.
    }
  }

  setEngineDepth(value: number): void {
    const depth = Math.round(Math.max(MIN_ENGINE_DEPTH, Math.min(MAX_ENGINE_DEPTH, value)));
    if (depth !== this.settings().engineDepth) {
      this.update({ engineDepth: depth });
    }
  }
}

function loadSettings(): AnalysisSettings {
  try {
    const stored = JSON.parse(localStorage.getItem(SETTINGS_STORAGE_KEY) ?? 'null') as Partial<AnalysisSettings> | null;
    if (!stored) return DEFAULT_SETTINGS;
    return {
      showArrows: typeof stored.showArrows === 'boolean' ? stored.showArrows : DEFAULT_SETTINGS.showArrows,
      arrowCount: stored.arrowCount === 1 || stored.arrowCount === 2 ? stored.arrowCount : DEFAULT_SETTINGS.arrowCount,
      engineDepth:
        typeof stored.engineDepth === 'number' &&
        stored.engineDepth >= MIN_ENGINE_DEPTH &&
        stored.engineDepth <= MAX_ENGINE_DEPTH
          ? Math.round(stored.engineDepth)
          : DEFAULT_SETTINGS.engineDepth,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}
