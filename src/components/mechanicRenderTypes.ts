import {
  DirectionTransform,
  MechanicLevelConfig,
  MechanicState,
  SwitchMode,
} from '../game/mechanics';
import { Direction } from '../game/types';

/**
 * Pure rendering boundary interfaces for future Worlds 4–10 mechanic tiles.
 * Kept isolated from classic GameBoard.tsx so classic rendering stays untouched.
 */
export type MechanicOverlayKind =
  | 'portal'
  | 'key'
  | 'switch'
  | 'gate'
  | 'direction_changer'
  | 'moving_blocker'
  | 'locked_arrow_badge'
  | 'stage_transition';

export interface MechanicVisualToken {
  readonly kind: MechanicOverlayKind;
  readonly label: string;
  readonly symbol: string;
  readonly primary: string;
  readonly accent: string;
  readonly surface: string;
  readonly border: string;
}

/**
 * Isolated Logic Storm palette descriptors (electric blue, deep navy, cyan).
 * Prepared for future interactive GameBoard integration without altering classic rendering.
 */
export const LOGIC_STORM_VISUAL_TOKENS: Readonly<Record<MechanicOverlayKind, MechanicVisualToken>> = {
  portal: {
    kind: 'portal',
    label: 'Portal',
    symbol: '◎',
    primary: '#0EA5E9',
    accent: '#22D3EE',
    surface: 'rgba(14, 165, 233, 0.18)',
    border: '#22D3EE',
  },
  key: {
    kind: 'key',
    label: 'Key',
    symbol: '⚿',
    primary: '#F59E0B',
    accent: '#FDE68A',
    surface: 'rgba(245, 158, 11, 0.16)',
    border: '#F59E0B',
  },
  locked_arrow_badge: {
    kind: 'locked_arrow_badge',
    label: 'Locked',
    symbol: '🔒',
    primary: '#0B1E3D',
    accent: '#F59E0B',
    surface: 'rgba(11, 30, 61, 0.72)',
    border: '#F59E0B',
  },
  switch: {
    kind: 'switch',
    label: 'Switch',
    symbol: '◈',
    primary: '#06B6D4',
    accent: '#A5F3FC',
    surface: 'rgba(6, 182, 212, 0.18)',
    border: '#22D3EE',
  },
  gate: {
    kind: 'gate',
    label: 'Gate',
    symbol: '▤',
    primary: '#1E3A8A',
    accent: '#38BDF8',
    surface: 'rgba(30, 58, 138, 0.34)',
    border: '#0EA5E9',
  },
  direction_changer: {
    kind: 'direction_changer',
    label: 'Redirect',
    symbol: '↻',
    primary: '#22D3EE',
    accent: '#E0F2FE',
    surface: 'rgba(34, 211, 238, 0.16)',
    border: '#38BDF8',
  },
  moving_blocker: {
    kind: 'moving_blocker',
    label: 'Blocker',
    symbol: '▪',
    primary: '#0B1E3D',
    accent: '#0EA5E9',
    surface: 'rgba(11, 30, 61, 0.88)',
    border: '#38BDF8',
  },
  stage_transition: {
    kind: 'stage_transition',
    label: 'Next Stage',
    symbol: '»',
    primary: '#0284C7',
    accent: '#67E8F9',
    surface: 'rgba(2, 132, 199, 0.22)',
    border: '#22D3EE',
  },
};

export interface MechanicRenderCell {
  readonly id: string;
  readonly kind: MechanicOverlayKind;
  readonly r: number;
  readonly c: number;
  readonly active?: boolean;
  readonly open?: boolean;
  readonly pairId?: string;
  readonly keyId?: string;
  readonly requiredKeyId?: string;
  readonly switchMode?: SwitchMode;
  readonly transform?: DirectionTransform;
  readonly setDir?: Direction;
  readonly blockerId?: string;
  readonly tileId?: string;
}

export interface MechanicBoardLayerProps {
  readonly size: number;
  readonly cells: readonly MechanicRenderCell[];
  readonly activeStageId: string;
  readonly hintArrowId?: string | null;
}

/**
 * Projects an immutable MechanicState onto typed cell descriptors for future UI layers.
 * Zero DOM dependencies and zero mutation.
 */
export function deriveMechanicRenderCells(
  config: MechanicLevelConfig,
  state: MechanicState
): MechanicRenderCell[] {
  const stage = config.stages.find((s) => s.id === state.stageId);
  if (!stage) return [];

  const removed = new Set(state.removedArrowIds);
  const ownedKeys = new Set(state.ownedKeyIds);
  const cells: MechanicRenderCell[] = [];

  for (const m of config.mechanics) {
    if (m.type === 'stage_transition' || m.stageId !== stage.id) continue;

    switch (m.type) {
      case 'portal':
        cells.push({ id: m.id, kind: 'portal', r: m.r, c: m.c, pairId: m.pairId, active: true });
        break;
      case 'key':
        cells.push({
          id: m.id,
          kind: 'key',
          r: m.r,
          c: m.c,
          keyId: m.keyId,
          active: !ownedKeys.has(m.keyId),
        });
        break;
      case 'locked_arrow': {
        const arrow = stage.arrows.find((a) => a.id === m.tileId);
        if (arrow && !removed.has(arrow.id)) {
          cells.push({
            id: m.id,
            kind: 'locked_arrow_badge',
            r: arrow.r,
            c: arrow.c,
            tileId: arrow.id,
            requiredKeyId: m.requiredKeyId,
            active: !ownedKeys.has(m.requiredKeyId),
          });
        }
        break;
      }
      case 'switch':
        cells.push({
          id: m.id,
          kind: 'switch',
          r: m.r,
          c: m.c,
          switchMode: m.mode,
          active: Boolean(state.switchStates[m.switchId]),
        });
        break;
      case 'gate':
        cells.push({
          id: m.id,
          kind: 'gate',
          r: m.r,
          c: m.c,
          open: Boolean(state.gateStates[m.gateId]),
        });
        break;
      case 'direction_changer':
        cells.push({
          id: m.id,
          kind: 'direction_changer',
          r: m.r,
          c: m.c,
          transform: m.transform,
          setDir: m.setDir,
          active: true,
        });
        break;
      case 'moving_blocker': {
        const bs = state.blockerStates[m.blockerId];
        const pt = bs ? m.path[bs.pathIndex] : m.path[m.initialPathIndex];
        if (pt) {
          cells.push({
            id: m.id,
            kind: 'moving_blocker',
            r: pt.r,
            c: pt.c,
            blockerId: m.blockerId,
            active: true,
          });
        }
        break;
      }
    }
  }

  for (const arrow of stage.arrows) {
    if (arrow.requiredKeyId && !removed.has(arrow.id)) {
      const alreadyHas = cells.some(
        (cell) => cell.kind === 'locked_arrow_badge' && cell.tileId === arrow.id
      );
      if (!alreadyHas) {
        cells.push({
          id: `inline_lock_${arrow.id}`,
          kind: 'locked_arrow_badge',
          r: arrow.r,
          c: arrow.c,
          tileId: arrow.id,
          requiredKeyId: arrow.requiredKeyId,
          active: !ownedKeys.has(arrow.requiredKeyId),
        });
      }
    }
  }

  return cells;
}
