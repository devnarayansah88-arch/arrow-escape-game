import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import CountdownTimer, { formatCountdownMs } from '../src/components/modes/CountdownTimer';
import { ModesHubScreen } from '../src/components/modes/ModesHubScreen';
import {
  createTilesFromLevel,
  findBestHint,
  verifySolvable,
} from '../src/game/boardRules';
import { MAX_CLAIMED_KEYS } from '../src/game/economy';
import { isLevelImplemented, loadLevel } from '../src/game/levelLoader';
import {
  awardLimitedMovesCompletionCoins,
  awardTimeAttackRunCoins,
  DAILY_MODE_COIN_CAP,
  TIME_ATTACK_COINS_PER_CLEAR,
  TIME_ATTACK_FIRST_TIER_MILESTONE_COINS,
  TIME_ATTACK_MAX_RUN_REPLAY_COINS,
  TIME_ATTACK_QUEUE_EXHAUST_BONUS_COINS,
} from '../src/game/modes/modeRewards';
import {
  ensureTimeAttackData,
  recordLimitedMovesStageResult,
  recordTimeAttackRunResult,
  sanitizeModeData,
  sanitizeTimeAttackData,
} from '../src/game/modes/modeStorage';
import {
  calculateTimeAttackClearScore,
  calculateTimeAttackTimeBonusMs,
  TIME_ATTACK_DURATION_MS,
  TIME_ATTACK_MAX_OVERFLOW_MS,
  TIME_ATTACK_MAX_SCORE_TIME_BONUS,
  TIME_ATTACK_MAX_TIME_BONUS_PER_CLEAR_MS,
} from '../src/game/modes/scoring';
import {
  buildTimeAttackQueue,
  createTimeAttackController,
  validateTimeAttackLevelDef,
} from '../src/game/modes/timeAttack';
import { GAME_MODE_CATALOG, TimeAttackTier } from '../src/game/modes/types';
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

function solveActiveLevelInController(
  ctrl: ReturnType<typeof createTimeAttackController>,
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

async function main() {
  let passed = 0;
  const check = async (name: string, fn: () => void | Promise<void>) => {
    await fn();
    passed += 1;
    console.log(`PASS [${passed}] ${name}`);
  };

  // 1–2: Deterministic queue generation
  await check('1: Deterministic queue generation for identical seeds', () => {
    for (const tier of ['easy', 'normal', 'hard'] as TimeAttackTier[]) {
      const q1 = buildTimeAttackQueue(tier, 123456);
      const q2 = buildTimeAttackQueue(tier, 123456);
      assert.deepEqual(q1, q2);
      assert.ok(q1.length > 0);
    }
  });

  await check('2: Different seeds produce valid differing deterministic queues', () => {
    const a = buildTimeAttackQueue('normal', 1001);
    const b = buildTimeAttackQueue('normal', 2002);
    assert.equal(a.length, b.length);
    assert.notDeepEqual(a, b);
    assert.deepEqual(a, buildTimeAttackQueue('normal', 1001));
  });

  // 3–5: No duplicates, production IDs 1–150, zero World 4 IDs
  await check('3–5: No duplicate levels; all IDs 1–150; zero World 4 IDs', () => {
    for (const tier of ['easy', 'normal', 'hard'] as TimeAttackTier[]) {
      const q = buildTimeAttackQueue(tier, 424242);
      assert.equal(new Set(q).size, q.length, `Duplicates in ${tier} queue`);
      for (const id of q) {
        assert.ok(Number.isInteger(id) && id >= 1 && id <= IMPLEMENTED_LEVELS);
        assert.equal(isLevelImplemented(id), true);
        assert.ok(id <= 150);
      }
    }
    const ctrl = createTimeAttackController();
    ctrl.init({ tier: 'easy', seed: 1, queueOverride: [1, 151, 200, 2, 1, -5, 999] });
    assert.deepEqual(ctrl.getQueue(), [1, 2]);
  });

  // 6: Invalid/unavailable levels rejected & skipped safely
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

    const ctrl = createTimeAttackController();
    ctrl.init({ tier: 'easy', seed: 7, queueOverride: [1, 2] });
    assert.equal(validateTimeAttackLevelDef(fakeW4), false);
    assert.equal(validateTimeAttackLevelDef(unsolvable), false);
    assert.equal(ctrl.loadLevelIntoSlot(fakeW4).accepted, false);
    assert.equal(ctrl.loadLevelIntoSlot(unsolvable).accepted, false);

    // Skip records diagnostic and does NOT consume time
    const beforeMs = ctrl.getSnapshot().remainingTimeMs;
    const afterSkip = ctrl.skipCurrentLevel('load_error', 5000);
    assert.equal(afterSkip.remainingTimeMs, beforeMs);
    assert.equal(afterSkip.diagnostics.length, 1);
    assert.equal(afterSkip.diagnostics[0].levelId, 1);
    assert.equal(ctrl.getCurrentQueueLevelId(), 2);
    assert.equal(ctrl.loadLevelIntoSlot(l2).accepted, true);
  });

  // 7–9: Countdown start, pause, resume, hidden-page/adBusy, throttling
  await check('7–9: Countdown start/pause/resume/throttling exact monotonic preservation', async () => {
    const l1 = await loadLevel(1);
    const ctrl = createTimeAttackController();
    ctrl.init({ tier: 'hard', seed: 11, queueOverride: [1] });
    ctrl.loadLevelIntoSlot(l1);

    // Ready state does NOT drain time
    assert.equal(ctrl.tick(999999).remainingTimeMs, TIME_ATTACK_DURATION_MS.hard);

    ctrl.start(10_000);
    ctrl.tick(15_250);
    assert.equal(ctrl.getSnapshot().remainingTimeMs, TIME_ATTACK_DURATION_MS.hard - 5_250);

    // Pause freezes exact remaining ms
    ctrl.pause(16_000);
    const pausedMs = ctrl.getSnapshot().remainingTimeMs;
    assert.equal(pausedMs, TIME_ATTACK_DURATION_MS.hard - 6_000);

    // Simulate long hidden-page / adBusy period (60s)
    assert.equal(ctrl.tick(76_000).remainingTimeMs, pausedMs);

    // Resume continues from exact remaining ms
    ctrl.resume(76_000);
    // Simulate severe browser timer throttling (single 25s jump)
    ctrl.tick(101_000);
    assert.equal(ctrl.getSnapshot().remainingTimeMs, pausedMs - 25_000);
  });

  // 10–11: Expiry enters Lost exactly once and never becomes negative
  await check('10–11: Timer expiry enters Lost exactly once and never goes negative', async () => {
    const l1 = await loadLevel(1);
    const ctrl = createTimeAttackController();
    ctrl.init({ tier: 'hard', seed: 12, queueOverride: [1] });
    ctrl.loadLevelIntoSlot(l1);
    ctrl.start(1_000);

    const expired = ctrl.tick(999_999);
    assert.equal(expired.status, 'lost');
    assert.equal(expired.failureReason, 'time_up');
    assert.equal(expired.remainingTimeMs, 0);

    // Further ticks/actions stay lost at 0
    assert.equal(ctrl.tick(1_500_000).remainingTimeMs, 0);
    assert.equal(ctrl.handleAction({ type: 'tap', tileId: 1, nowMs: 1_500_000 }).reason, 'terminal_state');
    assert.equal(ctrl.handleAction({ type: 'hint', nowMs: 1_500_000 }).reason, 'terminal_state');
  });

  // 12–15: Stage transitions freeze time; atomic single completion; no incomplete score
  await check('12–15: Stage transition freezes time; valid clear scores once; incomplete scores 0', async () => {
    const l1 = await loadLevel(1);
    const l2 = await loadLevel(2);
    const ctrl = createTimeAttackController();
    ctrl.init({ tier: 'normal', seed: 22, queueOverride: [1, 2] });
    ctrl.loadLevelIntoSlot(l1);
    ctrl.start(1_000);

    // Tap only 1 arrow (incomplete level) -> score must remain 0
    const hint = findBestHint(ctrl.getSnapshot().tiles.map((t) => ({ ...t })), l1.size)!;
    ctrl.handleAction({ type: 'tap', tileId: hint.id, nowMs: 1_500 });
    assert.equal(ctrl.getSnapshot().score, 0);
    assert.equal(ctrl.getSnapshot().levelsCleared, 0);

    // Finish level 1
    const afterL1Ms = solveActiveLevelInController(ctrl, l1.size, 2_000);
    const transSnap = ctrl.getSnapshot();
    assert.equal(transSnap.status, 'stage_transition');
    assert.equal(transSnap.levelsCleared, 1);
    assert.ok(transSnap.score > 0);

    const scoreAfterL1 = transSnap.score;
    const remAtTransition = transSnap.remainingTimeMs;

    // Duplicate tap/action during transition rejected (zero extra score)
    assert.equal(ctrl.handleAction({ type: 'tap', tileId: 1, nowMs: afterL1Ms + 100 }).accepted, false);
    assert.equal(ctrl.getSnapshot().score, scoreAfterL1);

    // Simulate slow chunk load (15s) during stage_transition -> zero time consumed!
    ctrl.tick(afterL1Ms + 15_000);
    assert.equal(ctrl.getSnapshot().remainingTimeMs, remAtTransition);

    // Complete transition & finish queue -> Won
    const enteredL2 = ctrl.completeStageTransition(l2, afterL1Ms + 15_000);
    assert.equal(enteredL2.accepted, true);
    solveActiveLevelInController(ctrl, l2.size, afterL1Ms + 15_500);
    const won = ctrl.getSnapshot();
    assert.equal(won.status, 'won');
    assert.equal(won.levelsCleared, 2);
    assert.ok(won.score > scoreAfterL1);
    assert.equal(ctrl.handleAction({ type: 'tap', tileId: 1, nowMs: afterL1Ms + 99_000 }).reason, 'terminal_state');
  });

  // 16: Time bonus & score caps are deterministic
  await check('16: Scoring formula and time bonus caps are deterministic', () => {
    const fast = calculateTimeAttackClearScore({
      tier: 'easy',
      arrowCount: 9,
      levelElapsedMs: 0,
      parTimeSec: 45,
    });
    assert.equal(fast.baseScore, 100);
    assert.equal(fast.arrowScore, 45);
    assert.equal(fast.timeScoreBonus, TIME_ATTACK_MAX_SCORE_TIME_BONUS);
    assert.equal(fast.total, 345);

    const slow = calculateTimeAttackClearScore({
      tier: 'easy',
      arrowCount: 9,
      levelElapsedMs: 120_000,
      parTimeSec: 45,
    });
    assert.equal(slow.timeScoreBonus, 0);
    assert.equal(slow.total, 145);

    // Overflow ceiling caps time bonus so runs cannot become infinite
    const nearFull = calculateTimeAttackTimeBonusMs(
      'easy',
      TIME_ATTACK_DURATION_MS.easy + TIME_ATTACK_MAX_OVERFLOW_MS - 2_000,
      TIME_ATTACK_DURATION_MS.easy
    );
    assert.equal(nearFull.bonusMs, 2_000);
    assert.equal(nearFull.nextRemainingMs, TIME_ATTACK_DURATION_MS.easy + TIME_ATTACK_MAX_OVERFLOW_MS);
    assert.ok(TIME_ATTACK_MAX_TIME_BONUS_PER_CLEAR_MS >= 8_000);
  });

  // 17: Restart resets all run state
  await check('17: Restart resets queue, timer, score, clears, arrows, and diagnostics', async () => {
    const l1 = await loadLevel(1);
    const ctrl = createTimeAttackController();
    ctrl.init({ tier: 'normal', seed: 99, queueOverride: [1, 2] });
    ctrl.loadLevelIntoSlot(l1);
    ctrl.start(1000);
    solveActiveLevelInController(ctrl, l1.size, 1500);
    assert.equal(ctrl.getSnapshot().levelsCleared, 1);

    const reset = ctrl.restart();
    assert.equal(reset.accepted, true);
    assert.equal(reset.snapshot.status, 'ready');
    assert.equal(reset.snapshot.score, 0);
    assert.equal(reset.snapshot.levelsCleared, 0);
    assert.equal(reset.snapshot.arrowsCleared, 0);
    assert.equal(reset.snapshot.queueIndex, 0);
    assert.equal(reset.snapshot.remainingTimeMs, TIME_ATTACK_DURATION_MS.normal);
  });

  // 18–19: Best-score persistence, sanitization, and Stage 6.1 Limited Moves preservation
  await check('18–19: Time Attack persistence & sanitization preserve Limited Moves and classic save', () => {
    let save = createDefaultSave();
    const baseProgress = JSON.stringify(save.progress);
    const baseAch = JSON.stringify(save.achievements);
    const baseDaily = JSON.stringify(save.dailyChallengeState);

    // Seed Stage 6.1 Limited Moves record first
    save = recordLimitedMovesStageResult(save, 1, { won: true, movesRemaining: 5, stars: 3 }, 1000);
    const lmBefore = JSON.stringify(save.modeData?.limitedMoves);

    // Record Time Attack runs
    save = recordTimeAttackRunResult(
      save,
      { tier: 'normal', score: 650, levelsCleared: 2, arrowsCleared: 20, remainingTimeMs: 42_000, outcome: 'lost' },
      2000
    );
    save = recordTimeAttackRunResult(
      save,
      { tier: 'normal', score: 400, levelsCleared: 1, arrowsCleared: 9, remainingTimeMs: 0, outcome: 'lost' },
      3000
    );
    const ta = ensureTimeAttackData(save);
    assert.equal(ta.tiers.normal.bestScore, 650);
    assert.equal(ta.tiers.normal.bestLevelsCleared, 2);
    assert.equal(ta.tiers.normal.runs, 2);
    assert.equal(ta.highestScore, 650);

    // Limited Moves & classic records untouched
    assert.equal(JSON.stringify(save.modeData?.limitedMoves), lmBefore);
    assert.equal(JSON.stringify(save.progress), baseProgress);
    assert.equal(JSON.stringify(save.achievements), baseAch);
    assert.equal(JSON.stringify(save.dailyChallengeState), baseDaily);
    assert.equal(save.unlockedLevel, 1);

    // Legacy v2 save without modeData still loads cleanly
    const v2 = migrateSave({ schemaVersion: 2, unlockedLevel: 12, coins: 90, progress: {} });
    assert.equal(v2.schemaVersion, SAVE_SCHEMA_VERSION);
    assert.equal(v2.unlockedLevel, 12);
    assert.equal(v2.modeData, undefined);

    // Dirty Time Attack data sanitization
    const dirty = sanitizeTimeAttackData({
      highestScore: -50,
      lastTier: 'bogus',
      tiers: {
        easy: { bestScore: Number.NaN, bestLevelsCleared: -2, bestArrowsCleared: 12.9, runs: 3.7, lastPlayedAtMs: Number.POSITIVE_INFINITY },
      },
      lastRunSummary: { tier: 'invalid', score: 100 },
    });
    assert.ok(dirty);
    assert.equal(dirty.tiers.easy.bestScore, 0);
    assert.equal(dirty.tiers.easy.bestLevelsCleared, 0);
    assert.equal(dirty.tiers.easy.bestArrowsCleared, 12);
    assert.equal(dirty.tiers.easy.runs, 3);
    assert.equal(dirty.tiers.easy.lastPlayedAtMs, 0);
    assert.equal(dirty.lastTier, null);
    assert.equal(dirty.lastRunSummary, null);

    // Verify sanitizeModeData preserves both limitedMoves and timeAttack
    const combined = sanitizeModeData({
      limitedMoves: { stages: { '1': { completed: true, bestMovesRemaining: 4, bestStars: 3, attempts: 1 }, '151': { completed: true, bestMovesRemaining: 1, bestStars: 3, attempts: 1 } }, totalClears: 1 },
      timeAttack: { tiers: { hard: { bestScore: 900, bestLevelsCleared: 3, bestArrowsCleared: 45, runs: 1, lastPlayedAtMs: 5000 } } },
    });
    assert.ok(combined?.limitedMoves.stages[1]?.completed);
    assert.equal(combined?.limitedMoves.stages[151], undefined);
    assert.equal(combined?.timeAttack?.tiers.hard.bestScore, 900);
  });

  // 20: Shared economy cap, idempotency, clock-tamper, zero incomplete reward
  await check('20: Economy idempotency, shared DAILY_MODE_COIN_CAP, and zero incomplete rewards', () => {
    let save = createDefaultSave();
    const t0 = Date.UTC(2026, 11, 24, 12, 0, 0);

    // Zero clears -> zero reward
    const zero = awardTimeAttackRunCoins(save, { tier: 'normal', levelsCleared: 0, outcome: 'lost', runId: 'r0', nowMs: t0 });
    assert.equal(zero.coinsAwarded, 0);

    // First clear grants tier milestone
    const r1 = awardTimeAttackRunCoins(save, { tier: 'normal', levelsCleared: 2, outcome: 'lost', runId: 'r1', nowMs: t0 });
    assert.equal(r1.firstTierBonus, TIME_ATTACK_FIRST_TIER_MILESTONE_COINS);
    assert.equal(r1.replayCoins, 0);
    save = r1.nextSave;

    // Duplicate runId claim is strictly rejected
    const dup = awardTimeAttackRunCoins(save, { tier: 'normal', levelsCleared: 5, outcome: 'won', runId: 'r1', nowMs: t0 + 1000 });
    assert.equal(dup.duplicateRun, true);
    assert.equal(dup.coinsAwarded, 0);

    // Simulate >160 claimedRewardKeys eviction; first-tier bonus must NOT repeat
    save = {
      ...save,
      claimedRewardKeys: Array.from({ length: MAX_CLAIMED_KEYS + 30 }, (_, i) => `evict:${i}`),
    };
    const r2 = awardTimeAttackRunCoins(save, { tier: 'normal', levelsCleared: 8, outcome: 'won', runId: 'r2', nowMs: t0 + 2000 });
    assert.equal(r2.firstTierBonus, 0);
    assert.equal(r2.queueExhaustBonus, TIME_ATTACK_QUEUE_EXHAUST_BONUS_COINS);
    assert.equal(r2.replayCoins, TIME_ATTACK_MAX_RUN_REPLAY_COINS); // capped at 20 per run!
    save = r2.nextSave;

    // Clock tamper guard rejects replay coins
    const tam = awardTimeAttackRunCoins(save, { tier: 'normal', levelsCleared: 2, outcome: 'lost', runId: 'r3', nowMs: t0 - 3_600_000 });
    assert.equal(tam.clockTampered, true);
    assert.equal(tam.replayCoins, 0);

    // Shared daily cap across Time Attack + Limited Moves
    let totalSharedReplay = r2.replayCoins;
    let t = t0 + 5_000;
    for (let i = 0; i < 20; i++) {
      const lm = awardLimitedMovesCompletionCoins(
        recordLimitedMovesStageResult(save, 1, { won: true, movesRemaining: 5, stars: 3 }, t),
        { levelId: 1, mistakes: 1, nowMs: t }
      );
      totalSharedReplay += lm.replayCoins;
      save = lm.nextSave;
      t += 1000;
      const ta = awardTimeAttackRunCoins(save, { tier: 'normal', levelsCleared: 2, outcome: 'lost', runId: `loop-${i}`, nowMs: t });
      totalSharedReplay += ta.replayCoins;
      save = ta.nextSave;
      t += 1000;
      if (ta.dailyCapReached) break;
    }
    assert.equal(totalSharedReplay, DAILY_MODE_COIN_CAP);
    assert.ok(TIME_ATTACK_COINS_PER_CLEAR > 0);
  });

  // CountdownTimer SSR + formatting + ModesHubScreen SSR
  await check('CountdownTimer SSR formatting & ModesHubScreen Time Attack tier view', () => {
    assert.equal(formatCountdownMs(180_000), '3:00');
    assert.equal(formatCountdownMs(1), '0:01');
    assert.equal(formatCountdownMs(0), '0:00');
    assert.equal(formatCountdownMs(-500), '0:00');

    const htmlTimer = renderToStaticMarkup(
      React.createElement(CountdownTimer, {
        running: false,
        remainingMs: 90_000,
        syncKey: 1,
        remainingMsRef: { current: 90_000 },
        onExpire: () => {},
        textColor: '#111',
        dangerColor: '#f00',
        iconColor: '#00f',
      })
    );
    assert.ok(htmlTimer.includes('1:30'));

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
    assert.ok(hubHtml.includes('Time Attack'));
    assert.ok(hubHtml.includes('Survival Mode'));
    assert.ok(hubHtml.includes('Boss Challenge'));
    assert.equal((hubHtml.match(/Available/g) ?? []).length, 4);
    assert.equal((hubHtml.match(/Coming Soon/g) ?? []).length, 0);
    assert.equal(GAME_MODE_CATALOG.filter((m) => !m.available).length, 0);

    const tierHtml = renderToStaticMarkup(
      React.createElement(ModesHubScreen, {
        theme,
        save,
        subView: 'time_attack',
        onChangeSubView: () => {},
        onBack: () => {},
        onSelectLimitedMovesStage: () => {},
        onSelectTimeAttackTier: () => {},
        onSelectSurvival: () => {},
        onSelectBoss: () => {},
      })
    );
    assert.ok(tierHtml.includes('180s'));
    assert.ok(tierHtml.includes('120s'));
    assert.ok(tierHtml.includes('90s'));
  });

  // 21–23: Classic 150 regression, 7 SHA-256 hashes, World 4 locked
  await check('21 & 23: Classic 150 levels solvable + valid hints; World 4 locked', async () => {
    assert.equal(IMPLEMENTED_LEVELS, 150);
    assert.equal(WORLDS[3].implemented, false);
    assert.equal(WORLDS[3].status, 'upcoming');
    assert.equal(isLevelImplemented(150), true);
    assert.equal(isLevelImplemented(151), false);

    for (let id = 1; id <= 150; id++) {
      const lvl = await loadLevel(id);
      assert.equal(verifySolvable(lvl.size, lvl.arrows), true, `Classic L${id} not solvable`);
      assert.ok(findBestHint(createTilesFromLevel(lvl), lvl.size), `Classic L${id} missing hint`);
    }
  });

  await check('22: All 7 SHA-256 baseline hashes match identically', async () => {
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

  console.log(`\nALL_STAGE6_2_TIME_ATTACK_TESTS_PASSED=${passed}`);
}

main().catch((err) => {
  console.error('STAGE6_2_TEST_FAILED:', err);
  process.exit(1);
});
