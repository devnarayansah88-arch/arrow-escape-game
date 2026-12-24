import {
  checkArrowPath,
  createTilesFromLevel,
  findBestHint,
  verifySolvable,
} from '../boardRules';
import { CLASSIC_TOTAL_LEVELS, getStaticLevelMeta } from '../levelMeta';
import { ArrowTile, DifficultyTier, LevelDef } from '../types';
import { IMPLEMENTED_LEVELS } from '../worlds';
import {
  calculateSurvivalClearScore,
  getSurvivalComboMultiplier,
  SURVIVAL_MAX_LIVES,
  SURVIVAL_MAX_RECOVERY_EVENTS_PER_RUN,
  SURVIVAL_RECOVERY_STREAK_INTERVAL,
  SURVIVAL_STARTING_LIVES,
} from './scoring';
import {
  GameModeActionResult,
  GameModeSessionStatus,
  ModeBlockedEffect,
} from './types';

export const SURVIVAL_DUPLICATE_TAP_MS = 120;

export interface SurvivalDiagnostic {
  readonly levelId: number;
  readonly queueIndex: number;
  readonly reason: string;
  readonly tsMs: number;
}

export interface SurvivalConfig {
  seed: number;
  /** Optional override queue for deterministic unit tests (strictly filtered to 1..150). */
  queueOverride?: ReadonlyArray<number>;
  duplicateTapGuardMs?: number;
}

export interface SurvivalSnapshot {
  readonly modeId: 'survival';
  readonly runId: string;
  readonly seed: number;
  readonly status: GameModeSessionStatus;
  readonly lives: number;
  readonly maxLives: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly recoveryStreakCounter: number;
  readonly recoveryEventsUsed: number;
  readonly maxRecoveryEvents: number;
  readonly lastRecoveryAwarded: boolean;
  readonly multiplier: number;
  readonly queueIndex: number;
  readonly queueLength: number;
  readonly currentLevelId: number | null;
  readonly boardSize: number;
  readonly levelTier: DifficultyTier;
  readonly levelTierLabel: string;
  readonly tiles: ReadonlyArray<Readonly<ArrowTile>>;
  readonly remainingArrows: number;
  readonly totalArrows: number;
  readonly blockedEffect: Readonly<ModeBlockedEffect> | null;
  readonly hintTileId: number | null;
  readonly lastOutcome: 'none' | 'cleared' | 'blocked' | 'hint' | 'level_won';
  readonly lastClearScore: number;
  readonly levelsCleared: number;
  readonly arrowsCleared: number;
  readonly mistakes: number;
  readonly hintsUsed: number;
  readonly score: number;
  readonly elapsedMs: number;
  readonly failureReason: 'out_of_lives' | null;
  readonly diagnostics: ReadonlyArray<Readonly<SurvivalDiagnostic>>;
}

export type SurvivalAction =
  | { type: 'tap'; tileId: number; nowMs?: number }
  | { type: 'hint'; nowMs?: number }
  | { type: 'noop' };

/** Local Mulberry32 PRNG so Survival lazy chunk stays independent of Time Attack. */
function createSeededRng(seed: number): () => number {
  let t = (Math.floor(seed) >>> 0) || 1;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function seededShuffle<T>(items: T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function getProductionPoolTier(id: number): DifficultyTier {
  if (id <= CLASSIC_TOTAL_LEVELS) {
    return getStaticLevelMeta(id).tier;
  }
  // World 3 production levels (101–150): never call getLevel() above 100
  return id <= 125 ? 'expert' : 'very_hard';
}

/**
 * Builds a deterministic, duplicate-free 150-level progressive queue exclusively from
 * verified production levels 1–150. Never includes World 4 prototype levels (151–200).
 *
 * Progression waves:
 * - Early run:    easy, then first half of medium
 * - Middle run:   remaining medium, then hard
 * - Advanced run: expert, then very_hard
 */
export function buildSurvivalQueue(seed: number): number[] {
  const rng = createSeededRng(seed);
  const buckets: Record<DifficultyTier, number[]> = {
    easy: [],
    medium: [],
    hard: [],
    expert: [],
    very_hard: [],
  };

  for (let id = 1; id <= IMPLEMENTED_LEVELS; id++) {
    buckets[getProductionPoolTier(id)].push(id);
  }

  const easy = seededShuffle(buckets.easy, rng);
  const medium = seededShuffle(buckets.medium, rng);
  const mediumMid = Math.ceil(medium.length / 2);
  const hard = seededShuffle(buckets.hard, rng);
  const expert = seededShuffle(buckets.expert, rng);
  const veryHard = seededShuffle(buckets.very_hard, rng);

  const ordered = [
    ...easy,
    ...medium.slice(0, mediumMid),
    ...medium.slice(mediumMid),
    ...hard,
    ...expert,
    ...veryHard,
  ];

  const seen = new Set<number>();
  const queue: number[] = [];
  for (const id of ordered) {
    if (id >= 1 && id <= IMPLEMENTED_LEVELS && !seen.has(id)) {
      seen.add(id);
      queue.push(id);
    }
  }
  return queue;
}

export function validateSurvivalLevelDef(level: LevelDef): boolean {
  if (!level || !Number.isInteger(level.id)) return false;
  if (level.id < 1 || level.id > IMPLEMENTED_LEVELS) return false;
  if (!Number.isInteger(level.size) || level.size < 2) return false;
  if (!Array.isArray(level.arrows) || level.arrows.length === 0) return false;
  return verifySolvable(level.size, level.arrows);
}

function freezeTiles(tiles: ArrowTile[]): ReadonlyArray<Readonly<ArrowTile>> {
  return Object.freeze(tiles.map((t) => Object.freeze({ ...t })));
}

function freezeBlocked(effect: ModeBlockedEffect | null): Readonly<ModeBlockedEffect> | null {
  return effect ? Object.freeze({ ...effect }) : null;
}

/**
 * Pure deterministic Survival Mode controller.
 * - Starts with 3 lives (max 3). NO countdown timer.
 * - Valid arrow exit consumes 0 lives; blocked tap consumes 1 life, resets streak & recovery counter.
 * - Invalid/non-arrow UI actions consume 0 lives and do not affect streak.
 * - Bounded recovery: +1 life after every 5 consecutive level clears when lives < 3,
 *   capped at 2 bonus lives per run and never exceeding 3 lives.
 * - Reaching the end of the 150-level queue enters Won cleanly (no silent restart).
 * - No Undo / life refund exploit.
 */
export class SurvivalController {
  private seed = 1;
  private runId = '';
  private runCounter = 0;
  private queue: number[] = [];
  private queueIndex = 0;
  private duplicateTapGuardMs = SURVIVAL_DUPLICATE_TAP_MS;

  private status: GameModeSessionStatus = 'idle';
  private lives = SURVIVAL_STARTING_LIVES;
  private streak = 0;
  private bestStreak = 0;
  private recoveryStreakCounter = 0;
  private recoveryEventsUsed = 0;
  private lastRecoveryAwarded = false;

  private currentLevel: LevelDef | null = null;
  private tiles: ArrowTile[] = [];
  private blockedEffect: ModeBlockedEffect | null = null;
  private hintTileId: number | null = null;
  private lastOutcome: SurvivalSnapshot['lastOutcome'] = 'none';
  private lastClearScore = 0;

  private levelsCleared = 0;
  private arrowsCleared = 0;
  private mistakes = 0;
  private hintsUsed = 0;
  private score = 0;
  private elapsedMs = 0;
  private lastTickMs: number | null = null;
  private failureReason: 'out_of_lives' | null = null;

  private completedQueueIndices = new Set<number>();
  private diagnostics: SurvivalDiagnostic[] = [];
  private inFlight = false;
  private lastTapTileId: number | null = null;
  private lastTapAtMs = -Infinity;

  init(config: SurvivalConfig): SurvivalSnapshot {
    this.seed = Math.floor(config.seed) >>> 0 || 1;
    this.duplicateTapGuardMs = Math.max(
      0,
      Math.floor(config.duplicateTapGuardMs ?? SURVIVAL_DUPLICATE_TAP_MS)
    );

    if (config.queueOverride) {
      const seen = new Set<number>();
      this.queue = [];
      for (const id of config.queueOverride) {
        if (Number.isInteger(id) && id >= 1 && id <= IMPLEMENTED_LEVELS && !seen.has(id)) {
          seen.add(id);
          this.queue.push(id);
        }
      }
    } else {
      this.queue = buildSurvivalQueue(this.seed);
    }

    this.resetRunState('ready');
    return this.getSnapshot();
  }

  private resetRunState(nextStatus: GameModeSessionStatus): void {
    this.runCounter += 1;
    this.runId = `sv-${this.seed.toString(36)}-${this.runCounter}`;
    this.queueIndex = 0;

    this.lives = SURVIVAL_STARTING_LIVES;
    this.streak = 0;
    this.bestStreak = 0;
    this.recoveryStreakCounter = 0;
    this.recoveryEventsUsed = 0;
    this.lastRecoveryAwarded = false;

    this.currentLevel = null;
    this.tiles = [];
    this.blockedEffect = null;
    this.hintTileId = null;
    this.lastOutcome = 'none';
    this.lastClearScore = 0;

    this.levelsCleared = 0;
    this.arrowsCleared = 0;
    this.mistakes = 0;
    this.hintsUsed = 0;
    this.score = 0;
    this.elapsedMs = 0;
    this.lastTickMs = null;
    this.failureReason = null;

    this.completedQueueIndices = new Set();
    this.diagnostics = [];
    this.inFlight = false;
    this.lastTapTileId = null;
    this.lastTapAtMs = -Infinity;
    this.status = nextStatus;
  }

  getCurrentQueueLevelId(): number | null {
    return this.queueIndex < this.queue.length ? this.queue[this.queueIndex] : null;
  }

  getQueue(): ReadonlyArray<number> {
    return Object.freeze([...this.queue]);
  }

  loadLevelIntoSlot(level: LevelDef): GameModeActionResult<SurvivalSnapshot> {
    if (this.status === 'won' || this.status === 'lost') {
      return { accepted: false, reason: 'terminal_state', snapshot: this.getSnapshot() };
    }
    if (!validateSurvivalLevelDef(level)) {
      return { accepted: false, reason: 'invalid_action', snapshot: this.getSnapshot() };
    }
    this.currentLevel = {
      ...level,
      arrows: level.arrows.map((a) => ({ ...a })),
    };
    this.tiles = createTilesFromLevel(this.currentLevel);
    this.blockedEffect = null;
    this.hintTileId = null;
    this.lastTapTileId = null;
    this.lastTapAtMs = -Infinity;
    this.lastOutcome = 'none';
    this.lastRecoveryAwarded = false;
    return { accepted: true, snapshot: this.getSnapshot() };
  }

  start(nowMs = Date.now()): GameModeActionResult<SurvivalSnapshot> {
    if (this.status !== 'ready' || !this.currentLevel) {
      return { accepted: false, reason: 'invalid_state', snapshot: this.getSnapshot() };
    }
    this.status = 'playing';
    this.lastTickMs = nowMs;
    return { accepted: true, snapshot: this.getSnapshot() };
  }

  pause(nowMs = Date.now()): GameModeActionResult<SurvivalSnapshot> {
    if (this.status !== 'playing') {
      return { accepted: false, reason: 'invalid_state', snapshot: this.getSnapshot() };
    }
    this.tick(nowMs);
    this.status = 'paused';
    this.lastTickMs = null;
    return { accepted: true, snapshot: this.getSnapshot() };
  }

  resume(nowMs = Date.now()): GameModeActionResult<SurvivalSnapshot> {
    if (this.status !== 'paused') {
      return { accepted: false, reason: 'invalid_state', snapshot: this.getSnapshot() };
    }
    this.status = 'playing';
    this.lastTickMs = nowMs;
    return { accepted: true, snapshot: this.getSnapshot() };
  }

  completeStageTransition(
    nextLevel: LevelDef,
    nowMs = Date.now()
  ): GameModeActionResult<SurvivalSnapshot> {
    if (this.status !== 'stage_transition') {
      return { accepted: false, reason: 'invalid_state', snapshot: this.getSnapshot() };
    }
    const loaded = this.loadLevelIntoSlot(nextLevel);
    if (!loaded.accepted) return loaded;
    this.status = 'playing';
    this.lastTickMs = nowMs;
    return { accepted: true, snapshot: this.getSnapshot() };
  }

  skipCurrentLevel(reason: string, nowMs = Date.now()): SurvivalSnapshot {
    if (this.status === 'won' || this.status === 'lost') return this.getSnapshot();
    const skippedId = this.getCurrentQueueLevelId() ?? -1;
    this.diagnostics.push({
      levelId: skippedId,
      queueIndex: this.queueIndex,
      reason: String(reason || 'load_failed').slice(0, 120),
      tsMs: Math.max(0, Math.floor(nowMs)),
    });
    this.queueIndex += 1;
    this.currentLevel = null;
    this.tiles = [];
    this.hintTileId = null;
    this.blockedEffect = null;

    if (this.queueIndex >= this.queue.length) {
      this.status = 'won';
      this.lastTickMs = null;
    } else if (this.status === 'playing') {
      this.status = 'stage_transition';
      this.lastTickMs = null;
    }
    return this.getSnapshot();
  }

  restart(): GameModeActionResult<SurvivalSnapshot> {
    if (this.queue.length === 0) {
      return { accepted: false, reason: 'invalid_state', snapshot: this.getSnapshot() };
    }
    this.resetRunState('ready');
    return { accepted: true, snapshot: this.getSnapshot() };
  }

  tick(nowMs: number): SurvivalSnapshot {
    if (this.status === 'playing' && this.lastTickMs !== null && Number.isFinite(nowMs)) {
      this.elapsedMs += Math.max(0, nowMs - this.lastTickMs);
      this.lastTickMs = nowMs;
    }
    return this.getSnapshot();
  }

  clearTransientFeedback(): void {
    this.blockedEffect = null;
  }

  handleAction(action: SurvivalAction): GameModeActionResult<SurvivalSnapshot> {
    if (this.status === 'won' || this.status === 'lost') {
      return { accepted: false, reason: 'terminal_state', snapshot: this.getSnapshot() };
    }
    if (this.status !== 'playing' || !this.currentLevel) {
      return { accepted: false, reason: 'invalid_state', snapshot: this.getSnapshot() };
    }
    if (this.inFlight) {
      return { accepted: false, reason: 'in_flight', snapshot: this.getSnapshot() };
    }
    if (!action || typeof action !== 'object' || action.type === 'noop') {
      return { accepted: false, reason: 'invalid_action', snapshot: this.getSnapshot() };
    }

    const nowMs =
      typeof action.nowMs === 'number' && Number.isFinite(action.nowMs)
        ? action.nowMs
        : Date.now();
    this.tick(nowMs);

    if (action.type === 'hint') {
      const hint = findBestHint(this.tiles, this.currentLevel.size);
      if (!hint) {
        return { accepted: false, reason: 'no_hint_available', snapshot: this.getSnapshot() };
      }
      this.hintTileId = hint.id;
      this.hintsUsed += 1;
      this.lastOutcome = 'hint';
      this.lastRecoveryAwarded = false;
      return { accepted: true, snapshot: this.getSnapshot() };
    }

    if (action.type !== 'tap' || !Number.isInteger(action.tileId)) {
      return { accepted: false, reason: 'invalid_action', snapshot: this.getSnapshot() };
    }

    const tile = this.tiles.find((t) => t.id === action.tileId && !t.removed);
    if (!tile) {
      return { accepted: false, reason: 'invalid_tile', snapshot: this.getSnapshot() };
    }

    if (
      this.lastTapTileId === tile.id &&
      nowMs - this.lastTapAtMs < this.duplicateTapGuardMs
    ) {
      return { accepted: false, reason: 'duplicate_tap', snapshot: this.getSnapshot() };
    }

    this.inFlight = true;
    try {
      this.lastTapTileId = tile.id;
      this.lastTapAtMs = nowMs;
      this.lastRecoveryAwarded = false;

      const path = checkArrowPath(tile, this.tiles, this.currentLevel.size);

      if (path.clear) {
        tile.removed = true;
        this.arrowsCleared += 1;
        this.blockedEffect = null;
        this.lastOutcome = 'cleared';
        if (this.hintTileId === tile.id) {
          this.hintTileId = null;
        }
      } else {
        // Blocked tap: atomically deduct 1 life, reset streak & recovery counter
        this.lives = Math.max(0, this.lives - 1);
        this.mistakes += 1;
        this.streak = 0;
        this.recoveryStreakCounter = 0;
        this.lastOutcome = 'blocked';
        const blocker = path.blocker;
        this.blockedEffect = blocker
          ? {
              tileId: tile.id,
              blockerId: blocker.id,
              fromR: tile.r,
              fromC: tile.c,
              toR: blocker.r,
              toC: blocker.c,
            }
          : null;

        if (this.lives === 0) {
          this.status = 'lost';
          this.failureReason = 'out_of_lives';
          this.hintTileId = null;
          this.lastTickMs = null;
          return { accepted: true, snapshot: this.getSnapshot() };
        }
      }

      const remainingArrows = this.tiles.reduce((acc, t) => acc + (t.removed ? 0 : 1), 0);
      if (remainingArrows === 0) {
        this.completeCurrentQueueLevel();
      }

      return { accepted: true, snapshot: this.getSnapshot() };
    } finally {
      this.inFlight = false;
    }
  }

  /**
   * Idempotent queue-entry completion handler:
   * - Increments streak & bestStreak.
   * - Applies bounded combo multiplier score exactly once.
   * - Processes bounded life recovery (+1 life every 5 consecutive clears, max 3 lives, max 2/run).
   */
  private completeCurrentQueueLevel(): void {
    if (!this.currentLevel) return;
    if (this.completedQueueIndices.has(this.queueIndex)) return;

    this.completedQueueIndices.add(this.queueIndex);
    this.streak += 1;
    this.bestStreak = Math.max(this.bestStreak, this.streak);
    this.levelsCleared += 1;

    const breakdown = calculateSurvivalClearScore({
      tier: this.currentLevel.tier,
      arrowCount: this.tiles.length,
      streak: this.streak,
    });
    this.score += breakdown.total;
    this.lastClearScore = breakdown.total;
    this.lastOutcome = 'level_won';
    this.hintTileId = null;
    this.blockedEffect = null;

    // Bounded recovery check
    this.recoveryStreakCounter += 1;
    this.lastRecoveryAwarded = false;
    if (this.recoveryStreakCounter >= SURVIVAL_RECOVERY_STREAK_INTERVAL) {
      this.recoveryStreakCounter = 0;
      if (
        this.lives < SURVIVAL_MAX_LIVES &&
        this.recoveryEventsUsed < SURVIVAL_MAX_RECOVERY_EVENTS_PER_RUN
      ) {
        this.lives += 1;
        this.recoveryEventsUsed += 1;
        this.lastRecoveryAwarded = true;
      }
    }

    this.queueIndex += 1;
    if (this.queueIndex >= this.queue.length) {
      this.status = 'won';
      this.lastTickMs = null;
    } else {
      this.status = 'stage_transition';
      this.lastTickMs = null;
    }
  }

  getSnapshot(): SurvivalSnapshot {
    const level = this.currentLevel;
    const remainingArrows = this.tiles.reduce((acc, t) => acc + (t.removed ? 0 : 1), 0);
    return Object.freeze({
      modeId: 'survival',
      runId: this.runId,
      seed: this.seed,
      status: this.status,
      lives: this.lives,
      maxLives: SURVIVAL_MAX_LIVES,
      streak: this.streak,
      bestStreak: this.bestStreak,
      recoveryStreakCounter: this.recoveryStreakCounter,
      recoveryEventsUsed: this.recoveryEventsUsed,
      maxRecoveryEvents: SURVIVAL_MAX_RECOVERY_EVENTS_PER_RUN,
      lastRecoveryAwarded: this.lastRecoveryAwarded,
      multiplier: getSurvivalComboMultiplier(this.streak),
      queueIndex: this.queueIndex,
      queueLength: this.queue.length,
      currentLevelId: level?.id ?? this.getCurrentQueueLevelId(),
      boardSize: level?.size ?? 0,
      levelTier: level?.tier ?? 'easy',
      levelTierLabel: level?.tierLabel ?? '',
      tiles: freezeTiles(this.tiles),
      remainingArrows,
      totalArrows: this.tiles.length,
      blockedEffect: freezeBlocked(this.blockedEffect),
      hintTileId: this.hintTileId,
      lastOutcome: this.lastOutcome,
      lastClearScore: this.lastClearScore,
      levelsCleared: this.levelsCleared,
      arrowsCleared: this.arrowsCleared,
      mistakes: this.mistakes,
      hintsUsed: this.hintsUsed,
      score: this.score,
      elapsedMs: this.elapsedMs,
      failureReason: this.failureReason,
      diagnostics: Object.freeze(this.diagnostics.map((d) => Object.freeze({ ...d }))),
    });
  }
}

export function createSurvivalController(): SurvivalController {
  return new SurvivalController();
}
