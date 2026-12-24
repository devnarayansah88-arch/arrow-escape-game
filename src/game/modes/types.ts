import { DifficultyTier } from '../types';

export type GameModeId =
  | 'time_attack'
  | 'limited_moves'
  | 'boss_challenge'
  | 'survival';

export type GameModeSessionStatus =
  | 'idle'
  | 'ready'
  | 'playing'
  | 'paused'
  | 'stage_transition'
  | 'won'
  | 'lost';

export type GameModeFailureReason =
  | 'out_of_moves'
  | 'time_up'
  | 'out_of_lives'
  | 'aborted';

export interface GameModeCatalogEntry {
  id: GameModeId;
  title: string;
  subtitle: string;
  available: boolean;
  statusLabel: 'Available' | 'Coming Soon';
}

export const GAME_MODE_CATALOG: ReadonlyArray<GameModeCatalogEntry> = Object.freeze([
  {
    id: 'limited_moves',
    title: 'Limited Moves',
    subtitle: 'Clear verified puzzles within a strict tap budget.',
    available: true,
    statusLabel: 'Available',
  },
  {
    id: 'time_attack',
    title: 'Time Attack',
    subtitle: 'Race a countdown across escalating classic grids.',
    available: true,
    statusLabel: 'Available',
  },
  {
    id: 'survival',
    title: 'Survival Mode',
    subtitle: 'Endless verified boards with three lives and streaks.',
    available: true,
    statusLabel: 'Available',
  },
  {
    id: 'boss_challenge',
    title: 'Boss Challenge',
    subtitle: 'Multi-stage gauntlets with escalating puzzle rules.',
    available: true,
    statusLabel: 'Available',
  },
]);

export interface LimitedMovesStageRecord {
  completed: boolean;
  bestMovesRemaining: number;
  bestStars: number; // 0..3
  attempts: number;
}

export interface ModeDailyCoinState {
  dateKey: string; // YYYY-MM-DD
  earned: number;
  lastSeenEpochMs: number;
}

export type TimeAttackTier = 'easy' | 'normal' | 'hard';

export interface TimeAttackTierRecord {
  bestScore: number;
  bestLevelsCleared: number;
  bestArrowsCleared: number;
  runs: number;
  lastPlayedAtMs: number;
}

export interface TimeAttackRunSummary {
  tier: TimeAttackTier;
  score: number;
  levelsCleared: number;
  arrowsCleared: number;
  remainingTimeMs: number;
  outcome: 'won' | 'lost';
  playedAtMs: number;
}

export interface TimeAttackSaveData {
  tiers: Record<TimeAttackTier, TimeAttackTierRecord>;
  highestScore: number;
  lastTier: TimeAttackTier | null;
  lastRunSummary: TimeAttackRunSummary | null;
}

export interface SurvivalRunSummary {
  score: number;
  levelsCleared: number;
  bestStreak: number;
  arrowsCleared: number;
  durationMs: number;
  livesRemaining: number;
  recoveryEventsUsed: number;
  outcome: 'won' | 'lost';
  playedAtMs: number;
}

export interface SurvivalSaveData {
  bestScore: number;
  bestLevelsCleared: number;
  bestStreak: number;
  bestDurationMs: number;
  totalRuns: number;
  lastRunSummary: SurvivalRunSummary | null;
  lastPlayedAtMs: number;
}

export type BossId = 'guardian' | 'trickster' | 'overlord';

export type BossEncounterStatus =
  | 'idle'
  | 'ready'
  | 'playing'
  | 'paused'
  | 'stage_transition'
  | 'boss_defeated'
  | 'lost';

export type BossModifierId = 'edge_first' | 'row_parity' | 'cardinal_cycle';

export interface BossRecord {
  defeated: boolean;
  defeats: number;
  bestScore: number;
  bestStagesCleared: number;
  attempts: number;
  highestStageReached: number; // 0..3
  lastPlayedAtMs: number;
}

export interface BossRunSummary {
  bossId: BossId;
  outcome: 'boss_defeated' | 'lost';
  score: number;
  stagesCleared: number;
  remainingMoves: number;
  remainingLives: number;
  arrowsCleared: number;
  durationMs: number;
  playedAtMs: number;
}

export interface BossChallengeSaveData {
  bosses: Record<BossId, BossRecord>;
  totalDefeated: number; // 0..3 unique bosses defeated
  lastBossId: BossId | null;
  lastRunSummary: BossRunSummary | null;
}

export interface GameModesSaveData {
  limitedMoves: {
    stages: Record<number, LimitedMovesStageRecord>;
    totalClears: number;
  };
  timeAttack?: TimeAttackSaveData;
  survival?: SurvivalSaveData;
  bossChallenge?: BossChallengeSaveData;
  milestonesClaimed: Record<string, boolean>;
  dailyCoins: ModeDailyCoinState;
}

export interface ModeBlockedEffect {
  tileId: number;
  blockerId: number;
  fromR: number;
  fromC: number;
  toR: number;
  toC: number;
}

export interface GameModeSnapshot<TExtra = Record<string, never>> {
  readonly modeId: GameModeId;
  readonly status: GameModeSessionStatus;
  readonly levelId: number;
  readonly stageIndex: number; // 0-based within mode stage list
  readonly totalStages: number;
  readonly boardSize: number;
  readonly tier: DifficultyTier;
  readonly tierLabel: string;
  readonly movesUsed: number;
  readonly movesRemaining: number;
  readonly totalArrows: number;
  readonly remainingArrows: number;
  readonly mistakes: number;
  readonly combo: number;
  readonly maxCombo: number;
  readonly hintsUsed: number;
  readonly hintTileId: number | null;
  readonly score: number;
  readonly stars: number;
  readonly failureReason: GameModeFailureReason | null;
  readonly startedAtMs: number | null;
  readonly elapsedMs: number;
  readonly extra: Readonly<TExtra>;
}

export type ModeActionRejectionReason =
  | 'invalid_state'
  | 'invalid_action'
  | 'invalid_tile'
  | 'duplicate_tap'
  | 'in_flight'
  | 'no_hint_available'
  | 'terminal_state';

export interface GameModeActionResult<TSnapshot> {
  accepted: boolean;
  reason?: ModeActionRejectionReason;
  snapshot: TSnapshot;
}

export interface GameModeLifecycleController<TConfig, TSnapshot, TAction> {
  init(config: TConfig): TSnapshot;
  start(nowMs?: number): GameModeActionResult<TSnapshot>;
  pause(nowMs?: number): GameModeActionResult<TSnapshot>;
  resume(nowMs?: number): GameModeActionResult<TSnapshot>;
  restart(nowMs?: number): GameModeActionResult<TSnapshot>;
  tick(nowMs: number): TSnapshot;
  handleAction(action: TAction): GameModeActionResult<TSnapshot>;
  getSnapshot(): TSnapshot;
}
