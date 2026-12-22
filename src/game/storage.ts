import { SaveData } from './types';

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
  };
}

export function loadSave(): SaveData {
  const defaults = createDefaultSave();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<SaveData>;
    return {
      ...defaults,
      ...parsed,
      progress: parsed.progress && typeof parsed.progress === 'object' ? parsed.progress : {},
      unlockedThemes:
        Array.isArray(parsed.unlockedThemes) && parsed.unlockedThemes.length > 0
          ? Array.from(new Set(['porcelain', ...parsed.unlockedThemes]))
          : ['porcelain'],
      settings: {
        ...defaults.settings,
        ...(parsed.settings ?? {}),
      },
      unlockedLevel: Math.max(1, Math.min(100, Number(parsed.unlockedLevel) || 1)),
      coins: Math.max(0, Number(parsed.coins) || 0),
      dailyStreak: Math.max(0, Math.min(7, Number(parsed.dailyStreak) || 0)),
      freeHints: Math.max(0, Number.isFinite(parsed.freeHints) ? Number(parsed.freeHints) : 3),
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
