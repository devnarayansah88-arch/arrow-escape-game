import { ArrowTile, CellCoord, Direction, LevelDef } from './types';

export const DIR_DELTA: Record<Direction, CellCoord> = {
  [Direction.Up]: { r: -1, c: 0 },
  [Direction.Right]: { r: 0, c: 1 },
  [Direction.Down]: { r: 1, c: 0 },
  [Direction.Left]: { r: 0, c: -1 },
};

export function isRayClearOnGrid(
  grid: Array<Array<Direction | null>>,
  size: number,
  r: number,
  c: number,
  dir: Direction
): boolean {
  const { r: dr, c: dc } = DIR_DELTA[dir];
  let nr = r + dr;
  let nc = c + dc;
  while (nr >= 0 && nr < size && nc >= 0 && nc < size) {
    if (grid[nr][nc] !== null) return false;
    nr += dr;
    nc += dc;
  }
  return true;
}

/** Forward greedy solver: returns true iff every arrow can be legally cleared. */
export function verifySolvable(
  size: number,
  arrows: Array<{ r: number; c: number; dir: Direction }>
): boolean {
  const grid: Array<Array<Direction | null>> = Array.from({ length: size }, () =>
    Array<Direction | null>(size).fill(null)
  );
  for (const a of arrows) {
    if (grid[a.r][a.c] !== null) return false;
    grid[a.r][a.c] = a.dir;
  }
  let remaining = arrows.length;
  let madeProgress = true;
  while (remaining > 0 && madeProgress) {
    madeProgress = false;
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const dir = grid[r][c];
        if (dir !== null && isRayClearOnGrid(grid, size, r, c, dir)) {
          grid[r][c] = null;
          remaining--;
          madeProgress = true;
        }
      }
    }
  }
  return remaining === 0;
}

export function cloneLevelDef(def: LevelDef): LevelDef {
  const cloned: LevelDef = {
    ...def,
    arrows: def.arrows.map((a) => ({ ...a })),
  };
  const maybeSol = (def as LevelDef & { solutionOrder?: unknown }).solutionOrder;
  if (Array.isArray(maybeSol)) {
    (cloned as LevelDef & { solutionOrder?: unknown[] }).solutionOrder = [...maybeSol];
  }
  return cloned;
}

export function createTilesFromLevel(level: LevelDef): ArrowTile[] {
  return level.arrows.map((a, idx) => ({
    id: idx + 1,
    r: a.r,
    c: a.c,
    dir: a.dir,
    removed: false,
  }));
}

export interface PathCheckResult {
  clear: boolean;
  blocker: ArrowTile | null;
  stepsToEdgeOrBlocker: number;
}

/** Raycasts from tile along its direction to find the first blocking active tile. */
export function checkArrowPath(
  tile: ArrowTile,
  tiles: ArrowTile[],
  size: number
): PathCheckResult {
  const { r: dr, c: dc } = DIR_DELTA[tile.dir];
  let bestDist = Infinity;
  let blocker: ArrowTile | null = null;

  for (let i = 0; i < tiles.length; i++) {
    const t = tiles[i];
    if (t.removed || t.id === tile.id) continue;

    if (dr === 0) {
      if (t.r !== tile.r) continue;
      const diff = (t.c - tile.c) * dc;
      if (diff > 0 && diff < bestDist) {
        bestDist = diff;
        blocker = t;
      }
    } else {
      if (t.c !== tile.c) continue;
      const diff = (t.r - tile.r) * dr;
      if (diff > 0 && diff < bestDist) {
        bestDist = diff;
        blocker = t;
      }
    }
  }

  if (blocker) {
    return {
      clear: false,
      blocker,
      stepsToEdgeOrBlocker: bestDist - 1,
    };
  }

  const stepsToEdge =
    dr === -1
      ? tile.r + 1
      : dr === 1
        ? size - tile.r
        : dc === -1
          ? tile.c + 1
          : size - tile.c;

  return {
    clear: true,
    blocker: null,
    stepsToEdgeOrBlocker: stepsToEdge,
  };
}

/** Finds the best clear arrow to suggest as a hint (maximizes newly unblocked arrows). */
export function findBestHint(tiles: ArrowTile[], size: number): ArrowTile | null {
  const grid: Array<Array<Direction | null>> = Array.from({ length: size }, () =>
    Array<Direction | null>(size).fill(null)
  );
  const active: ArrowTile[] = [];
  for (const t of tiles) {
    if (!t.removed) {
      grid[t.r][t.c] = t.dir;
      active.push(t);
    }
  }

  const clearTiles = active.filter((t) => isRayClearOnGrid(grid, size, t.r, t.c, t.dir));
  if (clearTiles.length === 0) return null;

  let bestTile = clearTiles[0];
  let bestUnlockCount = -1;

  for (const candidate of clearTiles) {
    grid[candidate.r][candidate.c] = null;
    let newlyFree = 0;
    for (const t of active) {
      if (t.id !== candidate.id && isRayClearOnGrid(grid, size, t.r, t.c, t.dir)) {
        newlyFree++;
      }
    }
    grid[candidate.r][candidate.c] = candidate.dir;

    if (newlyFree > bestUnlockCount) {
      bestUnlockCount = newlyFree;
      bestTile = candidate;
    }
  }

  return bestTile;
}
