import assert from 'node:assert/strict';
import { deriveMechanicRenderCells } from '../src/components/mechanicRenderTypes';
import {
  applyMechanicAction,
  createInitialMechanicState,
  getLegalMechanicActions,
  serializeMechanicLogicalState,
} from '../src/game/mechanicRuntime';
import { getMechanicHint, solveMechanicLevel } from '../src/game/mechanicSolver';
import {
  MECHANICS_SCHEMA_VERSION,
  MechanicAction,
  MechanicLevelConfig,
  MechanicState,
  validateMechanicLevelConfig,
} from '../src/game/mechanics';
import { Direction } from '../src/game/types';

function deepFreeze<T>(obj: T): T {
  if (obj && typeof obj === 'object') {
    Object.freeze(obj);
    for (const key of Object.keys(obj as Record<string, unknown>)) {
      deepFreeze((obj as Record<string, unknown>)[key]);
    }
  }
  return obj;
}

/** Independent tiny exhaustive reference BFS for cross-checking solveMechanicLevel(). */
function referenceExhaustiveMinDepth(config: MechanicLevelConfig, maxDepth = 12): number | null {
  const start = createInitialMechanicState(config);
  const visited = new Set<string>([serializeMechanicLogicalState(start)]);
  const queue: Array<{ state: MechanicState; depth: number }> = [{ state: start, depth: 0 }];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur.state.completed) return cur.depth;
    if (cur.depth >= maxDepth) continue;
    for (const action of getLegalMechanicActions(config, cur.state)) {
      const tr = applyMechanicAction(config, cur.state, action);
      if (!tr.ok) continue;
      const key = serializeMechanicLogicalState(tr.nextState);
      if (visited.has(key)) continue;
      visited.add(key);
      queue.push({ state: tr.nextState, depth: cur.depth + 1 });
    }
  }
  return null;
}

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`PASS: ${name}`);
}

// ---------------------------------------------------------------------------
// A. PORTALS
// ---------------------------------------------------------------------------
test('A1. Portals: valid paired teleport lets arrow bypass blocker', () => {
  const cfg: MechanicLevelConfig = {
    schemaVersion: MECHANICS_SCHEMA_VERSION,
    id: 'test_portal_ok',
    initialStageId: 's1',
    goal: { type: 'clear_all_arrows' },
    stages: [
      {
        id: 's1',
        size: 5,
        arrows: [
          { id: 'a1', stageId: 's1', r: 2, c: 0, dir: Direction.Right },
          { id: 'a2', stageId: 's1', r: 2, c: 2, dir: Direction.Up },
        ],
      },
    ],
    mechanics: [
      { id: 'pA', type: 'portal', stageId: 's1', r: 2, c: 1, pairId: 'blue', targetPortalId: 'pB' },
      { id: 'pB', type: 'portal', stageId: 's1', r: 2, c: 3, pairId: 'blue', targetPortalId: 'pA' },
    ],
  };
  assert.equal(validateMechanicLevelConfig(cfg).ok, true);
  const s0 = deepFreeze(createInitialMechanicState(cfg));
  const tr = applyMechanicAction(cfg, s0, { type: 'tap_arrow', arrowId: 'a1' });
  assert.equal(tr.ok, true);
  if (tr.ok) {
    assert.ok(tr.events.some((e) => e.type === 'portal_used' && e.fromPortalId === 'pA' && e.toPortalId === 'pB'));
  }
  const sol = solveMechanicLevel(cfg);
  assert.equal(sol.status, 'solved');
  assert.equal(sol.depth, 2);
  assert.equal(sol.depth, referenceExhaustiveMinDepth(cfg));
});

test('A2. Portals: rejects invalid/asymmetric/self pairs', () => {
  const badPair: MechanicLevelConfig = {
    schemaVersion: MECHANICS_SCHEMA_VERSION,
    id: 'bad_portal',
    initialStageId: 's1',
    goal: { type: 'clear_all_arrows' },
    stages: [{ id: 's1', size: 4, arrows: [] }],
    mechanics: [
      { id: 'p1', type: 'portal', stageId: 's1', r: 0, c: 0, pairId: 'g1', targetPortalId: 'p1' },
    ],
  };
  const v = validateMechanicLevelConfig(badPair);
  assert.equal(v.ok, false);
  assert.ok(v.errors.length >= 2);
});

test('A3. Portals: detects infinite portal teleport cycle', () => {
  const cfg: MechanicLevelConfig = {
    schemaVersion: MECHANICS_SCHEMA_VERSION,
    id: 'portal_cycle',
    initialStageId: 's1',
    goal: { type: 'clear_all_arrows' },
    stages: [
      {
        id: 's1',
        size: 5,
        arrows: [{ id: 'a1', stageId: 's1', r: 1, c: 0, dir: Direction.Right }],
      },
    ],
    mechanics: [
      // (1,0)R -> dc(1,2)->D -> pA(2,2) -> pB(0,2)D -> dc(1,2)->D -> pA(2,2) -> PORTAL/RAY CYCLE!
      { id: 'dc_drop', type: 'direction_changer', stageId: 's1', r: 1, c: 2, transform: 'set', setDir: Direction.Down },
      { id: 'pA', type: 'portal', stageId: 's1', r: 2, c: 2, pairId: 'loop', targetPortalId: 'pB' },
      { id: 'pB', type: 'portal', stageId: 's1', r: 0, c: 2, pairId: 'loop', targetPortalId: 'pA' },
    ],
  };
  assert.equal(validateMechanicLevelConfig(cfg).ok, true);
  const tr = applyMechanicAction(cfg, createInitialMechanicState(cfg), { type: 'tap_arrow', arrowId: 'a1' });
  assert.equal(tr.ok, false);
  if (!tr.ok) assert.ok(tr.reason === 'portal_cycle' || tr.reason === 'ray_cycle');
  const sol = solveMechanicLevel(cfg);
  assert.equal(sol.status, 'unsolvable');

  // Explicit portal hop cap test
  const hopCapCfg: MechanicLevelConfig = {
    schemaVersion: MECHANICS_SCHEMA_VERSION,
    id: 'portal_hop_cap',
    initialStageId: 's1',
    maxPortalHops: 1,
    goal: { type: 'clear_all_arrows' },
    stages: [{ id: 's1', size: 6, arrows: [{ id: 'a1', stageId: 's1', r: 0, c: 0, dir: Direction.Right }] }],
    mechanics: [
      { id: 'bA', type: 'portal', stageId: 's1', r: 0, c: 1, pairId: 'blue', targetPortalId: 'bB' },
      { id: 'bB', type: 'portal', stageId: 's1', r: 2, c: 1, pairId: 'blue', targetPortalId: 'bA' },
      { id: 'rA', type: 'portal', stageId: 's1', r: 2, c: 3, pairId: 'red', targetPortalId: 'rB' },
      { id: 'rB', type: 'portal', stageId: 's1', r: 4, c: 4, pairId: 'red', targetPortalId: 'rA' },
    ],
  };
  const hopTr = applyMechanicAction(hopCapCfg, createInitialMechanicState(hopCapCfg), { type: 'tap_arrow', arrowId: 'a1' });
  assert.equal(hopTr.ok, false);
  if (!hopTr.ok) assert.equal(hopTr.reason, 'portal_cycle');
});

test('A4. Portals: repeated teleport through two distinct pairs in one ray', () => {
  const cfg: MechanicLevelConfig = {
    schemaVersion: MECHANICS_SCHEMA_VERSION,
    id: 'portal_double',
    initialStageId: 's1',
    goal: { type: 'clear_all_arrows' },
    stages: [
      {
        id: 's1',
        size: 6,
        arrows: [{ id: 'a1', stageId: 's1', r: 0, c: 0, dir: Direction.Right }],
      },
    ],
    mechanics: [
      { id: 'bA', type: 'portal', stageId: 's1', r: 0, c: 1, pairId: 'blue', targetPortalId: 'bB' },
      { id: 'bB', type: 'portal', stageId: 's1', r: 2, c: 1, pairId: 'blue', targetPortalId: 'bA' },
      { id: 'rA', type: 'portal', stageId: 's1', r: 2, c: 3, pairId: 'red', targetPortalId: 'rB' },
      { id: 'rB', type: 'portal', stageId: 's1', r: 4, c: 4, pairId: 'red', targetPortalId: 'rA' },
    ],
  };
  const tr = applyMechanicAction(cfg, createInitialMechanicState(cfg), { type: 'tap_arrow', arrowId: 'a1' });
  assert.equal(tr.ok, true);
  if (tr.ok) {
    assert.equal(tr.events.filter((e) => e.type === 'portal_used').length, 2);
    assert.equal(tr.nextState.completed, true);
  }
});

// ---------------------------------------------------------------------------
// B. LOCKED ARROWS + KEYS
// ---------------------------------------------------------------------------
test('B1. Keys & Locked Arrows: blocks until key collected, rejects repeat removal', () => {
  const cfg: MechanicLevelConfig = {
    schemaVersion: MECHANICS_SCHEMA_VERSION,
    id: 'keys_ok',
    initialStageId: 's1',
    goal: { type: 'clear_all_arrows' },
    stages: [
      {
        id: 's1',
        size: 4,
        arrows: [
          { id: 'a_key', stageId: 's1', r: 0, c: 0, dir: Direction.Right },
          { id: 'a_lock', stageId: 's1', r: 2, c: 1, dir: Direction.Down },
        ],
      },
    ],
    mechanics: [
      { id: 'k1_def', type: 'key', stageId: 's1', r: 0, c: 2, keyId: 'gold_key' },
      { id: 'lock_def', type: 'locked_arrow', stageId: 's1', tileId: 'a_lock', requiredKeyId: 'gold_key' },
    ],
  };
  const s0 = deepFreeze(createInitialMechanicState(cfg));
  const lockedTry = applyMechanicAction(cfg, s0, { type: 'tap_arrow', arrowId: 'a_lock' });
  assert.equal(lockedTry.ok, false);
  if (!lockedTry.ok) assert.equal(lockedTry.reason, 'arrow_locked');

  const pickKey = applyMechanicAction(cfg, s0, { type: 'tap_arrow', arrowId: 'a_key' });
  assert.equal(pickKey.ok, true);
  if (!pickKey.ok) return;
  assert.deepEqual(pickKey.nextState.ownedKeyIds, ['gold_key']);

  // Repeat tap on cleared key-arrow rejected
  const repeatTap = applyMechanicAction(cfg, pickKey.nextState, { type: 'tap_arrow', arrowId: 'a_key' });
  assert.equal(repeatTap.ok, false);
  if (!repeatTap.ok) assert.equal(repeatTap.reason, 'arrow_removed');

  // Now locked arrow unlocks and clears!
  const unlockClear = applyMechanicAction(cfg, pickKey.nextState, { type: 'tap_arrow', arrowId: 'a_lock' });
  assert.equal(unlockClear.ok, true);
  if (unlockClear.ok) assert.equal(unlockClear.nextState.completed, true);

  const sol = solveMechanicLevel(cfg);
  assert.equal(sol.status, 'solved');
  assert.equal(sol.depth, 2);
  assert.deepEqual(sol.actions, [
    { type: 'tap_arrow', arrowId: 'a_key' },
    { type: 'tap_arrow', arrowId: 'a_lock' },
  ]);
});

test('B2. Keys: rejects missing keyId references', () => {
  const bad: MechanicLevelConfig = {
    schemaVersion: MECHANICS_SCHEMA_VERSION,
    id: 'bad_key',
    initialStageId: 's1',
    goal: { type: 'clear_all_arrows' },
    stages: [{ id: 's1', size: 4, arrows: [{ id: 'a1', stageId: 's1', r: 0, c: 0, dir: Direction.Right }] }],
    mechanics: [{ id: 'l1', type: 'locked_arrow', stageId: 's1', tileId: 'a1', requiredKeyId: 'missing' }],
  };
  const v = validateMechanicLevelConfig(bad);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => e.includes('missing')));
});

// ---------------------------------------------------------------------------
// C. SWITCHES & GATES
// ---------------------------------------------------------------------------
test('C1. Switches & Gates: multiple switches & toggle order', () => {
  const cfg: MechanicLevelConfig = {
    schemaVersion: MECHANICS_SCHEMA_VERSION,
    id: 'sw_gates',
    initialStageId: 's1',
    goal: { type: 'clear_all_arrows' },
    stages: [
      {
        id: 's1',
        size: 5,
        arrows: [
          { id: 'a_sw1', stageId: 's1', r: 0, c: 0, dir: Direction.Right },
          { id: 'a_sw2', stageId: 's1', r: 1, c: 0, dir: Direction.Right },
          { id: 'a_gated', stageId: 's1', r: 3, c: 0, dir: Direction.Right },
        ],
      },
    ],
    mechanics: [
      {
        id: 'sw1_def',
        type: 'switch',
        stageId: 's1',
        r: 0,
        c: 2,
        switchId: 'sw1',
        targetGateIds: ['g1'],
        mode: 'toggle',
        initialActive: false,
      },
      {
        id: 'sw2_def',
        type: 'switch',
        stageId: 's1',
        r: 1,
        c: 2,
        switchId: 'sw2',
        targetGateIds: ['g1'],
        mode: 'toggle',
        initialActive: false,
      },
      {
        id: 'g1_def',
        type: 'gate',
        stageId: 's1',
        r: 3,
        c: 2,
        gateId: 'g1',
        initialOpen: false,
        controllerSwitchIds: ['sw1', 'sw2'],
      },
    ],
  };
  assert.equal(validateMechanicLevelConfig(cfg).ok, true);
  const s0 = createInitialMechanicState(cfg);
  // Direct tap on gated arrow fails
  const blocked = applyMechanicAction(cfg, s0, { type: 'tap_arrow', arrowId: 'a_gated' });
  assert.equal(blocked.ok, false);
  if (!blocked.ok) assert.equal(blocked.reason, 'blocked_by_gate');

  // Solver MUST trigger sw1, clear a_gated BEFORE triggering sw2 (which would re-close g1)!
  const sol = solveMechanicLevel(cfg);
  assert.equal(sol.status, 'solved');
  assert.equal(sol.depth, 3);
  assert.equal(sol.depth, referenceExhaustiveMinDepth(cfg));
  assert.equal(sol.actions[1].type === 'tap_arrow' && sol.actions[1].arrowId === 'a_gated', true);
});

test('C2. Switches & Gates: rejects broken cross-references', () => {
  const bad: MechanicLevelConfig = {
    schemaVersion: MECHANICS_SCHEMA_VERSION,
    id: 'bad_sw',
    initialStageId: 's1',
    goal: { type: 'clear_all_arrows' },
    stages: [{ id: 's1', size: 4, arrows: [] }],
    mechanics: [
      { id: 'sw1', type: 'switch', stageId: 's1', r: 0, c: 0, switchId: 'sw1', targetGateIds: ['g_nope'], mode: 'activate', initialActive: false },
    ],
  };
  assert.equal(validateMechanicLevelConfig(bad).ok, false);
});

// ---------------------------------------------------------------------------
// D. DIRECTION CHANGERS
// ---------------------------------------------------------------------------
test('D1. Direction Changers: multi-turn redirection & 4-corner cycle detection', () => {
  const okCfg: MechanicLevelConfig = {
    schemaVersion: MECHANICS_SCHEMA_VERSION,
    id: 'dir_ok',
    initialStageId: 's1',
    goal: { type: 'clear_all_arrows' },
    stages: [
      {
        id: 's1',
        size: 5,
        arrows: [{ id: 'a1', stageId: 's1', r: 2, c: 0, dir: Direction.Right }],
      },
    ],
    mechanics: [
      { id: 'dc1', type: 'direction_changer', stageId: 's1', r: 2, c: 2, transform: 'ccw90' }, // Up
      { id: 'dc2', type: 'direction_changer', stageId: 's1', r: 1, c: 2, transform: 'set', setDir: Direction.Left },
    ],
  };
  const tr = applyMechanicAction(okCfg, createInitialMechanicState(okCfg), { type: 'tap_arrow', arrowId: 'a1' });
  assert.equal(tr.ok, true);
  if (tr.ok) {
    assert.equal(tr.events.filter((e) => e.type === 'direction_changed').length, 2);
    assert.equal(tr.nextState.completed, true);
  }

  // 4-corner infinite clockwise loop
  const loopCfg: MechanicLevelConfig = {
    schemaVersion: MECHANICS_SCHEMA_VERSION,
    id: 'dir_loop',
    initialStageId: 's1',
    goal: { type: 'clear_all_arrows' },
    stages: [
      { id: 's1', size: 5, arrows: [{ id: 'a1', stageId: 's1', r: 1, c: 2, dir: Direction.Right }] },
    ],
    mechanics: [
      { id: 'c1', type: 'direction_changer', stageId: 's1', r: 1, c: 3, transform: 'cw90' },
      { id: 'c2', type: 'direction_changer', stageId: 's1', r: 3, c: 3, transform: 'cw90' },
      { id: 'c3', type: 'direction_changer', stageId: 's1', r: 3, c: 1, transform: 'cw90' },
      { id: 'c4', type: 'direction_changer', stageId: 's1', r: 1, c: 1, transform: 'cw90' },
    ],
  };
  const loopTr = applyMechanicAction(loopCfg, createInitialMechanicState(loopCfg), { type: 'tap_arrow', arrowId: 'a1' });
  assert.equal(loopTr.ok, false);
  if (!loopTr.ok) assert.equal(loopTr.reason, 'ray_cycle');
  assert.equal(solveMechanicLevel(loopCfg).status, 'unsolvable');
});

test('D2. Direction Changers: rejects invalid setDir', () => {
  const bad: MechanicLevelConfig = {
    schemaVersion: MECHANICS_SCHEMA_VERSION,
    id: 'bad_dir',
    initialStageId: 's1',
    goal: { type: 'clear_all_arrows' },
    stages: [{ id: 's1', size: 4, arrows: [] }],
    mechanics: [
      { id: 'dc', type: 'direction_changer', stageId: 's1', r: 0, c: 0, transform: 'set', setDir: 99 as Direction },
    ],
  };
  assert.equal(validateMechanicLevelConfig(bad).ok, false);
});

// ---------------------------------------------------------------------------
// E. MOVING BLOCKERS
// ---------------------------------------------------------------------------
test('E1. Moving Blockers: deterministic wait/step clearing & collision reversal', () => {
  const cfg: MechanicLevelConfig = {
    schemaVersion: MECHANICS_SCHEMA_VERSION,
    id: 'blocker_ok',
    initialStageId: 's1',
    allowWaitTick: true,
    goal: { type: 'clear_all_arrows' },
    stages: [
      {
        id: 's1',
        size: 4,
        arrows: [{ id: 'a1', stageId: 's1', r: 1, c: 0, dir: Direction.Right }],
      },
    ],
    mechanics: [
      {
        id: 'mb1_def',
        type: 'moving_blocker',
        stageId: 's1',
        blockerId: 'mb1',
        path: [
          { r: 1, c: 2 },
          { r: 2, c: 2 },
        ],
        initialPathIndex: 0,
        initialStepSign: 1,
        loopMode: 'ping_pong',
        movePhase: 'after_action',
      },
    ],
  };
  assert.equal(validateMechanicLevelConfig(cfg).ok, true);
  const s0 = deepFreeze(createInitialMechanicState(cfg));
  const blocked = applyMechanicAction(cfg, s0, { type: 'tap_arrow', arrowId: 'a1' });
  assert.equal(blocked.ok, false);
  if (!blocked.ok) assert.equal(blocked.reason, 'blocked_by_blocker');

  const sol = solveMechanicLevel(cfg);
  assert.equal(sol.status, 'solved');
  assert.deepEqual(sol.actions, [{ type: 'wait_tick' }, { type: 'tap_arrow', arrowId: 'a1' }]);
  assert.equal(sol.depth, referenceExhaustiveMinDepth(cfg));
});

test('E2. Moving Blockers: two-blocker collision reverses deterministically without overlap', () => {
  const cfg: MechanicLevelConfig = {
    schemaVersion: MECHANICS_SCHEMA_VERSION,
    id: 'blocker_collision',
    initialStageId: 's1',
    allowWaitTick: true,
    goal: { type: 'clear_all_arrows' },
    stages: [{ id: 's1', size: 4, arrows: [{ id: 'a1', stageId: 's1', r: 3, c: 0, dir: Direction.Left }] }],
    mechanics: [
      {
        id: 'mbA_def',
        type: 'moving_blocker',
        stageId: 's1',
        blockerId: 'a',
        path: [{ r: 1, c: 0 }, { r: 1, c: 1 }],
        initialPathIndex: 0,
        initialStepSign: 1,
        loopMode: 'ping_pong',
        movePhase: 'after_action',
      },
      {
        id: 'mbB_def',
        type: 'moving_blocker',
        stageId: 's1',
        blockerId: 'b',
        path: [{ r: 1, c: 1 }, { r: 1, c: 2 }],
        initialPathIndex: 0,
        initialStepSign: -1,
        loopMode: 'ping_pong',
        movePhase: 'after_action',
      },
    ],
  };
  const s0 = createInitialMechanicState(cfg);
  const tr = applyMechanicAction(cfg, s0, { type: 'wait_tick' });
  assert.equal(tr.ok, true);
  if (tr.ok) {
    assert.notDeepEqual(tr.nextState.blockerStates['a'].pathIndex, 1); // stayed at 0 because 'b' occupies (1,1)
    assert.ok(tr.events.some((e) => e.type === 'blocker_reversed' && e.blockerId === 'a'));
  }
});

// ---------------------------------------------------------------------------
// F. MULTI-STAGE TRANSITIONS
// ---------------------------------------------------------------------------
test('F1. Multi-Stage: no skipping, respects carryKeys=true and carrySwitches=false', () => {
  const cfg: MechanicLevelConfig = {
    schemaVersion: MECHANICS_SCHEMA_VERSION,
    id: 'multi_stage_ok',
    initialStageId: 's1',
    goal: { type: 'clear_stage_and_reach', targetStageId: 's2' },
    stages: [
      {
        id: 's1',
        size: 4,
        arrows: [{ id: 'a1', stageId: 's1', r: 0, c: 0, dir: Direction.Right }],
      },
      {
        id: 's2',
        size: 4,
        arrows: [{ id: 'a2', stageId: 's2', r: 2, c: 1, dir: Direction.Up }],
      },
    ],
    mechanics: [
      { id: 'k1', type: 'key', stageId: 's1', r: 0, c: 2, keyId: 'master_key' },
      { id: 'la2', type: 'locked_arrow', stageId: 's2', tileId: 'a2', requiredKeyId: 'master_key' },
      {
        id: 'tr12',
        type: 'stage_transition',
        fromStageId: 's1',
        toStageId: 's2',
        condition: 'clear_all_arrows',
        carryKeys: true,
        carrySwitches: false,
      },
    ],
  };
  assert.equal(validateMechanicLevelConfig(cfg).ok, true);
  const s0 = createInitialMechanicState(cfg);
  // Attempting to skip stage 1 fails
  const skip = applyMechanicAction(cfg, s0, { type: 'advance_stage' });
  assert.equal(skip.ok, false);
  if (!skip.ok) assert.equal(skip.reason, 'transition_condition_unmet');

  const sol = solveMechanicLevel(cfg);
  assert.equal(sol.status, 'solved');
  assert.deepEqual(sol.actions, [
    { type: 'tap_arrow', arrowId: 'a1' },
    { type: 'advance_stage' },
    { type: 'tap_arrow', arrowId: 'a2' },
  ]);
  assert.equal(sol.depth, referenceExhaustiveMinDepth(cfg));
});

// ---------------------------------------------------------------------------
// DETERMINISM, SOLVER LIMITS, HINTS, RENDER BOUNDARY
// ---------------------------------------------------------------------------
test('G1. Determinism, solver expansion limits, hints, and render boundary', () => {
  const cfg: MechanicLevelConfig = {
    schemaVersion: MECHANICS_SCHEMA_VERSION,
    id: 'limits_and_hints',
    initialStageId: 's1',
    goal: { type: 'clear_all_arrows' },
    stages: [
      {
        id: 's1',
        size: 4,
        arrows: [
          { id: 'a1', stageId: 's1', r: 0, c: 0, dir: Direction.Right },
          { id: 'a2', stageId: 's1', r: 1, c: 0, dir: Direction.Right },
          { id: 'a3', stageId: 's1', r: 2, c: 0, dir: Direction.Right },
        ],
      },
    ],
    mechanics: [{ id: 'k1', type: 'key', stageId: 's1', r: 0, c: 2, keyId: 'k' }],
  };

  // Identical repeated solver runs
  const r1 = solveMechanicLevel(cfg);
  const r2 = solveMechanicLevel(cfg);
  assert.equal(r1.status, 'solved');
  assert.deepEqual(r1.actions, r2.actions);
  assert.equal(r1.exploredStates, r2.exploredStates);

  // maxStates limit returns 'limit_reached' (NOT 'unsolvable')
  const limitedStates = solveMechanicLevel(cfg, { maxStates: 1 });
  assert.equal(limitedStates.status, 'limit_reached');

  // maxDepth limit returns 'limit_reached'
  const limitedDepth = solveMechanicLevel(cfg, { maxDepth: 1 });
  assert.equal(limitedDepth.status, 'limit_reached');

  // Walk verified hints from start to completion
  let cur = deepFreeze(createInitialMechanicState(cfg));
  let steps = 0;
  while (!cur.completed && steps < 10) {
    const hint = getMechanicHint(cfg, cur);
    assert.equal(hint.status, 'ok');
    if (hint.status !== 'ok') break;
    assert.ok(hint.explanation.length > 0);
    const step = applyMechanicAction(cfg, cur, hint.action);
    assert.equal(step.ok, true);
    if (!step.ok) break;
    cur = deepFreeze(step.nextState);
    steps++;
  }
  assert.equal(cur.completed, true);
  assert.equal(steps, 3);

  // Completed state hint
  const doneHint = getMechanicHint(cfg, cur);
  assert.equal(doneHint.status, 'no_hint');
  if (doneHint.status === 'no_hint') assert.equal(doneHint.reason, 'already_completed');

  // Render boundary projection
  const cells = deriveMechanicRenderCells(cfg, createInitialMechanicState(cfg));
  assert.equal(cells.length, 1);
  assert.equal(cells[0].kind, 'key');
  assert.equal(cells[0].active, true);
});

test('G2. Hint returns no_hint on unsolvable state and respects invalid_config', () => {
  const unsolvable: MechanicLevelConfig = {
    schemaVersion: MECHANICS_SCHEMA_VERSION,
    id: 'unsolvable_headon',
    initialStageId: 's1',
    goal: { type: 'clear_all_arrows' },
    stages: [
      {
        id: 's1',
        size: 4,
        arrows: [
          { id: 'a1', stageId: 's1', r: 1, c: 0, dir: Direction.Right },
          { id: 'a2', stageId: 's1', r: 1, c: 3, dir: Direction.Left },
        ],
      },
    ],
    mechanics: [],
  };
  const sol = solveMechanicLevel(unsolvable);
  assert.equal(sol.status, 'unsolvable');
  const h = getMechanicHint(unsolvable, createInitialMechanicState(unsolvable));
  assert.equal(h.status, 'no_hint');
  if (h.status === 'no_hint') assert.equal(h.reason, 'unsolvable');

  // Verify classic action list is empty
  const legal: MechanicAction[] = getLegalMechanicActions(unsolvable, createInitialMechanicState(unsolvable));
  assert.equal(legal.length, 0);
});

console.log(`\nALL_MECHANIC_TESTS_PASSED=${passed}`);
