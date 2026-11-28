import { squareName } from './algebraic-notation';
import { MoveHistoryEntryDto, Team } from './models/game.models';

// What a played game hands to the analysis board, via router navigation state
// (stored in history.state, so it survives a page reload). The analysis board only
// reads this once on open and has no other link to the game.
export interface AnalysisImport {
  // Moves from the standard start position, in UCI notation (e2e4, e7e8q).
  moves: string[];
  whiteName: string | null;
  blackName: string | null;
  orientation: Team;
}

export const ANALYSIS_IMPORT_KEY = 'analysisImport';

export function toUci(move: MoveHistoryEntryDto): string {
  const promotion = move.promotedTo ? move.promotedTo.toLowerCase() : '';
  return `${squareName(move.fromX, move.fromY)}${squareName(move.toX, move.toY)}${promotion}`;
}
