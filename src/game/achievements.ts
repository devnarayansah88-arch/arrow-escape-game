import { recordLevelClearForDaily } from './dailyChallenges';
import { earnCoins, THREE_STAR_BONUS } from './economy';
import { getCompletedCount, getNoHintClearCount, getTotalStars, getWorldProgress } from './storage';
import { SaveData } from './types';
import { IMPLEMENTED_LEVELS, WORLDS } from './worlds';

export interface AchievementDef {
  id: string;
  title: string;
  description: string;
  rewardCoins: number;
  icon: 'trophy' | 'star' | 'zap' | 'shield' | 'flame' | 'palette' | 'crown' | 'compass';
  target: number;
  getValue: (save: SaveData) => number;
}

export const ACHIEVEMENTS: AchievementDef[] = [
  // ---- Preserved 13 original achievements (exact IDs & rewards) ----
  {
    id: 'first_escape',
    title: 'First Escape',
    description: 'Clear your first puzzle level',
    rewardCoins: 20,
    icon: 'compass',
    target: 1,
    getValue: (save) => getCompletedCount(save),
  },
  {
    id: 'combo_chain',
    title: 'Flow State',
    description: 'Clear 6 arrows in a row without a mistake',
    rewardCoins: 25,
    icon: 'flame',
    target: 6,
    getValue: (save) => save.stats?.maxCombo ?? 0,
  },
  {
    id: 'perfectionist',
    title: 'Flawless Run',
    description: 'Clear any level with zero blocked taps',
    rewardCoins: 25,
    icon: 'shield',
    target: 1,
    getValue: (save) => save.stats?.perfectLevels ?? 0,
  },
  {
    id: 'speed_runner',
    title: 'Quick Mind',
    description: 'Finish a level in under 65% of par time',
    rewardCoins: 30,
    icon: 'zap',
    target: 1,
    getValue: (save) => save.stats?.fastClears ?? 0,
  },
  {
    id: 'no_hint_master',
    title: 'Pure Logic',
    description: 'Clear 10 levels without using any hint',
    rewardCoins: 40,
    icon: 'shield',
    target: 10,
    getValue: (save) => getNoHintClearCount(save),
  },
  {
    id: 'easy_master',
    title: 'Warm-Up Complete',
    description: 'Clear 20 puzzle levels',
    rewardCoins: 35,
    icon: 'trophy',
    target: 20,
    getValue: (save) => getCompletedCount(save),
  },
  {
    id: 'star_collector',
    title: 'Star Seeker',
    description: 'Collect 30 total stars',
    rewardCoins: 35,
    icon: 'star',
    target: 30,
    getValue: (save) => getTotalStars(save),
  },
  {
    id: 'theme_collector',
    title: 'Style Curator',
    description: 'Unlock 2 or more board themes',
    rewardCoins: 25,
    icon: 'palette',
    target: 2,
    getValue: (save) => save.unlockedThemes.length,
  },
  {
    id: 'medium_master',
    title: 'Sharp Thinker',
    description: 'Clear 45 puzzle levels',
    rewardCoins: 50,
    icon: 'trophy',
    target: 45,
    getValue: (save) => getCompletedCount(save),
  },
  {
    id: 'hard_master',
    title: 'Logic Tactician',
    description: 'Clear 70 puzzle levels',
    rewardCoins: 75,
    icon: 'trophy',
    target: 70,
    getValue: (save) => getCompletedCount(save),
  },
  {
    id: 'grand_master',
    title: 'Mind Champion',
    description: 'Clear all 100 classic levels',
    rewardCoins: 150,
    icon: 'crown',
    target: 100,
    getValue: (save) => getCompletedCount(save),
  },
  {
    id: 'mind_maze_entry',
    title: 'Enter Mind Maze',
    description: 'Clear Level 101 in World 3',
    rewardCoins: 45,
    icon: 'compass',
    target: 1,
    getValue: (save) => (save.progress[101]?.completed ? 1 : 0),
  },
  {
    id: 'mind_maze_master',
    title: 'Maze Conqueror',
    description: 'Clear all 50 levels in World 3: Mind Maze',
    rewardCoins: 200,
    icon: 'crown',
    target: 50,
    getValue: (save) => getWorldProgress(save, WORLDS[2]).cleared,
  },

  // ---- Phase 3 expanded achievements (all reliably verified) ----
  {
    id: 'coin_collector',
    title: 'Coin Collector',
    description: 'Earn 1,000 lifetime coins',
    rewardCoins: 60,
    icon: 'star',
    target: 1000,
    getValue: (save) => Math.max(save.coins, save.totalCoinsEarned ?? 0),
  },
  {
    id: 'world_explorer',
    title: 'World Explorer',
    description: 'Complete every level in any world',
    rewardCoins: 100,
    icon: 'compass',
    target: 50,
    getValue: (save) =>
      Math.max(
        ...WORLDS.filter((w) => w.implemented).map((w) => getWorldProgress(save, w).cleared),
        0
      ),
  },
  {
    id: 'daily_champion',
    title: 'Daily Champion',
    description: 'Claim 3 daily challenges',
    rewardCoins: 50,
    icon: 'flame',
    target: 3,
    getValue: (save) => save.dailyChallengesTotalCompleted ?? 0,
  },
  {
    id: 'seven_day_warrior',
    title: 'Seven-Day Warrior',
    description: 'Reach a 7-day daily login streak',
    rewardCoins: 120,
    icon: 'flame',
    target: 7,
    getValue: (save) => save.dailyStreak ?? 0,
  },
  {
    id: 'consistency_king',
    title: 'Consistency King',
    description: 'Complete all 3 daily challenges on 3 separate days',
    rewardCoins: 150,
    icon: 'trophy',
    target: 3,
    getValue: (save) => save.dailyChallengesCompletedDays ?? 0,
  },
  {
    id: 'master_solver',
    title: 'Master Solver',
    description: 'Clear all 150 verified puzzle levels',
    rewardCoins: 300,
    icon: 'crown',
    target: IMPLEMENTED_LEVELS,
    getValue: (save) => getCompletedCount(save),
  },
];

export function evaluateNewAchievements(save: SaveData): AchievementDef[] {
  const unlocked = new Set(save.achievements ?? []);
  return ACHIEVEMENTS.filter(
    (ach) => !unlocked.has(ach.id) && ach.getValue(save) >= ach.target
  );
}

export function getAchievementById(id: string): AchievementDef | undefined {
  return ACHIEVEMENTS.find((a) => a.id === id);
}

/**
 * Atomically awards any newly unlocked achievements once using idempotent economy keys.
 */
export function applyAchievementsAtomic(
  prev: SaveData,
  ts = Date.now()
): {
  nextSave: SaveData;
  newAchievements: AchievementDef[];
  bonusCoins: number;
} {
  const newlyEarned = evaluateNewAchievements(prev);
  if (newlyEarned.length === 0) {
    return { nextSave: prev, newAchievements: [], bonusCoins: 0 };
  }

  let working = prev;
  let bonusCoins = 0;
  const unlockedIds = new Set(working.achievements ?? []);
  const grantedDefs: AchievementDef[] = [];

  for (const ach of newlyEarned) {
    if (unlockedIds.has(ach.id)) continue;
    const earnRes = earnCoins(working, {
      amount: ach.rewardCoins,
      source: 'achievement',
      label: `Trophy: ${ach.title}`,
      idempotencyKey: `ach:${ach.id}`,
      ts,
    });
    unlockedIds.add(ach.id);
    grantedDefs.push(ach);
    if (earnRes.ok) {
      working = earnRes.nextSave;
      bonusCoins += earnRes.amount;
    }
  }

  const nextSave: SaveData = {
    ...working,
    achievements: Array.from(unlockedIds),
  };

  return { nextSave, newAchievements: grantedDefs, bonusCoins };
}

export interface LevelCompletionComputation {
  nextSave: SaveData;
  stars: number;
  score: number;
  isNewBest: boolean;
  coinsEarned: number;
  firstClearBonus: number;
  threeStarBonus: number;
  achievementBonusCoins: number;
  newAchievements: string[];
  perfectClear: boolean;
  noHintClear: boolean;
}

/**
 * Pure, atomic level-completion state transition combining:
 * - level rewards + first-time 3-star bonus
 * - daily challenge progress tracking
 * - bounded coin transaction logging
 * - exactly-once achievement evaluation & payout
 */
export function computeLevelCompletion(
  prev: SaveData,
  level: {
    id: number;
    arrowCount: number;
    parTimeSec: number;
    rewardCoins: number;
  },
  params: {
    finalMoves: number;
    finalMistakes: number;
    finalTime: number;
    finalHints: number;
    maxLevelId: number;
    ts?: number;
  }
): LevelCompletionComputation {
  const { finalMoves, finalMistakes, finalTime, finalHints, maxLevelId } = params;
  const ts = params.ts ?? Date.now();
  const stars =
    finalMistakes === 0 && finalTime <= level.parTimeSec * 1.45
      ? 3
      : finalMistakes <= 1
        ? 2
        : 1;

  const timeBonus = Math.max(0, Math.round(500 - finalTime * 4));
  const perfectBonus = finalMistakes === 0 ? 300 : finalMistakes === 1 ? 150 : 0;
  const hintPenalty = finalHints * 35;
  const score = Math.max(100, level.arrowCount * 100 + timeBonus + perfectBonus - hintPenalty);

  const existing = prev.progress[level.id];
  const isFirstClear = !existing?.completed;
  const isNewBest = !existing || score > existing.bestScore;
  const firstClearBonus = isFirstClear ? level.rewardCoins : 0;
  const baseCoinsEarned = isFirstClear ? level.rewardCoins + stars * 8 : 6;
  const earnedThreeStarBonus = stars === 3 && (existing?.stars ?? 0) < 3 ? THREE_STAR_BONUS : 0;

  const isPerfect = finalMistakes === 0;
  const isNoHint = finalHints === 0;
  const isFastClear = finalTime <= level.parTimeSec * 0.65;
  const ps = prev.stats ?? {
    maxCombo: 0,
    totalArrowsCleared: 0,
    perfectLevels: 0,
    fastClears: 0,
  };

  let working: SaveData = {
    ...prev,
    unlockedLevel: Math.min(maxLevelId, Math.max(prev.unlockedLevel, level.id + 1)),
    progress: {
      ...prev.progress,
      [level.id]: {
        stars: Math.max(existing?.stars ?? 0, stars),
        bestScore: Math.max(existing?.bestScore ?? 0, score),
        bestTimeSec:
          existing && existing.bestTimeSec > 0
            ? Math.min(existing.bestTimeSec, finalTime)
            : finalTime,
        completed: true,
        bestMoves:
          existing?.bestMoves && existing.bestMoves > 0
            ? Math.min(existing.bestMoves, finalMoves)
            : finalMoves,
        perfectClear: Boolean(existing?.perfectClear || isPerfect),
        noHintClear: Boolean(existing?.noHintClear || isNoHint),
      },
    },
    stats: {
      ...ps,
      perfectLevels: ps.perfectLevels + (isPerfect ? 1 : 0),
      fastClears: ps.fastClears + (isFastClear ? 1 : 0),
    },
  };

  // Track daily challenge progress for this clear
  working = recordLevelClearForDaily(working, {
    mistakes: finalMistakes,
    hintsUsed: finalHints,
  });

  // Record level clear coin payout atomically
  const clearEarn = earnCoins(working, {
    amount: baseCoinsEarned,
    source: isFirstClear ? 'level_first_clear' : 'level_replay',
    label: isFirstClear ? `Level ${level.id} Clear` : `Level ${level.id} Replay`,
    ts,
  });
  working = clearEarn.nextSave;

  // Record first-time 3-star bonus idempotently
  let actualThreeStarBonus = 0;
  if (earnedThreeStarBonus > 0) {
    const starRes = earnCoins(working, {
      amount: earnedThreeStarBonus,
      source: 'three_star_bonus',
      label: `Level ${level.id} 3-Star Bonus`,
      idempotencyKey: `3star:${level.id}`,
      ts,
    });
    if (starRes.ok) {
      working = starRes.nextSave;
      actualThreeStarBonus = starRes.amount;
    }
  }

  // Evaluate & award achievements exactly once
  const achRes = applyAchievementsAtomic(working, ts);

  return {
    nextSave: achRes.nextSave,
    stars,
    score,
    isNewBest,
    coinsEarned: baseCoinsEarned + actualThreeStarBonus + achRes.bonusCoins,
    firstClearBonus,
    threeStarBonus: actualThreeStarBonus,
    achievementBonusCoins: achRes.bonusCoins,
    newAchievements: achRes.newAchievements.map((a) => a.id),
    perfectClear: isPerfect,
    noHintClear: isNoHint,
  };
}
