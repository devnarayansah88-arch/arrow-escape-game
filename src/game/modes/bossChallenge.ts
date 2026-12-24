import {
  checkArrowPath,
  createTilesFromLevel,
  findBestHint,
  verifySolvable,
} from '../boardRules';
import { ArrowTile, Direction, LevelDef } from '../types';
import { IMPLEMENTED_LEVELS } from '../worlds';
import {
  BOSS_OVERLORD_STARTING_LIVES,
  calculateBossDefeatBonus,
  calculateBossStageScore,
} from './scoring';
import {
  BossEncounterStatus,
  BossId,
  BossModifierId,
  GameModeActionResult,
  ModeBlockedEffect,
} from './types';

export const BOSS_DUPLICATE_TAP_MS = 120;

export interface BossStageConfig {
  readonly stageIndex: number; // 0..2
  readonly label: string;
  readonly levelId: number; // strictly 1..150 production classic/World 3
  readonly moveSlack?: number; // used for move-budget stages (Guardian & Trickster)
  readonly modifier?: BossModifierId; // used for Trickster
}

export interface BossDefinition {
  readonly id: BossId;
  readonly name: string;
  readonly title: string;
  readonly difficultyLabel: 'Hard' | 'Expert' | 'Master';
  readonly themeSummary: string;
  readonly ruleSummary: string;
  readonly resourceKind: 'moves' | 'lives';
  readonly startingLives: number;
  readonly stages: ReadonlyArray<BossStageConfig>;
}

export const MODIFIER_META: Readonly<
  Record<BossModifierId, { readonly title: string; readonly description: string }>
> = Object.freeze({
  edge_first: Object.freeze({
    title: 'Outer Ring First',
    description:
      'Clear unblocked arrows on the outer border first. If none on the border are free, inner arrows unlock automatically.',
  }),
  row_parity: Object.freeze({
    title: 'Alternating Parity',
    description:
      'Alternate between even rows (1st, 3rd, 5th clear) and odd rows (2nd, 4th, 6th clear). Unlocks automatically when no matching arrow is free.',
  }),
  cardinal_cycle: Object.freeze({
    title: 'Compass Cycle',
    description:
      'Follow the rotating exit direction: Up → Right → Down → Left. Unlocks automatically whenever no free arrow matches the active direction.',
  }),
});

const DIR_LABELS: Readonly<Record<Direction, string>> = Object.freeze({
  0: 'Up',
  1: 'Right',
  2: 'Down',
  3: 'Left',
});

/**
 * Three fixed deterministic Boss Challenge encounters using exclusively
 * verified production levels 1–150 (never World 4 prototype levels 151–200).
 * Zero duplicate level IDs within or across encounters.
 */
export const BOSS_CATALOG: ReadonlyArray<BossDefinition> = Object.freeze([
  Object.freeze({
    id: 'guardian',
    name: 'The Guardian',
    title: 'Precision Citadel',
    difficultyLabel: 'Hard',
    themeSummary: 'Strict move budgets reward careful planning.',
    ruleSummary:
      'Every arrow tap (clear or blocked) consumes 1 boss move. Clear each board before moves run out.',
    resourceKind: 'moves',
    startingLives: 0,
    stages: Object.freeze([
      Object.freeze({ stageIndex: 0, label: 'Outer Gate', levelId: 15, moveSlack: 3 }),
      Object.freeze({ stageIndex: 1, label: 'Stone Bastion', levelId: 28, moveSlack: 2 }),
      Object.freeze({ stageIndex: 2, label: 'Iron Sanctum', levelId: 46, moveSlack: 1 }),
    ]),
  }),
  Object.freeze({
    id: 'trickster',
    name: 'The Trickster',
    title: 'Shifting Labyrinth',
    difficultyLabel: 'Expert',
    themeSummary: 'Deterministic stage modifiers test adaptability.',
    ruleSummary:
      'Each stage enforces a unique rule modifier compatible with classic arrows. Violating the active rule or tapping a blocked arrow consumes 1 move.',
    resourceKind: 'moves',
    startingLives: 0,
    stages: Object.freeze([
      Object.freeze({
        stageIndex: 0,
        label: 'Ring Illusion',
        levelId: 21,
        moveSlack: 4,
        modifier: 'edge_first',
      }),
      Object.freeze({
        stageIndex: 1,
        label: 'Mirror Rows',
        levelId: 36,
        moveSlack: 3,
        modifier: 'row_parity',
      }),
      Object.freeze({
        stageIndex: 2,
        label: 'Compass Rift',
        levelId: 56,
        moveSlack: 3,
        modifier: 'cardinal_cycle',
      }),
    ]),
  }),
  Object.freeze({
    id: 'overlord',
    name: 'The Overlord',
    title: 'Endurance Throne',
    difficultyLabel: 'Master',
    themeSummary: 'A relentless three-stage gauntlet on a shared life pool.',
    ruleSummary:
      'Start with 3 shared lives for the whole encounter. Blocked taps consume 1 life; valid exits cost none.',
    resourceKind: 'lives',
    startingLives: BOSS_OVERLORD_STARTING_LIVES,
    stages: Object.freeze([
      Object.freeze({ stageIndex: 0, label: 'Obsidian Hall', levelId: 66 }),
      Object.freeze({ stageIndex: 1, label: 'Eclipse Spire', levelId: 86 }),
      Object.freeze({ stageIndex: 2, label: 'Final Crown', levelId: 140 }),
    ]),
  }),
]);

export function getBossById(id: BossId): BossDefinition {
  const found = BOSS_CATALOG.find((b) => b.id === id);
  if (!found) {
    throw new Error(`Unknown boss id: ${String(id)}`);
  }
  return found;
}

export function isValidProductionBossLevelId(levelId: number): boolean {
  return Number.isInteger(levelId) && levelId >= 1 && levelId <= IMPLEMENTED_LEVELS;
}

export function validateBossLevelDef(level: LevelDef): boolean {
  if (!level || !isValidProductionBossLevelId(level.id)) return false;
  if (!Number.isInteger(level.size) || level.size < 2) return false;
  if (!Array.isArray(level.arrows) || level.arrows.length === 0) return false;
  return verifySolvable(level.size, level.arrows);
}

/* -------------------- Deterministic Trickster Modifier Engine -------------------- */

export interface ModifierConstraintResult {
  allowed: boolean;
  /** True when the rule is actively restricting moves on this board state. */
  constraintActive: boolean;
  /** Human-readable description of the current active requirement. */
  activeRuleLabel: string;
  /** Short message explaining why a tapped clear arrow was blocked by the modifier. */
  violationMessage: string | null;
}

function matchesRawModifier(
  modifier: BossModifierId,
  tile: ArrowTile,
  size: number,
  stageClears: number
): boolean {
  if (modifier === 'edge_first') {
    return tile.r === 0 || tile.c === 0 || tile.r === size - 1 || tile.c === size - 1;
  }
  if (modifier === 'row_parity') {
    const wantEven = stageClears % 2 === 0;
    return wantEven ? tile.r % 2 === 0 : tile.r % 2 === 1;
  }
  // cardinal_cycle
  const wantDir = (stageClears % 4) as Direction;
  return tile.dir === wantDir;
}

function getBaseRuleLabel(modifier: BossModifierId, stageClears: number): string {
  if (modifier === 'edge_first') return 'Outer Ring';
  if (modifier === 'row_parity') return stageClears % 2 === 0 ? 'Even Rows' : 'Odd Rows';
  const wantDir = (stageClears % 4) as Direction;
  return `Exit ${DIR_LABELS[wantDir]}`;
}

/**
 * Evaluates a candidate tile tap against the active Trickster modifier.
 * Guarantees solvability by automatically lifting the restriction whenever
 * no currently unblocked arrow satisfies the raw modifier rule.
 */
export function evaluateModifierConstraint(
  modifier: BossModifierId | undefined,
  candidate: ArrowTile,
  tiles: ReadonlyArray<ArrowTile>,
  size: number,
  stageClears: number
): ModifierConstraintResult {
  if (!modifier) {
    return {
      allowed: true,
      constraintActive: false,
      activeRuleLabel: '',
      violationMessage: null,
    };
  }

  const mutableTiles = tiles as ArrowTile[];
  const anyMatchingFree = mutableTiles.some(
    (t) =>
      !t.removed &&
      matchesRawModifier(modifier, t, size, stageClears) &&
      checkArrowPath(t, mutableTiles, size).clear
  );

  const label = getBaseRuleLabel(modifier, stageClears);
  if (!anyMatchingFree) {
    return {
      allowed: true,
      constraintActive: false,
      activeRuleLabel: `${label} (Any Free)`,
      violationMessage: null,
    };
  }

  const ok = matchesRawModifier(modifier, candidate, size, stageClears);
  return {
    allowed: ok,
    constraintActive: true,
    activeRuleLabel: label,
    violationMessage: ok ? null : `Rule active: ${label}`,
  };
}

export function getActiveModifierLabel(
  modifier: BossModifierId | undefined,
  tiles: ReadonlyArray<ArrowTile>,
  size: number,
  stageClears: number
): string {
  if (!modifier) return '';
  const mutableTiles = tiles as ArrowTile[];
  const anyMatchingFree = mutableTiles.some(
    (t) =>
      !t.removed &&
      matchesRawModifier(modifier, t, size, stageClears) &&
      checkArrowPath(t, mutableTiles, size).clear
  );
  const label = getBaseRuleLabel(modifier, stageClears);
  return anyMatchingFree ? label : `${label} (Any Free)`;
}

/**
 * Selects a legal unblocked hint respecting the active Trickster modifier when possible.
 */
export function findModifierAwareHint(
  tiles: ReadonlyArray<ArrowTile>,
  size: number,
  modifier: BossModifierId | undefined,
  stageClears: number
): ArrowTile | null {
  const mutableTiles = tiles as ArrowTile[];
  if (modifier) {
    const freeTiles = mutableTiles.filter(
      (t) => !t.removed && checkArrowPath(t, mutableTiles, size).clear
    );
    const legal = freeTiles.filter((t) =>
      matchesRawModifier(modifier, t, size, stageClears)
    );
    if (legal.length > 0) {
      return legal[0];
    }
  }
  return findBestHint(mutableTiles, size);
}

/**
 * Independently verifies that a classic LevelDef is 100% solvable under the given
 * Trickster modifier from start to finish with zero deadlocks.
 */
export function validateTricksterModifier(
  level: LevelDef,
  modifier: BossModifierId
): { solvable: boolean; steps: number; fallbacks: number } {
  if (!validateBossLevelDef(level)) {
    return { solvable: false, steps: 0, fallbacks: 0 };
  }
  const tiles = createTilesFromLevel(level);
  let steps = 0;
  let fallbacks = 0;
  const maxSteps = tiles.length + 5;

  while (steps < maxSteps) {
    const remaining = tiles.filter((t) => !t.removed);
    if (remaining.length === 0) {
      return { solvable: true, steps, fallbacks };
    }
    const hint = findModifierAwareHint(tiles, level.size, modifier, steps);
    if (!hint) return { solvable: false, steps, fallbacks };
    const check = evaluateModifierConstraint(modifier, hint, tiles, level.size, steps);
    if (!check.allowed) return { solvable: false, steps, fallbacks };
    if (!check.constraintActive) fallbacks += 1;
    hint.removed = true;
    steps += 1;
  }
  return { solvable: false, steps, fallbacks };
}

/* -------------------- Controller & Snapshots -------------------- */

export interface BossValidationRecord {
  readonly stageIndex: number;
  readonly levelId: number;
  readonly valid: boolean;
  readonly reason: string;
}

export interface BossDiagnostic {
  readonly stageIndex: number;
  readonly levelId: number;
  readonly reason: string;
  readonly tsMs: number;
}

export interface BossSnapshot {
  readonly modeId: 'boss_challenge';
  readonly runId: string;
  readonly bossId: BossId;
  readonly bossName: string;
  readonly difficultyLabel: 'Hard' | 'Expert' | 'Master';
  readonly resourceKind: 'moves' | 'lives';
  readonly status: BossEncounterStatus;
  readonly stageIndex: number; // 0..2 (or 3 when won)
  readonly totalStages: number;
  readonly stagesCleared: number;
  readonly stageLabel: string;
  readonly currentLevelId: number | null;
  readonly boardSize: number;
  readonly modifier: BossModifierId | null;
  readonly activeModifierLabel: string;
  readonly lastModifierViolation: string | null;
  readonly movesUsed: number;
  readonly moveBudget: number;
  readonly movesRemaining: number;
  readonly lives: number;
  readonly maxLives: number;
  readonly stageClears: number;
  readonly totalArrows: number;
  readonly remainingArrows: number;
  readonly arrowsCleared: number;
  readonly mistakes: number;
  readonly hintsUsed: number;
  readonly hintTileId: number | null;
  readonly blockedEffect: Readonly<ModeBlockedEffect> | null;
  readonly lastOutcome: 'none' | 'cleared' | 'blocked' | 'modifier_blocked' | 'hint' | 'stage_won';
  readonly lastStageScore: number;
  readonly defeatBonusScore: number;
  readonly score: number;
  readonly elapsedMs: number;
  readonly failureReason: 'out_of_moves' | 'out_of_lives' | null;
  readonly tiles: ReadonlyArray<Readonly<ArrowTile>>;
  readonly validationRecords: ReadonlyArray<Readonly<BossValidationRecord>>;
  readonly diagnostics: ReadonlyArray<Readonly<BossDiagnostic>>;
}

export type BossAction =
  | { type: 'tap'; tileId: number; nowMs?: number }
  | { type: 'hint'; nowMs?: number }
  | { type: 'noop' };

function freezeTiles(tiles: ArrowTile[]): ReadonlyArray<Readonly<ArrowTile>> {
  return Object.freeze(tiles.map((t) => Object.freeze({ ...t })));
}

function freezeBlocked(effect: ModeBlockedEffect | null): Readonly<ModeBlockedEffect> | null {
  return effect ? Object.freeze({ ...effect }) : null;
}

/**
 * Pure deterministic BossChallengeController with strict isolation from classic gameplay
 * and zero dependency on World 4 prototype modules.
 */
export class BossChallengeController {
  private boss: BossDefinition = BOSS_CATALOG[0];
  private runId = '';
  private runCounter = 0;
  private duplicateTapGuardMs = BOSS_DUPLICATE_TAP_MS;

  private status: BossEncounterStatus = 'idle';
  private stageIndex = 0;
  private stagesCleared = 0;
  private currentLevel: LevelDef | null = null;
  private tiles: ArrowTile[] = [];

  private moveBudget = 0;
  private movesUsed = 0;
  private lives = 0;
  private stageClears = 0;
  private arrowsCleared = 0;
  private mistakes = 0;
  private hintsUsed = 0;
  private hintTileId: number | null = null;
  private blockedEffect: ModeBlockedEffect | null = null;
  private lastModifierViolation: string | null = null;
  private lastOutcome: BossSnapshot['lastOutcome'] = 'none';
  private lastStageScore = 0;
  private defeatBonusScore = 0;
  private score = 0;
  private elapsedMs = 0;
  private lastTickMs: number | null = null;
  private failureReason: 'out_of_moves' | 'out_of_lives' | null = null;

  private completedStageIndices = new Set<number>();
  private validationRecords: BossValidationRecord[] = [];
  private diagnostics: BossDiagnostic[] = [];
  private inFlight = false;
  private lastTapTileId: number | null = null;
  private lastTapAtMs = -Infinity;

  init(bossId: BossId, opts?: { duplicateTapGuardMs?: number }): BossSnapshot {
    this.boss = getBossById(bossId);
    this.duplicateTapGuardMs = Math.max(
      0,
      Math.floor(opts?.duplicateTapGuardMs ?? BOSS_DUPLICATE_TAP_MS)
    );
    this.resetEncounterState('ready');
    return this.getSnapshot();
  }

  private resetEncounterState(nextStatus: BossEncounterStatus): void {
    this.runCounter += 1;
    this.runId = `boss-${this.boss.id}-${this.runCounter}`;
    this.status = nextStatus;
    this.stageIndex = 0;
    this.stagesCleared = 0;
    this.currentLevel = null;
    this.tiles = [];

    this.moveBudget = 0;
    this.movesUsed = 0;
    this.lives = this.boss.resourceKind === 'lives' ? this.boss.startingLives : 0;
    this.stageClears = 0;
    this.arrowsCleared = 0;
    this.mistakes = 0;
    this.hintsUsed = 0;
    this.hintTileId = null;
    this.blockedEffect = null;
    this.lastModifierViolation = null;
    this.lastOutcome = 'none';
    this.lastStageScore = 0;
    this.defeatBonusScore = 0;
    this.score = 0;
    this.elapsedMs = 0;
    this.lastTickMs = null;
    this.failureReason = null;

    this.completedStageIndices = new Set();
    this.validationRecords = [];
    this.diagnostics = [];
    this.inFlight = false;
    this.lastTapTileId = null;
    this.lastTapAtMs = -Infinity;
  }

  getCurrentStageConfig(): BossStageConfig | null {
    return this.stageIndex < this.boss.stages.length ? this.boss.stages[this.stageIndex] : null;
  }

  getBossDefinition(): BossDefinition {
    return this.boss;
  }

  loadStageLevel(level: LevelDef): GameModeActionResult<BossSnapshot> {
    if (this.status === 'boss_defeated' || this.status === 'lost') {
      return { accepted: false, reason: 'terminal_state', snapshot: this.getSnapshot() };
    }
    const stage = this.getCurrentStageConfig();
    if (!stage) {
      return { accepted: false, reason: 'invalid_state', snapshot: this.getSnapshot() };
    }

    const validBase = validateBossLevelDef(level);
    if (!validBase) {
      this.validationRecords.push({
        stageIndex: stage.stageIndex,
        levelId: level?.id ?? -1,
        valid: false,
        reason: isValidProductionBossLevelId(level?.id ?? -1) ? 'unsolvable' : 'invalid_level_id',
      });
      return { accepted: false, reason: 'invalid_action', snapshot: this.getSnapshot() };
    }

    if (stage.modifier) {
      const modCheck = validateTricksterModifier(level, stage.modifier);
      if (!modCheck.solvable) {
        this.validationRecords.push({
          stageIndex: stage.stageIndex,
          levelId: level.id,
          valid: false,
          reason: `modifier_unsolvable:${stage.modifier}`,
        });
        return { accepted: false, reason: 'invalid_action', snapshot: this.getSnapshot() };
      }
    }

    this.validationRecords.push({
      stageIndex: stage.stageIndex,
      levelId: level.id,
      valid: true,
      reason: 'verified',
    });

    this.currentLevel = {
      ...level,
      arrows: level.arrows.map((a) => ({ ...a })),
    };
    this.tiles = createTilesFromLevel(this.currentLevel);
    this.movesUsed = 0;
    this.stageClears = 0;
    this.moveBudget =
      this.boss.resourceKind === 'moves'
        ? this.tiles.length + Math.max(1, stage.moveSlack ?? 2)
        : 0;
    this.hintTileId = null;
    this.blockedEffect = null;
    this.lastModifierViolation = null;
    this.lastOutcome = 'none';
    this.lastTapTileId = null;
    this.lastTapAtMs = -Infinity;

    return { accepted: true, snapshot: this.getSnapshot() };
  }

  start(nowMs = Date.now()): GameModeActionResult<BossSnapshot> {
    if (this.status !== 'ready' || !this.currentLevel) {
      return { accepted: false, reason: 'invalid_state', snapshot: this.getSnapshot() };
    }
    this.status = 'playing';
    this.lastTickMs = nowMs;
    return { accepted: true, snapshot: this.getSnapshot() };
  }

  pause(nowMs = Date.now()): GameModeActionResult<BossSnapshot> {
    if (this.status !== 'playing') {
      return { accepted: false, reason: 'invalid_state', snapshot: this.getSnapshot() };
    }
    this.tick(nowMs);
    this.status = 'paused';
    this.lastTickMs = null;
    return { accepted: true, snapshot: this.getSnapshot() };
  }

  resume(nowMs = Date.now()): GameModeActionResult<BossSnapshot> {
    if (this.status !== 'paused') {
      return { accepted: false, reason: 'invalid_state', snapshot: this.getSnapshot() };
    }
    this.status = 'playing';
    this.lastTickMs = nowMs;
    return { accepted: true, snapshot: this.getSnapshot() };
  }

  enterNextStage(nextLevel: LevelDef, nowMs = Date.now()): GameModeActionResult<BossSnapshot> {
    if (this.status !== 'stage_transition') {
      return { accepted: false, reason: 'invalid_state', snapshot: this.getSnapshot() };
    }
    const loaded = this.loadStageLevel(nextLevel);
    if (!loaded.accepted) return loaded;
    this.status = 'playing';
    this.lastTickMs = nowMs;
    return { accepted: true, snapshot: this.getSnapshot() };
  }

  skipCurrentStage(reason: string, nowMs = Date.now()): BossSnapshot {
    if (this.status === 'boss_defeated' || this.status === 'lost') return this.getSnapshot();
    const stage = this.getCurrentStageConfig();
    this.diagnostics.push({
      stageIndex: stage?.stageIndex ?? this.stageIndex,
      levelId: stage?.levelId ?? -1,
      reason: String(reason || 'load_failed').slice(0, 120),
      tsMs: Math.max(0, Math.floor(nowMs)),
    });
    this.stageIndex += 1;
    this.currentLevel = null;
    this.tiles = [];
    this.hintTileId = null;
    this.blockedEffect = null;
    this.lastModifierViolation = null;

    if (this.stageIndex >= this.boss.stages.length) {
      this.status = 'boss_defeated';
      this.lastTickMs = null;
    } else if (this.status === 'playing') {
      this.status = 'stage_transition';
      this.lastTickMs = null;
    }
    return this.getSnapshot();
  }

  restart(): GameModeActionResult<BossSnapshot> {
    this.resetEncounterState('ready');
    return { accepted: true, snapshot: this.getSnapshot() };
  }

  tick(nowMs: number): BossSnapshot {
    if (this.status === 'playing' && this.lastTickMs !== null && Number.isFinite(nowMs)) {
      this.elapsedMs += Math.max(0, nowMs - this.lastTickMs);
      this.lastTickMs = nowMs;
    }
    return this.getSnapshot();
  }

  clearTransientFeedback(): void {
    this.blockedEffect = null;
    this.lastModifierViolation = null;
  }

  handleAction(action: BossAction): GameModeActionResult<BossSnapshot> {
    if (this.status === 'boss_defeated' || this.status === 'lost') {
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

    const stage = this.getCurrentStageConfig();
    if (!stage) {
      return { accepted: false, reason: 'invalid_state', snapshot: this.getSnapshot() };
    }

    if (action.type === 'hint') {
      const hint = findModifierAwareHint(
        this.tiles,
        this.currentLevel.size,
        stage.modifier,
        this.stageClears
      );
      if (!hint) {
        return { accepted: false, reason: 'no_hint_available', snapshot: this.getSnapshot() };
      }
      this.hintTileId = hint.id;
      this.hintsUsed += 1;
      this.lastOutcome = 'hint';
      this.lastModifierViolation = null;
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

      if (!path.clear) {
        this.mistakes += 1;
        this.lastOutcome = 'blocked';
        this.lastModifierViolation = null;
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

        if (this.boss.resourceKind === 'moves') {
          this.movesUsed += 1;
          if (this.movesUsed >= this.moveBudget) {
            this.status = 'lost';
            this.failureReason = 'out_of_moves';
            this.hintTileId = null;
            this.lastTickMs = null;
          }
        } else {
          this.lives = Math.max(0, this.lives - 1);
          if (this.lives === 0) {
            this.status = 'lost';
            this.failureReason = 'out_of_lives';
            this.hintTileId = null;
            this.lastTickMs = null;
          }
        }
        return { accepted: true, snapshot: this.getSnapshot() };
      }

      // Path is clear — verify Trickster modifier if active
      const modCheck = evaluateModifierConstraint(
        stage.modifier,
        tile,
        this.tiles,
        this.currentLevel.size,
        this.stageClears
      );

      if (!modCheck.allowed) {
        this.mistakes += 1;
        this.lastOutcome = 'modifier_blocked';
        this.lastModifierViolation = modCheck.violationMessage;
        this.blockedEffect = {
          tileId: tile.id,
          blockerId: tile.id,
          fromR: tile.r,
          fromC: tile.c,
          toR: tile.r,
          toC: tile.c,
        };
        if (this.boss.resourceKind === 'moves') {
          this.movesUsed += 1;
          if (this.movesUsed >= this.moveBudget) {
            this.status = 'lost';
            this.failureReason = 'out_of_moves';
            this.hintTileId = null;
            this.lastTickMs = null;
          }
        }
        return { accepted: true, snapshot: this.getSnapshot() };
      }

      // Valid clear!
      if (this.boss.resourceKind === 'moves') {
        this.movesUsed += 1;
      }
      tile.removed = true;
      this.stageClears += 1;
      this.arrowsCleared += 1;
      this.blockedEffect = null;
      this.lastModifierViolation = null;
      this.lastOutcome = 'cleared';
      if (this.hintTileId === tile.id) {
        this.hintTileId = null;
      }

      const remaining = this.tiles.reduce((acc, t) => acc + (t.removed ? 0 : 1), 0);
      if (remaining === 0) {
        this.completeCurrentStage();
      } else if (
        this.boss.resourceKind === 'moves' &&
        this.movesUsed >= this.moveBudget
      ) {
        this.status = 'lost';
        this.failureReason = 'out_of_moves';
        this.hintTileId = null;
        this.lastTickMs = null;
      }

      return { accepted: true, snapshot: this.getSnapshot() };
    } finally {
      this.inFlight = false;
    }
  }

  private completeCurrentStage(): void {
    if (!this.currentLevel) return;
    if (this.completedStageIndices.has(this.stageIndex)) return;

    this.completedStageIndices.add(this.stageIndex);
    this.stagesCleared += 1;

    const movesLeft = Math.max(0, this.moveBudget - this.movesUsed);
    const breakdown = calculateBossStageScore({
      bossId: this.boss.id,
      arrowCount: this.tiles.length,
      resourceKind: this.boss.resourceKind,
      resourceRemaining: this.boss.resourceKind === 'moves' ? movesLeft : this.lives,
    });

    this.score += breakdown.total;
    this.lastStageScore = breakdown.total;
    this.lastOutcome = 'stage_won';
    this.hintTileId = null;
    this.blockedEffect = null;
    this.lastModifierViolation = null;

    this.stageIndex += 1;
    if (this.stageIndex >= this.boss.stages.length) {
      this.defeatBonusScore = calculateBossDefeatBonus(this.boss.id);
      this.score += this.defeatBonusScore;
      this.status = 'boss_defeated';
      this.lastTickMs = null;
    } else {
      this.status = 'stage_transition';
      this.lastTickMs = null;
    }
  }

  getSnapshot(): BossSnapshot {
    const stage = this.getCurrentStageConfig();
    const level = this.currentLevel;
    const remainingArrows = this.tiles.reduce((acc, t) => acc + (t.removed ? 0 : 1), 0);
    const movesRemaining =
      this.boss.resourceKind === 'moves' ? Math.max(0, this.moveBudget - this.movesUsed) : 0;
    const activeModifierLabel =
      stage?.modifier && level
        ? getActiveModifierLabel(stage.modifier, this.tiles, level.size, this.stageClears)
        : '';

    return Object.freeze({
      modeId: 'boss_challenge',
      runId: this.runId,
      bossId: this.boss.id,
      bossName: this.boss.name,
      difficultyLabel: this.boss.difficultyLabel,
      resourceKind: this.boss.resourceKind,
      status: this.status,
      stageIndex: this.stageIndex,
      totalStages: this.boss.stages.length,
      stagesCleared: this.stagesCleared,
      stageLabel: stage?.label ?? 'Victory',
      currentLevelId: level?.id ?? stage?.levelId ?? null,
      boardSize: level?.size ?? 0,
      modifier: stage?.modifier ?? null,
      activeModifierLabel,
      lastModifierViolation: this.lastModifierViolation,
      movesUsed: this.movesUsed,
      moveBudget: this.moveBudget,
      movesRemaining,
      lives: this.lives,
      maxLives: this.boss.startingLives,
      stageClears: this.stageClears,
      totalArrows: this.tiles.length,
      remainingArrows,
      arrowsCleared: this.arrowsCleared,
      mistakes: this.mistakes,
      hintsUsed: this.hintsUsed,
      hintTileId: this.hintTileId,
      blockedEffect: freezeBlocked(this.blockedEffect),
      lastOutcome: this.lastOutcome,
      lastStageScore: this.lastStageScore,
      defeatBonusScore: this.defeatBonusScore,
      score: this.score,
      elapsedMs: this.elapsedMs,
      failureReason: this.failureReason,
      tiles: freezeTiles(this.tiles),
      validationRecords: Object.freeze(
        this.validationRecords.map((r) => Object.freeze({ ...r }))
      ),
      diagnostics: Object.freeze(this.diagnostics.map((d) => Object.freeze({ ...d }))),
    });
  }
}

export function createBossChallengeController(): BossChallengeController {
  return new BossChallengeController();
}
