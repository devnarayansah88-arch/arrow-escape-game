import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowTile, ThemePalette } from '../game/types';
import { ArrowGlyph } from './ArrowGlyph';

interface BlockedEffect {
  tileId: number;
  blockerId: number;
  fromR: number;
  fromC: number;
  toR: number;
  toC: number;
}

interface GameBoardProps {
  size: number;
  tiles: ArrowTile[];
  theme: ThemePalette;
  exitingIds: Set<number>;
  blockedEffect: BlockedEffect | null;
  hintTileId: number | null;
  showBlockGuide: boolean;
  onTileTap: (tile: ArrowTile, el: HTMLElement) => void;
  levelKey: string;
  skinId?: string;
  skinGlowColor?: string;
}

const DIR_NAMES = ['Up', 'Right', 'Down', 'Left'];
const ZOOM_SCALE = 1.45;
const DRAG_TAP_THRESHOLD_PX = 8;

interface ArrowCellProps {
  r: number;
  c: number;
  size: number;
  gapPx: number;
  tile: ArrowTile | undefined;
  cellBg: string;
  cellBorder: string;
  tileRadius: number;
  shadePx: number;
  ringPx: number;
  showCellBorder: boolean;
  isExiting: boolean;
  isBumped: boolean;
  isBlocker: boolean;
  isHint: boolean;
  allowSpawn: boolean;
  fill: string;
  shade: string;
  iconColor: string;
  accentColor: string;
  hintColor: string;
  dangerColor: string;
  skinId: string;
  skinGlowColor?: string;
  onTileTap: (tile: ArrowTile, el: HTMLElement) => void;
}

const ArrowCell = React.memo<ArrowCellProps>(
  ({
    r,
    c,
    size,
    gapPx,
    tile,
    cellBg,
    cellBorder,
    tileRadius,
    shadePx,
    ringPx,
    showCellBorder,
    isExiting,
    isBumped,
    isBlocker,
    isHint,
    allowSpawn,
    fill,
    shade,
    iconColor,
    accentColor,
    hintColor,
    dangerColor,
    skinId,
    skinGlowColor,
    onTileTap,
  }) => {
    const dir = tile?.dir ?? 0;
    const animClass = isExiting
      ? `anim-exit-${dir}`
      : isBumped
        ? `anim-bump-${dir}`
        : isBlocker
          ? 'anim-blocker'
          : isHint
            ? 'anim-hint'
            : allowSpawn
              ? 'anim-spawn'
              : '';

    let exitX = '0px';
    let exitY = '0px';
    let exitDurationMs = 260;
    if (isExiting && tile) {
      let cellsToTravel = 1;
      if (tile.dir === 0) {
        cellsToTravel = r + 1.35;
        exitY = `calc(-${cellsToTravel * 100}% - ${r * gapPx}px)`;
      } else if (tile.dir === 1) {
        cellsToTravel = size - c + 0.35;
        exitX = `calc(${cellsToTravel * 100}% + ${(size - 1 - c) * gapPx}px)`;
      } else if (tile.dir === 2) {
        cellsToTravel = size - r + 0.35;
        exitY = `calc(${cellsToTravel * 100}% + ${(size - 1 - r) * gapPx}px)`;
      } else {
        cellsToTravel = c + 1.35;
        exitX = `calc(-${cellsToTravel * 100}% - ${c * gapPx}px)`;
      }
      exitDurationMs = Math.min(360, Math.max(200, Math.round(170 + cellsToTravel * 19)));
    }

    return (
      <div
        className="relative flex items-center justify-center"
        style={{
          backgroundColor: cellBg,
          border: showCellBorder ? `1px solid ${cellBorder}` : 'none',
          borderRadius: `${tileRadius}px`,
        }}
      >
        {tile && (
          <button
            type="button"
            onClick={(e) => onTileTap(tile, e.currentTarget)}
            aria-label={`Arrow pointing ${DIR_NAMES[tile.dir]} at row ${r + 1}, column ${c + 1}`}
            className={[
              'relative flex h-full w-full items-center justify-center cursor-pointer transition-[transform,filter] duration-100 md:hover:brightness-105 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1',
              animClass,
            ].join(' ')}
            style={
              {
                backgroundColor: fill,
                borderRadius: `${Math.max(4, tileRadius - 1)}px`,
                boxShadow: isHint
                  ? `0 0 0 ${ringPx}px ${hintColor}, 0 ${shadePx}px 0 0 ${shade}`
                  : isBlocker
                    ? `0 0 0 ${ringPx}px ${dangerColor}, 0 ${shadePx}px 0 0 ${shade}`
                    : skinGlowColor
                      ? `0 ${shadePx}px 0 0 ${shade}, 0 0 ${size >= 9 ? 5 : 8}px ${skinGlowColor}44`
                      : `0 ${shadePx}px 0 0 ${shade}`,
                '--tw-ring-color': accentColor,
                '--exit-x': exitX,
                '--exit-y': exitY,
                transform:
                  isExiting || isBumped || isBlocker || isHint ? undefined : 'translateZ(0)',
                animationDuration: isExiting ? `${exitDurationMs}ms` : undefined,
                animationDelay:
                  animClass === 'anim-spawn'
                    ? `${Math.min(180, (r + c) * 14)}ms`
                    : undefined,
                zIndex: isExiting ? 20 : isHint || isBlocker ? 15 : 1,
              } as React.CSSProperties
            }
          >
            <ArrowGlyph
              dir={tile.dir}
              color={iconColor}
              size={size >= 10 ? '78%' : size === 9 ? '76%' : size >= 8 ? '70%' : '62%'}
              strokeWidth={size >= 9 ? 3.8 : size >= 8 ? 3.5 : 3.2}
              skinId={skinId}
            />
          </button>
        )}
      </div>
    );
  }
);

ArrowCell.displayName = 'ArrowCell';

export const GameBoard: React.FC<GameBoardProps> = React.memo(({
  size,
  tiles,
  theme,
  exitingIds,
  blockedEffect,
  hintTileId,
  showBlockGuide,
  onTileTap,
  levelKey,
  skinId = 'classic',
  skinGlowColor,
}) => {
  // Play entrance stagger once per levelKey so clearing hints/blockers never replays anim-spawn
  const [spawnedKey, setSpawnedKey] = useState<string | null>(null);
  const allowSpawn = spawnedKey !== levelKey;

  // Optional zoom & safe clamped pan for dense 9x9 and 10x10 boards on small phones
  const zoomSupported = size >= 9;
  const [zoomed, setZoomed] = useState(false);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const frameRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
  }>({
    active: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
    moved: false,
  });
  const suppressNextTapRef = useRef(false);

  useEffect(() => {
    setZoomed(false);
    setPan({ x: 0, y: 0 });
    suppressNextTapRef.current = false;
    const timer = window.setTimeout(() => {
      setSpawnedKey(levelKey);
    }, 430);
    return () => window.clearTimeout(timer);
  }, [levelKey]);

  const clampPan = (x: number, y: number) => {
    const rect = frameRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    const maxOffsetX = (rect.width * (ZOOM_SCALE - 1)) / 2;
    const maxOffsetY = (rect.height * (ZOOM_SCALE - 1)) / 2;
    return {
      x: Math.max(-maxOffsetX, Math.min(maxOffsetX, x)),
      y: Math.max(-maxOffsetY, Math.min(maxOffsetY, y)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!zoomed || !zoomSupported) return;
    suppressNextTapRef.current = false;
    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origX: pan.x,
      origY: pan.y,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d.active || d.pointerId !== e.pointerId) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (!d.moved && Math.hypot(dx, dy) > DRAG_TAP_THRESHOLD_PX) {
      d.moved = true;
      suppressNextTapRef.current = true;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if capture unsupported
      }
    }
    if (d.moved) {
      setPan(clampPan(d.origX + dx, d.origY + dy));
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d.active || d.pointerId !== e.pointerId) return;
    d.active = false;
    if (d.moved) {
      window.setTimeout(() => {
        suppressNextTapRef.current = false;
      }, 60);
    }
  };

  const handleSafeTileTap = useMemo(
    () => (tile: ArrowTile, el: HTMLElement) => {
      if (suppressNextTapRef.current) return;
      onTileTap(tile, el);
    },
    [onTileTap]
  );

  const tileByCell = useMemo(() => {
    const map = new Map<string, ArrowTile>();
    for (const t of tiles) {
      if (!t.removed || exitingIds.has(t.id)) {
        map.set(`${t.r},${t.c}`, t);
      }
    }
    return map;
  }, [tiles, exitingIds]);

  const cells = useMemo(
    () =>
      Array.from({ length: size * size }, (_, idx) => ({
        r: Math.floor(idx / size),
        c: idx % size,
      })),
    [size]
  );

  // Adaptive compact spacing maximizes usable tap targets on 320px-390px Android screens
  const gapPx = size <= 5 ? 8 : size === 6 ? 6 : size === 7 ? 4 : size === 8 ? 3 : 2;
  const padPx = size <= 6 ? 12 : size <= 8 ? 6 : 4;
  const tileRadius = size <= 5 ? 14 : size === 6 ? 12 : size === 7 ? 10 : size === 8 ? 8 : 6;
  const shadePx = size <= 5 ? 4 : size === 6 ? 3 : size <= 8 ? 2 : 1.5;
  const ringPx = size >= 9 ? 2 : 3;
  const showCellBorder = size < 9;
  const frameRadius = size >= 9 ? 16 : 24;

  // Compute percentage line for blocker guide overlay
  const guideLine =
    blockedEffect && showBlockGuide
      ? {
          x1: ((blockedEffect.fromC + 0.5) / size) * 100,
          y1: ((blockedEffect.fromR + 0.5) / size) * 100,
          x2: ((blockedEffect.toC + 0.5) / size) * 100,
          y2: ((blockedEffect.toR + 0.5) / size) * 100,
        }
      : null;

  return (
    <div className="flex w-full flex-col items-center gap-2">
      <div
        className="relative mx-auto w-full select-none"
        style={{
          maxWidth:
            size >= 9
              ? 'min(calc(100vw - 12px), 500px, calc(100svh - 196px))'
              : 'min(calc(100vw - 20px), 480px, calc(100svh - 178px))',
          minWidth: 'min(220px, 90vw)',
          aspectRatio: '1 / 1',
        }}
      >
        <div
          ref={frameRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="relative h-full w-full overflow-hidden"
          style={{
            backgroundColor: theme.boardBg,
            border: `1px solid ${theme.boardBorder}`,
            borderRadius: `${frameRadius}px`,
            padding: `${padPx}px`,
            touchAction: zoomed ? 'none' : 'manipulation',
            boxShadow: theme.isDark
              ? size >= 9
                ? '0 10px 24px -12px rgba(0,0,0,0.55)'
                : '0 18px 40px -16px rgba(0,0,0,0.65)'
              : size >= 9
                ? '0 10px 24px -14px rgba(15,23,42,0.14)'
                : '0 18px 40px -18px rgba(15,23,42,0.16)',
          }}
        >
          <div
            key={levelKey}
            className="relative grid h-full w-full"
            style={{
              gridTemplateColumns: `repeat(${size}, minmax(0, 1fr))`,
              gridTemplateRows: `repeat(${size}, minmax(0, 1fr))`,
              gap: `${gapPx}px`,
              transform: zoomed
                ? `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${ZOOM_SCALE})`
                : undefined,
              transformOrigin: 'center center',
              transition: dragRef.current.active ? 'none' : 'transform 180ms ease-out',
            }}
          >
            {cells.map(({ r, c }) => {
              const tile = tileByCell.get(`${r},${c}`);
              const palette = tile ? theme.arrows[tile.dir] : null;
              return (
                <ArrowCell
                  key={`${r}-${c}`}
                  r={r}
                  c={c}
                  size={size}
                  gapPx={gapPx}
                  tile={tile}
                  cellBg={theme.cellBg}
                  cellBorder={theme.cellBorder}
                  tileRadius={tileRadius}
                  shadePx={shadePx}
                  ringPx={ringPx}
                  showCellBorder={showCellBorder}
                  isExiting={tile ? exitingIds.has(tile.id) : false}
                  isBumped={tile ? blockedEffect?.tileId === tile.id : false}
                  isBlocker={tile ? blockedEffect?.blockerId === tile.id : false}
                  isHint={tile ? hintTileId === tile.id : false}
                  allowSpawn={allowSpawn}
                  fill={palette?.fill ?? ''}
                  shade={palette?.shade ?? ''}
                  iconColor={palette?.icon ?? ''}
                  accentColor={theme.accent}
                  hintColor={theme.gold}
                  dangerColor={theme.danger}
                  skinId={skinId}
                  skinGlowColor={skinGlowColor}
                  onTileTap={handleSafeTileTap}
                />
              );
            })}

            {guideLine && (
              <svg
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                className="pointer-events-none absolute inset-0 z-30 h-full w-full"
                aria-hidden="true"
              >
                <line
                  x1={guideLine.x1}
                  y1={guideLine.y1}
                  x2={guideLine.x2}
                  y2={guideLine.y2}
                  stroke={theme.danger}
                  strokeWidth="2.2"
                  strokeDasharray="3.5 2.5"
                  strokeLinecap="round"
                  opacity="0.9"
                />
              </svg>
            )}
          </div>
        </div>
      </div>

      {zoomSupported && (
        <div className="flex items-center justify-center gap-2 [@media(max-height:500px)]:hidden">
          <button
            type="button"
            onClick={() => {
              const next = !zoomed;
              setZoomed(next);
              if (!next) setPan({ x: 0, y: 0 });
            }}
            aria-pressed={zoomed}
            className="flex h-7 items-center gap-1.5 rounded-lg px-2.5 font-mono-num text-[11px] font-semibold cursor-pointer transition-colors"
            style={{
              backgroundColor: zoomed ? theme.accentSoft : theme.surfaceBg,
              color: zoomed ? theme.accent : theme.textSecondary,
              border: `1px solid ${zoomed ? theme.accent : theme.surfaceBorder}`,
            }}
          >
            <span>{zoomed ? `Zoom ${ZOOM_SCALE}× · Reset` : 'Zoom 1.45×'}</span>
          </button>
          {zoomed && (
            <span className="text-[11px] font-medium" style={{ color: theme.textSecondary }}>
              Drag board to pan
            </span>
          )}
        </div>
      )}
    </div>
  );
});

GameBoard.displayName = 'GameBoard';

export default GameBoard;
