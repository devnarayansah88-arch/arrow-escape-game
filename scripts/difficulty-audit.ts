import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  checkArrowPath,
  createTilesFromLevel,
  DIR_DELTA,
  findBestHint,
} from '../src/game/levels';
import { loadLevel } from '../src/game/levelLoader';
import { Direction, LevelDef } from '../src/game/types';

export interface FullDifficultyMetrics {
  id: number;
  worldId: number;
  size: number;
  tier: string;
  totalArrows: number;
  minMoves: number;
  densityPct: number;
  initFree: number;
  freePct: number;
  waves: number;
  criticalChain: number;
  decisionPoints: number;
  forcedMoves: number;
  naiveErrorRatePct: number;
  solverNodesVisited: number;
  complexityScore: number; // 0..100 human-oriented composite score
  solvableProd: boolean;
  solvableDag: boolean;
  hintValid: boolean;
  solutionOrder: number[];
}

export function transformArrow(
  size: number,
  a: { r: number; c: number; dir: Direction },
  sym: number
): { r: number; c: number; dir: Direction } {
  let { r, c, dir } = a;
  if (sym >= 4) {
    c = size - 1 - c;
    if (dir === Direction.Left) dir = Direction.Right;
    else if (dir === Direction.Right) dir = Direction.Left;
  }
  for (let i = 0; i < sym % 4; i++) {
    const nr = c;
    const nc = size - 1 - r;
    r = nr;
    c = nc;
    dir = ((dir + 1) % 4) as Direction;
  }
  return { r, c, dir };
}

export function canonicalSymmetryHash(
  size: number,
  arrows: Array<{ r: number; c: number; dir: Direction }>
): string {
  let best = '';
  for (let s = 0; s < 8; s++) {
    const key =
      `${size}|` +
      arrows
        .map((a) => transformArrow(size, a, s))
        .sort((x, y) => x.r - y.r || x.c - y.c || x.dir - y.dir)
        .map((a) => `${a.r},${a.c},${a.dir}`)
        .join(';');
    if (!best || key < best) best = key;
  }
  return best;
}

export function analyzeLevel(lvl: LevelDef): FullDifficultyMetrics {
  const n = lvl.arrows.length;
  const size = lvl.size;

  // 1. Independent DAG / Kahn topological analysis
  const grid = Array.from({ length: size }, () => Array<number>(size).fill(-1));
  let validGrid = true;
  for (let i = 0; i < n; i++) {
    const a = lvl.arrows[i];
    if (grid[a.r][a.c] !== -1) {
      validGrid = false;
      break;
    }
    grid[a.r][a.c] = i;
  }

  const adj: number[][] = Array.from({ length: n }, () => []);
  const indeg = new Array<number>(n).fill(0);
  const blockerCountPerArrow = new Array<number>(n).fill(0);

  if (validGrid) {
    for (let i = 0; i < n; i++) {
      const a = lvl.arrows[i];
      const { r: dr, c: dc } = DIR_DELTA[a.dir];
      let nr = a.r + dr;
      let nc = a.c + dc;
      while (nr >= 0 && nr < size && nc >= 0 && nc < size) {
        const b = grid[nr][nc];
        if (b !== -1) {
          adj[b].push(i);
          indeg[i]++;
          blockerCountPerArrow[i]++;
        }
        nr += dr;
        nc += dc;
      }
    }
  }

  const indegCopy = indeg.slice();
  let frontier: number[] = [];
  for (let i = 0; i < n; i++) {
    if (indegCopy[i] === 0) frontier.push(i);
  }
  const initFree = frontier.length;
  const depth = new Array<number>(n).fill(1);
  let waves = 0;
  let forcedMoves = 0;
  let decisionPoints = 0;
  let solverNodesVisited = 0;
  const order: number[] = [];

  while (frontier.length > 0) {
    waves++;
    if (frontier.length === 1) forcedMoves++;
    if (frontier.length >= 2) {
      // Count genuine decision points where different choices unlock different downstream arrows
      const unlockSignatures = new Set(frontier.map((u) => adj[u].length));
      if (unlockSignatures.size > 1) decisionPoints++;
    }

    const nextFrontier: number[] = [];
    for (const u of frontier) {
      solverNodesVisited++;
      order.push(u);
      for (const v of adj[u]) {
        if (depth[u] + 1 > depth[v]) depth[v] = depth[u] + 1;
        indegCopy[v]--;
        if (indegCopy[v] === 0) nextFrontier.push(v);
      }
    }
    frontier = nextFrontier;
  }

  const solvableDag = validGrid && order.length === n;
  const criticalChain = solvableDag ? depth.reduce((m, d) => Math.max(m, d), 0) : 0;

  // 2. Production raycast solver + hint check + naive random-tap error probability
  const tiles = createTilesFromLevel(lvl);
  const hint = findBestHint(tiles, size);
  const hintValid = Boolean(hint && checkArrowPath(hint, tiles, size).clear);

  let rem = tiles.length;
  let guard = tiles.length + 5;
  let blockedSum = 0;
  let steps = 0;
  while (rem > 0 && guard-- > 0) {
    let clearCount = 0;
    let pickIdx = -1;
    for (let i = 0; i < tiles.length; i++) {
      if (!tiles[i].removed && checkArrowPath(tiles[i], tiles, size).clear) {
        clearCount++;
        if (pickIdx === -1) pickIdx = i;
      }
    }
    if (pickIdx === -1) break;
    blockedSum += (rem - clearCount) / rem;
    steps++;
    tiles[pickIdx].removed = true;
    rem--;
  }
  const solvableProd = rem === 0;
  const naiveErrorRatePct = steps > 0 ? Math.round((blockedSum / steps) * 100) : 100;
  const freePct = n > 0 ? Math.round((initFree / n) * 100) : 100;
  const densityPct = Math.round((n / (size * size)) * 100);

  // 3. Human-oriented Difficulty Score (0..100):
  // Combines bottleneck opening, critical chain, wave depth, naive error rate, decision points, and density.
  // Intentionally does NOT treat arrow count/minMoves alone as difficulty.
  const tightOpeningScore = Math.max(0, Math.min(25, ((65 - freePct) / 50) * 25));
  const chainScore = Math.max(0, Math.min(25, (criticalChain / 18) * 25));
  const waveScore = Math.max(0, Math.min(15, (waves / 18) * 15));
  const errorScore = Math.max(0, Math.min(20, (naiveErrorRatePct / 82) * 20));
  const decisionScore = Math.max(0, Math.min(10, (decisionPoints / 8) * 10));
  const densityScore = Math.max(0, Math.min(5, ((densityPct - 35) / 50) * 5));
  const complexityScore = Math.round(
    Math.max(
      1,
      Math.min(100, tightOpeningScore + chainScore + waveScore + errorScore + decisionScore + densityScore)
    )
  );

  return {
    id: lvl.id,
    worldId: lvl.worldId ?? (lvl.id <= 50 ? 1 : lvl.id <= 100 ? 2 : 3),
    size,
    tier: lvl.tier,
    totalArrows: n,
    minMoves: n,
    densityPct,
    initFree,
    freePct,
    waves,
    criticalChain,
    decisionPoints,
    forcedMoves,
    naiveErrorRatePct,
    solverNodesVisited,
    complexityScore,
    solvableProd,
    solvableDag,
    hintValid,
    solutionOrder: order,
  };
}

async function main() {
  const levels: LevelDef[] = [];
  const metricsList: FullDifficultyMetrics[] = [];
  const symHashes = new Set<string>();
  const duplicates: Array<{ id: number; reason: string }> = [];

  const sha = crypto.createHash('sha256');
  for (let id = 1; id <= 150; id++) {
    const lvl = await loadLevel(id);
    levels.push(lvl);
    sha.update(JSON.stringify({ id: lvl.id, size: lvl.size, arrows: lvl.arrows }));
    const m = analyzeLevel(lvl);
    metricsList.push(m);
    const h = canonicalSymmetryHash(lvl.size, lvl.arrows);
    if (symHashes.has(h)) duplicates.push({ id, reason: 'symmetry_dup' });
    symHashes.add(h);
  }
  const backupSha = sha.digest('hex');

  // Write backup snapshot of existing 150 levels so nothing is ever lost
  const backupPath = path.resolve(process.cwd(), 'backups/levels-1-150-backup.json');
  fs.mkdirSync(path.dirname(backupPath), { recursive: true });
  fs.writeFileSync(
    backupPath,
    JSON.stringify(
      {
        createdAt: new Date().toISOString(),
        totalLevels: levels.length,
        sha256: backupSha,
        levels,
      },
      null,
      2
    ),
    'utf8'
  );

  const summarize = (label: string, arr: FullDifficultyMetrics[]) => {
    const avg = (fn: (x: FullDifficultyMetrics) => number) =>
      +(arr.reduce((s, x) => s + fn(x), 0) / Math.max(1, arr.length)).toFixed(1);
    return {
      range: label,
      count: arr.length,
      avgScore: avg((x) => x.complexityScore),
      minScore: Math.min(...arr.map((x) => x.complexityScore)),
      maxScore: Math.max(...arr.map((x) => x.complexityScore)),
      avgFreePct: avg((x) => x.freePct),
      avgWaves: avg((x) => x.waves),
      avgChain: avg((x) => x.criticalChain),
      avgErrPct: avg((x) => x.naiveErrorRatePct),
      avgDecisions: avg((x) => x.decisionPoints),
      unsolvable: arr.filter((x) => !x.solvableProd || !x.solvableDag).length,
    };
  };

  console.log('BACKUP WRITTEN:', backupPath, '| SHA256:', backupSha);
  console.log('SYMMETRY DUPLICATES (1–150):', duplicates.length);
  console.table([
    summarize('1–20 (Current Easy)', metricsList.slice(0, 20)),
    summarize('21–50 (Current W1)', metricsList.slice(20, 50)),
    summarize('51–100 (Current W2)', metricsList.slice(50, 100)),
    summarize('101–150 (Current W3)', metricsList.slice(100, 150)),
  ]);

  console.log('\nCURRENT LEVELS 1–20 DETAIL:');
  console.table(
    metricsList.slice(0, 20).map((m) => ({
      id: m.id,
      size: m.size,
      n: m.totalArrows,
      dens: `${m.densityPct}%`,
      open: `${m.initFree} (${m.freePct}%)`,
      waves: m.waves,
      chain: m.criticalChain,
      dec: m.decisionPoints,
      forced: m.forcedMoves,
      err: `${m.naiveErrorRatePct}%`,
      score: m.complexityScore,
    }))
  );
}

// Run only when invoked directly
const isMain = process.argv[1]?.includes('difficulty-audit');
if (isMain) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
