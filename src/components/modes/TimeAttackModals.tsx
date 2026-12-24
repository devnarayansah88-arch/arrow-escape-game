import React from 'react';
import {
  Clock,
  Coins,
  Grid2x2,
  Home,
  Play,
  RotateCcw,
  Trophy,
} from 'lucide-react';
import { TimeAttackTier } from '../../game/modes/types';
import { ThemePalette } from '../../game/types';
import { formatCountdownMs } from './CountdownTimer';

const ModalBackdrop: React.FC<{
  children: React.ReactNode;
  onClose?: () => void;
}> = ({ children, onClose }) => (
  <div
    className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
    onClick={(e) => {
      if (e.target === e.currentTarget && onClose) onClose();
    }}
  >
    {children}
  </div>
);

function tierLabel(tier: TimeAttackTier): string {
  return tier === 'easy' ? 'Easy' : tier === 'normal' ? 'Normal' : 'Hard';
}

export const TimeAttackPauseModal: React.FC<{
  theme: ThemePalette;
  tier: TimeAttackTier;
  remainingMs: number;
  score: number;
  onResume: () => void;
  onRestart: () => void;
  onHub: () => void;
  onHome: () => void;
}> = ({ theme, tier, remainingMs, score, onResume, onRestart, onHub, onHome }) => (
  <ModalBackdrop onClose={onResume}>
    <div
      className="anim-modal w-full max-w-xs rounded-3xl p-6 text-center shadow-2xl"
      style={{
        backgroundColor: theme.surfaceBg,
        border: `1px solid ${theme.surfaceBorder}`,
        color: theme.textPrimary,
      }}
    >
      <p className="font-mono-num text-xs font-semibold" style={{ color: theme.textSecondary }}>
        Time Attack · {tierLabel(tier)}
      </p>
      <h2 className="font-display mt-1 text-2xl font-extrabold">Paused</h2>
      <p className="mt-1 font-mono-num text-xs" style={{ color: theme.textSecondary }}>
        {formatCountdownMs(remainingMs)} left · {score.toLocaleString()} pts
      </p>

      <div className="mt-6 flex flex-col gap-2.5">
        <button
          type="button"
          onClick={onResume}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-sm font-bold cursor-pointer active:scale-[0.98]"
          style={{ backgroundColor: theme.accent, color: theme.accentText }}
        >
          <Play className="h-4 w-4 fill-current" />
          Resume
        </button>

        <button
          type="button"
          onClick={onRestart}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-sm font-semibold cursor-pointer active:scale-[0.98]"
          style={{
            backgroundColor: theme.cellBg,
            color: theme.textPrimary,
            border: `1px solid ${theme.surfaceBorder}`,
          }}
        >
          <RotateCcw className="h-4 w-4" />
          Restart Run
        </button>

        <button
          type="button"
          onClick={onHub}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-sm font-semibold cursor-pointer active:scale-[0.98]"
          style={{
            backgroundColor: theme.cellBg,
            color: theme.textPrimary,
            border: `1px solid ${theme.surfaceBorder}`,
          }}
        >
          <Grid2x2 className="h-4 w-4" />
          Time Tiers
        </button>

        <button
          type="button"
          onClick={onHome}
          className="flex h-11 w-full items-center justify-center gap-2 rounded-2xl text-xs font-semibold cursor-pointer active:scale-[0.98]"
          style={{ color: theme.textSecondary }}
        >
          <Home className="h-4 w-4" />
          Main Menu
        </button>
      </div>
    </div>
  </ModalBackdrop>
);

export const TimeAttackConfirmModal: React.FC<{
  theme: ThemePalette;
  title: string;
  body: string;
  confirmLabel: string;
  cancelLabel: string;
  destructive?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}> = ({
  theme,
  title,
  body,
  confirmLabel,
  cancelLabel,
  destructive = false,
  onCancel,
  onConfirm,
}) => (
  <ModalBackdrop onClose={onCancel}>
    <div
      className="anim-modal w-full max-w-xs rounded-3xl p-6 text-center shadow-2xl"
      style={{
        backgroundColor: theme.surfaceBg,
        border: `1px solid ${theme.surfaceBorder}`,
        color: theme.textPrimary,
      }}
    >
      <h2 className="font-display text-xl font-extrabold">{title}</h2>
      <p className="mt-2 text-xs leading-relaxed" style={{ color: theme.textSecondary }}>
        {body}
      </p>

      <div className="mt-6 flex flex-col gap-2.5">
        <button
          type="button"
          onClick={onCancel}
          className="flex h-12 w-full items-center justify-center rounded-2xl text-sm font-bold cursor-pointer active:scale-[0.98]"
          style={{ backgroundColor: theme.accent, color: theme.accentText }}
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          className="flex h-11 w-full items-center justify-center rounded-2xl text-sm font-semibold cursor-pointer active:scale-[0.98]"
          style={{
            backgroundColor: theme.cellBg,
            color: destructive ? theme.danger : theme.textPrimary,
            border: `1px solid ${theme.surfaceBorder}`,
          }}
        >
          {confirmLabel}
        </button>
      </div>
    </div>
  </ModalBackdrop>
);

export const TimeAttackSummaryModal: React.FC<{
  theme: ThemePalette;
  tier: TimeAttackTier;
  outcome: 'won' | 'lost';
  score: number;
  bestScore: number;
  isNewBest: boolean;
  levelsCleared: number;
  arrowsCleared: number;
  remainingMs: number;
  coinsEarned: number;
  dailyCapReached: boolean;
  onReplay: () => void;
  onHub: () => void;
}> = ({
  theme,
  tier,
  outcome,
  score,
  bestScore,
  isNewBest,
  levelsCleared,
  arrowsCleared,
  remainingMs,
  coinsEarned,
  dailyCapReached,
  onReplay,
  onHub,
}) => (
  <ModalBackdrop>
    <div
      className="anim-modal w-full max-w-xs rounded-3xl p-6 text-center shadow-2xl"
      style={{
        backgroundColor: theme.surfaceBg,
        border: `1px solid ${theme.surfaceBorder}`,
        color: theme.textPrimary,
      }}
    >
      <p
        className="font-mono-num text-xs font-semibold"
        style={{ color: outcome === 'won' ? theme.success : theme.danger }}
      >
        Time Attack · {tierLabel(tier)}
      </p>
      <h2 className="font-display mt-1 text-2xl font-extrabold">
        {outcome === 'won' ? 'Queue Cleared!' : "Time's Up!"}
      </h2>

      {isNewBest && (
        <div
          className="mt-2 inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold"
          style={{ backgroundColor: `${theme.gold}22`, color: theme.gold }}
        >
          <Trophy className="h-3.5 w-3.5" />
          <span>New Best Score</span>
        </div>
      )}

      <div
        className="mt-4 grid grid-cols-2 gap-2.5 rounded-2xl p-3 text-center"
        style={{
          backgroundColor: theme.cellBg,
          border: `1px solid ${theme.surfaceBorder}`,
        }}
      >
        <div>
          <div className="font-mono-num text-base font-extrabold">{score.toLocaleString()}</div>
          <div className="text-[11px]" style={{ color: theme.textSecondary }}>Score</div>
        </div>
        <div>
          <div className="font-mono-num text-base font-extrabold">{bestScore.toLocaleString()}</div>
          <div className="text-[11px]" style={{ color: theme.textSecondary }}>Best</div>
        </div>
        <div>
          <div className="font-mono-num text-sm font-extrabold">{levelsCleared}</div>
          <div className="text-[11px]" style={{ color: theme.textSecondary }}>Boards Cleared</div>
        </div>
        <div>
          <div className="font-mono-num text-sm font-extrabold">{arrowsCleared}</div>
          <div className="text-[11px]" style={{ color: theme.textSecondary }}>Arrows Cleared</div>
        </div>
      </div>

      {outcome === 'won' && (
        <div className="mt-2.5 flex items-center justify-center gap-1.5 font-mono-num text-xs font-semibold" style={{ color: theme.success }}>
          <Clock className="h-3.5 w-3.5" />
          <span>{formatCountdownMs(remainingMs)} remaining</span>
        </div>
      )}

      <div className="mt-2.5 flex items-center justify-center gap-1.5 text-xs font-bold">
        <Coins className="h-4 w-4" style={{ color: theme.gold }} />
        <span
          className="font-mono-num"
          style={{ color: coinsEarned > 0 ? theme.gold : theme.textSecondary }}
        >
          {coinsEarned > 0
            ? `+${coinsEarned} coins`
            : dailyCapReached
              ? 'Daily mode cap reached'
              : '+0 coins'}
        </span>
      </div>

      <div className="mt-5 flex flex-col gap-2.5">
        <button
          type="button"
          onClick={onReplay}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-sm font-bold cursor-pointer active:scale-[0.98]"
          style={{ backgroundColor: theme.accent, color: theme.accentText }}
        >
          <RotateCcw className="h-4 w-4" />
          Play Again
        </button>
        <button
          type="button"
          onClick={onHub}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-sm font-semibold cursor-pointer active:scale-[0.98]"
          style={{
            backgroundColor: theme.cellBg,
            color: theme.textPrimary,
            border: `1px solid ${theme.surfaceBorder}`,
          }}
        >
          <Grid2x2 className="h-4 w-4" />
          Choose Tier
        </button>
      </div>
    </div>
  </ModalBackdrop>
);
