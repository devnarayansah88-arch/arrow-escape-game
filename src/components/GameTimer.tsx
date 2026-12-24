import React, { useEffect, useState } from 'react';
import { Clock } from 'lucide-react';

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

interface GameTimerProps {
  running: boolean;
  resetKey: string;
  elapsedRef: React.MutableRefObject<number>;
  textColor: string;
  iconColor: string;
}

/**
 * Isolated 1-second gameplay timer state boundary.
 * Prevents App.tsx and up to 100 ArrowCell nodes in GameBoard from reconciling every second.
 */
export const GameTimer: React.FC<GameTimerProps> = React.memo(
  ({ running, resetKey, elapsedRef, textColor, iconColor }) => {
    const [seconds, setSeconds] = useState(0);

    useEffect(() => {
      elapsedRef.current = 0;
      setSeconds(0);
    }, [resetKey, elapsedRef]);

    useEffect(() => {
      if (!running) return;
      const interval = window.setInterval(() => {
        if (!document.hidden) {
          elapsedRef.current += 1;
          setSeconds(elapsedRef.current);
        }
      }, 1000);
      return () => window.clearInterval(interval);
    }, [running, elapsedRef]);

    return (
      <div className="flex items-center gap-1.5 font-mono-num" style={{ color: textColor }}>
        <Clock className="h-3.5 w-3.5" style={{ color: iconColor }} />
        <span>{formatTime(seconds)}</span>
      </div>
    );
  }
);

GameTimer.displayName = 'GameTimer';
