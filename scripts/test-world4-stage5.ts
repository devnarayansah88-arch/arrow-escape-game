import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MechanicBoard } from '../src/components/MechanicBoard';
import {
  deriveMechanicRenderCells,
  LOGIC_STORM_VISUAL_TOKENS,
  MechanicOverlayKind,
} from '../src/components/mechanicRenderTypes';
import { createMechanicGameController } from '../src/game/mechanicGameController';
import { isLevelImplemented, getCachedLevel, loadLevel } from '../src/game/levelLoader';
import {
  MECHANICS_SCHEMA_VERSION,
  MechanicLevelConfig,
} from '../src/game/mechanics';
import { solveMechanicLevel } from '../src/game/mechanicSolver';
import { Direction } from '../src/game/types';
import { IMPLEMENTED_LEVELS, WORLDS } from '../src/game/worlds';
import { getWorld4PrototypeLevel, WORLD_4_PROTOTYPE_LEVELS } from '../src/game/worlds/world4';

async function main() {
  let passed = 0;
  const check = (name: string, fn: () => void | Promise<void>) => {
    return Promise.resolve(fn()).then(() => {
      passed += 1;
      console.log(`PASS [${passed}] ${name}`);
    });
  };

  // 1. All 8 visual tokens exist with accessible metadata
  await check('All 8 LOGIC_STORM_VISUAL_TOKENS defined', () => {
    const expectedKinds: MechanicOverlayKind[] = [
      'portal',
      'key',
      'locked_arrow_badge',
      'switch',
      'gate',
      'direction_changer',
      'moving_blocker',
      'stage_transition',
    ];
    for (const k of expectedKinds) {
      const tok = LOGIC_STORM_VISUAL_TOKENS[k];
      assert.ok(tok, `Missing token for ${k}`);
      assert.ok(tok.label.length > 0 && tok.symbol.length > 0 && tok.primary.startsWith('#'));
    }
  });

  // 2. All 50 levels load, deep-clone safely, hint-walk to completion, render SSR, and restart cleanly
  await check('All 50 World 4 levels: controller + hint walk + SSR render + restart', () => {
    assert.equal(WORLD_4_PROTOTYPE_LEVELS.length, 50);
    const seenMechanicRenderKinds = new Set<string>();
    const parDeltas: string[] = [];
    let totalHintSteps = 0;
    let waitTickTested = 0;
    let multiStageTested = 0;

    for (const proto of WORLD_4_PROTOTYPE_LEVELS) {
      const originalSnapshotJson = JSON.stringify(proto.config);
      const bfsSol = solveMechanicLevel(proto.config);
      assert.equal(bfsSol.status, 'solved', `BFS failed on L${proto.id}`);
      const ctrl = createMechanicGameController(proto, { duplicateTapGuardMs: 0 });
      const snap0 = ctrl.getSnapshot();

      // Mutating snapshot must not affect controller or prototype
      (snap0.state.ownedKeyIds as string[]).push('MUTATED');
      (snap0.currentStage.arrows as unknown[]).length = 0;
      assert.equal(ctrl.getSnapshot().state.ownedKeyIds.length, 0);
      assert.equal(JSON.stringify(proto.config), originalSnapshotJson);

      // Verify SSR render of MechanicBoard at start
      const initialSnap = ctrl.getSnapshot();
      const html = renderToStaticMarkup(
        React.createElement(MechanicBoard, {
          config: initialSnap.config,
          state: initialSnap.state,
          stagesProgress: initialSnap.stagesProgress,
          outgoingTransition: initialSnap.outgoingTransition,
          canAdvanceStage: initialSnap.canAdvanceStage,
          onTapArrow: () => {},
        })
      );
      assert.ok(html.includes('role="grid"'), `Missing grid role on L${proto.id}`);

      const derived = deriveMechanicRenderCells(initialSnap.config, initialSnap.state);
      for (const c of derived) seenMechanicRenderKinds.add(c.kind);
      if (initialSnap.totalStages > 1) {
        seenMechanicRenderKinds.add('stage_transition');
        multiStageTested += 1;
        assert.ok(html.includes('Stage 1 of'), `Missing stage banner on L${proto.id}`);
      }

      // Test wait_tick where allowed
      if (initialSnap.canWaitTick) {
        const wRes = ctrl.waitTick();
        assert.equal(wRes.ok, true, `wait_tick failed when allowed on L${proto.id}`);
        waitTickTested += 1;
        ctrl.restart();
      } else {
        const wRes = ctrl.waitTick();
        assert.equal(wRes.ok, false, `wait_tick should reject when disallowed on L${proto.id}`);
      }

      // Hint-walk full solution through controller
      let guard = 0;
      while (ctrl.getSnapshot().status !== 'completed') {
        guard += 1;
        assert.ok(guard <= 40, `Exceeded step guard on L${proto.id}`);
        const hint = ctrl.requestHint();
        assert.equal(hint.status, 'ok', `Hint failed on L${proto.id} step ${guard}: ${hint.status}`);
        if (hint.status !== 'ok') break;

        let res;
        if (hint.action.type === 'tap_arrow') {
          res = ctrl.tapArrow(hint.action.arrowId);
        } else if (hint.action.type === 'wait_tick') {
          res = ctrl.waitTick();
        } else {
          res = ctrl.advanceStage();
        }
        assert.equal(res.ok, true, `Hint action rejected on L${proto.id} step ${guard}`);
        totalHintSteps += 1;
      }

      const endSnap = ctrl.getSnapshot();
      assert.equal(endSnap.status, 'completed');
      assert.equal(endSnap.state.stepCount, bfsSol.depth, `BFS move count mismatch on L${proto.id}`);
      if (bfsSol.depth !== proto.expectedMinMoves) {
        parDeltas.push(`L${proto.id}:bfs=${bfsSol.depth},par=${proto.expectedMinMoves}`);
      }

      // Restart restores initial state cleanly
      const resetSnap = ctrl.restart();
      assert.equal(resetSnap.status, 'playing');
      assert.equal(resetSnap.state.stepCount, 0);
      assert.equal(resetSnap.state.stageId, proto.config.initialStageId);
      assert.equal(resetSnap.state.removedArrowIds.length, 0);
      assert.equal(resetSnap.state.ownedKeyIds.length, 0);
      assert.equal(JSON.stringify(proto.config), originalSnapshotJson);
    }

    assert.equal(parDeltas.length, 0, `Expected 0 par deltas, got: ${parDeltas.join(', ')}`);
    assert.equal(seenMechanicRenderKinds.size, 8, `Expected 8 rendered mechanic kinds, got ${Array.from(seenMechanicRenderKinds).join(',')}`);
    console.log(`   -> 50/50 hint-walked (${totalHintSteps} total actions), waitTickTested=${waitTickTested}, multiStageTested=${multiStageTested}, parDeltas=0`);
  });

  // 3. Verify explicit non-hue-only text markers in rendered HTML for each mechanic
  await check('MechanicBoard SSR includes non-hue-only text labels & aria-labels', () => {
    const l151 = getWorld4PrototypeLevel(151)!; // Portal
    const l154 = getWorld4PrototypeLevel(154)!; // Key + Locked Arrow
    const l156 = getWorld4PrototypeLevel(156)!; // Switch + Gate
    const l157 = getWorld4PrototypeLevel(157)!; // Direction Changer
    const l159 = getWorld4PrototypeLevel(159)!; // Moving Blocker

    const renderProto = (p: typeof l151) =>
      renderToStaticMarkup(
        React.createElement(MechanicBoard, {
          config: p.config,
          state: p.initialState,
          onTapArrow: () => {},
        })
      );

    const hPortal = renderProto(l151);
    assert.ok(hPortal.includes('P1') && hPortal.includes('Portal pair P1 entry') && hPortal.includes('exit'));

    const hKeyLock = renderProto(l154);
    assert.ok(hKeyLock.includes('available') && hKeyLock.includes('Locked arrow pointing'));

    const hSwGate = renderProto(l156);
    assert.ok(hSwGate.includes('OFF') && hSwGate.includes('GATE') && hSwGate.includes('Gate closed'));

    const hChanger = renderProto(l157);
    assert.ok(hChanger.includes('90°') && hChanger.includes('Direction changer'));

    const hBlocker = renderProto(l159);
    assert.ok(hBlocker.includes('BLK') && hBlocker.includes('Moving blocker'));
  });

  // 4. Full Level 200 (Tempest Core) 3-stage explicit walkthrough
  await check('Level 200 Tempest Core: full 3-stage carryover + controls walkthrough', () => {
    const l200 = getWorld4PrototypeLevel(200)!;
    const ctrl = createMechanicGameController(l200, { duplicateTapGuardMs: 0 });
    assert.equal(ctrl.getSnapshot().currentStage.id, 'storm_entry');
    assert.equal(ctrl.getSnapshot().totalStages, 3);

    // Premature advance_stage must fail
    const earlyAdv = ctrl.advanceStage();
    assert.equal(earlyAdv.ok, false);
    if (!earlyAdv.ok) assert.equal(earlyAdv.reason, 'transition_condition_unmet');

    // Stage 1: portal key pickup + relay switch activation + exit arrow
    assert.equal(ctrl.tapArrow('e_key').ok, true);
    assert.ok(ctrl.getSnapshot().state.ownedKeyIds.includes('key_alpha'));
    assert.equal(ctrl.tapArrow('e_sw').ok, true);
    assert.equal(ctrl.getSnapshot().state.switchStates.core_relay, true);
    assert.equal(ctrl.getSnapshot().state.gateStates.core_gate, true);
    assert.equal(ctrl.tapArrow('e_exit').ok, true);
    assert.equal(ctrl.getSnapshot().status, 'stage_clear');
    assert.equal(ctrl.getSnapshot().canAdvanceStage, true);

    // Stage 1 -> Stage 2 (verify key_alpha & core_relay/core_gate carried!)
    assert.equal(ctrl.advanceStage().ok, true);
    const s2 = ctrl.getSnapshot();
    assert.equal(s2.currentStage.id, 'storm_nexus');
    assert.ok(s2.state.ownedKeyIds.includes('key_alpha'));
    assert.equal(s2.state.switchStates.core_relay, true);
    assert.equal(s2.state.gateStates.core_gate, true);

    // Wait tick shifts drone in Stage 2
    assert.equal(s2.canWaitTick, true);
    const prevIdx = s2.state.blockerStates.n_drone.pathIndex;
    assert.equal(ctrl.waitTick().ok, true);
    assert.notEqual(ctrl.getSnapshot().state.blockerStates.n_drone.pathIndex, prevIdx);

    // Clear Stage 2 (n_lock unlocks with key_alpha & collects key_beta; n_drone shifts back onto (2,3))
    assert.equal(ctrl.tapArrow('n_lock').ok, true);
    assert.ok(ctrl.getSnapshot().state.ownedKeyIds.includes('key_beta'));
    const blockedTry = ctrl.tapArrow('n_bend');
    assert.equal(blockedTry.ok, false);
    if (!blockedTry.ok) assert.equal(blockedTry.reason, 'blocked_by_blocker');
    assert.equal(ctrl.waitTick().ok, true);
    assert.equal(ctrl.tapArrow('n_bend').ok, true);
    assert.equal(ctrl.tapArrow('n_end').ok, true);
    assert.equal(ctrl.getSnapshot().status, 'stage_clear');

    // Stage 2 -> Stage 3 (verify both keys AND core_gate carried!)
    assert.equal(ctrl.advanceStage().ok, true);
    const s3 = ctrl.getSnapshot();
    assert.equal(s3.currentStage.id, 'storm_core');
    assert.ok(s3.state.ownedKeyIds.includes('key_alpha'));
    assert.ok(s3.state.ownedKeyIds.includes('key_beta'));
    assert.equal(s3.state.gateStates.core_gate, true);

    // Clear Stage 3 (locked arrow, carried-open gate arrow, portal exit arrow)
    assert.equal(ctrl.tapArrow('c_lock').ok, true);
    assert.equal(ctrl.tapArrow('c_gate').ok, true);
    assert.equal(ctrl.tapArrow('c_final').ok, true);
    assert.equal(ctrl.getSnapshot().status, 'completed');
    assert.equal(ctrl.getSnapshot().state.completed, true);

    // Post-completion tap rejected safely
    const after = ctrl.tapArrow('c_final');
    assert.equal(after.ok, false);
    if (!after.ok) assert.equal(after.reason, 'level_completed');

    // Pause / resume guard test after restart
    ctrl.restart();
    assert.equal(ctrl.pause().status, 'paused');
    assert.equal(ctrl.tapArrow('e_key').ok, false);
    assert.equal(ctrl.requestHint().status, 'no_hint');
    assert.equal(ctrl.resume().status, 'playing');
    assert.equal(ctrl.tapArrow('e_key').ok, true);
  });

  // 5. Carry flags false => ZERO unintended leakage
  await check('Stage transition with carryKeys=false, carrySwitches=false leaks nothing', () => {
    const config: MechanicLevelConfig = {
      schemaVersion: MECHANICS_SCHEMA_VERSION,
      id: 'synth_no_carry',
      initialStageId: 's1',
      goal: { type: 'clear_stage_and_reach', targetStageId: 's2' },
      stages: [
        { id: 's1', size: 4, arrows: [{ id: 'a1', stageId: 's1', r: 1, c: 0, dir: Direction.Right }] },
        { id: 's2', size: 4, arrows: [{ id: 'b1', stageId: 's2', r: 1, c: 0, dir: Direction.Right, requiredKeyId: 'k1' }] },
      ],
      mechanics: [
        { id: 'key_k1', type: 'key', stageId: 's1', r: 1, c: 1, keyId: 'k1' },
        { id: 'sw_s', type: 'switch', stageId: 's1', r: 1, c: 2, switchId: 'sw1', targetGateIds: ['g1'], mode: 'activate', initialActive: false },
        { id: 'gt_g', type: 'gate', stageId: 's2', r: 1, c: 2, gateId: 'g1', initialOpen: false, controllerSwitchIds: ['sw1'] },
        { id: 'tr', type: 'stage_transition', fromStageId: 's1', toStageId: 's2', condition: 'clear_all_arrows', carryKeys: false, carrySwitches: false },
      ],
    };
    const ctrl = createMechanicGameController({
      id: 999,
      name: 'No Carry Check',
      tierLabel: 'Test',
      boardSummary: '4×4 → 4×4',
      config,
    });
    assert.equal(ctrl.tapArrow('a1').ok, true);
    assert.ok(ctrl.getSnapshot().state.ownedKeyIds.includes('k1'));
    assert.equal(ctrl.getSnapshot().state.switchStates.sw1, true);
    assert.equal(ctrl.getSnapshot().state.gateStates.g1, true);
    assert.equal(ctrl.advanceStage().ok, true);

    const s2 = ctrl.getSnapshot();
    assert.deepEqual(s2.state.ownedKeyIds, []);
    assert.equal(s2.state.switchStates.sw1, false);
    assert.equal(s2.state.gateStates.g1, false);
    const lockedTry = ctrl.tapArrow('b1');
    assert.equal(lockedTry.ok, false);
    if (!lockedTry.ok) assert.equal(lockedTry.reason, 'arrow_locked');
  });

  // 6. Duplicate-tap guard blocks rapid double-tap
  await check('Duplicate-tap guard rejects immediate identical repeat tap', () => {
    const l151 = getWorld4PrototypeLevel(151)!;
    const ctrl = createMechanicGameController(l151, { duplicateTapGuardMs: 500 });
    assert.equal(ctrl.tapArrow('a1').ok, true);
    const dup = ctrl.tapArrow('a1');
    assert.equal(dup.ok, false);
    assert.equal(ctrl.getSnapshot().state.stepCount, 1);
  });

  // 7. Production safety invariants & zero save pollution
  await check('World 4 remains prototype-only and locked in production', async () => {
    assert.equal(IMPLEMENTED_LEVELS, 150);
    assert.equal(WORLDS[3].implemented, false);
    assert.equal(WORLDS[3].status, 'upcoming');
    assert.equal(isLevelImplemented(151), false);
    assert.equal(getCachedLevel(151), null);

    let rejected = false;
    try {
      await loadLevel(151);
    } catch {
      rejected = true;
    }
    assert.equal(rejected, true, 'loadLevel(151) must reject');

    const harnessSrc = fs.readFileSync('src/components/World4PlaytestHarness.tsx', 'utf8');
    assert.ok(!/\blocalStorage\s*\./.test(harnessSrc), 'Harness must not call localStorage');
    assert.ok(!/\bpersistSave\s*\(/.test(harnessSrc), 'Harness must not persist production saves');
    assert.ok(!/\bcrazyGames\s*\./.test(harnessSrc), 'Harness must not invoke CrazyGames SDK');

    const mainSrc = fs.readFileSync('src/main.tsx', 'utf8');
    assert.ok(mainSrc.includes('import.meta.env.DEV'), 'Harness mount must be gated by import.meta.env.DEV');
  });

  console.log(`\nALL_STAGE5_TESTS_PASSED=${passed}`);
}

main().catch((err) => {
  console.error('STAGE5_TEST_FAILED:', err);
  process.exit(1);
});
