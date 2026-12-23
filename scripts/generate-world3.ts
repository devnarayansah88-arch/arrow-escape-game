import fs from 'node:fs';
import path from 'node:path';
import {
  checkArrowPath,
  createTilesFromLevel,
  DIR_DELTA,
  getLevel,
} from '../src/game/levels';
import { Direction, LevelDef } from '../src/game/types';

type RawArrow = { r: number; c: number; dir: Direction };
type Archetype = 'pinwheel' | 'corridor' | 'vault' | 'fortress' | 'spiral';

interface ValidationMetrics {
  solvableByProd: boolean;
  solvableByDag: boolean;
  solutionLength: number;
  waves: number;
  criticalChain: number;
  initFree: number;
  freePct: number;
  densityPct: number;
  minDirCount: number;
  maxDirSharePct: number;
}

const ALL_DIRS: Direction[] = [Direction.Up, Direction.Right, Direction.Down, Direction.Left];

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

function isRayClear(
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

function countBlockedArrows(
  grid: Array<Array<Direction | null>>,
  size: number,
  r: number,
  c: number
): number {
  let blocked = 0;
  for (const dir of ALL_DIRS) {
    const { r: dr, c: dc } = DIR_DELTA[dir];
    let nr = r - dr;
    let nc = c - dc;
    while (nr >= 0 && nr < size && nc >= 0 && nc < size) {
      if (grid[nr][nc] === dir) blocked++;
      nr -= dr;
      nc -= dc;
    }
  }
  return blocked;
}

/** Check if an arrow placed at (r,c) pointing in dir matches the strategic archetype flavor. */
function archetypeBonus(
  archetype: Archetype,
  size: number,
  r: number,
  c: number,
  dir: Direction,
  placedRatio: number
): number {
  const mid = (size - 1) / 2;
  const drCenter = r - mid;
  const dcCenter = c - mid;
  const distEdge = Math.min(r, c, size - 1 - r, size - 1 - c);

  if (archetype === 'pinwheel') {
    // Tangent clockwise/counterclockwise spin creates interlocking locks around the center
    const wantDir =
      Math.abs(dcCenter) >= Math.abs(drCenter)
        ? dcCenter >= 0
          ? Direction.Down
          : Direction.Up
        : drCenter >= 0
          ? Direction.Left
          : Direction.Right;
    return dir === wantDir ? 2.6 : 0;
  }
  if (archetype === 'corridor') {
    // Emphasize intersecting horizontal/vertical lanes
    const onRowLane = r % 2 === 1;
    const onColLane = c % 2 === 1;
    if (onRowLane && !onColLane) return dir === Direction.Left || dir === Direction.Right ? 2.4 : -0.4;
    if (onColLane && !onRowLane) return dir === Direction.Up || dir === Direction.Down ? 2.4 : -0.4;
    return onRowLane && onColLane ? 1.4 : 0;
  }
  if (archetype === 'vault') {
    // Place inner arrows early, outer perimeter guards late
    if (placedRatio < 0.5) return distEdge * 0.9;
    return (distEdge === 0 ? 2.4 : 0) + (distEdge === 1 ? 1.0 : 0);
  }
  if (archetype === 'spiral') {
    const ring = distEdge;
    const cw =
      r === ring && c < size - 1 - ring
        ? Direction.Right
        : c === size - 1 - ring && r < size - 1 - ring
          ? Direction.Down
          : r === size - 1 - ring && c > ring
            ? Direction.Left
            : Direction.Up;
    return dir === cw ? 2.8 : 0;
  }
  // fortress: dense interior blocking bias
  return placedRatio < 0.45 ? -(Math.abs(drCenter) + Math.abs(dcCenter)) * 0.45 : 0.4;
}

/**
 * Generates a VERY HARD reverse-solvable puzzle using:
 * - Tight opening selection (minimizing arrows pointing straight off the edge early)
 * - Heavy directional blocking score across all valid directions
 * - Archetype structural flavor for visual and strategic variety
 */
function generateVeryHardCandidate(
  size: number,
  targetCount: number,
  seed: number,
  archetype: Archetype
): RawArrow[] {
  const rng = createRng(seed);
  const grid: Array<Array<Direction | null>> = Array.from({ length: size }, () =>
    Array<Direction | null>(size).fill(null)
  );
  const placed: RawArrow[] = [];

  // Phase 1: reverse-order placement with aggressive blocking bias
  while (placed.length < targetCount) {
    const placedRatio = placed.length / Math.max(1, targetCount);
    const candidates: Array<{ r: number; c: number; dir: Direction; score: number }> = [];

    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (grid[r][c] !== null) continue;
        const validDirs = ALL_DIRS.filter((d) => isRayClear(grid, size, r, c, d));
        if (validDirs.length === 0) continue;

        const blockCount = countBlockedArrows(grid, size, r, c);
        for (const dir of validDirs) {
          const { r: dr, c: dc } = DIR_DELTA[dir];
          let behind = 0;
          let br = r - dr;
          let bc = c - dc;
          while (br >= 0 && br < size && bc >= 0 && bc < size) {
            behind++;
            br -= dr;
            bc -= dc;
          }

          let toEdge = 0;
          let er = r + dr;
          let ec = c + dc;
          while (er >= 0 && er < size && ec >= 0 && ec < size) {
            toEdge++;
            er += dr;
            ec += dc;
          }

          // Strongly discourage placing trivial immediate-exit border arrows early
          const immediateExitPenalty =
            toEdge === 0 && placedRatio < 0.8 ? -4.2 : toEdge === 1 && placedRatio < 0.45 ? -1.2 : 0;

          const arch = archetypeBonus(archetype, size, r, c, dir, placedRatio);
          // For late placements, heavily favor arrows that block MANY existing arrows (creates tight bottlenecks!)
          const lateLockBonus = placedRatio >= 0.55 ? blockCount * 3.8 : 0;
          const noise = rng() * 1.4;
          const score =
            blockCount * 5.2 +
            lateLockBonus +
            behind * 0.42 +
            immediateExitPenalty +
            arch +
            noise;

          candidates.push({ r, c, dir, score });
        }
      }
    }

    if (candidates.length === 0) break;
    // Top-k stochastic selection gives variety while staying deeply locked
    candidates.sort((a, b) => b.score - a.score);
    const pool = Math.min(candidates.length, placedRatio < 0.5 ? 5 : 3);
    const pick = candidates[Math.floor(rng() * pool)];
    grid[pick.r][pick.c] = pick.dir;
    placed.push({ r: pick.r, c: pick.c, dir: pick.dir });
  }

  return placed;
}

/** Solver 1 (Production rules): uses actual checkArrowPath from src/game/levels.ts */
function solveWithProductionRules(size: number, arrows: RawArrow[]): boolean {
  const levelDef: LevelDef = {
    id: 999,
    size,
    tier: 'very_hard',
    tierLabel: 'Very Hard',
    arrowCount: arrows.length,
    parMoves: arrows.length,
    parTimeSec: 120,
    rewardCoins: 75,
    arrows,
  };
  const tiles = createTilesFromLevel(levelDef);
  let remaining = tiles.length;
  let guard = tiles.length + 5;
  while (remaining > 0 && guard-- > 0) {
    let progressed = false;
    for (const t of tiles) {
      if (!t.removed && checkArrowPath(t, tiles, size).clear) {
        t.removed = true;
        remaining--;
        progressed = true;
      }
    }
    if (!progressed) break;
  }
  return remaining === 0;
}

/**
 * Solver 2 (Independent DAG / Kahn's Topological Verifier):
 * Builds explicit blocking edges (blocker -> blocked), checks acyclicity,
 * computes exact wave depth, critical dependency chain length, and opening ratio.
 */
function verifyWithIndependentDag(size: number, arrows: RawArrow[]): {
  solvable: boolean;
  solutionOrder: number[];
  waves: number;
  criticalChain: number;
  initFree: number;
} {
  const n = arrows.length;
  const grid: Array<Array<number>> = Array.from({ length: size }, () =>
    Array<number>(size).fill(-1)
  );
  for (let i = 0; i < n; i++) {
    const a = arrows[i];
    if (grid[a.r][a.c] !== -1) {
      return { solvable: false, solutionOrder: [], waves: 0, criticalChain: 0, initFree: 0 };
    }
    grid[a.r][a.c] = i;
  }

  // Edge u -> v means arrow u blocks arrow v (so u must leave before v)
  const adj: number[][] = Array.from({ length: n }, () => []);
  const indeg = new Array<number>(n).fill(0);

  for (let i = 0; i < n; i++) {
    const a = arrows[i];
    const { r: dr, c: dc } = DIR_DELTA[a.dir];
    let nr = a.r + dr;
    let nc = a.c + dc;
    while (nr >= 0 && nr < size && nc >= 0 && nc < size) {
      const blockerIdx = grid[nr][nc];
      if (blockerIdx !== -1) {
        adj[blockerIdx].push(i);
        indeg[i]++;
      }
      nr += dr;
      nc += dc;
    }
  }

  let frontier: number[] = [];
  for (let i = 0; i < n; i++) {
    if (indeg[i] === 0) frontier.push(i);
  }
  const initFree = frontier.length;
  const depth = new Array<number>(n).fill(1);
  const order: number[] = [];
  let waves = 0;

  while (frontier.length > 0) {
    waves++;
    const nextFrontier: number[] = [];
    for (const u of frontier) {
      order.push(u);
      for (const v of adj[u]) {
        if (depth[u] + 1 > depth[v]) depth[v] = depth[u] + 1;
        indeg[v]--;
        if (indeg[v] === 0) nextFrontier.push(v);
      }
    }
    frontier = nextFrontier;
  }

  const criticalChain = depth.reduce((m, d) => Math.max(m, d), 0);
  return {
    solvable: order.length === n,
    solutionOrder: order,
    waves,
    criticalChain,
    initFree,
  };
}

function validateCandidate(size: number, arrows: RawArrow[]): ValidationMetrics {
  const solvableByProd = solveWithProductionRules(size, arrows);
  const dag = verifyWithIndependentDag(size, arrows);
  const dirCounts = [0, 0, 0, 0];
  for (const a of arrows) dirCounts[a.dir]++;
  const minDirCount = Math.min(...dirCounts);
  const maxDirCount = Math.max(...dirCounts);
  return {
    solvableByProd,
    solvableByDag: dag.solvable,
    solutionLength: dag.solutionOrder.length,
    waves: dag.waves,
    criticalChain: dag.criticalChain,
    initFree: dag.initFree,
    freePct: arrows.length > 0 ? Math.round((dag.initFree / arrows.length) * 100) : 100,
    densityPct: Math.round((arrows.length / (size * size)) * 100),
    minDirCount,
    maxDirSharePct: arrows.length > 0 ? Math.round((maxDirCount / arrows.length) * 100) : 100,
  };
}

function transformArrow(size: number, a: RawArrow, sym: number): RawArrow {
  let r = a.r;
  let c = a.c;
  let dir = a.dir;
  const flip = sym >= 4;
  const rot = sym % 4;
  if (flip) {
    c = size - 1 - c;
    if (dir === Direction.Left) dir = Direction.Right;
    else if (dir === Direction.Right) dir = Direction.Left;
  }
  for (let i = 0; i < rot; i++) {
    const nr = c;
    const nc = size - 1 - r;
    r = nr;
    c = nc;
    dir = ((dir + 1) % 4) as Direction;
  }
  return { r, c, dir };
}

function canonicalHash(size: number, arrows: RawArrow[]): string {
  let best = '';
  for (let sym = 0; sym < 8; sym++) {
    const encoded = arrows
      .map((a) => transformArrow(size, a, sym))
      .sort((x, y) => x.r - y.r || x.c - y.c || x.dir - y.dir)
      .map((a) => `${a.r},${a.c},${a.dir}`)
      .join(';');
    const key = `${size}|${encoded}`;
    if (!best || key < best) best = key;
  }
  return best;
}

function toFeatureSet(arrows: RawArrow[]): Set<string> {
  return new Set(arrows.map((a) => `${a.r},${a.c},${a.dir}`));
}

function jaccard(a: Set<string>, b: Set<string>): number {
  let inter = 0;
  for (const k of a) if (b.has(k)) inter++;
  const union = a.size + b.size - inter;
  return union === 0 ? 0 : inter / union;
}

function maxSymmetrySimilarity(size: number, arrows: RawArrow[], existingSets: Array<{ size: number; features: Set<string> }>): number {
  let maxSim = 0;
  const sameSize = existingSets.filter((e) => e.size === size);
  if (sameSize.length === 0) return 0;
  const myFeatures = toFeatureSet(arrows);
  for (const ex of sameSize) {
    const sim = jaccard(myFeatures, ex.features);
    if (sim > maxSim) maxSim = sim;
  }
  return maxSim;
}

function encodeCompactArrows(arrows: RawArrow[]): string {
  return arrows.map((a) => `${a.r}${a.c}${a.dir}`).join(',');
}

// Schedule for World 3 (Levels 101–150): varied sizes & archetypes with escalating difficulty
function getWorld3Spec(id: number): {
  size: number;
  targetArrows: number;
  archetype: Archetype;
  rewardCoins: number;
  parTimeSec: number;
} {
  const idx = id - 101; // 0..49
  const archetypes: Archetype[] = ['pinwheel', 'corridor', 'vault', 'spiral', 'fortress'];
  const archetype = archetypes[idx % archetypes.length];

  if (idx < 10) {
    // 101–110: 7x7 high-density tight traps
    const size = 7;
    const targetArrows = 34 + Math.min(10, Math.floor(idx * 1.1)); // 34..44
    return { size, targetArrows, archetype, rewardCoins: 68, parTimeSec: Math.round(targetArrows * 3.8) };
  }
  if (idx < 25) {
    // 111–125: 8x8 deep interlocking chains
    const size = 8;
    const targetArrows = 44 + Math.min(14, Math.floor((idx - 10) * 0.95)); // 44..58
    return { size, targetArrows, archetype, rewardCoins: 74, parTimeSec: Math.round(targetArrows * 3.9) };
  }
  if (idx < 38) {
    // 126–138: 9x9 complex labyrinths
    const size = 9;
    const targetArrows = 56 + Math.min(16, Math.floor((idx - 25) * 1.3)); // 56..72
    return { size, targetArrows, archetype, rewardCoins: 82, parTimeSec: Math.round(targetArrows * 4.0) };
  }
  // 139–150: 10x10 Mind Maze climaxes
  const size = 10;
  const targetArrows = 68 + Math.min(20, Math.floor((idx - 38) * 1.65)); // 68..88
  return { size, targetArrows, archetype, rewardCoins: 92, parTimeSec: Math.round(targetArrows * 4.1) };
}

function main() {
  const seenHashes = new Set<string>();
  const existingFeatures: Array<{ size: number; features: Set<string> }> = [];

  // Register ALL 100 original levels first so World 3 cannot duplicate or near-duplicate them!
  for (let id = 1; id <= 100; id++) {
    const lvl = getLevel(id);
    seenHashes.add(canonicalHash(lvl.size, lvl.arrows));
    existingFeatures.push({ size: lvl.size, features: toFeatureSet(lvl.arrows) });
  }

  const generated: Array<{
    id: number;
    size: number;
    archetype: Archetype;
    rewardCoins: number;
    parTimeSec: number;
    waves: number;
    criticalChain: number;
    initFree: number;
    encoded: string;
  }> = [];

  const auditRows: Array<Record<string, unknown>> = [];

  for (let id = 101; id <= 150; id++) {
    const spec = getWorld3Spec(id);
    let bestArrows: RawArrow[] = [];
    let bestMetrics: ValidationMetrics | null = null;
    let bestScore = -1e9;

    const maxTries = 28;
    for (let attempt = 0; attempt < maxTries; attempt++) {
      const seed = id * 15485863 + attempt * 32452843 + 9001;
      const cand = generateVeryHardCandidate(spec.size, spec.targetArrows, seed, spec.archetype);
      const minAcceptable = Math.max(Math.floor(spec.size * spec.size * 0.58), spec.targetArrows - 10);
      if (cand.length < minAcceptable) continue;

      const metrics = validateCandidate(spec.size, cand);
      if (!metrics.solvableByProd || !metrics.solvableByDag || metrics.solutionLength !== cand.length) {
        continue;
      }
      if (metrics.minDirCount < 3 || metrics.maxDirSharePct > 42) continue;

      const hash = canonicalHash(spec.size, cand);
      if (seenHashes.has(hash)) continue;
      if (maxSymmetrySimilarity(spec.size, cand, existingFeatures) >= 0.72) continue;

      // Score favors LOW initial free ratio, DEEP critical dependency chain, HIGH wave depth, and good arrow density
      const tightOpeningBonus = (40 - metrics.freePct) * 3.8;
      const chainBonus = metrics.criticalChain * 5.4;
      const waveBonus = metrics.waves * 4.8;
      const countShortfall = Math.max(0, spec.targetArrows - cand.length);
      const score = tightOpeningBonus + chainBonus + waveBonus - countShortfall * 4.0;

      if (score > bestScore) {
        bestScore = score;
        bestArrows = cand;
        bestMetrics = metrics;
      }

      // Accept early only when genuinely VERY HARD
      if (
        metrics.freePct <= 26 &&
        metrics.criticalChain >= spec.size + 2 &&
        metrics.waves >= spec.size + 1 &&
        cand.length >= spec.targetArrows - 6
      ) {
        break;
      }
    }

    if (!bestMetrics || bestArrows.length === 0) {
      throw new Error(`Failed to generate valid VERY HARD level ${id}`);
    }

    seenHashes.add(canonicalHash(spec.size, bestArrows));
    existingFeatures.push({ size: spec.size, features: toFeatureSet(bestArrows) });

    generated.push({
      id,
      size: spec.size,
      archetype: spec.archetype,
      rewardCoins: spec.rewardCoins,
      parTimeSec: spec.parTimeSec,
      waves: bestMetrics.waves,
      criticalChain: bestMetrics.criticalChain,
      initFree: bestMetrics.initFree,
      encoded: encodeCompactArrows(bestArrows),
    });

    auditRows.push({
      id,
      size: spec.size,
      arch: spec.archetype,
      n: bestArrows.length,
      dens: `${bestMetrics.densityPct}%`,
      open: `${bestMetrics.initFree} (${bestMetrics.freePct}%)`,
      waves: bestMetrics.waves,
      chain: bestMetrics.criticalChain,
    });
  }

  // Emit lazy-loaded World 3 module
  const outPath = path.resolve(process.cwd(), 'src/game/worlds/world3.ts');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const lines = [
    `/* AUTO-GENERATED & DUAL-SOLVER VERIFIED — World 3: Mind Maze (Levels 101–150) */`,
    `import { Direction, LevelDef } from '../types';`,
    ``,
    `interface CompactWorldLevel {`,
    `  id: number;`,
    `  size: number;`,
    `  archetype: string;`,
    `  rewardCoins: number;`,
    `  parTimeSec: number;`,
    `  waves: number;`,
    `  criticalChain: number;`,
    `  initFree: number;`,
    `  data: string; // comma-separated rcd triplets (0..9)`,
    `}`,
    ``,
    `const RAW_WORLD_3: CompactWorldLevel[] = [`,
    ...generated.map(
      (g) =>
        `  { id: ${g.id}, size: ${g.size}, archetype: '${g.archetype}', rewardCoins: ${g.rewardCoins}, parTimeSec: ${g.parTimeSec}, waves: ${g.waves}, criticalChain: ${g.criticalChain}, initFree: ${g.initFree}, data: '${g.encoded}' },`
    ),
    `];`,
    ``,
    `function decodeArrows(data: string): Array<{ r: number; c: number; dir: Direction }> {`,
    `  if (!data) return [];`,
    `  return data.split(',').map((tok) => ({`,
    `    r: Number(tok[0]),`,
    `    c: Number(tok[1]),`,
    `    dir: Number(tok[2]) as Direction,`,
    `  }));`,
    `}`,
    ``,
    `export const WORLD_3_LEVELS: LevelDef[] = RAW_WORLD_3.map((raw) => {`,
    `  const arrows = decodeArrows(raw.data);`,
    `  return {`,
    `    id: raw.id,`,
    `    size: raw.size,`,
    `    tier: 'very_hard',`,
    `    tierLabel: 'Very Hard',`,
    `    arrowCount: arrows.length,`,
    `    parMoves: arrows.length,`,
    `    parTimeSec: raw.parTimeSec,`,
    `    rewardCoins: raw.rewardCoins,`,
    `    arrows,`,
    `    worldId: 3,`,
    `    minMoves: arrows.length,`,
    `    dependencyDepth: raw.waves,`,
    `    criticalChain: raw.criticalChain,`,
    `    initialOpenCount: raw.initFree,`,
    `    archetype: raw.archetype,`,
    `  };`,
    `});`,
    ``,
  ];

  fs.writeFileSync(outPath, lines.join('\n'), 'utf8');
  console.log(`Generated ${generated.length} verified VERY HARD levels -> ${outPath}`);
  console.table(auditRows.filter((_, i) => i % 5 === 0 || i === auditRows.length - 1));

  const freePcts = generated.map((g) => Math.round((g.initFree / g.encoded.split(',').length) * 100));
  const wavesArr = generated.map((g) => g.waves);
  const chainsArr = generated.map((g) => g.criticalChain);
  console.log('SUMMARY:', {
    count: generated.length,
    minFreePct: Math.min(...freePcts),
    maxFreePct: Math.max(...freePcts),
    avgFreePct: Math.round(freePcts.reduce((a, b) => a + b, 0) / freePcts.length),
    minWaves: Math.min(...wavesArr),
    maxWaves: Math.max(...wavesArr),
    minChain: Math.min(...chainsArr),
    maxChain: Math.max(...chainsArr),
  });
}

main();
