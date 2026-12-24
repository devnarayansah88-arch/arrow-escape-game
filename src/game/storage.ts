import { sanitizeModeData } from './modes/modeStorage';
import { SaveData } from './types';
import {
  getWorldById,
  IMPLEMENTED_LEVELS,
  isWorldUnlockSatisfied,
  WorldDef,
  WorldUnlockEvaluation,
} from './worlds';

const STORAGE_KEY = 'arrow_escape_mind_challenge_v1';

export const SAVE_SCHEMA_VERSION = 2;
export const DAILY_REWARDS = [25, 35, 50, 60, 80, 100, 200];

export function formatDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getTodayKey(nowMs?: number): string {
  return formatDateKey(nowMs !== undefined ? new Date(nowMs) : new Date());
}

export function getYesterdayKey(nowMs?: number): string {
  const d = nowMs !== undefined ? new Date(nowMs) : new Date();
  d.setDate(d.getDate() - 1);
  return formatDateKey(d);
}

export function createDefaultSave(): SaveData {
  return {
    schemaVersion: SAVE_SCHEMA_VERSION,
    unlockedLevel: 1,
    coins: 60,
    totalCoinsEarned: 60,
    progress: {},
    unlockedThemes: ['porcelain'],
    activeThemeId: 'porcelain',
    unlockedSkins: ['classic'],
    activeSkinId: 'classic',
    settings: {
      sfxEnabled: true,
      musicEnabled: false,
      hapticsEnabled: true,
      zenMode: false,
      showBlockGuide: true,
    },
    tutorialSeen: false,
    lastDailyClaimDate: null,
    lastDailyClaimTimestamp: 0,
    dailyStreak: 0,
    freeHints: 3,
    achievements: [],
    stats: {
      maxCombo: 0,
      totalArrowsCleared: 0,
      perfectLevels: 0,
      fastClears: 0,
    },
    transactions: [],
    claimedRewardKeys: [],
    dailyChallengeState: undefined,
    dailyChallengesTotalCompleted: 0,
    dailyChallengesCompletedDays: 0,
    lastDailyChallengeAllCompleteDate: null,
  };
}

export function migrateSave(rawParsed: unknown): SaveData {
  const defaults = createDefaultSave();
  if (!rawParsed || typeof rawParsed !== 'object') return defaults;
  const parsed = rawParsed as Partial<SaveData>;
  const rawStats = parsed.stats;
  const progress =
    parsed.progress && typeof parsed.progress === 'object' ? parsed.progress : {};

  // Legacy 100-level save migration: if Level 100 is already cleared, smoothly unlock Level 101
  let unlockedLevel = Math.max(1, Math.min(IMPLEMENTED_LEVELS, Number(parsed.unlockedLevel) || 1));
  if (progress[100]?.completed && unlockedLevel === 100 && IMPLEMENTED_LEVELS >= 101) {
    unlockedLevel = 101;
  }

  const safeCoins = Math.max(0, Math.floor(Number(parsed.coins) || 0));
  const safeTotalEarned = Math.max(
    safeCoins,
    Math.floor(Number(parsed.totalCoinsEarned) || safeCoins)
  );

  const safeThemes =
    Array.isArray(parsed.unlockedThemes) && parsed.unlockedThemes.length > 0
      ? Array.from(
          new Set(['porcelain', ...parsed.unlockedThemes.filter((id): id is string => typeof id === 'string')])
        )
      : ['porcelain'];

  const safeSkins =
    Array.isArray(parsed.unlockedSkins) && parsed.unlockedSkins.length > 0
      ? Array.from(
          new Set(['classic', ...parsed.unlockedSkins.filter((id): id is string => typeof id === 'string')])
        )
      : ['classic'];

  const safeTransactions = Array.isArray(parsed.transactions)
    ? parsed.transactions
        .filter(
          (tx): tx is NonNullable<SaveData['transactions']>[number] =>
            Boolean(tx) &&
            typeof tx === 'object' &&
            typeof tx.id === 'string' &&
            typeof tx.ts === 'number' &&
            (tx.type === 'earn' || tx.type === 'spend') &&
            typeof tx.amount === 'number' &&
            tx.amount > 0 &&
            typeof tx.source === 'string' &&
            typeof tx.label === 'string'
        )
        .slice(0, 50)
    : [];

  const safeClaimedKeys = Array.isArray(parsed.claimedRewardKeys)
    ? Array.from(new Set(parsed.claimedRewardKeys.filter((k): k is string => typeof k === 'string'))).slice(0, 160)
    : [];

  const rawDaily = parsed.dailyChallengeState;
  const safeDailyChallengeState =
    rawDaily &&
    typeof rawDaily === 'object' &&
    typeof rawDaily.dateKey === 'string' &&
    rawDaily.progress &&
    typeof rawDaily.progress === 'object'
      ? {
          dateKey: rawDaily.dateKey,
          progress: rawDaily.progress,
          claimedIds: Array.isArray(rawDaily.claimedIds)
            ? Array.from(new Set(rawDaily.claimedIds.filter((id): id is string => typeof id === 'string')))
            : [],
          allCompletedAwarded: Boolean(rawDaily.allCompletedAwarded),
        }
      : undefined;

  const activeThemeId =
    typeof parsed.activeThemeId === 'string' && safeThemes.includes(parsed.activeThemeId)
      ? parsed.activeThemeId
      : 'porcelain';

  const activeSkinId =
    typeof parsed.activeSkinId === 'string' && safeSkins.includes(parsed.activeSkinId)
      ? parsed.activeSkinId
      : 'classic';

  return {
    ...defaults,
    ...parsed,
    schemaVersion: SAVE_SCHEMA_VERSION,
    progress,
    unlockedThemes: safeThemes,
    activeThemeId,
    unlockedSkins: safeSkins,
    activeSkinId,
    settings: {
      ...defaults.settings,
      ...(parsed.settings ?? {}),
    },
    unlockedLevel,
    coins: safeCoins,
    totalCoinsEarned: safeTotalEarned,
    lastDailyClaimDate:
      typeof parsed.lastDailyClaimDate === 'string' ? parsed.lastDailyClaimDate : null,
    lastDailyClaimTimestamp: Math.max(0, Number(parsed.lastDailyClaimTimestamp) || 0),
    dailyStreak: Math.max(0, Math.min(7, Number(parsed.dailyStreak) || 0)),
    freeHints: Math.max(0, Number.isFinite(parsed.freeHints) ? Math.floor(Number(parsed.freeHints)) : 3),
    achievements: Array.isArray(parsed.achievements)
      ? Array.from(new Set(parsed.achievements.filter((id): id is string => typeof id === 'string')))
      : [],
    stats: {
      maxCombo: Math.max(0, Number(rawStats?.maxCombo) || 0),
      totalArrowsCleared: Math.max(0, Number(rawStats?.totalArrowsCleared) || 0),
      perfectLevels: Math.max(0, Number(rawStats?.perfectLevels) || 0),
      fastClears: Math.max(0, Number(rawStats?.fastClears) || 0),
    },
    transactions: safeTransactions,
    claimedRewardKeys: safeClaimedKeys,
    dailyChallengeState: safeDailyChallengeState,
    dailyChallengesTotalCompleted: Math.max(0, Number(parsed.dailyChallengesTotalCompleted) || 0),
    dailyChallengesCompletedDays: Math.max(0, Number(parsed.dailyChallengesCompletedDays) || 0),
    lastDailyChallengeAllCompleteDate:
      typeof parsed.lastDailyChallengeAllCompleteDate === 'string'
        ? parsed.lastDailyChallengeAllCompleteDate
        : null,
    ...(parsed.modeData !== undefined ? { modeData: sanitizeModeData(parsed.modeData) } : {}),
  };
}

export function loadSave(): SaveData {
  const defaults = createDefaultSave();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    return migrateSave(JSON.parse(raw));
  } catch {
    return defaults;
  }
}

export function persistSave(data: SaveData): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors in restricted browsing modes
  }
}

/**
 * Checks whether daily reward is claimable for the current local calendar day.
 * Guards against duplicate same-day claims and backward device clock manipulation.
 */
export function canClaimDaily(save: SaveData, nowMs = Date.now()): boolean {
  const today = getTodayKey(nowMs);
  if (save.lastDailyClaimDate) {
    if (today <= save.lastDailyClaimDate) return false;
  }
  if (save.lastDailyClaimTimestamp && nowMs < save.lastDailyClaimTimestamp - 60_000) {
    return false;
  }
  if ((save.claimedRewardKeys ?? []).includes(`daily:${today}`)) {
    return false;
  }
  return true;
}

export function getNextDailyRewardInfo(
  save: SaveData,
  nowMs = Date.now()
): { day: number; coins: number; streak: number } {
  const yesterday = getYesterdayKey(nowMs);
  const isConsecutive = save.lastDailyClaimDate === yesterday;
  const nextStreak = isConsecutive ? (save.dailyStreak % 7) + 1 : 1;
  return {
    day: nextStreak,
    coins: DAILY_REWARDS[nextStreak - 1] ?? 25,
    streak: nextStreak,
  };
}

export function getTotalStars(save: SaveData): number {
  return Object.values(save.progress).reduce((sum, p) => sum + (p?.stars ?? 0), 0);
}

export function getCompletedCount(save: SaveData): number {
  return Object.values(save.progress).filter((p) => p?.completed).length;
}

export function getTotalBestScore(save: SaveData): number {
  return Object.values(save.progress).reduce((sum, p) => sum + (p?.bestScore ?? 0), 0);
}

export function getNoHintClearCount(save: SaveData): number {
  return Object.values(save.progress).filter((p) => p?.completed && p?.noHintClear).length;
}

export function getWorldProgress(
  save: SaveData,
  world: WorldDef
): {
  cleared: number;
  total: number;
  stars: number;
  maxStars: number;
  perfectClears: number;
  noHintClears: number;
} {
  let cleared = 0;
  let stars = 0;
  let perfectClears = 0;
  let noHintClears = 0;
  const total = world.endLevel - world.startLevel + 1;
  for (let id = world.startLevel; id <= world.endLevel; id++) {
    const p = save.progress[id];
    if (!p) continue;
    if (p.completed) cleared++;
    stars += p.stars ?? 0;
    if (p.perfectClear) perfectClears++;
    if (p.completed && p.noHintClear) noHintClears++;
  }
  return {
    cleared,
    total,
    stars,
    maxStars: total * 3,
    perfectClears,
    noHintClears,
  };
}

export function isWorldCompleted(save: SaveData, world: WorldDef): boolean {
  const stats = getWorldProgress(save, world);
  return stats.total > 0 && stats.cleared >= stats.total;
}

export function getWorldUnlockState(save: SaveData, world: WorldDef): WorldUnlockEvaluation {
  const completedByWorld: Record<number, number> = {};
  if (world.unlockRequirement.requiredWorldId !== undefined) {
    const reqWorld = getWorldById(world.unlockRequirement.requiredWorldId);
    completedByWorld[reqWorld.id] = getWorldProgress(save, reqWorld).cleared;
  }
  return isWorldUnlockSatisfied(world, {
    unlockedLevel: save.unlockedLevel,
    totalStars: getTotalStars(save),
    completedByWorld,
  });
}
