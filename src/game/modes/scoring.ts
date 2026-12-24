import { DifficultyTier } from '../types';

/**
 * Deterministic difficulty-to-slack mapping for Limited Moves.
 * Every verified board requires `arrowCount` valid exits; slack defines how many
 * extra taps (mistakes/blocked taps) are permitted before Out of Moves.
 */
export const LIMITED_MOVES_SLACK_BY_TIER: Readonly<Record<DifficultyTier, number>> = Object.freeze({
  easy: 5,
  medium: 3,
  hard: 2,
  expert: 1,
  very_hard: 1,
});

export function getDifficultySlack(tier: DifficultyTier): number {
  const slack = LIMITED_MOVES_SLACK_BY_TIER[tier];
  if (typeof slack !== 'number' || !Number.isFinite(slack) || slack < 1) {
    return 1;
  }
  return Math.floor(slack);
}

/**
 * Guarantees moveBudget >= arrowCount + 1 so no verified classic puzzle
 * can ever be mathematically impossible to solve.
 */
export function calculateLimitedMovesBudget(arrowCount: number, tier: DifficultyTier): number {
  const safeArrows = Math.max(0, Math.floor(Number(arrowCount) || 0));
  return safeArrows + getDifficultySlack(tier);
}

export function calculateLimitedMovesStars(
  mistakes: number,
  slack: number,
  hintsUsed: number
): number {
  const safeMistakes = Math.max(0, Math.floor(mistakes));
  const safeSlack = Math.max(1, Math.floor(slack));
  const safeHints = Math.max(0, Math.floor(hintsUsed));

  if (safeMistakes === 0 && safeHints === 0) return 3;
  if (safeMistakes <= Math.max(1, Math.floor(safeSlack / 2))) {
    return 2;
  }
  return 1;
}

export function calculateLimitedMovesScore(opts: {
  arrowCount: number;
  movesRemaining: number;
  maxCombo: number;
  hintsUsed: number;
}): number {
  const arrows = Math.max(0, Math.floor(opts.arrowCount));
  const left = Math.max(0, Math.floor(opts.movesRemaining));
  const combo = Math.max(0, Math.floor(opts.maxCombo));
  const hints = Math.max(0, Math.floor(opts.hintsUsed));
  const raw = arrows * 20 + left * 35 + combo * 15 - hints * 20;
  return Math.max(arrows * 10, raw);
}

/* -------------------- Time Attack Scoring -------------------- */

export const TIME_ATTACK_DURATION_MS: Readonly<Record<'easy' | 'normal' | 'hard', number>> =
  Object.freeze({
    easy: 180_000,
    normal: 120_000,
    hard: 90_000,
  });

export const TIME_ATTACK_BASE_SCORE_BY_TIER: Readonly<Record<DifficultyTier, number>> =
  Object.freeze({
    easy: 100,
    medium: 160,
    hard: 240,
    expert: 320,
    very_hard: 360,
  });

export const TIME_ATTACK_ARROW_SCORE = 5;
export const TIME_ATTACK_MAX_SCORE_TIME_BONUS = 200;
export const TIME_ATTACK_TIME_BONUS_PER_CLEAR_MS: Readonly<
  Record<'easy' | 'normal' | 'hard', number>
> = Object.freeze({
  easy: 8_000,
  normal: 6_000,
  hard: 5_000,
});
export const TIME_ATTACK_MAX_TIME_BONUS_PER_CLEAR_MS = 10_000;
export const TIME_ATTACK_MAX_OVERFLOW_MS = 30_000;

export interface TimeAttackClearScoreBreakdown {
  baseScore: number;
  arrowScore: number;
  timeScoreBonus: number;
  total: number;
}

/**
 * Deterministic score granted when a queued Time Attack level is fully cleared:
 *   baseScore      = difficulty tier base (100..360)
 *   arrowScore     = arrowCount * 5
 *   timeScoreBonus = clamp(round((1 - levelElapsedMs / parTimeMs) * 200), 0, 200)
 */
export function calculateTimeAttackClearScore(opts: {
  tier: DifficultyTier;
  arrowCount: number;
  levelElapsedMs: number;
  parTimeSec: number;
}): TimeAttackClearScoreBreakdown {
  const baseScore = TIME_ATTACK_BASE_SCORE_BY_TIER[opts.tier] ?? TIME_ATTACK_BASE_SCORE_BY_TIER.easy;
  const safeArrows = Math.max(0, Math.floor(Number(opts.arrowCount) || 0));
  const arrowScore = safeArrows * TIME_ATTACK_ARROW_SCORE;
  const parTimeMs = Math.max(1_000, (Number(opts.parTimeSec) || 60) * 1_000);
  const safeElapsed = Math.max(0, Number(opts.levelElapsedMs) || 0);
  const speedRatio = Math.max(0, Math.min(1, 1 - safeElapsed / parTimeMs));
  const timeScoreBonus = Math.min(
    TIME_ATTACK_MAX_SCORE_TIME_BONUS,
    Math.max(0, Math.round(speedRatio * TIME_ATTACK_MAX_SCORE_TIME_BONUS))
  );
  return {
    baseScore,
    arrowScore,
    timeScoreBonus,
    total: baseScore + arrowScore + timeScoreBonus,
  };
}

/**
 * Capped countdown bonus granted on each cleared level.
 * Never exceeds baseDurationMs + TIME_ATTACK_MAX_OVERFLOW_MS (30s) to prevent infinite runs.
 */
export function calculateTimeAttackTimeBonusMs(
  tier: 'easy' | 'normal' | 'hard',
  currentRemainingMs: number,
  baseDurationMs: number
): { bonusMs: number; nextRemainingMs: number } {
  const safeCurrent = Math.max(0, Math.floor(Number(currentRemainingMs) || 0));
  const safeBase = Math.max(0, Math.floor(Number(baseDurationMs) || TIME_ATTACK_DURATION_MS[tier]));
  const rawBonus = Math.min(
    TIME_ATTACK_MAX_TIME_BONUS_PER_CLEAR_MS,
    TIME_ATTACK_TIME_BONUS_PER_CLEAR_MS[tier]
  );
  const ceiling = safeBase + TIME_ATTACK_MAX_OVERFLOW_MS;
  const nextRemainingMs = Math.min(ceiling, safeCurrent + rawBonus);
  return {
    bonusMs: Math.max(0, nextRemainingMs - safeCurrent),
    nextRemainingMs,
  };
}

/* -------------------- Survival Mode Scoring -------------------- */

export const SURVIVAL_STARTING_LIVES = 3;
export const SURVIVAL_MAX_LIVES = 3;
export const SURVIVAL_RECOVERY_STREAK_INTERVAL = 5;
export const SURVIVAL_MAX_RECOVERY_EVENTS_PER_RUN = 2;

export const SURVIVAL_BASE_SCORE_BY_TIER: Readonly<Record<DifficultyTier, number>> =
  Object.freeze({
    easy: 120,
    medium: 180,
    hard: 260,
    expert: 360,
    very_hard: 420,
  });

export const SURVIVAL_ARROW_SCORE = 5;
export const SURVIVAL_COMBO_STEP = 0.25;
export const SURVIVAL_MAX_COMBO_MULTIPLIER = 3.0;

/**
 * Bounded combo multiplier for Survival Mode:
 * - streak <= 1 -> 1.0x
 * - +0.25x per consecutive completed level after the first
 * - Capped strictly at 3.0x (reached at streak >= 9)
 */
export function getSurvivalComboMultiplier(streak: number): number {
  const safeStreak = Math.max(0, Math.floor(Number(streak) || 0));
  if (safeStreak <= 1) return 1.0;
  return Math.min(
    SURVIVAL_MAX_COMBO_MULTIPLIER,
    1.0 + (safeStreak - 1) * SURVIVAL_COMBO_STEP
  );
}

export interface SurvivalClearScoreBreakdown {
  baseScore: number;
  arrowScore: number;
  multiplier: number;
  total: number;
}

/**
 * Deterministic Survival clear score:
 *   total = round((baseScoreByTier + arrowCount * 5) * clampMultiplier(streak))
 */
export function calculateSurvivalClearScore(opts: {
  tier: DifficultyTier;
  arrowCount: number;
  streak: number;
}): SurvivalClearScoreBreakdown {
  const baseScore = SURVIVAL_BASE_SCORE_BY_TIER[opts.tier] ?? SURVIVAL_BASE_SCORE_BY_TIER.easy;
  const safeArrows = Math.max(0, Math.floor(Number(opts.arrowCount) || 0));
  const arrowScore = safeArrows * SURVIVAL_ARROW_SCORE;
  const multiplier = getSurvivalComboMultiplier(opts.streak);
  const total = Math.max(baseScore, Math.round((baseScore + arrowScore) * multiplier));
  return { baseScore, arrowScore, multiplier, total };
}

/* -------------------- Boss Challenge Scoring -------------------- */

export const BOSS_OVERLORD_STARTING_LIVES = 3;
export const BOSS_ARROW_SCORE = 8;
export const BOSS_REMAINING_MOVE_SCORE = 40;
export const BOSS_REMAINING_LIFE_SCORE = 250;

export const BOSS_STAGE_BASE_SCORE: Readonly<Record<'guardian' | 'trickster' | 'overlord', number>> =
  Object.freeze({
    guardian: 250,
    trickster: 320,
    overlord: 420,
  });

export const BOSS_DEFEAT_BONUS_SCORE: Readonly<Record<'guardian' | 'trickster' | 'overlord', number>> =
  Object.freeze({
    guardian: 500,
    trickster: 700,
    overlord: 1000,
  });

export interface BossStageScoreBreakdown {
  baseScore: number;
  arrowScore: number;
  resourceBonus: number;
  total: number;
}

/**
 * Deterministic Boss Challenge stage-clear score:
 *   baseScore     = boss base (250 Guardian / 320 Trickster / 420 Overlord)
 *   arrowScore    = arrowCount * 8
 *   resourceBonus = movesRemaining * 40 (for move-budget stages)
 *                 | livesRemaining * 250 (for life-pool stages)
 *
 * Never granted for incomplete stages, invalid taps, or duplicate completion events.
 */
export function calculateBossStageScore(opts: {
  bossId: 'guardian' | 'trickster' | 'overlord';
  arrowCount: number;
  resourceKind: 'moves' | 'lives';
  resourceRemaining: number;
}): BossStageScoreBreakdown {
  const baseScore = BOSS_STAGE_BASE_SCORE[opts.bossId];
  const safeArrows = Math.max(0, Math.floor(Number(opts.arrowCount) || 0));
  const safeRemaining = Math.max(0, Math.floor(Number(opts.resourceRemaining) || 0));
  const arrowScore = safeArrows * BOSS_ARROW_SCORE;
  const resourceBonus =
    opts.resourceKind === 'moves'
      ? safeRemaining * BOSS_REMAINING_MOVE_SCORE
      : safeRemaining * BOSS_REMAINING_LIFE_SCORE;
  return {
    baseScore,
    arrowScore,
    resourceBonus,
    total: baseScore + arrowScore + resourceBonus,
  };
}

export function calculateBossDefeatBonus(
  bossId: 'guardian' | 'trickster' | 'overlord'
): number {
  return BOSS_DEFEAT_BONUS_SCORE[bossId];
}
