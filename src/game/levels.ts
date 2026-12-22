import { ArrowTile, CellCoord, DifficultyTier, Direction, LevelDef } from './types';

export const TOTAL_LEVELS = 100;

export const DIR_DELTA: Record<Direction, CellCoord> = {
  [Direction.Up]: { r: -1, c: 0 },
  [Direction.Right]: { r: 0, c: 1 },
  [Direction.Down]: { r: 1, c: 0 },
  [Direction.Left]: { r: 0, c: -1 },
};

const ALL_DIRS: Direction[] = [
  Direction.Up,
  Direction.Right,
  Direction.Down,
  Direction.Left,
];

/** Fast deterministic seeded PRNG (Mulberry32) */
function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function getLevelMeta(id: number): {
  size: number;
  tier: DifficultyTier;
  tierLabel: string;
  targetArrows: number;
  rewardCoins: number;
  parTimeSec: number;
} {
  if (id <= 20) {
    // Easy: 4x4 (1..12), 5x5 (13..20)
    const size = id <= 12 ? 4 : 5;
    const targetArrows =
      id === 1
        ? 6
        : size === 4
          ? Math.min(13, 6 + Math.floor((id - 1) * 0.65))
          : Math.min(19, 12 + (id - 13));
    return {
      size,
      tier: 'easy',
      tierLabel: 'Easy',
      targetArrows,
      rewardCoins: 20 + Math.floor(id / 4) * 2,
      parTimeSec: 25 + targetArrows * 2.5,
    };
  }
  if (id <= 45) {
    // Medium: 5x5 (21..32), 6x6 (33..45)
    const size = id <= 32 ? 5 : 6;
    const targetArrows =
      size === 5
        ? Math.min(22, 16 + Math.floor((id - 21) * 0.55))
        : Math.min(31, 21 + Math.floor((id - 33) * 0.85));
    return {
      size,
      tier: 'medium',
      tierLabel: 'Medium',
      targetArrows,
      rewardCoins: 30 + Math.floor((id - 20) / 5) * 3,
      parTimeSec: 35 + targetArrows * 2.8,
    };
  }
  if (id <= 70) {
    // Hard: 6x6 (46..56), 8x8 (57..70)
    const size = id <= 56 ? 6 : 8;
    const targetArrows =
      size === 6
        ? Math.min(34, 27 + Math.floor((id - 46) * 0.65))
        : Math.min(52, 36 + Math.floor((id - 57) * 1.2));
    return {
      size,
      tier: 'hard',
      tierLabel: 'Hard',
      targetArrows,
      rewardCoins: 42 + Math.floor((id - 45) / 5) * 4,
      parTimeSec: 45 + targetArrows * 3,
    };
  }
  // Expert: 8x8 (71..85), 10x10 (86..100)
  const size = id <= 85 ? 8 : 10;
  const targetArrows =
    size === 8
      ? Math.min(60, 48 + Math.floor((id - 71) * 0.85))
      : Math.min(88, 64 + Math.floor((id - 86) * 1.6));
  return {
    size,
    tier: 'expert',
    tierLabel: 'Expert',
    targetArrows,
    rewardCoins: 55 + Math.floor((id - 70) / 5) * 5,
    parTimeSec: 60 + targetArrows * 3.1,
  };
}

function isRayClearOnGrid(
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

/** Count how many existing arrows have (r, c) somewhere on their exit ray. */
function countBlocksExisting(
  grid: Array<Array<Direction | null>>,
  size: number,
  r: number,
  c: number
): number {
  let blocks = 0;
  for (const dir of ALL_DIRS) {
    // Check opposite direction from (r, c) to find arrows pointing TOWARD (r, c)
    const { r: dr, c: dc } = DIR_DELTA[dir];
    let nr = r - dr;
    let nc = c - dc;
    while (nr >= 0 && nr < size && nc >= 0 && nc < size) {
      if (grid[nr][nc] === dir) {
        blocks++;
      }
      nr -= dr;
      nc -= dc;
    }
  }
  return blocks;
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

/**
 * Generates a guaranteed-solvable puzzle using reverse-order placement
 * with dependency-blocking bias so puzzles feel cleverly layered.
 */
function generatePuzzleArrows(
  size: number,
  targetCount: number,
  seed: number,
  tier: DifficultyTier
): Array<{ r: number; c: number; dir: Direction }> {
  const rng = createRng(seed);
  const grid: Array<Array<Direction | null>> = Array.from({ length: size }, () =>
    Array<Direction | null>(size).fill(null)
  );
  const placed: Array<{ r: number; c: number; dir: Direction }> = [];

  // Higher tiers favor deeper blocking chains
  const blockingBias =
    tier === 'easy' ? 1.2 : tier === 'medium' ? 2.4 : tier === 'hard' ? 3.5 : 4.5;

  // Build candidate pool and greedily add reverse-removable arrows
  let attempts = 0;
  const maxAttempts = size * size * 10;

  while (placed.length < targetCount && attempts < maxAttempts) {
    attempts++;
    const sampleSize = Math.min(28, size * size);
    let best: { r: number; c: number; dir: Direction; score: number } | null = null;

    // On first few arrows, place slightly inward facing to seed interesting chains
    const placedRatio = placed.length / Math.max(1, targetCount);

    for (let s = 0; s < sampleSize; s++) {
      const r = Math.floor(rng() * size);
      const c = Math.floor(rng() * size);
      if (grid[r][c] !== null) continue;

      const validDirs = ALL_DIRS.filter((d) => isRayClearOnGrid(grid, size, r, c, d));
      if (validDirs.length === 0) continue;

      const dir = validDirs[Math.floor(rng() * validDirs.length)];
      const blockCount = countBlocksExisting(grid, size, r, c);

      // Prefer arrows pointing across a longer interior span early on
      const { r: dr, c: dc } = DIR_DELTA[dir];
      let behindCount = 0;
      let br = r - dr;
      let bc = c - dc;
      while (br >= 0 && br < size && bc >= 0 && bc < size) {
        behindCount++;
        br -= dr;
        bc -= dc;
      }

      const centerDist = Math.abs(r - (size - 1) / 2) + Math.abs(c - (size - 1) / 2);
      const inwardBonus = placedRatio < 0.35 ? -centerDist * 0.35 : 0;

      // Avoid placing trivial outward edge arrows right away
      let distToEdge = 0;
      let er = r + dr;
      let ec = c + dc;
      while (er >= 0 && er < size && ec >= 0 && ec < size) {
        distToEdge++;
        er += dr;
        ec += dc;
      }

      const edgePenalty = distToEdge === 0 && placedRatio < 0.5 ? -1.4 : 0;
      const noise = rng() * 1.8;
      const score =
        blockCount * blockingBias +
        behindCount * 0.28 +
        inwardBonus +
        edgePenalty +
        noise;

      if (!best || score > best.score) {
        best = { r, c, dir, score };
      }
    }

    if (best) {
      grid[best.r][best.c] = best.dir;
      placed.push({ r: best.r, c: best.c, dir: best.dir });
    } else {
      break;
    }
  }

  // Fallback sweep to ensure we reach near target count while preserving solvability
  if (placed.length < Math.min(targetCount, size * size - 2)) {
    for (let r = 0; r < size && placed.length < targetCount; r++) {
      for (let c = 0; c < size && placed.length < targetCount; c++) {
        if (grid[r][c] !== null) continue;
        const validDirs = ALL_DIRS.filter((d) => isRayClearOnGrid(grid, size, r, c, d));
        if (validDirs.length > 0) {
          const dir = validDirs[Math.floor(rng() * validDirs.length)];
          grid[r][c] = dir;
          placed.push({ r, c, dir });
        }
      }
    }
  }

  return placed;
}

/** Handcrafted Level 1 so onboarding immediately teaches blocking & unlocking. */
const LEVEL_1_ARROWS: Array<{ r: number; c: number; dir: Direction }> = [
  { r: 1, c: 1, dir: Direction.Right }, // Blocked by (1,2)
  { r: 1, c: 2, dir: Direction.Up },    // Blocked by (0,2)
  { r: 0, c: 2, dir: Direction.Right }, // Clear! Unlocks (1,2)
  { r: 2, c: 1, dir: Direction.Up },    // Blocked by (1,1)
  { r: 2, c: 2, dir: Direction.Left },  // Blocked by (2,1)
  { r: 3, c: 2, dir: Direction.Up },    // Blocked by (2,2)
  { r: 2, c: 0, dir: Direction.Left },  // Clear! Immediate win feel
];

const levelCache = new Map<number, LevelDef>();

export function getLevel(id: number): LevelDef {
  const safeId = Math.max(1, Math.min(TOTAL_LEVELS, Math.floor(id)));
  const cached = levelCache.get(safeId);
  if (cached) return cached;

  const meta = getLevelMeta(safeId);
  let arrows: Array<{ r: number; c: number; dir: Direction }>;

  if (safeId === 1) {
    arrows = LEVEL_1_ARROWS.map((a) => ({ ...a }));
  } else {
    // Deterministic seed; retry with shifted seed if somehow unsolvable or too small
    let attempt = 0;
    let candidate: Array<{ r: number; c: number; dir: Direction }> = [];
    do {
      const seed = safeId * 7919 + attempt * 104729 + 31337;
      candidate = generatePuzzleArrows(meta.size, meta.targetArrows, seed, meta.tier);
      attempt++;
    } while (
      attempt < 6 &&
      (!verifySolvable(meta.size, candidate) || candidate.length < Math.max(4, meta.targetArrows - 4))
    );

    // Absolute safety guarantee: trivial solvable grid if all attempts fail (never hits in practice)
    if (!verifySolvable(meta.size, candidate)) {
      candidate = [];
      for (let r = 0; r < meta.size; r++) {
        for (let c = 0; c < meta.size; c++) {
          if (candidate.length < meta.targetArrows) {
            candidate.push({ r, c, dir: Direction.Up });
          }
        }
      }
    }
    arrows = candidate;
  }

  const def: LevelDef = {
    id: safeId,
    size: meta.size,
    tier: meta.tier,
    tierLabel: meta.tierLabel,
    arrowCount: arrows.length,
    parMoves: arrows.length,
    parTimeSec: Math.round(meta.parTimeSec),
    rewardCoins: meta.rewardCoins,
    arrows,
  };

  levelCache.set(safeId, def);
  return def;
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
  const gridMap = new Map<string, ArrowTile>();
  for (const t of tiles) {
    if (!t.removed && t.id !== tile.id) {
      gridMap.set(`${t.r},${t.c}`, t);
    }
  }

  let nr = tile.r + dr;
  let nc = tile.c + dc;
  let steps = 0;
  while (nr >= 0 && nr < size && nc >= 0 && nc < size) {
    const hit = gridMap.get(`${nr},${nc}`);
    if (hit) {
      return {
        clear: false,
        blocker: hit,
        stepsToEdgeOrBlocker: steps,
      };
    }
    steps++;
    nr += dr;
    nc += dc;
  }

  return {
    clear: true,
    blocker: null,
    stepsToEdgeOrBlocker: steps + 1,
  };
}

/** Finds the best clear arrow to suggest as a hint (maximizes newly unblocked arrows). */
export function findBestHint(tiles: ArrowTile[], size: number): ArrowTile | null {
  const active = tiles.filter((t) => !t.removed);
  const clearTiles = active.filter((t) => checkArrowPath(t, tiles, size).clear);
  if (clearTiles.length === 0) return null;

  let bestTile = clearTiles[0];
  let bestUnlockCount = -1;

  for (const candidate of clearTiles) {
    const simulated = active.map((t) =>
      t.id === candidate.id ? { ...t, removed: true } : t
    );
    const unlockedCount = simulated.filter(
      (t) => !t.removed && checkArrowPath(t, simulated, size).clear
    ).length;
    if (unlockedCount > bestUnlockCount) {
      bestUnlockCount = unlockedCount;
      bestTile = candidate;
    }
  }

  return bestTile;
}
