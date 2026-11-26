import {
  classifyMove,
  evalFromScore,
  gameAccuracy,
  lineHasSacrifice,
  materialSacrificed,
  moveAccuracy,
  needsAlternative,
  reviewMove,
  terminalEval,
  winPercentFromCp,
} from './game-review';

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

  describe('brilliant moves', () => {
    // Italian game after 3... Nf6, White to move.
    const italian = 'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';

    it('measures the material a move offers', () => {
      // Bxf7+: a bishop (3) for a pawn (1), whether or not it is taken.
      expect(materialSacrificed(italian, 'c4f7')).toBe(2);
      // An even trade, Nd5 Nxd5 exd5: the knight is only down until White takes back.
      expect(materialSacrificed('4k3/8/5n2/8/4P3/2N2P2/8/4K3 w - - 0 1', 'c3d5')).toBe(0);
      // Rxd8+ Kxd8: a rook for a rook.
      expect(materialSacrificed('3rk3/8/8/8/8/8/8/3RK3 w - - 0 1', 'd1d8')).toBe(0);
      // Qd7+ Kxd7: the whole queen.
      expect(materialSacrificed('4k3/8/8/8/Q7/8/8/4K3 w - - 0 1', 'a4d7')).toBe(9);
      // Winning material isn't a sacrifice.
      expect(materialSacrificed('4k3/8/8/8/8/8/3r4/3QK3 w - - 0 1', 'd1d2')).toBe(0);
    });

    it('sees an offer the opponent should decline', () => {
      // D. Byrne - Fischer 1956, 17... Be6!!: leaves the queen on b6 to be taken (Bxb6), for the
      // bishop on c4 and the pawn recapture on b6.
      const byrneFischer = 'r3r1k1/pp3pbp/1qp3p1/2B5/2BP2b1/Q1n2N2/P4PPP/3R1K1R b - - 3 17';
      expect(materialSacrificed(byrneFischer, 'g4e6')).toBeGreaterThanOrEqual(3);
    });

    it('does not count a loss that no move avoids', () => {
      // A knight on c7 forks king and rook: the rook goes wherever the king does.
      expect(materialSacrificed('r3k3/2N5/8/8/8/8/8/4K3 b - - 0 1', 'e8f8')).toBe(0);
    });

    it('allows a winning position if only the sacrifice itself wins', () => {
      // Morphy's 16. Qb8+!!: mate with the queen sacrifice, about +3 without it.
      const before = evalFromScore({ mate: 2 }, 'b3b8');
      const after = evalFromScore({ mate: 1 }, null);
      expect(needsAlternative(before, true, 9)).toBe(true);
      expect(needsAlternative(before, true, 0)).toBe(false);
      const review = (alternative?: number) =>
        reviewMove(before, after, 'b3b8', true, 9, alternative === undefined ? undefined : evalFromScore({ cp: alternative }, 'b3b7'))
          .classification;
      expect(review(308)).toBe('brilliant');
      expect(review(800)).toBe('best'); // another move was winning just as well
      expect(review()).toBe('best'); // nothing to compare with
    });

    it('does not count another win that needs a sacrifice too', () => {
      // 21... Qg1+!! 22. Rxg1 Nf2#, a smothered mate. 21... Rxe1+ also mates, but only by
      // playing the same queen sacrifice a move later.
      const smothered = 'r3r1k1/2Q2ppp/8/p7/2Pq4/3B3n/P1P3PP/R3R2K b - - 4 21';
      expect(materialSacrificed(smothered, 'd4g1')).toBeGreaterThanOrEqual(3);
      expect(lineHasSacrifice(smothered, ['e8e1', 'a1e1', 'd4g1', 'e1g1', 'h3f2'])).toBe(true);
      // Repeating the knight checks gives nothing up.
      expect(lineHasSacrifice(smothered, ['h3f2', 'h1g1', 'f2h3', 'g1h1'])).toBe(false);

      const before = evalFromScore({ mate: -2 }, 'd4g1');
      const after = evalFromScore({ mate: -1 }, null);
      expect(reviewMove(before, after, 'd4g1', false, 7, null).classification).toBe('brilliant');
    });

    it('needs a sacrifice to be a top move, from a position that was not already won', () => {
      const before = evalFromScore({ cp: 50 }, 'h5f7');
      const after = evalFromScore({ cp: 80 }, null);
      expect(reviewMove(before, after, 'h5f7', true, 5).classification).toBe('brilliant');
      expect(reviewMove(before, after, 'h5f7', true, 1).classification).toBe('best'); // too small to count
      // A losing "sacrifice" is just a blunder.
      expect(reviewMove(before, evalFromScore({ cp: -400 }, null), 'a2a3', true, 5).classification).toBe('blunder');
      // Already completely winning (+8): nothing brilliant about it.
      expect(reviewMove(evalFromScore({ cp: 800 }, 'h5f7'), evalFromScore({ cp: 900 }, null), 'h5f7', true, 5).classification).toBe('best');
      // Ending up worse off (Black better afterwards) isn't brilliant either.
      expect(reviewMove(evalFromScore({ cp: -50 }, 'h5f7'), evalFromScore({ cp: -60 }, null), 'h5f7', true, 5).classification).toBe('best');
    });
  });

  it('pulls game accuracy down for a blunder', () => {
    expect(gameAccuracy([])).toBeNull();
    expect(gameAccuracy([100, 100, 100])).toBeCloseTo(100);
    const clean = gameAccuracy([95, 95, 95, 95])!;
    const withBlunder = gameAccuracy([95, 95, 95, 5])!;
    expect(withBlunder).toBeLessThan(clean - 30);
  });
});
