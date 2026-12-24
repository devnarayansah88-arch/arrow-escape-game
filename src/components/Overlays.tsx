import React from 'react';
import {
  ArrowRight,
  Coins,
  Compass,
  Crown,
  Flame,
  Gift,
  Grid2x2,
  Heart,
  Home,
  Lightbulb,
  Palette,
  Play,
  RotateCcw,
  Settings,
  Shield,
  Star,
  Trophy,
  Tv,
  X,
  Zap,
} from 'lucide-react';
import { ACHIEVEMENTS, AchievementDef, getAchievementById } from '../game/achievements';
import { DAILY_REWARDS } from '../game/storage';
import { CompletionResult, Direction, SaveData, ThemePalette } from '../game/types';
import { ArrowGlyph } from './ArrowGlyph';

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/* -------------------- Backdrop Wrapper -------------------- */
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

/* -------------------- Pause Modal -------------------- */
export const PauseModal: React.FC<{
  theme: ThemePalette;
  levelId: number;
  adBusy?: boolean;
  onWatchAdForHint?: () => void;
  onResume: () => void;
  onRestart: () => void;
  onOpenSettings: () => void;
  onHome: () => void;
}> = ({
  theme,
  levelId,
  adBusy = false,
  onWatchAdForHint,
  onResume,
  onRestart,
  onOpenSettings,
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
        Level {levelId}
      </p>
      <h2 className="font-display mt-1 text-2xl font-extrabold">Paused</h2>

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
          Restart Level
        </button>

        {onWatchAdForHint && (
          <button
            type="button"
            disabled={adBusy}
            onClick={onWatchAdForHint}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-2xl text-sm font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.98]"
            style={{
              backgroundColor: `${theme.gold}20`,
              color: theme.gold,
              border: `1px solid ${theme.gold}55`,
            }}
          >
            <Lightbulb className="h-4 w-4" />
            <span>{adBusy ? 'Loading ad...' : 'Watch Ad (+1 Hint)'}</span>
          </button>
        )}

        <button
          type="button"
          onClick={onOpenSettings}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-sm font-semibold cursor-pointer active:scale-[0.98]"
          style={{
            backgroundColor: theme.cellBg,
            color: theme.textPrimary,
            border: `1px solid ${theme.surfaceBorder}`,
          }}
        >
          <Settings className="h-4 w-4" />
          Settings
        </button>

        <button
          type="button"
          onClick={onHome}
          className="flex h-11 w-full items-center justify-center gap-2 rounded-2xl text-sm font-medium cursor-pointer"
          style={{ color: theme.textSecondary }}
        >
          <Home className="h-4 w-4" />
          Main Menu
        </button>
      </div>
    </div>
  </ModalBackdrop>
);

/* -------------------- Level Complete Modal -------------------- */
export const LevelCompleteModal: React.FC<{
  theme: ThemePalette;
  result: CompletionResult;
  hasNext: boolean;
  adBusy?: boolean;
  bonusClaimed?: boolean;
  onWatchAdBonus?: () => void;
  onNext: () => void;
  onReplay: () => void;
  onLevels: () => void;
}> = ({
  theme,
  result,
  hasNext,
  adBusy = false,
  bonusClaimed = false,
  onWatchAdBonus,
  onNext,
  onReplay,
  onLevels,
}) => (
  <ModalBackdrop>
    <div
      className="anim-modal w-full max-w-sm rounded-3xl p-6 text-center shadow-2xl max-h-[92svh] overflow-y-auto [@media(max-height:500px)]:p-4"
      style={{
        backgroundColor: theme.surfaceBg,
        border: `1px solid ${theme.surfaceBorder}`,
        color: theme.textPrimary,
      }}
    >
      <p className="font-mono-num text-xs font-semibold" style={{ color: theme.textSecondary }}>
        Level {result.levelId} Cleared
      </p>
      <h2 className="font-display mt-1 text-3xl font-extrabold">
        {result.stars === 3 ? 'Brilliant!' : result.stars === 2 ? 'Well Done!' : 'Cleared!'}
      </h2>

      {/* Stars */}
      <div className="mt-5 flex items-center justify-center gap-3">
        {[1, 2, 3].map((n) => {
          const earned = n <= result.stars;
          return (
            <Star
              key={n}
              className={`h-11 w-11 ${earned ? 'anim-star-pop' : ''}`}
              style={{
                animationDelay: `${n * 90}ms`,
                color: earned ? theme.gold : theme.surfaceBorder,
                fill: earned ? theme.gold : 'transparent',
              }}
            />
          );
        })}
      </div>

      {/* Stats Grid */}
      <div
        className="mt-6 grid grid-cols-3 gap-2 rounded-2xl p-3.5"
        style={{ backgroundColor: theme.cellBg }}
      >
        <div>
          <div className="text-[11px] font-medium" style={{ color: theme.textSecondary }}>
            Time
          </div>
          <div className="font-mono-num mt-0.5 text-base font-bold">
            {formatTime(result.timeSec)}
          </div>
        </div>
        <div>
          <div className="text-[11px] font-medium" style={{ color: theme.textSecondary }}>
            Moves
          </div>
          <div className="font-mono-num mt-0.5 text-base font-bold">{result.moves}</div>
        </div>
        <div>
          <div className="text-[11px] font-medium" style={{ color: theme.textSecondary }}>
            {result.isNewBest ? 'New Best' : 'Score'}
          </div>
          <div
            className="font-mono-num mt-0.5 text-base font-bold"
            style={{ color: result.isNewBest ? theme.success : theme.textPrimary }}
          >
            {result.score}
          </div>
        </div>
      </div>

      {/* Coins Earned */}
      <div className="mt-4 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-sm font-bold">
        <span className="inline-flex items-center gap-1.5">
          <Coins className="h-4 w-4" style={{ color: theme.gold }} />
          <span className="font-mono-num">+{result.coinsEarned} coins</span>
        </span>
        {result.firstClearBonus > 0 && (
          <span className="text-xs font-medium" style={{ color: theme.textSecondary }}>
            (+{result.firstClearBonus} first clear)
          </span>
        )}
        {(result.threeStarBonus ?? 0) > 0 && (
          <span
            className="rounded-md px-1.5 py-0.5 text-[11px] font-bold"
            style={{ backgroundColor: `${theme.gold}20`, color: theme.gold }}
          >
            +{result.threeStarBonus} 3★ bonus
          </span>
        )}
      </div>

      {(result.perfectClear || result.noHintClear) && (
        <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-[11px] font-bold">
          {result.perfectClear && (
            <span
              className="rounded-lg px-2 py-0.5"
              style={{ backgroundColor: `${theme.success}1C`, color: theme.success }}
            >
              Perfect Clear
            </span>
          )}
          {result.noHintClear && (
            <span
              className="rounded-lg px-2 py-0.5"
              style={{ backgroundColor: theme.accentSoft, color: theme.accent }}
            >
              No-Hint Clear
            </span>
          )}
        </div>
      )}

      {result.newAchievements && result.newAchievements.length > 0 && (
        <div
          className="mt-3 flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold"
          style={{ backgroundColor: `${theme.gold}1E`, color: theme.gold }}
        >
          <Trophy className="h-3.5 w-3.5 shrink-0" />
          <span>
            Unlocked:{' '}
            {result.newAchievements
              .map((id) => getAchievementById(id)?.title ?? id)
              .join(', ')}
          </span>
        </div>
      )}

      {/* Actions */}
      <div className="mt-5 flex flex-col gap-2.5 [@media(max-height:500px)]:mt-3 [@media(max-height:500px)]:gap-2">
        {hasNext ? (
          <button
            type="button"
            disabled={adBusy}
            onClick={onNext}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-base font-bold cursor-pointer disabled:opacity-60 active:scale-[0.98]"
            style={{ backgroundColor: theme.accent, color: theme.accentText }}
          >
            <span>{adBusy ? 'Loading...' : 'Next Level'}</span>
            <ArrowRight className="h-5 w-5" />
          </button>
        ) : (
          <button
            type="button"
            disabled={adBusy}
            onClick={onLevels}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-base font-bold cursor-pointer disabled:opacity-60 active:scale-[0.98]"
            style={{ backgroundColor: theme.accent, color: theme.accentText }}
          >
            <Grid2x2 className="h-5 w-5" />
            <span>World 3 Complete!</span>
          </button>
        )}

        {onWatchAdBonus && !bonusClaimed && (
          <button
            type="button"
            disabled={adBusy}
            onClick={onWatchAdBonus}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.98]"
            style={{
              backgroundColor: `${theme.gold}22`,
              color: theme.gold,
              border: `1px solid ${theme.gold}55`,
            }}
          >
            <Tv className="h-4 w-4" />
            <span>{adBusy ? 'Loading ad...' : 'Watch Ad (+25 Coins)'}</span>
          </button>
        )}

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={onReplay}
            className="flex h-11 items-center justify-center gap-1.5 rounded-xl text-sm font-semibold cursor-pointer"
            style={{
              backgroundColor: theme.cellBg,
              border: `1px solid ${theme.surfaceBorder}`,
            }}
          >
            <RotateCcw className="h-4 w-4" />
            Replay
          </button>
          <button
            type="button"
            onClick={onLevels}
            className="flex h-11 items-center justify-center gap-1.5 rounded-xl text-sm font-semibold cursor-pointer"
            style={{
              backgroundColor: theme.cellBg,
              border: `1px solid ${theme.surfaceBorder}`,
            }}
          >
            <Grid2x2 className="h-4 w-4" />
            Levels
          </button>
        </div>
      </div>
    </div>
  </ModalBackdrop>
);

/* -------------------- Game Over Modal -------------------- */
export const GameOverModal: React.FC<{
  theme: ThemePalette;
  coins: number;
  reviveCost: number;
  adBusy?: boolean;
  onWatchAdRevive?: () => void;
  onRetry: () => void;
  onRevive: () => void;
  onLevels: () => void;
}> = ({
  theme,
  coins,
  reviveCost,
  adBusy = false,
  onWatchAdRevive,
  onRetry,
  onRevive,
  onLevels,
}) => {
  const canRevive = coins >= reviveCost;
  return (
    <ModalBackdrop>
      <div
        className="anim-modal w-full max-w-xs rounded-3xl p-6 text-center shadow-2xl max-h-[92svh] overflow-y-auto [@media(max-height:500px)]:p-4"
        style={{
          backgroundColor: theme.surfaceBg,
          border: `1px solid ${theme.surfaceBorder}`,
          color: theme.textPrimary,
        }}
      >
        <div
          className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl"
          style={{ backgroundColor: `${theme.danger}1A`, color: theme.danger }}
        >
          <Heart className="h-7 w-7" />
        </div>
        <h2 className="font-display mt-4 text-2xl font-extrabold">Out of Hearts</h2>
        <p className="mt-1.5 text-sm" style={{ color: theme.textSecondary }}>
          Three blocked taps ended this attempt. Keep your board and add a heart, or try fresh.
        </p>

        <div className="mt-5 flex flex-col gap-2.5 [@media(max-height:500px)]:mt-3 [@media(max-height:500px)]:gap-2">
          {onWatchAdRevive && (
            <button
              type="button"
              disabled={adBusy}
              onClick={onWatchAdRevive}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-sm font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.98]"
              style={{
                backgroundColor: `${theme.success}20`,
                color: theme.success,
                border: `1px solid ${theme.success}55`,
              }}
            >
              <Tv className="h-4 w-4" />
              <span>{adBusy ? 'Loading ad...' : 'Watch Ad (+1 Heart)'}</span>
            </button>
          )}

          <button
            type="button"
            disabled={!canRevive || adBusy}
            onClick={onRevive}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-sm font-bold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed active:scale-[0.98]"
            style={{ backgroundColor: theme.gold, color: '#FFFFFF' }}
          >
            <Heart className="h-4 w-4 fill-current" />
            <span>+1 Heart</span>
            <span className="font-mono-num text-xs opacity-90">({reviveCost} coins)</span>
          </button>

          <button
            type="button"
            onClick={onRetry}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-sm font-bold cursor-pointer active:scale-[0.98]"
            style={{ backgroundColor: theme.accent, color: theme.accentText }}
          >
            <RotateCcw className="h-4 w-4" />
            Retry Level
          </button>

          <button
            type="button"
            onClick={onLevels}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-2xl text-sm font-medium cursor-pointer"
            style={{ color: theme.textSecondary }}
          >
            <Grid2x2 className="h-4 w-4" />
            Back to Levels
          </button>
        </div>
      </div>
    </ModalBackdrop>
  );
};

/* -------------------- Daily Reward Modal -------------------- */
export const DailyRewardModal: React.FC<{
  theme: ThemePalette;
  canClaim: boolean;
  currentDay: number; // 1..7 next or claimed day
  streak: number;
  onClaim: () => void;
  onClose: () => void;
}> = ({ theme, canClaim, currentDay, streak, onClaim, onClose }) => (
  <ModalBackdrop onClose={onClose}>
    <div
      className="anim-modal w-full max-w-sm rounded-3xl p-6 shadow-2xl max-h-[92svh] overflow-y-auto [@media(max-height:500px)]:p-4"
      style={{
        backgroundColor: theme.surfaceBg,
        border: `1px solid ${theme.surfaceBorder}`,
        color: theme.textPrimary,
      }}
    >
      <div className="flex items-start justify-between">
        <div>
          <h2 className="font-display text-2xl font-extrabold">Daily Reward</h2>
          <p className="text-xs" style={{ color: theme.textSecondary }}>
            Visit daily to build your 7-day bonus streak.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="flex h-9 w-9 items-center justify-center rounded-xl cursor-pointer"
          style={{ backgroundColor: theme.cellBg, color: theme.textSecondary }}
          aria-label="Close"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-5 grid grid-cols-4 gap-2">
        {DAILY_REWARDS.map((amount, idx) => {
          const day = idx + 1;
          const isClaimed = canClaim ? day < currentDay : day <= streak;
          const isToday = canClaim && day === currentDay;
          return (
            <div
              key={day}
              className={`flex flex-col items-center justify-center rounded-2xl p-2.5 text-center ${
                day === 7 ? 'col-span-2' : ''
              }`}
              style={{
                backgroundColor: isToday ? `${theme.gold}20` : theme.cellBg,
                border: `1.5px solid ${
                  isToday ? theme.gold : isClaimed ? `${theme.success}66` : theme.cellBorder
                }`,
                opacity: isClaimed ? 0.65 : 1,
              }}
            >
              <span className="text-[11px] font-medium" style={{ color: theme.textSecondary }}>
                Day {day}
              </span>
              <div className="mt-1 flex items-center gap-1 font-mono-num text-sm font-bold">
                <Coins className="h-3.5 w-3.5" style={{ color: theme.gold }} />
                <span>{amount}</span>
              </div>
            </div>
          );
        })}
      </div>

      <button
        type="button"
        disabled={!canClaim}
        onClick={onClaim}
        className="mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-sm font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.98]"
        style={{
          backgroundColor: canClaim ? theme.gold : theme.surfaceBorder,
          color: canClaim ? '#FFFFFF' : theme.textSecondary,
        }}
      >
        <Gift className="h-4 w-4" />
        <span>
          {canClaim
            ? `Claim +${DAILY_REWARDS[currentDay - 1] ?? 30} Coins`
            : 'Come Back Tomorrow'}
        </span>
      </button>
    </div>
  </ModalBackdrop>
);

/* -------------------- How To Play Modal -------------------- */
export const HowToPlayModal: React.FC<{
  theme: ThemePalette;
  onReplayTutorial?: () => void;
  onClose: () => void;
}> = ({ theme, onReplayTutorial, onClose }) => (
  <ModalBackdrop onClose={onClose}>
    <div
      className="anim-modal w-full max-w-sm rounded-3xl p-6 shadow-2xl max-h-[92svh] overflow-y-auto"
      style={{
        backgroundColor: theme.surfaceBg,
        border: `1px solid ${theme.surfaceBorder}`,
        color: theme.textPrimary,
      }}
    >
      <div className="flex items-start justify-between">
        <h2 className="font-display text-2xl font-extrabold">How to Play</h2>
        <button
          type="button"
          onClick={onClose}
          className="flex h-9 w-9 items-center justify-center rounded-xl cursor-pointer"
          style={{ backgroundColor: theme.cellBg, color: theme.textSecondary }}
          aria-label="Close"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-5 space-y-4">
        <div className="flex items-center gap-3.5">
          <div
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl"
            style={{ backgroundColor: theme.arrows[Direction.Right].fill }}
          >
            <ArrowGlyph dir={Direction.Right} color={theme.arrows[Direction.Right].icon} size="60%" />
          </div>
          <p className="text-sm leading-snug">
            <strong>Tap an arrow</strong> to launch it in the direction it points.
          </p>
        </div>

        <div className="flex items-center gap-3.5">
          <div
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl"
            style={{ backgroundColor: theme.arrows[Direction.Up].fill }}
          >
            <ArrowGlyph dir={Direction.Up} color={theme.arrows[Direction.Up].icon} size="60%" />
          </div>
          <p className="text-sm leading-snug">
            <strong>Clear path = Escape!</strong> If another arrow blocks its line, it stays put and highlights the blocker.
          </p>
        </div>

        <div className="flex items-center gap-3.5">
          <div
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl"
            style={{ backgroundColor: theme.accentSoft, color: theme.accent }}
          >
            <Star className="h-6 w-6 fill-current" style={{ color: theme.gold }} />
          </div>
          <p className="text-sm leading-snug">
            <strong>Clear every arrow</strong> with zero mistakes and a fast time to earn 3 stars and bonus coins.
          </p>
        </div>
      </div>

      <div className="mt-6 flex flex-col gap-2">
        <button
          type="button"
          onClick={onClose}
          className="h-12 w-full rounded-2xl text-sm font-bold cursor-pointer active:scale-[0.98]"
          style={{ backgroundColor: theme.accent, color: theme.accentText }}
        >
          Got It
        </button>
        {onReplayTutorial && (
          <button
            type="button"
            onClick={onReplayTutorial}
            className="h-10 w-full rounded-xl text-xs font-semibold cursor-pointer active:scale-[0.98]"
            style={{
              backgroundColor: theme.cellBg,
              color: theme.textSecondary,
              border: `1px solid ${theme.surfaceBorder}`,
            }}
          >
            Replay Level 1 Tutorial
          </button>
        )}
      </div>
    </div>
  </ModalBackdrop>
);

/* -------------------- Achievements Modal -------------------- */
function renderAchievementIcon(icon: AchievementDef['icon'], color: string) {
  const cls = 'h-5 w-5';
  const style = { color };
  switch (icon) {
    case 'star':
      return <Star className={cls} style={style} />;
    case 'zap':
      return <Zap className={cls} style={style} />;
    case 'shield':
      return <Shield className={cls} style={style} />;
    case 'flame':
      return <Flame className={cls} style={style} />;
    case 'palette':
      return <Palette className={cls} style={style} />;
    case 'crown':
      return <Crown className={cls} style={style} />;
    case 'compass':
      return <Compass className={cls} style={style} />;
    default:
      return <Trophy className={cls} style={style} />;
  }
}

export const AchievementsModal: React.FC<{
  theme: ThemePalette;
  save: SaveData;
  onClose: () => void;
}> = ({ theme, save, onClose }) => {
  const unlockedSet = new Set(save.achievements ?? []);
  const unlockedCount = unlockedSet.size;

  return (
    <ModalBackdrop onClose={onClose}>
      <div
        className="anim-modal flex w-full max-w-sm flex-col rounded-3xl p-5 shadow-2xl max-h-[88svh]"
        style={{
          backgroundColor: theme.surfaceBg,
          border: `1px solid ${theme.surfaceBorder}`,
          color: theme.textPrimary,
        }}
      >
        <div className="flex items-start justify-between gap-2 pb-3">
          <div>
            <h2 className="font-display text-2xl font-extrabold">Achievements</h2>
            <p className="font-mono-num text-xs" style={{ color: theme.textSecondary }}>
              {unlockedCount}/{ACHIEVEMENTS.length} unlocked
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-xl cursor-pointer"
            style={{ backgroundColor: theme.cellBg, color: theme.textSecondary }}
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-2.5 overflow-y-auto pr-1">
          {ACHIEVEMENTS.map((ach) => {
            const done = unlockedSet.has(ach.id);
            const current = Math.min(ach.target, ach.getValue(save));
            const pct = Math.min(100, Math.round((current / Math.max(1, ach.target)) * 100));

            return (
              <div
                key={ach.id}
                className="flex items-center gap-3 rounded-2xl p-3"
                style={{
                  backgroundColor: done ? `${theme.success}14` : theme.cellBg,
                  border: `1px solid ${done ? `${theme.success}55` : theme.cellBorder}`,
                }}
              >
                <div
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                  style={{
                    backgroundColor: done ? `${theme.gold}24` : theme.surfaceBg,
                  }}
                >
                  {renderAchievementIcon(ach.icon, done ? theme.gold : theme.textSecondary)}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-bold">{ach.title}</span>
                    <span
                      className="shrink-0 font-mono-num text-[11px] font-semibold"
                      style={{ color: done ? theme.success : theme.gold }}
                    >
                      {done ? 'Done' : `+${ach.rewardCoins}c`}
                    </span>
                  </div>
                  <p className="text-xs leading-snug" style={{ color: theme.textSecondary }}>
                    {ach.description}
                  </p>
                  {!done && ach.target > 1 && (
                    <div className="mt-1.5 flex items-center gap-2">
                      <div
                        className="h-1.5 flex-1 overflow-hidden rounded-full"
                        style={{ backgroundColor: theme.surfaceBorder }}
                      >
                        <div
                          className="h-full rounded-full transition-all duration-200"
                          style={{ width: `${pct}%`, backgroundColor: theme.accent }}
                        />
                      </div>
                      <span
                        className="font-mono-num text-[10px]"
                        style={{ color: theme.textSecondary }}
                      >
                        {current}/{ach.target}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </ModalBackdrop>
  );
};
