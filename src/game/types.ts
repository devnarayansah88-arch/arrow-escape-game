import type { GameModesSaveData } from './modes/types';

export enum Direction {
  Up = 0,
  Right = 1,
  Down = 2,
  Left = 3,
}

export type DifficultyTier = 'easy' | 'medium' | 'hard' | 'expert' | 'very_hard';

export type Screen =
  | 'SPLASH'
  | 'MENU'
  | 'LEVELS'
  | 'MODES'
  | 'THEMES'
  | 'GAME'
  | 'SETTINGS';

export type GameOverlay = 'NONE' | 'PAUSED' | 'COMPLETE' | 'GAME_OVER';

export interface CellCoord {
  r: number;
  c: number;
}

export interface ArrowTile {
  id: number;
  r: number;
  c: number;
  dir: Direction;
  removed: boolean;
}

export interface LevelDef {
  id: number;
  size: number;
  tier: DifficultyTier;
  tierLabel: string;
  arrowCount: number;
  parMoves: number;
  parTimeSec: number;
  rewardCoins: number;
  arrows: Array<{ r: number; c: number; dir: Direction }>;
  worldId?: number;
  minMoves?: number;
  dependencyDepth?: number;
  criticalChain?: number;
  initialOpenCount?: number;
  archetype?: string;
}

export interface LevelProgress {
  stars: number; // 0..3
  bestScore: number;
  bestTimeSec: number;
  completed: boolean;
  bestMoves?: number;
  perfectClear?: boolean;
  noHintClear?: boolean;
}

export interface GameSettings {
  sfxEnabled: boolean;
  musicEnabled: boolean;
  hapticsEnabled: boolean;
  zenMode: boolean; // Unlimited hearts
  showBlockGuide: boolean; // Highlight blocker arrow ray on blocked tap
}

export interface PlayerStats {
  maxCombo: number;
  totalArrowsCleared: number;
  perfectLevels: number;
  fastClears: number;
}

export interface CoinTransaction {
  id: string;
  ts: number;
  type: 'earn' | 'spend';
  amount: number;
  source: string;
  label: string;
}

export interface DailyChallengeDef {
  id: string;
  type: 'clear_levels' | 'no_hints' | 'low_mistakes';
  title: string;
  description: string;
  target: number;
  rewardCoins: number;
}

export interface DailyChallengeState {
  dateKey: string; // YYYY-MM-DD
  progress: Record<string, number>;
  claimedIds: string[];
  allCompletedAwarded?: boolean;
}

export interface SaveData {
  schemaVersion?: number; // 2
  unlockedLevel: number; // 1..150
  coins: number;
  totalCoinsEarned?: number;
  progress: Record<number, LevelProgress>;
  unlockedThemes: string[];
  activeThemeId: string;
  unlockedSkins?: string[];
  activeSkinId?: string;
  settings: GameSettings;
  tutorialSeen: boolean;
  lastDailyClaimDate: string | null; // YYYY-MM-DD
  lastDailyClaimTimestamp?: number;
  dailyStreak: number; // 0..7
  freeHints: number;
  achievements?: string[];
  stats?: PlayerStats;
  transactions?: CoinTransaction[];
  claimedRewardKeys?: string[];
  dailyChallengeState?: DailyChallengeState;
  dailyChallengesTotalCompleted?: number;
  dailyChallengesCompletedDays?: number;
  lastDailyChallengeAllCompleteDate?: string | null;
  modeData?: GameModesSaveData;
}

export interface ThemePalette {
  id: string;
  name: string;
  description: string;
  cost: number;
  isDark: boolean;
  unlockAchievementId?: string;
  unlockLabel?: string;
  canvasBg: string;
  surfaceBg: string;
  surfaceBorder: string;
  boardBg: string;
  boardBorder: string;
  cellBg: string;
  cellBorder: string;
  textPrimary: string;
  textSecondary: string;
  accent: string;
  accentText: string;
  accentSoft: string;
  danger: string;
  success: string;
  gold: string;
  arrows: Record<Direction, { fill: string; shade: string; icon: string }>;
}

export type ArrowSkinId = 'classic' | 'neon' | 'crystal' | 'fire' | 'electric' | 'golden';

export interface ArrowSkinDef {
  id: ArrowSkinId;
  name: string;
  description: string;
  cost: number;
  unlockAchievementId?: string;
  unlockLabel?: string;
  glowColor?: string;
}

export interface UndoSnapshot {
  removedIds: number[];
  moves: number;
  mistakes: number;
}

export interface CompletionResult {
  levelId: number;
  stars: number;
  score: number;
  isNewBest: boolean;
  timeSec: number;
  moves: number;
  mistakes: number;
  coinsEarned: number;
  firstClearBonus: number;
  threeStarBonus?: number;
  newAchievements?: string[];
  perfectClear?: boolean;
  noHintClear?: boolean;
}
