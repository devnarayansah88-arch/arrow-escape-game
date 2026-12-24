import {
  BlockerLoopMode,
  BlockerMovePhase,
  DirectionTransform,
  MECHANICS_SCHEMA_VERSION,
  MechanicDefinition,
  MechanicLevelConfig,
  MechanicStageConfig,
  MechanicState,
  MechanicTile,
  SwitchMode,
} from '../mechanics';
import { createInitialMechanicState } from '../mechanicRuntime';
import { CellCoord, Direction } from '../types';

export type World4Tier = 'advanced_entry' | 'intermediate' | 'advanced' | 'expert' | 'boss_finale';

export interface World4PrototypeLevel {
  readonly id: number; // 151..200
  readonly worldId: 4;
  readonly name: string;
  readonly tier: World4Tier;
  readonly tierLabel: string;
  readonly boardSummary: string;
  readonly tutorial?: string;
  readonly rewardCoins: number;
  readonly mechanicTypes: readonly string[];
  readonly config: MechanicLevelConfig;
  readonly initialState: MechanicState;
  readonly expectedMinMoves: number;
}

const U = Direction.Up;
const R = Direction.Right;
const D = Direction.Down;
const L = Direction.Left;

function arrow(stageId: string, id: string, r: number, c: number, dir: Direction, requiredKeyId?: string): MechanicTile {
  return requiredKeyId ? { id, stageId, r, c, dir, requiredKeyId } : { id, stageId, r, c, dir };
}

function portalPair(
  stageId: string,
  pairId: string,
  r1: number,
  c1: number,
  r2: number,
  c2: number
): MechanicDefinition[] {
  const idA = `${stageId}_p_${pairId}_a`;
  const idB = `${stageId}_p_${pairId}_b`;
  return [
    { id: idA, type: 'portal', stageId, r: r1, c: c1, pairId, targetPortalId: idB },
    { id: idB, type: 'portal', stageId, r: r2, c: c2, pairId, targetPortalId: idA },
  ];
}

function keyDef(stageId: string, keyId: string, r: number, c: number): MechanicDefinition {
  return { id: `${stageId}_key_${keyId}`, type: 'key', stageId, r, c, keyId };
}

function lockDef(stageId: string, tileId: string, requiredKeyId: string): MechanicDefinition {
  return { id: `${stageId}_lock_${tileId}`, type: 'locked_arrow', stageId, tileId, requiredKeyId };
}

function switchDef(
  stageId: string,
  switchId: string,
  r: number,
  c: number,
  targetGateIds: string[],
  mode: SwitchMode,
  initialActive = false
): MechanicDefinition {
  return {
    id: `${stageId}_sw_${switchId}`,
    type: 'switch',
    stageId,
    r,
    c,
    switchId,
    targetGateIds,
    mode,
    initialActive,
  };
}

function gateDef(
  stageId: string,
  gateId: string,
  r: number,
  c: number,
  controllerSwitchIds: string[],
  initialOpen = false
): MechanicDefinition {
  return {
    id: `${stageId}_gate_${gateId}`,
    type: 'gate',
    stageId,
    r,
    c,
    gateId,
    initialOpen,
    controllerSwitchIds,
  };
}

function changerDef(
  stageId: string,
  id: string,
  r: number,
  c: number,
  transform: DirectionTransform,
  setDir?: Direction
): MechanicDefinition {
  return setDir !== undefined
    ? { id: `${stageId}_dc_${id}`, type: 'direction_changer', stageId, r, c, transform, setDir }
    : { id: `${stageId}_dc_${id}`, type: 'direction_changer', stageId, r, c, transform };
}

function blockerDef(
  stageId: string,
  blockerId: string,
  path: CellCoord[],
  initialPathIndex = 0,
  initialStepSign: 1 | -1 = 1,
  loopMode: BlockerLoopMode = 'ping_pong',
  movePhase: BlockerMovePhase = 'after_action'
): MechanicDefinition {
  return {
    id: `${stageId}_mb_${blockerId}`,
    type: 'moving_blocker',
    stageId,
    blockerId,
    path,
    initialPathIndex,
    initialStepSign,
    loopMode,
    movePhase,
  };
}

function transitionDef(
  fromStageId: string,
  toStageId: string,
  carryKeys: boolean,
  carrySwitches: boolean
): MechanicDefinition {
  return {
    id: `tr_${fromStageId}_to_${toStageId}`,
    type: 'stage_transition',
    fromStageId,
    toStageId,
    condition: 'clear_all_arrows',
    carryKeys,
    carrySwitches,
  };
}

function buildLevel(params: {
  id: number;
  name: string;
  tier: World4Tier;
  tierLabel: string;
  rewardCoins: number;
  tutorial?: string;
  stages: MechanicStageConfig[];
  mechanics: MechanicDefinition[];
  allowWaitTick?: boolean;
  goalTargetStageId?: string;
  expectedMinMoves: number;
}): World4PrototypeLevel {
  const config: MechanicLevelConfig = {
    schemaVersion: MECHANICS_SCHEMA_VERSION,
    id: `w4_${params.id}`,
    stages: params.stages,
    initialStageId: params.stages[0].id,
    goal: params.goalTargetStageId
      ? { type: 'clear_stage_and_reach', targetStageId: params.goalTargetStageId }
      : { type: 'clear_all_arrows' },
    mechanics: params.mechanics,
    ...(params.allowWaitTick ? { allowWaitTick: true } : {}),
  };

  const sizes = params.stages.map((s) => `${s.size}×${s.size}`).join(' → ');
  const mechTypes = Array.from(new Set(params.mechanics.map((m) => m.type))).sort();

  return {
    id: params.id,
    worldId: 4,
    name: params.name,
    tier: params.tier,
    tierLabel: params.tierLabel,
    boardSummary: sizes,
    ...(params.tutorial ? { tutorial: params.tutorial } : {}),
    rewardCoins: params.rewardCoins,
    mechanicTypes: mechTypes,
    config,
    initialState: createInitialMechanicState(config),
    expectedMinMoves: params.expectedMinMoves,
  };
}

/**
 * WORLD 4: LOGIC STORM (PROTOTYPE ONLY — Levels 151–200)
 *
 * Isolated from Production Levels 1–150. Do NOT expose in Play menu or raise
 * IMPLEMENTED_LEVELS until visual integration and live QA are approved.
 */
export const WORLD_4_PROTOTYPE_LEVELS: readonly World4PrototypeLevel[] = [
  // =========================================================================
  // LEVELS 151–160: ADVANCED ENTRY (Tutorials — single mechanic focus)
  // =========================================================================
  buildLevel({
    id: 151,
    name: 'First Jump',
    tier: 'advanced_entry',
    tierLabel: 'Advanced Entry',
    rewardCoins: 45,
    tutorial: 'Portals warp a clear arrow straight to its matching partner in the same direction.',
    stages: [
      {
        id: 's1',
        size: 5,
        arrows: [
          arrow('s1', 'a1', 2, 0, R),
          arrow('s1', 'a2', 2, 2, U),
        ],
      },
    ],
    mechanics: [...portalPair('s1', 'cyan', 2, 1, 2, 3)],
    expectedMinMoves: 2,
  }),

  buildLevel({
    id: 152,
    name: 'Relay Pair',
    tier: 'advanced_entry',
    tierLabel: 'Advanced Entry',
    rewardCoins: 45,
    tutorial: 'Multiple portal pairs can chain together in a single exit path.',
    stages: [
      {
        id: 's1',
        size: 6,
        arrows: [
          arrow('s1', 'a1', 0, 0, R),
          arrow('s1', 'a2', 2, 2, U),
          arrow('s1', 'a3', 4, 4, D),
        ],
      },
    ],
    mechanics: [
      ...portalPair('s1', 'blue', 0, 1, 2, 0),
      ...portalPair('s1', 'teal', 2, 4, 4, 2),
    ],
    expectedMinMoves: 3,
  }),

  buildLevel({
    id: 153,
    name: 'Storm Key',
    tier: 'advanced_entry',
    tierLabel: 'Advanced Entry',
    rewardCoins: 45,
    tutorial: 'Any arrow passing through a key cell collects that key when it exits the board.',
    stages: [
      {
        id: 's1',
        size: 5,
        arrows: [
          arrow('s1', 'a1', 1, 0, R),
          arrow('s1', 'a2', 3, 1, D),
          arrow('s1', 'a3', 4, 3, L),
        ],
      },
    ],
    mechanics: [keyDef('s1', 'k1', 1, 2)],
    expectedMinMoves: 3,
  }),

  buildLevel({
    id: 154,
    name: 'Sealed Bolt',
    tier: 'advanced_entry',
    tierLabel: 'Advanced Entry',
    rewardCoins: 50,
    tutorial: 'Locked arrows refuse to move until an arrow collects their matching key.',
    stages: [
      {
        id: 's1',
        size: 5,
        arrows: [
          arrow('s1', 'a_key', 0, 0, R),
          arrow('s1', 'a_lock', 2, 2, D),
          arrow('s1', 'a_guard', 4, 2, R),
        ],
      },
    ],
    mechanics: [
      keyDef('s1', 'gold', 0, 3),
      lockDef('s1', 'a_lock', 'gold'),
    ],
    expectedMinMoves: 3,
  }),

  buildLevel({
    id: 155,
    name: 'Circuit Trigger',
    tier: 'advanced_entry',
    tierLabel: 'Advanced Entry',
    rewardCoins: 50,
    tutorial: 'Activate switches latch ON as soon as an exiting arrow crosses them.',
    stages: [
      {
        id: 's1',
        size: 5,
        arrows: [
          arrow('s1', 'a_sw', 1, 0, R),
          arrow('s1', 'a_top', 0, 4, L),
          arrow('s1', 'a_bot', 4, 2, U),
        ],
      },
    ],
    mechanics: [switchDef('s1', 'sw1', 1, 2, [], 'activate', false)],
    expectedMinMoves: 3,
  }),

  buildLevel({
    id: 156,
    name: 'Barrier Gate',
    tier: 'advanced_entry',
    tierLabel: 'Advanced Entry',
    rewardCoins: 50,
    tutorial: 'Closed gates block arrows. Trigger the matching switch first to open the lane.',
    stages: [
      {
        id: 's1',
        size: 5,
        arrows: [
          arrow('s1', 'a_sw', 0, 0, R),
          arrow('s1', 'a_gate', 3, 0, R),
          arrow('s1', 'a_side', 2, 4, U),
        ],
      },
    ],
    mechanics: [
      switchDef('s1', 'sw1', 0, 3, ['g1'], 'activate', false),
      gateDef('s1', 'g1', 3, 2, ['sw1'], false),
    ],
    expectedMinMoves: 3,
  }),

  buildLevel({
    id: 157,
    name: 'Vector Bend',
    tier: 'advanced_entry',
    tierLabel: 'Advanced Entry',
    rewardCoins: 50,
    tutorial: 'Redirect tiles rotate an exiting arrow path along the turn direction.',
    stages: [
      {
        id: 's1',
        size: 5,
        arrows: [
          arrow('s1', 'a_bend', 2, 0, R),
          arrow('s1', 'a_blk', 2, 3, U),
          arrow('s1', 'a_out', 0, 1, R),
        ],
      },
    ],
    mechanics: [
      changerDef('s1', 'c1', 2, 2, 'ccw90'),
      changerDef('s1', 'c2', 1, 2, 'cw90'),
    ],
    expectedMinMoves: 3,
  }),

  buildLevel({
    id: 158,
    name: 'Patrol Drone',
    tier: 'advanced_entry',
    tierLabel: 'Advanced Entry',
    rewardCoins: 55,
    tutorial: 'Moving blockers advance one step along their track after every arrow exits.',
    stages: [
      {
        id: 's1',
        size: 5,
        arrows: [
          arrow('s1', 'a_first', 0, 0, R),
          arrow('s1', 'a_wait', 2, 0, R),
          arrow('s1', 'a_low', 4, 4, L),
        ],
      },
    ],
    mechanics: [
      blockerDef('s1', 'd1', [{ r: 2, c: 2 }, { r: 3, c: 2 }], 0, 1, 'ping_pong', 'after_action'),
    ],
    expectedMinMoves: 3,
  }),

  buildLevel({
    id: 159,
    name: 'Hold the Beat',
    tier: 'advanced_entry',
    tierLabel: 'Advanced Entry',
    rewardCoins: 55,
    tutorial: 'When a moving blocker seals your path, wait one beat to let it shift aside.',
    allowWaitTick: true,
    stages: [
      {
        id: 's1',
        size: 5,
        arrows: [
          arrow('s1', 'a1', 2, 0, R),
          arrow('s1', 'a2', 4, 2, R),
        ],
      },
    ],
    mechanics: [
      blockerDef('s1', 'd1', [{ r: 2, c: 2 }, { r: 1, c: 2 }], 0, 1, 'ping_pong', 'after_action'),
    ],
    expectedMinMoves: 2,
  }),

  buildLevel({
    id: 160,
    name: 'Airlock Two',
    tier: 'advanced_entry',
    tierLabel: 'Advanced Entry',
    rewardCoins: 55,
    tutorial: 'Multi-stage levels unlock the next stage only after every arrow in this stage clears.',
    stages: [
      {
        id: 's1',
        size: 4,
        arrows: [
          arrow('s1', 'a1', 0, 0, R),
          arrow('s1', 'a2', 2, 1, D),
        ],
      },
      {
        id: 's2',
        size: 4,
        arrows: [
          arrow('s2', 'b1', 1, 3, L),
          arrow('s2', 'b2', 3, 2, U),
        ],
      },
    ],
    mechanics: [transitionDef('s1', 's2', false, false)],
    goalTargetStageId: 's2',
    expectedMinMoves: 5,
  }),

  // =========================================================================
  // LEVELS 161–175: INTERMEDIATE COMBINATIONS (Two interacting mechanics)
  // =========================================================================
  buildLevel({
    id: 161,
    name: 'Warp Key',
    tier: 'intermediate',
    tierLabel: 'Intermediate',
    rewardCoins: 60,
    stages: [
      {
        id: 's1',
        size: 6,
        arrows: [
          arrow('s1', 'a1', 1, 0, R),
          arrow('s1', 'a2', 1, 2, U),
          arrow('s1', 'a3', 4, 0, R),
          arrow('s1', 'a4', 4, 4, D),
        ],
      },
    ],
    mechanics: [
      ...portalPair('s1', 'p1', 1, 1, 3, 2),
      keyDef('s1', 'k1', 3, 4),
    ],
    expectedMinMoves: 4,
  }),

  buildLevel({
    id: 162,
    name: 'Vault Hop',
    tier: 'intermediate',
    tierLabel: 'Intermediate',
    rewardCoins: 60,
    stages: [
      {
        id: 's1',
        size: 6,
        arrows: [
          arrow('s1', 'a_key', 0, 0, R),
          arrow('s1', 'a_blk', 0, 3, D),
          arrow('s1', 'a_lock', 4, 0, R),
          arrow('s1', 'a_tail', 5, 5, L),
        ],
      },
    ],
    mechanics: [
      ...portalPair('s1', 'p1', 0, 2, 2, 2),
      keyDef('s1', 'k1', 2, 4),
      lockDef('s1', 'a_lock', 'k1'),
    ],
    expectedMinMoves: 4,
  }),

  buildLevel({
    id: 163,
    name: 'Phase Switch',
    tier: 'intermediate',
    tierLabel: 'Intermediate',
    rewardCoins: 60,
    stages: [
      {
        id: 's1',
        size: 6,
        arrows: [
          arrow('s1', 'a_sw', 1, 0, R),
          arrow('s1', 'a_mid', 1, 3, U),
          arrow('s1', 'a_gated', 4, 0, R),
          arrow('s1', 'a_edge', 5, 2, R),
        ],
      },
    ],
    mechanics: [
      ...portalPair('s1', 'p1', 1, 1, 3, 1),
      switchDef('s1', 'sw1', 3, 4, ['g1'], 'activate', false),
      gateDef('s1', 'g1', 4, 3, ['sw1'], false),
    ],
    expectedMinMoves: 4,
  }),

  buildLevel({
    id: 164,
    name: 'Curved Jump',
    tier: 'intermediate',
    tierLabel: 'Intermediate',
    rewardCoins: 60,
    stages: [
      {
        id: 's1',
        size: 6,
        arrows: [
          arrow('s1', 'a1', 2, 0, R),
          arrow('s1', 'a2', 2, 4, U),
          arrow('s1', 'a3', 4, 2, L),
          arrow('s1', 'a4', 0, 5, D),
        ],
      },
    ],
    mechanics: [
      ...portalPair('s1', 'p1', 2, 1, 4, 3),
      changerDef('s1', 'c1', 4, 4, 'ccw90'),
      changerDef('s1', 'c2', 1, 4, 'cw90'),
    ],
    expectedMinMoves: 4,
  }),

  buildLevel({
    id: 165,
    name: 'Double Lock',
    tier: 'intermediate',
    tierLabel: 'Intermediate',
    rewardCoins: 65,
    stages: [
      {
        id: 's1',
        size: 6,
        arrows: [
          arrow('s1', 'a_k1', 0, 0, R),
          arrow('s1', 'a_l1', 2, 0, R),
          arrow('s1', 'a_l2', 4, 0, R),
          arrow('s1', 'a_exit', 5, 4, L),
        ],
      },
    ],
    mechanics: [
      keyDef('s1', 'k1', 0, 3),
      keyDef('s1', 'k2', 2, 3),
      lockDef('s1', 'a_l1', 'k1'),
      lockDef('s1', 'a_l2', 'k2'),
    ],
    expectedMinMoves: 4,
  }),

  buildLevel({
    id: 166,
    name: 'Toggle Trap',
    tier: 'intermediate',
    tierLabel: 'Intermediate',
    rewardCoins: 65,
    stages: [
      {
        id: 's1',
        size: 6,
        arrows: [
          arrow('s1', 'a_sw1', 0, 0, R),
          arrow('s1', 'a_sw2', 1, 0, R),
          arrow('s1', 'a_gated', 3, 0, R),
          arrow('s1', 'a_tail', 5, 0, R),
        ],
      },
    ],
    mechanics: [
      switchDef('s1', 'sw1', 0, 3, ['g1'], 'toggle', false),
      switchDef('s1', 'sw2', 1, 3, ['g1'], 'toggle', false),
      gateDef('s1', 'g1', 3, 3, ['sw1', 'sw2'], false),
    ],
    expectedMinMoves: 4,
  }),

  buildLevel({
    id: 167,
    name: 'Keyed Conduit',
    tier: 'intermediate',
    tierLabel: 'Intermediate',
    rewardCoins: 65,
    stages: [
      {
        id: 's1',
        size: 6,
        arrows: [
          arrow('s1', 'a_k', 0, 0, R),
          arrow('s1', 'a_lock_sw', 2, 0, R),
          arrow('s1', 'a_gated', 4, 0, R),
          arrow('s1', 'a_top', 1, 5, U),
        ],
      },
    ],
    mechanics: [
      keyDef('s1', 'k1', 0, 4),
      lockDef('s1', 'a_lock_sw', 'k1'),
      switchDef('s1', 'sw1', 2, 3, ['g1'], 'activate', false),
      gateDef('s1', 'g1', 4, 3, ['sw1'], false),
    ],
    expectedMinMoves: 4,
  }),

  buildLevel({
    id: 168,
    name: 'Deflected Key',
    tier: 'intermediate',
    tierLabel: 'Intermediate',
    rewardCoins: 65,
    stages: [
      {
        id: 's1',
        size: 6,
        arrows: [
          arrow('s1', 'a_k', 2, 0, R),
          arrow('s1', 'a_blk', 2, 4, D),
          arrow('s1', 'a_lock', 5, 1, R),
          arrow('s1', 'a_clr', 0, 2, R),
        ],
      },
    ],
    mechanics: [
      changerDef('s1', 'c1', 2, 2, 'ccw90'),
      keyDef('s1', 'k1', 1, 2),
      lockDef('s1', 'a_lock', 'k1'),
    ],
    expectedMinMoves: 4,
  }),

  buildLevel({
    id: 169,
    name: 'Corner Circuit',
    tier: 'intermediate',
    tierLabel: 'Intermediate',
    rewardCoins: 65,
    stages: [
      {
        id: 's1',
        size: 6,
        arrows: [
          arrow('s1', 'a_sw', 1, 0, R),
          arrow('s1', 'a_blk', 1, 5, D),
          arrow('s1', 'a_gated', 4, 0, R),
          arrow('s1', 'a_edge', 5, 4, R),
        ],
      },
    ],
    mechanics: [
      changerDef('s1', 'c1', 1, 3, 'cw90'),
      switchDef('s1', 'sw1', 2, 3, ['g1'], 'activate', false),
      gateDef('s1', 'g1', 4, 2, ['sw1'], false),
    ],
    expectedMinMoves: 4,
  }),

  buildLevel({
    id: 170,
    name: 'Drone Bypass',
    tier: 'intermediate',
    tierLabel: 'Intermediate',
    rewardCoins: 70,
    stages: [
      {
        id: 's1',
        size: 6,
        arrows: [
          arrow('s1', 'a1', 1, 0, R),
          arrow('s1', 'a2', 3, 0, R),
          arrow('s1', 'a3', 5, 3, R),
          arrow('s1', 'a4', 0, 5, U),
        ],
      },
    ],
    mechanics: [
      ...portalPair('s1', 'p1', 1, 1, 4, 1),
      blockerDef('s1', 'd1', [{ r: 3, c: 2 }, { r: 2, c: 2 }], 0, 1, 'ping_pong', 'after_action'),
    ],
    expectedMinMoves: 4,
  }),

  buildLevel({
    id: 171,
    name: 'Patrol Timing',
    tier: 'intermediate',
    tierLabel: 'Intermediate',
    rewardCoins: 70,
    allowWaitTick: true,
    stages: [
      {
        id: 's1',
        size: 6,
        arrows: [
          arrow('s1', 'a1', 2, 0, R),
          arrow('s1', 'a2', 2, 4, U),
          arrow('s1', 'a3', 4, 2, D),
        ],
      },
    ],
    mechanics: [
      blockerDef('s1', 'd1', [{ r: 2, c: 2 }, { r: 3, c: 2 }], 0, 1, 'ping_pong', 'after_action'),
    ],
    expectedMinMoves: 3,
  }),

  buildLevel({
    id: 172,
    name: 'Sentry Gate',
    tier: 'intermediate',
    tierLabel: 'Intermediate',
    rewardCoins: 70,
    allowWaitTick: true,
    stages: [
      {
        id: 's1',
        size: 6,
        arrows: [
          arrow('s1', 'a_sw', 0, 0, R),
          arrow('s1', 'a_gated', 3, 0, R),
          arrow('s1', 'a_side', 5, 4, D),
        ],
      },
    ],
    mechanics: [
      switchDef('s1', 'sw1', 0, 3, ['g1'], 'activate', false),
      gateDef('s1', 'g1', 3, 2, ['sw1'], false),
      blockerDef('s1', 'd1', [{ r: 3, c: 4 }, { r: 4, c: 4 }], 0, 1, 'ping_pong', 'after_action'),
    ],
    expectedMinMoves: 3,
  }),

  buildLevel({
    id: 173,
    name: 'Ricochet Drone',
    tier: 'intermediate',
    tierLabel: 'Intermediate',
    rewardCoins: 70,
    allowWaitTick: true,
    stages: [
      {
        id: 's1',
        size: 6,
        arrows: [
          arrow('s1', 'a1', 3, 0, R),
          arrow('s1', 'a2', 3, 5, R),
          arrow('s1', 'a3', 0, 0, U),
        ],
      },
    ],
    mechanics: [
      changerDef('s1', 'c1', 3, 3, 'ccw90'),
      blockerDef('s1', 'd1', [{ r: 1, c: 3 }, { r: 1, c: 4 }], 0, 1, 'ping_pong', 'after_action'),
    ],
    expectedMinMoves: 3,
  }),

  buildLevel({
    id: 174,
    name: 'Key Carryover',
    tier: 'intermediate',
    tierLabel: 'Intermediate',
    rewardCoins: 70,
    stages: [
      {
        id: 's1',
        size: 5,
        arrows: [
          arrow('s1', 'a1', 1, 0, R),
          arrow('s1', 'a2', 3, 2, D),
        ],
      },
      {
        id: 's2',
        size: 5,
        arrows: [
          arrow('s2', 'b1', 2, 0, R),
          arrow('s2', 'b2', 0, 4, U),
        ],
      },
    ],
    mechanics: [
      keyDef('s1', 'vault_key', 1, 3),
      lockDef('s2', 'b1', 'vault_key'),
      transitionDef('s1', 's2', true, false),
    ],
    goalTargetStageId: 's2',
    expectedMinMoves: 5,
  }),

  buildLevel({
    id: 175,
    name: 'Switch Relay',
    tier: 'intermediate',
    tierLabel: 'Intermediate',
    rewardCoins: 75,
    stages: [
      {
        id: 's1',
        size: 5,
        arrows: [
          arrow('s1', 'a_sw', 0, 0, R),
          arrow('s1', 'a_clr', 4, 1, L),
        ],
      },
      {
        id: 's2',
        size: 5,
        arrows: [
          arrow('s2', 'b_gate', 2, 0, R),
          arrow('s2', 'b_out', 4, 3, R),
        ],
      },
    ],
    mechanics: [
      switchDef('s1', 'relay', 0, 3, ['g2'], 'activate', false),
      gateDef('s2', 'g2', 2, 3, ['relay'], false),
      transitionDef('s1', 's2', false, true),
    ],
    goalTargetStageId: 's2',
    expectedMinMoves: 5,
  }),

  // =========================================================================
  // LEVELS 176–190: ADVANCED CHALLENGES (3+ interacting mechanics)
  // =========================================================================
  buildLevel({
    id: 176,
    name: 'Arc Relay',
    tier: 'advanced',
    tierLabel: 'Advanced',
    rewardCoins: 80,
    stages: [
      {
        id: 's1',
        size: 7,
        arrows: [
          arrow('s1', 'a_sw', 1, 0, R),
          arrow('s1', 'a_blk', 1, 3, U),
          arrow('s1', 'a_gate', 5, 0, R),
          arrow('s1', 'a_side', 5, 5, D),
          arrow('s1', 'a_top', 0, 6, R),
        ],
      },
    ],
    mechanics: [
      ...portalPair('s1', 'p1', 1, 1, 3, 2),
      switchDef('s1', 'sw1', 3, 5, ['g1'], 'activate', false),
      gateDef('s1', 'g1', 5, 3, ['sw1'], false),
    ],
    expectedMinMoves: 5,
  }),

  buildLevel({
    id: 177,
    name: 'Cipher Tunnel',
    tier: 'advanced',
    tierLabel: 'Advanced',
    rewardCoins: 80,
    stages: [
      {
        id: 's1',
        size: 7,
        arrows: [
          arrow('s1', 'a_k', 0, 0, R),
          arrow('s1', 'a_sw', 2, 0, R),
          arrow('s1', 'a_g', 5, 0, R),
          arrow('s1', 'a_blk', 5, 4, D),
          arrow('s1', 'a_out', 6, 6, R),
        ],
      },
    ],
    mechanics: [
      ...portalPair('s1', 'p1', 0, 2, 1, 4),
      keyDef('s1', 'k1', 1, 5),
      lockDef('s1', 'a_sw', 'k1'),
      switchDef('s1', 'sw1', 2, 4, ['g1'], 'activate', false),
      gateDef('s1', 'g1', 5, 2, ['sw1'], false),
    ],
    expectedMinMoves: 5,
  }),

  buildLevel({
    id: 178,
    name: 'Dual Rift',
    tier: 'advanced',
    tierLabel: 'Advanced',
    rewardCoins: 80,
    stages: [
      {
        id: 's1',
        size: 7,
        arrows: [
          arrow('s1', 'a1', 0, 0, R),
          arrow('s1', 'a2', 2, 3, U),
          arrow('s1', 'a3', 4, 2, D),
          arrow('s1', 'a4', 6, 0, R),
          arrow('s1', 'a5', 1, 6, U),
        ],
      },
    ],
    mechanics: [
      ...portalPair('s1', 'p1', 0, 2, 2, 0),
      ...portalPair('s1', 'p2', 2, 5, 4, 0),
      changerDef('s1', 'c1', 4, 4, 'ccw90'),
    ],
    expectedMinMoves: 5,
  }),

  buildLevel({
    id: 179,
    name: 'Twin Gates',
    tier: 'advanced',
    tierLabel: 'Advanced',
    rewardCoins: 85,
    stages: [
      {
        id: 's1',
        size: 7,
        arrows: [
          arrow('s1', 'a_s1', 0, 0, R),
          arrow('s1', 'a_g1', 2, 0, R),
          arrow('s1', 'a_g2', 4, 0, R),
          arrow('s1', 'a_s2', 6, 0, R),
          arrow('s1', 'a_end', 1, 6, R),
        ],
      },
    ],
    mechanics: [
      switchDef('s1', 'sw1', 0, 3, ['g1'], 'toggle', false),
      switchDef('s1', 'sw2', 2, 5, ['g2'], 'toggle', false),
      switchDef('s1', 'sw3', 6, 3, ['g1', 'g2'], 'toggle', false),
      gateDef('s1', 'g1', 2, 3, ['sw1', 'sw3'], false),
      gateDef('s1', 'g2', 4, 3, ['sw2', 'sw3'], false),
    ],
    expectedMinMoves: 5,
  }),

  buildLevel({
    id: 180,
    name: 'Prism Vault',
    tier: 'advanced',
    tierLabel: 'Advanced',
    rewardCoins: 85,
    stages: [
      {
        id: 's1',
        size: 7,
        arrows: [
          arrow('s1', 'a_k', 1, 0, R),
          arrow('s1', 'a_lock', 3, 0, R),
          arrow('s1', 'a_gate', 5, 0, R),
          arrow('s1', 'a_top', 0, 2, R),
          arrow('s1', 'a_clr', 6, 5, R),
        ],
      },
    ],
    mechanics: [
      changerDef('s1', 'c1', 1, 3, 'cw90'),
      keyDef('s1', 'k1', 2, 3),
      lockDef('s1', 'a_lock', 'k1'),
      switchDef('s1', 'sw1', 3, 4, ['g1'], 'activate', false),
      gateDef('s1', 'g1', 5, 4, ['sw1'], false),
    ],
    expectedMinMoves: 5,
  }),

  buildLevel({
    id: 181,
    name: 'Pulse Patrol',
    tier: 'advanced',
    tierLabel: 'Advanced',
    rewardCoins: 85,
    allowWaitTick: true,
    stages: [
      {
        id: 's1',
        size: 7,
        arrows: [
          arrow('s1', 'a_sw', 1, 0, R),
          arrow('s1', 'a_gate', 4, 0, R),
          arrow('s1', 'a_side', 6, 4, R),
          arrow('s1', 'a_top', 0, 5, U),
        ],
      },
    ],
    mechanics: [
      switchDef('s1', 'sw1', 1, 4, ['g1'], 'activate', false),
      gateDef('s1', 'g1', 4, 3, ['sw1'], false),
      blockerDef('s1', 'd1', [{ r: 4, c: 5 }, { r: 3, c: 5 }], 0, 1, 'ping_pong', 'after_action'),
    ],
    expectedMinMoves: 4,
  }),

  buildLevel({
    id: 182,
    name: 'Slipstream Key',
    tier: 'advanced',
    tierLabel: 'Advanced',
    rewardCoins: 85,
    allowWaitTick: true,
    stages: [
      {
        id: 's1',
        size: 7,
        arrows: [
          arrow('s1', 'a_k', 1, 0, R),
          arrow('s1', 'a_lock', 4, 0, R),
          arrow('s1', 'a_blk', 6, 2, L),
          arrow('s1', 'a_exit', 0, 6, R),
        ],
      },
    ],
    mechanics: [
      ...portalPair('s1', 'p1', 1, 2, 3, 2),
      keyDef('s1', 'k1', 3, 4),
      lockDef('s1', 'a_lock', 'k1'),
      blockerDef('s1', 'd1', [{ r: 4, c: 3 }, { r: 5, c: 3 }], 0, 1, 'ping_pong', 'after_action'),
    ],
    expectedMinMoves: 4,
  }),

  buildLevel({
    id: 183,
    name: 'Mirror Maze',
    tier: 'advanced',
    tierLabel: 'Advanced',
    rewardCoins: 85,
    stages: [
      {
        id: 's1',
        size: 7,
        arrows: [
          arrow('s1', 'a1', 3, 0, R),
          arrow('s1', 'a2', 1, 4, U),
          arrow('s1', 'a3', 5, 1, L),
          arrow('s1', 'a4', 2, 6, R),
          arrow('s1', 'a5', 6, 6, D),
        ],
      },
    ],
    mechanics: [
      ...portalPair('s1', 'p1', 3, 2, 5, 3),
      changerDef('s1', 'c1', 5, 5, 'ccw90'),
      changerDef('s1', 'c2', 3, 5, 'set', L),
      changerDef('s1', 'c3', 3, 4, 'ccw90'),
    ],
    expectedMinMoves: 5,
  }),

  buildLevel({
    id: 184,
    name: 'Tri-Lock Grid',
    tier: 'advanced',
    tierLabel: 'Advanced',
    rewardCoins: 90,
    stages: [
      {
        id: 's1',
        size: 7,
        arrows: [
          arrow('s1', 'a_k1', 0, 0, R),
          arrow('s1', 'a_l1', 2, 0, R),
          arrow('s1', 'a_l2', 4, 0, R),
          arrow('s1', 'a_g', 6, 0, R),
          arrow('s1', 'a_end', 1, 6, U),
        ],
      },
    ],
    mechanics: [
      keyDef('s1', 'k1', 0, 3),
      keyDef('s1', 'k2', 2, 3),
      lockDef('s1', 'a_l1', 'k1'),
      lockDef('s1', 'a_l2', 'k2'),
      switchDef('s1', 'sw1', 4, 3, ['g1'], 'toggle', false),
      gateDef('s1', 'g1', 6, 3, ['sw1'], false),
    ],
    expectedMinMoves: 5,
  }),

  buildLevel({
    id: 185,
    name: 'Shunt Corridor',
    tier: 'advanced',
    tierLabel: 'Advanced',
    rewardCoins: 90,
    allowWaitTick: true,
    stages: [
      {
        id: 's1',
        size: 7,
        arrows: [
          arrow('s1', 'a1', 1, 0, R),
          arrow('s1', 'a2', 4, 0, R),
          arrow('s1', 'a3', 6, 4, D),
          arrow('s1', 'a4', 0, 6, R),
        ],
      },
    ],
    mechanics: [
      ...portalPair('s1', 'p1', 1, 2, 4, 2),
      changerDef('s1', 'c1', 4, 4, 'cw90'),
      blockerDef('s1', 'd1', [{ r: 5, c: 4 }, { r: 5, c: 5 }], 0, 1, 'ping_pong', 'after_action'),
    ],
    expectedMinMoves: 4,
  }),

  buildLevel({
    id: 186,
    name: 'Gatekeeper Drone',
    tier: 'advanced',
    tierLabel: 'Advanced',
    rewardCoins: 90,
    allowWaitTick: true,
    stages: [
      {
        id: 's1',
        size: 7,
        arrows: [
          arrow('s1', 'a_sw', 1, 0, R),
          arrow('s1', 'a_g', 3, 0, R),
          arrow('s1', 'a_bot', 5, 0, R),
          arrow('s1', 'a_top', 0, 0, L),
        ],
      },
    ],
    mechanics: [
      switchDef('s1', 'sw1', 1, 4, ['g1'], 'activate', false),
      gateDef('s1', 'g1', 3, 3, ['sw1'], false),
      blockerDef('s1', 'b1', [{ r: 3, c: 5 }, { r: 4, c: 5 }], 0, 1, 'ping_pong', 'after_action'),
      blockerDef('s1', 'b2', [{ r: 5, c: 2 }, { r: 6, c: 2 }], 0, 1, 'ping_pong', 'after_action'),
    ],
    expectedMinMoves: 4,
  }),

  buildLevel({
    id: 187,
    name: 'Two-Phase Vault',
    tier: 'advanced',
    tierLabel: 'Advanced',
    rewardCoins: 90,
    stages: [
      {
        id: 's1',
        size: 6,
        arrows: [
          arrow('s1', 'a_k', 1, 0, R),
          arrow('s1', 'a_clr', 4, 2, D),
        ],
      },
      {
        id: 's2',
        size: 6,
        arrows: [
          arrow('s2', 'b_lock', 2, 0, R),
          arrow('s2', 'b_top', 0, 4, R),
          arrow('s2', 'b_bot', 5, 1, L),
        ],
      },
    ],
    mechanics: [
      ...portalPair('s1', 'p1', 1, 2, 3, 2),
      keyDef('s1', 'vk', 3, 4),
      lockDef('s2', 'b_lock', 'vk'),
      transitionDef('s1', 's2', true, false),
    ],
    goalTargetStageId: 's2',
    expectedMinMoves: 6,
  }),

  buildLevel({
    id: 188,
    name: 'Relay Substation',
    tier: 'advanced',
    tierLabel: 'Advanced',
    rewardCoins: 90,
    stages: [
      {
        id: 's1',
        size: 6,
        arrows: [
          arrow('s1', 'a_sw', 1, 0, R),
          arrow('s1', 'a_clr', 5, 3, D),
        ],
      },
      {
        id: 's2',
        size: 6,
        arrows: [
          arrow('s2', 'b_g', 3, 0, R),
          arrow('s2', 'b_red', 1, 0, R),
          arrow('s2', 'b_end', 5, 5, R),
        ],
      },
    ],
    mechanics: [
      changerDef('s1', 'c1', 1, 3, 'cw90'),
      switchDef('s1', 'sw_sub', 2, 3, ['g_sub'], 'activate', false),
      gateDef('s2', 'g_sub', 3, 3, ['sw_sub'], false),
      transitionDef('s1', 's2', false, true),
    ],
    goalTargetStageId: 's2',
    expectedMinMoves: 6,
  }),

  buildLevel({
    id: 189,
    name: 'Patrol Airlock',
    tier: 'advanced',
    tierLabel: 'Advanced',
    rewardCoins: 95,
    allowWaitTick: true,
    stages: [
      {
        id: 's1',
        size: 6,
        arrows: [
          arrow('s1', 'a_k', 1, 0, R),
          arrow('s1', 'a_2', 4, 0, R),
        ],
      },
      {
        id: 's2',
        size: 6,
        arrows: [
          arrow('s2', 'b_lock', 2, 0, R),
          arrow('s2', 'b_end', 4, 4, D),
        ],
      },
    ],
    mechanics: [
      keyDef('s1', 'ak', 1, 4),
      blockerDef('s1', 'd1', [{ r: 4, c: 2 }, { r: 3, c: 2 }], 0, 1, 'ping_pong', 'after_action'),
      lockDef('s2', 'b_lock', 'ak'),
      transitionDef('s1', 's2', true, false),
    ],
    goalTargetStageId: 's2',
    expectedMinMoves: 5,
  }),

  buildLevel({
    id: 190,
    name: 'Crossfire Core',
    tier: 'advanced',
    tierLabel: 'Advanced',
    rewardCoins: 95,
    stages: [
      {
        id: 's1',
        size: 8,
        arrows: [
          arrow('s1', 'a_k', 0, 0, R),
          arrow('s1', 'a_lock_sw', 2, 0, R),
          arrow('s1', 'a_gate', 5, 0, R),
          arrow('s1', 'a_red', 6, 0, R),
          arrow('s1', 'a_top', 0, 7, U),
          arrow('s1', 'a_low', 7, 7, R),
        ],
      },
    ],
    mechanics: [
      ...portalPair('s1', 'p1', 0, 2, 1, 4),
      keyDef('s1', 'ck', 1, 6),
      lockDef('s1', 'a_lock_sw', 'ck'),
      switchDef('s1', 'sw1', 2, 4, ['g1'], 'activate', false),
      gateDef('s1', 'g1', 5, 4, ['sw1'], false),
      changerDef('s1', 'c1', 6, 3, 'ccw90'),
      changerDef('s1', 'c2', 3, 3, 'cw90'),
    ],
    expectedMinMoves: 6,
  }),

  // =========================================================================
  // LEVELS 191–199: EXPERT CHALLENGES (Multi-dependency, deep logical order)
  // =========================================================================
  buildLevel({
    id: 191,
    name: 'Storm Conduit',
    tier: 'expert',
    tierLabel: 'Expert',
    rewardCoins: 105,
    stages: [
      {
        id: 's1',
        size: 8,
        arrows: [
          arrow('s1', 'a_k1', 0, 0, R),
          arrow('s1', 'a_l1', 2, 0, R),
          arrow('s1', 'a_l2', 4, 0, R),
          arrow('s1', 'a_g1', 6, 0, R),
          arrow('s1', 'a_sw_off', 1, 7, L),
          arrow('s1', 'a_fin', 7, 7, R),
        ],
      },
    ],
    mechanics: [
      ...portalPair('s1', 'p1', 0, 2, 3, 1),
      changerDef('s1', 'c_bend', 3, 6, 'cw90'),
      keyDef('s1', 'k1', 4, 6),
      keyDef('s1', 'k2', 2, 5),
      lockDef('s1', 'a_l1', 'k1'),
      lockDef('s1', 'a_l2', 'k2'),
      switchDef('s1', 'sw1', 4, 5, ['g1'], 'toggle', false),
      switchDef('s1', 'sw2', 1, 4, ['g1'], 'toggle', false),
      gateDef('s1', 'g1', 6, 4, ['sw1', 'sw2'], false),
    ],
    expectedMinMoves: 6,
  }),

  buildLevel({
    id: 192,
    name: 'Vector Labyrinth',
    tier: 'expert',
    tierLabel: 'Expert',
    rewardCoins: 105,
    stages: [
      {
        id: 's1',
        size: 8,
        arrows: [
          arrow('s1', 'a_sw', 1, 0, R),
          arrow('s1', 'a_g', 5, 0, R),
          arrow('s1', 'a_b1', 2, 6, U),
          arrow('s1', 'a_b2', 6, 3, D),
          arrow('s1', 'a_b3', 3, 0, L),
          arrow('s1', 'a_b4', 7, 7, R),
        ],
      },
    ],
    mechanics: [
      changerDef('s1', 'c1', 1, 3, 'cw90'),
      changerDef('s1', 'c2', 3, 3, 'ccw90'),
      changerDef('s1', 'c3', 3, 5, 'cw90'),
      changerDef('s1', 'c4', 4, 5, 'ccw90'),
      switchDef('s1', 'sw1', 4, 6, ['g1'], 'activate', false),
      gateDef('s1', 'g1', 5, 4, ['sw1'], false),
      ...portalPair('s1', 'p1', 1, 1, 1, 2),
    ],
    expectedMinMoves: 6,
  }),

  buildLevel({
    id: 193,
    name: 'Chrono Patrol',
    tier: 'expert',
    tierLabel: 'Expert',
    rewardCoins: 110,
    allowWaitTick: true,
    stages: [
      {
        id: 's1',
        size: 8,
        arrows: [
          arrow('s1', 'a_k', 0, 0, R),
          arrow('s1', 'a_sw', 3, 0, R),
          arrow('s1', 'a_g', 6, 0, R),
          arrow('s1', 'a_side', 7, 7, D),
          arrow('s1', 'a_top', 0, 7, U),
        ],
      },
    ],
    mechanics: [
      keyDef('s1', 'k1', 0, 4),
      lockDef('s1', 'a_sw', 'k1'),
      switchDef('s1', 'sw1', 3, 4, ['g1'], 'activate', false),
      gateDef('s1', 'g1', 6, 3, ['sw1'], false),
      blockerDef('s1', 'b1', [{ r: 3, c: 2 }, { r: 2, c: 2 }], 0, 1, 'ping_pong', 'after_action'),
      blockerDef('s1', 'b2', [{ r: 6, c: 5 }, { r: 5, c: 5 }], 0, 1, 'ping_pong', 'after_action'),
    ],
    expectedMinMoves: 6,
  }),

  buildLevel({
    id: 194,
    name: 'Phase Lockbox',
    tier: 'expert',
    tierLabel: 'Expert',
    rewardCoins: 110,
    stages: [
      {
        id: 's1',
        size: 8,
        arrows: [
          arrow('s1', 'a_k1', 0, 0, R),
          arrow('s1', 'a_l1', 2, 0, R),
          arrow('s1', 'a_g1', 4, 0, R),
          arrow('s1', 'a_l2', 6, 0, R),
          arrow('s1', 'a_sw_flip', 7, 0, R),
          arrow('s1', 'a_side', 0, 7, R),
        ],
      },
    ],
    mechanics: [
      ...portalPair('s1', 'p1', 0, 2, 1, 2),
      keyDef('s1', 'k1', 1, 5),
      lockDef('s1', 'a_l1', 'k1'),
      switchDef('s1', 'sw1', 2, 4, ['g1'], 'toggle', false),
      gateDef('s1', 'g1', 4, 4, ['sw1', 'sw2'], false),
      keyDef('s1', 'k2', 4, 6),
      lockDef('s1', 'a_l2', 'k2'),
      switchDef('s1', 'sw2', 7, 4, ['g1'], 'toggle', false),
    ],
    expectedMinMoves: 6,
  }),

  buildLevel({
    id: 195,
    name: 'Quantum Bounce',
    tier: 'expert',
    tierLabel: 'Expert',
    rewardCoins: 115,
    allowWaitTick: true,
    stages: [
      {
        id: 's1',
        size: 8,
        arrows: [
          arrow('s1', 'a_k', 0, 0, R),
          arrow('s1', 'a_l', 4, 0, R),
          arrow('s1', 'a_sw', 6, 0, R),
          arrow('s1', 'a_blk', 7, 7, R),
          arrow('s1', 'a_top', 0, 7, U),
        ],
      },
    ],
    mechanics: [
      ...portalPair('s1', 'p1', 0, 2, 2, 2),
      ...portalPair('s1', 'p2', 2, 5, 5, 1),
      changerDef('s1', 'c1', 5, 4, 'ccw90'),
      keyDef('s1', 'k1', 3, 4),
      lockDef('s1', 'a_l', 'k1'),
      blockerDef('s1', 'b1', [{ r: 4, c: 3 }, { r: 3, c: 3 }], 0, 1, 'ping_pong', 'after_action'),
      switchDef('s1', 'sw1', 6, 3, [], 'activate', false),
    ],
    expectedMinMoves: 5,
  }),

  buildLevel({
    id: 196,
    name: 'Relay Nexus',
    tier: 'expert',
    tierLabel: 'Expert',
    rewardCoins: 115,
    stages: [
      {
        id: 's1',
        size: 8,
        arrows: [
          arrow('s1', 'a_k', 0, 0, R),
          arrow('s1', 'a_s1', 2, 0, R),
          arrow('s1', 'a_g1', 4, 0, R),
          arrow('s1', 'a_g2', 6, 0, R),
          arrow('s1', 'a_s2', 7, 0, R),
          arrow('s1', 'a_clr', 1, 7, R),
        ],
      },
    ],
    mechanics: [
      keyDef('s1', 'nk', 0, 4),
      lockDef('s1', 'a_s1', 'nk'),
      changerDef('s1', 'c1', 2, 3, 'cw90'),
      changerDef('s1', 'c2', 3, 3, 'ccw90'),
      switchDef('s1', 'sw1', 3, 5, ['g1'], 'activate', false),
      switchDef('s1', 'sw2', 7, 4, ['g1', 'g2'], 'toggle', false),
      gateDef('s1', 'g1', 4, 4, ['sw1', 'sw2'], false),
      gateDef('s1', 'g2', 6, 4, ['sw2'], false),
    ],
    expectedMinMoves: 6,
  }),

  buildLevel({
    id: 197,
    name: 'Twin-Stage Matrix',
    tier: 'expert',
    tierLabel: 'Expert',
    rewardCoins: 120,
    stages: [
      {
        id: 's1',
        size: 7,
        arrows: [
          arrow('s1', 'a_k', 1, 0, R),
          arrow('s1', 'a_sw', 4, 0, R),
          arrow('s1', 'a_out', 6, 6, D),
        ],
      },
      {
        id: 's2',
        size: 7,
        arrows: [
          arrow('s2', 'b_lk', 1, 0, R),
          arrow('s2', 'b_gt', 4, 0, R),
          arrow('s2', 'b_end', 6, 0, L),
        ],
      },
    ],
    mechanics: [
      ...portalPair('s1', 'p1', 1, 2, 2, 1),
      keyDef('s1', 'mk', 2, 4),
      changerDef('s1', 'c1', 4, 3, 'cw90'),
      switchDef('s1', 'msw', 5, 3, ['mg'], 'activate', false),
      lockDef('s2', 'b_lk', 'mk'),
      gateDef('s2', 'mg', 4, 3, ['msw'], false),
      transitionDef('s1', 's2', true, true),
    ],
    goalTargetStageId: 's2',
    expectedMinMoves: 7,
  }),

  buildLevel({
    id: 198,
    name: 'Overdrive Corridor',
    tier: 'expert',
    tierLabel: 'Expert',
    rewardCoins: 125,
    allowWaitTick: true,
    stages: [
      {
        id: 's1',
        size: 9,
        arrows: [
          arrow('s1', 'a_k1', 0, 0, R),
          arrow('s1', 'a_l1', 2, 0, R),
          arrow('s1', 'a_l2', 4, 0, R),
          arrow('s1', 'a_g', 7, 0, R),
          arrow('s1', 'a_top', 0, 8, U),
          arrow('s1', 'a_bot', 8, 8, R),
        ],
      },
    ],
    mechanics: [
      ...portalPair('s1', 'p1', 0, 2, 1, 2),
      keyDef('s1', 'k1', 1, 5),
      lockDef('s1', 'a_l1', 'k1'),
      changerDef('s1', 'c1', 2, 4, 'cw90'),
      keyDef('s1', 'k2', 3, 4),
      lockDef('s1', 'a_l2', 'k2'),
      switchDef('s1', 'sw1', 4, 5, ['g1'], 'activate', false),
      gateDef('s1', 'g1', 7, 5, ['sw1'], false),
      blockerDef('s1', 'b1', [{ r: 7, c: 6 }, { r: 6, c: 6 }], 0, 1, 'ping_pong', 'after_action'),
    ],
    expectedMinMoves: 6,
  }),

  buildLevel({
    id: 199,
    name: 'Eye of the Storm',
    tier: 'expert',
    tierLabel: 'Expert',
    rewardCoins: 130,
    allowWaitTick: true,
    stages: [
      {
        id: 's1',
        size: 7,
        arrows: [
          arrow('s1', 'a_k', 0, 0, R),
          arrow('s1', 'a_sw', 3, 0, R),
          arrow('s1', 'a_clr', 6, 3, D),
        ],
      },
      {
        id: 's2',
        size: 8,
        arrows: [
          arrow('s2', 'b_lk', 2, 0, R),
          arrow('s2', 'b_gt', 5, 0, R),
          arrow('s2', 'b_out', 7, 7, R),
        ],
      },
    ],
    mechanics: [
      ...portalPair('s1', 'p1', 0, 2, 1, 2),
      keyDef('s1', 'eye_k', 1, 5),
      switchDef('s1', 'eye_sw', 3, 4, ['eye_g'], 'activate', false),
      changerDef('s1', 'c1', 3, 2, 'set', R),
      lockDef('s2', 'b_lk', 'eye_k'),
      gateDef('s2', 'eye_g', 5, 3, ['eye_sw'], false),
      blockerDef('s2', 'b_dr', [{ r: 5, c: 5 }, { r: 4, c: 5 }], 0, 1, 'ping_pong', 'after_action'),
      transitionDef('s1', 's2', true, true),
    ],
    goalTargetStageId: 's2',
    expectedMinMoves: 7,
  }),

  // =========================================================================
  // LEVEL 200: WORLD FINALE (3-stage boss puzzle combining all mechanics!)
  // =========================================================================
  buildLevel({
    id: 200,
    name: 'Tempest Core',
    tier: 'boss_finale',
    tierLabel: 'World Finale',
    rewardCoins: 250,
    tutorial: 'World 4 Finale: Clear all 3 interconnected stages carrying your keys and relay switch to shut down the Tempest Core.',
    allowWaitTick: true,
    stages: [
      {
        id: 'storm_entry',
        size: 6,
        arrows: [
          arrow('storm_entry', 'e_key', 1, 0, R),
          arrow('storm_entry', 'e_sw', 4, 0, R),
          arrow('storm_entry', 'e_exit', 5, 5, D),
        ],
      },
      {
        id: 'storm_nexus',
        size: 7,
        arrows: [
          arrow('storm_nexus', 'n_lock', 1, 0, R),
          arrow('storm_nexus', 'n_bend', 4, 0, R),
          arrow('storm_nexus', 'n_end', 6, 6, R),
        ],
      },
      {
        id: 'storm_core',
        size: 8,
        arrows: [
          arrow('storm_core', 'c_lock', 1, 0, R),
          arrow('storm_core', 'c_gate', 4, 0, R),
          arrow('storm_core', 'c_final', 6, 0, R),
        ],
      },
    ],
    mechanics: [
      // Stage 1: Portal bypass collects Key A; Activate Switch opens Core Gate (carried to Stage 3!)
      ...portalPair('storm_entry', 'entry_p', 1, 1, 2, 1),
      keyDef('storm_entry', 'key_alpha', 2, 4),
      switchDef('storm_entry', 'core_relay', 4, 3, ['core_gate'], 'activate', false),

      // Stage 2: Key A unlocks Nexus bolt collecting Key B; Direction Changer + Moving Blocker guard lane
      lockDef('storm_nexus', 'n_lock', 'key_alpha'),
      keyDef('storm_nexus', 'key_beta', 1, 4),
      changerDef('storm_nexus', 'n_dc', 4, 3, 'ccw90'),
      blockerDef('storm_nexus', 'n_drone', [{ r: 2, c: 3 }, { r: 2, c: 4 }], 0, 1, 'ping_pong', 'after_action'),

      // Stage 3: Key B unlocks Core bolt; carried Relay Switch opened core_gate; Dual Portal + Final Clear
      lockDef('storm_core', 'c_lock', 'key_beta'),
      gateDef('storm_core', 'core_gate', 4, 4, ['core_relay'], false),
      ...portalPair('storm_core', 'core_p', 6, 2, 6, 5),
      blockerDef('storm_core', 'c_drone', [{ r: 4, c: 6 }, { r: 5, c: 6 }], 0, 1, 'ping_pong', 'after_action'),

      transitionDef('storm_entry', 'storm_nexus', true, true),
      transitionDef('storm_nexus', 'storm_core', true, true),
    ],
    goalTargetStageId: 'storm_core',
    expectedMinMoves: 11,
  }),
];

export function getWorld4PrototypeLevel(id: number): World4PrototypeLevel | null {
  return WORLD_4_PROTOTYPE_LEVELS.find((l) => l.id === id) ?? null;
}
