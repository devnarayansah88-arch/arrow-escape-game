import React, { useEffect, useRef, useState } from 'react';
import { Clock } from 'lucide-react';

export interface CountdownTimerProps {
  running: boolean;
  /** External remaining ms to synchronize when syncKey changes (start/resume/restart/bonus). */
  remainingMs: number;
  /** Bump whenever remainingMs is intentionally adjusted externally. */
  syncKey: number;
  /** Ref kept up to date with exact monotonic remaining ms without triggering parent re-renders. */
  remainingMsRef: React.MutableRefObject<number>;
  /** Called exactly once per syncKey/run when the countdown reaches 0. */
  onExpire: () => void;
  textColor: string;
  dangerColor: string;
  iconColor: string;
}

function getMonotonicNow(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

export function formatCountdownMs(ms: number): string {
  const clamped = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * Isolated memoized countdown timer using monotonic elapsed-time deltas.
 * Never mutates or triggers re-renders on GameBoard.
 * Immediately cancels scheduled frames when paused, hidden, adBusy, transitioning, or unmounted.
 */
export const CountdownTimer: React.FC<CountdownTimerProps> = React.memo(
  ({
    running,
    remainingMs,
    syncKey,
    remainingMsRef,
    onExpire,
    textColor,
    dangerColor,
    iconColor,
  }) => {
    const safeInitial = Math.max(0, Math.floor(remainingMs));
    const [displaySec, setDisplaySec] = useState<number>(() => Math.ceil(safeInitial / 1000));

    const internalRemainingRef = useRef<number>(safeInitial);
    const lastFrameRef = useRef<number | null>(null);
    const rafIdRef = useRef<number | null>(null);
    const expiredRef = useRef<boolean>(false);
    const onExpireRef = useRef(onExpire);
    onExpireRef.current = onExpire;

    // Resynchronize only when external remainingMs / syncKey explicitly changes
    useEffect(() => {
      const clamped = Math.max(0, Math.floor(remainingMs));
      internalRemainingRef.current = clamped;
      remainingMsRef.current = clamped;
      expiredRef.current = clamped === 0;
      setDisplaySec(Math.ceil(clamped / 1000));
    }, [remainingMs, syncKey, remainingMsRef]);

    useEffect(() => {
      const cancelScheduled = () => {
        if (rafIdRef.current !== null) {
          cancelAnimationFrame(rafIdRef.current);
          rafIdRef.current = null;
        }
      };

      if (!running || expiredRef.current) {
        lastFrameRef.current = null;
        cancelScheduled();
        return cancelScheduled;
      }

      // Single active animation frame loop per mounted timer
      cancelScheduled();
      lastFrameRef.current = getMonotonicNow();

      const step = () => {
        const now = getMonotonicNow();
        const prev = lastFrameRef.current ?? now;
        lastFrameRef.current = now;
        const delta = Math.max(0, now - prev);

        const next = Math.max(0, internalRemainingRef.current - delta);
        internalRemainingRef.current = next;
        remainingMsRef.current = next;

        const nextSec = Math.ceil(next / 1000);
        setDisplaySec((cur) => (cur === nextSec ? cur : nextSec));

        if (next <= 0) {
          expiredRef.current = true;
          rafIdRef.current = null;
          onExpireRef.current();
          return;
        }

        rafIdRef.current = requestAnimationFrame(step);
      };

      rafIdRef.current = requestAnimationFrame(step);

      return () => {
        // Flush final elapsed delta synchronously on pause/unmount
        if (lastFrameRef.current !== null && !expiredRef.current) {
          const now = getMonotonicNow();
          const delta = Math.max(0, now - lastFrameRef.current);
          const flushed = Math.max(0, internalRemainingRef.current - delta);
          internalRemainingRef.current = flushed;
          remainingMsRef.current = flushed;
          setDisplaySec(Math.ceil(flushed / 1000));
        }
        lastFrameRef.current = null;
        cancelScheduled();
      };
    }, [running, remainingMsRef]);

    const isLow = displaySec <= 15;
    const formatted = formatCountdownMs(displaySec * 1000);

    return (
      <div
        className="flex items-center gap-1.5 font-mono-num font-extrabold"
        style={{ color: isLow ? dangerColor : textColor }}
        aria-label={`Time remaining ${formatted}`}
        aria-live="off"
      >
        <Clock className="h-4 w-4 shrink-0" style={{ color: isLow ? dangerColor : iconColor }} />
        <span>{formatted}</span>
      </div>
    );
  }
);

CountdownTimer.displayName = 'CountdownTimer';

export default CountdownTimer;
