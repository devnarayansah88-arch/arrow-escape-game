import { SaveData } from '../types';
import { IMPLEMENTED_LEVELS } from '../worlds';
import {
  BossChallengeSaveData,
  BossId,
  BossRecord,
  BossRunSummary,
  GameModesSaveData,
  LimitedMovesStageRecord,
  ModeDailyCoinState,
  SurvivalRunSummary,
  SurvivalSaveData,
  TimeAttackRunSummary,
  TimeAttackSaveData,
  TimeAttackTier,
  TimeAttackTierRecord,
} from './types';

function formatDateKey(nowMs: number): string {
  const d = new Date(nowMs);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function toSafeNonNegInt(value: unknown, fallback = 0): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return fallback;
  return Math.floor(num);
}

function isProductionLevelId(id: number): boolean {
  return Number.isInteger(id) && id >= 1 && id <= IMPLEMENTED_LEVELS;
}

export function createDefaultModeData(nowMs = Date.now()): GameModesSaveData {
  return {
    limitedMoves: {
      stages: {},
      totalClears: 0,
    },
    milestonesClaimed: {},
    dailyCoins: {
      dateKey: formatDateKey(nowMs),
      earned: 0,
      lastSeenEpochMs: Math.max(0, Math.floor(nowMs)),
    },
  };
}

function sanitizeDailyCoins(raw: unknown, nowMs = Date.now()): ModeDailyCoinState {
  const fallback = createDefaultModeData(nowMs).dailyCoins;
  if (!raw || typeof raw !== 'object') return fallback;
  const obj = raw as Partial<ModeDailyCoinState>;
  const dateKey =
    typeof obj.dateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.dateKey)
      ? obj.dateKey
      : fallback.dateKey;
  return {
    dateKey,
    earned: toSafeNonNegInt(obj.earned, 0),
    lastSeenEpochMs: toSafeNonNegInt(obj.lastSeenEpochMs, 0),
  };
}

function sanitizeLimitedMovesRecord(raw: unknown): LimitedMovesStageRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<LimitedMovesStageRecord>;
  return {
    completed: Boolean(obj.completed),
    bestMovesRemaining: toSafeNonNegInt(obj.bestMovesRemaining, 0),
    bestStars: Math.min(3, toSafeNonNegInt(obj.bestStars, 0)),
    attempts: toSafeNonNegInt(obj.attempts, 0),
  };
}

/**
 * Sanitizes optional save.modeData defensively:
 * - Drops any non-integer or prototype level IDs outside 1..IMPLEMENTED_LEVELS (150).
 * - Clamps all numeric values to finite non-negative integers.
 * - Preserves backward compatibility with v2 saves missing modeData.
 */
export function sanitizeModeData(
  raw: unknown,
  nowMs = Date.now()
): GameModesSaveData | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return createDefaultModeData(nowMs);
  }

  const parsed = raw as Partial<GameModesSaveData>;
  const rawLm = parsed.limitedMoves;
  const safeStages: Record<number, LimitedMovesStageRecord> = {};

  if (rawLm && typeof rawLm === 'object' && rawLm.stages && typeof rawLm.stages === 'object') {
    for (const [key, val] of Object.entries(rawLm.stages)) {
      if (!/^\d+$/.test(key)) continue;
      const id = Number(key);
      if (!isProductionLevelId(id)) continue;
      const record = sanitizeLimitedMovesRecord(val);
      if (record) safeStages[id] = record;
    }
  }

  const safeMilestones: Record<string, boolean> = {};
  if (parsed.milestonesClaimed && typeof parsed.milestonesClaimed === 'object') {
    for (const [key, val] of Object.entries(parsed.milestonesClaimed)) {
      if (typeof key === 'string' && val === true) {
        // Reject milestone keys referencing prototype level IDs > IMPLEMENTED_LEVELS
        const lvlMatch = /^lm_(?:first|perfect):(\d+)$/.exec(key);
        if (lvlMatch && !isProductionLevelId(Number(lvlMatch[1]))) {
          continue;
        }
        safeMilestones[key] = true;
      }
    }
  }

  const completedCount = Object.values(safeStages).filter((s) => s.completed).length;
  const rawTotalClears =
    rawLm && typeof rawLm === 'object' ? toSafeNonNegInt(rawLm.totalClears, 0) : 0;

  const safeTimeAttack = sanitizeTimeAttackData(parsed.timeAttack);
  const safeSurvival = sanitizeSurvivalData(parsed.survival);
  const safeBossChallenge = sanitizeBossChallengeData(parsed.bossChallenge);

  return {
    limitedMoves: {
      stages: safeStages,
      totalClears: Math.max(completedCount, rawTotalClears),
    },
    ...(safeTimeAttack !== undefined ? { timeAttack: safeTimeAttack } : {}),
    ...(safeSurvival !== undefined ? { survival: safeSurvival } : {}),
    ...(safeBossChallenge !== undefined ? { bossChallenge: safeBossChallenge } : {}),
    milestonesClaimed: safeMilestones,
    dailyCoins: sanitizeDailyCoins(parsed.dailyCoins, nowMs),
  };
}

const VALID_TIME_ATTACK_TIERS: ReadonlyArray<TimeAttackTier> = ['easy', 'normal', 'hard'];

function isTimeAttackTier(value: unknown): value is TimeAttackTier {
  return value === 'easy' || value === 'normal' || value === 'hard';
}

function createEmptyTimeAttackTierRecord(): TimeAttackTierRecord {
  return {
    bestScore: 0,
    bestLevelsCleared: 0,
    bestArrowsCleared: 0,
    runs: 0,
    lastPlayedAtMs: 0,
  };
}

export function createDefaultTimeAttackData(): TimeAttackSaveData {
  return {
    tiers: {
      easy: createEmptyTimeAttackTierRecord(),
      normal: createEmptyTimeAttackTierRecord(),
      hard: createEmptyTimeAttackTierRecord(),
    },
    highestScore: 0,
    lastTier: null,
    lastRunSummary: null,
  };
}

function sanitizeTimeAttackTierRecord(raw: unknown): TimeAttackTierRecord {
  if (!raw || typeof raw !== 'object') return createEmptyTimeAttackTierRecord();
  const obj = raw as Partial<TimeAttackTierRecord>;
  return {
    bestScore: toSafeNonNegInt(obj.bestScore, 0),
    bestLevelsCleared: toSafeNonNegInt(obj.bestLevelsCleared, 0),
    bestArrowsCleared: toSafeNonNegInt(obj.bestArrowsCleared, 0),
    runs: toSafeNonNegInt(obj.runs, 0),
    lastPlayedAtMs: toSafeNonNegInt(obj.lastPlayedAtMs, 0),
  };
}

function sanitizeTimeAttackRunSummary(raw: unknown): TimeAttackRunSummary | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<TimeAttackRunSummary>;
  if (!isTimeAttackTier(obj.tier)) return null;
  const outcome = obj.outcome === 'won' || obj.outcome === 'lost' ? obj.outcome : 'lost';
  return {
    tier: obj.tier,
    score: toSafeNonNegInt(obj.score, 0),
    levelsCleared: toSafeNonNegInt(obj.levelsCleared, 0),
    arrowsCleared: toSafeNonNegInt(obj.arrowsCleared, 0),
    remainingTimeMs: toSafeNonNegInt(obj.remainingTimeMs, 0),
    outcome,
    playedAtMs: toSafeNonNegInt(obj.playedAtMs, 0),
  };
}

export function sanitizeTimeAttackData(raw: unknown): TimeAttackSaveData | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== 'object' || Array.isArray(raw)) return createDefaultTimeAttackData();
  const obj = raw as Partial<TimeAttackSaveData>;
  const defaults = createDefaultTimeAttackData();
  const rawTiers =
    obj.tiers && typeof obj.tiers === 'object' ? (obj.tiers as Partial<Record<TimeAttackTier, unknown>>) : {};

  for (const tier of VALID_TIME_ATTACK_TIERS) {
    defaults.tiers[tier] = sanitizeTimeAttackTierRecord(rawTiers[tier]);
  }

  const maxTierBest = Math.max(
    defaults.tiers.easy.bestScore,
    defaults.tiers.normal.bestScore,
    defaults.tiers.hard.bestScore
  );

  return {
    tiers: defaults.tiers,
    highestScore: Math.max(maxTierBest, toSafeNonNegInt(obj.highestScore, 0)),
    lastTier: isTimeAttackTier(obj.lastTier) ? obj.lastTier : null,
    lastRunSummary: sanitizeTimeAttackRunSummary(obj.lastRunSummary),
  };
}

export function ensureTimeAttackData(save: SaveData, nowMs = Date.now()): TimeAttackSaveData {
  const modeData = ensureModeData(save, nowMs);
  return sanitizeTimeAttackData(modeData.timeAttack) ?? createDefaultTimeAttackData();
}

/**
 * Pure immutable updater for Time Attack run records.
 * Never mutates save.progress, save.unlockedLevel, classic stats, achievements, daily challenges,
 * or Stage 6.1 Limited Moves records.
 */
export function recordTimeAttackRunResult(
  save: SaveData,
  run: Omit<TimeAttackRunSummary, 'playedAtMs'>,
  nowMs = Date.now()
): SaveData {
  const modeData = ensureModeData(save, nowMs);
  const prevTa = sanitizeTimeAttackData(modeData.timeAttack) ?? createDefaultTimeAttackData();
  const prevTier = prevTa.tiers[run.tier];

  const safeScore = toSafeNonNegInt(run.score, 0);
  const safeLevels = toSafeNonNegInt(run.levelsCleared, 0);
  const safeArrows = toSafeNonNegInt(run.arrowsCleared, 0);
  const safeRemaining = toSafeNonNegInt(run.remainingTimeMs, 0);
  const safeTs = toSafeNonNegInt(nowMs, 0);

  const nextTier: TimeAttackTierRecord = {
    bestScore: Math.max(prevTier.bestScore, safeScore),
    bestLevelsCleared: Math.max(prevTier.bestLevelsCleared, safeLevels),
    bestArrowsCleared: Math.max(prevTier.bestArrowsCleared, safeArrows),
    runs: prevTier.runs + 1,
    lastPlayedAtMs: safeTs,
  };

  const nextTiers = {
    ...prevTa.tiers,
    [run.tier]: nextTier,
  };

  const nextHighest = Math.max(
    prevTa.highestScore,
    nextTiers.easy.bestScore,
    nextTiers.normal.bestScore,
    nextTiers.hard.bestScore
  );

  return {
    ...save,
    modeData: {
      ...modeData,
      timeAttack: {
        tiers: nextTiers,
        highestScore: nextHighest,
        lastTier: run.tier,
        lastRunSummary: {
          tier: run.tier,
          score: safeScore,
          levelsCleared: safeLevels,
          arrowsCleared: safeArrows,
          remainingTimeMs: safeRemaining,
          outcome: run.outcome,
          playedAtMs: safeTs,
        },
      },
    },
  };
}

export function ensureModeData(save: SaveData, nowMs = Date.now()): GameModesSaveData {
  return sanitizeModeData(save.modeData, nowMs) ?? createDefaultModeData(nowMs);
}

/* -------------------- Survival Mode Persistence -------------------- */

export function createDefaultSurvivalData(): SurvivalSaveData {
  return {
    bestScore: 0,
    bestLevelsCleared: 0,
    bestStreak: 0,
    bestDurationMs: 0,
    totalRuns: 0,
    lastRunSummary: null,
    lastPlayedAtMs: 0,
  };
}

function sanitizeSurvivalRunSummary(raw: unknown): SurvivalRunSummary | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<SurvivalRunSummary>;
  const outcome = obj.outcome === 'won' || obj.outcome === 'lost' ? obj.outcome : 'lost';
  return {
    score: toSafeNonNegInt(obj.score, 0),
    levelsCleared: toSafeNonNegInt(obj.levelsCleared, 0),
    bestStreak: toSafeNonNegInt(obj.bestStreak, 0),
    arrowsCleared: toSafeNonNegInt(obj.arrowsCleared, 0),
    durationMs: toSafeNonNegInt(obj.durationMs, 0),
    livesRemaining: Math.min(3, toSafeNonNegInt(obj.livesRemaining, 0)),
    recoveryEventsUsed: Math.min(2, toSafeNonNegInt(obj.recoveryEventsUsed, 0)),
    outcome,
    playedAtMs: toSafeNonNegInt(obj.playedAtMs, 0),
  };
}

export function sanitizeSurvivalData(raw: unknown): SurvivalSaveData | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== 'object' || Array.isArray(raw)) return createDefaultSurvivalData();
  const obj = raw as Partial<SurvivalSaveData>;
  return {
    bestScore: toSafeNonNegInt(obj.bestScore, 0),
    bestLevelsCleared: toSafeNonNegInt(obj.bestLevelsCleared, 0),
    bestStreak: toSafeNonNegInt(obj.bestStreak, 0),
    bestDurationMs: toSafeNonNegInt(obj.bestDurationMs, 0),
    totalRuns: toSafeNonNegInt(obj.totalRuns, 0),
    lastRunSummary: sanitizeSurvivalRunSummary(obj.lastRunSummary),
    lastPlayedAtMs: toSafeNonNegInt(obj.lastPlayedAtMs, 0),
  };
}

export function ensureSurvivalData(save: SaveData, nowMs = Date.now()): SurvivalSaveData {
  const modeData = ensureModeData(save, nowMs);
  return sanitizeSurvivalData(modeData.survival) ?? createDefaultSurvivalData();
}

/**
 * Pure immutable updater for Survival Mode records.
 * Preserves Limited Moves, Time Attack, and all classic save fields untouched.
 */
export function recordSurvivalRunResult(
  save: SaveData,
  run: Omit<SurvivalRunSummary, 'playedAtMs'>,
  nowMs = Date.now()
): SaveData {
  const modeData = ensureModeData(save, nowMs);
  const prev = sanitizeSurvivalData(modeData.survival) ?? createDefaultSurvivalData();

  const safeScore = toSafeNonNegInt(run.score, 0);
  const safeLevels = toSafeNonNegInt(run.levelsCleared, 0);
  const safeStreak = toSafeNonNegInt(run.bestStreak, 0);
  const safeArrows = toSafeNonNegInt(run.arrowsCleared, 0);
  const safeDuration = toSafeNonNegInt(run.durationMs, 0);
  const safeLives = Math.min(3, toSafeNonNegInt(run.livesRemaining, 0));
  const safeRecoveries = Math.min(2, toSafeNonNegInt(run.recoveryEventsUsed, 0));
  const safeTs = toSafeNonNegInt(nowMs, 0);

  return {
    ...save,
    modeData: {
      ...modeData,
      survival: {
        bestScore: Math.max(prev.bestScore, safeScore),
        bestLevelsCleared: Math.max(prev.bestLevelsCleared, safeLevels),
        bestStreak: Math.max(prev.bestStreak, safeStreak),
        bestDurationMs: Math.max(prev.bestDurationMs, safeDuration),
        totalRuns: prev.totalRuns + 1,
        lastPlayedAtMs: safeTs,
        lastRunSummary: {
          score: safeScore,
          levelsCleared: safeLevels,
          bestStreak: safeStreak,
          arrowsCleared: safeArrows,
          durationMs: safeDuration,
          livesRemaining: safeLives,
          recoveryEventsUsed: safeRecoveries,
          outcome: run.outcome,
          playedAtMs: safeTs,
        },
      },
    },
  };
}

/* -------------------- Boss Challenge Persistence -------------------- */

const VALID_BOSS_IDS: ReadonlyArray<BossId> = ['guardian', 'trickster', 'overlord'];

function isBossId(value: unknown): value is BossId {
  return value === 'guardian' || value === 'trickster' || value === 'overlord';
}

function createEmptyBossRecord(): BossRecord {
  return {
    defeated: false,
    defeats: 0,
    bestScore: 0,
    bestStagesCleared: 0,
    attempts: 0,
    highestStageReached: 0,
    lastPlayedAtMs: 0,
  };
}

export function createDefaultBossChallengeData(): BossChallengeSaveData {
  return {
    bosses: {
      guardian: createEmptyBossRecord(),
      trickster: createEmptyBossRecord(),
      overlord: createEmptyBossRecord(),
    },
    totalDefeated: 0,
    lastBossId: null,
    lastRunSummary: null,
  };
}

function sanitizeBossRecord(raw: unknown): BossRecord {
  if (!raw || typeof raw !== 'object') return createEmptyBossRecord();
  const obj = raw as Partial<BossRecord>;
  const defeats = toSafeNonNegInt(obj.defeats, 0);
  const defeated = Boolean(obj.defeated) || defeats > 0;
  return {
    defeated,
    defeats,
    bestScore: toSafeNonNegInt(obj.bestScore, 0),
    bestStagesCleared: Math.min(3, toSafeNonNegInt(obj.bestStagesCleared, 0)),
    attempts: toSafeNonNegInt(obj.attempts, 0),
    highestStageReached: Math.min(3, toSafeNonNegInt(obj.highestStageReached, 0)),
    lastPlayedAtMs: toSafeNonNegInt(obj.lastPlayedAtMs, 0),
  };
}

function sanitizeBossRunSummary(raw: unknown): BossRunSummary | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<BossRunSummary>;
  if (!isBossId(obj.bossId)) return null;
  const outcome =
    obj.outcome === 'boss_defeated' || obj.outcome === 'lost' ? obj.outcome : 'lost';
  return {
    bossId: obj.bossId,
    outcome,
    score: toSafeNonNegInt(obj.score, 0),
    stagesCleared: Math.min(3, toSafeNonNegInt(obj.stagesCleared, 0)),
    remainingMoves: toSafeNonNegInt(obj.remainingMoves, 0),
    remainingLives: Math.min(3, toSafeNonNegInt(obj.remainingLives, 0)),
    arrowsCleared: toSafeNonNegInt(obj.arrowsCleared, 0),
    durationMs: toSafeNonNegInt(obj.durationMs, 0),
    playedAtMs: toSafeNonNegInt(obj.playedAtMs, 0),
  };
}

export function sanitizeBossChallengeData(raw: unknown): BossChallengeSaveData | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== 'object' || Array.isArray(raw)) return createDefaultBossChallengeData();
  const obj = raw as Partial<BossChallengeSaveData>;
  const defaults = createDefaultBossChallengeData();
  const rawBosses =
    obj.bosses && typeof obj.bosses === 'object'
      ? (obj.bosses as Partial<Record<BossId, unknown>>)
      : {};

  for (const id of VALID_BOSS_IDS) {
    defaults.bosses[id] = sanitizeBossRecord(rawBosses[id]);
  }

  const totalDefeated = VALID_BOSS_IDS.filter((id) => defaults.bosses[id].defeated).length;

  return {
    bosses: defaults.bosses,
    totalDefeated,
    lastBossId: isBossId(obj.lastBossId) ? obj.lastBossId : null,
    lastRunSummary: sanitizeBossRunSummary(obj.lastRunSummary),
  };
}

export function ensureBossChallengeData(
  save: SaveData,
  nowMs = Date.now()
): BossChallengeSaveData {
  const modeData = ensureModeData(save, nowMs);
  return sanitizeBossChallengeData(modeData.bossChallenge) ?? createDefaultBossChallengeData();
}

/**
 * Pure immutable updater for Boss Challenge encounter records.
 * Rejects invalid boss IDs and leaves Limited Moves, Time Attack, Survival, and classic saves untouched.
 */
export function recordBossEncounterResult(
  save: SaveData,
  run: Omit<BossRunSummary, 'playedAtMs'>,
  nowMs = Date.now()
): SaveData {
  if (!isBossId(run.bossId)) return save;
  const modeData = ensureModeData(save, nowMs);
  const prevBc =
    sanitizeBossChallengeData(modeData.bossChallenge) ?? createDefaultBossChallengeData();
  const prevBoss = prevBc.bosses[run.bossId];

  const safeScore = toSafeNonNegInt(run.score, 0);
  const safeStages = Math.min(3, toSafeNonNegInt(run.stagesCleared, 0));
  const safeMoves = toSafeNonNegInt(run.remainingMoves, 0);
  const safeLives = Math.min(3, toSafeNonNegInt(run.remainingLives, 0));
  const safeArrows = toSafeNonNegInt(run.arrowsCleared, 0);
  const safeDuration = toSafeNonNegInt(run.durationMs, 0);
  const safeTs = toSafeNonNegInt(nowMs, 0);
  const won = run.outcome === 'boss_defeated';

  const nextBoss: BossRecord = {
    defeated: prevBoss.defeated || won,
    defeats: prevBoss.defeats + (won ? 1 : 0),
    bestScore: won ? Math.max(prevBoss.bestScore, safeScore) : prevBoss.bestScore,
    bestStagesCleared: Math.max(prevBoss.bestStagesCleared, safeStages),
    attempts: prevBoss.attempts + 1,
    highestStageReached: Math.max(prevBoss.highestStageReached, Math.min(3, safeStages)),
    lastPlayedAtMs: safeTs,
  };

  const nextBosses = {
    ...prevBc.bosses,
    [run.bossId]: nextBoss,
  };

  const totalDefeated = VALID_BOSS_IDS.filter((id) => nextBosses[id].defeated).length;

  return {
    ...save,
    modeData: {
      ...modeData,
      bossChallenge: {
        bosses: nextBosses,
        totalDefeated,
        lastBossId: run.bossId,
        lastRunSummary: {
          bossId: run.bossId,
          outcome: won ? 'boss_defeated' : 'lost',
          score: safeScore,
          stagesCleared: safeStages,
          remainingMoves: safeMoves,
          remainingLives: safeLives,
          arrowsCleared: safeArrows,
          durationMs: safeDuration,
          playedAtMs: safeTs,
        },
      },
    },
  };
}

/**
 * Pure immutable updater for Limited Moves stage records.
 * Never mutates save.progress, save.unlockedLevel, or classic save.stats.
 */
export function recordLimitedMovesStageResult(
  save: SaveData,
  levelId: number,
  result: { won: boolean; movesRemaining: number; stars: number },
  nowMs = Date.now()
): SaveData {
  if (!isProductionLevelId(levelId)) {
    return save;
  }

  const modeData = ensureModeData(save, nowMs);
  const prev = modeData.limitedMoves.stages[levelId] ?? {
    completed: false,
    bestMovesRemaining: 0,
    bestStars: 0,
    attempts: 0,
  };

  const safeMovesLeft = toSafeNonNegInt(result.movesRemaining, 0);
  const safeStars = Math.min(3, toSafeNonNegInt(result.stars, 0));

  const nextRecord: LimitedMovesStageRecord = result.won
    ? {
        completed: true,
        bestMovesRemaining: prev.completed
          ? Math.max(prev.bestMovesRemaining, safeMovesLeft)
          : safeMovesLeft,
        bestStars: Math.max(prev.bestStars, safeStars),
        attempts: prev.attempts + 1,
      }
    : {
        ...prev,
        attempts: prev.attempts + 1,
      };

  return {
    ...save,
    modeData: {
      ...modeData,
      limitedMoves: {
        stages: {
          ...modeData.limitedMoves.stages,
          [levelId]: nextRecord,
        },
        totalClears: modeData.limitedMoves.totalClears + (result.won ? 1 : 0),
      },
    },
  };
}
