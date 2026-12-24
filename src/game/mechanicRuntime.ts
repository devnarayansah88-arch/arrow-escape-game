import {
  BlockerRuntimeState,
  DirectionChangerDefinition,
  DirectionTransform,
  GateDefinition,
  isValidDirection,
  KeyDefinition,
  LockedArrowDefinition,
  MECHANICS_SCHEMA_VERSION,
  MechanicAction,
  MechanicEvent,
  MechanicLevelConfig,
  MechanicStageConfig,
  MechanicState,
  MechanicTile,
  MechanicTransition,
  MovingBlockerDefinition,
  PortalDefinition,
  StageTransitionDefinition,
  SwitchDefinition,
} from './mechanics';
import { CellCoord, Direction } from './types';

const DEFAULT_MAX_PORTAL_HOPS = 8;
const DIR_STEP: Record<Direction, CellCoord> = {
  [Direction.Up]: { r: -1, c: 0 },
  [Direction.Right]: { r: 0, c: 1 },
  [Direction.Down]: { r: 1, c: 0 },
  [Direction.Left]: { r: 0, c: -1 },
};

/**
 * Deterministic Execution Order for simultaneous events in applyMechanicAction():
 *
 * For 'tap_arrow':
 *   1. Lock Check          — Verify arrow exists, is unremoved, and required key (if any) is owned.
 *   2. Pure Ray Trace      — Step cell-by-cell with (r, c, dir) cycle & portal-hop guards:
 *                            a) Unremoved arrow / closed gate / active moving blocker stops ray (action rejected).
 *                            b) Key cell queues key pickup.
 *                            c) Switch cell queues switch trigger in exact encounter order.
 *                            d) Direction changer transforms ray direction immediately.
 *                            e) Portal teleports ray to paired exit portal preserving ray direction.
 *   3. Arrow Removal       — Only committed after the ray cleanly exits the board.
 *   4. Key Ownership       — Commit queued key pickups (sorted unique IDs).
 *   5. Switches & Gates    — Apply queued switch triggers in encounter order:
 *                            'toggle' flips switch and toggles each target gate;
 *                            'activate' sets switch active (true) and opens each target gate (true).
 *   6. Moving Blockers     — Advance current-stage blockers with movePhase 'after_action' or 'after_clear'
 *                            in sorted blockerId order with deterministic collision resolution
 *                            (cannot enter unremoved arrows, closed gates, or occupied/claimed blocker cells).
 *   7. Goal Check          — Evaluate config.goal strictly against resulting state.
 *
 * For 'advance_stage':
 *   - Requires an explicit StageTransitionDefinition from current stage with condition met.
 *   - Never skips stages. Preserves keys/switches strictly according to carryKeys/carrySwitches.
 *
 * For 'wait_tick':
 *   - Allowed only when config.allowWaitTick === true and current stage has an 'after_action' blocker.
 *   - Executes Phase 6 + Phase 7 only.
 */

function sortUnique(ids: Iterable<string>): string[] {
  return Array.from(new Set(ids)).sort();
}

function getSortedRecord<T>(rec: Readonly<Record<string, T>>): Record<string, T> {
  const out: Record<string, T> = {};
  for (const k of Object.keys(rec).sort()) {
    out[k] = rec[k];
  }
  return out;
}

export function transformDirection(dir: Direction, transform: DirectionTransform, setDir?: Direction): Direction {
  switch (transform) {
    case 'cw90':
      return ((dir + 1) % 4) as Direction;
    case 'ccw90':
      return ((dir + 3) % 4) as Direction;
    case 'flip180':
      return ((dir + 2) % 4) as Direction;
    case 'set':
      if (!isValidDirection(setDir)) {
        throw new Error(`Invalid direction for transform='set': ${String(setDir)}`);
      }
      return setDir;
  }
}

function getStageById(config: MechanicLevelConfig, stageId: string): MechanicStageConfig | undefined {
  return config.stages.find((s) => s.id === stageId);
}

function getStageIndex(config: MechanicLevelConfig, stageId: string) {
  const portalsByCoord = new Map<string, PortalDefinition>();
  const portalById = new Map<string, PortalDefinition>();
  const keysByCoord = new Map<string, KeyDefinition>();
  const switchesByCoord = new Map<string, SwitchDefinition>();
  const gatesByCoord = new Map<string, GateDefinition>();
  const gatesById = new Map<string, GateDefinition>();
  const changersByCoord = new Map<string, DirectionChangerDefinition>();
  const blockers: MovingBlockerDefinition[] = [];
  const lockedKeyByArrowId = new Map<string, string>();
  let outgoingTransition: StageTransitionDefinition | null = null;

  for (const m of config.mechanics) {
    if (m.type === 'stage_transition') {
      if (m.fromStageId === stageId) outgoingTransition = m;
      continue;
    }
    if (m.stageId !== stageId) continue;

    switch (m.type) {
      case 'portal':
        portalsByCoord.set(`${m.r},${m.c}`, m);
        portalById.set(m.id, m);
        break;
      case 'key':
        keysByCoord.set(`${m.r},${m.c}`, m);
        break;
      case 'locked_arrow':
        lockedKeyByArrowId.set(m.tileId, m.requiredKeyId);
        break;
      case 'switch':
        switchesByCoord.set(`${m.r},${m.c}`, m);
        break;
      case 'gate':
        gatesByCoord.set(`${m.r},${m.c}`, m);
        gatesById.set(m.gateId, m);
        break;
      case 'direction_changer':
        changersByCoord.set(`${m.r},${m.c}`, m);
        break;
      case 'moving_blocker':
        blockers.push(m);
        break;
    }
  }

  blockers.sort((a, b) => a.blockerId.localeCompare(b.blockerId));

  return {
    portalsByCoord,
    portalById,
    keysByCoord,
    switchesByCoord,
    gatesByCoord,
    gatesById,
    changersByCoord,
    blockers,
    lockedKeyByArrowId,
    outgoingTransition,
  };
}

function getRequiredKeyForArrow(
  arrow: MechanicTile,
  lockedKeyByArrowId: Map<string, string>
): string | undefined {
  return arrow.requiredKeyId ?? lockedKeyByArrowId.get(arrow.id);
}

export function cloneMechanicState(state: MechanicState): MechanicState {
  const blockerStates: Record<string, BlockerRuntimeState> = {};
  for (const k of Object.keys(state.blockerStates).sort()) {
    const bs = state.blockerStates[k];
    blockerStates[k] = { pathIndex: bs.pathIndex, stepSign: bs.stepSign };
  }
  return {
    schemaVersion: state.schemaVersion,
    stageId: state.stageId,
    removedArrowIds: [...state.removedArrowIds].sort(),
    ownedKeyIds: [...state.ownedKeyIds].sort(),
    switchStates: getSortedRecord(state.switchStates),
    gateStates: getSortedRecord(state.gateStates),
    blockerStates,
    stepCount: state.stepCount,
    completed: state.completed,
  };
}

export function createInitialMechanicState(config: MechanicLevelConfig): MechanicState {
  const switchStates: Record<string, boolean> = {};
  const gateStates: Record<string, boolean> = {};
  const blockerStates: Record<string, BlockerRuntimeState> = {};

  for (const m of config.mechanics) {
    if (m.type === 'switch') {
      switchStates[m.switchId] = m.initialActive;
    } else if (m.type === 'gate') {
      gateStates[m.gateId] = m.initialOpen;
    } else if (m.type === 'moving_blocker') {
      blockerStates[m.blockerId] = {
        pathIndex: m.initialPathIndex,
        stepSign: m.initialStepSign,
      };
    }
  }

  return {
    schemaVersion: MECHANICS_SCHEMA_VERSION,
    stageId: config.initialStageId,
    removedArrowIds: [],
    ownedKeyIds: [],
    switchStates: getSortedRecord(switchStates),
    gateStates: getSortedRecord(gateStates),
    blockerStates: getSortedRecord(blockerStates),
    stepCount: 0,
    completed: false,
  };
}

/**
 * Canonical logical state key used by BFS visited set.
 * Includes ALL logically relevant mechanic state (stage, removed arrows, keys,
 * switches, gates, blocker positions & travel direction sign), while excluding stepCount.
 */
export function serializeMechanicLogicalState(state: MechanicState): string {
  const removed = [...state.removedArrowIds].sort().join(',');
  const keys = [...state.ownedKeyIds].sort().join(',');
  const switches = Object.keys(state.switchStates)
    .sort()
    .map((k) => `${k}:${state.switchStates[k] ? 1 : 0}`)
    .join(',');
  const gates = Object.keys(state.gateStates)
    .sort()
    .map((k) => `${k}:${state.gateStates[k] ? 1 : 0}`)
    .join(',');
  const blockers = Object.keys(state.blockerStates)
    .sort()
    .map((k) => {
      const b = state.blockerStates[k];
      return `${k}:${b.pathIndex},${b.stepSign}`;
    })
    .join(',');
  return `S=${state.stageId}|R=${removed}|K=${keys}|SW=${switches}|G=${gates}|B=${blockers}|C=${state.completed ? 1 : 0}`;
}

function countRemainingArrowsInStage(stage: MechanicStageConfig, removedSet: Set<string>): number {
  let count = 0;
  for (const a of stage.arrows) {
    if (!removedSet.has(a.id)) count++;
  }
  return count;
}

function evaluateGoalCompleted(
  config: MechanicLevelConfig,
  stage: MechanicStageConfig,
  removedSet: Set<string>,
  outgoingTransition: StageTransitionDefinition | null
): boolean {
  if (config.goal.type === 'clear_stage_and_reach') {
    return (
      stage.id === config.goal.targetStageId &&
      countRemainingArrowsInStage(stage, removedSet) === 0
    );
  }

  // 'clear_all_arrows': all arrows across every stage removed (and no outgoing transition pending)
  if (outgoingTransition) return false;
  for (const st of config.stages) {
    if (countRemainingArrowsInStage(st, removedSet) > 0) return false;
  }
  return true;
}

function advanceMovingBlockers(
  blockers: MovingBlockerDefinition[],
  stage: MechanicStageConfig,
  removedSet: Set<string>,
  gateStates: Record<string, boolean>,
  gatesByCoord: Map<string, GateDefinition>,
  prevBlockerStates: Record<string, BlockerRuntimeState>,
  events: MechanicEvent[]
): Record<string, BlockerRuntimeState> {
  const nextBlockerStates: Record<string, BlockerRuntimeState> = {};
  for (const k of Object.keys(prevBlockerStates).sort()) {
    nextBlockerStates[k] = { ...prevBlockerStates[k] };
  }

  if (blockers.length === 0) return nextBlockerStates;

  const arrowCoords = new Set<string>();
  for (const a of stage.arrows) {
    if (!removedSet.has(a.id)) arrowCoords.add(`${a.r},${a.c}`);
  }

  // Track occupied cells of all blockers currently in this stage
  const occupiedByBlocker = new Map<string, string>();
  for (const b of blockers) {
    const st = nextBlockerStates[b.blockerId];
    if (!st) continue;
    const pt = b.path[st.pathIndex];
    if (pt) occupiedByBlocker.set(`${pt.r},${pt.c}`, b.blockerId);
  }

  // Deterministic sequential resolution in sorted blockerId order
  for (const b of blockers) {
    const cur = nextBlockerStates[b.blockerId];
    if (!cur || b.path.length <= 1) continue;

    let nextIdx = cur.pathIndex;
    let nextSign = cur.stepSign;

    if (b.loopMode === 'wrap') {
      nextIdx = (cur.pathIndex + cur.stepSign + b.path.length) % b.path.length;
    } else {
      const candidate = cur.pathIndex + cur.stepSign;
      if (candidate < 0 || candidate >= b.path.length) {
        nextSign = (cur.stepSign * -1) as 1 | -1;
        nextIdx = cur.pathIndex + nextSign;
      } else {
        nextIdx = candidate;
      }
    }

    const fromPt = b.path[cur.pathIndex];
    const toPt = b.path[nextIdx];
    const fromKey = `${fromPt.r},${fromPt.c}`;
    const toKey = `${toPt.r},${toPt.c}`;
    const gateAtTarget = gatesByCoord.get(toKey);
    const gateClosed = gateAtTarget ? !gateStates[gateAtTarget.gateId] : false;
    const occupiedByOther = occupiedByBlocker.get(toKey);
    const blocked =
      arrowCoords.has(toKey) ||
      gateClosed ||
      (occupiedByOther !== undefined && occupiedByOther !== b.blockerId);

    if (blocked) {
      if (b.loopMode === 'ping_pong') {
        const reversedSign = (cur.stepSign * -1) as 1 | -1;
        nextBlockerStates[b.blockerId] = { pathIndex: cur.pathIndex, stepSign: reversedSign };
        events.push({ type: 'blocker_reversed', blockerId: b.blockerId, atIndex: cur.pathIndex });
      }
      // On wrap mode, blocker waits in place until clear
      continue;
    }

    occupiedByBlocker.delete(fromKey);
    occupiedByBlocker.set(toKey, b.blockerId);
    nextBlockerStates[b.blockerId] = { pathIndex: nextIdx, stepSign: nextSign };
    events.push({
      type: 'blocker_moved',
      blockerId: b.blockerId,
      fromIndex: cur.pathIndex,
      toIndex: nextIdx,
    });
  }

  return getSortedRecord(nextBlockerStates);
}

/**
 * Pure, immutable state transition function for advanced puzzle mechanics.
 * Never mutates `state` or `config`.
 */
export function applyMechanicAction(
  config: MechanicLevelConfig,
  state: MechanicState,
  action: MechanicAction
): MechanicTransition {
  if (state.completed) {
    return {
      ok: false,
      reason: 'level_completed',
      message: 'Level is already completed.',
    };
  }

  const stage = getStageById(config, state.stageId);
  if (!stage) {
    return {
      ok: false,
      reason: 'invalid_stage',
      message: `Stage '${state.stageId}' does not exist in config.`,
    };
  }

  const idx = getStageIndex(config, stage.id);
  const removedSet = new Set(state.removedArrowIds);

  if (action.type === 'advance_stage') {
    const tr = idx.outgoingTransition;
    if (!tr) {
      return {
        ok: false,
        reason: 'transition_not_available',
        message: `No outgoing stage transition from '${stage.id}'.`,
      };
    }
    const remaining = countRemainingArrowsInStage(stage, removedSet);
    if (remaining > 0) {
      return {
        ok: false,
        reason: 'transition_condition_unmet',
        message: `Stage '${stage.id}' still has ${remaining} arrows remaining.`,
      };
    }
    const targetStage = getStageById(config, tr.toStageId);
    if (!targetStage) {
      return {
        ok: false,
        reason: 'invalid_stage',
        message: `Transition target stage '${tr.toStageId}' does not exist.`,
      };
    }

    const nextKeys = tr.carryKeys ? [...state.ownedKeyIds].sort() : [];
    const nextSwitches: Record<string, boolean> = {};
    const nextGates: Record<string, boolean> = {};
    const nextBlockers: Record<string, BlockerRuntimeState> = {};

    for (const m of config.mechanics) {
      if (m.type === 'switch') {
        nextSwitches[m.switchId] = tr.carrySwitches
          ? (state.switchStates[m.switchId] ?? m.initialActive)
          : m.initialActive;
      } else if (m.type === 'gate') {
        nextGates[m.gateId] = tr.carrySwitches
          ? (state.gateStates[m.gateId] ?? m.initialOpen)
          : m.initialOpen;
      } else if (m.type === 'moving_blocker') {
        nextBlockers[m.blockerId] =
          m.stageId === tr.toStageId
            ? { pathIndex: m.initialPathIndex, stepSign: m.initialStepSign }
            : { ...(state.blockerStates[m.blockerId] ?? { pathIndex: m.initialPathIndex, stepSign: m.initialStepSign }) };
      }
    }

    const targetIdx = getStageIndex(config, targetStage.id);
    const completed = evaluateGoalCompleted(config, targetStage, removedSet, targetIdx.outgoingTransition);
    const events: MechanicEvent[] = [
      { type: 'stage_changed', fromStageId: stage.id, toStageId: targetStage.id },
    ];
    if (completed) events.push({ type: 'goal_completed' });

    return {
      ok: true,
      nextState: {
        schemaVersion: state.schemaVersion,
        stageId: targetStage.id,
        removedArrowIds: [...state.removedArrowIds].sort(),
        ownedKeyIds: nextKeys,
        switchStates: getSortedRecord(nextSwitches),
        gateStates: getSortedRecord(nextGates),
        blockerStates: getSortedRecord(nextBlockers),
        stepCount: state.stepCount + 1,
        completed,
      },
      events,
    };
  }

  if (action.type === 'wait_tick') {
    const activeBlockers = idx.blockers.filter((b) => b.movePhase === 'after_action');
    if (!config.allowWaitTick || activeBlockers.length === 0) {
      return {
        ok: false,
        reason: 'wait_not_allowed',
        message: 'wait_tick is disabled or no after_action moving blockers exist in this stage.',
      };
    }

    const events: MechanicEvent[] = [];
    const nextBlockers = advanceMovingBlockers(
      activeBlockers,
      stage,
      removedSet,
      getSortedRecord(state.gateStates),
      idx.gatesByCoord,
      state.blockerStates,
      events
    );
    const completed = evaluateGoalCompleted(config, stage, removedSet, idx.outgoingTransition);
    if (completed) events.push({ type: 'goal_completed' });

    return {
      ok: true,
      nextState: {
        schemaVersion: state.schemaVersion,
        stageId: state.stageId,
        removedArrowIds: [...state.removedArrowIds].sort(),
        ownedKeyIds: [...state.ownedKeyIds].sort(),
        switchStates: getSortedRecord(state.switchStates),
        gateStates: getSortedRecord(state.gateStates),
        blockerStates: nextBlockers,
        stepCount: state.stepCount + 1,
        completed,
      },
      events,
    };
  }

  // Action: 'tap_arrow'
  const arrow = stage.arrows.find((a) => a.id === action.arrowId);
  if (!arrow) {
    return {
      ok: false,
      reason: 'arrow_not_found',
      message: `Arrow '${action.arrowId}' not found in stage '${stage.id}'.`,
    };
  }
  if (removedSet.has(arrow.id)) {
    return {
      ok: false,
      reason: 'arrow_removed',
      message: `Arrow '${arrow.id}' was already removed.`,
    };
  }
  if (!isValidDirection(arrow.dir)) {
    return {
      ok: false,
      reason: 'invalid_direction',
      message: `Arrow '${arrow.id}' has invalid direction.`,
    };
  }

  // Phase 1: Lock check
  const requiredKeyId = getRequiredKeyForArrow(arrow, idx.lockedKeyByArrowId);
  if (requiredKeyId && !state.ownedKeyIds.includes(requiredKeyId)) {
    return {
      ok: false,
      reason: 'arrow_locked',
      message: `Arrow '${arrow.id}' requires key '${requiredKeyId}'.`,
    };
  }

  // Build quick lookup maps for obstacles in current stage
  const arrowByCoord = new Map<string, MechanicTile>();
  for (const a of stage.arrows) {
    if (!removedSet.has(a.id) && a.id !== arrow.id) {
      arrowByCoord.set(`${a.r},${a.c}`, a);
    }
  }
  const blockerByCoord = new Map<string, string>();
  for (const b of idx.blockers) {
    const bs = state.blockerStates[b.blockerId];
    if (!bs) continue;
    const pt = b.path[bs.pathIndex];
    if (pt) blockerByCoord.set(`${pt.r},${pt.c}`, b.blockerId);
  }

  // Phase 2: Pure ray trace with cycle & portal-hop protection
  const maxPortalHops = config.maxPortalHops ?? DEFAULT_MAX_PORTAL_HOPS;
  let r = arrow.r;
  let c = arrow.c;
  let dir: Direction = arrow.dir;
  let portalHops = 0;

  const visitedRayStates = new Set<string>([`${r},${c},${dir}`]);
  const queuedKeys: string[] = [];
  const queuedSwitches: SwitchDefinition[] = [];
  const traceEvents: MechanicEvent[] = [];

  while (true) {
    const delta = DIR_STEP[dir];
    r += delta.r;
    c += delta.c;

    // Exited the grid cleanly!
    if (r < 0 || c < 0 || r >= stage.size || c >= stage.size) {
      break;
    }

    const cellKey = `${r},${c}`;
    const stateKey = `${r},${c},${dir}`;
    if (visitedRayStates.has(stateKey)) {
      return {
        ok: false,
        reason: 'ray_cycle',
        message: `Ray from '${arrow.id}' entered an infinite cycle at (${r},${c}).`,
      };
    }
    visitedRayStates.add(stateKey);

    const blockingArrow = arrowByCoord.get(cellKey);
    if (blockingArrow) {
      return {
        ok: false,
        reason: 'blocked_by_arrow',
        message: `Arrow '${arrow.id}' is blocked by arrow '${blockingArrow.id}' at (${r},${c}).`,
      };
    }

    const gate = idx.gatesByCoord.get(cellKey);
    if (gate && !state.gateStates[gate.gateId]) {
      return {
        ok: false,
        reason: 'blocked_by_gate',
        message: `Arrow '${arrow.id}' is blocked by closed gate '${gate.gateId}' at (${r},${c}).`,
      };
    }

    const blockerId = blockerByCoord.get(cellKey);
    if (blockerId) {
      return {
        ok: false,
        reason: 'blocked_by_blocker',
        message: `Arrow '${arrow.id}' is blocked by moving blocker '${blockerId}' at (${r},${c}).`,
      };
    }

    const keyDef = idx.keysByCoord.get(cellKey);
    if (keyDef && !state.ownedKeyIds.includes(keyDef.keyId) && !queuedKeys.includes(keyDef.keyId)) {
      queuedKeys.push(keyDef.keyId);
    }

    const swDef = idx.switchesByCoord.get(cellKey);
    if (swDef) {
      queuedSwitches.push(swDef);
    }

    const changer = idx.changersByCoord.get(cellKey);
    if (changer) {
      let nextDir: Direction;
      try {
        nextDir = transformDirection(dir, changer.transform, changer.setDir);
      } catch (err) {
        return {
          ok: false,
          reason: 'invalid_direction',
          message: err instanceof Error ? err.message : 'Invalid direction transformation.',
        };
      }
      traceEvents.push({
        type: 'direction_changed',
        changerId: changer.id,
        from: dir,
        to: nextDir,
      });
      const prevDir = dir;
      dir = nextDir;
      if (dir !== prevDir) {
        const postTurnKey = `${r},${c},${dir}`;
        if (visitedRayStates.has(postTurnKey)) {
          return {
            ok: false,
            reason: 'ray_cycle',
            message: `Direction changer '${changer.id}' caused a ray cycle at (${r},${c}).`,
          };
        }
        visitedRayStates.add(postTurnKey);
      }
      continue;
    }

    const portal = idx.portalsByCoord.get(cellKey);
    if (portal) {
      portalHops++;
      if (portalHops > maxPortalHops) {
        return {
          ok: false,
          reason: 'portal_cycle',
          message: `Portal hop limit (${maxPortalHops}) exceeded for arrow '${arrow.id}'.`,
        };
      }
      const exitPortal = idx.portalById.get(portal.targetPortalId);
      if (!exitPortal) {
        return {
          ok: false,
          reason: 'invalid_config',
          message: `Portal '${portal.id}' targets missing portal '${portal.targetPortalId}'.`,
        };
      }
      traceEvents.push({
        type: 'portal_used',
        fromPortalId: portal.id,
        toPortalId: exitPortal.id,
      });
      r = exitPortal.r;
      c = exitPortal.c;
      const exitStateKey = `${r},${c},${dir}`;
      if (visitedRayStates.has(exitStateKey)) {
        return {
          ok: false,
          reason: 'portal_cycle',
          message: `Portal '${portal.id}' -> '${exitPortal.id}' caused a teleport cycle.`,
        };
      }
      visitedRayStates.add(exitStateKey);
    }
  }

  // Phase 3: Commit arrow exit
  const events: MechanicEvent[] = [...traceEvents];
  const nextRemoved = sortUnique([...state.removedArrowIds, arrow.id]);
  const nextRemovedSet = new Set(nextRemoved);
  events.push({ type: 'arrow_cleared', arrowId: arrow.id, stageId: stage.id });

  // Phase 4: Commit key pickups
  const nextKeys = sortUnique([...state.ownedKeyIds, ...queuedKeys]);
  for (const kId of queuedKeys) {
    events.push({ type: 'key_collected', keyId: kId });
  }

  // Phase 5: Commit switch triggers & target gate updates in exact encounter order
  const nextSwitches = getSortedRecord(state.switchStates);
  const nextGates = getSortedRecord(state.gateStates);
  for (const sw of queuedSwitches) {
    const prevActive = Boolean(nextSwitches[sw.switchId]);
    const newActive = sw.mode === 'toggle' ? !prevActive : true;
    nextSwitches[sw.switchId] = newActive;
    events.push({ type: 'switch_triggered', switchId: sw.switchId, active: newActive });

    for (const gateId of sw.targetGateIds) {
      const prevOpen = Boolean(nextGates[gateId]);
      const newOpen = sw.mode === 'toggle' ? !prevOpen : true;
      if (newOpen !== prevOpen) {
        nextGates[gateId] = newOpen;
        events.push({ type: 'gate_changed', gateId, open: newOpen });
      }
    }
  }

  // Phase 6: Deterministic moving blocker phase
  const nextBlockers = advanceMovingBlockers(
    idx.blockers,
    stage,
    nextRemovedSet,
    nextGates,
    idx.gatesByCoord,
    state.blockerStates,
    events
  );

  // Phase 7: Goal evaluation
  const completed = evaluateGoalCompleted(config, stage, nextRemovedSet, idx.outgoingTransition);
  if (completed) {
    events.push({ type: 'goal_completed' });
  }

  return {
    ok: true,
    nextState: {
      schemaVersion: state.schemaVersion,
      stageId: state.stageId,
      removedArrowIds: nextRemoved,
      ownedKeyIds: nextKeys,
      switchStates: getSortedRecord(nextSwitches),
      gateStates: getSortedRecord(nextGates),
      blockerStates: nextBlockers,
      stepCount: state.stepCount + 1,
      completed,
    },
    events,
  };
}

/**
 * Lists all currently legal actions in canonical deterministic order:
 *   1. Arrow taps sorted lexicographically by arrow.id
 *   2. 'advance_stage' (if available & condition met)
 *   3. 'wait_tick' (if enabled & stage has 'after_action' blockers)
 */
export function getLegalMechanicActions(
  config: MechanicLevelConfig,
  state: MechanicState
): MechanicAction[] {
  if (state.completed) return [];
  const stage = getStageById(config, state.stageId);
  if (!stage) return [];

  const actions: MechanicAction[] = [];
  const sortedArrows = [...stage.arrows].sort((a, b) => a.id.localeCompare(b.id));
  for (const arrow of sortedArrows) {
    const candidate: MechanicAction = { type: 'tap_arrow', arrowId: arrow.id };
    if (applyMechanicAction(config, state, candidate).ok) {
      actions.push(candidate);
    }
  }

  const adv: MechanicAction = { type: 'advance_stage' };
  if (applyMechanicAction(config, state, adv).ok) {
    actions.push(adv);
  }

  const wait: MechanicAction = { type: 'wait_tick' };
  if (applyMechanicAction(config, state, wait).ok) {
    actions.push(wait);
  }

  return actions;
}
