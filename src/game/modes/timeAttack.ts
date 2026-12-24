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
  calculateTimeAttackClearScore,
  calculateTimeAttackTimeBonusMs,
  TIME_ATTACK_DURATION_MS,
} from './scoring';
import {
  GameModeActionResult,
  GameModeSessionStatus,
  ModeBlockedEffect,
  TimeAttackTier,
} from './types';

export const TIME_ATTACK_DUPLICATE_TAP_MS = 120;

export interface TimeAttackDiagnostic {
  readonly levelId: number;
  readonly queueIndex: number;
  readonly reason: string;
  readonly tsMs: number;
}

export interface TimeAttackConfig {
  tier: TimeAttackTier;
  seed: number;
  /** Optional override queue for deterministic unit tests (still strictly validated to 1..150). */
  queueOverride?: ReadonlyArray<number>;
  duplicateTapGuardMs?: number;
}

export interface TimeAttackSnapshot {
  readonly modeId: 'time_attack';
  readonly runId: string;
  readonly tier: TimeAttackTier;
  readonly seed: number;
  readonly status: GameModeSessionStatus;
  readonly baseDurationMs: number;
  readonly remainingTimeMs: number;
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
  readonly lastClearBonusMs: number;
  readonly lastClearScore: number;
  readonly levelsCleared: number;
  readonly arrowsCleared: number;
  readonly mistakes: number;
  readonly combo: number;
  readonly maxCombo: number;
  readonly hintsUsed: number;
  readonly score: number;
  readonly failureReason: 'time_up' | null;
  readonly diagnostics: ReadonlyArray<Readonly<TimeAttackDiagnostic>>;
}

export type TimeAttackAction =
  | { type: 'tap'; tileId: number; nowMs?: number }
  | { type: 'hint'; nowMs?: number }
  | { type: 'noop' };

/** Mulberry32 deterministic PRNG (matches levels.ts convention). */
export function createSeededRng(seed: number): () => number {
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

const TIER_WAVE_ORDER: Readonly<Record<TimeAttackTier, ReadonlyArray<DifficultyTier>>> =
  Object.freeze({
    easy: ['easy', 'medium', 'hard'],
    normal: ['medium', 'hard', 'very_hard', 'easy'],
    hard: ['hard', 'expert', 'very_hard'],
  });

/**
 * Builds a deterministic, duplicate-free level queue exclusively from verified production
 * levels 1–150 grouped by board difficulty. Never includes prototype levels 151–200.
 */
export function buildTimeAttackQueue(tier: TimeAttackTier, seed: number): number[] {
  const rng = createSeededRng(seed);
  const buckets: Record<DifficultyTier, number[]> = {
    easy: [],
    medium: [],
    hard: [],
    expert: [],
    very_hard: [],
  };

  for (let id = 1; id <= IMPLEMENTED_LEVELS; id++) {
    const bucket = getProductionPoolTier(id);
    buckets[bucket].push(id);
  }

  const orderedWaves = TIER_WAVE_ORDER[tier];
  const seen = new Set<number>();
  const queue: number[] = [];

  for (const waveTier of orderedWaves) {
    const shuffled = seededShuffle(buckets[waveTier], rng);
    for (const id of shuffled) {
      if (id >= 1 && id <= IMPLEMENTED_LEVELS && !seen.has(id)) {
        seen.add(id);
        queue.push(id);
      }
    }
  }

  return queue;
}

export function validateTimeAttackLevelDef(level: LevelDef): boolean {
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
 * Pure deterministic controller for Time Attack mode.
 * Guarantees:
 * - Monotonic elapsed countdown (never negative, never decremented during pause/hidden/adBusy/stage_transition).
 * - Atomic completion awards guarded by completedQueueIndices (zero duplicate score/bonus).
 * - Terminal states (won / lost) reject all further actions.
 * - Safe skip + diagnostic log when a queued level fails to load or validate.
 */
export class TimeAttackController {
  private tier: TimeAttackTier = 'normal';
  private seed = 1;
  private runId = '';
  private runCounter = 0;
  private queue: number[] = [];
  private queueIndex = 0;
  private duplicateTapGuardMs = TIME_ATTACK_DUPLICATE_TAP_MS;

  private status: GameModeSessionStatus = 'idle';
  private baseDurationMs = TIME_ATTACK_DURATION_MS.normal;
  private remainingTimeMs = TIME_ATTACK_DURATION_MS.normal;
  private lastTickMs: number | null = null;
  private levelElapsedMs = 0;

  private currentLevel: LevelDef | null = null;
  private tiles: ArrowTile[] = [];
  private blockedEffect: ModeBlockedEffect | null = null;
  private hintTileId: number | null = null;
  private lastOutcome: TimeAttackSnapshot['lastOutcome'] = 'none';
  private lastClearBonusMs = 0;
  private lastClearScore = 0;

  private levelsCleared = 0;
  private arrowsCleared = 0;
  private mistakes = 0;
  private combo = 0;
  private maxCombo = 0;
  private hintsUsed = 0;
  private score = 0;
  private failureReason: 'time_up' | null = null;

  private completedQueueIndices = new Set<number>();
  private diagnostics: TimeAttackDiagnostic[] = [];
  private inFlight = false;
  private lastTapTileId: number | null = null;
  private lastTapAtMs = -Infinity;

  init(config: TimeAttackConfig): TimeAttackSnapshot {
    this.tier = config.tier;
    this.seed = Math.floor(config.seed) >>> 0 || 1;
    this.duplicateTapGuardMs = Math.max(
      0,
      Math.floor(config.duplicateTapGuardMs ?? TIME_ATTACK_DUPLICATE_TAP_MS)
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
      this.queue = buildTimeAttackQueue(this.tier, this.seed);
    }

    this.resetRunState('ready');
    return this.getSnapshot();
  }

  private resetRunState(nextStatus: GameModeSessionStatus): void {
    this.runCounter += 1;
    this.runId = `${this.tier}-${this.seed.toString(36)}-${this.runCounter}`;
    this.queueIndex = 0;
    this.baseDurationMs = TIME_ATTACK_DURATION_MS[this.tier];
    this.remainingTimeMs = this.baseDurationMs;
    this.lastTickMs = null;
    this.levelElapsedMs = 0;

    this.currentLevel = null;
    this.tiles = [];
    this.blockedEffect = null;
    this.hintTileId = null;
    this.lastOutcome = 'none';
    this.lastClearBonusMs = 0;
    this.lastClearScore = 0;

    this.levelsCleared = 0;
    this.arrowsCleared = 0;
    this.mistakes = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.hintsUsed = 0;
    this.score = 0;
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

  /**
   * Loads a validated level into the active slot without advancing countdown time.
   * Rejects invalid or World 4 (>150) levels safely.
   */
  loadLevelIntoSlot(level: LevelDef): GameModeActionResult<TimeAttackSnapshot> {
    if (this.status === 'won' || this.status === 'lost') {
      return { accepted: false, reason: 'terminal_state', snapshot: this.getSnapshot() };
    }
    if (!validateTimeAttackLevelDef(level)) {
      return { accepted: false, reason: 'invalid_action', snapshot: this.getSnapshot() };
    }
    this.currentLevel = {
      ...level,
      arrows: level.arrows.map((a) => ({ ...a })),
    };
    this.tiles = createTilesFromLevel(this.currentLevel);
    this.blockedEffect = null;
    this.hintTileId = null;
    this.levelElapsedMs = 0;
    this.lastTapTileId = null;
    this.lastTapAtMs = -Infinity;
    this.lastOutcome = 'none';
    return { accepted: true, snapshot: this.getSnapshot() };
  }

  start(nowMs = Date.now()): GameModeActionResult<TimeAttackSnapshot> {
    if (this.status !== 'ready' || !this.currentLevel) {
      return { accepted: false, reason: 'invalid_state', snapshot: this.getSnapshot() };
    }
    this.status = 'playing';
    this.lastTickMs = nowMs;
    return { accepted: true, snapshot: this.getSnapshot() };
  }

  pause(nowMs = Date.now()): GameModeActionResult<TimeAttackSnapshot> {
    if (this.status !== 'playing') {
      return { accepted: false, reason: 'invalid_state', snapshot: this.getSnapshot() };
    }
    this.tick(nowMs);
    if (this.status === 'playing') {
      this.status = 'paused';
      this.lastTickMs = null;
    }
    return { accepted: true, snapshot: this.getSnapshot() };
  }

  resume(nowMs = Date.now()): GameModeActionResult<TimeAttackSnapshot> {
    if (this.status !== 'paused') {
      return { accepted: false, reason: 'invalid_state', snapshot: this.getSnapshot() };
    }
    if (this.remainingTimeMs <= 0) {
      this.expireRun();
      return { accepted: false, reason: 'terminal_state', snapshot: this.getSnapshot() };
    }
    this.status = 'playing';
    this.lastTickMs = nowMs;
    return { accepted: true, snapshot: this.getSnapshot() };
  }

  /**
   * Begins a transition pause while the next level chunk loads.
   * Countdown does NOT consume time during stage_transition.
   */
  beginStageTransition(nowMs = Date.now()): TimeAttackSnapshot {
    if (this.status === 'playing') {
      this.tick(nowMs);
    }
    if (this.status === 'playing' || this.status === 'ready') {
      this.status = 'stage_transition';
      this.lastTickMs = null;
    }
    return this.getSnapshot();
  }

  /**
   * Ends stage_transition once the next validated level is loaded into the slot.
   */
  completeStageTransition(
    nextLevel: LevelDef,
    nowMs = Date.now()
  ): GameModeActionResult<TimeAttackSnapshot> {
    if (this.status !== 'stage_transition') {
      return { accepted: false, reason: 'invalid_state', snapshot: this.getSnapshot() };
    }
    const loaded = this.loadLevelIntoSlot(nextLevel);
    if (!loaded.accepted) return loaded;
    this.status = 'playing';
    this.lastTickMs = nowMs;
    return { accepted: true, snapshot: this.getSnapshot() };
  }

  /**
   * Safely skips a level that failed to load or validate, recording a diagnostic event.
   * Does NOT consume countdown time.
   */
  skipCurrentLevel(reason: string, nowMs = Date.now()): TimeAttackSnapshot {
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

  restart(): GameModeActionResult<TimeAttackSnapshot> {
    if (this.queue.length === 0) {
      return { accepted: false, reason: 'invalid_state', snapshot: this.getSnapshot() };
    }
    this.resetRunState('ready');
    return { accepted: true, snapshot: this.getSnapshot() };
  }

  /** Explicitly forces remaining time sync from isolated CountdownTimer without going negative. */
  syncRemainingTimeMs(remainingMs: number): TimeAttackSnapshot {
    if (this.status !== 'playing') return this.getSnapshot();
    if (!Number.isFinite(remainingMs)) return this.getSnapshot();
    const clamped = Math.max(0, Math.min(this.remainingTimeMs, Math.floor(remainingMs)));
    this.levelElapsedMs += Math.max(0, this.remainingTimeMs - clamped);
    this.remainingTimeMs = clamped;
    if (this.remainingTimeMs === 0) {
      this.expireRun();
    }
    return this.getSnapshot();
  }

  /**
   * Monotonic tick: advances countdown strictly by elapsed delta while playing.
   * Immune to timer throttling and never drops below 0.
   */
  tick(nowMs: number): TimeAttackSnapshot {
    if (this.status !== 'playing' || !Number.isFinite(nowMs)) {
      return this.getSnapshot();
    }
    if (this.lastTickMs === null) {
      this.lastTickMs = nowMs;
      return this.getSnapshot();
    }
    const delta = Math.max(0, nowMs - this.lastTickMs);
    this.lastTickMs = nowMs;
    if (delta === 0) return this.getSnapshot();

    const actualConsumed = Math.min(this.remainingTimeMs, delta);
    this.remainingTimeMs = Math.max(0, this.remainingTimeMs - delta);
    this.levelElapsedMs += actualConsumed;

    if (this.remainingTimeMs === 0) {
      this.expireRun();
    }
    return this.getSnapshot();
  }

  private expireRun(): void {
    if (this.status === 'won' || this.status === 'lost') return;
    this.remainingTimeMs = 0;
    this.status = 'lost';
    this.failureReason = 'time_up';
    this.lastTickMs = null;
    this.hintTileId = null;
  }

  clearTransientFeedback(): void {
    this.blockedEffect = null;
  }

  /**
   * Handles player arrow tap or hint action.
   * Duplicate completions for the same queueIndex can never double-award score or time bonuses.
   */
  handleAction(action: TimeAttackAction): GameModeActionResult<TimeAttackSnapshot> {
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

    // Update countdown before processing any action
    this.tick(nowMs);
    if (this.status !== 'playing') {
      return { accepted: false, reason: 'terminal_state', snapshot: this.getSnapshot() };
    }

    if (action.type === 'hint') {
      const hint = findBestHint(this.tiles, this.currentLevel.size);
      if (!hint) {
        return { accepted: false, reason: 'no_hint_available', snapshot: this.getSnapshot() };
      }
      this.hintTileId = hint.id;
      this.hintsUsed += 1;
      this.lastOutcome = 'hint';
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

      const path = checkArrowPath(tile, this.tiles, this.currentLevel.size);

      if (path.clear) {
        tile.removed = true;
        this.arrowsCleared += 1;
        this.combo += 1;
        this.maxCombo = Math.max(this.maxCombo, this.combo);
        this.blockedEffect = null;
        this.lastOutcome = 'cleared';
        if (this.hintTileId === tile.id) {
          this.hintTileId = null;
        }
      } else {
        this.mistakes += 1;
        this.combo = 0;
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
   * Idempotent queue-entry completion award.
   * Never awards score or bonus twice for the same queueIndex.
   */
  private completeCurrentQueueLevel(): void {
    if (!this.currentLevel) return;
    if (this.completedQueueIndices.has(this.queueIndex)) return;

    this.completedQueueIndices.add(this.queueIndex);
    const breakdown = calculateTimeAttackClearScore({
      tier: this.currentLevel.tier,
      arrowCount: this.tiles.length,
      levelElapsedMs: this.levelElapsedMs,
      parTimeSec: this.currentLevel.parTimeSec,
    });
    const bonus = calculateTimeAttackTimeBonusMs(
      this.tier,
      this.remainingTimeMs,
      this.baseDurationMs
    );

    this.score += breakdown.total;
    this.levelsCleared += 1;
    this.remainingTimeMs = bonus.nextRemainingMs;
    this.lastClearBonusMs = bonus.bonusMs;
    this.lastClearScore = breakdown.total;
    this.lastOutcome = 'level_won';
    this.hintTileId = null;
    this.blockedEffect = null;

    this.queueIndex += 1;
    if (this.queueIndex >= this.queue.length) {
      this.status = 'won';
      this.lastTickMs = null;
    } else {
      // Freeze countdown immediately while the next level chunk loads
      this.status = 'stage_transition';
      this.lastTickMs = null;
    }
  }

  getSnapshot(): TimeAttackSnapshot {
    const level = this.currentLevel;
    const remainingArrows = this.tiles.reduce((acc, t) => acc + (t.removed ? 0 : 1), 0);
    return Object.freeze({
      modeId: 'time_attack',
      runId: this.runId,
      tier: this.tier,
      seed: this.seed,
      status: this.status,
      baseDurationMs: this.baseDurationMs,
      remainingTimeMs: this.remainingTimeMs,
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
      lastClearBonusMs: this.lastClearBonusMs,
      lastClearScore: this.lastClearScore,
      levelsCleared: this.levelsCleared,
      arrowsCleared: this.arrowsCleared,
      mistakes: this.mistakes,
      combo: this.combo,
      maxCombo: this.maxCombo,
      hintsUsed: this.hintsUsed,
      score: this.score,
      failureReason: this.failureReason,
      diagnostics: Object.freeze(this.diagnostics.map((d) => Object.freeze({ ...d }))),
    });
  }
}

export function createTimeAttackController(): TimeAttackController {
  return new TimeAttackController();
}
