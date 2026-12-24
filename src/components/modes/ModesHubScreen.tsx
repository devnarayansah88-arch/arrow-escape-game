import React from 'react';
import {
  ArrowLeft,
  Clock,
  Coins,
  Footprints,
  Heart,
  Lock,
  Play,
  Star,
  Swords,
} from 'lucide-react';
import { CLASSIC_TOTAL_LEVELS, getStaticLevelMeta } from '../../game/levelMeta';
import { LIMITED_MOVES_STAGE_LEVEL_IDS } from '../../game/modes/limitedMoves';
import { BOSS_CATALOG } from '../../game/modes/bossChallenge';
import {
  ensureBossChallengeData,
  ensureModeData,
  ensureSurvivalData,
  ensureTimeAttackData,
} from '../../game/modes/modeStorage';
import { getDifficultySlack, TIME_ATTACK_DURATION_MS } from '../../game/modes/scoring';
import {
  BossId,
  GAME_MODE_CATALOG,
  GameModeId,
  TimeAttackTier,
} from '../../game/modes/types';
import { SaveData, ThemePalette } from '../../game/types';

export type ModesHubSubView = 'root' | 'limited_moves' | 'time_attack' | 'boss_challenge';

interface ModesHubScreenProps {
  theme: ThemePalette;
  save: SaveData;
  subView: ModesHubSubView;
  onChangeSubView: (view: ModesHubSubView) => void;
  onBack: () => void;
  onSelectLimitedMovesStage: (stageIndex: number) => void;
  onSelectTimeAttackTier: (tier: TimeAttackTier) => void;
  onSelectSurvival: () => void;
  onSelectBoss: (bossId: BossId) => void;
}

const MODE_ICON: Record<GameModeId, React.ReactNode> = {
  limited_moves: <Footprints className="h-5 w-5" />,
  time_attack: <Clock className="h-5 w-5" />,
  survival: <Heart className="h-5 w-5" />,
  boss_challenge: <Swords className="h-5 w-5" />,
};

const TIME_ATTACK_TIERS: ReadonlyArray<{
  tier: TimeAttackTier;
  title: string;
  subtitle: string;
  timeLabel: string;
}> = [
  {
    tier: 'easy',
    title: 'Easy',
    subtitle: '4×4 to 6×6 classic boards · +8s per clear',
    timeLabel: `${TIME_ATTACK_DURATION_MS.easy / 1000}s`,
  },
  {
    tier: 'normal',
    title: 'Normal',
    subtitle: 'Mixed difficulty climb · +6s per clear',
    timeLabel: `${TIME_ATTACK_DURATION_MS.normal / 1000}s`,
  },
  {
    tier: 'hard',
    title: 'Hard',
    subtitle: 'Hard & Expert gauntlets · +5s per clear',
    timeLabel: `${TIME_ATTACK_DURATION_MS.hard / 1000}s`,
  },
];

export const ModesHubScreen: React.FC<ModesHubScreenProps> = ({
  theme,
  save,
  subView,
  onChangeSubView,
  onBack,
  onSelectLimitedMovesStage,
  onSelectTimeAttackTier,
  onSelectSurvival,
  onSelectBoss,
}) => {
  const modeData = ensureModeData(save);
  const taData = ensureTimeAttackData(save);
  const svData = ensureSurvivalData(save);
  const bcData = ensureBossChallengeData(save);
  const stages = LIMITED_MOVES_STAGE_LEVEL_IDS;
  const completedCount = stages.filter(
    (levelId) => modeData.limitedMoves.stages[levelId]?.completed
  ).length;
  const totalStars = stages.reduce(
    (sum, levelId) => sum + (modeData.limitedMoves.stages[levelId]?.bestStars ?? 0),
    0
  );
  const maxStars = stages.length * 3;

  const firstUncompletedIndex = Math.max(
    0,
    stages.findIndex((levelId) => !modeData.limitedMoves.stages[levelId]?.completed)
  );

  if (subView === 'boss_challenge') {
    return (
      <div
        className="anim-screen flex min-h-full w-full flex-col"
        style={{ backgroundColor: theme.canvasBg, color: theme.textPrimary }}
      >
        <header className="pt-safe mx-auto flex w-full max-w-2xl items-center justify-between gap-3 px-4 py-3">
          <button
            type="button"
            onClick={() => onChangeSubView('root')}
            aria-label="Back to game modes"
            className="flex h-11 w-11 items-center justify-center rounded-xl cursor-pointer transition-transform active:scale-95"
            style={{
              backgroundColor: theme.surfaceBg,
              border: `1px solid ${theme.surfaceBorder}`,
            }}
          >
            <ArrowLeft className="h-5 w-5" />
          </button>

          <div className="text-center">
            <h1 className="font-display text-lg font-extrabold leading-none">
              Boss Challenge
            </h1>
            <p
              className="mt-1 font-mono-num text-[11px] font-medium leading-none"
              style={{ color: theme.textSecondary }}
            >
              {bcData.totalDefeated}/3 bosses defeated
            </p>
          </div>

          <div
            className="flex h-11 items-center gap-1.5 rounded-xl px-3 font-mono-num text-xs font-bold"
            style={{
              backgroundColor: theme.surfaceBg,
              border: `1px solid ${theme.surfaceBorder}`,
            }}
          >
            <Coins className="h-3.5 w-3.5" style={{ color: theme.gold }} />
            <span>{save.coins}</span>
          </div>
        </header>

        <main className="pb-safe mx-auto flex w-full max-w-2xl flex-1 flex-col gap-3.5 px-4 pb-8 pt-2">
          <p className="text-xs leading-relaxed" style={{ color: theme.textSecondary }}>
            Defeat all three multi-stage boss gauntlets built from verified classic boards. Each boss enforces its own deterministic rule set.
          </p>

          {BOSS_CATALOG.map((boss) => {
            const rec = bcData.bosses[boss.id];
            return (
              <button
                key={boss.id}
                type="button"
                onClick={() => onSelectBoss(boss.id)}
                className="flex min-h-[112px] w-full items-center justify-between gap-4 rounded-2xl p-4 text-left cursor-pointer transition-transform active:scale-[0.99]"
                style={{
                  backgroundColor: theme.surfaceBg,
                  border: `1px solid ${rec.defeated ? theme.success : theme.accent}`,
                }}
              >
                <div className="flex items-start gap-3.5">
                  <div
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
                    style={{
                      backgroundColor: rec.defeated ? `${theme.success}22` : theme.accentSoft,
                      color: rec.defeated ? theme.success : theme.accent,
                    }}
                  >
                    <Swords className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-base font-extrabold">{boss.name}</span>
                      <span
                        className="rounded-md px-2 py-0.5 text-[11px] font-bold"
                        style={{ backgroundColor: theme.cellBg, color: theme.accent }}
                      >
                        {boss.difficultyLabel}
                      </span>
                      {rec.defeated && (
                        <span
                          className="rounded-md px-2 py-0.5 text-[11px] font-bold"
                          style={{ backgroundColor: `${theme.success}22`, color: theme.success }}
                        >
                          Defeated
                        </span>
                      )}
                    </div>
                    <p
                      className="mt-1 text-xs leading-relaxed"
                      style={{ color: theme.textSecondary }}
                    >
                      {boss.themeSummary}
                    </p>
                    <p
                      className="mt-1.5 font-mono-num text-[11px] font-semibold"
                      style={{ color: rec.bestScore > 0 ? theme.success : theme.textSecondary }}
                    >
                      {rec.bestScore > 0
                        ? `Best ${rec.bestScore.toLocaleString()} pts · ${rec.attempts} ${rec.attempts === 1 ? 'run' : 'runs'}`
                        : `3 stages · ${boss.resourceKind === 'lives' ? `${boss.startingLives} shared lives` : 'Strict move budget'}`}
                    </p>
                  </div>
                </div>
                <Play className="h-5 w-5 shrink-0 fill-current" style={{ color: theme.accent }} />
              </button>
            );
          })}
        </main>
      </div>
    );
  }

  if (subView === 'time_attack') {
    return (
      <div
        className="anim-screen flex min-h-full w-full flex-col"
        style={{ backgroundColor: theme.canvasBg, color: theme.textPrimary }}
      >
        <header className="pt-safe mx-auto flex w-full max-w-2xl items-center justify-between gap-3 px-4 py-3">
          <button
            type="button"
            onClick={() => onChangeSubView('root')}
            aria-label="Back to game modes"
            className="flex h-11 w-11 items-center justify-center rounded-xl cursor-pointer transition-transform active:scale-95"
            style={{
              backgroundColor: theme.surfaceBg,
              border: `1px solid ${theme.surfaceBorder}`,
            }}
          >
            <ArrowLeft className="h-5 w-5" />
          </button>

          <div className="text-center">
            <h1 className="font-display text-lg font-extrabold leading-none">
              Time Attack
            </h1>
            <p
              className="mt-1 font-mono-num text-[11px] font-medium leading-none"
              style={{ color: theme.textSecondary }}
            >
              Highest: {taData.highestScore.toLocaleString()} pts
            </p>
          </div>

          <div
            className="flex h-11 items-center gap-1.5 rounded-xl px-3 font-mono-num text-xs font-bold"
            style={{
              backgroundColor: theme.surfaceBg,
              border: `1px solid ${theme.surfaceBorder}`,
            }}
          >
            <Coins className="h-3.5 w-3.5" style={{ color: theme.gold }} />
            <span>{save.coins}</span>
          </div>
        </header>

        <main className="pb-safe mx-auto flex w-full max-w-2xl flex-1 flex-col gap-3.5 px-4 pb-8 pt-2">
          <p className="text-xs leading-relaxed" style={{ color: theme.textSecondary }}>
            Race the countdown through verified classic boards. Time pauses automatically while loading the next board, pausing, or backgrounding.
          </p>

          {TIME_ATTACK_TIERS.map(({ tier, title, subtitle, timeLabel }) => {
            const rec = taData.tiers[tier];
            return (
              <button
                key={tier}
                type="button"
                onClick={() => onSelectTimeAttackTier(tier)}
                className="flex min-h-[104px] w-full items-center justify-between gap-4 rounded-2xl p-4 text-left cursor-pointer transition-transform active:scale-[0.99]"
                style={{
                  backgroundColor: theme.surfaceBg,
                  border: `1px solid ${theme.accent}`,
                }}
              >
                <div className="flex items-start gap-3.5">
                  <div
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl font-mono-num text-xs font-extrabold"
                    style={{ backgroundColor: theme.accentSoft, color: theme.accent }}
                  >
                    {timeLabel}
                  </div>
                  <div>
                    <div className="font-display text-base font-extrabold">{title}</div>
                    <p
                      className="mt-0.5 text-xs leading-relaxed"
                      style={{ color: theme.textSecondary }}
                    >
                      {subtitle}
                    </p>
                    <p
                      className="mt-1.5 font-mono-num text-[11px] font-semibold"
                      style={{ color: rec.bestScore > 0 ? theme.success : theme.textSecondary }}
                    >
                      {rec.bestScore > 0
                        ? `Best ${rec.bestScore.toLocaleString()} pts · ${rec.bestLevelsCleared} cleared`
                        : 'No runs yet'}
                    </p>
                  </div>
                </div>
                <Play className="h-5 w-5 shrink-0 fill-current" style={{ color: theme.accent }} />
              </button>
            );
          })}
        </main>
      </div>
    );
  }

  if (subView === 'limited_moves') {
    return (
      <div
        className="anim-screen flex min-h-full w-full flex-col"
        style={{ backgroundColor: theme.canvasBg, color: theme.textPrimary }}
      >
        <header className="pt-safe mx-auto flex w-full max-w-2xl items-center justify-between gap-3 px-4 py-3">
          <button
            type="button"
            onClick={() => onChangeSubView('root')}
            aria-label="Back to game modes"
            className="flex h-11 w-11 items-center justify-center rounded-xl cursor-pointer transition-transform active:scale-95"
            style={{
              backgroundColor: theme.surfaceBg,
              border: `1px solid ${theme.surfaceBorder}`,
            }}
          >
            <ArrowLeft className="h-5 w-5" />
          </button>

          <div className="text-center">
            <h1 className="font-display text-lg font-extrabold leading-none">
              Limited Moves
            </h1>
            <p
              className="mt-1 font-mono-num text-[11px] font-medium leading-none"
              style={{ color: theme.textSecondary }}
            >
              {completedCount}/{stages.length} cleared · {totalStars}/{maxStars} ★
            </p>
          </div>

          <div className="flex h-11 items-center gap-1.5 rounded-xl px-3 font-mono-num text-xs font-bold"
            style={{
              backgroundColor: theme.surfaceBg,
              border: `1px solid ${theme.surfaceBorder}`,
            }}
          >
            <Coins className="h-3.5 w-3.5" style={{ color: theme.gold }} />
            <span>{save.coins}</span>
          </div>
        </header>

        <main className="pb-safe mx-auto flex w-full max-w-2xl flex-1 flex-col gap-4 px-4 pb-8 pt-2">
          <button
            type="button"
            onClick={() => onSelectLimitedMovesStage(firstUncompletedIndex)}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl px-5 text-sm font-bold cursor-pointer transition-transform active:scale-[0.98]"
            style={{ backgroundColor: theme.accent, color: theme.accentText }}
          >
            <Play className="h-4 w-4 fill-current" />
            <span>
              {completedCount === 0
                ? 'Start Stage 1'
                : completedCount >= stages.length
                  ? 'Replay Stage 1'
                  : `Continue Stage ${firstUncompletedIndex + 1}`}
            </span>
          </button>

          <p className="text-xs leading-relaxed" style={{ color: theme.textSecondary }}>
            Every arrow tap counts as 1 move (blocked or clear). Hints cost no moves. No undo.
          </p>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {stages.map((levelId, idx) => {
              const rec = modeData.limitedMoves.stages[levelId];
              const isClassicMeta = levelId <= CLASSIC_TOTAL_LEVELS;
              const tierLabel = isClassicMeta ? getStaticLevelMeta(levelId).tierLabel : 'World 3';
              const slackLabel = isClassicMeta
                ? `+${getDifficultySlack(getStaticLevelMeta(levelId).tier)}`
                : 'W3';

              return (
                <button
                  key={levelId}
                  type="button"
                  onClick={() => onSelectLimitedMovesStage(idx)}
                  className="flex min-h-[104px] flex-col justify-between rounded-2xl p-3.5 text-left cursor-pointer transition-transform active:scale-[0.98]"
                  style={{
                    backgroundColor: theme.surfaceBg,
                    border: `1px solid ${rec?.completed ? theme.success : theme.surfaceBorder}`,
                  }}
                >
                  <div className="flex w-full items-center justify-between">
                    <span className="font-display text-base font-extrabold">
                      #{idx + 1}
                    </span>
                    <span
                      className="font-mono-num text-[11px] font-semibold"
                      style={{ color: theme.textSecondary }}
                    >
                      L{levelId}
                    </span>
                  </div>

                  <div className="flex items-center gap-0.5" aria-label={`${rec?.bestStars ?? 0} stars`}>
                    {[1, 2, 3].map((s) => (
                      <Star
                        key={s}
                        className={`h-3.5 w-3.5 ${(rec?.bestStars ?? 0) >= s ? 'fill-current' : ''}`}
                        style={{
                          color: (rec?.bestStars ?? 0) >= s ? theme.gold : theme.surfaceBorder,
                        }}
                      />
                    ))}
                  </div>

                  <div className="flex w-full items-center justify-between font-mono-num text-[11px]"
                    style={{ color: theme.textSecondary }}
                  >
                    <span>{tierLabel}</span>
                    <span>{rec?.completed ? `${rec.bestMovesRemaining} left` : slackLabel}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </main>
      </div>
    );
  }

  return (
    <div
      className="anim-screen flex min-h-full w-full flex-col"
      style={{ backgroundColor: theme.canvasBg, color: theme.textPrimary }}
    >
      <header className="pt-safe mx-auto flex w-full max-w-2xl items-center justify-between gap-3 px-4 py-3">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to main menu"
          className="flex h-11 w-11 items-center justify-center rounded-xl cursor-pointer transition-transform active:scale-95"
          style={{
            backgroundColor: theme.surfaceBg,
            border: `1px solid ${theme.surfaceBorder}`,
          }}
        >
          <ArrowLeft className="h-5 w-5" />
        </button>

        <div className="text-center">
          <h1 className="font-display text-lg font-extrabold leading-none">
            Game Modes
          </h1>
          <p
            className="mt-1 text-[11px] font-medium leading-none"
            style={{ color: theme.textSecondary }}
          >
            Isolated challenges · Classic safe
          </p>
        </div>

        <div
          className="flex h-11 items-center gap-1.5 rounded-xl px-3 font-mono-num text-xs font-bold"
          style={{
            backgroundColor: theme.surfaceBg,
            border: `1px solid ${theme.surfaceBorder}`,
          }}
        >
          <Coins className="h-3.5 w-3.5" style={{ color: theme.gold }} />
          <span>{save.coins}</span>
        </div>
      </header>

      <main className="pb-safe mx-auto flex w-full max-w-2xl flex-1 flex-col gap-3.5 px-4 pb-8 pt-2">
        {GAME_MODE_CATALOG.map((mode) => {
          if (mode.available && mode.id === 'limited_moves') {
            return (
              <button
                key={mode.id}
                type="button"
                onClick={() => onChangeSubView('limited_moves')}
                className="flex min-h-[104px] w-full items-center justify-between gap-4 rounded-2xl p-4 text-left cursor-pointer transition-transform active:scale-[0.99]"
                style={{
                  backgroundColor: theme.surfaceBg,
                  border: `1px solid ${theme.accent}`,
                }}
              >
                <div className="flex items-start gap-3.5">
                  <div
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
                    style={{ backgroundColor: theme.accentSoft, color: theme.accent }}
                  >
                    {MODE_ICON[mode.id]}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-display text-base font-extrabold">
                        {mode.title}
                      </span>
                      <span
                        className="rounded-md px-2 py-0.5 text-[11px] font-bold"
                        style={{ backgroundColor: theme.accentSoft, color: theme.accent }}
                      >
                        {mode.statusLabel}
                      </span>
                    </div>
                    <p
                      className="mt-1 text-xs leading-relaxed"
                      style={{ color: theme.textSecondary }}
                    >
                      {mode.subtitle}
                    </p>
                    <p
                      className="mt-1.5 font-mono-num text-[11px] font-semibold"
                      style={{ color: theme.success }}
                    >
                      {completedCount}/{stages.length} cleared · {totalStars}/{maxStars} ★
                    </p>
                  </div>
                </div>
                <Play className="h-5 w-5 shrink-0 fill-current" style={{ color: theme.accent }} />
              </button>
            );
          }

          if (mode.available && mode.id === 'time_attack') {
            return (
              <button
                key={mode.id}
                type="button"
                onClick={() => onChangeSubView('time_attack')}
                className="flex min-h-[104px] w-full items-center justify-between gap-4 rounded-2xl p-4 text-left cursor-pointer transition-transform active:scale-[0.99]"
                style={{
                  backgroundColor: theme.surfaceBg,
                  border: `1px solid ${theme.accent}`,
                }}
              >
                <div className="flex items-start gap-3.5">
                  <div
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
                    style={{ backgroundColor: theme.accentSoft, color: theme.accent }}
                  >
                    {MODE_ICON[mode.id]}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-display text-base font-extrabold">
                        {mode.title}
                      </span>
                      <span
                        className="rounded-md px-2 py-0.5 text-[11px] font-bold"
                        style={{ backgroundColor: theme.accentSoft, color: theme.accent }}
                      >
                        {mode.statusLabel}
                      </span>
                    </div>
                    <p
                      className="mt-1 text-xs leading-relaxed"
                      style={{ color: theme.textSecondary }}
                    >
                      {mode.subtitle}
                    </p>
                    <p
                      className="mt-1.5 font-mono-num text-[11px] font-semibold"
                      style={{ color: taData.highestScore > 0 ? theme.success : theme.textSecondary }}
                    >
                      {taData.highestScore > 0
                        ? `Best ${taData.highestScore.toLocaleString()} pts · 3 tiers`
                        : 'Easy 180s · Normal 120s · Hard 90s'}
                    </p>
                  </div>
                </div>
                <Play className="h-5 w-5 shrink-0 fill-current" style={{ color: theme.accent }} />
              </button>
            );
          }

          if (mode.available && mode.id === 'survival') {
            return (
              <button
                key={mode.id}
                type="button"
                onClick={onSelectSurvival}
                className="flex min-h-[104px] w-full items-center justify-between gap-4 rounded-2xl p-4 text-left cursor-pointer transition-transform active:scale-[0.99]"
                style={{
                  backgroundColor: theme.surfaceBg,
                  border: `1px solid ${theme.accent}`,
                }}
              >
                <div className="flex items-start gap-3.5">
                  <div
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
                    style={{ backgroundColor: theme.accentSoft, color: theme.accent }}
                  >
                    {MODE_ICON[mode.id]}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-display text-base font-extrabold">
                        {mode.title}
                      </span>
                      <span
                        className="rounded-md px-2 py-0.5 text-[11px] font-bold"
                        style={{ backgroundColor: theme.accentSoft, color: theme.accent }}
                      >
                        {mode.statusLabel}
                      </span>
                    </div>
                    <p
                      className="mt-1 text-xs leading-relaxed"
                      style={{ color: theme.textSecondary }}
                    >
                      {mode.subtitle}
                    </p>
                    <p
                      className="mt-1.5 font-mono-num text-[11px] font-semibold"
                      style={{ color: svData.bestScore > 0 ? theme.success : theme.textSecondary }}
                    >
                      {svData.bestScore > 0
                        ? `Best ${svData.bestScore.toLocaleString()} pts · ${svData.bestLevelsCleared} cleared · ${svData.bestStreak} streak`
                        : '3 lives · Streak combos · +1 life per 5 clears'}
                    </p>
                  </div>
                </div>
                <Play className="h-5 w-5 shrink-0 fill-current" style={{ color: theme.accent }} />
              </button>
            );
          }

          if (mode.available && mode.id === 'boss_challenge') {
            return (
              <button
                key={mode.id}
                type="button"
                onClick={() => onChangeSubView('boss_challenge')}
                className="flex min-h-[104px] w-full items-center justify-between gap-4 rounded-2xl p-4 text-left cursor-pointer transition-transform active:scale-[0.99]"
                style={{
                  backgroundColor: theme.surfaceBg,
                  border: `1px solid ${theme.accent}`,
                }}
              >
                <div className="flex items-start gap-3.5">
                  <div
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
                    style={{ backgroundColor: theme.accentSoft, color: theme.accent }}
                  >
                    {MODE_ICON[mode.id]}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-display text-base font-extrabold">
                        {mode.title}
                      </span>
                      <span
                        className="rounded-md px-2 py-0.5 text-[11px] font-bold"
                        style={{ backgroundColor: theme.accentSoft, color: theme.accent }}
                      >
                        {mode.statusLabel}
                      </span>
                    </div>
                    <p
                      className="mt-1 text-xs leading-relaxed"
                      style={{ color: theme.textSecondary }}
                    >
                      {mode.subtitle}
                    </p>
                    <p
                      className="mt-1.5 font-mono-num text-[11px] font-semibold"
                      style={{ color: bcData.totalDefeated > 0 ? theme.success : theme.textSecondary }}
                    >
                      {bcData.totalDefeated > 0
                        ? `${bcData.totalDefeated}/3 bosses defeated`
                        : 'Guardian · Trickster · Overlord'}
                    </p>
                  </div>
                </div>
                <Play className="h-5 w-5 shrink-0 fill-current" style={{ color: theme.accent }} />
              </button>
            );
          }

          return (
            <div
              key={mode.id}
              aria-disabled="true"
              className="flex min-h-[96px] w-full items-center justify-between gap-4 rounded-2xl p-4 opacity-70"
              style={{
                backgroundColor: theme.surfaceBg,
                border: `1px solid ${theme.surfaceBorder}`,
              }}
            >
              <div className="flex items-start gap-3.5">
                <div
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
                  style={{ backgroundColor: theme.cellBg, color: theme.textSecondary }}
                >
                  {MODE_ICON[mode.id]}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-display text-base font-bold">
                      {mode.title}
                    </span>
                    <span
                      className="rounded-md px-2 py-0.5 text-[11px] font-semibold"
                      style={{
                        backgroundColor: theme.cellBg,
                        color: theme.textSecondary,
                      }}
                    >
                      {mode.statusLabel}
                    </span>
                  </div>
                  <p
                    className="mt-1 text-xs leading-relaxed"
                    style={{ color: theme.textSecondary }}
                  >
                    {mode.subtitle}
                  </p>
                </div>
              </div>
              <Lock className="h-4 w-4 shrink-0" style={{ color: theme.textSecondary }} />
            </div>
          );
        })}
      </main>
    </div>
  );
};

export default ModesHubScreen;
