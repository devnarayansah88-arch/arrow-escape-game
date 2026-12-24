import React from 'react';
import {
  ArrowRight,
  Coins,
  Grid2x2,
  Home,
  Play,
  RotateCcw,
  Star,
} from 'lucide-react';
import { ThemePalette } from '../../game/types';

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

export const ModePauseModal: React.FC<{
  theme: ThemePalette;
  stageNumber: number;
  levelId: number;
  movesRemaining: number;
  onResume: () => void;
  onRestart: () => void;
  onStages: () => void;
  onHome: () => void;
}> = ({
  theme,
  stageNumber,
  levelId,
  movesRemaining,
  onResume,
  onRestart,
  onStages,
  onHome,
}) => (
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
        Limited Moves · Stage {stageNumber} (L{levelId})
      </p>
      <h2 className="font-display mt-1 text-2xl font-extrabold">Paused</h2>
      <p className="mt-1 font-mono-num text-xs" style={{ color: theme.textSecondary }}>
        {movesRemaining} moves remaining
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
          Restart Stage
        </button>

        <button
          type="button"
          onClick={onStages}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-sm font-semibold cursor-pointer active:scale-[0.98]"
          style={{
            backgroundColor: theme.cellBg,
            color: theme.textPrimary,
            border: `1px solid ${theme.surfaceBorder}`,
          }}
        >
          <Grid2x2 className="h-4 w-4" />
          All Stages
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

export const ModeExitConfirmModal: React.FC<{
  theme: ThemePalette;
  stageNumber: number;
  onCancel: () => void;
  onConfirmExit: () => void;
}> = ({ theme, stageNumber, onCancel, onConfirmExit }) => (
  <ModalBackdrop onClose={onCancel}>
    <div
      className="anim-modal w-full max-w-xs rounded-3xl p-6 text-center shadow-2xl"
      style={{
        backgroundColor: theme.surfaceBg,
        border: `1px solid ${theme.surfaceBorder}`,
        color: theme.textPrimary,
      }}
    >
      <p className="font-mono-num text-xs font-semibold" style={{ color: theme.textSecondary }}>
        Stage {stageNumber}
      </p>
      <h2 className="font-display mt-1 text-xl font-extrabold">Leave Stage?</h2>
      <p className="mt-2 text-xs leading-relaxed" style={{ color: theme.textSecondary }}>
        Your current move progress for this run will be reset.
      </p>

      <div className="mt-6 flex flex-col gap-2.5">
        <button
          type="button"
          onClick={onCancel}
          className="flex h-12 w-full items-center justify-center rounded-2xl text-sm font-bold cursor-pointer active:scale-[0.98]"
          style={{ backgroundColor: theme.accent, color: theme.accentText }}
        >
          Keep Playing
        </button>
        <button
          type="button"
          onClick={onConfirmExit}
          className="flex h-11 w-full items-center justify-center rounded-2xl text-sm font-semibold cursor-pointer active:scale-[0.98]"
          style={{
            backgroundColor: theme.cellBg,
            color: theme.danger,
            border: `1px solid ${theme.surfaceBorder}`,
          }}
        >
          Exit Stage
        </button>
      </div>
    </div>
  </ModalBackdrop>
);

export const ModeWonModal: React.FC<{
  theme: ThemePalette;
  stageNumber: number;
  levelId: number;
  stars: number;
  score: number;
  movesUsed: number;
  movesRemaining: number;
  moveBudget: number;
  coinsEarned: number;
  dailyCapReached: boolean;
  hasNext: boolean;
  onNext: () => void;
  onReplay: () => void;
  onStages: () => void;
}> = ({
  theme,
  stageNumber,
  levelId,
  stars,
  score,
  movesUsed,
  movesRemaining,
  moveBudget,
  coinsEarned,
  dailyCapReached,
  hasNext,
  onNext,
  onReplay,
  onStages,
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
      <p className="font-mono-num text-xs font-semibold" style={{ color: theme.success }}>
        Stage {stageNumber} · Level {levelId}
      </p>
      <h2 className="font-display mt-1 text-2xl font-extrabold">Cleared!</h2>

      <div className="mt-4 flex items-center justify-center gap-2" aria-label={`${stars} out of 3 stars`}>
        {[1, 2, 3].map((idx) => (
          <Star
            key={idx}
            className={`h-8 w-8 ${idx <= stars ? 'anim-star-pop fill-current' : ''}`}
            style={{
              color: idx <= stars ? theme.gold : theme.surfaceBorder,
              animationDelay: `${(idx - 1) * 90}ms`,
            }}
          />
        ))}
      </div>

      <div
        className="mt-5 grid grid-cols-3 gap-2 rounded-2xl p-3 text-center"
        style={{
          backgroundColor: theme.cellBg,
          border: `1px solid ${theme.surfaceBorder}`,
        }}
      >
        <div>
          <div className="font-mono-num text-sm font-extrabold">{score}</div>
          <div className="text-[11px]" style={{ color: theme.textSecondary }}>Score</div>
        </div>
        <div>
          <div className="font-mono-num text-sm font-extrabold">{movesUsed}/{moveBudget}</div>
          <div className="text-[11px]" style={{ color: theme.textSecondary }}>Moves</div>
        </div>
        <div>
          <div className="font-mono-num text-sm font-extrabold" style={{ color: theme.success }}>
            {movesRemaining}
          </div>
          <div className="text-[11px]" style={{ color: theme.textSecondary }}>Left</div>
        </div>
      </div>

      <div className="mt-3 flex items-center justify-center gap-1.5 text-xs font-bold">
        <Coins className="h-4 w-4" style={{ color: theme.gold }} />
        <span className="font-mono-num" style={{ color: coinsEarned > 0 ? theme.gold : theme.textSecondary }}>
          {coinsEarned > 0
            ? `+${coinsEarned} coins`
            : dailyCapReached
              ? 'Daily mode cap reached'
              : '+0 coins'}
        </span>
      </div>

      <div className="mt-5 flex flex-col gap-2.5">
        {hasNext && (
          <button
            type="button"
            onClick={onNext}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-sm font-bold cursor-pointer active:scale-[0.98]"
            style={{ backgroundColor: theme.accent, color: theme.accentText }}
          >
            <span>Next Stage</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        )}

        <button
          type="button"
          onClick={onReplay}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-sm font-semibold cursor-pointer active:scale-[0.98]"
          style={{
            backgroundColor: hasNext ? theme.cellBg : theme.accent,
            color: hasNext ? theme.textPrimary : theme.accentText,
            border: hasNext ? `1px solid ${theme.surfaceBorder}` : 'none',
          }}
        >
          <RotateCcw className="h-4 w-4" />
          Replay Stage
        </button>

        <button
          type="button"
          onClick={onStages}
          className="flex h-11 w-full items-center justify-center gap-2 rounded-2xl text-xs font-semibold cursor-pointer active:scale-[0.98]"
          style={{ color: theme.textSecondary }}
        >
          <Grid2x2 className="h-4 w-4" />
          All Stages
        </button>
      </div>
    </div>
  </ModalBackdrop>
);

export const ModeLostModal: React.FC<{
  theme: ThemePalette;
  stageNumber: number;
  levelId: number;
  remainingArrows: number;
  moveBudget: number;
  onRetry: () => void;
  onStages: () => void;
}> = ({
  theme,
  stageNumber,
  levelId,
  remainingArrows,
  moveBudget,
  onRetry,
  onStages,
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
      <p className="font-mono-num text-xs font-semibold" style={{ color: theme.danger }}>
        Stage {stageNumber} · Level {levelId}
      </p>
      <h2 className="font-display mt-1 text-2xl font-extrabold">Out of Moves</h2>
      <p className="mt-2 text-xs leading-relaxed" style={{ color: theme.textSecondary }}>
        {remainingArrows} arrow{remainingArrows === 1 ? '' : 's'} left after using all {moveBudget} moves.
      </p>

      <div className="mt-6 flex flex-col gap-2.5">
        <button
          type="button"
          onClick={onRetry}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-sm font-bold cursor-pointer active:scale-[0.98]"
          style={{ backgroundColor: theme.accent, color: theme.accentText }}
        >
          <RotateCcw className="h-4 w-4" />
          Retry Stage
        </button>

        <button
          type="button"
          onClick={onStages}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-sm font-semibold cursor-pointer active:scale-[0.98]"
          style={{
            backgroundColor: theme.cellBg,
            color: theme.textPrimary,
            border: `1px solid ${theme.surfaceBorder}`,
          }}
        >
          <Grid2x2 className="h-4 w-4" />
          All Stages
        </button>
      </div>
    </div>
  </ModalBackdrop>
);
