import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ModesHubScreen } from '../src/components/modes/ModesHubScreen';
import {
  checkArrowPath,
  createTilesFromLevel,
  findBestHint,
  verifySolvable,
} from '../src/game/boardRules';
import { HINT_COST, MAX_CLAIMED_KEYS } from '../src/game/economy';
import { isLevelImplemented, loadLevel } from '../src/game/levelLoader';
import {
  createLimitedMovesController,
  LIMITED_MOVES_STAGE_LEVEL_IDS,
} from '../src/game/modes/limitedMoves';
import {
  awardLimitedMovesCompletionCoins,
  consumeHintForMode,
  DAILY_MODE_COIN_CAP,
  LIMITED_MOVES_FIRST_CLEAR_COINS,
  LIMITED_MOVES_PERFECT_BONUS_COINS,
  LIMITED_MOVES_REPLAY_COINS,
  spendCoinsForModeHint,
} from '../src/game/modes/modeRewards';
import {
  ensureModeData,
  recordLimitedMovesStageResult,
  sanitizeModeData,
} from '../src/game/modes/modeStorage';
import {
  calculateLimitedMovesBudget,
  calculateLimitedMovesScore,
  calculateLimitedMovesStars,
  getDifficultySlack,
} from '../src/game/modes/scoring';
import { GAME_MODE_CATALOG } from '../src/game/modes/types';
import {
  createDefaultSave,
  migrateSave,
  SAVE_SCHEMA_VERSION,
} from '../src/game/storage';
import { getThemeById } from '../src/game/themes';
import { DifficultyTier, LevelDef } from '../src/game/types';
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

async function main() {
  let passed = 0;
  const check = async (name: string, fn: () => void | Promise<void>) => {
    await fn();
    passed += 1;
    console.log(`PASS [${passed}] ${name}`);
  };

  // A. Shared foundation
  await check('A1: Mode catalog exposes all 4 modes as Available', () => {
    assert.equal(GAME_MODE_CATALOG.length, 4);
    const available = GAME_MODE_CATALOG.filter((m) => m.available);
    const comingSoon = GAME_MODE_CATALOG.filter((m) => !m.available);
    assert.deepEqual(
      available.map((m) => m.id).sort(),
      ['boss_challenge', 'limited_moves', 'survival', 'time_attack']
    );
    assert.equal(comingSoon.length, 0);
  });

  await check('A2: Shared lifecycle init/start/pause/resume/restart & immutable snapshots', async () => {
    const level1 = await loadLevel(1);
    const ctrl = createLimitedMovesController();

    const s0 = ctrl.getSnapshot();
    assert.equal(s0.status, 'idle');

    // Invalid actions before init
    assert.equal(ctrl.start(1000).accepted, false);
    assert.equal(ctrl.pause(1000).accepted, false);
    assert.equal(ctrl.resume(1000).accepted, false);
    assert.equal(ctrl.restart(1000).accepted, false);

    const ready = ctrl.init({ level: level1, stageIndex: 0, totalStages: 20 });
    assert.equal(ready.status, 'ready');
    assert.equal(ready.movesUsed, 0);
    assert.equal(ready.remainingArrows, level1.arrows.length);

    // Immutability check (Object.freeze)
    assert.ok(Object.isFrozen(ready));
    assert.ok(Object.isFrozen(ready.extra));
    assert.ok(Object.isFrozen(ready.extra.tiles));
    assert.ok(Object.isFrozen(ready.extra.tiles[0]));

    // Cannot tap while in ready state
    assert.equal(ctrl.handleAction({ type: 'tap', tileId: 1, nowMs: 1000 }).accepted, false);

    const started = ctrl.start(1000);
    assert.equal(started.accepted, true);
    assert.equal(started.snapshot.status, 'playing');

    // Double start rejected
    assert.equal(ctrl.start(1010).accepted, false);

    // Pause / resume + tick freeze
    const paused = ctrl.pause(1500);
    assert.equal(paused.accepted, true);
    assert.equal(paused.snapshot.status, 'paused');
    assert.equal(paused.snapshot.elapsedMs, 500);

    const tickedWhilePaused = ctrl.tick(9999);
    assert.equal(tickedWhilePaused.elapsedMs, 500);
    assert.equal(ctrl.handleAction({ type: 'hint', nowMs: 9999 }).accepted, false);

    const resumed = ctrl.resume(2000);
    assert.equal(resumed.accepted, true);
    assert.equal(resumed.snapshot.status, 'playing');
    assert.equal(ctrl.tick(2400).elapsedMs, 900);

    // Invalid action / noop rejected safely
    assert.equal(ctrl.handleAction({ type: 'noop' }).accepted, false);
    assert.equal(ctrl.handleAction({ type: 'tap', tileId: 99999, nowMs: 2500 }).accepted, false);
    assert.equal(ctrl.getSnapshot().movesUsed, 0);

    // No undo method exposed
    assert.equal('undo' in (ctrl as unknown as Record<string, unknown>), false);

    // Restart resets cleanly
    const hintRes = ctrl.handleAction({ type: 'hint', nowMs: 2600 });
    assert.equal(hintRes.accepted, true);
    const restarted = ctrl.restart(3000);
    assert.equal(restarted.accepted, true);
    assert.equal(restarted.snapshot.status, 'playing');
    assert.equal(restarted.snapshot.hintsUsed, 0);
    assert.equal(restarted.snapshot.hintTileId, null);
    assert.equal(restarted.snapshot.movesUsed, 0);
    assert.equal(restarted.snapshot.movesRemaining, restarted.snapshot.extra.moveBudget);
  });

  // B. Limited Moves gameplay
  await check('B1: Budget calculation covers all difficulty tiers deterministically', () => {
    const expected: Record<DifficultyTier, number> = {
      easy: 5,
      medium: 3,
      hard: 2,
      expert: 1,
      very_hard: 1,
    };
    for (const [tier, slack] of Object.entries(expected) as Array<[DifficultyTier, number]>) {
      assert.equal(getDifficultySlack(tier), slack);
      assert.equal(calculateLimitedMovesBudget(10, tier), 10 + slack);
    }
    assert.equal(calculateLimitedMovesStars(0, 5, 0), 3);
    assert.equal(calculateLimitedMovesStars(0, 5, 1), 2);
    assert.equal(calculateLimitedMovesStars(5, 5, 0), 1);
    assert.ok(
      calculateLimitedMovesScore({ arrowCount: 10, movesRemaining: 5, maxCombo: 10, hintsUsed: 0 }) >
        calculateLimitedMovesScore({ arrowCount: 10, movesRemaining: 0, maxCombo: 5, hintsUsed: 2 })
    );
  });

  await check('B2: All 20 curated stages are strictly production 1–150 & solvable', async () => {
    assert.equal(LIMITED_MOVES_STAGE_LEVEL_IDS.length, 20);
    for (const id of LIMITED_MOVES_STAGE_LEVEL_IDS) {
      assert.ok(id >= 1 && id <= IMPLEMENTED_LEVELS, `Level ${id} out of production bounds`);
      assert.equal(isLevelImplemented(id), true);
      const lvl = await loadLevel(id);
      assert.equal(verifySolvable(lvl.size, lvl.arrows), true, `Level ${id} not solvable`);
    }
  });

  await check('B3: Valid tap = 1 move, blocked tap = 1 move, hint = 0 moves, duplicate tap rejected, win & terminal guard', async () => {
    const lvl = await loadLevel(6); // guaranteed to have a blocked arrow initially
    const blockedId = findBlockedTileId(lvl);
    assert.notEqual(blockedId, null, 'Expected a blocked arrow on Level 6');

    const ctrl = createLimitedMovesController();
    ctrl.init({ level: lvl, stageIndex: 2, totalStages: 20 });
    ctrl.start(1000);
    const budget = ctrl.getSnapshot().extra.moveBudget;

    // Hint consumes zero moves and highlights legal move
    const h = ctrl.handleAction({ type: 'hint', nowMs: 1100 });
    assert.equal(h.accepted, true);
    assert.equal(h.snapshot.movesUsed, 0);
    assert.equal(h.snapshot.movesRemaining, budget);
    assert.notEqual(h.snapshot.hintTileId, null);

    // Blocked tap consumes exactly 1 move
    const b = ctrl.handleAction({ type: 'tap', tileId: blockedId!, nowMs: 1200 });
    assert.equal(b.accepted, true);
    assert.equal(b.snapshot.extra.lastOutcome, 'blocked');
    assert.equal(b.snapshot.movesUsed, 1);
    assert.equal(b.snapshot.movesRemaining, budget - 1);
    assert.equal(b.snapshot.mistakes, 1);

    // Duplicate rapid tap within guard window rejected (0 extra moves)
    const dup = ctrl.handleAction({ type: 'tap', tileId: blockedId!, nowMs: 1250 });
    assert.equal(dup.accepted, false);
    assert.equal(dup.reason, 'duplicate_tap');
    assert.equal(dup.snapshot.movesUsed, 1);

    // Solve remaining board using hints (hints still consume 0 moves!)
    let t = 2000;
    let guard = 0;
    while (ctrl.getSnapshot().status === 'playing') {
      guard += 1;
      assert.ok(guard <= 100);
      const best = findBestHint(
        ctrl.getSnapshot().extra.tiles.map((x) => ({ ...x })),
        lvl.size
      );
      assert.ok(best, 'Expected legal move');
      const prevMoves = ctrl.getSnapshot().movesUsed;
      const tap = ctrl.handleAction({ type: 'tap', tileId: best.id, nowMs: t });
      t += 200;
      assert.equal(tap.accepted, true);
      assert.equal(tap.snapshot.extra.lastOutcome, 'cleared');
      assert.equal(tap.snapshot.movesUsed, prevMoves + 1);
    }

    const wonSnap = ctrl.getSnapshot();
    assert.equal(wonSnap.status, 'won');
    assert.equal(wonSnap.remainingArrows, 0);
    assert.ok(wonSnap.stars >= 1 && wonSnap.stars <= 3);

    // Terminal state rejects further taps/hints
    assert.equal(ctrl.handleAction({ type: 'hint', nowMs: t + 200 }).accepted, false);
    assert.equal(ctrl.handleAction({ type: 'hint', nowMs: t + 200 }).reason, 'terminal_state');
    assert.equal(ctrl.handleAction({ type: 'tap', tileId: 1, nowMs: t + 200 }).reason, 'terminal_state');
  });

  await check('B4: Out of Moves triggers Lost cleanly and Retry resets full budget', async () => {
    const lvl = await loadLevel(10);
    const blockedId = findBlockedTileId(lvl);
    assert.notEqual(blockedId, null, 'Expected a blocked arrow on Level 10');

    const ctrl = createLimitedMovesController();
    ctrl.init({ level: lvl, stageIndex: 3, totalStages: 20 });
    ctrl.start(1000);
    const budget = ctrl.getSnapshot().extra.moveBudget;

    let t = 2000;
    for (let i = 0; i < budget; i++) {
      const res = ctrl.handleAction({ type: 'tap', tileId: blockedId!, nowMs: t });
      t += 250;
      assert.equal(res.accepted, true);
    }

    const lost = ctrl.getSnapshot();
    assert.equal(lost.status, 'lost');
    assert.equal(lost.failureReason, 'out_of_moves');
    assert.equal(lost.movesRemaining, 0);
    assert.ok(lost.remainingArrows > 0);
    assert.equal(ctrl.handleAction({ type: 'hint', nowMs: t + 200 }).reason, 'terminal_state');

    const retried = ctrl.restart(t + 500);
    assert.equal(retried.accepted, true);
    assert.equal(retried.snapshot.status, 'playing');
    assert.equal(retried.snapshot.movesRemaining, budget);
    assert.equal(retried.snapshot.movesUsed, 0);
    assert.equal(retried.snapshot.mistakes, 0);
    assert.equal(retried.snapshot.remainingArrows, lvl.arrows.length);
  });

  await check('B5: Rejects World 4 prototype ID (>150) cleanly', async () => {
    const level1 = await loadLevel(1);
    const fakeW4: LevelDef = { ...level1, id: 151 };
    const ctrl = createLimitedMovesController();
    assert.throws(() => ctrl.init({ level: fakeW4 }));
  });

  // C. Save and economy
  await check('C1: Save v2 backward compatibility, missing modeData init, invalid sanitization & prototype rejection', () => {
    const legacy = {
      schemaVersion: 2,
      unlockedLevel: 42,
      coins: 150,
      progress: { 1: { stars: 3, bestScore: 500, bestTimeSec: 12, completed: true } },
    };
    const migrated = migrateSave(legacy);
    assert.equal(migrated.schemaVersion, SAVE_SCHEMA_VERSION);
    assert.equal(migrated.schemaVersion, 2);
    assert.equal(migrated.unlockedLevel, 42);
    assert.equal(migrated.coins, 150);
    assert.equal(migrated.progress[1]?.completed, true);
    assert.equal(migrated.modeData, undefined);

    const lazyInit = ensureModeData(migrated, 1_700_000_000_000);
    assert.equal(lazyInit.limitedMoves.totalClears, 0);
    assert.deepEqual(lazyInit.limitedMoves.stages, {});

    const dirty = sanitizeModeData({
      limitedMoves: {
        totalClears: -5,
        stages: {
          '1': { completed: true, bestMovesRemaining: 4.9, bestStars: 99, attempts: -2 },
          '151': { completed: true, bestMovesRemaining: 2, bestStars: 3, attempts: 1 },
          '999': { completed: true, bestMovesRemaining: 1, bestStars: 3, attempts: 1 },
          'abc': { completed: true, bestMovesRemaining: 1, bestStars: 3, attempts: 1 },
          '5': { completed: false, bestMovesRemaining: Number.NaN, bestStars: Number.POSITIVE_INFINITY, attempts: 3 },
        },
      },
      milestonesClaimed: {
        'lm_first:1': true,
        'lm_first:151': true,
        'lm_perfect:200': true,
        'lm_first:5': false,
      },
      dailyCoins: { dateKey: 'bad-date', earned: -40, lastSeenEpochMs: Number.NaN },
    }, 1_700_000_000_000);

    assert.ok(dirty);
    assert.equal(dirty.limitedMoves.stages[1]?.bestMovesRemaining, 4);
    assert.equal(dirty.limitedMoves.stages[1]?.bestStars, 3);
    assert.equal(dirty.limitedMoves.stages[1]?.attempts, 0);
    assert.equal(dirty.limitedMoves.stages[5]?.bestMovesRemaining, 0);
    assert.equal(dirty.limitedMoves.stages[5]?.bestStars, 0);
    assert.equal(dirty.limitedMoves.stages[151], undefined);
    assert.equal(dirty.limitedMoves.stages[999], undefined);
    assert.equal(dirty.milestonesClaimed['lm_first:1'], true);
    assert.equal(dirty.milestonesClaimed['lm_first:151'], undefined);
    assert.equal(dirty.milestonesClaimed['lm_perfect:200'], undefined);
    assert.equal(dirty.milestonesClaimed['lm_first:5'], undefined);
    assert.equal(dirty.dailyCoins.earned, 0);
    assert.equal(dirty.dailyCoins.lastSeenEpochMs, 0);
    assert.match(dirty.dailyCoins.dateKey, /^\d{4}-\d{2}-\d{2}$/);
  });

  await check('C2: Mode records never mutate classic progress/achievements/daily challenges; idempotency survives >160 keys', () => {
    let save = createDefaultSave();
    const baseProgress = JSON.stringify(save.progress);
    const baseAch = JSON.stringify(save.achievements);
    const baseDaily = JSON.stringify(save.dailyChallengeState);

    // Reject prototype ID write
    const rejected = recordLimitedMovesStageResult(save, 151, { won: true, movesRemaining: 1, stars: 3 });
    assert.equal(rejected, save);

    // Record classic stage 1 clear & reward
    const t0 = Date.UTC(2026, 11, 24, 10, 0, 0);
    save = recordLimitedMovesStageResult(save, 1, { won: true, movesRemaining: 5, stars: 3 }, t0);
    const first = awardLimitedMovesCompletionCoins(save, { levelId: 1, mistakes: 0, nowMs: t0 });
    assert.equal(first.firstClearBonus, LIMITED_MOVES_FIRST_CLEAR_COINS);
    assert.equal(first.perfectBonus, LIMITED_MOVES_PERFECT_BONUS_COINS);
    assert.equal(first.replayCoins, 0);
    save = first.nextSave;

    // Simulate >160 FIFO claimedRewardKeys evictions
    const floodKeys = Array.from({ length: MAX_CLAIMED_KEYS + 25 }, (_, i) => `flood:${i}`);
    save = { ...save, claimedRewardKeys: floodKeys };

    // Replay MUST NOT re-grant first-clear or perfect bonuses even after key eviction
    const replay = awardLimitedMovesCompletionCoins(save, { levelId: 1, mistakes: 0, nowMs: t0 + 5000 });
    assert.equal(replay.firstClearBonus, 0);
    assert.equal(replay.perfectBonus, 0);
    assert.equal(replay.replayCoins, LIMITED_MOVES_REPLAY_COINS);
    save = replay.nextSave;

    // Clock tamper guard rejects replay coins
    const tampered = awardLimitedMovesCompletionCoins(save, { levelId: 1, mistakes: 1, nowMs: t0 - 3_600_000 });
    assert.equal(tampered.clockTampered, true);
    assert.equal(tampered.coinsAwarded, 0);

    // Daily coin cap enforced
    let tCap = t0 + 10_000;
    let totalReplay = LIMITED_MOVES_REPLAY_COINS;
    for (let i = 0; i < 30; i++) {
      const r = awardLimitedMovesCompletionCoins(save, { levelId: 1, mistakes: 1, nowMs: tCap });
      tCap += 1000;
      totalReplay += r.replayCoins;
      save = r.nextSave;
      if (r.dailyCapReached) break;
    }
    assert.equal(totalReplay, DAILY_MODE_COIN_CAP);

    // Zero mutation of classic progression/achievements/daily challenges
    assert.equal(JSON.stringify(save.progress), baseProgress);
    assert.equal(JSON.stringify(save.achievements), baseAch);
    assert.equal(JSON.stringify(save.dailyChallengeState), baseDaily);
    assert.equal(save.unlockedLevel, 1);
  });

  await check('C3: Paid hint uses HINT_COST (25) safely; free hints consumed first', () => {
    let save = { ...createDefaultSave(), freeHints: 1, coins: 30 };
    const freeUse = consumeHintForMode(save, 1);
    assert.equal(freeUse.ok, true);
    assert.equal(freeUse.usedFreeHint, true);
    assert.equal(freeUse.coinsSpent, 0);
    assert.equal(freeUse.nextSave.freeHints, 0);
    assert.equal(freeUse.nextSave.coins, 30);

    const paidUse = consumeHintForMode(freeUse.nextSave, 1);
    assert.equal(paidUse.ok, true);
    assert.equal(paidUse.usedFreeHint, false);
    assert.equal(paidUse.coinsSpent, HINT_COST);
    assert.equal(paidUse.nextSave.coins, 30 - HINT_COST);

    const brokeUse = spendCoinsForModeHint(paidUse.nextSave, 1);
    assert.equal(brokeUse.ok, false);
    assert.equal(brokeUse.reason, 'insufficient_balance');
    assert.equal(brokeUse.nextSave.coins, 5);
  });

  await check('C4: ModesHubScreen SSR shows Available + Coming Soon labels cleanly', () => {
    const save = createDefaultSave();
    const theme = getThemeById('porcelain');
    const html = renderToStaticMarkup(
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
    assert.ok(html.includes('Limited Moves'));
    assert.ok(html.includes('Time Attack'));
    assert.ok(html.includes('Survival Mode'));
    assert.ok(html.includes('Boss Challenge'));
    assert.equal((html.match(/Available/g) ?? []).length, 4);
    assert.equal((html.match(/Coming Soon/g) ?? []).length, 0);
  });

  // D. Classic 150 & SHA-256 baseline regressions
  await check('D1: Classic 150 levels solvable + valid hints; World 4 locked', async () => {
    assert.equal(IMPLEMENTED_LEVELS, 150);
    assert.equal(WORLDS[3].implemented, false);
    assert.equal(WORLDS[3].status, 'upcoming');
    assert.equal(isLevelImplemented(150), true);
    assert.equal(isLevelImplemented(151), false);

    for (let id = 1; id <= 150; id++) {
      const lvl = await loadLevel(id);
      assert.equal(verifySolvable(lvl.size, lvl.arrows), true, `Classic L${id} failed solvable`);
      const tiles = createTilesFromLevel(lvl);
      const hint = findBestHint(tiles, lvl.size);
      assert.ok(hint, `Classic L${id} missing hint`);
    }
  });

  await check('D2: All 7 SHA-256 baseline hashes match identically', async () => {
    const backupRawBuf = fs.readFileSync('backups/levels-1-150-backup.json');
    assert.equal(sha256(backupRawBuf), EXPECTED_SHA.backupRaw, 'backupRaw mismatch');
    const backupParsed = JSON.parse(backupRawBuf.toString('utf8')) as {
      sha256: string;
      chunks: Record<string, { sha256: string }>;
    };
    assert.equal(backupParsed.sha256, EXPECTED_SHA.backupPayload, 'backupPayload mismatch');

    const { PROTOTYPE_LEVELS_1_TO_20 } = await import('../src/game/prototypes/levels1to20');
    const { PROTOTYPE_LEVELS_21_TO_50 } = await import('../src/game/prototypes/levels21to50');
    const { PROTOTYPE_LEVELS_51_TO_80 } = await import('../src/game/prototypes/levels51to80');
    const { getLevel } = await import('../src/game/levels');
    const { WORLD_3_LEVELS } = await import('../src/game/worlds/world3');

    const chunk1 = PROTOTYPE_LEVELS_1_TO_20.map((e) => e.level);
    const chunk2 = PROTOTYPE_LEVELS_21_TO_50.map((e) => e.level);
    const chunk3 = PROTOTYPE_LEVELS_51_TO_80.map((e) => e.level);
    const chunk4 = Array.from({ length: 20 }, (_, i) => getLevel(81 + i));
    const chunk5 = WORLD_3_LEVELS;

    assert.equal(sha256(JSON.stringify(chunk1)), EXPECTED_SHA.p1_20, 'p1_20 mismatch');
    assert.equal(sha256(JSON.stringify(chunk2)), EXPECTED_SHA.p21_50, 'p21_50 mismatch');
    assert.equal(sha256(JSON.stringify(chunk3)), EXPECTED_SHA.p51_80, 'p51_80 mismatch');
    assert.equal(sha256(JSON.stringify(chunk4)), EXPECTED_SHA.p81_100, 'p81_100 mismatch');
    assert.equal(sha256(JSON.stringify(chunk5)), EXPECTED_SHA.w3_101_150, 'w3_101_150 mismatch');
  });

  console.log(`\nALL_STAGE6_1_TESTS_PASSED=${passed}`);
}

main().catch((err) => {
  console.error('STAGE6_1_TEST_FAILED:', err);
  process.exit(1);
});
