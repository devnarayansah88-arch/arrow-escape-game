import React from 'react';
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
  const tileByCell = new Map<string, ArrowTile>();
  for (const t of tiles) {
    if (!t.removed || exitingIds.has(t.id)) {
      tileByCell.set(`${t.r},${t.c}`, t);
    }
  }

  // Adaptive spacing for crisp readability across 4x4 through 10x10
  const gapPx = size <= 5 ? 8 : size === 6 ? 6 : size === 8 ? 4 : 3;
  const padPx = size <= 6 ? 12 : 8;
  const tileRadius = size <= 5 ? 14 : size === 6 ? 12 : size === 8 ? 9 : 7;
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
          {Array.from({ length: size * size }).map((_, idx) => {
            const r = Math.floor(idx / size);
            const c = idx % size;
            const tile = tileByCell.get(`${r},${c}`);
            const isExiting = tile ? exitingIds.has(tile.id) : false;
            const isBumped = tile ? blockedEffect?.tileId === tile.id : false;
            const isBlocker = tile ? blockedEffect?.blockerId === tile.id : false;
            const isHint = tile ? hintTileId === tile.id : false;
            const palette = tile ? theme.arrows[tile.dir] : null;

            return (
              <div
                key={`${r}-${c}`}
                className="relative flex items-center justify-center"
                style={{
                  backgroundColor: theme.cellBg,
                  border: `1px solid ${theme.cellBorder}`,
                  borderRadius: `${tileRadius}px`,
                }}
              >
                {tile && palette && (
                  <button
                    type="button"
                    onClick={(e) => onTileTap(tile, e.currentTarget)}
                    aria-label={`Arrow pointing ${['Up', 'Right', 'Down', 'Left'][tile.dir]} at row ${r + 1}, column ${c + 1}`}
                    className={[
                      'relative flex h-full w-full items-center justify-center cursor-pointer transition-transform duration-100 active:scale-95 focus-visible:outline-none focus-visible:ring-2',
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
                      backgroundColor: palette.fill,
                      borderRadius: `${Math.max(4, tileRadius - 1)}px`,
                      boxShadow: isHint
                        ? `0 0 0 3px ${theme.gold}, 0 ${shadePx}px 0 0 ${palette.shade}`
                        : isBlocker
                          ? `0 0 0 3px ${theme.danger}, 0 ${shadePx}px 0 0 ${palette.shade}`
                          : `0 ${shadePx}px 0 0 ${palette.shade}`,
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
                      color={palette.icon}
                      size={size >= 10 ? '72%' : size >= 8 ? '68%' : '62%'}
                      strokeWidth={size >= 8 ? 3.5 : 3.2}
                    />
                  </button>
                )}
              </div>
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
