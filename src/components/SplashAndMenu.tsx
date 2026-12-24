import React from 'react';
import {
  Coins,
  Download,
  Gift,
  Grid2x2,
  HelpCircle,
  Palette,
  Play,
  Settings,
  Star,
  Swords,
  Trophy,
} from 'lucide-react';
import {
  ensureTodayChallengeState,
  generateDailyChallenges,
} from '../game/dailyChallenges';
import { CLASSIC_TOTAL_LEVELS, getStaticLevelMeta } from '../game/levelMeta';
import { getCachedLevel } from '../game/levelLoader';
import {
  canClaimDaily,
  getCompletedCount,
  getTodayKey,
  getTotalBestScore,
  getTotalStars,
} from '../game/storage';
import { THEMES } from '../game/themes';
import { SaveData, ThemePalette } from '../game/types';
import { getWorldForLevel, IMPLEMENTED_LEVELS } from '../game/worlds';
import { BrandMark } from './BrandMark';

/* -------------------- 1. Splash Screen -------------------- */
export const SplashScreen: React.FC<{
  theme: ThemePalette;
  onSkip: () => void;
}> = ({ theme, onSkip }) => (
  <button
    type="button"
    onClick={onSkip}
    className="flex min-h-full w-full flex-col items-center justify-center px-6 text-center cursor-pointer"
    style={{ backgroundColor: theme.canvasBg, color: theme.textPrimary }}
    aria-label="Enter Arrow Escape"
  >
    <div className="anim-splash flex flex-col items-center gap-6">
      <BrandMark theme={theme} size="lg" />
      <div className="space-y-1.5">
        <h1 className="font-display text-4xl font-extrabold tracking-tight sm:text-5xl">
          Arrow Escape
        </h1>
        <p
          className="text-sm font-medium tracking-wide"
          style={{ color: theme.textSecondary }}
        >
          Mind Challenge
        </p>
      </div>
      <div
        className="mt-4 h-1 w-32 overflow-hidden rounded-full"
        style={{ backgroundColor: theme.surfaceBorder }}
      >
        <div
          className="h-full w-full origin-left rounded-full"
          style={{
            backgroundColor: theme.accent,
            animation: 'screen-fade-in 1.1s ease-out both',
          }}
        />
      </div>
      <span className="text-xs font-medium opacity-70" style={{ color: theme.textSecondary }}>
        Tap anywhere to start
      </span>
    </div>
  </button>
);

/* -------------------- 2. Main Menu -------------------- */
interface MainMenuProps {
  theme: ThemePalette;
  save: SaveData;
  onPlay: (levelId: number) => void;
  onOpenLevels: () => void;
  onOpenModes: () => void;
  onOpenThemes: () => void;
  onOpenSettings: () => void;
  onOpenDaily: () => void;
  onOpenHowTo: () => void;
  onOpenAchievements: () => void;
  canInstall: boolean;
  onInstall: () => void;
}

export const MainMenuScreen: React.FC<MainMenuProps> = ({
  theme,
  save,
  onPlay,
  onOpenLevels,
  onOpenModes,
  onOpenThemes,
  onOpenSettings,
  onOpenDaily,
  onOpenHowTo,
  onOpenAchievements,
  canInstall,
  onInstall,
}) => {
  const totalStars = getTotalStars(save);
  const completedCount = getCompletedCount(save);
  const totalScore = getTotalBestScore(save);
  const dailyReady = canClaimDaily(save);
  const todayKey = getTodayKey();
  const todayChallenges = generateDailyChallenges(todayKey, save.unlockedLevel);
  const todayChState = ensureTodayChallengeState(save, todayKey);
  const claimableChallenges = todayChallenges.filter(
    (ch) =>
      !todayChState.claimedIds.includes(ch.id) &&
      (todayChState.progress[ch.id] ?? 0) >= ch.target
  ).length;
  const rewardsReady = dailyReady || claimableChallenges > 0;
  const continueLevel = Math.min(save.unlockedLevel, IMPLEMENTED_LEVELS);
  const continueWorld = getWorldForLevel(continueLevel);
  const cachedContinue = getCachedLevel(continueLevel);
  const continueSizeLabel =
    continueLevel <= CLASSIC_TOTAL_LEVELS
      ? `${getStaticLevelMeta(continueLevel).size}×${getStaticLevelMeta(continueLevel).size}`
      : cachedContinue
        ? `${cachedContinue.size}×${cachedContinue.size}`
        : continueWorld.gridRange;

  return (
    <div
      className="anim-screen flex min-h-full w-full flex-col"
      style={{ backgroundColor: theme.canvasBg, color: theme.textPrimary }}
    >
      {/* Top Bar */}
      <header className="pt-safe mx-auto flex w-full max-w-5xl items-center justify-between gap-4 px-5 py-4">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-1.5 font-mono-num text-sm font-semibold">
            <Coins className="h-4 w-4 shrink-0" style={{ color: theme.gold }} />
            <span>{save.coins}</span>
          </div>
          <span style={{ color: theme.surfaceBorder }}>·</span>
          <div className="flex items-center gap-1.5 font-mono-num text-sm font-semibold">
            <Star className="h-4 w-4 shrink-0 fill-current" style={{ color: theme.gold }} />
            <span>
              {totalStars}/{IMPLEMENTED_LEVELS * 3}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {canInstall && (
            <button
              type="button"
              onClick={onInstall}
              className="flex h-11 items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold cursor-pointer transition-opacity hover:opacity-90 active:scale-95 whitespace-nowrap"
              style={{
                backgroundColor: theme.accentSoft,
                color: theme.accent,
              }}
            >
              <Download className="h-4 w-4" />
              Install
            </button>
          )}
          <button
            type="button"
            onClick={onOpenAchievements}
            aria-label="Open achievements"
            className="relative flex h-11 w-11 items-center justify-center rounded-xl cursor-pointer transition-transform active:scale-95"
            style={{
              backgroundColor: theme.surfaceBg,
              border: `1px solid ${theme.surfaceBorder}`,
              color: (save.achievements?.length ?? 0) > 0 ? theme.gold : theme.textPrimary,
            }}
          >
            <Trophy className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Open settings"
            className="flex h-11 w-11 items-center justify-center rounded-xl cursor-pointer transition-transform active:scale-95"
            style={{
              backgroundColor: theme.surfaceBg,
              border: `1px solid ${theme.surfaceBorder}`,
              color: theme.textPrimary,
            }}
          >
            <Settings className="h-5 w-5" />
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col items-center justify-center gap-8 px-5 pb-8 pt-2 md:flex-row md:gap-10 lg:gap-16 [@media(max-height:500px)]:gap-6 [@media(max-height:500px)]:pb-4 [@media(max-height:500px)]:pt-0">
        {/* Left / Top Identity */}
        <section className="flex w-full max-w-md flex-col items-center text-center md:items-start md:text-left">
          <div className="mb-5 flex items-center gap-4 [@media(max-height:500px)]:mb-3">
            <BrandMark theme={theme} size="md" />
            <div className="text-left">
              <p
                className="text-xs font-semibold tracking-wider uppercase"
                style={{ color: theme.textSecondary }}
              >
                Logic Puzzle
              </p>
              <h1 className="font-display text-4xl font-extrabold leading-tight tracking-tight sm:text-5xl [@media(max-height:500px)]:text-3xl">
                Arrow Escape
              </h1>
            </div>
          </div>

          <p
            className="max-w-sm text-base leading-relaxed [@media(max-height:500px)]:text-sm [@media(max-height:500px)]:leading-snug"
            style={{ color: theme.textSecondary }}
          >
            Tap arrows with a clear path to slide them off the grid. Unblock chains across {IMPLEMENTED_LEVELS} verified levels in 10 worlds (500 planned).
          </p>

          <div
            className="mt-5 flex w-full items-center justify-center gap-5 text-xs font-medium md:justify-start [@media(max-height:500px)]:mt-3"
            style={{ color: theme.textSecondary }}
          >
            <span className="font-mono-num">{completedCount}/{IMPLEMENTED_LEVELS} cleared</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-num">Best total {totalScore.toLocaleString()}</span>
          </div>

          {/* Primary Play Action */}
          <div className="mt-7 w-full [@media(max-height:500px)]:mt-4">
            <button
              type="button"
              onClick={() => onPlay(continueLevel)}
              className="flex h-14 w-full items-center justify-center gap-3 rounded-2xl px-6 text-base font-bold cursor-pointer transition-transform active:scale-[0.98] [@media(max-height:500px)]:h-12"
              style={{
                backgroundColor: theme.accent,
                color: theme.accentText,
                boxShadow: theme.isDark
                  ? '0 10px 26px -10px rgba(0,0,0,0.65)'
                  : `0 12px 26px -10px ${theme.accent}70`,
              }}
            >
              <Play className="h-5 w-5 fill-current" />
              <span>
                {completedCount === 0 ? 'Play Level 1' : `Continue Level ${continueLevel}`}
              </span>
              <span className="font-mono-num text-xs opacity-80">
                {continueSizeLabel}
              </span>
            </button>
          </div>
        </section>

        {/* Right / Bottom Navigation Grid */}
        <section className="w-full max-w-md">
          <div className="grid grid-cols-2 gap-3.5 [@media(max-height:500px)]:gap-2.5">
            <button
              type="button"
              onClick={onOpenLevels}
              className="flex min-h-[112px] flex-col items-start justify-between rounded-2xl p-4 text-left cursor-pointer transition-transform active:scale-[0.98] [@media(max-height:500px)]:min-h-[88px] [@media(max-height:500px)]:p-3"
              style={{
                backgroundColor: theme.surfaceBg,
                border: `1px solid ${theme.surfaceBorder}`,
              }}
            >
              <div
                className="flex h-10 w-10 items-center justify-center rounded-xl"
                style={{ backgroundColor: theme.accentSoft, color: theme.accent }}
              >
                <Grid2x2 className="h-5 w-5" />
              </div>
              <div>
                <div className="font-display text-base font-bold">Levels</div>
                <div className="font-mono-num text-xs" style={{ color: theme.textSecondary }}>
                  {save.unlockedLevel} unlocked
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={onOpenThemes}
              className="flex min-h-[112px] flex-col items-start justify-between rounded-2xl p-4 text-left cursor-pointer transition-transform active:scale-[0.98] [@media(max-height:500px)]:min-h-[88px] [@media(max-height:500px)]:p-3"
              style={{
                backgroundColor: theme.surfaceBg,
                border: `1px solid ${theme.surfaceBorder}`,
              }}
            >
              <div
                className="flex h-10 w-10 items-center justify-center rounded-xl"
                style={{ backgroundColor: theme.accentSoft, color: theme.accent }}
              >
                <Palette className="h-5 w-5" />
              </div>
              <div>
                <div className="font-display text-base font-bold">Themes</div>
                <div className="font-mono-num text-xs" style={{ color: theme.textSecondary }}>
                  {save.unlockedThemes.length}/{THEMES.length} owned
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={onOpenDaily}
              className="relative flex min-h-[112px] flex-col items-start justify-between rounded-2xl p-4 text-left cursor-pointer transition-transform active:scale-[0.98] [@media(max-height:500px)]:min-h-[88px] [@media(max-height:500px)]:p-3"
              style={{
                backgroundColor: theme.surfaceBg,
                border: `1px solid ${rewardsReady ? theme.gold : theme.surfaceBorder}`,
              }}
            >
              {rewardsReady && (
                <span
                  className="absolute right-3 top-3 h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: theme.gold }}
                  aria-hidden="true"
                />
              )}
              <div
                className="flex h-10 w-10 items-center justify-center rounded-xl"
                style={{
                  backgroundColor: rewardsReady ? `${theme.gold}22` : theme.accentSoft,
                  color: rewardsReady ? theme.gold : theme.accent,
                }}
              >
                <Gift className="h-5 w-5" />
              </div>
              <div>
                <div className="font-display text-base font-bold">Rewards</div>
                <div
                  className="text-xs font-medium"
                  style={{ color: rewardsReady ? theme.gold : theme.textSecondary }}
                >
                  {dailyReady && claimableChallenges > 0
                    ? `Gift + ${claimableChallenges} ready`
                    : dailyReady
                      ? 'Daily gift ready'
                      : claimableChallenges > 0
                        ? `${claimableChallenges} challenge ready`
                        : `${save.dailyStreak}-day streak`}
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={onOpenHowTo}
              className="flex min-h-[112px] flex-col items-start justify-between rounded-2xl p-4 text-left cursor-pointer transition-transform active:scale-[0.98] [@media(max-height:500px)]:min-h-[88px] [@media(max-height:500px)]:p-3"
              style={{
                backgroundColor: theme.surfaceBg,
                border: `1px solid ${theme.surfaceBorder}`,
              }}
            >
              <div
                className="flex h-10 w-10 items-center justify-center rounded-xl"
                style={{ backgroundColor: theme.accentSoft, color: theme.accent }}
              >
                <HelpCircle className="h-5 w-5" />
              </div>
              <div>
                <div className="font-display text-base font-bold">How to Play</div>
                <div className="text-xs" style={{ color: theme.textSecondary }}>
                  Rules & tips
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={onOpenModes}
              className="col-span-2 flex min-h-[64px] items-center justify-between gap-3 rounded-2xl px-4 py-3 text-left cursor-pointer transition-transform active:scale-[0.99] [@media(max-height:500px)]:min-h-[52px]"
              style={{
                backgroundColor: theme.surfaceBg,
                border: `1px solid ${theme.accent}`,
              }}
            >
              <div className="flex items-center gap-3">
                <div
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                  style={{ backgroundColor: theme.accentSoft, color: theme.accent }}
                >
                  <Swords className="h-5 w-5" />
                </div>
                <div>
                  <div className="font-display text-base font-bold leading-tight">
                    Game Modes
                  </div>
                  <div className="text-xs" style={{ color: theme.textSecondary }}>
                    4 challenge modes ready
                  </div>
                </div>
              </div>
              <span
                className="rounded-md px-2 py-0.5 text-[11px] font-bold"
                style={{ backgroundColor: theme.accentSoft, color: theme.accent }}
              >
                New
              </span>
            </button>
          </div>
        </section>
      </main>
    </div>
  );
};
