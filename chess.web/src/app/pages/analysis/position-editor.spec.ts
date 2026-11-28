import { DEFAULT_POSITION } from 'chess.js';

import { PositionEditor } from './position-editor';

describe('PositionEditor', () => {
  it('round-trips the starting position', () => {
    const editor = new PositionEditor();
    expect(editor.fen()).toBe(DEFAULT_POSITION);
    expect(editor.error()).toBeNull();
  });

  it('places, replaces and removes pieces', () => {
    const editor = new PositionEditor();
    editor.clear();

    editor.apply('wQ', { x: 3, y: 3 }); // d4
    expect(editor.board()[3][3]).toBe('wQ');

    editor.apply('bN', { x: 3, y: 3 });
    expect(editor.board()[3][3]).toBe('bN');

    editor.apply('bN', { x: 3, y: 3 }); // same piece again removes it
    expect(editor.board()[3][3]).toBeNull();

    editor.apply('wP', { x: 0, y: 1 });
    editor.apply('erase', { x: 0, y: 1 });
    expect(editor.board()[0][1]).toBeNull();
  });

  it('builds a FEN with side to move and castling rights', () => {
    const editor = new PositionEditor('4k3/8/8/8/8/8/8/4K2R w - - 0 1');
    editor.setCastling('K', true);
    editor.sideToMove.set('b');
    expect(editor.fen()).toBe('4k3/8/8/8/8/8/8/4K2R b K - 0 1');
  });

  it('drops castling rights once the king or rook leaves its square', () => {
    const editor = new PositionEditor();
    expect(editor.castling()).toEqual(['K', 'Q', 'k', 'q']);

    editor.apply('erase', { x: 7, y: 0 }); // h1 rook
    expect(editor.castlingAvailable().K).toBe(false);
    expect(editor.castling()).toEqual(['Q', 'k', 'q']);

    // Putting the rook back restores the right the user had asked for.
    editor.apply('wR', { x: 7, y: 0 });
    expect(editor.castling()).toEqual(['K', 'Q', 'k', 'q']);
  });

  it('requires exactly one king per side', () => {
    const editor = new PositionEditor();
    editor.clear();
    expect(editor.error()).toMatch(/king/);

    editor.apply('wK', { x: 4, y: 0 });
    editor.apply('bK', { x: 4, y: 7 });
    expect(editor.error()).toBeNull();
  });

  it('rejects pawns on the back ranks', () => {
    const editor = new PositionEditor('4k3/8/8/8/8/8/8/4K3 w - - 0 1');
    editor.apply('wP', { x: 0, y: 7 });
    expect(editor.error()).toMatch(/Pawns/);
  });

  it('rejects a position where the side not to move is in check', () => {
    // Black king on e8 attacked by the rook on e1, but it is White to move.
    const editor = new PositionEditor('4k3/8/8/8/8/8/8/K3R3 w - - 0 1');
    expect(editor.error()).toMatch(/in check/);

    editor.sideToMove.set('b');
    expect(editor.error()).toBeNull();
  });

  it('ignores text that is not a FEN', () => {
    const editor = new PositionEditor();
    expect(editor.loadFen('not a fen')).toBe(false);
    expect(editor.fen()).toBe(DEFAULT_POSITION);
  });
});
