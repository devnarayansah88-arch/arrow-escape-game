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

export interface SaveData {
  unlockedLevel: number; // 1..100
  coins: number;
  progress: Record<number, LevelProgress>;
  unlockedThemes: string[];
  activeThemeId: string;
  settings: GameSettings;
  tutorialSeen: boolean;
  lastDailyClaimDate: string | null; // YYYY-MM-DD
  dailyStreak: number; // 0..7
  freeHints: number;
  achievements?: string[];
  stats?: PlayerStats;
}

export interface ThemePalette {
  id: string;
  name: string;
  description: string;
  cost: number;
  isDark: boolean;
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
  newAchievements?: string[];
  perfectClear?: boolean;
  noHintClear?: boolean;
}
