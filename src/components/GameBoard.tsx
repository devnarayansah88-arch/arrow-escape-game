import React, { useMemo } from 'react';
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
}

const DIR_NAMES = ['Up', 'Right', 'Down', 'Left'];

interface ArrowCellProps {
  r: number;
  c: number;
  size: number;
  tile: ArrowTile | undefined;
  cellBg: string;
  cellBorder: string;
  tileRadius: number;
  shadePx: number;
  isExiting: boolean;
  isBumped: boolean;
  isBlocker: boolean;
  isHint: boolean;
  fill: string;
  shade: string;
  iconColor: string;
  hintColor: string;
  dangerColor: string;
  onTileTap: (tile: ArrowTile, el: HTMLElement) => void;
}

const ArrowCell = React.memo<ArrowCellProps>(
  ({
    r,
    c,
    size,
    tile,
    cellBg,
    cellBorder,
    tileRadius,
    shadePx,
    isExiting,
    isBumped,
    isBlocker,
    isHint,
    fill,
    shade,
    iconColor,
    hintColor,
    dangerColor,
    onTileTap,
  }) => (
    <div
      className="relative flex items-center justify-center"
      style={{
        backgroundColor: cellBg,
        border: `1px solid ${cellBorder}`,
        borderRadius: `${tileRadius}px`,
      }}
    >
      {tile && (
        <button
          type="button"
          onClick={(e) => onTileTap(tile, e.currentTarget)}
          aria-label={`Arrow pointing ${DIR_NAMES[tile.dir]} at row ${r + 1}, column ${c + 1}`}
          className={[
            'relative flex h-full w-full items-center justify-center cursor-pointer transition-[transform,filter] duration-100 md:hover:brightness-105 active:scale-95 focus-visible:outline-none focus-visible:ring-2',
            isExiting
              ? `anim-exit-${tile.dir}`
              : isBumped
                ? `anim-bump-${tile.dir}`
                : isBlocker
                  ? 'anim-blocker'
                  : isHint
                    ? 'anim-hint'
                    : 'anim-spawn',
          ].join(' ')}
          style={{
            backgroundColor: fill,
            borderRadius: `${Math.max(4, tileRadius - 1)}px`,
            boxShadow: isHint
              ? `0 0 0 3px ${hintColor}, 0 ${shadePx}px 0 0 ${shade}`
              : isBlocker
                ? `0 0 0 3px ${dangerColor}, 0 ${shadePx}px 0 0 ${shade}`
                : `0 ${shadePx}px 0 0 ${shade}`,
            transform: isExiting || isBumped || isBlocker || isHint ? undefined : 'translateZ(0)',
            animationDelay:
              !isExiting && !isBumped && !isBlocker && !isHint
                ? `${Math.min(180, (r + c) * 14)}ms`
                : undefined,
            zIndex: isExiting ? 20 : isHint || isBlocker ? 15 : 1,
          }}
        >
          <ArrowGlyph
            dir={tile.dir}
            color={iconColor}
            size={size >= 10 ? '72%' : size >= 8 ? '68%' : '62%'}
            strokeWidth={size >= 8 ? 3.5 : 3.2}
          />
        </button>
      )}
    </div>
  )
);

ArrowCell.displayName = 'ArrowCell';

export const GameBoard: React.FC<GameBoardProps> = ({
  size,
  tiles,
  theme,
  exitingIds,
  blockedEffect,
  hintTileId,
  showBlockGuide,
  onTileTap,
  levelKey,
}) => {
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

  // Adaptive spacing for crisp readability across 4x4 through 10x10
  const gapPx = size <= 5 ? 8 : size === 6 ? 6 : size === 7 ? 5 : size === 8 ? 4 : 3;
  const padPx = size <= 6 ? 12 : 8;
  const tileRadius = size <= 5 ? 14 : size === 6 ? 12 : size === 7 ? 10 : size === 8 ? 9 : 7;
  const shadePx = size <= 5 ? 4 : size === 6 ? 3 : 2;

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
    <div
      className="relative mx-auto w-full select-none"
      style={{
        maxWidth: 'min(90vw, 480px, calc(100svh - 178px))',
        minWidth: 'min(220px, 86vw)',
        aspectRatio: '1 / 1',
      }}
    >
      <div
        className="relative h-full w-full rounded-[24px] overflow-hidden"
        style={{
          backgroundColor: theme.boardBg,
          border: `1px solid ${theme.boardBorder}`,
          padding: `${padPx}px`,
          boxShadow: theme.isDark
            ? '0 18px 40px -16px rgba(0,0,0,0.65)'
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
                tile={tile}
                cellBg={theme.cellBg}
                cellBorder={theme.cellBorder}
                tileRadius={tileRadius}
                shadePx={shadePx}
                isExiting={tile ? exitingIds.has(tile.id) : false}
                isBumped={tile ? blockedEffect?.tileId === tile.id : false}
                isBlocker={tile ? blockedEffect?.blockerId === tile.id : false}
                isHint={tile ? hintTileId === tile.id : false}
                fill={palette?.fill ?? ''}
                shade={palette?.shade ?? ''}
                iconColor={palette?.icon ?? ''}
                hintColor={theme.gold}
                dangerColor={theme.danger}
                onTileTap={onTileTap}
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
  );
};
