import React from 'react';
import { Direction, ThemePalette } from '../game/types';
import { ArrowGlyph } from './ArrowGlyph';

export const BrandMark: React.FC<{ theme: ThemePalette; size?: 'sm' | 'md' | 'lg' }> = ({
  theme,
  size = 'md',
}) => {
  const dim = size === 'lg' ? 88 : size === 'sm' ? 40 : 64;
  const gap = size === 'lg' ? 6 : size === 'sm' ? 3 : 4;
  const radius = size === 'lg' ? 14 : size === 'sm' ? 7 : 10;

  const tiles: Array<{ dir: Direction }> = [
    { dir: Direction.Up },
    { dir: Direction.Right },
    { dir: Direction.Left },
    { dir: Direction.Down },
  ];

  return (
    <div
      className="grid grid-cols-2 shrink-0"
      style={{ width: dim, height: dim, gap }}
      aria-hidden="true"
    >
      {tiles.map((t, i) => (
        <div
          key={i}
          className="flex items-center justify-center"
          style={{
            backgroundColor: theme.arrows[t.dir].fill,
            borderRadius: radius,
            boxShadow: `0 ${size === 'lg' ? 4 : 2}px 0 0 ${theme.arrows[t.dir].shade}`,
          }}
        >
          <ArrowGlyph dir={t.dir} color={theme.arrows[t.dir].icon} size="62%" strokeWidth={3.4} />
        </div>
      ))}
    </div>
  );
};
