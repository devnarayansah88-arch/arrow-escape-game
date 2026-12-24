import {
  checkArrowPath,
  createTilesFromLevel,
  findBestHint,
  verifySolvable,
} from '../boardRules';
import { ArrowTile, LevelDef } from '../types';
import { IMPLEMENTED_LEVELS } from '../worlds';
import {
  calculateLimitedMovesBudget,
  calculateLimitedMovesScore,
  calculateLimitedMovesStars,
  getDifficultySlack,
} from './scoring';
import {
  GameModeActionResult,
  GameModeLifecycleController,
  GameModeSessionStatus,
  GameModeSnapshot,
  ModeBlockedEffect,
} from './types';

/**
 * Curated Limited Moves stage list drawn strictly from verified classic production levels 1–150.
 * Never references World 4 prototype levels (151–200).
 */
export const LIMITED_MOVES_STAGE_LEVEL_IDS: ReadonlyArray<number> = Object.freeze([
  1, 3, 6, 10, 15,
  22, 28, 35, 42, 50,
  56, 65, 74, 82, 90,
  101, 112, 125, 138, 150,
]);

export const LIMITED_MOVES_DUPLICATE_TAP_MS = 120;

export interface LimitedMovesExtraState {
  readonly moveBudget: number;
  readonly slack: number;
  readonly tiles: ReadonlyArray<Readonly<ArrowTile>>;
  readonly blockedEffect: Readonly<ModeBlockedEffect> | null;
  readonly lastOutcome: 'none' | 'cleared' | 'blocked' | 'hint';
}

export type LimitedMovesSnapshot = GameModeSnapshot<LimitedMovesExtraState>;

export interface LimitedMovesConfig {
  level: LevelDef;
  stageIndex?: number;
  totalStages?: number;
  duplicateTapGuardMs?: number;
}

export type LimitedMovesAction =
  | { type: 'tap'; tileId: number; nowMs?: number }
  | { type: 'hint'; nowMs?: number }
  | { type: 'noop' };

function freezeTiles(tiles: ArrowTile[]): ReadonlyArray<Readonly<ArrowTile>> {
  return Object.freeze(tiles.map((t) => Object.freeze({ ...t })));
}

function freezeBlocked(effect: ModeBlockedEffect | null): Readonly<ModeBlockedEffect> | null {
  return effect ? Object.freeze({ ...effect }) : null;
}

function isVerifiedProductionLevel(level: LevelDef): boolean {
  if (!level || !Number.isInteger(level.id)) return false;
  if (level.id < 1 || level.id > IMPLEMENTED_LEVELS) return false;
  if (!Number.isInteger(level.size) || level.size < 2) return false;
  if (!Array.isArray(level.arrows) || level.arrows.length === 0) return false;
  return verifySolvable(level.size, level.arrows);
}

/**
 * Pure deterministic controller for the Limited Moves mode.
 * Move rules:
 * - Every attempted tap on an active arrow consumes exactly 1 move (clear or blocked).
 * - Invalid/non-arrow UI interactions and duplicate re-entrant taps consume 0 moves.
 * - Hints highlight a legal best move and consume 0 moves.
 * - No undo or move refund is exposed.
 * - Terminal states (won/lost) reject all further actions.
 */
export class LimitedMovesController
  implements
    GameModeLifecycleController<
      LimitedMovesConfig,
      LimitedMovesSnapshot,
      LimitedMovesAction
    >
{
  private level: LevelDef | null = null;
  private stageIndex = 0;
  private totalStages = LIMITED_MOVES_STAGE_LEVEL_IDS.length;
  private duplicateTapGuardMs = LIMITED_MOVES_DUPLICATE_TAP_MS;

  private status: GameModeSessionStatus = 'idle';
  private tiles: ArrowTile[] = [];
  private slack = 0;
  private moveBudget = 0;
  private movesUsed = 0;
  private movesRemaining = 0;
  private mistakes = 0;
  private combo = 0;
  private maxCombo = 0;
  private hintsUsed = 0;
  private hintTileId: number | null = null;
  private blockedEffect: ModeBlockedEffect | null = null;
  private lastOutcome: 'none' | 'cleared' | 'blocked' | 'hint' = 'none';
  private score = 0;
  private stars = 0;
  private failureReason: 'out_of_moves' | null = null;
  private startedAtMs: number | null = null;
  private elapsedMs = 0;
  private lastTickMs: number | null = null;

  private inFlight = false;
  private lastTapTileId: number | null = null;
  private lastTapAtMs = -Infinity;

  init(config: LimitedMovesConfig): LimitedMovesSnapshot {
    if (!isVerifiedProductionLevel(config.level)) {
      throw new Error(
        `Limited Moves requires a verified production level (1–${IMPLEMENTED_LEVELS}).`
      );
    }

    this.level = {
      ...config.level,
      arrows: config.level.arrows.map((a) => ({ ...a })),
    };
    this.stageIndex = Math.max(0, Math.floor(config.stageIndex ?? 0));
    this.totalStages = Math.max(1, Math.floor(config.totalStages ?? LIMITED_MOVES_STAGE_LEVEL_IDS.length));
    this.duplicateTapGuardMs = Math.max(
      0,
      Math.floor(config.duplicateTapGuardMs ?? LIMITED_MOVES_DUPLICATE_TAP_MS)
    );

    this.resetBoardState('ready', null);
    return this.getSnapshot();
  }

  private resetBoardState(nextStatus: GameModeSessionStatus, startMs: number | null): void {
    const level = this.level;
    if (!level) {
      this.status = 'idle';
      this.tiles = [];
      return;
    }

    this.tiles = createTilesFromLevel(level);
    this.slack = getDifficultySlack(level.tier);
    this.moveBudget = calculateLimitedMovesBudget(this.tiles.length, level.tier);
    this.movesUsed = 0;
    this.movesRemaining = this.moveBudget;
    this.mistakes = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.hintsUsed = 0;
    this.hintTileId = null;
    this.blockedEffect = null;
    this.lastOutcome = 'none';
    this.score = 0;
    this.stars = 0;
    this.failureReason = null;
    this.startedAtMs = startMs;
    this.elapsedMs = 0;
    this.lastTickMs = startMs;
    this.inFlight = false;
    this.lastTapTileId = null;
    this.lastTapAtMs = -Infinity;
    this.status = nextStatus;
  }

  start(nowMs = Date.now()): GameModeActionResult<LimitedMovesSnapshot> {
    if (!this.level || this.status !== 'ready') {
      return { accepted: false, reason: 'invalid_state', snapshot: this.getSnapshot() };
    }
    this.status = 'playing';
    this.startedAtMs = nowMs;
    this.lastTickMs = nowMs;
    return { accepted: true, snapshot: this.getSnapshot() };
  }

  pause(nowMs = Date.now()): GameModeActionResult<LimitedMovesSnapshot> {
    if (this.status !== 'playing') {
      return { accepted: false, reason: 'invalid_state', snapshot: this.getSnapshot() };
    }
    this.tick(nowMs);
    this.status = 'paused';
    this.lastTickMs = null;
    return { accepted: true, snapshot: this.getSnapshot() };
  }

  resume(nowMs = Date.now()): GameModeActionResult<LimitedMovesSnapshot> {
    if (this.status !== 'paused') {
      return { accepted: false, reason: 'invalid_state', snapshot: this.getSnapshot() };
    }
    this.status = 'playing';
    this.lastTickMs = nowMs;
    return { accepted: true, snapshot: this.getSnapshot() };
  }

  restart(nowMs = Date.now()): GameModeActionResult<LimitedMovesSnapshot> {
    if (!this.level) {
      return { accepted: false, reason: 'invalid_state', snapshot: this.getSnapshot() };
    }
    this.resetBoardState('playing', nowMs);
    return { accepted: true, snapshot: this.getSnapshot() };
  }

  tick(nowMs: number): LimitedMovesSnapshot {
    if (this.status === 'playing' && this.lastTickMs !== null && Number.isFinite(nowMs)) {
      const delta = Math.max(0, nowMs - this.lastTickMs);
      this.elapsedMs += delta;
      this.lastTickMs = nowMs;
    }
    return this.getSnapshot();
  }

  clearTransientFeedback(): void {
    this.blockedEffect = null;
  }

  handleAction(action: LimitedMovesAction): GameModeActionResult<LimitedMovesSnapshot> {
    if (this.status === 'won' || this.status === 'lost') {
      return { accepted: false, reason: 'terminal_state', snapshot: this.getSnapshot() };
    }
    if (this.status !== 'playing' || !this.level) {
      return { accepted: false, reason: 'invalid_state', snapshot: this.getSnapshot() };
    }
    if (this.inFlight) {
      return { accepted: false, reason: 'in_flight', snapshot: this.getSnapshot() };
    }

    if (!action || typeof action !== 'object' || action.type === 'noop') {
      return { accepted: false, reason: 'invalid_action', snapshot: this.getSnapshot() };
    }

    if (action.type === 'hint') {
      const hint = findBestHint(this.tiles, this.level.size);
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

    const nowMs = typeof action.nowMs === 'number' && Number.isFinite(action.nowMs)
      ? action.nowMs
      : Date.now();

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
      this.tick(nowMs);

      const path = checkArrowPath(tile, this.tiles, this.level.size);

      // Every valid attempted arrow tap consumes exactly 1 move
      this.movesUsed += 1;
      this.movesRemaining = Math.max(0, this.movesRemaining - 1);

      if (path.clear) {
        tile.removed = true;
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
        this.status = 'won';
        this.hintTileId = null;
        this.blockedEffect = null;
        this.stars = calculateLimitedMovesStars(this.mistakes, this.slack, this.hintsUsed);
        this.score = calculateLimitedMovesScore({
          arrowCount: this.tiles.length,
          movesRemaining: this.movesRemaining,
          maxCombo: this.maxCombo,
          hintsUsed: this.hintsUsed,
        });
      } else if (this.movesRemaining === 0) {
        this.status = 'lost';
        this.failureReason = 'out_of_moves';
        this.hintTileId = null;
      }

      return { accepted: true, snapshot: this.getSnapshot() };
    } finally {
      this.inFlight = false;
    }
  }

  getSnapshot(): LimitedMovesSnapshot {
    const level = this.level;
    const remainingArrows = this.tiles.reduce((acc, t) => acc + (t.removed ? 0 : 1), 0);
    const extra: LimitedMovesExtraState = Object.freeze({
      moveBudget: this.moveBudget,
      slack: this.slack,
      tiles: freezeTiles(this.tiles),
      blockedEffect: freezeBlocked(this.blockedEffect),
      lastOutcome: this.lastOutcome,
    });

    return Object.freeze({
      modeId: 'limited_moves',
      status: this.status,
      levelId: level?.id ?? 0,
      stageIndex: this.stageIndex,
      totalStages: this.totalStages,
      boardSize: level?.size ?? 0,
      tier: level?.tier ?? 'easy',
      tierLabel: level?.tierLabel ?? '',
      movesUsed: this.movesUsed,
      movesRemaining: this.movesRemaining,
      totalArrows: this.tiles.length,
      remainingArrows,
      mistakes: this.mistakes,
      combo: this.combo,
      maxCombo: this.maxCombo,
      hintsUsed: this.hintsUsed,
      hintTileId: this.hintTileId,
      score: this.score,
      stars: this.stars,
      failureReason: this.failureReason,
      startedAtMs: this.startedAtMs,
      elapsedMs: this.elapsedMs,
      extra,
    });
  }
}

export function createLimitedMovesController(): LimitedMovesController {
  return new LimitedMovesController();
}
