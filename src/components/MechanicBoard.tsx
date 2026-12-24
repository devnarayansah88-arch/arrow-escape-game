import React, { useMemo } from 'react';
import { KeyRound, Lock, LockOpen, RotateCw, RotateCcw, ArrowRightLeft } from 'lucide-react';
import {
  DirectionTransform,
  MechanicLevelConfig,
  MechanicState,
  MechanicTile,
  MovingBlockerDefinition,
  StageTransitionDefinition,
} from '../game/mechanics';
import { Direction } from '../game/types';
import { ArrowGlyph } from './ArrowGlyph';
import {
  deriveMechanicRenderCells,
  LOGIC_STORM_VISUAL_TOKENS,
  MechanicRenderCell,
} from './mechanicRenderTypes';

export interface MechanicStageIndicator {
  readonly id: string;
  readonly index: number;
  readonly label: string;
  readonly size: number;
  readonly remainingArrows: number;
  readonly totalArrows: number;
  readonly status: 'pending' | 'active' | 'cleared';
}

export interface MechanicBoardProps {
  readonly config: MechanicLevelConfig;
  readonly state: MechanicState;
  readonly stagesProgress?: readonly MechanicStageIndicator[];
  readonly outgoingTransition?: StageTransitionDefinition | null;
  readonly hintArrowId?: string | null;
  readonly errorArrowId?: string | null;
  readonly errorSeq?: number;
  readonly disabled?: boolean;
  readonly onTapArrow: (arrowId: string) => void;
  readonly onAdvanceStage?: () => void;
  readonly canAdvanceStage?: boolean;
}

const DIR_NAME: Readonly<Record<Direction, string>> = {
  [Direction.Up]: 'Up',
  [Direction.Right]: 'Right',
  [Direction.Down]: 'Down',
  [Direction.Left]: 'Left',
};

const DIR_SHORT: Readonly<Record<Direction, string>> = {
  [Direction.Up]: '↑',
  [Direction.Right]: '→',
  [Direction.Down]: '↓',
  [Direction.Left]: '←',
};

const PORTAL_PAIR_STYLES = [
  { ring: '#22D3EE', core: '#0EA5E9', tint: 'rgba(14, 165, 233, 0.24)' },
  { ring: '#38BDF8', core: '#0284C7', tint: 'rgba(2, 132, 199, 0.26)' },
  { ring: '#67E8F9', core: '#0891B2', tint: 'rgba(8, 145, 178, 0.26)' },
  { ring: '#7DD3FC', core: '#1D4ED8', tint: 'rgba(29, 78, 216, 0.26)' },
];

function shortCode(raw: string | undefined, fallback: string): string {
  if (!raw) return fallback;
  const cleaned = raw.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  if (cleaned.length <= 2) return cleaned || fallback;
  const digitMatch = cleaned.match(/\d+$/);
  if (digitMatch) {
    return `${cleaned[0]}${digitMatch[0]}`.slice(0, 3);
  }
  return cleaned.slice(0, 2);
}

function getChangerLabel(transform: DirectionTransform | undefined, setDir?: Direction): string {
  switch (transform) {
    case 'cw90':
      return '90°';
    case 'ccw90':
      return '90°';
    case 'flip180':
      return '180°';
    case 'set':
      return setDir !== undefined ? DIR_SHORT[setDir] : 'SET';
    default:
      return 'DIR';
  }
}

function getChangerAria(transform: DirectionTransform | undefined, setDir?: Direction): string {
  switch (transform) {
    case 'cw90':
      return 'Direction changer clockwise 90 degrees';
    case 'ccw90':
      return 'Direction changer counter-clockwise 90 degrees';
    case 'flip180':
      return 'Direction changer reverse 180 degrees';
    case 'set':
      return `Direction changer set to ${setDir !== undefined ? DIR_NAME[setDir] : 'fixed direction'}`;
    default:
      return 'Direction changer';
  }
}

interface FloorOverlayProps {
  readonly cell: MechanicRenderCell;
  readonly pairLabel: string;
  readonly pairStyleIdx: number;
  readonly isEntryPortal: boolean;
  readonly dense: boolean;
}

const FloorOverlay = React.memo<FloorOverlayProps>(
  ({ cell, pairLabel, pairStyleIdx, isEntryPortal, dense }) => {
    switch (cell.kind) {
      case 'portal': {
        const ps = PORTAL_PAIR_STYLES[pairStyleIdx % PORTAL_PAIR_STYLES.length];
        return (
          <div
            className="pointer-events-none absolute inset-0.5 flex flex-col items-center justify-center rounded-lg"
            style={{
              backgroundColor: ps.tint,
              border: `1.5px dashed ${ps.ring}`,
            }}
            aria-label={`Portal pair ${pairLabel} ${isEntryPortal ? 'entry' : 'exit'}`}
          >
            <div
              className="ls-portal-ring absolute inset-1 rounded-full"
              style={{
                border: `1.5px dotted ${ps.ring}`,
                opacity: 0.85,
              }}
            />
            <span
              className="relative z-[1] font-mono-num font-bold leading-none text-cyan-50"
              style={{ fontSize: dense ? '9px' : '11px' }}
            >
              {pairLabel}
            </span>
            {!dense && (
              <span
                className="relative z-[1] mt-0.5 font-mono-num text-[7px] font-semibold uppercase tracking-wider text-cyan-200"
                aria-hidden="true"
              >
                {isEntryPortal ? 'IN' : 'OUT'}
              </span>
            )}
          </div>
        );
      }

      case 'key': {
        const tok = LOGIC_STORM_VISUAL_TOKENS.key;
        const collected = !cell.active;
        return (
          <div
            className="pointer-events-none absolute inset-0.5 flex flex-col items-center justify-center rounded-lg"
            style={{
              backgroundColor: collected ? 'rgba(245, 158, 11, 0.05)' : tok.surface,
              border: collected ? '1px dashed rgba(245, 158, 11, 0.28)' : `1.5px solid ${tok.border}`,
              opacity: collected ? 0.45 : 1,
            }}
            aria-label={
              collected
                ? `Key ${cell.keyId ?? ''} collected`
                : `Key ${cell.keyId ?? ''} available`
            }
          >
            <KeyRound
              className={dense ? 'h-3 w-3' : 'h-3.5 w-3.5'}
              style={{ color: collected ? '#94A3B8' : tok.accent }}
              aria-hidden="true"
            />
            <span
              className="font-mono-num font-bold leading-none"
              style={{
                fontSize: dense ? '7px' : '9px',
                color: collected ? '#94A3B8' : '#FEF3C7',
              }}
            >
              {collected ? 'OK' : shortCode(cell.keyId, 'K')}
            </span>
          </div>
        );
      }

      case 'switch': {
        const tok = LOGIC_STORM_VISUAL_TOKENS.switch;
        const isOn = Boolean(cell.active);
        return (
          <div
            className="pointer-events-none absolute inset-0.5 flex flex-col items-center justify-center rounded-lg"
            style={{
              backgroundColor: isOn ? 'rgba(34, 211, 238, 0.28)' : 'rgba(11, 30, 61, 0.78)',
              border: `1.5px solid ${isOn ? tok.border : '#334155'}`,
            }}
            aria-label={`Switch ${isOn ? 'ON' : 'OFF'} (${cell.switchMode ?? 'activate'})`}
          >
            <span
              className="font-mono-num font-bold leading-none"
              style={{
                fontSize: dense ? '8px' : '10px',
                color: isOn ? '#ECFEFF' : '#94A3B8',
              }}
            >
              {isOn ? 'ON' : 'OFF'}
            </span>
            {!dense && (
              <span
                className="mt-0.5 font-mono-num text-[7px] font-semibold uppercase tracking-wide"
                style={{ color: isOn ? '#67E8F9' : '#64748B' }}
                aria-hidden="true"
              >
                {cell.switchMode === 'toggle' ? '⇄ TGL' : 'ACT'}
              </span>
            )}
          </div>
        );
      }

      case 'gate': {
        const tok = LOGIC_STORM_VISUAL_TOKENS.gate;
        const isOpen = Boolean(cell.open);
        return (
          <div
            className="pointer-events-none absolute inset-0.5 overflow-hidden rounded-lg"
            style={{
              border: isOpen
                ? '1.5px dashed rgba(56, 189, 248, 0.45)'
                : `2px solid ${tok.border}`,
              backgroundColor: isOpen ? 'rgba(14, 165, 233, 0.08)' : 'rgba(11, 30, 61, 0.65)',
            }}
            aria-label={isOpen ? 'Gate open' : 'Gate closed'}
          >
            <div
              className="ls-gate-panel flex h-full w-full flex-col items-center justify-center gap-0.5"
              style={{
                backgroundColor: tok.primary,
                opacity: isOpen ? 0.14 : 0.96,
                transform: isOpen ? 'scaleY(0.16)' : 'scaleY(1)',
              }}
            >
              <span
                className="block h-[2px] w-3/4 rounded-full bg-sky-300/80"
                aria-hidden="true"
              />
              <span
                className="font-mono-num font-bold leading-none text-sky-100"
                style={{ fontSize: dense ? '6px' : '8px' }}
              >
                {isOpen ? '' : 'GATE'}
              </span>
              <span
                className="block h-[2px] w-3/4 rounded-full bg-sky-300/80"
                aria-hidden="true"
              />
            </div>
            {isOpen && (
              <span
                className="absolute inset-0 flex items-center justify-center font-mono-num font-bold text-sky-300/80"
                style={{ fontSize: dense ? '6px' : '8px' }}
                aria-hidden="true"
              >
                OPEN
              </span>
            )}
          </div>
        );
      }

      case 'direction_changer': {
        const tok = LOGIC_STORM_VISUAL_TOKENS.direction_changer;
        const label = getChangerLabel(cell.transform, cell.setDir);
        const iconClass = dense ? 'h-2.5 w-2.5' : 'h-3.5 w-3.5';
        return (
          <div
            className="pointer-events-none absolute inset-0.5 flex flex-col items-center justify-center rounded-lg"
            style={{
              backgroundColor: tok.surface,
              border: `1.5px solid ${tok.border}`,
            }}
            aria-label={getChangerAria(cell.transform, cell.setDir)}
          >
            {cell.transform === 'cw90' && (
              <RotateCw className={iconClass} style={{ color: tok.accent }} aria-hidden="true" />
            )}
            {cell.transform === 'ccw90' && (
              <RotateCcw className={iconClass} style={{ color: tok.accent }} aria-hidden="true" />
            )}
            {cell.transform === 'flip180' && (
              <ArrowRightLeft className={iconClass} style={{ color: tok.accent }} aria-hidden="true" />
            )}
            <span
              className="font-mono-num font-bold leading-none text-sky-50"
              style={{ fontSize: dense ? '8px' : '10px' }}
            >
              {label}
            </span>
          </div>
        );
      }

      default:
        return null;
    }
  }
);

FloorOverlay.displayName = 'FloorOverlay';

interface MechanicArrowButtonProps {
  readonly arrow: MechanicTile;
  readonly locked: boolean;
  readonly requiredKeyId?: string;
  readonly isHint: boolean;
  readonly isError: boolean;
  readonly errorSeq: number;
  readonly dense: boolean;
  readonly disabled: boolean;
  readonly onTapArrow: (arrowId: string) => void;
}

const MechanicArrowButton = React.memo<MechanicArrowButtonProps>(
  ({
    arrow,
    locked,
    requiredKeyId,
    isHint,
    isError,
    errorSeq,
    dense,
    disabled,
    onTapArrow,
  }) => {
    const lockTok = LOGIC_STORM_VISUAL_TOKENS.locked_arrow_badge;
    const keyTag = shortCode(requiredKeyId, 'K');

    const bg = locked
      ? '#102442'
      : isHint
        ? '#0284C7'
        : '#0EA5E9';
    const shade = locked ? '#071426' : '#0369A1';
    const border = locked
      ? `1.5px dashed ${lockTok.border}`
      : isHint
        ? '2px solid #FDE68A'
        : isError
          ? '2px solid #F87171'
          : '1px solid #38BDF8';

    const label = locked
      ? `Locked arrow pointing ${DIR_NAME[arrow.dir]} at row ${arrow.r + 1}, column ${arrow.c + 1}. Requires key ${requiredKeyId ?? ''}`
      : `Arrow pointing ${DIR_NAME[arrow.dir]} at row ${arrow.r + 1}, column ${arrow.c + 1}${isHint ? '. Suggested hint move.' : ''}`;

    return (
      <button
        key={isError ? `${arrow.id}-err-${errorSeq}` : arrow.id}
        type="button"
        disabled={disabled}
        onClick={() => onTapArrow(arrow.id)}
        aria-label={label}
        aria-disabled={locked || disabled}
        className={[
          'relative z-10 flex h-full w-full items-center justify-center rounded-lg cursor-pointer transition-transform duration-100 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 focus-visible:ring-offset-1 focus-visible:ring-offset-[#08142A]',
          isHint ? 'ls-hint-pulse' : '',
          isError ? 'ls-invalid-shake' : '',
          disabled ? 'cursor-default opacity-80' : '',
        ].join(' ')}
        style={{
          backgroundColor: bg,
          border,
          boxShadow: isHint
            ? `0 0 0 2px rgba(253, 230, 138, 0.85), 0 3px 0 0 ${shade}`
            : `0 ${dense ? 2 : 3}px 0 0 ${shade}`,
        }}
      >
        <ArrowGlyph
          dir={arrow.dir}
          color={locked ? '#93C5FD' : '#F8FAFC'}
          size={dense ? '68%' : '62%'}
          strokeWidth={dense ? 3.5 : 3.2}
          skinId="classic"
        />
        {requiredKeyId && (
          <span
            className="pointer-events-none absolute -right-0.5 -top-0.5 flex items-center gap-0.5 rounded px-1 py-[1px] font-mono-num font-bold leading-none"
            style={{
              backgroundColor: locked ? '#0B1E3D' : 'rgba(16, 185, 129, 0.92)',
              border: locked ? `1px solid ${lockTok.border}` : '1px solid #6EE7B7',
              color: locked ? '#FDE68A' : '#022C22',
              fontSize: dense ? '6px' : '8px',
            }}
            aria-hidden="true"
          >
            {locked ? (
              <Lock className="h-2 w-2" />
            ) : (
              <LockOpen className="h-2 w-2" />
            )}
            <span>{keyTag}</span>
          </span>
        )}
      </button>
    );
  }
);

MechanicArrowButton.displayName = 'MechanicArrowButton';

export const MechanicBoard: React.FC<MechanicBoardProps> = React.memo(
  ({
    config,
    state,
    stagesProgress,
    outgoingTransition,
    hintArrowId = null,
    errorArrowId = null,
    errorSeq = 0,
    disabled = false,
    onTapArrow,
    onAdvanceStage,
    canAdvanceStage = false,
  }) => {
    const currentStage = useMemo(
      () => config.stages.find((s) => s.id === state.stageId) ?? config.stages[0],
      [config.stages, state.stageId]
    );
    const size = currentStage.size;
    const dense = size >= 8;
    const gapPx = size <= 5 ? 6 : size <= 7 ? 4 : 3;
    const padPx = size <= 6 ? 10 : 6;

    const renderCells = useMemo(
      () => deriveMechanicRenderCells(config, state),
      [config, state]
    );

    const floorByCoord = useMemo(() => {
      const map = new Map<string, MechanicRenderCell>();
      for (const cell of renderCells) {
        if (
          cell.kind === 'portal' ||
          cell.kind === 'key' ||
          cell.kind === 'switch' ||
          cell.kind === 'gate' ||
          cell.kind === 'direction_changer'
        ) {
          map.set(`${cell.r},${cell.c}`, cell);
        }
      }
      return map;
    }, [renderCells]);

    const portalMeta = useMemo(() => {
      const pairIndexMap = new Map<string, number>();
      const entryPortalIds = new Set<string>();
      const seenPairs = new Map<string, number>();
      for (const cell of renderCells) {
        if (cell.kind !== 'portal' || !cell.pairId) continue;
        if (!pairIndexMap.has(cell.pairId)) {
          pairIndexMap.set(cell.pairId, pairIndexMap.size);
        }
        const seen = seenPairs.get(cell.pairId) ?? 0;
        if (seen === 0) entryPortalIds.add(cell.id);
        seenPairs.set(cell.pairId, seen + 1);
      }
      return { pairIndexMap, entryPortalIds };
    }, [renderCells]);

    const arrowByCoord = useMemo(() => {
      const removed = new Set(state.removedArrowIds);
      const map = new Map<string, MechanicTile>();
      for (const a of currentStage.arrows) {
        if (!removed.has(a.id)) {
          map.set(`${a.r},${a.c}`, a);
        }
      }
      return map;
    }, [currentStage.arrows, state.removedArrowIds]);

    const lockedKeyByArrowId = useMemo(() => {
      const map = new Map<string, string>();
      for (const a of currentStage.arrows) {
        if (a.requiredKeyId) map.set(a.id, a.requiredKeyId);
      }
      for (const m of config.mechanics) {
        if (m.type === 'locked_arrow' && m.stageId === currentStage.id) {
          map.set(m.tileId, m.requiredKeyId);
        }
      }
      return map;
    }, [config.mechanics, currentStage.arrows, currentStage.id]);

    const ownedKeySet = useMemo(() => new Set(state.ownedKeyIds), [state.ownedKeyIds]);

    const stageBlockers = useMemo(
      () =>
        config.mechanics.filter(
          (m): m is MovingBlockerDefinition =>
            m.type === 'moving_blocker' && m.stageId === currentStage.id
        ),
      [config.mechanics, currentStage.id]
    );

    const blockerPathCells = useMemo(() => {
      const set = new Set<string>();
      for (const b of stageBlockers) {
        for (const pt of b.path) {
          set.add(`${pt.r},${pt.c}`);
        }
      }
      return set;
    }, [stageBlockers]);

    const gridCoords = useMemo(
      () =>
        Array.from({ length: size * size }, (_, idx) => ({
          r: Math.floor(idx / size),
          c: idx % size,
        })),
      [size]
    );

    const hasMultipleStages = stagesProgress && stagesProgress.length > 1;
    const cellPct = 100 / size;

    return (
      <div className="flex w-full min-w-0 flex-col items-center gap-2.5">
        {/* Stage Indicator Bar (for multi-stage levels) */}
        {hasMultipleStages && (
          <div
            className="flex w-full max-w-[460px] flex-col gap-1.5 rounded-xl px-3 py-2"
            style={{
              backgroundColor: '#0B1E3D',
              border: '1px solid rgba(34, 211, 238, 0.28)',
            }}
            aria-label="Stage progress"
          >
            <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-sky-100">
              <span>
                Stage{' '}
                {stagesProgress.findIndex((s) => s.status === 'active') + 1 || stagesProgress.length}{' '}
                of {stagesProgress.length}
              </span>
              <span className="font-mono-num text-cyan-300">
                {size}×{size} · {arrowByCoord.size} left
              </span>
            </div>
            <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${stagesProgress.length}, minmax(0, 1fr))` }}>
              {stagesProgress.map((st) => {
                const bg =
                  st.status === 'cleared'
                    ? '#10B981'
                    : st.status === 'active'
                      ? '#22D3EE'
                      : 'rgba(148, 163, 184, 0.25)';
                return (
                  <div key={st.id} className="flex flex-col gap-1">
                    <div
                      className="h-1.5 w-full rounded-full transition-colors duration-200"
                      style={{ backgroundColor: bg }}
                    />
                    <span className="truncate font-mono-num text-[10px] text-sky-200/85">
                      {st.label} · {st.status === 'cleared' ? 'Done' : `${st.remainingArrows}/${st.totalArrows}`}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Board Frame */}
        <div
          className="relative mx-auto w-full select-none"
          style={{
            maxWidth: 'min(calc(100vw - 24px), 460px, calc(100svh - 270px))',
            minWidth: 'min(220px, 90vw)',
            aspectRatio: '1 / 1',
          }}
        >
          <div
            className="relative h-full w-full overflow-hidden rounded-2xl"
            style={{
              backgroundColor: '#08142A',
              border: '1px solid rgba(56, 189, 248, 0.35)',
              padding: `${padPx}px`,
              touchAction: 'manipulation',
              boxShadow: '0 18px 40px -18px rgba(2, 132, 199, 0.45)',
            }}
          >
            {/* Grid Cells + Floor Mechanics + Arrows */}
            <div
              className="relative grid h-full w-full"
              style={{
                gridTemplateColumns: `repeat(${size}, minmax(0, 1fr))`,
                gridTemplateRows: `repeat(${size}, minmax(0, 1fr))`,
                gap: `${gapPx}px`,
              }}
              role="grid"
              aria-label={`Logic Storm board, ${size} by ${size}`}
            >
              {gridCoords.map(({ r, c }) => {
                const key = `${r},${c}`;
                const floor = floorByCoord.get(key);
                const arrow = arrowByCoord.get(key);
                const onPatrolPath = blockerPathCells.has(key);
                const requiredKeyId = arrow ? lockedKeyByArrowId.get(arrow.id) : undefined;
                const locked = Boolean(requiredKeyId && !ownedKeySet.has(requiredKeyId));
                const pairIdx =
                  floor?.kind === 'portal' && floor.pairId
                    ? (portalMeta.pairIndexMap.get(floor.pairId) ?? 0)
                    : 0;
                const pairLabel = `P${pairIdx + 1}`;
                const isEntryPortal = floor ? portalMeta.entryPortalIds.has(floor.id) : false;

                return (
                  <div
                    key={key}
                    role="gridcell"
                    className="relative flex min-h-0 min-w-0 items-center justify-center rounded-lg"
                    style={{
                      backgroundColor: 'rgba(15, 35, 68, 0.65)',
                      border: onPatrolPath
                        ? '1px dashed rgba(56, 189, 248, 0.38)'
                        : '1px solid rgba(30, 58, 138, 0.5)',
                    }}
                  >
                    {onPatrolPath && !floor && !arrow && (
                      <span
                        className="pointer-events-none h-1.5 w-1.5 rounded-full bg-sky-400/50"
                        aria-hidden="true"
                      />
                    )}
                    {floor && (
                      <FloorOverlay
                        cell={floor}
                        pairLabel={pairLabel}
                        pairStyleIdx={pairIdx}
                        isEntryPortal={isEntryPortal}
                        dense={dense}
                      />
                    )}
                    {arrow && (
                      <MechanicArrowButton
                        arrow={arrow}
                        locked={locked}
                        requiredKeyId={requiredKeyId}
                        isHint={hintArrowId === arrow.id}
                        isError={errorArrowId === arrow.id}
                        errorSeq={errorSeq}
                        dense={dense}
                        disabled={disabled}
                        onTapArrow={onTapArrow}
                      />
                    )}
                  </div>
                );
              })}

              {/* Moving Blockers Overlay Layer (compositor transform for smooth patrol slides) */}
              {stageBlockers.length > 0 && (
                <div className="pointer-events-none absolute inset-0 z-20" aria-hidden="false">
                  {stageBlockers.map((b) => {
                    const bs = state.blockerStates[b.blockerId];
                    const pt = bs ? b.path[bs.pathIndex] : b.path[b.initialPathIndex];
                    if (!pt) return null;
                    const tok = LOGIC_STORM_VISUAL_TOKENS.moving_blocker;
                    return (
                      <div
                        key={b.id}
                        className="ls-blocker-token absolute left-0 top-0 flex items-center justify-center p-[2px]"
                        style={{
                          width: `${cellPct}%`,
                          height: `${cellPct}%`,
                          transform: `translate3d(${pt.c * 100}%, ${pt.r * 100}%, 0)`,
                        }}
                        aria-label={`Moving blocker at row ${pt.r + 1}, column ${pt.c + 1}`}
                      >
                        <div
                          className="flex h-full w-full flex-col items-center justify-center rounded-lg"
                          style={{
                            backgroundColor: tok.primary,
                            border: `2px solid ${tok.border}`,
                            boxShadow: 'inset 0 0 0 1px rgba(34, 211, 238, 0.28)',
                          }}
                        >
                          <span
                            className="font-mono-num font-bold leading-none text-cyan-200"
                            style={{ fontSize: dense ? '6px' : '8px' }}
                          >
                            BLK
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Inline Stage Transition Callout (shown only when stage is cleared and transition exists) */}
            {canAdvanceStage && outgoingTransition && (
              <div
                className="absolute inset-0 z-30 flex items-center justify-center bg-[#08142A]/82 p-4 backdrop-blur-[2px]"
                role="region"
                aria-label="Stage cleared"
              >
                <div
                  className="flex w-full max-w-[280px] flex-col items-center gap-3 rounded-2xl p-4 text-center"
                  style={{
                    backgroundColor: '#0B1E3D',
                    border: '1.5px solid #22D3EE',
                  }}
                >
                  <p className="font-display text-lg font-extrabold text-white">Stage Cleared</p>
                  <p className="text-xs leading-relaxed text-sky-100/90">
                    Keys {outgoingTransition.carryKeys ? 'carry over' : 'reset'} · Switches{' '}
                    {outgoingTransition.carrySwitches ? 'carry over' : 'reset'}
                  </p>
                  {onAdvanceStage && (
                    <button
                      type="button"
                      onClick={onAdvanceStage}
                      className="flex min-h-[44px] w-full items-center justify-center rounded-xl bg-sky-500 px-4 py-2 text-sm font-bold text-[#051020] cursor-pointer transition-colors hover:bg-sky-400 active:scale-[0.98]"
                    >
                      Advance to Next Stage
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }
);

MechanicBoard.displayName = 'MechanicBoard';

export default MechanicBoard;
