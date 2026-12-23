import { SaveData } from './types';
import { IMPLEMENTED_LEVELS, WorldDef } from './worlds';

const STORAGE_KEY = 'arrow_escape_mind_challenge_v1';

export const DAILY_REWARDS = [30, 45, 60, 80, 100, 125, 200];

export function getTodayKey(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getYesterdayKey(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function createDefaultSave(): SaveData {
  return {
    unlockedLevel: 1,
    coins: 60,
    progress: {},
    unlockedThemes: ['porcelain'],
    activeThemeId: 'porcelain',
    settings: {
      sfxEnabled: true,
      musicEnabled: false,
      hapticsEnabled: true,
      zenMode: false,
      showBlockGuide: true,
    },
    tutorialSeen: false,
    lastDailyClaimDate: null,
    dailyStreak: 0,
    freeHints: 3,
    achievements: [],
    stats: {
      maxCombo: 0,
      totalArrowsCleared: 0,
      perfectLevels: 0,
      fastClears: 0,
    },
  };
}

export function loadSave(): SaveData {
  const defaults = createDefaultSave();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<SaveData>;
    const rawStats = parsed.stats;
    const progress =
      parsed.progress && typeof parsed.progress === 'object' ? parsed.progress : {};

    // Legacy 100-level save migration: if Level 100 is already cleared, smoothly unlock Level 101
    let unlockedLevel = Math.max(1, Math.min(IMPLEMENTED_LEVELS, Number(parsed.unlockedLevel) || 1));
    if (progress[100]?.completed && unlockedLevel === 100 && IMPLEMENTED_LEVELS >= 101) {
      unlockedLevel = 101;
    }

    return {
      ...defaults,
      ...parsed,
      progress,
      unlockedThemes:
        Array.isArray(parsed.unlockedThemes) && parsed.unlockedThemes.length > 0
          ? Array.from(new Set(['porcelain', ...parsed.unlockedThemes]))
          : ['porcelain'],
      settings: {
        ...defaults.settings,
        ...(parsed.settings ?? {}),
      },
      unlockedLevel,
      coins: Math.max(0, Number(parsed.coins) || 0),
      dailyStreak: Math.max(0, Math.min(7, Number(parsed.dailyStreak) || 0)),
      freeHints: Math.max(0, Number.isFinite(parsed.freeHints) ? Number(parsed.freeHints) : 3),
      achievements: Array.isArray(parsed.achievements)
        ? Array.from(new Set(parsed.achievements.filter((id): id is string => typeof id === 'string')))
        : [],
      stats: {
        maxCombo: Math.max(0, Number(rawStats?.maxCombo) || 0),
        totalArrowsCleared: Math.max(0, Number(rawStats?.totalArrowsCleared) || 0),
        perfectLevels: Math.max(0, Number(rawStats?.perfectLevels) || 0),
        fastClears: Math.max(0, Number(rawStats?.fastClears) || 0),
      },
    };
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

export function canClaimDaily(save: SaveData): boolean {
  return save.lastDailyClaimDate !== getTodayKey();
}

export function getNextDailyRewardInfo(save: SaveData): { day: number; coins: number; streak: number } {
  const yesterday = getYesterdayKey();
  const isConsecutive = save.lastDailyClaimDate === yesterday;
  const nextStreak = isConsecutive ? (save.dailyStreak % 7) + 1 : 1;
  return {
    day: nextStreak,
    coins: DAILY_REWARDS[nextStreak - 1] ?? 30,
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
