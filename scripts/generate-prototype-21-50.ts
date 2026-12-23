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
import { DifficultyTier, Direction, LevelDef } from '../src/game/types';

const ALL_DIRS: Direction[] = [
  Direction.Up,
  Direction.Right,
  Direction.Down,
  Direction.Left,
];

type ArchetypeName =
  | 'cross_ray_labyrinth'
  | 'outer_ring_vault'
  | 'diagonal_shear_matrix'
  | 'dual_chamber_lock'
  | 'spiral_pinwheel'
  | 'keystone_cascade';

const ARCHETYPES: ArchetypeName[] = [
  'cross_ray_labyrinth',
  'outer_ring_vault',
  'diagonal_shear_matrix',
  'dual_chamber_lock',
  'spiral_pinwheel',
  'keystone_cascade',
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
  archetype: ArchetypeName;
  rewardCoins: number;
  parTimeSec: number;
}

function getSpec(id: number): LevelSpec {
  const idx = id - 21;
  const archetype = ARCHETYPES[idx % ARCHETYPES.length];

  if (id <= 30) {
    // Hard: 6x6, 25..28 arrows (balanced 69–78% density)
    const arrows = 25 + Math.floor(((id - 21) / 9) * 3); // 25..28
    const progress = (id - 21) / 9;
    return {
      id,
      size: 6,
      tier: 'hard',
      tierLabel: 'Hard',
      arrows,
      maxInitFree: 3,
      minWaves: 11,
      minChain: 11,
      minDecisions: 7,
      minErrPct: 68,
      minDirCount: 4,
      minScore: Math.round(76 + progress * 4), // 76..80
      maxScore: Math.round(82 + progress * 4), // 82..86
      archetype,
      rewardCoins: 46 + (id - 21) * 2,
      parTimeSec: 115 + (arrows - 25) * 6,
    };
  }

  if (id <= 40) {
    // Very Hard: 7x7, 31..36 arrows (balanced 63–73% density)
    const arrows = 31 + Math.floor(((id - 31) / 9) * 5); // 31..36
    const progress = (id - 31) / 9;
    return {
      id,
      size: 7,
      tier: 'very_hard',
      tierLabel: 'Very Hard',
      arrows,
      maxInitFree: 4,
      minWaves: 13,
      minChain: 13,
      minDecisions: 8,
      minErrPct: 72,
      minDirCount: 5,
      minScore: Math.round(82 + progress * 4), // 82..86
      maxScore: Math.round(88 + progress * 4), // 88..92
      archetype,
      rewardCoins: 65 + (id - 31) * 2,
      parTimeSec: 140 + (arrows - 31) * 6,
    };
  }

  // Expert: 8x8, 38..44 arrows (balanced 59–69% density)
  const arrows = 38 + Math.floor(((id - 41) / 9) * 6); // 38..44
  const progress = (id - 41) / 9;
  return {
    id,
    size: 8,
    tier: 'expert',
    tierLabel: 'Expert',
    arrows,
    maxInitFree: 4,
    minWaves: 15,
    minChain: 15,
    minDecisions: 9,
    minErrPct: 75,
    minDirCount: 6,
    minScore: Math.round(86 + progress * 4), // 86..90
    maxScore: Math.round(92 + progress * 4), // 92..96
    archetype,
    rewardCoins: 85 + (id - 41) * 3,
    parTimeSec: 170 + (arrows - 38) * 6,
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
  archetype: ArchetypeName,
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
    case 'cross_ray_labyrinth':
      return Math.abs(r - mid) <= 0.7 || Math.abs(c - mid) <= 0.7 ? 2.4 : 0;
    case 'outer_ring_vault':
      if (stepRatio < 0.45) return distEdge >= 1 ? 2.5 : -0.8;
      return distEdge === 0 ? 2.8 : 0;
    case 'diagonal_shear_matrix':
      return (r + c) % 2 === 0 || Math.abs(r - c) <= 1 ? 2.0 : 0;
    case 'dual_chamber_lock':
      if (Math.abs(c - mid) <= 0.6) return stepRatio > 0.35 ? 2.6 : 0.6;
      return Math.abs(c - mid) >= 1.2 ? 1.4 : 0;
    case 'spiral_pinwheel': {
      // Favor tangential directions around the center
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
      return dir === tangentDir ? 2.8 : 0.2;
    }
    case 'keystone_cascade':
      return stepRatio < 0.3 ? (size - distCenter) * 0.9 : distEdge === 0 ? 1.6 : 0.4;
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
          const dirBal = Math.max(0, 2.4 - dirCounts[dir] * 0.25);
          const arch = archetypeBias(archetype, size, r, c, dir, stepRatio);
          const w = Math.max(
            0.2,
            0.8 +
              info.openBlocked * info.openBlocked * 6.0 +
              info.totalBlocked * 1.9 +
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
    if (step > 0 && hasOpenBlocker && rng() < 0.85) {
      const blockers = cands.filter((x) => x.openBlk > 0);
      if (blockers.length > 0) poolSource = blockers;
    }

    poolSource.sort((a, b) => b.weight - a.weight);
    const pool = poolSource.slice(0, Math.min(poolSource.length, rng() < 0.68 ? 3 : 7));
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

function scoreCandidate(
  spec: LevelSpec,
  m: FullDifficultyMetrics,
  directEdges: number,
  multiBlockerArrows: number
): number {
  const targetScore = (spec.minScore + spec.maxScore) / 2;
  const openExcess = Math.max(0, m.initFree - spec.maxInitFree);
  const waveShort = Math.max(0, spec.minWaves - m.waves);
  const chainShort = Math.max(0, spec.minChain - m.criticalChain);
  const decShort = Math.max(0, spec.minDecisions - m.decisionPoints);
  const errShort = Math.max(0, spec.minErrPct - m.naiveErrorRatePct);
  const scoreExcess =
    m.complexityScore < spec.minScore
      ? spec.minScore - m.complexityScore
      : m.complexityScore > spec.maxScore
        ? m.complexityScore - spec.maxScore
        : 0;

  const strictOk =
    openExcess === 0 &&
    waveShort === 0 &&
    chainShort === 0 &&
    decShort === 0 &&
    errShort === 0 &&
    scoreExcess === 0;

  return (
    (strictOk ? 2000 : 0) -
    openExcess * 110 -
    waveShort * 65 -
    chainShort * 65 -
    decShort * 45 -
    errShort * 14 -
    scoreExcess * 25 -
    Math.abs(m.complexityScore - targetScore) * 2.5 +
    m.decisionPoints * 12 +
    multiBlockerArrows * 3.0 +
    directEdges * 0.7 +
    m.naiveErrorRatePct * 0.5 +
    Math.min(m.criticalChain, 18) * 1.4 -
    m.initFree * 6.0
  );
}

type EvalResult = { m: FullDifficultyMetrics; rank: number; directEdges: number; multiBlockerArrows: number };

function reorientOptimize(
  baseLevel: LevelDef,
  spec: LevelSpec,
  rng: () => number,
  passes: number
): { arrows: Array<{ r: number; c: number; dir: Direction }>; metrics: FullDifficultyMetrics; rank: number; directEdges: number; multiBlockerArrows: number } {
  const arrows = baseLevel.arrows.map((a) => ({ ...a }));
  const evalArrows = (arr: Array<{ r: number; c: number; dir: Direction }>): EvalResult | null => {
    const def: LevelDef = { ...baseLevel, arrows: arr };
    const m = analyzeLevel(def);
    if (!m.solvableDag || !m.solvableProd || !m.hintValid) return null;
    if (getMinDirCount(arr) < spec.minDirCount) return null;
    const deps = countMeaningfulDeps(spec.size, arr);
    const rank = scoreCandidate(spec, m, deps.directEdges, deps.multiBlockerArrows);
    return { m, rank, directEdges: deps.directEdges, multiBlockerArrows: deps.multiBlockerArrows };
  };

  const initEval: EvalResult | null = evalArrows(arrows);
  if (!initEval) {
    throw new Error(`Invalid base layout for Level ${spec.id}`);
  }
  let cur: EvalResult = initEval;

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

  return {
    arrows,
    metrics: cur.m,
    rank: cur.rank,
    directEdges: cur.directEdges,
    multiBlockerArrows: cur.multiBlockerArrows,
  };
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
  strictMet: boolean;
}

async function main() {
  // Build duplicate exclusion sets from ALL untouched live levels (1–20, 51–100, 101–150)
  const usedSymHashes = new Set<string>();
  const usedSymSetsBySize = new Map<number, Array<Array<Set<string>>>>();
  const before21to50: FullDifficultyMetrics[] = [];

  for (let id = 1; id <= 150; id++) {
    const lvl = await loadLevel(id);
    if (id >= 21 && id <= 50) {
      before21to50.push(analyzeLevel(lvl));
    } else {
      usedSymHashes.add(canonicalSymmetryHash(lvl.size, lvl.arrows));
      const arr = usedSymSetsBySize.get(lvl.size) ?? [];
      arr.push(buildSymmetrySets(lvl.size, lvl.arrows));
      usedSymSetsBySize.set(lvl.size, arr);
    }
  }

  const built: BuiltEntry[] = [];
  let fallbackCount = 0;

  for (let id = 21; id <= 50; id++) {
    const spec = getSpec(id);
    const rng = createRng(20262150 + id * 104729);
    const otherSymSets = usedSymSetsBySize.get(spec.size) ?? [];

    let best: BuiltEntry | null = null;
    let bestRank = -1e9;

    const maxAttempts = id <= 30 ? 220 : id <= 40 ? 200 : 180;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const arrowsRaw = generateCandidate(spec, rng);
      if (arrowsRaw.length !== spec.arrows) continue;
      if (getMinDirCount(arrowsRaw) < spec.minDirCount) continue;

      const baseDef: LevelDef = {
        id,
        size: spec.size,
        tier: spec.tier,
        tierLabel: spec.tierLabel,
        arrowCount: arrowsRaw.length,
        parMoves: arrowsRaw.length,
        parTimeSec: spec.parTimeSec,
        rewardCoins: spec.rewardCoins,
        worldId: 1,
        archetype: spec.archetype,
        arrows: arrowsRaw,
      };

      const m0 = analyzeLevel(baseDef);
      if (!m0.solvableDag || !m0.solvableProd || !m0.hintValid) continue;

      const opt =
        m0.initFree <= spec.maxInitFree + 10 && m0.waves >= spec.minWaves - 3
          ? reorientOptimize(baseDef, spec, rng, 8)
          : (() => {
              const d = countMeaningfulDeps(spec.size, arrowsRaw);
              return {
                arrows: arrowsRaw,
                metrics: m0,
                rank: scoreCandidate(spec, m0, d.directEdges, d.multiBlockerArrows),
                directEdges: d.directEdges,
                multiBlockerArrows: d.multiBlockerArrows,
              };
            })();

      if (isDuplicate(spec.size, opt.arrows, usedSymHashes, otherSymSets)) continue;

      const m = opt.metrics;
      const strictMet =
        m.initFree <= spec.maxInitFree &&
        m.waves >= spec.minWaves &&
        m.criticalChain >= spec.minChain &&
        m.decisionPoints >= spec.minDecisions &&
        m.naiveErrorRatePct >= spec.minErrPct &&
        m.complexityScore >= spec.minScore &&
        m.complexityScore <= spec.maxScore;

      if (opt.rank > bestRank) {
        bestRank = opt.rank;
        best = {
          level: {
            ...baseDef,
            minMoves: m.minMoves,
            dependencyDepth: m.waves,
            criticalChain: m.criticalChain,
            initialOpenCount: m.initFree,
            arrows: opt.arrows,
          },
          metrics: m,
          directEdges: opt.directEdges,
          multiBlockerArrows: opt.multiBlockerArrows,
          strictMet,
        };
        if (strictMet && attempt >= 40) break;
      }
    }

    if (!best) {
      throw new Error(`Failed to generate prototype level ${id}`);
    }
    if (!best.strictMet) {
      fallbackCount++;
      console.warn(
        `[WARN] L${id} (${spec.tierLabel}) best fallback: open=${best.metrics.initFree}(<=${spec.maxInitFree}) waves=${best.metrics.waves}(>=${spec.minWaves}) dec=${best.metrics.decisionPoints}(>=${spec.minDecisions}) err=${best.metrics.naiveErrorRatePct}%(>=${spec.minErrPct}%) score=${best.metrics.complexityScore}(${spec.minScore}..${spec.maxScore})`
      );
    }

    built.push(best);
    usedSymHashes.add(canonicalSymmetryHash(best.level.size, best.level.arrows));
    const arr = usedSymSetsBySize.get(best.level.size) ?? [];
    arr.push(buildSymmetrySets(best.level.size, best.level.arrows));
    usedSymSetsBySize.set(best.level.size, arr);
  }

  const outPath = path.resolve(process.cwd(), 'src/game/prototypes/levels21to50.ts');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });

  const entriesCode = built
    .map(({ level, metrics, directEdges, multiBlockerArrows, strictMet }) => `  {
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
      directEdges: ${directEdges},
      multiBlockerArrows: ${multiBlockerArrows},
      minMoves: ${metrics.minMoves},
      solvableProd: ${metrics.solvableProd},
      solvableDag: ${metrics.solvableDag},
      hintValid: ${metrics.hintValid},
      strictMet: ${strictMet},
    },
    solutionOrder: ${JSON.stringify(metrics.solutionOrder)},
  }`)
    .join(',\n');

  const content = `// AUTO-GENERATED BY scripts/generate-prototype-21-50.ts
// Prototype Levels 21–50: Hard (21–30), Very Hard (31–40), Expert (41–50).
// IMPORTANT: Production src/game/levels.ts is NOT modified yet.

import { LevelDef } from '../types';

export interface Prototype21to50Metrics {
  complexityScore: number;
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
  minMoves: number;
  solvableProd: boolean;
  solvableDag: boolean;
  hintValid: boolean;
  strictMet: boolean;
}

export interface Prototype21to50Entry {
  level: LevelDef;
  metrics: Prototype21to50Metrics;
  solutionOrder: number[];
}

export const PROTOTYPE_LEVELS_21_TO_50: Prototype21to50Entry[] = [
${entriesCode}
];
`;

  fs.writeFileSync(outPath, content, 'utf8');

  console.log('\nPROTOTYPE WRITTEN:', outPath, '| fallbacks:', fallbackCount);
  console.log('\nLEVELS 21–50 DETAIL:');
  console.table(
    built.map(({ level, metrics, directEdges, multiBlockerArrows, strictMet }, i) => {
      const b = before21to50[i];
      return {
        id: level.id,
        tier: level.tierLabel,
        grid: `${b.size}→${level.size}`,
        arrows: `${b.totalArrows}→${level.arrowCount}`,
        dens: `${metrics.densityPct}%`,
        open: `${b.initFree}(${b.freePct}%)→${metrics.initFree}(${metrics.freePct}%)`,
        waves: `${b.waves}→${metrics.waves}`,
        chain: `${b.criticalChain}→${metrics.criticalChain}`,
        dec: `${b.decisionPoints}→${metrics.decisionPoints}`,
        deps: directEdges,
        multiBlk: multiBlockerArrows,
        err: `${b.naiveErrorRatePct}%→${metrics.naiveErrorRatePct}%`,
        score: `${b.complexityScore}→${metrics.complexityScore}`,
        arch: level.archetype,
        strict: strictMet ? 'YES' : 'NO',
      };
    })
  );

  const avg = (arr: number[]) => +(arr.reduce((s, x) => s + x, 0) / Math.max(1, arr.length)).toFixed(1);
  const summarize = (label: string, list: BuiltEntry[]) => ({
    band: label,
    count: list.length,
    avgScore: avg(list.map((x) => x.metrics.complexityScore)),
    minScore: Math.min(...list.map((x) => x.metrics.complexityScore)),
    maxScore: Math.max(...list.map((x) => x.metrics.complexityScore)),
    avgFreePct: avg(list.map((x) => x.metrics.freePct)) + '%',
    avgWaves: avg(list.map((x) => x.metrics.waves)),
    avgChain: avg(list.map((x) => x.metrics.criticalChain)),
    avgDec: avg(list.map((x) => x.metrics.decisionPoints)),
    avgErr: avg(list.map((x) => x.metrics.naiveErrorRatePct)) + '%',
    strictPass: list.filter((x) => x.strictMet).length + '/' + list.length,
  });

  console.log('\nBAND SUMMARY:');
  console.table([
    summarize('21–30 Hard', built.slice(0, 10)),
    summarize('31–40 Very Hard', built.slice(10, 20)),
    summarize('41–50 Expert', built.slice(20, 30)),
    summarize('21–50 Total', built),
  ]);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
