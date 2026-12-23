import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import {
  analyzeLevel,
  canonicalSymmetryHash,
  FullDifficultyMetrics,
  transformArrow,
} from './difficulty-audit';
import { DIR_DELTA } from '../src/game/levels';
import { loadLevel } from '../src/game/levelLoader';
import { DifficultyTier, Direction, LevelDef } from '../src/game/types';

const ALL_DIRS: Direction[] = [
  Direction.Up,
  Direction.Right,
  Direction.Down,
  Direction.Left,
];

type MasterArchetype =
  | 'interlocking_chambers'
  | 'narrow_corridor_gauntlet'
  | 'layered_spiral_core'
  | 'cross_ray_mesh'
  | 'twin_vault_bridge'
  | 'cascade_fortress'
  | 'offset_shear_lattice'
  | 'hidden_key_labyrinth';

const ARCHETYPES: MasterArchetype[] = [
  'interlocking_chambers',
  'narrow_corridor_gauntlet',
  'layered_spiral_core',
  'cross_ray_mesh',
  'twin_vault_bridge',
  'cascade_fortress',
  'offset_shear_lattice',
  'hidden_key_labyrinth',
];

interface LevelSpec {
  id: number;
  size: number;
  tier: DifficultyTier;
  tierLabel: string;
  arrows: number;
  maxInitFree: number;
  minWaves: number;
  minChain: number;
  minDecisions: number;
  minErrPct: number;
  minDirCount: number;
  minScore: number;
  maxScore: number;
  archetype: MasterArchetype;
  rewardCoins: number;
  parTimeSec: number;
}

function getSpec(id: number): LevelSpec {
  const idx = id - 51;
  const archetype = ARCHETYPES[idx % ARCHETYPES.length];

  if (id <= 60) {
    // Advanced Expert: 8x8, 44..48 arrows (69–75% density)
    const arrows = 44 + Math.floor(((id - 51) / 9) * 4);
    return {
      id,
      size: 8,
      tier: 'expert',
      tierLabel: 'Advanced Expert',
      arrows,
      maxInitFree: 3,
      minWaves: 18,
      minChain: 18,
      minDecisions: 16,
      minErrPct: 80,
      minDirCount: 7,
      minScore: 94,
      maxScore: 99,
      archetype,
      rewardCoins: 100 + (id - 51) * 3,
      parTimeSec: 195 + (arrows - 44) * 6,
    };
  }

  if (id <= 70) {
    // Master: 9x9, 50..56 arrows (62–69% density)
    const arrows = 50 + Math.floor(((id - 61) / 9) * 6);
    return {
      id,
      size: 9,
      tier: 'very_hard',
      tierLabel: 'Master',
      arrows,
      maxInitFree: 3,
      minWaves: 20,
      minChain: 20,
      minDecisions: 18,
      minErrPct: 82,
      minDirCount: 8,
      minScore: 96,
      maxScore: 100,
      archetype,
      rewardCoins: 130 + (id - 61) * 4,
      parTimeSec: 230 + (arrows - 50) * 6,
    };
  }

  // Grandmaster: 10x10, 58..66 arrows (58–66% density)
  const arrows = 58 + Math.floor(((id - 71) / 9) * 8);
  return {
    id,
    size: 10,
    tier: 'very_hard',
    tierLabel: 'Grandmaster',
    arrows,
    maxInitFree: 3,
    minWaves: 22,
    minChain: 22,
    minDecisions: 20,
    minErrPct: 84,
    minDirCount: 9,
    minScore: 97,
    maxScore: 100,
    archetype,
    rewardCoins: 170 + (id - 71) * 5,
    parTimeSec: 270 + (arrows - 58) * 6,
  };
}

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

function getMinDirCount(arrows: Array<{ r: number; c: number; dir: Direction }>): number {
  const counts = [0, 0, 0, 0];
  for (const a of arrows) counts[a.dir]++;
  return Math.min(...counts);
}

function buildSymmetrySets(
  size: number,
  arrows: Array<{ r: number; c: number; dir: Direction }>
): Array<Set<string>> {
  const sets: Array<Set<string>> = [];
  for (let s = 0; s < 8; s++) {
    const st = new Set<string>();
    for (const a of arrows) {
      const t = transformArrow(size, a, s);
      st.add(`${t.r},${t.c},${t.dir}`);
    }
    sets.push(st);
  }
  return sets;
}

function maxSymmetryJaccard(setA: Set<string>, symSetsB: Array<Set<string>>): number {
  let best = 0;
  for (const sb of symSetsB) {
    let inter = 0;
    for (const k of setA) {
      if (sb.has(k)) inter++;
    }
    const union = setA.size + sb.size - inter;
    const j = union > 0 ? inter / union : 0;
    if (j > best) best = j;
  }
  return best;
}

function isRayClear(
  grid: number[][],
  size: number,
  r: number,
  c: number,
  dir: Direction
): boolean {
  const { r: dr, c: dc } = DIR_DELTA[dir];
  let nr = r + dr;
  let nc = c + dc;
  while (nr >= 0 && nr < size && nc >= 0 && nc < size) {
    if (grid[nr][nc] !== -1) return false;
    nr += dr;
    nc += dc;
  }
  return true;
}

function countBlockedByCell(
  grid: number[][],
  placed: Array<{ r: number; c: number; dir: Direction }>,
  size: number,
  r: number,
  c: number
): { openBlocked: number; totalBlocked: number } {
  let openBlocked = 0;
  let totalBlocked = 0;
  for (let d = 0; d < 4; d++) {
    const dir = d as Direction;
    const { r: dr, c: dc } = DIR_DELTA[dir];
    let nr = r - dr;
    let nc = c - dc;
    let seenBlockerBetween = false;
    while (nr >= 0 && nr < size && nc >= 0 && nc < size) {
      const idx = grid[nr][nc];
      if (idx !== -1) {
        if (placed[idx].dir === dir) {
          totalBlocked++;
          if (!seenBlockerBetween) openBlocked++;
        }
        seenBlockerBetween = true;
      }
      nr -= dr;
      nc -= dc;
    }
  }
  return { openBlocked, totalBlocked };
}

function archetypeBias(
  archetype: MasterArchetype,
  size: number,
  r: number,
  c: number,
  dir: Direction,
  stepRatio: number
): number {
  const mid = (size - 1) / 2;
  const distEdge = Math.min(r, c, size - 1 - r, size - 1 - c);
  const distCenter = Math.abs(r - mid) + Math.abs(c - mid);

  switch (archetype) {
    case 'interlocking_chambers':
      return Math.abs(r - mid) <= 0.8 || Math.abs(c - mid) <= 0.8
        ? stepRatio > 0.3 ? 2.8 : 0.7
        : 1.2;
    case 'narrow_corridor_gauntlet':
      return r % 2 === 0 || c % 2 === 0 ? 1.8 : 0.4;
    case 'layered_spiral_core': {
      const dr = r - mid;
      const dc = c - mid;
      const tangentDir =
        Math.abs(dr) >= Math.abs(dc)
          ? dr < 0
            ? Direction.Right
            : Direction.Left
          : dc > 0
            ? Direction.Down
            : Direction.Up;
      return (dir === tangentDir ? 2.6 : 0.2) + (stepRatio < 0.35 ? (size - distCenter) * 0.4 : 0);
    }
    case 'cross_ray_mesh':
      return Math.abs(r - mid) <= 1.1 || Math.abs(c - mid) <= 1.1 ? 2.2 : 0.3;
    case 'twin_vault_bridge':
      return Math.abs(c - mid) <= 0.7
        ? stepRatio > 0.4 ? 3.0 : 0.3
        : 1.3;
    case 'cascade_fortress':
      return stepRatio < 0.45 ? (distEdge >= 1 ? 2.4 : -0.6) : distEdge <= 1 ? 2.4 : 0.3;
    case 'offset_shear_lattice':
      return (r + c) % 2 === 0 ? 2.1 : 0.3;
    case 'hidden_key_labyrinth':
      return stepRatio < 0.25 ? (size - distCenter) * 0.8 : distEdge === 0 ? 1.8 : 0.6;
  }
}

function generateCandidate(
  spec: LevelSpec,
  rng: () => number
): Array<{ r: number; c: number; dir: Direction }> {
  const { size, arrows: targetArrows, archetype } = spec;
  const grid = Array.from({ length: size }, () => Array<number>(size).fill(-1));
  const placed: Array<{ r: number; c: number; dir: Direction }> = [];
  const dirCounts = [0, 0, 0, 0];

  for (let step = 0; step < targetArrows; step++) {
    const stepRatio = step / Math.max(1, targetArrows - 1);
    const cands: Array<{ r: number; c: number; dir: Direction; weight: number; openBlk: number }> = [];
    let hasOpenBlocker = false;

    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (grid[r][c] !== -1) continue;
        const info =
          step === 0
            ? { openBlocked: 0, totalBlocked: 0 }
            : countBlockedByCell(grid, placed, size, r, c);
        if (info.openBlocked > 0) hasOpenBlocker = true;

        for (const dir of ALL_DIRS) {
          if (!isRayClear(grid, size, r, c, dir)) continue;
          const dirBal = Math.max(0, 2.8 - dirCounts[dir] * 0.22);
          const arch = archetypeBias(archetype, size, r, c, dir, stepRatio);
          const w = Math.max(
            0.2,
            0.8 +
              info.openBlocked * info.openBlocked * 6.5 +
              info.totalBlocked * 2.0 +
              dirBal +
              arch +
              rng() * 1.9
          );
          cands.push({ r, c, dir, weight: w, openBlk: info.openBlocked });
        }
      }
    }

    if (cands.length === 0) break;

    let poolSource = cands;
    if (step > 0 && hasOpenBlocker && rng() < 0.88) {
      const blockers = cands.filter((x) => x.openBlk > 0);
      if (blockers.length > 0) poolSource = blockers;
    }

    poolSource.sort((a, b) => b.weight - a.weight);
    const pool = poolSource.slice(0, Math.min(poolSource.length, rng() < 0.7 ? 3 : 6));
    const totalW = pool.reduce((s, x) => s + x.weight, 0);
    let pick = rng() * totalW;
    let chosen = pool[0];
    for (const c of pool) {
      pick -= c.weight;
      if (pick <= 0) {
        chosen = c;
        break;
      }
    }

    grid[chosen.r][chosen.c] = placed.length;
    placed.push({ r: chosen.r, c: chosen.c, dir: chosen.dir });
    dirCounts[chosen.dir]++;
  }

  for (let i = placed.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = placed[i];
    placed[i] = placed[j];
    placed[j] = tmp;
  }
  return placed;
}

function countMeaningfulDeps(
  size: number,
  arrows: Array<{ r: number; c: number; dir: Direction }>
): { directEdges: number; multiBlockerArrows: number } {
  const grid = Array.from({ length: size }, () => Array<number>(size).fill(-1));
  arrows.forEach((a, i) => {
    grid[a.r][a.c] = i;
  });
  let directEdges = 0;
  let multiBlockerArrows = 0;
  for (let i = 0; i < arrows.length; i++) {
    const a = arrows[i];
    const { r: dr, c: dc } = DIR_DELTA[a.dir];
    let nr = a.r + dr;
    let nc = a.c + dc;
    let count = 0;
    while (nr >= 0 && nr < size && nc >= 0 && nc < size) {
      if (grid[nr][nc] !== -1) count++;
      nr += dr;
      nc += dc;
    }
    directEdges += count;
    if (count >= 2) multiBlockerArrows++;
  }
  return { directEdges, multiBlockerArrows };
}

/**
 * Uncapped difficulty rating for Master / Grandmaster bands above the 0–100 complexityScore cap.
 */
function computeMasterRating(
  m: FullDifficultyMetrics,
  directEdges: number,
  multiBlockerArrows: number
): number {
  return +(
    m.waves * 2.2 +
    m.criticalChain * 2.2 +
    m.decisionPoints * 2.0 +
    (100 - m.freePct) * 0.6 +
    m.naiveErrorRatePct * 0.5 +
    multiBlockerArrows * 0.8 +
    directEdges * 0.08
  ).toFixed(1);
}

/**
 * Fast independent DAG/Kahn check for inner reorientation loop (final chosen levels are
 * always cross-checked by the full official analyzeLevel() raycast + DAG dual solver).
 */
function fastDagEval(
  size: number,
  arrows: Array<{ r: number; c: number; dir: Direction }>
): {
  solvable: boolean;
  initFree: number;
  freePct: number;
  waves: number;
  criticalChain: number;
  decisionPoints: number;
  forcedMoves: number;
  naiveErrorRatePct: number;
  directEdges: number;
  multiBlockerArrows: number;
  complexityScore: number;
} | null {
  const n = arrows.length;
  const grid = Array.from({ length: size }, () => Array<number>(size).fill(-1));
  for (let i = 0; i < n; i++) grid[arrows[i].r][arrows[i].c] = i;

  const adj: number[][] = Array.from({ length: n }, () => []);
  const indeg = new Int16Array(n);
  let directEdges = 0;
  let multiBlockerArrows = 0;

  for (let i = 0; i < n; i++) {
    const a = arrows[i];
    const { r: dr, c: dc } = DIR_DELTA[a.dir];
    let nr = a.r + dr;
    let nc = a.c + dc;
    let cnt = 0;
    while (nr >= 0 && nr < size && nc >= 0 && nc < size) {
      const b = grid[nr][nc];
      if (b !== -1) {
        adj[b].push(i);
        indeg[i]++;
        cnt++;
      }
      nr += dr;
      nc += dc;
    }
    directEdges += cnt;
    if (cnt >= 2) multiBlockerArrows++;
  }

  let frontier: number[] = [];
  for (let i = 0; i < n; i++) {
    if (indeg[i] === 0) frontier.push(i);
  }
  const initFree = frontier.length;
  if (initFree === 0) return null;

  const depth = new Int16Array(n);
  depth.fill(1);
  let waves = 0;
  let forcedMoves = 0;
  let decisionPoints = 0;
  let visited = 0;

  // Also estimate naive error rate in O(n) via greedy pop
  const indegSim = Int16Array.from(indeg);
  let rem = n;
  let freeNow = initFree;
  let blockedSum = 0;
  const simQueue = frontier.slice();
  let head = 0;
  while (head < simQueue.length) {
    const u = simQueue[head++];
    blockedSum += (rem - freeNow) / rem;
    rem--;
    freeNow--;
    for (const v of adj[u]) {
      indegSim[v]--;
      if (indegSim[v] === 0) {
        simQueue.push(v);
        freeNow++;
      }
    }
  }
  if (rem !== 0) return null;

  while (frontier.length > 0) {
    waves++;
    if (frontier.length === 1) forcedMoves++;
    if (frontier.length >= 2) {
      const sigs = new Set<number>();
      for (const u of frontier) sigs.add(adj[u].length);
      if (sigs.size > 1) decisionPoints++;
    }
    const next: number[] = [];
    for (const u of frontier) {
      visited++;
      for (const v of adj[u]) {
        if (depth[u] + 1 > depth[v]) depth[v] = depth[u] + 1;
        indeg[v]--;
        if (indeg[v] === 0) next.push(v);
      }
    }
    frontier = next;
  }
  if (visited !== n) return null;

  let criticalChain = 0;
  for (let i = 0; i < n; i++) if (depth[i] > criticalChain) criticalChain = depth[i];

  const naiveErrorRatePct = Math.round((blockedSum / n) * 100);
  const freePct = Math.round((initFree / n) * 100);
  const densityPct = Math.round((n / (size * size)) * 100);

  const tightOpeningScore = Math.max(0, Math.min(25, ((65 - freePct) / 50) * 25));
  const chainScore = Math.max(0, Math.min(25, (criticalChain / 18) * 25));
  const waveScore = Math.max(0, Math.min(15, (waves / 18) * 15));
  const errorScore = Math.max(0, Math.min(20, (naiveErrorRatePct / 82) * 20));
  const decisionScore = Math.max(0, Math.min(10, (decisionPoints / 8) * 10));
  const densityScore = Math.max(0, Math.min(5, ((densityPct - 35) / 50) * 5));
  const complexityScore = Math.round(
    Math.max(1, Math.min(100, tightOpeningScore + chainScore + waveScore + errorScore + decisionScore + densityScore))
  );

  return {
    solvable: true,
    initFree,
    freePct,
    waves,
    criticalChain,
    decisionPoints,
    forcedMoves,
    naiveErrorRatePct,
    directEdges,
    multiBlockerArrows,
    complexityScore,
  };
}

function scoreFast(
  spec: LevelSpec,
  f: NonNullable<ReturnType<typeof fastDagEval>>
): number {
  const openExcess = Math.max(0, f.initFree - spec.maxInitFree);
  const waveShort = Math.max(0, spec.minWaves - f.waves);
  const chainShort = Math.max(0, spec.minChain - f.criticalChain);
  const decShort = Math.max(0, spec.minDecisions - f.decisionPoints);
  const errShort = Math.max(0, spec.minErrPct - f.naiveErrorRatePct);
  const scoreExcess =
    f.complexityScore < spec.minScore
      ? spec.minScore - f.complexityScore
      : f.complexityScore > spec.maxScore
        ? f.complexityScore - spec.maxScore
        : 0;

  const strictOk =
    openExcess === 0 &&
    waveShort === 0 &&
    chainShort === 0 &&
    decShort === 0 &&
    errShort === 0 &&
    scoreExcess === 0;

  return (
    (strictOk ? 5000 : 0) -
    openExcess * 150 -
    waveShort * 90 -
    chainShort * 90 -
    decShort * 70 -
    errShort * 35 -
    scoreExcess * 40 +
    f.decisionPoints * 12 +
    f.multiBlockerArrows * 3.2 +
    f.directEdges * 0.45 +
    f.naiveErrorRatePct * 1.4 +
    Math.min(f.criticalChain, 28) * 1.8 -
    f.initFree * 8.0
  );
}

type FastResult = {
  f: NonNullable<ReturnType<typeof fastDagEval>>;
  rank: number;
};

function reorientFast(
  baseArrows: Array<{ r: number; c: number; dir: Direction }>,
  spec: LevelSpec,
  rng: () => number,
  passes: number
): { arrows: Array<{ r: number; c: number; dir: Direction }>; rank: number } | null {
  const arrows = baseArrows.map((a) => ({ ...a }));
  const evalFn = (arr: Array<{ r: number; c: number; dir: Direction }>): FastResult | null => {
    if (getMinDirCount(arr) < spec.minDirCount) return null;
    const f = fastDagEval(spec.size, arr);
    if (!f) return null;
    return { f, rank: scoreFast(spec, f) };
  };

  const initEval = evalFn(arrows);
  if (!initEval) return null;
  let cur: FastResult = initEval;

  for (let p = 0; p < passes; p++) {
    let improved = false;
    const order = arrows.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }

    for (const idx of order) {
      const origDir = arrows[idx].dir;
      let bestDir = origDir;
      let bestEval: FastResult = cur;
      for (const d of ALL_DIRS) {
        if (d === origDir) continue;
        arrows[idx] = { ...arrows[idx], dir: d };
        const cand = evalFn(arrows);
        if (cand && cand.rank > bestEval.rank + 0.01) {
          bestEval = cand;
          bestDir = d;
        }
      }
      arrows[idx] = { ...arrows[idx], dir: bestDir };
      if (bestDir !== origDir) {
        cur = bestEval;
        improved = true;
      }
    }
    if (!improved) break;
  }

  return { arrows, rank: cur.rank };
}

function isDuplicate(
  size: number,
  arrows: Array<{ r: number; c: number; dir: Direction }>,
  otherSymHashes: Set<string>,
  otherSymSets: Array<Array<Set<string>>>
): boolean {
  const h = canonicalSymmetryHash(size, arrows);
  if (otherSymHashes.has(h)) return true;
  const baseSet = new Set(arrows.map((a) => `${a.r},${a.c},${a.dir}`));
  for (const symSets of otherSymSets) {
    if (maxSymmetryJaccard(baseSet, symSets) >= 0.72) return true;
  }
  return false;
}

interface BuiltEntry {
  level: LevelDef;
  metrics: FullDifficultyMetrics;
  directEdges: number;
  multiBlockerArrows: number;
  masterRating: number;
  solverMs: number;
  strictMet: boolean;
}

async function main() {
  const usedSymHashes = new Set<string>();
  const usedSymSetsBySize = new Map<number, Array<Array<Set<string>>>>();
  const prod41to50: Array<{ m: FullDifficultyMetrics; directEdges: number; multiBlockerArrows: number; masterRating: number }> = [];

  for (let id = 1; id <= 150; id++) {
    const lvl = await loadLevel(id);
    if (id >= 41 && id <= 50) {
      const m = analyzeLevel(lvl);
      const d = countMeaningfulDeps(lvl.size, lvl.arrows);
      prod41to50.push({
        m,
        directEdges: d.directEdges,
        multiBlockerArrows: d.multiBlockerArrows,
        masterRating: computeMasterRating(m, d.directEdges, d.multiBlockerArrows),
      });
    }
    usedSymHashes.add(canonicalSymmetryHash(lvl.size, lvl.arrows));
    const arr = usedSymSetsBySize.get(lvl.size) ?? [];
    arr.push(buildSymmetrySets(lvl.size, lvl.arrows));
    usedSymSetsBySize.set(lvl.size, arr);
  }

  const built: BuiltEntry[] = [];
  let fallbacks = 0;

  for (let id = 51; id <= 80; id++) {
    const spec = getSpec(id);
    const rng = createRng(20265180 + id * 1299709);
    const otherSymSets = usedSymSetsBySize.get(spec.size) ?? [];

    let best: BuiltEntry | null = null;
    let bestRank = -1e9;

    const maxAttempts = id <= 60 ? 220 : id <= 70 ? 180 : 150;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const arrowsRaw = generateCandidate(spec, rng);
      if (arrowsRaw.length !== spec.arrows) continue;
      if (getMinDirCount(arrowsRaw) < spec.minDirCount) continue;

      const opt = reorientFast(arrowsRaw, spec, rng, id <= 60 ? 7 : 6);
      if (!opt) continue;
      if (isDuplicate(spec.size, opt.arrows, usedSymHashes, otherSymSets)) continue;

      const candidateDef: LevelDef = {
        id,
        size: spec.size,
        tier: spec.tier,
        tierLabel: spec.tierLabel,
        arrowCount: opt.arrows.length,
        parMoves: opt.arrows.length,
        parTimeSec: spec.parTimeSec,
        rewardCoins: spec.rewardCoins,
        worldId: 2,
        archetype: spec.archetype,
        arrows: opt.arrows,
      };

      // Cross-check with full official dual solver (production raycast + DAG + hint)
      const t0 = performance.now();
      const m = analyzeLevel(candidateDef);
      const solverMs = +(performance.now() - t0).toFixed(2);
      if (!m.solvableProd || !m.solvableDag || !m.hintValid) continue;

      const d = countMeaningfulDeps(spec.size, opt.arrows);
      const masterRating = computeMasterRating(m, d.directEdges, d.multiBlockerArrows);

      const strictMet =
        m.initFree <= spec.maxInitFree &&
        m.waves >= spec.minWaves &&
        m.criticalChain >= spec.minChain &&
        m.decisionPoints >= spec.minDecisions &&
        m.naiveErrorRatePct >= spec.minErrPct &&
        m.complexityScore >= spec.minScore &&
        m.complexityScore <= spec.maxScore;

      const rank = (strictMet ? 5000 : 0) + opt.rank + masterRating * 0.5;
      if (rank > bestRank) {
        bestRank = rank;
        best = {
          level: {
            ...candidateDef,
            minMoves: m.minMoves,
            dependencyDepth: m.waves,
            criticalChain: m.criticalChain,
            initialOpenCount: m.initFree,
          },
          metrics: m,
          directEdges: d.directEdges,
          multiBlockerArrows: d.multiBlockerArrows,
          masterRating,
          solverMs,
          strictMet,
        };
        if (strictMet && attempt >= 18) break;
      }
    }

    if (!best) {
      throw new Error(`Failed to generate prototype level ${id}`);
    }
    if (!best.strictMet) {
      fallbacks++;
      console.warn(
        `[WARN] L${id} (${spec.tierLabel}) fallback: open=${best.metrics.initFree}(<=${spec.maxInitFree}) waves=${best.metrics.waves}(>=${spec.minWaves}) dec=${best.metrics.decisionPoints}(>=${spec.minDecisions}) err=${best.metrics.naiveErrorRatePct}%(>=${spec.minErrPct}%) score=${best.metrics.complexityScore}(${spec.minScore}..${spec.maxScore})`
      );
    }

    built.push(best);
    usedSymHashes.add(canonicalSymmetryHash(best.level.size, best.level.arrows));
    const arr = usedSymSetsBySize.get(best.level.size) ?? [];
    arr.push(buildSymmetrySets(best.level.size, best.level.arrows));
    usedSymSetsBySize.set(best.level.size, arr);
  }

  const outPath = path.resolve(process.cwd(), 'src/game/prototypes/levels51to80.ts');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });

  const entriesCode = built
    .map(
      ({ level, metrics, directEdges, multiBlockerArrows, masterRating, solverMs, strictMet }) => `  {
    level: {
      id: ${level.id},
      size: ${level.size},
      tier: '${level.tier}',
      tierLabel: '${level.tierLabel}',
      arrowCount: ${level.arrowCount},
      parMoves: ${level.parMoves},
      parTimeSec: ${level.parTimeSec},
      rewardCoins: ${level.rewardCoins},
      worldId: 2,
      minMoves: ${metrics.minMoves},
      dependencyDepth: ${metrics.waves},
      criticalChain: ${metrics.criticalChain},
      initialOpenCount: ${metrics.initFree},
      archetype: '${level.archetype}',
      arrows: ${JSON.stringify(level.arrows)},
    },
    metrics: {
      complexityScore: ${metrics.complexityScore},
      masterRating: ${masterRating},
      densityPct: ${metrics.densityPct},
      initFree: ${metrics.initFree},
      freePct: ${metrics.freePct},
      waves: ${metrics.waves},
      criticalChain: ${metrics.criticalChain},
      decisionPoints: ${metrics.decisionPoints},
      forcedMoves: ${metrics.forcedMoves},
      naiveErrorRatePct: ${metrics.naiveErrorRatePct},
      directEdges: ${directEdges},
      multiBlockerArrows: ${multiBlockerArrows},
      solverMs: ${solverMs},
      minMoves: ${metrics.minMoves},
      solvableProd: ${metrics.solvableProd},
      solvableDag: ${metrics.solvableDag},
      hintValid: ${metrics.hintValid},
      strictMet: ${strictMet},
    },
    solutionOrder: ${JSON.stringify(metrics.solutionOrder)},
  }`
    )
    .join(',\n');

  const content = `// AUTO-GENERATED BY scripts/generate-prototype-51-80.ts
// Prototype Levels 51–80: Advanced Expert (51–60), Master (61–70), Grandmaster (71–80).
// IMPORTANT: Production src/game/levels.ts is NOT modified yet.

import { LevelDef } from '../types';

export interface Prototype51to80Metrics {
  complexityScore: number;
  masterRating: number;
  densityPct: number;
  initFree: number;
  freePct: number;
  waves: number;
  criticalChain: number;
  decisionPoints: number;
  forcedMoves: number;
  naiveErrorRatePct: number;
  directEdges: number;
  multiBlockerArrows: number;
  solverMs: number;
  minMoves: number;
  solvableProd: boolean;
  solvableDag: boolean;
  hintValid: boolean;
  strictMet: boolean;
}

export interface Prototype51to80Entry {
  level: LevelDef;
  metrics: Prototype51to80Metrics;
  solutionOrder: number[];
}

export const PROTOTYPE_LEVELS_51_TO_80: Prototype51to80Entry[] = [
${entriesCode}
];
`;

  fs.writeFileSync(outPath, content, 'utf8');

  console.log('\nPROTOTYPE WRITTEN:', outPath, '| fallbacks:', fallbacks);
  const avg = (arr: number[]) => +(arr.reduce((s, x) => s + x, 0) / Math.max(1, arr.length)).toFixed(1);
  const baseRow = {
    band: 'Prod 41–50 Expert',
    grid: '8×8',
    avgArrows: avg(prod41to50.map((x) => x.m.totalArrows)),
    avgDens: avg(prod41to50.map((x) => x.m.densityPct)) + '%',
    avgOpenPct: avg(prod41to50.map((x) => x.m.freePct)) + '%',
    avgChain: avg(prod41to50.map((x) => x.m.criticalChain)),
    avgDec: avg(prod41to50.map((x) => x.m.decisionPoints)),
    avgErr: avg(prod41to50.map((x) => x.m.naiveErrorRatePct)) + '%',
    avgScore: avg(prod41to50.map((x) => x.m.complexityScore)),
    avgMasterRating: avg(prod41to50.map((x) => x.masterRating)),
    strictPass: 'baseline',
  };
  const summarize = (label: string, grid: string, list: BuiltEntry[]) => ({
    band: label,
    grid,
    avgArrows: avg(list.map((x) => x.level.arrowCount)),
    avgDens: avg(list.map((x) => x.metrics.densityPct)) + '%',
    avgOpenPct: avg(list.map((x) => x.metrics.freePct)) + '%',
    avgChain: avg(list.map((x) => x.metrics.criticalChain)),
    avgDec: avg(list.map((x) => x.metrics.decisionPoints)),
    avgErr: avg(list.map((x) => x.metrics.naiveErrorRatePct)) + '%',
    avgScore: avg(list.map((x) => x.metrics.complexityScore)),
    avgMasterRating: avg(list.map((x) => x.masterRating)),
    strictPass: list.filter((x) => x.strictMet).length + '/' + list.length,
  });

  console.log('\nBAND COMPARISON vs PRODUCTION 41–50:');
  console.table([
    baseRow,
    summarize('51–60 Adv. Expert', '8×8', built.slice(0, 10)),
    summarize('61–70 Master', '9×9', built.slice(10, 20)),
    summarize('71–80 Grandmaster', '10×10', built.slice(20, 30)),
    summarize('51–80 Total', '8–10', built),
  ]);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
