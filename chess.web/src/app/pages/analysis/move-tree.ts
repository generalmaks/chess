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
