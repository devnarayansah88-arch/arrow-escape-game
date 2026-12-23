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
import { Direction, LevelDef } from '../src/game/types';

const ALL_DIRS: Direction[] = [
  Direction.Up,
  Direction.Right,
  Direction.Down,
  Direction.Left,
];

interface PrototypeSpec {
  id: number;
  size: number;
  minArrows: number;
  maxArrows: number;
  maxInitFree: number;
  minChain: number;
  minWaves: number;
  minErrPct: number;
  minDecisions: number;
  minDirCount: number;
  minScore: number;
  maxScore: number;
  archetype: string;
  rewardCoins: number;
  parTimeSec: number;
}

function getSpec(id: number): PrototypeSpec {
  if (id === 1) {
    return {
      id,
      size: 4,
      minArrows: 9,
      maxArrows: 10,
      maxInitFree: 2,
      minChain: 6,
      minWaves: 6,
      minErrPct: 50,
      minDecisions: 1,
      minDirCount: 1,
      minScore: 54,
      maxScore: 61,
      archetype: 'guided_keyhole',
      rewardCoins: 24,
      parTimeSec: 45,
    };
  }
  if (id <= 3) {
    return {
      id,
      size: 4,
      minArrows: 10,
      maxArrows: 11,
      maxInitFree: 2,
      minChain: 6,
      minWaves: 6,
      minErrPct: 54,
      minDecisions: 1,
      minDirCount: 1,
      minScore: 56,
      maxScore: 63,
      archetype: 'tight_corner_lock',
      rewardCoins: 26,
      parTimeSec: 50,
    };
  }
  if (id <= 6) {
    return {
      id,
      size: 4,
      minArrows: 11,
      maxArrows: 12,
      maxInitFree: 2,
      minChain: 7,
      minWaves: 7,
      minErrPct: 58,
      minDecisions: 1,
      minDirCount: 2,
      minScore: 58,
      maxScore: 65,
      archetype: 'layered_pinwheel',
      rewardCoins: 28,
      parTimeSec: 55,
    };
  }
  if (id <= 10) {
    return {
      id,
      size: 5,
      minArrows: 15,
      maxArrows: 17,
      maxInitFree: 3,
      minChain: 8,
      minWaves: 8,
      minErrPct: 60,
      minDecisions: 2,
      minDirCount: 2,
      minScore: 62,
      maxScore: 70,
      archetype: 'dual_gate_weave',
      rewardCoins: 32,
      parTimeSec: 70,
    };
  }
  if (id <= 14) {
    return {
      id,
      size: 5,
      minArrows: 17,
      maxArrows: 19,
      maxInitFree: 3,
      minChain: 9,
      minWaves: 9,
      minErrPct: 64,
      minDecisions: 2,
      minDirCount: 2,
      minScore: 65,
      maxScore: 74,
      archetype: 'cross_ray_vault',
      rewardCoins: 36,
      parTimeSec: 80,
    };
  }
  if (id <= 18) {
    return {
      id,
      size: 6,
      minArrows: 22,
      maxArrows: 25,
      maxInitFree: 4,
      minChain: 10,
      minWaves: 10,
      minErrPct: 66,
      minDecisions: 3,
      minDirCount: 3,
      minScore: 69,
      maxScore: 78,
      archetype: 'nested_spiral_trap',
      rewardCoins: 42,
      parTimeSec: 95,
    };
  }
  return {
    id,
    size: 6,
    minArrows: 25,
    maxArrows: 27,
    maxInitFree: 4,
    minChain: 11,
    minWaves: 11,
    minErrPct: 68,
    minDecisions: 3,
    minDirCount: 3,
    minScore: 73,
    maxScore: 82,
    archetype: 'beginner_gauntlet',
    rewardCoins: 48,
    parTimeSec: 110,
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

function isRayClear(
  grid: Array<Array<number>>,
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
  grid: Array<Array<number>>,
  placed: Array<{ r: number; c: number; dir: Direction }>,
  size: number,
  r: number,
  c: number
): { openBlocked: number; totalBlocked: number; maxDownstream: number } {
  // Check in all 4 cardinal directions if an arrow points toward (r, c)
  let openBlocked = 0;
  let totalBlocked = 0;
  let maxDownstream = 0;

  for (let d = 0; d < 4; d++) {
    const dir = d as Direction;
    const { r: dr, c: dc } = DIR_DELTA[dir];
    // Walk opposite to dir: arrows along (-dr, -dc) pointing in `dir` hit (r, c)
    let nr = r - dr;
    let nc = c - dc;
    let seenBlockerBetween = false;
    while (nr >= 0 && nr < size && nc >= 0 && nc < size) {
      const idx = grid[nr][nc];
      if (idx !== -1) {
        if (placed[idx].dir === dir) {
          totalBlocked++;
          if (!seenBlockerBetween) openBlocked++;
          if (idx + 1 > maxDownstream) maxDownstream = idx + 1;
        }
        seenBlockerBetween = true;
      }
      nr -= dr;
      nc -= dc;
    }
  }
  return { openBlocked, totalBlocked, maxDownstream };
}

function generateReverseCandidate(
  size: number,
  targetArrows: number,
  rng: () => number,
  biasTightness: number
): Array<{ r: number; c: number; dir: Direction }> {
  const grid = Array.from({ length: size }, () => Array<number>(size).fill(-1));
  const placed: Array<{ r: number; c: number; dir: Direction }> = [];
  const dirCounts = [0, 0, 0, 0];

  for (let step = 0; step < targetArrows; step++) {
    const candidates: Array<{
      r: number;
      c: number;
      dir: Direction;
      weight: number;
    }> = [];

    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (grid[r][c] !== -1) continue;
        const blockInfo =
          step === 0
            ? { openBlocked: 0, totalBlocked: 0, maxDownstream: 0 }
            : countBlockedByCell(grid, placed, size, r, c);

        // Compute clear directions from (r, c)
        for (const dir of ALL_DIRS) {
          if (!isRayClear(grid, size, r, c, dir)) continue;

          // Score how strongly placing here creates dependency depth and tight openings
          const coverOpenBoost = blockInfo.openBlocked * (5.5 * biasTightness);
          const coverTotalBoost = blockInfo.totalBlocked * 1.4;
          const chainBoost =
            step > 0 && blockInfo.maxDownstream > 0
              ? (blockInfo.maxDownstream / Math.max(1, step)) * 2.2
              : 0;

          // Slight penalty for sitting right on the edge pointing directly out with 0 blockers
          const isTrivialEdge =
            step > 1 &&
            blockInfo.totalBlocked === 0 &&
            ((dir === Direction.Up && r === 0) ||
              (dir === Direction.Down && r === size - 1) ||
              (dir === Direction.Left && c === 0) ||
              (dir === Direction.Right && c === size - 1));

          // Balance directions gently so every level uses all 4 arrow directions
          const dirBalance = Math.max(0, 2.2 - dirCounts[dir] * 0.35);

          // Interior cells are richer blockers
          const distCenter =
            Math.abs(r - (size - 1) / 2) + Math.abs(c - (size - 1) / 2);
          const centerBonus = step < 3 ? (size - distCenter) * 0.65 : 0;

          const noise = rng() * 2.4;
          let weight =
            1.0 +
            coverOpenBoost +
            coverTotalBoost +
            chainBoost +
            dirBalance +
            centerBonus +
            noise;
          if (isTrivialEdge) weight *= 0.25;
          if (step > 0 && blockInfo.totalBlocked === 0) weight *= 0.35;

          candidates.push({ r, c, dir, weight: Math.max(0.05, weight) });
        }
      }
    }

    if (candidates.length === 0) break;

    // Top-K weighted selection keeps variety high while strongly favoring bottlenecks
    candidates.sort((a, b) => b.weight - a.weight);
    const poolSize = Math.min(candidates.length, rng() < 0.65 ? 4 : 10);
    const pool = candidates.slice(0, poolSize);
    const totalW = pool.reduce((s, x) => s + x.weight, 0);
    let pick = rng() * totalW;
    let chosen = pool[0];
    for (const cand of pool) {
      pick -= cand.weight;
      if (pick <= 0) {
        chosen = cand;
        break;
      }
    }

    grid[chosen.r][chosen.c] = placed.length;
    placed.push({ r: chosen.r, c: chosen.c, dir: chosen.dir });
    dirCounts[chosen.dir]++;
  }

  // Shuffle storage order so players cannot infer order from array index
  for (let i = placed.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = placed[i];
    placed[i] = placed[j];
    placed[j] = tmp;
  }

  return placed;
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

function maxSymmetryJaccard(
  setA: Set<string>,
  symSetsB: Array<Set<string>>
): number {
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

interface BuiltPrototype {
  level: LevelDef;
  metrics: FullDifficultyMetrics;
}

async function main() {
  // Load existing Levels 1-20 for BEFORE comparison and Levels 21-150 for duplicate exclusion
  const existing1to20Metrics: FullDifficultyMetrics[] = [];
  const usedSymHashes = new Set<string>();
  const existingSymSetsBySize = new Map<number, Array<Array<Set<string>>>>();

  for (let id = 1; id <= 150; id++) {
    const lvl = await loadLevel(id);
    if (id <= 20) {
      existing1to20Metrics.push(analyzeLevel(lvl));
    } else {
      usedSymHashes.add(canonicalSymmetryHash(lvl.size, lvl.arrows));
      const arr = existingSymSetsBySize.get(lvl.size) ?? [];
      arr.push(buildSymmetrySets(lvl.size, lvl.arrows));
      existingSymSetsBySize.set(lvl.size, arr);
    }
  }

  const built: BuiltPrototype[] = [];
  const protoSymHashes = new Set<string>();
  const protoSymSetsBySize = new Map<number, Array<Array<Set<string>>>>();

  for (let id = 1; id <= 20; id++) {
    const spec = getSpec(id);
    const rng = createRng(20261222 + id * 7919);

    let bestStrict: BuiltPrototype | null = null;
    let bestStrictRank = -1;
    let bestFallback: BuiltPrototype | null = null;
    let bestFallbackRank = -1;

    const maxAttempts = 2800;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const targetArrows =
        spec.minArrows +
        Math.floor(rng() * (spec.maxArrows - spec.minArrows + 1));
      const biasTightness = 0.65 + (attempt % 9) * 0.12;
      const arrows = generateReverseCandidate(
        spec.size,
        targetArrows,
        rng,
        biasTightness
      );
      if (arrows.length < spec.minArrows) continue;
      if (getMinDirCount(arrows) < spec.minDirCount) continue;

      const symHash = canonicalSymmetryHash(spec.size, arrows);
      if (usedSymHashes.has(symHash) || protoSymHashes.has(symHash)) continue;

      const candidateDef: LevelDef = {
        id,
        size: spec.size,
        tier: id <= 6 ? 'easy' : id <= 14 ? 'medium' : 'hard',
        tierLabel: id <= 6 ? 'Challenge I' : id <= 14 ? 'Challenge II' : 'Challenge III',
        arrowCount: arrows.length,
        parMoves: arrows.length,
        parTimeSec: spec.parTimeSec,
        rewardCoins: spec.rewardCoins,
        arrows,
        worldId: 1,
        archetype: spec.archetype,
      };

      const m = analyzeLevel(candidateDef);
      if (!m.solvableProd || !m.solvableDag || !m.hintValid) continue;

      // Reject near-duplicate patterns against both existing 21..150 and accepted prototype 1..20
      const baseSet = new Set(arrows.map((a) => `${a.r},${a.c},${a.dir}`));
      let tooSimilar = false;
      for (const otherSyms of existingSymSetsBySize.get(spec.size) ?? []) {
        if (maxSymmetryJaccard(baseSet, otherSyms) >= 0.72) {
          tooSimilar = true;
          break;
        }
      }
      if (tooSimilar) continue;
      for (const otherSyms of protoSymSetsBySize.get(spec.size) ?? []) {
        if (maxSymmetryJaccard(baseSet, otherSyms) >= 0.72) {
          tooSimilar = true;
          break;
        }
      }
      if (tooSimilar) continue;

      // Rank smoothly around band center: reward real decisions, deep chains, low openings without spikes
      const targetScore = (spec.minScore + spec.maxScore) / 2;
      const bandPenalty = Math.abs(m.complexityScore - targetScore) * 4.0;
      const rank =
        100 -
        bandPenalty +
        m.decisionPoints * 6.0 +
        Math.min(m.criticalChain, 14) * 1.1 +
        m.naiveErrorRatePct * 0.25 -
        m.initFree * 5.0;

      candidateDef.minMoves = m.minMoves;
      candidateDef.dependencyDepth = m.waves;
      candidateDef.criticalChain = m.criticalChain;
      candidateDef.initialOpenCount = m.initFree;

      if (rank > bestFallbackRank) {
        bestFallbackRank = rank;
        bestFallback = { level: candidateDef, metrics: m };
      }

      const meetsStrict =
        m.initFree <= spec.maxInitFree &&
        m.criticalChain >= spec.minChain &&
        m.waves >= spec.minWaves &&
        m.naiveErrorRatePct >= spec.minErrPct &&
        m.decisionPoints >= spec.minDecisions &&
        m.complexityScore >= spec.minScore &&
        m.complexityScore <= spec.maxScore;

      if (meetsStrict && rank > bestStrictRank) {
        bestStrictRank = rank;
        bestStrict = { level: candidateDef, metrics: m };
        if (attempt > 600 && bestStrict.metrics.decisionPoints >= spec.minDecisions + 1) {
          break;
        }
      }
    }

    const chosen = bestStrict ?? bestFallback;
    if (!chosen) {
      throw new Error(`Failed to generate prototype level ${id}`);
    }
    if (!bestStrict) {
      console.warn(
        `[WARN] Level ${id} used best fallback (score=${chosen.metrics.complexityScore}, open=${chosen.metrics.initFree}, chain=${chosen.metrics.criticalChain}, dec=${chosen.metrics.decisionPoints})`
      );
    }

    built.push(chosen);
    protoSymHashes.add(canonicalSymmetryHash(chosen.level.size, chosen.level.arrows));
    const arr = protoSymSetsBySize.get(chosen.level.size) ?? [];
    arr.push(buildSymmetrySets(chosen.level.size, chosen.level.arrows));
    protoSymSetsBySize.set(chosen.level.size, arr);
  }

  // Emit TypeScript module src/game/prototypes/levels1to20.ts
  const outPath = path.resolve(process.cwd(), 'src/game/prototypes/levels1to20.ts');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });

  const entriesCode = built
    .map(({ level, metrics }) => {
      const arrowsStr = JSON.stringify(level.arrows);
      const solStr = JSON.stringify(metrics.solutionOrder);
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
      arrows: ${arrowsStr},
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
    solutionOrder: ${solStr},
  }`;
    })
    .join(',\n');

  const fileContent = `// AUTO-GENERATED BY scripts/generate-prototype-1-20.ts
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
${entriesCode}
];
`;

  fs.writeFileSync(outPath, fileContent, 'utf8');

  // Print detailed BEFORE vs AFTER report
  console.log('\nPROTOTYPE WRITTEN:', outPath);
  console.log('\nBEFORE vs AFTER (LEVELS 1–20):');
  console.table(
    built.map(({ metrics: after }, idx) => {
      const before = existing1to20Metrics[idx];
      return {
        id: after.id,
        grid: `${before.size}→${after.size}`,
        arrows: `${before.totalArrows}→${after.totalArrows}`,
        dens: `${before.densityPct}%→${after.densityPct}%`,
        open: `${before.initFree}(${before.freePct}%)→${after.initFree}(${after.freePct}%)`,
        waves: `${before.waves}→${after.waves}`,
        chain: `${before.criticalChain}→${after.criticalChain}`,
        dec: `${before.decisionPoints}→${after.decisionPoints}`,
        forced: `${before.forcedMoves}→${after.forcedMoves}`,
        err: `${before.naiveErrorRatePct}%→${after.naiveErrorRatePct}%`,
        score: `${before.complexityScore}→${after.complexityScore}`,
        delta: `${after.complexityScore - before.complexityScore >= 0 ? '+' : ''}${after.complexityScore - before.complexityScore}`,
      };
    })
  );

  const avg = (arr: number[]) =>
    +(arr.reduce((s, x) => s + x, 0) / Math.max(1, arr.length)).toFixed(1);

  const beforeAvg = {
    label: 'BEFORE (Prod 1–20)',
    avgScore: avg(existing1to20Metrics.map((m) => m.complexityScore)),
    minScore: Math.min(...existing1to20Metrics.map((m) => m.complexityScore)),
    maxScore: Math.max(...existing1to20Metrics.map((m) => m.complexityScore)),
    avgFreePct: avg(existing1to20Metrics.map((m) => m.freePct)),
    avgWaves: avg(existing1to20Metrics.map((m) => m.waves)),
    avgChain: avg(existing1to20Metrics.map((m) => m.criticalChain)),
    avgErrPct: avg(existing1to20Metrics.map((m) => m.naiveErrorRatePct)),
    avgDecisions: avg(existing1to20Metrics.map((m) => m.decisionPoints)),
    avgForced: avg(existing1to20Metrics.map((m) => m.forcedMoves)),
  };
  const afterMetrics = built.map((b) => b.metrics);
  const afterAvg = {
    label: 'AFTER (Proto 1–20)',
    avgScore: avg(afterMetrics.map((m) => m.complexityScore)),
    minScore: Math.min(...afterMetrics.map((m) => m.complexityScore)),
    maxScore: Math.max(...afterMetrics.map((m) => m.complexityScore)),
    avgFreePct: avg(afterMetrics.map((m) => m.freePct)),
    avgWaves: avg(afterMetrics.map((m) => m.waves)),
    avgChain: avg(afterMetrics.map((m) => m.criticalChain)),
    avgErrPct: avg(afterMetrics.map((m) => m.naiveErrorRatePct)),
    avgDecisions: avg(afterMetrics.map((m) => m.decisionPoints)),
    avgForced: avg(afterMetrics.map((m) => m.forcedMoves)),
  };

  console.log('\nSUMMARY COMPARISON:');
  console.table([beforeAvg, afterAvg]);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
