import { Coord } from './move-tree';

// Centre of a square in on-screen board units, matching pieceTransform()'s flip logic.
export function squareCenter(square: Coord, flip: boolean): { x: number; y: number } {
  const col = flip ? 7 - square.x : square.x;
  const row = flip ? square.y : 7 - square.y;
  return { x: col + 0.5, y: row + 0.5 };
}

// An arrow from `from` to `to` as a single polygon: a shaft of width `shaft` and a
// triangular head whose tip lands on the target square's centre.
export function arrowPolygon(from: { x: number; y: number }, to: { x: number; y: number }, shaft: number): string {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy);
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;

  const headLength = Math.min(0.45, len * 0.6);
  const headWidth = shaft * 2.6;
  const baseX = to.x - ux * headLength;
  const baseY = to.y - uy * headLength;

  const pts: [number, number][] = [
    [from.x + (nx * shaft) / 2, from.y + (ny * shaft) / 2],
    [baseX + (nx * shaft) / 2, baseY + (ny * shaft) / 2],
    [baseX + (nx * headWidth) / 2, baseY + (ny * headWidth) / 2],
    [to.x, to.y],
    [baseX - (nx * headWidth) / 2, baseY - (ny * headWidth) / 2],
    [baseX - (nx * shaft) / 2, baseY - (ny * shaft) / 2],
    [from.x - (nx * shaft) / 2, from.y - (ny * shaft) / 2],
  ];
  return pts.map(([x, y]) => `${x.toFixed(3)},${y.toFixed(3)}`).join(' ');
}
