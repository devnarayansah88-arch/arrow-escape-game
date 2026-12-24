import React from 'react';
import { ArrowSkinId, Direction } from '../game/types';

interface ArrowGlyphProps {
  dir: Direction;
  color: string;
  size?: number | string;
  strokeWidth?: number;
  skinId?: ArrowSkinId | string;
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
  skinId = 'classic',
}) => {
  const renderShape = () => {
    switch (skinId) {
      case 'neon':
        return (
          <>
            <path
              d="M12 19V5M12 5L6 11M12 5L18 11"
              stroke={color}
              strokeOpacity={0.35}
              strokeWidth={strokeWidth + 2.2}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M12 19V5M12 5L6 11M12 5L18 11"
              stroke={color}
              strokeWidth={Math.max(2.2, strokeWidth - 0.6)}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </>
        );
      case 'crystal':
        return (
          <path
            d="M12 4L18.5 11.5H14V19.5H10V11.5H5.5L12 4Z"
            fill={color}
            fillOpacity={0.28}
            stroke={color}
            strokeWidth={Math.max(2.0, strokeWidth - 0.9)}
            strokeLinejoin="round"
          />
        );
      case 'fire':
        return (
          <>
            <path
              d="M12 3.8L18.5 12H14.5L13.5 19.5L12 17.5L10.5 19.5L9.5 12H5.5L12 3.8Z"
              fill={color}
            />
          </>
        );
      case 'electric':
        return (
          <path
            d="M12 4L6.2 11.5H11L9.5 19.5L17.8 10.8H13L12 4Z"
            fill={color}
            stroke={color}
            strokeWidth={0.8}
            strokeLinejoin="round"
          />
        );
      case 'golden':
        return (
          <>
            <path
              d="M12 4.2L17.8 10.2M12 4.2L6.2 10.2M12 10L17.2 15.2M12 10L6.8 15.2M12 10.2V19.5"
              stroke={color}
              strokeWidth={Math.max(2.4, strokeWidth - 0.3)}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </>
        );
      default:
        return (
          <path
            d="M12 19V5M12 5L6 11M12 5L18 11"
            stroke={color}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        );
    }
  };

  return (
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
      {renderShape()}
    </svg>
  );
};
