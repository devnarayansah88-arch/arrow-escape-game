import { earnCoins, HINT_COST, spendCoins } from '../economy';
import { SaveData } from '../types';
import { IMPLEMENTED_LEVELS } from '../worlds';
import { ensureModeData } from './modeStorage';

export const LIMITED_MOVES_FIRST_CLEAR_COINS = 12;
export const LIMITED_MOVES_PERFECT_BONUS_COINS = 8;
export const LIMITED_MOVES_REPLAY_COINS = 6;
export const DAILY_MODE_COIN_CAP = 120;

export interface ModeRewardResult {
  nextSave: SaveData;
  coinsAwarded: number;
  firstClearBonus: number;
  perfectBonus: number;
  replayCoins: number;
  dailyCapReached: boolean;
  clockTampered: boolean;
}

function getDateKey(nowMs: number): string {
  const d = new Date(nowMs);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Grants Limited Moves completion rewards with:
 * - Durable milestone flags in save.modeData.milestonesClaimed (immune to 160-key FIFO eviction).
 * - Economy idempotency keys for transaction auditability.
 * - Conservative daily replay earning cap and backward clock-tamper protection.
 * - Strict isolation from classic daily challenges and achievements.
 */
export function awardLimitedMovesCompletionCoins(
  prev: SaveData,
  opts: {
    levelId: number;
    mistakes: number;
    nowMs?: number;
  }
): ModeRewardResult {
  if (!Number.isInteger(opts.levelId) || opts.levelId < 1 || opts.levelId > IMPLEMENTED_LEVELS) {
    return {
      nextSave: prev,
      coinsAwarded: 0,
      firstClearBonus: 0,
      perfectBonus: 0,
      replayCoins: 0,
      dailyCapReached: false,
      clockTampered: false,
    };
  }

  const nowMs = opts.nowMs ?? Date.now();
  const today = getDateKey(nowMs);
  let workingSave = prev;
  const modeData = ensureModeData(prev, nowMs);

  const prevDaily = modeData.dailyCoins;
  const clockTampered =
    prevDaily.lastSeenEpochMs > 0 && nowMs < prevDaily.lastSeenEpochMs - 60_000;
  const effectiveDaily =
    !clockTampered && prevDaily.dateKey === today
      ? { dateKey: today, earned: prevDaily.earned, lastSeenEpochMs: Math.max(prevDaily.lastSeenEpochMs, nowMs) }
      : clockTampered
        ? { ...prevDaily }
        : { dateKey: today, earned: 0, lastSeenEpochMs: nowMs };

  const milestones = { ...modeData.milestonesClaimed };
  const firstKey = `lm_first:${opts.levelId}`;
  const perfectKey = `lm_perfect:${opts.levelId}`;

  let firstClearBonus = 0;
  let perfectBonus = 0;
  let replayCoins = 0;
  let dailyCapReached = false;

  // Durable first-clear milestone bonus
  if (!milestones[firstKey]) {
    const res = earnCoins(workingSave, {
      amount: LIMITED_MOVES_FIRST_CLEAR_COINS,
      source: 'mode_limited_moves',
      label: `Limited Moves L${opts.levelId} First Clear`,
      idempotencyKey: `mode:limited_moves:first:${opts.levelId}`,
      ts: nowMs,
    });
    milestones[firstKey] = true;
    if (res.ok) {
      workingSave = res.nextSave;
      firstClearBonus = res.amount;
    }
  } else if (!clockTampered) {
    // Replay coins bounded by DAILY_MODE_COIN_CAP
    const remainingCap = Math.max(0, DAILY_MODE_COIN_CAP - effectiveDaily.earned);
    if (remainingCap <= 0) {
      dailyCapReached = true;
    } else {
      const grant = Math.min(LIMITED_MOVES_REPLAY_COINS, remainingCap);
      const res = earnCoins(workingSave, {
        amount: grant,
        source: 'mode_limited_moves',
        label: `Limited Moves L${opts.levelId} Clear`,
        idempotencyKey: `mode:limited_moves:replay:${opts.levelId}:${today}:${effectiveDaily.earned}`,
        ts: nowMs,
      });
      if (res.ok) {
        workingSave = res.nextSave;
        replayCoins = res.amount;
        effectiveDaily.earned += res.amount;
      }
    }
  }

  // Durable first zero-mistake bonus
  if (opts.mistakes === 0 && !milestones[perfectKey]) {
    const res = earnCoins(workingSave, {
      amount: LIMITED_MOVES_PERFECT_BONUS_COINS,
      source: 'mode_limited_moves',
      label: `Limited Moves L${opts.levelId} Flawless`,
      idempotencyKey: `mode:limited_moves:perfect:${opts.levelId}`,
      ts: nowMs,
    });
    milestones[perfectKey] = true;
    if (res.ok) {
      workingSave = res.nextSave;
      perfectBonus = res.amount;
    }
  }

  const finalModeData = ensureModeData(workingSave, nowMs);
  const nextSave: SaveData = {
    ...workingSave,
    modeData: {
      ...finalModeData,
      milestonesClaimed: milestones,
      dailyCoins: effectiveDaily,
    },
  };

  return {
    nextSave,
    coinsAwarded: firstClearBonus + perfectBonus + replayCoins,
    firstClearBonus,
    perfectBonus,
    replayCoins,
    dailyCapReached,
    clockTampered,
  };
}

export interface ModeHintPurchaseResult {
  ok: boolean;
  nextSave: SaveData;
  usedFreeHint: boolean;
  coinsSpent: number;
  reason?: 'insufficient_balance';
}

/**
 * Safely charges a paid hint using economy.spendCoins and HINT_COST = 25.
 */
export function spendCoinsForModeHint(
  prev: SaveData,
  levelId: number,
  nowMs = Date.now()
): ModeHintPurchaseResult {
  const res = spendCoins(prev, {
    amount: HINT_COST,
    source: 'mode_hint',
    label: `Limited Moves Hint (L${levelId})`,
    ts: nowMs,
  });
  if (!res.ok) {
    return {
      ok: false,
      nextSave: prev,
      usedFreeHint: false,
      coinsSpent: 0,
      reason: 'insufficient_balance',
    };
  }
  return {
    ok: true,
    nextSave: res.nextSave,
    usedFreeHint: false,
    coinsSpent: res.amount,
  };
}

/**
 * Uses a free hint when available; otherwise charges HINT_COST (25) safely via spendCoins.
 */
export function consumeHintForMode(
  prev: SaveData,
  levelId: number,
  nowMs = Date.now()
): ModeHintPurchaseResult {
  if (prev.freeHints > 0) {
    return {
      ok: true,
      nextSave: { ...prev, freeHints: Math.max(0, prev.freeHints - 1) },
      usedFreeHint: true,
      coinsSpent: 0,
    };
  }
  return spendCoinsForModeHint(prev, levelId, nowMs);
}

/* -------------------- Time Attack Rewards -------------------- */

export const TIME_ATTACK_COINS_PER_CLEAR = 4;
export const TIME_ATTACK_MAX_RUN_REPLAY_COINS = 20;
export const TIME_ATTACK_FIRST_TIER_MILESTONE_COINS = 15;
export const TIME_ATTACK_QUEUE_EXHAUST_BONUS_COINS = 25;

export interface TimeAttackRewardResult {
  nextSave: SaveData;
  coinsAwarded: number;
  firstTierBonus: number;
  queueExhaustBonus: number;
  replayCoins: number;
  dailyCapReached: boolean;
  clockTampered: boolean;
  duplicateRun: boolean;
}

/**
 * Grants Time Attack run rewards sharing DAILY_MODE_COIN_CAP (120/day) across all modes:
 * - Zero reward if levelsCleared === 0.
 * - Strict per-run idempotency via durable run flag (ta_run:<runId>) + economy idempotency keys.
 * - Durable tier first-clear milestone (ta_first:<tier>) and queue-exhausted bonus (ta_clear_all:<tier>).
 * - Backward clock-tamper guard matches Limited Moves and dailyChallenges.
 * - Never touches classic achievements or daily challenges.
 */
export function awardTimeAttackRunCoins(
  prev: SaveData,
  opts: {
    tier: 'easy' | 'normal' | 'hard';
    levelsCleared: number;
    outcome: 'won' | 'lost';
    runId: string;
    nowMs?: number;
  }
): TimeAttackRewardResult {
  const safeClears = Math.max(0, Math.floor(Number(opts.levelsCleared) || 0));
  if (safeClears <= 0 || !opts.runId) {
    return {
      nextSave: prev,
      coinsAwarded: 0,
      firstTierBonus: 0,
      queueExhaustBonus: 0,
      replayCoins: 0,
      dailyCapReached: false,
      clockTampered: false,
      duplicateRun: false,
    };
  }

  const nowMs = opts.nowMs ?? Date.now();
  const today = getDateKey(nowMs);
  let workingSave = prev;
  const modeData = ensureModeData(prev, nowMs);

  const runMilestoneKey = `ta_run:${opts.runId}`;
  if (modeData.milestonesClaimed[runMilestoneKey]) {
    return {
      nextSave: prev,
      coinsAwarded: 0,
      firstTierBonus: 0,
      queueExhaustBonus: 0,
      replayCoins: 0,
      dailyCapReached: false,
      clockTampered: false,
      duplicateRun: true,
    };
  }

  const prevDaily = modeData.dailyCoins;
  const clockTampered =
    prevDaily.lastSeenEpochMs > 0 && nowMs < prevDaily.lastSeenEpochMs - 60_000;
  const effectiveDaily =
    !clockTampered && prevDaily.dateKey === today
      ? {
          dateKey: today,
          earned: prevDaily.earned,
          lastSeenEpochMs: Math.max(prevDaily.lastSeenEpochMs, nowMs),
        }
      : clockTampered
        ? { ...prevDaily }
        : { dateKey: today, earned: 0, lastSeenEpochMs: nowMs };

  const milestones = { ...modeData.milestonesClaimed };
  milestones[runMilestoneKey] = true;

  const firstKey = `ta_first:${opts.tier}`;
  const exhaustKey = `ta_clear_all:${opts.tier}`;

  let firstTierBonus = 0;
  let queueExhaustBonus = 0;
  let replayCoins = 0;
  let dailyCapReached = false;

  if (!milestones[firstKey]) {
    const res = earnCoins(workingSave, {
      amount: TIME_ATTACK_FIRST_TIER_MILESTONE_COINS,
      source: 'mode_time_attack',
      label: `Time Attack (${opts.tier}) First Clear`,
      idempotencyKey: `mode:time_attack:first:${opts.tier}`,
      ts: nowMs,
    });
    milestones[firstKey] = true;
    if (res.ok) {
      workingSave = res.nextSave;
      firstTierBonus = res.amount;
    }
  } else if (!clockTampered) {
    const remainingCap = Math.max(0, DAILY_MODE_COIN_CAP - effectiveDaily.earned);
    if (remainingCap <= 0) {
      dailyCapReached = true;
    } else {
      const targetReplay = Math.min(
        TIME_ATTACK_MAX_RUN_REPLAY_COINS,
        safeClears * TIME_ATTACK_COINS_PER_CLEAR
      );
      const grant = Math.min(targetReplay, remainingCap);
      const res = earnCoins(workingSave, {
        amount: grant,
        source: 'mode_time_attack',
        label: `Time Attack (${opts.tier}) ${safeClears} cleared`,
        idempotencyKey: `mode:time_attack:replay:${opts.runId}`,
        ts: nowMs,
      });
      if (res.ok) {
        workingSave = res.nextSave;
        replayCoins = res.amount;
        effectiveDaily.earned += res.amount;
        if (effectiveDaily.earned >= DAILY_MODE_COIN_CAP) {
          dailyCapReached = true;
        }
      }
    }
  }

  if (opts.outcome === 'won' && !milestones[exhaustKey]) {
    const res = earnCoins(workingSave, {
      amount: TIME_ATTACK_QUEUE_EXHAUST_BONUS_COINS,
      source: 'mode_time_attack',
      label: `Time Attack (${opts.tier}) Pool Complete`,
      idempotencyKey: `mode:time_attack:exhaust:${opts.tier}`,
      ts: nowMs,
    });
    milestones[exhaustKey] = true;
    if (res.ok) {
      workingSave = res.nextSave;
      queueExhaustBonus = res.amount;
    }
  }

  const finalModeData = ensureModeData(workingSave, nowMs);
  const nextSave: SaveData = {
    ...workingSave,
    modeData: {
      ...finalModeData,
      milestonesClaimed: milestones,
      dailyCoins: effectiveDaily,
    },
  };

  return {
    nextSave,
    coinsAwarded: firstTierBonus + queueExhaustBonus + replayCoins,
    firstTierBonus,
    queueExhaustBonus,
    replayCoins,
    dailyCapReached,
    clockTampered,
    duplicateRun: false,
  };
}

/* -------------------- Survival Mode Rewards -------------------- */

export const SURVIVAL_COINS_PER_CLEAR = 3;
export const SURVIVAL_MAX_RUN_REPLAY_COINS = 24;
export const SURVIVAL_FIRST_CLEAR_MILESTONE_COINS = 15;
export const SURVIVAL_STREAK_5_MILESTONE_COINS = 15;
export const SURVIVAL_STREAK_10_MILESTONE_COINS = 25;
export const SURVIVAL_FULL_QUEUE_BONUS_COINS = 40;

export interface SurvivalRewardResult {
  nextSave: SaveData;
  coinsAwarded: number;
  milestoneBonus: number;
  replayCoins: number;
  dailyCapReached: boolean;
  clockTampered: boolean;
  duplicateRun: boolean;
}

/**
 * Grants Survival Mode run rewards sharing DAILY_MODE_COIN_CAP (120/day) across all modes:
 * - Zero reward for 0 completed levels.
 * - Strict per-run idempotency via durable flag (sv_run:<runId>).
 * - Durable milestone flags immune to 160-key FIFO eviction.
 * - Backward clock-tamper protection matches Limited Moves and Time Attack.
 * - Never touches classic achievements or daily challenges.
 */
export function awardSurvivalRunCoins(
  prev: SaveData,
  opts: {
    levelsCleared: number;
    bestStreak: number;
    outcome: 'won' | 'lost';
    runId: string;
    nowMs?: number;
  }
): SurvivalRewardResult {
  const safeClears = Math.max(0, Math.floor(Number(opts.levelsCleared) || 0));
  const safeStreak = Math.max(0, Math.floor(Number(opts.bestStreak) || 0));
  if (safeClears <= 0 || !opts.runId) {
    return {
      nextSave: prev,
      coinsAwarded: 0,
      milestoneBonus: 0,
      replayCoins: 0,
      dailyCapReached: false,
      clockTampered: false,
      duplicateRun: false,
    };
  }

  const nowMs = opts.nowMs ?? Date.now();
  const today = getDateKey(nowMs);
  let workingSave = prev;
  const modeData = ensureModeData(prev, nowMs);

  const runMilestoneKey = `sv_run:${opts.runId}`;
  if (modeData.milestonesClaimed[runMilestoneKey]) {
    return {
      nextSave: prev,
      coinsAwarded: 0,
      milestoneBonus: 0,
      replayCoins: 0,
      dailyCapReached: false,
      clockTampered: false,
      duplicateRun: true,
    };
  }

  const prevDaily = modeData.dailyCoins;
  const clockTampered =
    prevDaily.lastSeenEpochMs > 0 && nowMs < prevDaily.lastSeenEpochMs - 60_000;
  const effectiveDaily =
    !clockTampered && prevDaily.dateKey === today
      ? {
          dateKey: today,
          earned: prevDaily.earned,
          lastSeenEpochMs: Math.max(prevDaily.lastSeenEpochMs, nowMs),
        }
      : clockTampered
        ? { ...prevDaily }
        : { dateKey: today, earned: 0, lastSeenEpochMs: nowMs };

  const milestones = { ...modeData.milestonesClaimed };
  milestones[runMilestoneKey] = true;

  let milestoneBonus = 0;
  let replayCoins = 0;
  let dailyCapReached = false;

  const grantMilestone = (flag: string, amount: number, label: string, key: string) => {
    if (milestones[flag]) return;
    const res = earnCoins(workingSave, {
      amount,
      source: 'mode_survival',
      label,
      idempotencyKey: key,
      ts: nowMs,
    });
    milestones[flag] = true;
    if (res.ok) {
      workingSave = res.nextSave;
      milestoneBonus += res.amount;
    }
  };

  grantMilestone(
    'sv_first_clear',
    SURVIVAL_FIRST_CLEAR_MILESTONE_COINS,
    'Survival First Clear',
    'mode:survival:first_clear'
  );
  if (safeStreak >= 5) {
    grantMilestone(
      'sv_streak_5',
      SURVIVAL_STREAK_5_MILESTONE_COINS,
      'Survival 5-Clear Streak',
      'mode:survival:streak_5'
    );
  }
  if (safeStreak >= 10) {
    grantMilestone(
      'sv_streak_10',
      SURVIVAL_STREAK_10_MILESTONE_COINS,
      'Survival 10-Clear Streak',
      'mode:survival:streak_10'
    );
  }
  if (opts.outcome === 'won') {
    grantMilestone(
      'sv_clear_all',
      SURVIVAL_FULL_QUEUE_BONUS_COINS,
      'Survival Full 150 Clear',
      'mode:survival:clear_all'
    );
  }

  // Replay coins bounded by shared DAILY_MODE_COIN_CAP
  if (!clockTampered) {
    const remainingCap = Math.max(0, DAILY_MODE_COIN_CAP - effectiveDaily.earned);
    if (remainingCap <= 0) {
      dailyCapReached = true;
    } else {
      const targetReplay = Math.min(
        SURVIVAL_MAX_RUN_REPLAY_COINS,
        safeClears * SURVIVAL_COINS_PER_CLEAR
      );
      const grant = Math.min(targetReplay, remainingCap);
      const res = earnCoins(workingSave, {
        amount: grant,
        source: 'mode_survival',
        label: `Survival ${safeClears} cleared`,
        idempotencyKey: `mode:survival:replay:${opts.runId}`,
        ts: nowMs,
      });
      if (res.ok) {
        workingSave = res.nextSave;
        replayCoins = res.amount;
        effectiveDaily.earned += res.amount;
        if (effectiveDaily.earned >= DAILY_MODE_COIN_CAP) {
          dailyCapReached = true;
        }
      }
    }
  }

  const finalModeData = ensureModeData(workingSave, nowMs);
  const nextSave: SaveData = {
    ...workingSave,
    modeData: {
      ...finalModeData,
      milestonesClaimed: milestones,
      dailyCoins: effectiveDaily,
    },
  };

  return {
    nextSave,
    coinsAwarded: milestoneBonus + replayCoins,
    milestoneBonus,
    replayCoins,
    dailyCapReached,
    clockTampered,
    duplicateRun: false,
  };
}

/* -------------------- Boss Challenge Rewards -------------------- */

export const BOSS_FIRST_DEFEAT_COINS: Readonly<
  Record<'guardian' | 'trickster' | 'overlord', number>
> = Object.freeze({
  guardian: 30,
  trickster: 40,
  overlord: 60,
});
export const BOSS_ALL_DEFEATED_BONUS_COINS = 50;
export const BOSS_REPLAY_DEFEAT_COINS = 15;
export const BOSS_PARTICIPATION_COINS = 0;

export interface BossRewardResult {
  nextSave: SaveData;
  coinsAwarded: number;
  firstDefeatBonus: number;
  allDefeatedBonus: number;
  replayCoins: number;
  dailyCapReached: boolean;
  clockTampered: boolean;
  duplicateRun: boolean;
}

/**
 * Grants Boss Challenge rewards sharing DAILY_MODE_COIN_CAP (120/day) across all four modes:
 * - Failed encounters award 0 coins (no restart/loss farming).
 * - Strict per-run idempotency via durable flag (boss_run:<runId>).
 * - Durable milestone flags (boss_defeat:<bossId>, boss_all_defeated) immune to 160-key FIFO eviction.
 * - Backward clock-tamper guard matches Limited Moves, Time Attack, and Survival.
 * - Never touches classic achievements or daily challenges.
 */
export function awardBossEncounterCoins(
  prev: SaveData,
  opts: {
    bossId: 'guardian' | 'trickster' | 'overlord';
    outcome: 'boss_defeated' | 'lost';
    runId: string;
    nowMs?: number;
  }
): BossRewardResult {
  if (opts.outcome !== 'boss_defeated' || !opts.runId) {
    return {
      nextSave: prev,
      coinsAwarded: BOSS_PARTICIPATION_COINS,
      firstDefeatBonus: 0,
      allDefeatedBonus: 0,
      replayCoins: 0,
      dailyCapReached: false,
      clockTampered: false,
      duplicateRun: false,
    };
  }

  const nowMs = opts.nowMs ?? Date.now();
  const today = getDateKey(nowMs);
  let workingSave = prev;
  const modeData = ensureModeData(prev, nowMs);

  const runMilestoneKey = `boss_run:${opts.runId}`;
  if (modeData.milestonesClaimed[runMilestoneKey]) {
    return {
      nextSave: prev,
      coinsAwarded: 0,
      firstDefeatBonus: 0,
      allDefeatedBonus: 0,
      replayCoins: 0,
      dailyCapReached: false,
      clockTampered: false,
      duplicateRun: true,
    };
  }

  const prevDaily = modeData.dailyCoins;
  const clockTampered =
    prevDaily.lastSeenEpochMs > 0 && nowMs < prevDaily.lastSeenEpochMs - 60_000;
  const effectiveDaily =
    !clockTampered && prevDaily.dateKey === today
      ? {
          dateKey: today,
          earned: prevDaily.earned,
          lastSeenEpochMs: Math.max(prevDaily.lastSeenEpochMs, nowMs),
        }
      : clockTampered
        ? { ...prevDaily }
        : { dateKey: today, earned: 0, lastSeenEpochMs: nowMs };

  const milestones = { ...modeData.milestonesClaimed };
  milestones[runMilestoneKey] = true;

  const defeatKey = `boss_defeat:${opts.bossId}`;
  const allKey = 'boss_all_defeated';

  let firstDefeatBonus = 0;
  let allDefeatedBonus = 0;
  let replayCoins = 0;
  let dailyCapReached = false;

  if (!milestones[defeatKey]) {
    const res = earnCoins(workingSave, {
      amount: BOSS_FIRST_DEFEAT_COINS[opts.bossId],
      source: 'mode_boss_challenge',
      label: `Boss Defeated: ${opts.bossId}`,
      idempotencyKey: `mode:boss:first:${opts.bossId}`,
      ts: nowMs,
    });
    milestones[defeatKey] = true;
    if (res.ok) {
      workingSave = res.nextSave;
      firstDefeatBonus = res.amount;
    }
  } else if (!clockTampered) {
    const remainingCap = Math.max(0, DAILY_MODE_COIN_CAP - effectiveDaily.earned);
    if (remainingCap <= 0) {
      dailyCapReached = true;
    } else {
      const grant = Math.min(BOSS_REPLAY_DEFEAT_COINS, remainingCap);
      const res = earnCoins(workingSave, {
        amount: grant,
        source: 'mode_boss_challenge',
        label: `Boss Replay: ${opts.bossId}`,
        idempotencyKey: `mode:boss:replay:${opts.runId}`,
        ts: nowMs,
      });
      if (res.ok) {
        workingSave = res.nextSave;
        replayCoins = res.amount;
        effectiveDaily.earned += res.amount;
        if (effectiveDaily.earned >= DAILY_MODE_COIN_CAP) {
          dailyCapReached = true;
        }
      }
    }
  }

  const allDefeatedNow =
    Boolean(milestones['boss_defeat:guardian']) &&
    Boolean(milestones['boss_defeat:trickster']) &&
    Boolean(milestones['boss_defeat:overlord']);

  if (allDefeatedNow && !milestones[allKey]) {
    const res = earnCoins(workingSave, {
      amount: BOSS_ALL_DEFEATED_BONUS_COINS,
      source: 'mode_boss_challenge',
      label: 'All 3 Bosses Defeated',
      idempotencyKey: 'mode:boss:all_defeated',
      ts: nowMs,
    });
    milestones[allKey] = true;
    if (res.ok) {
      workingSave = res.nextSave;
      allDefeatedBonus = res.amount;
    }
  }

  const finalModeData = ensureModeData(workingSave, nowMs);
  const nextSave: SaveData = {
    ...workingSave,
    modeData: {
      ...finalModeData,
      milestonesClaimed: milestones,
      dailyCoins: effectiveDaily,
    },
  };

  return {
    nextSave,
    coinsAwarded: firstDefeatBonus + allDefeatedBonus + replayCoins,
    firstDefeatBonus,
    allDefeatedBonus,
    replayCoins,
    dailyCapReached,
    clockTampered,
    duplicateRun: false,
  };
}
