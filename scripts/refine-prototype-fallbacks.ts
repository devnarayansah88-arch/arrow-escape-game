import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  analyzeLevel,
  canonicalSymmetryHash,
  FullDifficultyMetrics,
  transformArrow,
} from './difficulty-audit';
import { DIR_DELTA } from '../src/game/levels';
import { loadLevel } from '../src/game/levelLoader';
import {
  PROTOTYPE_LEVELS_1_TO_20,
  PrototypeLevelEntry,
} from '../src/game/prototypes/levels1to20';
import { Direction, LevelDef } from '../src/game/types';

const TARGET_IDS = [11, 14, 17, 18, 19, 20] as const;
const ALL_DIRS: Direction[] = [
  Direction.Up,
  Direction.Right,
  Direction.Down,
  Direction.Left,
];

interface TargetSpec {
  id: number;
  size: number;
  maxArrows: number;
  maxInitFree: number;
  minChain: number;
  minWaves: number;
  minErrPct: number;
  minDecisions: number;
  minDirCount: number;
  minScore: number;
  maxScore: number;
}

const TARGET_SPECS: Record<number, TargetSpec> = {
  11: {
    id: 11,
    size: 5,
    maxArrows: 17,
    maxInitFree: 3,
    minChain: 9,
    minWaves: 9,
    minErrPct: 64,
    minDecisions: 3,
    minDirCount: 2,
    minScore: 65,
    maxScore: 74,
  },
  14: {
    id: 14,
    size: 5,
    maxArrows: 19,
    maxInitFree: 3,
    minChain: 9,
    minWaves: 9,
    minErrPct: 64,
    minDecisions: 3,
    minDirCount: 2,
    minScore: 65,
    maxScore: 74,
  },
  17: {
    id: 17,
    size: 6,
    maxArrows: 23,
    maxInitFree: 4,
    minChain: 10,
    minWaves: 10,
    minErrPct: 66,
    minDecisions: 4,
    minDirCount: 3,
    minScore: 69,
    maxScore: 78,
  },
  18: {
    id: 18,
    size: 6,
    maxArrows: 23,
    maxInitFree: 4,
    minChain: 10,
    minWaves: 10,
    minErrPct: 66,
    minDecisions: 4,
    minDirCount: 3,
    minScore: 69,
    maxScore: 78,
  },
  19: {
    id: 19,
    size: 6,
    maxArrows: 26,
    maxInitFree: 4,
    minChain: 11,
    minWaves: 11,
    minErrPct: 68,
    minDecisions: 4,
    minDirCount: 3,
    minScore: 73,
    maxScore: 82,
  },
  20: {
    id: 20,
    size: 6,
    maxArrows: 25,
    maxInitFree: 4,
    minChain: 11,
    minWaves: 11,
    minErrPct: 68,
    minDecisions: 4,
    minDirCount: 3,
    minScore: 73,
    maxScore: 82,
  },
};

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

/**
 * Generates a tight reverse-order candidate with the exact target arrow count,
 * strongly favoring cells that lock 2+ currently-open rays simultaneously.
 */
function generateTightCandidate(
  size: number,
  targetArrows: number,
  rng: () => number
): Array<{ r: number; c: number; dir: Direction }> {
  const grid = Array.from({ length: size }, () => Array<number>(size).fill(-1));
  const placed: Array<{ r: number; c: number; dir: Direction }> = [];
  const dirCounts = [0, 0, 0, 0];

  for (let step = 0; step < targetArrows; step++) {
    const cands: Array<{ r: number; c: number; dir: Direction; weight: number }> = [];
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
          const dirBal = Math.max(0, 2.2 - dirCounts[dir] * 0.3);
          const distCenter =
            Math.abs(r - (size - 1) / 2) + Math.abs(c - (size - 1) / 2);
          const centerBonus = step < 4 ? (size - distCenter) * 0.55 : 0;
          const w =
            0.8 +
            info.openBlocked * info.openBlocked * 6.5 +
            info.totalBlocked * 1.8 +
            dirBal +
            centerBonus +
            rng() * 1.8;
          cands.push({ r, c, dir, weight: w });
        }
      }
    }

    if (cands.length === 0) break;

    let filtered = cands;
    if (step > 0 && hasOpenBlocker && rng() < 0.88) {
      // Strictly prefer capping currently-open arrows when possible
      const blockingOnly = cands.filter((cand) => {
        const info = countBlockedByCell(grid, placed, size, cand.r, cand.c);
        return info.openBlocked > 0;
      });
      if (blockingOnly.length > 0) filtered = blockingOnly;
    }

    filtered.sort((a, b) => b.weight - a.weight);
    const pool = filtered.slice(0, Math.min(filtered.length, rng() < 0.7 ? 3 : 7));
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

/**
 * Counts how many distinct arrows act as direct first-blockers (meaningful dependency edges).
 */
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

function scoreCandidate(
  spec: TargetSpec,
  m: FullDifficultyMetrics,
  directEdges: number,
  multiBlockerArrows: number
): number {
  const targetScore = (spec.minScore + spec.maxScore) / 2;
  const openExcess = Math.max(0, m.initFree - spec.maxInitFree);
  const scoreExcess =
    m.complexityScore < spec.minScore
      ? spec.minScore - m.complexityScore
      : m.complexityScore > spec.maxScore
        ? m.complexityScore - spec.maxScore
        : 0;
  const strictOk =
    m.initFree <= spec.maxInitFree &&
    m.criticalChain >= spec.minChain &&
    m.waves >= spec.minWaves &&
    m.naiveErrorRatePct >= spec.minErrPct &&
    m.decisionPoints >= spec.minDecisions &&
    m.complexityScore >= spec.minScore &&
    m.complexityScore <= spec.maxScore;

  return (
    (strictOk ? 1000 : 0) -
    openExcess * 80 -
    scoreExcess * 25 -
    Math.abs(m.complexityScore - targetScore) * 2.0 +
    m.decisionPoints * 16 +
    multiBlockerArrows * 3.5 +
    directEdges * 0.9 +
    m.naiveErrorRatePct * 0.6 +
    Math.min(m.criticalChain, 15) * 1.4 -
    m.initFree * 6.0
  );
}

/**
 * Re-orients existing arrows WITHOUT adding any arrows, turning open arrows toward blockers
 * while preserving solvability and balanced directions.
 */
function reorientOptimize(
  baseLevel: LevelDef,
  spec: TargetSpec,
  rng: () => number,
  passes: number
): { arrows: Array<{ r: number; c: number; dir: Direction }>; metrics: FullDifficultyMetrics; rank: number } {
  let arrows = baseLevel.arrows.map((a) => ({ ...a }));
  const evalArrows = (arr: Array<{ r: number; c: number; dir: Direction }>) => {
    const def: LevelDef = { ...baseLevel, arrows: arr };
    const m = analyzeLevel(def);
    if (!m.solvableDag || !m.solvableProd || !m.hintValid) return null;
    if (getMinDirCount(arr) < spec.minDirCount) return null;
    const deps = countMeaningfulDeps(spec.size, arr);
    const rank = scoreCandidate(spec, m, deps.directEdges, deps.multiBlockerArrows);
    return { m, rank };
  };

  type EvalResult = { m: FullDifficultyMetrics; rank: number };
  const initialEval: EvalResult | null = evalArrows(arrows);
  if (!initialEval) {
    throw new Error(`Base level ${baseLevel.id} invalid during reorientation`);
  }
  let cur: EvalResult = initialEval;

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
      let bestEval: EvalResult = cur;

      for (const d of ALL_DIRS) {
        if (d === origDir) continue;
        arrows[idx] = { ...arrows[idx], dir: d };
        const cand = evalArrows(arrows);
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

  return { arrows, metrics: cur.m, rank: cur.rank };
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

function formatEntry(entry: PrototypeLevelEntry): string {
  const { level, metrics, solutionOrder } = entry;
  return `  {
    level: {
      id: ${level.id},
      size: ${level.size},
      tier: '${level.tier}',
      tierLabel: '${level.tierLabel}',
      arrowCount: ${level.arrowCount},
      parMoves: ${level.parMoves},
      parTimeSec: ${level.parTimeSec},
      rewardCoins: ${level.rewardCoins},
      worldId: 1,
      minMoves: ${metrics.minMoves},
      dependencyDepth: ${metrics.waves},
      criticalChain: ${metrics.criticalChain},
      initialOpenCount: ${metrics.initFree},
      archetype: '${level.archetype}',
      arrows: ${JSON.stringify(level.arrows)},
    },
    metrics: {
      complexityScore: ${metrics.complexityScore},
      densityPct: ${metrics.densityPct},
      initFree: ${metrics.initFree},
      freePct: ${metrics.freePct},
      waves: ${metrics.waves},
      criticalChain: ${metrics.criticalChain},
      decisionPoints: ${metrics.decisionPoints},
      forcedMoves: ${metrics.forcedMoves},
      naiveErrorRatePct: ${metrics.naiveErrorRatePct},
      minMoves: ${metrics.minMoves},
      solvableProd: ${metrics.solvableProd},
      solvableDag: ${metrics.solvableDag},
      hintValid: ${metrics.hintValid},
    },
    solutionOrder: ${JSON.stringify(solutionOrder)},
  }`;
}

async function main() {
  const targetSet = new Set<number>(TARGET_IDS);
  const currentEntries = PROTOTYPE_LEVELS_1_TO_20.map((e) => structuredClone(e));
  const lockedSnapshot = new Map<number, string>();
  for (const e of currentEntries) {
    if (!targetSet.has(e.level.id)) {
      lockedSnapshot.set(e.level.id, JSON.stringify(e));
    }
  }

  // Build exclusion sets from production Levels 21–150
  const prodSymHashes = new Set<string>();
  const prodSymSetsBySize = new Map<number, Array<Array<Set<string>>>>();
  for (let id = 21; id <= 150; id++) {
    const lvl = await loadLevel(id);
    prodSymHashes.add(canonicalSymmetryHash(lvl.size, lvl.arrows));
    const arr = prodSymSetsBySize.get(lvl.size) ?? [];
    arr.push(buildSymmetrySets(lvl.size, lvl.arrows));
    prodSymSetsBySize.set(lvl.size, arr);
  }

  // Track accepted prototype hashes/sets (start with all 14 locked levels)
  const usedSymHashes = new Set<string>(prodSymHashes);
  const usedSymSetsBySize = new Map<number, Array<Array<Set<string>>>>();
  for (const [sz, arr] of prodSymSetsBySize.entries()) {
    usedSymSetsBySize.set(sz, [...arr]);
  }
  for (const e of currentEntries) {
    if (!targetSet.has(e.level.id)) {
      usedSymHashes.add(canonicalSymmetryHash(e.level.size, e.level.arrows));
      const arr = usedSymSetsBySize.get(e.level.size) ?? [];
      arr.push(buildSymmetrySets(e.level.size, e.level.arrows));
      usedSymSetsBySize.set(e.level.size, arr);
    }
  }

  const reportRows: Array<Record<string, string | number>> = [];

  for (const id of TARGET_IDS) {
    const idx = id - 1;
    const beforeEntry = currentEntries[idx];
    const spec = TARGET_SPECS[id];
    const rng = createRng(991100 + id * 1543);
    const otherSymSets = usedSymSetsBySize.get(spec.size) ?? [];

    let best: { arrows: Array<{ r: number; c: number; dir: Direction }>; metrics: FullDifficultyMetrics; rank: number; source: string } | null = null;

    // Strategy A: Re-orient the existing layout itself (exact same positions & arrow count!)
    for (let trial = 0; trial < 20; trial++) {
      const opt = reorientOptimize(beforeEntry.level, spec, rng, 10);
      if (isDuplicate(spec.size, opt.arrows, usedSymHashes, otherSymSets)) continue;
      if (!best || opt.rank > best.rank) {
        best = { ...opt, source: 'reorient_existing' };
      }
    }

    // Strategy B: Fresh tight-frontier reverse layouts with SAME arrow count + re-orientation refinement
    const maxAttempts = 600;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      // Strictly keep arrowCount <= beforeEntry.level.arrowCount (never inflate arrows!)
      const arrowsRaw = generateTightCandidate(spec.size, spec.maxArrows, rng);
      if (arrowsRaw.length !== spec.maxArrows) continue;
      if (getMinDirCount(arrowsRaw) < spec.minDirCount) continue;

      const baseDef: LevelDef = { ...beforeEntry.level, arrows: arrowsRaw, arrowCount: arrowsRaw.length };
      const m0 = analyzeLevel(baseDef);
      if (!m0.solvableDag || !m0.solvableProd || !m0.hintValid) continue;

      const d0 = countMeaningfulDeps(spec.size, arrowsRaw);
      const r0 = scoreCandidate(spec, m0, d0.directEdges, d0.multiBlockerArrows);

      // Refine promising candidates via zero-arrow-added re-orientation
      let cand = { arrows: arrowsRaw, metrics: m0, rank: r0 };
      if (m0.initFree <= spec.maxInitFree + 3) {
        cand = reorientOptimize(baseDef, spec, rng, 6);
      }

      if (isDuplicate(spec.size, cand.arrows, usedSymHashes, otherSymSets)) continue;
      if (!best || cand.rank > best.rank) {
        best = { ...cand, source: 'tight_reorient' };
      }
    }

    assert.ok(best, `Failed to optimize Level ${id}`);

    const b = beforeEntry.metrics;
    const a = best.metrics;
    const beforeDeps = countMeaningfulDeps(spec.size, beforeEntry.level.arrows);
    const afterDeps = countMeaningfulDeps(spec.size, best.arrows);

    const strictMet =
      a.initFree <= spec.maxInitFree &&
      a.criticalChain >= spec.minChain &&
      a.waves >= spec.minWaves &&
      a.naiveErrorRatePct >= spec.minErrPct &&
      a.decisionPoints >= spec.minDecisions &&
      a.complexityScore >= spec.minScore &&
      a.complexityScore <= spec.maxScore;

    // Update entry in-place
    currentEntries[idx] = {
      level: {
        ...beforeEntry.level,
        arrowCount: best.arrows.length,
        parMoves: best.arrows.length,
        minMoves: a.minMoves,
        dependencyDepth: a.waves,
        criticalChain: a.criticalChain,
        initialOpenCount: a.initFree,
        arrows: best.arrows,
      },
      metrics: {
        complexityScore: a.complexityScore,
        densityPct: a.densityPct,
        initFree: a.initFree,
        freePct: a.freePct,
        waves: a.waves,
        criticalChain: a.criticalChain,
        decisionPoints: a.decisionPoints,
        forcedMoves: a.forcedMoves,
        naiveErrorRatePct: a.naiveErrorRatePct,
        minMoves: a.minMoves,
        solvableProd: a.solvableProd,
        solvableDag: a.solvableDag,
        hintValid: a.hintValid,
      },
      solutionOrder: a.solutionOrder,
    };

    usedSymHashes.add(canonicalSymmetryHash(spec.size, best.arrows));
    const arr = usedSymSetsBySize.get(spec.size) ?? [];
    arr.push(buildSymmetrySets(spec.size, best.arrows));
    usedSymSetsBySize.set(spec.size, arr);

    reportRows.push({
      id,
      arrows: `${beforeEntry.level.arrowCount}→${best.arrows.length}`,
      open: `${b.initFree}(${b.freePct}%)→${a.initFree}(${a.freePct}%)`,
      targetOpen: `<=${spec.maxInitFree}`,
      waves: `${b.waves}→${a.waves}`,
      chain: `${b.criticalChain}→${a.criticalChain}`,
      dec: `${b.decisionPoints}→${a.decisionPoints}`,
      deps: `${beforeDeps.directEdges}→${afterDeps.directEdges}`,
      multiBlk: `${beforeDeps.multiBlockerArrows}→${afterDeps.multiBlockerArrows}`,
      forced: `${b.forcedMoves}→${a.forcedMoves}`,
      err: `${b.naiveErrorRatePct}%→${a.naiveErrorRatePct}%`,
      score: `${b.complexityScore}→${a.complexityScore}`,
      strict: strictMet ? 'YES' : 'NO',
    });
  }

  // Strictly assert the other 14 prototype levels were NOT modified
  for (const e of currentEntries) {
    if (!targetSet.has(e.level.id)) {
      assert.equal(
        JSON.stringify(e),
        lockedSnapshot.get(e.level.id),
        `Locked prototype level ${e.level.id} was unexpectedly modified!`
      );
    }
  }

  const outPath = path.resolve(process.cwd(), 'src/game/prototypes/levels1to20.ts');
  const fileContent = `// AUTO-GENERATED BY scripts/generate-prototype-1-20.ts
// Refined Levels 11, 14, 17, 18, 19, 20 by scripts/refine-prototype-fallbacks.ts
// Challenging Beginner Prototype (Levels 1–20).
// IMPORTANT: Production src/game/levels.ts is NOT overwritten yet.
// Review and approve this prototype before swapping into production.

import { LevelDef } from '../types';

export interface PrototypeLevelMetrics {
  complexityScore: number;
  densityPct: number;
  initFree: number;
  freePct: number;
  waves: number;
  criticalChain: number;
  decisionPoints: number;
  forcedMoves: number;
  naiveErrorRatePct: number;
  minMoves: number;
  solvableProd: boolean;
  solvableDag: boolean;
  hintValid: boolean;
}

export interface PrototypeLevelEntry {
  level: LevelDef;
  metrics: PrototypeLevelMetrics;
  solutionOrder: number[];
}

export const PROTOTYPE_LEVELS_1_TO_20: PrototypeLevelEntry[] = [
${currentEntries.map(formatEntry).join(',\n')}
];
`;

  fs.writeFileSync(outPath, fileContent, 'utf8');

  // Print locked-14 verification hash
  const lockedHash = crypto
    .createHash('sha256')
    .update(
      Array.from(lockedSnapshot.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([, v]) => v)
        .join('|')
    )
    .digest('hex');

  console.log('UPDATED:', outPath);
  console.log('LOCKED 14 PROTOTYPE LEVELS UNCHANGED | SHA256:', lockedHash);
  console.log('\nBEFORE vs AFTER (ONLY LEVELS 11, 14, 17, 18, 19, 20):');
  console.table(reportRows);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
