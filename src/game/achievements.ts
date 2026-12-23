import { getCompletedCount, getNoHintClearCount, getTotalStars, getWorldProgress } from './storage';
import { SaveData } from './types';
import { WORLDS } from './worlds';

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
