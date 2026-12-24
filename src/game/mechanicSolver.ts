import {
  applyMechanicAction,
  cloneMechanicState,
  createInitialMechanicState,
  getLegalMechanicActions,
  serializeMechanicLogicalState,
} from './mechanicRuntime';
import {
  MechanicAction,
  MechanicLevelConfig,
  MechanicSolution,
  MechanicState,
  validateMechanicLevelConfig,
} from './mechanics';

export interface MechanicSolverOptions {
  readonly initialState?: MechanicState;
  readonly maxStates?: number;
  readonly maxDepth?: number;
}

export const DEFAULT_SOLVER_MAX_STATES = 50_000;
export const DEFAULT_SOLVER_MAX_DEPTH = 64;

interface SearchNode {
  readonly state: MechanicState;
  readonly parentIndex: number;
  readonly actionFromParent: MechanicAction | null;
  readonly depth: number;
}

function reconstructActions(nodes: readonly SearchNode[], goalIndex: number): MechanicAction[] {
  const path: MechanicAction[] = [];
  let cursor = goalIndex;
  while (cursor > 0) {
    const node = nodes[cursor];
    if (node.actionFromParent) {
      path.push(node.actionFromParent);
    }
    cursor = node.parentIndex;
  }
  path.reverse();
  return path;
}

/**
 * Deterministic FIFO Breadth-First Search (BFS) solver for advanced mechanic levels.
 *
 * - Guarantees shortest valid action sequence when status === 'solved'.
 * - Uses full canonical logical state serialization (stage, removed arrows, keys,
 *   switches, gates, blocker positions & step signs) so distinct logical states
 *   are never collapsed.
 * - Uses canonical action ordering for reproducible solutions across runs.
 * - Reports 'unsolvable' ONLY after exhaustive exploration within the full state space.
 * - Reports 'limit_reached' whenever maxStates or maxDepth truncates the search.
 */
export function solveMechanicLevel(
  config: MechanicLevelConfig,
  options: MechanicSolverOptions = {}
): MechanicSolution {
  const startedAt = Date.now();
  const validation = validateMechanicLevelConfig(config);
  if (!validation.ok) {
    return {
      status: 'invalid_config',
      actions: [],
      exploredStates: 0,
      maxQueueSize: 0,
      elapsedMs: Date.now() - startedAt,
      depth: 0,
      errors: validation.errors,
    };
  }

  const maxStates = Math.max(1, Math.floor(options.maxStates ?? DEFAULT_SOLVER_MAX_STATES));
  const maxDepth = Math.max(0, Math.floor(options.maxDepth ?? DEFAULT_SOLVER_MAX_DEPTH));
  const startState = cloneMechanicState(options.initialState ?? createInitialMechanicState(config));

  if (startState.completed) {
    return {
      status: 'solved',
      actions: [],
      exploredStates: 1,
      maxQueueSize: 1,
      elapsedMs: Date.now() - startedAt,
      depth: 0,
    };
  }

  const nodes: SearchNode[] = [
    { state: startState, parentIndex: -1, actionFromParent: null, depth: 0 },
  ];
  const visited = new Set<string>([serializeMechanicLogicalState(startState)]);

  let head = 0;
  let exploredStates = 0;
  let maxQueueSize = 1;
  let truncatedByLimit = false;

  while (head < nodes.length) {
    if (exploredStates >= maxStates) {
      truncatedByLimit = true;
      break;
    }

    const nodeIndex = head++;
    const node = nodes[nodeIndex];
    exploredStates++;

    if (node.depth >= maxDepth) {
      // Only mark truncated if there actually exist legal moves we refused to expand
      const nextLegal = getLegalMechanicActions(config, node.state);
      if (nextLegal.length > 0) {
        truncatedByLimit = true;
      }
      continue;
    }

    const legalActions = getLegalMechanicActions(config, node.state);
    for (const action of legalActions) {
      const transition = applyMechanicAction(config, node.state, action);
      if (!transition.ok) continue;

      const nextState = transition.nextState;
      const nextKey = serializeMechanicLogicalState(nextState);
      if (visited.has(nextKey)) continue;
      visited.add(nextKey);

      const childIndex = nodes.length;
      nodes.push({
        state: nextState,
        parentIndex: nodeIndex,
        actionFromParent: action,
        depth: node.depth + 1,
      });

      const pendingCount = nodes.length - head;
      if (pendingCount > maxQueueSize) {
        maxQueueSize = pendingCount;
      }

      if (nextState.completed) {
        const actions = reconstructActions(nodes, childIndex);
        return {
          status: 'solved',
          actions,
          exploredStates,
          maxQueueSize,
          elapsedMs: Date.now() - startedAt,
          depth: actions.length,
        };
      }
    }
  }

  return {
    status: truncatedByLimit ? 'limit_reached' : 'unsolvable',
    actions: [],
    exploredStates,
    maxQueueSize,
    elapsedMs: Date.now() - startedAt,
    depth: 0,
  };
}

export type MechanicHintResult =
  | {
      readonly status: 'ok';
      readonly action: MechanicAction;
      readonly explanation: string;
      readonly remainingSteps: number;
      readonly exploredStates: number;
    }
  | {
      readonly status: 'no_hint';
      readonly reason: 'already_completed' | 'invalid_config' | 'unsolvable' | 'limit_reached' | 'illegal_action';
      readonly message: string;
      readonly exploredStates: number;
    };

function describeMechanicAction(action: MechanicAction, events: readonly { type: string }[]): string {
  if (action.type === 'advance_stage') {
    return 'Stage cleared — advance to the next stage.';
  }
  if (action.type === 'wait_tick') {
    return 'Wait one beat so moving blockers shift into a clear lane.';
  }
  const tags: string[] = [];
  if (events.some((e) => e.type === 'key_collected')) tags.push('collect a key');
  if (events.some((e) => e.type === 'switch_triggered')) tags.push('trigger a switch');
  if (events.some((e) => e.type === 'portal_used')) tags.push('pass through a portal');
  if (events.some((e) => e.type === 'direction_changed')) tags.push('redirect the path');
  if (tags.length === 0) {
    return `Tap arrow '${action.arrowId}' to clear its path.`;
  }
  return `Tap arrow '${action.arrowId}' to ${tags.join(' and ')}.`;
}

/**
 * Deterministic mechanics-aware hint generator backed strictly by the BFS solver.
 * Double-checks legality via applyMechanicAction() before returning any suggestion.
 * Does NOT replace or affect classic findBestHint().
 */
export function getMechanicHint(
  config: MechanicLevelConfig,
  state: MechanicState,
  options: Omit<MechanicSolverOptions, 'initialState'> = {}
): MechanicHintResult {
  if (state.completed) {
    return {
      status: 'no_hint',
      reason: 'already_completed',
      message: 'Level is already completed.',
      exploredStates: 0,
    };
  }

  const solution = solveMechanicLevel(config, { ...options, initialState: state });
  if (solution.status !== 'solved' || solution.actions.length === 0) {
    return {
      status: 'no_hint',
      reason: solution.status === 'solved' ? 'already_completed' : solution.status,
      message:
        solution.status === 'limit_reached'
          ? 'Search limit reached before finding a verified hint.'
          : solution.status === 'invalid_config'
            ? (solution.errors?.[0] ?? 'Invalid mechanic level configuration.')
            : 'No legal solution exists from this state.',
      exploredStates: solution.exploredStates,
    };
  }

  const nextAction = solution.actions[0];
  const check = applyMechanicAction(config, state, nextAction);
  if (!check.ok) {
    return {
      status: 'no_hint',
      reason: 'illegal_action',
      message: check.message,
      exploredStates: solution.exploredStates,
    };
  }

  return {
    status: 'ok',
    action: nextAction,
    explanation: describeMechanicAction(nextAction, check.events),
    remainingSteps: solution.actions.length,
    exploredStates: solution.exploredStates,
  };
}
