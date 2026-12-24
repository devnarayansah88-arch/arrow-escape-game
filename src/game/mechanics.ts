import { CellCoord, Direction } from './types';

export const MECHANICS_SCHEMA_VERSION = 1;

export type MechanicType =
  | 'portal'
  | 'locked_arrow'
  | 'key'
  | 'switch'
  | 'gate'
  | 'direction_changer'
  | 'moving_blocker'
  | 'stage_transition';

export type DirectionTransform = 'cw90' | 'ccw90' | 'flip180' | 'set';
export type SwitchMode = 'toggle' | 'activate';
export type BlockerLoopMode = 'ping_pong' | 'wrap';
export type BlockerMovePhase = 'after_action' | 'after_clear';

export interface PortalDefinition {
  readonly id: string;
  readonly type: 'portal';
  readonly stageId: string;
  readonly r: number;
  readonly c: number;
  readonly pairId: string;
  readonly targetPortalId: string;
}

export interface KeyDefinition {
  readonly id: string;
  readonly type: 'key';
  readonly stageId: string;
  readonly r: number;
  readonly c: number;
  readonly keyId: string;
}

export interface LockedArrowDefinition {
  readonly id: string;
  readonly type: 'locked_arrow';
  readonly stageId: string;
  readonly tileId: string;
  readonly requiredKeyId: string;
}

export interface SwitchDefinition {
  readonly id: string;
  readonly type: 'switch';
  readonly stageId: string;
  readonly r: number;
  readonly c: number;
  readonly switchId: string;
  readonly targetGateIds: readonly string[];
  readonly mode: SwitchMode;
  readonly initialActive: boolean;
}

export interface GateDefinition {
  readonly id: string;
  readonly type: 'gate';
  readonly stageId: string;
  readonly r: number;
  readonly c: number;
  readonly gateId: string;
  readonly initialOpen: boolean;
  readonly controllerSwitchIds: readonly string[];
}

export interface DirectionChangerDefinition {
  readonly id: string;
  readonly type: 'direction_changer';
  readonly stageId: string;
  readonly r: number;
  readonly c: number;
  readonly transform: DirectionTransform;
  readonly setDir?: Direction;
}

export interface MovingBlockerDefinition {
  readonly id: string;
  readonly type: 'moving_blocker';
  readonly stageId: string;
  readonly blockerId: string;
  readonly path: readonly CellCoord[];
  readonly initialPathIndex: number;
  readonly initialStepSign: 1 | -1;
  readonly loopMode: BlockerLoopMode;
  readonly movePhase: BlockerMovePhase;
}

export interface StageTransitionDefinition {
  readonly id: string;
  readonly type: 'stage_transition';
  readonly fromStageId: string;
  readonly toStageId: string;
  readonly condition: 'clear_all_arrows';
  readonly carryKeys: boolean;
  readonly carrySwitches: boolean;
}

export type MechanicDefinition =
  | PortalDefinition
  | KeyDefinition
  | LockedArrowDefinition
  | SwitchDefinition
  | GateDefinition
  | DirectionChangerDefinition
  | MovingBlockerDefinition
  | StageTransitionDefinition;

export interface MechanicTile {
  readonly id: string;
  readonly stageId: string;
  readonly r: number;
  readonly c: number;
  readonly dir: Direction;
  readonly requiredKeyId?: string;
}

export interface MechanicStageConfig {
  readonly id: string;
  readonly size: number;
  readonly arrows: readonly MechanicTile[];
}

export type MechanicGoal =
  | { readonly type: 'clear_all_arrows' }
  | { readonly type: 'clear_stage_and_reach'; readonly targetStageId: string };

export interface MechanicLevelConfig {
  readonly schemaVersion: number;
  readonly id: string;
  readonly stages: readonly MechanicStageConfig[];
  readonly initialStageId: string;
  readonly goal: MechanicGoal;
  readonly mechanics: readonly MechanicDefinition[];
  readonly allowWaitTick?: boolean;
  readonly maxPortalHops?: number;
}

export interface BlockerRuntimeState {
  readonly pathIndex: number;
  readonly stepSign: 1 | -1;
}

export interface MechanicState {
  readonly schemaVersion: number;
  readonly stageId: string;
  readonly removedArrowIds: readonly string[];
  readonly ownedKeyIds: readonly string[];
  readonly switchStates: Readonly<Record<string, boolean>>;
  readonly gateStates: Readonly<Record<string, boolean>>;
  readonly blockerStates: Readonly<Record<string, BlockerRuntimeState>>;
  readonly stepCount: number;
  readonly completed: boolean;
}

export type MechanicAction =
  | { readonly type: 'tap_arrow'; readonly arrowId: string }
  | { readonly type: 'advance_stage' }
  | { readonly type: 'wait_tick' };

export type MechanicEvent =
  | { readonly type: 'arrow_cleared'; readonly arrowId: string; readonly stageId: string }
  | { readonly type: 'portal_used'; readonly fromPortalId: string; readonly toPortalId: string }
  | { readonly type: 'direction_changed'; readonly changerId: string; readonly from: Direction; readonly to: Direction }
  | { readonly type: 'key_collected'; readonly keyId: string }
  | { readonly type: 'switch_triggered'; readonly switchId: string; readonly active: boolean }
  | { readonly type: 'gate_changed'; readonly gateId: string; readonly open: boolean }
  | { readonly type: 'blocker_moved'; readonly blockerId: string; readonly fromIndex: number; readonly toIndex: number }
  | { readonly type: 'blocker_reversed'; readonly blockerId: string; readonly atIndex: number }
  | { readonly type: 'stage_changed'; readonly fromStageId: string; readonly toStageId: string }
  | { readonly type: 'goal_completed' };

export type MechanicInvalidReason =
  | 'level_completed'
  | 'invalid_stage'
  | 'arrow_not_found'
  | 'arrow_removed'
  | 'arrow_locked'
  | 'blocked_by_arrow'
  | 'blocked_by_gate'
  | 'blocked_by_blocker'
  | 'portal_cycle'
  | 'ray_cycle'
  | 'invalid_direction'
  | 'transition_not_available'
  | 'transition_condition_unmet'
  | 'wait_not_allowed'
  | 'invalid_config';

export type MechanicTransition =
  | { readonly ok: true; readonly nextState: MechanicState; readonly events: readonly MechanicEvent[] }
  | { readonly ok: false; readonly reason: MechanicInvalidReason; readonly message: string };

export interface MechanicValidationResult {
  readonly ok: boolean;
  readonly errors: string[];
}

export type MechanicSolverStatus = 'solved' | 'unsolvable' | 'limit_reached' | 'invalid_config';

export interface MechanicSolution {
  readonly status: MechanicSolverStatus;
  readonly actions: MechanicAction[];
  readonly exploredStates: number;
  readonly maxQueueSize: number;
  readonly elapsedMs: number;
  readonly depth: number;
  readonly errors?: string[];
}

export function isValidDirection(dir: unknown): dir is Direction {
  return dir === Direction.Up || dir === Direction.Right || dir === Direction.Down || dir === Direction.Left;
}

function inBounds(size: number, r: number, c: number): boolean {
  return Number.isInteger(r) && Number.isInteger(c) && r >= 0 && c >= 0 && r < size && c < size;
}

function coordKey(stageId: string, r: number, c: number): string {
  return `${stageId}:${r},${c}`;
}

/**
 * Validates a MechanicLevelConfig thoroughly before simulation or solving.
 * Rejects duplicate IDs, out-of-bounds coords, broken portal/key/switch/gate/stage refs,
 * invalid directions, overlapping initial cells, and contradictory configurations.
 */
export function validateMechanicLevelConfig(config: MechanicLevelConfig): MechanicValidationResult {
  const errors: string[] = [];

  if (!config || typeof config !== 'object') {
    return { ok: false, errors: ['Config must be an object'] };
  }
  if (config.schemaVersion !== MECHANICS_SCHEMA_VERSION) {
    errors.push(
      `Unsupported mechanics schemaVersion=${String(config.schemaVersion)} (expected ${MECHANICS_SCHEMA_VERSION})`
    );
  }
  if (!config.id || typeof config.id !== 'string') {
    errors.push('Config id must be a non-empty string');
  }
  if (!Array.isArray(config.stages) || config.stages.length === 0) {
    return { ok: false, errors: [...errors, 'Config must define at least one stage'] };
  }
  if (config.maxPortalHops !== undefined && (!Number.isInteger(config.maxPortalHops) || config.maxPortalHops < 1)) {
    errors.push('maxPortalHops must be a positive integer');
  }

  const stageMap = new Map<string, MechanicStageConfig>();
  const arrowMap = new Map<string, MechanicTile>();
  const arrowCoords = new Set<string>();

  for (const stage of config.stages) {
    if (!stage.id || stageMap.has(stage.id)) {
      errors.push(`Duplicate or empty stage id: ${String(stage.id)}`);
      continue;
    }
    if (!Number.isInteger(stage.size) || stage.size < 2 || stage.size > 12) {
      errors.push(`Stage ${stage.id} has invalid size ${String(stage.size)} (expected 2..12)`);
    }
    stageMap.set(stage.id, stage);

    for (const arrow of stage.arrows) {
      if (!arrow.id || arrowMap.has(arrow.id)) {
        errors.push(`Duplicate or empty arrow id: ${String(arrow.id)}`);
      }
      if (arrow.stageId !== stage.id) {
        errors.push(`Arrow ${arrow.id} stageId=${arrow.stageId} does not match containing stage ${stage.id}`);
      }
      if (!inBounds(stage.size, arrow.r, arrow.c)) {
        errors.push(`Arrow ${arrow.id} out of bounds at (${arrow.r},${arrow.c})`);
      }
      if (!isValidDirection(arrow.dir)) {
        errors.push(`Arrow ${arrow.id} has invalid direction: ${String(arrow.dir)}`);
      }
      const ck = coordKey(stage.id, arrow.r, arrow.c);
      if (arrowCoords.has(ck)) {
        errors.push(`Overlapping arrows at ${ck}`);
      }
      arrowCoords.add(ck);
      arrowMap.set(arrow.id, arrow);
    }
  }

  if (!stageMap.has(config.initialStageId)) {
    errors.push(`initialStageId '${config.initialStageId}' does not exist`);
  }
  if (config.goal.type === 'clear_stage_and_reach' && !stageMap.has(config.goal.targetStageId)) {
    errors.push(`Goal targetStageId '${config.goal.targetStageId}' does not exist`);
  }

  const seenDefIds = new Set<string>();
  const portals: PortalDefinition[] = [];
  const keys = new Map<string, KeyDefinition>();
  const switches = new Map<string, SwitchDefinition>();
  const gates = new Map<string, GateDefinition>();
  const lockedArrows: LockedArrowDefinition[] = [];
  const blockerInitialCoords = new Set<string>();
  const blockerIds = new Set<string>();
  const transitionsFrom = new Set<string>();
  const staticMechanicCoords = new Map<string, string>();

  const claimStaticCell = (stageId: string, r: number, c: number, defId: string) => {
    const ck = coordKey(stageId, r, c);
    if (staticMechanicCoords.has(ck)) {
      errors.push(`Multiple floor/static mechanics share cell ${ck}: ${staticMechanicCoords.get(ck)} & ${defId}`);
    } else {
      staticMechanicCoords.set(ck, defId);
    }
  };

  for (const m of config.mechanics) {
    if (!m.id || seenDefIds.has(m.id)) {
      errors.push(`Duplicate or empty mechanic id: ${String(m.id)}`);
    }
    seenDefIds.add(m.id);

    switch (m.type) {
      case 'portal': {
        const st = stageMap.get(m.stageId);
        if (!st) errors.push(`Portal ${m.id} references unknown stage '${m.stageId}'`);
        else if (!inBounds(st.size, m.r, m.c)) errors.push(`Portal ${m.id} out of bounds at (${m.r},${m.c})`);
        if (!m.pairId) errors.push(`Portal ${m.id} missing pairId`);
        if (m.targetPortalId === m.id) errors.push(`Portal ${m.id} cannot target itself`);
        claimStaticCell(m.stageId, m.r, m.c, m.id);
        portals.push(m);
        break;
      }
      case 'key': {
        const st = stageMap.get(m.stageId);
        if (!st) errors.push(`Key ${m.id} references unknown stage '${m.stageId}'`);
        else if (!inBounds(st.size, m.r, m.c)) errors.push(`Key ${m.id} out of bounds at (${m.r},${m.c})`);
        if (!m.keyId) errors.push(`Key ${m.id} missing keyId`);
        if (keys.has(m.keyId)) errors.push(`Duplicate keyId '${m.keyId}'`);
        keys.set(m.keyId, m);
        claimStaticCell(m.stageId, m.r, m.c, m.id);
        break;
      }
      case 'locked_arrow': {
        const arrow = arrowMap.get(m.tileId);
        if (!arrow) errors.push(`LockedArrow ${m.id} references unknown tileId '${m.tileId}'`);
        else if (arrow.stageId !== m.stageId) {
          errors.push(`LockedArrow ${m.id} stageId '${m.stageId}' mismatches arrow stage '${arrow.stageId}'`);
        }
        lockedArrows.push(m);
        break;
      }
      case 'switch': {
        const st = stageMap.get(m.stageId);
        if (!st) errors.push(`Switch ${m.id} references unknown stage '${m.stageId}'`);
        else if (!inBounds(st.size, m.r, m.c)) errors.push(`Switch ${m.id} out of bounds at (${m.r},${m.c})`);
        if (!m.switchId || switches.has(m.switchId)) errors.push(`Duplicate or empty switchId '${m.switchId}'`);
        if (m.mode !== 'toggle' && m.mode !== 'activate') errors.push(`Switch ${m.id} invalid mode '${String(m.mode)}'`);
        switches.set(m.switchId, m);
        claimStaticCell(m.stageId, m.r, m.c, m.id);
        break;
      }
      case 'gate': {
        const st = stageMap.get(m.stageId);
        if (!st) errors.push(`Gate ${m.id} references unknown stage '${m.stageId}'`);
        else if (!inBounds(st.size, m.r, m.c)) errors.push(`Gate ${m.id} out of bounds at (${m.r},${m.c})`);
        if (!m.gateId || gates.has(m.gateId)) errors.push(`Duplicate or empty gateId '${m.gateId}'`);
        gates.set(m.gateId, m);
        claimStaticCell(m.stageId, m.r, m.c, m.id);
        break;
      }
      case 'direction_changer': {
        const st = stageMap.get(m.stageId);
        if (!st) errors.push(`DirectionChanger ${m.id} references unknown stage '${m.stageId}'`);
        else if (!inBounds(st.size, m.r, m.c)) errors.push(`DirectionChanger ${m.id} out of bounds at (${m.r},${m.c})`);
        if (m.transform === 'set' && !isValidDirection(m.setDir)) {
          errors.push(`DirectionChanger ${m.id} with transform='set' has invalid setDir: ${String(m.setDir)}`);
        }
        claimStaticCell(m.stageId, m.r, m.c, m.id);
        break;
      }
      case 'moving_blocker': {
        const st = stageMap.get(m.stageId);
        if (!st) errors.push(`MovingBlocker ${m.id} references unknown stage '${m.stageId}'`);
        if (!m.blockerId || blockerIds.has(m.blockerId)) errors.push(`Duplicate or empty blockerId '${m.blockerId}'`);
        blockerIds.add(m.blockerId);
        if (!Array.isArray(m.path) || m.path.length === 0) {
          errors.push(`MovingBlocker ${m.id} must have a non-empty path`);
        } else {
          if (m.initialPathIndex < 0 || m.initialPathIndex >= m.path.length || !Number.isInteger(m.initialPathIndex)) {
            errors.push(`MovingBlocker ${m.id} initialPathIndex ${m.initialPathIndex} out of path bounds`);
          } else {
            const start = m.path[m.initialPathIndex];
            const startKey = coordKey(m.stageId, start.r, start.c);
            if (blockerInitialCoords.has(startKey)) {
              errors.push(`Multiple moving blockers start at ${startKey}`);
            }
            if (arrowCoords.has(startKey)) {
              errors.push(`MovingBlocker ${m.id} starts on an arrow cell ${startKey}`);
            }
            blockerInitialCoords.add(startKey);
          }
          if (st) {
            for (const pt of m.path) {
              if (!inBounds(st.size, pt.r, pt.c)) {
                errors.push(`MovingBlocker ${m.id} path point (${pt.r},${pt.c}) out of bounds`);
              }
            }
          }
        }
        if (m.initialStepSign !== 1 && m.initialStepSign !== -1) {
          errors.push(`MovingBlocker ${m.id} initialStepSign must be 1 or -1`);
        }
        break;
      }
      case 'stage_transition': {
        if (!stageMap.has(m.fromStageId)) {
          errors.push(`StageTransition ${m.id} references unknown fromStageId '${m.fromStageId}'`);
        }
        if (!stageMap.has(m.toStageId)) {
          errors.push(`StageTransition ${m.id} references unknown toStageId '${m.toStageId}'`);
        }
        if (m.fromStageId === m.toStageId) {
          errors.push(`StageTransition ${m.id} cannot transition from stage '${m.fromStageId}' to itself`);
        }
        if (transitionsFrom.has(m.fromStageId)) {
          errors.push(`Duplicate outgoing StageTransition from stage '${m.fromStageId}'`);
        }
        transitionsFrom.add(m.fromStageId);
        break;
      }
    }
  }

  // Validate portal symmetry and pairing
  const portalById = new Map(portals.map((p) => [p.id, p]));
  const pairGroups = new Map<string, PortalDefinition[]>();
  for (const p of portals) {
    const group = pairGroups.get(p.pairId) ?? [];
    group.push(p);
    pairGroups.set(p.pairId, group);

    const target = portalById.get(p.targetPortalId);
    if (!target) {
      errors.push(`Portal ${p.id} references missing targetPortalId '${p.targetPortalId}'`);
    } else {
      if (target.targetPortalId !== p.id) {
        errors.push(`Portal pair asymmetry: ${p.id} -> ${target.id}, but ${target.id} -> ${target.targetPortalId}`);
      }
      if (target.pairId !== p.pairId) {
        errors.push(`Portal pair mismatch: ${p.id} (${p.pairId}) <-> ${target.id} (${target.pairId})`);
      }
      if (target.stageId !== p.stageId) {
        errors.push(`Portal ${p.id} and target ${target.id} must be in the same stage`);
      }
    }
  }
  for (const [pairId, group] of pairGroups.entries()) {
    if (group.length !== 2) {
      errors.push(`Portal pair '${pairId}' must contain exactly 2 portals (found ${group.length})`);
    }
  }

  // Validate key references (both on LockedArrowDefinition and inline MechanicTile.requiredKeyId)
  for (const la of lockedArrows) {
    if (!keys.has(la.requiredKeyId)) {
      errors.push(`LockedArrow ${la.id} references missing keyId '${la.requiredKeyId}'`);
    }
  }
  for (const arrow of arrowMap.values()) {
    if (arrow.requiredKeyId !== undefined && !keys.has(arrow.requiredKeyId)) {
      errors.push(`Arrow ${arrow.id} references missing requiredKeyId '${arrow.requiredKeyId}'`);
    }
  }

  // Validate switch <-> gate cross-references
  for (const sw of switches.values()) {
    for (const gId of sw.targetGateIds) {
      const gate = gates.get(gId);
      if (!gate) {
        errors.push(`Switch ${sw.switchId} references missing gateId '${gId}'`);
      }
    }
  }
  for (const gate of gates.values()) {
    for (const swId of gate.controllerSwitchIds) {
      const sw = switches.get(swId);
      if (!sw) {
        errors.push(`Gate ${gate.gateId} references missing controller switchId '${swId}'`);
      } else if (!sw.targetGateIds.includes(gate.gateId)) {
        errors.push(`Gate ${gate.gateId} lists switch '${swId}', which does not target it`);
      }
    }
  }

  return { ok: errors.length === 0, errors };
}
