export interface Coord {
  x: number;
  y: number;
}

// One position in the move tree. The root is the start position (no move); every other
// node is the position after `san`. Main-line nodes come only from what was loaded (the
// start position, a pasted FEN/PGN or a game handed over from review); every move played
// on the board is a variation, even at the end of the game. A main-line node's main
// continuation is always children[0], since loading creates it before any manual move.
// Within a variation, children[0] continues it and children[1..] are sub-variations.
export interface MoveNode {
  id: number;
  mainLine: boolean;
  parent: MoveNode | null;
  children: MoveNode[];
  fen: string;
  ply: number;
  san: string;
  uci: string;
  from: Coord | null;
  to: Coord | null;
}

let nextNodeId = 0;

export function createRoot(fen: string): MoveNode {
  return {
    id: nextNodeId++,
    mainLine: true,
    parent: null,
    children: [],
    fen,
    ply: 0,
    san: '',
    uci: '',
    from: null,
    to: null,
  };
}

export function createChild(
  parent: MoveNode,
  san: string,
  uci: string,
  fen: string,
  from: Coord,
  to: Coord,
  mainLine: boolean
): MoveNode {
  const node: MoveNode = {
    id: nextNodeId++,
    mainLine,
    parent,
    children: [],
    fen,
    ply: parent.ply + 1,
    san,
    uci,
    from,
    to,
  };
  parent.children.push(node);
  return node;
}

// The move that led to `node` was made by whoever was to move in its parent's position.
export function moverIsWhite(node: MoveNode): boolean {
  return node.parent!.fen.split(' ')[1] === 'w';
}

export function moveNumberOf(node: MoveNode): number {
  return +node.parent!.fen.split(' ')[5];
}

export function moveText(node: MoveNode, forceNumber: boolean): string {
  if (moverIsWhite(node)) return `${moveNumberOf(node)}. ${node.san}`;
  return forceNumber ? `${moveNumberOf(node)}… ${node.san}` : node.san;
}

export type MoveToken = { kind: 'move'; node: MoveNode; text: string } | { kind: 'text'; text: string };

// The move list: main-line moves in White/Black pairs, with each set of variations shown
// as its own indented row right after the main-line move it is an alternative to.
export type MoveRow =
  | { kind: 'pair'; number: number; white: MoveNode | null; black: MoveNode | null }
  | { kind: 'variation'; tokens: MoveToken[] };

// The first move of the innermost variation containing `node`: the nearest
// ancestor-or-self that either leaves the main line or is a sub-variation (not its
// parent's first child). Null on the main line.
export function variationRootOf(node: MoveNode): MoveNode | null {
  for (let n: MoveNode | null = node; n?.parent && !n.mainLine; n = n.parent) {
    if (n.parent.mainLine || n.parent.children[0] !== n) return n;
  }
  return null;
}

// PGN-style tokens for the line starting at `start` (following first children), with
// nested alternatives in parentheses right after the move they replace.
export function lineTokens(start: MoveNode): MoveToken[] {
  const tokens: MoveToken[] = [];
  let showNumber = true;
  for (let n: MoveNode | undefined = start; n; n = n.children[0]) {
    tokens.push({ kind: 'move', node: n, text: moveText(n, showNumber) });
    showNumber = false;

    const alternatives = n !== start ? n.parent!.children.slice(1) : [];
    for (const alt of alternatives) {
      tokens.push({ kind: 'text', text: '(' }, ...lineTokens(alt), { kind: 'text', text: ')' });
      showNumber = true;
    }
  }
  return tokens;
}

export function buildMoveRows(root: MoveNode): MoveRow[] {
  const rows: MoveRow[] = [];
  let parent = root;
  while (true) {
    const main = parent.children.find((c) => c.mainLine);
    if (main) {
      const last = rows[rows.length - 1];
      if (moverIsWhite(main)) {
        rows.push({ kind: 'pair', number: moveNumberOf(main), white: main, black: null });
      } else if (last?.kind === 'pair' && last.black === null && last.white !== null) {
        last.black = main;
      } else {
        rows.push({ kind: 'pair', number: moveNumberOf(main), white: null, black: main });
      }
    }

    // Manual moves from this position: alternatives to `main`, or — past the end of the
    // loaded line — continuations of it.
    for (const alt of parent.children.filter((c) => !c.mainLine)) {
      rows.push({ kind: 'variation', tokens: lineTokens(alt) });
    }

    if (!main) break;
    parent = main;
  }
  return rows;
}
