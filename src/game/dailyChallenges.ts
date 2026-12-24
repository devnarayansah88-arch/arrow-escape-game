import { earnCoins, hasClaimedKey, recordClaimedKey } from './economy';
import {
  canClaimDaily,
  getNextDailyRewardInfo,
  getTodayKey,
} from './storage';
import { DailyChallengeDef, DailyChallengeState, SaveData } from './types';

export const DAILY_ALL_COMPLETE_BONUS = 40;

/** Deterministic string hash for stable per-day challenge rotation */
function hashDateKey(key: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/**
 * Generates 3 deterministic, date-seeded daily challenges scaled fairly
 * to the player's current unlocked progress.
 */
export function generateDailyChallenges(
  dateKey: string,
  unlockedLevel: number
): DailyChallengeDef[] {
  const seed = hashDateKey(dateKey);
  const tier = unlockedLevel >= 51 ? 2 : unlockedLevel >= 16 ? 1 : 0;

  const clearTargets = [2, 3, 4];
  const clearTarget = clearTargets[Math.min(2, tier)] + (seed % 2 === 0 ? 0 : tier > 0 ? 1 : 0);

  const noHintTargets = [1, 2, 2];
  const noHintTarget = noHintTargets[Math.min(2, tier)];

  const precisionVariants = [
    {
      title: 'Steady Hand',
      description: 'Clear {N} level(s) with 1 mistake or fewer',
      target: tier >= 1 ? 2 : 1,
      reward: 35 + tier * 10,
    },
    {
      title: 'Zero-Error Flow',
      description: 'Clear {N} level(s) with zero blocked taps',
      target: 1 + (tier === 2 && seed % 3 === 0 ? 1 : 0),
      reward: 40 + tier * 10,
    },
  ];
  const chosenPrecision = precisionVariants[seed % precisionVariants.length];

  return [
    {
      id: 'dc_clear',
      type: 'clear_levels',
      title: 'Daily Momentum',
      description: `Complete ${clearTarget} levels today`,
      target: clearTarget,
      rewardCoins: 30 + tier * 10,
    },
    {
      id: 'dc_no_hint',
      type: 'no_hints',
      title: 'Pure Deduction',
      description: `Clear ${noHintTarget} ${noHintTarget === 1 ? 'level' : 'levels'} without hints`,
      target: noHintTarget,
      rewardCoins: 35 + tier * 10,
    },
    {
      id: 'dc_precision',
      type: 'low_mistakes',
      title: chosenPrecision.title,
      description: chosenPrecision.description.replace('{N}', String(chosenPrecision.target)),
      target: chosenPrecision.target,
      rewardCoins: chosenPrecision.reward,
    },
  ];
}

export function ensureTodayChallengeState(
  save: SaveData,
  dateKey = getTodayKey()
): DailyChallengeState {
  const existing = save.dailyChallengeState;
  if (existing && existing.dateKey === dateKey) {
    return existing;
  }
  return {
    dateKey,
    progress: {},
    claimedIds: [],
    allCompletedAwarded: false,
  };
}

/**
 * Pure progress updater called after each level clear.
 * Does not award coins directly; players claim rewards in the Rewards Center.
 */
export function recordLevelClearForDaily(
  save: SaveData,
  opts: {
    mistakes: number;
    hintsUsed: number;
    dateKey?: string;
  }
): SaveData {
  const dateKey = opts.dateKey ?? getTodayKey();
  const defs = generateDailyChallenges(dateKey, save.unlockedLevel);
  const current = ensureTodayChallengeState(save, dateKey);
  const nextProgress: Record<string, number> = { ...current.progress };

  for (const ch of defs) {
    const prevVal = nextProgress[ch.id] ?? 0;
    if (prevVal >= ch.target) continue;

    if (ch.type === 'clear_levels') {
      nextProgress[ch.id] = Math.min(ch.target, prevVal + 1);
    } else if (ch.type === 'no_hints' && opts.hintsUsed === 0) {
      nextProgress[ch.id] = Math.min(ch.target, prevVal + 1);
    } else if (ch.type === 'low_mistakes') {
      const isZeroOnly = ch.title === 'Zero-Error Flow';
      const qualifies = isZeroOnly ? opts.mistakes === 0 : opts.mistakes <= 1;
      if (qualifies) {
        nextProgress[ch.id] = Math.min(ch.target, prevVal + 1);
      }
    }
  }

  return {
    ...save,
    dailyChallengeState: {
      ...current,
      progress: nextProgress,
    },
  };
}

/**
 * Atomically claims a completed daily challenge reward once per calendar day.
 * Awards a bonus & increments completed-days counter when all 3 are claimed.
 */
export function claimDailyChallenge(
  prev: SaveData,
  challengeId: string,
  nowMs = Date.now()
): {
  ok: boolean;
  nextSave: SaveData;
  coinsEarned: number;
  allBonusEarned: number;
  reason?: 'not_found' | 'incomplete' | 'duplicate_claim';
} {
  const dateKey = getTodayKey(nowMs);
  const defs = generateDailyChallenges(dateKey, prev.unlockedLevel);
  const def = defs.find((d) => d.id === challengeId);
  if (!def) {
    return { ok: false, nextSave: prev, coinsEarned: 0, allBonusEarned: 0, reason: 'not_found' };
  }

  const state = ensureTodayChallengeState(prev, dateKey);
  const idemKey = `challenge:${dateKey}:${def.id}`;
  if (state.claimedIds.includes(def.id) || hasClaimedKey(prev, idemKey)) {
    return { ok: false, nextSave: prev, coinsEarned: 0, allBonusEarned: 0, reason: 'duplicate_claim' };
  }

  const currentProg = state.progress[def.id] ?? 0;
  if (currentProg < def.target) {
    return { ok: false, nextSave: prev, coinsEarned: 0, allBonusEarned: 0, reason: 'incomplete' };
  }

  const earnRes = earnCoins(prev, {
    amount: def.rewardCoins,
    source: 'daily_challenge',
    label: `Daily: ${def.title}`,
    idempotencyKey: idemKey,
    ts: nowMs,
  });

  if (!earnRes.ok) {
    return { ok: false, nextSave: prev, coinsEarned: 0, allBonusEarned: 0, reason: 'duplicate_claim' };
  }

  const nextClaimedIds = Array.from(new Set([...state.claimedIds, def.id]));
  const allDone = defs.every((d) => nextClaimedIds.includes(d.id));
  let updated: SaveData = {
    ...earnRes.nextSave,
    dailyChallengesTotalCompleted: (earnRes.nextSave.dailyChallengesTotalCompleted ?? 0) + 1,
    dailyChallengeState: {
      ...state,
      claimedIds: nextClaimedIds,
      allCompletedAwarded: state.allCompletedAwarded || allDone,
    },
  };

  let allBonusEarned = 0;
  if (allDone && !state.allCompletedAwarded && prev.lastDailyChallengeAllCompleteDate !== dateKey) {
    const bonusKey = `challenge_all:${dateKey}`;
    const bonusRes = earnCoins(updated, {
      amount: DAILY_ALL_COMPLETE_BONUS,
      source: 'daily_challenge_bonus',
      label: 'All 3 Daily Challenges Bonus',
      idempotencyKey: bonusKey,
      ts: nowMs,
    });
    if (bonusRes.ok) {
      allBonusEarned = DAILY_ALL_COMPLETE_BONUS;
      updated = {
        ...bonusRes.nextSave,
        dailyChallengesCompletedDays: (bonusRes.nextSave.dailyChallengesCompletedDays ?? 0) + 1,
        lastDailyChallengeAllCompleteDate: dateKey,
        dailyChallengeState: {
          ...state,
          claimedIds: nextClaimedIds,
          allCompletedAwarded: true,
        },
      };
    }
  }

  return {
    ok: true,
    nextSave: updated,
    coinsEarned: def.rewardCoins + allBonusEarned,
    allBonusEarned,
  };
}

/**
 * Atomically claims the 7-day daily login reward with strict clock-tamper & duplicate protection.
 */
export function claimDailyLogin(
  prev: SaveData,
  nowMs = Date.now()
): {
  ok: boolean;
  nextSave: SaveData;
  coinsEarned: number;
  streak: number;
  reason?: 'already_claimed' | 'clock_tamper';
} {
  const today = getTodayKey(nowMs);
  if (prev.lastDailyClaimTimestamp && nowMs < prev.lastDailyClaimTimestamp - 60_000) {
    return { ok: false, nextSave: prev, coinsEarned: 0, streak: prev.dailyStreak, reason: 'clock_tamper' };
  }
  if (!canClaimDaily(prev, nowMs)) {
    return { ok: false, nextSave: prev, coinsEarned: 0, streak: prev.dailyStreak, reason: 'already_claimed' };
  }

  const reward = getNextDailyRewardInfo(prev, nowMs);
  const idemKey = `daily:${today}`;
  const earnRes = earnCoins(prev, {
    amount: reward.coins,
    source: 'daily_login',
    label: `Day ${reward.day} Login Reward`,
    idempotencyKey: idemKey,
    ts: nowMs,
  });

  if (!earnRes.ok) {
    return { ok: false, nextSave: prev, coinsEarned: 0, streak: prev.dailyStreak, reason: 'already_claimed' };
  }

  const nextSave: SaveData = {
    ...earnRes.nextSave,
    freeHints: earnRes.nextSave.freeHints + 1,
    lastDailyClaimDate: today,
    lastDailyClaimTimestamp: Math.max(prev.lastDailyClaimTimestamp ?? 0, nowMs),
    dailyStreak: reward.streak,
    claimedRewardKeys: recordClaimedKey(earnRes.nextSave, idemKey),
  };

  return {
    ok: true,
    nextSave,
    coinsEarned: reward.coins,
    streak: reward.streak,
  };
}
