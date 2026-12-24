import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  BossPauseModal,
  BossSummaryModal,
} from '../src/components/modes/BossChallengeModals';
import { ModesHubScreen } from '../src/components/modes/ModesHubScreen';
import {
  checkArrowPath,
  createTilesFromLevel,
  findBestHint,
  verifySolvable,
} from '../src/game/boardRules';
import { MAX_CLAIMED_KEYS } from '../src/game/economy';
import { isLevelImplemented, loadLevel } from '../src/game/levelLoader';
import {
  BOSS_CATALOG,
  createBossChallengeController,
  evaluateModifierConstraint,
  findModifierAwareHint,
  validateBossLevelDef,
  validateTricksterModifier,
} from '../src/game/modes/bossChallenge';
import {
  awardBossEncounterCoins,
  awardLimitedMovesCompletionCoins,
  awardSurvivalRunCoins,
  awardTimeAttackRunCoins,
  BOSS_ALL_DEFEATED_BONUS_COINS,
  BOSS_FIRST_DEFEAT_COINS,
  BOSS_PARTICIPATION_COINS,
  BOSS_REPLAY_DEFEAT_COINS,
  DAILY_MODE_COIN_CAP,
} from '../src/game/modes/modeRewards';
import {
  ensureBossChallengeData,
  recordBossEncounterResult,
  recordLimitedMovesStageResult,
  recordSurvivalRunResult,
  recordTimeAttackRunResult,
  sanitizeBossChallengeData,
  sanitizeModeData,
} from '../src/game/modes/modeStorage';
import {
  BOSS_DEFEAT_BONUS_SCORE,
  BOSS_OVERLORD_STARTING_LIVES,
  calculateBossStageScore,
} from '../src/game/modes/scoring';
import { GAME_MODE_CATALOG } from '../src/game/modes/types';
import {
  createDefaultSave,
  migrateSave,
  SAVE_SCHEMA_VERSION,
} from '../src/game/storage';
import { getThemeById } from '../src/game/themes';
import { ArrowTile, LevelDef } from '../src/game/types';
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

function findBlockedTileId(tiles: ReadonlyArray<ArrowTile>, size: number): number | null {
  const mutable = tiles.map((t) => ({ ...t }));
  for (const t of mutable) {
    if (!t.removed && !checkArrowPath(t, mutable, size).clear) return t.id;
  }
  return null;
}

function solveActiveStage(
  ctrl: ReturnType<typeof createBossChallengeController>,
  startMs: number
): number {
  let t = startMs;
  for (let i = 0; i < 300; i++) {
    const snap = ctrl.getSnapshot();
    if (snap.status !== 'playing') return t;
    const hint = findModifierAwareHint(
      snap.tiles,
      snap.boardSize,
      snap.modifier ?? undefined,
      snap.stageClears
    );
    assert.ok(hint, `Expected legal move on boss ${snap.bossId} stage ${snap.stageIndex}`);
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

  // 1: Three boss encounters exist
  await check('1: Three distinct boss encounters exist', () => {
    assert.equal(BOSS_CATALOG.length, 3);
    assert.deepEqual(
      BOSS_CATALOG.map((b) => b.id),
      ['guardian', 'trickster', 'overlord']
    );
  });

  // 2: Exactly three stages per boss
  await check('2: Exactly three stages per boss with no intra-boss duplicates', () => {
    const allIds = new Set<number>();
    for (const boss of BOSS_CATALOG) {
      assert.equal(boss.stages.length, 3);
      const localIds = boss.stages.map((s) => s.levelId);
      assert.equal(new Set(localIds).size, 3, `Duplicate level inside boss ${boss.id}`);
      for (const id of localIds) {
        assert.equal(allIds.has(id), false, `Duplicate level ${id} across bosses`);
        allIds.add(id);
      }
    }
    assert.equal(allIds.size, 9);
  });

  // 3: Fixed deterministic stage sequence
  await check('3: Fixed deterministic stage sequence across re-inits', () => {
    const ctrl = createBossChallengeController();
    for (const boss of BOSS_CATALOG) {
      const a = ctrl.init(boss.id);
      const b = ctrl.init(boss.id);
      assert.equal(a.currentLevelId, b.currentLevelId);
      assert.equal(a.currentLevelId, boss.stages[0].levelId);
      assert.equal(a.totalStages, 3);
    }
  });

  // 4: All level IDs within 1–150
  await check('4: All boss stage IDs are within production range 1–150', () => {
    for (const boss of BOSS_CATALOG) {
      for (const st of boss.stages) {
        assert.ok(Number.isInteger(st.levelId) && st.levelId >= 1 && st.levelId <= IMPLEMENTED_LEVELS);
        assert.equal(isLevelImplemented(st.levelId), true);
      }
    }
  });

  // 5: No World 4 imports or prototype references
  await check('5: Zero World 4 imports or prototype references in Boss Challenge modules', () => {
    const files = [
      'src/game/modes/bossChallenge.ts',
      'src/components/modes/BossChallengeShell.tsx',
      'src/components/modes/BossChallengeModals.tsx',
    ];
    for (const f of files) {
      const src = fs.readFileSync(f, 'utf8');
      assert.equal(/world4|WORLD_4_PROTOTYPE_LEVELS|MechanicBoard|mechanicRuntime/.test(src), false, `Unexpected W4 ref in ${f}`);
    }
    const ctrl = createBossChallengeController();
    ctrl.init('guardian');
    const fakeW4: LevelDef = {
      id: 151,
      size: 4,
      tier: 'expert',
      tierLabel: 'W4',
      arrowCount: 1,
      parMoves: 1,
      parTimeSec: 10,
      rewardCoins: 0,
      arrows: [{ r: 0, c: 0, dir: 0 }],
    };
    assert.equal(validateBossLevelDef(fakeW4), false);
    assert.equal(ctrl.loadStageLevel(fakeW4).accepted, false);
  });

  // 6: All 9 stages pass solver and hint validation
  await check('6: All 9 boss stages load via levelLoader and pass solver/hint validation', async () => {
    for (const boss of BOSS_CATALOG) {
      for (const st of boss.stages) {
        const lvl = await loadLevel(st.levelId);
        assert.equal(validateBossLevelDef(lvl), true, `Boss ${boss.id} L${st.levelId} invalid`);
        assert.ok(findBestHint(createTilesFromLevel(lvl), lvl.size), `Boss ${boss.id} L${st.levelId} missing hint`);
        if (st.modifier) {
          const modRes = validateTricksterModifier(lvl, st.modifier);
          assert.equal(modRes.solvable, true, `Trickster L${st.levelId} failed modifier ${st.modifier}`);
        }
      }
    }
  });

  // 7: Guardian move-budget accounting
  await check('7: Guardian move-budget counts every valid and blocked tap & defeats cleanly', async () => {
    const ctrl = createBossChallengeController();
    ctrl.init('guardian');
    const st0 = ctrl.getCurrentStageConfig()!;
    const l0 = await loadLevel(st0.levelId);
    ctrl.loadStageLevel(l0);
    ctrl.start(1000);

    const budget = l0.arrows.length + (st0.moveSlack ?? 0);
    assert.equal(ctrl.getSnapshot().moveBudget, budget);
    assert.equal(ctrl.getSnapshot().movesRemaining, budget);

    // One blocked tap consumes 1 move
    const blockedId = findBlockedTileId(ctrl.getSnapshot().tiles, l0.size)!;
    assert.notEqual(blockedId, null);
    const b = ctrl.handleAction({ type: 'tap', tileId: blockedId, nowMs: 1200 });
    assert.equal(b.accepted, true);
    assert.equal(b.snapshot.lastOutcome, 'blocked');
    assert.equal(b.snapshot.movesUsed, 1);
    assert.equal(b.snapshot.movesRemaining, budget - 1);

    // Complete all 3 Guardian stages
    let t = solveActiveStage(ctrl, 1500);
    assert.equal(ctrl.getSnapshot().status, 'stage_transition');
    assert.equal(ctrl.getSnapshot().stagesCleared, 1);

    for (let s = 1; s < 3; s++) {
      const st = ctrl.getCurrentStageConfig()!;
      const lvl = await loadLevel(st.levelId);
      assert.equal(ctrl.enterNextStage(lvl, t).accepted, true);
      t = solveActiveStage(ctrl, t + 200);
    }

    assert.equal(ctrl.getSnapshot().status, 'boss_defeated');
    assert.equal(ctrl.getSnapshot().stagesCleared, 3);
    assert.equal(ctrl.getSnapshot().defeatBonusScore, BOSS_DEFEAT_BONUS_SCORE.guardian);
  });

  // 8: Trickster modifier validation and rule enforcement
  await check('8: Trickster modifiers independently validated, enforce rules, and solve cleanly', async () => {
    // Independent check on all 3 Trickster stages
    const boss = BOSS_CATALOG.find((b) => b.id === 'trickster')!;
    for (const st of boss.stages) {
      const lvl = await loadLevel(st.levelId);
      const res = validateTricksterModifier(lvl, st.modifier!);
      assert.equal(res.solvable, true);
      assert.equal(res.steps, lvl.arrows.length);
    }

    // Synthetic board test proving edge_first rejects inner clear tile while outer ring is free
    const synthetic: LevelDef = {
      id: 1,
      size: 3,
      tier: 'easy',
      tierLabel: 'Synth',
      arrowCount: 2,
      parMoves: 2,
      parTimeSec: 10,
      rewardCoins: 0,
      arrows: [
        { r: 0, c: 0, dir: 0 }, // outer clear
        { r: 1, c: 1, dir: 2 }, // inner clear
      ],
    };
    const tiles = createTilesFromLevel(synthetic);
    const inner = tiles.find((t) => t.r === 1 && t.c === 1)!;
    const outer = tiles.find((t) => t.r === 0 && t.c === 0)!;
    assert.equal(evaluateModifierConstraint('edge_first', inner, tiles, 3, 0).allowed, false);
    assert.equal(evaluateModifierConstraint('edge_first', outer, tiles, 3, 0).allowed, true);

    // Full Trickster controller run
    const ctrl = createBossChallengeController();
    ctrl.init('trickster');
    const l0 = await loadLevel(boss.stages[0].levelId);
    ctrl.loadStageLevel(l0);
    ctrl.start(1000);
    let t = solveActiveStage(ctrl, 1200);
    const l1 = await loadLevel(boss.stages[1].levelId);
    ctrl.enterNextStage(l1, t);
    t = solveActiveStage(ctrl, t + 200);
    const l2 = await loadLevel(boss.stages[2].levelId);
    ctrl.enterNextStage(l2, t);
    solveActiveStage(ctrl, t + 200);
    assert.equal(ctrl.getSnapshot().status, 'boss_defeated');
  });

  // 9: Overlord shared life accounting
  await check('9: Overlord shares 3 lives across all 3 stages & loses at 0 lives', async () => {
    const ctrl = createBossChallengeController();
    ctrl.init('overlord');
    assert.equal(ctrl.getSnapshot().lives, BOSS_OVERLORD_STARTING_LIVES);

    const boss = BOSS_CATALOG.find((b) => b.id === 'overlord')!;
    const l0 = await loadLevel(boss.stages[0].levelId);
    ctrl.loadStageLevel(l0);
    ctrl.start(1000);

    // Lose 1 life on stage 1
    const b0 = findBlockedTileId(ctrl.getSnapshot().tiles, l0.size)!;
    ctrl.handleAction({ type: 'tap', tileId: b0, nowMs: 1200 });
    assert.equal(ctrl.getSnapshot().lives, 2);

    // Clear stage 1 -> lives remain 2 entering stage 2
    let t = solveActiveStage(ctrl, 1500);
    const l1 = await loadLevel(boss.stages[1].levelId);
    ctrl.enterNextStage(l1, t);
    assert.equal(ctrl.getSnapshot().lives, 2);

    // Lose remaining 2 lives on stage 2 -> encounter lost
    const b1 = findBlockedTileId(ctrl.getSnapshot().tiles, l1.size)!;
    ctrl.handleAction({ type: 'tap', tileId: b1, nowMs: t + 200 });
    ctrl.handleAction({ type: 'tap', tileId: b1, nowMs: t + 500 });
    assert.equal(ctrl.getSnapshot().status, 'lost');
    assert.equal(ctrl.getSnapshot().failureReason, 'out_of_lives');
    assert.equal(ctrl.getSnapshot().lives, 0);
  });

  // 10 & 11: Blocked tap penalty & valid exit zero life penalty
  await check('10–11: Valid exits cost 0 lives; invalid/duplicate taps apply 0 penalty', async () => {
    const ctrl = createBossChallengeController();
    ctrl.init('overlord');
    const l0 = await loadLevel(BOSS_CATALOG[2].stages[0].levelId);
    ctrl.loadStageLevel(l0);
    ctrl.start(1000);

    assert.equal(ctrl.handleAction({ type: 'noop' }).accepted, false);
    assert.equal(ctrl.handleAction({ type: 'tap', tileId: 99999, nowMs: 1100 }).accepted, false);
    assert.equal(ctrl.getSnapshot().lives, 3);

    const hint = findBestHint(ctrl.getSnapshot().tiles.map((t) => ({ ...t })), l0.size)!;
    ctrl.handleAction({ type: 'tap', tileId: hint.id, nowMs: 1200 });
    assert.equal(ctrl.getSnapshot().lives, 3);

    const b0 = findBlockedTileId(ctrl.getSnapshot().tiles, l0.size)!;
    ctrl.handleAction({ type: 'tap', tileId: b0, nowMs: 1500 });
    const dup = ctrl.handleAction({ type: 'tap', tileId: b0, nowMs: 1550 });
    assert.equal(dup.reason, 'duplicate_tap');
    assert.equal(dup.snapshot.lives, 2);
  });

  // 12: Pause/resume preserves state
  await check('12: Pause/resume preserves stageIndex, resources, score, and elapsedMs', async () => {
    const ctrl = createBossChallengeController();
    ctrl.init('guardian');
    const l0 = await loadLevel(BOSS_CATALOG[0].stages[0].levelId);
    ctrl.loadStageLevel(l0);
    ctrl.start(1000);
    ctrl.tick(2500);
    const paused = ctrl.pause(3000).snapshot;
    assert.equal(paused.status, 'paused');
    assert.equal(paused.elapsedMs, 2000);
    assert.equal(ctrl.tick(99_000).elapsedMs, 2000);
    assert.equal(ctrl.handleAction({ type: 'hint', nowMs: 99_000 }).accepted, false);

    const resumed = ctrl.resume(100_000).snapshot;
    assert.equal(resumed.status, 'playing');
    assert.equal(resumed.stageIndex, paused.stageIndex);
    assert.equal(resumed.movesRemaining, paused.movesRemaining);
    assert.equal(resumed.score, paused.score);
  });

  // 13: Restart resets encounter cleanly
  await check('13: Restart resets encounter to Stage 1 with fresh resources and zero score', async () => {
    const ctrl = createBossChallengeController();
    ctrl.init('guardian');
    const l0 = await loadLevel(BOSS_CATALOG[0].stages[0].levelId);
    ctrl.loadStageLevel(l0);
    ctrl.start(1000);
    solveActiveStage(ctrl, 1200);
    assert.equal(ctrl.getSnapshot().stagesCleared, 1);
    assert.ok(ctrl.getSnapshot().score > 0);

    const reset = ctrl.restart().snapshot;
    assert.equal(reset.status, 'ready');
    assert.equal(reset.stageIndex, 0);
    assert.equal(reset.stagesCleared, 0);
    assert.equal(reset.score, 0);
    assert.equal(reset.arrowsCleared, 0);
    assert.equal(reset.defeatBonusScore, 0);
  });

  // 14: Terminal states reject actions
  await check('14: Terminal states (lost & boss_defeated) reject further actions', async () => {
    const ctrl = createBossChallengeController();
    ctrl.init('guardian');
    const l0 = await loadLevel(BOSS_CATALOG[0].stages[0].levelId);
    ctrl.loadStageLevel(l0);
    ctrl.start(1000);
    const b0 = findBlockedTileId(ctrl.getSnapshot().tiles, l0.size)!;
    let t = 1200;
    for (let i = 0; i < 60 && ctrl.getSnapshot().status === 'playing'; i++) {
      ctrl.handleAction({ type: 'tap', tileId: b0, nowMs: t });
      t += 200;
    }
    assert.equal(ctrl.getSnapshot().status, 'lost');
    assert.equal(ctrl.handleAction({ type: 'tap', tileId: b0, nowMs: t + 200 }).reason, 'terminal_state');
    assert.equal(ctrl.handleAction({ type: 'hint', nowMs: t + 200 }).reason, 'terminal_state');
    assert.equal('undo' in (ctrl as unknown as Record<string, unknown>), false);
  });

  // 15 & 16: No duplicate stage score & deterministic scoring formula
  await check('15–16: Deterministic scoring formula and zero duplicate/incomplete score', async () => {
    const expected = calculateBossStageScore({
      bossId: 'guardian',
      arrowCount: 23,
      resourceKind: 'moves',
      resourceRemaining: 3,
    });
    assert.equal(expected.total, 250 + 23 * 8 + 3 * 40);

    const ctrl = createBossChallengeController();
    ctrl.init('guardian');
    const l0 = await loadLevel(BOSS_CATALOG[0].stages[0].levelId);
    ctrl.loadStageLevel(l0);
    ctrl.start(1000);

    const hint = findBestHint(ctrl.getSnapshot().tiles.map((t) => ({ ...t })), l0.size)!;
    ctrl.handleAction({ type: 'tap', tileId: hint.id, nowMs: 1200 });
    assert.equal(ctrl.getSnapshot().score, 0);

    const t = solveActiveStage(ctrl, 1500);
    assert.equal(ctrl.getSnapshot().score, expected.total);
    assert.equal(ctrl.handleAction({ type: 'tap', tileId: 1, nowMs: t + 200 }).accepted, false);
    assert.equal(ctrl.getSnapshot().score, expected.total);
  });

  // 17, 18, 19: Failed reward = 0, idempotency, shared daily mode coin cap
  await check('17–19: Zero failed-run reward, durable boss idempotency, and shared DAILY_MODE_COIN_CAP', () => {
    let save = createDefaultSave();
    const t0 = Date.UTC(2026, 11, 24, 15, 0, 0);

    // Failed encounter grants 0 coins
    const fail = awardBossEncounterCoins(save, {
      bossId: 'guardian',
      outcome: 'lost',
      runId: 'fail-1',
      nowMs: t0,
    });
    assert.equal(fail.coinsAwarded, BOSS_PARTICIPATION_COINS);
    assert.equal(fail.coinsAwarded, 0);

    // First defeat grants first-defeat bonus
    const g1 = awardBossEncounterCoins(save, {
      bossId: 'guardian',
      outcome: 'boss_defeated',
      runId: 'g-1',
      nowMs: t0,
    });
    assert.equal(g1.firstDefeatBonus, BOSS_FIRST_DEFEAT_COINS.guardian);
    save = g1.nextSave;

    // Duplicate runId rejected
    const dup = awardBossEncounterCoins(save, {
      bossId: 'guardian',
      outcome: 'boss_defeated',
      runId: 'g-1',
      nowMs: t0 + 1000,
    });
    assert.equal(dup.duplicateRun, true);
    assert.equal(dup.coinsAwarded, 0);

    // Survive >160 key eviction: defeating Trickster + Overlord grants all-defeated bonus once
    save = {
      ...save,
      claimedRewardKeys: Array.from({ length: MAX_CLAIMED_KEYS + 30 }, (_, i) => `evict:${i}`),
    };
    const tr = awardBossEncounterCoins(save, { bossId: 'trickster', outcome: 'boss_defeated', runId: 't-1', nowMs: t0 + 2000 });
    save = tr.nextSave;
    const ov = awardBossEncounterCoins(save, { bossId: 'overlord', outcome: 'boss_defeated', runId: 'o-1', nowMs: t0 + 3000 });
    assert.equal(ov.firstDefeatBonus, BOSS_FIRST_DEFEAT_COINS.overlord);
    assert.equal(ov.allDefeatedBonus, BOSS_ALL_DEFEATED_BONUS_COINS);
    save = ov.nextSave;

    // Replay defeat grants replay coins bounded by DAILY_MODE_COIN_CAP
    const replay = awardBossEncounterCoins(save, { bossId: 'guardian', outcome: 'boss_defeated', runId: 'g-2', nowMs: t0 + 4000 });
    assert.equal(replay.firstDefeatBonus, 0);
    assert.equal(replay.allDefeatedBonus, 0);
    assert.equal(replay.replayCoins, BOSS_REPLAY_DEFEAT_COINS);
    save = replay.nextSave;

    // Shared cap across all 4 modes
    let totalSharedReplay = replay.replayCoins;
    let t = t0 + 5_000;
    for (let i = 0; i < 20; i++) {
      const bc = awardBossEncounterCoins(save, { bossId: 'guardian', outcome: 'boss_defeated', runId: `bc-${i}`, nowMs: t });
      totalSharedReplay += bc.replayCoins;
      save = bc.nextSave;
      t += 1000;
      const sv = awardSurvivalRunCoins(save, { levelsCleared: 2, bestStreak: 2, outcome: 'lost', runId: `sv-${i}`, nowMs: t });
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
      if (bc.dailyCapReached) break;
    }
    assert.equal(totalSharedReplay, DAILY_MODE_COIN_CAP);

    // Clock tamper guard blocks replay coins
    const tam = awardBossEncounterCoins(save, { bossId: 'guardian', outcome: 'boss_defeated', runId: 'tam-1', nowMs: t0 - 3_600_000 });
    assert.equal(tam.clockTampered, true);
    assert.equal(tam.replayCoins, 0);
  });

  // 20 & 21: Persistence, sanitization, invalid boss rejection, preserve other modes + classic v2
  await check('20–21: Persistence & sanitization preserve Limited Moves, Time Attack, Survival & classic v2', () => {
    const dirty = sanitizeBossChallengeData({
      lastBossId: 'invalid_boss',
      bosses: {
        guardian: { defeated: true, defeats: 2.9, bestScore: -50, bestStagesCleared: 99, attempts: -1, highestStageReached: 5 },
      },
      lastRunSummary: { bossId: 'bogus', score: 999 },
    });
    assert.ok(dirty);
    assert.equal(dirty.lastBossId, null);
    assert.equal(dirty.lastRunSummary, null);
    assert.equal(dirty.bosses.guardian.defeated, true);
    assert.equal(dirty.bosses.guardian.defeats, 2);
    assert.equal(dirty.bosses.guardian.bestScore, 0);
    assert.equal(dirty.bosses.guardian.bestStagesCleared, 3);
    assert.equal(dirty.totalDefeated, 1);

    let save = createDefaultSave();
    const baseProgress = JSON.stringify(save.progress);
    const baseAch = JSON.stringify(save.achievements);
    const baseDaily = JSON.stringify(save.dailyChallengeState);

    save = recordLimitedMovesStageResult(save, 1, { won: true, movesRemaining: 5, stars: 3 }, 1000);
    save = recordTimeAttackRunResult(save, { tier: 'normal', score: 650, levelsCleared: 2, arrowsCleared: 20, remainingTimeMs: 30_000, outcome: 'lost' }, 2000);
    save = recordSurvivalRunResult(save, { score: 900, levelsCleared: 4, bestStreak: 4, arrowsCleared: 40, durationMs: 25_000, livesRemaining: 0, recoveryEventsUsed: 0, outcome: 'lost' }, 3000);

    const lmBefore = structuredClone(save.modeData?.limitedMoves);
    const taBefore = structuredClone(save.modeData?.timeAttack);
    const svBefore = structuredClone(save.modeData?.survival);

    save = recordBossEncounterResult(save, {
      bossId: 'guardian',
      outcome: 'boss_defeated',
      score: 2100,
      stagesCleared: 3,
      remainingMoves: 4,
      remainingLives: 0,
      arrowsCleared: 91,
      durationMs: 60_000,
    }, 4000);

    assert.equal(ensureBossChallengeData(save).totalDefeated, 1);
    assert.deepEqual(save.modeData?.limitedMoves, lmBefore);
    assert.deepEqual(save.modeData?.timeAttack, taBefore);
    assert.deepEqual(save.modeData?.survival, svBefore);
    assert.equal(JSON.stringify(save.progress), baseProgress);
    assert.equal(JSON.stringify(save.achievements), baseAch);
    assert.equal(JSON.stringify(save.dailyChallengeState), baseDaily);

    const v2 = migrateSave({ schemaVersion: 2, unlockedLevel: 33, coins: 200, progress: {} });
    assert.equal(v2.schemaVersion, SAVE_SCHEMA_VERSION);
    assert.equal(v2.schemaVersion, 2);

    const combined = sanitizeModeData(save.modeData);
    assert.equal(combined?.bossChallenge?.bosses.guardian.bestScore, 2100);
  });

  // SSR UI checks for ModesHubScreen + Boss modals
  await check('UI SSR: ModesHubScreen shows 4 Available + Boss Select screen + Boss modals', () => {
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
    assert.equal((hubHtml.match(/Available/g) ?? []).length, 4);
    assert.equal((hubHtml.match(/Coming Soon/g) ?? []).length, 0);
    assert.equal(GAME_MODE_CATALOG.every((m) => m.available), true);

    const bossHtml = renderToStaticMarkup(
      React.createElement(ModesHubScreen, {
        theme,
        save,
        subView: 'boss_challenge',
        onChangeSubView: () => {},
        onBack: () => {},
        onSelectLimitedMovesStage: () => {},
        onSelectTimeAttackTier: () => {},
        onSelectSurvival: () => {},
        onSelectBoss: () => {},
      })
    );
    assert.ok(bossHtml.includes('The Guardian'));
    assert.ok(bossHtml.includes('The Trickster'));
    assert.ok(bossHtml.includes('The Overlord'));

    const pauseHtml = renderToStaticMarkup(
      React.createElement(BossPauseModal, {
        theme,
        bossName: 'The Guardian',
        stageNumber: 2,
        totalStages: 3,
        score: 800,
        onResume: () => {},
        onRestart: () => {},
        onBackToBosses: () => {},
        onHome: () => {},
      })
    );
    assert.ok(pauseHtml.includes('Paused'));

    const summaryHtml = renderToStaticMarkup(
      React.createElement(BossSummaryModal, {
        theme,
        bossName: 'The Overlord',
        outcome: 'boss_defeated',
        failureReason: null,
        score: 4500,
        bestScore: 4500,
        isNewBest: true,
        stagesCleared: 3,
        totalStages: 3,
        arrowsCleared: 186,
        defeatBonusScore: 1000,
        coinsEarned: 110,
        dailyCapReached: false,
        onRetry: () => {},
        onBackToBosses: () => {},
      })
    );
    assert.ok(summaryHtml.includes('Boss Defeated!'));
    assert.ok(summaryHtml.includes('New Best Score'));
  });

  // 22: Classic 150-level regression
  await check('22: Classic 150/150 levels solvable with valid hints', async () => {
    for (let id = 1; id <= 150; id++) {
      const lvl = await loadLevel(id);
      assert.equal(verifySolvable(lvl.size, lvl.arrows), true, `Classic L${id} not solvable`);
      assert.ok(findBestHint(createTilesFromLevel(lvl), lvl.size), `Classic L${id} missing hint`);
    }
  });

  // 23: All 7 SHA-256 baseline hashes
  await check('23: All 7 SHA-256 baseline hashes match identically', async () => {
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

  // 24: World 4 remains locked
  await check('24: World 4 remains locked and prototype-only', () => {
    assert.equal(IMPLEMENTED_LEVELS, 150);
    assert.equal(WORLDS[3].implemented, false);
    assert.equal(WORLDS[3].status, 'upcoming');
    assert.equal(isLevelImplemented(150), true);
    assert.equal(isLevelImplemented(151), false);
  });

  console.log(`\nALL_STAGE6_4_BOSS_TESTS_PASSED=${passed}`);
}

main().catch((err) => {
  console.error('STAGE6_4_TEST_FAILED:', err);
  process.exit(1);
});
