import { classifyMove, evalFromScore, gameAccuracy, moveAccuracy, reviewMove, terminalEval, winPercentFromCp } from './game-review';

describe('game review scoring', () => {
  it('maps centipawns to win percentage symmetrically around 50', () => {
    expect(winPercentFromCp(0)).toBe(50);
    expect(winPercentFromCp(300)).toBeGreaterThan(75);
    expect(winPercentFromCp(300) + winPercentFromCp(-300)).toBeCloseTo(100);
  });

  it('labels engine scores from White\'s point of view', () => {
    expect(evalFromScore({ cp: 45 }, 'e2e4').label).toBe('+0.45');
    expect(evalFromScore({ mate: -3 }, null)).toEqual({ whiteWin: 0, label: '-M3', bestMove: null });
    expect(terminalEval('black-mated').whiteWin).toBe(100);
  });

  it('gives full accuracy for no loss and less for bigger losses', () => {
    expect(moveAccuracy(0)).toBeCloseTo(100, 0);
    expect(moveAccuracy(10)).toBeLessThan(moveAccuracy(2));
    expect(moveAccuracy(100)).toBe(0);
  });

  it('classifies moves by win percentage lost', () => {
    expect(classifyMove(30, true)).toBe('best');
    expect(classifyMove(1, false)).toBe('excellent');
    expect(classifyMove(3, false)).toBe('good');
    expect(classifyMove(7, false)).toBe('inaccuracy');
    expect(classifyMove(15, false)).toBe('mistake');
    expect(classifyMove(40, false)).toBe('blunder');
  });

  it('measures the loss from the mover\'s side', () => {
    const before = evalFromScore({ cp: 0 }, 'e7e5');
    const whiteWinning = evalFromScore({ cp: 500 }, null);

    // Black let the evaluation swing to +5: a blunder for Black.
    const black = reviewMove(before, whiteWinning, 'a7a6', false);
    expect(black.classification).toBe('blunder');
    expect(black.moverIsWhite).toBe(false);

    // The same swing is no loss at all for White.
    expect(reviewMove(before, whiteWinning, 'a2a3', true).winLoss).toBe(0);

    // Playing the engine's move is "best" regardless of small eval noise.
    expect(reviewMove(before, evalFromScore({ cp: 20 }, null), 'e7e5', false).classification).toBe('best');
  });

  it('pulls game accuracy down for a blunder', () => {
    expect(gameAccuracy([])).toBeNull();
    expect(gameAccuracy([100, 100, 100])).toBeCloseTo(100);
    const clean = gameAccuracy([95, 95, 95, 95])!;
    const withBlunder = gameAccuracy([95, 95, 95, 5])!;
    expect(withBlunder).toBeLessThan(clean - 30);
  });
});
