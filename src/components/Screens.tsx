import React, { useState } from 'react';
import {
  ArrowLeft,
  Check,
  Coins,
  Download,
  Gift,
  Grid2x2,
  HelpCircle,
  Lock,
  Palette,
  Play,
  RotateCcw,
  Settings,
  Star,
  Volume2,
  VolumeX,
  Music,
  Vibrate,
  Shield,
  Crosshair,
} from 'lucide-react';
import { getLevelMeta, TOTAL_LEVELS } from '../game/levels';
import {
  canClaimDaily,
  getCompletedCount,
  getTotalBestScore,
  getTotalStars,
} from '../game/storage';
import { THEMES } from '../game/themes';
import {
  DifficultyTier,
  Direction,
  GameSettings,
  SaveData,
  ThemePalette,
} from '../game/types';
import { ArrowGlyph } from './ArrowGlyph';

/* -------------------- Shared Mini Brand Mark -------------------- */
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
  onOpenThemes: () => void;
  onOpenSettings: () => void;
  onOpenDaily: () => void;
  onOpenHowTo: () => void;
  canInstall: boolean;
  onInstall: () => void;
}

export const MainMenuScreen: React.FC<MainMenuProps> = ({
  theme,
  save,
  onPlay,
  onOpenLevels,
  onOpenThemes,
  onOpenSettings,
  onOpenDaily,
  onOpenHowTo,
  canInstall,
  onInstall,
}) => {
  const totalStars = getTotalStars(save);
  const completedCount = getCompletedCount(save);
  const totalScore = getTotalBestScore(save);
  const dailyReady = canClaimDaily(save);
  const continueLevel = Math.min(save.unlockedLevel, TOTAL_LEVELS);
  const nextMeta = getLevelMeta(continueLevel);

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
              {totalStars}/{TOTAL_LEVELS * 3}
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

      {/* Main Content (balanced 2-column on 800x450 iframe/desktop, stacked thumb-first on mobile portrait) */}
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
            Tap arrows with a clear path to slide them off the grid. Unblock chains across 100 verified levels from 4×4 to 10×10.
          </p>

          <div
            className="mt-5 flex w-full items-center justify-center gap-5 text-xs font-medium md:justify-start [@media(max-height:500px)]:mt-3"
            style={{ color: theme.textSecondary }}
          >
            <span className="font-mono-num">{completedCount}/100 cleared</span>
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
                {nextMeta.size}×{nextMeta.size}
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
                border: `1px solid ${dailyReady ? theme.gold : theme.surfaceBorder}`,
              }}
            >
              <div
                className="flex h-10 w-10 items-center justify-center rounded-xl"
                style={{
                  backgroundColor: dailyReady ? `${theme.gold}22` : theme.accentSoft,
                  color: dailyReady ? theme.gold : theme.accent,
                }}
              >
                <Gift className="h-5 w-5" />
              </div>
              <div>
                <div className="font-display text-base font-bold">Daily Gift</div>
                <div
                  className="text-xs font-medium"
                  style={{ color: dailyReady ? theme.gold : theme.textSecondary }}
                >
                  {dailyReady ? 'Ready to claim' : 'Claimed today'}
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
          </div>
        </section>
      </main>
    </div>
  );
};

/* -------------------- 3. Level Selection Screen -------------------- */
interface LevelSelectProps {
  theme: ThemePalette;
  save: SaveData;
  onBack: () => void;
  onSelectLevel: (id: number) => void;
}

const TIER_TABS: Array<{ id: 'all' | DifficultyTier; label: string; range: string }> = [
  { id: 'all', label: 'All', range: '1–100' },
  { id: 'easy', label: 'Easy', range: '1–20' },
  { id: 'medium', label: 'Medium', range: '21–45' },
  { id: 'hard', label: 'Hard', range: '46–70' },
  { id: 'expert', label: 'Expert', range: '71–100' },
];

export const LevelSelectScreen: React.FC<LevelSelectProps> = ({
  theme,
  save,
  onBack,
  onSelectLevel,
}) => {
  const [filter, setFilter] = useState<'all' | DifficultyTier>('all');
  const completedCount = getCompletedCount(save);

  const levels = Array.from({ length: TOTAL_LEVELS }, (_, i) => {
    const id = i + 1;
    const meta = getLevelMeta(id);
    return { id, ...meta };
  }).filter((lv) => filter === 'all' || lv.tier === filter);

  return (
    <div
      className="anim-screen flex min-h-full w-full flex-col"
      style={{ backgroundColor: theme.canvasBg, color: theme.textPrimary }}
    >
      <header
        className="pt-safe sticky top-0 z-30 border-b backdrop-blur-md"
        style={{
          backgroundColor: `${theme.canvasBg}EE`,
          borderColor: theme.surfaceBorder,
        }}
      >
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-4 px-4 py-3">
          <button
            type="button"
            onClick={onBack}
            className="flex h-11 w-11 items-center justify-center rounded-xl cursor-pointer transition-transform active:scale-95"
            style={{
              backgroundColor: theme.surfaceBg,
              border: `1px solid ${theme.surfaceBorder}`,
            }}
            aria-label="Back to main menu"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>

          <div className="text-center">
            <h1 className="font-display text-lg font-bold">Select Level</h1>
            <p className="font-mono-num text-xs" style={{ color: theme.textSecondary }}>
              {completedCount}/{TOTAL_LEVELS} cleared
            </p>
          </div>

          <div className="flex min-w-[44px] items-center justify-end gap-1 font-mono-num text-sm font-semibold">
            <Star className="h-4 w-4 fill-current" style={{ color: theme.gold }} />
            <span>{getTotalStars(save)}</span>
          </div>
        </div>

        {/* Tier Segmented Tabs */}
        <div className="mx-auto w-full max-w-5xl overflow-x-auto px-4 pb-3">
          <div className="flex w-max min-w-full gap-1.5 sm:w-full">
            {TIER_TABS.map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap"
                  style={{
                    backgroundColor: active ? theme.accent : theme.surfaceBg,
                    color: active ? theme.accentText : theme.textSecondary,
                    border: `1px solid ${active ? theme.accent : theme.surfaceBorder}`,
                  }}
                >
                  <span>{tab.label}</span>
                  <span className="font-mono-num opacity-75">{tab.range}</span>
                </button>
              );
            })}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-5 pb-safe">
        <div className="grid grid-cols-4 gap-2.5 sm:grid-cols-5 md:grid-cols-6 lg:grid-cols-8">
          {levels.map((lv) => {
            const unlocked = lv.id <= save.unlockedLevel;
            const prog = save.progress[lv.id];
            const stars = prog?.stars ?? 0;
            const isCurrent = lv.id === save.unlockedLevel && !prog?.completed;

            return (
              <button
                key={lv.id}
                type="button"
                disabled={!unlocked}
                onClick={() => onSelectLevel(lv.id)}
                className="flex aspect-square flex-col items-center justify-center gap-1 rounded-2xl p-2 transition-transform active:scale-95 disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer"
                style={{
                  backgroundColor: isCurrent ? theme.accentSoft : theme.surfaceBg,
                  border: `1.5px solid ${
                    isCurrent
                      ? theme.accent
                      : prog?.completed
                        ? `${theme.success}55`
                        : theme.surfaceBorder
                  }`,
                }}
                aria-label={`Level ${lv.id}, ${lv.size} by ${lv.size}, ${
                  unlocked ? `${stars} stars` : 'locked'
                }`}
              >
                {unlocked ? (
                  <>
                    <span
                      className="font-mono-num text-lg font-bold leading-none"
                      style={{ color: isCurrent ? theme.accent : theme.textPrimary }}
                    >
                      {lv.id}
                    </span>
                    <span
                      className="font-mono-num text-[10px] leading-none"
                      style={{ color: theme.textSecondary }}
                    >
                      {lv.size}×{lv.size}
                    </span>
                    <div className="mt-0.5 flex items-center gap-0.5">
                      {[1, 2, 3].map((n) => (
                        <Star
                          key={n}
                          className="h-2.5 w-2.5"
                          style={{
                            color: n <= stars ? theme.gold : theme.surfaceBorder,
                            fill: n <= stars ? theme.gold : 'transparent',
                          }}
                        />
                      ))}
                    </div>
                  </>
                ) : (
                  <>
                    <Lock className="h-4 w-4" style={{ color: theme.textSecondary }} />
                    <span
                      className="font-mono-num text-[11px] font-medium"
                      style={{ color: theme.textSecondary }}
                    >
                      {lv.id}
                    </span>
                  </>
                )}
              </button>
            );
          })}
        </div>
      </main>
    </div>
  );
};

/* -------------------- 4. Themes Screen -------------------- */
interface ThemesScreenProps {
  theme: ThemePalette;
  save: SaveData;
  onBack: () => void;
  onSelectTheme: (themeId: string) => void;
  onBuyTheme: (themeId: string, cost: number) => void;
}

export const ThemesScreen: React.FC<ThemesScreenProps> = ({
  theme,
  save,
  onBack,
  onSelectTheme,
  onBuyTheme,
}) => {
  const sampleDirs: Direction[] = [
    Direction.Up,
    Direction.Right,
    Direction.Left,
    Direction.Down,
  ];

  return (
    <div
      className="anim-screen flex min-h-full w-full flex-col"
      style={{ backgroundColor: theme.canvasBg, color: theme.textPrimary }}
    >
      <header
        className="pt-safe sticky top-0 z-30 border-b backdrop-blur-md"
        style={{
          backgroundColor: `${theme.canvasBg}EE`,
          borderColor: theme.surfaceBorder,
        }}
      >
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-4 px-4 py-3">
          <button
            type="button"
            onClick={onBack}
            className="flex h-11 w-11 items-center justify-center rounded-xl cursor-pointer transition-transform active:scale-95"
            style={{
              backgroundColor: theme.surfaceBg,
              border: `1px solid ${theme.surfaceBorder}`,
            }}
            aria-label="Back to main menu"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <h1 className="font-display text-lg font-bold">Themes</h1>
          <div className="flex items-center gap-1.5 font-mono-num text-sm font-semibold">
            <Coins className="h-4 w-4" style={{ color: theme.gold }} />
            <span>{save.coins}</span>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 pb-safe">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {THEMES.map((t) => {
            const unlocked = save.unlockedThemes.includes(t.id);
            const equipped = save.activeThemeId === t.id;
            const canAfford = save.coins >= t.cost;

            return (
              <div
                key={t.id}
                className="flex flex-col gap-4 rounded-2xl p-4"
                style={{
                  backgroundColor: theme.surfaceBg,
                  border: `1.5px solid ${equipped ? theme.accent : theme.surfaceBorder}`,
                }}
              >
                {/* Live Mini Preview */}
                <div
                  className="flex items-center justify-between rounded-xl p-4"
                  style={{
                    backgroundColor: t.canvasBg,
                    border: `1px solid ${t.boardBorder}`,
                  }}
                >
                  <div
                    className="grid grid-cols-2 gap-1.5 rounded-xl p-2"
                    style={{
                      backgroundColor: t.boardBg,
                      border: `1px solid ${t.boardBorder}`,
                    }}
                  >
                    {sampleDirs.map((d, i) => (
                      <div
                        key={i}
                        className="flex h-9 w-9 items-center justify-center rounded-lg"
                        style={{
                          backgroundColor: t.arrows[d].fill,
                          boxShadow: `0 2px 0 0 ${t.arrows[d].shade}`,
                        }}
                      >
                        <ArrowGlyph dir={d} color={t.arrows[d].icon} size="60%" />
                      </div>
                    ))}
                  </div>
                  <div className="text-right">
                    <div className="font-display text-sm font-bold" style={{ color: t.textPrimary }}>
                      {t.name}
                    </div>
                    <div className="text-xs" style={{ color: t.textSecondary }}>
                      {t.isDark ? 'Dark board' : 'Light board'}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="font-display text-base font-bold">{t.name}</div>
                    <div className="text-xs" style={{ color: theme.textSecondary }}>
                      {t.description}
                    </div>
                  </div>

                  {equipped ? (
                    <span
                      className="flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold"
                      style={{ backgroundColor: theme.accentSoft, color: theme.accent }}
                    >
                      <Check className="h-4 w-4" />
                      Active
                    </span>
                  ) : unlocked ? (
                    <button
                      type="button"
                      onClick={() => onSelectTheme(t.id)}
                      className="h-10 shrink-0 rounded-xl px-4 text-xs font-bold cursor-pointer transition-transform active:scale-95"
                      style={{
                        backgroundColor: theme.accent,
                        color: theme.accentText,
                      }}
                    >
                      Use
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={!canAfford}
                      onClick={() => onBuyTheme(t.id, t.cost)}
                      className="flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-3.5 font-mono-num text-xs font-bold cursor-pointer transition-transform active:scale-95 disabled:opacity-45 disabled:cursor-not-allowed"
                      style={{
                        backgroundColor: canAfford ? theme.gold : theme.surfaceBorder,
                        color: canAfford ? '#FFFFFF' : theme.textSecondary,
                      }}
                    >
                      <Coins className="h-3.5 w-3.5" />
                      {t.cost}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </main>
    </div>
  );
};

/* -------------------- 5. Settings Screen -------------------- */
interface SettingsScreenProps {
  theme: ThemePalette;
  settings: GameSettings;
  onBack: () => void;
  onToggleSetting: (key: keyof GameSettings) => void;
  onResetProgress: () => void;
}

export const SettingsScreen: React.FC<SettingsScreenProps> = ({
  theme,
  settings,
  onBack,
  onToggleSetting,
  onResetProgress,
}) => {
  const [confirmReset, setConfirmReset] = useState(false);

  const rows: Array<{
    key: keyof GameSettings;
    label: string;
    desc: string;
    icon: React.ReactNode;
  }> = [
    {
      key: 'sfxEnabled',
      label: 'Sound Effects',
      desc: 'Tactile taps, chimes, and blocked feedback',
      icon: settings.sfxEnabled ? <Volume2 className="h-5 w-5" /> : <VolumeX className="h-5 w-5" />,
    },
    {
      key: 'musicEnabled',
      label: 'Background Music',
      desc: 'Gentle ambient melody synthesized offline',
      icon: <Music className="h-5 w-5" />,
    },
    {
      key: 'hapticsEnabled',
      label: 'Haptic Feedback',
      desc: 'Subtle vibration on supported Android devices',
      icon: <Vibrate className="h-5 w-5" />,
    },
    {
      key: 'showBlockGuide',
      label: 'Blocker Ray Guide',
      desc: 'Shows a dashed line to the blocking arrow',
      icon: <Crosshair className="h-5 w-5" />,
    },
    {
      key: 'zenMode',
      label: 'Zen Mode',
      desc: 'Unlimited hearts — no game over on blocked taps',
      icon: <Shield className="h-5 w-5" />,
    },
  ];

  return (
    <div
      className="anim-screen flex min-h-full w-full flex-col"
      style={{ backgroundColor: theme.canvasBg, color: theme.textPrimary }}
    >
      <header
        className="pt-safe sticky top-0 z-30 border-b backdrop-blur-md"
        style={{
          backgroundColor: `${theme.canvasBg}EE`,
          borderColor: theme.surfaceBorder,
        }}
      >
        <div className="mx-auto flex w-full max-w-2xl items-center justify-between gap-4 px-4 py-3">
          <button
            type="button"
            onClick={onBack}
            className="flex h-11 w-11 items-center justify-center rounded-xl cursor-pointer transition-transform active:scale-95"
            style={{
              backgroundColor: theme.surfaceBg,
              border: `1px solid ${theme.surfaceBorder}`,
            }}
            aria-label="Back"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <h1 className="font-display text-lg font-bold">Settings</h1>
          <div className="w-11" />
        </div>
      </header>

      <main className="mx-auto w-full max-w-2xl flex-1 space-y-5 px-4 py-6 pb-safe">
        <div
          className="overflow-hidden rounded-2xl"
          style={{
            backgroundColor: theme.surfaceBg,
            border: `1px solid ${theme.surfaceBorder}`,
          }}
        >
          {rows.map((row, idx) => {
            const on = settings[row.key];
            return (
              <button
                key={row.key}
                type="button"
                onClick={() => onToggleSetting(row.key)}
                className="flex w-full items-center justify-between gap-4 px-4 py-4 text-left cursor-pointer transition-colors"
                style={{
                  borderTop: idx === 0 ? 'none' : `1px solid ${theme.surfaceBorder}`,
                }}
              >
                <div className="flex items-center gap-3.5">
                  <div
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                    style={{
                      backgroundColor: on ? theme.accentSoft : theme.cellBg,
                      color: on ? theme.accent : theme.textSecondary,
                    }}
                  >
                    {row.icon}
                  </div>
                  <div>
                    <div className="text-sm font-semibold">{row.label}</div>
                    <div className="text-xs" style={{ color: theme.textSecondary }}>
                      {row.desc}
                    </div>
                  </div>
                </div>

                <div
                  className="relative h-7 w-12 shrink-0 rounded-full transition-colors duration-200"
                  style={{ backgroundColor: on ? theme.accent : theme.surfaceBorder }}
                  aria-hidden="true"
                >
                  <span
                    className="absolute top-1 h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-200"
                    style={{
                      transform: on ? 'translateX(24px)' : 'translateX(4px)',
                    }}
                  />
                </div>
              </button>
            );
          })}
        </div>

        {/* Reset Progress */}
        <div
          className="rounded-2xl p-4"
          style={{
            backgroundColor: theme.surfaceBg,
            border: `1px solid ${theme.surfaceBorder}`,
          }}
        >
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-semibold">Reset Progress</div>
              <div className="text-xs" style={{ color: theme.textSecondary }}>
                Clears saved levels, stars, coins, and unlocked themes.
              </div>
            </div>
            {!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-4 text-xs font-semibold cursor-pointer"
                style={{
                  backgroundColor: `${theme.danger}18`,
                  color: theme.danger,
                }}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset
              </button>
            ) : (
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="h-10 rounded-xl px-3 text-xs font-semibold cursor-pointer"
                  style={{
                    backgroundColor: theme.cellBg,
                    color: theme.textSecondary,
                  }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmReset(false);
                    onResetProgress();
                  }}
                  className="h-10 rounded-xl px-3 text-xs font-bold text-white cursor-pointer"
                  style={{ backgroundColor: theme.danger }}
                >
                  Confirm
                </button>
              </div>
            )}
          </div>
        </div>

        <p className="text-center text-xs" style={{ color: theme.textSecondary }}>
          Arrow Escape – Mind Challenge · All progress saves locally on your device.
        </p>
      </main>
    </div>
  );
};
