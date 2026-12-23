import { ArrowTile, CellCoord, DifficultyTier, Direction, LevelDef } from './types';
import { PROTOTYPE_LEVELS_1_TO_20 } from './prototypes/levels1to20';
import { PROTOTYPE_LEVELS_21_TO_50 } from './prototypes/levels21to50';
import { PROTOTYPE_LEVELS_51_TO_80 } from './prototypes/levels51to80';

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
  if (id >= 1 && id <= 20) {
    const proto = PROTOTYPE_LEVELS_1_TO_20[id - 1]?.level;
    if (proto) {
      return {
        size: proto.size,
        tier: proto.tier,
        tierLabel: proto.tierLabel,
        targetArrows: proto.arrowCount,
        rewardCoins: proto.rewardCoins,
        parTimeSec: proto.parTimeSec,
      };
    }
  }
  if (id >= 21 && id <= 50) {
    const proto = PROTOTYPE_LEVELS_21_TO_50[id - 21]?.level;
    if (proto) {
      return {
        size: proto.size,
        tier: proto.tier,
        tierLabel: proto.tierLabel,
        targetArrows: proto.arrowCount,
        rewardCoins: proto.rewardCoins,
        parTimeSec: proto.parTimeSec,
      };
    }
  }
  if (id >= 51 && id <= 80) {
    const proto = PROTOTYPE_LEVELS_51_TO_80[id - 51]?.level;
    if (proto) {
      return {
        size: proto.size,
        tier: proto.tier,
        tierLabel: proto.tierLabel,
        targetArrows: proto.arrowCount,
        rewardCoins: proto.rewardCoins,
        parTimeSec: proto.parTimeSec,
      };
    }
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

interface DifficultyMetrics {
  solvable: boolean;
  waves: number;
  initFree: number;
  freePct: number;
}

/** Measures solvability plus initial open arrows and dependency wave depth. */
function measurePuzzleDifficulty(
  size: number,
  arrows: Array<{ r: number; c: number; dir: Direction }>
): DifficultyMetrics {
  const grid: Array<Array<Direction | null>> = Array.from({ length: size }, () =>
    Array<Direction | null>(size).fill(null)
  );
  for (const a of arrows) {
    if (grid[a.r][a.c] !== null) {
      return { solvable: false, waves: 0, initFree: 0, freePct: 100 };
    }
    grid[a.r][a.c] = a.dir;
  }

  let remaining = arrows.length;
  let waves = 0;
  let initFree = 0;

  while (remaining > 0) {
    const waveClear: Array<{ r: number; c: number }> = [];
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const dir = grid[r][c];
        if (dir !== null && isRayClearOnGrid(grid, size, r, c, dir)) {
          waveClear.push({ r, c });
        }
      }
    }
    if (waveClear.length === 0) {
      return { solvable: false, waves, initFree, freePct: 100 };
    }
    if (waves === 0) initFree = waveClear.length;
    for (const cell of waveClear) {
      grid[cell.r][cell.c] = null;
    }
    remaining -= waveClear.length;
    waves++;
  }

  return {
    solvable: true,
    waves,
    initFree,
    freePct: arrows.length > 0 ? (initFree / arrows.length) * 100 : 100,
  };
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

  // Higher tiers favor deeper blocking chains and tighter opening moves
  const blockingBias =
    tier === 'easy' ? 1.4 : tier === 'medium' ? 2.9 : tier === 'hard' ? 4.4 : 5.6;

  let attempts = 0;
  const maxAttempts = size * size * 12;

  while (placed.length < targetCount && attempts < maxAttempts) {
    attempts++;
    const sampleSize = Math.min(tier === 'expert' || tier === 'hard' ? 48 : 32, size * size);
    let best: { r: number; c: number; dir: Direction; score: number } | null = null;
    const placedRatio = placed.length / Math.max(1, targetCount);

    for (let s = 0; s < sampleSize; s++) {
      const r = Math.floor(rng() * size);
      const c = Math.floor(rng() * size);
      if (grid[r][c] !== null) continue;

      const validDirs = ALL_DIRS.filter((d) => isRayClearOnGrid(grid, size, r, c, d));
      if (validDirs.length === 0) continue;

      // Score all valid directions for harder tiers instead of picking one blindly
      const dirCandidates =
        tier === 'easy'
          ? [validDirs[Math.floor(rng() * validDirs.length)]]
          : validDirs;

      const blockCount = countBlocksExisting(grid, size, r, c);
      const centerDist = Math.abs(r - (size - 1) / 2) + Math.abs(c - (size - 1) / 2);
      const inwardBonus = placedRatio < 0.4 ? -centerDist * 0.42 : 0;

      for (const dir of dirCandidates) {
        const { r: dr, c: dc } = DIR_DELTA[dir];
        let behindCount = 0;
        let br = r - dr;
        let bc = c - dc;
        while (br >= 0 && br < size && bc >= 0 && bc < size) {
          behindCount++;
          br -= dr;
          bc -= dc;
        }

        let distToEdge = 0;
        let er = r + dr;
        let ec = c + dc;
        while (er >= 0 && er < size && ec >= 0 && ec < size) {
          distToEdge++;
          er += dr;
          ec += dc;
        }

        const edgePenalty =
          distToEdge === 0 && placedRatio < (tier === 'easy' ? 0.5 : 0.72) ? -2.1 : 0;
        const noise = rng() * (tier === 'easy' ? 1.8 : 1.15);
        const score =
          blockCount * blockingBias +
          behindCount * 0.34 +
          inwardBonus +
          edgePenalty +
          noise;

        if (!best || score > best.score) {
          best = { r, c, dir, score };
        }
      }
    }

    if (best) {
      grid[best.r][best.c] = best.dir;
      placed.push({ r: best.r, c: best.c, dir: best.dir });
    } else {
      break;
    }
  }

  // Fallback sweep to reach target count cleanly while strictly preserving solvability
  if (placed.length < Math.min(targetCount, size * size - 2)) {
    const emptyCells: Array<{ r: number; c: number }> = [];
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (grid[r][c] === null) emptyCells.push({ r, c });
      }
    }
    // Shuffle deterministically so fallback arrows don't clump in top-left corner
    for (let i = emptyCells.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = emptyCells[i];
      emptyCells[i] = emptyCells[j];
      emptyCells[j] = tmp;
    }
    for (const cell of emptyCells) {
      if (placed.length >= targetCount) break;
      const validDirs = ALL_DIRS.filter((d) => isRayClearOnGrid(grid, size, cell.r, cell.c, d));
      if (validDirs.length > 0) {
        const dir = validDirs[Math.floor(rng() * validDirs.length)];
        grid[cell.r][cell.c] = dir;
        placed.push({ r: cell.r, c: cell.c, dir });
      }
    }
  }

  return placed;
}

/** Score candidate puzzle quality so progression feels smooth, fair, and deeply engaging. */
function scoreCandidateQuality(
  targetArrows: number,
  tier: DifficultyTier,
  count: number,
  metrics: DifficultyMetrics
): number {
  if (!metrics.solvable) return -1e9;
  const countShortfall = Math.max(0, targetArrows - count);
  const idealFreePct =
    tier === 'easy' ? 42 : tier === 'medium' ? 32 : tier === 'hard' ? 24 : 20;
  const freePenalty = Math.abs(metrics.freePct - idealFreePct) * (tier === 'easy' ? 0.6 : 1.4);
  const tooOpenPenalty =
    tier !== 'easy' && metrics.freePct > 42 ? (metrics.freePct - 42) * 3.0 : 0;
  const waveWeight = tier === 'easy' ? 2.5 : tier === 'medium' ? 4.5 : tier === 'hard' ? 6.0 : 7.0;
  return metrics.waves * waveWeight - countShortfall * 11.5 - freePenalty - tooOpenPenalty;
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

  if (safeId >= 1 && safeId <= 20) {
    const proto = PROTOTYPE_LEVELS_1_TO_20[safeId - 1]?.level;
    if (proto) {
      const def: LevelDef = {
        ...proto,
        arrows: proto.arrows.map((a) => ({ ...a })),
      };
      levelCache.set(safeId, def);
      return def;
    }
  }

  if (safeId >= 21 && safeId <= 50) {
    const proto = PROTOTYPE_LEVELS_21_TO_50[safeId - 21]?.level;
    if (proto) {
      const def: LevelDef = {
        ...proto,
        arrows: proto.arrows.map((a) => ({ ...a })),
      };
      levelCache.set(safeId, def);
      return def;
    }
  }

  if (safeId >= 51 && safeId <= 80) {
    const proto = PROTOTYPE_LEVELS_51_TO_80[safeId - 51]?.level;
    if (proto) {
      const def: LevelDef = {
        ...proto,
        arrows: proto.arrows.map((a) => ({ ...a })),
      };
      levelCache.set(safeId, def);
      return def;
    }
  }

  let arrows: Array<{ r: number; c: number; dir: Direction }>;

  if (safeId === 1) {
    arrows = LEVEL_1_ARROWS.map((a) => ({ ...a }));
  } else {
    // Deterministic multi-seed quality search picks the best-balanced puzzle per tier
    const maxAttempts =
      meta.tier === 'easy' ? 4 : meta.tier === 'medium' ? 6 : meta.tier === 'hard' ? 8 : 10;
    let bestArrows: Array<{ r: number; c: number; dir: Direction }> = [];
    let bestQuality = -1e9;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const seed = safeId * 7919 + attempt * 104729 + 31337;
      const candidate = generatePuzzleArrows(meta.size, meta.targetArrows, seed, meta.tier);
      const metrics = measurePuzzleDifficulty(meta.size, candidate);
      const quality = scoreCandidateQuality(meta.targetArrows, meta.tier, candidate.length, metrics);
      if (quality > bestQuality) {
        bestQuality = quality;
        bestArrows = candidate;
      }
      // Early exit if we already found an ideal board
      if (
        metrics.solvable &&
        candidate.length >= meta.targetArrows &&
        ((meta.tier === 'easy' && metrics.waves >= 3) ||
          (meta.tier === 'medium' && metrics.waves >= 5 && metrics.freePct <= 36) ||
          (meta.tier === 'hard' && metrics.waves >= 7 && metrics.freePct <= 30) ||
          (meta.tier === 'expert' && metrics.waves >= 9 && metrics.freePct <= 28))
      ) {
        break;
      }
    }

    // Absolute safety guarantee: trivial solvable grid if all attempts fail (never hits in practice)
    if (!verifySolvable(meta.size, bestArrows)) {
      bestArrows = [];
      for (let r = 0; r < meta.size; r++) {
        for (let c = 0; c < meta.size; c++) {
          if (bestArrows.length < meta.targetArrows) {
            bestArrows.push({ r, c, dir: Direction.Up });
          }
        }
      }
    }
    arrows = bestArrows;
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
