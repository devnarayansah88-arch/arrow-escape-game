import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ModesHubScreen } from '../src/components/modes/ModesHubScreen';
import {
  SurvivalPauseModal,
  SurvivalSummaryModal,
} from '../src/components/modes/SurvivalModals';
import {
  checkArrowPath,
  createTilesFromLevel,
  findBestHint,
  verifySolvable,
} from '../src/game/boardRules';
import { MAX_CLAIMED_KEYS } from '../src/game/economy';
import { isLevelImplemented, loadLevel } from '../src/game/levelLoader';
import {
  awardLimitedMovesCompletionCoins,
  awardSurvivalRunCoins,
  awardTimeAttackRunCoins,
  DAILY_MODE_COIN_CAP,
  SURVIVAL_COINS_PER_CLEAR,
  SURVIVAL_FIRST_CLEAR_MILESTONE_COINS,
  SURVIVAL_FULL_QUEUE_BONUS_COINS,
  SURVIVAL_MAX_RUN_REPLAY_COINS,
  SURVIVAL_STREAK_5_MILESTONE_COINS,
  SURVIVAL_STREAK_10_MILESTONE_COINS,
} from '../src/game/modes/modeRewards';
import {
  ensureSurvivalData,
  recordLimitedMovesStageResult,
  recordSurvivalRunResult,
  recordTimeAttackRunResult,
  sanitizeModeData,
  sanitizeSurvivalData,
} from '../src/game/modes/modeStorage';
import {
  calculateSurvivalClearScore,
  getSurvivalComboMultiplier,
  SURVIVAL_MAX_COMBO_MULTIPLIER,
  SURVIVAL_MAX_LIVES,
  SURVIVAL_MAX_RECOVERY_EVENTS_PER_RUN,
  SURVIVAL_STARTING_LIVES,
} from '../src/game/modes/scoring';
import {
  buildSurvivalQueue,
  createSurvivalController,
  validateSurvivalLevelDef,
} from '../src/game/modes/survival';
import { GAME_MODE_CATALOG } from '../src/game/modes/types';
import {
  createDefaultSave,
  migrateSave,
  SAVE_SCHEMA_VERSION,
} from '../src/game/storage';
import { getThemeById } from '../src/game/themes';
import { LevelDef } from '../src/game/types';
import { IMPLEMENTED_LEVELS, WORLDS } from '../src/game/worlds';

const EXPECTED_SHA = {
  backupRaw: '1305b832f9c5cd0f2afb1882b3e21fc0c5d00fcf6350017b0caf1aca855fae1e',
  backupPayload: '2974e0808797ef307896e3421690e42c7ce373ccaf00be1120a51a525f8e39f7',
  p1_20: '6297766e5498ab726a4c391b665eeffda1b147e37df0e8a60ad863c79e3504f3',
  p21_50: '8bf1161a043f976487f5cde203e39cc5cf30c038d55555d7475fde84fa4da1f7',
  p51_80: '48cd3047ae7f2e3895dd4c25f11b2fb672a1ab4dd8590f9ee03393fb80f1675c',
  p81_100: 'f869d686bf12e5c8250c41b9c0fdc075765bb26bb50c86117dc247591be43d62',
  w3_101_150: '2a3274fae6cf5a34fb7a6ef674c7a2f8f5ec22f33410cc79450f359cc12545b6',
};

function sha256(input: string | Buffer): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

function findBlockedTileId(level: LevelDef): number | null {
  const tiles = createTilesFromLevel(level);
  for (const t of tiles) {
    if (!checkArrowPath(t, tiles, level.size).clear) return t.id;
  }
  return null;
}

function solveActiveLevel(
  ctrl: ReturnType<typeof createSurvivalController>,
  size: number,
  startNowMs: number
): number {
  let t = startNowMs;
  for (let i = 0; i < 200; i++) {
    const snap = ctrl.getSnapshot();
    if (snap.status !== 'playing') return t;
    const hint = findBestHint(
      snap.tiles.map((x) => ({ ...x })),
      size
    );
    assert.ok(hint, 'Expected legal move on verified board');
    const res = ctrl.handleAction({ type: 'tap', tileId: hint.id, nowMs: t });
    t += 200;
    assert.equal(res.accepted, true);
  }
  throw new Error('Solver loop guard exceeded');
}

async function clearNextQueuedLevel(
  ctrl: ReturnType<typeof createSurvivalController>,
  nowMs: number,
  isFirst: boolean
): Promise<number> {
  const qId = ctrl.getCurrentQueueLevelId();
  assert.ok(qId !== null, 'Expected queued level id');
  const lvl = await loadLevel(qId);
  if (isFirst) {
    assert.equal(ctrl.loadLevelIntoSlot(lvl).accepted, true);
    assert.equal(ctrl.start(nowMs).accepted, true);
  } else {
    assert.equal(ctrl.completeStageTransition(lvl, nowMs).accepted, true);
  }
  return solveActiveLevel(ctrl, lvl.size, nowMs + 200);
}

async function main() {
  let passed = 0;
  const check = async (name: string, fn: () => void | Promise<void>) => {
    await fn();
    passed += 1;
    console.log(`PASS [${passed}] ${name}`);
  };

  // 1: Deterministic queue generation for identical seeds
  await check('1: Deterministic queue generation for identical seeds', () => {
    const q1 = buildSurvivalQueue(13579);
    const q2 = buildSurvivalQueue(13579);
    assert.deepEqual(q1, q2);
    assert.equal(q1.length, IMPLEMENTED_LEVELS);
  });

  // 2: Different seeds produce differing valid queues
  await check('2: Different seeds produce differing deterministic queues', () => {
    const a = buildSurvivalQueue(1001);
    const b = buildSurvivalQueue(2002);
    assert.equal(a.length, b.length);
    assert.notDeepEqual(a, b);
    assert.deepEqual(a, buildSurvivalQueue(1001));
  });

  // 3: No duplicate levels in queue
  await check('3: No duplicate levels across full Survival queue', () => {
    const q = buildSurvivalQueue(424242);
    assert.equal(new Set(q).size, q.length);
    assert.equal(q.length, 150);
  });

  // 4: All IDs strictly within production 1–150
  await check('4: All queue IDs are within production range 1–150', () => {
    const q = buildSurvivalQueue(98765);
    for (const id of q) {
      assert.ok(Number.isInteger(id) && id >= 1 && id <= IMPLEMENTED_LEVELS);
      assert.equal(isLevelImplemented(id), true);
    }
  });

  // 5: Zero World 4 prototype IDs (151–200)
  await check('5: Zero World 4 prototype IDs enter queue or controller', () => {
    const q = buildSurvivalQueue(777);
    assert.equal(q.some((id) => id > 150), false);
    const ctrl = createSurvivalController();
    ctrl.init({ seed: 1, queueOverride: [1, 151, 175, 200, 2, 1, -3, 999] });
    assert.deepEqual(ctrl.getQueue(), [1, 2]);
  });

  // 6: Invalid / unavailable level rejection and skip with diagnostic
  await check('6: Invalid or unavailable levels rejected & skipped with diagnostic', async () => {
    const l1 = await loadLevel(1);
    const l2 = await loadLevel(2);
    const fakeW4: LevelDef = { ...l1, id: 151 };
    const unsolvable: LevelDef = {
      id: 9,
      size: 2,
      tier: 'easy',
      tierLabel: 'Bad',
      arrowCount: 2,
      parMoves: 2,
      parTimeSec: 10,
      rewardCoins: 0,
      arrows: [
        { r: 0, c: 0, dir: 1 },
        { r: 0, c: 1, dir: 3 },
      ],
    };

    const ctrl = createSurvivalController();
    ctrl.init({ seed: 7, queueOverride: [1, 2] });
    assert.equal(validateSurvivalLevelDef(fakeW4), false);
    assert.equal(validateSurvivalLevelDef(unsolvable), false);
    assert.equal(ctrl.loadLevelIntoSlot(fakeW4).accepted, false);
    assert.equal(ctrl.loadLevelIntoSlot(unsolvable).accepted, false);

    const skipped = ctrl.skipCurrentLevel('load_error', 5000);
    assert.equal(skipped.lives, SURVIVAL_STARTING_LIVES);
    assert.equal(skipped.diagnostics.length, 1);
    assert.equal(skipped.diagnostics[0].levelId, 1);
    assert.equal(ctrl.getCurrentQueueLevelId(), 2);
    assert.equal(ctrl.loadLevelIntoSlot(l2).accepted, true);
  });

  // 7: Initial lives = 3
  await check('7: Initial lives = 3 (max 3) and ready state keeps lives untouched', async () => {
    const l1 = await loadLevel(1);
    const ctrl = createSurvivalController();
    const s = ctrl.init({ seed: 55, queueOverride: [1] });
    assert.equal(s.status, 'ready');
    assert.equal(s.lives, 3);
    assert.equal(s.maxLives, SURVIVAL_MAX_LIVES);
    ctrl.loadLevelIntoSlot(l1);
    assert.equal(ctrl.tick(50_000).lives, 3);
  });

  // 8: Valid arrow exit consumes 0 lives
  await check('8: Valid arrow exit consumes 0 lives', async () => {
    const l1 = await loadLevel(1);
    const ctrl = createSurvivalController();
    ctrl.init({ seed: 56, queueOverride: [1] });
    ctrl.loadLevelIntoSlot(l1);
    ctrl.start(1000);
    const hint = findBestHint(ctrl.getSnapshot().tiles.map((t) => ({ ...t })), l1.size)!;
    const res = ctrl.handleAction({ type: 'tap', tileId: hint.id, nowMs: 1200 });
    assert.equal(res.accepted, true);
    assert.equal(res.snapshot.lastOutcome, 'cleared');
    assert.equal(res.snapshot.lives, 3);
    assert.equal(res.snapshot.mistakes, 0);
  });

  // 9: Blocked tap consumes exactly 1 life
  await check('9: Blocked tap consumes exactly 1 life and resets streak/recovery counter', async () => {
    const l6 = await loadLevel(6);
    const blockedId = findBlockedTileId(l6);
    assert.notEqual(blockedId, null);

    const ctrl = createSurvivalController();
    ctrl.init({ seed: 57, queueOverride: [1, 6] });
    let t = await clearNextQueuedLevel(ctrl, 1000, true);
    assert.equal(ctrl.getSnapshot().streak, 1);
    assert.equal(ctrl.getSnapshot().recoveryStreakCounter, 1);

    ctrl.completeStageTransition(l6, t);
    const b = ctrl.handleAction({ type: 'tap', tileId: blockedId!, nowMs: t + 200 });
    assert.equal(b.accepted, true);
    assert.equal(b.snapshot.lastOutcome, 'blocked');
    assert.equal(b.snapshot.lives, 2);
    assert.equal(b.snapshot.mistakes, 1);
    assert.equal(b.snapshot.streak, 0);
    assert.equal(b.snapshot.recoveryStreakCounter, 0);
  });

  // 10: Invalid / non-arrow UI actions consume 0 lives
  await check('10: Invalid/non-arrow UI actions and duplicate taps consume 0 lives', async () => {
    const l6 = await loadLevel(6);
    const blockedId = findBlockedTileId(l6)!;
    const ctrl = createSurvivalController();
    ctrl.init({ seed: 58, queueOverride: [1, 6] });
    const t = await clearNextQueuedLevel(ctrl, 1000, true);
    ctrl.completeStageTransition(l6, t);

    assert.equal(ctrl.handleAction({ type: 'noop' }).accepted, false);
    assert.equal(ctrl.handleAction({ type: 'tap', tileId: 99999, nowMs: t + 200 }).accepted, false);
    assert.equal(ctrl.getSnapshot().lives, 3);
    assert.equal(ctrl.getSnapshot().streak, 1);

    // First blocked tap costs 1 life; duplicate tap inside 120ms guard costs 0 extra
    assert.equal(ctrl.handleAction({ type: 'tap', tileId: blockedId, nowMs: t + 400 }).accepted, true);
    const dup = ctrl.handleAction({ type: 'tap', tileId: blockedId, nowMs: t + 450 });
    assert.equal(dup.accepted, false);
    assert.equal(dup.reason, 'duplicate_tap');
    assert.equal(dup.snapshot.lives, 2);
  });

  // 11: 0 lives enters lost exactly once and never goes negative
  await check('11: Reaching 0 lives enters Lost exactly once and never goes negative', async () => {
    const l6 = await loadLevel(6);
    const blockedId = findBlockedTileId(l6)!;
    const ctrl = createSurvivalController();
    ctrl.init({ seed: 59, queueOverride: [6] });
    ctrl.loadLevelIntoSlot(l6);
    ctrl.start(1000);

    ctrl.handleAction({ type: 'tap', tileId: blockedId, nowMs: 1200 });
    ctrl.handleAction({ type: 'tap', tileId: blockedId, nowMs: 1500 });
    const final = ctrl.handleAction({ type: 'tap', tileId: blockedId, nowMs: 1800 });
    assert.equal(final.accepted, true);
    assert.equal(final.snapshot.status, 'lost');
    assert.equal(final.snapshot.failureReason, 'out_of_lives');
    assert.equal(final.snapshot.lives, 0);

    const extra = ctrl.handleAction({ type: 'tap', tileId: blockedId, nowMs: 2200 });
    assert.equal(extra.accepted, false);
    assert.equal(extra.reason, 'terminal_state');
    assert.equal(extra.snapshot.lives, 0);
  });

  // 12: Terminal states reject further actions
  await check('12: Terminal Won state rejects further taps and hints', async () => {
    const ctrl = createSurvivalController();
    ctrl.init({ seed: 60, queueOverride: [1] });
    const t = await clearNextQueuedLevel(ctrl, 1000, true);
    assert.equal(ctrl.getSnapshot().status, 'won');
    assert.equal(ctrl.handleAction({ type: 'tap', tileId: 1, nowMs: t + 300 }).reason, 'terminal_state');
    assert.equal(ctrl.handleAction({ type: 'hint', nowMs: t + 300 }).reason, 'terminal_state');
  });

  // 13: Combo/streak increments on clears and resets on blocked tap
  await check('13: Streak increments per clear, tracks bestStreak, and resets on mistake', async () => {
    const l6 = await loadLevel(6);
    const blockedId = findBlockedTileId(l6)!;
    const ctrl = createSurvivalController();
    ctrl.init({ seed: 61, queueOverride: [1, 2, 6] });
    let t = await clearNextQueuedLevel(ctrl, 1000, true);
    assert.equal(ctrl.getSnapshot().streak, 1);
    t = await clearNextQueuedLevel(ctrl, t, false);
    assert.equal(ctrl.getSnapshot().streak, 2);
    assert.equal(ctrl.getSnapshot().bestStreak, 2);

    ctrl.completeStageTransition(l6, t);
    ctrl.handleAction({ type: 'tap', tileId: blockedId, nowMs: t + 200 });
    assert.equal(ctrl.getSnapshot().streak, 0);
    assert.equal(ctrl.getSnapshot().bestStreak, 2);
  });

  // 14: Combo multiplier capped at 3.0x
  await check('14: Combo multiplier follows formula and caps at 3.0x', () => {
    assert.equal(getSurvivalComboMultiplier(0), 1);
    assert.equal(getSurvivalComboMultiplier(1), 1);
    assert.equal(getSurvivalComboMultiplier(2), 1.25);
    assert.equal(getSurvivalComboMultiplier(5), 2.0);
    assert.equal(getSurvivalComboMultiplier(9), 3.0);
    assert.equal(getSurvivalComboMultiplier(50), SURVIVAL_MAX_COMBO_MULTIPLIER);
  });

  // 15: Single clear score applied atomically once per queue entry
  await check('15: Clear score matches formula and applies exactly once per level', async () => {
    const l1 = await loadLevel(1);
    const ctrl = createSurvivalController();
    ctrl.init({ seed: 62, queueOverride: [1, 2] });
    ctrl.loadLevelIntoSlot(l1);
    ctrl.start(1000);

    // Partial clear grants 0 score
    const h = findBestHint(ctrl.getSnapshot().tiles.map((x) => ({ ...x })), l1.size)!;
    ctrl.handleAction({ type: 'tap', tileId: h.id, nowMs: 1200 });
    assert.equal(ctrl.getSnapshot().score, 0);

    const t = solveActiveLevel(ctrl, l1.size, 1500);
    const expected = calculateSurvivalClearScore({
      tier: l1.tier,
      arrowCount: l1.arrows.length,
      streak: 1,
    });
    assert.equal(ctrl.getSnapshot().status, 'stage_transition');
    assert.equal(ctrl.getSnapshot().score, expected.total);

    // Duplicate tap during transition adds 0
    assert.equal(ctrl.handleAction({ type: 'tap', tileId: 1, nowMs: t + 200 }).accepted, false);
    assert.equal(ctrl.getSnapshot().score, expected.total);
  });

  // 16: Five consecutive clears recover +1 life when lives < 3
  await check('16: Five consecutive clears recover +1 life when below max lives', async () => {
    const l6 = await loadLevel(6);
    const blockedId = findBlockedTileId(l6)!;
    const ctrl = createSurvivalController();
    ctrl.init({ seed: 63, queueOverride: [6, 1, 2, 3, 4, 5] });
    ctrl.loadLevelIntoSlot(l6);
    ctrl.start(1000);
    ctrl.handleAction({ type: 'tap', tileId: blockedId, nowMs: 1200 });
    assert.equal(ctrl.getSnapshot().lives, 2);

    let t = solveActiveLevel(ctrl, l6.size, 1500); // clear #1
    for (let i = 0; i < 3; i++) {
      t = await clearNextQueuedLevel(ctrl, t, false); // clears #2..4
      assert.equal(ctrl.getSnapshot().lives, 2);
      assert.equal(ctrl.getSnapshot().lastRecoveryAwarded, false);
    }
    t = await clearNextQueuedLevel(ctrl, t, false); // clear #5 -> recover +1!
    assert.equal(ctrl.getSnapshot().lives, 3);
    assert.equal(ctrl.getSnapshot().recoveryEventsUsed, 1);
    assert.equal(ctrl.getSnapshot().lastRecoveryAwarded, true);
  });

  // 17: Lives never exceed 3 even on 5-clear streak at full lives
  await check('17: Lives never exceed maximum of 3 on full-health 5-clear streak', async () => {
    const ctrl = createSurvivalController();
    ctrl.init({ seed: 64, queueOverride: [1, 2, 3, 4, 5] });
    let t = await clearNextQueuedLevel(ctrl, 1000, true);
    for (let i = 0; i < 4; i++) {
      t = await clearNextQueuedLevel(ctrl, t, false);
    }
    assert.equal(ctrl.getSnapshot().lives, 3);
    assert.equal(ctrl.getSnapshot().recoveryEventsUsed, 0);
    assert.equal(ctrl.getSnapshot().lastRecoveryAwarded, false);
  });

  // 18: Recovery capped at 2 events per run
  await check('18: Recovery events strictly capped at 2 per run', async () => {
    const l6 = await loadLevel(6);
    const blockedId = findBlockedTileId(l6)!;
    const ctrl = createSurvivalController();
    // 16 levels: 3 cycles of 5 clears after taking 1 damage each time
    const seq = [6, 1, 2, 3, 4, 6, 1, 2, 3, 4, 6, 1, 2, 3, 4, 5];
    // queueOverride deduplicates IDs, so use 16 unique easy/medium classic IDs with a blocked tile at indices 0, 5, 10
    const uniqueQueue = [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21];
    assert.equal(seq.length, uniqueQueue.length);
    ctrl.init({ seed: 65, queueOverride: uniqueQueue });

    const takeOneDamageThenClear = async (
      levelIdx: number,
      startMs: number,
      isFirst: boolean
    ): Promise<number> => {
      const id = uniqueQueue[levelIdx];
      const lvl = await loadLevel(id);
      if (isFirst) {
        ctrl.loadLevelIntoSlot(lvl);
        ctrl.start(startMs);
      } else {
        ctrl.completeStageTransition(lvl, startMs);
      }
      const bId = findBlockedTileId(lvl);
      if (bId !== null) {
        ctrl.handleAction({ type: 'tap', tileId: bId, nowMs: startMs + 200 });
      }
      return solveActiveLevel(ctrl, lvl.size, startMs + 500);
    };

    // Cycle 1: damage on #0, then 4 clean clears -> 5th consecutive clear recovers life #1
    let t = await takeOneDamageThenClear(0, 1000, true);
    assert.equal(ctrl.getSnapshot().lives, 2);
    for (let i = 1; i <= 5; i++) {
      t = await clearNextQueuedLevel(ctrl, t, false);
    }
    assert.equal(ctrl.getSnapshot().lives, 3);
    assert.equal(ctrl.getSnapshot().recoveryEventsUsed, 1);

    // Cycle 2: damage on #6, then 5 clean clears -> recovers life #2
    t = await takeOneDamageThenClear(6, t, false);
    assert.equal(ctrl.getSnapshot().lives, 2);
    for (let i = 7; i <= 11; i++) {
      t = await clearNextQueuedLevel(ctrl, t, false);
    }
    assert.equal(ctrl.getSnapshot().lives, 3);
    assert.equal(ctrl.getSnapshot().recoveryEventsUsed, 2);

    // Cycle 3: damage on #12, then 3+ clean clears (with fresh 1..5 in a separate test? No, check total recoveries never exceeds 2!)
    const l12 = await loadLevel(uniqueQueue[12]);
    const b12 = findBlockedTileId(l12);
    assert.notEqual(blockedId, null);
    if (b12 !== null) {
      ctrl.completeStageTransition(l12, t);
      ctrl.handleAction({ type: 'tap', tileId: b12, nowMs: t + 200 });
      t = solveActiveLevel(ctrl, l12.size, t + 500);
    } else {
      t = await clearNextQueuedLevel(ctrl, t, false);
    }
    // Verify with a fresh dedicated 18-level queue where cycle 3 completes all 5 clean clears
    const ctrl2 = createSurvivalController();
    const q3 = [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23];
    ctrl2.init({ seed: 66, queueOverride: q3 });
    // Take 1 damage on idx 0, clear 5 (recovery 1) -> lives 3, rec 1
    let t2 = 1000;
    const d0 = await loadLevel(q3[0]);
    ctrl2.loadLevelIntoSlot(d0);
    ctrl2.start(t2);
    ctrl2.handleAction({ type: 'tap', tileId: findBlockedTileId(d0)!, nowMs: t2 + 200 });
    t2 = solveActiveLevel(ctrl2, d0.size, t2 + 500);
    for (let i = 1; i <= 4; i++) t2 = await clearNextQueuedLevel(ctrl2, t2, false);
    assert.equal(ctrl2.getSnapshot().recoveryEventsUsed, 1);
    assert.equal(ctrl2.getSnapshot().lives, 3);

    // Take 1 damage on idx 5, clear 5 (recovery 2) -> lives 3, rec 2
    const d5 = await loadLevel(q3[5]);
    ctrl2.completeStageTransition(d5, t2);
    ctrl2.handleAction({ type: 'tap', tileId: findBlockedTileId(d5)!, nowMs: t2 + 200 });
    t2 = solveActiveLevel(ctrl2, d5.size, t2 + 500);
    for (let i = 6; i <= 9; i++) t2 = await clearNextQueuedLevel(ctrl2, t2, false);
    assert.equal(ctrl2.getSnapshot().recoveryEventsUsed, 2);
    assert.equal(ctrl2.getSnapshot().lives, 3);

    // Take 1 damage on idx 10, clear 6 clean levels -> MUST stay at 2 lives & 2/2 recoveries!
    const d10 = await loadLevel(q3[10]);
    ctrl2.completeStageTransition(d10, t2);
    ctrl2.handleAction({ type: 'tap', tileId: findBlockedTileId(d10)!, nowMs: t2 + 200 });
    t2 = solveActiveLevel(ctrl2, d10.size, t2 + 500);
    for (let i = 11; i <= 16; i++) t2 = await clearNextQueuedLevel(ctrl2, t2, false);
    assert.equal(ctrl2.getSnapshot().recoveryEventsUsed, SURVIVAL_MAX_RECOVERY_EVENTS_PER_RUN);
    assert.equal(ctrl2.getSnapshot().lives, 2);
    assert.equal(ctrl2.getSnapshot().lastRecoveryAwarded, false);
  });

  // 19: Restart resets all run state
  await check('19: Restart resets lives, streak, recovery, score, clears, and diagnostics', async () => {
    const l6 = await loadLevel(6);
    const ctrl = createSurvivalController();
    ctrl.init({ seed: 67, queueOverride: [6, 1] });
    ctrl.loadLevelIntoSlot(l6);
    ctrl.start(1000);
    ctrl.handleAction({ type: 'tap', tileId: findBlockedTileId(l6)!, nowMs: 1200 });
    solveActiveLevel(ctrl, l6.size, 1500);
    assert.equal(ctrl.getSnapshot().lives, 2);
    assert.equal(ctrl.getSnapshot().levelsCleared, 1);

    const reset = ctrl.restart();
    assert.equal(reset.accepted, true);
    assert.equal(reset.snapshot.status, 'ready');
    assert.equal(reset.snapshot.lives, 3);
    assert.equal(reset.snapshot.streak, 0);
    assert.equal(reset.snapshot.bestStreak, 0);
    assert.equal(reset.snapshot.recoveryEventsUsed, 0);
    assert.equal(reset.snapshot.recoveryStreakCounter, 0);
    assert.equal(reset.snapshot.score, 0);
    assert.equal(reset.snapshot.levelsCleared, 0);
    assert.equal(reset.snapshot.arrowsCleared, 0);
  });

  // 20: Pause/resume preserves exact state
  await check('20: Pause/resume preserves lives, streak, score, remaining arrows, and elapsedMs', async () => {
    const l1 = await loadLevel(1);
    const ctrl = createSurvivalController();
    ctrl.init({ seed: 68, queueOverride: [1, 2] });
    ctrl.loadLevelIntoSlot(l1);
    ctrl.start(1000);
    ctrl.tick(2500);
    const before = ctrl.pause(3000).snapshot;
    assert.equal(before.status, 'paused');
    assert.equal(before.elapsedMs, 2000);
    assert.equal(ctrl.tick(99_000).elapsedMs, 2000);
    assert.equal(ctrl.handleAction({ type: 'hint', nowMs: 99_000 }).accepted, false);

    const after = ctrl.resume(100_000).snapshot;
    assert.equal(after.status, 'playing');
    assert.equal(after.lives, before.lives);
    assert.equal(after.streak, before.streak);
    assert.equal(after.score, before.score);
    assert.equal(after.remainingArrows, before.remainingArrows);
    assert.equal(ctrl.tick(101_200).elapsedMs, 3200);
  });

  // 21: Persistence & sanitization
  await check('21: Survival persistence clamps lives (0..3), recoveries (0..2), and non-neg ints', () => {
    const dirty = sanitizeSurvivalData({
      bestScore: -100,
      bestLevelsCleared: 4.9,
      bestStreak: Number.NaN,
      bestDurationMs: Number.POSITIVE_INFINITY,
      totalRuns: -2,
      lastPlayedAtMs: 1234.8,
      lastRunSummary: {
        score: 500.7,
        levelsCleared: 3,
        bestStreak: 3,
        arrowsCleared: 28,
        durationMs: 9000,
        livesRemaining: 99,
        recoveryEventsUsed: 50,
        outcome: 'bogus',
        playedAtMs: 1234.8,
      },
    });
    assert.ok(dirty);
    assert.equal(dirty.bestScore, 0);
    assert.equal(dirty.bestLevelsCleared, 4);
    assert.equal(dirty.bestStreak, 0);
    assert.equal(dirty.bestDurationMs, 0);
    assert.equal(dirty.totalRuns, 0);
    assert.equal(dirty.lastRunSummary?.livesRemaining, 3);
    assert.equal(dirty.lastRunSummary?.recoveryEventsUsed, 2);
    assert.equal(dirty.lastRunSummary?.outcome, 'lost');

    let save = createDefaultSave();
    save = recordSurvivalRunResult(
      save,
      {
        score: 1200,
        levelsCleared: 6,
        bestStreak: 5,
        arrowsCleared: 60,
        durationMs: 45_000,
        livesRemaining: 2,
        recoveryEventsUsed: 1,
        outcome: 'lost',
      },
      10_000
    );
    const sv = ensureSurvivalData(save);
    assert.equal(sv.bestScore, 1200);
    assert.equal(sv.bestLevelsCleared, 6);
    assert.equal(sv.bestStreak, 5);
    assert.equal(sv.totalRuns, 1);
  });

  // 22: Save v2 compatibility
  await check('22: Save schema v2 backward compatibility with missing modeData', () => {
    const legacy = migrateSave({
      schemaVersion: 2,
      unlockedLevel: 19,
      coins: 120,
      progress: { 1: { stars: 3, bestScore: 400, bestTimeSec: 15, completed: true } },
    });
    assert.equal(legacy.schemaVersion, SAVE_SCHEMA_VERSION);
    assert.equal(legacy.schemaVersion, 2);
    assert.equal(legacy.unlockedLevel, 19);
    assert.equal(legacy.modeData, undefined);
  });

  // 23: Limited Moves and Time Attack records preserved
  await check('23: Recording Survival runs preserves Limited Moves and Time Attack records', () => {
    let save = createDefaultSave();
    save = recordLimitedMovesStageResult(save, 1, { won: true, movesRemaining: 4, stars: 3 }, 1000);
    save = recordTimeAttackRunResult(
      save,
      { tier: 'normal', score: 750, levelsCleared: 2, arrowsCleared: 20, remainingTimeMs: 30_000, outcome: 'lost' },
      2000
    );
    const lmBefore = JSON.stringify(save.modeData?.limitedMoves);
    const taBefore = JSON.stringify(save.modeData?.timeAttack);

    save = recordSurvivalRunResult(
      save,
      {
        score: 900,
        levelsCleared: 4,
        bestStreak: 4,
        arrowsCleared: 40,
        durationMs: 25_000,
        livesRemaining: 0,
        recoveryEventsUsed: 0,
        outcome: 'lost',
      },
      3000
    );
    assert.equal(JSON.stringify(save.modeData?.limitedMoves), lmBefore);
    assert.equal(JSON.stringify(save.modeData?.timeAttack), taBefore);

    const combined = sanitizeModeData({
      limitedMoves: { stages: { '1': { completed: true, bestMovesRemaining: 4, bestStars: 3, attempts: 1 } }, totalClears: 1 },
      timeAttack: { tiers: { normal: { bestScore: 750, bestLevelsCleared: 2, bestArrowsCleared: 20, runs: 1, lastPlayedAtMs: 2000 } } },
      survival: { bestScore: 900, bestLevelsCleared: 4, bestStreak: 4, totalRuns: 1 },
    });
    assert.ok(combined?.limitedMoves.stages[1]?.completed);
    assert.equal(combined?.timeAttack?.tiers.normal.bestScore, 750);
    assert.equal(combined?.survival?.bestScore, 900);
  });

  // 24: Shared daily coin cap, idempotency, durable milestones, clock-tamper
  await check('24: Shared DAILY_MODE_COIN_CAP, idempotency, milestones, and clock-tamper guard', () => {
    let save = createDefaultSave();
    const t0 = Date.UTC(2026, 11, 24, 14, 0, 0);

    // Zero clears -> zero coins
    const zero = awardSurvivalRunCoins(save, { levelsCleared: 0, bestStreak: 0, outcome: 'lost', runId: 's0', nowMs: t0 });
    assert.equal(zero.coinsAwarded, 0);

    // First run with 5-clear streak grants first clear + streak 5 milestones + replay coins
    const r1 = awardSurvivalRunCoins(save, { levelsCleared: 5, bestStreak: 5, outcome: 'lost', runId: 's1', nowMs: t0 });
    assert.equal(
      r1.milestoneBonus,
      SURVIVAL_FIRST_CLEAR_MILESTONE_COINS + SURVIVAL_STREAK_5_MILESTONE_COINS
    );
    assert.equal(r1.replayCoins, 5 * SURVIVAL_COINS_PER_CLEAR);
    save = r1.nextSave;

    // Duplicate runId rejected
    const dup = awardSurvivalRunCoins(save, { levelsCleared: 10, bestStreak: 10, outcome: 'won', runId: 's1', nowMs: t0 + 1000 });
    assert.equal(dup.duplicateRun, true);
    assert.equal(dup.coinsAwarded, 0);

    // Survive >160 key eviction: first clear & streak 5 MUST NOT repeat, while streak 10 & full clear DO grant once
    save = {
      ...save,
      claimedRewardKeys: Array.from({ length: MAX_CLAIMED_KEYS + 30 }, (_, i) => `evict:${i}`),
    };
    const r2 = awardSurvivalRunCoins(save, { levelsCleared: 12, bestStreak: 10, outcome: 'won', runId: 's2', nowMs: t0 + 2000 });
    assert.equal(
      r2.milestoneBonus,
      SURVIVAL_STREAK_10_MILESTONE_COINS + SURVIVAL_FULL_QUEUE_BONUS_COINS
    );
    assert.equal(r2.replayCoins, SURVIVAL_MAX_RUN_REPLAY_COINS);
    save = r2.nextSave;

    // Clock tamper guard blocks replay coins
    const tam = awardSurvivalRunCoins(save, { levelsCleared: 3, bestStreak: 3, outcome: 'lost', runId: 's3', nowMs: t0 - 3_600_000 });
    assert.equal(tam.clockTampered, true);
    assert.equal(tam.replayCoins, 0);

    // Shared daily cap across Survival + Time Attack + Limited Moves
    let totalSharedReplay = r1.replayCoins + r2.replayCoins;
    let t = t0 + 5_000;
    for (let i = 0; i < 25; i++) {
      const sv = awardSurvivalRunCoins(save, { levelsCleared: 4, bestStreak: 3, outcome: 'lost', runId: `sv-${i}`, nowMs: t });
      totalSharedReplay += sv.replayCoins;
      save = sv.nextSave;
      t += 1000;
      const ta = awardTimeAttackRunCoins(save, { tier: 'easy', levelsCleared: 2, outcome: 'lost', runId: `ta-${i}`, nowMs: t });
      totalSharedReplay += ta.replayCoins;
      save = ta.nextSave;
      t += 1000;
      const lm = awardLimitedMovesCompletionCoins(
        recordLimitedMovesStageResult(save, 1, { won: true, movesRemaining: 5, stars: 3 }, t),
        { levelId: 1, mistakes: 1, nowMs: t }
      );
      totalSharedReplay += lm.replayCoins;
      save = lm.nextSave;
      t += 1000;
      if (sv.dailyCapReached) break;
    }
    assert.equal(totalSharedReplay, DAILY_MODE_COIN_CAP);
  });

  // 25: ModesHubScreen & SurvivalModals SSR checks
  await check('25: ModesHubScreen shows all 4 Available modes; SurvivalModals SSR', () => {
    const theme = getThemeById('porcelain');
    const save = createDefaultSave();
    const hubHtml = renderToStaticMarkup(
      React.createElement(ModesHubScreen, {
        theme,
        save,
        subView: 'root',
        onChangeSubView: () => {},
        onBack: () => {},
        onSelectLimitedMovesStage: () => {},
        onSelectTimeAttackTier: () => {},
        onSelectSurvival: () => {},
        onSelectBoss: () => {},
      })
    );
    assert.ok(hubHtml.includes('Limited Moves'));
    assert.ok(hubHtml.includes('Time Attack'));
    assert.ok(hubHtml.includes('Survival Mode'));
    assert.ok(hubHtml.includes('Boss Challenge'));
    assert.equal((hubHtml.match(/Available/g) ?? []).length, 4);
    assert.equal((hubHtml.match(/Coming Soon/g) ?? []).length, 0);
    assert.equal(GAME_MODE_CATALOG.filter((m) => !m.available).length, 0);

    const pauseHtml = renderToStaticMarkup(
      React.createElement(SurvivalPauseModal, {
        theme,
        lives: 2,
        score: 480,
        levelsCleared: 3,
        onResume: () => {},
        onRestart: () => {},
        onHub: () => {},
        onHome: () => {},
      })
    );
    assert.ok(pauseHtml.includes('Paused'));
    assert.ok(pauseHtml.includes('2 lives'));

    const summaryHtml = renderToStaticMarkup(
      React.createElement(SurvivalSummaryModal, {
        theme,
        outcome: 'lost',
        score: 1200,
        bestScore: 1200,
        isNewBest: true,
        levelsCleared: 5,
        bestStreak: 4,
        arrowsCleared: 48,
        recoveryEventsUsed: 1,
        coinsEarned: 15,
        dailyCapReached: false,
        onReplay: () => {},
        onHub: () => {},
      })
    );
    assert.ok(summaryHtml.includes('Out of Lives'));
    assert.ok(summaryHtml.includes('New Best Score'));
    assert.ok(summaryHtml.includes('1/2 recovered'));
  });

  // 26: Classic 150/150 production regression
  await check('26: Classic 150/150 levels solvable with valid hints', async () => {
    for (let id = 1; id <= 150; id++) {
      const lvl = await loadLevel(id);
      assert.equal(verifySolvable(lvl.size, lvl.arrows), true, `Classic L${id} not solvable`);
      assert.ok(findBestHint(createTilesFromLevel(lvl), lvl.size), `Classic L${id} missing hint`);
    }
  });

  // 27: All 7 SHA-256 baseline hashes
  await check('27: All 7 SHA-256 baseline hashes match identically', async () => {
    const backupRawBuf = fs.readFileSync('backups/levels-1-150-backup.json');
    assert.equal(sha256(backupRawBuf), EXPECTED_SHA.backupRaw);
    const backupParsed = JSON.parse(backupRawBuf.toString('utf8')) as { sha256: string };
    assert.equal(backupParsed.sha256, EXPECTED_SHA.backupPayload);

    const { PROTOTYPE_LEVELS_1_TO_20 } = await import('../src/game/prototypes/levels1to20');
    const { PROTOTYPE_LEVELS_21_TO_50 } = await import('../src/game/prototypes/levels21to50');
    const { PROTOTYPE_LEVELS_51_TO_80 } = await import('../src/game/prototypes/levels51to80');
    const { getLevel } = await import('../src/game/levels');
    const { WORLD_3_LEVELS } = await import('../src/game/worlds/world3');

    assert.equal(sha256(JSON.stringify(PROTOTYPE_LEVELS_1_TO_20.map((e) => e.level))), EXPECTED_SHA.p1_20);
    assert.equal(sha256(JSON.stringify(PROTOTYPE_LEVELS_21_TO_50.map((e) => e.level))), EXPECTED_SHA.p21_50);
    assert.equal(sha256(JSON.stringify(PROTOTYPE_LEVELS_51_TO_80.map((e) => e.level))), EXPECTED_SHA.p51_80);
    assert.equal(sha256(JSON.stringify(Array.from({ length: 20 }, (_, i) => getLevel(81 + i)))), EXPECTED_SHA.p81_100);
    assert.equal(sha256(JSON.stringify(WORLD_3_LEVELS)), EXPECTED_SHA.w3_101_150);
  });

  // 28: World 4 remains locked
  await check('28: World 4 remains locked & prototype-only', () => {
    assert.equal(IMPLEMENTED_LEVELS, 150);
    assert.equal(WORLDS[3].implemented, false);
    assert.equal(WORLDS[3].status, 'upcoming');
    assert.equal(isLevelImplemented(150), true);
    assert.equal(isLevelImplemented(151), false);
  });

  // 29: Controller immutability, no Undo method, classic save untouched
  await check('29: Snapshot immutability, no Undo exposed, and classic save untouched', async () => {
    const l1 = await loadLevel(1);
    const ctrl = createSurvivalController();
    const snap = ctrl.init({ seed: 99, queueOverride: [1] });
    ctrl.loadLevelIntoSlot(l1);
    const loadedSnap = ctrl.getSnapshot();
    assert.ok(Object.isFrozen(snap));
    assert.ok(Object.isFrozen(loadedSnap.tiles));
    assert.ok(Object.isFrozen(loadedSnap.tiles[0]));
    assert.equal('undo' in (ctrl as unknown as Record<string, unknown>), false);

    const save = createDefaultSave();
    const baseProgress = JSON.stringify(save.progress);
    const baseAch = JSON.stringify(save.achievements);
    const baseDaily = JSON.stringify(save.dailyChallengeState);
    const updated = recordSurvivalRunResult(save, {
      score: 300,
      levelsCleared: 1,
      bestStreak: 1,
      arrowsCleared: 9,
      durationMs: 5000,
      livesRemaining: 0,
      recoveryEventsUsed: 0,
      outcome: 'lost',
    });
    assert.equal(JSON.stringify(updated.progress), baseProgress);
    assert.equal(JSON.stringify(updated.achievements), baseAch);
    assert.equal(JSON.stringify(updated.dailyChallengeState), baseDaily);
    assert.equal(updated.unlockedLevel, 1);
  });

  console.log(`\nALL_STAGE6_3_SURVIVAL_TESTS_PASSED=${passed}`);
}

main().catch((err) => {
  console.error('STAGE6_3_TEST_FAILED:', err);
  process.exit(1);
});
