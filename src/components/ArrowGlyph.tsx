import React from 'react';
import { Direction } from '../game/types';

interface ArrowGlyphProps {
  dir: Direction;
  color: string;
  size?: number | string;
  strokeWidth?: number;
}

const ROTATION: Record<Direction, number> = {
  [Direction.Up]: 0,
  [Direction.Right]: 90,
  [Direction.Down]: 180,
  [Direction.Left]: 270,
};

export const ArrowGlyph: React.FC<ArrowGlyphProps> = ({
  dir,
  color,
  size = '64%',
  strokeWidth = 3.2,
}) => (
  <svg
    viewBox="0 0 24 24"
    width={size}
    height={size}
    fill="none"
    style={{
      transform: `rotate(${ROTATION[dir]}deg)`,
      display: 'block',
    }}
    aria-hidden="true"
  >
    <path
      d="M12 19V5M12 5L6 11M12 5L18 11"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);
