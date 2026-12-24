import { applyMechanicAction, createInitialMechanicState } from '../src/game/mechanicRuntime';
import {
  DEFAULT_SOLVER_MAX_STATES,
  getMechanicHint,
  solveMechanicLevel,
} from '../src/game/mechanicSolver';
import {
  MechanicLevelConfig,
  validateMechanicLevelConfig,
} from '../src/game/mechanics';
import { Direction } from '../src/game/types';
import { WORLD_4_PROTOTYPE_LEVELS } from '../src/game/worlds/world4';

function transformCoord(size: number, r: number, c: number, sym: number): [number, number] {
  let nr = r;
  let nc = c;
  if (sym >= 4) {
    nc = size - 1 - nc;
  }
  const rot = sym % 4;
  for (let i = 0; i < rot; i++) {
    const tmp = nr;
    nr = nc;
    nc = size - 1 - tmp;
  }
  return [nr, nc];
}

function transformDir(dir: Direction, sym: number): Direction {
  let d = dir;
  if (sym >= 4) {
    if (d === Direction.Right) d = Direction.Left;
    else if (d === Direction.Left) d = Direction.Right;
  }
  return ((d + (sym % 4)) % 4) as Direction;
}

/**
 * Produces a canonical ID-normalized, symmetry-invariant signature for a mechanic level.
 * Normalizes stage IDs, arrow IDs, portal pairs, key IDs, switch IDs, gate IDs, blocker IDs,
 * and stage transitions across all 8 dihedral board symmetries.
 */
function canonicalMechanicSignature(config: MechanicLevelConfig): string {
  const candidates: string[] = [];

  for (let sym = 0; sym < 8; sym++) {
    const stageIdx = new Map<string, number>();
    config.stages.forEach((st, i) => stageIdx.set(st.id, i));

    const arrows = config.stages.flatMap((st) => {
      const si = stageIdx.get(st.id) ?? 0;
      return st.arrows
        .map((a) => {
          const [nr, nc] = transformCoord(st.size, a.r, a.c, sym);
          const nd = transformDir(a.dir, sym);
          return `${si}:${nr},${nc}:${nd}:${a.requiredKeyId ? 1 : 0}`;
        })
        .sort();
    });

    // Normalize mechanic structures by type + transformed coordinates + relations (ignoring names)
    const pairCoords = new Map<string, string[]>();
    const mechs: string[] = [];
    for (const m of config.mechanics) {
      if (m.type === 'stage_transition') {
        mechs.push(
          `TR:${stageIdx.get(m.fromStageId)}->${stageIdx.get(m.toStageId)}:K${m.carryKeys ? 1 : 0}:S${m.carrySwitches ? 1 : 0}`
        );
        continue;
      }
      const st = config.stages.find((s) => s.id === m.stageId);
      const si = stageIdx.get(m.stageId) ?? 0;
      const sz = st?.size ?? 1;
      switch (m.type) {
        case 'portal': {
          const [nr, nc] = transformCoord(sz, m.r, m.c, sym);
          const key = `${si}:${m.pairId}`;
          const list = pairCoords.get(key) ?? [];
          list.push(`${nr},${nc}`);
          pairCoords.set(key, list);
          break;
        }
        case 'key': {
          const [nr, nc] = transformCoord(sz, m.r, m.c, sym);
          mechs.push(`K:${si}:${nr},${nc}`);
          break;
        }
        case 'locked_arrow': {
          const ar = st?.arrows.find((a) => a.id === m.tileId);
          if (ar) {
            const [nr, nc] = transformCoord(sz, ar.r, ar.c, sym);
            mechs.push(`L:${si}:${nr},${nc}`);
          }
          break;
        }
        case 'switch': {
          const [nr, nc] = transformCoord(sz, m.r, m.c, sym);
          mechs.push(`SW:${si}:${nr},${nc}:${m.mode}:${m.initialActive ? 1 : 0}:T${m.targetGateIds.length}`);
          break;
        }
        case 'gate': {
          const [nr, nc] = transformCoord(sz, m.r, m.c, sym);
          mechs.push(`G:${si}:${nr},${nc}:${m.initialOpen ? 1 : 0}:C${m.controllerSwitchIds.length}`);
          break;
        }
        case 'direction_changer': {
          const [nr, nc] = transformCoord(sz, m.r, m.c, sym);
          const setStr = m.setDir !== undefined ? String(transformDir(m.setDir, sym)) : '-';
          mechs.push(`DC:${si}:${nr},${nc}:${m.transform}:${setStr}`);
          break;
        }
        case 'moving_blocker': {
          const pts = m.path.map((pt) => {
            const [nr, nc] = transformCoord(sz, pt.r, pt.c, sym);
            return `${nr},${nc}`;
          });
          mechs.push(`MB:${si}:${pts.join('->')}:${m.initialPathIndex}:${m.initialStepSign}:${m.loopMode}:${m.movePhase}`);
          break;
        }
      }
    }
    for (const [pk, coords] of pairCoords.entries()) {
      const si = pk.split(':')[0];
      mechs.push(`P:${si}:${coords.sort().join('<>')}`);
    }
    mechs.sort();

    const sizes = config.stages.map((s) => s.size).join('x');
    candidates.push(`SZ=${sizes}|W=${config.allowWaitTick ? 1 : 0}|A=${arrows.join(';')}|M=${mechs.join(';')}`);
  }
  candidates.sort();
  return candidates[0];
}

function logicalStructureSignature(config: MechanicLevelConfig): string {
  const counts: Record<string, number> = {};
  for (const m of config.mechanics) counts[m.type] = (counts[m.type] ?? 0) + 1;
  const countStr = Object.keys(counts)
    .sort()
    .map((k) => `${k}:${counts[k]}`)
    .join(',');
  return `${config.stages.map((s) => `${s.size}x${s.arrows.length}`).join('->')}|${countStr}`;
}

function main() {
  console.log(`WORLD 4 AUDIT — ${WORLD_4_PROTOTYPE_LEVELS.length} prototype levels\n`);
  const validCount = { ok: 0, fail: 0 };
  const solvedCount = { ok: 0, limit: 0, unsolvable: 0, invalid: 0 };
  const hintCount = { ok: 0, fail: 0 };
  const deterministicOk = { ok: 0, fail: 0 };
  const replayOk = { ok: 0, fail: 0 };

  const mechDist: Record<string, number> = {};
  const tierDist: Record<string, number> = {};
  const sigMap = new Map<string, number[]>();
  const structMap = new Map<string, number[]>();
  const solSigMap = new Map<string, number[]>();
  const failedLevels: string[] = [];

  for (const lvl of WORLD_4_PROTOTYPE_LEVELS) {
    tierDist[lvl.tier] = (tierDist[lvl.tier] ?? 0) + 1;
    for (const mt of lvl.mechanicTypes) mechDist[mt] = (mechDist[mt] ?? 0) + 1;

    const val = validateMechanicLevelConfig(lvl.config);
    if (!val.ok) {
      validCount.fail++;
      failedLevels.push(`L${lvl.id} ${lvl.name}: INVALID_CONFIG ${val.errors.join('; ')}`);
      continue;
    }
    validCount.ok++;

    const sol1 = solveMechanicLevel(lvl.config);
    const sol2 = solveMechanicLevel(lvl.config);
    const det =
      sol1.status === sol2.status &&
      JSON.stringify(sol1.actions) === JSON.stringify(sol2.actions);
    if (det) deterministicOk.ok++;
    else deterministicOk.fail++;

    if (sol1.status === 'solved') solvedCount.ok++;
    else if (sol1.status === 'limit_reached') solvedCount.limit++;
    else if (sol1.status === 'unsolvable') solvedCount.unsolvable++;
    else solvedCount.invalid++;

    if (sol1.status !== 'solved') {
      failedLevels.push(`L${lvl.id} ${lvl.name}: SOLVER=${sol1.status} explored=${sol1.exploredStates}`);
      console.log(`FAIL L${lvl.id} ${lvl.name}: ${sol1.status} (explored=${sol1.exploredStates})`);
      continue;
    }

    // Replay solution through pure runtime
    let cur = createInitialMechanicState(lvl.config);
    let repPass = true;
    for (const act of sol1.actions) {
      const tr = applyMechanicAction(lvl.config, cur, act);
      if (!tr.ok) {
        repPass = false;
        failedLevels.push(`L${lvl.id} ${lvl.name}: REPLAY_FAIL ${tr.reason} ${tr.message}`);
        break;
      }
      cur = tr.nextState;
    }
    if (!cur.completed) {
      repPass = false;
      failedLevels.push(`L${lvl.id} ${lvl.name}: REPLAY_DID_NOT_COMPLETE`);
    }
    if (repPass) replayOk.ok++;
    else replayOk.fail++;

    // Full hint walk from initial state to completion
    let hState = createInitialMechanicState(lvl.config);
    let hPass = true;
    let hSteps = 0;
    while (!hState.completed && hSteps <= sol1.depth + 2) {
      const h = getMechanicHint(lvl.config, hState);
      if (h.status !== 'ok') {
        hPass = false;
        failedLevels.push(`L${lvl.id} ${lvl.name}: HINT_FAIL step=${hSteps} ${h.reason} ${h.message}`);
        break;
      }
      const tr = applyMechanicAction(lvl.config, hState, h.action);
      if (!tr.ok) {
        hPass = false;
        failedLevels.push(`L${lvl.id} ${lvl.name}: HINT_ILLEGAL ${tr.reason}`);
        break;
      }
      hState = tr.nextState;
      hSteps++;
    }
    if (!hState.completed) hPass = false;
    if (hPass) hintCount.ok++;
    else hintCount.fail++;

    // Uniqueness signatures
    const cSig = canonicalMechanicSignature(lvl.config);
    sigMap.set(cSig, [...(sigMap.get(cSig) ?? []), lvl.id]);
    const sSig = logicalStructureSignature(lvl.config);
    structMap.set(sSig, [...(structMap.get(sSig) ?? []), lvl.id]);
    const actSig = sol1.actions.map((a) => a.type).join(',');
    solSigMap.set(actSig, [...(solSigMap.get(actSig) ?? []), lvl.id]);

    console.log(
      `L${lvl.id} | ${lvl.name.padEnd(18)} | ${lvl.boardSummary.padEnd(17)} | d=${String(sol1.depth).padStart(2)} | exp=${String(sol1.exploredStates).padStart(4)} | q=${String(sol1.maxQueueSize).padStart(3)} | ${String(sol1.elapsedMs).padStart(2)}ms | replay=${repPass ? 'OK' : 'FAIL'} | hint=${hPass ? 'OK' : 'FAIL'}`
    );
  }

  const exactDupes = Array.from(sigMap.values()).filter((ids) => ids.length > 1);
  const structMatches = Array.from(structMap.entries())
    .filter(([, ids]) => ids.length > 1)
    .map(([sig, ids]) => ({ sig, ids }));
  const repeatedSolShapes = Array.from(solSigMap.entries())
    .filter(([, ids]) => ids.length > 1)
    .map(([sig, ids]) => ({ sig, count: ids.length, ids }));

  console.log('\n=== SUMMARY ===');
  console.log(`MAX_STATES_CAP=${DEFAULT_SOLVER_MAX_STATES}`);
  console.log(`VALID=${validCount.ok}/50 FAIL=${validCount.fail}`);
  console.log(`SOLVED=${solvedCount.ok}/50 LIMIT=${solvedCount.limit} UNSOLVABLE=${solvedCount.unsolvable} INVALID=${solvedCount.invalid}`);
  console.log(`REPLAY=${replayOk.ok}/50 HINT_WALK=${hintCount.ok}/50 DETERMINISTIC=${deterministicOk.ok}/50`);
  console.log(`TIER_DIST=${JSON.stringify(tierDist)}`);
  console.log(`MECH_DIST=${JSON.stringify(mechDist)}`);
  console.log(`EXACT_NORMALIZED_DUPES=${exactDupes.length} ${JSON.stringify(exactDupes)}`);
  console.log(`SHARED_STRUCT_GROUPS=${structMatches.length} ${JSON.stringify(structMatches)}`);
  console.log(`REPEATED_SOL_TYPE_SEQ=${repeatedSolShapes.length}`);
  if (failedLevels.length > 0) {
    console.log('\n=== FAILURES ===');
    for (const f of failedLevels) console.log(f);
    process.exitCode = 1;
  }
}

main();
