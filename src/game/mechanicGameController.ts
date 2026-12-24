import {
  MECHANICS_SCHEMA_VERSION,
  MechanicAction,
  MechanicDefinition,
  MechanicEvent,
  MechanicInvalidReason,
  MechanicLevelConfig,
  MechanicStageConfig,
  MechanicState,
  MechanicTransition,
  MechanicType,
  StageTransitionDefinition,
} from './mechanics';
import {
  applyMechanicAction,
  cloneMechanicState,
  createInitialMechanicState,
} from './mechanicRuntime';
import { getMechanicHint, MechanicHintResult } from './mechanicSolver';
import { Direction } from './types';

export type MechanicGameStatus = 'playing' | 'paused' | 'stage_clear' | 'completed';

export interface MechanicLevelInput {
  readonly id: number;
  readonly name: string;
  readonly tierLabel: string;
  readonly boardSummary: string;
  readonly tutorial?: string;
  readonly config: MechanicLevelConfig;
  readonly expectedMinMoves?: number;
}

export interface MechanicTutorialTip {
  readonly id: string;
  readonly mechanicType?: MechanicType;
  readonly title: string;
  readonly message: string;
}

export interface MechanicActiveHint {
  readonly action: MechanicAction;
  readonly explanation: string;
  readonly arrowId: string | null;
  readonly remainingSteps: number;
}

export interface MechanicErrorFeedback {
  readonly reason: MechanicInvalidReason;
  readonly message: string;
  readonly arrowId?: string;
  readonly timestamp: number;
}

export interface MechanicFeedbackBanner {
  readonly id: number;
  readonly kind: 'event' | 'error' | 'stage' | 'hint' | 'complete';
  readonly message: string;
}

export interface MechanicStageProgressItem {
  readonly id: string;
  readonly index: number;
  readonly label: string;
  readonly size: number;
  readonly remainingArrows: number;
  readonly totalArrows: number;
  readonly status: 'pending' | 'active' | 'cleared';
}

export interface MechanicGameSnapshot {
  readonly levelId: number;
  readonly levelName: string;
  readonly tierLabel: string;
  readonly boardSummary: string;
  readonly tutorial?: string;
  readonly expectedMinMoves?: number;
  readonly status: MechanicGameStatus;
  readonly config: MechanicLevelConfig;
  readonly state: MechanicState;
  readonly currentStage: MechanicStageConfig;
  readonly currentStageIndex: number;
  readonly totalStages: number;
  readonly stagesProgress: readonly MechanicStageProgressItem[];
  readonly remainingArrowsInStage: number;
  readonly totalArrowsInStage: number;
  readonly stageMechanicTypes: readonly MechanicType[];
  readonly outgoingTransition: StageTransitionDefinition | null;
  readonly canWaitTick: boolean;
  readonly canAdvanceStage: boolean;
  readonly activeHint: MechanicActiveHint | null;
  readonly lastEvents: readonly MechanicEvent[];
  readonly lastError: MechanicErrorFeedback | null;
  readonly feedback: MechanicFeedbackBanner | null;
  readonly activeTutorialTip: MechanicTutorialTip | null;
  readonly seenMechanics: readonly MechanicType[];
  readonly actionSequence: number;
  readonly invalidAttempts: number;
  readonly hintsUsed: number;
}

export const MECHANIC_TUTORIALS: Readonly<Record<MechanicType, { title: string; shortTip: string }>> = {
  portal: {
    title: 'Portals',
    shortTip: 'A clear arrow entering a portal warps out of its matching pair in the same direction.',
  },
  key: {
    title: 'Keys',
    shortTip: 'Pass a clear arrow through a key tile to collect it and unlock matching arrows.',
  },
  locked_arrow: {
    title: 'Locked Arrow',
    shortTip: 'Locked arrows cannot move until you collect the matching key first.',
  },
  switch: {
    title: 'Switches',
    shortTip: 'Clearing an arrow across a switch flips linked gates ON or OFF.',
  },
  gate: {
    title: 'Gates',
    shortTip: 'Closed gates block arrows. Trigger their linked switch to open the barrier.',
  },
  direction_changer: {
    title: 'Direction Changers',
    shortTip: 'A ray hitting this tile rotates or redirects immediately before continuing.',
  },
  moving_blocker: {
    title: 'Moving Blockers',
    shortTip: 'Blockers shift along their marked path after moves. Use Wait Tick when available to time your shot.',
  },
  stage_transition: {
    title: 'Multi-Stage Level',
    shortTip: 'Clear every arrow in the current stage, then advance. Carried keys and switches follow the badge shown.',
  },
};

const DIR_LABELS: Readonly<Record<Direction, string>> = {
  [Direction.Up]: 'Up',
  [Direction.Right]: 'Right',
  [Direction.Down]: 'Down',
  [Direction.Left]: 'Left',
};

function deepCloneMechanicDef(def: MechanicDefinition): MechanicDefinition {
  switch (def.type) {
    case 'switch':
      return { ...def, targetGateIds: [...def.targetGateIds] };
    case 'gate':
      return { ...def, controllerSwitchIds: [...def.controllerSwitchIds] };
    case 'moving_blocker':
      return { ...def, path: def.path.map((pt) => ({ r: pt.r, c: pt.c })) };
    default:
      return { ...def };
  }
}

export function deepCloneMechanicConfig(config: MechanicLevelConfig): MechanicLevelConfig {
  return {
    schemaVersion: config.schemaVersion ?? MECHANICS_SCHEMA_VERSION,
    id: config.id,
    stages: config.stages.map((stage) => ({
      id: stage.id,
      size: stage.size,
      arrows: stage.arrows.map((a) => ({ ...a })),
    })),
    initialStageId: config.initialStageId,
    goal:
      config.goal.type === 'clear_stage_and_reach'
        ? { type: 'clear_stage_and_reach', targetStageId: config.goal.targetStageId }
        : { type: 'clear_all_arrows' },
    mechanics: config.mechanics.map(deepCloneMechanicDef),
    ...(config.allowWaitTick !== undefined ? { allowWaitTick: config.allowWaitTick } : {}),
    ...(config.maxPortalHops !== undefined ? { maxPortalHops: config.maxPortalHops } : {}),
  };
}

export function formatInvalidMoveFeedback(reason: MechanicInvalidReason, fallback: string): string {
  switch (reason) {
    case 'arrow_locked':
      return 'Locked arrow — collect its matching key first.';
    case 'blocked_by_arrow':
      return 'Path blocked by another arrow. Clear the blocker first.';
    case 'blocked_by_gate':
      return 'Path blocked by a closed gate. Trigger its switch to open it.';
    case 'blocked_by_blocker':
      return 'Path blocked by a moving blocker. Wait a tick or move another arrow.';
    case 'portal_cycle':
      return 'That path loops endlessly between portals.';
    case 'ray_cycle':
      return 'That redirect causes an infinite loop.';
    case 'wait_not_allowed':
      return 'Wait Tick is not available on this stage.';
    case 'transition_condition_unmet':
      return 'Clear all remaining arrows in this stage before advancing.';
    case 'transition_not_available':
      return 'No next stage transition exists from this stage.';
    case 'level_completed':
      return 'Level is already complete.';
    default:
      return fallback;
  }
}

export function formatMechanicFeedback(events: readonly MechanicEvent[]): string | null {
  if (events.length === 0) return null;
  const parts: string[] = [];

  for (const ev of events) {
    switch (ev.type) {
      case 'portal_used':
        parts.push('Warped through a portal pair');
        break;
      case 'direction_changed':
        parts.push(`Redirected ${DIR_LABELS[ev.from]} → ${DIR_LABELS[ev.to]}`);
        break;
      case 'key_collected':
        parts.push(`Collected key ${ev.keyId.toUpperCase()}`);
        break;
      case 'switch_triggered':
        parts.push(`Switch ${ev.switchId} turned ${ev.active ? 'ON' : 'OFF'}`);
        break;
      case 'gate_changed':
        parts.push(`Gate ${ev.gateId} ${ev.open ? 'opened' : 'closed'}`);
        break;
      case 'blocker_moved':
        parts.push('Moving blocker shifted');
        break;
      case 'blocker_reversed':
        parts.push('Moving blocker reversed direction');
        break;
      case 'stage_changed':
        parts.push(`Entered stage ${ev.toStageId}`);
        break;
      case 'goal_completed':
        parts.push('All stages cleared!');
        break;
      case 'arrow_cleared':
        break;
    }
  }

  if (parts.length === 0) {
    return 'Arrow cleared.';
  }
  const unique = Array.from(new Set(parts));
  return unique.join(' · ');
}

function getStageMechanicTypes(config: MechanicLevelConfig, stageId: string): MechanicType[] {
  const found = new Set<MechanicType>();
  for (const m of config.mechanics) {
    if (m.type === 'stage_transition') {
      if (m.fromStageId === stageId) found.add('stage_transition');
      continue;
    }
    if (m.stageId === stageId) {
      found.add(m.type);
    }
  }
  return Array.from(found);
}

function getOutgoingTransition(
  config: MechanicLevelConfig,
  stageId: string
): StageTransitionDefinition | null {
  for (const m of config.mechanics) {
    if (m.type === 'stage_transition' && m.fromStageId === stageId) {
      return m;
    }
  }
  return null;
}

export interface MechanicGameControllerOptions {
  readonly seenMechanics?: readonly MechanicType[];
  readonly duplicateTapGuardMs?: number;
}

export type MechanicSnapshotListener = (snapshot: MechanicGameSnapshot) => void;

/**
 * Isolated gameplay controller for World 4+ mechanic levels.
 * Keeps immutable runtime state backed strictly by mechanicRuntime.ts and
 * solver hints backed strictly by mechanicSolver.ts.
 * Never touches classic GameBoard, classic save data, or prototype definitions.
 */
export class MechanicGameController {
  private readonly levelMeta: Omit<MechanicLevelInput, 'config'>;
  private readonly config: MechanicLevelConfig;
  private readonly listeners = new Set<MechanicSnapshotListener>();
  private readonly seenMechanics = new Set<MechanicType>();
  private readonly duplicateTapGuardMs: number;

  private state: MechanicState;
  private status: MechanicGameStatus = 'playing';
  private activeHint: MechanicActiveHint | null = null;
  private lastEvents: readonly MechanicEvent[] = [];
  private lastError: MechanicErrorFeedback | null = null;
  private feedback: MechanicFeedbackBanner | null = null;
  private activeTutorialTip: MechanicTutorialTip | null = null;
  private feedbackCounter = 0;
  private actionSequence = 0;
  private invalidAttempts = 0;
  private hintsUsed = 0;
  private inFlight = false;
  private lastActionTimestamp = 0;
  private lastActionSignature = '';

  constructor(level: MechanicLevelInput, options: MechanicGameControllerOptions = {}) {
    this.levelMeta = {
      id: level.id,
      name: level.name,
      tierLabel: level.tierLabel,
      boardSummary: level.boardSummary,
      ...(level.tutorial ? { tutorial: level.tutorial } : {}),
      ...(level.expectedMinMoves !== undefined ? { expectedMinMoves: level.expectedMinMoves } : {}),
    };
    this.config = deepCloneMechanicConfig(level.config);
    this.duplicateTapGuardMs = Math.max(0, options.duplicateTapGuardMs ?? 0);
    if (options.seenMechanics) {
      for (const t of options.seenMechanics) this.seenMechanics.add(t);
    }
    this.state = createInitialMechanicState(this.config);
    this.seedInitialTutorialTip();
  }

  private seedInitialTutorialTip(): void {
    const stageTypes = getStageMechanicTypes(this.config, this.state.stageId);
    const firstNew = stageTypes.find((t) => !this.seenMechanics.has(t));
    if (firstNew) {
      const copy = MECHANIC_TUTORIALS[firstNew];
      this.activeTutorialTip = {
        id: `mech_${firstNew}`,
        mechanicType: firstNew,
        title: copy.title,
        message: copy.shortTip,
      };
      this.seenMechanics.add(firstNew);
      return;
    }
    if (this.levelMeta.tutorial) {
      this.activeTutorialTip = {
        id: `level_${this.levelMeta.id}`,
        title: `Level ${this.levelMeta.id}`,
        message: this.levelMeta.tutorial,
      };
      return;
    }
    this.activeTutorialTip = null;
  }

  private nextFeedback(kind: MechanicFeedbackBanner['kind'], message: string): MechanicFeedbackBanner {
    this.feedbackCounter += 1;
    return { id: this.feedbackCounter, kind, message };
  }

  private emit(): void {
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }

  public subscribe(listener: MechanicSnapshotListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private getCurrentStage(): MechanicStageConfig {
    return (
      this.config.stages.find((s) => s.id === this.state.stageId) ?? this.config.stages[0]
    );
  }

  private buildSnapshot(): MechanicGameSnapshot {
    const currentStage = this.getCurrentStage();
    const currentStageIndex = Math.max(
      0,
      this.config.stages.findIndex((s) => s.id === currentStage.id)
    );
    const removedSet = new Set(this.state.removedArrowIds);

    const stagesProgress: MechanicStageProgressItem[] = this.config.stages.map((st, idx) => {
      const remainingArrows = st.arrows.filter((a) => !removedSet.has(a.id)).length;
      const status: MechanicStageProgressItem['status'] =
        idx < currentStageIndex || (st.id === currentStage.id && this.state.completed)
          ? 'cleared'
          : idx === currentStageIndex
            ? 'active'
            : 'pending';
      return {
        id: st.id,
        index: idx,
        label: `Stage ${idx + 1}`,
        size: st.size,
        remainingArrows,
        totalArrows: st.arrows.length,
        status,
      };
    });

    const remainingArrowsInStage = currentStage.arrows.filter(
      (a) => !removedSet.has(a.id)
    ).length;
    const outgoingTransition = getOutgoingTransition(this.config, currentStage.id);
    const canWaitTick =
      this.status === 'playing' &&
      !this.state.completed &&
      Boolean(this.config.allowWaitTick) &&
      this.config.mechanics.some(
        (m) =>
          m.type === 'moving_blocker' &&
          m.stageId === currentStage.id &&
          m.movePhase === 'after_action'
      );
    const canAdvanceStage =
      !this.state.completed &&
      this.status !== 'paused' &&
      outgoingTransition !== null &&
      remainingArrowsInStage === 0;

    return {
      levelId: this.levelMeta.id,
      levelName: this.levelMeta.name,
      tierLabel: this.levelMeta.tierLabel,
      boardSummary: this.levelMeta.boardSummary,
      ...(this.levelMeta.tutorial ? { tutorial: this.levelMeta.tutorial } : {}),
      ...(this.levelMeta.expectedMinMoves !== undefined
        ? { expectedMinMoves: this.levelMeta.expectedMinMoves }
        : {}),
      status: this.status,
      config: deepCloneMechanicConfig(this.config),
      state: cloneMechanicState(this.state),
      currentStage: {
        id: currentStage.id,
        size: currentStage.size,
        arrows: currentStage.arrows.map((a) => ({ ...a })),
      },
      currentStageIndex,
      totalStages: this.config.stages.length,
      stagesProgress,
      remainingArrowsInStage,
      totalArrowsInStage: currentStage.arrows.length,
      stageMechanicTypes: getStageMechanicTypes(this.config, currentStage.id),
      outgoingTransition: outgoingTransition ? { ...outgoingTransition } : null,
      canWaitTick,
      canAdvanceStage,
      activeHint: this.activeHint
        ? { ...this.activeHint, action: { ...this.activeHint.action } }
        : null,
      lastEvents: this.lastEvents.map((ev) => ({ ...ev })),
      lastError: this.lastError ? { ...this.lastError } : null,
      feedback: this.feedback ? { ...this.feedback } : null,
      activeTutorialTip: this.activeTutorialTip ? { ...this.activeTutorialTip } : null,
      seenMechanics: Array.from(this.seenMechanics),
      actionSequence: this.actionSequence,
      invalidAttempts: this.invalidAttempts,
      hintsUsed: this.hintsUsed,
    };
  }

  public getSnapshot(): MechanicGameSnapshot {
    return this.buildSnapshot();
  }

  private executeAction(action: MechanicAction): MechanicTransition {
    if (this.inFlight) {
      return {
        ok: false,
        reason: 'invalid_config',
        message: 'Previous action is still processing.',
      };
    }
    if (this.status === 'paused') {
      return {
        ok: false,
        reason: 'invalid_config',
        message: 'Game is paused.',
      };
    }
    if (this.state.completed) {
      return {
        ok: false,
        reason: 'level_completed',
        message: 'Level is already completed.',
      };
    }

    const signature =
      action.type === 'tap_arrow' ? `tap:${action.arrowId}` : action.type;
    const now = Date.now();
    if (
      this.duplicateTapGuardMs > 0 &&
      signature === this.lastActionSignature &&
      now - this.lastActionTimestamp < this.duplicateTapGuardMs
    ) {
      return {
        ok: false,
        reason: 'invalid_config',
        message: 'Duplicate tap ignored.',
      };
    }

    this.inFlight = true;
    try {
      const transition = applyMechanicAction(this.config, this.state, action);
      this.lastActionSignature = signature;
      this.lastActionTimestamp = now;

      if (!transition.ok) {
        this.invalidAttempts += 1;
        const msg = formatInvalidMoveFeedback(transition.reason, transition.message);
        this.lastError = {
          reason: transition.reason,
          message: msg,
          ...(action.type === 'tap_arrow' ? { arrowId: action.arrowId } : {}),
          timestamp: now,
        };
        this.feedback = this.nextFeedback('error', msg);
        this.emit();
        return transition;
      }

      this.state = cloneMechanicState(transition.nextState);
      this.actionSequence += 1;
      this.lastEvents = transition.events;
      this.lastError = null;
      this.activeHint = null;

      // Update status cleanly from runtime state & outgoing transitions
      const nextStage = this.getCurrentStage();
      const removedSet = new Set(this.state.removedArrowIds);
      const remainingInStage = nextStage.arrows.filter((a) => !removedSet.has(a.id)).length;
      const outgoing = getOutgoingTransition(this.config, nextStage.id);

      if (this.state.completed) {
        this.status = 'completed';
        this.feedback = this.nextFeedback(
          'complete',
          `Level ${this.levelMeta.id} cleared in ${this.state.stepCount} moves.`
        );
      } else if (action.type === 'advance_stage') {
        this.status = 'playing';
        const prevTr = getOutgoingTransition(
          this.config,
          transition.events.find((e) => e.type === 'stage_changed')?.fromStageId ?? ''
        );
        const carrySummary = prevTr
          ? `Keys ${prevTr.carryKeys ? 'carried' : 'reset'} · Switches ${prevTr.carrySwitches ? 'carried' : 'reset'}`
          : '';
        this.feedback = this.nextFeedback(
          'stage',
          `Stage ${this.config.stages.findIndex((s) => s.id === this.state.stageId) + 1} of ${this.config.stages.length}${carrySummary ? ` · ${carrySummary}` : ''}`
        );
        this.seedInitialTutorialTip();
      } else if (outgoing && remainingInStage === 0) {
        this.status = 'stage_clear';
        const carrySummary = `Keys ${outgoing.carryKeys ? 'carry over' : 'reset'} · Switches ${outgoing.carrySwitches ? 'carry over' : 'reset'}`;
        this.feedback = this.nextFeedback('stage', `Stage cleared — advance to continue (${carrySummary}).`);
        if (!this.seenMechanics.has('stage_transition')) {
          this.seenMechanics.add('stage_transition');
          this.activeTutorialTip = {
            id: 'mech_stage_transition',
            mechanicType: 'stage_transition',
            title: MECHANIC_TUTORIALS.stage_transition.title,
            message: MECHANIC_TUTORIALS.stage_transition.shortTip,
          };
        }
      } else {
        this.status = 'playing';
        const eventText = formatMechanicFeedback(transition.events);
        this.feedback = eventText ? this.nextFeedback('event', eventText) : null;
      }

      this.emit();
      return transition;
    } finally {
      this.inFlight = false;
    }
  }

  public tapArrow(arrowId: string): MechanicTransition {
    return this.executeAction({ type: 'tap_arrow', arrowId });
  }

  public waitTick(): MechanicTransition {
    return this.executeAction({ type: 'wait_tick' });
  }

  public advanceStage(): MechanicTransition {
    return this.executeAction({ type: 'advance_stage' });
  }

  public requestHint(): MechanicHintResult {
    if (this.status === 'paused') {
      return {
        status: 'no_hint',
        reason: 'illegal_action',
        message: 'Resume the game to request a hint.',
        exploredStates: 0,
      };
    }
    const result = getMechanicHint(this.config, this.state);
    if (result.status === 'ok') {
      this.hintsUsed += 1;
      this.activeHint = {
        action: result.action,
        explanation: result.explanation,
        arrowId: result.action.type === 'tap_arrow' ? result.action.arrowId : null,
        remainingSteps: result.remainingSteps,
      };
      this.lastError = null;
      this.feedback = this.nextFeedback('hint', result.explanation);
    } else {
      this.activeHint = null;
      this.feedback = this.nextFeedback('error', result.message);
    }
    this.emit();
    return result;
  }

  public clearHint(): void {
    if (!this.activeHint) return;
    this.activeHint = null;
    this.emit();
  }

  public dismissFeedback(): void {
    if (!this.feedback && !this.lastError) return;
    this.feedback = null;
    this.lastError = null;
    this.emit();
  }

  public dismissTutorialTip(): void {
    if (!this.activeTutorialTip) return;
    this.activeTutorialTip = null;
    this.emit();
  }

  public restart(): MechanicGameSnapshot {
    this.state = createInitialMechanicState(this.config);
    this.status = 'playing';
    this.activeHint = null;
    this.lastEvents = [];
    this.lastError = null;
    this.feedback = null;
    this.actionSequence = 0;
    this.invalidAttempts = 0;
    this.hintsUsed = 0;
    this.lastActionSignature = '';
    this.lastActionTimestamp = 0;
    this.inFlight = false;
    this.seedInitialTutorialTip();
    this.emit();
    return this.getSnapshot();
  }

  public pause(): MechanicGameSnapshot {
    if (this.status === 'playing' || this.status === 'stage_clear') {
      this.status = 'paused';
      this.emit();
    }
    return this.getSnapshot();
  }

  public resume(): MechanicGameSnapshot {
    if (this.status === 'paused') {
      const currentStage = this.getCurrentStage();
      const removedSet = new Set(this.state.removedArrowIds);
      const remaining = currentStage.arrows.filter((a) => !removedSet.has(a.id)).length;
      const outgoing = getOutgoingTransition(this.config, currentStage.id);
      this.status = this.state.completed
        ? 'completed'
        : outgoing && remaining === 0
          ? 'stage_clear'
          : 'playing';
      this.emit();
    }
    return this.getSnapshot();
  }

  public togglePause(): MechanicGameSnapshot {
    return this.status === 'paused' ? this.resume() : this.pause();
  }
}

export function createMechanicGameController(
  level: MechanicLevelInput,
  options?: MechanicGameControllerOptions
): MechanicGameController {
  return new MechanicGameController(level, options);
}
